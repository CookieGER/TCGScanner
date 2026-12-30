import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=1';
import { initScan } from './scan.js?v=1';
import { initTrend } from './verlauf.js?v=1';
import { initOrder } from './ordnung.js?v=2';
import { initBackup } from './sicherung.js?v=1';

const $ = id => document.getElementById(id);
const PAGE = 60, CONDITIONS = { MT: 'Mint', NM: 'Near Mint', EX: 'Excellent', GD: 'Good', LP: 'Light Played', PL: 'Played', PO: 'Poor' };
const FINISH = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse Holo' };
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const money = c => c == null ? 'kein Preis' : eur.format(c / 100);
const plain = t => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u0307\u0309-\u036f]/g, '').normalize('NFC');  // Umlaute bleiben
const cards = n => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Karte' : 'Karten'}`;
const numberOf = c => c.number + (c.official_count ? '/' + c.official_count : '');

function el(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }
const message = e => !navigator.onLine || /fetch|network|load failed/i.test(e?.message || '') ? 'Keine Verbindung. Prüfe dein Internet und versuche es noch einmal.' : `Das hat nicht geklappt: ${e?.message || e}`;
const check = ({ data, error }) => { if (error) throw error; return data; };
let toastTimer;
function toast(t) { $('toast').textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 3000); }

let db, user = null, items = [], sets = [];

// --- Anmeldung ---------------------------------------------------------------

if (SUPABASE_URL && SUPABASE_KEY) {
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  // Innerhalb des Rückrufs darf supabase-js nicht erneut aufgerufen werden, daher setTimeout.
  db.auth.onAuthStateChange((_event, session) => setTimeout(() => enter(session?.user || null)));
} else {
  $('login').hidden = false; $('login-error').textContent = 'Die Datenbank ist noch nicht verbunden.';
  $('login-form').querySelector('button').disabled = true;
}

async function enter(next) {
  if (next && next.id === user?.id) return;
  user = next; items = []; sets = []; order.reset();
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  $('login').hidden = !!user; $('app').hidden = !user;
  $('query').value = ''; $('filter').value = ''; $('set-filter').replaceChildren(); $('sort').value = 'new'; $('show-filter').value = ''; $('rarity-filter').replaceChildren(); $('filters').hidden = true; $('filter-open').setAttribute('aria-expanded', 'false');
  $('results').replaceChildren(); $('binder').replaceChildren(); $('sets').replaceChildren();
  $('worth').textContent = '–'; $('worth-note').textContent = ''; $('empty').hidden = true; trend.load([]);
  if (!user) return;
  $('password').value = ''; $('who').textContent = user.email; tab('collection');
  await refresh();
}

$('login-form').onsubmit = async e => {
  e.preventDefault(); const b = e.submitter || $('login-form').querySelector('button');
  b.disabled = true; $('login-error').textContent = '';
  try {
    const { error } = await db.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
    if (error) $('login-error').textContent = error.code === 'invalid_credentials' ? 'E-Mail oder Passwort stimmt nicht.' : message(error);
  } catch (err) { $('login-error').textContent = message(err); }
  b.disabled = false;
};
$('account').onclick = () => { $('password-note').textContent = ''; $('new-password').value = ''; $('account-dialog').showModal(); };
$('logout').onclick = () => db.auth.signOut({ scope: 'local' });
$('password-form').onsubmit = async e => {
  e.preventDefault(); $('password-note').textContent = '';
  const { error } = await db.auth.updateUser({ password: $('new-password').value });
  $('password-note').textContent = !error ? 'Passwort geändert.' : error.code === 'same_password' ? 'Das ist bereits dein Passwort.'
    : error.code === 'weak_password' ? 'Das Passwort ist zu einfach. Nimm ein längeres.'
      : error.code === 'reauthentication_needed' ? 'Melde dich ab und wieder an, dann kannst du es ändern.' : message(error);
  if (!error) $('new-password').value = '';
};
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', e => { if (e.target === d && e.clientY < d.getBoundingClientRect().top) d.close(); });

// --- Sammlung ----------------------------------------------------------------

async function refresh() {
  const owner = user?.id;
  try {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const part = check(await db.from('collection_view').select('*').order('created_at', { ascending: false }).order('id').range(from, from + 999));
      all.push(...part); if (part.length < 1000) break;
    }
    const arrange = await order.load(all);
    const loaded = sets.length ? sets : check(await db.from('sets').select('id,release_date,total_count,official_count,set_texts(name,series_name,lang)').order('release_date', { ascending: false, nullsFirst: false }))
      .map(s => ({ ...s, ...(s.set_texts.find(t => t.lang === 'de') || s.set_texts[0] || { name: s.id }) }));
    if (owner !== user?.id) return;
    items = all; sets = loaded; arrange();
    drawCollection(); trend.load(items); if (!$('query').value.trim() && !openSet) drawSets(); markOwned();
  } catch (e) {
    if (owner !== user?.id) return;
    $('worth-note').textContent = message(e);
  }
}

const SORT = {
  new: (a, b) => b.created_at.localeCompare(a.created_at),
  value: (a, b) => (b.price ?? -1) * b.quantity - (a.price ?? -1) * a.quantity,
  name: (a, b) => collator.compare(a.name, b.name),
  set: (a, b) => (b.release_date || '').localeCompare(a.release_date || '') || collator.compare(a.set_id, b.set_id) || (a.sort_number ?? 1e9) - (b.sort_number ?? 1e9) || collator.compare(a.number, b.number),
  dex: (a, b) => (a.dex_ids[0] ?? 1e9) - (b.dex_ids[0] ?? 1e9) || collator.compare(a.name, b.name),
};
const SHOW = {
  double: i => sum(items.filter(o => o.card_id === i.card_id && o.variant_key === i.variant_key && o.lang === i.lang), o => o.quantity) > 1,
  loose: i => !i.folders.size, unpriced: i => i.price == null,
};
const sum = (list, f) => list.reduce((n, i) => n + f(i), 0);

function drawCollection() {
  const count = sum(items, i => i.quantity), unpriced = sum(items.filter(i => i.price == null), i => i.quantity);
  const day = items.map(i => i.price_day).filter(Boolean).sort().at(-1);
  $('worth').textContent = eur.format(sum(items, i => (i.price || 0) * i.quantity) / 100);
  $('worth-note').textContent = !count ? '' : `${cards(count)}${unpriced ? `, ${unpriced} davon ohne Preis` : ''}${day ? `. Preise vom ${new Date(day + 'T12:00').toLocaleDateString('de-DE')}` : ''}`;
  order.drawScopes();
  const source = order.source(), wishing = order.wishing;
  $('trend').hidden = source !== items;  // Die Kurve gilt für die ganze Sammlung, nicht für Ordner und Listen.
  $('empty').hidden = !!count || !!source.length || wishing; $('tools').hidden = !source.length; $('show-filter').hidden = wishing;

  fillFilter('set-filter', 'Alle Sets', new Map(source.map(i => [i.set_id, i.set_name || i.set_id])));
  fillFilter('rarity-filter', 'Jede Seltenheit', new Map(source.filter(i => i.rarity).map(i => [i.rarity, i.rarity])));

  const words = plain($('filter').value).split(/\s+/).filter(Boolean), set = $('set-filter').value, rarity = $('rarity-filter').value, only = wishing ? '' : $('show-filter').value;
  const shown = source.filter(i => (!set || i.set_id === set) && (!rarity || i.rarity === rarity) && (!only || SHOW[only](i)) && words.every(w =>
    plain(`${i.name} ${i.set_name} ${numberOf(i)} ${variantName(i)} ${i.rarity || ''} ${i.note || ''}`).includes(w))).sort(SORT[$('sort').value]);
  order.setShown(shown);
  const active = [set, rarity, only].filter(Boolean).length; $('filter-open').textContent = active ? `Filter (${active})` : 'Filter';
  const total = `${cards(sum(shown, order.units))}, ${eur.format(sum(shown, i => (i.price || 0) * order.units(i)) / 100)}`;
  $('filtered').textContent = !source.length || source === items && !(words.length || set || rarity || only) ? '' : shown.length ? total : 'Keine Karte passt dazu.';

  const groups = [];
  for (const i of shown) {
    const title = $('sort').value === 'set' ? i.set_name || i.set_id : '';
    if (!groups.length || groups.at(-1).title !== title) groups.push({ title, list: [] });
    groups.at(-1).list.push(i);
  }
  $('binder').replaceChildren(...groups.flatMap(g => {
    const pages = [];
    for (let n = 0; n < g.list.length; n += 9) pages.push(el('div', 'page', ...g.list.slice(n, n + 9).map(binderPocket)));
    return g.title ? [el('section', '', el('h2', '', g.title), ...pages)] : pages;
  }));
}
function binderPocket(i) {
  const n = order.units(i), b = pocket(i, n > 1 ? n : 0, ['Normal', ''].includes(variantName(i)) ? numberOf(i) : variantName(i), i.price,
    () => order.picking ? order.toggle(i, b) : i.wish ? openCard(i, null, i) : openCard(i, i));
  if (order.picking) b.setAttribute('aria-pressed', String(order.isPicked(i)));
  if (i.wish && i.max_price != null) b.append(el('span', order.met(i) ? 'target met' : 'target', `${order.met(i) ? 'Erreicht: ' : 'bis '}${money(i.max_price)}`));
  return b;
}
function fillFilter(id, all, options) {
  const chosen = $(id).value;
  $(id).replaceChildren(new Option(all, ''), ...[...options].sort((a, b) => collator.compare(a[1], b[1])).map(([v, n]) => new Option(n, v)));
  $(id).value = options.has(chosen) ? chosen : '';
}
for (const id of ['filter', 'sort', 'set-filter', 'rarity-filter', 'show-filter']) $(id).addEventListener('input', drawCollection);

$('filter-open').onclick = () => { const open = $('filters').hidden; $('filters').hidden = !open; $('filter-open').setAttribute('aria-expanded', String(open)); };

function face(c, size = 'low') {
  const f = el('div', 'face'), fallback = () => f.replaceChildren(el('span', '', c.name));
  if (!c.image_url) fallback();
  else { const i = new Image(); i.loading = 'lazy'; i.decoding = 'async'; i.alt = ''; i.onerror = fallback; i.src = `${c.image_url}/${size}.webp`; f.append(i); }
  return f;
}
function pocket(c, quantity, sub, price, onclick) {
  const b = el('button', 'pocket', face(c), el('span', 'name', c.name), el('span', 'sub', sub), ...(price === undefined ? [] : [el('span', 'price', money(price))]));
  b.type = 'button'; b.dataset.card = c.card_id; if (quantity) b.append(badge(quantity)); b.onclick = onclick; return b;
}
function badge(n) { const s = el('span', 'count', String(n)); s.setAttribute('aria-label', `${n} in der Sammlung`); return s; }

function variantName(v) {
  if (!v.finish) return '';
  const parts = [FINISH[v.finish] || v.finish];
  if (v.foil) parts.push(v.foil + '-Folie');
  if (v.subtype) parts.push(v.subtype);
  parts.push(...(v.stamps || []));
  if (v.size && v.size !== 'Standard') parts.push(v.size);
  return parts.join(', ');
}

// --- Suche und Sets ----------------------------------------------------------

let openSet = null, haveFilter = '', searchRun = 0, found = [], searchTimer;
const ownedCount = id => sum(items.filter(i => i.card_id === id), i => i.quantity);

function tab(name) {
  if (name !== 'collection') order.leave();
  $('view-collection').hidden = name !== 'collection'; $('view-search').hidden = name !== 'search';
  for (const b of $('tabs').children) b.dataset.tab === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  scrollTo(0, 0);
}
$('tabs').onclick = e => { const t = e.target.closest('[data-tab]')?.dataset.tab; if (t) { if (t === 'search') resetSearch(); tab(t); } };
$('empty-add').onclick = () => { resetSearch(); tab('search'); $('query').focus(); };
$('set-back').onclick = () => { resetSearch(); scrollTo(0, 0); };
function resetSearch() { openSet = null; haveFilter = ''; $('query').value = ''; search(); }

$('query').oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(search, 250); };
$('query').onkeydown = e => { if (e.key === 'Enter') { $('query').blur(); clearTimeout(searchTimer); search(); } };
$('more').onclick = () => search(true);

async function search(more = false) {
  const q = $('query').value.trim(), run = ++searchRun;
  $('search-title').textContent = openSet ? openSet.name : 'Karten suchen'; $('set-back').hidden = !openSet;
  $('have').hidden = !openSet;
  if (!q && !openSet) { found = []; $('results').replaceChildren(); $('more').hidden = true; $('search-note').textContent = ''; drawSets(); return; }
  $('sets').replaceChildren(); $('more').disabled = true;
  if (!more) $('search-note').textContent = 'Suche läuft …';
  try {
    if (openSet) return await searchSet(q, run);
    const part = check(await db.rpc('search_cards', { p_query: q, p_set_id: openSet?.id ?? null, p_limit: PAGE + 1, p_offset: more ? found.length : 0 }));
    if (run !== searchRun) return;
    const fresh = part.slice(0, PAGE); found = more ? [...found, ...fresh] : fresh;
    const nodes = fresh.map(c => pocket(c, ownedCount(c.card_id), `${numberOf(c)} ${c.set_name}`, c.price, () => openCard(c)));
    more ? $('results').append(...nodes) : $('results').replaceChildren(...nodes);
    $('more').hidden = part.length <= PAGE;
    $('search-note').textContent = found.length ? '' : 'Nichts gefunden. Versuche nur den Namen oder nur die Nummer, z. B. 4/102.';
  } catch (e) { if (run === searchRun) $('search-note').textContent = message(e); }
  if (run === searchRun) $('more').disabled = false;
}

// Ein Set kommt vollständig, damit sich „Fehlt“ und der Fortschritt berechnen lassen.
async function searchSet(q, run) {
  const all = [];
  for (;;) {
    const part = check(await db.rpc('search_cards', { p_query: q, p_set_id: openSet.id, p_limit: 200, p_offset: all.length }));
    if (run !== searchRun) return;
    all.push(...part); if (part.length < 200) break;
  }
  found = all; $('more').hidden = true; drawSet();
}
function drawSet() {
  const owned = new Set(items.map(i => i.card_id)), have = found.filter(c => owned.has(c.card_id)), missing = found.filter(c => !owned.has(c.card_id));
  const list = haveFilter === 'have' ? have : haveFilter === 'missing' ? missing : found;
  for (const b of $('have').children) b.setAttribute('aria-pressed', String(b.dataset.have === haveFilter));
  $('results').replaceChildren(...list.map(c => {
    const b = pocket(c, ownedCount(c.card_id), numberOf(c), c.price, () => openCard(c));
    b.classList.toggle('missing', !owned.has(c.card_id)); return b;
  }));
  $('search-note').textContent = !found.length ? 'Nichts gefunden. Versuche nur den Namen oder nur die Nummer, z. B. 4/102.'
    : `${have.length} von ${found.length} gesammelt${missing.length ? `. Die fehlenden kosten zusammen etwa ${eur.format(sum(missing, c => c.price || 0) / 100)}` : ''}`;
}
$('have').onclick = e => { const b = e.target.closest('[data-have]'); if (b) { haveFilter = b.dataset.have; if (found.length) drawSet(); } };

function drawSets() {
  const have = new Map();
  for (const i of items) have.set(i.set_id, (have.get(i.set_id) || new Set()).add(i.card_id));
  const series = new Map();
  for (const s of sets) { const k = s.series_name || 'Weitere'; series.set(k, [...(series.get(k) || []), s]); }
  $('sets').replaceChildren(...[...series].map(([name, list]) => el('section', '', el('h2', '', name), ...list.map(s => {
    const n = have.get(s.id)?.size || 0, total = s.total_count || s.official_count || 0;
    const b = el('button', 'set', el('b', '', s.name), el('span', '', n ? `${n} von ${total}` : String(total)));
    if (n && total) { const p = el('progress'); p.max = total; p.value = n; p.setAttribute('aria-label', 'Gesammelt'); b.append(p); }
    b.onclick = () => { openSet = s; haveFilter = ''; $('query').value = ''; search(); scrollTo(0, 0); }; return b;
  }))));
}
function markOwned() {
  if (openSet) { if (found.length) drawSet(); return; }
  for (const b of $('results').children) { b.querySelector('.count')?.remove(); const n = ownedCount(b.dataset.card); if (n) b.append(badge(n)); }
}

// --- Karte hinzufügen oder ändern --------------------------------------------

let card = null, item = null, variants = [];
$('condition').append(...Object.entries(CONDITIONS).map(([k, n]) => new Option(n, k)));

async function openCard(c, existing = null, wish = null) {
  card = c; item = existing; variants = [];
  $('card-name').textContent = c.name; $('card-image').replaceChildren(face(c, 'high'));
  $('card-set').textContent = `${c.set_name || c.set_id} ${numberOf(c)}${c.rarity ? ', ' + c.rarity : ''}`;
  const others = items.filter(i => i.card_id === c.card_id && i.id !== existing?.id);
  $('card-owned').textContent = others.length ? `${existing ? 'Außerdem' : 'Schon'} in deiner Sammlung: ${others.map(i => `${i.quantity}× ${variantName(i)}`).join('; ')}` : '';
  $('quantity').value = existing?.quantity ?? 1; $('condition').value = existing?.condition ?? 'NM';
  $('purchase-price').value = existing?.purchase_price != null ? (existing.purchase_price / 100).toFixed(2).replace('.', ',') : '';
  $('purchase-date').value = existing?.purchase_date ?? ''; $('note').value = existing?.note ?? '';
  $('extra').open = !!(existing && (existing.purchase_price != null || existing.purchase_date || existing.note));
  $('save').textContent = existing ? 'Änderungen speichern' : 'Zur Sammlung hinzufügen'; $('save').disabled = true;
  $('remove').hidden = !existing; $('remove').textContent = 'Aus der Sammlung entfernen'; $('remove').dataset.armed = '';
  order.fillCard(existing);
  const wished = wish || order.wishesFor(c)[0]; $('wish-open').disabled = true;
  $('wish-open').textContent = wished ? 'Wunsch bearbeiten' : 'Auf die Wunschliste'; $('wish-open').onclick = () => order.openWish(c, variants, wished);
  $('card-other').hidden = true; $('card-error').textContent = ''; $('card-prices').replaceChildren(); trend.clearCard(); $('variants').lastElementChild.replaceChildren();
  $('card').showModal(); $('card').scrollTop = 0;
  try {
    const [vs, ps] = (await Promise.all([db.from('card_variants').select('*').eq('card_id', c.card_id), db.from('variant_prices').select('*').eq('card_id', c.card_id)])).map(check);
    if (card !== c) return;
    const finishes = ['normal', 'holo', 'reverse'], preset = existing?.variant_key ?? wish?.variant_key, simple = v => (v.price?.price == null ? 100 : 0) + ((v.subtype || 'unbegrenzt') !== 'unbegrenzt' ? 10 : 0) + v.stamps.length + (v.foil ? 1 : 0) + (v.size && v.size !== 'Standard' ? 1 : 0);
    variants = vs.map(v => ({ ...v, price: ps.find(p => p.variant_key === v.variant_key) }))
      .sort((a, b) => simple(a) - simple(b) || finishes.indexOf(a.finish) - finishes.indexOf(b.finish) || collator.compare(variantName(a), variantName(b)));
    if (!variants.length) throw new Error('Zu dieser Karte fehlt die Ausführung in der Datenbank.');
    $('variants').lastElementChild.replaceChildren(...variants.map((v, n) => {
      const r = el('input'); r.type = 'radio'; r.name = 'variant'; r.value = v.variant_key; r.checked = preset ? v.variant_key === preset : n === 0; r.onchange = drawPrices;
      return el('label', 'variant', r, el('span', '', variantName(v)), el('span', '', money(v.price?.price)));
    }));
    drawPrices(); $('save').disabled = $('wish-open').disabled = false;
  } catch (e) { if (card === c) $('card-error').textContent = message(e); }
}
const chosenVariant = () => variants.find(v => v.variant_key === $('card-form').elements.variant?.value) ?? variants.find(v => v.variant_key === document.querySelector('[name=variant]:checked')?.value);

function drawPrices() {
  const p = chosenVariant()?.price, rows = p?.price == null ? [['Preis', 'Für diese Ausführung gibt es keinen Preis.']] : [[p.price === p.trend ? 'Trend' : 'Schnitt 30 Tage', money(p.price), 'big']];
  if (p?.low) rows.push(['Ab', money(p.low)]);
  if (p?.avg30 && p.price === p.trend) rows.push(['Schnitt 30 Tage', money(p.avg30)]);
  if (item?.purchase_price != null && p?.price != null) {
    const d = p.price - item.purchase_price; rows.push(['Seit Kauf', (d > 0 ? '+' : '') + money(d)]);
  }
  $('card-prices').replaceChildren(...rows.flatMap(([a, b, cls]) => [el('dt', '', a), el('dd', cls || '', b)]));
  trend.card(card, chosenVariant());
}

const step = d => { $('quantity').value = Math.max(1, (parseInt($('quantity').value, 10) || 0) + d); };
$('minus').onclick = () => step(-1); $('plus').onclick = () => step(1);

// "1.234,50", "12,5" und "12.50" ergeben Cent, alles andere NaN.
function cents(t) {
  t = t.replace(/[\s€]/g, ''); if (!t) return null;
  if (t.includes(',')) t = t.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replaceAll('.', '');
  return /^\d{1,7}(\.\d{0,2})?$/.test(t) ? Math.round(parseFloat(t) * 100) : NaN;
}

$('card-form').onsubmit = async e => {
  e.preventDefault();
  const price = cents($('purchase-price').value), quantity = Number($('quantity').value);
  $('card-error').textContent = !Number.isInteger(quantity) || quantity < 1 || quantity > 99999 ? 'Die Anzahl muss mindestens 1 sein.' : Number.isNaN(price) ? 'Schreibe den Kaufpreis so: 12,50' : '';
  // Weniger Exemplare als bisher: Die unveränderte Tauschzahl sinkt mit.
  if (item?.trade_quantity > quantity && Number($('trade-quantity').value) === item.trade_quantity) $('trade-quantity').value = quantity;
  const trade = order.tradeQuantity(quantity);
  if (!$('card-error').textContent && Number.isNaN(trade)) { $('order').open = true; $('card-error').textContent = 'Zum Tauschen kannst du höchstens so viele Karten vormerken, wie du hast.'; }
  if ($('card-error').textContent) return;
  const v = chosenVariant(), row = {
    card_id: card.card_id, variant_key: v.variant_key, quantity, condition: $('condition').value,
    purchase_price: price, purchase_date: $('purchase-date').value || null, note: $('note').value.trim() || null,
  };
  const same = items.find(i => i.id !== item?.id && ['card_id', 'variant_key', 'condition', 'purchase_price', 'purchase_date', 'note'].every(k => i[k] === row[k]) && order.sameFolders(i));
  if (order.ready) row.trade_quantity = trade;
  $('save').disabled = true;
  try {
    const table = db.from('collection_items');
    // select() macht sichtbar, wenn der Eintrag inzwischen auf einem anderen Gerät gelöscht wurde.
    const saved = check(item ? await table.update(row).eq('id', item.id).select('id')
      : same ? await table.update({ quantity: same.quantity + quantity, ...(trade && { trade_quantity: same.trade_quantity + trade }) }).eq('id', same.id).select('id')
        : await table.insert(row).select('id'));
    if (!saved.length) throw new Error('Der Eintrag ist nicht mehr vorhanden.');
    const isNew = !item;
    if (item || !same) {
      // Scheitert erst das Einsortieren, ändert ein zweiter Versuch den Eintrag, statt ihn doppelt anzulegen.
      const before = item?.folders; item ||= { ...row, id: saved[0].id, folders: new Set() };
      await order.saveFolders(item.id, before);
    }
    const granted = isNew && await order.fulfil(card, v.variant_key).catch(() => false);
    $('card').close();
    const text = !isNew ? 'Gespeichert' : `${quantity > 1 ? quantity + '× ' : ''}${card.name} hinzugefügt${granted ? ' und von der Wunschliste genommen' : ''}`;
    if (!scan.saved(text, quantity)) toast(text);
  } catch (err) { $('card-error').textContent = message(err); }
  $('save').disabled = false; await refresh();
};
$('remove').onclick = async () => {
  if (!$('remove').dataset.armed) { $('remove').dataset.armed = '1'; $('remove').textContent = `Wirklich entfernen? (${cards(item.quantity)})`; return; }
  $('remove').disabled = true;
  try { check(await db.from('collection_items').delete().eq('id', item.id)); $('card').close(); toast(`${card.name} entfernt`); }
  catch (e) { $('card-error').textContent = message(e); }
  $('remove').disabled = false; await refresh();
};

// --- Preisentwicklung --------------------------------------------------------

const trend = initTrend({ rpc: async (name, args) => check(await db.rpc(name, args)), el, money, face, openCard, variantName, numberOf, message });

// --- Ordnung und Scannen ------------------------------------------------------------------

const order = initOrder({
  get db() { return db; }, items: () => items, el, check, message, money, cents, toast, variantName, numberOf, refresh, redraw: drawCollection,
});
initBackup({
  get db() { return db; }, items: () => items, sets: () => sets, userId: () => user.id, el, check, message, cards, toast, variantName, numberOf, face, refresh, folderNames: order.folderNames, wishesFor: order.wishesFor,
});
const scan = initScan({ openCard, pocket, el, ownedCount, numberOf });
$('scan-open').onclick = $('empty-scan').onclick = scan.open;

// Nach längerer Pause neu laden, damit Preise und Änderungen vom anderen Gerät ankommen.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (user && !document.querySelector('dialog[open]') && Date.now() - hiddenAt > 300000) refresh();
});
