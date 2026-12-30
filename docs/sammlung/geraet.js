// Was auf dem Gerät bleibt: der letzte Stand der Sammlung (IndexedDB) und die App selbst (../sw.js).
const DB = 'kartensammlung', STORE = 'stand';

function open() {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function run(mode, work) {
  const db = await open();
  try {
    return await new Promise((ok, no) => {
      const t = db.transaction(STORE, mode), r = work(t.objectStore(STORE));
      t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error);
    });
  } finally { db.close(); }
}
// Ohne Speicher (privater Modus, voll) läuft die App wie bisher nur mit Netz.
export const readStand = user => run('readonly', s => s.get(user)).catch(() => null);
export const saveStand = (user, stand) => run('readwrite', s => s.put(stand, user)).catch(() => {});
export const clearStand = () => run('readwrite', s => s.clear()).catch(() => {});

// Meldet über onUpdate, wenn eine neue Fassung bereitliegt. Sie gilt ab dem nächsten Laden.
export function initDevice(onUpdate) {
  if (!('serviceWorker' in navigator)) return;
  const ask = () => navigator.serviceWorker.ready.then(r => r.active?.postMessage('pruefen')).catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'neue-version') onUpdate(); });
  navigator.serviceWorker.register('../sw.js', { scope: '../', updateViaCache: 'none' }).then(ask, e => console.warn('Offline-Speicher nicht verfügbar', e));
  navigator.storage?.persist?.().catch(() => {});
  let asked = Date.now();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - asked > 300000) { asked = Date.now(); ask(); } });
}
