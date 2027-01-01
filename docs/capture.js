// Kamerabilder und Fotos auf den Ausschnitt zuschneiden, den der Scanner erwartet: Karte plus Rand.
import { CARD_W, CARD_H, MARGIN } from './scanner.js?v=17';
export { MARGIN };

// Startet die Rückkamera. Jeder Start bekommt ein neues Video-Element unter derselben id, also danach neu nachschlagen:
// Safari unter iOS 27 malt einen zweiten Kamerastrom im selben Element verkleinert mit schwarzem Rand (WebKit-Fehler 330932).
// Mit createElement, denn geklonte Video-Elemente bleiben dort schwarz (320979). alive() sagt, ob das Bild noch gebraucht wird, wenn die Kamera bereit ist.
// Für eine ganze Seite zählt jede Einzelheit, dafür fein in 4K.
export async function startCamera(video, alive = () => true, fine = false) {
  stopCamera(video);
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: fine ? 3840 : 1920 }, height: { ideal: fine ? 2160 : 1080 } } });
  if (!alive()) { stream.getTracks().forEach(t => t.stop()); return false; }
  const old = document.getElementById(video.id), next = document.createElement('video');
  next.id = video.id; next.playsInline = next.muted = next.autoplay = true;
  stopCamera(old); old.replaceWith(next); next.srcObject = stream; await next.play(); return true;
}
export function stopCamera(video) { video.srcObject?.getTracks().forEach(t => t.stop()); video.srcObject = null; }
export const cameraLive = video => video.srcObject?.getVideoTracks()[0]?.readyState === 'live';

function blank() {
  const c = document.createElement('canvas'); c.width = Math.round(CARD_W * (1 + 2 * MARGIN) * 1.5); c.height = Math.round((CARD_H + 2 * MARGIN * CARD_W) * 1.5);
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return [c, g];
}
export function fromVideo(v, frame, [c, g] = blank()) {
  const f = frame.getBoundingClientRect(), b = v.getBoundingClientRect();
  const k = Math.max(b.width / v.videoWidth, b.height / v.videoHeight);        // object-fit: cover
  const m = f.width * MARGIN, ox = (b.width - v.videoWidth * k) / 2, oy = (b.height - v.videoHeight * k) / 2;
  g.drawImage(v, (f.left - m - b.left - ox) / k, (f.top - m - b.top - oy) / k, (f.width + 2 * m) / k, (f.height + 2 * m) / k, 0, 0, c.width, c.height);
  return c;
}
// Kleines Bild desselben Ausschnitts für den laufenden Blick auf die Kamera (auto.js). Immer dieselbe Fläche, das spart Speicher.
let small;
export function glance(video, frame) {
  if (!small) { const c = document.createElement('canvas'); c.width = 260; c.height = Math.round(260 * (CARD_H + 2 * MARGIN * CARD_W) / (CARD_W * (1 + 2 * MARGIN))); small = [c, c.getContext('2d', { willReadFrequently: true })]; small[1].imageSmoothingQuality = 'high'; }
  return fromVideo(video, frame, small);
}
// Alles, was im Rahmen zu sehen ist, dazu etwas Rand, in voller Auflösung.
export function pageFromVideo(v, frame) {
  const f = frame.getBoundingClientRect(), b = v.getBoundingClientRect(), k = Math.max(b.width / v.videoWidth, b.height / v.videoHeight), m = f.width * 0.08;
  const ox = b.left + (b.width - v.videoWidth * k) / 2, oy = b.top + (b.height - v.videoHeight * k) / 2;
  const x = Math.max(0, (f.left - m - ox) / k), y = Math.max(0, (f.top - m - oy) / k), w = Math.min(v.videoWidth, (f.right + m - ox) / k) - x, h = Math.min(v.videoHeight, (f.bottom + m - oy) / k) - y;
  const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); c.getContext('2d', { willReadFrequently: true }).drawImage(v, x, y, w, h, 0, 0, c.width, c.height);
  return c;
}
// Wie scharf ist das Bild? 0 bis 100, null wenn zu wenig Kanten für ein Urteil da sind.
// Gemessen wird, welcher Anteil einer Kante in einem einzigen Schritt liegt. Das hängt kaum von Motiv und Helligkeit ab.
// Es zählen nur die steilsten zehn Prozent: Spiegelungen und leere Fächer schaden nicht. Waagerecht und senkrecht getrennt, denn Verwackeln trifft oft nur eine Richtung.
export const SHARP = 66;
export function sharpness(src) {
  const w = 700, h = Math.round(w * src.height / src.width), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, l = new Float32Array(w * h); c.width = c.height = 0;
  for (let i = 0; i < l.length; i++) l[i] = 0.3 * d[4 * i] + 0.59 * d[4 * i + 1] + 0.11 * d[4 * i + 2];
  const along = step => {
    const steep = new Uint32Array(101); let n = 0;
    for (let y = 6; y < h - 6; y += 2) for (let x = 6; x < w - 6; x++) {
      const o = y * w + x, e = l[o + step] - l[o - step], a = Math.abs(e), s = Math.sign(e);
      if (a < 5 || a < Math.abs(l[o + 2 * step] - l[o]) || a < Math.abs(l[o] - l[o - 2 * step])) continue;   // nur die Mitte einer Kante
      let hi = o, lo = o;
      for (let k = 0; k < 6 && (l[hi + step] - l[hi]) * s > 0; k++) hi += step;
      for (let k = 0; k < 6 && (l[lo] - l[lo - step]) * s > 0; k++) lo -= step;
      const range = Math.abs(l[hi] - l[lo]); if (range < 36) continue;
      steep[Math.min(100, Math.round(100 * a / range))]++; n++;
    }
    if (n < 150) return null;
    let i = 100; for (let sum = steep[i]; sum < n * 0.1; sum += steep[--i]); return i;
  };
  const x = along(1), y = along(w); return x === null || y === null ? null : Math.min(x, y);
}
// Drei Bilder kurz nacheinander: Glanz wandert, die Karte bleibt.
export async function burst(video, frame) {
  const frames = [];
  for (let i = 0; i < 3; i++) { if (i) await new Promise(r => setTimeout(r, 180)); frames.push(fromVideo(video, frame)); }
  return frames;
}
export async function fromFile(file) {                                         // Karte füllt das Foto mittig
  const i = await createImageBitmap(file), [c, g] = blank(), k = Math.min(i.width / c.width, i.height / c.height);
  g.drawImage(i, (i.width - c.width * k) / 2, (i.height - c.height * k) / 2, c.width * k, c.height * k, 0, 0, c.width, c.height);
  return c;
}
