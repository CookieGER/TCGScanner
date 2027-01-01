-- Je Set-Binder einstellbar: Es zählen auch Karten in der anderen Sprache. Deutsch und Englisch sind im Katalog dieselbe Karte.
-- Japanische Sets haben eigene Karten, dort gibt es kein Gegenstück.
alter table public.binders add column any_lang boolean not null default false;
comment on column public.binders.any_lang is 'true: Deutsche und englische Karten füllen dasselbe Fach. false: nur Karten in der Sprache des Binders.';

create or replace function public.binder_progress() returns table (binder_id uuid, total int, owned int)
language sql stable security invoker set search_path = '' as $$
  select b.id, count(*)::int, count(*) filter (where exists (
           select 1 from public.collection_items i
           where i.user_id = b.user_id and i.card_id = c.id and (b.any_lang or i.lang = b.lang)
             and (not b.master or i.variant_key = k.variant_key)))::int
  from public.binders b
  join public.cards c on c.set_id = b.set_id
  join public.card_texts t on t.card_id = c.id and t.lang = b.lang
  join lateral (select m.variant_key from public.master_variants m where b.master and m.card_id = c.id and m.in_master
                union all select null where not b.master) k on true
  where b.user_id = (select auth.uid())
  group by b.id
$$;

-- Füllt eine neue Karte das Fach eines solchen Binders, ist auch der Wunsch nach der anderen Sprache erfüllt.
-- Den Wunsch in derselben Sprache löscht weiterhin, wer die Karte hinzufügt.
create function public.any_lang_wish() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.wishlist_items w
  where w.user_id = new.user_id and w.card_id = new.card_id and w.lang <> new.lang
    and (w.variant_key is null or w.variant_key = new.variant_key)
    and exists (select 1 from public.cards c join public.binders b on b.set_id = c.set_id
                where c.id = new.card_id and b.user_id = new.user_id and b.any_lang);
  return null;
end $$;
revoke all on function public.any_lang_wish() from public, anon, authenticated;
create trigger any_lang_wish after insert on public.collection_items for each row execute function public.any_lang_wish();

create or replace function public.binders_json(p_user uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('set_id', b.set_id, 'lang', b.lang, 'master', b.master, 'pockets', b.pockets,
                                               'created_at', b.created_at)
                            || jsonb_strip_nulls(jsonb_build_object('color', b.color, 'emoji', b.emoji, 'cover_card', b.cover_card, 'photo', b.photo, 'place', b.place,
                                                                    'logo', nullif(b.logo, false), 'any_lang', nullif(b.any_lang, false)))
                            order by b.created_at, b.set_id, b.lang, b.master), '[]')
  from public.binders b where b.user_id = p_user
$$;

create or replace function public.binders_load(p_binders jsonb, p_replace boolean) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
  if p_binders is null then return; end if;
  if p_replace then delete from public.binders where user_id = auth.uid(); end if;
  insert into public.binders (user_id, set_id, lang, master, pockets, created_at, color, emoji, cover_card, photo, place, logo, any_lang)
  select auth.uid(), r.set_id, coalesce(r.lang, 'de'), coalesce(r.master, true),
         case when r.pockets in (4, 9, 12) then r.pockets else 9 end, least(coalesce(r.created_at, now()), now()),
         case when r.color in ('schwarz', 'rot', 'orange', 'gruen', 'tuerkis', 'violett', 'rosa') then r.color end,
         case when r.photo is null and r.cover_card is null then left(r.emoji, 16) end,
         case when r.photo is null then (select c.id from public.cards c where c.id = r.cover_card) end, r.photo,
         case when public.valid_place(r.place) then r.place end, coalesce(r.logo, false), coalesce(r.any_lang, false)
  from jsonb_to_recordset(p_binders) as r(set_id text, lang text, master boolean, pockets int, created_at timestamptz,
                                          color text, emoji text, cover_card text, photo uuid, place real[], logo boolean, any_lang boolean)
  where exists (select 1 from public.sets s where s.id = r.set_id)
  on conflict do nothing;
end $$;
