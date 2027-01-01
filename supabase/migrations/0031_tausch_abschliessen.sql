-- Tausch abschließen: Die Karten wechseln in der Datenbank die Seite, ganz oder gar nicht.
-- Allein ändert man nur die eigene Sammlung (trade_complete). Mit einem Freund entsteht zuerst ein Vorschlag
-- (trade_propose), und erst wenn der Freund zustimmt (trade_accept), ändern sich beide Sammlungen.
-- Die Zugriffsregel der Sammlung bleibt „nur eigene Einträge“.

-- Vor jedem Tausch entsteht eine Sicherung, je Person bleiben davon die letzten fünf.
alter table public.collection_backups drop constraint collection_backups_reason_check;
alter table public.collection_backups add constraint collection_backups_reason_check
  check (reason in ('daily', 'before_load', 'before_trade'));
comment on column public.collection_backups.reason is
  'daily: täglicher Lauf. before_load: unmittelbar vor einem Import oder Wiederherstellen. before_trade: vor einem Tausch.';

-- Endet die Freundschaft, verschwinden auch die Vorschläge.
create table public.trades (
  id         uuid primary key,
  user_id    uuid not null,
  friend_id  uuid not null,
  state      text not null default 'open' check (state in ('open', 'done', 'declined')),
  give       jsonb not null,
  get        jsonb not null,
  cost       boolean not null,
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  foreign key (user_id, friend_id) references public.friend_links (user_id, friend_id) on delete cascade
);
create index on public.trades (user_id, friend_id);
create index on public.trades (friend_id);
comment on table public.trades is 'Tauschvorschläge. user_id schlägt vor, friend_id entscheidet. Angenommene und abgelehnte bleiben, bis user_id sie ausblendet.';
comment on column public.trades.give is 'Karten, die user_id abgibt (Format von trade_side).';
comment on column public.trades.cost is 'user_id möchte den Tauschwert als Kaufpreis eintragen.';
comment on column public.trades.handled_at is 'Den jetzigen Stand (Vorschlag oder Antwort) per Mitteilung gemeldet, oder es gab kein Gerät dafür.';
-- Kein direkter Zugriff, auch nicht lesend: Alles läuft über die Funktionen.
alter table public.trades enable row level security;
revoke all on public.trades from anon, authenticated;

-- Prüft eine Seite des Tauschs und lässt nur bekannte Felder durch.
-- item_id: Eintrag in der Sammlung, aus der die Karte kommt. Leer: aus dem Katalog gewählt, es wird nirgends etwas abgezogen.
create function public.trade_side(p_lines jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) > 200
     or exists (select 1 from jsonb_to_recordset(p_lines) as r(card_id text, variant_key text, lang text, condition text, quantity int, price int)
                where card_id is null or variant_key is null or lang is null or coalesce(quantity, 0) not between 1 and 99999 or price < 0
                   or coalesce(condition, '') not in ('MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO')) then
    raise exception 'Der Tausch enthält ungültige Angaben.';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(r)), '[]')
          from jsonb_to_recordset(p_lines) as r(item_id uuid, card_id text, variant_key text, lang text, condition text, quantity int, price int));
end $$;

-- Bricht ab, wenn jemand nicht (mehr) alle Karten hat, die er abgeben soll.
create function public.trade_check(p_user uuid, p_out jsonb) returns void
language plpgsql stable set search_path = '' as $$
declare missing text;
begin
  select string_agg(distinct t.name, ', ') into missing
  from (select card_id, variant_key, lang, condition, sum(quantity) as n
        from jsonb_to_recordset(p_out) as r(item_id uuid, card_id text, variant_key text, lang text, condition text, quantity int)
        where item_id is not null group by 1, 2, 3, 4) l
  join public.card_texts t on t.card_id = l.card_id and t.lang = l.lang
  where l.n > coalesce((select sum(i.quantity) from public.collection_items i
                        where i.user_id = p_user and i.card_id = l.card_id and i.variant_key = l.variant_key
                          and i.lang = l.lang and i.condition = l.condition), 0);
  if missing is not null then
    raise exception using errcode = 'TR001', message = 'Nicht mehr oder nicht oft genug in der Sammlung: ' || missing;
  end if;
end $$;

-- Tauscht die Karten in einer Sammlung aus. Vorher trade_check aufrufen.
create function public.trade_move(p_user uuid, p_out jsonb, p_in jsonb, p_cost boolean) returns void
language plpgsql volatile set search_path = '' as $$
declare
  l record;
  i record;
  rest int;
  cost int;
  bought date;
  same uuid;
begin
  for l in select * from jsonb_to_recordset(p_out) as r(item_id uuid, card_id text, variant_key text, lang text, condition text, quantity int)
           where item_id is not null loop
    rest := l.quantity;
    -- Zuerst der gewählte Eintrag, dann gleiche Karten, die zum Tauschen vorgemerkt sind.
    for i in select c.id, c.quantity from public.collection_items c
             where c.user_id = p_user and c.card_id = l.card_id and c.variant_key = l.variant_key and c.lang = l.lang and c.condition = l.condition
             order by c.id = l.item_id desc, c.trade_quantity > 0 desc, c.created_at, c.id for update loop
      exit when rest = 0;
      if i.quantity <= rest then
        delete from public.collection_items where id = i.id;
        rest := rest - i.quantity;
      else
        update public.collection_items set quantity = quantity - rest, trade_quantity = greatest(trade_quantity - rest, 0) where id = i.id;
        rest := 0;
      end if;
    end loop;
    -- Seit trade_check kann ein anderes Gerät etwas gelöscht haben.
    if rest > 0 then
      raise exception using errcode = 'TR001', message = 'Die Sammlung hat sich gerade geändert. Versuche es noch einmal.';
    end if;
  end loop;

  for l in select * from jsonb_to_recordset(p_in) as r(card_id text, variant_key text, lang text, condition text, quantity int, price int) loop
    cost := case when p_cost then l.price end;
    bought := case when cost is not null then (now() at time zone 'Europe/Berlin')::date end;
    -- Eine neue Karte erfüllt den passenden Wunsch, wie beim Hinzufügen von Hand.
    delete from public.wishlist_items w where w.user_id = p_user and w.card_id = l.card_id and w.lang = l.lang
      and (w.variant_key is null or w.variant_key = l.variant_key);
    select c.id into same from public.collection_items c
    where c.user_id = p_user and c.card_id = l.card_id and c.variant_key = l.variant_key and c.lang = l.lang and c.condition = l.condition
      and (c.purchase_price, c.purchase_date, c.note) is not distinct from (cost, bought, null::text)
      and not exists (select 1 from public.folder_items f where f.item_id = c.id)
    order by c.created_at, c.id limit 1;
    if same is not null then
      update public.collection_items set quantity = quantity + l.quantity where id = same;
    else
      insert into public.collection_items (user_id, card_id, variant_key, lang, condition, quantity, purchase_price, purchase_date)
      values (p_user, l.card_id, l.variant_key, l.lang, l.condition, l.quantity, cost, bought);
    end if;
  end loop;
end $$;

-- Derselbe Schlüssel wie in collection_load: Import und Tausch derselben Person laufen nacheinander.
create function public.trade_lock(p_users uuid[]) returns void
language plpgsql volatile set search_path = '' as $$
declare u uuid;
begin
  for u in select distinct x from unnest(p_users) x order by x loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text, 6));
  end loop;
end $$;

-- false: Diese Sicherung gibt es schon, der Tausch ist also bereits eingetragen.
create function public.trade_backup(p_user uuid, p_id uuid) returns boolean
language plpgsql volatile set search_path = '' as $$
begin
  insert into public.collection_backups (id, user_id, reason, data) values (p_id, p_user, 'before_trade', public.collection_json(p_user))
  on conflict (id) do nothing;
  if not found then return false; end if;
  delete from public.collection_backups where user_id = p_user and reason = 'before_trade' and id <> p_id and id not in (
    select b.id from public.collection_backups b where b.user_id = p_user and b.reason = 'before_trade' and b.id <> p_id
    order by b.created_at desc limit 4);
  return true;
end $$;

-- Ändert nur die eigene Sammlung. p_id vergibt die App: Kommt dieselbe Anfrage nach einem Netzfehler noch einmal, zählt sie nicht doppelt.
create function public.trade_complete(p_id uuid, p_give jsonb, p_get jsonb, p_cost boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  give jsonb := public.trade_side(p_give);
  get jsonb := public.trade_side(p_get);
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  perform public.trade_lock(array[me]);
  if not public.trade_backup(me, p_id) then return; end if;
  perform public.trade_check(me, give);
  perform public.trade_move(me, give, get, coalesce(p_cost, false));
end $$;

-- Schlägt einem Freund einen Tausch vor. An den Sammlungen ändert das noch nichts.
create function public.trade_propose(p_id uuid, p_friend uuid, p_give jsonb, p_get jsonb, p_cost boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  give jsonb := public.trade_side(p_give);
  get jsonb := public.trade_side(p_get);
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  if (select count(*) from public.friend_links where (user_id, friend_id) in ((me, p_friend), (p_friend, me))) <> 2 then
    raise exception using errcode = 'TR001', message = 'Ihr seid nicht mehr befreundet.';
  end if;
  if jsonb_array_length(give) + jsonb_array_length(get) = 0 then raise exception 'Der Tausch ist leer.'; end if;
  perform public.trade_check(me, give);
  -- Ob der Freund eine Karte hat, darf nur erfahren, wer seine Sammlung sehen darf.
  if exists (select 1 from jsonb_array_elements(get) l where l ->> 'item_id' is not null) then
    if p_friend not in (select public.friends_sharing_with_me()) then
      raise exception using errcode = 'TR001', message = 'Die Sammlung ist nicht mehr für dich freigegeben.';
    end if;
    perform public.trade_check(p_friend, get);
  end if;
  if (select count(*) from public.trades where user_id = me and friend_id = p_friend and state = 'open') >= 20 then
    raise exception using errcode = 'TR001', message = 'Es warten schon 20 Vorschläge auf eine Antwort.';
  end if;
  insert into public.trades (id, user_id, friend_id, give, get, cost) values (p_id, me, p_friend, give, get, coalesce(p_cost, false))
  on conflict (id) do nothing;
end $$;

-- Der Freund stimmt zu, beide Sammlungen ändern sich gemeinsam. false: Den Vorschlag gibt es nicht mehr.
create function public.trade_accept(p_trade uuid, p_cost boolean) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t public.trades;
begin
  select * into t from public.trades where id = p_trade and friend_id = me and state = 'open' for update;
  if not found then return false; end if;
  perform public.trade_lock(array[me, t.user_id]);
  perform public.trade_check(me, t.get);
  perform public.trade_check(t.user_id, t.give);
  perform public.trade_backup(me, gen_random_uuid());
  perform public.trade_backup(t.user_id, gen_random_uuid());
  perform public.trade_move(me, t.get, t.give, coalesce(p_cost, false));
  perform public.trade_move(t.user_id, t.give, t.get, t.cost);
  update public.trades set state = 'done', handled_at = null where id = t.id;
  return true;
end $$;

create function public.trade_decline(p_trade uuid) returns boolean
language sql volatile security definer set search_path = '' as $$
  with changed as (
    update public.trades set state = 'declined', handled_at = null where id = p_trade and friend_id = auth.uid() and state = 'open' returning 1)
  select exists (select 1 from changed)
$$;

-- Zurückziehen (p_open) oder eine Antwort ausblenden. false: Der Freund hat inzwischen geantwortet.
create function public.trade_remove(p_trade uuid, p_open boolean) returns boolean
language sql volatile security definer set search_path = '' as $$
  with removed as (
    delete from public.trades where id = p_trade and user_id = auth.uid() and (state = 'open') = p_open returning 1)
  select exists (select 1 from removed)
$$;

-- Karten eines Vorschlags mit allem, was die App zum Anzeigen braucht.
create function public.trade_cards(p_lines jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'listed', l ->> 'item_id' is not null, 'card_id', c.id, 'variant_key', v.variant_key, 'lang', t.lang, 'condition', l ->> 'condition',
           'quantity', (l ->> 'quantity')::int, 'price', (l ->> 'price')::int,
           'name', t.name, 'other_names', t.other_names, 'rarity', t.rarity, 'image_url', t.image_url, 'number', c.number,
           'set_id', s.id, 'set_name', st.name, 'abbreviation', s.abbreviation, 'official_count', s.official_count,
           'finish', v.finish, 'subtype', v.subtype, 'stamps', v.stamps, 'foil', v.foil, 'size', v.size) order by n), '[]')
  from jsonb_array_elements(p_lines) with ordinality x(l, n)
  join public.cards c on c.id = l ->> 'card_id'
  join public.sets s on s.id = c.set_id
  join public.card_texts t on t.card_id = c.id and t.lang = l ->> 'lang'
  left join public.set_texts st on st.set_id = s.id and st.lang = t.lang
  join public.card_variants v on v.card_id = c.id and v.variant_key = l ->> 'variant_key'
$$;

-- Vorschläge an mich und von mir, immer aus meiner Sicht: give gebe ich ab, get bekomme ich.
create function public.trade_list()
returns table (id uuid, friend_id uuid, mine boolean, state text, created_at timestamptz, give jsonb, get jsonb)
language sql stable security definer set search_path = '' as $$
  select t.id, case when o.mine then t.friend_id else t.user_id end, o.mine, t.state, t.created_at,
         public.trade_cards(case when o.mine then t.give else t.get end), public.trade_cards(case when o.mine then t.get else t.give end)
  from public.trades t cross join lateral (select t.user_id = auth.uid() as mine) o
  where t.user_id = auth.uid() or (t.friend_id = auth.uid() and t.state = 'open')
  order by t.created_at desc, t.id
$$;

do $$
declare f text;
begin
  foreach f in array array['trade_side(jsonb)', 'trade_check(uuid, jsonb)', 'trade_move(uuid, jsonb, jsonb, boolean)', 'trade_lock(uuid[])',
                           'trade_backup(uuid, uuid)', 'trade_cards(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['trade_complete(uuid, jsonb, jsonb, boolean)', 'trade_propose(uuid, uuid, jsonb, jsonb, boolean)',
                           'trade_accept(uuid, boolean)', 'trade_decline(uuid)', 'trade_remove(uuid, boolean)', 'trade_list()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
