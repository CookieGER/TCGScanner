// Kartenbilder, die nur Angemeldete sehen dürfen. Für Yu-Gi-Oh! und manche Pokémon-Promos gibt es keine Quelle, die man
// verlinken darf, deshalb liegen eigene Kopien im geschützten Speicher von Supabase (Bereich „karten“). Einmal geladene bleiben auf dem Gerät.
const FOLDER = 'https://karten.invalid/', CACHE = 'bilder-1', loaded = new Map();
let storage = null;
export const usePictures = db => { storage = db.storage.from('karten'); };
export const isPrivate = url => /^(ygo:(\d+|of-[a-z0-9]+-\d+)|pkm:(en-)?[a-z]+-[A-Z]*\d+)$/.test(url || '');

// Liefert das Bild als Blob oder null.
export function picture(url) {
  const path = `${url.slice(0, 3)}/${url.slice(4)}.webp`;
  if (!loaded.has(url)) loaded.set(url, (async () => {
    const cache = await globalThis.caches?.open(CACHE).catch(() => null), known = await cache?.match(FOLDER + path);
    if (known) return known.blob();
    const { data, error } = await storage.download(path); if (error) throw error;
    cache?.put(FOLDER + path, new Response(data, { headers: { 'content-type': 'image/webp' } })).catch(() => {});
    return data;
  })().catch(() => { loaded.delete(url); return null; }));
  return loaded.get(url);
}

// Setzt das Bild erst ein, wenn es in Sichtweite kommt.
const waiting = new WeakMap();
const watcher = new IntersectionObserver(seen => { for (const s of seen) if (s.isIntersecting) { watcher.unobserve(s.target); waiting.get(s.target)?.(); } }, { rootMargin: '300px' });
export function showLater(img, url, fallback) {
  waiting.set(img, async () => {
    const blob = await picture(url); if (!blob) return fallback();
    const address = URL.createObjectURL(blob); img.onload = () => URL.revokeObjectURL(address); img.src = address;
  });
  watcher.observe(img);
}
