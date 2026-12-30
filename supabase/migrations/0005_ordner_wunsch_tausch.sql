-- Ordner, Wunschliste und Tauschliste. Alles gehört genau einer Person, wie die Sammlung selbst.

alter table public.collection_items
  add column trade_quantity int not null default 0 check (trade_quantity >= 0),
  add unique (id, user_id);
comment on column public.collection_items.trade_quantity is 'So viele der Exemplare sind zum Tauschen vorgemerkt.';

-- Sinkt die Anzahl, sinkt die Zahl der Tauschkarten mit.
create function public.limit_trade_quantity() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.trade_quantity := least(new.trade_quantity, new.quantity);
  return new;
end $$;
create trigger limit_trade_quantity before insert or update on public.collection_items
  for each row execute function public.limit_trade_quantity();

create table public.folders (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  name       text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create unique index on public.folders (user_id, lower(name));

-- user_id steckt in beiden Fremdschlüsseln, so passen Ordner und Karte immer zur selben Person.
create table public.folder_items (
  folder_id uuid not null,
  item_id   uuid not null,
  user_id   uuid not null default auth.uid(),
  primary key (folder_id, item_id),
  foreign key (folder_id, user_id) references public.folders (id, user_id) on delete cascade,
  foreign key (item_id, user_id) references public.collection_items (id, user_id) on delete cascade
);
create index on public.folder_items (item_id);
create index on public.folder_items (user_id);

create table public.wishlist_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  card_id     text not null,
  lang        text not null default 'de',
  variant_key text,
  max_price   int check (max_price > 0),
  note        text,
  created_at  timestamptz not null default now(),
  foreign key (card_id, variant_key) references public.card_variants,
  foreign key (card_id, lang) references public.card_texts,
  unique nulls not distinct (user_id, card_id, lang, variant_key)
);
comment on column public.wishlist_items.variant_key is 'Leer: Die Ausführung ist egal.';
comment on column public.wishlist_items.max_price is 'Wunschpreis in Cent';

-- Ist die Ausführung egal, zählt die günstigste.
create view public.wishlist_view with (security_invoker = true) as
select w.id, w.card_id, w.variant_key, w.lang, w.max_price, w.note, w.created_at,
       t.name, t.rarity, t.image_url,
       c.number, c.sort_number, c.dex_ids,
       s.id as set_id, st.name as set_name, s.official_count, s.release_date,
       v.finish, v.subtype, v.stamps, v.foil, v.size, p.price
from public.wishlist_items w
join public.cards c on c.id = w.card_id
join public.sets s on s.id = c.set_id
join public.card_texts t on t.card_id = w.card_id and t.lang = w.lang
left join public.set_texts st on st.set_id = s.id and st.lang = w.lang
left join public.card_variants v on v.card_id = w.card_id and v.variant_key = w.variant_key
left join lateral (
  select min(q.price) as price from public.variant_prices q
  where q.card_id = w.card_id and (w.variant_key is null or q.variant_key = w.variant_key)
) p on true;

-- Merkt von jeder gewählten Karte alles bis auf p_keep Exemplare zum Tauschen vor.
create function public.mark_for_trade(p_items uuid[], p_keep int) returns void
language sql volatile security invoker set search_path = '' as $$
  update public.collection_items set trade_quantity = greatest(quantity - p_keep, 0) where id = any (p_items)
$$;

do $$
declare t text;
begin
  foreach t in array array['folders', 'folder_items', 'wishlist_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy eigene on public.%I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

revoke all on public.wishlist_view from anon, authenticated;
grant select on public.wishlist_view to authenticated;
revoke all on function public.mark_for_trade(uuid[], int) from public, anon;
grant execute on function public.mark_for_trade(uuid[], int) to authenticated;
revoke all on function public.limit_trade_quantity() from public, anon, authenticated;
