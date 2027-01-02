import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=1';
import { initScan } from './scan.js?v=23';
import { initTrend } from './verlauf.js?v=10';
import { initOrder } from './ordnung.js?v=23';
import { initBackup } from './sicherung.js?v=15';
import { initFriends } from './freunde.js?v=18';
import { initDeal } from './tausch.js?v=8';
import { initTrades } from './abschluss.js?v=1';
import { initStats } from './statistik.js?v=3';
import { initShare } from './teilen.js?v=2';
import { initAlarm } from './alarm.js?v=3';
import { initSheets } from './fenster.js?v=4';
import { initZoom } from './gross.js?v=3';
import { foilOf } from './neigen.js?v=2';
import { clearStand, initDevice, readSet, readStand, saveSet, saveStand } from './geraet.js?v=2';
import { initVersions } from './versionen.js?v=60';
import { initCalendar } from './kalender.js?v=8';
import { initDecks } from './decks.js?v=11';
import { initCounter } from './zaehler.js?v=2';
import { artOf, FINISH, FINISHES, gameId, GAMES, LANGS, numberOf, pictureUrl, queryOf, RARITIES, splitOf } from './spiele.js?v=6';
import { flag } from './fahnen.js?v=1';
import { stampName } from './stempel.js?v=1';
import { isPrivate, showLater, usePictures } from './bilder.js?v=4';
import { initProfile, portrait } from './profil.js?v=7';
import { initSetBinders } from './setbinder.js?v=17';
import { initSealed } from './versiegelt.js?v=4';
import { initCounterpart } from './gegenstueck.js?v=1';
import { initComputer } from './computer.js?v=2';
import { artistId, artistNames, artistsOf, drawnBy, initArtists, poolArgs } from './zeichner.js?v=1';

const $ = id => document.getElementById(id);
const PAGE = 60, CONDITIONS = { MT: 'Mint', NM: 'Near Mint', EX: 'Excellent', GD: 'Good', LP: 'Light Played', PL: 'Played', PO: 'Poor' };
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const money = c => c == null ? 'kein Preis' : eur.format(c / 100);
const plain = t => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u0307\u0309-\u036f]/g, '').normalize('NFC');  // Umlaute bleiben
const cards = n => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Karte' : 'Karten'}`;

function el(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }
// TR001: Hinweise zum Tausch, die die Datenbank schon fertig formuliert
const message = e => e?.code === 'TR001' ? e.message : !navigator.onLine || /fetch|network|load failed/i.test(e?.message || e || '') ? 'Keine Verbindung. Prüfe dein Internet und versuche es noch einmal.' : `Das hat nicht geklappt: ${e?.message || e}`;
const check = ({ data, error }) => { if (error) throw error; return data; };
class Hint extends Error {}   // Hinweis für die Person, kein technischer Fehler
let toastTimer;
const clearToast = () => { const box = $('toast'); clearTimeout(toastTimer); box.hidePopover?.(); box.replaceChildren(); box.classList.remove('undo'); };
// Als Popover liegt der Hinweis auch über offenen Fenstern. undo: { label, run, time } stellt einen Knopf dazu.
function toast(t, undo) {
  const box = $('toast'); clearToast(); box.classList.toggle('undo', !!undo); box.append(el('span', '', t));
  if (undo) { const b = el('button', '', undo.label || 'Rückgängig'); b.type = 'button'; b.onclick = () => { clearToast(); undo.run(); }; box.append(b); }
  seatToast(); toastTimer = setTimeout(clearToast, undo ? undo.time || 6000 : 3000);
}
// Hinter einem offenen Fenster ließe sich der Knopf nicht antippen, deshalb zieht der Hinweis in das Fenster um.
function seatToast() {
  const box = $('toast'); if (!box.firstChild) return;
  const home = box.classList.contains('undo') && ($('card').matches(':modal') ? $('card') : [...document.querySelectorAll('dialog')].findLast(d => d.matches(':modal'))) || document.body;
  if (box.parentElement !== home) { box.hidePopover?.(); home.append(box); }
  if (!box.matches(':popover-open')) box.showPopover?.();
  placeToast();
}
// Der Hinweis steht über den Knöpfen am unteren Rand, auch wenn darunter gerade ein Fenster auf- oder zugeht.
// Am Computer reicht das Menü an der Seite von oben bis unten und zählt deshalb nicht.
function placeToast() {
  if (!$('toast').textContent) return;
  const controls = [$('tabs'), ...document.querySelectorAll('dialog[open] .bar, #binder-open[open] #binder-nav')].map(e => e.getBoundingClientRect()).filter(r => r.height && r.top > 0 && r.top < innerHeight).sort((a, b) => b.bottom - a.bottom);
  let edge = innerHeight; for (const r of controls) if (r.bottom > edge - 60) edge = Math.min(edge, r.top);
  $('toast').style.bottom = edge < innerHeight ? `${innerHeight - edge + 10}px` : '';
}
for (const type of ['close', 'transitionend']) document.addEventListener(type, e => { if (e.target.matches?.('dialog')) type === 'close' ? seatToast() : placeToast(); }, true);

// Bei japanischen Karten steht der deutsche oder englische Name dabei.
const translation = c => c.lang === 'ja' && c.other_names?.[0] || '';
const title = c => translation(c) || c.name;
const foreign = c => c.lang === 'en' || c.lang === 'ja' ? `, ${LANGS[c.lang].toLowerCase()}` : '';
const setName = c => (c.lang === 'ja' && c.abbreviation ? c.abbreviation + ' ' : '') + (c.set_name || c.set_id);

let updateReady = false;
let db, user = null, items = [], sets = [], sortBy = 'new', showOnly = '';
try { sortBy = localStorage.getItem('sortierung') || 'new'; } catch { /* privater Modus */ }

// --- Spiel und Sprache der Karten für Suche und Scanner ----------------------

const remembered = (key, known, otherwise) => { try { const v = localStorage.getItem(key); return known[v] ? v : otherwise; } catch { return otherwise; } };
const LAYOUTS = { grid: 'Raster', list: 'Liste', pics: 'Nur Bilder' };
let layout = remembered('sammlung-ansicht', LAYOUTS, 'grid');   // So zeigt die Sammlung ihre Karten
let game = remembered('karten-spiel', GAMES, 'pokemon'), lang = remembered('karten-sprache', LANGS, 'de');
const gameArg = () => game === 'pokemon' ? {} : { p_game: game };   // Pokémon ist die Vorgabe der Datenbank
const example = () => `z. B. ${GAMES[game].examples[lang].split(' ').at(-1)}`;
// Die Angaben eines Sets in der gewählten Sprache. Nicht jede Karte gibt es auf Deutsch, deshalb hat jede ihre Gesamtzahl.
const localSet = s => s.set_texts.filter(t => t.lang === lang).map(t => ({ ...s, ...t, total_count: t.total_count ?? s.total_count }));
const gameSets = () => sets.filter(s => gameId(s.id) === game);
// Ein Spiel steht zur Wahl, sobald der Katalog Sets davon hat.
const playable = () => Object.keys(GAMES).filter(g => sets.some(s => gameId(s.id) === g));
const chips = (cls, options, key) => { const d = el('div', `segments ${cls}`, ...options.map(([v, n]) => { const b = el('button', '', n); b.type = 'button'; b.dataset[key] = v; return b; })); d.setAttribute('role', 'group'); return d; };
for (const l of document.querySelectorAll('.langs')) { const g = chips('games', Object.entries(GAMES).map(([id, x]) => [id, x.name]), 'game'); g.setAttribute('aria-label', 'Kartenspiel'); g.hidden = true; if (l.id === 'pool-langs') $('pool-games').append(g); else l.before(g); }
function setLang(next) {
  lang = GAMES[game].langs.includes(next) ? next : GAMES[game].langs[0]; try { localStorage.setItem('karten-sprache', lang); } catch { /* privater Modus */ }
  for (const b of document.querySelectorAll('.langs [data-lang]')) { b.setAttribute('aria-pressed', b.dataset.lang === lang); b.hidden = !GAMES[game].langs.includes(b.dataset.lang); }
  drawPool(); $('query').placeholder = `z. B. ${GAMES[game].examples[lang]}`; $('hits-query').placeholder = `Nicht dabei? ${$('query').placeholder}`;
}
// Im Scanner stecken Spiel und Sprache in einem Knopf, unter „Suchen“ steht das Spiel in der Überschrift.
function drawPool() {
  for (const b of document.querySelectorAll('.pool-open')) {
    const both = many() && !!b.closest('#scan'); b.firstElementChild.textContent = both ? `${GAMES[game].name} · ${LANGS[lang]}` : LANGS[lang];
    b.setAttribute('aria-label', both ? `Spiel und Sprache ändern, jetzt ${GAMES[game].name}, ${LANGS[lang]}` : `Sprache der Karten ändern, jetzt ${LANGS[lang]}`);
  }
}
function setGame(next) {
  game = next; try { localStorage.setItem('karten-spiel', game); } catch { /* privater Modus */ }
  for (const b of document.querySelectorAll('.games [data-game]')) b.setAttribute('aria-pressed', b.dataset.game === game);
  setLang(lang);
}
function drawGames() {
  const some = myGames(); if (sets.length && !some.includes(game)) setGame(some[0]);
  if (sets.length && view && !(many() && some.includes(view))) keepView('');
  drawPool(); drawHeads();
  for (const g of document.querySelectorAll('.games')) g.hidden = some.length < 2;
  for (const b of document.querySelectorAll('.games [data-game]')) b.hidden = !some.includes(b.dataset.game);
}
for (const b of document.querySelectorAll('.pool-open')) b.onclick = () => {
  const both = many() && !!b.closest('#scan'); $('pool-games').hidden = $('pool-lang').hidden = !both; $('pool-title').textContent = both ? 'Welche Karten?' : 'Sprache der Karten'; $('pool').showModal();
};
// Einen Illustrator gibt es in jeder Sprache, ein Set nicht.
const leaveSet = () => { if (openSet?.artist && openSet.game === game) whole = null; else openSet = null; };
let stale = false;   // Im Scanner gewechselt, die Suche dahinter zeigt noch das andere Spiel
$('scan').addEventListener('close', () => { if (stale) { stale = false; leaveSet(); search(); } });
const switched = () => { if ($('scan').open) { stale = true; scan.switchGame(); } else { leaveSet(); search(); } if ($('calendar').open) calendar.draw(); };
for (const b of document.querySelectorAll('.langs [data-lang]')) b.onclick = () => { if (b.dataset.lang !== lang) { setLang(b.dataset.lang); switched(); } };
for (const b of document.querySelectorAll('.games [data-game]')) b.onclick = () => { if (b.dataset.game !== game) { setGame(b.dataset.game); switched(); } };

// --- Meine Spiele und die Auswahl in Sammlung und Tauschen -----------------------

// view: das in Sammlung und Tauschen gewählte Spiel, leer für alle. Suche und Scanner brauchen immer genau eines, das ist game.
let view = remembered('sammlung-spiel', GAMES, '');
function keepView(next) { view = next; try { localStorage.setItem('sammlung-spiel', view); } catch { /* privater Modus */ } }
const gameOfItem = i => i.product_id ? i.game_id : gameId(i.card_id);
const inView = i => !view || gameOfItem(i) === view;
// Spiele, von denen schon etwas da ist. Sie gehören immer dazu, damit nichts verschwindet.
const usedGames = () => new Set([...[...items, ...sealed.items(), ...order.wishes].map(gameOfItem), ...decks.games()]);
function myGames() {
  const all = playable(), used = usedGames(), mine = all.filter(g => used.has(g) || profile.games?.includes(g));
  return mine.length ? mine : all;
}
const many = () => sets.length > 0 && myGames().length > 1;
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>', DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9.5 6 6 6-6"/></svg>';

function heading(h, text, name, which) {
  const now = `${text} ${name}`; if (h.dataset.now === now) return; h.dataset.now = now;
  if (!name) { h.textContent = text; return; }
  const b = el('button', 'switch', el('span', '', name)); b.type = 'button'; b.dataset.which = which; b.insertAdjacentHTML('beforeend', DOWN);
  b.setAttribute('aria-label', `${text}, ${name}, Spiel wechseln`); b.setAttribute('aria-haspopup', 'dialog'); h.replaceChildren(b);
}
function drawHeads() {
  const some = many(), name = view ? GAMES[view].name : 'Alle Spiele';
  $('view-game').hidden = !some; $('view-game').firstElementChild.textContent = name; $('view-game').setAttribute('aria-label', `${name}, Spiel wechseln`);
  $('value-title').textContent = view ? `Wert: ${name}` : 'Wert der Sammlung';
  heading($('swap-title'), 'Tauschen', some && order.scope !== 'friends' && name, 'view');   // Freunde zeigen alle Spiele
  heading($('search-title'), openSet ? setName({ ...openSet, set_name: openSet.name }) : 'Suchen', !openSet && some && GAMES[game].name, 'search');
  const all = playable(), mine = myGames(); $('games-open').hidden = all.length < 2; $('games-now').textContent = mine.length === all.length ? 'Alle' : mine.map(g => GAMES[g].name).join(', ');
}

function choice(name, sub, num, pressed, onclick) {
  const b = el('button', '', el('b', '', name), ...(sub ? [el('span', 'sub', sub)] : []), ...(num ? [el('span', 'num', num)] : [])); b.type = 'button';
  b.insertAdjacentHTML('beforeend', CHECK); b.setAttribute('aria-pressed', String(pressed)); b.onclick = onclick; return b;
}
// which: view (Sammlung und Tauschen), search oder scan. Im Scanner stehen alle Spiele zur Wahl, auch neue.
function chooseGame(which) {
  const list = which === 'scan' ? playable() : myGames(), all = [...items, ...sealed.items()];
  const line = g => {
    const own = g ? all.filter(i => gameOfItem(i) === g) : all, n = sum(own.filter(i => !i.product_id), i => i.quantity), packs = sum(own.filter(i => i.product_id), i => i.quantity), d = decks.games().filter(x => !g || x === g).length;
    const sub = [n || !packs ? cards(n) : '', packs && sealed.products(packs), d && `${d} ${d === 1 ? 'Deck' : 'Decks'}`].filter(Boolean).join(', ');
    return choice(g ? GAMES[g].name : 'Alle Spiele', sub, own.length ? money(sum(own, i => (i.price || 0) * i.quantity)) : '', g === (which === 'view' ? view : game), () => { $('which').close(); pickGame(which, g); });
  };
  $('which-list').replaceChildren(...(which === 'view' ? ['', ...list] : list).map(line)); $('which-edit').hidden = which === 'scan'; $('which').showModal();
}
function pickGame(which, g) {
  if (which === 'view') return setView(g);
  if (!myGames().includes(g)) profile.saveGames([...myGames(), g]);
  if (g !== game) { setGame(g); switched(); }
}
function setView(next) {
  if (next === view) return;
  keepView(next); if (view && view !== game) { setGame(view); switched(); }
  drawGames(); order.again(); trend.show(shownItems(), view); stats.draw(); decks.draw();
}
// Kommt etwas aus einem anderen Spiel dazu, zeigen Sammlung und Decks wieder alles. Sonst wäre es scheinbar nicht gespeichert.
function reveal(g) { if (view && g !== view) setView(''); }
let known = null;
function revealNew() {
  const all = [...items, ...sealed.items(), ...order.wishes];
  if (view && known && all.some(i => i.quantity > (known.get(i.id) || 0) && !inView(i))) keepView('');
  known = new Map(all.map(i => [i.id, i.quantity]));
}
const shownItems = () => [...items, ...sealed.items()].filter(inView);
// Der versiegelte Bestand im gewählten Spiel
function shownStock() {
  const list = sealed.items().filter(inView);
  return { items: () => list, count: () => sum(list, i => i.quantity), worth: () => sum(list, i => (i.price || 0) * i.quantity), products: sealed.products };
}
document.addEventListener('click', e => { const which = e.target.closest('.switch')?.dataset.which; if (which) chooseGame(which); });

// Liste zum An- und Abwählen. Spiele, von denen schon etwas da ist, bleiben dabei.
function tickGames(box, chosen, changed) {
  const used = usedGames();
  box.replaceChildren(...playable().map(g => {
    const fixed = used.has(g); if (fixed) chosen.add(g);
    const b = choice(GAMES[g].name, fixed ? 'Schon in deiner Sammlung' : '', '', chosen.has(g), () => { if (fixed) return; chosen.has(g) ? chosen.delete(g) : chosen.add(g); b.setAttribute('aria-pressed', String(chosen.has(g))); changed(); });
    if (fixed) b.setAttribute('aria-disabled', 'true'); return b;
  })); changed();
}
let ticked = new Set();
$('games-open').onclick = $('which-edit').onclick = () => {
  $('which').close(); ticked = new Set(myGames()); tickGames($('my-games-list'), ticked, () => { $('my-games-save').disabled = !ticked.size; }); $('my-games').showModal();
};
$('my-games-save').onclick = () => { $('my-games').close(); profile.saveGames(playable().filter(g => ticked.has(g))); toast('Gespeichert'); };
// Wer noch nichts gesammelt und nichts gewählt hat, wird einmal gefragt.
const asking = () => fresh && profile.loaded && !profile.games && !usedGames().size && playable().length > 1;
let started = new Set();
function drawStart() {
  const ask = order.area === 'collection' && asking(); $('start').hidden = !ask; $('value-tile').hidden = ask; if (ask) $('scopes').hidden = true;
  if (ask && !$('start-games').firstChild) tickGames($('start-games'), started, () => { $('start-go').disabled = !started.size; });
  return ask;
}
$('start-go').onclick = () => { profile.saveGames(playable().filter(g => started.has(g))); };
function gamesChanged() { const before = game; drawGames(); if (game !== before) { openSet = null; search(); } drawCollection(); decks.draw(); keepStand(); }

// --- Anmeldung ---------------------------------------------------------------

if (SUPABASE_URL && SUPABASE_KEY) {
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY); usePictures(db);
  // Innerhalb des Rückrufs darf supabase-js nicht erneut aufgerufen werden, daher setTimeout.
  db.auth.onAuthStateChange((event, session) => setTimeout(() => {
    // Ohne Netz lässt sich eine abgelaufene Anmeldung nicht erneuern. Sie gilt weiter, bis Supabase sie verwirft.
    if (!session && event !== 'SIGNED_OUT' && rememberedUser()) return;
    if (session && session.user.id === user?.id) { if (!fresh && !loading) refresh(); return; }
    enter(session?.user || null);
  }));
} else {
  $('login').hidden = false; $('login-error').textContent = 'Die Datenbank ist noch nicht verbunden.';
  $('login-form').querySelector('button').disabled = true;
}

function rememberedUser() {
  try { return JSON.parse(localStorage.getItem(`sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`))?.user || null; } catch { return null; }
}

async function enter(next) {
  if (next && next.id === user?.id) return;
  if (!next) { clearStand(); alarm.forget(); profile.forget(); keepView(''); } known = null; started = new Set(); $('start-games').replaceChildren();
  shelf.clear(); details.clear(); gone.clear(); user = next; progress = setVariants = null; fresh = false; setsFresh = false; standTime = null; $('update').hidden = !updateReady; items = []; sets = []; order.reset(); trades.reset(); friends.reset(); deal.reset(); alarm.reset(); decks.reset(); setBinders.reset(); sealed.reset(); profile.reset();
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  $('login').hidden = !!user; $('app').hidden = !user;
  $('query').value = ''; $('filter').value = ''; showOnly = ''; for (const id of FILTERS) $(id).replaceChildren();
  $('results').replaceChildren(); $('binder').replaceChildren(); $('sets').replaceChildren();
  $('worth').textContent = '–'; $('value-open').disabled = true; $('empty').hidden = $('scopes').hidden = $('swap-scopes').hidden = $('bar').hidden = $('folder-head').hidden = $('offline').hidden = true; trend.load([]);
  if (!user) return;
  $('password').value = ''; tab('collection');
  settled = refresh();
  // Bis die Datenbank antwortet, steht der letzte Stand vom Gerät da.
  const stand = await readStand(user.id);
  if (stand && user?.id === next.id && !fresh) {
    items = stand.items; sets = stand.sets; standTime = stand.time; order.restore(stand.order); decks.restore(stand.decks); setBinders.restore(stand.binders); sealed.restore(stand.sealed); if (stand.profile) profile.restore(stand.profile);
    redrawAll(stand.history); drawOffline();
    // Abfragen ohne Netz geben erst nach vielen Sekunden auf. Der Hinweis kommt früher und verschwindet bei Erfolg.
    setTimeout(() => { if (!fresh && loading && user?.id === next.id) { loadError ||= message('Load failed'); drawOffline(); } }, 4000);
  }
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
$('logout').onclick = async () => { $('logout').disabled = true; await alarm.forget(); await db.auth.signOut({ scope: 'local' }); $('logout').disabled = false; };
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

let settled = Promise.resolve();  // Der letzte Abruf
let refreshRun = 0, fresh = false, setsFresh = false, loading = 0, standTime = null, loadError = '';
// Vergleicht zwei Stände, damit ein unveränderter nicht neu gezeichnet wird.
const print = () => JSON.stringify([items, sealed.items(), order.snapshot(), sets.length], (_, v) => v instanceof Set ? [...v].sort() : v);
function redrawAll(history, curve = true) {
  $('search-what').hidden = !!openSet || !sealed.ready; revealNew(); drawGames(); drawCollection(); if (curve) trend.load(shownItems(), history, view); stats.draw(); deal.refresh(); if (!$('query').value.trim() && !openSet) drawSets(); markOwned();
}
let standTimer;
function keepStand() {
  clearTimeout(standTimer); const owner = user?.id;
  standTimer = setTimeout(() => { if (owner && owner === user?.id && fresh) saveStand(owner, { items, sets, order: order.snapshot(), decks: decks.snapshot(), binders: setBinders.snapshot(), sealed: sealed.snapshot(), profile: profile.snapshot(), history: trend.history(), time: Date.now() }); }, 1500);
}
function drawOffline() {
  $('offline').hidden = !loadError;
  $('offline').firstElementChild.textContent = loadError && standTime ? `Keine Verbindung zur Datenbank. Du siehst den Stand vom ${new Date(standTime).toLocaleString('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} Uhr, Änderungen brauchen Internet.` : loadError;
}
// Die Schnittstelle liefert höchstens 1.000 Zeilen je Abfrage.
async function paged(query) {
  const all = [];
  for (;;) { const part = check(await query().range(all.length, all.length + 999)); all.push(...part); if (part.length < 1000) return all; }
}
async function refresh() {
  const owner = user?.id, run = ++refreshRun; loading++;
  try {
    if (!navigator.onLine) throw new Error('Load failed');
    const all = [];
    for (let from = 0; ; from += 1000) {
      const part = check(await db.from('collection_view').select('*').order('created_at', { ascending: false }).order('id').range(from, from + 999));
      all.push(...part.map(ownRarity)); if (part.length < 1000) break;
    }
    const kept = all.filter(i => !gone.has(i.id));
    const [arrange, stock] = await Promise.all([order.load(kept), sealed.load()]);
    const loaded = setsFresh ? sets : (await paged(() => db.from('sets').select('id,game_id,abbreviation,release_date,total_count,official_count,set_texts(*)').order('release_date', { ascending: false, nullsFirst: false }).order('id')))
      .map(s => ({ ...s, ...(s.set_texts.find(t => t.lang === 'de') || s.set_texts[0] || { name: s.id }), total_count: s.total_count }));
    if (owner !== user?.id || run !== refreshRun) return;  // Ein neuerer Abruf ist unterwegs.
    const before = fresh || standTime ? print() : '';
    items = kept.filter(i => !gone.has(i.id)); sets = loaded; setsFresh = true; arrange(); stock(); fresh = true; standTime = Date.now(); loadError = ''; drawOffline();
    if (print() !== before) redrawAll();
    keepStand(); friends.load(); alarm.load(); decks.load(); setBinders.load();
  } catch (e) {
    if (owner !== user?.id || run !== refreshRun) return;
    loadError = message(e); drawOffline();
  } finally { loading--; }
}

addEventListener('online', () => { if (user && !fresh && !loading) settled = refresh(); });
$('offline').lastElementChild.onclick = async e => { e.target.disabled = true; await refresh(); e.target.disabled = false; };

// Holt nach dem Speichern nur den einen Eintrag neu. Beim Scannen vieler Karten lüde sonst jede die ganze Sammlung.
// Bei Yu-Gi-Oh! nennt der Katalog alle Seltenheiten eines Drucks, in der Sammlung zählt die eigene.
function ownRarity(i) { return RARITIES[i.finish] ? { ...i, rarity: RARITIES[i.finish] } : i; }
async function refreshOne(id, extra) {
  const owner = user?.id, run = ++refreshRun;
  try {
    const [row] = check(await db.from('collection_view').select('*').eq('id', id));
    if (owner !== user?.id || gone.has(id)) return;
    if (!row || run !== refreshRun) return refresh();
    Object.assign(row, ownRarity(row), extra); const n = items.findIndex(i => i.id === id);
    items = n < 0 ? [row, ...items] : items.with(n, row); redrawAll(); keepStand(); setBinders.load();
  } catch { await refresh(); }
}

// Ändert nur, wie viele Exemplare zum Tauschen vorgemerkt sind. „Hinzufügen“ wartet über settled auf den neuen Stand.
async function saveTrade(id, trade_quantity) {
  const [row] = check(await db.from('collection_items').update({ trade_quantity }).eq('id', id).select('quantity,trade_quantity'));
  if (!row) { settled = refresh(); throw new Error('Der Eintrag ist nicht mehr vorhanden.'); }
  const i = items.find(i => i.id === id);
  settled = i ? refreshOne(id, { folders: i.folders, trade_quantity: row.trade_quantity }) : refresh(); await settled;
  return row;
}

const FILTERS = ['set-filter', 'rarity-filter', 'artist-filter', 'lang-filter'];
const SORT = {
  new: (a, b) => b.created_at.localeCompare(a.created_at),
  value: (a, b) => (b.price ?? -1) * b.quantity - (a.price ?? -1) * a.quantity,
  name: (a, b) => collator.compare(title(a), title(b)),
  set: (a, b) => (b.release_date || '').localeCompare(a.release_date || '') || collator.compare(a.set_id, b.set_id) || a.lang.localeCompare(b.lang) || (a.sort_number ?? 1e9) - (b.sort_number ?? 1e9) || collator.compare(a.number, b.number),
  dex: (a, b) => (a.dex_ids[0] ?? 1e9) - (b.dex_ids[0] ?? 1e9) || collator.compare(title(a), title(b)),
};
const sameCard = i => `${i.card_id} ${i.variant_key} ${i.lang}`;
// Exemplare derselben Karte in derselben Ausführung und Sprache, über alle Einträge
let copiesFor = null, copies;
function copiesOf(i) {
  if (copiesFor !== items) { copiesFor = items; copies = new Map(); for (const o of items) copies.set(sameCard(o), (copies.get(sameCard(o)) || 0) + o.quantity); }
  return copies.get(sameCard(i)) || 0;
}
const SHOW = { double: i => copiesOf(i) > 1, loose: i => !i.folders.size, unpriced: i => i.price == null };
const sum = (list, f) => list.reduce((n, i) => n + f(i), 0);

const words = t => plain(t).split(/\s+/).filter(Boolean);
function drawCollection() {
  const own = items.filter(inView), stock = shownStock(), count = sum(own, i => i.quantity), all = [...own, ...stock.items()], unpriced = sum(all.filter(i => i.price == null), i => i.quantity);
  const day = all.map(i => i.price_day).filter(Boolean).sort().at(-1);
  $('worth').textContent = $('value-now').textContent = eur.format(sum(all, i => (i.price || 0) * i.quantity) / 100);
  $('worth').classList.toggle('long', $('worth').textContent.length > 10); $('value-open').disabled = !all.length;
  $('value-note').textContent = `${[count || !all.length ? cards(count) : '', stock.count() ? `${stock.count().toLocaleString('de-DE')} ${stock.count() === 1 ? 'versiegeltes Produkt' : 'versiegelte Produkte'}` : ''].filter(Boolean).join(' und ')}${unpriced ? `, ${unpriced} davon ohne Preis` : ''}${day ? `. Preise von Cardmarket vom ${new Date(day + 'T12:00').toLocaleDateString('de-DE')}` : ''}`;
  order.drawScopes(); friends.draw(order.scope); decks.draw(); setBinders.draw(); sealed.draw(order.scope === 'sealed'); drawHeads();
  const source = order.source(), wishing = order.wishing;
  const ask = drawStart(); $('empty').hidden = ask || !!count || order.scope !== 'all'; $('empty').firstElementChild.textContent = view ? `Noch keine Karten von ${GAMES[view].name}` : 'Noch keine Karten'; $('wish-market').hidden = !wishing || !source.length || !setBinders.ready; $('show-filter').hidden = wishing;

  fillFilter('set-filter', 'Alle Sets', new Map(source.map(i => [i.set_id, setName(i)])));
  fillFilter('rarity-filter', 'Jede Seltenheit', new Map(source.filter(i => i.rarity).map(i => [i.rarity, i.rarity])));

  const drawn = artistNames(source); fillFilter('artist-filter', 'Alle Illustratoren', drawn); $('artist-filter').parentElement.hidden = drawn.size < 2;
  const langs = Object.keys(LANGS).filter(l => source.some(i => i.lang === l));
  fillFilter('lang-filter', 'Alle Sprachen', new Map(langs.map(l => [l, LANGS[l]]))); $('lang-filter-row').hidden = langs.length < 2;

  const wanted = words($('filter').value), set = $('set-filter').value, rarity = $('rarity-filter').value, artist = $('artist-filter').value, inLang = $('lang-filter').value, only = wishing ? '' : showOnly;
  const shown = source.filter(i => (!set || i.set_id === set) && (!rarity || i.rarity === rarity) && (!artist || drawnBy(i, artist)) && (!inLang || i.lang === inLang) && (!only || SHOW[only](i)) && (!wanted.length || matches(i, wanted))).sort(SORT[sortBy] || SORT.new);
  order.setShown(shown);
  const active = [set, rarity, artist, inLang, only].filter(Boolean).length, n = sum(shown, order.units);
  $('filter-count').hidden = !active; $('filter-count').textContent = active; $('filter-open').setAttribute('aria-label', active ? `Sortieren und filtern, ${active} aktiv` : 'Sortieren und filtern');
  $('filters-folder').hidden = !order.ready || order.scope !== 'all' || !currentFilter();
  $('filter-clear').hidden = !active || order.picking; $('filters-done').textContent = n ? `${cards(n)} zeigen` : 'Keine Karte passt dazu';
  for (const b of $('sort').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.sort === sortBy));
  for (const b of $('show-filter').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.show === showOnly));
  // Karten und Versiegeltes teilen sich den Reiter. Ohne versiegelte Produkte steht dort nur die Zahl der Karten.
  const kinds = !ask && (order.scope === 'sealed' || order.scope === 'all' && stock.count() > 0), worth = list => `${cards(sum(list, order.units))}, ${eur.format(sum(list, i => (i.price || 0) * order.units(i)) / 100)}`;
  $('kinds').hidden = !kinds; $('kinds').firstElementChild.lastElementChild.textContent = count.toLocaleString('de-DE'); $('kinds').lastElementChild.lastElementChild.textContent = stock.count().toLocaleString('de-DE');
  $('kinds').classList.toggle('tight', `${count}${stock.count()}`.length > 4);   // Lange Zahlen: nur die der gewählten Seite
  $('counted').hidden = kinds; $('counted').textContent = order.scope === 'all' ? cards(count) : worth(source);
  $('bar').hidden = !kinds && !source.length; $('tools').hidden = $('summary').hidden = !source.length;
  $('found').hidden = !source.length || !active && !wanted.length; $('filtered').textContent = shown.length ? worth(shown) : 'Keine Karte passt dazu.';

  drawLayout();
  const groups = [], size = { grid: 9, list: 12, pics: 30 }[layout];
  for (const i of shown) {
    const title = sortBy === 'set' ? setName(i) : '';
    if (!groups.length || groups.at(-1).title !== title) groups.push({ title, list: [] });
    groups.at(-1).list.push(i);
  }
  $('binder').replaceChildren(...groups.flatMap(g => {
    const pages = [];
    for (let n = 0; n < g.list.length; n += size) pages.push(binderPage(g.list.slice(n, n + size)));
    return g.title ? [el('section', pages.length > 1 ? 'wide' : '', el('h2', '', g.title), ...pages)] : pages;
  }));
  fillNear();
}
// Eine Seite bekommt ihre Karten erst kurz bevor man sie sieht. Vorher hält sie nur den Platz frei, so bleibt auch eine
// Sammlung mit Tausenden Karten schnell. Am Computer stehen alle Karten in einem Raster, dort wird sofort gefüllt.
const wide = matchMedia($('computer').media), unfilled = new Map();
const filler = new IntersectionObserver(seen => { for (const s of seen) if (s.isIntersecting) fillPage(s.target); }, { rootMargin: '1500px 0px' });
function binderPage(list) {
  const p = el('div', 'page'); p.style.setProperty('--rows', Math.ceil(list.length / { grid: 3, list: 1, pics: innerWidth < 700 ? 5 : 10 }[layout]));
  if (wide.matches) p.append(...list.map(binderPocket)); else { p.classList.add('wait'); unfilled.set(p, list); filler.observe(p); }
  return p;
}
function fillPage(p) {
  const list = unfilled.get(p); if (!list) return;
  unfilled.delete(p); filler.unobserve(p); p.append(...list.map(binderPocket)); p.classList.remove('wait');
}
// Füllt sofort, was zu sehen ist, und merkt sich die Höhe einer Reihe, damit die leeren Seiten genauso hoch sind.
function fillNear() {
  for (const p of [...unfilled.keys()]) if (!p.isConnected) { unfilled.delete(p); filler.unobserve(p); }
  const first = $('binder').querySelector('.page'); if (!first || !unfilled.size) return;
  first.style.contentVisibility = 'visible';   // Sonst lässt sich die Höhe vor dem ersten Zeichnen nicht messen
  fillPage(first); const row = first.firstChild.offsetHeight; if (row) $('binder').style.setProperty('--row', `${row}px`);
  for (const [p] of [...unfilled]) { const r = p.getBoundingClientRect(); if (r.height && r.bottom > -300 && r.top < innerHeight + 300) fillPage(p); }
}
wide.addEventListener('change', () => { if (user) drawCollection(); });
// Suche und Filter als Regeln für einen automatischen Ordner. „Ohne Ordner“ und „Ohne Preis“ ergeben dort keinen Sinn.
function currentFilter() {
  const all = { text: $('filter').value.trim(), set_id: $('set-filter').value, rarity: $('rarity-filter').value, artist: $('artist-filter').value && $('artist-filter').selectedOptions[0].text, lang: $('lang-filter').value, game: view, double: showOnly === 'double' };
  const rules = Object.fromEntries(Object.entries(all).filter(([, v]) => v));
  return Object.keys(rules).length ? rules : null;
}
// Der Suchtext eines Eintrags ändert sich nicht, deshalb wird er nur einmal gebaut.
const texts = new WeakMap();
function matches(i, wanted) {
  if (!texts.has(i)) texts.set(i, plain(`${i.name} ${(i.other_names || []).join(' ')} ${setName(i)} ${i.abbreviation || ''} ${numberOf(i)} ${variantName(i)} ${i.rarity || ''} ${i.note || ''}`));
  return wanted.every(w => texts.get(i).includes(w));
}
function binderPocket(i) {
  const n = order.units(i), open = () => order.picking ? order.toggle(i, b) : i.wish ? openCard(i, null, i) : openCard(i, i);
  const b = layout === 'list' ? listRow(i, n, open) : layout === 'pics' ? listPicture(i, n, open) : pocket(i, n > 1 ? n : 0, ['Normal', ''].includes(variantName(i)) ? numberOf(i) : variantName(i), i.price, open);
  if (order.picking) b.setAttribute('aria-pressed', String(order.isPicked(i)));
  if (layout === 'pics') return b;
  if (i.wish) friends.mark(b, i);
  if (i.wish && i.max_price != null) b.append(el('span', order.met(i) ? 'target met' : 'target', `${order.met(i) ? 'Erreicht: ' : 'bis '}${money(i.max_price)}`));
  return b;
}
// Dieselbe Karte als Zeile. Die Klasse pocket bleibt, damit Auswählen, Markierung und Pfeiltasten genauso arbeiten.
function listRow(i, n, onclick) {
  const kind = el('span', 'kind'), variant = variantName(i); kind.innerHTML = flag(i.lang);
  kind.append(el('span', '', [i.lang.toUpperCase(), i.condition, i.wish && !i.variant_key ? '' : variant].filter(Boolean).join(', ')));
  const b = el('button', 'pocket row', face(i), el('span', 'name', title(i)), el('span', 'where', `${setName(i)} ${numberOf(i)}`), kind, el('span', 'price', money(i.price)), el('span', 'amount', n > 1 ? `${n}×` : ''));
  b.type = 'button'; b.dataset.card = i.card_id; b.dataset.cardLang = i.lang; b.onclick = onclick; return b;
}
// Nur das Bild, dazu die Anzahl ab zwei Exemplaren. Name und Nummer hört man mit VoiceOver.
function listPicture(i, n, onclick) {
  const b = el('button', 'pocket pic', face(i), ...(n > 1 ? [badge(n)] : [])); b.setAttribute('aria-label', `${title(i)}, ${setName(i)} ${numberOf(i)}${foreign(i)}${n > 1 ? `, ${n} Exemplare` : ''}`);
  b.type = 'button'; b.dataset.card = i.card_id; b.dataset.cardLang = i.lang; b.onclick = onclick; return b;
}
function drawLayout() {
  $('binder').classList.toggle('as-list', layout === 'list'); $('binder').classList.toggle('as-pics', layout === 'pics');
  for (const b of $('layouts').children) { const on = b.dataset.layout === layout; b.setAttribute('aria-pressed', String(on)); if (on) $('layout').firstElementChild.replaceWith(b.firstElementChild.cloneNode(true)); }
  $('layout').setAttribute('aria-label', `Ansicht: ${LAYOUTS[layout]}`);
}
// Die kleine Auswahl steht unter ihrem Symbol und schließt beim Scrollen oder mit einem Tipp daneben.
$('layouts').addEventListener('toggle', e => {
  const open = e.newState === 'open'; $('layout').setAttribute('aria-expanded', String(open)); if (!open) return;
  const r = $('layout').getBoundingClientRect(); $('layouts').style.top = `${r.bottom + 6}px`; $('layouts').style.right = `${Math.max(8, document.documentElement.clientWidth - r.right)}px`;
});
addEventListener('scroll', () => { if ($('layouts').matches(':popover-open')) $('layouts').hidePopover(); }, { passive: true });
$('layouts').onclick = e => {
  const next = e.target.closest('[data-layout]')?.dataset.layout; if (!next) return;
  layout = next; $('binder').style.removeProperty('--row'); try { localStorage.setItem('sammlung-ansicht', layout); } catch { /* privater Modus */ } $('layouts').hidePopover(); $('layout').focus({ preventScroll: true }); drawCollection();
};
function fillFilter(id, all, options) {
  const chosen = $(id).value;
  $(id).replaceChildren(new Option(all, ''), ...[...options].sort((a, b) => collator.compare(a[1], b[1])).map(([v, n]) => new Option(n, v)));
  $(id).value = options.has(chosen) ? chosen : '';
}
for (const id of FILTERS) $(id).oninput = drawCollection;
let filterTimer; $('filter').oninput = () => { clearTimeout(filterTimer); filterTimer = setTimeout(drawCollection, 120); };
$('filter').onkeydown = e => { if (e.key === 'Enter') $('filter').blur(); };
$('sort').onclick = e => {
  const next = e.target.closest('[data-sort]')?.dataset.sort; if (!next) return;
  sortBy = next; try { localStorage.setItem('sortierung', next); } catch { /* privater Modus */ } drawCollection();
};
$('show-filter').onclick = e => { const next = e.target.closest('[data-show]')?.dataset.show; if (next) { showOnly = showOnly === next ? '' : next; drawCollection(); } };
const clearFilters = () => { showOnly = ''; for (const id of FILTERS) $(id).value = ''; drawCollection(); };
$('filter-clear').onclick = clearFilters;
$('filters-reset').onclick = () => { sortBy = 'new'; try { localStorage.removeItem('sortierung'); } catch { /* privater Modus */ } clearFilters(); };
$('filter-open').onclick = () => $('filters').showModal();
// Beim Wechsel der Ansicht gelten Suche und Filter der alten nicht weiter.
function rescope() { $('filter').value = ''; find(false); if (AREAS.includes(here)) show(order.area); clearFilters(); scrollTo(0, 0); }
// Auf dem Handy öffnet die Lupe das Suchfeld, am Computer steht es immer da.
function find(on) { $('bar').classList.toggle('finding', on); }
$('find-open').onclick = () => { find(true); $('filter').focus(); };
$('find-close').onclick = () => { find(false); if ($('filter').value) { $('filter').value = ''; drawCollection(); } $('find-open').focus(); };

function face(c, size = 'low') {
  const f = el('div', 'face'), fallback = () => f.replaceChildren(el('span', '', c.name), ...(translation(c) ? [el('span', '', translation(c))] : []));
  const art = artOf(c); if (!art) fallback();
  else { const i = new Image(); i.loading = 'lazy'; i.decoding = 'async'; i.alt = ''; i.onerror = fallback; f.append(i); if (isPrivate(art)) showLater(i, art, () => art !== c.image_url && isPrivate(c.image_url) ? showLater(i, c.image_url, fallback) : fallback()); else i.src = pictureUrl(art, size); }
  return f;
}
function pocket(c, quantity, sub, price, onclick) {
  const b = el('button', 'pocket', face(c), el('span', 'name', title(c)), el('span', 'sub', sub), ...(price === undefined ? [] : [el('span', 'price', money(price))]));
  if (c.lang && c.lang !== 'de') { const t = el('span', 'lang', c.lang.toUpperCase()); t.setAttribute('aria-label', LANGS[c.lang]); b.append(t); }
  b.type = 'button'; b.dataset.card = c.card_id; b.dataset.cardLang = c.lang || 'de'; if (quantity) b.append(badge(quantity)); b.onclick = onclick; return b;
}
function badge(n) { const s = el('span', 'count', String(n)); s.setAttribute('aria-label', `${n} in der Sammlung`); return s; }

function variantName(v) {
  if (!v.finish) return '';
  const parts = [FINISH[v.finish] || v.finish];
  if (v.foil) parts.push(v.foil + '-Folie');
  if (v.subtype) parts.push(v.subtype);
  parts.push(...(v.stamps || []).map(stampName));
  if (v.size && v.size !== 'Standard') parts.push(v.size);
  return parts.join(', ');
}

// --- Suche und Sets ----------------------------------------------------------

// Master-Set: Jede Karte zählt in jeder gewöhnlichen Ausführung. Was dazugehört, entscheidet die Datenbank (master_variants).
const variantMap = list => { const of = new Map(); for (const v of list) of.set(v.card_id, [...(of.get(v.card_id) || []), v]); return of; };
let master = false, extras = false, setVariants = null, progress = null; try { master = localStorage.getItem('master-set') === '1'; } catch { /* privater Modus */ }
const byVariant = () => master && !openSet?.artist;   // Illustratoren zählen immer je Karte
const drawMode = () => { for (const id of ['set-mode', 'set-master']) $(id).setAttribute('aria-checked', String(master)); };
drawMode();
$('set-master').onclick = $('set-mode').onclick = () => {
  master = !master; drawMode(); try { localStorage.setItem('master-set', master ? '1' : '0'); } catch { /* privater Modus */ }
  search();
};
const missingFunction = e => ['PGRST202', '42883'].includes(e?.code) ? 'Master-Sets gibt es, sobald die Datenbank aktualisiert ist.' : message(e);
// Fortschritt aller Sets. Er gilt, bis sich Sammlung oder Sprache ändern.
async function loadProgress() {
  const mine = { items, lang, game, sets: null }; progress = mine;
  try {
    const rows = await paged(() => db.rpc('master_progress', { p_lang: lang, p_game: game }).order('set_id')); if (progress !== mine) return;
    mine.sets = new Map(rows.map(r => [r.set_id, r]));
  } catch (e) { if (progress !== mine) return; mine.error = missingFunction(e); }
  if (!openSet && !$('query').value.trim()) drawSets();
}

// openSet: das geöffnete Set oder ein Illustrator, dann mit artist (Schlüssel) und game
let openSet = null, whole = null, haveFilter = '', searchRun = 0, found = [], tiles = [], searchTimer;
let counted = null, counts;
function ownedCount(id, l) {
  if (counted !== items) { counted = items; counts = new Map(); for (const i of items) counts.set(`${i.card_id} ${i.lang}`, (counts.get(`${i.card_id} ${i.lang}`) || 0) + i.quantity); }
  return counts.get(`${id} ${l}`) || 0;
}

// „Sammlung“ und „Tauschen“ teilen sich #view-collection, was darin zu sehen ist, entscheidet order.scope.
const scrolled = {}, VIEWS = ['collection', 'search', 'profile'], AREAS = ['collection', 'swap'];
let here = 'collection';
function show(name) {
  here = name;
  for (const v of VIEWS) $('view-' + v).hidden = v !== (name === 'swap' ? 'collection' : name);
  for (const b of $('tabs').children) if (b.dataset.tab) b.dataset.tab === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
}
function tab(name) {
  const before = here, area = AREAS.includes(name); scrolled[before] = scrollY;
  if (!area) order.leave(); else if (order.area !== name) order.enter(name);
  show(name); if (name === 'profile') share.peek();
  scrollTo(0, name === before ? 0 : scrolled[name] || 0); if (area) fillNear();
}
$('tabs').onclick = e => { const t = e.target.closest('[data-tab]')?.dataset.tab; if (!t) return;
  // Zurück im Tab geht es dort weiter, wo man war. Ein zweiter Tipp führt an den Anfang.
  if (here !== t) { if (t === 'search' && !$('sets').firstChild && !found.length && !$('query').value) resetSearch(); }
  else if (t === 'search') resetSearch(); else if (AREAS.includes(t) && !order.first && !order.picking) order.home();
  tab(t);
};
$('empty-add').onclick = () => { resetSearch(); tab('search'); $('query').focus(); };
$('set-back').onclick = () => { resetSearch(); scrollTo(0, 0); };
function resetSearch() { openSet = null; haveFilter = ''; $('query').value = ''; search(); }

$('query').oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(search, 250); };
$('query').onkeydown = e => { if (e.key === 'Enter') { $('query').blur(); clearTimeout(searchTimer); search(); } };
$('more').onclick = () => search(true);

// Yu-Gi-Oh!-Karten, die es unter einer Nummer gerahmt und als Overframe gibt, stehen in Suche und Set mit zwei Kacheln.
async function splitCards(cards) {
  const ids = [...new Set(cards.map(c => c.card_id).filter(splitOf))]; if (!ids.length) return cards;
  const prices = new Map(); for (let n = 0; n < ids.length; n += 60) for (const p of check(await db.from('variant_prices').select('card_id,variant_key,price').in('card_id', ids.slice(n, n + 60)))) prices.set(`${p.card_id} ${p.variant_key}`, p.price);
  return cards.flatMap(c => splitOf(c.card_id)?.map((variant_key, n) => ({ ...c, variant_key, price: prices.get(`${c.card_id} ${variant_key}`) ?? null, split: n ? 'over' : 'framed' })) || [c]);
}
const isOver = i => artOf({ ...i, image_url: '' }) !== '';
const samePart = (c, i) => i.card_id === c.card_id && i.lang === c.lang && (!c.split || isOver(i) === (c.split === 'over'));
const partCount = c => c.split ? sum(items.filter(i => samePart(c, i)), i => i.quantity) : ownedCount(c.card_id, c.lang);
const partName = c => c.split === 'over' ? 'Overframe ' : '';
const markPart = (b, c) => friends.mark(b, c, c.split && (i => samePart(c, i)));

async function search(more = false) {
  const q = $('query').value.trim(), run = ++searchRun;
  $('sets').hidden = $('results').hidden = sealed.searching && !openSet; $('search-what').hidden = !!openSet || !sealed.ready; drawHeads(); $('set-back').hidden = !openSet; $('view-search').querySelector('.pool-open').hidden = !!openSet && !openSet.artist;
  $('have').hidden = !openSet; $('set-binder').hidden = !setBinders.ready || !!openSet?.artist; $('set-master').hidden = !!openSet?.artist; $('artist-folder').hidden = !order.ready || !openSet?.artist; if (openSet?.artist) $('artist-folder').textContent = order.folderOf(openSet) ? 'Ordner öffnen' : 'Automatischen Ordner anlegen'; $('set-mode').hidden = !!openSet || !!q || sealed.searching; if (!openSet) { whole = null; $('set-tile').hidden = true; } drawSetHits(sealed.searching ? '' : q);
  const artistsReady = (q || openSet?.artist) && !sealed.searching && artists.load(game, lang).then(() => { if (run === searchRun) drawSetHits(q); });
  $('query').placeholder = openSet ? openSet.artist ? 'In diesen Karten suchen' : 'Im Set suchen' : sealed.searching ? 'z. B. Display oder Setname' : `z. B. ${GAMES[game].examples[lang]}`;
  if (sealed.searching && !openSet) { found = []; $('results').replaceChildren(); $('more').hidden = true; return sealed.search(); }
  if (!q && !openSet) { found = []; $('results').replaceChildren(); $('more').hidden = true; $('search-note').textContent = ''; drawSets(); return; }
  $('sets').replaceChildren(); $('more').disabled = true;
  if (!more && (q || !openSet)) $('search-note').textContent = 'Suche läuft …';
  try {
    if (openSet) return await (q ? searchSet(q, run) : showWhole(run));
    const part = check(await db.rpc('search_cards', { p_query: queryOf(q, game), p_lang: lang, ...gameArg(), p_limit: PAGE + 1, p_offset: more ? found.length : 0 }));
    if (run !== searchRun) return;
    const fresh = part.slice(0, PAGE), tiles = await splitCards(fresh); if (run !== searchRun) return;
    found = more ? [...found, ...fresh] : fresh;
    const nodes = tiles.map(c => { const b = pocket(c, partCount(c), `${partName(c)}${numberOf(c)} ${setName(c)}`, c.price, () => openCard(c)); b.tile = c; markPart(b, c); return b; });
    more ? $('results').append(...nodes) : $('results').replaceChildren(...nodes);
    $('more').hidden = part.length <= PAGE; if (!found.length) await artistsReady; if (run !== searchRun) return;
    $('search-note').textContent = found.length || $('set-hits').firstChild ? '' : `Nichts gefunden. Versuche nur den Namen oder nur die Nummer, ${example()}.`;
  } catch (e) { if (run === searchRun && $('results').querySelector('.waiting')) $('results').replaceChildren(); if (run === searchRun) $('search-note').textContent = e instanceof Hint ? e.message : message(e); }
  if (run === searchRun) $('more').disabled = false;
}

// Ein Set kommt vollständig, damit sich „Fehlt“ und der Fortschritt berechnen lassen. Einmal geöffnete Sets bleiben
// auf dem Gerät und stehen sofort da. Sind sie älter als eine Stunde, holt die App sie nebenher neu.
const HOUR = 3600000, shelf = new Map();
async function loadVariants(id) {
  try { return await paged(() => db.rpc('set_variants', { p_set_id: id }).order('card_id').order('variant_key')); } catch (e) { throw new Hint(missingFunction(e)); }
}
async function loadCards(id, l, total) {
  const part = async from => check(await db.rpc('search_cards', { p_query: '', p_lang: l, ...poolArgs(id), p_limit: 200, p_offset: from }));
  // Wie viele Karten es sind, ist meist bekannt. Dann laufen die Abfragen gleichzeitig.
  const parts = await Promise.all(Array.from({ length: Math.max(1, Math.ceil((total || 0) / 200)) }, (_, n) => part(n * 200))), all = parts.flat();
  while (parts.at(-1).length === 200) { parts.push(await part(all.length)); all.push(...parts.at(-1)); }
  return all;
}
// Fassung auf dem Gerät, sonst null
async function keptSet(id, l) {
  const owner = user.id, key = `${id} ${l}`; let kept = shelf.get(key);
  if (!kept) { kept = await readSet(owner, key); if (owner !== user?.id) return null; if (kept && !shelf.has(key)) shelf.set(key, kept); kept = shelf.get(key) || kept; }
  return kept || null;
}
// Frisch aus der Datenbank. Wer dasselbe Set gleichzeitig braucht (Vorausladen, Binder, Suche), teilt sich den Abruf.
const fetching = new Map();
function freshSet(id, l, withVariants, total) {
  const owner = user.id, key = `${id} ${l}`, all = withVariants || !!shelf.get(key)?.variants, name = `${owner} ${key} ${all}`;
  if (!fetching.has(name)) fetching.set(name, (async () => {
    const [cards, variants] = await Promise.all([loadCards(id, l, total ?? sets.find(s => s.id === id)?.total_count), all ? loadVariants(id) : null]);
    const next = { time: Date.now(), cards, tiles: await splitCards(cards), variants };
    if (owner === user?.id) { shelf.set(key, next); saveSet(owner, key, next); }
    return next;
  })().finally(() => fetching.delete(name)));
  return fetching.get(name);
}
async function showWhole(run) {
  const set = openSet, owner = user.id, l = lang, each = byVariant();
  if (set.artist) set.total_count = artists.count(set.game, l, set.artist);
  const show = kept => {
    if (kept.variants) setVariants = { id: set.id, of: variantMap(kept.variants) };
    found = whole = kept.cards; tiles = kept.tiles; $('more').hidden = true; drawSet();
  };
  if (!whole) drawWaiting(set);
  const kept = await keptSet(set.id, l); if (run !== searchRun) return;
  const usable = kept && (!each || kept.variants); if (usable) show(kept);
  if (usable && Date.now() - kept.time < HOUR) return;
  try {
    const next = await freshSet(set.id, l, each, set.total_count); if (owner !== user?.id) return;
    if (run === searchRun && !(usable && JSON.stringify([kept.tiles, kept.variants]) === JSON.stringify([next.tiles, next.variants]))) show(next);
  } catch (e) { if (!usable) throw e; }   // Ohne Netz bleibt der letzte Stand.
}
// Bis die Karten da sind, stehen ihre leeren Plätze da und oben schon der Fortschritt.
function drawWaiting(set) {
  found = []; const own = new Set(items.filter(i => (set.artist ? gameId(i.card_id) === set.game && drawnBy(i, set.artist) : i.set_id === set.id) && i.lang === lang).map(i => i.card_id)).size, total = set.total_count || set.official_count || 0;
  $('set-tile').hidden = false; $('set-count').replaceChildren(el('b', '', byVariant() ? '…' : String(own)), byVariant() || !total ? '' : ` von ${total}`);
  $('set-bar').max = total || 1; $('set-bar').value = byVariant() ? 0 : own; $('set-cost').textContent = 'Karten werden geladen';
  $('results').replaceChildren(...Array.from({ length: Math.min(total || 9, 30) }, () => { const p = el('div', 'pocket waiting', el('div', 'face'), el('span', 'name', '\u00a0'), el('span', 'sub', '\u00a0'), el('span', 'price', '\u00a0')); p.setAttribute('aria-hidden', 'true'); return p; }));
}
async function searchSet(q, run) {
  if (byVariant() && setVariants?.id !== openSet.id) {
    const id = openSet.id, list = await loadVariants(id); if (run !== searchRun) return;
    setVariants = { id, of: variantMap(list) };
  }
  const all = [];
  for (;;) {
    const part = check(await db.rpc('search_cards', { p_query: queryOf(q, game), p_lang: lang, ...poolArgs(openSet.id), p_limit: 200, p_offset: all.length }));
    if (run !== searchRun) return;
    all.push(...part); if (part.length < 200) break;
  }
  const split = byVariant() ? all : await splitCards(all); if (run !== searchRun) return;
  found = all; tiles = split; $('more').hidden = true; drawSet();
}
function drawSet() {
  // Beim Umschalten steht kurz noch die alte Liste da, bis die Ausführungen geladen sind.
  const each = byVariant() && setVariants?.id === openSet.id, id = each ? c => `${c.card_id} ${c.variant_key}` : c => c.card_id;
  const spread = cards => each ? cards.flatMap(c => (setVariants.of.get(c.card_id) || []).filter(v => extras || v.in_master).sort((a, b) => b.in_master - a.in_master || FINISHES.indexOf(a.finish) - FINISHES.indexOf(b.finish) || collator.compare(variantName(a), variantName(b))).map(v => ({ ...c, ...v }))) : cards, all = each ? spread(found) : tiles;
  $('have-extra').hidden = !each || ![...setVariants.of.values()].some(l => l.some(v => !v.in_master)); $('have-extra').setAttribute('aria-checked', String(extras));
  const owned = new Map(); for (const i of items) if (i.lang === lang) owned.set(id(i), (owned.get(id(i)) || 0) + i.quantity);
  const count = c => each ? owned.get(id(c)) || 0 : partCount(c), have = all.filter(count), missing = all.filter(c => !count(c));
  // Der Fortschritt gilt immer dem ganzen Set, auch während einer Suche darin. Ohne Master-Set zählt dabei jede Nummer einmal.
  if (whole) {
    const set = spread(whole), n = set.filter(c => owned.has(id(c))).length, cost = sum(set.filter(c => !owned.has(id(c))), c => c.price || 0);
    $('set-tile').hidden = false; $('set-count').replaceChildren(el('b', '', String(n)), ` von ${set.length}`); $('set-bar').max = set.length || 1; $('set-bar').value = n;
    $('set-cost').textContent = set.length && n === set.length ? 'Vollständig' : cost ? `Es fehlen etwa ${eur.format(cost / 100)}` : each ? 'Ausführungen gesammelt' : 'Karten gesammelt';
  }
  const friend = friends.sharing().find(p => p.friend_id === haveFilter), fits = (c, i) => each ? i.lang === lang && id(i) === id(c) : samePart(c, i), theirs = !friend ? [] : all.filter(c => friend.items.some(i => fits(c, i)));
  if (!friend && !['', 'have', 'missing'].includes(haveFilter)) haveFilter = '';
  $('have').querySelectorAll('.of-friend').forEach(b => b.remove());
  // Ein Freund steht mit Bild und Namen in der Leiste, mehrere nur mit Bild. Der volle Name erscheint nach dem Antippen darunter.
  const sharing = friends.sharing();
  $('have').append(...sharing.map(p => {
    const b = el('button', 'of-friend', portrait(p), ...(sharing.length === 1 ? [el('span', '', p.name)] : [])); b.type = 'button'; b.dataset.have = p.friend_id;
    b.setAttribute('aria-label', `Hat ${p.name}`); b.title = p.name; return b;
  }));
  // Tauschbar: Mir fehlt die Karte und der Freund kann eine abgeben. Beim Filter auf einen Freund stehen diese Karten vorn.
  const swap = new Map(missing.map(c => [c, (friend ? [friend] : sharing).filter(p => friends.spare(p).some(i => fits(c, i)))]).filter(([, who]) => who.length));
  const swaps = theirs.filter(c => swap.has(c));
  const list = haveFilter === 'have' ? have : haveFilter === 'missing' ? missing : friend ? [...swaps, ...theirs.filter(c => !swap.has(c))] : all;
  for (const b of $('have').querySelectorAll('[data-have]')) b.setAttribute('aria-pressed', String(b.dataset.have === haveFilter));
  $('results').replaceChildren(...list.map(c => {
    const b = pocket(c, count(c), each ? `${gameId(c.card_id) === 'yugioh' ? numberOf(c) : c.number} ${variantName(c)}` : `${partName(c)}${numberOf(c)}${openSet.artist ? ` ${setName(c)}` : ''}`, c.price, () => openCard(c));
    b.classList.toggle('missing', !count(c)); if (!each) markPart(b, c);
    if (swap.has(c)) { b.classList.add('swap'); b.append(el('span', 'target met', friend ? 'Tauschbar' : `Tauschbar: ${swap.get(c).map(p => p.name).join(', ')}`)); }
    return b;
  }));
  $('search-note').textContent = !found.length && openSet.artist && !$('query').value.trim() ? `Keine Karten auf ${LANGS[lang]}.` : !found.length ? `Nichts gefunden. Versuche nur den Namen oder nur die Nummer, ${example()}.`
    : friend ? `${friend.name} hat ${theirs.length} von ${all.length}, davon fehlen dir ${theirs.filter(c => !count(c)).length}${swaps.length ? `. Tauschbar: ${swaps.length}` : ''}` : list.length ? '' : haveFilter === 'have' ? 'Davon hast du noch keine Karte.' : haveFilter === 'missing' ? 'Hier fehlt dir nichts mehr.' : '';
}
$('set-binder').onclick = () => setBinders.openFor(openSet.id, lang, master);
$('have-extra').onclick = () => { extras = !extras; drawSet(); };
$('have').onclick = e => { const b = e.target.closest('[data-have]'); if (b) { haveFilter = b.dataset.have; if (found.length) drawSet(); } };

// Serien lassen sich auf- und zuklappen. Offen ist anfangs nur die erste, bei Pokémon also die neueste.
let folds = {}; try { folds = JSON.parse(localStorage.getItem('serien')) || {}; } catch { /* privater Modus */ }
function fold(name, list, first, row) {
  const key = `${game} ${name}`, d = el('details', '', el('summary', '', el('h2', '', name), el('span', 'quiet', list.length === 1 ? '1 Set' : `${list.length} Sets`))), box = el('div', 'sets');
  const fill = () => { if (d.open && !box.firstChild) box.append(...list.map(row)); };   // Zeilen erst bauen, wenn man sie sieht
  d.append(box); d.open = folds[key] ?? first; fill();
  d.ontoggle = () => { fill(); if (d.open === (folds[key] ?? first)) return; folds[key] = d.open; try { localStorage.setItem('serien', JSON.stringify(folds)); } catch { /* privater Modus */ } };
  return d;
}

function showSet(s, have = '') { sealed.show(false); openSet = s; whole = null; $('set-tile').hidden = true; haveFilter = have; $('query').value = ''; search(); scrollTo(0, 0); }
// have: '' für alle, 'missing' für die fehlenden Karten
function showArtist({ key, name }, g, l, have = '') {
  if (g !== game) setGame(g); if (l && l !== lang) setLang(l);
  showSet({ id: artistId(g, key), name, artist: key, game: g }, have); tab('search'); scrollTo(0, 0);
}
$('artist-folder').onclick = () => order.artistFolder(openSet);
function drawSets() {
  if (sealed.searching) return;
  if (master && (progress?.items !== items || progress.lang !== lang || progress.game !== game)) loadProgress();
  $('search-note').textContent = master ? progress.error || `Jede Karte zählt in jeder Ausführung, also ${GAMES[game].finishes} einzeln.` : '';
  const have = new Map();
  for (const i of items) if (i.lang === lang) have.set(i.set_id, (have.get(i.set_id) || new Set()).add(i.card_id));
  const series = new Map();
  for (const s of gameSets().flatMap(s => localSet(s))) { const k = s.series_name || 'Weitere'; series.set(k, [...(series.get(k) || []), s]); }
  const row = s => {
    const p = master && progress.sets?.get(s.id), n = master ? p?.owned || 0 : have.get(s.id)?.size || 0, total = master ? p?.total || 0 : s.total_count || s.official_count || 0;
    const b = el('button', 'set', el('b', '', setName({ ...s, set_name: s.name })), el('span', '', n ? `${n} von ${total}` : total ? String(total) : ''));
    if (n && total) { const p = el('progress'); p.max = total; p.value = n; p.setAttribute('aria-label', 'Gesammelt'); b.append(p); }
    b.onclick = () => showSet(s); return b;
  };
  const section = (name, list) => el('section', '', el('h2', '', name), ...list.map(row));
  const rank = name => (GAMES[game].series || []).indexOf(name);
  const started = [...series.values()].flat().filter(s => have.has(s.id));
  $('sets').replaceChildren(...(sets.length ? [calendar.tile()] : []), ...(started.length ? [section('Angefangen', started)] : []), ...[...series].sort(([a], [b]) => rank(a) - rank(b)).map(([name, list], n, all) => all.length > 1 ? fold(name, list, !n, row) : section(name, list)));
}
// Passt die Suche auf ganze Sets, stehen sie über den Karten.
function drawSetHits(q) {
  const wanted = words(q), hits = openSet || !wanted.length ? [] : gameSets().flatMap(s => localSet(s))
    .filter(s => { const t = plain(`${s.name} ${s.abbreviation || ''}`); return wanted.every(w => t.includes(w)); }).slice(0, 4);
  $('set-hits').replaceChildren(...hits.map(s => {
    const b = el('button', 'chip', `Set: ${setName({ ...s, set_name: s.name })}`); b.type = 'button';
    b.onclick = () => showSet(s); return b;
  }), ...(openSet ? [] : artists.find(game, lang, wanted, plain)).map(a => {
    const b = el('button', 'chip', `Illustrator: ${a.name}`); b.type = 'button';
    b.onclick = () => showArtist(a, game); return b;
  }));
}
function markOwned() {
  sealed.redraw();
  if (openSet) { if (found.length) drawSet(); return; }
  for (const b of $('results').children) { b.querySelector('.count')?.remove(); const n = partCount(b.tile); if (n) b.append(badge(n)); markPart(b, b.tile); }
}

// --- Karte hinzufügen oder ändern --------------------------------------------

let card = null, item = null, variants = [], prints = [];
for (const id of ['condition', 'page-condition']) { $(id).append(...Object.entries(CONDITIONS).map(([k, n]) => new Option(n, k))); $(id).value = 'NM'; }

// Ausführungen einer Karte mit Preis, die gewöhnlichste zuerst.
function arrange(vs, ps) {
  const finishes = FINISHES, simple = v => (v.price?.price == null ? 100 : 0) + ((v.subtype || 'unbegrenzt') !== 'unbegrenzt' ? 10 : 0) + v.stamps.length + (v.foil ? 1 : 0) + (v.size && v.size !== 'Standard' ? 1 : 0);
  return vs.map(v => ({ ...v, price: ps.find(p => p.card_id === v.card_id && p.variant_key === v.variant_key) }))
    .sort((a, b) => simple(a) - simple(b) || finishes.indexOf(a.finish) - finishes.indexOf(b.finish) || collator.compare(variantName(a), variantName(b)));
}
async function lookup(ids) {
  const [vs, ps] = (await Promise.all(['card_variants', 'variant_prices'].map(t => db.from(t).select('*').in('card_id', ids)))).map(check);
  return new Map(ids.map(id => [id, arrange(vs.filter(v => v.card_id === id), ps)]));
}

// Nimmt mehrere Karten auf einmal auf. save() lässt sich nach einem Fehler gefahrlos wiederholen:
// IDs und neue Anzahlen stehen vorher fest, deshalb zählt nichts doppelt.
async function addMany(list, folder, condition) {
  if (!fresh) settled = refresh(); await settled;
  if (!fresh) throw new Error(loadError || 'Load failed');
  const entries = new Map();
  for (const { card: c, variant_key } of list) { const key = `${c.card_id} ${c.lang} ${variant_key}`, e = entries.get(key); if (e) e.quantity++; else entries.set(key, { card: c, variant_key, quantity: 1 }); }
  const blank = i => i.purchase_price == null && !i.purchase_date && !i.note, inFolder = i => folder ? i.folders.size === 1 && i.folders.has(folder) : !i.folders.size;
  const rows = [], more = [];
  for (const e of entries.values()) {
    const same = items.find(i => i.card_id === e.card.card_id && i.lang === e.card.lang && i.variant_key === e.variant_key && i.condition === condition && blank(i) && inFolder(i));
    if (same) more.push({ id: same.id, quantity: same.quantity + e.quantity }); else rows.push({ id: crypto.randomUUID(), card_id: e.card.card_id, lang: e.card.lang, variant_key: e.variant_key, quantity: e.quantity, condition });
  }
  return { async save() {
    if (rows.length) check(await db.from('collection_items').upsert(rows, { onConflict: 'id', ignoreDuplicates: true }));
    await order.putInFolder(folder, rows.map(r => r.id));
    for (const m of more) if (!check(await db.from('collection_items').update({ quantity: m.quantity }).eq('id', m.id).select('id')).length) throw new Error('Ein Eintrag ist nicht mehr vorhanden.');
    for (const e of entries.values()) await order.fulfil(e.card, e.variant_key).catch(() => {});
    settled = refresh();
  } };
}

// Ausführungen, Preise und Namen einer Karte. Einmal geladene gelten eine Stunde.
const details = new Map();
async function loadDetails(c) {
  const data = (await Promise.all([db.from('card_variants').select('*').eq('card_id', c.card_id), db.from('variant_prices').select('*').eq('card_id', c.card_id),
    db.from('card_texts').select('lang,name,rarity,category,image_url,other_names').eq('card_id', c.card_id), db.from('set_texts').select('lang,name').eq('set_id', c.set_id), db.from('cards').select('illustrator').eq('id', c.card_id)])).map(check);
  details.set(c.card_id, { time: Date.now(), data }); return data;
}

// Die eigenen Angaben zu einer Karte, leer bei einer neuen.
function fillEntry(existing) {
  $('quantity').value = existing?.quantity ?? 1; $('condition').value = existing?.condition ?? 'NM';
  $('purchase-price').value = existing?.purchase_price != null ? (existing.purchase_price / 100).toFixed(2).replace('.', ',') : '';
  $('purchase-date').value = existing?.purchase_date ?? ''; $('note').value = existing?.note ?? '';
  $('extra').open = !!(existing && (existing.purchase_price != null || existing.purchase_date || existing.note));
  drawExtra();
  order.fillCard(existing); $('card-history').open = !!existing;
}

// swapped: Im offenen Fenster wechselt ein Eintrag der Sammlung auf eine andere Karte. Was eingetragen ist, bleibt stehen.
async function openCard(c, existing = null, wish = null, swapped = false) {
  c = { ...c, lang: c.lang || 'de' }; card = c; item = existing; variants = []; prints = []; drawHead(); $('card-lang-row').hidden = true; $('variants').hidden = false;
  const others = items.filter(i => i.card_id === c.card_id && i.id !== existing?.id);
  const markable = !existing && order.ready; order.drawOwned(markable ? others : []);
  $('card-owned').textContent = others.length && !markable ? `${existing ? 'Außerdem' : 'Schon'} in deiner Sammlung: ${others.map(i => `${i.quantity}× ${variantName(i)}${i.lang === c.lang ? '' : ` (${LANGS[i.lang] || i.lang})`}`).join('; ')}` : '';
  $('card-friends').replaceChildren(...friends.describe(c, existing));
  if (!swapped) fillEntry(existing);
  $('save').textContent = existing ? 'Speichern' : 'Hinzufügen'; $('save').disabled = true;
  $('remove').hidden = !existing; $('remove').textContent = 'Aus der Sammlung entfernen';
  const wished = wish || order.wishesFor(c)[0]; $('wish-open').disabled = true;
  $('wish-open').textContent = wished ? 'Wunsch ändern' : 'Wünschen'; $('wish-open').onclick = () => order.openWish(c, variants, wished);
  $('card-other').hidden = true; $('card-error').textContent = ''; drawArtists(existing?.card_id === c.card_id ? existing.illustrator : ''); trend.clearCard();
  // Bis alle Angaben da sind, halten graue Zeilen den Platz und der Rest bleibt unsichtbar. So rutscht nichts unter dem Finger weg.
  const kept = details.get(c.card_id), ready = kept && Date.now() - kept.time < HOUR ? kept.data : null, bar = () => el('div', 'variant');
  $('card').classList.toggle('loading', !ready); $('card-prices').replaceChildren(...(ready ? [] : Array.from({ length: 6 }, (_, n) => el(n % 2 ? 'dd' : 'dt', '', '\u00a0'))));
  $('variants').lastElementChild.replaceChildren(...(ready ? [] : [bar(), bar()]));
  if (!swapped) $('card').showModal(); $('card').scrollTop = 0; seatToast();
  try {
    const [vs, ps, ts, st, [made]] = ready || await loadDetails(c);
    if (card !== c) return; drawArtists(made?.illustrator);
    variants = arrange(vs, ps);
    const preset = existing?.card_id === c.card_id ? existing.variant_key : existing ? variants.find(v => v.finish === existing.finish)?.variant_key : wish?.variant_key ?? c.variant_key;
    if (!variants.length) throw new Error('Zu dieser Karte fehlt die Ausführung in der Datenbank.');
    $('variants').lastElementChild.replaceChildren(...variants.map((v, n) => {
      const r = el('input'); r.type = 'radio'; r.name = 'variant'; r.value = v.variant_key; r.checked = preset ? v.variant_key === preset : n === 0; r.onchange = () => { drawPrices(); drawImage(); };
      return el('label', 'variant', r, el('span', '', variantName(v)), el('span', '', money(v.price?.price)));
    }));
    $('variants').hidden = variants.length < 2;   // Gibt es nur eine, nennt drawHead sie neben dem Bild.
    // Deutsch und Englisch sind dieselbe Karte. Für die übrigen Sprachen sucht man bei Karten der Sammlung das Gegenstück aus.
    prints = ts.map(t => ({ ...t, set_name: st.find(s => s.lang === t.lang)?.name || c.set_name })).filter(t => LANGS[t.lang]);
    $('card-lang').replaceChildren(...Object.keys(LANGS).filter(l => prints.some(t => t.lang === l) || existing && GAMES[gameId(c.card_id)].langs.includes(l)).map(l => new Option(LANGS[l], l)));
    $('card-lang').value = c.lang; $('card-lang-row').hidden = $('card-lang').length < 2;
    Object.assign(card, prints.find(t => t.lang === c.lang)); drawHead();
    drawPrices(); $('save').disabled = $('wish-open').disabled = false;
  } catch (e) { if (card === c) { $('card-error').textContent = message(e); $('variants').lastElementChild.replaceChildren(); $('card-prices').replaceChildren(); } }
  if (card === c) $('card').classList.remove('loading');
}
initZoom($('card-image'), () => $('card-name').textContent, async () => {
  const c = card, variant = chosenVariant(), category = prints.find(t => t.lang === c.lang)?.category;
  const masks = gameId(c.card_id) === 'lorcana' && variant?.finish === 'foil' ? (await db.from('foil_masks').select('lang,url').eq('card_id', c.card_id)).data || [] : [];
  return foilOf(c, variant, category, masks.find(m => m.lang === c.lang)?.url);
});
// Ein Tipp auf den Namen zeigt alle Karten des Illustrators. Liegt die Karte über einem anderen Fenster, zum Beispiel
// dem Scanner, bleibt es beim Namen, sonst ginge die Arbeit darin verloren.
function drawArtists(credit) {
  const list = artistsOf(credit), c = card, busy = [...document.querySelectorAll('dialog[open]')].some(d => d !== $('card'));
  $('card-artist').hidden = !list.length;
  $('card-artist').replaceChildren('Illustration: ', ...list.flatMap((a, n) => {
    const b = el(busy ? 'span' : 'button', busy ? '' : 'plain', a.name);
    if (!busy) { b.type = 'button'; b.setAttribute('aria-label', `Alle Karten von ${a.name} zeigen`); b.onclick = () => { $('card').close(); showArtist(a, gameId(c.card_id), c.lang); }; }
    return n ? [' und ', b] : [b];
  }));
}
function drawImage() {
  const c = { ...card, variant_key: chosenVariant()?.variant_key ?? card.variant_key }, src = artOf(c) || card.card_id;
  if ($('card-image').dataset.src !== src || !$('card-image').firstChild) { $('card-image').dataset.src = src; $('card-image').replaceChildren(bigFace(c)); }
}
// Das kleine Bild liegt meist schon auf dem Gerät. Es füllt den Platz, bis das große da ist, und bleibt, falls das nicht lädt.
function bigFace(c) {
  const f = face(c, 'high'), i = f.querySelector('img'), art = artOf(c); if (!i || isPrivate(art)) return f;
  const small = pictureUrl(art, 'low'), failed = i.onerror; if (small === i.src) return f;
  i.style.background = `url("${small}") center/cover`; i.onload = () => { i.style.background = ''; };
  i.onerror = () => { i.style.background = ''; i.onload = null; i.onerror = failed; i.src = small; }; return f;
}
function drawHead() {
  $('price-note').textContent = gameId(card.card_id) !== 'pokemon' ? 'Preise von Cardmarket, alle Sprachen und Zustände zusammen.' : card.lang === 'ja' ? 'Preise von Cardmarket für die japanische Karte, alle Zustände zusammen.' : 'Preise von Cardmarket. Sie fassen Zustände und alle Sprachen außer Japanisch zusammen.';
  $('card-name').textContent = card.name;
  $('card-lang-shown').innerHTML = `${flag(card.lang)}${card.lang.toUpperCase()}<svg viewBox="0 0 24 24"><path d="m6 9.5 6 6 6-6"/></svg>`;
  drawImage();
  $('card-set').textContent = `${translation(card) ? translation(card) + ', ' : ''}${setName(card)} ${numberOf(card)}${card.rarity && card.rarity !== 'Keine' && !card.rarity.includes(' / ') ? ', ' + card.rarity : ''}${variants.length === 1 ? ', ' + variantName(variants[0]) : ''}`;
}
$('card-lang').onchange = () => {
  const next = $('card-lang').value, print = prints.find(t => t.lang === next), from = card, entry = item;
  if (print) { Object.assign(card, print); drawHead(); return; }
  $('card-lang').value = card.lang;   // Gilt erst, wenn eine Karte gewählt ist
  const swap = c => { if (card === from && $('card').open) openCard(c, entry, null, true); };
  // Zurück zur gespeicherten Karte geht es ohne Auswahl.
  const saved = entry.card_id !== card.card_id && details.get(entry.card_id)?.data[2].find(t => t.lang === next);
  if (saved) swap({ ...entry, ...saved }); else chooseCounterpart(card, prints.flatMap(t => [t.name, ...(t.other_names || [])]), next, swap);
};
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

// Zugeklappt nennt die Zeile „Kaufpreis und Notiz“, was schon eingetragen ist.
function drawExtra() {
  const price = cents($('purchase-price').value);
  $('extra-state').textContent = [price > 0 && money(price), $('note').value.trim() && 'Notiz'].filter(Boolean).join(', ');
}
$('purchase-price').oninput = $('note').oninput = drawExtra;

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
  // Erst den Stand nach dem letzten Speichern abwarten: Dieselbe Karte zweimal gescannt zählt so zusammen.
  $('save').disabled = true; if (!fresh) settled = refresh(); await settled;
  if (!fresh) { $('card-error').textContent = loadError || message('Load failed'); $('save').disabled = false; return; }
  const v = chosenVariant(), row = {
    card_id: card.card_id, lang: card.lang, variant_key: v.variant_key, quantity, condition: $('condition').value,
    purchase_price: price, purchase_date: $('purchase-date').value || null, note: $('note').value.trim() || null,
  };
  const same = items.find(i => i.id !== item?.id && ['card_id', 'lang', 'variant_key', 'condition', 'purchase_price', 'purchase_date', 'note'].every(k => i[k] === row[k]) && order.sameFolders(i));
  if (order.ready) row.trade_quantity = trade;
  let id = item?.id ?? same?.id, extra;
  try {
    const table = db.from('collection_items');
    // select() macht sichtbar, wenn der Eintrag inzwischen auf einem anderen Gerät gelöscht wurde.
    const saved = check(item ? await table.update(row).eq('id', item.id).select('id')
      : same ? await table.update({ quantity: same.quantity + quantity, ...(trade && { trade_quantity: same.trade_quantity + trade }) }).eq('id', same.id).select('id')
        : await table.insert(row).select('id'));
    if (!saved.length) throw new Error('Der Eintrag ist nicht mehr vorhanden.');
    const isNew = !item; id = saved[0].id;
    extra = item || !same ? { folders: order.cardFolders(), trade_quantity: trade } : { folders: same.folders, trade_quantity: same.trade_quantity + (trade || 0) };
    if (item || !same) {
      // Scheitert erst das Einsortieren, ändert ein zweiter Versuch den Eintrag, statt ihn doppelt anzulegen.
      const before = item?.folders; item ||= { ...row, id: saved[0].id, folders: new Set() };
      await order.saveFolders(item.id, before);
    }
    const granted = isNew && await order.fulfil(card, v.variant_key).catch(() => false);
    $('card').close();
    const text = !isNew ? 'Gespeichert' : `${quantity > 1 ? quantity + '× ' : ''}${title(card)} hinzugefügt${granted ? ' und von der Wunschliste genommen' : ''}`;
    if (!scan.saved(text, quantity)) toast(text);
    settled = refreshOne(id, extra);
  } catch (err) { $('card-error').textContent = message(err); settled = refresh(); }
  $('save').disabled = false;
};
// Entfernen wirkt sofort und lässt sich kurz zurücknehmen. Bei einer einzelnen Karte fragt die App deshalb nicht nach, bei mehreren schon (ordnung.js). gone: Einträge, die auch ein
// gerade laufender Abruf nicht wieder zeigen darf.
const gone = new Set();
const withItems = list => {
  const known = new Set(items.map(i => i.id)); for (const i of list) gone.delete(i.id);
  items = [...items, ...list.filter(i => !known.has(i.id))].sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)); redrawAll(undefined, false);
};
const withoutItems = list => { for (const i of list) gone.add(i.id); items = items.filter(i => !gone.has(i.id)); redrawAll(undefined, false); };
const recount = () => { trend.load(shownItems(), undefined, view); keepStand(); setBinders.load(); progress = null; if (master && !openSet && !$('query').value.trim()) drawSets(); };
const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, n) => list.slice(n * size, (n + 1) * size));
const nameOf = list => list.length === 1 ? `${list[0].quantity > 1 ? list[0].quantity + '× ' : ''}${title(list[0])}` : cards(sum(list, i => i.quantity));
function removeItems(list) {
  const owner = user.id, here = () => user?.id === owner, time = list.length > 1 ? 12000 : undefined; let back = false;
  if ($('card').open && list.some(i => i.id === item?.id)) $('card').close();
  withoutItems(list);
  // Die Datenbank gibt die gelöschten Zeilen vollständig zurück. Genau sie kommen bei „Rückgängig“ wieder hinein, mit Kaufdatum, Notiz und Tauschzahl.
  // In Paketen, damit die Adresse nicht zu lang wird. Scheitert eines, bleiben nur dessen Karten in der Sammlung.
  const removed = Promise.allSettled(chunks(list, 100).map(async part => check(await db.from('collection_items').delete().in('id', part.map(i => i.id)).select('*')))).then(results => {
    const rows = results.flatMap(r => r.value || []), kept = chunks(list, 100).filter((_, n) => results[n].status === 'rejected').flat();
    if (!here()) return rows;
    if (kept.length) { withItems(kept); if (!back) toast(`${nameOf(kept)} ${sum(kept, i => i.quantity) === 1 || kept.length === 1 ? 'ist' : 'sind'} noch da. ${message(results.find(r => r.reason).reason)}`, rows.length ? { run: undo, time } : undefined); }
    if (rows.length && !back) recount();
    return rows;
  });
  settled = removed;
  const restore = async () => {
    if (!here()) return; back = true; withItems(list);
    const rows = await removed; if (!here()) return;
    const ids = new Set(rows.map(r => r.id)), mine = list.filter(i => ids.has(i.id));
    try {
      for (const part of chunks(rows, 500)) check(await db.from('collection_items').upsert(part, { onConflict: 'id', ignoreDuplicates: true }));
      for (const f of order.folderList()) for (const part of chunks(mine.filter(i => i.folders.has(f.id)), 500)) await order.putInFolder(f.id, part.map(i => i.id));
      if (here()) rows.length === list.length ? recount() : await refresh();   // Manche Einträge fehlten schon oder sind geblieben
    } catch (e) { if (here()) { withoutItems(mine); toast(message(e), { label: 'Noch einmal', run: undo, time }); } }
  };
  const undo = () => { settled = restore(); };
  toast(`${nameOf(list)} ${list.length > 1 ? 'gelöscht' : 'entfernt'}`, { run: undo, time });
}
$('remove').onclick = () => {
  if (!navigator.onLine) { $('card-error').textContent = message('Load failed'); return; }
  const i = item; $('card').close(); removeItems([i]);
};

// --- Preisentwicklung --------------------------------------------------------

const trend = initTrend({ rpc: async (name, args) => check(await db.rpc(name, args)), el, money, face, openCard, variantName, numberOf, message, title, foreign, sealedRow: (i, from) => sealed.ownRow(i, from) });

const artists = initArtists({ rpc: async (name, args) => check(await db.rpc(name, args)) });

// --- Ordnung und Scannen ------------------------------------------------------------------

const order = initOrder({
  get db() { return db; }, items: () => items, sealed: () => sealed.items(), sets: () => sets, copiesOf, search: matches, words, currentFilter, finishes: FINISH, langs: LANGS, games: GAMES, myGames, inView, viewName: () => GAMES[view]?.name, gameId, el, check, message, money, cents, cards, face, rescope, toast, variantName, numberOf, title, setName, foreign, refresh, redraw: drawCollection, wishHint: () => alarm.wishHint(), saveTrade, removeItems, showArtist, showCollection: () => tab('collection'), game: () => game,
});
initBackup({
  get db() { return db; }, items: () => items, sealed: () => sealed, sets: () => sets, userId: () => user.id, el, check, message, cards, toast, variantName, numberOf, face, refresh, folderNames: order.folderNames, wishesFor: order.wishesFor,
});
const profile = initProfile({
  get db() { return db; }, userId: () => user.id, email: () => user?.email || '', items: () => items, check, message, toast, title, gamesChanged, changed: () => { friends.drawList(); keepStand(); },
});
const trades = initTrades({
  get db() { return db; }, el, check, message, money, cards, toast, face, variantName, numberOf, title, setName, foreign, person: id => friends.person(id), reload: () => friends.load(), refresh: () => settled = refresh(),
});
// Kommt neuer Stand von Freunden, die sichtbaren Ansichten auffrischen.
const friends = initFriends({
  get db() { return db; }, items: () => items, wishes: () => order.wishes, userId: () => user?.id, profile, el, check, message, money, cards, toast, pocket, face, openCard, variantName, numberOf, title, setName, langs: LANGS, showTab: () => { tab('swap'); order.go('friends'); }, alarmHint: () => alarm.friendHint(), words, search: matches,
  trades, openDeal: id => deal.open(id), changed: () => { drawCollection(); markOwned(); deal.refresh(); keepStand(); },
});
const deal = initDeal({
  get db() { return db; }, items: () => items, wishes: () => order.wishes, friends, language: () => lang, game: () => game, gameArg, example, el, check, message, money, cents, cards, toast, pocket, face, variantName, numberOf, title, setName, foreign, words, search: matches, rankVariants: arrange, conditions: CONDITIONS, trades,
});
const decks = initDecks({
  get db() { return db; }, items: () => items, sets: () => sets, wishes: () => order.wishes, language: () => lang, myGames, view: () => view, reveal, game: () => view || game, el, check, message, money, cards, toast, pocket, face, title, setName, numberOf, foreign, words, search: matches, openCard, refresh,
  changed: () => { drawGames(); decks.draw(); keepStand(); },
});
const setBinders = initSetBinders({
  get db() { return db; }, items: () => items, sets: () => sets, wishes: () => order.wishes, scope: () => order.scope, view: () => view, myGames, reveal, game: () => game, language: () => lang, langs: LANGS, finishes: FINISHES, el, check, message, money, cents, cards, toast, face, title, setName, numberOf, variantName, openCard, refresh, keptSet, freshSet, stale: s => Date.now() - s.time > HOUR,
  changed: () => { drawCollection(); $('set-binder').hidden = !setBinders.ready; keepStand(); },
});
$('wish-market').onclick = () => setBinders.exportWishes(order.wishes);
const sealed = initSealed({
  get db() { return db; }, el, check, message, money, cents, toast, sets: () => sets, game: () => game, inView, language: () => lang, trend, refresh,
  openSearch() { openSet = null; $('query').value = ''; tab('search'); search(); },
  changed: () => { redrawAll(); keepStand(); },
});
$('search-what').onclick = e => { const next = e.target.closest('[data-what]')?.dataset.what; if (next) { sealed.show(next === 'sealed'); search(); } };
const stats = initStats({
  items: () => items.filter(inView), sealed: shownStock, el, money, cards, setName, row: trend.row, change: trend.change,
  // Zeigt in der Ansicht „Karten“ nur, was zu einer Zeile der Verteilung gehört.
  filterBy(field, value) { tab('collection'); order.home(); $(field).value = value; drawCollection(); },
});
const share = initShare({ get db() { return db; }, userId: () => user.id, check, message, toast });
const alarm = initAlarm({
  get db() { return db; }, items: () => items, userId: () => user?.id, el, check, message, money, toast, face, openCard, variantName, numberOf, title, foreign,
});
const scan = initScan({
  sets: () => sets, openCard, pocket, el, ownedCount, numberOf, language: () => lang, game: () => game, playing: () => playable().length > 1 && GAMES[game].name, askGame: () => chooseGame('scan'), userId: () => user?.id, cards, message, variantName, lookup, addMany,
  folders: () => order.ready ? order.folderList() : [], openFolder: () => order.folderList().some(f => f.id === order.scope) ? order.scope : '',
});
const chooseCounterpart = initCounterpart({
  get db() { return db; }, el, check, message, pocket, numberOf, setName, sets: () => sets, owned: ownedCount,
});
const calendar = initCalendar({
  el, sets: () => sets, language: () => lang, game: () => game, setName, openSet: showSet,
  owned: id => new Set(items.filter(i => i.set_id === id && i.lang === lang).map(i => i.card_id)).size,
});
initCounter({ el, game: () => game, playable });
setGame(game);
initSheets();
initComputer({ toast, tab });
initDevice(() => { updateReady = true; $('update').hidden = false; });
$('update').lastElementChild.onclick = () => location.reload();
initVersions({ el, toast });
// Wer auf diesem Gerät angemeldet war, sieht seine Sammlung sofort. Die Anmeldung wird nebenher geprüft.
if (db && rememberedUser()) enter(rememberedUser());
$('scan-open').onclick = $('empty-scan').onclick = scan.open;

// Nach längerer Pause neu laden, damit Preise und Änderungen vom anderen Gerät ankommen.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (user && !document.querySelector('dialog[open]') && Date.now() - hiddenAt > 300000) refresh();
});
