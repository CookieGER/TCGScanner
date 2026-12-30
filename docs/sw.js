// Hält die Sammlung auf dem Gerät bereit: Die App startet sofort und auch ohne Netz.
// Liegt hier und nicht in sammlung/, weil auch der Scanner in vendor/ und data/ dazugehört.
//
// Drei Speicher: app-<Zeit> mit allen Dateien der App aus einem Guss, scanner mit den großen Dateien
// der Erkennung, bilder mit den kleinen Kartenbildern. Persönliche Daten liegen nicht hier (geraet.js).
const ROOT = new URL('./', self.location).href, START = ROOT + 'sammlung/', DONE = ROOT + 'vollstaendig';
const SCANNER = 'scanner-1', IMAGES = 'bilder-1', IMAGE_HOST = 'https://assets.tcgdex.net/', MAX_IMAGES = 2500;

// --- Dateien der App ---------------------------------------------------------

// Der neueste vollständig gefüllte Speicher. Ein abgebrochener Abruf zählt nicht.
async function currentApp() {
  for (const name of (await caches.keys()).filter(n => n.startsWith('app-')).sort().reverse()) {
    const cache = await caches.open(name); if (await cache.match(DONE)) return { name, cache };
  }
  return null;
}

// Folgt von der Startseite aus allen Verweisen. Neue Module müssen deshalb nirgends eingetragen werden.
function linksIn(url, text) {
  const own = !url.startsWith(ROOT + 'vendor/'), found = [];
  if (url === START) for (const m of text.matchAll(/\b(?:src|href)="([^"#]+)"/g)) found.push(m[1]);
  else if (own && /\.m?js(\?|$)/.test(url)) for (const m of text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) found.push(m[1]);
  return found.map(l => new URL(l, url).href).filter(l => l.startsWith(ROOT));
}

// Fragt jede Datei beim Server nach. Unveränderte kosten nur eine kurze Antwort ohne Inhalt.
let running = null;
const update = () => running ||= load().finally(() => { running = null; });
async function load() {
  const old = await currentApp(), files = new Map(), seen = new Set([START]);
  let changed = !old, round = [START];
  while (round.length) {
    const texts = await Promise.all(round.map(async url => {
      const known = await old?.cache.match(url), tag = known?.headers.get('etag');
      let r = await fetch(url, { cache: 'no-store', headers: tag ? { 'If-None-Match': tag } : {} });
      if (r.status === 304 && known) r = known;
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      const text = await r.clone().text(); files.set(url, r);
      if (r !== known && (!known || await known.clone().text() !== text)) changed = true;
      return [url, text];
    }));
    round = [...new Set(texts.flatMap(([url, text]) => linksIn(url, text)))].filter(u => !seen.has(u));
    round.forEach(u => seen.add(u));
  }
  if (!changed) return false;
  const name = `app-${Date.now()}`, cache = await caches.open(name);
  await Promise.all([...files].map(([url, r]) => cache.put(url, r.clone())));
  await cache.put(DONE, new Response('ja'));
  for (const n of await caches.keys()) if (n.startsWith('app-') && n !== name) await caches.delete(n);
  return !!old;
}

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(update()); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const n of await caches.keys()) if (!n.startsWith('app-') && ![SCANNER, IMAGES].includes(n)) await caches.delete(n);
  await self.clients.claim();
})()));
// Die App fragt beim Start und nach längerer Pause, ob es Neues gibt.
self.addEventListener('message', e => {
  if (e.data === 'pruefen') e.waitUntil(update().then(isNew => { if (isNew) e.source.postMessage('neue-version'); }).catch(() => {}));
});

// --- Preisalarm --------------------------------------------------------------

// Ab iOS 18.4 zeigt das iPhone die Mitteilung selbst an und öffnet auch die Adresse (e.notification ist dann gesetzt).
self.addEventListener('push', e => {
  if (e.notification) return;
  let n = {}; try { n = e.data.json().notification; } catch { /* Irgendetwas muss erscheinen, sonst entzieht der Browser die Erlaubnis. */ }
  e.waitUntil(self.registration.showNotification(n.title || 'Preisalarm', { body: n.body || '', lang: 'de', icon: START + 'icon.png', data: n.navigate }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const url = e.notification.data || START + '#alarm';
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window' })).find(c => c.url.startsWith(START));
    if (!open) return self.clients.openWindow(url);
    await open.focus(); await open.navigate(url);
  })());
});

// --- Anfragen beantworten ----------------------------------------------------

self.addEventListener('fetch', e => {
  const { request } = e, url = request.url.split('#')[0];
  if (request.method !== 'GET') return;
  if (url.startsWith(IMAGE_HOST) && url.endsWith('.webp')) return e.respondWith(image(e, url));
  if (!url.startsWith(ROOT)) return;
  const path = url.slice(ROOT.length);
  if (/^(data\/|vendor\/(mediapipe|tesseract)\/)/.test(path)) return e.respondWith(scannerFile(e, url));
  if (path.startsWith('sammlung/') || path.startsWith('vendor/') || /^\w+\.js(\?|$)/.test(path)) e.respondWith(appFile(request, path.replace(/^sammlung\/(index\.html)?(\?.*)?$/, '') ? url : START));
});

async function appFile(request, url) {
  return await (await currentApp())?.cache.match(url) || fetch(request);
}

// Ändern sich diese Dateien, ändert sich ihre Adresse (?v= oder Ordner). Die alte Fassung fällt dann weg.
async function scannerFile(e, url) {
  const cache = await caches.open(SCANNER), known = await cache.match(url) || await (await currentApp())?.cache.match(url);
  if (known) return known;
  const r = await fetch(e.request);
  if (r.status === 200) {
    const copy = r.clone(), same = u => u.split('?')[0];
    e.waitUntil(cache.put(url, copy).then(async () => { for (const k of await cache.keys()) if (k.url !== url && same(k.url) === same(url)) await cache.delete(k); }).catch(() => {}));
  }
  return r;
}

let stored = 0;
async function image(e, url) {
  const small = url.endsWith('/low.webp'), cache = await caches.open(IMAGES);
  const known = small && await cache.match(url); if (known) return known;
  try {
    const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (small && r.ok) {
      const copy = r.clone();
      e.waitUntil(cache.put(url, copy).then(async () => {
        if (++stored % 100) return;
        const keys = await cache.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - MAX_IMAGES))) await cache.delete(k);
      }).catch(() => {}));
    }
    return r;
  } catch (err) {
    const low = await cache.match(url.replace(/\/high\.webp$/, '/low.webp')); if (low) return low;  // ohne Netz lieber klein als gar nicht
    throw err;
  }
}
