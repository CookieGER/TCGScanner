// Was die App über jedes Kartenspiel wissen muss. Zu welchem Spiel eine Karte oder ein Set gehört, steht
// am Anfang der ID: „lor:“ ist Lorcana, „mtg:“ ist Magic, „ygo:“ ist Yu-Gi-Oh!, ohne Vorsatz oder mit „ja:“ ist es Pokémon.
export const GAMES = {
  pokemon: { name: 'Pokémon', market: 'Pokemon', langs: ['de', 'en', 'ja'], examples: { de: 'Glurak 4/102', en: 'Charizard 4/102', ja: 'Glurak SV2a' }, finishes: 'Normal, Holo und Reverse', exact: true },
  lorcana: { name: 'Lorcana', market: 'Lorcana', prefix: 'lor:', langs: ['de', 'en'], examples: { de: 'Elsa 42/204', en: 'Elsa 42/204' }, finishes: 'Normal und Foil' },
  // series: Reihenfolge der Gruppen in der Set-Liste. minor: Gruppen, die im Kalender fehlen.
  magic: { name: 'Magic', market: 'Magic', prefix: 'mtg:', langs: ['de', 'en'], examples: { de: 'Blitzschlag 117/331', en: 'Lightning Bolt 117/331' }, finishes: 'Normal und Foil', exact: true,
    series: ['Erweiterungen', 'Grundsets', 'Commander', 'Masters', 'Einsteigersets', 'Spaß-Sets', 'Themendecks', 'Sonderprodukte', 'Promos', 'Spielsteine'], minor: ['Sonderprodukte', 'Promos', 'Spielsteine'] },
  yugioh: { name: 'Yu-Gi-Oh!', market: 'YuGiOh', prefix: 'ygo:', langs: ['de', 'en'], examples: { de: 'Dunkler Magier LOB-005', en: 'Dark Magician LOB-005' }, finishes: 'jeder Seltenheit', exact: true,
    series: ['Erweiterungen', 'Decks', 'Tins', 'Sonderprodukte', 'Speed Duel', 'Promos'], minor: ['Sonderprodukte', 'Promos'] },
};
export const LANGS = { de: 'Deutsch', en: 'Englisch', ja: 'Japanisch' };
// Bei Yu-Gi-Oh! ist die Seltenheit die Ausführung. Die Kürzel vergibt tools/data/ygo.py, die Reihenfolge ist dieselbe.
export const RARITIES = {
  'common': 'Common', 'short-print': 'Short Print', 'super-short-print': 'Super Short Print', 'normal-parallel-rare': 'Normal Parallel Rare', 'duel-terminal-normal-parallel-rare': 'Duel Terminal Normal Parallel Rare',
  'rare': 'Rare', 'duel-terminal-rare-parallel-rare': 'Duel Terminal Rare Parallel Rare', 'starfoil-rare': 'Starfoil Rare', 'mosaic-rare': 'Mosaic Rare', 'shatterfoil-rare': 'Shatterfoil Rare',
  'super-rare': 'Super Rare', 'super-parallel-rare': 'Super Parallel Rare', 'duel-terminal-super-parallel-rare': 'Duel Terminal Super Parallel Rare', 'ultra-rare': 'Ultra Rare', 'overframe-ultra-rare': 'Overframe Ultra Rare', 'ultra-parallel-rare': 'Ultra Parallel Rare',
  'duel-terminal-ultra-parallel-rare': 'Duel Terminal Ultra Parallel Rare', 'gold-rare': 'Gold Rare', 'premium-gold-rare': 'Premium Gold Rare', 'platinum-rare': 'Platinum Rare', 'ultra-rare-pharaoh-s-rare': "Ultra Rare (Pharaoh's Rare)",
  'secret-rare': 'Secret Rare', 'gold-secret-rare': 'Gold Secret Rare', 'extra-secret-rare': 'Extra Secret Rare', 'ultra-secret-rare': 'Ultra Secret Rare', 'ultimate-rare': 'Ultimate Rare',
  'collector-s-rare': "Collector's Rare", 'prismatic-secret-rare': 'Prismatic Secret Rare', 'platinum-secret-rare': 'Platinum Secret Rare', 'quarter-century-secret-rare': 'Quarter Century Secret Rare', 'ghost-gold-rare': 'Ghost/Gold Rare',
  'ghost-rare': 'Ghost Rare', 'starlight-rare': 'Starlight Rare', 'grand-master-rare': 'Grand Master Rare', '10000-secret-rare': '10000 Secret Rare',
};
export const FINISH = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse Holo', foil: 'Foil', ...RARITIES };
export const FINISHES = Object.keys(FINISH);

export const gameId = id => Object.keys(GAMES).find(g => GAMES[g].prefix && id?.startsWith(GAMES[g].prefix)) || 'pokemon';
// Auf Yu-Gi-Oh!-Karten steht statt „5/126“ die Nummer LOB-DE005, der Mittelteil ist die Sprache.
export const numberOf = c => { const code = /^ygo:(.+)-[^-]+$/.exec(c.card_id || ''); return code ? `${code[1].toUpperCase()}-${c.number}` : c.number + (c.official_count ? '/' + c.official_count : ''); };
// Wer die Nummer von der Karte abtippt, soll sie finden: „LOB-DE005“ wird zu „LOB 005“, so stehen Set und Nummer im Katalog.
export const queryOf = (q, game) => game === 'yugioh' ? q.replace(/\b([a-z0-9]{2,5})-(?:de|en|g(?=\d))?([a-z]*\d+)\b/gi, '$1 $2') : q;
// Bildadressen von Scryfall lassen sich aus der Kennung bilden, das spart Platz in der Datenbank.
// TCGdex liefert eine Basisadresse für mehrere Größen, andere Quellen die fertige Adresse eines Bilds.
export const pictureUrl = (url, size = 'low') => url.startsWith('scryfall:') ? `https://cards.scryfall.io/${size === 'low' ? 'grid' : 'display'}/front/${url[9]}/${url[10]}/${url.slice(9)}.webp`
  : /\.(webp|jpe?g|png|avif)(\?|$)/.test(url) ? url : `${url}/${size}.webp`;

// Yu-Gi-Oh!-Karten, deren Motiv über den Rahmen hinausreicht, haben ein eigenes Bild. Dieselben Drucke stehen in tools/data/overframe.json:
// unter own gibt es Ultra Rare mit und ohne Rahmen, unter ultra ist nur Secret Rare gerahmt, unter only keine Ausführung.
const run = (set, a, b) => Array.from({ length: b - a + 1 }, (_, i) => `ygo:${set}-${String(a + i).padStart(3, '0')}`);
const OVERFRAME = {
  own: new Set([...run('mamo', 1, 18), ...run('mams', 1, 18), 'ygo:cori-081', 'ygo:betb-036', 'ygo:betb-044', 'ygo:betb-081']),
  ultra: new Set(['ygo:cori-022', ...run('cori', 27, 29), 'ygo:betb-027', 'ygo:betb-028']),
  only: new Set([...run('ra05', 141, 150), ...run('blgg', 137, 146), 'ygo:mamo-019', 'ygo:mamo-020', ...run('mams', 120, 125)]),
};
// Die Ausführung, die der Scanner bei einem Overframe vorschlägt.
export const overframeKey = id => OVERFRAME.own.has(id) ? 'overframe-ultra-rare' : 'ultra-rare';
// Gibt es eine Nummer gerahmt und als Overframe, nennt das die Ausführung für beide Kacheln: [gerahmt, Overframe].
export const splitOf = id => OVERFRAME.own.has(id) ? ['ultra-rare', 'overframe-ultra-rare'] : OVERFRAME.ultra.has(id) ? ['secret-rare', 'ultra-rare'] : null;
// Das Bild einer Karte in ihrer Ausführung.
export function artOf(c) {
  const id = c.card_id, v = c.variant_key, free = OVERFRAME.only.has(id) || ['starlight-rare', 'grand-master-rare', overframeKey(id)].includes(v) && (OVERFRAME.own.has(id) || OVERFRAME.ultra.has(id));
  return free ? `ygo:of-${id.slice(4)}` : c.image_url;
}
