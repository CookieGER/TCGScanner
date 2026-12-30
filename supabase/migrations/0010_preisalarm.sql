-- Preisalarm: Wunschpreis erreicht oder Karte aus der Sammlung stark gestiegen.
-- make_price_alerts läuft einmal am Tag nach dem Preisabruf, sync.py verschickt die Mitteilungen.

-- Schlüsselpaar, mit dem sich der Versand bei Apple und Google ausweist. sync.py legt es beim ersten Lauf an.
-- Es liegt im Schema sync, das über die Web-Schnittstelle nicht erreichbar ist.
create schema if not exists sync;
create table sync.push_keys (
  only_one    boolean primary key default true check (only_one),
  public_key  text not null,
  private_key text not null
);
alter table sync.push_keys enable row level security;
revoke all on sync.push_keys from public, anon, authenticated;
create function public.push_key() returns text
language sql stable security definer set search_path = '' as $$ select public_key from sync.push_keys $$;

-- Ein Eintrag je Gerät. Kein direkter Zugriff, die Adresse ist ein Geheimnis des Geräts.
-- Erlaubt sind nur die Dienste der Browser, sonst ließe sich der Versand auf fremde Server lenken.
create table public.push_devices (
  endpoint   text primary key constraint push_service check (char_length(endpoint) < 2000 and endpoint ~
    '^https://([a-z0-9-]+\.)+(push\.apple\.com|googleapis\.com|google\.com|services\.mozilla\.com|notify\.windows\.com)/'),
  user_id    uuid not null references auth.users on delete cascade,
  p256dh     text not null check (char_length(p256dh) < 200),
  auth       text not null check (char_length(auth) < 100),
  created_at timestamptz not null default now()
);
create index on public.push_devices (user_id);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from anon, authenticated;

-- Meldet sich auf einem Gerät jemand anderes an, gehört es ab dann dieser Person.
create function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  insert into public.push_devices (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
create function public.push_unsubscribe(p_endpoint text) returns void
language sql volatile security definer set search_path = '' as $$
  delete from public.push_devices where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- Ohne Zeile gelten die Vorgaben.
create table public.alert_settings (
  user_id      uuid primary key default auth.uid() references auth.users on delete cascade,
  wishes       boolean not null default true,
  rise_percent int default 25 check (rise_percent between 5 and 1000)
);
comment on column public.alert_settings.rise_percent is 'Anstieg innerhalb einer Woche, ab dem gemeldet wird. Leer: aus.';

create table public.price_alerts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users on delete cascade,
  kind        text not null check (kind in ('wish', 'rise')),
  card_id     text not null,
  lang        text not null,
  variant_key text,
  day         date not null,
  price       int  not null,
  reference   int  not null,
  since       date,
  created_at  timestamptz not null default now(),
  handled_at  timestamptz,
  foreign key (card_id, variant_key) references public.card_variants,
  foreign key (card_id, lang) references public.card_texts
);
create index on public.price_alerts (user_id, card_id);
comment on column public.price_alerts.reference is 'wish: der Wunschpreis. rise: der Preis am Tag since.';
comment on column public.price_alerts.handled_at is 'Verschickt, oder es gab kein Gerät dafür.';

do $$
declare t text;
begin
  foreach t in array array['alert_settings', 'price_alerts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('create policy eigene on public.%I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;
grant select, insert, update on public.alert_settings to authenticated;
grant select on public.price_alerts to authenticated;

create view public.price_alert_view with (security_invoker = true) as
select a.id, a.user_id, a.kind, a.card_id, a.lang, a.variant_key, a.day, a.price, a.reference, a.since, a.created_at, a.handled_at,
       t.name, t.other_names, t.rarity, t.image_url, c.number, s.id as set_id, st.name as set_name, s.abbreviation, s.official_count,
       v.finish, v.subtype, v.stamps, v.foil, v.size
from public.price_alerts a
join public.cards c on c.id = a.card_id
join public.sets s on s.id = c.set_id
join public.card_texts t on t.card_id = a.card_id and t.lang = a.lang
left join public.set_texts st on st.set_id = s.id and st.lang = a.lang
left join public.card_variants v on v.card_id = a.card_id and v.variant_key = a.variant_key;
revoke all on public.price_alert_view from anon, authenticated;
grant select on public.price_alert_view to authenticated;

-- Ist die Ausführung egal, zählt die günstigste (wie in wishlist_view).
create function public.wish_price(p_card_id text, p_variant_key text) returns int
language sql stable security invoker set search_path = '' as $$
  select min(price) from public.variant_prices
  where card_id = p_card_id and (p_variant_key is null or variant_key = p_variant_key)
$$;

-- reached merkt sich, dass der Wunschpreis schon gemeldet ist. Ist er beim Eintragen bereits
-- erreicht, zeigt das die App sofort, eine Mitteilung wäre überflüssig.
alter table public.wishlist_items add column reached boolean not null default false;
create function public.wish_reached() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.reached := coalesce(public.wish_price(new.card_id, new.variant_key) <= new.max_price, false);
  return new;
end $$;
create trigger wish_reached before insert or update of card_id, variant_key, max_price on public.wishlist_items
  for each row execute function public.wish_reached();
update public.wishlist_items set max_price = max_price where max_price is not null;

create function public.make_price_alerts() returns int
language plpgsql volatile security invoker set search_path = '' set jit = off as $$
declare
  today date := (select max(day) from public.price_imports);
  made int;
  more int;
begin
  if today is null or today < current_date - 4 then return 0; end if;

  -- Erst wenn der Preis 5 % über dem Wunsch lag, zählt ein erneutes Erreichen. Sonst käme bei jedem Pendeln eine Mitteilung.
  update public.wishlist_items set reached = false
  where reached and max_price is not null and public.wish_price(card_id, variant_key) > max_price * 1.05;

  with met as (
    update public.wishlist_items w set reached = true
    from (select id, public.wish_price(card_id, variant_key) as price from public.wishlist_items
          where not reached and max_price is not null) p
    where w.id = p.id and p.price <= w.max_price
    returning w.user_id, w.card_id, w.lang, w.variant_key, p.price, w.max_price
  )
  insert into public.price_alerts (user_id, kind, card_id, lang, variant_key, day, price, reference)
  select m.user_id, 'wish', m.card_id, m.lang, m.variant_key, today, m.price, m.max_price
  from met m left join public.alert_settings s on s.user_id = m.user_id
  where coalesce(s.wishes, true);
  get diagnostics made = row_count;

  -- Verglichen wird mit dem Preis vor einer Woche. Wurde die Karte seitdem schon gemeldet, zählt der
  -- gemeldete Preis, falls er höher ist. Unter 2 € Anstieg ist es bei billigen Karten nur Rauschen.
  insert into public.price_alerts (user_id, kind, card_id, lang, variant_key, day, price, reference, since)
  select o.user_id, 'rise', o.card_id, o.lang, o.variant_key, today, p.price, b.price, b.day
  from (select distinct on (user_id, card_id, variant_key) user_id, card_id, variant_key, lang
        from public.collection_items order by user_id, card_id, variant_key, array_position(array['de', 'en', 'ja'], lang)) o
  left join public.alert_settings s on s.user_id = o.user_id
  cross join lateral (select case when s.user_id is null then 25 else s.rise_percent end as percent) r
  cross join lateral (select x.price from public.variant_prices x
                      where x.card_id = o.card_id and x.variant_key = o.variant_key and x.price is not null) p
  cross join lateral (
    select q.price, q.day from (
      (select d.price, greatest(d.day, today - 7) as day from public.variant_price_days d
       where d.card_id = o.card_id and d.variant_key = o.variant_key and d.price is not null
       -- Vor einer Woche, ersatzweise der älteste bekannte Preis.
       order by d.day <= today - 7 desc, case when d.day <= today - 7 then d.day end desc, d.day limit 1)
      union all
      select a.price, a.day from public.price_alerts a
      where a.user_id = o.user_id and a.card_id = o.card_id and a.variant_key = o.variant_key
        and a.kind = 'rise' and a.day > today - 7) q
    order by q.price desc, q.day desc limit 1) b
  where r.percent is not null and p.price - b.price >= 200 and p.price * 100::bigint >= b.price * (100 + r.percent)::bigint;
  get diagnostics more = row_count;

  delete from public.price_alerts where created_at < now() - interval '90 days';
  return made + more;
end $$;

do $$
declare f text;
begin
  foreach f in array array['push_key()', 'push_subscribe(text, text, text)', 'push_unsubscribe(text)', 'wish_price(text, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.wish_reached() from public, anon, authenticated;
revoke all on function public.make_price_alerts() from public, anon, authenticated;
