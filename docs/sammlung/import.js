// Liest Kartenlisten aus anderen Apps (CSV) und ordnet jede Zeile einer Karte im Katalog zu.
// Kennt weder Seite noch Datenbank, der Katalog kommt über loadCards herein.

import { readableStamps } from './stempel.js?v=1';
import { FINISHES, gameId, RARITIES } from './spiele.js?v=6';

// --- Tabelle lesen -----------------------------------------------------------

export function decode(buffer) {
  const b = new Uint8Array(buffer);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

export function parseTable(text) {
  text = text.replace(/^\ufeff/, '');
  const hint = text.match(/^sep=(.)\r?\n/i); if (hint) text = text.slice(hint[0].length);
  const first = text.slice(0, text.search(/\r|\n|$/)).replace(/"[^"]*"/g, '');
  const sep = hint?.[1] || [',', ';', '\t'].map(c => [first.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [header = [], ...body] = rows.map(r => r.map(c => c.trim())).filter(r => r.some(Boolean));
  return { header, rows: body };
}

// Spaltennamen in der Reihenfolge, in der sie gelten sollen. Collectr und TCGplayer stehen vorn.
export const FIELDS = {
  name: ['Name', 'product name', 'simple name', 'name', 'card name', 'card', 'title', 'kartenname', 'karte'],
  set: ['Set', 'set', 'set name', 'expansion', 'expansion name', 'edition', 'erweiterung', 'serie', 'series'],
  code: ['Set-Kürzel', 'set code', 'set id', 'set abbreviation', 'setcode', 'expansion code', 'kurzel'],
  number: ['Nummer', 'card number', 'number', 'collector number', 'card no', 'no', 'nummer', 'kartennummer', 'nr'],
  quantity: ['Anzahl', 'quantity', 'count', 'qty', 'add to quantity', 'total quantity', 'amount', 'anzahl', 'menge'],
  finish: ['Ausführung', 'variance', 'printing', 'variant', 'finish', 'foil', 'version', 'ausfuhrung', 'variante'],
  rarity: ['Seltenheit', 'rarity', 'seltenheit'],
  condition: ['Zustand', 'card condition', 'condition', 'zustand'],
  grade: ['Bewertung (PSA usw.)', 'grade', 'grading', 'graded'],
  lang: ['Sprache', 'language', 'lang', 'card language', 'sprache'],
  price: ['Kaufpreis', 'average cost paid', 'purchase price', 'price paid', 'cost', 'cost basis', 'bought for', 'kaufpreis', 'einkaufspreis'],
  bought: ['Gekauft am', 'purchase date', 'date purchased', 'acquired', 'gekauft am', 'kaufdatum'],
  added: ['Hinzugefügt am', 'date added', 'added', 'created at', 'added at', 'hinzugefugt am'],
  folder: ['Ordner', 'portfolio name', 'portfolio', 'folder', 'binder', 'collection', 'collection name', 'list name', 'ordner'],
  note: ['Notiz', 'notes', 'note', 'comment', 'comments', 'notiz', 'notizen'],
  game: ['Spiel', 'category', 'game', 'tcg', 'product line', 'spiel'],
  watch: ['Beobachtet', 'watchlist', 'wishlist', 'wunschliste'],
};
const plain = t => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
export const words = t => plain(t).replace(/['’`.]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function guessColumns(header) {
  const keys = header.map(h => words(h.replace(/\([^)]*\)/g, ''))), found = {};
  for (const [field, [, ...names]] of Object.entries(FIELDS)) {
    const hit = names.map(n => keys.indexOf(n)).find(i => i >= 0 && !Object.values(found).includes(i));
    if (hit !== undefined) found[field] = hit;
  }
  return found;
}

export const CONDITIONS = {
  mint: 'MT', 'gem mint': 'MT', mt: 'MT', m: 'MT', 'near mint': 'NM', nm: 'NM', 'near mint or better': 'NM', excellent: 'EX', ex: 'EX', good: 'GD', gd: 'GD',
  'light played': 'LP', lp: 'LP', played: 'PL', pl: 'PL', poor: 'PO', po: 'PO',
  // Die amerikanische Skala ist gröber, hier die übliche Entsprechung bei Cardmarket.
  'lightly played': 'EX', 'slightly played': 'EX', sp: 'EX', 'moderately played': 'GD', mp: 'GD', 'heavily played': 'PL', hp: 'PL', damaged: 'PO', dmg: 'PO', dm: 'PO', d: 'PO',
};
export const LANGS = {
  de: 'de', ger: 'de', deu: 'de', german: 'de', deutsch: 'de', en: 'en', eng: 'en', english: 'en', englisch: 'en',
  ja: 'ja', jp: 'ja', jpn: 'ja', japanese: 'ja', japanisch: 'ja',
};
export const yes = t => /^(1|true|yes|ja|x|y)$/i.test(t);

export function toCents(t) {
  t = (t || '').replace(/[^\d.,-]/g, ''); if (!t || t.startsWith('-')) return null;
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t)) t = t.replaceAll(',', '');
  else if (t.includes(',')) t = t.replaceAll('.', '').replace(',', '.');
  const n = Math.round(parseFloat(t) * 100); return n > 0 && n < 1e9 ? n : null;   // 0 heißt bei Collectr: nicht eingetragen
}
export function toDay(t) {
  let m = (t || '').match(/^(\d{4})-(\d{2})-(\d{2})/), y, mo, d;
  if (m) [, y, mo, d] = m.map(Number);
  else if ((m = (t || '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/))) [, d, mo, y] = m.map(Number);
  else if ((m = (t || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) { [, mo, d, y] = m.map(Number); if (mo > 12) [mo, d] = [d, mo]; }
  else return null;
  const day = new Date(Date.UTC(y, mo - 1, d));
  return day.getUTCMonth() === mo - 1 && y > 1995 && day <= new Date() ? day.toISOString().slice(0, 10) : null;
}

// Macht aus den Tabellenzeilen Einträge mit einheitlichen Angaben. problem: warum eine Zeile nicht infrage kommt.
export function readRows({ rows }, columns) {
  const raw = rows.map(r => Object.fromEntries(Object.keys(FIELDS).map(f => [f, columns[f] === undefined ? '' : r[columns[f]] || ''])));
  // "LP" heißt in Listen mit MP, HP oder DMG "Lightly Played", sonst wie bei Cardmarket "Light Played".
  const american = raw.some(r => /^(mp|hp|dmg)$/i.test(r.condition));
  return raw.map((r, n) => {
    const e = { row: n, name: r.name, set: r.set, code: r.code, finish: r.finish, folder: r.folder.slice(0, 40).trim() };
    // Manche Listen hängen die Nummer an den Namen: "Charizard - 4/102".
    const tail = r.name.match(/[\s(#-]+([a-z]{0,5}\d+[a-z]?\/[a-z]{0,5}\d+)\)?$/i);
    e.number = r.number.replace(/^#/, '') || tail?.[1] || '';
    e.quantity = r.quantity === '' ? 1 : Math.floor(Number(r.quantity.replace(',', '.')));
    const condition = words(r.condition).replace(/\b(1st edition|unlimited|reverse|holofoil|holo|foil)\b/g, '').trim();
    e.condition = american && condition === 'lp' ? 'EX' : CONDITIONS[condition] || 'NM';
    const language = words(r.lang);
    e.game = /lorcana/i.test(r.game + ' ' + r.set) ? 'lorcana' : /magic|\bmtg\b/i.test(r.game) ? 'magic' : /yu-?gi/i.test(r.game) ? 'yugioh' : 'pokemon';
    // „LOB-EN005“ nennt Set, Sprache und Nummer in einem. Die Seltenheit steht mal unter „Rarity“, mal in der Ausführung.
    const print = e.game === 'yugioh' && /^([a-z0-9]+)-(en|de|e|g)?([a-z]*\d+)$/i.exec(e.number || r.code);
    if (print) { [, e.code] = print; e.set = ''; e.number = print[3]; }
    if (e.game === 'yugioh') e.finish = r.rarity || r.finish;
    e.lang = LANGS[language] || (/japan/i.test(r.game + ' ' + r.set) ? 'ja' : '');
    const grade = /^(|ungraded|raw|none|no|false|n a|0)$/.test(words(r.grade)) ? '' : `Bewertung: ${r.grade}`;
    e.note = [grade, r.note].filter(Boolean).join('. ') || null;
    e.price = toCents(r.price); e.bought = toDay(r.bought); e.added = toDay(r.added);
    e.wish = yes(r.watch) && !(e.quantity > 0);
    if (r.game && /one piece|digimon|dragon ?ball|flesh|weiss|star wars|riftbound|sports?|union arena|gundam/i.test(r.game)) e.problem = 'Anderes Spiel';
    else if (language && !LANGS[language]) e.problem = `Sprache ${r.lang} gibt es hier nicht`;
    else if (!(e.quantity > 0) && !e.wish) e.problem = 'Anzahl ist 0';
    else if (e.quantity > 99999) e.problem = 'Anzahl ist zu groß';
    else if (!e.number && !e.name) e.problem = 'Name und Nummer fehlen';
    return e;
  });
}

// --- Set finden --------------------------------------------------------------

const setKey = t => words(t).replace(/\b(and|the|tcg|pokemon)\b/g, ' ').replace(/\benergies\b/g, 'energy')
  .replace(/^mcdonalds promos (?=\d{4})/, 'mcdonalds collection ').replace(/\b0+(?=\d)/g, '').replace(/\s+/g, ' ').trim();
const codeKey = t => plain(t).replace(/[^a-z0-9.]/g, '').replace(/([a-z])0+(?=\d)/g, '$1');
// Namen bei TCGplayer und Collectr, die vom Katalog abweichen.
const ALIAS = {
  expedition: ['ecard1'], 'base set shadowless': ['base1'], 'base set unlimited': ['base1'], 'base set 1st edition': ['base1'], base: ['base1'],
  'hidden fates': ['sm115', 'sma'], 'hidden fates shiny vault': ['sma'], 'generations radiant collection': ['g1'], 'legendary treasures': ['bw11', 'rc'],
  'legendary treasures radiant collection': ['rc', 'bw11'], 'card 151': ['sv03.5'], 'scarlet violet 151': ['sv03.5'], 'celebrations classic collection': ['cel25cc', 'cel25'],
  'heartgold soulsilver': ['hgss1'], 'hs unleashed': ['hgss2'], 'hs undaunted': ['hgss3'], 'hs triumphant': ['hgss4'], 'southern islands': ['si1'],
  'mcdonalds 25th anniversary promos': ['2021swsh'], 'mcdonalds 25th anniversary': ['2021swsh'], 'black star promos': ['basep'],
  'sm base set': ['sm1'], '30th celebration classic collection': ['30th-c'], 'best of promos': ['bog'],
};
const PROMOS = [[/scarlet|\bsv/, 'svp'], [/sword|swsh/, 'swshp'], [/mega evolution|\bme[gp]?\b/, 'mep'], [/\bsun|\bsm/, 'smp'], [/\bxy/, 'xyp'], [/black white|\bbw/, 'bwp'],
  [/hgss|heartgold/, 'hgssp'], [/diamond|\bdp/, 'dpp'], [/nintendo/, 'np'], [/wotc|wizards/, 'basep']];

// sets: [{ id, abbreviation, official_count, names: [...] }]
export function setFinder(sets) {
  const byName = new Map(), byCode = new Map(), ids = new Set(sets.map(s => s.id)), put = (m, k, id) => { if (k) m.set(k, (m.get(k) || new Set()).add(id)); };
  for (const s of sets) {
    for (const n of s.names) put(byName, setKey(n), s.id);
    put(byCode, codeKey(s.id.replace(/^ja:/, '')), s.id); put(byCode, codeKey(s.abbreviation || ''), s.id);
  }
  // Teilsets wie "swsh9tg" gehören zum Hauptset "swsh9".
  const family = id => [id, ...sets.filter(s => gameId(id) === 'pokemon' && s.id.startsWith(id) && /^[a-z]{2}$/.test(s.id.slice(id.length))).map(s => s.id)];
  function find(e, lang) {
    const local = list => [...(list || [])].filter(id => ids.has(id) && gameId(id) === (e.game || 'pokemon') && (id.startsWith('ja:') === (lang === 'ja')));
    const [, prefix = '', rest = ''] = e.set.match(/^([a-z]{1,5}[\d.]*[a-z]{0,2})\s*(?::|\s-)\s*(.+)$/i) || [];
    const tries = [
      () => ALIAS[setKey(e.set)], () => byName.get(setKey(e.set)), () => byName.get(setKey(e.set.replace(/^ex /i, ''))),
      () => rest && ALIAS[setKey(rest)], () => rest && !/promo/i.test(rest) && byName.get(setKey(rest)), () => /\d/.test(prefix) && byCode.get(codeKey(prefix)),
      () => /promo/i.test(e.set) && PROMOS.filter(([p]) => p.test(setKey(e.set))).slice(0, 1).map(([, id]) => id),
      // Trainer Kits sind im Katalog je Hälfte ein eigenes Set, der Kartenname entscheidet.
      () => /trainer kit/i.test(e.set) && sets.filter(s => s.names.some(n => { const m = plain(n).match(/^(\w+) trainer kit.*\((.+)\)/); return m && plain(e.set).includes(m[2]) && setKey(e.set).replace(/^hgss/, 'hs').startsWith(m[1]); })).map(s => s.id),
      () => / base set$/.test(setKey(e.set)) && byName.get(setKey(rest || e.set).replace(/ ?base set$/, '') || setKey(prefix)),
      () => byCode.get(codeKey(e.code)), () => !e.set.includes(' ') && byCode.get(codeKey(e.set)),
    ];
    for (const t of tries) { const hit = local(t() || []); if (hit.length) return [...new Set(hit.flatMap(family))]; }
    return [];
  }
  return { find, sized: (n, lang, game = 'pokemon') => sets.filter(s => s.official_count === n && gameId(s.id) === game && s.id.startsWith('ja:') === (lang === 'ja')).map(s => s.id) };
}

// --- Karte finden ------------------------------------------------------------

export const numberKey = t => plain(t).split('/')[0].replace(/[^a-z0-9?!]/g, '').replace(/(^|[a-z])0+(?=\d)/g, '$1');
const totalOf = t => { const m = t.match(/\/\s*0*(\d+)\s*$/); return m ? Number(m[1]) : null; };
const nameKey = t => words(t.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s[-–]\s.*$/, ' ').replace(/[a-z]{0,5}\d+\/[a-z]{0,5}\d+/gi, ' ')).split(' ').filter(Boolean);
export function sameName(a, b) {
  const [x, y] = [nameKey(a), nameKey(b)]; if (!x.length || !y.length) return false;
  if (x.join('') === y.join('')) return true;
  const [small, big] = x.length <= y.length ? [x, y] : [y, x]; return small.every(w => big.includes(w));
}

// loadCards(setIds) liefert [{ id, set_id, number, texts: [{ lang, name }] }], extraNames: Map von Karte zu englischem Namen.
export async function matchCards(entries, sets, loadCards, lang, extraNames = new Map()) {
  const finder = setFinder(sets), bySet = new Map();
  async function need(ids) {
    const fresh = [...new Set(ids)].filter(id => !bySet.has(id)); fresh.forEach(id => bySet.set(id, []));
    if (fresh.length) for (const c of await loadCards(fresh)) bySet.get(c.set_id)?.push(c);
  }
  const fits = (e, c) => c.texts.some(t => [t.name, ...(t.other_names || [])].some(n => sameName(e.name, n))) || extraNames.has(c.id) && sameName(e.name, extraNames.get(c.id));
  const open = entries.filter(e => !e.problem).map(e => ({ e, want: e.lang || lang }));
  for (const o of open) { o.sets = finder.find(o.e, o.want); o.card = null; o.unsure = false; }
  await need(open.flatMap(o => o.sets));

  function pick(o, setIds, strict) {
    const pool = setIds.flatMap(id => bySet.get(id) || []), key = numberKey(o.e.number);
    // Promos stehen mal als "SWSH261", mal als "261" in der Liste.
    const hits = !key ? pool.filter(c => fits(o.e, c)) : pool.filter(c => {
      const k = numberKey(c.number); return k === key || (/^\d+$/.test(key) ? k.replace(/^[a-z]+/, '') === key && !pool.some(x => numberKey(x.number) === key) : false);
    });
    const named = o.e.name ? hits.filter(c => fits(o.e, c)) : hits;
    if (named.length) { o.card = named[0]; o.unsure = named.length > 1 && (!key || strict); return true; }
    if (hits.length && !strict) { o.card = hits[0]; o.unsure = true; return true; }
    return false;
  }
  const rest = open.filter(o => !(o.sets.length && pick(o, o.sets, false) && !o.unsure));
  // Ohne passendes Set hilft die Gesamtzahl: "11/108" und der Name genügen meist.
  for (const o of rest) { const n = totalOf(o.e.number); o.more = n ? finder.sized(n, o.want, o.e.game) : []; }
  await need(rest.flatMap(o => o.more));
  for (const o of rest) {
    const before = [o.card, o.unsure];
    if (!pick(o, o.more, true)) [o.card, o.unsure] = before;
    if (!o.card) o.e.problem = o.want === 'ja' && !sets.some(s => s.id.startsWith('ja:')) ? 'Japanische Karten fehlen noch im Katalog'
      : !o.sets.length ? (o.e.set ? 'Set nicht erkannt' : 'Kein Set angegeben') : !o.e.number ? 'Keine Kartennummer, vielleicht ein versiegeltes Produkt' : 'Nummer gibt es in diesem Set nicht';
  }
  for (const o of open) if (o.card) {
    const has = o.card.texts.map(t => t.lang);
    // Eine Karte, die es nur in einer Sprache gibt, kann nur diese sein. Eine Angabe in der Datei gilt aber immer.
    o.e.cardLang = has.includes(o.want) ? o.want : !o.e.lang && has.length === 1 ? has[0] : null;
    if (!o.e.cardLang) o.e.problem = `Karte gibt es im Katalog nicht auf ${{ de: 'Deutsch', en: 'Englisch', ja: 'Japanisch' }[o.want]}`;
    else { o.e.card = o.card; o.e.mismatch = o.unsure; o.e.unsure = o.unsure ? 'Name oder Nummer passt nicht. Hake die Karte an, wenn sie stimmt.' : ''; }
  }
  return entries;
}

// --- Ausführung finden -------------------------------------------------------

// Liefert die passende Ausführung. unsure: Die Datei nennt eine, die es im Katalog nicht gibt.
export function chooseVariant(e, variants, variantName) {
  const exact = e.finish && variants.find(v => plain(variantName(v)) === plain(readableStamps(e.finish))); if (exact) return { variant: exact, unsure: false };
  if (variants.some(v => RARITIES[v.finish])) {
    const wanted = plain(e.finish).replace(/[^a-z0-9]+/g, ' ').trim(), hit = wanted && variants.filter(v => wanted.includes(v.finish.replaceAll('-', ' '))).sort((a, b) => b.finish.length - a.finish.length)[0];
    return { variant: hit || [...variants].sort((a, b) => FINISHES.indexOf(a.finish) - FINISHES.indexOf(b.finish))[0] || null, unsure: !hit && variants.length > 1 };
  }
  const t = plain(`${e.finish} ${(e.name.match(/\([^)]*\)/g) || []).join(' ')}`), set = plain(e.set);
  const finish = /reverse/.test(t) ? 'reverse' : /non.?holo|normal|regular/.test(t) ? 'normal' : /holo|foil/.test(t) || yes(e.finish) ? variants.some(v => v.finish === 'foil') ? 'foil' : 'holo' : null;
  const first = /1st|first ed|1\. ?(auflage|edition)/.test(t + ' ' + set), shadowless = /shadowless|schattenlos/.test(t + ' ' + set);
  const foil = /master ?ball|meisterball/.test(t) ? /master|meister/ : /pok[e]? ?ball/.test(t) ? /pok[e]? ?ball/ : /cosmos|kosmos/.test(t) ? /cosmos|kosmos/ : null;
  const isFirst = v => v.stamps.includes('1. Auflage'), isShadowless = v => plain(v.subtype) === 'schattenlos';
  const misses = v => [finish && v.finish !== finish, isFirst(v) !== first, !first && isShadowless(v) !== shadowless, foil && !foil.test(plain(v.foil))];
  const score = v => misses(v).reduce((n, m, i) => n + (m ? [1000, 500, 300, 400][i] : 0), 0) + (v.subtype && v.subtype !== 'unbegrenzt' ? 10 : 0) + v.stamps.length
    + (v.foil && !foil ? 1 : 0) + (v.size && v.size !== 'Standard' ? 1 : 0) + FINISHES.indexOf(v.finish) / 10;
  const variant = [...variants].sort((a, b) => score(a) - score(b))[0]; if (!variant) return { variant: null, unsure: true };
  const missed = misses(variant), choice = new Set(variants.map(v => v.finish)).size > 1;
  return { variant, unsure: !!(missed[0] && choice || first && missed[1] || missed[3]) };
}

// Fasst gleiche Zeilen zusammen und baut die Daten für collection_load.
export function toData(entries, { prices, folders }) {
  const items = new Map(), wishes = new Map(), names = new Map();
  for (const e of entries) {
    if (e.wish) { wishes.set(`${e.card.id} ${e.cardLang}`, { card_id: e.card.id, lang: e.cardLang, variant_key: null, note: e.note }); continue; }
    const folder = folders && e.folder ? [names.get(plain(e.folder)) || (names.set(plain(e.folder), e.folder), e.folder)] : [];
    const item = { card_id: e.card.id, variant_key: e.variant.variant_key, lang: e.cardLang, condition: e.condition, purchase_price: prices ? e.price : null,
      purchase_date: e.bought, note: e.note, folders: folder };
    const key = JSON.stringify(item), old = items.get(key);
    if (old) old.quantity += e.quantity;
    else items.set(key, { ...item, quantity: e.quantity, created_at: e.added && `${e.added}T12:00:00Z`, name: e.name, number: e.number, set_name: e.set });
  }
  return { format: 'kartensammlung', version: 1, folders: [...names.values()].map(name => ({ name })), items: [...items.values()], wishes: [...wishes.values()] };
}
