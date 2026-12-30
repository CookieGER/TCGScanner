-- Preisverlauf je Karte und für die ganze Sammlung.

-- Dieselbe Regel wie in variant_prices: Weicht der Trend mehr als das Zehnfache vom
-- 30-Tage-Schnitt ab, gilt der Schnitt. 0 bedeutet bei Cardmarket: kein Wert.
create function public.plausible_price(trend int, avg30 int) returns int
language sql immutable as $$
  select case when avg30 > 0 and (nullif(trend, 0) is null or trend * 10::bigint < avg30 or trend > avg30 * 10::bigint)
              then avg30 else nullif(trend, 0) end
$$;
revoke all on function public.plausible_price(int, int) from public, anon, authenticated;

alter table public.price_history add column price int, add column price_foil int;
comment on column public.price_history.price is
  'Bereinigter Trend (plausible_price). Er wird gespeichert, weil der 30-Tage-Schnitt nicht im Verlauf steht.';

-- Die ersten Tage stammen von vor dieser Spalte. Der heutige 30-Tage-Schnitt passt dafür noch.
update public.price_history h
set price = public.plausible_price(h.trend, p.avg30), price_foil = public.plausible_price(h.trend_foil, p.avg30_foil)
from public.prices_current p where p.product_id = h.product_id;

create view public.variant_price_days with (security_invoker = true) as
select v.card_id, v.variant_key, h.day,
       case when v.price_column = 'foil' then coalesce(h.price_foil, case when v.single_finish then h.price end)
            else coalesce(h.price, case when v.single_finish then h.price_foil end) end as price
from public.card_variants v
join public.price_history h on h.product_id = v.cardmarket_product_id;
revoke all on public.variant_price_days from anon, authenticated;
grant select on public.variant_price_days to authenticated;

-- Beide Funktionen liefern eine einzige Zeile mit Listen. So greift die Obergrenze
-- von 1.000 Zeilen je Abfrage nicht.
drop function public.variant_price_history(text, text);
create function public.variant_price_history(p_card_id text, p_variant_key text)
returns table (days date[], prices int[])
language sql stable security invoker set search_path = '' as $$
  select coalesce(array_agg(day order by day), '{}'), coalesce(array_agg(price order by day), '{}')
  from public.variant_price_days
  where card_id = p_card_id and variant_key = p_variant_key and price is not null
$$;

-- Wert der heutigen Sammlung an jedem Tag ab p_from. Neu eingetragene Karten zählen von
-- Anfang an mit, die Kurve zeigt also nur Preisänderungen. Ist der Preis einer Karte erst
-- später bekannt, gilt sein erster Wert auch davor. Karten ohne aktuellen Preis bleiben außen vor.
create function public.collection_price_history(p_from date)
returns table (days date[], totals bigint[], item_ids uuid[], prices_before int[])
language sql stable security invoker set search_path = '' set jit = off as $$
  with span as (
    select greatest(p_from, min(day)) as start from public.price_imports
  ), item as materialized (
    select i.id, i.card_id, i.variant_key, i.quantity, span.start,
           coalesce(
             (select d.price from public.variant_price_days d
              where d.card_id = i.card_id and d.variant_key = i.variant_key and d.price is not null and d.day <= span.start
              order by d.day desc limit 1),
             (select d.price from public.variant_price_days d
              where d.card_id = i.card_id and d.variant_key = i.variant_key and d.price is not null and d.day > span.start
              order by d.day limit 1)) as before
    from public.collection_items i
    cross join span
    join public.variant_prices p on p.card_id = i.card_id and p.variant_key = i.variant_key and p.price is not null
  ), variant as (
    select card_id, variant_key, start, before, sum(quantity) as quantity
    from item where before is not null group by 1, 2, 3, 4
  ), change as (
    select d.day, v.quantity * (d.price - lag(d.price, 1, v.before)
             over (partition by d.card_id, d.variant_key order by d.day)) as amount
    from variant v
    -- "offset 0" sorgt dafür, dass je Karte nur die Tage ab dem Start gelesen werden.
    cross join lateral (select * from public.variant_price_days x
                        where x.card_id = v.card_id and x.variant_key = v.variant_key
                          and x.price is not null and x.day > v.start offset 0) d
  ), total as (
    select d.day, (select coalesce(sum(quantity * before), 0) from variant)
                  + coalesce(sum(c.amount) over (order by d.day), 0) as value
    from (select day from public.price_imports, span where day >= span.start) d
    left join (select day, sum(amount) as amount from change group by day) c on c.day = d.day
  )
  select (select coalesce(array_agg(day order by day), '{}') from total),
         (select coalesce(array_agg(value::bigint order by day), '{}') from total),
         (select coalesce(array_agg(id order by id), '{}') from item where before is not null),
         (select coalesce(array_agg(before order by id), '{}') from item where before is not null)
$$;

revoke all on function public.variant_price_history(text, text) from public, anon;
grant execute on function public.variant_price_history(text, text) to authenticated;
revoke all on function public.collection_price_history(date) from public, anon;
grant execute on function public.collection_price_history(date) to authenticated;
