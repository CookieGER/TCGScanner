// Cover für Set-Binder. Die Farbe gilt immer, darauf liegt eine Karte, ein eigenes Foto oder ein Emoji.
// Fotos verkleinert die App vor dem Hochladen, sehen kann sie nur, wem der Binder gehört (binder_photos).
import { gameId } from './spiele.js?v=6';

const $ = id => document.getElementById(id);
const COLORS = { '': 'Blau', schwarz: 'Schwarz', rot: 'Rot', orange: 'Orange', gruen: 'Grün', tuerkis: 'Türkis', violett: 'Violett', rosa: 'Rosa' };
const EMOJIS = ['⭐', '🔥', '💧', '⚡', '🌿', '🐉', '👻', '❤️'];
const WIDTH = 273, HEIGHT = 384, MAX = 100000;
// Wo auf der Karte die Mitte des Motivs sitzt, als Anteil der Kartenhöhe
const MIDDLE = { pokemon: .32, magic: .33, lorcana: .3, yugioh: .45 };
const first = text => { const t = text.trim(); return globalThis.Intl?.Segmenter ? [...new Intl.Segmenter('de').segment(t)][0]?.segment || '' : [...t].slice(0, 2).join(''); };

// app: db, el, check, message, toast, face, title, cardsOf(binder) → Karten des Sets, best(binder) → wertvollste eigene Karte, saved(zeile)
export function initCovers(app) {
  const { el, check } = app;
  let photos = new Map(), cards = new Map();   // geladene Fotos nach Nummer, Karten nach „ID Sprache“
  const key = (id, lang) => `${id} ${lang}`;

  // Holt, was die Binder zeigen und noch nicht da ist. Ein Foto ändert sich nie, ein neues bekommt eine neue Nummer.
  async function load(binders) {
    const ids = binders.map(b => b.photo).filter(id => id && !photos.has(id)), wanted = binders.filter(b => b.cover_card && !cards.has(key(b.cover_card, b.lang)));
    if (ids.length) for (const p of check(await app.db.from('binder_photos').select('id,data').in('id', ids))) photos.set(p.id, p.data);
    if (wanted.length) for (const c of check(await app.db.from('card_texts').select('card_id,lang,name,image_url').in('card_id', wanted.map(b => b.cover_card)))) cards.set(key(c.card_id, c.lang), c);
  }
  function motif(card) { const a = el('span', 'cover-art', app.face(card, 'high')); a.style.setProperty('--middle', MIDDLE[gameId(card.card_id)]); return a; }
  function draw(b) {
    const card = b.cover_card && cards.get(key(b.cover_card, b.lang)), photo = b.photo && photos.get(b.photo), inside = [];
    if (photo) { const i = new Image(); i.alt = ''; i.className = 'photo'; i.src = photo; inside.push(i); }
    else if (card) inside.push(motif(card));
    else if (b.emoji != null) inside.push(...(b.emoji ? [el('span', 'emoji', b.emoji)] : []));
    else { const best = app.best(b); if (best) inside.push(app.face(best)); }
    const c = el('span', 'cover', ...inside); c.dataset.color = b.color || ''; c.setAttribute('aria-hidden', 'true'); return c;
  }

  // --- Fenster „Cover gestalten“ ---
  // source: neu gewähltes Foto. x und y sind die Mitte des Ausschnitts in seinen Bildpunkten.
  let binder = null, look = null, kind = 'card', source = null, x = 0, y = 0, run = 0;
  const canvas = $('cover-canvas'), pen = canvas.getContext('2d');
  const scale = () => Math.min(source.naturalWidth / WIDTH, source.naturalHeight / HEIGHT) / Number($('cover-zoom').value);   // Bildpunkte je Punkt im Cover
  const row = () => ({ color: look.color || null, emoji: kind === 'color' ? look.emoji || '' : null, cover_card: kind === 'card' ? look.cover_card : null, photo: kind === 'photo' ? look.photo : null });

  function paint() {
    const s = scale(), w = WIDTH * s, h = HEIGHT * s, inside = (v, half, max) => Math.min(Math.max(v, half), max - half);
    x = inside(x, w / 2, source.naturalWidth); y = inside(y, h / 2, source.naturalHeight);
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, WIDTH, HEIGHT); pen.imageSmoothingQuality = 'high'; pen.drawImage(source, x - w / 2, y - h / 2, w, h, 0, 0, WIDTH, HEIGHT);
  }
  function show() {
    for (const b of $('cover-kind').children) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    for (const b of $('cover-colors').children) b.setAttribute('aria-pressed', String(b.dataset.color === (look.color || '')));
    for (const b of $('cover-emojis').children) b.setAttribute('aria-pressed', String(b.dataset.emoji === (look.emoji || '')));
    for (const b of $('cover-cards').children) b.setAttribute('aria-pressed', String(b.dataset.card === (look.cover_card || '')));
    $('cover-by-card').hidden = kind !== 'card'; $('cover-by-photo').hidden = kind !== 'photo'; $('cover-by-color').hidden = kind !== 'color';
    const own = kind === 'photo' && !!source, front = draw({ ...binder, ...row() });
    if (kind === 'photo') { if (own) { front.replaceChildren(canvas); paint(); } else if (!photos.has(look.photo)) front.replaceChildren(); }
    canvas.hidden = !own; $('cover-crop').hidden = !own; $('cover-now').replaceChildren(front);
    $('cover-save').disabled = kind === 'photo' && !own && !photos.has(look.photo);
  }
  function choice(text, data, act, ...content) {
    const b = el('button', '', ...content); b.type = 'button'; b.setAttribute('aria-label', text); Object.assign(b.dataset, data); b.onclick = () => { act(); show(); }; return b;
  }
  $('cover-colors').replaceChildren(...Object.entries(COLORS).map(([color, name]) => choice(name, { color }, () => { look.color = color; })));
  $('cover-emojis').replaceChildren(choice('Kein Emoji', { emoji: '' }, () => { look.emoji = $('cover-emoji').value = ''; }, '–'), ...EMOJIS.map(e => choice(e, { emoji: e }, () => { look.emoji = $('cover-emoji').value = e; }, e)));
  $('cover-kind').onclick = e => { const b = e.target.closest('button'); if (b) { kind = b.dataset.kind; show(); } };
  $('cover-emoji').oninput = () => { look.emoji = first($('cover-emoji').value); show(); };
  $('cover-emoji').onchange = () => { $('cover-emoji').value = look.emoji || ''; };
  $('cover-zoom').oninput = paint;

  async function open(b) {
    const mine = ++run; binder = b; look = { color: b.color, emoji: b.emoji, cover_card: b.cover_card, photo: b.photo }; source = null;
    kind = b.photo ? 'photo' : b.emoji != null ? 'color' : 'card'; $('cover-emoji').value = b.emoji || ''; $('cover-error').textContent = ''; $('cover-zoom').value = 1;
    const auto = choice('Automatisch, deine wertvollste Karte aus dem Set', { card: '' }, () => { look.cover_card = null; }, 'Auto');
    $('cover-cards').replaceChildren(auto); show(); $('cover').showModal(); $('cover').scrollTop = 0;
    try {
      const list = (await app.cardsOf(b)).filter(c => c.image_url).toSorted((a, c) => (c.price || 0) - (a.price || 0)); if (mine !== run) return;
      $('cover-cards').append(...list.map(c => choice(app.title(c), { card: c.card_id }, () => { look.cover_card = c.card_id; cards.set(key(c.card_id, b.lang), { card_id: c.card_id, lang: b.lang, name: c.name, image_url: c.image_url }); }, app.face(c))));
      show(); $('cover-cards').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    } catch (e) { if (mine === run) $('cover-error').textContent = app.message(e); }
  }
  $('cover').addEventListener('close', () => { run++; source = null; $('cover-cards').replaceChildren(); });

  // Über ein <img> kommen auch HEIC-Fotos und gedrehte Aufnahmen richtig an.
  $('cover-file').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const mine = run, url = URL.createObjectURL(f), i = new Image(); $('cover-error').textContent = '';
    try { i.src = url; await i.decode(); if (mine !== run) return; source = i; x = i.naturalWidth / 2; y = i.naturalHeight / 2; $('cover-zoom').value = 1; show(); }
    catch (err) { console.warn(err); $('cover-error').textContent = 'Dieses Bild lässt sich nicht öffnen. Nimm ein anderes.'; }
    finally { URL.revokeObjectURL(url); }
  };
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => {
    if (!source || !canvas.hasPointerCapture(e.pointerId)) return;
    const k = scale() * WIDTH / canvas.getBoundingClientRect().width; x -= e.movementX * k; y -= e.movementY * k; paint();
  };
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

  return { load, draw, open, forget, reset() { photos = new Map(); cards = new Map(); if ($('cover').open) $('cover').close(); }, snapshot: () => ({ photos, cards }), restore: s => { if (s) ({ photos, cards } = s); } };
}
