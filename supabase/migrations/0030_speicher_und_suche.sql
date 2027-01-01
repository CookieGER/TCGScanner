-- Weniger Speicher für Preise, schnellere Suche, Fortschritt der Sets nur für ein Spiel.

-- Verlauf: Gelesen werden nur die bereinigten Preise. Trend und niedrigstes Angebot brauchten Platz und erzeugten
-- neue Zeilen, obwohl sich an der Kurve nichts änderte. Zeilen ohne neuen Preis fallen weg, es gilt ja der Wert davor.
alter table public.price_history drop column trend, drop column low, drop column trend_foil, drop column low_foil;
delete from public.price_history h
using (select product_id, day, price, price_foil, lag(day) over w as before, lag(price) over w as old, lag(price_foil) over w as old_foil
       from public.price_history window w as (partition by product_id order by day)) b
where h.product_id = b.product_id and h.day = b.day and b.before is not null
  and (b.price, b.price_foil) is not distinct from (b.old, b.old_foil);
comment on column public.price_history.price is 'Bereinigter Trend (plausible_price). Der 30-Tage-Schnitt dafür steht nicht im Verlauf.';

-- Aktuelle Preise: Stünde in jeder Zeile der heutige Tag, müsste jeder Lauf alle Zeilen neu schreiben.
alter table public.prices_current alter column day drop not null;
update public.prices_current set day = null where day = (select max(day) from public.price_imports);
comment on column public.prices_current.day is
  'Leer: Der Preis ist vom letzten Abruf (price_imports). Sonst der letzte Tag, an dem Cardmarket das Produkt noch nannte.';

create or replace view public.variant_prices with (security_invoker = true) as
select q.*, case when q.avg30 > 0 and (q.trend is null or q.trend * 10::bigint < q.avg30 or q.trend > q.avg30 * 10::bigint)
                 then q.avg30 else q.trend end as price
from (
  select v.card_id, v.variant_key, coalesce(p.day, (select max(i.day) from public.price_imports i)) as day,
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

-- Suche: Bisher prüfte sie jede Karte des Spiels einzeln. Jetzt sucht sie zuerst mit einem Suchwort die Karten heraus,
-- die überhaupt infrage kommen (ids), und prüft nur diese genau. Das Ergebnis bleibt gleich.
-- force_custom_plan: So kennt Postgres beim Planen das Set, das Wort und die Zahl der Karten.
create or replace function public.search_cards(
  p_query text default '', p_set_id text default null, p_limit int default 60, p_offset int default 0,
  p_lang text default 'de', p_game text default 'pokemon')
returns table (card_id text, name text, number text, rarity text, image_url text, set_id text, set_name text,
               official_count int, price int, lang text, other_names text[], abbreviation text)
language plpgsql stable security invoker set search_path = '' set jit = off set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare
  all_words text[] := array(select x from regexp_split_to_table(trim(public.search_text(coalesce(p_query, ''))), '\s+') x where x <> '');
  -- Ein langes Wort ohne Ziffern schränkt am meisten ein.
  word text := (select x from unnest(all_words) x order by x ~ '\d', length(x) desc, x limit 1);
  digits text := ltrim(substring(word from '^([a-z]*\d+[a-z]*)(?:/|$)'), '0');
  ids text[];
begin
  if p_set_id is not null then
    ids := array(select c.id from public.cards c where c.set_id = p_set_id);
  elsif word is null then
    ids := array(select c.id from public.sets s join public.cards c on c.set_id = s.id where s.game_id = p_game);
  else
    ids := array(
      select t.card_id from public.card_texts t where t.lang = p_lang and strpos(t.search_names, word) > 0
      union
      select c.id from public.cards c where c.set_id = any (array(
        select s.id from public.sets s join public.set_texts n on n.set_id = s.id and n.lang = p_lang
        where s.game_id = p_game and (lower(s.abbreviation) = word
          or strpos(public.search_text(array_to_string(n.name || n.other_names, ' ')), word) > 0))));
    if digits is not null then
      ids := array(select unnest(ids) union
                   select c.id from public.sets s join public.cards c on c.set_id = s.id
                   where s.game_id = p_game and ltrim(lower(c.number), '0') = digits);
    end if;
  end if;
  return query
  with words as (
    select w, substring(w from '^([a-z]*\d+[a-z]*)(?:/|$)') as num, substring(w from '/[a-z]*0*(\d+)$') as total
    from unnest(all_words) w
  )
  select c.id, t.name, c.number, t.rarity, t.image_url, s.id, st.name, s.official_count,
         -- Preis der gewöhnlichsten Ausführung, für die es einen gibt.
         (select p.price from public.variant_prices p
          join public.card_variants v using (card_id, variant_key)
          where p.card_id = c.id and p.price is not null
          order by coalesce(v.subtype, 'unbegrenzt') <> 'unbegrenzt', cardinality(v.stamps), v.foil is not null,
                   coalesce(v.size, 'Standard') <> 'Standard', array_position(array['normal', 'holo', 'reverse', 'foil'], v.finish), p.price
          limit 1),
         t.lang, t.other_names, s.abbreviation
  from unnest(ids) f(id)
  join public.cards c on c.id = f.id
  join public.card_texts t on t.card_id = c.id and t.lang = p_lang
  join public.sets s on s.id = c.set_id
  join (select n.set_id, n.name, public.search_text(array_to_string(n.name || n.other_names, ' ')) as set_names
        from public.set_texts n where n.lang = p_lang offset 0) st on st.set_id = s.id
  where (p_set_id is not null or s.game_id = p_game)
    and not exists (
      select 1 from words
      where not (
        strpos(t.search_names, w) > 0
        or strpos(st.set_names, w) > 0
        or coalesce(lower(s.abbreviation) = w, false)
        or coalesce(ltrim(lower(c.number), '0') = ltrim(num, '0')
                    and (total is null or s.official_count = total::numeric), false)))
  order by
    -- Treffer am Namensanfang zuerst, innerhalb eines Sets nach Nummer.
    p_set_id is null and not coalesce(
      (select strpos(public.search_text(t.name), w) = 1
              or exists (select 1 from unnest(t.other_names) o where strpos(public.search_text(o), w) = 1)
       from words where num is null limit 1), true),
    s.release_date desc nulls last, s.id, c.sort_number nulls last, c.number, c.id
  limit least(p_limit, 200) offset p_offset;
end $$;

-- Eine besondere Ausführung zählt nur zum Master-Set, wenn die Karte keine gewöhnliche hat und sie davon die erste ist.
-- Das wird jetzt nur für besondere Ausführungen nachgesehen, statt die Ausführungen jeder Karte zu sortieren. Das Ergebnis bleibt gleich.
create or replace view public.master_variants with (security_invoker = true) as
select v.card_id, v.variant_key, v.finish, v.subtype, v.stamps, v.foil, v.size,
       not x.special or v.variant_key = (
         select o.variant_key from public.card_variants o
         where o.card_id = v.card_id
         order by (coalesce(o.size, 'Standard') <> 'Standard' or coalesce(o.subtype, 'unbegrenzt') <> 'unbegrenzt' or cardinality(o.stamps) > 0
                   or coalesce(lower(o.foil) in ('kosmos', 'cosmos', 'cracked-ice', 'league'), false)),
                  coalesce(o.size, 'Standard') <> 'Standard', coalesce(o.subtype, 'unbegrenzt') <> 'unbegrenzt', cardinality(o.stamps),
                  o.foil is not null, array_position(array['normal', 'holo', 'reverse', 'foil'], o.finish), o.variant_key
         limit 1) as in_master
from public.card_variants v
cross join lateral (select coalesce(v.size, 'Standard') <> 'Standard' or coalesce(v.subtype, 'unbegrenzt') <> 'unbegrenzt' or cardinality(v.stamps) > 0
                           or coalesce(lower(v.foil) in ('kosmos', 'cosmos', 'cracked-ice', 'league'), false) as special) x;

-- Fortschritt der Sets: Die App zeigt immer nur ein Spiel. Ohne p_game kommen wie bisher alle.
drop function public.master_progress(text);
create function public.master_progress(p_lang text, p_game text default null)
returns table (set_id text, total int, owned int)
language plpgsql stable security invoker set search_path = '' set jit = off set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare
  mine text[] := array(select distinct o.card_id || ' ' || o.variant_key from public.collection_items o
                       where o.user_id = (select auth.uid()) and o.lang = p_lang);
begin return query
  select c.set_id, count(*)::int, count(*) filter (where m.card_id || ' ' || m.variant_key = any (mine))::int
  from public.sets s
  join public.cards c on c.set_id = s.id
  join public.card_texts t on t.card_id = c.id and t.lang = p_lang
  cross join lateral (select v.card_id, v.variant_key from public.master_variants v where v.card_id = c.id and v.in_master offset 0) m
  where p_game is null or s.game_id = p_game
  group by c.set_id;
end $$;
revoke all on function public.master_progress(text, text) from public, anon;
grant execute on function public.master_progress(text, text) to authenticated;
