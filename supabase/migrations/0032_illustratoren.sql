-- Karten nach Illustrator: Übersicht aller Namen, alle Karten eines Illustrators und der Name in der Sammlung.

-- Manche Karten haben mehrere ("A / B", "A & B"), jeder davon zählt. docs/sammlung/zeichner.js teilt genauso.
create function public.artist_names(p_credit text) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}')
  from regexp_split_to_table(regexp_replace(nullif(btrim(p_credit), 'N/A'), '(Illus\.\s*&\s*)?Direc\.\s*', '', 'g'), '\s*/\s*|\s+[&+]\s+') x
$$;
-- Die Quellen schreiben denselben Namen mal "MikiTanaka", mal "Miki Tanaka". Verglichen wird deshalb dieser Schlüssel.
create function public.artist_keys(p_credit text) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(array_agg(lower(regexp_replace(x, '[\s"''.’_-]+', '', 'g'))), '{}') from unnest(public.artist_names(p_credit)) x
$$;
create index cards_artists on public.cards using gin (public.artist_keys(illustrator)) where illustrator is not null;

-- Alle Illustratoren eines Spiels mit der Zahl ihrer Karten in einer Sprache, als eine Zeile, weil die Schnittstelle nach 1.000 abschneidet.
create function public.artists(p_lang text, p_game text default 'pokemon') returns jsonb
language sql stable security invoker set search_path = '' set jit = off as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', key, 'name', name, 'count', n) order by n desc, key), '[]')
  from (
    select k.key, (array_agg(k.name order by r.n desc, k.name))[1] as name, sum(r.n)::int as n
    from (select c.illustrator, count(*) as n from public.sets s
          join public.cards c on c.set_id = s.id
          join public.card_texts t on t.card_id = c.id and t.lang = p_lang
          where s.game_id = p_game and c.illustrator is not null group by 1) r
    cross join lateral unnest(public.artist_keys(r.illustrator), public.artist_names(r.illustrator)) k(key, name)
    group by k.key
  ) a
$$;
revoke all on function public.artists(text, text) from public, anon;
grant execute on function public.artists(text, text) to authenticated;

-- search_cards bekommt den Illustrator als Angabe (Schlüssel wie in artist_keys), sonst bleibt die Funktion, wie sie ist.
do $do$
declare
  def text := pg_catalog.pg_get_functiondef('public.search_cards(text, text, int, int, text, text)'::regprocedure);
  edits text[] := array[
    [$$p_game text DEFAULT 'pokemon'::text)$$, $$p_game text DEFAULT 'pokemon'::text, p_artist text DEFAULT NULL::text)$$],
    [$$  elsif word is null then$$, $$  elsif p_artist is not null then
    ids := array(select c.id from public.cards c where c.illustrator is not null and public.artist_keys(c.illustrator) @> array[p_artist]);
  elsif word is null then$$]];
  edit text[];
begin
  foreach edit slice 1 in array edits loop
    if (length(def) - length(replace(def, edit[1], ''))) <> length(edit[1]) then
      raise exception 'Textstelle in search_cards nicht genau einmal gefunden: %', edit[1];
    end if;
    def := replace(def, edit[1], edit[2]);
  end loop;
  drop function public.search_cards(text, text, int, int, text, text);
  execute def;
end $do$;
revoke all on function public.search_cards(text, text, int, int, text, text, text) from public, anon;
grant execute on function public.search_cards(text, text, int, int, text, text, text) to authenticated;

-- Sammlung und Wunschliste nennen den Illustrator, für Filter und automatische Ordner. Neue Spalten stehen am Ende.
do $do$
declare
  v text; def text;
begin
  foreach v in array array['public.collection_view', 'public.wishlist_view'] loop
    def := pg_catalog.pg_get_viewdef(v::regclass);
    if (length(def) - length(replace(def, 's.abbreviation', ''))) <> length('s.abbreviation') then
      raise exception 'Textstelle in % nicht genau einmal gefunden', v;
    end if;
    execute format('create or replace view %s with (security_invoker = true) as %s', v, replace(def, 's.abbreviation', 's.abbreviation, c.illustrator'));
  end loop;
end $do$;
