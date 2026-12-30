// Cover für Set-Binder. Die Farbe gilt immer, darauf liegt eine Karte, ein eigenes Foto oder ein Emoji, unten auf Wunsch das Logo des Sets.
// Ohne eigenes Motiv füllt die wertvollste eigene Karte den Einband, ohne eigene Karten blass die wertvollste des Sets.
// Fotos verkleinert die App vor dem Hochladen, sehen kann sie nur, wem der Binder gehört (binder_photos).
import { gameId } from './spiele.js?v=6';

const $ = id => document.getElementById(id);
const COLORS = { '': 'Blau', schwarz: 'Schwarz', rot: 'Rot', orange: 'Orange', gruen: 'Grün', tuerkis: 'Türkis', violett: 'Violett', rosa: 'Rosa' };
const EMOJIS = ['⭐', '🔥', '💧', '⚡', '🌿', '🐉', '👻', '❤️'];
const WIDTH = 273, HEIGHT = 384, MAX = 100000;
// Wo auf der Karte die Mitte des Motivs sitzt, als Anteil der Kartenhöhe
const MIDDLE = { pokemon: .32, magic: .33, lorcana: .3, yugioh: .45 };
// Eine Karte in Coverbreite ist fast genau so hoch wie das Cover. FIT ist das Verhältnis der beiden Höhen.
const FIT = .9936, CARD_ZOOM = 2.38;
// Wie weit sich das Motiv vergrößern lässt. Eine Karte füllt das Cover immer ganz.
const ZOOM = { card: [1.01, 5], photo: [1, 4], color: [.5, 3] };
const first = text => { const t = text.trim(); return globalThis.Intl?.Segmenter ? [...new Intl.Segmenter('de').segment(t)][0]?.segment || '' : [...t].slice(0, 2).join(''); };

// app: db, el, check, message, toast, face, title, cardsOf(binder) → Karten des Sets, best(binder) → wertvollste eigene Karte, titleOf(binder) → { name, logo }, saved(zeile), movable() und titled() → kennt die Datenbank schon Ausschnitte und den Schalter fürs Logo?
export function initCovers(app) {
  const { el, check } = app;
  let photos = new Map(), cards = new Map(), tops = new Map();   // geladene Fotos nach Nummer, Karten nach „ID Sprache“, wertvollste Karte des Sets für Binder ohne eigene Karten
  const broken = new Set();   // Logos, die es nicht gibt
  const automatic = b => !b.photo && !b.cover_card && b.emoji == null;
  const key = (id, lang) => `${id} ${lang}`;

  // Holt, was die Binder zeigen und noch nicht da ist. Ein Foto ändert sich nie, ein neues bekommt eine neue Nummer.
  async function load(binders) {
    const ids = binders.map(b => b.photo).filter(id => id && !photos.has(id)), wanted = binders.filter(b => b.cover_card && !cards.has(key(b.cover_card, b.lang)));
    if (ids.length) for (const p of check(await app.db.from('binder_photos').select('id,data').in('id', ids))) photos.set(p.id, p.data);
    if (wanted.length) for (const c of check(await app.db.from('card_texts').select('card_id,lang,name,image_url').in('card_id', wanted.map(b => b.cover_card)))) cards.set(key(c.card_id, c.lang), c);
    if (app.titled() && binders.some(b => automatic(b) && !app.best(b))) tops = new Map(check(await app.db.rpc('binder_fronts')).map(c => [c.binder_id, c]));
  }
  // place: [x, y, Vergrößerung]. Bei Karten und Fotos ist x, y die Mitte des Ausschnitts, beim Emoji seine Mitte auf dem Cover.
  const start = (kind, card_id) => kind === 'card' ? [.5, MIDDLE[gameId(card_id)], CARD_ZOOM] : [.5, .5, 1];
  function put(node, kind, [x, y, zoom]) {
    if (kind === 'card') Object.assign(node.style, { width: `${zoom * 100}%`, left: `${50 - x * zoom * 100}%`, top: `${50 - y * zoom * FIT * 100}%` });
    else Object.assign(node.style, { left: `${x * 100}%`, top: `${y * 100}%`, fontSize: `calc(var(--w)*${.46 * zoom})` });
  }
  function motif(kind, node, place) { put(node, kind, place); return el('span', 'cover-art', node); }
  // Logo des Sets, sonst sein Name. Ohne Motiv steht es in der Mitte.
  function label(b, alone) {
    const { name, logo } = app.titleOf(b), box = el('span', alone ? 'cover-title alone' : 'cover-title'), text = () => box.replaceChildren(el('b', name.length > 22 ? 'long' : '', name));
    if (!logo || broken.has(logo)) text();
    else { const i = new Image(); i.alt = ''; i.decoding = 'async'; i.onerror = () => { broken.add(logo); text(); }; i.src = `${logo}.webp`; box.append(i); }
    return box;
  }
  function draw(b) {
    const card = b.cover_card && cards.get(key(b.cover_card, b.lang)), photo = b.photo && photos.get(b.photo), auto = automatic(b), inside = [];
    let look = 'cover';
    if (photo) { const i = new Image(); i.alt = ''; i.className = 'photo'; i.src = photo; inside.push(i); }
    else if (card) inside.push(motif('card', app.face(card, 'high'), b.place || start('card', b.cover_card)));
    else if (b.emoji != null) inside.push(...(b.emoji ? [motif('color', el('span', 'emoji', b.emoji), b.place || start('color'))] : []));
    else if (auto) {
      const best = app.best(b), front = best || tops.get(b.id); look = best || !front ? 'cover album' : 'cover album pale';
      // Der Buchrücken nimmt die Farben des Motivs auf, solange keine andere gewählt ist.
      if (front) inside.push(...(b.color ? [] : [el('span', 'spine', app.face(front))]), motif('card', app.face(front, 'high'), start('card', front.card_id)));
    }
    if (b.logo || (auto && !inside.length)) inside.push(label(b, !inside.length));
    const c = el('span', look, ...inside); c.dataset.color = b.color || ''; c.setAttribute('aria-hidden', 'true'); return c;
  }

  // --- Fenster „Cover gestalten“ ---
  // source: neu gewähltes Foto. places: verschobene Motive je Art, null ist der Startwert.
  let binder = null, look = null, kind = 'card', source = null, places = {}, run = 0;
  const canvas = $('cover-canvas'), pen = canvas.getContext('2d');
  const now = () => places[kind] || start(kind, look.cover_card);
  const movable = () => kind === 'photo' ? !!source : app.movable() && !!(kind === 'card' ? look.cover_card : look.emoji);
  const row = () => ({ color: look.color || null, emoji: kind === 'color' ? look.emoji || '' : null, cover_card: kind === 'card' ? look.cover_card : null, photo: kind === 'photo' ? look.photo : null,
    ...(app.titled() && { logo: look.logo }), ...(app.movable() && { place: kind !== 'photo' && movable() ? places[kind] || null : null }) });
  // Welcher Anteil von Karte oder Foto auf dem Cover zu sehen ist, quer und hoch
  function seen(zoom) {
    if (kind === 'card') return [1 / zoom, 1 / (zoom * FIT)];
    const s = Math.min(source.naturalWidth / WIDTH, source.naturalHeight / HEIGHT) / zoom; return [WIDTH * s / source.naturalWidth, HEIGHT * s / source.naturalHeight];
  }
  function move(x, y, zoom) {
    const [least, most] = ZOOM[kind], z = Math.min(most, Math.max(least, zoom)), half = kind === 'color' ? [0, 0] : seen(z).map(n => n / 2);
    places[kind] = [x, y].map((v, n) => Math.min(Math.max(v, half[n]), 1 - half[n])).concat(z).map(v => Math.round(v * 1e4) / 1e4); place();
  }
  function paint() {
    const [x, y, zoom] = now(), [w, h] = seen(zoom), { naturalWidth: W, naturalHeight: H } = source;
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, WIDTH, HEIGHT); pen.imageSmoothingQuality = 'high'; pen.drawImage(source, (x - w / 2) * W, (y - h / 2) * H, w * W, h * H, 0, 0, WIDTH, HEIGHT);
  }
  // Zeigt das Motiv an seiner Stelle, ohne die Vorschau neu aufzubauen.
  function place() {
    if (!movable()) return;
    if (kind === 'photo') paint(); else { const node = $('cover-now').querySelector('.cover-art')?.firstChild; if (node) put(node, kind, now()); }
    [$('cover-zoom').min, $('cover-zoom').max] = ZOOM[kind]; $('cover-zoom').value = now()[2]; $('cover-reset').disabled = !places[kind];
  }
  function show() {
    for (const b of $('cover-kind').children) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    for (const b of $('cover-colors').children) b.setAttribute('aria-pressed', String(b.dataset.color === (look.color || '')));
    for (const b of $('cover-emojis').children) b.setAttribute('aria-pressed', String(b.dataset.emoji === (look.emoji || '')));
    for (const b of $('cover-cards').children) b.setAttribute('aria-pressed', String(b.dataset.card === (look.cover_card || '')));
    const auto = kind === 'card' && !look.cover_card, blue = $('cover-colors').firstChild; blue.classList.toggle('match', auto); blue.setAttribute('aria-label', auto ? 'Passend zum Motiv' : COLORS['']);
    $('cover-logo').hidden = !app.titled(); $('cover-logo').setAttribute('aria-checked', String(look.logo)); $('cover-logo').textContent = hasLogo() ? 'Set-Logo zeigen' : 'Setnamen zeigen';
    $('cover-by-card').hidden = kind !== 'card'; $('cover-by-photo').hidden = kind !== 'photo'; $('cover-by-color').hidden = kind !== 'color';
    const own = kind === 'photo' && !!source, front = draw({ ...binder, ...row() });
    if (kind === 'photo') { front.className = 'cover'; const title = look.logo ? [label(binder, !own && !photos.has(look.photo))] : []; if (own) front.replaceChildren(canvas, ...title); else if (!photos.has(look.photo)) front.replaceChildren(...title); }
    canvas.hidden = !own; $('cover-crop').hidden = !movable(); $('cover-now').replaceChildren(front); $('cover-now').classList.toggle('movable', movable()); place();
    $('cover-save').disabled = kind === 'photo' && !own && !photos.has(look.photo);
  }
  const hasLogo = () => { const { logo } = app.titleOf(binder); return !!logo && !broken.has(logo); };
  function choice(text, data, act, ...content) {
    const b = el('button', '', ...content); b.type = 'button'; b.setAttribute('aria-label', text); Object.assign(b.dataset, data); b.onclick = () => { act(); show(); }; return b;
  }
  $('cover-colors').replaceChildren(...Object.entries(COLORS).map(([color, name]) => choice(name, { color }, () => { look.color = color; })));
  $('cover-emojis').replaceChildren(choice('Kein Emoji', { emoji: '' }, () => { look.emoji = $('cover-emoji').value = ''; }, '–'), ...EMOJIS.map(e => choice(e, { emoji: e }, () => { look.emoji = $('cover-emoji').value = e; }, e)));
  $('cover-kind').onclick = e => { const b = e.target.closest('button'); if (b) { kind = b.dataset.kind; show(); } };
  $('cover-emoji').oninput = () => { look.emoji = first($('cover-emoji').value); show(); };
  $('cover-emoji').onchange = () => { $('cover-emoji').value = look.emoji || ''; };
  $('cover-zoom').oninput = () => { const [x, y] = now(); move(x, y, Number($('cover-zoom').value)); };
  $('cover-logo').onclick = () => { look.logo = !look.logo; show(); };
  $('cover-reset').onclick = () => { places[kind] = null; show(); $('cover-zoom').focus({ preventScroll: true }); };

  async function open(b) {
    const mine = ++run; binder = b; look = { color: b.color, emoji: b.emoji, cover_card: b.cover_card, photo: b.photo, logo: !!b.logo }; source = null; places = {};
    kind = b.photo ? 'photo' : b.emoji != null ? 'color' : 'card'; $('cover-emoji').value = b.emoji || ''; $('cover-error').textContent = ''; if (kind !== 'photo') places[kind] = b.place || null;
    const auto = choice('Automatisch, deine wertvollste Karte aus dem Set', { card: '' }, () => { look.cover_card = places.card = null; }, 'Auto');
    $('cover-cards').replaceChildren(auto); show(); $('cover').showModal(); $('cover').scrollTop = 0;
    try {
      const list = (await app.cardsOf(b)).filter(c => c.image_url).toSorted((a, c) => (c.price || 0) - (a.price || 0)); if (mine !== run) return;
      $('cover-cards').append(...list.map(c => choice(app.title(c), { card: c.card_id }, () => { if (look.cover_card !== c.card_id) places.card = null; look.cover_card = c.card_id; cards.set(key(c.card_id, b.lang), { card_id: c.card_id, lang: b.lang, name: c.name, image_url: c.image_url }); }, app.face(c))));
      show(); $('cover-cards').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    } catch (e) { if (mine === run) $('cover-error').textContent = app.message(e); }
  }
  $('cover').addEventListener('close', () => { run++; source = null; fingers.clear(); $('cover-cards').replaceChildren(); });

  // Über ein <img> kommen auch HEIC-Fotos und gedrehte Aufnahmen richtig an.
  $('cover-file').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const mine = run, url = URL.createObjectURL(f), i = new Image(); $('cover-error').textContent = '';
    try { i.src = url; await i.decode(); if (mine !== run) return; source = i; places.photo = null; show(); }
    catch (err) { console.warn(err); $('cover-error').textContent = 'Dieses Bild lässt sich nicht öffnen. Nimm ein anderes.'; }
    finally { URL.revokeObjectURL(url); }
  };
  // Ein Finger verschiebt, zwei vergrößern. Bei Karte und Foto bleibt dabei unter den Fingern, was dort lag.
  const area = $('cover-now'), fingers = new Map();
  const spot = () => { const p = [...fingers.values()].slice(0, 2), c = n => p.reduce((sum, q) => sum + q[n], 0) / p.length; return { x: c(0), y: c(1), wide: p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0 }; };
  area.onpointerdown = e => {
    if (!movable() || !e.target.closest('.cover')) return;
    e.preventDefault(); area.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]);
  };
  area.onpointermove = e => {
    if (!fingers.has(e.pointerId) || !movable()) return;
    const before = spot(); fingers.set(e.pointerId, [e.clientX, e.clientY]);
    const after = spot(), box = area.querySelector('.cover').getBoundingClientRect(), w = box.width * .875, h = box.height, [x, y, zoom] = now(), [least, most] = ZOOM[kind];
    const next = Math.min(most, Math.max(least, before.wide && after.wide ? zoom * after.wide / before.wide : zoom));
    // Lage der Finger auf dem Cover, gemessen von seiner Mitte
    const from = [(before.x - box.right + w / 2) / w, (before.y - box.top - h / 2) / h], to = [(after.x - box.right + w / 2) / w, (after.y - box.top - h / 2) / h];
    if (kind === 'color') { move(x + to[0] - from[0], y + to[1] - from[1], next); return; }   // Das Emoji wächst um seine eigene Mitte.
    const a = seen(zoom), b = seen(next); move(x + from[0] * a[0] - to[0] * b[0], y + from[1] * a[1] - to[1] * b[1], next);
  };
  area.onpointerup = area.onpointercancel = e => { fingers.delete(e.pointerId); };
  function shrink() { for (let q = .85; ; q -= .1) { const data = canvas.toDataURL('image/jpeg', q); if (data.length <= MAX || q < .3) return data; } }

  $('cover-form').onsubmit = async e => {
    e.preventDefault(); const b = binder, next = row(), mine = run; $('cover-save').disabled = true; $('cover-error').textContent = '';
    try {
      if (kind === 'photo' && source) {
        const id = crypto.randomUUID(), data = shrink();
        check(await app.db.from('binder_photos').insert({ id, data })); photos.set(id, data); next.photo = id;
      }
      const saved = check(await app.db.from('binders').update(next).eq('id', b.id).select('*'));
      if (!saved.length) throw new Error('Den Binder gibt es nicht mehr.');
      if (b.photo && b.photo !== next.photo) forget(b.photo);
      if (mine === run) $('cover').close();
      app.saved(saved[0]); app.toast('Cover gespeichert');
    } catch (err) { if (mine === run) { $('cover-error').textContent = app.message(err); $('cover-save').disabled = false; } }
  };
  // Aufräumen darf scheitern, dann bleibt nur ein ungenutztes Foto liegen.
  async function forget(id) { photos.delete(id); try { check(await app.db.from('binder_photos').delete().eq('id', id)); } catch (e) { console.warn(e); } }

  return { load, draw, open, forget, reset() { photos = new Map(); cards = new Map(); tops = new Map(); if ($('cover').open) $('cover').close(); }, snapshot: () => ({ photos, cards, tops }), restore: s => { if (s) ({ photos, cards, tops = new Map() } = s); } };
}
