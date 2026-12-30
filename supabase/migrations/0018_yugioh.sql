-- Yu-Gi-Oh!. IDs tragen den Vorsatz "ygo:". Jede Seltenheit eines Drucks ist eine Ausführung, finish enthält ihr Kürzel.
insert into public.games values ('yugioh', 'Yu-Gi-Oh!');

-- Die Suche zeigt den Preis der gewöhnlichsten Ausführung. Bei Yu-Gi-Oh! ist das die günstigste Seltenheit.
do $do$
declare
  def text := pg_catalog.pg_get_functiondef('public.search_cards(text, text, int, int, text, text)'::regprocedure);
  old text := 'array_position(array[''normal'', ''holo'', ''reverse'', ''foil''], v.finish)';
begin
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then
    raise exception 'Textstelle in search_cards nicht genau einmal gefunden';
  end if;
  execute replace(def, old, old || ', p.price');
end $do$;

-- Geschützter Ablageort für Kartenbilder, die man nicht verlinken darf. Lesen dürfen nur Angemeldete, schreiben niemand:
-- sync.py pictures legt die Bilder mit dem geheimen Schlüssel ab. Eine gewöhnliche Postgres-Datenbank kennt "storage" nicht.
do $do$ begin
  if to_regclass('storage.buckets') is null then return; end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('karten', 'karten', false, 200000, array['image/webp']) on conflict (id) do nothing;
  create policy "kartenbilder lesen" on storage.objects for select to authenticated using (bucket_id = 'karten');
exception when insufficient_privilege then
  raise warning 'Ablage für Kartenbilder nicht eingerichtet: %', sqlerrm;
end $do$;
