-- Auswahl der Spiele: welche jemand sammelt, und der Wertverlauf für ein einzelnes Spiel

alter table public.profiles add column games text[] check (cardinality(games) between 1 and 20);
comment on column public.profiles.games is 'Gesammelte Spiele (games.id), null: noch nicht gewählt. Sieht nur die Person selbst.';

-- Wie bisher, mit p_game zählen nur Karten und Produkte dieses Spiels.
drop function public.collection_price_history(date);
create function public.collection_price_history(p_from date, p_game text default null)
returns table (days date[], totals bigint[], item_ids uuid[], prices_before int[])
language sql stable security invoker set search_path = '' set jit = off as $$
  with span as (
    select greatest(p_from, min(day)) as start from public.price_imports
  ), item as materialized (
    select i.id, i.card_id, i.variant_key, null::int as product_id, i.quantity, span.start,
           coalesce(
             (select d.price from public.variant_price_days d
              where d.card_id = i.card_id and d.variant_key = i.variant_key and d.price is not null and d.day <= span.start
              order by d.day desc limit 1),
             (select d.price from public.variant_price_days d
              where d.card_id = i.card_id and d.variant_key = i.variant_key and d.price is not null and d.day > span.start
              order by d.day limit 1)) as before
    from public.collection_items i
    cross join span
    join public.cards c on c.id = i.card_id
    join public.sets s on s.id = c.set_id and (p_game is null or s.game_id = p_game)
    join public.variant_prices p on p.card_id = i.card_id and p.variant_key = i.variant_key and p.price is not null
    union all
    select i.id, null, null, i.product_id, i.quantity, span.start,
           coalesce(
             (select h.price from public.sealed_price_history h where h.product_id = i.product_id and h.day <= span.start
              order by h.day desc limit 1),
             (select h.price from public.sealed_price_history h where h.product_id = i.product_id and h.day > span.start
              order by h.day limit 1))
    from public.sealed_items i
    cross join span
    join public.sealed_products p on p.id = i.product_id and p.price is not null and (p_game is null or p.game_id = p_game)
  ), variant as (
    select card_id, variant_key, product_id, start, before, sum(quantity) as quantity
    from item where before is not null group by 1, 2, 3, 4, 5
  ), change as (
    select d.day, v.quantity * (d.price - lag(d.price, 1, v.before)
             over (partition by v.card_id, v.variant_key, v.product_id order by d.day)) as amount
    from variant v
    -- "offset 0" sorgt dafür, dass je Karte nur die Tage ab dem Start gelesen werden.
    cross join lateral (select x.day, x.price from public.variant_price_days x
                        where x.card_id = v.card_id and x.variant_key = v.variant_key
                          and x.price is not null and x.day > v.start
                        union all
                        select h.day, h.price from public.sealed_price_history h
                        where h.product_id = v.product_id and h.day > v.start offset 0) d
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
revoke all on function public.collection_price_history(date, text) from public, anon;
grant execute on function public.collection_price_history(date, text) to authenticated;
