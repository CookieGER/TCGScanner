// Das eigene Profil: Name und Bild. Beides sehen nur bestätigte Freunde (friend_list in der Datenbank).
import { pictureUrl } from './spiele.js?v=6';
import { isPrivate, picture, showLater } from './bilder.js?v=4';

const $ = id => document.getElementById(id);
const SIZE = 192, MOTIFS = 5, NOT_READY = ['PGRST204', '42703'];
// Wo auf einer Karte das Motiv sitzt: Mitte und Breite des Ausschnitts, als Anteil der Karte
const KEPT = 'meine-spiele';   // Die Auswahl der Spiele gilt sofort und auch ohne Datenbank.
const ART = { x: .5, y: .32, side: .62 };

// Bild oder Anfangsbuchstabe als Kreis
export function portrait(person, cls = '') {
  const e = document.createElement('span'); e.className = `portrait ${cls}`; e.setAttribute('aria-hidden', 'true');
  if (person.avatar) { const i = new Image(); i.alt = ''; i.src = person.avatar; e.append(i); }
  else e.textContent = [...(person.name || person.email || '?').trim()][0]?.toUpperCase() || '?';
  return e;
}

// app: db, userId(), email(), items(), check, message, toast, title(karte), changed(), gamesChanged()
export function initProfile(app) {
  let me = { name: '', avatar: null }, edits = 0, loaded = false, games = null; try { games = JSON.parse(localStorage.getItem(KEPT)); } catch { /* privater Modus */ }
  const self = () => ({ ...me, email: app.email() });

  function draw() {
    $('tab-portrait').replaceChildren(portrait(self())); $('profile-portrait').replaceChildren(portrait(self()));
    $('profile-name').textContent = me.name || 'Dein Name'; $('who').textContent = app.email();
  }
  function set(row) { me = { name: row?.name || '', avatar: row?.avatar || null }; if (row?.games?.length) keepGames(row.games); draw(); }
  function keepGames(list) { games = list; try { list ? localStorage.setItem(KEPT, JSON.stringify(list)) : localStorage.removeItem(KEPT); } catch { /* privater Modus */ } }
  // Eine Zeile im Profil gibt es erst mit einem Namen. Bis dahin merkt sich nur das Gerät die Spiele.
  const pushGames = async () => { const { error } = await app.db.from('profiles').update({ games }).eq('user_id', app.userId()); if (error) console.warn(error); };
  function saveGames(list) { edits++; keepGames(list); app.gamesChanged(); return pushGames(); }
  async function save(change) {
    const next = { ...me, ...change };
    app.check(await app.db.from('profiles').upsert({ user_id: app.userId(), name: next.name, ...('avatar' in change && { avatar: next.avatar }) }));
    edits++; me = next; draw(); app.changed(); if (games) pushGames();
  }

  // --- Fenster „Name und Bild“ ---
  // source: geladenes Bild. x, y und side beschreiben den quadratischen Ausschnitt in seinen Bildpunkten.
  let source = null, x = 0, y = 0, avatar = null, touched = false, run = 0;
  const canvas = $('portrait-canvas'), pen = canvas.getContext('2d');
  const side = () => Math.min(source.naturalWidth, source.naturalHeight) / Number($('portrait-zoom').value);
  function paint() {
    $('portrait-crop').hidden = canvas.hidden = !source; $('portrait-now').hidden = !!source;
    if (!source) { $('portrait-now').replaceChildren(portrait({ ...self(), name: $('portrait-name').value || me.name, avatar })); return; }
    const s = side(), inside = (v, max) => Math.min(Math.max(v, s / 2), max - s / 2);
    x = inside(x, source.naturalWidth); y = inside(y, source.naturalHeight);
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, SIZE, SIZE); pen.imageSmoothingQuality = 'high';
    pen.drawImage(source, x - s / 2, y - s / 2, s, s, 0, 0, SIZE, SIZE);
  }
  // Über ein <img> kommen auch HEIC-Fotos und gedrehte Aufnahmen richtig an.
  async function use(blob, art) {
    const mine = ++run, url = URL.createObjectURL(blob), i = new Image();
    try {
      i.src = url; await i.decode(); if (mine !== run) return;
      source = i; touched = true; const w = i.naturalWidth, h = i.naturalHeight;
      $('portrait-zoom').value = art ? 1 / ART.side : 1; x = w * .5; y = art ? h * ART.y : h / 2; paint();
    } finally { URL.revokeObjectURL(url); }
  }
  function press(chosen) { for (const b of $('portrait-motifs').children) b.setAttribute('aria-pressed', String(b === chosen)); }
  function motifs() {
    const seen = new Set(), list = app.items().filter(i => i.image_url && !seen.has(i.image_url) && seen.add(i.image_url)).sort((a, b) => (b.price || 0) - (a.price || 0)).slice(0, MOTIFS);
    $('portrait-motifs').replaceChildren(...list.map(c => {
      const b = document.createElement('button'), i = new Image(), gone = () => { b.remove(); $('portrait-from-cards').hidden = !$('portrait-motifs').firstChild; };
      b.type = 'button'; b.setAttribute('aria-label', app.title(c)); b.setAttribute('aria-pressed', 'false'); i.alt = ''; i.onerror = gone; b.append(i);
      if (isPrivate(c.image_url)) showLater(i, c.image_url, gone); else i.src = pictureUrl(c.image_url);
      b.onclick = async () => {
        $('portrait-error').textContent = ''; press(b);
        try {
          const blob = isPrivate(c.image_url) ? await picture(c.image_url) : await fetch(pictureUrl(c.image_url, 'high'), { credentials: 'omit' }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); });
          if (b.getAttribute('aria-pressed') === 'true') await use(blob, true);
        } catch (e) { console.warn(e); press(null); $('portrait-error').textContent = 'Dieses Motiv lässt sich gerade nicht laden.'; }
      };
      return b;
    }));
    $('portrait-from-cards').hidden = !list.length;
  }
  function open() {
    run++; source = null; avatar = me.avatar; touched = false; $('portrait-error').textContent = ''; $('portrait-name').value = me.name; $('portrait-save').disabled = false;
    motifs(); paint(); $('portrait').showModal(); $('portrait').scrollTop = 0;
  }
  $('profile-edit').onclick = open;
  $('portrait').addEventListener('close', () => { run++; source = null; });
  $('portrait-file').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    $('portrait-error').textContent = ''; press(null);
    try { await use(f, false); } catch (err) { console.warn(err); $('portrait-error').textContent = 'Dieses Bild lässt sich nicht öffnen. Nimm ein anderes.'; }
  };
  $('portrait-clear').onclick = () => { run++; source = null; avatar = null; touched = true; press(null); paint(); };
  $('portrait-zoom').oninput = paint;
  $('portrait-name').oninput = () => { if (!source && !avatar) paint(); };
  // Ausschnitt mit dem Finger verschieben
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => {
    if (!source || !canvas.hasPointerCapture(e.pointerId)) return;
    const k = side() / canvas.getBoundingClientRect().width; x -= e.movementX * k; y -= e.movementY * k; paint();
  };
  $('portrait-form').onsubmit = async e => {
    e.preventDefault(); const name = $('portrait-name').value.trim(), mine = run;
    if (!name) { $('portrait-error').textContent = 'Trage deinen Namen ein, damit Freunde dich erkennen.'; $('portrait-name').focus(); return; }
    $('portrait-save').disabled = true; $('portrait-error').textContent = '';
    try {
      await save({ name, ...(touched && { avatar: source ? canvas.toDataURL('image/jpeg', .86) : null }) });
      if (mine === run) $('portrait').close(); app.toast('Gespeichert');
    } catch (err) { $('portrait-error').textContent = NOT_READY.includes(err?.code) ? 'Profilbilder gibt es, sobald die Datenbank aktualisiert ist.' : app.message(err); }
    $('portrait-save').disabled = false;
  };

  return {
    save, saveGames, self, get games() { return games; }, get loaded() { return loaded; }, get name() { return me.name; }, open,
    reset() { edits++; if ($('portrait').open) $('portrait').close(); loaded = false; set(null); },
    forget: () => keepGames(null),
    // Ein Abruf, der vor dem letzten Speichern begann, darf es nicht überschreiben.
    begin() { const before = edits; return row => { loaded = true; if (before !== edits) return; set(row); app.gamesChanged(); }; },
    snapshot: () => ({ ...me, games }), restore: set,
  };
}
