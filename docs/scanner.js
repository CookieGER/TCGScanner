// Kartenerkennung im Browser: Bildvergleich (MobileNet + Projektion) und Kartennummer (Tesseract).
import { ImageEmbedder } from './vendor/mediapipe/vision_bundle.mjs';
import Tesseract from './vendor/tesseract/tesseract.esm.min.js';

const url = p => new URL(p, import.meta.url).href;
export const CARD_W = 630, CARD_H = 880; // Kartenformat 63 x 88 mm
export const MARGIN = 0.08;              // Rand um den Rahmen, je Seite, relativ zur Kartenbreite

const load = async (p, type) => {
  const r = await fetch(url(p));
  if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
  return type === 'json' ? r.json() : r.arrayBuffer();
};

// Gleicht Helligkeit und Hintergrund örtlich aus, damit kleine Schrift lesbar bleibt.
function evenOut(g, W, H, R = 45) {
  const img = g.getImageData(0, 0, W, H), d = img.data, L = new Float32Array(W * H), I = new Float64Array((W + 1) * (H + 1));
  for (let j = 0; j < W * H; j++) L[j] = 0.3 * d[4 * j] + 0.59 * d[4 * j + 1] + 0.11 * d[4 * j + 2];
  for (let y = 0; y < H; y++) for (let x = 0, s = 0; x < W; x++) { s += L[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + s; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = Math.max(0, y - R) * (W + 1), b = Math.min(H, y + R) * (W + 1), l = Math.max(0, x - R), r = Math.min(W, x + R);
    const mean = (I[b + r] - I[a + r] - I[b + l] + I[a + l]) / ((b - a) / (W + 1) * (r - l)), j = 4 * (y * W + x);
    d[j] = d[j + 1] = d[j + 2] = 190 + (L[y * W + x] - mean) * 3;
  }
  g.putImageData(img, 0, 0);
}

export class Scanner {
  async init(onStep = () => {}) {
    onStep('Kartenverzeichnis laden');
    const meta = await load('data/cards.json', 'json');
    this.cards = meta.cards; this.rest = meta.rest; this.sets = meta.sets; this.dim = meta.dim; this.inDim = meta.inDim;
    this.index = new Int8Array(await load('data/index.bin'));
    const proj = new Float32Array(await load('data/projection.bin'));
    this.mean = proj.subarray(0, this.inDim);
    this.proj = proj.subarray(this.inDim);
    if (this.index.length !== this.cards.length * this.dim) throw new Error('Kartenverzeichnis passt nicht zusammen');
    onStep('Bildmodell laden');
    this.embedder = await ImageEmbedder.createFromOptions(
      { wasmLoaderPath: url('vendor/mediapipe/vision_wasm_internal.js'), wasmBinaryPath: url('vendor/mediapipe/vision_wasm_internal.wasm') },
      { baseOptions: { modelAssetPath: url('vendor/mediapipe/' + meta.model), delegate: 'CPU' }, runningMode: 'IMAGE', l2Normalize: true });
    this.small = document.createElement('canvas'); this.small.width = this.small.height = 224;
    this.sctx = this.small.getContext('2d', { willReadFrequently: true });
    this.sctx.imageSmoothingQuality = 'high';
    onStep('Texterkennung laden');
    this.ocr = await Tesseract.createWorker('eng', 1, {
      workerPath: url('vendor/tesseract/worker.min.js'), corePath: url('vendor/tesseract'),
      langPath: url('vendor/tesseract'), workerBlobURL: false });
    await this.ocr.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789/' });
  }

  // src enthält die Karte plus MARGIN; grow verschiebt den Ausschnitt nach innen oder außen.
  embed(src, grow = 0) {
    const cw = src.width / (1 + 2 * MARGIN), ch = cw * CARD_H / CARD_W;
    const x = (src.width - cw) / 2 - grow * cw, y = (src.height - ch) / 2 - grow * ch;
    this.sctx.drawImage(src, x, y, cw * (1 + 2 * grow), ch * (1 + 2 * grow), 0, 0, 224, 224);
    const v = this.embedder.embed(this.small).embeddings[0].floatEmbedding;
    const out = new Float32Array(this.dim); let n = 0;
    for (let d = 0; d < this.dim; d++) {
      let s = 0; const o = d * this.inDim;
      for (let i = 0; i < this.inDim; i++) s += (v[i] - this.mean[i]) * this.proj[o + i];
      out[d] = s; n += s * s;
    }
    n = Math.sqrt(n) || 1;
    for (let d = 0; d < this.dim; d++) out[d] /= n;
    return out;
  }

  scores(src, grows = [-0.03, 0, 0.03]) {
    const best = new Float32Array(this.cards.length).fill(-1);
    for (const g of grows) {
      const q = this.embed(src, g), { index, dim } = this;
      for (let c = 0, o = 0; c < best.length; c++, o += dim) {
        let s = 0; for (let d = 0; d < dim; d++) s += q[d] * index[o + d];
        s /= 127; if (s > best[c]) best[c] = s;
      }
    }
    return best;
  }

  // Liest Angaben wie 006/165 unten links und unten rechts auf der Karte.
  async readNumber(src) {
    const cw = src.width / (1 + 2 * MARGIN), ch = cw * CARD_H / CARD_W, x = (src.width - cw) / 2, y = (src.height - ch) / 2;
    const w = 0.43 * cw, h = 0.085 * ch, found = [];
    for (const left of [0.02, 0.55]) {
      const c = document.createElement('canvas'); c.width = 1300; c.height = Math.round(h * 1300 / w);
      const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
      g.drawImage(src, x + left * cw, y + 0.905 * ch, w, h, 0, 0, c.width, c.height);
      evenOut(g, c.width, c.height);
      const { data } = await this.ocr.recognize(c);
      for (const m of data.text.matchAll(/(\d{1,3})\s*\/\s*(\d{2,3})/g)) found.push({ n: +m[1], of: +m[2] });
    }
    return found;
  }

  // Liefert Treffer, sicherster zuerst. sure = Bild und Nummer nennen unabhängig dieselbe Karte.
  rank(scores, numbers, top = 8) {
    const hit = this.cards.map(c => numbers.some(z => z.of === this.sets[c.s].o && z.n === parseInt(c.l, 10)));
    const order = [...scores.keys()].sort((a, b) => scores[b] - scores[a]);
    const max = scores[order[0]];
    const val = i => scores[i] + (hit[i] && scores[i] > max - 0.15 ? 0.15 : 0);
    const res = order.slice(0, 400).sort((a, b) => val(b) - val(a)).slice(0, top);
    return res.map((i, r) => ({ card: this.cards[i], set: this.sets[this.cards[i].s], score: scores[i], number: hit[i], sure: r === 0 && hit[i] && i === order[0] }));
  }

  // Sucht nach Name, Nummer oder Setname, auch in Karten ohne Vergleichsbild.
  search(text, top = 30) {
    const flat = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), words = flat(text).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    this.texts ||= [...this.cards, ...this.rest].map(c => {
      const set = this.sets[c.s], short = c.l.replace(/^0+(?=\d)/, '');
      return [c, flat(`${c.n} ${set.n}`), set.o ? [c.l, short, `${c.l}/${set.o}`, `${short}/${set.o}`].map(flat) : [flat(c.l), flat(short)]];
    });
    const out = [];
    for (const [card, t, nums] of this.texts) {
      if (words.every(w => /\d/.test(w) ? nums.includes(w) || t.split(' ').includes(w) : t.includes(w))) { out.push({ card, set: this.sets[card.s], image: !!card.im }); if (out.length >= top) break; }
    }
    return out;
  }

  async identify(src) {
    const t0 = performance.now(), scores = this.scores(src), t1 = performance.now();
    let numbers = []; try { numbers = await this.readNumber(src); } catch (e) { console.warn('OCR', e); }
    return { results: this.rank(scores, numbers), numbers, ms: { image: Math.round(t1 - t0), number: Math.round(performance.now() - t1) } };
  }
}
