// Ordnung in der Sammlung: Ordner, Wunschliste, Tauschliste und Mehrfachauswahl.
const $ = id => document.getElementById(id);
const FIXED = ['all', 'folders', 'wish', 'trade'];
const byName = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

// app: db, el, check, message, money, cents, cards(zahl), face(karte), toast, variantName, numberOf, title(karte), setName(karte), foreign(karte), refresh, redraw, rescope (Ansicht gewechselt), items()
export function initOrder(app) {
  const { el, check, message, money } = app;
  // scope: all, folders (Übersicht der Ordner), wish, trade oder die ID des offenen Ordners
  let folders = [], wishes = [], ready = false, scope = 'all', picking = false, picked = new Set();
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
        pages(() => db.from('folders').select('id,name').order('id')),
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
  function reset() { folders = []; wishes = []; ready = false; scope = 'all'; stopPicking(); $('folders').replaceChildren(); }

  // --- Auswahl der Ansicht ---
  const source = () => scope === 'wish' ? wishes : scope === 'trade' ? app.items().filter(i => i.trade_quantity)
    : scope === 'folders' ? [] : scope === 'all' ? app.items() : app.items().filter(i => i.folders.has(scope));
  const units = i => scope === 'trade' ? i.trade_quantity : i.quantity;

  function setScope(next) { scope = next; stopPicking(); app.rescope(); }
  $('scopes').onclick = e => { const next = e.target.closest('[data-scope]')?.dataset.scope; if (next) setScope(next); };
  $('folder-back').onclick = () => setScope('folders');
  function drawScopes() {
    const here = folder();
    $('scopes').hidden = !ready || !(app.items().length || wishes.length || folders.length);
    for (const b of $('scopes').children) b.setAttribute('aria-pressed', String(b.dataset.scope === scope || b.dataset.scope === 'folders' && !!here));
    $('folder-head').hidden = !here; $('folder-name-shown').textContent = here?.name || '';
    $('folders').hidden = scope !== 'folders'; if (scope === 'folders') drawFolders();
    $('scope-share').hidden = !['wish', 'trade'].includes(scope) || !source().length || picking;
    $('pick').hidden = !ready || scope === 'wish' || !source().length || picking;
    $('scope-empty').hidden = scope === 'all' || scope === 'folders' || !!source().length;
    $('scope-empty').textContent = scope === 'wish' ? 'Noch keine Wünsche. Suche eine Karte und tippe auf „Wünschen“.'
      : scope === 'trade' ? 'Noch nichts zum Tauschen. Tippe unter „Karten“ auf „Auswählen“, um zum Beispiel alle doppelten Karten vorzumerken.'
        : 'Dieser Ordner ist leer. Tippe unter „Karten“ auf „Auswählen“ und sortiere Karten ein. Neue Karten kommen gleich hinein, solange der Ordner offen ist.';
  }

  // Jeder Ordner zeigt seine drei wertvollsten Karten als Fächer.
  function drawFolders() {
    const add = el('button', 'folder add', '+ Neuer Ordner'); add.type = 'button'; add.onclick = () => editFolder(null);
    $('folders').replaceChildren(...folders.map(f => {
      const list = app.items().filter(i => i.folders.has(f.id)), total = list.reduce((n, i) => n + (i.price || 0) * i.quantity, 0);
      const fan = el('span', 'fan', ...list.toSorted((a, b) => (b.price || 0) - (a.price || 0)).slice(0, 3).map(i => app.face(i)));
      const b = el('button', 'folder', fan, el('span', 'name', f.name), el('span', 'sub', list.length ? `${app.cards(list.reduce((n, i) => n + i.quantity, 0))}, ${money(total)}` : 'Leer'));
      b.type = 'button'; b.onclick = () => setScope(f.id); return b;
    }), add);
  }

  // --- Ordner anlegen, umbenennen, löschen ---
  let editing = null, afterFolder = null;
  function editFolder(f, then = null) {
    editing = f; afterFolder = then; $('folder-title').textContent = f ? 'Ordner bearbeiten' : 'Neuer Ordner';
    $('folder-name').value = f?.name || ''; $('folder-error').textContent = ''; $('folder-remove').hidden = !f;
    $('folder-remove').textContent = 'Ordner löschen'; $('folder-remove').dataset.armed = '';
    $('folder').showModal(); $('folder-name').focus();
  }
  $('scope-edit').onclick = () => editFolder(folder());
  $('folder-form').onsubmit = async e => {
    e.preventDefault(); const name = $('folder-name').value.trim(), then = afterFolder;
    if (!name) { $('folder-error').textContent = 'Gib dem Ordner einen Namen.'; return; }
    $('folder-save').disabled = true;
    try {
      const table = app.db.from('folders');
      const saved = check(editing ? await table.update({ name }).eq('id', editing.id).select('id,name') : await table.insert({ name }).select('id,name'));
      if (!saved.length) throw new Error('Den Ordner gibt es nicht mehr.');
      const isNew = !editing;
      folders = [...folders.filter(f => f.id !== saved[0].id), saved[0]].sort((a, b) => byName.compare(a.name, b.name));
      $('folder').close();
      if (then) then(saved[0]); else if (isNew) setScope(saved[0].id);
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
    $('pick-count').textContent = `${picked.size} gewählt`; $('pick-sort').disabled = !picked.size;
  }
  $('pick').onclick = () => { picking = true; picked.clear(); drawPicking(); app.redraw(); };
  $('pick-done').onclick = () => { stopPicking(); app.redraw(); };
  let shown = [];
  $('pick-all').onclick = () => { shown.every(i => picked.has(i.id)) ? picked.clear() : shown.forEach(i => picked.add(i.id)); drawPicking(); app.redraw(); };
  function toggle(i, node) {
    picked.has(i.id) ? picked.delete(i.id) : picked.add(i.id);
    node.setAttribute('aria-pressed', String(picked.has(i.id))); drawPicking();
  }

  $('pick-sort').onclick = () => {
    const action = (text, run) => { const b = el('button', '', text); b.type = 'button'; b.onclick = () => apply(run); return b; };
    const chosen = () => app.items().filter(i => picked.has(i.id)), here = folder(), some = chosen();
    const into = f => action(f.name, async () => {
      const rows = chosen().filter(i => !i.folders.has(f.id)).map(i => ({ folder_id: f.id, item_id: i.id }));
      if (rows.length) check(await app.db.from('folder_items').upsert(rows, { onConflict: 'folder_id,item_id', ignoreDuplicates: true }));
      return `In „${f.name}“ einsortiert`;
    });
    const trade = (keep, text) => async () => { check(await app.db.rpc('mark_for_trade', { p_items: some.map(i => i.id), p_keep: keep })); return text; };
    const fresh = el('button', 'plain', '+ Neuer Ordner'); fresh.type = 'button';
    fresh.onclick = () => editFolder(null, () => $('pick-sort').onclick());
    const list = [el('h3', '', 'In einen Ordner'), ...folders.filter(f => f !== here).map(into), fresh];
    if (here) list.push(action(`Aus „${here.name}“ herausnehmen`, async () => {
      const ids = [...picked];
      for (let n = 0; n < ids.length; n += 100) check(await app.db.from('folder_items').delete().eq('folder_id', here.id).in('item_id', ids.slice(n, n + 100)));
      return `Aus „${here.name}“ herausgenommen`;
    }));
    list.push(el('h3', '', 'Tauschliste'));
    if (some.some(i => i.quantity > 1)) list.push(action('Doppelte vormerken, je eine behalten', trade(1, 'Doppelte zum Tauschen vorgemerkt')));
    list.push(action('Alle Exemplare vormerken', trade(0, 'Zum Tauschen vorgemerkt')));
    if (some.some(i => i.trade_quantity)) list.push(action('Von der Tauschliste nehmen', trade(2147483647, 'Von der Tauschliste genommen')));
    $('assign-title').textContent = `${some.length} ${some.length === 1 ? 'Eintrag' : 'Einträge'} einsortieren`;
    $('assign-error').textContent = ''; $('assign-list').replaceChildren(...list);
    if (!$('assign').open) $('assign').showModal();
  };
  async function apply(run) {
    const buttons = $('assign-list').querySelectorAll('button'); buttons.forEach(b => { b.disabled = true; });
    try { const text = await run(); $('assign').close(); stopPicking(); app.toast(text); await app.refresh(); }
    catch (err) { $('assign-error').textContent = message(err); buttons.forEach(b => { b.disabled = false; }); }
  }

  // --- Bereich „Ordner und Tausch“ im Kartenfenster ---
  function drawCardSummary() {
    const names = folders.filter(f => cardFolders().has(f.id)).map(f => f.name), n = Number($('trade-quantity').value);
    if (n) names.push(`${n} zum Tauschen`);
    $('order-summary').textContent = names.length ? `Ordner und Tausch: ${names.join(', ')}` : 'Ordner und Tausch';
  }
  const cardFolders = () => new Set([...$('card-folders').querySelectorAll('input:checked')].map(i => i.value));
  function fillCard(existing) {
    $('order').hidden = !ready; $('order').open = false; $('wish-open').hidden = !ready || !!existing;
    $('trade-quantity').value = existing?.trade_quantity || 0;
    drawCardFolders(existing ? existing.folders : new Set(folder() ? [scope] : []));
  }
  function drawCardFolders(chosen) {
    const add = el('button', 'plain', '+ Neuer Ordner'); add.type = 'button';
    add.onclick = () => { const keep = cardFolders(); editFolder(null, f => drawCardFolders(keep.add(f.id))); };
    $('card-folders').replaceChildren(...folders.map(f => {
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
    $('wish-variant').value = wish?.variant_key || '';
    $('wish-price').value = wish?.max_price != null ? (wish.max_price / 100).toFixed(2).replace('.', ',') : ''; $('wish-note').value = wish?.note || '';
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
    load, reset, home: () => setScope('all'), source, units, drawScopes, fillCard, sameFolders, tradeQuantity, saveFolders, openWish, wishesFor, met, fulfil, toggle,
    leave() { if (picking) { stopPicking(); app.redraw(); } },
    folderList: () => folders,
    async putInFolder(id, items) { if (id && items.length) check(await app.db.from('folder_items').upsert(items.map(i => ({ folder_id: id, item_id: i })), { onConflict: 'folder_id,item_id', ignoreDuplicates: true })); },
    folderNames: i => folders.filter(f => i.folders.has(f.id)).map(f => f.name),
    get wishes() { return wishes; }, get wishing() { return scope === 'wish'; }, get scope() { return scope; }, cardFolders, get picking() { return picking; },
    get ready() { return ready; }, isPicked: i => picked.has(i.id), setShown(list) { shown = list; },
  };
}
