-- Weitere Kartenspiele. IDs von Karten und Sets tragen einen Vorsatz je Spiel ("lor:" für Lorcana),
-- Pokémon bleibt ohne. Die App liest das Spiel daran ab (docs/sammlung/spiele.js).
insert into public.games values ('lorcana', 'Lorcana');

-- search_cards bekommt das Spiel als Angabe, sonst bleibt die Funktion, wie sie ist. Ältere Fassungen der
-- App nennen kein Spiel und meinen Pokémon. master_variants kennt zusätzlich die Ausführung "foil".
do $do$
declare
  def text := pg_catalog.pg_get_functiondef('public.search_cards(text, text, int, int, text)'::regprocedure);
  edits text[] := array[
    [$$p_lang text DEFAULT 'de'::text)$$, $$p_lang text DEFAULT 'de'::text, p_game text DEFAULT 'pokemon'::text)$$],
    [$$where (p_set_id is null or s.id = p_set_id)$$, $$where (s.id = p_set_id or p_set_id is null and s.game_id = p_game)$$],
    [$$array['normal', 'holo', 'reverse']$$, $$array['normal', 'holo', 'reverse', 'foil']$$]];
  edit text[];
begin
  foreach edit slice 1 in array edits loop
    if (length(def) - length(replace(def, edit[1], ''))) <> length(edit[1]) then
      raise exception 'Textstelle in search_cards nicht genau einmal gefunden: %', edit[1];
    end if;
    def := replace(def, edit[1], edit[2]);
  end loop;
  drop function public.search_cards(text, text, int, int, text);
  execute def;

  def := pg_catalog.pg_get_viewdef('public.master_variants'::regclass);
  if def not like '%''reverse''::text]%' then raise exception 'Reihenfolge der Ausführungen in master_variants nicht gefunden'; end if;
  execute 'create or replace view public.master_variants with (security_invoker = true) as '
    || replace(def, '''reverse''::text]', '''reverse''::text, ''foil''::text]');
end $do$;
revoke all on function public.search_cards(text, text, int, int, text, text) from public, anon;
grant execute on function public.search_cards(text, text, int, int, text, text) to authenticated;
