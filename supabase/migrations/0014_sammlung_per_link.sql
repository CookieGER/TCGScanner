-- Sammlung per Link zeigen, auch Leuten ohne Konto. Je Person gibt es höchstens einen Link.
-- Wer den Link hat, sieht die Sammlung. Löschen der Zeile macht ihn sofort ungültig, ein neuer bekommt eine neue Adresse.
-- Fehlt absichtlich in der Sicherung: Ein alter Stand darf keinen abgeschalteten Link wiederbeleben.

create table public.share_links (
  user_id     uuid primary key default auth.uid() references auth.users on delete cascade,
  -- 122 Zufallsbits, so geschrieben, dass sie in eine Adresse passen.
  token       text not null unique default translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=', '-_'),
  name        text check (name = btrim(name) and char_length(name) between 1 and 40),
  show_prices boolean not null default false,
  show_wishes boolean not null default false,
  created_at  timestamptz not null default now()
);
comment on column public.share_links.name is 'Name über der gezeigten Sammlung. Leer: kein Name.';

alter table public.share_links enable row level security;
revoke all on public.share_links from anon, authenticated;
grant select, delete on public.share_links to authenticated;
-- Das Kennwort im Link vergibt nur die Datenbank, sonst könnte jemand ein erratbares setzen.
grant insert (name, show_prices, show_wishes), update (name, show_prices, show_wishes) on public.share_links to authenticated;
create policy eigene on public.share_links for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Das Einzige, was ohne Anmeldung lesbar ist, und nur mit gültigem Link. Sonst kommt null zurück.
-- Jede Angabe steht hier einzeln: Kaufpreis, Kaufdatum, Notiz, Ordner, Wunschpreis, Konto und Zeitpunkt
-- des Eintragens gehören nicht dazu. Ohne show_prices fehlen auch die Preise, nicht erst in der Anzeige.
create function public.shared_collection(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', l.name, 'show_prices', l.show_prices,
    'price_day', case when l.show_prices then (select max(day) from public.price_imports) end,
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', v.name, 'other_names', v.other_names, 'lang', v.lang, 'image_url', v.image_url, 'rarity', v.rarity,
        'number', v.number, 'sort_number', v.sort_number, 'set_id', v.set_id, 'set_name', v.set_name,
        'abbreviation', v.abbreviation, 'official_count', v.official_count, 'release_date', v.release_date,
        'finish', v.finish, 'subtype', v.subtype, 'stamps', v.stamps, 'foil', v.foil, 'size', v.size,
        'condition', v.condition, 'quantity', v.quantity, 'trade_quantity', i.trade_quantity)
        || case when l.show_prices then jsonb_build_object('price', v.price) else '{}' end
        order by v.release_date desc nulls last, v.set_id, v.sort_number nulls last, v.number, v.variant_key), '[]')
      from public.collection_items i join public.collection_view v on v.id = i.id
      where i.user_id = l.user_id),
    'wishes', case when l.show_wishes then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', v.name, 'other_names', v.other_names, 'lang', v.lang, 'image_url', v.image_url, 'rarity', v.rarity,
        'number', v.number, 'sort_number', v.sort_number, 'set_id', v.set_id, 'set_name', v.set_name,
        'abbreviation', v.abbreviation, 'official_count', v.official_count, 'release_date', v.release_date,
        'finish', v.finish, 'subtype', v.subtype, 'stamps', v.stamps, 'foil', v.foil, 'size', v.size)
        || case when l.show_prices then jsonb_build_object('price', v.price) else '{}' end
        order by v.release_date desc nulls last, v.set_id, v.sort_number nulls last, v.number, v.variant_key), '[]')
      from public.wishlist_items w join public.wishlist_view v on v.id = w.id
      where w.user_id = l.user_id) else '[]' end)
  from public.share_links l where l.token = p_token
$$;
revoke all on function public.shared_collection(text) from public, anon, authenticated;
grant execute on function public.shared_collection(text) to anon, authenticated;
