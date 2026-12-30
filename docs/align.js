// Legt das Vergleichsbild einer Karte genau auf ihr Foto und sagt, wie gut beide übereinstimmen.
import { warp } from './rectify.js?v=5';

export const GW = 63, GH = 88;           // Raster des Vergleichsbilds, ein Punkt je Millimeter

function blur(src, w, h, r) { // zweimal gleitendes Mittel, waagerecht und senkrecht
  let a = src;
  for (let pass = 0; pass < 2; pass++) for (const [n, m, dn, dm] of [[h, w, w, 1], [w, h, 1, w]]) {
    const out = new Float32Array(w * h);
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0; const o = i * dn; for (let j = 0; j < Math.min(r, m); j++) { s += a[o + j * dm]; c++; }
      for (let j = 0; j < m; j++) { if (j + r < m) { s += a[o + (j + r) * dm]; c++; } if (j - r - 1 >= 0) { s -= a[o + (j - r - 1) * dm]; c--; } out[o + j * dm] = s / c; }
    }
    a = out;
  }
  return a;
}
export function grey(source, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(source, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, out = new Float32Array(w * h); for (let i = 0; i < out.length; i++) out[i] = 0.3 * d[4 * i] + 0.59 * d[4 * i + 1] + 0.11 * d[4 * i + 2];
  c.width = c.height = 0; return out;
}
const LEVELS = [3, 1.5, 0.5];             // Unschärfe in mm: erst grob, dann fein. mm unten: Bildpunkte je Millimeter

export function prepare(d, w, h, mm) { return { w, h, levels: LEVELS.map(f => { const r = Math.round(f * mm); return r ? blur(d, w, h, r) : d; }) }; }
export const prepareCard = image => ({ ...prepare(grey(image, GW, GH), GW, GH, 1), title: title(image) });

// Der Namenszug verrät die Sprache des Drucks: Das Motiv ist überall gleich, die Schrift nicht.
const NW = 378, NH = 528, NX = [64, 227], NY = [16, 48], SHIFT = 8; // Karte mit 6 Punkten je mm, darin der Name
export function title(image) {
  const all = grey(image, NW, NH), w = NW, h = NY[1] + 2 * SHIFT, out = new Float32Array(w * h), R = 8;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, c = 0; for (let j = -R; j <= R; j += 2) for (let i = -R; i <= R; i += 2) if (x + i >= 0 && y + j >= 0 && x + i < w) { s += all[(y + j) * w + x + i]; c++; } out[y * w + x] = all[y * w + x] - s / c; }
  return out;
}
// Gleicher Schriftzug: meist über 0.7. Andere Sprache: unter 0.45.
export function titleFit(photo, card) {
  let best = -1;
  for (let dy = -SHIFT; dy <= SHIFT; dy++) for (let dx = -SHIFT; dx <= SHIFT; dx++) {
    let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0, n = 0;
    for (let y = NY[0]; y < NY[1]; y++) for (let x = NX[0]; x < NX[1]; x++) { const p = photo[(y + dy) * NW + x + dx], q = card[y * NW + x]; n++; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; }
    best = Math.max(best, (ab - sa * sb / n) / Math.sqrt((aa - sa * sa / n) * (bb - sb * sb / n) + 1e-6));
  }
  return best;
}

// Die ganze Karte ohne Helligkeit. Damit lassen sich Deutsch und Englisch auch dann trennen, wenn der Name gleich ist.
const MOVE = 3, RIM = 14;
function wording(image) {
  const all = grey(image, NW, NH), out = new Float32Array(NW * NH), R = 6;
  for (let y = R; y < NH - R; y++) for (let x = R; x < NW - R; x++) { let s = 0, c = 0; for (let j = -R; j <= R; j += 2) for (let i = -R; i <= R; i += 2) { s += all[(y + j) * NW + x + i]; c++; } out[y * NW + x] = Math.max(-60, Math.min(60, all[y * NW + x] - s / c)); }
  return out;
}
// Welchem von zwei Drucken derselben Karte gleicht das Foto mehr? Es zählen nur Stellen, an denen sie sich unterscheiden, also die Schrift.
// Über 0 spricht für a, unter 0 für b, je weiter weg, desto klarer.
export function wordingFit(card, first, second) {
  // Jeder Druck ist etwas anders beschnitten, deshalb liegen beide erst genau auf dem Foto.
  const base = prepareCard(card), w = 4 * GW, h = 4 * GH, photo = wording(card);
  const [a, b] = [first, second].map(image => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d', { willReadFrequently: true }).drawImage(image, 0, 0, w, h);
    const lie = align(prepare(grey(c, w, h), w, h, 4), base, [[0, 0], [w, 0], [w, h], [0, h]]), laid = lie?.score > 0.5 ? warp(c, lie.quad, NW, NH) : c, out = wording(laid); c.width = laid.width = 0; return out;
  });
  const spots = []; for (let y = RIM; y < NH - RIM; y++) for (let x = RIM; x < NW - RIM; x++) { const i = y * NW + x; if (Math.abs(a[i] - b[i]) > 18) spots.push(i); }
  if (spots.length < 300) return 0;
  const fit = print => {
    let best = -1;
    for (let dy = -MOVE; dy <= MOVE; dy++) for (let dx = -MOVE; dx <= MOVE; dx++) { let pp = 1, qq = 1, pq = 0; const o = dy * NW + dx; for (const i of spots) { const p = photo[i + o], q = print[i]; pp += p * p; qq += q * q; pq += p * q; } best = Math.max(best, pq / Math.sqrt(pp * qq)); }
    return best;
  };
  return fit(a) - fit(b);
}

function solve(A, n) {
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; if (Math.abs(A[i][i]) < 1e-9) return null;
    for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / A[i][i]; if (f) for (let j = i; j <= n; j++) A[r][j] -= f * A[i][j]; }
  }
  return A.map((r, i) => r[n] / r[i]);
}

// photo, card: Ergebnisse von prepare. quad: ungefähre Ecken im Foto. Liefert genaue Ecken und Übereinstimmung, -1 bis 1.
export function align(photo, card, quad) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = quad;
  // Abbildung von [-1, 1] x [-1, 1] auf das Foto, Start ohne Perspektive.
  let p = [(x1 + x2 - x0 - x3) / 4, (x2 + x3 - x0 - x1) / 4, (x0 + x1 + x2 + x3) / 4, (y1 + y2 - y0 - y3) / 4, (y2 + y3 - y0 - y1) / 4, (y0 + y1 + y2 + y3) / 4, 0, 0];
  const { w, h } = photo, start = p.slice();
  const run = (level, m, step, rounds, rim) => {
    const I = photo.levels[level], T = card.levels[level], n = m + 7, F = new Float64Array(8); let left = rounds, light = null, spread = 0;
    for (;;) {
      const A = Array.from({ length: n }, () => new Float64Array(n + 1)), J = new Float64Array(n), S = Array.from({ length: 8 }, () => new Float64Array(8)); let c = 0, off = 0;
      for (let gy = rim; gy < GH - rim; gy += step) for (let gx = rim; gx < GW - rim; gx += step) {
        const x = (gx + 0.5) / GW * 2 - 1, y = (gy + 0.5) / GH * 2 - 1, z = 1 / (1 + p[6] * x + p[7] * y), u = (p[0] * x + p[1] * y + p[2]) * z, v = (p[3] * x + p[4] * y + p[5]) * z;
        const i = Math.floor(u), j = Math.floor(v); if (!(i >= 1 && j >= 1 && i < w - 2 && j < h - 2)) continue;
        const a = u - i, b = v - j, o = j * w + i, at = q => (I[q] * (1 - a) + I[q + 1] * a) * (1 - b) + (I[q + w] * (1 - a) + I[q + w + 1] * a) * b;
        const val = at(o), t = T[gy * GW + gx]; c++;
        // Licht auf dem Foto darf über die Karte hinweg heller und dunkler werden.
        F[0] = 1; F[1] = x; F[2] = y; F[3] = x * x; F[4] = y * y; F[5] = x * y; F[6] = t; F[7] = val;
        if (!left) { for (let r = 0; r < 8; r++) for (let q = r; q < 8; q++) S[r][q] += F[r] * F[q]; continue; }
        const dx = (at(o + 1) - at(o - 1)) / 2 * z, dy = (at(o + w) - at(o - w)) / 2 * z;
        J[0] = dx * x; J[1] = dx * y; J[2] = dx; J[3] = dy * x; J[4] = dy * y; J[5] = dy; if (m === 8) { const e = -(dx * u + dy * v); J[6] = e * x; J[7] = e * y; }
        for (let r = 0; r < 7; r++) J[m + r] = -F[r];
        let W = 1; // Spiegelungen passen nirgends und zählen deshalb kaum
        if (light) { let e = val; for (let r = 0; r < 7; r++) e -= light[r] * F[r]; e = Math.abs(e); off += e; if (spread) W = 1 / (1 + (e / (1.5 * spread)) ** 2); }
        for (let r = 0; r < n; r++) { const f = W * J[r]; for (let q = r; q < n; q++) A[r][q] += f * J[q]; A[r][n] -= f * val; }
      }
      if (c < 100) return -1;
      if (!left) { // Übereinstimmung, nachdem Licht und Kontrast herausgerechnet sind
        for (let k = 0; k < 6; k++) for (let r = k + 1; r < 8; r++) { const f = S[k][r] / S[k][k]; for (let q = r; q < 8; q++) S[r][q] -= f * S[k][q]; }
        return S[6][7] / Math.sqrt(S[6][6] * S[7][7] + 1e-6);
      }
      for (let r = 0; r < n; r++) { for (let q = 0; q < r; q++) A[r][q] = A[q][r]; A[r][r] = A[r][r] * 1.002 + 1e-6; }
      const d = solve(A, n); if (!d) return -1;
      light = d.slice(m); spread = off / c;
      let move = 0; for (let r = 0; r < m; r++) { p[r] += d[r]; if (r < 6) move = Math.max(move, Math.abs(d[r])); }
      // Weggelaufen: Größe oder Lage passen nicht mehr zum Start.
      const wide = Math.hypot(p[0], p[3]) / Math.hypot(start[0], start[3]), high = Math.hypot(p[1], p[4]) / Math.hypot(start[1], start[4]);
      if (!(wide > 0.7 && wide < 1.4 && high > 0.7 && high < 1.4) || Math.hypot(p[2] - start[2], p[5] - start[5]) > Math.hypot(start[0], start[3]) * 0.6) return -1;
      left = move < 0.02 ? 0 : left - 1;
    }
  };
  if (run(0, 6, 4, 14, 5) < 0.3 || run(1, 6, 3, 12, 3) < 0.35) return null;
  const score = run(2, 8, 2, 12, 2); if (score < 0) return null;
  return { score, quad: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => { const z = 1 + p[6] * x + p[7] * y; return [(p[0] * x + p[1] * y + p[2]) / z, (p[3] * x + p[4] * y + p[5]) / z]; }) };
}
