-- Englische und japanische Karten.
-- Deutsche und englische Drucke sind dieselbe Karte (gleiche ID, gleicher Preis) mit je einer
-- Zeile in card_texts. Japanische Karten sind eigene Karten mit Präfix "ja:" und eigenen Preisen.

alter table public.card_texts add column other_names text[] not null default '{}';
comment on column public.card_texts.other_names is
  'Weitere Namen für die Suche. Bei japanischen Karten steht vorn der Name, den die App dazu anzeigt.';
alter table public.set_texts add column other_names text[] not null default '{}';
comment on column public.set_texts.other_names is
  'Weitere Namen für die Suche. Bei japanischen Sets der Originalname, "name" ist dann der lateinische.';
create index on public.card_texts (lang);

drop function public.search_cards(text, text, int, int);
create function public.search_cards(
  p_query text default '', p_set_id text default null, p_limit int default 60, p_offset int default 0,
  p_lang text default 'de')
returns table (card_id text, name text, number text, rarity text, image_url text,
               set_id text, set_name text, official_count int, price int,
               lang text, other_names text[], abbreviation text)
language sql stable security invoker set search_path = '' as $$
  with words as (
    select w, substring(w from '^([a-z]*\d+[a-z]*)(?:/|$)') as num, substring(w from '/[a-z]*0*(\d+)$') as total
    from regexp_split_to_table(trim(public.search_text(coalesce(p_query, ''))), '\s+') w
    where w <> ''
  )
  select c.id, t.name, c.number, t.rarity, t.image_url, s.id, st.name, s.official_count,
         -- Preis der gewöhnlichsten Ausführung, für die es einen gibt.
         (select p.price from public.variant_prices p
          join public.card_variants v using (card_id, variant_key)
          where p.card_id = c.id and p.price is not null
          order by coalesce(v.subtype, 'unbegrenzt') <> 'unbegrenzt', cardinality(v.stamps), v.foil is not null,
                   coalesce(v.size, 'Standard') <> 'Standard', array_position(array['normal', 'holo', 'reverse'], v.finish)
          limit 1),
         t.lang, t.other_names, s.abbreviation
  from public.cards c
  join public.card_texts t on t.card_id = c.id and t.lang = p_lang
  join public.sets s on s.id = c.set_id
  join public.set_texts st on st.set_id = s.id and st.lang = p_lang
  cross join lateral (select public.search_text(array_to_string(t.name || t.other_names, ' ')) as names,
                             public.search_text(array_to_string(st.name || st.other_names, ' ')) as set_names) x
  where (p_set_id is null or s.id = p_set_id)
    and not exists (
      select 1 from words
      where not (
        strpos(x.names, w) > 0
        or strpos(x.set_names, w) > 0
        or coalesce(lower(s.abbreviation) = w, false)
        or coalesce(ltrim(lower(c.number), '0') = ltrim(num, '0')
                    and (total is null or s.official_count = total::numeric), false)))
  order by
    -- Treffer am Namensanfang zuerst, innerhalb eines Sets nach Nummer.
    p_set_id is null and not coalesce(
      (select strpos(public.search_text(t.name), w) = 1
              or exists (select 1 from unnest(t.other_names) o where strpos(public.search_text(o), w) = 1)
       from words where num is null limit 1), true),
    s.release_date desc nulls last, s.id, c.sort_number nulls last, c.number
  limit least(p_limit, 200) offset p_offset
$$;
revoke all on function public.search_cards(text, text, int, int, text) from public, anon;
grant execute on function public.search_cards(text, text, int, int, text) to authenticated;

-- Neue Spalten stehen am Ende, sonst lässt sich die Sicht nicht ersetzen.
create or replace view public.collection_view with (security_invoker = true) as
select i.id, i.card_id, i.variant_key, i.lang, i.quantity, i.condition,
       i.purchase_price, i.purchase_date, i.note, i.created_at,
       t.name, t.rarity, t.image_url,
       c.number, c.sort_number, c.dex_ids,
       s.id as set_id, st.name as set_name, s.official_count, s.release_date,
       v.finish, v.subtype, v.stamps, v.foil, v.size,
       p.price, p.trend, p.low, p.avg30, p.day as price_day,
       t.other_names, s.abbreviation
from public.collection_items i
join public.cards c on c.id = i.card_id
join public.sets s on s.id = c.set_id
join public.card_texts t on t.card_id = i.card_id and t.lang = i.lang
left join public.set_texts st on st.set_id = s.id and st.lang = i.lang
join public.card_variants v on v.card_id = i.card_id and v.variant_key = i.variant_key
left join public.variant_prices p on p.card_id = i.card_id and p.variant_key = i.variant_key;

create or replace view public.wishlist_view with (security_invoker = true) as
select w.id, w.card_id, w.variant_key, w.lang, w.max_price, w.note, w.created_at,
       t.name, t.rarity, t.image_url,
       c.number, c.sort_number, c.dex_ids,
       s.id as set_id, st.name as set_name, s.official_count, s.release_date,
       v.finish, v.subtype, v.stamps, v.foil, v.size, p.price,
       t.other_names, s.abbreviation
from public.wishlist_items w
join public.cards c on c.id = w.card_id
join public.sets s on s.id = c.set_id
join public.card_texts t on t.card_id = w.card_id and t.lang = w.lang
left join public.set_texts st on st.set_id = s.id and st.lang = w.lang
left join public.card_variants v on v.card_id = w.card_id and v.variant_key = w.variant_key
left join lateral (
  select min(q.price) as price from public.variant_prices q
  where q.card_id = w.card_id and (w.variant_key is null or q.variant_key = w.variant_key)
) p on true;
