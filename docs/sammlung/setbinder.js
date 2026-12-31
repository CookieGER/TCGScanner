// Set-Binder: Jede Karte eines Sets hat ihr festes Fach. Was fehlt, liegt blass darin.
// Gespeichert ist nur, welche Binder es gibt und welches Cover sie haben (cover.js). Den Inhalt berechnet die App aus Katalog und Sammlung.
import { artOf, gameId, GAMES } from './spiele.js?v=6';
import { initWants } from './cardmarket.js?v=10';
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
  const contents = new Map(), left = new Map();   // Karten je Set und Sprache, zuletzt offene Seite je Binder
  // Spalten in der Reihenfolge, in der sie dazukamen. level sagt, wie viele davon die Datenbank schon kennt.
  const COLUMN_SETS = ['id,set_id,lang,master,pockets,created_at', ',color,emoji,cover_card,photo', ',place', ',logo'];
  let level = 0;
  const best = b => app.items().filter(i => i.set_id === b.set_id && i.lang === b.lang && artOf(i)).toSorted((a, c) => (c.price || 0) - (a.price || 0))[0];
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
  function reset() { run++; binders = []; progress = new Map(); ready = false; openId = null; covers.reset(); contents.clear(); left.clear(); $('binders').replaceChildren(); }

  async function all(query) {
    const rows = [];
    for (;;) { const part = check(await query(rows.length)); rows.push(...part); if (part.length < 200) return rows; }
  }
  // Alle Karten des Sets in Reihenfolge, jede mit ihren gewöhnlichen Ausführungen.
  function content(b) {
    const key = `${b.set_id} ${b.lang}`;
    if (!contents.has(key)) {
      const found = Promise.all([
        all(from => app.db.rpc('search_cards', { p_query: '', p_lang: b.lang, p_set_id: b.set_id, p_limit: 200, p_offset: from })),
        all(from => app.db.rpc('set_variants', { p_set_id: b.set_id }).eq('in_master', true).order('card_id').order('variant_key').range(from, from + 199)),
      ]).then(([list, variants]) => {
        const of = new Map(); for (const v of variants) of.set(v.card_id, [...(of.get(v.card_id) || []), v]);
        for (const l of of.values()) l.sort((a, c) => app.finishes.indexOf(a.finish) - app.finishes.indexOf(c.finish) || collator.compare(app.variantName(a), app.variantName(c)));
        return list.map(card => ({ card, variants: of.get(card.card_id) || [] }));
      });
      contents.set(key, found); found.catch(() => contents.delete(key));
    }
    return contents.get(key);
  }
  // Fächer eines Binders. tag nennt die Ausführung, wenn eine Karte mehrere Fächer hat.
  function pocketsOf(b, list) {
    const have = new Set(app.items().filter(i => i.lang === b.lang).map(i => b.master ? `${i.card_id} ${i.variant_key}` : i.card_id));
    return list.flatMap(({ card, variants }) => b.master
      ? variants.map(v => ({ ...card, ...v, lang: b.lang, tag: variants.length > 1 && v.finish !== 'normal' ? app.variantName(v) : '', owned: have.has(`${card.card_id} ${v.variant_key}`) }))
      : [{ ...card, lang: b.lang, variant_key: null, tag: '', owned: have.has(card.card_id) }]);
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
        const tile = el('button', 'folder', front, el('span', 'name', nameOf(b)), el('span', 'sub', b.master ? 'Master-Set' : 'Jede Karte'), el('span', 'sub', p ? `${p.owned} von ${p.total}` : ''), bar);
        tile.type = 'button'; tile.onclick = () => show(b.id); return tile;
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
  for (const id of ['binder-kind', 'binder-pockets']) $(id).onclick = e => { const b = e.target.closest('button'); if (b) { for (const o of $(id).children) o.setAttribute('aria-pressed', String(o === b)); $('binder-error').textContent = ''; } };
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
  $('binder-game').onchange = () => { fillLangs($('binder-lang').value); fillSets($('binder-lang').value); };
  function create(set_id, lang = app.language(), master = true) {
    editing = null; $('binder-edit-title').textContent = 'Neuer Set-Binder'; $('binder-save').textContent = 'Binder anlegen'; $('binder-remove').hidden = true; $('binder-error').textContent = '';
    $('binder-look').hidden = true; $('binder-which').hidden = false; const game = set_id ? gameId(set_id) : app.view() || app.game(), some = [...new Set([...app.myGames(), game])];
    $('binder-game').replaceChildren(...some.map(g => new Option(GAMES[g].name, g))); $('binder-game').value = game; $('binder-game-row').hidden = some.length < 2; fillLangs(lang); fillSets($('binder-lang').value, set_id); press('binder-kind', 'master', master); press('binder-pockets', 'pockets', 9); $('binder-edit').showModal();
  }
  $('binder-lang').onchange = () => fillSets($('binder-lang').value, $('binder-set').value);
  $('binder-change').onclick = () => {
    editing = current(); $('binder-edit-title').textContent = 'Binder bearbeiten'; $('binder-save').textContent = 'Speichern'; $('binder-which').hidden = true; $('binder-error').textContent = '';
    $('binder-look').hidden = !level; $('binder-cover').replaceChildren(covers.draw(editing), el('span', '', 'Cover gestalten'));
    $('binder-remove').hidden = false; $('binder-remove').textContent = 'Binder löschen'; $('binder-remove').dataset.armed = '';
    press('binder-kind', 'master', editing.master); press('binder-pockets', 'pockets', editing.pockets); $('binder-edit').showModal();
  };
  $('binder-cover').onclick = () => covers.open(editing);
  $('binder-form').onsubmit = async e => {
    e.preventDefault(); $('binder-save').disabled = true; $('binder-error').textContent = '';
    const row = { master: pressed('binder-kind', 'master') === 'true', pockets: Number(pressed('binder-pockets', 'pockets')) };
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
  let shown = [];   // Fächer des offenen Binders
  const count = () => Math.ceil(shown.length / (current()?.pockets || 9));
  const visible = () => (!wide.matches ? [page] : page % 2 ? [page, page + 1] : [page - 1, page]).filter(n => n >= 0 && n < count());
  const onPage = n => shown.slice(n * current().pockets, (n + 1) * current().pockets);

  function show(id) {
    openId = id; page = left.get(id) || 0; shown = []; drawn = ''; scroller.replaceChildren(); $('binder-note').textContent = 'Binder wird aufgeschlagen …';
    if (!$('binder-open').open) $('binder-open').showModal(); drawBinder();
  }
  let drawn = '';
  async function drawBinder() {
    const b = current(); if (!b) { $('binder-open').close(); return; }
    $('binder-title').textContent = nameOf(b); scroller.dataset.color = b.color || '';
    let list; try { list = await content(b); } catch (e) { if (openId === b.id) { $('binder-note').textContent = NOT_READY.includes(e?.code) ? 'Set-Binder gibt es, sobald die Datenbank aktualisiert ist.' : app.message(e); drawNav(); } return; }
    if (current() !== b) return;
    shown = pocketsOf(b, list); page = Math.min(page, Math.max(0, count() - 1));
    const missing = shown.filter(p => !p.owned), wished = c => app.wishes().some(w => w.card_id === c.card_id && w.lang === c.lang && (!w.variant_key || !c.variant_key || w.variant_key === c.variant_key));
    $('binder-note').textContent = !shown.length ? 'Zu diesem Set gibt es in dieser Sprache noch keine Karten.' : missing.length ? `${shown.length - missing.length} von ${shown.length}, Fehlendes etwa ${money(missing.reduce((n, p) => n + (p.price || 0), 0))}` : `Vollständig, alle ${shown.length} Fächer sind gefüllt`;
    const now = JSON.stringify([b.id, b.pockets, b.master, shown.map(p => [p.card_id, p.variant_key, p.owned, p.price, !p.owned && wished(p)])]);
    if (now !== drawn) {
      drawn = now;
      const cover = el('div', 'leaf inside', el('div', 'sheet', ...Array.from({ length: b.pockets }, () => el('span', 'sleeve')), el('div', 'inside-text', el('b', '', nameOf(b)), el('span', '', b.master ? 'Master-Set' : 'Jede Karte einmal'), el('span', 'figure', `${Math.floor((shown.length - missing.length) / (shown.length || 1) * 100)} %`))));
      cover.setAttribute('aria-hidden', 'true');
      scroller.style.setProperty('--columns', COLUMNS[b.pockets]); scroller.style.setProperty('--rows', b.pockets / COLUMNS[b.pockets]);
      scroller.replaceChildren(cover, ...Array.from({ length: count() }, (_, n) => {
        const sheet = el('div', 'sheet', ...onPage(n).map(p => pocket(p, wished(p)))); while (sheet.childElementCount < b.pockets) sheet.append(el('span', 'sleeve'));
        const leaf = el('section', 'leaf', sheet); leaf.setAttribute('aria-label', `Seite ${n + 1}`); return leaf;
      }), ...(count() % 2 ? [] : [el('div', 'leaf inside')]));
      go(page, false);
    }
    drawNav();
  }
  function pocket(p, wished) {
    const b = el('button', p.owned ? 'sleeve' : 'sleeve gap', app.face(p));
    if (!p.owned) b.append(el('span', 'gap-label', el('b', '', app.numberOf(p)), ...(p.tag ? [el('span', '', p.tag)] : []), el('span', '', p.price == null ? 'kein Preis' : money(p.price))));
    else if (p.tag) b.append(el('span', 'tag', p.tag));
    if (wished && !p.owned) { const s = el('span', 'star', '★'); s.setAttribute('aria-hidden', 'true'); b.append(s); }
    b.type = 'button'; b.setAttribute('aria-label', `${app.title(p)} ${app.numberOf(p)}${p.tag ? `, ${p.tag}` : ''}, ${p.owned ? 'vorhanden' : `fehlt${wished ? ', auf der Wunschliste' : ''}, ${money(p.price)}`}`);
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
    const v = shown.length ? visible() : [];
    $('binder-at').textContent = !v.length ? '' : `Seite ${v.map(n => n + 1).join(' und ')} von ${count()}`;
    $('binder-prev').disabled = !v.length || v[0] === 0; $('binder-next').disabled = !v.length || v.at(-1) === count() - 1;
    $('binder-gap').disabled = nextGap() < 0; $('binder-wants').disabled = !shown.some(p => !p.owned);
  }
  let settle;
  scroller.onscroll = () => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (!shown.length || !scroller.clientWidth) return;
      const at = Math.round(scroller.scrollLeft / leaves()[1].offsetWidth), next = Math.min(count() - 1, wide.matches ? Math.max(0, at - 1) : at);
      if (!visible().includes(next)) { page = next; left.set(openId, page); } drawNav();
    }, 90);
  };
  wide.addEventListener('change', () => { if ($('binder-open').open && shown.length) go(page, false); });
  addEventListener('resize', () => { if ($('binder-open').open && shown.length) go(page, false); });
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
