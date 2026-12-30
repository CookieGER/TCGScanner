// Was die App über jedes Kartenspiel wissen muss. Zu welchem Spiel eine Karte oder ein Set gehört, steht
// am Anfang der ID: „lor:“ ist Lorcana, „mtg:“ ist Magic, ohne Vorsatz oder mit „ja:“ ist es Pokémon.
export const GAMES = {
  pokemon: { name: 'Pokémon', market: 'Pokemon', langs: ['de', 'en', 'ja'], examples: { de: 'Glurak 4/102', en: 'Charizard 4/102', ja: 'Glurak SV2a' }, finishes: 'Normal, Holo und Reverse', exact: true },
  lorcana: { name: 'Lorcana', market: 'Lorcana', prefix: 'lor:', langs: ['de', 'en'], examples: { de: 'Elsa 42/204', en: 'Elsa 42/204' }, finishes: 'Normal und Foil' },
  // series: Reihenfolge der Gruppen in der Set-Liste. minor: Gruppen, die im Kalender fehlen.
  magic: { name: 'Magic', market: 'Magic', prefix: 'mtg:', langs: ['de', 'en'], examples: { de: 'Blitzschlag 117/331', en: 'Lightning Bolt 117/331' }, finishes: 'Normal und Foil', exact: true,
    series: ['Erweiterungen', 'Grundsets', 'Commander', 'Masters', 'Einsteigersets', 'Spaß-Sets', 'Themendecks', 'Sonderprodukte', 'Promos', 'Spielsteine'], minor: ['Sonderprodukte', 'Promos', 'Spielsteine'] },
};
export const LANGS = { de: 'Deutsch', en: 'Englisch', ja: 'Japanisch' };
export const FINISH = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse Holo', foil: 'Foil' };
export const FINISHES = Object.keys(FINISH);

export const gameId = id => Object.keys(GAMES).find(g => GAMES[g].prefix && id?.startsWith(GAMES[g].prefix)) || 'pokemon';
// Bildadressen von Scryfall lassen sich aus der Kennung bilden, das spart Platz in der Datenbank.
// TCGdex liefert eine Basisadresse für mehrere Größen, andere Quellen die fertige Adresse eines Bilds.
export const pictureUrl = (url, size = 'low') => url.startsWith('scryfall:') ? `https://cards.scryfall.io/${size === 'low' ? 'grid' : 'display'}/front/${url[9]}/${url[10]}/${url.slice(9)}.webp`
  : /\.(webp|jpe?g|png|avif)(\?|$)/.test(url) ? url : `${url}/${size}.webp`;
