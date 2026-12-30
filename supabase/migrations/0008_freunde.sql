-- Freunde: Wer befreundet ist, kann dem anderen die eigene Sammlung freigeben.
-- Die Zugriffsregeln der Sammlung selbst bleiben unverändert (nur eigene Einträge). Freunde lesen
-- ausschließlich über die Funktionen unten, und die liefern weder Kaufpreis, Kaufdatum und Notiz
-- noch Ordner oder Wunschpreis.
-- Beides fehlt absichtlich in der Sicherung: Ein alter Stand darf keine zurückgenommene Freigabe wiederherstellen.

create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  name    text not null check (name = btrim(name) and char_length(name) between 1 and 40)
);
comment on table public.profiles is 'Name, den Freunde sehen.';
alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
create policy eigene on public.profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Jede Seite hat ihre eigene Zeile. Eine Zeile allein ist eine Anfrage, beide zusammen sind eine Freundschaft.
create table public.friend_links (
  user_id    uuid not null references auth.users on delete cascade,
  friend_id  uuid not null references auth.users on delete cascade,
  shares     boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);
create index on public.friend_links (friend_id);
comment on column public.friend_links.shares is 'user_id gibt friend_id die eigene Sammlung frei. Wirkt erst, wenn beide befreundet sind.';
-- Kein direkter Zugriff, auch nicht lesend: Alles läuft über die Funktionen.
alter table public.friend_links enable row level security;
revoke all on public.friend_links from anon, authenticated;

-- state: friend (befreundet), incoming (fragt mich), outgoing (von mir gefragt).
-- Bei einer eigenen Anfrage steht nur die Adresse da, die man selbst eingegeben hat.
create function public.friend_list()
returns table (friend_id uuid, state text, name text, email text, i_share boolean, shares_with_me boolean)
language sql stable security definer set search_path = '' as $$
  select x.id,
         case when mine.user_id is null then 'incoming' when theirs.user_id is null then 'outgoing' else 'friend' end,
         case when theirs.user_id is not null then coalesce(p.name, 'Ohne Namen') end,
         case when mine.user_id is null or theirs.user_id is null then u.email::text end,
         coalesce(mine.shares, false),
         mine.user_id is not null and coalesce(theirs.shares, false)
  from (select l.friend_id as id from public.friend_links l where l.user_id = auth.uid()
        union select l.user_id from public.friend_links l where l.friend_id = auth.uid()) x
  join auth.users u on u.id = x.id
  left join public.friend_links mine on mine.user_id = auth.uid() and mine.friend_id = x.id
  left join public.friend_links theirs on theirs.user_id = x.id and theirs.friend_id = auth.uid()
  left join public.profiles p on p.user_id = x.id
  order by 3, 4, 1
$$;

-- Fragt eine Person an. Hat sie selbst schon gefragt, sind beide damit befreundet.
create function public.friend_request(p_email text, p_share boolean) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  other uuid;
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  select id into other from auth.users where lower(email) = lower(btrim(p_email)) limit 1;
  if other is null then return 'unknown'; end if;
  if other = me then return 'self'; end if;
  if (select count(*) from public.friend_links
      where (user_id, friend_id) in ((me, other), (other, me))) = 2 then return 'already'; end if;
  insert into public.friend_links (user_id, friend_id, shares) values (me, other, coalesce(p_share, false))
  on conflict (user_id, friend_id) do update set shares = excluded.shares;
  return case when exists (select 1 from public.friend_links where user_id = other and friend_id = me)
              then 'friend' else 'outgoing' end;
end $$;

-- Nimmt eine Anfrage an. false: Sie wurde inzwischen zurückgezogen.
create function public.friend_accept(p_friend uuid, p_share boolean) returns boolean
language sql volatile security definer set search_path = '' as $$
  with added as (
    insert into public.friend_links (user_id, friend_id, shares)
    select auth.uid(), l.user_id, coalesce(p_share, false) from public.friend_links l
    where l.user_id = p_friend and l.friend_id = auth.uid()
    on conflict (user_id, friend_id) do update set shares = excluded.shares
    returning 1)
  select exists (select 1 from added)
$$;

-- Freigabe erteilen oder zurücknehmen. false: Die Freundschaft gibt es nicht mehr.
create function public.friend_share(p_friend uuid, p_share boolean) returns boolean
language sql volatile security definer set search_path = '' as $$
  with changed as (
    update public.friend_links set shares = p_share where user_id = auth.uid() and friend_id = p_friend returning 1)
  select exists (select 1 from changed)
$$;

-- Ablehnen, zurückziehen oder die Freundschaft beenden: Beide Seiten verschwinden, samt Freigaben.
create function public.friend_remove(p_friend uuid) returns void
language sql volatile security definer set search_path = '' as $$
  delete from public.friend_links
  where (user_id = auth.uid() and friend_id = p_friend) or (user_id = p_friend and friend_id = auth.uid())
$$;

-- Einzige Stelle, die entscheidet, wessen Sammlung ich sehen darf.
create function public.friends_sharing_with_me() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select theirs.user_id from public.friend_links theirs
  join public.friend_links mine on mine.user_id = theirs.friend_id and mine.friend_id = theirs.user_id
  where theirs.friend_id = auth.uid() and theirs.shares
$$;

create function public.friend_items(p_friend uuid default null)
returns table (id uuid, friend_id uuid, card_id text, variant_key text, lang text, quantity int, trade_quantity int,
               condition text, name text, other_names text[], rarity text, image_url text, number text, sort_number int,
               set_id text, set_name text, abbreviation text, official_count int, release_date date,
               finish text, subtype text, stamps text[], foil text, size text, price int)
language sql stable security definer set search_path = '' as $$
  select v.id, i.user_id, v.card_id, v.variant_key, v.lang, v.quantity, i.trade_quantity,
         v.condition, v.name, v.other_names, v.rarity, v.image_url, v.number, v.sort_number,
         v.set_id, v.set_name, v.abbreviation, v.official_count, v.release_date,
         v.finish, v.subtype, v.stamps, v.foil, v.size, v.price
  from public.collection_items i join public.collection_view v on v.id = i.id
  where i.user_id in (select public.friends_sharing_with_me()) and (p_friend is null or i.user_id = p_friend)
$$;

create function public.friend_wishes()
returns table (id uuid, friend_id uuid, card_id text, variant_key text, lang text)
language sql stable security definer set search_path = '' as $$
  select w.id, w.user_id, w.card_id, w.variant_key, w.lang from public.wishlist_items w
  where w.user_id in (select public.friends_sharing_with_me())
$$;

do $$
declare f text;
begin
  foreach f in array array['friend_list()', 'friend_request(text, boolean)', 'friend_accept(uuid, boolean)',
                           'friend_share(uuid, boolean)', 'friend_remove(uuid)', 'friends_sharing_with_me()',
                           'friend_items(uuid)', 'friend_wishes()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
