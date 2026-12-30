// Deckregeln je Spiel. Ein weiteres Spiel braucht hier einen Eintrag und in card_rules seine Angaben
// (Regelname, Art, Merkmale, Formate), sonst ändert sich für Decks nichts.
//
// Karten: { quantity, rule_name, kind, traits, formats, zone, play_key }. problems() liefert Verstöße als
// { text, hits(karte) }, dabei bekommt name(karte) den Namen, den die App anzeigt.
const count = list => list.reduce((n, c) => n + c.quantity, 0);

// Wie oft jeder Regelname vorkommt, unabhängig von Druck und Sprache
function byName(cards) {
  const names = new Map();
  for (const c of cards) if (c.rule_name) names.set(c.rule_name, [...(names.get(c.rule_name) || []), c]);
  return [...names.values()];
}

const pokemon = {
  name: 'Pokémon', size: 60, listFrom: 'Pokémon TCG Live oder Limitless', example: '4 Charizard ex OBF 125',
  formats: { standard: 'Standard', expanded: 'Erweitert', free: 'Ohne Format' },
  sections: { pokemon: 'Pokémon', trainer: 'Trainer', energy: 'Energie' },
  unlimited: c => c.traits?.includes('basic_energy') || false,
  allowed: (c, format) => format === 'free' || !c.formats || c.formats.includes(format),
  problems(cards, format, name) {
    const found = [], has = t => c => c.traits?.includes(t) || false, add = (text, hits = () => false) => found.push({ text, hits });
    const banned = cards.filter(c => !this.allowed(c, format));
    if (banned.length) add(`Im Format ${this.formats[format]} nicht erlaubt: ${[...new Set(banned.map(name))].join(', ')}`, c => banned.includes(c));
    for (const same of byName(cards)) {
      const most = has('prism')(same[0]) ? 1 : 4;
      if (!this.unlimited(same[0]) && count(same) > most) add(`${name(same[0])}: höchstens ${most} erlaubt, im Deck sind ${count(same)}`, c => same.includes(c));
    }
    for (const [trait, text] of [['ace_spec', 'ASS-KLASSE-Karte'], ['radiant', 'Strahlendes Pokémon'], ['star', 'Pokémon ☆']]) {
      if (count(cards.filter(has(trait))) > 1) add(`Nur eine Karte dieser Art je Deck: ${text}`, has(trait));
    }
    if (cards.length && !cards.some(has('basic')) && cards.every(c => c.kind)) add('Es fehlt mindestens ein Basis-Pokémon.');
    return found;
  },
};

// open: Die Deckgröße ist eine Mindestzahl.
const lorcana = {
  name: 'Lorcana', size: 60, open: true, listFrom: 'Dreamborn', example: '4 Elsa - Snow Queen',
  formats: { core: 'Core Constructed', infinity: 'Infinity', free: 'Ohne Format' },
  sections: { character: 'Charaktere', action: 'Aktionen', item: 'Gegenstände', location: 'Orte' },
  unlimited: () => false,
  allowed: pokemon.allowed,
  problems(cards, format, name) {
    const found = [], add = (text, hits = () => false) => found.push({ text, hits });
    const banned = cards.filter(c => !this.allowed(c, format));
    if (banned.length) add(`Im Format ${this.formats[format]} nicht erlaubt: ${[...new Set(banned.map(name))].join(', ')}`, c => banned.includes(c));
    // Einzelne Karten nennen selbst eine andere Höchstzahl, in card_rules steht sie als max:99.
    for (const same of byName(cards)) {
      const own = same[0].traits?.find(t => t.startsWith('max:')), most = own ? Number(own.slice(4)) : 4;
      if (count(same) > most) add(`${name(same[0])}: höchstens ${most} erlaubt, im Deck sind ${count(same)}`, c => same.includes(c));
    }
    const inks = new Set(cards.flatMap(c => (c.traits || []).filter(t => t.startsWith('ink:')).map(t => t.slice(4))));
    if (inks.size > 2) add(`Höchstens zwei Tintenfarben je Deck, hier sind es ${inks.size}: ${[...inks].join(', ')}`);
    return found;
  },
};

const magic = {
  name: 'Magic', size: 60, open: true, basics: ['Standardland', 'Standardländer'], listFrom: 'MTG Arena, Moxfield oder ManaBox', example: '4 Lightning Bolt (2X2) 117',
  formats: { commander: 'Commander', standard: 'Standard', pioneer: 'Pioneer', modern: 'Modern', pauper: 'Pauper', legacy: 'Legacy', vintage: 'Vintage', free: 'Ohne Format' },
  sizes: { commander: { size: 100, open: false } },
  sections: { creature: 'Kreaturen', planeswalker: 'Planeswalker', battle: 'Schlachten', instant: 'Spontanzauber', sorcery: 'Hexereien', artifact: 'Artefakte', enchantment: 'Verzauberungen', land: 'Länder', other: 'Sonstige' },
  unlimited: c => c.traits?.includes('basic_land') || false,
  allowed: pokemon.allowed,
  problems(cards, format, name) {
    const found = [], add = (text, hits = () => false) => found.push({ text, hits }), solo = format === 'commander';
    const banned = cards.filter(c => !this.allowed(c, format));
    if (banned.length) add(`Im Format ${this.formats[format]} nicht erlaubt: ${[...new Set(banned.map(name))].join(', ')}`, c => banned.includes(c));
    for (const same of byName(cards)) {
      const traits = same[0].traits || [], own = traits.find(t => t.startsWith('max:'));
      const most = own ? Number(own.slice(4)) : solo || format === 'vintage' && traits.includes('restricted') ? 1 : 4;
      if (count(same) > most) add(`${name(same[0])}: höchstens ${most} erlaubt, im Deck sind ${count(same)}`, c => same.includes(c));
    }
    if (solo && cards.length) {
      // Wer Commander ist, steht nicht im Deck. Es genügt, dass eine Karte dafür infrage kommt.
      const colors = c => (c.traits || []).filter(t => t.startsWith('ci:')), leaders = cards.filter(c => c.traits?.includes('commander'));
      const outside = new Set(cards.flatMap(colors)), most = new Set(leaders.flatMap(colors));
      if (!leaders.length) add('Es fehlt ein Commander, also eine legendäre Kreatur.');
      else if ([...outside].some(c => !most.has(c))) { const bad = cards.filter(c => colors(c).some(t => !most.has(t))); add(`Passt zu keiner Farbe eines möglichen Commanders: ${[...new Set(bad.map(name))].join(', ')}`, c => bad.includes(c)); }
    }
    return found;
  },
};

// Nur das Main Deck zählt für die Deckgröße. Karten fürs Extra Deck erkennt die App an ihrer Art, das Side Deck wählt man selbst.
const yugioh = {
  name: 'Yu-Gi-Oh!', size: 40, open: true, side: 'Side Deck', listFrom: 'YGO Omega, Master Duel oder Neuron, auch als YDK-Datei', example: '3 Ash Blossom & Joyous Spring',
  formats: { advanced: 'Advanced', free: 'Ohne Format' },
  sections: { monster: 'Monster', spell: 'Zauber', trap: 'Fallen', extra: 'Extra Deck' },
  unlimited: () => false,
  allowed: pokemon.allowed,
  main: c => c.kind !== 'extra' && c.zone !== 'side',
  problems(cards, format, name) {
    const found = [], add = (text, hits = () => false) => found.push({ text, hits }), limit = c => format === 'free' ? 3 : Number(c.traits?.find(t => t.startsWith('max:'))?.slice(4) ?? 3);
    const banned = cards.filter(c => !this.allowed(c, format) || limit(c) === 0);
    if (banned.length) add(`Im Format ${this.formats[format]} verboten: ${[...new Set(banned.map(name))].join(', ')}`, c => banned.includes(c));
    for (const same of byName(cards)) {
      const most = limit(same[0]);
      if (most && count(same) > most) add(`${name(same[0])}: höchstens ${most} erlaubt, im Deck sind ${count(same)}`, c => same.includes(c));
    }
    const main = count(cards.filter(this.main)), side = cards.filter(c => c.zone === 'side'), extra = cards.filter(c => c.kind === 'extra' && c.zone !== 'side');
    if (main > 60) add(`Das Main Deck darf höchstens 60 Karten haben, hier sind es ${main}`);
    if (count(extra) > 15) add(`Das Extra Deck darf höchstens 15 Karten haben, hier sind es ${count(extra)}`);
    if (count(side) > 15) add(`Das Side Deck darf höchstens 15 Karten haben, hier sind es ${count(side)}`);
    return found;
  },
};

export const GAMES = { pokemon, lorcana, magic, yugioh };
// Wie viele Karten für die Deckgröße zählen
export const sizeNow = deck => { const { main } = gameOf(deck); return count(main ? deck.cards.filter(main) : deck.cards); };
// Deckgröße, bei manchen Formaten anders als sonst im Spiel. open: Sie ist eine Mindestzahl.
export const sizeOf = deck => { const g = gameOf(deck); return g.sizes?.[deck.format] || { size: g.size, open: !!g.open }; };
export const gameOf = deck => GAMES[deck.game_id] || pokemon;

// Verteilt den Bestand auf die Zeilen des Decks: have je Zeile. Alle Drucke derselben Spielkarte zählen,
// und kein Exemplar zählt doppelt, wenn das Deck zwei Drucke derselben Karte enthält.
export function compare(cards, ownedOf) {
  const left = new Map(), key = c => c.play_key || `${c.card_id} ${c.lang}`;
  for (const c of cards) if (!left.has(key(c))) left.set(key(c), (c.prints || [c.card_id]).reduce((n, id) => n + ownedOf(id), 0));
  return cards.map(c => {
    const owned = left.get(key(c)), have = Math.min(owned, c.quantity); left.set(key(c), owned - have);
    return { ...c, have, missing: c.quantity - have };
  });
}

// --- Decklisten als Text, wie sie Pokémon TCG Live und Limitless ausgeben ---

const ENERGY = { G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', Y: 'Fairy' };
// YDK: Kartennummern statt Namen, gegliedert mit #main, #extra und !side.
function parseYdk(text) {
  const lines = new Map(), bad = []; let zone = 'main';
  for (const line of text.split(/\r?\n/).map(l => l.trim())) {
    if (/^!side/i.test(line)) zone = 'side'; else if (/^#(main|extra)/i.test(line)) zone = 'main';
    else if (/^\d{1,10}$/.test(line)) { const key = `${zone} ${Number(line)}`, l = lines.get(key); if (l) l.quantity++; else lines.set(key, { quantity: 1, play: `yugioh:${Number(line)}`, zone, line }); }
    else if (line && !line.startsWith('#')) bad.push(line);
  }
  return { lines: [...lines.values()], bad };
}
// sided: Das Spiel kennt ein Side Deck. Sonst fallen diese Karten weg und werden gemeldet.
export function parseList(text, sided = false) {
  if (sided && /^(#main|!side|#extra)\b/im.test(text)) return parseYdk(text);
  const lines = [], bad = []; let side = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^[\s*•-]+/, '').trim(), m = /^(\d{1,3})\s*[x×]?\s+(.+)$/i.exec(line);
    if (/^(sideboard|side ?deck|side|maybeboard|considering):?$/i.test(line)) { side = side || 1; continue; }
    if (/^(deck|commander|main ?deck|main|extra ?deck|extra|monsters?|spells?|traps?|about|companion):?$/i.test(line) || /^name /i.test(line) && !lines.length) { side = 0; continue; }
    // Überschriften wie „Pokémon: 12“ und „Total Cards: 60“ beginnen nicht mit einer Anzahl.
    if (!m) { if (line && !/^[^:]{2,40}:\s*\d*$/.test(line) && !/^(pok[eé]mon|trainer|energ(y|ie))\b/i.test(line)) bad.push(line); continue; }
    if (side && !sided) { side += Number(m[1]); continue; }
    const zone = side ? 'side' : 'main';
    const quantity = Number(m[1]), rest = m[2].replace(/(\s+\*[FE]\*)+$/, '').replace(/\s+PH$/, '').replace(/\{([GRWLPFDMY])\}/g, (_, l) => ENERGY[l]);
    if (!quantity || quantity > 250) { bad.push(line); continue; }
    if (sided) { lines.push({ quantity, name: rest, zone, line }); continue; }
    const card = /^(.+?)\s+\(?([A-Za-z][A-Za-z0-9.-]{1,8}|\d+[A-Za-z][A-Za-z0-9]*)\)?\s+#?([A-Za-z]{0,5}\d{1,4}[a-z]?)(?:\/\d+)?$/.exec(rest);
    lines.push(card ? { quantity, name: card[1], set: card[2].toUpperCase(), number: card[3], line } : { quantity, name: rest, line });
  }
  if (side > 1) bad.push(`Sideboard (${side - 1} Karten)`);
  return { lines, bad };
}
export function writeList(deck, cards) {
  const game = gameOf(deck);
  if (deck.game_id === 'lorcana') return cards.map(c => `${c.quantity} ${c.lang === 'de' ? c.other_names?.[0] || c.name : c.name}`).join('\n');
  if (deck.game_id === 'magic') return cards.map(c => `${c.quantity} ${c.lang === 'de' ? c.other_names?.[0] || c.name : c.name} (${c.abbreviation}) ${c.number}`).join('\n');
  const english = c => c.lang === 'de' ? c.other_names?.[0] || c.name : c.name;
  if (deck.game_id === 'yugioh') {
    const block = (title, list) => list.length ? [`${title}\n${list.map(c => `${c.quantity} ${english(c)}`).join('\n')}`] : [];
    return [...block('Main Deck', cards.filter(game.main)), ...block('Extra Deck', cards.filter(c => c.kind === 'extra' && c.zone !== 'side')), ...block('Side Deck', cards.filter(c => c.zone === 'side'))].join('\n\n');
  }
  const parts = Object.entries(game.sections).map(([kind, title]) => [kind === 'energy' ? 'Energy' : title, cards.filter(c => (c.kind || 'pokemon') === kind)]).filter(([, l]) => l.length);
  return parts.map(([title, list]) => `${title}: ${count(list)}\n${list.map(c => `${c.quantity} ${english(c)} ${c.abbreviation || c.set_name || c.set_id} ${c.number.replace(/^0+(?=\d)/, '')}`).join('\n')}`).join('\n\n') + `\n\nTotal Cards: ${count(cards)}`;
}
