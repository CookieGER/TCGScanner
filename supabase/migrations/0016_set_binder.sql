-- Set-Binder: ein aufgeschlagener Ordner je Set und Sprache. Gespeichert wird nur, welcher Binder es ist.
-- Welche Karten darin stecken, ergibt sich aus Katalog und Sammlung.
create table public.binders (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  set_id     text not null references public.sets,
  lang       text not null default 'de',
  master     boolean not null default true,
  pockets    int not null default 9 check (pockets in (4, 9, 12)),
  created_at timestamptz not null default now(),
  unique (user_id, set_id, lang, master)
);
comment on column public.binders.master is 'true: jede Karte in jeder gewöhnlichen Ausführung (master_variants), false: jede Karte einmal.';

alter table public.binders enable row level security;
revoke all on public.binders from anon, authenticated;
grant select, insert, update, delete on public.binders to authenticated;
create policy eigene on public.binders for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Fächer je Binder und wie viele davon gefüllt sind.
create function public.binder_progress() returns table (binder_id uuid, total int, owned int)
language sql stable security invoker set search_path = '' as $$
  select b.id, count(*)::int, count(*) filter (where exists (
           select 1 from public.collection_items i
           where i.user_id = b.user_id and i.card_id = c.id and i.lang = b.lang
             and (not b.master or i.variant_key = k.variant_key)))::int
  from public.binders b
  join public.cards c on c.set_id = b.set_id
  join public.card_texts t on t.card_id = c.id and t.lang = b.lang
  join lateral (select m.variant_key from public.master_variants m where b.master and m.card_id = c.id and m.in_master
                union all select null where not b.master) k on true
  where b.user_id = (select auth.uid())
  group by b.id
$$;
revoke all on function public.binder_progress() from public, anon;
grant execute on function public.binder_progress() to authenticated;

-- So heißen die Produkte bei Cardmarket. Daraus entstehen die Zeilen für Wants-Listen (cardmarket.js).
-- Gefüllt von sync.py products, nur für Produkte, die im Katalog vorkommen.
create table public.cardmarket_products (
  product_id int primary key,
  name       text not null,
  attacks    text,
  version    int,
  expansion  text
);
comment on column public.cardmarket_products.version is 'Das n aus „(V.n)“. Leer, wenn die Erweiterung die Karte nur einmal enthält.';
comment on column public.cardmarket_products.expansion is 'Leer, wenn sich der Druck über Name, Version und Erweiterung nicht eindeutig angeben lässt.';
alter table public.cardmarket_products enable row level security;
revoke all on public.cardmarket_products from anon, authenticated;
grant select on public.cardmarket_products to authenticated;
create policy lesen on public.cardmarket_products for select to authenticated using (true);

create view public.cardmarket_lines with (security_invoker = true) as
select v.card_id, v.variant_key, v.finish, p.product_id, p.name, p.attacks, p.version, p.expansion
from public.card_variants v join public.cardmarket_products p on p.product_id = v.cardmarket_product_id;
revoke all on public.cardmarket_lines from anon, authenticated;
grant select on public.cardmarket_lines to authenticated;

-- Binder in der Sicherung
create function public.binders_json(p_user uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('set_id', b.set_id, 'lang', b.lang, 'master', b.master, 'pockets', b.pockets,
                                               'created_at', b.created_at) order by b.created_at, b.set_id, b.lang, b.master), '[]')
  from public.binders b where b.user_id = p_user
$$;

-- Sicherungen von früher enthalten keine Binder, dann bleiben die vorhandenen.
create function public.binders_load(p_binders jsonb, p_replace boolean) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
  if p_binders is null then return; end if;
  if p_replace then delete from public.binders where user_id = auth.uid(); end if;
  insert into public.binders (user_id, set_id, lang, master, pockets, created_at)
  select auth.uid(), r.set_id, coalesce(r.lang, 'de'), coalesce(r.master, true),
         case when r.pockets in (4, 9, 12) then r.pockets else 9 end, least(coalesce(r.created_at, now()), now())
  from jsonb_to_recordset(p_binders) as r(set_id text, lang text, master boolean, pockets int, created_at timestamptz)
  where exists (select 1 from public.sets s where s.id = r.set_id)
  on conflict do nothing;
end $$;

revoke all on function public.binders_json(uuid) from public, anon;
grant execute on function public.binders_json(uuid) to authenticated;
revoke all on function public.binders_load(jsonb, boolean) from public, anon;
grant execute on function public.binders_load(jsonb, boolean) to authenticated;

-- Wie in 0012 werden die Funktionen der Sicherung nur an einzelnen Stellen ergänzt.
do $$
declare
  step record;
  body text;
begin
  for step in select * from (values
    (1, 'public.collection_json(uuid)', '''decks'', public.decks_json(p_user),',
        '''decks'', public.decks_json(p_user), ''binders'', public.binders_json(p_user),'),
    (2, 'public.collection_load(jsonb, boolean)', 'or exists (select 1 from public.decks where user_id = me)',
        'or exists (select 1 from public.decks where user_id = me) or exists (select 1 from public.binders where user_id = me)'),
    (3, 'public.collection_load(jsonb, boolean)', 'skipped := skipped || public.decks_load(p_data -> ''decks'', p_replace);',
        'skipped := skipped || public.decks_load(p_data -> ''decks'', p_replace);' || chr(10)
        || '  perform public.binders_load(p_data -> ''binders'', p_replace);'),
    (4, 'public.make_backups()', 'union select user_id from public.decks',
        'union select user_id from public.decks union select user_id from public.binders')
  ) s(n, fn, old, new) order by n loop
    body := pg_catalog.pg_get_functiondef(step.fn::regprocedure);
    if (length(body) - length(replace(body, step.old, ''))) <> length(step.old) then
      raise exception 'Stelle % in % nicht eindeutig gefunden', step.n, step.fn;
    end if;
    execute replace(body, step.old, step.new);
  end loop;
end $$;
