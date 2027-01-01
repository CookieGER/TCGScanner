// Illustratoren: Namen aus der Angabe auf der Karte und die Liste aller Illustratoren eines Spiels.
// Aufteilung und Schlüssel müssen zu artist_names und artist_keys in der Datenbank passen (0032_illustratoren.sql).
export const keyOf = name => name.toLowerCase().replace(/[\s"'.’_-]+/g, '');
const known = new Map();
// „A / B“ und „A & B“ sind zwei Illustratoren: [{ key, name }, …]
export function artistsOf(credit) {
  if (!credit) return [];
  if (!known.has(credit)) known.set(credit, credit.trim() === 'N/A' ? [] : credit.replace(/(Illus\.\s*&\s*)?Direc\.\s*/g, '').split(/\s*\/\s*|\s+[&+]\s+/).map(n => n.trim()).filter(Boolean).map(name => ({ key: keyOf(name), name })));
  return known.get(credit);
}
export const drawnBy = (i, key) => artistsOf(i.illustrator).some(a => a.key === key);
// Schlüssel und Name aller Illustratoren einer Liste, zum Füllen einer Auswahl
export const artistNames = list => new Map(list.flatMap(i => artistsOf(i.illustrator)).map(a => [a.key, a.name]));

// Ein Illustrator lässt sich in der Suche öffnen wie ein Set. Seine ID nennt Spiel und Schlüssel.
const MARK = 'illustrator:';
export const artistId = (game, key) => `${MARK}${game}:${key}`;
// Womit search_cards die Karten eines Sets oder Illustrators findet
export function poolArgs(id) {
  if (!id.startsWith(MARK)) return { p_set_id: id };
  const [, game, ...key] = id.split(':'); return { p_game: game, p_artist: key.join(':') };
}

export function initArtists({ rpc }) {
  const lists = new Map(), name = (game, lang) => `${game} ${lang}`;
  return {
    // Scheitert der Abruf, fehlen nur die Treffer, und der nächste versucht es erneut.
    async load(game, lang) {
      const id = name(game, lang); if (game === 'yugioh') return;   // Dort nennt die Karte keinen.
      if (!lists.has(id)) lists.set(id, rpc('artists', { p_lang: lang, p_game: game }).then(l => { lists.set(id, l); }, () => { lists.delete(id); }));
      await lists.get(id);
    },
    count(game, lang, key) { const l = lists.get(name(game, lang)); return Array.isArray(l) ? l.find(a => a.key === key)?.count : undefined; },
    // Jedes Suchwort muss am Anfang eines Namensteils stehen, sonst kämen bei kurzen Kartennamen ständig Illustratoren.
    find(game, lang, words, plain) {
      const l = lists.get(name(game, lang)); if (!Array.isArray(l) || words.join('').length < 3) return [];
      return l.filter(a => { const parts = plain(a.name).split(/[\s"'.-]+/); return words.every(w => parts.some(p => p.startsWith(w))); }).slice(0, 3);
    },
  };
}
