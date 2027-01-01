-- Neu bei Freunden: die zuletzt hinzugefügten Karten eines Freundes, und Herzen dafür.
-- Wie bei allen Freundesdaten läuft jeder Zugriff über Funktionen und nur bei bestätigter Freigabe.

-- Bis wann ich die neuen Karten dieses Freundes schon gesehen habe (je Zeile: user_id schaut bei friend_id).
alter table public.friend_links add column seen_at timestamptz not null default now();
comment on column public.friend_links.seen_at is 'user_id hat die neuen Karten von friend_id zuletzt zu diesem Zeitpunkt angesehen.';

-- Verschwindet die Karte aus der Sammlung oder endet die Freundschaft, verschwindet auch das Herz.
create table public.card_hearts (
  item_id    uuid not null,
  owner_id   uuid not null,
  user_id    uuid not null,
  created_at timestamptz not null default now(),
  primary key (item_id, user_id),
  foreign key (item_id, owner_id) references public.collection_items (id, user_id) on delete cascade,
  foreign key (user_id, owner_id) references public.friend_links (user_id, friend_id) on delete cascade
);
create index on public.card_hearts (owner_id);
create index on public.card_hearts (user_id, owner_id);
comment on table public.card_hearts is 'Herzen: user_id gefällt eine Karte aus der Sammlung von owner_id.';
-- Kein direkter Zugriff, auch nicht lesend: Alles läuft über die Funktionen.
alter table public.card_hearts enable row level security;
revoke all on public.card_hearts from anon, authenticated;

create index on public.collection_items (user_id, created_at desc);

-- Je Freund höchstens zwölf Karten aus den letzten 30 Tagen (recent), dazu ältere, denen ich ein Herz gegeben habe.
-- unseen: seit meinem letzten Besuch dazugekommen.
create function public.friend_news()
returns table (id uuid, friend_id uuid, card_id text, variant_key text, lang text, quantity int, name text, other_names text[],
               rarity text, image_url text, number text, set_id text, set_name text, abbreviation text, official_count int,
               finish text, subtype text, stamps text[], foil text, size text, price int,
               created_at timestamptz, recent boolean, unseen boolean, hearted boolean)
language sql stable security definer set search_path = '' as $$
  with shown as (
    select n.id, n.user_id, true as recent
    from public.friends_sharing_with_me() f(id)
    cross join lateral (select i.id, i.user_id from public.collection_items i
                        where i.user_id = f.id and i.created_at > now() - interval '30 days'
                        order by i.created_at desc, i.id limit 12) n
    union all
    select h.item_id, h.owner_id, false from public.card_hearts h
    where h.user_id = auth.uid() and h.owner_id in (select public.friends_sharing_with_me())
  ), picked as (select s.id, s.user_id, bool_or(s.recent) as recent from shown s group by 1, 2)
  select v.id, p.user_id, v.card_id, v.variant_key, v.lang, v.quantity, v.name, v.other_names,
         v.rarity, v.image_url, v.number, v.set_id, v.set_name, v.abbreviation, v.official_count,
         v.finish, v.subtype, v.stamps, v.foil, v.size, v.price,
         v.created_at, p.recent, p.recent and v.created_at > l.seen_at,
         exists (select 1 from public.card_hearts h where h.item_id = v.id and h.user_id = auth.uid())
  from picked p
  join public.collection_view v on v.id = p.id
  join public.friend_links l on l.user_id = auth.uid() and l.friend_id = p.user_id
  order by v.created_at desc, v.id
$$;

-- Ich habe die neuen Karten dieses Freundes angesehen.
create function public.friend_seen(p_friend uuid) returns void
language sql volatile security definer set search_path = '' as $$
  update public.friend_links set seen_at = now() where user_id = auth.uid() and friend_id = p_friend
$$;

-- Herz geben oder zurücknehmen. false: Die Karte gibt es nicht mehr, oder sie ist nicht mehr für mich freigegeben.
-- Zurücknehmen geht immer, auch wenn die Freigabe inzwischen endete.
create function public.friend_heart(p_item uuid, p_on boolean) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not coalesce(p_on, false) then
    delete from public.card_hearts where item_id = p_item and user_id = auth.uid();
    return true;
  end if;
  insert into public.card_hearts (item_id, owner_id, user_id)
  select i.id, i.user_id, auth.uid() from public.collection_items i
  where i.id = p_item and i.user_id in (select public.friends_sharing_with_me())
  on conflict (item_id, user_id) do nothing;
  return exists (select 1 from public.card_hearts where item_id = p_item and user_id = auth.uid());
end $$;

-- Herzen für meine eigenen Karten, die neuesten zuerst. Namen und Bilder kennt die App aus friend_list.
create function public.friend_hearts()
returns table (item_id uuid, friend_id uuid)
language sql stable security definer set search_path = '' as $$
  select h.item_id, h.user_id from public.card_hearts h
  where h.owner_id = auth.uid()
  order by h.created_at desc, h.item_id, h.user_id
$$;

do $$
declare f text;
begin
  foreach f in array array['friend_news()', 'friend_seen(uuid)', 'friend_heart(uuid, boolean)', 'friend_hearts()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
