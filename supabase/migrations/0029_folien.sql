-- Bilder, auf denen die Folie einer Lorcana-Karte weiß ist. Die App legt den Glanz damit an die richtige Stelle.
create table public.foil_masks (
  card_id text not null references public.cards,
  lang    text not null,
  url     text not null,
  primary key (card_id, lang)
);
alter table public.foil_masks enable row level security;
revoke all on public.foil_masks from anon, authenticated;
grant select on public.foil_masks to authenticated;
create policy lesen on public.foil_masks for select to authenticated using (true);
