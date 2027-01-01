// Kamerabilder und Fotos auf den Ausschnitt zuschneiden, den der Scanner erwartet: Karte plus Rand.
import { CARD_W, CARD_H, MARGIN } from './scanner.js?v=16';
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
