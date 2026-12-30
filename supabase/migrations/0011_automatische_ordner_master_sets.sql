-- Automatische Ordner: Statt fester Karten haben sie Regeln, den Inhalt berechnet die App (ordnung.js).
-- Preise in Cent. Beispiel: {"text": "Glurak", "min": 2000}
alter table public.folders add column rules jsonb check (jsonb_typeof(rules) = 'object');
comment on column public.folders.rules is 'Leer bei gewöhnlichen Ordnern. Automatische Ordner haben keine Zeilen in folder_items.';

-- Die Regeln gehören in die Sicherung. Geändert werden nur einzelne Textstellen, damit Ergänzungen
-- anderer Migrationen an denselben Funktionen unabhängig von der Reihenfolge erhalten bleiben.
do $do$
declare
  edits text[] := array[
    ['public.collection_json(uuid)',
     $$jsonb_build_object('name', f.name, 'created_at', f.created_at)$$,
     $$jsonb_build_object('name', f.name, 'created_at', f.created_at)
                                          || case when f.rules is null then '{}'::jsonb else jsonb_build_object('rules', f.rules) end$$],
    ['public.collection_load(jsonb,boolean)',
     $$insert into public.folders (user_id, name, created_at)$$,
     $$insert into public.folders (user_id, name, rules, created_at)$$],
    ['public.collection_load(jsonb,boolean)',
     $$select distinct on (lower(name)) me, name, created_at$$,
     $$select distinct on (lower(name)) me, name, rules, created_at$$],
    ['public.collection_load(jsonb,boolean)',
     $$from (select btrim(left(btrim(f ->> 'name'), 40)) as name,$$,
     $$from (select btrim(left(btrim(f ->> 'name'), 40)) as name, case when jsonb_typeof(f -> 'rules') = 'object' then f -> 'rules' end as rules,$$],
    ['public.collection_load(jsonb,boolean)',
     $$f.user_id = me and lower(f.name) = any (l.folders)$$,
     $$f.user_id = me and f.rules is null and lower(f.name) = any (l.folders)$$]];
  edit text[];
  def text;
begin
  foreach edit slice 1 in array edits loop
    def := pg_catalog.pg_get_functiondef(edit[1]::regprocedure);
    if (length(def) - length(replace(def, edit[2], ''))) / length(edit[2]) <> 1 then
      raise exception 'Textstelle in % nicht genau einmal gefunden: %', edit[1], edit[2];
    end if;
    execute replace(def, edit[2], edit[3]);
  end loop;
end $do$;

-- Zum Master-Set zählt jede Karte in jeder gewöhnlichen Ausführung: Normal, Holo, Reverse samt
-- Musterfolien wie Pokéball. Sonderdrucke zählen nicht: Stempel, 1. Auflage, andere Auflagen,
-- Übergrößen und Folien aus Themendecks und Blistern. Gibt es eine Karte nur als Sonderdruck,
-- zählt der schlichteste.
create view public.master_variants with (security_invoker = true) as
select r.card_id, r.variant_key, r.finish, r.subtype, r.stamps, r.foil, r.size,
       not r.special or r.place = 1 as in_master
from (
  select v.*, x.special,
         row_number() over (partition by v.card_id order by x.special, coalesce(v.size, 'Standard') <> 'Standard',
           coalesce(v.subtype, 'unbegrenzt') <> 'unbegrenzt', cardinality(v.stamps), v.foil is not null,
           array_position(array['normal', 'holo', 'reverse'], v.finish), v.variant_key) as place
  from public.card_variants v
  cross join lateral (select coalesce(v.size, 'Standard') <> 'Standard' or coalesce(v.subtype, 'unbegrenzt') <> 'unbegrenzt'
                             or cardinality(v.stamps) > 0
                             or coalesce(lower(v.foil) in ('kosmos', 'cosmos', 'cracked-ice', 'league'), false) as special) x
) r;

create function public.set_variants(p_set_id text)
returns table (card_id text, variant_key text, finish text, subtype text, stamps text[], foil text, size text,
               in_master boolean, price int)
language sql stable security invoker set search_path = '' as $$
  select m.card_id, m.variant_key, m.finish, m.subtype, m.stamps, m.foil, m.size, m.in_master, p.price
  from public.cards c
  join public.master_variants m on m.card_id = c.id
  left join public.variant_prices p on p.card_id = m.card_id and p.variant_key = m.variant_key
  where c.set_id = p_set_id
$$;

-- Ausführungen je Set und wie viele verschiedene davon in der eigenen Sammlung liegen.
create function public.master_progress(p_lang text)
returns table (set_id text, total int, owned int)
language sql stable security invoker set search_path = '' as $$
  select c.set_id, count(*)::int, count(i.card_id)::int
  from public.cards c
  join public.card_texts t on t.card_id = c.id and t.lang = p_lang
  join public.master_variants m on m.card_id = c.id and m.in_master
  left join (select distinct o.card_id, o.variant_key from public.collection_items o
             where o.user_id = (select auth.uid()) and o.lang = p_lang) i
    on i.card_id = m.card_id and i.variant_key = m.variant_key
  group by c.set_id
$$;

revoke all on public.master_variants from anon, authenticated;
grant select on public.master_variants to authenticated;
revoke all on function public.set_variants(text) from public, anon;
grant execute on function public.set_variants(text) to authenticated;
revoke all on function public.master_progress(text) from public, anon;
grant execute on function public.master_progress(text) to authenticated;
