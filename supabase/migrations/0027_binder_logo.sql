-- Set-Binder zeigen auf Wunsch das Logo des Sets. Binder ohne eigene Karten bekommen die wertvollste Karte des Sets als Motiv.
alter table public.binders add column logo boolean not null default false;
comment on column public.binders.logo is 'Zeigt das Logo des Sets auf dem Cover, ersatzweise seinen Namen.';

-- Je Binder ohne eigenes Motiv und ohne eigene Karte aus dem Set: dessen wertvollste Karte mit Bild
create function public.binder_fronts() returns table (binder_id uuid, card_id text, lang text, name text, image_url text)
language sql stable security invoker set search_path = '' as $$
  select b.id, f.card_id, b.lang, f.name, f.image_url
  from public.binders b
  cross join lateral (
    select t.card_id, t.name, t.image_url
    from public.cards c
    join public.card_texts t on t.card_id = c.id and t.lang = b.lang and t.image_url is not null
    left join public.variant_prices p on p.card_id = c.id
    where c.set_id = b.set_id
    order by p.price desc nulls last, c.sort_number desc nulls last, c.id
    limit 1) f
  where b.user_id = (select auth.uid()) and b.photo is null and b.cover_card is null and b.emoji is null
    and not exists (select 1 from public.collection_items i join public.cards c on c.id = i.card_id
                    where i.user_id = b.user_id and i.lang = b.lang and c.set_id = b.set_id)
$$;
revoke all on function public.binder_fronts() from public, anon;
grant execute on function public.binder_fronts() to authenticated;

create or replace function public.binders_json(p_user uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('set_id', b.set_id, 'lang', b.lang, 'master', b.master, 'pockets', b.pockets,
                                               'created_at', b.created_at)
                            || jsonb_strip_nulls(jsonb_build_object('color', b.color, 'emoji', b.emoji, 'cover_card', b.cover_card, 'photo', b.photo, 'place', b.place,
                                                                    'logo', nullif(b.logo, false)))
                            order by b.created_at, b.set_id, b.lang, b.master), '[]')
  from public.binders b where b.user_id = p_user
$$;

create or replace function public.binders_load(p_binders jsonb, p_replace boolean) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
  if p_binders is null then return; end if;
  if p_replace then delete from public.binders where user_id = auth.uid(); end if;
  insert into public.binders (user_id, set_id, lang, master, pockets, created_at, color, emoji, cover_card, photo, place, logo)
  select auth.uid(), r.set_id, coalesce(r.lang, 'de'), coalesce(r.master, true),
         case when r.pockets in (4, 9, 12) then r.pockets else 9 end, least(coalesce(r.created_at, now()), now()),
         case when r.color in ('schwarz', 'rot', 'orange', 'gruen', 'tuerkis', 'violett', 'rosa') then r.color end,
         case when r.photo is null and r.cover_card is null then left(r.emoji, 16) end,
         case when r.photo is null then (select c.id from public.cards c where c.id = r.cover_card) end, r.photo,
         case when public.valid_place(r.place) then r.place end, coalesce(r.logo, false)
  from jsonb_to_recordset(p_binders) as r(set_id text, lang text, master boolean, pockets int, created_at timestamptz,
                                          color text, emoji text, cover_card text, photo uuid, place real[], logo boolean)
  where exists (select 1 from public.sets s where s.id = r.set_id)
  on conflict do nothing;
end $$;
