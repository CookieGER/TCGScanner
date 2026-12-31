-- set_variants sah für jedes Set die Ausführungen aller Karten aller Spiele durch. Jetzt schlägt es nur die Karten des Sets nach.
-- Das Ergebnis bleibt gleich.
create or replace function public.set_variants(p_set_id text)
returns table (card_id text, variant_key text, finish text, subtype text, stamps text[], foil text, size text,
               in_master boolean, price int)
language sql stable set search_path = '' as $$
  select m.card_id, m.variant_key, m.finish, m.subtype, m.stamps, m.foil, m.size, m.in_master, p.price
  from public.cards c
  cross join lateral (select v.* from public.master_variants v where v.card_id = c.id offset 0) m
  left join lateral (select v.price from public.variant_prices v where v.card_id = m.card_id and v.variant_key = m.variant_key offset 0) p on true
  where c.set_id = p_set_id
$$;
