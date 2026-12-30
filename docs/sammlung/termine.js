// Angekündigte Sets, von Hand gepflegt: TCGdex kennt neue Sets erst um den Erscheinungstag herum.
// Erschienene Sets nimmt der Kalender aus dem Katalog, hier dürfen sie danach wieder raus.
//
// ids        ID im Katalog, sobald es das Set dort gibt (japanisch mit „ja:“). Verhindert doppelte Zeilen.
// names      Name je Sprache der Karten. Nur in diesen Sprachen erscheint der Termin.
// confirmed  true nur, wenn der Hersteller Name und Datum selbst genannt hat.
export const CHECKED = '2026-12-30';  // Tag der letzten Durchsicht, steht im Kalender
export const RELEASES = [
  // https://nintendo-online.de/news/id/38171/pokmon-sammelkartenspiel-erweiterung-mit-mega-lucario-z-angekndigt
  { game: 'pokemon', ids: ['me07'], names: { de: 'Flinke Fäuste', en: 'Flowing Fists' }, series: 'Mega-Entwicklung', date: '2027-02-06', confirmed: true, note: 'Prerelease-Turniere ab 23. Januar' },
  // Quelle: lorcanajson.org
  { game: 'lorcana', ids: ['lor:15'], names: { de: 'In die Dunkeltinte', en: 'Into the Inkdark' }, series: 'Lorcana', date: '2027-02-12', confirmed: true },
  // https://fudakura.com/guides/new-japanese-pokemon-sets-release-dates
  { game: 'pokemon', ids: ['ja:M7'], names: { ja: 'M7 Aura Seeker' }, series: 'Mega-Entwicklung', date: '2026-11-27', confirmed: true },
  // https://gamebase.jp/pokeka/53392/ (Stand 21.12.2026: Namen und Termine nicht offiziell)
  { game: 'pokemon', ids: ['ja:M7a'], names: { ja: 'M7a MEGA×MEGA Parade' }, series: 'High Class Pack', date: '2027-02-19', confirmed: false },
  { game: 'pokemon', ids: [], names: { ja: 'Magma Heartbeat' }, series: 'ex★', date: '2027-05-21', confirmed: false },
  { game: 'pokemon', ids: [], names: { ja: 'Lightning Impact' }, series: 'ex★', date: '2027-05-21', confirmed: false },
  { game: 'pokemon', ids: [], names: { ja: 'Aurora Ripples' }, series: 'ex★', date: '2027-05-21', confirmed: false },
];
