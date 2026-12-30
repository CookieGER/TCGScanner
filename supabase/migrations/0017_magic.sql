-- Magic: The Gathering. IDs tragen den Vorsatz "mtg:".
insert into public.games values ('magic', 'Magic');

-- Viele Drucke gibt es nur auf Englisch. Leer heißt: In dieser Sprache gibt es alle Karten des Sets.
alter table public.set_texts add column total_count int;

-- Mit über 100.000 Karten je Sprache lohnt es sich, den Suchtext fertig abzulegen. Dieselbe Umwandlung wie in
-- search_text, hier als "immutable", damit die Spalte berechnet sein darf.
create function public.join_names(p_name text, p_others text[]) returns text
language sql immutable set search_path = '' as $$
  select pg_catalog.translate(pg_catalog.lower(pg_catalog.array_to_string(p_name || p_others, ' ')), 'éèêáàâíìîóòôúùû', 'eeeaaaiiiooouuu')
$$;
revoke all on function public.join_names(text, text[]) from public, anon, authenticated;
alter table public.card_texts add column search_names text generated always as (public.join_names(name, other_names)) stored;

-- search_cards liest die neue Spalte und wandelt Setnamen nur einmal je Set um. Das Ergebnis bleibt gleich.
do $do$
declare
  def text := pg_catalog.pg_get_functiondef('public.search_cards(text, text, int, int, text, text)'::regprocedure);
  edits text[] := array[
    [$$join public.set_texts st on st.set_id = s.id and st.lang = p_lang$$,
     $$join (select n.set_id, n.name, public.search_text(array_to_string(n.name || n.other_names, ' ')) as set_names
        from public.set_texts n where n.lang = p_lang offset 0) st on st.set_id = s.id$$],
    [$$
  cross join lateral (select public.search_text(array_to_string(t.name || t.other_names, ' ')) as names,
                             public.search_text(array_to_string(st.name || st.other_names, ' ')) as set_names) x$$, ''],
    [$$strpos(x.names, w)$$, $$strpos(t.search_names, w)$$],
    [$$strpos(x.set_names, w)$$, $$strpos(st.set_names, w)$$]];
  edit text[];
begin
  foreach edit slice 1 in array edits loop
    if (length(def) - length(replace(def, edit[1], ''))) <> length(edit[1]) then
      raise exception 'Textstelle in search_cards nicht genau einmal gefunden: %', edit[1];
    end if;
    def := replace(def, edit[1], edit[2]);
  end loop;
  execute def;
end $do$;
alter function public.search_cards(text, text, int, int, text, text) set jit = off;
alter function public.master_progress(text) set jit = off;
