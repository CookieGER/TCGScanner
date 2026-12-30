-- Profilbild: klein (192 × 192 Punkte) und fertig als JPEG gespeichert, die App verkleinert es vor dem Hochladen.
-- Es steht in der eigenen Zeile von profiles, die nur man selbst lesen und ändern kann. Andere bekommen es
-- ausschließlich über friend_list(), und dort nur bei einer Freundschaft, die beide Seiten bestätigt haben.
alter table public.profiles add column avatar text
  check (char_length(avatar) <= 60000 and avatar ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$');
comment on column public.profiles.avatar is 'Profilbild als Daten-Adresse, null: der Anfangsbuchstabe erscheint.';

-- Eine zusätzliche Spalte im Ergebnis geht nur mit Löschen und neu Anlegen.
drop function public.friend_list();
create function public.friend_list()
returns table (friend_id uuid, state text, name text, email text, i_share boolean, shares_with_me boolean, avatar text)
language sql stable security definer set search_path = '' as $$
  select x.id,
         case when mine.user_id is null then 'incoming' when theirs.user_id is null then 'outgoing' else 'friend' end,
         case when theirs.user_id is not null then coalesce(p.name, 'Ohne Namen') end,
         case when mine.user_id is null or theirs.user_id is null then u.email::text end,
         coalesce(mine.shares, false),
         mine.user_id is not null and coalesce(theirs.shares, false),
         case when mine.user_id is not null and theirs.user_id is not null then p.avatar end
  from (select l.friend_id as id from public.friend_links l where l.user_id = auth.uid()
        union select l.user_id from public.friend_links l where l.friend_id = auth.uid()) x
  join auth.users u on u.id = x.id
  left join public.friend_links mine on mine.user_id = auth.uid() and mine.friend_id = x.id
  left join public.friend_links theirs on theirs.user_id = x.id and theirs.friend_id = auth.uid()
  left join public.profiles p on p.user_id = x.id
  order by 3, 4, 1
$$;
revoke all on function public.friend_list() from public, anon;
grant execute on function public.friend_list() to authenticated;
