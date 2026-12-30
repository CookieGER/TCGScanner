// Kartenerkennung im Browser: Bildvergleich (MobileNet) von ganzer Karte und Motiv, dazu Name und Nummer (Tesseract).
import { ImageEmbedder } from './vendor/mediapipe/vision_bundle.mjs';
import { findCard, warp } from './rectify.js?v=4';
import Tesseract from './vendor/tesseract/tesseract.esm.min.js';

const url = p => new URL(p, import.meta.url).href;
// Je Spiel ein eigenes Verzeichnis. data hochzählen, wenn sich dessen Dateien ändern. images: Anfang der Bildadressen,
// name: Feld mit dem Kartennamen. compare: Vergleichsbilder dürfen geladen und Pixel für Pixel verglichen werden.
const GAMES = {
  pokemon: { path: 'data/', data: '?v=4', images: 'https://assets.tcgdex.net/', size: '/low.webp', name: [0.13, 0.025, 0.62, 0.085], compare: true },
  // Der Name steht mit seinem Zusatz in zwei Zeilen unter dem Motiv, die Nummer nennt auch Sprache und Set: 42/204 • DE • 7.
  lorcana: { path: 'data/lorcana/', data: '?v=1', images: 'https://api.lorcana.ravensburger.com/images/', size: '', name: [0.03, 0.53, 0.94, 0.1], line: [0.02, 0.936, 0.34, 0.054], light: true, compare: false,
    // Orte sind quer bedruckt.
    turned: { name: [0.1, 0.46, 0.8, 0.16], line: [0.02, 0.92, 0.24, 0.078] } },
};
export const CARD_W = 630, CARD_H = 880; // Kartenformat 63 x 88 mm
export const MARGIN = 0.12;              // Rand um den Rahmen, je Seite, relativ zur Kartenbreite

const load = async (p, type) => {
  const r = await fetch(url(p));
  if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
  return type === 'json' ? r.json() : r.arrayBuffer();
};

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
const nameKey = t => t.split(/ [-–] /).map(plain).filter(Boolean).join('|');
const plain = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

// Vierteldrehung im Uhrzeigersinn
function turn(card) {
  const c = document.createElement('canvas'); c.width = card.height; c.height = card.width;
  const g = c.getContext('2d', { willReadFrequently: true }); g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(card, 0, 0); return c;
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
    const meta = await load(file('cards.json'), 'json');
    this.meta = meta; this.pools = {}; this.dim = meta.dim; this.inDim = meta.inDim; this.views = meta.views; this.scale = meta.scale;
    this.index = new Int8Array(await load(file('index.bin')));
    this.proj = new Float32Array(await load(file('projection.bin')));
    const own = meta.ja.filter(c => c.im).length;
    if (this.index.length !== (meta.cards.length + own) * this.dim * this.views.length) throw new Error('Kartenverzeichnis passt nicht zusammen');
    this.setLang('de');
    Object.assign(this, await (shared ||= this.tools(meta, onStep).catch(e => { shared = null; throw e; })));
  }

  async tools(meta, onStep) {
    const all = {};
    onStep('Bildmodell laden');
    all.embedder = await ImageEmbedder.createFromOptions(
      { wasmLoaderPath: url('vendor/mediapipe/vision_wasm_internal.js'), wasmBinaryPath: url('vendor/mediapipe/vision_wasm_internal.wasm') },
      { baseOptions: { modelAssetPath: url('vendor/mediapipe/' + meta.model), delegate: 'CPU' }, runningMode: 'IMAGE', l2Normalize: true });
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
      const has = c => lang === 'en' || c.n;
      cards = meta.cards.map((c, i) => ({ ...c, v: [i] })).filter(has).map(local); rest = meta.rest.filter(has).map(local);
    }
    const names = new Map();
    // Japanische Schrift liest die Texterkennung nicht, dort zählen Bild und Nummer.
    if (lang !== 'ja') cards.forEach((c, i) => { const k = nameKey(c.n); if (k) (names.get(k) || names.set(k, []).get(k)).push(i); });
    return { lang, sets, cards, rest, names, texts: null, known: null, totals: new Set(cards.map(c => sets[c.s].o).filter(Boolean)) };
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
    const { index, dim, cards, views } = this, V = views.length, best = views.map(() => new Float32Array(cards.length).fill(-1));
    for (const vectors of all) vectors.forEach((q, k) => {
      for (let c = 0; c < cards.length; c++) for (const row of cards[c].v) {
        let s = 0; const o = (row * V + k) * dim; for (let d = 0; d < dim; d++) s += q[d] * index[o + d];
        if (s > best[k][c]) best[k][c] = s;
      }
    });
    const out = new Float32Array(cards.length);
    for (let c = 0; c < out.length; c++) { if (!cards[c].v.length) continue; let s = 0; for (const b of best) s += b[c]; out[c] = s / V; }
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
  image(row) { this.images ||= [...this.meta.cards, ...this.meta.ja.filter(c => c.im)].map(c => c.im || c.ie); return this.images[row]; }

  async text(card, [x, y, w, h], width, params) {
    const c = document.createElement('canvas'); c.width = width; c.height = Math.round(h * card.height * width / (w * card.width));
    const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
    g.drawImage(card, x * card.width, y * card.height, w * card.width, h * card.height, 0, 0, c.width, c.height);
    evenOut(g, c.width, c.height, this.game.light);
    await this.ocr.setParameters(params);
    return (await this.ocr.recognize(c)).data.text;
  }

  // Liest Angaben wie 006/165 unten links und unten rechts auf der Karte.
  async readNumber(card, raw = []) {
    if (this.game.line) return this.readLine(card, raw);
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

  async readName(card) {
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
    for (const [name, ids] of this.names) {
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
    this.known ||= new Map([...new Set([...this.cards, ...this.rest].map(c => nameKey(c.n)))].filter(n => n.length > 3).map(n => [n, [0]]));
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
    return other >= 0.75 && other > this.nameScore(text, card.n) + 0.25 ? { de: 'en', en: 'de' }[this.lang] : this.lang;
  }

  // Dieselbe Karte mit den Angaben einer anderen Sprache.
  inLang(card, lang) {
    if (lang === this.lang) return card;
    const p = this.pools[lang] ||= this.pool(lang);
    return p.cards.find(c => c.id === card.id) || p.rest.find(c => c.id === card.id) || null;
  }

  // Liefert Treffer, sicherster zuerst. sure = Nummer und zusätzlich Bild oder Name nennen dieselbe Karte.
  rank(scores, names, numbers, top = 8) {
    const hit = this.cards.map(c => numbers.some(z => (z.of ?? null) === (this.sets[c.s].o ?? null) && z.n === parseInt(c.l, 10) && (!z.set || z.set === this.sets[c.s].k)));
    let first = 0; for (let i = 1; i < scores.length; i++) if (scores[i] > scores[first]) first = i;
    const val = scores.map((s, i) => s + NAME * names[i] + (hit[i] ? NUMBER : 0));
    const order = [...val.keys()].sort((a, b) => val[b] - val[a]).slice(0, top);
    return order.map((i, r) => ({ card: this.cards[i], set: this.sets[this.cards[i].s], score: scores[i], number: hit[i], name: names[i], sure: r === 0 && hit[i] && (i === first || names[i] >= 0.8) }));
  }

  // Sucht nach Name, Nummer oder Setname, auch in Karten ohne Vergleichsbild.
  search(text, top = 30) {
    const flat = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), words = flat(text).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    this.texts ||= [...this.cards, ...this.rest].map(c => {
      const set = this.sets[c.s], short = c.l.replace(/^0+(?=\d)/, '');
      return [c, flat(`${c.n} ${c.t.join(' ')} ${set.n} ${set.k || ''}`), set.o ? [c.l, short, `${c.l}/${set.o}`, `${short}/${set.o}`].map(flat) : [flat(c.l), flat(short)]];
    });
    const out = [];
    for (const [card, t, nums] of this.texts) {
      if (words.every(w => /\d/.test(w) ? nums.includes(w) || t.split(' ').includes(w) : t.includes(w))) { out.push({ card, set: this.sets[card.s], image: !!card.im }); if (out.length >= top) break; }
    }
    return out;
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
        for (const z of await this.readNumber(card)) if (!numbers.some(q => q.n === z.n && q.of === z.of)) numbers.push(z);
      } catch (e) { console.warn('Texterkennung', e); }
      const [a, b] = this.rank(sum, name, numbers, 2);
      if (a.sure || a.score - b.score > 0.15) break;                                              // reicht schon
    }
    const results = this.rank(sum, name, numbers);
    return { results, lang: this.printedLang(results[0].card, read, numbers), numbers, read, ms: { image: Math.round(t1 - t0), number: Math.round(performance.now() - t1) } };
  }
}
