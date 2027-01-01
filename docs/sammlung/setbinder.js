// Set-Binder: Jede Karte eines Sets hat ihr festes Fach. Was fehlt, liegt blass darin.
// Gespeichert ist nur, welche Binder es gibt und welches Cover sie haben (cover.js). Den Inhalt berechnet die App aus Katalog und Sammlung.
import { artOf, gameId, GAMES } from './spiele.js?v=6';
import { flag } from './fahnen.js?v=1';
import { initWants } from './cardmarket.js?v=11';
import { initCovers } from './cover.js?v=3';

const $ = id => document.getElementById(id);
const NOT_READY = ['PGRST205', 'PGRST202', '42P01'];
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const COLUMNS = { 4: 2, 9: 3, 12: 4 };

// app: db, items(), sets(), wishes(), scope(), language(), langs, finishes (Reihenfolge), el, check, message, money, cents, cards(zahl), toast, face, title, setName, numberOf, variantName, openCard, refresh, changed
export function initSetBinders(app) {
  const { el, check, money, cards } = app;
  const wants = initWants({ get db() { return app.db; }, wishes: app.wishes, check, message: app.message, money, cents: app.cents, cards, toast: app.toast, el, refresh: app.refresh, label: c => `${app.title(c)} ${c.number}` });
  let binders = [], progress = new Map(), ready = false, openId = null, page = 0, run = 0;
  let generation = 0;   // zählt Kontowechsel, damit nichts vom vorigen Konto ankommt
  const contents = new Map(), left = new Map();   // Karten je Set und Sprache, zuletzt offene Seite je Binder
  // Spalten in der Reihenfolge, in der sie dazukamen. level sagt, wie viele davon die Datenbank schon kennt.
  const COLUMN_SETS = ['id,set_id,lang,master,pockets,created_at', ',color,emoji,cover_card,photo', ',place', ',logo', ',any_lang'];
  let level = 0;
  // Welche Sprachen ein Fach füllen. Deutsch und Englisch teilen sich im Katalog die Karten, japanische Sets sind eigene.
  const shared = lang => lang === 'ja' ? ['ja'] : ['de', 'en'], langsOf = b => b.any_lang ? shared(b.lang) : [b.lang];
  const langText = b => b.any_lang ? `, ${shared(b.lang).map(l => app.langs[l]).join(' und ')}` : '';
  const best = b => app.items().filter(i => i.set_id === b.set_id && langsOf(b).includes(i.lang) && artOf(i)).toSorted((a, c) => (c.price || 0) - (a.price || 0))[0];
  const covers = initCovers({ get db() { return app.db; }, el, check, message: app.message, toast: app.toast, face: app.face, title: app.title, movable: () => level >= 2, titled: () => level >= 3, best, titleOf, cardsOf: async b => (await content(b)).map(c => c.card),
    saved(row) { binders = binders.map(b => b.id === row.id ? row : b); $('binder-edit').close(); app.changed(); load(); } });
  const current = () => binders.find(b => b.id === openId);

  // --- Laden ---
  async function list() {
    for (let n = COLUMN_SETS.length - 1; ; n--) {
      const result = await app.db.from('binders').select(COLUMN_SETS.slice(0, n + 1).join('')).order('created_at').order('id');
      if (n && result.error?.code === '42703') continue;
      const rows = check(result); level = n; return rows;
    }
  }
  async function load() {
    const mine = ++run;
    try {
      const [rows, counts] = await Promise.all([list(), app.db.rpc('binder_progress').then(check)]);
      if (mine !== run) return;
      await covers.load(rows).catch(e => console.warn(e)); if (mine !== run) return;
      const was = JSON.stringify([ready, binders, [...progress.values()]]);
      ready = true; binders = rows; progress = new Map(counts.map(c => [c.binder_id, c])); if (JSON.stringify([ready, binders, [...progress.values()]]) !== was) app.changed();
    } catch (e) { if (mine === run && NOT_READY.includes(e?.code)) { ready = false; app.changed(); } }   // Ohne Netz bleibt der letzte Stand.
  }
  function reset() { run++; generation++; arriving.clear(); binders = []; progress = new Map(); ready = false; openId = null; covers.reset(); contents.clear(); left.clear(); $('binders').replaceChildren(); }

  // Alle Karten des Sets in Reihenfolge, jede mit ihren gewöhnlichen Ausführungen.
  const keyOf = b => `${b.set_id} ${b.lang}`;
  function arrange({ cards: list, variants }) {
    const of = new Map(); for (const v of variants) if (v.in_master) of.set(v.card_id, [...(of.get(v.card_id) || []), v]);
    for (const l of of.values()) l.sort((a, c) => app.finishes.indexOf(a.finish) - app.finishes.indexOf(c.finish) || collator.compare(app.variantName(a), app.variantName(c)));
    return list.map(card => ({ card, variants: of.get(card.card_id) || [] }));
  }
  // Was auf dem Gerät liegt, steht sofort da. Ist es älter als eine Stunde, kommt die neue Fassung nebenher.
  const arriving = new Map();
  function content(b) {
    const key = keyOf(b), known = contents.get(key), mine = generation;
    if (known && !app.stale(known)) return Promise.resolve(known.list);
    if (!arriving.has(key)) {
      const put = set => { if (mine === generation) { contents.set(key, { time: set.time, list: arrange(set) }); if (current() && keyOf(current()) === key) drawBinder(); } };
      const work = (async () => {
        const kept = known ? null : await app.keptSet(b.set_id, b.lang).catch(() => null);
        if (kept?.variants) { put(kept); if (!app.stale(kept)) return; }
        try { put(await app.freshSet(b.set_id, b.lang, true)); } catch (e) { if (!contents.has(key)) throw e; }   // Ohne Netz bleibt der letzte Stand.
      })().finally(() => { if (arriving.get(key) === work) arriving.delete(key); });
      arriving.set(key, work);
    }
    return known ? Promise.resolve(known.list) : arriving.get(key).then(() => contents.get(key)?.list || []);
  }
  // Fächer eines Binders. tag nennt die Ausführung, wenn eine Karte mehrere Fächer hat.
  function pocketsOf(b, list) {
    const langs = langsOf(b), have = new Map();
    for (const i of app.items()) if (langs.includes(i.lang)) { const key = b.master ? `${i.card_id} ${i.variant_key}` : i.card_id; have.set(key, [...(have.get(key) || []), i]); }
    // Im Fach liegt die Karte in der Sprache des Binders. Gibt es sie nur in der anderen, liegt diese darin.
    const filled = (p, key) => {
      const own = have.get(key) || [], copy = !own.length || own.some(i => i.lang === b.lang) ? null : own.find(i => i.image_url) || own[0];
      return { ...p, langs, lang: copy?.lang || b.lang, ...(copy && { name: copy.name, image_url: copy.image_url || p.image_url }), owned: own.length > 0, copies: own.reduce((n, i) => n + i.quantity, 0) };
    };
    return list.flatMap(({ card, variants }) => b.master
      ? variants.map(v => filled({ ...card, ...v, tag: variants.length > 1 && v.finish !== 'normal' ? app.variantName(v) : '' }, `${card.card_id} ${v.variant_key}`))
      : [filled({ ...card, variant_key: null, tag: '' }, card.card_id)]);
  }

  // --- Übersicht unter „Ordner“ ---
  const setOf = b => app.sets().find(s => s.id === b.set_id);
  // Name und Logo des Sets in der Sprache des Binders
  function titleOf(b) { const s = setOf(b), t = s?.set_texts?.find(t => t.lang === b.lang); return { name: t?.name || s?.name || b.set_id, logo: t?.logo_url || '' }; }
  function nameOf(b) {
    const s = setOf(b), t = s?.set_texts?.find(t => t.lang === b.lang) || s;
    return `${s ? app.setName({ ...s, set_id: s.id, set_name: t.name, lang: b.lang }) : b.set_id}${b.lang === 'de' ? '' : ` (${app.langs[b.lang]})`}`;
  }
  function draw() {
    $('binders').hidden = $('binders-head').hidden = app.scope() !== 'folders' || !ready;
    if (!$('binders').hidden) {
      const tiles = binders.filter(b => !app.view() || gameId(b.set_id) === app.view()).map(b => {
        const p = progress.get(b.id), front = covers.draw(b), bar = el('progress'); bar.max = p?.total || 1; bar.value = p?.owned || 0; bar.setAttribute('aria-label', 'Gesammelt');
        const tile = el('button', 'folder', front, el('span', 'name', nameOf(b)), el('span', 'sub', (b.master ? 'Master-Set' : 'Jede Karte') + langText(b)), el('span', 'sub', p ? `${p.owned} von ${p.total}` : ''), bar);
        tile.type = 'button'; tile.onclick = () => show(b.id);
        // Die Karten sind schon unterwegs, bevor der Klick oder Tipp fertig ist.
        const ahead = () => { content(b).catch(() => {}); }; let rest; tile.onpointerdown = ahead;
        tile.onpointerenter = e => { if (e.pointerType === 'mouse') rest = setTimeout(ahead, 100); }; tile.onpointerleave = () => clearTimeout(rest);
        return tile;
      });
      if (!tiles.length) { const add = el('button', 'folder add', '+ Neuer Set-Binder'); add.type = 'button'; add.onclick = () => create(); tiles.push(add); }
      $('binders-head').lastElementChild.hidden = tiles[0].matches('.add'); $('binders').replaceChildren(...tiles);
    }
    if ($('binder-open').open) drawBinder();
  }

  $('binders-head').lastElementChild.onclick = () => create();

  // --- Anlegen und ändern ---
  let editing = null;
  const press = (id, key, value) => { for (const b of $(id).children) b.setAttribute('aria-pressed', String(b.dataset[key] === String(value))); };
  const pressed = (id, key) => [...$(id).children].find(b => b.getAttribute('aria-pressed') === 'true').dataset[key];
  for (const id of ['binder-kind', 'binder-langs', 'binder-pockets']) $(id).onclick = e => { const b = e.target.closest('button'); if (b) { for (const o of $(id).children) o.setAttribute('aria-pressed', String(o === b)); $('binder-error').textContent = ''; } };
  // Die Wahl gibt es nur, wo beide Sprachen dieselben Karten haben.
  function drawLangs(lang, any) {
    $('binder-langs-row').hidden = level < 4 || shared(lang).length < 2; const [one, both] = $('binder-langs').children;
    one.textContent = `Nur ${app.langs[lang]}`; both.textContent = `Auch ${app.langs[shared(lang).find(l => l !== lang)] || ''}`; press('binder-langs', 'any', any);
  }
  function fillSets(lang, chosen) {
    const game = $('binder-game').value, of = app.sets().filter(s => gameId(s.id) === game).flatMap(s => s.set_texts.filter(t => t.lang === lang).map(t => ({ id: s.id, series: t.series_name || 'Weitere', name: app.setName({ ...s, set_id: s.id, set_name: t.name, lang }) })));
    const begun = new Set(app.items().filter(i => i.lang === lang).map(i => i.set_id)), groups = new Map([['Angefangen', of.filter(s => begun.has(s.id))]]);
    for (const s of of) groups.set(s.series, [...(groups.get(s.series) || []), s]);
    $('binder-set').replaceChildren(...[...groups].filter(([, l]) => l.length).map(([label, l]) => { const g = el('optgroup', '', ...l.map(s => new Option(s.name, s.id))); g.label = label; return g; }));
    if (of.some(s => s.id === chosen)) $('binder-set').value = chosen;
  }
  function fillLangs(chosen) {
    const langs = GAMES[$('binder-game').value].langs; $('binder-lang').replaceChildren(...langs.map(l => new Option(app.langs[l], l))); $('binder-lang').value = langs.includes(chosen) ? chosen : langs[0];
  }
  $('binder-game').onchange = () => { fillLangs($('binder-lang').value); fillSets($('binder-lang').value); drawLangs($('binder-lang').value, pressed('binder-langs', 'any')); };
  function create(set_id, lang = app.language(), master = true) {
    editing = null; $('binder-edit-title').textContent = 'Neuer Set-Binder'; $('binder-save').textContent = 'Binder anlegen'; $('binder-remove').hidden = true; $('binder-error').textContent = '';
    $('binder-look').hidden = true; $('binder-which').hidden = $('binder-set').disabled = false; const game = set_id ? gameId(set_id) : app.view() || app.game(), some = [...new Set([...app.myGames(), game])];
    $('binder-game').replaceChildren(...some.map(g => new Option(GAMES[g].name, g))); $('binder-game').value = game; $('binder-game-row').hidden = some.length < 2; fillLangs(lang); fillSets($('binder-lang').value, set_id); press('binder-kind', 'master', master); drawLangs($('binder-lang').value, false); press('binder-pockets', 'pockets', 9); $('binder-edit').showModal();
  }
  $('binder-lang').onchange = () => { fillSets($('binder-lang').value, $('binder-set').value); drawLangs($('binder-lang').value, pressed('binder-langs', 'any')); };
  $('binder-change').onclick = () => {
    $('binder-set').disabled = true;   // Ein leeres Pflichtfeld würde das Speichern sonst unbemerkt verhindern.
    editing = current(); $('binder-edit-title').textContent = 'Binder bearbeiten'; $('binder-save').textContent = 'Speichern'; $('binder-which').hidden = true; $('binder-error').textContent = '';
    $('binder-look').hidden = !level; $('binder-cover').replaceChildren(covers.draw(editing), el('span', '', 'Cover gestalten'));
    $('binder-remove').hidden = false; $('binder-remove').textContent = 'Binder löschen'; $('binder-remove').dataset.armed = '';
    press('binder-kind', 'master', editing.master); drawLangs(editing.lang, !!editing.any_lang); press('binder-pockets', 'pockets', editing.pockets); $('binder-edit').showModal();
  };
  $('binder-cover').onclick = () => covers.open(editing);
  $('binder-form').onsubmit = async e => {
    e.preventDefault(); $('binder-save').disabled = true; $('binder-error').textContent = '';
    const row = { master: pressed('binder-kind', 'master') === 'true', pockets: Number(pressed('binder-pockets', 'pockets')), ...(level >= 4 && { any_lang: !$('binder-langs-row').hidden && pressed('binder-langs', 'any') === 'true' }) };
    const id = editing?.id;
    try {
      const table = app.db.from('binders');
      const saved = check(id ? await table.update(row).eq('id', id).select('*') : await table.insert({ ...row, set_id: $('binder-set').value, lang: $('binder-lang').value }).select('*'));
      if (!saved.length) throw new Error('Den Binder gibt es nicht mehr.');
      binders = id ? binders.map(b => b.id === id ? saved[0] : b) : [...binders, saved[0]];
      if (id) { left.delete(id); page = 0; }
      $('binder-edit').close(); if (!id) app.reveal(gameId(saved[0].set_id)); show(saved[0].id); load();
    } catch (err) { $('binder-error').textContent = err?.code === '23505' ? 'Diesen Binder gibt es schon.' : app.message(err); }
    $('binder-save').disabled = false;
  };
  $('binder-remove').onclick = async () => {
    const b = $('binder-remove');
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Wirklich löschen? Die Karten bleiben in der Sammlung.'; return; }
    b.disabled = true;
    try { check(await app.db.from('binders').delete().eq('id', editing.id)); if (editing.photo) covers.forget(editing.photo); binders = binders.filter(x => x !== editing); $('binder-edit').close(); $('binder-open').close(); app.toast('Binder gelöscht'); app.changed(); load(); }
    catch (err) { $('binder-error').textContent = app.message(err); }
    b.disabled = false;
  };

  // --- Aufgeschlagener Binder ---
  // Auf dem iPhone liegt eine Seite da, am Computer eine Doppelseite. Dort steht links vorn die Innenseite des Einbands.
  const wide = matchMedia('(min-width:900px)'), scroller = $('binder-pages');
  let shown = [], loaded = false, trouble = '', slow = 0;   // Fächer des offenen Binders. Bis sie da sind, stehen leere Hüllen am selben Platz.
  const total = () => loaded ? shown.length : progress.get(openId)?.total || 0;
  const count = () => loaded ? Math.ceil(shown.length / (current()?.pockets || 9)) : Math.max(1, Math.ceil(total() / (current()?.pockets || 9)));
  const visible = () => (!wide.matches ? [page] : page % 2 ? [page, page + 1] : [page - 1, page]).filter(n => n >= 0 && n < count());
  const onPage = n => shown.slice(n * current().pockets, (n + 1) * current().pockets);

  function show(id) {
    openId = id; page = left.get(id) || 0; shown = []; loaded = false; trouble = drawn = frame = ''; clearTimeout(slow);
    const closed = !$('binder-open').open; if (closed) $('binder-open').showModal();
    const b = current(); drawBinder(); if (b && closed) lift(b);
    const mine = () => openId === id && !loaded;
    if (!loaded) slow = setTimeout(() => { if (mine() && !trouble) { trouble = 'Die Karten brauchen gerade länger als sonst …'; drawBinder(); } }, 6000);
    if (b) content(b).catch(e => { if (mine()) { trouble = NOT_READY.includes(e?.code) ? 'Set-Binder gibt es, sobald die Datenbank aktualisiert ist.' : app.message(e); drawBinder(); } });
  }
  // Beim Öffnen klappt das Cover zur Seite. Geladen wird währenddessen, und bedienen lässt sich der Binder sofort.
  function lift(b) {
    $('binder-lid').replaceChildren(); if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const at = leaves()[wide.matches ? (page + 1) - (page + 1) % 2 + 1 : page + 1]?.querySelector('.sheet') || leaves()[page + 1]?.querySelector('.sheet'); if (!at) return;
    const sheet = at.getBoundingClientRect(), stage = $('binder-lid').getBoundingClientRect(), w = Math.max(sheet.width, sheet.height / 1.23), lid = covers.draw(b);
    lid.style.setProperty('--w', `${w}px`); Object.assign(lid.style, { left: `${sheet.left - stage.left - (wide.matches ? 0 : (w - sheet.width) / 2)}px`, top: `${sheet.top - stage.top + (sheet.height - w * 1.23) / 2}px` });
    $('binder-lid').append(lid);
    const turn = (deg, scale = 1) => `perspective(1600px) rotateY(${deg}deg) scale(${scale})`;
    const move = lid.animate([{ transform: turn(0) }, { transform: turn(-90) }], { duration: 260, delay: 140, easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'both' });
    move.onfinish = move.oncancel = () => lid.remove();
    // Am Computer legt sich danach links die Innenseite oder die vorige Seite ab.
    if (wide.matches) leaves()[(page + 1) - (page + 1) % 2]?.querySelector('.sheet')?.animate([{ transform: turn(90), transformOrigin: '100% 50%' }, { transform: turn(0), transformOrigin: '100% 50%' }], { duration: 200, delay: 400, easing: 'cubic-bezier(.1,.5,.4,1)', fill: 'backwards' });
  }
  let drawn = '', frame = '';
  function drawBinder() {
    const b = current(); if (!b) { $('binder-open').close(); return; }
    $('binder-title').textContent = nameOf(b); scroller.dataset.color = b.color || '';
    const known = contents.get(keyOf(b)), p = progress.get(b.id), fresh = !loaded;
    if (known) { shown = pocketsOf(b, known.list); loaded = true; trouble = ''; clearTimeout(slow); }
    page = Math.min(page, Math.max(0, count() - 1));
    const missing = shown.filter(p => !p.owned), wished = c => app.wishes().some(w => w.card_id === c.card_id && c.langs.includes(w.lang) && (!w.variant_key || !c.variant_key || w.variant_key === c.variant_key));
    const owned = loaded ? shown.length - missing.length : p?.owned || 0;
    $('binder-note').textContent = !loaded ? trouble || (p ? `${owned} von ${p.total}` : 'Karten werden geladen') : !shown.length ? 'Zu diesem Set gibt es in dieser Sprache noch keine Karten.' : missing.length ? `${owned} von ${shown.length}, Fehlendes etwa ${money(missing.reduce((n, p) => n + (p.price || 0), 0))}` : `Vollständig, alle ${shown.length} Fächer sind gefüllt`;
    scroller.setAttribute('aria-busy', String(!loaded && !trouble)); scroller.classList.toggle('waiting', !loaded);
    // Das Gerüst bleibt stehen, wenn die Karten kommen. So springt nichts.
    const outline = JSON.stringify([b.id, b.pockets, count()]), empty = n => Array.from({ length: n }, () => el('span', 'sleeve'));
    if (outline !== frame) {
      frame = outline; drawn = '';
      const cover = el('div', 'leaf inside', el('div', 'sheet', ...empty(b.pockets), el('div', 'inside-text'))); cover.setAttribute('aria-hidden', 'true');
      scroller.style.setProperty('--columns', COLUMNS[b.pockets]); scroller.style.setProperty('--rows', b.pockets / COLUMNS[b.pockets]);
      scroller.replaceChildren(cover, ...Array.from({ length: count() }, (_, n) => { const leaf = el('section', 'leaf', el('div', 'sheet', ...empty(b.pockets))); leaf.setAttribute('aria-label', `Seite ${n + 1}`); return leaf; }), ...(count() % 2 ? [] : [el('div', 'leaf inside')]));
      go(page, false);
    }
    leaves()[0].querySelector('.inside-text').replaceChildren(el('b', '', nameOf(b)), el('span', '', (b.master ? 'Master-Set' : 'Jede Karte einmal') + langText(b)), el('span', 'figure', `${Math.floor(owned / (total() || 1) * 100)} %`));
    const now = loaded && JSON.stringify([b.id, b.pockets, b.master, shown.map(p => [p.card_id, p.variant_key, p.owned, p.price, !p.owned && wished(p), p.copies, p.lang, p.image_url])]);
    if (loaded && now !== drawn) {
      drawn = now;
      for (let n = 0; n < count(); n++) { const filled = onPage(n).map(p => pocket(p, wished(p), fresh)); leaves()[n + 1].firstChild.replaceChildren(...filled, ...empty(b.pockets - filled.length)); }
    }
    drawNav();
  }
  // fresh: Der Binder wird gerade aufgeschlagen, Bilder blenden dann ein.
  function pocket(p, wished, fresh) {
    const b = el('button', p.owned ? 'sleeve' : 'sleeve gap', app.face(p)), image = fresh && b.querySelector('img');
    if (image && !image.complete) { image.classList.add('coming'); image.addEventListener('load', () => image.classList.remove('coming'), { once: true }); }
    if (!p.owned) b.append(el('span', 'gap-label', el('b', '', app.numberOf(p)), ...(p.tag ? [el('span', '', p.tag)] : []), el('span', '', p.price == null ? 'kein Preis' : money(p.price))));
    else if (p.tag) b.append(el('span', 'tag', p.tag));
    if (p.copies > 1) { const s = el('span', 'count', String(p.copies)); s.setAttribute('aria-hidden', 'true'); b.append(s); }
    if (p.owned && p.lang !== current().lang) { const s = el('span', 'foreign'); s.innerHTML = flag(p.lang); b.append(s); }
    if (wished && !p.owned) { const s = el('span', 'star', '★'); s.setAttribute('aria-hidden', 'true'); b.append(s); }
    b.type = 'button'; b.setAttribute('aria-label', `${app.title(p)} ${app.numberOf(p)}${p.tag ? `, ${p.tag}` : ''}, ${p.owned ? `${p.copies > 1 ? `${p.copies} Stück` : 'vorhanden'}${p.lang === current().lang ? '' : `, ${app.langs[p.lang]}`}` : `fehlt${wished ? ', auf der Wunschliste' : ''}, ${money(p.price)}`}`);
    b.onclick = () => app.openCard({ ...p, variant_key: p.variant_key || undefined }); return b;
  }

  // --- Blättern ---
  const leaves = () => scroller.children;
  function go(n, smooth = true) {
    page = Math.max(0, Math.min(count() - 1, n)); left.set(openId, page);
    const leaf = leaves()[wide.matches ? (page + 1) - (page + 1) % 2 : page + 1];
    if (leaf) scroller.scrollTo({ left: leaf.offsetLeft, behavior: smooth && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'instant' });
    drawNav();
  }
  const step = by => { const v = visible(); go(by > 0 ? v.at(-1) + 1 : v[0] - 1); };
  function nextGap() {
    const n = count(); if (!n) return -1; const from = visible().at(-1);
    for (let i = 1; i <= n; i++) { const at = (from + i) % n; if (onPage(at).some(p => !p.owned)) return visible().includes(at) ? -1 : at; }
    return -1;
  }
  function drawNav() {
    const v = total() ? visible() : [];
    $('binder-at').textContent = !v.length ? '' : `Seite ${v.map(n => n + 1).join(' und ')} von ${count()}`;
    $('binder-prev').disabled = !v.length || v[0] === 0; $('binder-next').disabled = !v.length || v.at(-1) === count() - 1;
    $('binder-gap').disabled = nextGap() < 0; $('binder-wants').disabled = !shown.some(p => !p.owned);
  }
  let settle;
  scroller.onscroll = () => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (!total() || !scroller.clientWidth) return;
      const at = Math.round(scroller.scrollLeft / leaves()[1].offsetWidth), next = Math.min(count() - 1, wide.matches ? Math.max(0, at - 1) : at);
      if (!visible().includes(next)) { page = next; left.set(openId, page); } drawNav();
    }, 90);
  };
  wide.addEventListener('change', () => { if ($('binder-open').open && total()) go(page, false); });
  addEventListener('resize', () => { if ($('binder-open').open && total()) go(page, false); });
  $('binder-prev').onclick = () => step(-1); $('binder-next').onclick = () => step(1);
  $('binder-gap').onclick = () => { const n = nextGap(); if (n >= 0) go(n); };
  $('binder-open').addEventListener('keydown', e => { if (e.target.closest('dialog') !== $('binder-open') || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); const b = $(e.key === 'ArrowLeft' ? 'binder-prev' : 'binder-next'); if (!b.disabled) b.click(); });

  $('binder-wants').onclick = () => {
    const gaps = list => list.filter(p => !p.owned), v = visible();
    wants.open('Cardmarket', [{ label: v.length > 1 ? 'Diese Doppelseite' : 'Diese Seite', cards: gaps(v.flatMap(onPage)) }, { label: 'Ganzes Set', cards: gaps(shown) }], true, 1);
  };

  return {
    load, reset, draw,
    snapshot: () => ({ ready, binders, progress, covers: covers.snapshot() }), restore: s => { if (s) { ({ ready, binders, progress } = s); covers.restore(s.covers); } },
    get ready() { return ready; },
    // Aus der Set-Ansicht: vorhandenen Binder aufschlagen oder einen anlegen.
    openFor(set_id, lang, master) { const b = binders.find(b => b.set_id === set_id && b.lang === lang && b.master === master); b ? show(b.id) : create(set_id, lang, master); },
    exportWishes(list) {
      // Eine Wants-Liste gilt bei Cardmarket für ein Spiel.
      const by = Object.keys(GAMES).map(g => ({ label: GAMES[g].name, cards: list.filter(w => gameId(w.card_id) === g) })).filter(c => c.cards.length);
      wants.open('Cardmarket', by.length ? by : [{ label: '', cards: [] }], false);
    },
  };
}
