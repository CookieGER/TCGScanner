// Entscheidet beim laufenden Kamerabild, wann von selbst fotografiert wird: Eine Karte liegt ruhig im Rahmen,
// und es ist nicht die, die gerade eben schon aufgenommen wurde.
import { findCard, warp } from './rectify.js?v=5';
import { align, grey, prepare, prepareCard } from './align.js?v=2';
import { MARGIN } from './capture.js?v=12';

const HOLD = 600, LOOKS = 4;             // so lange (ms) und so oft muss alles ruhig sein, das reicht auch zum Scharfstellen
const STILL = 0.88;                      // Übereinstimmung mit dem vorigen Bild, darunter bewegt sich etwas
const SAME = 0.66;                       // Übereinstimmung mit der letzten Karte, wie MATCH in binder.js
const FLAT = 5;                          // weniger Zeichnung hat keine Karte, eher ein Stück Tisch
const W = 40, H = 53, ASPECT = 63 / 88;

// Kleines Bild ohne Helligkeit und weiche Schatten, zum schnellen Vergleichen.
function sketch(src) {
  const d = grey(src, W, H), out = new Float32Array((W - 4) * (H - 4)); let o = 0, sum = 0;
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    let s = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) s += d[(y + j) * W + x + i];
    const v = d[y * W + x] - s / 25; out[o++] = v; sum += Math.abs(v);
  }
  return { v: out, detail: sum / o };
}
function alike(a, b) {
  let ab = 0, aa = 60 * a.length / 36, bb = aa; for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return ab / Math.sqrt(aa * bb);
}
const guide = src => { const w = src.width / (1 + 2 * MARGIN), h = w / ASPECT, x = (src.width - w) / 2, y = (src.height - h) / 2; return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; };

export class Watch {
  constructor() { this.last = null; this.reset(); }
  // Von vorn beobachten, etwa nach einem Fenster über der Kamera. Die letzte Karte bleibt bekannt.
  reset() { this.before = null; this.since = 0; this.looks = 0; this.seen = 0; this.moves = 0; this.told = false; }
  forget() { this.last = null; this.away = false; this.reset(); }

  // Diese Karte ist aufgenommen, von selbst oder von Hand. src: Bild aus glance.
  taken(src) {
    const card = warp(src, findCard(src, MARGIN, ASPECT) || guide(src), 126, 176); this.last = prepareCard(card); card.width = card.height = 0;
    this.away = false; this.reset();
  }
  isLast(src, quad) {
    if (!this.last) return false;
    const photo = prepare(grey(src, src.width, src.height), src.width, src.height, src.width / (1 + 2 * MARGIN) / 63);
    return [quad, guide(src)].some(q => align(photo, this.last, q)?.score > SAME);
  }

  // Liefert 'shoot' (jetzt auslösen), 'same' (einmal, wenn dieselbe Karte noch einmal hingelegt wurde), 'card' oder ''.
  look(src, now = performance.now()) {
    const next = sketch(src), still = this.before && alike(this.before, next.v) > STILL; this.before = next.v;
    if (!still) { this.since = now; this.looks = this.seen = 0; this.told = false; if (++this.moves > 3) this.away = true; return ''; }
    this.moves = 0;
    if (this.told) return '';                                              // für dieses ruhige Bild ist alles entschieden
    const quad = next.detail < FLAT ? null : findCard(src, MARGIN, ASPECT); this.looks++; if (quad) this.seen++;
    // Die Kanten sind nicht auf jedem Bild gleich gut zu sehen, die meisten müssen reichen.
    if (!quad) { if (this.looks > 3 * this.seen + 2) this.away = true; return ''; }
    if (now - this.since < HOLD || this.looks < LOOKS || this.seen < 0.6 * this.looks) return 'card';
    this.told = true;
    if (!this.isLast(src, quad)) return 'shoot';
    const again = this.away; this.away = false; return again ? 'same' : '';
  }
}
