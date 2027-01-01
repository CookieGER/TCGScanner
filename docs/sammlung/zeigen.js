// Öffentliche Ansicht einer Sammlung (zeigen.html#<Kennwort>), ohne Anmeldung und nur zum Ansehen.
// Lädt die App absichtlich nicht mit: Die Seite kennt nur, was shared_collection herausgibt, auch wenn der Besucher selbst angemeldet ist.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=1';
import { FINISH, numberOf, pictureUrl } from './spiele.js?v=6';
import { stampName } from './stempel.js?v=1';
import { initSheets } from './fenster.js?v=4';
import { initZoom } from './gross.js?v=3';
import { foilOf } from './neigen.js?v=2';

const $ = id => document.getElementById(id);
const CONDITIONS = { MT: 'Mint', NM: 'Near Mint', EX: 'Excellent', GD: 'Good', LP: 'Light Played', PL: 'Played', PO: 'Poor' };
const LANGS = { de: 'Deutsch', en: 'Englisch', ja: 'Japanisch' };
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const money = c => c == null ? 'kein Preis' : eur.format(c / 100);
const cards = n => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Karte' : 'Karten'}`;
const plain = t => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u0307\u0309-\u036f]/g, '').normalize('NFC');
function el(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }

const translation = c => c.lang === 'ja' && c.other_names?.[0] || '', title = c => translation(c) || c.name;
const setName = c => (c.lang === 'ja' && c.abbreviation ? c.abbreviation + ' ' : '') + (c.set_name || c.set_id);
const variantName = v => !v.finish ? '' : [FINISH[v.finish] || v.finish, v.foil && v.foil + '-Folie', v.subtype, ...(v.stamps || []).map(stampName), v.size !== 'Standard' && v.size].filter(Boolean).join(', ');

let data = null, scope = 'all', run = 0;
const units = i => scope === 'wish' ? 1 : scope === 'trade' ? i.trade_quantity : i.quantity;
const source = () => scope === 'wish' ? data.wishes : scope === 'trade' ? data.items.filter(i => i.trade_quantity) : data.items;
const count = list => list.reduce((n, i) => n + units(i), 0), worth = list => list.reduce((n, i) => n + (i.price || 0) * units(i), 0);

async function load() {
  const mine = ++run, token = location.hash.slice(1);
  data = null; scope = 'all'; $('card').close(); $('filter').value = ''; $('binder').replaceChildren(); $('filtered').textContent = '';
  $('scopes').hidden = $('shown-tools').hidden = $('shown-foot').hidden = $('again').hidden = true;
  $('shown-title').textContent = document.title = 'Kartensammlung'; $('shown-sum').textContent = 'Karten werden geladen …';
  let next;
  try {
    const r = !token ? null : await fetch(`${SUPABASE_URL}/rest/v1/rpc/shared_collection`, {
      method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_token: token }), cache: 'no-store' });
    if (r && !r.ok) throw new Error(`HTTP ${r.status}`);
    next = r && await r.json();
  } catch {
    if (mine !== run) return;
    $('shown-sum').textContent = 'Die Sammlung lässt sich gerade nicht laden. Prüfe dein Internet und versuche es noch einmal.'; $('again').hidden = false; return;
  }
  if (mine !== run) return;
  if (!next) { $('shown-title').textContent = 'Link nicht gültig'; $('shown-sum').textContent = 'Der Link wurde abgeschaltet oder ist unvollständig. Frag am besten bei der Person nach, von der du ihn hast.'; return; }
  data = next;
  if (data.name) $('shown-title').textContent = document.title = `Sammlung von ${data.name}`;
  $('shown-sum').textContent = data.items.length ? `${cards(count(data.items))}${data.show_prices ? `, Wert ${money(worth(data.items))}` : ''}` : 'Hier sind noch keine Karten eingetragen.';
  const has = { all: true, trade: data.items.some(i => i.trade_quantity), wish: data.wishes.length > 0 };
  for (const b of $('scopes').children) b.hidden = !has[b.dataset.scope];
  $('scopes').hidden = !has.trade && !has.wish; $('shown-tools').hidden = !data.items.length && !has.wish;
  const byValue = $('sort').querySelector('[value=value]'); byValue.hidden = byValue.disabled = !data.show_prices;
  $('sort').value = data.show_prices ? 'value' : 'set';
  $('shown-foot').hidden = false;
  $('shown-prices').textContent = data.price_day ? `Preise: Cardmarket-Trend vom ${new Date(data.price_day + 'T12:00').toLocaleDateString('de-DE')}, für alle Zustände gleich.` : '';
  draw();
}

const bySet = (a, b) => (b.release_date || '').localeCompare(a.release_date || '') || collator.compare(a.set_id, b.set_id) || (a.sort_number ?? 1e9) - (b.sort_number ?? 1e9) || collator.compare(a.number, b.number);
const SORT = { set: bySet, name: (a, b) => collator.compare(title(a), title(b)) || bySet(a, b), value: (a, b) => (b.price ?? -1) * units(b) - (a.price ?? -1) * units(a) || bySet(a, b) };
const texts = new WeakMap();
function matches(i, wanted) {
  if (!texts.has(i)) texts.set(i, plain(`${i.name} ${(i.other_names || []).join(' ')} ${setName(i)} ${i.abbreviation || ''} ${numberOf(i)} ${variantName(i)} ${i.rarity || ''}`));
  return wanted.every(w => texts.get(i).includes(w));
}
function draw() {
  if (!data) return;
  const wanted = plain($('filter').value).split(/\s+/).filter(Boolean), sort = $('sort').value;
  for (const b of $('scopes').children) b.setAttribute('aria-pressed', String(b.dataset.scope === scope));
  const all = source(), shown = all.filter(i => matches(i, wanted)).sort(SORT[sort]);
  $('filtered').textContent = all.length && !shown.length ? 'Keine Karte passt dazu.' : scope !== 'all' || wanted.length ? `${cards(count(shown))}${data.show_prices ? `, ${money(worth(shown))}` : ''}` : '';
  const groups = [];
  for (const i of shown) {
    const name = sort === 'set' ? setName(i) : '';
    if (!groups.length || groups.at(-1).name !== name) groups.push({ name, list: [] });
    groups.at(-1).list.push(i);
  }
  $('binder').replaceChildren(...groups.flatMap(g => {
    const pages = []; for (let n = 0; n < g.list.length; n += 9) pages.push(el('div', 'page', ...g.list.slice(n, n + 9).map(pocket)));
    return g.name ? [el('section', pages.length > 1 ? 'wide' : '', el('h2', '', g.name), ...pages)] : pages;
  }));
}
function face(c, size) {
  const f = el('div', 'face'), fallback = () => f.replaceChildren(el('span', '', c.name), ...(translation(c) ? [el('span', '', translation(c))] : []));
  if (!c.image_url || /^(ygo|pkm):/.test(c.image_url)) fallback();   // diese Bilder sehen nur Angemeldete
  else { const i = new Image(); i.loading = 'lazy'; i.decoding = 'async'; i.alt = ''; i.onerror = fallback; i.src = pictureUrl(c.image_url, size); f.append(i); }
  return f;
}
function pocket(c) {
  const v = variantName(c), n = units(c);
  const b = el('button', 'pocket', face(c, 'low'), el('span', 'name', title(c)), el('span', 'sub', ['Normal', ''].includes(v) ? numberOf(c) : v), ...(data.show_prices ? [el('span', 'price', money(c.price))] : []));
  if (c.lang !== 'de') { const t = el('span', 'lang', c.lang.toUpperCase()); t.setAttribute('aria-label', LANGS[c.lang] || c.lang); b.append(t); }
  if (n > 1) { const s = el('span', 'count', String(n)); s.setAttribute('aria-label', `${n} Stück`); b.append(s); }
  b.type = 'button'; b.onclick = () => openCard(c); return b;
}
let shownCard = {};
function openCard(c) {
  shownCard = c;
  const wish = scope === 'wish';
  const facts = [['Set', setName(c)], ['Nummer', numberOf(c)], ['Seltenheit', c.rarity], ['Sprache', LANGS[c.lang] || c.lang], ['Ausführung', variantName(c) || 'egal'],
    ['Zustand', CONDITIONS[c.condition]], ['Anzahl', !wish && c.quantity], ['Davon zum Tauschen', !wish && c.trade_quantity], ['Preis je Karte', data.show_prices && money(c.price)]];
  $('card-name').textContent = title(c); $('shown-image').replaceChildren(face(c, 'high'));
  $('card-facts').replaceChildren(...facts.filter(f => f[1]).flatMap(([k, v]) => [el('dt', '', k), el('dd', '', String(v))]));
  $('card').showModal(); $('card').scrollTop = 0;
}

$('scopes').onclick = e => { const next = e.target.closest('[data-scope]')?.dataset.scope; if (next) { scope = next; $('filter').value = ''; draw(); } };
let timer; $('filter').oninput = () => { clearTimeout(timer); timer = setTimeout(draw, 120); };
$('filter').onkeydown = e => { if (e.key === 'Enter') $('filter').blur(); };
$('sort').onchange = draw; $('again').onclick = load;
$('card-close').onclick = () => $('card').close();
$('card').addEventListener('click', e => { if (e.target === $('card') && e.clientY < $('card').getBoundingClientRect().top) $('card').close(); });
initSheets(); initZoom($('shown-image'), () => $('card-name').textContent, () => foilOf(shownCard, shownCard));
addEventListener('hashchange', load);
load();
