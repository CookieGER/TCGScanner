// Findet auf einem Foto alle Karten: Binderseite mit beliebig vielen Fächern, auch leeren, schräg oder in Toploadern.
import { findCard, warp } from './rectify.js?v=5';
import { align, grey, prepare, title, titleFit, wordingFit } from './align.js?v=2';

const CW = 63, CH = 88, LONG = 800, K = 4; // Kartenmaß in mm, lange Seite des Arbeitsbilds, Verkleinerung für die grobe Suche
const CAP = 30;                            // Kanten zählen höchstens so viel: Eine durchgehende Linie schlägt ein paar grelle Punkte

function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h);
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return [c, g];
}
const free = c => { c.width = c.height = 0; };   // gibt den Bildspeicher auf dem iPhone sofort frei

// Kantenstärke waagerecht (x) und senkrecht (y) im stärksten Farbkanal.
function edges(src, w, h) {
  const [c, g] = canvas(w, h); w = c.width; h = c.height; g.drawImage(src, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, x = new Float32Array(w * h), y = new Float32Array(w * h), W = 4 * w; free(c);
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
    let a = 0, b = 0; const o = 4 * (j * w + i);
    for (let q = o; q < o + 3; q++) { a = Math.max(a, Math.abs(d[q + 4] - d[q - 4])); b = Math.max(b, Math.abs(d[q + W] - d[q - W])); }
    x[j * w + i] = Math.min(a, CAP); y[j * w + i] = Math.min(b, CAP);
  }
  return { w, h, x, y };
}

// Verkleinert so, dass Linien erhalten bleiben: stärkste Kante quer zur Linie, Mittel längs.
function coarse(e) {
  const w = Math.floor(e.w / K), h = Math.floor(e.h / K), out = { w, h, x: new Float32Array(w * h), y: new Float32Array(w * h) };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let a = 0, b = 0;
    for (let v = 0; v < K; v++) {
      let m = 0, n = 0;
      for (let u = 0; u < K; u++) { m = Math.max(m, e.x[(j * K + v) * e.w + i * K + u]); n = Math.max(n, e.y[(j * K + u) * e.w + i * K + v]); }
      a += m; b += n;
    }
    out.x[j * w + i] = a / K; out.y[j * w + i] = b / K;
  }
  return out;
}

// Grobe Suche: Stellen, an denen ein Rechteck im Kartenformat mit vier Kanten liegt.
function candidates(s, sizes, rots) {
  const { w, h } = s, list = [], n = 8;
  for (const cw of sizes) for (const rot of rots) {
    const k = cw / CW, co = Math.cos(rot) * k, si = Math.sin(rot) * k, out = new Float32Array(w * h), off = [[], [], [], []];
    for (let i = 0; i < n; i++) {
      const t = 0.1 + 0.8 * (i + 0.5) / n - 0.5;
      [[-CW / 2, t * CH], [CW / 2, t * CH], [t * CW, -CH / 2], [t * CW, CH / 2]].forEach(([x, y], side) => off[side].push(Math.round(x * co - y * si), Math.round(x * si + y * co)));
    }
    const mx = Math.ceil(cw * 0.5), my = Math.ceil(cw * 0.5 * CH / CW);
    for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) {
      let sum = 0, min = 1e9;
      for (let side = 0; side < 4; side++) {
        const m = side < 2 ? s.x : s.y, o = off[side]; let a = 0;
        for (let i = 0; i < 2 * n; i += 2) { const u = x + o[i], v = y + o[i + 1]; if (u >= 0 && v >= 0 && u < w && v < h) a += m[v * w + u]; }
        sum += a; if (a < min) min = a;
      }
      out[y * w + x] = (sum / 4 + min) / 2 / n;
    }
    for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) {
      const v = out[y * w + x]; if (v < 0.25 * CAP) continue;
      let top = true; for (let j = -1; j <= 1 && top; j++) for (let i = -1; i <= 1; i++) if (out[(y + j) * w + x + i] > v) { top = false; break; }
      if (top) list.push({ v, x: x * K + K / 2, y: y * K + K / 2, k: k * K, rot });
    }
  }
  list.sort((a, b) => b.v - a.v);
  const keep = [];
  for (const c of list) { if (!keep.some(o => Math.abs(o.k / c.k - 1) < 0.05 && Math.hypot(o.x - c.x, o.y - c.y) < 5 * c.k)) keep.push(c); if (keep.length >= 260) break; }
  return keep;
}

// Ecken eines Kandidaten. sh und a gleichen die Schräge aus: Scherung und Seitenverhältnis.
const corner = (c, x, y) => { x += c.sh * y; y *= c.a; const co = Math.cos(c.rot) * c.k, si = Math.sin(c.rot) * c.k; return [c.x + x * co - y * si, c.y + x * si + y * co]; };
const quadOf = c => [[-CW / 2, -CH / 2], [CW / 2, -CH / 2], [CW / 2, CH / 2], [-CW / 2, CH / 2]].map(([x, y]) => corner(c, x, y));
function strength(e, c, n) {
  const q = quadOf(c), sides = []; let min = 1e9, sum = 0;
  for (let s = 0; s < 4; s++) {
    const a = q[s], b = q[(s + 1) % 4], m = s % 2 ? e.x : e.y; let v = 0;
    for (let i = 0; i < n; i++) {
      const t = 0.07 + 0.86 * (i + 0.5) / n, x = Math.round(a[0] + (b[0] - a[0]) * t), y = Math.round(a[1] + (b[1] - a[1]) * t);
      if (x > 0 && y > 0 && x < e.w - 1 && y < e.h - 1) v += m[y * e.w + x];
    }
    v /= n * CAP; sides.push(v); sum += v; if (v < min) min = v;
  }
  return (sum / 4 + min) / 2 - 1.5 * Math.max(0, Math.abs(Math.log(c.a)) - 0.03) - 1.5 * Math.max(0, Math.abs(c.sh) - 0.03);
}
// Bewegt den Kandidaten, bis alle vier Kanten sitzen. known: Größe und Schräge stehen schon fest und ändern sich kaum noch.
function refine(e, c, known = false) {
  const slow = known ? 0.3 : 1, moves = [['x', 2.2], ['y', 2.2], ['rot', 0.022 * slow], ['k', 0.025 * slow], ['a', 0.02 * slow], ['sh', 0.02 * slow]], home = { sh: 0, a: 1, ...c };
  const value = o => strength(e, o, 24) - (known ? 3 * Math.abs(Math.log(o.k / home.k)) + 2 * Math.abs(o.a - home.a) + 2 * Math.abs(o.sh - home.sh) + 2 * Math.abs(o.rot - home.rot) : 0);
  c = home; let v = value(c);
  for (let r = 1; r > 0.12; r *= 0.62) for (let again = 0; again < 2; again++) for (const [key, size] of moves) for (const s of [-1, 1]) {
    const o = { ...c }; o[key] += s * r * size * (key === 'k' ? c.k : 1); let w = value(o); if (w > v) { v = w; c = o; continue; }
    if (key === 'k' || key === 'a') for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { // eine Kante bleibt liegen
      const d = r * size / 2, p = { ...o, x: o.x + dx * d * CW * c.k, y: o.y + dy * d * CH * c.k }; w = value(p); if (w > v) { v = w; c = p; break; }
    }
  }
  return { ...c, v };
}

const overlap = (a, b) => { const k = Math.max(a.k, b.k), dx = Math.abs(a.x - b.x) / (CW * k), dy = Math.abs(a.y - b.y) / (CH * k); return dx < 0.93 && dy < 0.93; };

// Alle Karten einer Seite sind gleich groß. Gewinnt die Größe, zu der die meisten gut begrenzten Rechtecke passen.
function consistent(list, model = null, loose = 0.05) {
  let best = { sum: 0, set: [] };
  for (const seed of list.slice(0, 80)) {
    const set = []; let sum = 0;
    for (const c of list) {
      if (Math.abs(Math.log(c.k / (model ? model(c.x, c.y).k : seed.k))) > (model ? loose : 0.13) || Math.abs(c.rot - seed.rot) > 0.09 || c.v < 0.3 || set.some(o => overlap(o, c))) continue;
      set.push(c); sum += (c.v - 0.3) * c.k * c.k / 10;
    }
    if (sum > best.sum) best = { sum, set };
  }
  return best;
}

const range = (from, to, step) => { const out = []; for (let x = from; x <= to; x *= step) out.push(x); return out; };
const median = a => a.toSorted((x, y) => x - y)[a.length >> 1];
const MATCH = 0.68;    // ab hier liegt sicher diese Karte im Bild: richtige erreichen meist über 0.75, falsche selten 0.6
const CLEAR = 0.71;   // ohne lesbaren Namen und Nummer muss es deutlicher sein
const LOOKS = 6;       // so viele Lagen je Fundstelle vergleicht das Bildmodell

// Ecken -> Lage, damit gefundene Karten die Suche nach den übrigen leiten.
function pose(q, v = 2) {
  const mid = (a, b) => [(q[a][0] + q[b][0]) / 2, (q[a][1] + q[b][1]) / 2], [l, r, t, b] = [mid(0, 3), mid(1, 2), mid(0, 1), mid(3, 2)];
  const w = Math.hypot(r[0] - l[0], r[1] - l[1]), k = w / CW, rot = Math.atan2(r[1] - l[1], r[0] - l[0]), hx = b[0] - t[0], hy = b[1] - t[1], c = Math.cos(rot), s = Math.sin(rot);
  const a = (hy * c - hx * s) / k / CH, sh = (hx * c + hy * s) / k / CH / a;
  return { x: (l[0] + r[0]) / 2, y: (t[1] + b[1]) / 2, k, rot, a, sh, v };
}

// Lehrt aus sicheren Karten, wie groß und schräg eine Karte an jeder Stelle der Seite ist.
function slope(sure) {
  const fit = key => {
    const m = median(sure.map(c => c[key])); if (sure.length < 4) return () => m;
    const mx = sure.reduce((n, c) => n + c.x, 0) / sure.length, my = sure.reduce((n, c) => n + c.y, 0) / sure.length, mv = sure.reduce((n, c) => n + c[key], 0) / sure.length;
    let xx = 4000, yy = 4000, xy = 0, xv = 0, yv = 0; for (const c of sure) { const x = c.x - mx, y = c.y - my, v = c[key] - mv; xx += x * x; yy += y * y; xy += x * y; xv += x * v; yv += y * v; }
    const det = xx * yy - xy * xy, gx = (xv * yy - yv * xy) / det, gy = (yv * xx - xv * xy) / det; return (x, y) => mv + gx * (x - mx) + gy * (y - my);
  };
  const f = Object.fromEntries(['k', 'rot', 'a', 'sh'].map(key => [key, fit(key)])); return (x, y) => ({ k: f.k(x, y), rot: f.rot(x, y), a: f.a(x, y), sh: f.sh(x, y) });
}

// Leeres Fach: kaum Zeichnung auf der Fläche. Schatten und weiche Spiegelungen zählen nicht, nur Unterschiede zum direkten Umfeld.
function detail(card) {
  const d = grey(card, 21, 29); let n = 0, s = 0;
  for (let y = 2; y < 27; y++) for (let x = 2; x < 19; x++) { const i = y * 21 + x; n++; s += Math.abs(4 * d[i] - d[i - 1] - d[i + 1] - d[i - 21] - d[i + 21]) / 4; }
  return s / n;
}

// Zeilenweise von oben links, auch wenn das Foto schräg ist.
function inOrder(cards) {
  if (!cards.length) return [];
  const rot = median(cards.map(c => c.rot)), H = median(cards.map(c => c.k * c.a)) * CH, c = Math.cos(rot), s = Math.sin(rot);
  const at = cards.map(o => ({ o, x: o.x * c + o.y * s, y: o.y * c - o.x * s })).sort((a, b) => a.y - b.y), rows = [];
  for (const p of at) { const row = rows.at(-1); if (row && p.y - row.reduce((n, q) => n + q.y, 0) / row.length < 0.5 * H) row.push(p); else rows.push([p]); }
  return rows.flatMap((row, r) => row.sort((a, b) => a.x - b.x).map(p => ({ ...p.o, row: r })));
}

// Findet alle Karten auf dem Foto. scanner: geladener Scanner, picture(zeile): Vergleichsbild oder null, step(text): Fortschritt.
// Liefert je Karte Ecken, Bildvektoren und die geprüften Karten { zeile im Verzeichnis: übereinstimmung }.
export async function findCards(scanner, src, picture, step = () => {}) {
  const z = LONG / Math.max(src.width, src.height), e = edges(src, src.width * z, src.height * z), small = coarse(e), rest = () => new Promise(r => setTimeout(r));
  const scaled = quad => quad.map(q => [q[0] / z, q[1] / z]);
  const look = c => { const card = cutCard(src, scaled(quadOf(c)), 315, 440), flat = detail(card), vectors = flat < 3.2 ? null : scanner.vectors(card); free(card); return { ...c, flat, vectors }; };
  let photo = null;

  // Prüft eine Fundstelle: Bildmodell schlägt Karten vor, der genaue Abgleich entscheidet.
  async function examine(list, spot, count) {
    const near = []; for (const c of list) { if (Math.abs(c.x - spot.x) < 14 * c.k && Math.abs(c.y - spot.y) < 16 * c.k && !near.some(o => Math.hypot(o.x - c.x, o.y - c.y) < 1.5 * c.k && Math.abs(o.k / c.k - 1) < 0.03)) near.push(c); if (near.length >= 10) break; }
    const looks = near.slice(0, LOOKS).map(look).filter(c => c.vectors); if (!looks.length) return { ...spot, flat: 0, match: 0, checked: {} };
    const checked = {}; let best = { ...spot, flat: looks[0].flat, vectors: looks[0].vectors, match: 0 };
    const rows = scanner.closest(looks.map(c => c.vectors), count), pictures = await Promise.all(rows.map(row => picture(row)));
    rows.forEach((row, i) => {
      if (!pictures[i] || best.match > 0.9) return;
      for (const c of near) { const r = align(photo, pictures[i], quadOf(c)); if (r && r.score > (checked[row] || 0)) { checked[row] = r.score; if (r.score > best.match) best = { ...best, match: r.score, ...(r.score > 0.58 && { ...pose(r.quad), exact: r.quad }) }; } }
    });
    return { ...best, checked, near: near.slice(0, 5) };
  }

  const all = candidates(small, range(small.w * 0.13, Math.min(small.w * 0.95, small.h * 0.95 * CW / CH), 1.045), [-0.1, -0.05, 0, 0.05, 0.1]).map(c => refine(e, c)).sort((a, b) => b.v - a.v);
  let spots = consistent(all).set; if (!spots.length) return [];
  photo = prepare(grey(src, e.w, e.h), e.w, e.h, median(spots.map(c => c.k)));
  step(`${spots.length} Stellen gefunden`); await rest();
  let found = []; for (const s of spots) { found.push(await examine(all, s, 8)); await rest(); }
  const early = found.filter(c => c.match < MATCH);

  // Sichere Karten verraten Größe und Schräge der Seite. Damit noch einmal alles ansehen, was offen ist.
  for (let round = 0; round < 2; round++) {
    const sure = found.filter(c => c.match >= MATCH); if (!sure.length) break;
    const model = slope(sure), loose = sure.length < 4 ? 0.1 : 0.05, m = median(sure.map(c => c.k)), rot = median(sure.map(c => c.rot)), ks = sure.map(c => c.k / m);
    const list = candidates(small, range(Math.min(1 - loose, ...ks) * m * CW / K, Math.max(1.01 + loose, ...ks) * m * CW / K, 1.035), [rot - 0.03, rot, rot + 0.03])
      .map(c => refine(e, { ...c, ...model(c.x, c.y) }, true)).filter(c => !sure.some(o => overlap(o, c))).sort((a, b) => b.v - a.v);
    spots = consistent(list, model, loose).set; found = sure; const before = sure.length;
    step(`${sure.length} Karten erkannt`); await rest();
    for (const s of spots) { found.push(await examine(list, s, 14)); await rest(); }
    if (found.filter(c => c.match >= MATCH).length === before) break;
  }

  const out = [];
  for (const c of [...found, ...early].sort((a, b) => (b.match >= MATCH) - (a.match >= MATCH) || early.includes(a) - early.includes(b) || b.v - a.v)) {
    if (out.some(o => overlap(o, c))) continue;
    let quad = scaled(c.exact || quadOf(c));
    if (c.exact) { // jetzt sitzt der Ausschnitt genau: ähnliche Karten und andere Sprachen fair vergleichen
      const card = cutCard(src, quad, 315, 440); c.vectors = scanner.vectors(card); free(card);
      const rows = scanner.closest([c.vectors], 6), pictures = await Promise.all(rows.map(row => picture(row))); c.blind = rows.filter((_, i) => !pictures[i]);
      rows.forEach((row, i) => { const r = pictures[i] && align(photo, pictures[i], c.exact); if (!r) return; c.checked[row] = Math.max(c.checked[row] || 0, r.score); if (r.score > c.match) { c.match = r.score; quad = scaled(r.quad); } });
    }
    if (c.match < MATCH && (!c.vectors || c.flat < 3.2 || c.v < 0.5)) continue;
    out.push({ ...c, quad, tries: c.match >= MATCH ? [] : (c.near || []).map(o => scaled(quadOf(o))) });
  }
  return inOrder(out);
}

// Bestimmt zu einer gefundenen Karte die Treffer, sicherster zuerst, wie scanner.identify für eine einzelne Karte.
// picture(zeile, sprache) liefert das Vergleichsbild in dieser Sprache (wording).
// lang ist die gewählte Sprache. Auf einer Seite dürfen Sprachen gemischt sein.
export async function resolveCard(scanner, src, c, lang, picture) {
  const card = cutCard(src, c.quad, 945, 1320), digits = []; let read = '', numbers = {};
  const rowScore = o => Math.max(0, ...o.v.map(row => c.checked[row] || 0)), others = { de: ['ja', 'en'], en: ['ja'], ja: ['de', 'en'] }[lang], matched = c.match >= MATCH;
  const rankIn = (l, numbers) => {
    scanner.setLang(l);
    const image = c.vectors ? scanner.compare([c.vectors]) : new Float32Array(scanner.cards.length), names = read && l !== 'ja' ? scanner.nameMatch(read) : new Float32Array(image.length);
    const scores = image.map((s, i) => s + (matched ? rowScore(scanner.cards[i]) : 0)); return scanner.rank(scores, names, numbers).map(r => ({ ...r, lang: l, match: rowScore(r.card) }));
  };
  const readAll = async l => { scanner.setLang(l); if (l !== 'ja' && !read) read = await scanner.readName(card); numbers[l] = await scanner.readNumber(card, digits); };
  const alike = (a, b) => a.card.id === b.card.id && a.card.o === b.card.o;
  const twins = list => list.filter(r => !alike(r, list[0]) && r.match > list[0].match - 0.05 && !r.number).length > 0;
  // Sitzt genau eine Karte auf dem Bild, reicht der Name, um Deutsch und Englisch zu unterscheiden. Das spart Zeit.
  const plain = matched ? rankIn(lang, []) : null;
  try { if (plain && plain[0].match >= MATCH && !twins(plain)) { numbers[lang] = []; if (lang !== 'ja') read = await scanner.readName(card); } else await readAll(lang); } catch (e) { console.warn('Texterkennung', e); numbers[lang] = []; }
  // Ohne genaue Lage trifft das Namensfeld nicht immer. Dann auch an den nächstbesten Lagen lesen.
  if (!matched && lang !== 'ja') for (const quad of c.tries) {
    if (scanner.bestName(read) >= 0.8) break;
    const again = cutCard(src, quad, 945, 1320);
    try { const t = await scanner.readName(again); if (scanner.bestName(t) > scanner.bestName(read)) { read = t; numbers[lang].push(...await scanner.readNumber(again, digits)); } } catch (e) { console.warn('Texterkennung', e); }
    free(again);
  }
  let results = rankIn(lang, numbers[lang]);
  // Andere Sprache: Ihr Bild passt besser, oder nur ihre Nummer passt und der Name ist nicht lesbar.
  // Englisch enthält alle deutschen Karten und dazu die, die es nur auf Englisch gibt. Es zählt deshalb nur, wenn es wirklich besser passt.
  for (const other of others) {
    const first = results[0], extra = other === 'en', ahead = rankIn(other, numbers[other] || [])[0]; if (!ahead) continue;
    // Teilen sich viele Drucke ein Motiv, kann der richtige nur auf Englisch erschienen sein. Das zeigt erst die Nummer.
    const reprint = extra && (scanner.game.both || scanner.game.line) && !first.number;
    const better = matched ? ahead.match > first.match + 0.015 || (!extra && ahead.match >= first.match - 0.005 && !first.number && first.name < 0.65) : ahead.score > first.score + 0.1;
    if (!reprint && (!better || (first.name >= 0.8 && first.lang !== 'ja'))) continue;
    try { await readAll(other); } catch { numbers[other] = []; }
    const there = rankIn(other, numbers[other]);
    if (there[0].number || (better && (there[0].match > first.match + 0.015 || there[0].name >= 0.8))) results = there;
  }
  // Der Namenszug auf dem Vergleichsbild ist deutsch, der auf der Karte nicht (oder umgekehrt).
  let doubt = false, print = null, lettering = null; const plainly = results;
  if (matched) {
    const first = results[0], row = first.card.v.toSorted((a, b) => (c.checked[b] || 0) - (c.checked[a] || 0))[0], image = await picture(row), from = scanner.pictureLang(row);
    const fit = image ? titleFit(title(card), image.title) : null, same = first.card.t.includes(first.card.n); lettering = fit;
    if (fit != null && first.lang === 'ja' && from !== 'ja' && !first.number) {
      if (fit > 0.55) { // Bevor die Sprache wechselt, zählt noch die Nummer: Japanische Sets haben andere.
        if (!numbers.ja?.length) { try { await readAll('ja'); } catch { numbers.ja = []; } }
        const own = rankIn('ja', numbers.ja), there = ['de', 'en'].map(l => rankIn(l, [])).find(r => r[0].match >= MATCH);
        if (own[0].number) results = own; else if (there) results = there;
      }
    }
    else if (fit != null && fit < 0.47 && from === (first.lang === 'ja' ? 'ja' : 'de')) {
      scanner.setLang(first.lang); const other = first.lang === 'ja' ? 'ja' : scanner.printedLang(first.card, read);
      if (other === 'en') print = 'en';
      else { doubt = true; const twin = first.lang === 'ja' ? [] : rankIn('ja', []).filter(r => r.match > first.match - 0.05).slice(0, 3); results = [...twin, ...results]; }
    } else if (fit > 0.7 && from === 'en' && first.lang !== 'ja' && !same) print = 'en';
    else if (fit != null && fit < 0.47 && from === 'en' && first.lang !== 'ja' && scanner.game.texts) { // Weder dieser Druck noch ein lesbarer Name: wohl japanisch
      scanner.setLang(first.lang); const twin = [first.card.n, ...first.card.t].some(n => scanner.nameScore(read, n) >= 0.65) ? [] : rankIn('ja', []).filter(r => r.match > first.match - 0.05).slice(0, 3);
      if (twin.length) { doubt = true; results = [...twin, ...results]; }
    }
    // Heißt die Karte in beiden Sprachen gleich oder ist der Name nicht lesbar, entscheidet der übrige Text.
    const now = plainly === results || !doubt ? results[0] : plainly[0];
    if (now.lang !== 'ja' && scanner.game.texts) {
      scanner.setLang(now.lang); const own = scanner.nameScore(read, now.card.n), foreign = now.card.t.length ? scanner.nameScore(read, now.card.t[0]) : 0;
      const both = scanner.inLang(now.card, now.lang === 'de' ? 'en' : 'de'), unread = Math.max(own, foreign) < 0.75;
      if (unread || (both && Math.abs(own - foreign) <= 0.25)) {
        const [de, en] = await Promise.all(['de', 'en'].map(l => picture(row, l))), lead = both && de && en ? wordingFit(card, de, en) : 0;
        if (Math.abs(lead) > (doubt ? 0.15 : 0.05)) print = lead > 0 ? 'de' : 'en'; else if (!doubt && both && !en && from === 'de' && fit > 0.7 && !same) print = 'de';
        // Japanische Karten mit demselben Motiv haben meist ein eigenes Vergleichsbild.
        const ja = unread ? rankIn('ja', [])[0] : null, line = ja?.match > now.match - 0.05 ? ja.card.v.find(v => scanner.pictureLang(v) === 'ja') : null, here = print === 'en' ? en || de : print === 'de' ? de || en : now.lang === 'en' ? en || de : de || en;
        let clear = !(ja?.match > now.match - 0.05);
        if (line != null && here) { const there = await picture(line, 'ja'); clear = !!there; if (there && wordingFit(card, there, here) > 0.05) { results = rankIn('ja', []); print = null; doubt = false; } }
        // War der Namenszug fremd, klärt das der Text, sofern keine japanische Karte ohne eigenes Bild infrage kommt.
        if (doubt && print && clear) { doubt = false; results = plainly; }
      }
    }
    // Ein englischer Druck kann auch aus einem Set stammen, das es auf Deutsch nie gab. Gleiche Motive trennt die Nummer.
    if (results[0] === now && now.lang === 'de' && !now.number && !doubt) {
      scanner.setLang('de'); if ((print || scanner.printedLang(now.card, read)) === 'en') {
        let there = rankIn('en', numbers.en || []); if (twins(there)) { try { await readAll('en'); } catch { numbers.en = []; } there = rankIn('en', numbers.en); }
        if (there[0].match > now.match - 0.05) { results = there; print = 'en'; }
      }
    }
  }
  // Japanische Karte, deren eigenes Vergleichsbild gerade fehlt (kein Netz, noch nicht abgelegt): Der deutsche Druck mit demselben Motiv
  // gewinnt dann den genauen Abgleich. Passt seine Schrift nicht, stehen die japanischen vorn und warten auf Bestätigung.
  if (matched && c.blind?.length && c.vectors && results[0].lang !== 'ja' && !results[0].number && results[0].name < 0.65 && !(lettering >= 0.6)) {
    const blind = new Set(c.blind); scanner.setLang('ja'); const image = scanner.compare([c.vectors]);
    const twin = scanner.cards.map((card, i) => ({ card, set: scanner.sets[card.s], score: image[i], name: 0, number: false, sure: false, match: 0, lang: 'ja' }))
      .filter(r => r.score > 0.6 && r.card.v.some(row => blind.has(row))).sort((a, b) => b.score - a.score).slice(0, 3);
    if (twin.length) { doubt = true; results = [...twin, ...results]; }
  }
  const l = results[0].lang; scanner.setLang(l); let [top] = results;
  if (matched) { // sicher, wenn keine zweite Karte mit demselben Bild infrage kommt oder die Nummer entscheidet
    top.sure = !doubt && top.match >= (top.number || top.name >= 0.65 ? MATCH : CLEAR) && (top.number || !twins(results));
  // Nachdrucke teilen sich bei Magic das Motiv, dort muss zusätzlich feststehen, welcher Druck es ist.
  } else top.sure = top.name >= 0.8 && (top.number || top.match > 0.5 && !(scanner.game.codes && twins(results)));
  // Mit und ohne Rahmen tragen beide dieselbe Nummer, da entscheidet nur das Bild.
  const framed = results.find(r => r.card.id === top.card.id && r.card.o !== top.card.o);
  if (framed && (matched ? framed.match > top.match - 0.05 : framed.score > top.score - 0.1)) top.sure = false;
  // Ohne Vergleichsbilder muss das Bildmodell klar für eine Karte sprechen. Nachdrucke mit gleichem Motiv liegen gleichauf und bleiben offen.
  if (!scanner.game.compare && !top.sure) {
    const ahead = top.score - Math.max(-1, ...results.slice(1).map(r => r.score));
    top.sure = top.name >= 0.8 ? ahead >= 0.15 : top.score >= 0.6 && ahead >= 0.3;
  }
  // Karten ohne Vergleichsbild, vor allem Promos: Name und Nummer lesen.
  if (!matched && l !== 'ja' && read && !top.sure) {
    const flat = digits.join(' '), nums = new Set([...flat.matchAll(/\d+/g)].map(m => parseInt(m[0], 10))), names = new Map();
    const blind = scanner.rest.map(o => { if (!names.has(o.n)) names.set(o.n, o.n ? scanner.nameScore(read, o.n) : 0); return { card: o, set: scanner.sets[o.s], score: 0, name: names.get(o.n), number: nums.has(parseInt(o.l, 10)), sure: false, lang: l, match: 0 }; })
      .filter(r => r.name >= 0.8).sort((a, b) => b.number - a.number || b.name - a.name).slice(0, 4);
    if (blind.length) { const named = results.filter(r => r.name >= 0.8); results = [...blind, ...named, ...results.filter(r => !named.includes(r))].slice(0, 10); }
  }
  const known = matched || results[0].name >= 0.8 || (results[0].name >= 0.65 && results[0].match > 0.5) || results[0].score > 0.5;
  if (!known && c.flat < 4) { free(card); return null; }             // leeres Fach mit Spiegelung
  const printed = l === 'ja' ? l : print || scanner.printedLang(results[0].card, read, numbers[l]);
  const shown = document.createElement('canvas'); shown.width = 315; shown.height = 440; shown.getContext('2d').drawImage(card, 0, 0, 315, 440); free(card);
  return { results: results.map(r => ({ ...r, pool: r.lang, lang: r === results[0] ? printed : r.lang })), known, picture: shown, read, numbers: numbers[l] };
}

// Eine einzelne Karte im Kamerarahmen, ohne dass jemand auf das Ergebnis wartet (Serien-Scan).
// frames: Bilder aus capture.js, margin: Rand um den Rahmen relativ zur Kartenbreite.
export async function resolveFrames(scanner, frames, lang, picture, margin) {
  let best = null;
  for (const src of frames) {
    const z = LONG / src.height, w = Math.round(src.width * z), cw = src.width / (1 + 2 * margin), ch = cw * CH / CW, x = src.width / 2, y = src.height / 2;
    const guide = s => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + i * s * cw / 2, y + j * s * ch / 2]), edge = findCard(src, margin, CW / CH);
    const quads = [...(edge ? [edge] : []), guide(1), guide(0.92), guide(1.06)], photo = prepare(grey(src, w, LONG), w, LONG, cw * z / CW), checked = {};
    const vectors = quads.slice(0, 2).map(q => { const card = cutCard(src, q, 315, 440), v = scanner.vectors(card); free(card); return v; });
    const rows = scanner.closest(vectors, 8), pictures = await Promise.all(rows.map(row => picture(row))); let top = { match: 0, quad: quads[0] };
    rows.forEach((row, i) => { if (pictures[i]) for (const q of quads) { const r = align(photo, pictures[i], q.map(p => [p[0] * z, p[1] * z])); if (!r || r.score <= (checked[row] || 0)) continue; checked[row] = r.score; if (r.score > top.match) top = { match: r.score, quad: r.score > 0.58 ? r.quad.map(p => [p[0] / z, p[1] / z]) : quads[0] }; } });
    if (!best || top.match > best.c.match) best = { src, c: { ...top, checked, blind: rows.filter((_, i) => !pictures[i]), vectors: vectors[0], flat: 99, tries: quads.slice(1, 2) } };
    if (top.match >= MATCH) break;
    await new Promise(r => setTimeout(r));
  }
  const { src, c } = best, card = cutCard(src, c.quad, 315, 440); c.vectors = scanner.vectors(card); free(card);
  const found = await resolveCard(scanner, src, c, lang, picture); if (c.match >= MATCH || found.results[0].sure) return found;
  scanner.setLang(lang); const plain = await scanner.identify(frames), [first] = plain.results; // bisheriger Weg: alle Bilder gemittelt
  if (!first.sure && found.known) return found;
  return { ...found, known: first.sure || first.name >= 0.8 || first.score > 0.5, results: plain.results.map((r, i) => ({ ...r, pool: lang, lang: i ? lang : plain.lang })) };
}

// Entzerrt eine Karte. Schneidet vorher ihren Bereich aus, sonst läge jedes Mal das ganze Foto im Speicher.
export function cutCard(src, quad, W, H) {
  const xs = quad.map(q => q[0]), ys = quad.map(q => q[1]), x = Math.floor(Math.min(...xs)) - 4, y = Math.floor(Math.min(...ys)) - 4;
  const [part, g] = canvas(Math.ceil(Math.max(...xs)) + 4 - x, Math.ceil(Math.max(...ys)) + 4 - y); g.drawImage(src, -x, -y);
  const out = warp(part, quad.map(q => [q[0] - x, q[1] - y]), W, H); free(part); return out;
}

// Das Foto als Canvas, höchstens 12 Megapixel. turn: Vierteldrehungen im Uhrzeigersinn.
export function photo(img, turn = 0) {
  const k = Math.min(1, 4032 / Math.max(img.width, img.height), Math.sqrt(12.2e6 / (img.width * img.height))), w = img.width * k, h = img.height * k;
  const [c, g] = turn % 2 ? canvas(h, w) : canvas(w, h);
  g.translate(c.width / 2, c.height / 2); g.rotate(turn * Math.PI / 2); g.drawImage(img, -w / 2, -h / 2, w, h); return c;
}
