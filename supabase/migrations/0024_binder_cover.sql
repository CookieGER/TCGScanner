-- Eigene Cover für Set-Binder. Die Farbe gilt immer, darauf liegt höchstens eines: Emoji, Kartenmotiv oder Foto.
-- Ohne Angabe zeigt die App wie bisher die wertvollste eigene Karte des Sets.
alter table public.binders
  add column color text check (color in ('schwarz', 'rot', 'orange', 'gruen', 'tuerkis', 'violett', 'rosa')),
  add column emoji text check (char_length(emoji) <= 16),
  add column cover_card text references public.cards on delete set null,
  add column photo uuid,
  add constraint ein_cover check (num_nonnulls(emoji, cover_card, photo) <= 1);
comment on column public.binders.color is 'null: Blau';
comment on column public.binders.emoji is 'Leer (nicht null): nur die Farbe, ohne Emoji.';
comment on column public.binders.photo is 'Nummer in binder_photos. Fehlt das Foto dort, gilt der Binder als ohne Cover.';

-- Fotos stehen getrennt, damit die Liste der Binder klein bleibt und die nächtlichen Sicherungen sie nicht
-- jedes Mal mitspeichern. Die App verkleinert sie vor dem Hochladen auf 273 × 384 Punkte.
create table public.binder_photos (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id      uuid not null,
  data    text not null check (char_length(data) <= 100000 and data ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$'),
  primary key (user_id, id)
);
alter table public.binder_photos enable row level security;
revoke all on public.binder_photos from anon, authenticated;
grant select, insert, delete on public.binder_photos to authenticated;
create policy eigene on public.binder_photos for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Die Sicherung nennt vom Foto nur die Nummer. In die Datei, die man selbst speichert, legt die App die Fotos dazu.
create or replace function public.binders_json(p_user uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('set_id', b.set_id, 'lang', b.lang, 'master', b.master, 'pockets', b.pockets,
                                               'created_at', b.created_at)
                            || jsonb_strip_nulls(jsonb_build_object('color', b.color, 'emoji', b.emoji, 'cover_card', b.cover_card, 'photo', b.photo))
                            order by b.created_at, b.set_id, b.lang, b.master), '[]')
  from public.binders b where b.user_id = p_user
$$;

create or replace function public.binders_load(p_binders jsonb, p_replace boolean) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
  if p_binders is null then return; end if;
  if p_replace then delete from public.binders where user_id = auth.uid(); end if;
  insert into public.binders (user_id, set_id, lang, master, pockets, created_at, color, emoji, cover_card, photo)
  select auth.uid(), r.set_id, coalesce(r.lang, 'de'), coalesce(r.master, true),
         case when r.pockets in (4, 9, 12) then r.pockets else 9 end, least(coalesce(r.created_at, now()), now()),
         case when r.color in ('schwarz', 'rot', 'orange', 'gruen', 'tuerkis', 'violett', 'rosa') then r.color end,
         case when r.photo is null and r.cover_card is null then left(r.emoji, 16) end,
         case when r.photo is null then (select c.id from public.cards c where c.id = r.cover_card) end, r.photo
  from jsonb_to_recordset(p_binders) as r(set_id text, lang text, master boolean, pockets int, created_at timestamptz,
                                          color text, emoji text, cover_card text, photo uuid)
  where exists (select 1 from public.sets s where s.id = r.set_id)
  on conflict do nothing;
end $$;
