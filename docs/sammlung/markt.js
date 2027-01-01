// Liest gekaufte Karten aus Cardmarket ein: die Dateien der eigenen Käufe und kopierten Text (Bestellung, Mail, Wants-Liste).
// Kennt weder Seite noch Datenbank, beides kommt über Funktionen herein.
//
// Die Datei je Bestellung (ArticlesFromShipment….csv) ist an einer echten geprüft (01.01.2027): idProduct;groupCount;price;idLanguage;condition;isFoil;…,
// Zustand und Sprache als Zahl, Preis je Stück, keine Namen. Nur aus einer Ankündigung bekannt sind „product ID“ und „localized product name“ in der Liste der gekauften Artikel (news.cardmarket.com).
// Für kopierten Text gibt es keine Beschreibung. Deshalb liest parseText großzügig, und die Vorschau zeigt jede Karte zum Abhaken.
import { CONDITIONS, LANGS, matchCards, numberKey, sameName, setFinder, toCents, toDay, words, yes } from './import.js?v=10';
import { GAMES, gameId } from './spiele.js?v=6';

const LANGUAGE_ID = { 1: 'en', 3: 'de', 7: 'ja' };   // Nummern, unter denen Cardmarket die Sprachen führt
const OTHER_ID = { 2: 'Französisch', 4: 'Spanisch', 5: 'Italienisch', 6: 'Chinesisch', 8: 'Portugiesisch', 9: 'Russisch', 10: 'Koreanisch', 11: 'Chinesisch' };
const OTHER = { french: 'Französisch', franzosisch: 'Französisch', spanish: 'Spanisch', spanisch: 'Spanisch', italian: 'Italienisch', italienisch: 'Italienisch', korean: 'Koreanisch', koreanisch: 'Koreanisch',
  portuguese: 'Portugiesisch', portugiesisch: 'Portugiesisch', russian: 'Russisch', russisch: 'Russisch', dutch: 'Niederländisch', niederlandisch: 'Niederländisch', polish: 'Polnisch', polnisch: 'Polnisch',
  thai: 'Thailändisch', thailandisch: 'Thailändisch', indonesian: 'Indonesisch', indonesisch: 'Indonesisch', 's chinese': 'Chinesisch', 't chinese': 'Chinesisch', chinesisch: 'Chinesisch', chinese: 'Chinesisch' };
const CONDITION_ID = ['', 'MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];
const entry = row => ({ row, name: '', set: '', code: '', number: '', quantity: 1, finish: '', folder: '', lang: '', condition: 'NM', note: null, price: null, bought: null, added: null, wish: false });
const foreign = name => `Sprache ${name} gibt es hier nicht`;

// --- Dateien -----------------------------------------------------------------

const COLUMNS = {
  product: ['idproduct', 'product id', 'produkt id', 'produktnummer'], name: ['localized product name', 'lokalisierter produktname', 'article', 'artikel', 'product name', 'name'],
  quantity: ['groupcount', 'amount', 'anzahl', 'quantity', 'count', 'menge'], price: ['price', 'article value', 'artikelwert', 'preis', 'einzelpreis'], language: ['idlanguage', 'language', 'sprache'],
  condition: ['condition', 'zustand'], reverse: ['isreverseholo'], foil: ['isfoil'], first: ['isfirsted'], set: ['expansion', 'erweiterung'], bought: ['date of purchase', 'kaufdatum', 'gekauft am'],
};
// Auch andere Apps haben eine Spalte „Product ID“, dort steht sie aber für die Nummer bei TCGplayer.
export const isMarketTable = header => { const h = header.map(words); return h.includes('idproduct') || h.some(k => COLUMNS.product.includes(k)) && h.some(k => COLUMNS.name.slice(0, 4).includes(k)); };

export function readMarketTable({ header, rows }) {
  const keys = header.map(words), at = Object.fromEntries(Object.entries(COLUMNS).map(([f, names]) => [f, names.map(n => keys.indexOf(n)).find(i => i >= 0) ?? -1]));
  return rows.map((r, n) => {
    const v = f => r[at[f]] || '', e = entry(n), language = words(v('language'));
    e.product = Number(v('product')) || null; e.name = v('name'); e.set = v('set');
    e.quantity = v('quantity') === '' ? 1 : Math.floor(Number(v('quantity')));
    e.price = toCents(v('price')); e.bought = toDay(v('bought'));
    e.condition = CONDITION_ID[v('condition')] || CONDITIONS[words(v('condition'))] || 'NM';
    e.finish = yes(v('reverse')) ? 'Reverse Holo' : yes(v('foil')) ? 'Foil' : ''; if (yes(v('first'))) e.finish += ' 1st Edition';
    e.lang = LANGUAGE_ID[language] || LANGS[language] || '';
    if (language && !e.lang) e.problem = foreign(OTHER_ID[language] || OTHER[language] || v('language'));
    else if (!e.product && !e.name) e.problem = 'Keine Karte';
    else if (!(e.quantity > 0 && e.quantity < 1e5)) e.problem = 'Anzahl ist nicht lesbar';
    return e;
  });
}

// --- Kopierter Text ----------------------------------------------------------

const COUNT = /^\s*(\d{1,4})\s*[x×](?=\s|$)\s*/i, MONEY = /(\d[\d.]*,\d{2}|\d[\d,]*\.\d{2})\s*(?:€|EUR\b)|€\s*(\d[\d.]*,\d{2}|\d[\d,]*\.\d{2})/gi;
const CODE = /\(([a-z0-9][a-z0-9.]{1,6})\s+([a-z]{0,5}\d+[a-z]?)\)/i, PRINT = /\(([a-z0-9]{3,5}-[a-z]{0,2}[a-z]?\d{3})\)/i;
const END = /^(zwischensumme|warenwert|artikelwert|versand|gesamt|summe|treuhand|subtotal|article value|items? value|shipping|total|trustee)/i;
const VALUE = /^(warenwert|artikelwert|article value|items? value)/i, BOUGHT = /(bestellt|gekauft|bezahlt|kaufdatum|bestelldatum|purchased|ordered|paid|unpaid|date of purchase|order date)/i;
const amounts = t => [...t.matchAll(MONEY)].map(m => toCents(m[1] || m[2]) || 0);

export function parseText(text) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/[\u00a0\u202f]/g, ' ').replace(/[\u200b-\u200f\ufeff]/g, '').split('\n').map(l => l.trim()).filter(Boolean);
  const counted = lines.some(l => COUNT.test(l)), starts = l => counted ? COUNT.test(l) : CODE.test(l) || PRINT.test(l);
  const records = [], rest = []; let open = null;
  for (const [n, l] of lines.entries()) {
    // In einer Tabelle steht die Anzahl oft als bloße Zahl in der Zeile davor.
    if (starts(l)) records.push(open = [!counted && /^\d{1,3}$/.test(lines[n - 1] || '') ? `${lines[n - 1]}x ${l}` : counted ? l : l.replace(/^(\d{1,3})\t/, '$1x ')]);
    else if (END.test(l)) { open = null; rest.push(l); }
    else if (open && open.length < 12) open.push(l); else rest.push(l);
  }
  const entries = records.map((r, n) => readRecord(r, n));
  // Steht bei mehreren Exemplaren nur der Zeilenpreis da, verrät es der Warenwert der Bestellung.
  const at = rest.findIndex(l => VALUE.test(l)), value = at < 0 ? null : amounts(rest[at])[0] ?? amounts(rest[at + 1] || '')[0], priced = entries.filter(e => e.price);
  const total = f => priced.reduce((n, e) => n + f(e), 0);
  if (value && total(e => e.price) === value && total(e => e.price * e.quantity) !== value) for (const e of priced) e.price = Math.round(e.price / e.quantity);
  const days = rest.flatMap((l, n) => BOUGHT.test(l) || BOUGHT.test(rest[n - 1] || '') && /^\d/.test(l) ? [toDay(l.match(/\d{1,2}\.\d{1,2}\.\d{4}/)?.[0])] : []).filter(Boolean).sort();
  // Ohne Summen am Ende ist es eher eine Wants-Liste. Deren Preise sind Höchstpreise und der Zustand ist der schlechteste, der noch recht wäre.
  const order = rest.some(l => END.test(l)) && !/wants|wantlist|mindestzustand|min\. ?(zustand|condition)/i.test(text);
  for (const e of entries) { e.bought = order ? days[0] || null : null; if (!order) e.condition = 'NM'; }
  return { order, header: ['Text'], rows: records.map(r => [r.join(' | ')]), entries };
}

function readRecord(lines, row) {
  const e = entry(row), raw = lines.join('\t'), count = raw.match(COUNT); if (count) e.quantity = Number(count[1]);
  const prices = amounts(raw); e.price = prices[0] || null;
  const cells = raw.replace(COUNT, '').replace(MONEY, '\t').split(/\t|\s\|\s/).flatMap(c => c.split(/\s[-–]\s/)).map(c => c.replace(/^[\s,;-]+|[\s,;-]+$/g, '')).filter(Boolean);
  e.extra = []; let other = '';
  for (const c of cells) {
    const k = words(c);
    if (e.name && CONDITIONS[k] && (c.length > 2 || c === c.toUpperCase())) e.condition = CONDITIONS[k];
    else if (e.name && LANGS[k] && c.length > 2) e.lang ||= LANGS[k];
    else if (e.name && OTHER[k]) other ||= OTHER[k];
    else if (e.name && /^(reverse( holo)?|foil|1st edition|first edition|1 edition|erste edition)$/.test(k)) e.finish += ` ${k.replace(/^(first|1|erste) edition$/, '1st edition')}`;
    else if (e.name && !e.number && /^([a-z]{0,5}\d+[a-z]?)(\/[a-z]{0,5}\d+)?$/i.test(c)) e.number = c;
    else if (!e.name) readName(e, c); else e.extra.push(c);
  }
  if (!e.lang && other) e.problem = foreign(other);
  else if (!e.name) e.problem = 'Kartenname fehlt';
  else if (!(e.quantity > 0)) e.problem = 'Anzahl ist 0';
  return e;
}
// „Umbreon ex (PRE 161)“, „Dunkler Magier (LOB-DE005)“ oder „Alolan Exeggutor Scale Up Mega Drain (V.1) (30th Celebration)“
function readName(e, cell) {
  const print = cell.match(PRINT), code = !print && cell.match(CODE);
  if (print) { const [, set, number] = print[1].match(/^([^-]+)-(?:en|de|e|g)?([a-z]*\d+)$/i) || []; if (set) { e.code = set; e.number = number; e.game = 'yugioh'; } }
  if (code) { e.code = code[1]; e.number = code[2]; }
  const rest = cell.replace(PRINT, ' ').replace(CODE, ' '), version = rest.match(/\(V\.?\s?(\d+)\)/i); if (version) e.version = Number(version[1]);
  for (const [, inside] of rest.replace(/\(V\.?\s?\d+\)/i, ' ').matchAll(/\(([^()]+)\)/g)) {
    if (/^(reverse|foil|1st|first)/i.test(inside)) e.finish += ` ${inside}`; else e.set = inside.trim();
  }
  e.name = rest.replace(/\([^()]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

// --- Karten finden -----------------------------------------------------------

// load: products(nummern) und lines(erweiterungen) liefern Zeilen aus cardmarket_lines bzw. card_variants mit card_id, product_id, name, attacks, version, expansion,
// cards(ids) und inSets(setIds) Karten wie matchCards sie braucht, named(namen, nummern) Karten über alle Sets.
export async function matchMarket(entries, sets, load, lang) {
  const open = () => entries.filter(e => !e.problem && !e.card);
  const named = (e, c) => !e.name || c.texts.some(t => [t.name, ...(t.other_names || [])].some(n => sameName(e.name, n)));
  const take = (e, card, unsure) => {
    const has = card.texts.map(t => t.lang), want = e.lang || lang, got = has.includes(want) ? want : !e.lang && has.length === 1 ? has[0] : null;
    if (!got) { e.problem = `Karte gibt es im Katalog nicht auf ${{ de: 'Deutsch', en: 'Englisch', ja: 'Japanisch' }[want]}`; return; }
    e.card = card; e.cardLang = got; e.unsure = unsure || '';
  };

  // 1. Zeilen mit Erweiterung und Version, wie die App sie selbst für Wants-Listen schreibt. Sie ergeben die Produktnummer.
  const textual = open().filter(e => !e.product && !e.number && e.set), byText = new Map();
  if (textual.length) for (const l of await load.lines([...new Set(textual.map(e => e.set))])) {
    const key = [words(`${l.name.replace(' - ', ' ')} ${l.attacks || ''}`), l.expansion, l.version || 1].join('|'); byText.set(key, l.product_id);
  }
  for (const e of textual) e.product = byText.get([words(e.name), e.set, e.version || 1].join('|')) || null;
  const fromText = new Set(textual.filter(e => e.product));

  // 2. Die Produktnummer trifft genau.
  const numbered = open().filter(e => e.product), owners = new Map();
  if (numbered.length) {
    for (const v of await load.products([...new Set(numbered.map(e => e.product))])) owners.set(v.product_id, (owners.get(v.product_id) || new Set()).add(v.card_id));
    const cards = new Map((await load.cards([...new Set([...owners.values()].flatMap(s => [...s]))])).map(c => [c.id, c]));
    for (const e of numbered) {
      const list = [...(owners.get(e.product) || [])].map(id => cards.get(id)).filter(Boolean); if (!list.length) continue;
      const right = list.filter(c => fromText.has(e) || named(e, c)), pool = right.length ? right : list;
      take(e, pool[0], pool.length > 1 ? 'Cardmarket fasst hier mehrere Karten zusammen. Bitte vergleichen.' : right.length ? '' : 'Der Name passt nicht. Bitte vergleichen.'); if (e.card) e.mismatch = !right.length;
      if (e.card) e.only = e.product;
    }
  }

  // 3. Set und Nummer wie beim Import aus anderen Apps. Ohne Angabe zum Spiel kommt jedes infrage, ohne Angabe zur Sprache auch Japanisch.
  const finder = setFinder(sets), doubt = new Map();
  const find = (e, game, want) => finder.find({ ...e, game }, want);
  for (const e of open()) if (!e.set && !e.code) e.set = (e.extra || []).find(c => c.length > 3 && Object.keys(GAMES).some(g => find({ set: c, code: '' }, g, e.lang || lang).length)) || '';
  for (const want of new Set([lang, 'ja'])) for (const game of Object.keys(GAMES)) {
    const tries = open().filter(e => (!e.game || e.game === game) && (want === lang || !e.lang) && find(e, game, e.lang || want).length).map(e => [e, { ...e, game }]);
    if (!tries.length) continue;
    await matchCards(tries.map(([, t]) => t), sets, load.inSets, want);
    for (const [e, t] of tries) if (t.card && !t.mismatch) Object.assign(e, t); else if (!doubt.has(e)) doubt.set(e, t);
  }

  // 4. Kürzel, die der Katalog nicht kennt: Name und Nummer genügen, wenn nur eine Karte beides trägt.
  const last = open().filter(e => e.name && e.number);
  if (last.length) {
    const found = await load.named([...new Set(last.map(e => e.name))], [...new Set(last.flatMap(e => { const n = numberKey(e.number); return [e.number, n, n.toUpperCase(), n.padStart(2, '0'), n.padStart(3, '0')]; }))]);
    for (const e of last) {
      const hits = found.filter(c => numberKey(c.number) === numberKey(e.number) && named(e, c) && (!e.game || gameId(c.id) === e.game) && (!e.lang || c.texts.some(t => t.lang === e.lang)));
      if (hits.length === 1) take(e, hits[0], `Das Kürzel „${e.code || e.set}“ kennt der Katalog nicht. Name und Nummer passen nur zu dieser Karte.`);
    }
  }
  for (const e of open()) {
    const t = doubt.get(e);
    if (t) { Object.assign(e, t); if (e.card) e.unsure = 'Name oder Nummer passt nicht. Bitte vergleichen.'; } else e.problem = e.product ? 'Karte fehlt im Katalog, vielleicht ein versiegeltes Produkt' : e.set || e.code ? 'Set nicht erkannt' : 'Kein Set angegeben';
  }
  return entries;
}
