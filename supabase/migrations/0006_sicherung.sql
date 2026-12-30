-- Sicherungen der Sammlung: als Datei zum Herunterladen, täglich automatisch in der Datenbank,
-- und der Weg zurück. Auch der Import aus anderen Apps läuft über collection_load.

create table public.collection_backups (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  reason     text not null default 'daily' check (reason in ('daily', 'before_load')),
  data       jsonb not null check (data ->> 'format' = 'kartensammlung'),
  cards      int generated always as ((data ->> 'cards')::int) stored
);
create index on public.collection_backups (user_id, created_at desc);
comment on column public.collection_backups.reason is
  'daily: täglicher Lauf. before_load: Stand unmittelbar vor einem Import oder Wiederherstellen.';

alter table public.collection_backups enable row level security;
revoke all on public.collection_backups from anon, authenticated;
grant select, insert on public.collection_backups to authenticated;
create policy lesen on public.collection_backups for select to authenticated using (user_id = (select auth.uid()));
create policy anlegen on public.collection_backups for insert to authenticated with check (user_id = (select auth.uid()));

-- Name, Set und Ausführung stehen nur dabei, damit die Datei auch ohne diese Datenbank lesbar bleibt.
-- Die Reihenfolge ist fest, sonst sähe ein unveränderter Stand jedes Mal anders aus.
create function public.collection_json(p_user uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'format', 'kartensammlung', 'version', 1,
    'cards', (select coalesce(sum(quantity), 0) from public.collection_items where user_id = p_user),
    'folders', (select coalesce(jsonb_agg(jsonb_build_object('name', f.name, 'created_at', f.created_at)
                                          order by f.created_at, lower(f.name)), '[]')
                from public.folders f where f.user_id = p_user),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'card_id', i.card_id, 'variant_key', i.variant_key, 'lang', i.lang, 'quantity', i.quantity,
                'condition', i.condition, 'purchase_price', i.purchase_price, 'purchase_date', i.purchase_date,
                'note', i.note, 'trade_quantity', i.trade_quantity, 'created_at', i.created_at,
                'folders', (select coalesce(jsonb_agg(f.name order by f.created_at, lower(f.name)), '[]')
                            from public.folder_items l join public.folders f on f.id = l.folder_id where l.item_id = i.id),
                'name', t.name, 'number', c.number, 'set_name', st.name, 'finish', v.finish)
                order by i.created_at, i.card_id, i.variant_key, i.lang, i.condition, i.quantity, i.id), '[]')
              from public.collection_items i
              join public.cards c on c.id = i.card_id
              join public.card_texts t on t.card_id = i.card_id and t.lang = i.lang
              join public.card_variants v on v.card_id = i.card_id and v.variant_key = i.variant_key
              left join public.set_texts st on st.set_id = c.set_id and st.lang = i.lang
              where i.user_id = p_user),
    'wishes', (select coalesce(jsonb_agg(jsonb_build_object(
                 'card_id', w.card_id, 'variant_key', w.variant_key, 'lang', w.lang, 'max_price', w.max_price,
                 'note', w.note, 'created_at', w.created_at, 'name', t.name, 'number', c.number)
                 order by w.created_at, w.card_id, w.lang, w.variant_key), '[]')
               from public.wishlist_items w
               join public.cards c on c.id = w.card_id
               join public.card_texts t on t.card_id = w.card_id and t.lang = w.lang
               where w.user_id = p_user))
$$;

-- Spielt Daten im Format von collection_json ein, ganz oder gar nicht.
-- p_replace = true ersetzt den bisherigen Stand, false ergänzt ihn: Gleiche Einträge in gleichen
-- Ordnern werden zusammengezählt. Vorher entsteht immer eine Sicherung.
-- Karten, die der Katalog nicht (mehr) kennt, bleiben draußen und werden gemeldet.
create function public.collection_load(p_data jsonb, p_replace boolean) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
  skipped jsonb;
  loaded int;
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  if p_data ->> 'format' is distinct from 'kartensammlung' or (p_data ->> 'version')::int is distinct from 1 then
    raise exception 'Unbekanntes Dateiformat';
  end if;
  -- Zwei gleichzeitige Läufe derselben Person nacheinander ausführen.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(me::text, 6));

  if exists (select 1 from public.collection_items where user_id = me)
     or exists (select 1 from public.wishlist_items where user_id = me)
     or exists (select 1 from public.folders where user_id = me) then
    insert into public.collection_backups (user_id, reason, data) values (me, 'before_load', public.collection_json(me));
  end if;
  if p_replace then
    delete from public.collection_items where user_id = me;
    delete from public.wishlist_items where user_id = me;
    delete from public.folders where user_id = me;
  end if;

  drop table if exists pg_temp.load_items;
  create temp table load_items on commit drop as
  select gen_random_uuid() as id, r.card_id, k.variant_key, coalesce(r.lang, 'de') as lang, r.quantity,
         coalesce(r.condition, 'NM') as condition, r.purchase_price, r.purchase_date,
         nullif(btrim(r.note), '') as note, coalesce(r.trade_quantity, 0) as trade_quantity,
         least(coalesce(r.created_at, now()), now()) as created_at, r.name, r.number, r.set_name,
         (select coalesce(array_agg(distinct lower(btrim(left(btrim(n), 40))) order by lower(btrim(left(btrim(n), 40)))), '{}')
          from unnest(r.folders) n where btrim(n) <> '') as folders,
         k.variant_key is not null and t.card_id is not null as known
  from jsonb_to_recordset(coalesce(p_data -> 'items', '[]')) as r(
    card_id text, variant_key text, lang text, quantity int, condition text, purchase_price int, purchase_date date,
    note text, trade_quantity int, created_at timestamptz, folders text[], finish text, name text, number text, set_name text)
  -- Hat sich der Schlüssel der Ausführung geändert, zählt die einzige mit gleicher Oberfläche.
  left join lateral (
    select v.variant_key from public.card_variants v where v.card_id = r.card_id and v.variant_key = r.variant_key
    union all
    select min(v.variant_key) from public.card_variants v where v.card_id = r.card_id and v.finish = r.finish
      and not exists (select 1 from public.card_variants x where x.card_id = r.card_id and x.variant_key = r.variant_key)
    having count(*) = 1
  ) k on true
  left join public.card_texts t on t.card_id = r.card_id and t.lang = coalesce(r.lang, 'de');

  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'number', number, 'set_name', set_name,
                                               'card_id', card_id, 'quantity', quantity)), '[]')
  into skipped from load_items where not known;
  delete from load_items where not known;
  select coalesce(sum(quantity), 0) into loaded from load_items;

  insert into public.folders (user_id, name, created_at)
  select distinct on (lower(name)) me, name, created_at
  from (select btrim(left(btrim(f ->> 'name'), 40)) as name, least(coalesce((f ->> 'created_at')::timestamptz, now()), now()) as created_at
        from jsonb_array_elements(coalesce(p_data -> 'folders', '[]')) f) n
  where name <> '' order by lower(name), created_at
  on conflict (user_id, lower(name)) do nothing;

  if not p_replace then
    -- Eine neue Karte erfüllt den passenden Wunsch, wie beim Hinzufügen von Hand.
    delete from public.wishlist_items w using load_items l
    where w.user_id = me and w.card_id = l.card_id and w.lang = l.lang
      and (w.variant_key is null or w.variant_key = l.variant_key);

    drop table if exists pg_temp.load_same;
    create temp table load_same on commit drop as
    select distinct on (l.id) l.id, i.id as item_id, l.quantity, l.trade_quantity
    from load_items l
    join public.collection_items i on i.user_id = me and i.card_id = l.card_id and i.variant_key = l.variant_key
      and i.lang = l.lang and i.condition = l.condition
      and (i.purchase_price, i.purchase_date, i.note) is not distinct from (l.purchase_price, l.purchase_date, l.note)
      and l.folders = (select coalesce(array_agg(lower(f.name) order by lower(f.name)), '{}')
                       from public.folder_items x join public.folders f on f.id = x.folder_id where x.item_id = i.id)
    order by l.id, i.created_at, i.id;
    update public.collection_items i
    set quantity = i.quantity + s.quantity, trade_quantity = i.trade_quantity + s.trade_quantity
    from (select item_id, sum(quantity)::int as quantity, sum(trade_quantity)::int as trade_quantity
          from load_same group by item_id) s
    where i.id = s.item_id and i.user_id = me;
    delete from load_items where id in (select id from load_same);
  end if;

  insert into public.collection_items (id, user_id, card_id, variant_key, lang, quantity, condition,
                                       purchase_price, purchase_date, note, trade_quantity, created_at)
  select id, me, card_id, variant_key, lang, quantity, condition,
         purchase_price, purchase_date, note, trade_quantity, created_at from load_items;
  insert into public.folder_items (folder_id, item_id, user_id)
  select f.id, l.id, me from load_items l join public.folders f on f.user_id = me and lower(f.name) = any (l.folders);

  insert into public.wishlist_items (user_id, card_id, lang, variant_key, max_price, note, created_at)
  select me, w.card_id, coalesce(w.lang, 'de'), w.variant_key, w.max_price, nullif(btrim(w.note), ''),
         least(coalesce(w.created_at, now()), now())
  from jsonb_to_recordset(coalesce(p_data -> 'wishes', '[]')) as w(
    card_id text, lang text, variant_key text, max_price int, note text, created_at timestamptz)
  where exists (select 1 from public.card_texts t where t.card_id = w.card_id and t.lang = coalesce(w.lang, 'de'))
    and (w.variant_key is null or exists (
      select 1 from public.card_variants v where v.card_id = w.card_id and v.variant_key = w.variant_key))
  on conflict do nothing;

  return jsonb_build_object('cards', loaded, 'skipped', skipped);
end $$;

-- Täglicher Lauf (tools/data/sync.py backup): sichert jede Sammlung, die sich geändert hat.
-- Es bleiben alle Stände der letzten 30 Tage, danach der letzte jedes Monats für ein Jahr.
-- Der jeweils neueste Stand bleibt immer.
create function public.make_backups() returns int
language plpgsql volatile security invoker set search_path = '' as $$
declare made int;
begin
  insert into public.collection_backups (user_id, data)
  select u.user_id, u.data
  from (select o.user_id, public.collection_json(o.user_id) as data
        from (select user_id from public.collection_items union select user_id from public.wishlist_items
              union select user_id from public.folders) o) u
  where u.data is distinct from (select b.data from public.collection_backups b where b.user_id = u.user_id
                                 order by b.created_at desc limit 1);
  get diagnostics made = row_count;
  delete from public.collection_backups b using (
    select id, row_number() over (partition by user_id order by created_at desc) as newest,
           row_number() over (partition by user_id, date_trunc('month', created_at) order by created_at desc) as in_month
    from public.collection_backups) r
  where r.id = b.id and r.newest > 1 and b.created_at < now() - interval '30 days'
    and (r.in_month > 1 or b.created_at < now() - interval '1 year');
  return made;
end $$;

revoke all on function public.collection_json(uuid) from public, anon;
grant execute on function public.collection_json(uuid) to authenticated;
revoke all on function public.collection_load(jsonb, boolean) from public, anon;
grant execute on function public.collection_load(jsonb, boolean) to authenticated;
revoke all on function public.make_backups() from public, anon, authenticated;
