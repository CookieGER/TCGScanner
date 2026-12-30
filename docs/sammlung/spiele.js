// Was die App über jedes Kartenspiel wissen muss. Zu welchem Spiel eine Karte oder ein Set gehört, steht
// am Anfang der ID: „lor:“ ist Lorcana, ohne Vorsatz oder mit „ja:“ ist es Pokémon.
export const GAMES = {
  pokemon: { name: 'Pokémon', market: 'Pokemon', langs: ['de', 'en', 'ja'], examples: { de: 'Glurak 4/102', en: 'Charizard 4/102', ja: 'Glurak SV2a' }, finishes: 'Normal, Holo und Reverse' },
  lorcana: { name: 'Lorcana', market: 'Lorcana', prefix: 'lor:', langs: ['de', 'en'], examples: { de: 'Elsa 42/204', en: 'Elsa 42/204' }, finishes: 'Normal und Foil' },
};
export const LANGS = { de: 'Deutsch', en: 'Englisch', ja: 'Japanisch' };
export const FINISH = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse Holo', foil: 'Foil' };
export const FINISHES = Object.keys(FINISH);

export const gameId = id => Object.keys(GAMES).find(g => GAMES[g].prefix && id?.startsWith(GAMES[g].prefix)) || 'pokemon';
// TCGdex liefert eine Basisadresse für mehrere Größen, andere Quellen die fertige Adresse eines Bilds.
export const pictureUrl = (url, size = 'low') => /\.(webp|jpe?g|png|avif)(\?|$)/.test(url) ? url : `${url}/${size}.webp`;
