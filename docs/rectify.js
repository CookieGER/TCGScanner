// Findet die vier Kartenkanten rund um den Rahmen und entzerrt die Karte auf W x H.
const N = 260; // Arbeitsbreite für die Kantensuche

// src: Canvas mit Karte plus Rand (margin relativ zur Kartenbreite). Liefert Ecken [lo, ro, ru, lu] in src-Pixeln oder null.
export function findCard(src, margin, aspect) {
  const k = N / src.width, w = N, h = Math.round(src.height * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data; c.width = c.height = 0;
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    let a = 0, b = 0; const o = 4 * (y * w + x);
    for (let q = 0; q < 3; q++) { a = Math.max(a, Math.abs(d[o + 4 + q] - d[o - 4 + q])); b = Math.max(b, Math.abs(d[o + 4 * w + q] - d[o - 4 * w + q])); }
    gx[y * w + x] = Math.min(a, 60); gy[y * w + x] = Math.min(b, 60);
  }
  const cw = w / (1 + 2 * margin), ch = cw / aspect, x0 = (w - cw) / 2, y0 = (h - ch) / 2, reach = margin * cw * 0.95;
  // Gerade je Seite: Lage in der Mitte plus Steigung, bewertet über die mittleren 80 % der Kante.
  const side = (grad, vertical, base, from, len, out) => {
    const list = []; let max = 0;
    for (let off = -reach; off <= reach; off += 1) for (let t = -0.09; t <= 0.0901; t += 0.0075) {
      let s = 0, n = 0;
      for (let u = 0.1; u <= 0.9; u += 1 / 90) {
        const p = from + u * len, q = Math.round(base + off + t * (u - 0.5) * len), r = Math.round(p);
        const x = vertical ? q : r, y = vertical ? r : q;
        if (x > 0 && y > 0 && x < w - 1 && y < h - 1) s += grad[y * w + x];
        n++;
      }
      s /= n; list.push([s, off, t]); if (s > max) max = s;
    }
    if (max < 9) return null;
    const good = list.filter(e => e[0] > 0.72 * max), edge = Math.max(...good.map(e => e[1] * out));   // äußerste deutliche Kante
    return good.filter(e => e[1] * out > edge - 3).sort((a, b) => b[0] - a[0])[0];
  };
  const L = side(gx, true, x0, y0, ch, -1), R = side(gx, true, x0 + cw, y0, ch, 1), T = side(gy, false, y0, x0, cw, -1), B = side(gy, false, y0 + ch, x0, cw, 1);
  if (!L || !R || !T || !B) return null;
  const cross = (V, vx, H, hy) => { // x = vx+off+t*(y-cy), y = hy+off+t*(x-cx)
    const cx = w / 2, cy = h / 2, a = vx + V[1], b = hy + H[1], y = (b + H[2] * (a - V[2] * cy - cx)) / (1 - H[2] * V[2]);
    return [a + V[2] * (y - cy), y];
  };
  const q = [cross(L, x0, T, y0), cross(R, x0 + cw, T, y0), cross(R, x0 + cw, B, y0 + ch), cross(L, x0, B, y0 + ch)];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const wt = dist(q[0], q[1]), wb = dist(q[3], q[2]), hl = dist(q[0], q[3]), hr = dist(q[1], q[2]), ratio = (wt + wb) / (hl + hr) / aspect;
  if (ratio < 0.93 || ratio > 1.07 || Math.abs(wt / wb - 1) > 0.1 || Math.abs(hl / hr - 1) > 0.1) return null;
  return q.map(p => [p[0] / k, p[1] / k]);
}

export function homography(q, W, H) { // Zielrechteck -> Viereck
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const a = x1 - x2, b = x3 - x2, c = y1 - y2, d = y3 - y2, det = a * d - b * c, g = (sx * d - b * sy) / det, h = (a * sy - sx * c) / det;
  return [(x1 - x0 + g * x1) / W, (x3 - x0 + h * x3) / H, x0, (y1 - y0 + g * y1) / W, (y3 - y0 + h * y3) / H, y0, g / W, h / H];
}

export function warp(src, quad, W, H) {
  const [a, b, c, d, e, f, g, h] = homography(quad, W, H), sw = src.width, sh = src.height;
  const S = new Uint32Array(src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh).data.buffer), P = new Uint8Array(S.buffer);
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const ctx = out.getContext('2d', { willReadFrequently: true }), img = ctx.createImageData(W, H), D = img.data;
  for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) {
    const z = g * x + h * y + 1, u = Math.min(sw - 1.001, Math.max(0, (a * x + b * y + c) / z)), v = Math.min(sh - 1.001, Math.max(0, (d * x + e * y + f) / z));
    const i = u | 0, j = v | 0, p = u - i, q = v - j, m = 4 * (j * sw + i), n = m + 4 * sw;
    for (let k = 0; k < 3; k++) D[o + k] = (P[m + k] * (1 - p) + P[m + 4 + k] * p) * (1 - q) + (P[n + k] * (1 - p) + P[n + 4 + k] * p) * q;
    D[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); return out;
}
