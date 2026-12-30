-- Decks: Karten für ein Spieldeck zusammenstellen und sehen, welche davon in der Sammlung fehlen.
-- Die Tabellen kennen keine Regeln eines bestimmten Spiels. Was erlaubt ist, prüft die App je Spiel
-- (docs/sammlung/deckregeln.js) anhand der Angaben in card_rules.

create table public.card_rules (
  card_id   text primary key references public.cards on delete cascade,
  play_key  text not null,
  rule_name text not null,
  kind      text not null,
  traits    text[] not null default '{}',
  formats   text[] not null default '{}'
);
create index on public.card_rules (play_key);
comment on table public.card_rules is 'Angaben für den Deckbau, täglich erneuert (tools/data/sync.py rules).';
comment on column public.card_rules.play_key is 'Gleich bei allen Drucken, die im Spiel dieselbe Karte sind.';
comment on column public.card_rules.rule_name is 'Name, nach dem die Höchstzahl je Deck zählt.';
comment on column public.card_rules.kind is 'Abschnitt der Deckliste, bei Pokémon: pokemon, trainer, energy.';
comment on column public.card_rules.formats is 'Turnierformate, in denen die Karte erlaubt ist.';
alter table public.card_rules enable row level security;
revoke all on public.card_rules from anon, authenticated;
grant select on public.card_rules to authenticated;
create policy lesen on public.card_rules for select to authenticated using (true);

-- prints: alle Drucke derselben Spielkarte. best_price: der günstigste davon, ohne übergroße Karten.
create view public.card_play with (security_invoker = true) as
select r.card_id, r.play_key, r.rule_name, r.kind, r.traits, r.formats, p.prints, b.best_id, b.best_price
from public.card_rules r
cross join lateral (select array_agg(x.card_id order by x.card_id) as prints from public.card_rules x where x.play_key = r.play_key) p
left join lateral (
  select q.card_id as best_id, q.price as best_price
  from public.card_rules x
  join public.variant_prices q on q.card_id = x.card_id
  join public.card_variants v on v.card_id = q.card_id and v.variant_key = q.variant_key
  where x.play_key = r.play_key and q.price is not null and coalesce(v.size, 'Standard') <> 'Jumbo'
  order by q.price, q.card_id limit 1
) b on true;
revoke all on public.card_play from anon, authenticated;
grant select on public.card_play to authenticated;

create table public.decks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  game_id    text not null default 'pokemon' references public.games,
  name       text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  format     text not null default 'standard',
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create unique index on public.decks (user_id, lower(name));

-- zone: Teil des Decks. Pokémon kennt nur main, andere Spiele haben zum Beispiel ein Extra- oder Side-Deck.
create table public.deck_cards (
  deck_id  uuid not null,
  user_id  uuid not null default auth.uid(),
  zone     text not null default 'main',
  card_id  text not null,
  lang     text not null default 'de',
  quantity int  not null check (quantity between 1 and 250),
  primary key (deck_id, zone, card_id, lang),
  foreign key (deck_id, user_id) references public.decks (id, user_id) on delete cascade,
  foreign key (card_id, lang) references public.card_texts
);
create index on public.deck_cards (user_id);

do $$
declare t text;
begin
  foreach t in array array['decks', 'deck_cards'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy eigene on public.%I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

create view public.deck_view with (security_invoker = true) as
select d.deck_id, d.zone, d.card_id, d.lang, d.quantity,
       t.name, t.other_names, t.rarity, t.image_url, c.number, c.sort_number, c.dex_ids,
       s.id as set_id, st.name as set_name, s.abbreviation, s.official_count, s.release_date,
       p.play_key, p.rule_name, p.kind, p.traits, p.formats, p.prints, p.best_id, p.best_price
from public.deck_cards d
join public.cards c on c.id = d.card_id
join public.sets s on s.id = c.set_id
join public.card_texts t on t.card_id = d.card_id and t.lang = d.lang
left join public.set_texts st on st.set_id = s.id and st.lang = d.lang
left join public.card_play p on p.card_id = d.card_id;
revoke all on public.deck_view from anon, authenticated;
grant select on public.deck_view to authenticated;

-- Decks gehören in die Sicherung.
create function public.decks_json(p_user uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'name', d.name, 'game', d.game_id, 'format', d.format, 'created_at', d.created_at,
    'cards', (select coalesce(jsonb_agg(jsonb_build_object('card_id', x.card_id, 'lang', x.lang, 'zone', x.zone, 'quantity', x.quantity,
                                                           'name', t.name, 'number', c.number, 'set_name', st.name)
                                        order by x.zone, x.card_id, x.lang), '[]')
              from public.deck_cards x
              join public.cards c on c.id = x.card_id
              join public.card_texts t on t.card_id = x.card_id and t.lang = x.lang
              left join public.set_texts st on st.set_id = c.set_id and st.lang = x.lang
              where x.deck_id = d.id)) order by d.created_at, lower(d.name)), '[]')
  from public.decks d where d.user_id = p_user
$$;

-- Ersetzt beim Wiederherstellen die Decks, sonst kommen nur Decks mit neuem Namen dazu.
-- Sicherungen von früher enthalten keine Decks, dann bleiben die vorhandenen. Liefert unbekannte Karten.
create function public.decks_load(p_decks jsonb, p_replace boolean) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
  skipped jsonb;
begin
  if p_decks is null then return '[]'; end if;
  if p_replace then delete from public.decks where user_id = me; end if;
  drop table if exists pg_temp.load_decks;
  create temp table load_decks on commit drop as
  select distinct on (lower(name)) gen_random_uuid() as id, name, game, format, created_at, cards
  from (select btrim(left(btrim(d ->> 'name'), 40)) as name, coalesce(d ->> 'game', 'pokemon') as game,
               coalesce(d ->> 'format', 'standard') as format,
               least(coalesce((d ->> 'created_at')::timestamptz, now()), now()) as created_at, d -> 'cards' as cards
        from jsonb_array_elements(p_decks) d) n
  where name <> '' and exists (select 1 from public.games g where g.id = n.game)
    and not exists (select 1 from public.decks o where o.user_id = me and lower(o.name) = lower(n.name))
  order by lower(name), created_at;
  insert into public.decks (id, user_id, game_id, name, format, created_at)
  select id, me, game, name, format, created_at from load_decks;

  drop table if exists pg_temp.load_deck_cards;
  create temp table load_deck_cards on commit drop as
  select l.id as deck_id, coalesce(r.zone, 'main') as zone, r.card_id, coalesce(r.lang, 'de') as lang, r.quantity, r.name, r.number, r.set_name,
         exists (select 1 from public.card_texts t where t.card_id = r.card_id and t.lang = coalesce(r.lang, 'de')) as known
  from load_decks l cross join lateral jsonb_to_recordset(coalesce(l.cards, '[]')) as r(
    card_id text, lang text, zone text, quantity int, name text, number text, set_name text);
  insert into public.deck_cards (deck_id, user_id, zone, card_id, lang, quantity)
  select deck_id, me, zone, card_id, lang, least(sum(quantity), 250)::int from load_deck_cards where known and quantity > 0 group by 1, 3, 4, 5;
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'number', number, 'set_name', set_name,
                                               'card_id', card_id, 'quantity', quantity)), '[]')
  into skipped from load_deck_cards where not known;
  return skipped;
end $$;

revoke all on function public.decks_json(uuid) from public, anon;
grant execute on function public.decks_json(uuid) to authenticated;
revoke all on function public.decks_load(jsonb, boolean) from public, anon;
grant execute on function public.decks_load(jsonb, boolean) to authenticated;

-- Die Funktionen der Sicherung werden nur an einzelnen Stellen ergänzt, damit Ergänzungen aus anderen
-- Migrationen erhalten bleiben. Fehlt eine Stelle, bricht die Migration ab.
do $$
declare
  step record;
  body text;
begin
  for step in select * from (values
    (1, 'public.collection_json(uuid)', '''version'', 1,', '''version'', 1, ''decks'', public.decks_json(p_user),'),
    (2, 'public.collection_load(jsonb, boolean)', 'or exists (select 1 from public.folders where user_id = me)',
        'or exists (select 1 from public.folders where user_id = me) or exists (select 1 from public.decks where user_id = me)'),
    (3, 'public.collection_load(jsonb, boolean)', 'return jsonb_build_object(''cards'', loaded, ''skipped'', skipped);',
        'skipped := skipped || public.decks_load(p_data -> ''decks'', p_replace);' || chr(10)
        || '  return jsonb_build_object(''cards'', loaded, ''skipped'', skipped);'),
    (4, 'public.make_backups()', 'union select user_id from public.folders',
        'union select user_id from public.folders union select user_id from public.decks')
  ) s(n, fn, old, new) order by n loop
    body := pg_catalog.pg_get_functiondef(step.fn::regprocedure);
    if (length(body) - length(replace(body, step.old, ''))) <> length(step.old) then
      raise exception 'Stelle % in % nicht eindeutig gefunden', step.n, step.fn;
    end if;
    execute replace(body, step.old, step.new);
  end loop;
end $$;
