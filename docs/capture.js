// Kamerabilder und Fotos auf den Ausschnitt zuschneiden, den der Scanner erwartet: Karte plus Rand.
import { CARD_W, CARD_H, MARGIN } from './scanner.js?v=3';

// Startet die Rückkamera im Video-Element. alive() sagt, ob das Bild noch gebraucht wird, wenn die Kamera bereit ist.
export async function startCamera(video, alive = () => true) {
  stopCamera(video);
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  if (!alive()) { stream.getTracks().forEach(t => t.stop()); return false; }
  stopCamera(video); video.srcObject = stream; await video.play(); return true;
}
export function stopCamera(video) { video.srcObject?.getTracks().forEach(t => t.stop()); video.srcObject = null; }
export const cameraLive = video => video.srcObject?.getVideoTracks()[0]?.readyState === 'live';

function blank() {
  const c = document.createElement('canvas'); c.width = Math.round(CARD_W * (1 + 2 * MARGIN) * 1.5); c.height = Math.round((CARD_H + 2 * MARGIN * CARD_W) * 1.5);
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return [c, g];
}
export function fromVideo(v, frame) {
  const f = frame.getBoundingClientRect(), b = v.getBoundingClientRect();
  const k = Math.max(b.width / v.videoWidth, b.height / v.videoHeight);        // object-fit: cover
  const m = f.width * MARGIN, ox = (b.width - v.videoWidth * k) / 2, oy = (b.height - v.videoHeight * k) / 2;
  const [c, g] = blank();
  g.drawImage(v, (f.left - m - b.left - ox) / k, (f.top - m - b.top - oy) / k, (f.width + 2 * m) / k, (f.height + 2 * m) / k, 0, 0, c.width, c.height);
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
