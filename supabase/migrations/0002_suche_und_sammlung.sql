-- Suche im Katalog und Sammlung mit Kartendaten für die Web-App.

-- "price" ist der Wert, mit dem die App rechnet: der Trend. Bei wenigen Verkäufen ist er bei
-- Cardmarket manchmal offensichtlich falsch (0,02 € bei einer 80-€-Karte). Weicht er mehr als
-- das Zehnfache vom 30-Tage-Schnitt ab, gilt der Schnitt.
create or replace view public.variant_prices with (security_invoker = true) as
select q.*, case when q.avg30 > 0 and (q.trend is null or q.trend * 10::bigint < q.avg30 or q.trend > q.avg30 * 10::bigint)
                 then q.avg30 else q.trend end as price
from (
  select v.card_id, v.variant_key, p.day,
         case when f.foil then coalesce(nullif(p.trend_foil, 0), case when v.single_finish then nullif(p.trend, 0) end)
              else coalesce(nullif(p.trend, 0), case when v.single_finish then nullif(p.trend_foil, 0) end) end as trend,
         case when f.foil then coalesce(p.low_foil, case when v.single_finish then p.low end)
              else coalesce(p.low, case when v.single_finish then p.low_foil end) end as low,
         case when f.foil then p.avg1_foil  else p.avg1  end as avg1,
         case when f.foil then p.avg7_foil  else p.avg7  end as avg7,
         case when f.foil then p.avg30_foil else p.avg30 end as avg30
  from public.card_variants v
  cross join lateral (select v.price_column = 'foil' as foil) f
  join public.prices_current p on p.product_id = v.cardmarket_product_id
) q;

-- Bewusst ohne "set search_path", sonst kann Postgres die Funktion nicht einbetten.
create function public.search_text(t text) returns text
language sql immutable as $$
  select pg_catalog.translate(pg_catalog.lower(t), 'éèêáàâíìîóòôúùû', 'eeeaaaiiiooouuu')
$$;

-- Jedes Suchwort muss passen: auf Kartenname, Setname, Setkürzel oder Kartennummer.
-- "4/102" meint Karte 4 aus einem Set mit 102 Karten. Führende Nullen sind egal.
create function public.search_cards(
  p_query text default '', p_set_id text default null, p_limit int default 60, p_offset int default 0)
returns table (card_id text, name text, number text, rarity text, image_url text,
               set_id text, set_name text, official_count int, price int)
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
          limit 1)
  from public.cards c
  join public.card_texts t on t.card_id = c.id and t.lang = 'de'
  join public.sets s on s.id = c.set_id
  join public.set_texts st on st.set_id = s.id and st.lang = 'de'
  where (p_set_id is null or s.id = p_set_id)
    and not exists (
      select 1 from words
      where not (
        strpos(public.search_text(t.name), w) > 0
        or strpos(public.search_text(st.name), w) > 0
        or coalesce(lower(s.abbreviation) = w, false)
        or coalesce(ltrim(lower(c.number), '0') = ltrim(num, '0')
                    and (total is null or s.official_count = total::numeric), false)))
  order by
    -- Treffer am Namensanfang zuerst, innerhalb eines Sets nach Nummer.
    p_set_id is null and not coalesce(
      (select strpos(public.search_text(t.name), w) = 1 from words where num is null limit 1), true),
    s.release_date desc nulls last, s.id, c.sort_number nulls last, c.number
  limit least(p_limit, 200) offset p_offset
$$;

create view public.collection_view with (security_invoker = true) as
select i.id, i.card_id, i.variant_key, i.lang, i.quantity, i.condition,
       i.purchase_price, i.purchase_date, i.note, i.created_at,
       t.name, t.rarity, t.image_url,
       c.number, c.sort_number, c.dex_ids,
       s.id as set_id, st.name as set_name, s.official_count, s.release_date,
       v.finish, v.subtype, v.stamps, v.foil, v.size,
       p.price, p.trend, p.low, p.avg30, p.day as price_day
from public.collection_items i
join public.cards c on c.id = i.card_id
join public.sets s on s.id = c.set_id
join public.card_texts t on t.card_id = i.card_id and t.lang = i.lang
left join public.set_texts st on st.set_id = s.id and st.lang = i.lang
join public.card_variants v on v.card_id = i.card_id and v.variant_key = i.variant_key
left join public.variant_prices p on p.card_id = i.card_id and p.variant_key = i.variant_key;

revoke all on public.collection_view from anon, authenticated;
grant select on public.collection_view to authenticated;
revoke all on function public.search_text(text) from public, anon;
grant execute on function public.search_text(text) to authenticated;
revoke all on function public.search_cards(text, text, int, int) from public, anon;
grant execute on function public.search_cards(text, text, int, int) to authenticated;
