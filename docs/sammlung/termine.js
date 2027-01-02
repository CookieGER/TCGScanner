// Angekündigte Sets, von Hand gepflegt: TCGdex kennt neue Sets erst um den Erscheinungstag herum.
// Erschienene Sets nimmt der Kalender aus dem Katalog, hier dürfen sie danach wieder raus.
//
// ids        ID im Katalog, sobald es das Set dort gibt (japanisch mit „ja:“). Verhindert doppelte Zeilen.
// names      Name je Sprache der Karten. Nur in diesen Sprachen erscheint der Termin.
// confirmed  true nur, wenn der Hersteller Name und Datum selbst genannt hat.
export const CHECKED = '2027-01-02';  // Tag der letzten Durchsicht, steht im Kalender
export const RELEASES = [
  // https://nintendo-online.de/news/id/38171/pokmon-sammelkartenspiel-erweiterung-mit-mega-lucario-z-angekndigt
  { game: 'pokemon', ids: ['me07'], names: { de: 'Flinke Fäuste', en: 'Flowing Fists' }, series: 'Mega-Entwicklung', date: '2027-02-06', confirmed: true, note: 'Prerelease-Turniere ab 23. Januar' },
  // Quelle: lorcanajson.org, Prerelease: https://pcc-grading.com/en/blog/lorcana-2027-release-schedule-dates-sets/
  { game: 'lorcana', ids: ['lor:15'], names: { de: 'In die Dunkeltinte', en: 'Into the Inkdark' }, series: 'Lorcana', date: '2027-02-12', confirmed: true, note: 'Prerelease ab 5. Februar' },
  // https://boosterpack.de/en/blog/nauctis-das-versunkene-reich, Kürzel und Termine: api.scryfall.com/sets
  { game: 'magic', ids: ['mtg:nau'], names: { de: 'Nauctis: Das versunkene Reich', en: 'Nauctis: The Sunken Realm' }, series: 'Erweiterungen', date: '2027-02-05', confirmed: true, note: 'Prerelease ab 29. Januar' },
  // https://www.tabletopmeta.com/blog/mtg-release-schedule-2026
  { game: 'magic', ids: ['mtg:mdd'], names: { de: 'Marvel: Darkhold Destiny', en: 'Marvel: Darkhold Destiny' }, series: 'Erweiterungen', date: '2027-04-09', confirmed: true, note: 'Prerelease ab 2. April' },
  // https://techkrams.de/magic-the-gathering-2027-nauctis-kamigawa-und-zhalfir-sind-bestaetigt/ (Kürzel noch unbekannt)
  { game: 'magic', ids: [], names: { de: 'Kamigawa: Invasion der Titanen', en: 'Kamigawa: Titanbreach' }, series: 'Erweiterungen', date: '2027-06-04', confirmed: true },
  { game: 'magic', ids: [], names: { de: 'Zhalfir', en: 'Zhalfir' }, series: 'Erweiterungen', date: '2027-10-01', confirmed: true },
  // Yu-Gi-Oh!: europäische Termine von yugioh-card.com/eu, in Nordamerika einen Tag später. Die Sets heißen auch auf Deutsch englisch.
  // https://polkastarter.com/blog/yugioh-immortal-phoenix-release-date
  { game: 'yugioh', ids: ['ygo:imph'], names: { de: 'Immortal Phoenix', en: 'Immortal Phoenix' }, series: 'Erweiterungen', date: '2027-01-28', confirmed: true, note: 'Premiere-Events ab 22. Januar' },
  // https://www.yugioh-card.com/eu/product/structure-deck-hero-force/
  { game: 'yugioh', ids: ['ygo:sdhf'], names: { de: 'Structure Deck: HERO Force', en: 'Structure Deck: HERO Force' }, series: 'Decks', date: '2027-02-25', confirmed: true },
  // https://www.yugioh-card.com/eu/product/maze-of-machines/
  { game: 'yugioh', ids: ['ygo:mzmc'], names: { de: 'Maze of Machines', en: 'Maze of Machines' }, series: 'Erweiterungen', date: '2027-03-18', confirmed: true },
  // https://yugipedia.com/wiki/Pride_and_Soul
  { game: 'yugioh', ids: ['ygo:paso'], names: { de: 'Pride and Soul', en: 'Pride and Soul' }, series: 'Erweiterungen', date: '2027-04-29', confirmed: true },
  // https://fudakura.com/guides/new-japanese-pokemon-sets-release-dates
  { game: 'pokemon', ids: ['ja:M7'], names: { ja: 'M7 Aura Seeker' }, series: 'Mega-Entwicklung', date: '2026-11-27', confirmed: true },
  // https://gamebase.jp/pokeka/53392/ (Stand 21.12.2026: Namen und Termine nicht offiziell)
  { game: 'pokemon', ids: ['ja:M7a'], names: { ja: 'M7a MEGA×MEGA Parade' }, series: 'High Class Pack', date: '2027-02-19', confirmed: false },
  { game: 'pokemon', ids: [], names: { ja: 'Magma Heartbeat' }, series: 'ex★', date: '2027-05-21', confirmed: false },
  { game: 'pokemon', ids: [], names: { ja: 'Lightning Impact' }, series: 'ex★', date: '2027-05-21', confirmed: false },
  { game: 'pokemon', ids: [], names: { ja: 'Aurora Ripples' }, series: 'ex★', date: '2027-05-21', confirmed: false },
];
