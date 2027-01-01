import { Scanner } from './scanner.js?v=17';
import { startCamera, cameraLive, burst, fromFile } from './capture.js?v=16';

const $ = id => document.getElementById(id), KEY = 'scanner-test-v2';
const scanner = new Scanner();
let log = []; try { log = JSON.parse(localStorage.getItem(KEY)) || []; } catch { /* leer beginnen */ }
let current = null;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(log)); } catch { /* privater Modus */ } count(); };
const count = () => { $('stats').textContent = log.length === 1 ? '1 Karte' : `${log.length} Karten`; };
const label = r => `${r.card.n}, ${r.set.n} ${r.card.l}${r.set.o ? '/' + r.set.o : ''}`;
count();

try {
  await scanner.init(t => { $('status').textContent = t + ' …'; });
  $('status').textContent = `${scanner.cards.length.toLocaleString('de-DE')} Karten bereit, weitere ${scanner.rest.length} nur über die Suche.`;
  $('go').textContent = 'Kamera starten'; $('go').disabled = false;
} catch (e) {
  console.error(e);
  $('status').textContent = 'Laden fehlgeschlagen. Bitte Seite neu laden. ' + e.message; $('go').textContent = 'Nicht bereit';
}

$('go').onclick = async () => {
  $('start').hidden = true; $('camera').hidden = false;
  try { await startCamera($('video')); } catch (e) {
    $('hint').textContent = e.name === 'NotAllowedError' ? 'Kamera nicht erlaubt. Nutze unten „Foto“.' : 'Keine Kamera gefunden. Nutze unten „Foto“.';
    $('shot').disabled = true;
  }
};
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !$('camera').hidden && $('video').srcObject && !cameraLive($('video'))) startCamera($('video')).catch(() => { $('hint').textContent = 'Kamera unterbrochen. Seite neu laden.'; });
});

async function scan(get) {
  $('shot').disabled = true; $('hint').textContent = 'Kurz stillhalten …';
  try {
    const frames = await get(); $('hint').textContent = 'Karte wird erkannt …'; await new Promise(r => setTimeout(r, 30));
    current = await scanner.identify(frames); show();
  } catch (e) { console.error(e); $('hint').textContent = 'Das hat nicht geklappt. Bitte noch einmal.'; $('shot').disabled = !$('video').srcObject; return; }
  $('hint').textContent = 'Karte in den Rahmen legen'; $('shot').disabled = !$('video').srcObject;
}
$('shot').onclick = () => scan(() => burst($('video'), $('frame')));
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) scan(async () => [await fromFile(f)]); };

function show() {
  const { results, numbers, ms } = current;
  $('read').textContent = (numbers.length ? `Gelesene Nummer: ${numbers.map(z => `${z.n}/${z.of}`).join(', ')}` : 'Keine Nummer gelesen') + ` · ${((ms.image + ms.number) / 1000).toFixed(1).replace('.', ',')} s`;
  $('hits').replaceChildren(...results.map((r, i) => {
    const b = document.createElement('button'), img = new Image(), n = document.createElement('b'), s = document.createElement('span');
    img.src = `https://assets.tcgdex.net/${r.card.im}/low.webp`; img.alt = '';
    n.textContent = r.card.n; s.textContent = `${r.set.n} ${r.card.l}${r.set.o ? '/' + r.set.o : ''}`;
    if (r.sure) b.className = 'sure';
    b.append(img, n, s); b.onclick = () => done(i, label(r)); return b;
  }));
  $('expected').value = ''; $('found').replaceChildren(); $('sheet').hidden = false; $('sheet').scrollTop = 0;
}
function done(rank, expected) {
  log.push({ rank, expected, first: label(current.results[0]), sure: current.results[0].sure, numbers: current.numbers.map(z => `${z.n}/${z.of}`), ms: current.ms.image + current.ms.number });
  save(); $('sheet').hidden = true;
}
$('expected').oninput = () => {
  $('found').replaceChildren(...scanner.search($('expected').value).map(r => {
    const l = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span');
    b.type = 'button'; b.textContent = r.card.n; s.textContent = `${r.set.n} ${r.card.l}${r.set.o ? '/' + r.set.o : ''}${r.image ? '' : ' · ohne Vergleichsbild'}`;
    b.append(s); b.onclick = () => done(current.results.findIndex(x => x.card.id === r.card.id), label(r) + (r.image ? '' : ' [ohne Vergleichsbild]')); l.append(b); return l;
  }));
};
$('missing').onsubmit = e => { e.preventDefault(); done(-1, ($('expected').value.trim() || 'unbekannt') + ' [nicht im Verzeichnis]'); };
$('cancel').onclick = () => { $('sheet').hidden = true; };

function summary() {
  const n = log.length, pct = x => n ? `${x} (${Math.round(100 * x / n)} %)` : '0';
  const sure = log.filter(e => e.sure);
  return [['Gescannt', String(n)], ['Erster Vorschlag richtig', pct(log.filter(e => e.rank === 0).length)], ['Unter den Vorschlägen', pct(log.filter(e => e.rank >= 0).length)],
    ['Bild und Nummer einig', pct(sure.length)], ['davon falsch', String(sure.filter(e => e.rank !== 0).length)],
    ['Dauer im Mittel', n ? `${(log.reduce((a, e) => a + e.ms, 0) / n / 1000).toFixed(1).replace('.', ',')} s` : '–']];
}
const misses = () => log.filter(e => e.rank !== 0).map(e => `${e.expected} (Vorschlag: ${e.first}${e.rank > 0 ? `, richtig an Stelle ${e.rank + 1}` : ', nicht dabei'})`);
$('stats').onclick = () => {
  $('numbers').replaceChildren(...summary().flatMap(([a, b]) => { const t = document.createElement('dt'), d = document.createElement('dd'); t.textContent = a; d.textContent = b; return [t, d]; }));
  $('misses').replaceChildren(...misses().map(t => { const l = document.createElement('li'); l.textContent = t; return l; }));
  $('copy').textContent = 'Ergebnis kopieren'; $('report').hidden = false;
};
$('close').onclick = () => { $('report').hidden = true; };
$('copy').onclick = async () => {
  const text = [...summary().map(x => x.join(': ')), '', ...misses(), '', navigator.userAgent].join('\n');
  try { await navigator.clipboard.writeText(text); $('copy').textContent = 'Kopiert'; } catch { $('copy').textContent = 'Kopieren nicht erlaubt'; }
};
let armed = false;
$('reset').onclick = () => {
  if (!armed) { armed = true; $('reset').textContent = 'Wirklich alles löschen?'; setTimeout(() => { armed = false; $('reset').textContent = 'Test neu beginnen'; }, 4000); return; }
  armed = false; log = []; save(); $('reset').textContent = 'Test neu beginnen'; $('report').hidden = true;
};
