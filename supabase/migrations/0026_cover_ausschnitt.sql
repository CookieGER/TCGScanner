-- Karte und Emoji auf dem Cover eines Set-Binders lassen sich verschieben und vergrößern.
create function public.valid_place(p real[]) returns boolean
language sql immutable set search_path = '' as $$
  select p is null or coalesce(array_ndims(p) = 1 and array_length(p, 1) = 3 and p[1] between 0 and 1 and p[2] between 0 and 1 and p[3] between 0.4 and 5, false)
$$;
revoke all on function public.valid_place(real[]) from public, anon;
grant execute on function public.valid_place(real[]) to authenticated, service_role;
alter table public.binders add column place real[] check (public.valid_place(place));
comment on column public.binders.place is 'null: Startwert der App. Sonst [x, y, Vergrößerung]: bei Karten die Mitte des Ausschnitts als Anteil der Karte, beim Emoji seine Mitte als Anteil des Covers.';

create or replace function public.binders_json(p_user uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('set_id', b.set_id, 'lang', b.lang, 'master', b.master, 'pockets', b.pockets,
                                               'created_at', b.created_at)
                            || jsonb_strip_nulls(jsonb_build_object('color', b.color, 'emoji', b.emoji, 'cover_card', b.cover_card, 'photo', b.photo, 'place', b.place))
                            order by b.created_at, b.set_id, b.lang, b.master), '[]')
  from public.binders b where b.user_id = p_user
$$;

create or replace function public.binders_load(p_binders jsonb, p_replace boolean) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
  if p_binders is null then return; end if;
  if p_replace then delete from public.binders where user_id = auth.uid(); end if;
  insert into public.binders (user_id, set_id, lang, master, pockets, created_at, color, emoji, cover_card, photo, place)
  select auth.uid(), r.set_id, coalesce(r.lang, 'de'), coalesce(r.master, true),
         case when r.pockets in (4, 9, 12) then r.pockets else 9 end, least(coalesce(r.created_at, now()), now()),
         case when r.color in ('schwarz', 'rot', 'orange', 'gruen', 'tuerkis', 'violett', 'rosa') then r.color end,
         case when r.photo is null and r.cover_card is null then left(r.emoji, 16) end,
         case when r.photo is null then (select c.id from public.cards c where c.id = r.cover_card) end, r.photo,
         case when public.valid_place(r.place) then r.place end
  from jsonb_to_recordset(p_binders) as r(set_id text, lang text, master boolean, pockets int, created_at timestamptz,
                                          color text, emoji text, cover_card text, photo uuid, place real[])
  where exists (select 1 from public.sets s where s.id = r.set_id)
  on conflict do nothing;
end $$;
