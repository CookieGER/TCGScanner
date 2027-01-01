// Kartenbild groß ansehen: antippen vergrößert es, noch einmal antippen bringt es zurück an seinen Platz. Ziehen neigt es.
import { tilt } from './neigen.js?v=2';

const TIME = 240, DARK = 'rgba(5,9,18,.94)', CLEAR = 'rgba(5,9,18,0)';
let sheet = null, source = null, closing = false, tilted = null;

const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
// Verschiebung, mit der das große Bild genau auf dem kleinen liegt.
function atSource(big) {
  const a = source.getBoundingClientRect(), b = big.getBoundingClientRect();
  return `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${a.width / b.width},${a.height / b.height})`;
}
function move(back) {
  const big = sheet.querySelector('.card'), options = { duration: still() ? 0 : TIME, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both', direction: back ? 'reverse' : 'normal' };
  for (const e of [big, sheet]) for (const a of e.getAnimations()) a.cancel();
  sheet.animate([{ backgroundColor: CLEAR }, { backgroundColor: DARK }], options);
  return big.animate([{ transform: atSource(big) }, { transform: 'none' }], options);
}
function shrink() {
  if (closing) return;
  closing = true; tilted.rest(); move(true).onfinish = () => sheet.close();
}
function build() {
  sheet = document.createElement('dialog'); sheet.id = 'zoom';
  const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', 'Karte verkleinern');
  sheet.append(b); document.body.append(sheet);
  b.onclick = () => { if (!tilted.dragged()) shrink(); };
  sheet.addEventListener('cancel', e => { e.preventDefault(); shrink(); });
  sheet.addEventListener('close', () => { tilted.stop(); b.replaceChildren(); source = null; });
}

// button: Knopf, in dem das Kartenbild steckt. name(): Name der Karte für Vorleseprogramme. foil(): Glanz aus foilOf, auch als Versprechen, sonst nur ein Lichtreflex.
export function initZoom(button, name, foil = () => undefined) {
  button.addEventListener('click', () => {
    const img = button.querySelector('img'); if (!img?.naturalWidth || sheet?.open) return;
    if (!sheet) build();
    // Eine Kopie als Zeichenfläche, weil die Adressen der geschützten Yu-Gi-Oh!-Bilder nur einmal gelten.
    const box = document.createElement('div'), big = document.createElement('canvas'); box.className = 'card'; box.append(big); big.width = img.naturalWidth; big.height = img.naturalHeight;
    big.getContext('2d').drawImage(img, 0, 0); box.style.setProperty('--ratio', big.width / big.height);
    source = img; closing = false; sheet.setAttribute('aria-label', name()); sheet.firstChild.replaceChildren(box);
    sheet.showModal(); tilted = tilt(sheet.firstChild, box, big, img.currentSrc, foil());
    const mine = tilted; move(false).onfinish = () => { if (!closing && tilted === mine) mine.begin(); };
  });
}
