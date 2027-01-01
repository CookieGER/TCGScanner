// Kartenerkennung im Browser: Bildvergleich (MobileNet) von ganzer Karte und Motiv, dazu Name und Nummer (Tesseract).
import { ImageEmbedder } from './vendor/mediapipe/vision_bundle.mjs';
import { findCard, warp } from './rectify.js?v=5';
import Tesseract from './vendor/tesseract/tesseract.esm.min.js';

const url = p => new URL(p, import.meta.url).href;
// Je Spiel ein eigenes Verzeichnis. data hochzählen, wenn sich dessen Dateien ändern. images: Anfang der Bildadressen,
// name: Feld mit dem Kartennamen. compare: Vergleichsbilder dürfen geladen und Pixel für Pixel verglichen werden.
const GAMES = {
  pokemon: { path: 'data/', data: '?v=7', images: 'https://assets.tcgdex.net/', size: '/low.webp', texts: true, name: [0.13, 0.025, 0.62, 0.085], compare: true },
  // Der Name steht mit seinem Zusatz in zwei Zeilen unter dem Motiv, die Nummer nennt auch Sprache und Set: 42/204 • DE • 7.
  lorcana: { path: 'data/lorcana/', data: '?v=1', images: 'https://api.lorcana.ravensburger.com/images/', size: '', name: [0.03, 0.53, 0.94, 0.1], line: [0.02, 0.936, 0.34, 0.054], light: true, compare: false,
    // Orte sind quer bedruckt.
    turned: { name: [0.1, 0.46, 0.8, 0.16], line: [0.02, 0.92, 0.24, 0.078] } },
  // Viele Drucke teilen sich ein Motiv und damit eine Zeile im Verzeichnis. Den Druck nennt seit 2015 die Zeile unten links
  // (117/331 U, darunter 2X2 • DE), davor höchstens eine Nummer ohne Set. pictures: Alle Vergleichsbilder sind englisch.
  magic: { path: 'data/magic/', data: '?v=1', stored: 'scryfall:', picture: id => `https://cards.scryfall.io/grid/front/${id[0]}/${id[1]}/${id}.webp`, name: [0.05, 0.035, 0.76, 0.065],
    codes: [0.03, 0.915, 0.42, 0.065], both: true, pictures: 'en', top: 12, compare: true },
  // Alle Drucke einer Karte teilen sich ein Motiv, den Druck nennt die Nummer unter dem Bild: LOB-DE005. Auf Pendelkarten steht
  // sie unten links. Die Vergleichsbilder liegen geschützt, laden kann sie nur die App (seite.js).
  yugioh: { path: 'data/yugioh/', data: '?v=3', stored: 'ygo:', name: [0.05, 0.04, 0.76, 0.075], codes: [[0.6, 0.69, 0.36, 0.07], [0.02, 0.895, 0.36, 0.07]], dashed: true, both: true, pictures: 'en', top: 12, compare: true },
};
export const CARD_W = 630, CARD_H = 880; // Kartenformat 63 x 88 mm
export const MARGIN = 0.12;              // Rand um den Rahmen, je Seite, relativ zur Kartenbreite

const load = async (p, type, onBytes) => {
  const r = await fetch(url(p));
  if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
  if (type === 'json') return r.json();
  if (!onBytes || !r.body) return r.arrayBuffer();
  const parts = [], reader = r.body.getReader(); let size = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length; onBytes(value.length); }
  const all = new Uint8Array(size); let at = 0; for (const x of parts) { all.set(x, at); at += x.length; } return all.buffer;
};
// Größe der Dateien des Bildmodells, nur für die Anzeige beim Laden.
const WASM = 11153617, MODEL = 10889458, MB = 1e6;

// Gleicht Helligkeit und Hintergrund örtlich aus, damit kleine Schrift lesbar bleibt.
// light: helle Schrift auf dunklem Grund, wird umgekehrt.
function evenOut(g, W, H, light, R = 45) {
  const img = g.getImageData(0, 0, W, H), d = img.data, L = new Float32Array(W * H), I = new Float64Array((W + 1) * (H + 1));
  for (let j = 0; j < W * H; j++) L[j] = 0.3 * d[4 * j] + 0.59 * d[4 * j + 1] + 0.11 * d[4 * j + 2];
  for (let y = 0; y < H; y++) for (let x = 0, s = 0; x < W; x++) { s += L[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + s; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = Math.max(0, y - R) * (W + 1), b = Math.min(H, y + R) * (W + 1), l = Math.max(0, x - R), r = Math.min(W, x + R);
    const mean = (I[b + r] - I[a + r] - I[b + l] + I[a + l]) / ((b - a) / (W + 1) * (r - l)), j = 4 * (y * W + x);
    d[j] = d[j + 1] = d[j + 2] = 190 + (L[y * W + x] - mean) * (light ? -3 : 3);
  }
  g.putImageData(img, 0, 0);
}

const NAME = 0.3, NUMBER = 0.35;         // Gewicht von Name und Nummer gegenüber dem Bild
const WARP_W = 945, WARP_H = 1320;       // Größe der entzerrten Karte
// „Elsa - Schneekönigin“ steht auf der Karte in zwei Zeilen, die einzeln verglichen werden.
// Bei Karten mit zwei Seiten zählt die vordere.
const nameKey = t => t.split(' // ')[0].split(/ [-–] /).map(plain).filter(Boolean).join('|');
const digits = l => parseInt(l.replace(/^\D+/, ''), 10);
const plain = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

// Vierteldrehung im Uhrzeigersinn
function turn(card) {
  const c = document.createElement('canvas'); c.width = card.height; c.height = card.width;
  const g = c.getContext('2d', { willReadFrequently: true }); g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(card, 0, 0); return c;
}

// Buchstabenpaare, um bei sehr vielen Namen die aussichtslosen schnell auszusortieren.
const pairs = t => { const out = []; for (let i = 1; i < t.length; i++) out.push(t.charCodeAt(i - 1) * 128 + t.charCodeAt(i)); return out; };
// Setkürzel verwechselt die Texterkennung leicht: MOM und M0M gelten als gleich.
const codeKey = t => t.toUpperCase().replace(/O|Q|D/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6');

// Kennung eines Bilds, in 22 Zeichen verpackt
const uuid = b => { const h = [...atob(b)].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };

// Magic und Yu-Gi-Oh! liefern ihre Karten platzsparend: [Set, Nummer, Name, Zeile im Verzeichnis, Bild, gibt es auf Deutsch].
// o: Overframe bei Yu-Gi-Oh!, das Motiv reicht über den Rahmen hinaus. Denselben Druck kann es mit und ohne Rahmen geben, dann stehen beide hier.
function unpack(meta) {
  if (!meta.packed) return meta;
  const codes = meta.codes || Object.keys(meta.sets), cards = [], rest = [], prefix = meta.prefix || 'mtg:';
  for (const [s, l, name, row, picture, german] of meta.packed) {
    const [en, de] = meta.names[name], c = { id: `${prefix}${codes[s]}-${meta.prefix ? l.toLowerCase() : l}`, l, s: prefix + codes[s], e: en, h: de || undefined, n: german ? de || en : undefined };
    if (row == null) rest.push(c); else cards.push({ ...c, v: [row], im: picture, ...(/^of-/.test(picture) && { o: true }) });
  }
  return { ...meta, sets: Object.fromEntries(Object.entries(meta.sets).map(([k, [e, o]]) => [prefix + k, { e, o, k: k.toUpperCase() }])), cards, rest, ja: [] };
}

function distance(a, b) { // Levenshtein
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const q = [i];
    for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = q;
  }
  return p[b.length];
}

let shared;   // Bildmodell und Texterkennung sind groß und reichen für alle Spiele.

export class Scanner {
  async init(onStep = () => {}, game = 'pokemon') {
    onStep('Kartenverzeichnis laden');
    const at = this.game = GAMES[game], file = name => at.path + name + at.data;
    const meta = unpack(await load(file('cards.json'), 'json'));
    this.meta = meta; this.pools = {}; this.dim = meta.dim; this.inDim = meta.inDim; this.views = meta.views; this.scale = meta.scale;
    const own = meta.ja.filter(c => c.im).length, rows = meta.rows || meta.cards.length + own;
    // Die Größe steht im Verzeichnis, daher lässt sich sagen, wie viel noch fehlt.
    const total = this.views.length * (rows * this.dim + 4 * (this.dim + 1) * this.inDim) + (shared ? 0 : WASM + MODEL); let got = 0, told = -1;
    const onBytes = n => { got += n; const now = Math.min(Math.round(got / MB), Math.round(total / MB)); if (now >= told + 2 || told < 0) { told = now; onStep(`Scanner laden, ${now} von ${Math.round(total / MB)} MB`); } };
    this.index = new Int8Array(await load(file('index.bin'), '', onBytes));
    this.proj = new Float32Array(await load(file('projection.bin'), '', onBytes));
    if (this.index.length !== rows * this.dim * this.views.length) throw new Error('Kartenverzeichnis passt nicht zusammen');
    this.setLang('de');
    Object.assign(this, await (shared ||= this.tools(meta, onStep, onBytes).catch(e => { shared = null; throw e; })));
  }

  async tools(meta, onStep, onBytes) {
    const all = {}, model = new Uint8Array(await load('vendor/mediapipe/' + meta.model, '', onBytes));
    const wasm = URL.createObjectURL(new Blob([await load('vendor/mediapipe/vision_wasm_internal.wasm', '', onBytes)], { type: 'application/wasm' }));
    try { all.embedder = await ImageEmbedder.createFromOptions(
      { wasmLoaderPath: url('vendor/mediapipe/vision_wasm_internal.js'), wasmBinaryPath: wasm },
      { baseOptions: { modelAssetBuffer: model, delegate: 'CPU' }, runningMode: 'IMAGE', l2Normalize: true }); } finally { URL.revokeObjectURL(wasm); }
    all.small = document.createElement('canvas'); all.small.width = all.small.height = 224;
    all.sctx = all.small.getContext('2d', { willReadFrequently: true });
    all.sctx.imageSmoothingQuality = 'high';
    onStep('Texterkennung laden');
    all.ocr = await Tesseract.createWorker('deu', 1, {
      workerPath: url('vendor/tesseract/worker.min.js'), corePath: url('vendor/tesseract'),
      langPath: url('vendor/tesseract'), workerBlobURL: false });
    return all;
  }

  // Verglichen wird nur mit Karten der gewählten Sprache: 'de', 'en' oder 'ja'.
  setLang(lang) { Object.assign(this, this.pools[lang] ||= this.pool(lang)); }

  pool(lang) {
    const { meta } = this, sets = {}; let cards, rest;
    for (const [id, x] of Object.entries(meta.sets)) sets[id] = { n: lang === 'en' ? x.e || x.n : x.n || x.e, o: x.o, k: x.k };
    // v: Zeilen im Verzeichnis. t: weitere Namen, bei japanischen Karten vorn der deutsche.
    if (lang === 'ja') { cards = meta.ja.map(c => ({ ...c, v: c.v || [], t: c.t || [] })); rest = []; } else {
      const local = lang === 'de' ? c => ({ ...c, t: c.e ? [c.e] : [] })
        : c => ({ ...c, n: c.e || c.n, t: c.e && c.n ? [c.n] : [], ...(c.ie ? { im: c.ie } : c.im ? { im: c.im.replace(/^de\//, 'en/') } : {}) });
      const named = (c, n, t) => ({ ...c, n, t: t && t !== n ? [t] : [] });
      const has = c => lang === 'en' || c.n;
      cards = meta.rows ? meta.cards.filter(has).map(c => lang === 'de' ? named(c, c.n, c.e) : named(c, c.e, c.n || c.h)) : meta.cards.map((c, i) => ({ ...c, v: [i] })).filter(has).map(local); rest = meta.rest.filter(has).map(local);
    }
    const names = new Map();
    // Japanische Schrift liest die Texterkennung nicht, dort zählen Bild und Nummer.
    if (lang !== 'ja') cards.forEach((c, i) => { const k = nameKey(c.n); if (k) (names.get(k) || names.set(k, []).get(k)).push(i); });
    const codes = new Map(); if (this.game.codes) for (const x of Object.values(sets)) codes.set(codeKey(x.k), [...(codes.get(codeKey(x.k)) || []), x.k]);
    return { lang, sets, cards, rest, names, codes, texts: null, known: null, printed: null, totals: new Set(cards.map(c => sets[c.s].o).filter(Boolean)) };
  }

  // Schneidet die Karte auf WARP_W x WARP_H zu: an den gefundenen Kanten und, als Absicherung, am Rahmen.
  crops(src) {
    const cw = src.width / (1 + 2 * MARGIN), ch = cw * CARD_H / CARD_W, x = (src.width - cw) / 2, y = (src.height - ch) / 2;
    const guide = document.createElement('canvas'); guide.width = WARP_W; guide.height = WARP_H;
    const g = guide.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, x, y, cw, ch, 0, 0, WARP_W, WARP_H);
    const quad = findCard(src, MARGIN, CARD_W / CARD_H);
    return quad ? [warp(src, quad, WARP_W, WARP_H), guide] : [guide];
  }

  raw(card, [x, y, w, h]) {
    this.sctx.drawImage(card, x * card.width, y * card.height, w * card.width, h * card.height, 0, 0, 224, 224);
    const img = this.sctx.getImageData(0, 0, 224, 224), d = img.data;                                 // Graustufen: Regenbogenglanz stört weniger
    for (let j = 0; j < d.length; j += 4) d[j] = d[j + 1] = d[j + 2] = 0.3 * d[j] + 0.59 * d[j + 1] + 0.11 * d[j + 2];
    this.sctx.putImageData(img, 0, 0);
    return this.embedder.embed(this.small).embeddings[0].floatEmbedding;
  }

  // Verdichtete Bildvektoren einer entzerrten Karte, einer je Ansicht.
  vectors(crop) {
    const { dim, inDim } = this;
    return this.views.map((view, k) => {
      const v = this.raw(crop, view), base = k * inDim * (dim + 1), q = new Float32Array(dim); let n = 0;
      for (let d = 0; d < dim; d++) {
        let s = 0; const o = base + (d + 1) * inDim;
        for (let i = 0; i < inDim; i++) s += (v[i] - this.proj[base + i]) * this.proj[o + i];
        q[d] = s; n += s * s;
      }
      n = this.scale * (Math.sqrt(n) || 1); return q.map(x => x / n);
    });
  }

  // Ähnlichkeit je Karte. Bei Reverse Holo ist das Motiv unverändert, bei Holo der Rest der Karte.
  scores(crops) { return this.compare(crops.map(c => this.vectors(c))); }
  compare(all) {
    const { index, dim, cards, views } = this, V = views.length, rows = index.length / dim / V, best = views.map(() => new Float32Array(rows).fill(-1));
    const used = this.pools[this.lang].used ||= Uint32Array.from(new Set(cards.flatMap(c => c.v)));
    for (const vectors of all) vectors.forEach((q, k) => {
      for (const row of used) {
        let s = 0; const o = (row * V + k) * dim; for (let d = 0; d < dim; d++) s += q[d] * index[o + d];
        if (s > best[k][row]) best[k][row] = s;
      }
    });
    const out = new Float32Array(cards.length);
    for (let c = 0; c < out.length; c++) { const { v } = cards[c]; if (!v.length) continue; let s = 0; for (const b of best) { let m = -1; for (const row of v) if (b[row] > m) m = b[row]; s += m; } out[c] = s / V; }
    return out;
  }

  // Die ähnlichsten Zeilen des Verzeichnisses, über alle Sprachen. Reicht als Vorauswahl für den genauen Abgleich.
  closest(all, count) {
    const { index, dim, views } = this, V = views.length, rows = index.length / dim / V, best = new Float32Array(rows).fill(-1);
    for (const vectors of all) for (let r = 0; r < rows; r++) {
      let s = 0; for (let k = 0; k < V; k++) { const q = vectors[k], o = (r * V + k) * dim; for (let d = 0; d < dim; d++) s += q[d] * index[o + d]; }
      if (s > best[r]) best[r] = s;
    }
    const top = []; for (let r = 0; r < rows; r++) if (top.length < count || best[r] > best[top.at(-1)]) { top.push(r); top.sort((a, b) => best[b] - best[a]); if (top.length > count) top.pop(); }
    return top;
  }
  // Adresse des Vergleichsbilds zu einer Zeile des Verzeichnisses.
  image(row) {
    if (this.meta.rows && !this.images) { this.images = []; for (const c of this.meta.cards) this.images[c.v[0]] ||= c; }
    if (this.meta.rows) return this.images[row].im;
    this.images ||= [...this.meta.cards, ...this.meta.ja.filter(c => c.im)].map(c => c.im || c.ie); return this.images[row];
  }
  // Sprache auf dem Vergleichsbild.
  pictureLang(row) { const im = this.image(row); return this.game.pictures || (im.startsWith('pkm:') ? im.match(/^pkm:(en|ja)-/)?.[1] || 'de' : im.slice(0, 2)); }
  // Bildadresse, wie sie auch in der Datenbank steht.
  stored(card) { return !card.im ? null : card.im.startsWith?.('pkm:') ? card.im : this.game.stored ? this.game.stored + (typeof card.im === 'number' || card.o ? card.im : uuid(card.im)) : this.game.images + card.im; }
  // Bilder mit „pkm:“ liegen in der eigenen Ablage, weil TCGdex sie nicht hat (Promos).
  picture(row) { const im = this.image(row); if (im.startsWith('pkm:')) return im; return this.game.picture ? this.game.picture(uuid(im)) : this.game.stored ? this.game.stored + im : this.game.images + im + this.game.size; }

  async text(card, [x, y, w, h], width, params, light = this.game.light) {
    const c = document.createElement('canvas'); c.width = width; c.height = Math.round(h * card.height * width / (w * card.width));
    const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
    g.drawImage(card, x * card.width, y * card.height, w * card.width, h * card.height, 0, 0, c.width, c.height);
    evenOut(g, c.width, c.height, light);
    await this.ocr.setParameters(params);
    return (await this.ocr.recognize(c)).data.text;
  }

  // Liest Angaben wie 006/165 unten links und unten rechts auf der Karte.
  async readNumber(card, raw = []) {
    if (this.game.line) return this.readLine(card, raw);
    if (this.game.dashed) return this.readPrint(card, raw);
    if (this.game.codes) return this.readCodes(card, raw);
    const found = [], add = (n, of) => { if (this.totals.has(of) && !found.some(z => z.n === n && z.of === of)) found.push({ n, of }); };
    for (const x of [0.02, 0.55]) {
      const t = await this.text(card, [x, 0.915, 0.43, 0.075], 1300, { tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789/' });
      raw.push(t);
      for (const m of t.matchAll(/(\d{1,3})\s*\/\s*(\d{2,3})/g)) add(+m[1], +m[2]);
      for (const m of t.matchAll(/(?<!\d)(\d{3})[17](\d{3})(?!\d)/g)) add(+m[1], +m[2]);      // Schrägstrich als Ziffer gelesen
    }
    return found;
  }

  // Zeile wie 42/204 • DE • 7 oder 27/P1 • DE • 3. Gleiche Motive aus verschiedenen Sets unterscheidet nur sie.
  async readLine(card, raw) {
    const found = [], read = async (c, at) => {
      const t = await this.text(c, at, 1000, { tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' }); raw.push(t); this.parseLine(t, found);
    };
    await read(card, this.game.line);
    if (!found.length) await read(turn(card), this.game.turned.line);
    return found;
  }
  parseLine(t, found) {
    for (const m of t.matchAll(/(?<!\d)(\d{1,3})\s*[/|]\s*(\d{2,3}|[PC]\d)(?!\d)(?:\D{0,5}(DE|EN)(?:\D{0,5}(\d{1,2})(?!\d))?)?/g)) {
      const promo = /\D/.test(m[2]), of = promo ? null : +m[2], set = promo ? m[2] : m[4], known = Object.values(this.sets);
      if (promo ? !known.some(s => s.k === set) : !this.totals.has(of)) continue;
      found.push({ n: +m[1], of, set: known.some(s => s.k === set && (promo || s.o === of)) ? set : undefined, lang: m[3]?.toLowerCase() });
    }
  }

  // Magic: Nummer, Seltenheit, Setkürzel und Sprache in zwei Zeilen, meist weiß auf schwarz. Welche Nummer zu welchem Kürzel
  // gehört, ist nach der Texterkennung nicht immer klar, deshalb gilt jede Verbindung, die es als Karte gibt.
  async readCodes(card, raw) {
    let found = [];
    for (const light of [true, false]) {
      const t = await this.text(card, this.game.codes, 1100, { tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' }, light); raw.push(t); found = this.parseCodes(t);
      if (found.some(z => z.lang)) return found;
    }
    const t = await this.text(card, [0.04, 0.925, 0.92, 0.055], 1500, { tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789/' }, true); raw.push(t);
    // Ohne Sprachkürzel ist es wohl eine Karte von vor 2015: Nummer und Gesamtzahl stehen irgendwo in der Zeile.
    return [...found, ...[...t.matchAll(/(\d{1,3})\s*\/\s*(\d{2,3})/g)].filter(m => +m[1] <= +m[2] && this.totals.has(+m[2])).map(m => ({ n: +m[1], of: +m[2] }))];
  }
  // Yu-Gi-Oh!: LOB-DE005, dunkel oder hell gedruckt. Die Schrift ist klein und liegt dicht unter dem Bildrahmen, deshalb wird
  // zuerst ihre Zeile gesucht. Welche Karte gemeint ist, entscheidet printOf, wenn Bild und Name feststehen.
  async readPrint(card, raw) {
    const found = [], seen = new Set();
    for (const at of this.game.codes) for (const row of this.textRows(card, at)) for (const light of [false, true]) {
      const t = (await this.text(card, row, 900, { tessedit_pageseg_mode: '7', tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-' }, light)).trim(); raw.push(t);
      const text = t.replace(/[^A-Z0-9]/g, ''); if (text.length < 6 || text.length > 16 || seen.has(text)) continue;
      seen.add(text); found.push({ text, lang: { DE: 'de', EN: 'en' }[/(DE|EN)[A-Z]{0,2}[0-9OISBZ]{2,3}$/.exec(text)?.[1]] });
      if (/^[A-Z0-9]{2,5}(DE|EN)[A-Z]{0,2}\d{2,3}$/.test(text)) return [found.at(-1)];
    }
    return found;
  }
  // Die zwei Streifen im Feld, die am ehesten eine einzelne Textzeile sind: viele senkrechte Kanten, darüber und darunter wenige.
  textRows(card, [x, y, w, h]) {
    const W = 330, H = Math.round(h * card.height * W / (w * card.width)), c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(card, x * card.width, y * card.height, w * card.width, h * card.height, 0, 0, W, H); evenOut(g, W, H, false, 14);
    const d = g.getImageData(0, 0, W, H).data, sum = [0], line = Math.round(0.017 * H / h), edge = Math.round(0.004 * H / h), out = [];
    for (let j = 0; j < H; j++) { let n = 0; for (let i = 2; i < W - 2; i++) n += Math.min(60, Math.abs(d[4 * (j * W + i + 2)] - d[4 * (j * W + i - 2)])); sum.push(sum[j] + n / W); }
    const mean = (a, b) => { a = Math.max(0, a); b = Math.min(H, b); return b > a ? (sum[b] - sum[a]) / (b - a) : 0; };
    const score = []; for (let j = 0; j + line <= H; j++) score.push([mean(j, j + line) - (mean(j - edge, j) + mean(j + line, j + line + edge)) / 2, j]);
    for (const [, j] of score.sort((a, b) => b[0] - a[0])) if (out.every(o => Math.abs(o - j) > line * 0.6)) { out.push(j); if (out.length === 2) break; }
    return out.map(j => [x, y + (j - edge) / H * h, w, (line + 2 * edge) / H * h]);
  }
  // Vergleicht das Gelesene mit den Nummern aller Drucke derselben Karte. Es zählt nur ein eindeutiger Treffer.
  printOf(names, scores, first, numbers) {
    const top = names[first] >= 0.8 ? first : names.indexOf(Math.max(...names)), base = names[top] >= 0.8 ? top : scores[first] > 0.5 ? first : -1, hit = this.cards.map(() => false); if (base < 0) return hit;
    const name = this.cards[base].n, plain = t => codeKey(t);
    for (const z of numbers) {
      const read = plain(z.text), near = [];
      this.cards.forEach((c, i) => {
        if (c.n !== name) return;
        const set = this.sets[c.s].k, codes = c.l[0] === 'E' && c.l.length > 3 ? [set + c.l] : [set + 'DE' + c.l, set + 'EN' + c.l, set + c.l];
        // Ganz alte Drucke nennen keine Sprache (LOB-005), dafür gilt nur genaue Übereinstimmung.
        near.push([Math.min(...codes.map(k => { const d = distance(read, plain(k)); return d && k === set + c.l ? 9 : d; })), i]);
      });
      near.sort((a, b) => a[0] - b[0]);
      if (!(near[0]?.[0] <= (read.length > 7 ? 2 : 0))) continue;
      const { id } = this.cards[near[0][1]], same = near.filter(([, i]) => this.cards[i].id === id), next = near.find(([, i]) => this.cards[i].id !== id);
      if (!(next?.[0] <= near[0][0] + (near[0][0] ? 1 : 0))) for (const [, i] of same) hit[i] = true;
    }
    return hit;
  }
  parseCodes(t) {
    const words = t.toUpperCase().split(/[^A-Z0-9/|]+/).filter(Boolean), nums = new Set(), sets = new Set(); let lang;
    for (const w of words) {
      const m = /^[A-Z]?0*(\d{1,4})(?:[/|](\d{2,3}))?[A-Z]?$/.exec(w); if (m && +m[1] && !/^(199|20[0-3])\d$/.test(m[1])) nums.add(+m[1]);
      // Kürzel und Sprache stehen dicht beieinander, der Punkt dazwischen geht oft verloren: MOM•EN, MOMEN, MOM*DE.
      for (const [code, l] of [[w], ...[/^(.{3,5}?)[.*0]?(EN|DE)$/.exec(w)].filter(Boolean).map(x => [x[1], x[2]])]) if (code.length > 2 && code.length < 6) for (const k of this.codes.get(codeKey(code)) || []) { sets.add(k); lang ||= l; }
      if (w === 'EN' || w === 'DE') lang ||= w;
    }
    this.printed = this.pools[this.lang].printed ||= new Set(this.cards.map(c => `${this.sets[c.s].k} ${digits(c.l)}`));
    return [...nums].flatMap(n => [...sets].filter(set => this.printed.has(`${set} ${n}`)).map(set => ({ n, set, lang: lang?.toLowerCase() })));
  }

  async readName(card) {
    if (this.game.both) { // Schrift dunkel auf hell oder umgekehrt, je nach Rahmen
      const at = light => this.text(card, this.game.name, 1000, { tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' }, light), dark = await at(false);
      return this.bestName(dark) >= 0.8 ? dark : dark + '\n' + await at(true);
    }
    const read = (c, at) => this.text(c, at, 900, { tessedit_pageseg_mode: '11', tessedit_char_whitelist: '' }), text = await read(card, this.game.name);
    if (!this.game.turned || this.bestName(text) >= 0.65) return text;
    return text + '\n' + await read(turn(card), this.game.turned.name);
  }

  // Vergleicht den gelesenen Text unscharf mit allen Kartennamen. Liefert je Karte 0 bis 1.
  nameMatch(text) {
    const out = new Float32Array(this.cards.length), parts = new Set();
    const longest = this.game.line ? 8 : 4;
    for (const line of text.split('\n')) {
      const w = line.split(/[\s]+/).map(plain).filter(Boolean);
      for (let i = 0; i < w.length; i++) for (let j = i + 1; j <= Math.min(w.length, i + longest); j++) { const p = w.slice(i, j).join(''); if (p.length > 2) parts.add(p); }
    }
    let names = this.names;
    if (names.size > 12000) { // Sehr viele Namen: Nur die mit genug gemeinsamen Buchstabenpaaren genau vergleichen.
      const seen = new Set([...parts].flatMap(pairs)), grams = names.grams ||= [...names.keys()].map(n => [n, pairs(n)]);
      names = grams.filter(([, g]) => { let k = 0; for (const x of g) if (seen.has(x)) k++; return k >= 0.35 * g.length; }).map(([n]) => [n, names.get(n)]);
    }
    for (const [name, ids] of names) {
      let s = 0; const lines = name.split('|');
      for (const own of lines) {
        let best = 0;
        for (const p of parts) { const L = Math.max(p.length, own.length); if (Math.abs(p.length - own.length) < 0.35 * L) best = Math.max(best, 1 - distance(p, own) / L); }
        s += best / lines.length; if (best < 0.5) break;
      }
      if (s >= 0.65) for (const i of ids) if (s > out[i]) out[i] = s;
    }
    return out;
  }

  // Bester Name im gelesenen Text, auch von Karten ohne Bild.
  bestName(text) {
    this.known = this.pools[this.lang].known ||= new Map([...new Set([...this.cards, ...this.rest].map(c => nameKey(c.n)))].filter(n => n.length > 3).map(n => [n, [0]]));
    const own = this.names; this.names = this.known; try { return this.nameMatch(text)[0]; } finally { this.names = own; }
  }

  // Wie gut ein einzelner Name im gelesenen Text vorkommt, 0 bis 1.
  nameScore(text, name) {
    const own = this.names; this.names = new Map([[nameKey(name), [0]]]);
    try { return this.nameMatch(text)[0]; } finally { this.names = own; }
  }

  // Deutsche und englische Drucke haben dasselbe Bild. Passt der gelesene Name klar besser zur anderen Sprache, gilt sie.
  printedLang(card, text, numbers = []) {
    const said = numbers.find(z => z.lang)?.lang; if (said && this.inLang(card, said)) return said;   // Lorcana druckt die Sprache auf
    if (this.lang === 'ja' || !card.t.length) return this.lang;
    const other = this.nameScore(text, card.t[0]);
    const twin = { de: 'en', en: 'de' }[this.lang];
    return other >= 0.75 && other > this.nameScore(text, card.n) + 0.25 && this.inLang(card, twin) ? twin : this.lang;
  }

  // Dieselbe Karte mit den Angaben einer anderen Sprache.
  inLang(card, lang) {
    if (lang === this.lang) return card;
    const p = this.pools[lang] ||= this.pool(lang);
    return p.cards.find(c => c.id === card.id && c.o === card.o) || p.rest.find(c => c.id === card.id) || null;
  }

  // Dieselbe Karte in einer anderen Sprache, soweit es sich sagen lässt: erst gleiche Karte, dann gleiches Motiv, dann gleicher Name.
  // Japanische Karten haben eigene Nummern, deshalb gibt es dort meist mehrere Möglichkeiten.
  versions(card, lang, top = 9) {
    const p = this.pools[lang] ||= this.pool(lang), key = t => t && nameKey(t.replace(/-(?=(ex|gx|v|vmax|vstar)$)/i, ' ')), names = c => [c.n, ...c.t].map(key).filter(Boolean);
    const rows = new Set(card.v || []), known = new Set(names(card)), out = [];
    for (const c of [...p.cards, ...p.rest]) { const near = c.id === card.id ? 0 : c.v?.some(row => rows.has(row)) ? 1 : names(c).some(n => known.has(n)) ? 2 : 3; if (near < 3) out.push([near, c]); }
    return out.sort((a, b) => a[0] - b[0] || !!b[1].im - !!a[1].im).slice(0, top).map(([, c]) => ({ card: c, set: p.sets[c.s] }));
  }

  // Liefert Treffer, sicherster zuerst. sure = Nummer und zusätzlich Bild oder Name nennen dieselbe Karte.
  rank(scores, names, numbers, top = this.game.top || 8) {
    let first = 0; for (let i = 1; i < scores.length; i++) if (scores[i] > scores[first]) first = i;
    const hit = !numbers.length ? this.cards.map(() => false) : this.game.dashed ? this.printOf(names, scores, first, numbers) : this.game.codes ? this.cards.map(c => { const n = digits(c.l), s = this.sets[c.s]; return numbers.some(z => z.n === n && (z.set ? z.set === s.k : z.of === s.o)); })
      : this.cards.map(c => numbers.some(z => (z.of ?? null) === (this.sets[c.s].o ?? null) && z.n === parseInt(c.l, 10) && (!z.set || z.set === this.sets[c.s].k)));
    const val = scores.map((s, i) => s + NAME * names[i] + (hit[i] ? NUMBER : 0));
    // Von gleich guten Drucken steht der neueste vorn, so liegen sie im Verzeichnis.
    const order = []; for (let i = 0; i < val.length; i++) if (order.length < top || val[i] > val[order.at(-1)]) { let p = order.length; while (p && val[order[p - 1]] < val[i]) p--; order.splice(p, 0, i); if (order.length > top) order.pop(); }
    return order.map((i, r) => ({ card: this.cards[i], set: this.sets[this.cards[i].s], score: scores[i], number: hit[i], name: names[i], sure: r === 0 && hit[i] && (scores[i] >= scores[first] && (!this.game.codes || scores[i] > 0.5) || names[i] >= 0.8) }));
  }

  // Sucht nach Name, Nummer, Setname oder Setkürzel, auch in Karten ohne Vergleichsbild.
  // codes: aufgedruckte Kürzel je Set (sv09 → JTG), soweit sie nicht schon im Verzeichnis stehen.
  search(text, top = 30, codes = new Map()) {
    const flat = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    this.texts ||= [...this.cards, ...this.rest].map(c => {
      const set = this.sets[c.s], short = c.l.replace(/^0+(?=\d)/, '');
      return [c, flat(`${c.n} ${c.t.join(' ')}`), flat(`${set.n} ${set.k || ''}`), set.o ? [c.l, short, `${c.l}/${set.o}`, `${short}/${set.o}`].map(flat) : [flat(c.l), flat(short)]];
    });
    // Teilsets heißen etwa „SIT:TG“, auf der Karte steht nur SIT.
    const byCode = new Map();
    for (const id in this.sets) for (const code of new Set([this.sets[id].k || '', codes.get(id) || ''].flatMap(k => [flat(k), flat(k).split(':')[0]]))) if (code) byCode.has(code) ? byCode.get(code).add(id) : byCode.set(code, new Set([id]));
    // Auf der Karte steht hinter dem Kürzel die Sprache (JTG DE), die grenzt hier nichts ein.
    const words = flat(text).split(/\s+/).filter((w, i, all) => w && !(i && /^(de|en|jp|ja)$/.test(w) && byCode.has(all[i - 1])));
    if (!words.length) return [];
    const sets = words.map(w => byCode.get(w)), coded = sets.some(Boolean), out = [];
    for (const [card, name, set, nums] of this.texts) {
      if (!words.every((w, i) => sets[i]?.has(card.s) || (/\d/.test(w) ? nums.includes(w) || name.split(' ').includes(w) || set.split(' ').includes(w) : name.includes(w) || set.includes(w)))) continue;
      // „Mew“ ist auch das Kürzel von 151: Karten, die so heißen, stehen vor dem übrigen Set.
      out.push({ hit: { card, set: this.sets[card.s], image: !!card.im }, rank: (coded && words.every(w => name.includes(w)) ? 0 : 2) + !sets.some(s => s?.has(card.s)) });
      if (!coded && out.length >= top) break;
    }
    return out.sort((a, b) => a.rank - b.rank).slice(0, top).map(o => o.hit);
  }

  // frames: mehrere kurz nacheinander aufgenommene Bilder derselben Karte. Glanz wandert, die Karte bleibt.
  async identify(frames) {
    const t0 = performance.now(), sum = new Float32Array(this.cards.length), name = new Float32Array(this.cards.length), numbers = []; let read = '';
    const crops = frames.map(f => this.crops(f));
    for (const c of crops) this.scores(c).forEach((s, i) => { sum[i] += s / frames.length; });
    const t1 = performance.now();
    for (const [card] of crops) {
      try {
        if (this.lang !== 'ja') { const t = await this.readName(card); read += t + '\n'; this.nameMatch(t).forEach((s, i) => { if (s > name[i]) name[i] = s; }); }
        for (const z of await this.readNumber(card)) if (!numbers.some(q => q.n === z.n && q.of === z.of && q.set === z.set && q.text === z.text)) numbers.push(z);
      } catch (e) { console.warn('Texterkennung', e); }
      const [a, b] = this.rank(sum, name, numbers, 2);
      if (a.sure || a.score - b.score > 0.15) break;                                              // reicht schon
    }
    const results = this.rank(sum, name, numbers);
    return { results, lang: this.printedLang(results[0].card, read, numbers), numbers, read, ms: { image: Math.round(t1 - t0), number: Math.round(performance.now() - t1) } };
  }
}
