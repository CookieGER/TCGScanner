// Ordnung in der Sammlung: Ordner, Wunschliste, Tauschliste und Mehrfachauswahl.
import { artistNames, artistsOf, drawnBy, keyOf } from './zeichner.js?v=1';

const $ = id => document.getElementById(id);
const FIXED = ['all', 'folders', 'decks', 'sealed', 'wish', 'trade', 'friends'], SWAP = ['wish', 'trade', 'friends'];
const FIRST = { collection: 'all', swap: 'wish' };   // Womit „Sammlung“ und „Tauschen“ beginnen
const byName = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

// app: db, sets(), copiesOf(eintrag), search(karte, wörter), words(text), currentFilter(), finishes, langs, el, check, message, money, cents, cards(zahl), face(karte), toast, variantName, numberOf, title(karte), setName(karte), foreign(karte), refresh, redraw, rescope (Ansicht gewechselt), wishHint() (Zeile zum Preisalarm), items(), saveTrade(id, zahl), removeItems(einträge) (löscht sofort, mit „Rückgängig“), showArtist(illustrator, spiel, sprache, auswahl), showCollection(), game()
export function initOrder(app) {
  const { el, check, message, money } = app;
  // scope: in der Sammlung all, folders (Übersicht der Ordner), die ID des offenen Ordners, decks (decks.js) oder sealed (versiegelte
  // Produkte, versiegelt.js), unter „Tauschen“ wish, trade oder friends (freunde.js). last merkt sich je Bereich die letzte Ansicht.
  let folders = [], wishes = [], ready = false, scope = 'all', picking = false, picked = new Set(), last = { ...FIRST };
  const area = () => SWAP.includes(scope) ? 'swap' : 'collection';
  const folder = () => folders.find(f => f.id === scope);

  async function pages(query) {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const part = check(await query().range(from, from + 999));
      all.push(...part); if (part.length < 1000) return all;
    }
  }

  // Ergänzt die Einträge um Ordner und Tauschzahl. Gibt es die Tabellen noch nicht, läuft die App ohne Ordnung weiter.
  async function load(items) {
    const { db } = app, tradesOf = new Map(), inFolder = new Map();
    let next = [[], [], []], ok = true;
    try {
      const [f, links, trades, w] = await Promise.all([
        pages(() => db.from('folders').select('*').order('id')),
        pages(() => db.from('folder_items').select('folder_id,item_id').order('folder_id').order('item_id')),
        pages(() => db.from('collection_items').select('id,trade_quantity').gt('trade_quantity', 0).order('id')),
        pages(() => db.from('wishlist_view').select('*').order('created_at', { ascending: false }).order('id')),
      ]);
      for (const l of links) inFolder.set(l.item_id, (inFolder.get(l.item_id) || new Set()).add(l.folder_id));
      for (const t of trades) tradesOf.set(t.id, t.trade_quantity);
      next = [f, w];
    } catch (e) {
      if (!['PGRST205', '42P01', '42703'].includes(e?.code)) throw e;
      ok = false; next = [[], []];
    }
    for (const i of items) { i.folders = inFolder.get(i.id) || new Set(); i.trade_quantity = tradesOf.get(i.id) || 0; }
    return () => {
      ready = ok; folders = next[0].sort((a, b) => byName.compare(a.name, b.name)); wishes = next[1].map(w => ({ ...w, quantity: 1, wish: true }));
      if (!FIXED.includes(scope) && !folder()) scope = 'folders';
      picked = new Set([...picked].filter(id => items.some(i => i.id === id)));
    };
  }
  function reset() { folders = []; wishes = []; ready = false; scope = 'all'; last = { ...FIRST }; stopPicking(); $('folders').replaceChildren(); }

  // --- Auswahl der Ansicht ---
  const source = () => everything().filter(app.inView);
  const everything = () => scope === 'wish' ? wishes : scope === 'trade' ? app.items().filter(i => i.trade_quantity)
    : ['folders', 'decks', 'sealed', 'friends'].includes(scope) ? [] : scope === 'all' ? app.items() : contents(folder());
  const units = i => scope === 'trade' ? i.trade_quantity : i.quantity;

  // --- Automatische Ordner: Regeln statt fester Karten, Preise in Cent ---
  const manual = () => folders.filter(f => !f.rules);
  function fits(rules) {
    const wanted = app.words(rules.text || ''), artist = rules.artist && keyOf(rules.artist);
    return i => (!rules.set_id || i.set_id === rules.set_id) && (!rules.rarity || i.rarity === rules.rarity) && (!rules.finish || i.finish === rules.finish) && (!artist || drawnBy(i, artist))
      && (!rules.game || app.gameId(i.card_id) === rules.game) && (!rules.lang || i.lang === rules.lang) && (rules.min == null || i.price != null && i.price >= rules.min) && (rules.max == null || i.price != null && i.price <= rules.max)
      && (!rules.double || app.copiesOf(i) > 1) && (!wanted.length || app.search(i, wanted));
  }
  const contents = f => app.items().filter(f?.rules ? fits(f.rules) : i => i.folders.has(f?.id));
  const setLabel = id => { const s = app.sets().find(s => s.id === id); return s ? app.setName({ ...s, set_id: s.id, set_name: s.name, lang: id.startsWith('ja:') ? 'ja' : 'de' }) : id; };
  function describe(r) {
    return [r.text && `„${r.text}“`, r.artist && `Illustrator ${r.artist}`, r.set_id && setLabel(r.set_id), r.rarity, r.finish && app.finishes[r.finish], r.game && app.games[r.game]?.name, r.lang && app.langs[r.lang],
      r.min != null && `ab ${money(r.min)}`, r.max != null && `bis ${money(r.max)}`, r.double && 'doppelt'].filter(Boolean).join(', ');
  }

  // Ein anderes Spiel ist gewählt. Der offene Ordner enthält davon vielleicht nichts.
  const again = () => setScope(folder() ? 'folders' : scope);
  function setScope(next) { scope = next; last[area()] = next; stopPicking(); app.rescope(); }
  for (const id of ['scopes', 'swap-scopes', 'kinds']) $(id).onclick = e => { const next = e.target.closest('[data-scope]')?.dataset.scope; if (next) setScope(next); };
  // Was vom Illustrator noch fehlt, steht in der Suche.
  $('folder-artist').onclick = () => {
    const { rules } = folder(), first = contents(folder())[0], [artist] = artistsOf(rules.artist);
    app.showArtist(artist, rules.game || (first ? app.gameId(first.card_id) : app.game()), rules.lang || first?.lang, 'missing');
  };
  // Öffnet den automatischen Ordner zu einem Illustrator oder legt ihn an.
  const folderOf = ({ artist, game }) => folders.find(f => f.rules?.artist && keyOf(f.rules.artist) === artist && Object.keys(f.rules).every(k => k === 'artist' || k === 'game' && f.rules.game === game));
  function artistFolder({ artist, name, game }) {
    const there = folderOf({ artist, game });
    if (there) { app.showCollection(); setScope(there.id); } else editFolder(null, null, { artist: name, game }, name);
  }
  // Bestellte Karten liegen bis zur Ankunft im Ordner „Unterwegs“ (sicherung.js). Ist alles da, fällt der Ordner weg. Ein Teil geht über „Auswählen“ und „Einsortieren“.
  const arriving = f => !!f && !f.rules && f.name.toLowerCase() === 'unterwegs';
  $('folder-arrived').onclick = async () => {
    const b = $('folder-arrived'), here = folder();
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Wirklich alles da? Der Ordner wird aufgelöst.'; return; }
    b.disabled = true;
    try { check(await app.db.from('folders').delete().eq('id', here.id)); setScope('all'); app.toast('Alle Karten sind da'); await app.refresh(); } catch (e) { app.toast(message(e)); }
    b.disabled = false;
  };
  $('folder-back').onclick = () => setScope('folders');
  function drawScopes() {
    const here = folder();
    const swap = area() === 'swap';
    $('collection-top').hidden = swap; $('swap-top').hidden = !swap; $('scopes').hidden = !ready || swap; $('swap-scopes').hidden = !ready || !swap;
    for (const b of document.querySelectorAll('#scopes button, #swap-scopes button')) b.setAttribute('aria-pressed', String(b.dataset.scope === (here ? 'folders' : scope === 'sealed' ? 'all' : scope)));
    for (const b of $('kinds').children) b.setAttribute('aria-pressed', String(b.dataset.scope === scope));
    $('decks').hidden = $('decks-head').hidden = scope !== 'decks';
    $('folder-head').hidden = !here; $('folder-name-shown').textContent = here?.name || ''; $('folder-rule-shown').hidden = !here?.rules; $('folder-rule-shown').textContent = here?.rules ? `Automatisch: ${describe(here.rules)}` : ''; $('folder-artist').hidden = !here?.rules?.artist;
    $('folder-arrived').hidden = !arriving(here) || !contents(here).length; $('folder-arrived').textContent = 'Alles angekommen'; $('folder-arrived').dataset.armed = '';
    $('folders').hidden = $('folders-head').hidden = scope !== 'folders'; if (scope === 'folders') drawFolders();
    $('scope-share').hidden = !['wish', 'trade'].includes(scope) || !source().length || picking;
    $('pick').hidden = !ready || scope === 'wish' || !source().length || picking;
    $('scope-empty').hidden = ['all', 'folders', 'decks', 'sealed', 'friends'].includes(scope) || !!source().length;
    $('scope-empty').textContent = everything().length ? `Hier ist nichts von ${app.viewName()}. Oben kannst du ein anderes Spiel wählen.` : scope === 'wish' ? 'Noch keine Wünsche. Suche eine Karte und tippe auf „Wünschen“.'
      : scope === 'trade' ? 'Noch nichts zum Tauschen. Tippe in der Sammlung auf „Auswählen“ (Haken im Kreis), um zum Beispiel alle doppelten Karten vorzumerken.'
        : here?.rules ? 'Noch keine Karte passt zu den Regeln. Sobald eine dazukommt, erscheint sie hier von selbst.'
        : 'Dieser Ordner ist leer. Tippe unter „Karten“ auf „Auswählen“ (Haken im Kreis) und sortiere Karten ein. Neue Karten kommen gleich hinein, solange der Ordner offen ist.';
  }

  // Jeder Ordner zeigt seine drei wertvollsten Karten als Fächer, ein leerer drei Umrisse.
  function drawFolders() {
    const tiles = folders.flatMap(f => {
      const whole = contents(f), list = whole.filter(app.inView); if (whole.length && !list.length) return [];
      const total = list.reduce((n, i) => n + (i.price || 0) * i.quantity, 0);
      const fan = el('span', 'fan', ...(list.length ? list.toSorted((a, b) => (b.price || 0) - (a.price || 0)).slice(0, 3).map(i => app.face(i)) : [1, 2, 3].map(() => el('span', 'face blank'))));
      const b = el('button', 'folder', fan, el('span', 'name', f.name), el('span', 'sub', list.length ? `${app.cards(list.reduce((n, i) => n + i.quantity, 0))}, ${money(total)}` : 'Leer'), ...(f.rules ? [el('span', 'sub', 'Automatisch')] : []));
      b.type = 'button'; b.onclick = () => setScope(f.id); return [b];
    });
    // Ohne Ordner lädt eine Kachel zum Anlegen ein, sonst reicht der Knopf in der Überschrift.
    if (!tiles.length) { const add = el('button', 'folder add', '+ Neuer Ordner'); add.type = 'button'; add.onclick = () => editFolder(null); tiles.push(add); }
    $('folders-head').lastElementChild.hidden = tiles[0].matches('.add'); $('folders').replaceChildren(...tiles);
  }
  $('folders-head').lastElementChild.onclick = () => editFolder(null);

  // --- Ordner anlegen, umbenennen, löschen ---
  let editing = null, afterFolder = null, auto = false;
  // then: Ordner entsteht nebenbei beim Einsortieren und ist deshalb nie automatisch. rules: Vorbelegung.
  function editFolder(f, then = null, rules = f?.rules, name = f?.name || '') {
    editing = f; afterFolder = then; auto = !!rules; $('folder-kind').hidden = !!f || !!then; fillRules(rules || {}); drawKind(); $('folder-title').textContent = f ? 'Ordner bearbeiten' : 'Neuer Ordner';
    $('folder-name').value = name.slice(0, 40); $('folder-error').textContent = ''; $('folder-remove').hidden = !f;
    $('folder-remove').textContent = 'Ordner löschen'; $('folder-remove').dataset.armed = '';
    $('folder').showModal(); $('folder-name').focus();
  }
  $('folder-kind').onclick = e => { const kind = e.target.closest('[data-kind]')?.dataset.kind; if (kind) { auto = kind === 'auto'; drawKind(); } };
  function drawKind() {
    for (const b of $('folder-kind').children) b.setAttribute('aria-pressed', String((b.dataset.kind === 'auto') === auto));
    $('folder-rules').hidden = !auto; $('folder-error').textContent = ''; if (auto) drawFits();
  }
  function fillRules(r) {
    const choice = (id, all, entries, chosen) => {
      const list = new Map(entries); if (chosen && !list.has(chosen)) list.set(chosen, id === 'rule-set' ? setLabel(chosen) : chosen);
      $(id).replaceChildren(new Option(all, ''), ...[...list].sort((a, b) => byName.compare(a[1], b[1])).map(([v, n]) => new Option(n, v))); $(id).value = chosen || '';
    };
    const euro = c => c == null ? '' : (c / 100).toFixed(2).replace('.', ',');
    $('rule-text').value = r.text || ''; $('rule-min').value = euro(r.min); $('rule-max').value = euro(r.max); $('rule-double').checked = !!r.double;
    choice('rule-set', 'Alle Sets', app.items().map(i => [i.set_id, app.setName(i)]), r.set_id);
    choice('rule-rarity', 'Jede Seltenheit', app.items().filter(i => i.rarity).map(i => [i.rarity, i.rarity]), r.rarity);
    const drawn = artistNames(app.items()); if (r.artist) drawn.set(keyOf(r.artist), r.artist);
    choice('rule-artist', 'Alle Illustratoren', [...drawn.values()].map(n => [n, n]), r.artist); $('rule-artist').parentElement.hidden = !drawn.size;
    choice('rule-finish', 'Jede Ausführung', Object.entries(app.finishes), r.finish);
    choice('rule-game', 'Alle Spiele', app.myGames().map(g => [g, app.games[g].name]), r.game); $('rule-game').parentElement.hidden = $('rule-game').options.length < 3;
    choice('rule-lang', 'Alle Sprachen', Object.entries(app.langs), r.lang);
  }
  function readRules() {
    const min = app.cents($('rule-min').value), max = app.cents($('rule-max').value), r = {};
    if (Number.isNaN(min) || Number.isNaN(max)) return { problem: 'Schreibe Preise so: 12,50' };
    if (min != null && max != null && min > max) return { problem: '„Preis ab“ ist höher als „Preis bis“.' };
    if ($('rule-text').value.trim()) r.text = $('rule-text').value.trim();
    for (const [key, id] of [['set_id', 'rule-set'], ['rarity', 'rule-rarity'], ['artist', 'rule-artist'], ['finish', 'rule-finish'], ['game', 'rule-game'], ['lang', 'rule-lang']]) if ($(id).value) r[key] = $(id).value;
    if (min != null) r.min = min; if (max != null) r.max = max; if ($('rule-double').checked) r.double = true;
    return Object.keys(r).length ? { rules: r } : { problem: 'Lege mindestens eine Regel fest.' };
  }
  function drawFits() {
    $('folder-error').textContent = '';
    const { rules, problem } = readRules(), list = rules ? app.items().filter(fits(rules)) : [];
    $('folder-fits').textContent = problem || (list.length ? `Zurzeit passen ${app.cards(list.reduce((n, i) => n + i.quantity, 0))}.` : 'Zurzeit passt keine Karte.');
  }
  $('folder-rules').oninput = drawFits;
  $('filters-folder').onclick = () => { $('filters').close(); editFolder(null, null, app.currentFilter()); };
  $('scope-edit').onclick = () => editFolder(folder());
  $('folder-form').onsubmit = async e => {
    e.preventDefault(); const name = $('folder-name').value.trim(), then = afterFolder;
    if (!name) { $('folder-error').textContent = 'Gib dem Ordner einen Namen.'; return; }
    const { rules, problem } = auto ? readRules() : {};
    if (problem) { $('folder-error').textContent = problem; return; }
    $('folder-save').disabled = true;
    try {
      const table = app.db.from('folders'), row = auto ? { name, rules } : { name };
      const saved = check(editing ? await table.update(row).eq('id', editing.id).select('*') : await table.insert(row).select('*'));
      if (!saved.length) throw new Error('Den Ordner gibt es nicht mehr.');
      const isNew = !editing;
      folders = [...folders.filter(f => f.id !== saved[0].id), saved[0]].sort((a, b) => byName.compare(a.name, b.name));
      $('folder').close();
      if (then) then(saved[0]); else if (isNew) { app.showCollection(); setScope(saved[0].id); }
      app.redraw();
    } catch (err) { $('folder-error').textContent = err?.code === '23505' ? 'Einen Ordner mit diesem Namen gibt es schon.' : message(err); }
    $('folder-save').disabled = false;
  };
  $('folder-remove').onclick = async () => {
    const b = $('folder-remove');
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Wirklich löschen? Die Karten bleiben in der Sammlung.'; return; }
    b.disabled = true;
    try { check(await app.db.from('folders').delete().eq('id', editing.id)); $('folder').close(); app.toast('Ordner gelöscht'); await app.refresh(); }
    catch (err) { $('folder-error').textContent = message(err); }
    b.disabled = false;
  };

  // --- Mehrere Karten auf einmal einsortieren ---
  function stopPicking() { picking = false; picked.clear(); drawPicking(); }
  function drawPicking() {
    $('pick-bar').hidden = !picking; $('tabs').hidden = picking;
    $('pick-count').textContent = `${picked.size} gewählt`; $('pick-sort').disabled = $('pick-trade').disabled = $('pick-delete').disabled = !picked.size;
  }
  $('pick').onclick = () => { picking = true; picked.clear(); drawPicking(); app.redraw(); };
  $('pick-done').onclick = () => { stopPicking(); app.redraw(); };
  let shown = [];
  $('pick-all').onclick = () => { shown.every(i => picked.has(i.id)) ? picked.clear() : shown.forEach(i => picked.add(i.id)); drawPicking(); app.redraw(); };
  function toggle(i, node) {
    picked.has(i.id) ? picked.delete(i.id) : picked.add(i.id);
    node.setAttribute('aria-pressed', String(picked.has(i.id))); drawPicking();
  }

  const action = (text, run) => { const b = el('button', '', text); b.type = 'button'; b.onclick = () => apply(run); return b; };
  const chosen = () => app.items().filter(i => picked.has(i.id));
  function openAssign(text, list) {
    $('assign-title').textContent = text; $('assign-error').textContent = ''; $('assign-list').replaceChildren(...list);
    if (!$('assign').open) $('assign').showModal();
  }
  const takeOut = (f, text) => action(text, async () => {
    const ids = [...picked];
    for (let n = 0; n < ids.length; n += 100) check(await app.db.from('folder_items').delete().eq('folder_id', f.id).in('item_id', ids.slice(n, n + 100)));
    return `Aus „${f.name}“ herausgenommen`;
  });
  const mark = (some, keep, text) => async () => { check(await app.db.rpc('mark_for_trade', { p_items: some.map(i => i.id), p_keep: keep })); return text; };
  const unmark = some => mark(some, 2147483647, 'Von der Tauschliste genommen');
  const entries = n => `${n} ${n === 1 ? 'Eintrag' : 'Einträge'}`;
  $('pick-sort').onclick = () => {
    const here = folder();
    const into = f => action(f.name, async () => {
      const rows = chosen().filter(i => !i.folders.has(f.id)).map(i => ({ folder_id: f.id, item_id: i.id }));
      if (rows.length) check(await app.db.from('folder_items').upsert(rows, { onConflict: 'folder_id,item_id', ignoreDuplicates: true }));
      return `In „${f.name}“ einsortiert`;
    });
    const fresh = el('button', 'plain', '+ Neuer Ordner'); fresh.type = 'button';
    fresh.onclick = () => editFolder(null, () => $('pick-sort').onclick());
    const list = [el('h3', '', 'In einen Ordner'), ...manual().filter(f => f !== here).map(into), fresh];
    if (here && !here.rules) list.push(takeOut(here, `Aus „${here.name}“ herausnehmen`));
    openAssign(`${entries(chosen().length)} einsortieren`, list);
  };
  // Ändert nur die Tauschzahl, nie die Anzahl. Gibt es nichts zu entscheiden, wird sofort vorgemerkt.
  $('pick-trade').onclick = () => {
    const some = chosen();
    const all = mark(some, 0, 'Zum Tauschen vorgemerkt'), list = [];
    if (some.every(i => i.quantity === 1 && !i.trade_quantity)) { apply(all); return; }
    if (some.some(i => i.quantity > 1)) list.push(action('Doppelte vormerken, je eine behalten', mark(some, 1, 'Doppelte zum Tauschen vorgemerkt')));
    if (some.some(i => i.trade_quantity < i.quantity)) list.push(action('Alle Exemplare vormerken', all));
    if (some.some(i => i.trade_quantity)) list.push(action('Von der Tauschliste nehmen', unmark(some)));
    openAssign(`${entries(some.length)} zum Tausch`, list);
  };
  // Löscht die ganzen Einträge. Wer im Ordner oder Tausch ist, meint vielleicht nur diese Liste, deshalb steht das mit zur Wahl.
  $('pick-delete').onclick = () => {
    const some = chosen(), count = app.cards(some.reduce((n, i) => n + i.quantity, 0)), seen = new Set(shown.map(i => i.id)), hidden = some.filter(i => !seen.has(i.id)).length;
    const names = [...new Set(some.map(app.title))], value = some.reduce((n, i) => n + (i.price || 0) * i.quantity, 0), here = folder(), list = [];
    const shownNames = names.length > 4 ? `${names.slice(0, 3).join(', ')} und ${names.length - 3} weitere` : names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names.at(-1)}` : names[0];
    list.push(el('p', '', `${shownNames}${value ? `, zusammen ${money(value)}` : ''}.`));
    if (hidden) list.push(el('p', '', `${entries(hidden)} davon ${hidden === 1 ? 'ist' : 'sind'} gerade nicht zu sehen, weil ${hidden === 1 ? 'er' : 'sie'} nicht zu Suche oder Filter ${hidden === 1 ? 'passt' : 'passen'}.`));
    list.push(el('p', 'quiet', 'Die Karten verschwinden ganz aus deiner Sammlung, auch aus allen Ordnern und der Tauschliste.'));
    const remove = el('button', 'delete', `${count} löschen`); remove.type = 'button';
    remove.onclick = () => {
      if (!navigator.onLine) { $('assign-error').textContent = message('Load failed'); return; }
      $('assign').close(); stopPicking(); app.removeItems(some);
    };
    list.push(remove);
    if (here && !here.rules) list.push(takeOut(here, `Nur aus „${here.name}“ herausnehmen`));
    if (scope === 'trade') list.push(action('Nur von der Tauschliste nehmen', unmark(some)));
    openAssign(`${count} löschen?`, list);
  };
  async function apply(run) {
    const buttons = [...$('assign-list').querySelectorAll('button'), $('pick-trade')]; buttons.forEach(b => { b.disabled = true; });
    try { const text = await run(); $('assign').close(); stopPicking(); app.toast(text); await app.refresh(); }
    catch (err) { if ($('assign').open) $('assign-error').textContent = message(err); else app.toast(message(err)); buttons.forEach(b => { b.disabled = false; }); }
  }

  // --- Schon vorhandene Exemplare im Kartenfenster ---
  // Wer eine Karte über Suche, Set oder Scanner öffnet, merkt vorhandene Exemplare hier vor. „Hinzufügen“ würde die Anzahl erhöhen.
  function drawOwned(list) {
    $('card-have').hidden = !list.length;
    $('card-have-list').replaceChildren(...list.map(i => {
      const names = [app.variantName(i), i.condition, i.lang !== 'de' && app.langs[i.lang], ...manual().filter(f => i.folders.has(f.id)).map(f => f.name)].filter(Boolean).join(', ');
      const state = el('span', 'state'), less = el('button', '', '−'), more = el('button', '', '+');
      let want = i.trade_quantity || 0, saved = want, max = i.quantity, busy = false;
      const draw = () => {
        state.textContent = `${want} von ${max}`; less.setAttribute('aria-disabled', String(!want)); more.setAttribute('aria-disabled', String(want >= max));
      };
      // Schnelles Tippen: Es läuft immer nur ein Speichern, danach folgt der letzte Stand.
      async function save() {
        busy = true;
        try { while (saved !== want) { const row = await app.saveTrade(i.id, want); if (row.quantity !== max) { max = row.quantity; want = Math.min(want, max); } saved = row.trade_quantity; } }
        catch (err) { want = saved; if (state.isConnected) $('card-error').textContent = message(err); else app.toast(message(err)); }
        busy = false; draw();
      }
      const step = d => () => { const next = Math.min(max, Math.max(0, want + d)); if (next === want) return; $('card-error').textContent = ''; want = next; draw(); if (!busy) save(); };
      less.type = more.type = 'button'; less.onclick = step(-1); more.onclick = step(1);
      less.setAttribute('aria-label', 'Eine weniger zum Tausch'); more.setAttribute('aria-label', 'Eine mehr zum Tausch'); state.setAttribute('role', 'status'); draw();
      const box = el('div', 'stepper', less, state, more); box.setAttribute('role', 'group'); box.setAttribute('aria-label', `Zum Tausch: ${names}`);
      return el('div', 'have-row', el('span', '', `${i.quantity}× ${names}`), box);
    }));
  }

  // --- Bereich „Ordner und Tausch“ im Kartenfenster ---
  function drawCardSummary() {
    const names = manual().filter(f => cardFolders().has(f.id)).map(f => f.name), n = Number($('trade-quantity').value);
    if (n) names.push(`${n} zum Tauschen`);
    $('order-state').textContent = names.join(', ');
  }
  const cardFolders = () => new Set([...$('card-folders').querySelectorAll('input:checked')].map(i => i.value));
  function fillCard(existing) {
    $('order').hidden = !ready; $('order').open = false; $('wish-open').hidden = !ready || !!existing;
    $('trade-quantity').value = existing?.trade_quantity || 0; $('trade-label').textContent = existing ? 'Davon zum Tauschen' : 'Von den neuen zum Tauschen';
    drawCardFolders(existing ? existing.folders : new Set(folder() && !folder().rules ? [scope] : []));
  }
  function drawCardFolders(chosen) {
    const add = el('button', 'plain', '+ Neuer Ordner'); add.type = 'button';
    add.onclick = () => { const keep = cardFolders(); editFolder(null, f => drawCardFolders(keep.add(f.id))); };
    $('card-folders').replaceChildren(...manual().map(f => {
      const c = el('input'); c.type = 'checkbox'; c.value = f.id; c.checked = chosen.has(f.id); c.onchange = drawCardSummary;
      return el('label', 'variant', c, el('span', '', f.name));
    }), add);
    drawCardSummary();
  }
  $('trade-quantity').oninput = drawCardSummary;
  const sameFolders = i => { const want = cardFolders(); return want.size === i.folders.size && [...want].every(f => i.folders.has(f)); };
  // Liefert die Tauschzahl aus dem Kartenfenster, NaN bei einer ungültigen Eingabe.
  function tradeQuantity(max) { const n = Number($('trade-quantity').value || 0); return Number.isInteger(n) && n >= 0 && n <= max ? n : NaN; }
  async function saveFolders(id, before = new Set()) {
    const want = cardFolders(), add = [...want].filter(f => !before.has(f)), gone = [...before].filter(f => !want.has(f)), table = () => app.db.from('folder_items');
    if (add.length) check(await table().upsert(add.map(f => ({ folder_id: f, item_id: id })), { onConflict: 'folder_id,item_id', ignoreDuplicates: true }));
    if (gone.length) check(await table().delete().eq('item_id', id).in('folder_id', gone));
  }

  // --- Wunschliste ---
  const langOf = c => c.lang || 'de';
  const wishesFor = c => wishes.filter(w => w.card_id === c.card_id && w.lang === langOf(c));
  const met = w => w.max_price != null && w.price != null && w.price <= w.max_price;
  let wish = null, wishCard = null;
  function openWish(c, variants, existing) {
    wishCard = c; wish = existing || null;
    $('wish-title').textContent = wish ? 'Wunsch ändern' : 'Auf die Wunschliste'; $('wish-name').textContent = `${app.title(c)}, ${app.setName(c)} ${app.numberOf(c)}${app.foreign(c)}`;
    $('wish-variant').replaceChildren(new Option('Egal', ''), ...variants.map(v => new Option(`${app.variantName(v)} (${money(v.price?.price)})`, v.variant_key)));
    $('wish-variant').value = (wish || c).variant_key || '';
    $('wish-price').value = wish?.max_price != null ? (wish.max_price / 100).toFixed(2).replace('.', ',') : ''; $('wish-note').value = wish?.note || '';
    $('wish-alarm').replaceChildren(...app.wishHint());
    $('wish-error').textContent = ''; $('wish-remove').hidden = !wish; $('wish').showModal();
  }
  $('wish-form').onsubmit = async e => {
    e.preventDefault(); const max = app.cents($('wish-price').value);
    if (Number.isNaN(max) || max === 0) { $('wish-error').textContent = 'Schreibe den Wunschpreis so: 12,50'; return; }
    const row = { card_id: wishCard.card_id, lang: langOf(wishCard), variant_key: $('wish-variant').value || null, max_price: max, note: $('wish-note').value.trim() || null };
    $('wish-save').disabled = true;
    try {
      const table = app.db.from('wishlist_items');
      const saved = check(wish ? await table.update(row).eq('id', wish.id).select('id') : await table.insert(row).select('id'));
      if (!saved.length) throw new Error('Der Wunsch ist nicht mehr vorhanden.');
      $('wish').close(); $('card').close(); app.toast(wish ? 'Gespeichert' : `${app.title(wishCard)} steht auf der Wunschliste`); await app.refresh();
    } catch (err) { $('wish-error').textContent = err?.code === '23505' ? 'Diese Karte steht schon auf deiner Wunschliste.' : message(err); }
    $('wish-save').disabled = false;
  };
  $('wish-remove').onclick = async () => {
    $('wish-remove').disabled = true;
    try { check(await app.db.from('wishlist_items').delete().eq('id', wish.id)); $('wish').close(); $('card').close(); app.toast('Von der Wunschliste genommen'); await app.refresh(); }
    catch (err) { $('wish-error').textContent = message(err); }
    $('wish-remove').disabled = false;
  };
  // Nach dem Hinzufügen einer Karte: passende Wünsche sind erfüllt.
  async function fulfil(c, variantKey) {
    const done = wishesFor(c).filter(w => !w.variant_key || w.variant_key === variantKey);
    if (!done.length) return false;
    check(await app.db.from('wishlist_items').delete().in('id', done.map(w => w.id)));
    wishes = wishes.filter(w => !done.includes(w));
    return true;
  }

  // --- Liste als Text teilen ---
  $('scope-share').onclick = async () => {
    const wishing = scope === 'wish';
    const lines = source().toSorted((a, b) => byName.compare(app.title(a), app.title(b))).map(i => {
      const kind = i.finish && i.finish !== 'normal' ? `, ${app.variantName(i)}` : '';
      const extra = wishing ? (i.max_price != null ? `, bis ${money(i.max_price)}` : '') : `, ${i.condition}${i.price != null ? `, ${money(i.price)}` : ''}`;
      return `${!wishing && i.trade_quantity > 1 ? i.trade_quantity + '× ' : ''}${app.title(i)} (${app.setName(i)} ${app.numberOf(i)}${kind}${app.foreign(i)})${extra}`;
    });
    const text = `${wishing ? 'Ich suche' : 'Ich tausche'}:\n${lines.join('\n')}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); app.toast('Liste kopiert'); }
    } catch (err) { if (err?.name !== 'AbortError') app.toast('Teilen hat nicht geklappt'); }
  };

  return {
    // Für den Stand auf dem Gerät (geraet.js)
    snapshot: () => ({ ready, folders, wishes }), restore: s => { ({ ready, folders, wishes } = s); },
    load, reset, folderOf, artistFolder, again, home: () => setScope(FIRST[area()]), enter: a => setScope(last[a]), go: setScope, get area() { return area(); }, get first() { return scope === FIRST[area()]; }, source, units, drawScopes, fillCard, drawOwned, sameFolders, tradeQuantity, saveFolders, openWish, wishesFor, met, fulfil, toggle,
    leave() { if (picking) { stopPicking(); app.redraw(); } },
    folderList: manual,   // Automatische Ordner füllen sich selbst
    async putInFolder(id, items) { if (id && items.length) check(await app.db.from('folder_items').upsert(items.map(i => ({ folder_id: id, item_id: i })), { onConflict: 'folder_id,item_id', ignoreDuplicates: true })); },
    folderNames: i => folders.filter(f => i.folders.has(f.id)).map(f => f.name),
    get wishes() { return wishes; }, get wishing() { return scope === 'wish'; }, get scope() { return scope; }, cardFolders, get picking() { return picking; },
    get ready() { return ready; }, isPicked: i => picked.has(i.id), setShown(list) { shown = list; },
  };
}
