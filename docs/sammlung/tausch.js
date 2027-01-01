// Tauschrechner: beide Seiten zusammenstellen und den Wert vergleichen. Den Abschluss übernimmt abschluss.js.
import { queryOf } from './spiele.js?v=6';

const $ = id => document.getElementById(id);
const FAIR = 0.05, FAIR_CENTS = 50;  // Bis 5 % oder 50 Cent Unterschied gilt der Tausch als fair.
const sum = (list, f) => list.reduce((n, i) => n + f(i), 0);
const key = c => `${c.card_id} ${c.lang || 'de'}`;

// app: db, items(), wishes(), friends (freunde.js), language(), el, check, message, money, cents, cards(zahl), toast, pocket, face, variantName, numberOf, title, setName, foreign, words, search(karte, wörter), rankVariants(ausführungen, preise), conditions (Kürzel -> Name), trades (abschluss.js)
export function initDeal(app) {
  const { el, check, money, cards } = app;
  // Zeile: id, c (Karte), n, max, price (Cent oder null), own (Preis selbst eingetragen), text (Eingabe); bei Karten aus dem Katalog auch variants
  let sides = { give: [], get: [] }, partner = null, theirs = [], loaded = null, run = 0;
  const friend = () => app.friends.sharing().find(p => p.friend_id === partner) || null;
  const stock = side => side === 'give' ? app.items() : theirs;

  function reset() { run++; sides = { give: [], get: [] }; partner = null; theirs = []; loaded = null; }

  // Seit dem Zusammenstellen kann sich der Bestand geändert haben.
  function renew() {
    if (partner && !friend()) { partner = null; theirs = []; loaded = null; }
    for (const side of ['give', 'get']) {
      const now = new Map(stock(side).map(i => [i.id, i]));
      sides[side] = sides[side].flatMap(l => {
        if (l.catalog || side === 'get' && partner && loaded !== partner) return [l];
        const c = now.get(l.id); if (!c) return [];
        return [Object.assign(l, { c, max: c.quantity, n: Math.min(l.n, c.quantity) }, !l.own && { price: c.price })];
      });
    }
  }

  function open(id) {
    choose(id ?? partner ?? app.friends.sharing()[0]?.friend_id ?? null); $('deal').showModal(); $('deal').scrollTop = 0;
  }
  async function choose(next) {
    if (next !== partner) { sides.get = sides.get.filter(l => l.catalog); theirs = []; loaded = null; }
    partner = next; draw(); if (!friend()) return;
    const mine = ++run;
    try { const list = await app.friends.cards(next); if (mine !== run) return; theirs = list; loaded = next; $('deal-error').textContent = ''; draw(); }
    catch (e) { if (mine === run) $('deal-error').textContent = app.message(e); }
    if (mine === run && $('deal-pick').open) drawPick();
  }
  $('deal-open').onclick = () => open();
  $('deal-partner').onchange = () => choose($('deal-partner').value || null);
  const clear = () => { sides = { give: [], get: [] }; draw(); };
  $('deal-clear').onclick = clear;
  $('deal-finish').onclick = () => {
    const lines = side => sides[side].map(l => ({ ...l.c, lang: l.c.lang || 'de', item_id: l.catalog ? null : l.id, listed: !l.catalog, quantity: l.n, price: l.price }));
    app.trades.draft(friend()?.friend_id || null, lines('give'), lines('get'), () => { clear(); $('deal').close(); });
  };

  // --- Beide Seiten ---
  const total = side => sum(sides[side], l => (l.price || 0) * l.n), unpriced = () => sum([...sides.give, ...sides.get].filter(l => l.price == null), l => l.n);
  const kind = c => [app.numberOf(c), app.setName(c)].join(' ') + app.foreign(c);

  function line(side, l) {
    const { c } = l, less = el('button', '', '−'), more = el('button', '', '+'), n = el('span', 'n', String(l.n)), price = el('input'), label = app.title(c);
    less.type = more.type = 'button'; more.disabled = l.n >= l.max;
    less.setAttribute('aria-label', l.n > 1 ? `${label}: eine weniger` : `${label} herausnehmen`); more.setAttribute('aria-label', `${label}: eine mehr`);
    less.onclick = () => { if (!--l.n) sides[side] = sides[side].filter(x => x !== l); draw(); };
    more.onclick = () => { l.n++; draw(); };
    price.type = 'text'; price.inputMode = 'decimal'; price.placeholder = 'Preis'; price.setAttribute('aria-label', `${label}: Preis je Karte in Euro`);
    const shown = () => l.price == null ? '' : (l.price / 100).toFixed(2).replace('.', ',');
    price.value = l.text ?? shown();
    const valid = () => price.setAttribute('aria-invalid', String(Number.isNaN(app.cents(price.value))));
    valid();
    price.oninput = () => { const v = app.cents(price.value); l.text = price.value; l.own = true; l.price = Number.isNaN(v) ? null : v; valid(); drawBalance(); };
    // Leer gelassen gilt wieder der Preis von Cardmarket.
    // Kein draw(): Der Tipp, der das Feld verlässt, träfe sonst einen ausgetauschten Knopf.
    price.onchange = () => {
      if (!price.value.trim()) { l.own = false; l.price = l.market ?? c.price ?? null; }
      if (l.price != null) delete l.text;
      price.value = l.text ?? shown(); valid(); drawBalance();
    };
    price.onkeydown = e => { if (e.key === 'Enter') price.blur(); };
    let what = el('span', 'sub', [app.variantName(c), c.condition].filter(Boolean).join(', '));
    if (l.variants?.length > 1) {
      what = el('select'); what.setAttribute('aria-label', `${label}: Ausführung`);
      what.append(...l.variants.map(v => new Option(`${app.variantName(v)} (${money(v.price?.price)})`, v.variant_key))); what.value = c.variant_key;
      what.onchange = () => { setVariant(l, l.variants.find(v => v.variant_key === what.value)); draw(); };
    } else if (l.catalog) what = el('span', 'sub', app.variantName(c));
    // Bei Karten aus einer Sammlung steht der Zustand fest.
    if (l.catalog) {
      const state = el('select'); state.setAttribute('aria-label', `${label}: Zustand`);
      state.append(...Object.keys(app.conditions).map(k => new Option(k, k))); state.value = c.condition;
      state.onchange = () => { l.c = { ...l.c, condition: state.value }; }; what = el('div', 'deal-kind', what, state);
    }
    return el('div', 'deal-line', app.face(c), el('span', 'name', label), el('span', 'sub', kind(c)), what,
      el('div', 'deal-set', el('span', 'deal-count', less, n, more), el('label', 'deal-price', price, el('span', '', '€'))));
  }
  function setVariant(l, v) {
    l.c = { ...l.c, variant_key: v.variant_key, finish: v.finish, subtype: v.subtype, stamps: v.stamps, foil: v.foil, size: v.size };
    l.market = l.price = v.price?.price ?? null; l.own = false; delete l.text;
  }

  function draw() {
    renew();
    const some = app.friends.sharing();
    $('deal-partner-row').hidden = !some.length;
    $('deal-partner').replaceChildren(...some.map(p => new Option(p.name, p.friend_id)), new Option('Jemand anderem', '')); $('deal-partner').value = partner || '';
    for (const side of ['give', 'get']) $(`deal-${side}`).replaceChildren(...sides[side].map(l => line(side, l)));
    drawBalance();
  }

  function drawBalance() {
    const give = total('give'), get = total('get'), d = give - get, both = sides.give.length && sides.get.length, open = unpriced(), who = friend()?.name;
    $('deal-give-sum').textContent = money(give); $('deal-get-sum').textContent = money(get);
    $('deal-scale').style.setProperty('--part', give + get ? give / (give + get) : 0.5);
    $('deal-scale').hidden = $('deal-tools').hidden = $('deal-finish').hidden = !(sides.give.length || sides.get.length);
    const fair = Math.abs(d) <= Math.max(FAIR_CENTS, Math.max(give, get) * FAIR), more = money(Math.abs(d));
    $('deal-verdict').className = both && !open && fair ? 'met' : '';
    $('deal-verdict').textContent = !both ? 'Lege auf beide Seiten Karten.' : open ? `${cards(open)} ohne Preis` : fair ? 'Fairer Tausch' : d > 0 ? `Du gibst ${more} mehr` : `Du bekommst ${more} mehr`;
    $('deal-hint').textContent = !both ? '' : open ? 'Trage einen Wert ein, sonst stimmt der Vergleich nicht.' : fair ? (d ? `Unterschied nur ${more}` : 'Beide Seiten sind genau gleich viel wert.')
      : d > 0 ? `Ausgeglichen wäre es, wenn ${who || 'die andere Seite'} ${more} drauflegt.` : `Ausgeglichen wäre es, wenn du ${more} drauflegst.`;
  }

  // --- Vorschlag als Text ---
  $('deal-share').onclick = async () => {
    const list = side => sides[side].map(l => {
      const v = app.variantName(l.c);
      return `${l.n > 1 ? l.n + '× ' : ''}${app.title(l.c)} (${kind(l.c)}${v && v !== 'Normal' ? `, ${v}` : ''})${l.c.condition ? `, ${l.c.condition}` : ''}, ${money(l.price)}`;
    }).join('\n') || 'noch nichts';
    const text = `Tauschvorschlag\n\nIch gebe (${money(total('give'))}):\n${list('give')}\n\nIch bekomme (${money(total('get'))}):\n${list('get')}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); app.toast('Vorschlag kopiert'); }
    } catch (err) { if (err?.name !== 'AbortError') app.toast('Teilen hat nicht geklappt'); }
  };

  // --- Karten auswählen ---
  let picking = 'give', catalog = false, hits = [], hitRun = 0, timer;
  for (const side of ['give', 'get']) $(`deal-${side}-add`).onclick = () => {
    picking = side; catalog = side === 'get' && !friend(); hits = []; $('deal-query').value = '';
    drawPick(); $('deal-pick').showModal(); $('deal-pick').scrollTop = 0; if (catalog) $('deal-query').focus();
  };
  $('deal-pick').addEventListener('close', () => { hitRun++; $('deal-cards').replaceChildren(); });
  $('deal-from').onclick = e => { const b = e.target.closest('[data-from]'); if (!b) return; catalog = b.dataset.from === 'all'; drawPick(); if (catalog) find(); };
  $('deal-query').oninput = () => { clearTimeout(timer); timer = setTimeout(() => catalog ? find() : drawPick(), catalog ? 250 : 120); };
  $('deal-query').onkeydown = e => { if (e.key === 'Enter') $('deal-query').blur(); };
  for (const g of [$('deal-langs'), $('deal-langs').previousElementSibling]) g.addEventListener('click', e => { if (e.target.closest('button')) find(); });

  async function find() {
    const q = $('deal-query').value.trim(), mine = ++hitRun;
    if (!q) { hits = []; drawPick(); return; }
    $('deal-note').textContent = 'Suche läuft …';
    try {
      const list = check(await app.db.rpc('search_cards', { p_query: queryOf(q, app.game()), p_lang: app.language(), ...app.gameArg(), p_limit: 60, p_offset: 0 }));
      if (mine !== hitRun) return; hits = list; drawPick();
      if (!hits.length) $('deal-note').textContent = `Nichts gefunden. Versuche nur den Namen oder nur die Nummer, ${app.example()}.`;
    } catch (e) { if (mine === hitRun) $('deal-note').textContent = app.message(e); }
  }

  // Was die andere Seite sucht, steht vorn, danach die Tauschliste, dann alles Übrige nach Wert.
  function ranked() {
    const give = picking === 'give', p = friend(), wishes = give ? p?.wishes || [] : app.wishes(), wanted = new Map();
    for (const w of wishes) wanted.set(key(w), [...(wanted.get(key(w)) || []), w.variant_key]);
    const rank = i => wanted.get(key(i))?.some(v => !v || v === i.variant_key) ? 0 : i.trade_quantity ? 1 : 2;
    const text = ['', 'Tauschliste', '']; text[0] = give ? `Sucht ${p?.name}` : 'Suchst du';
    const q = app.words($('deal-query').value);
    return stock(picking).filter(i => !q.length || app.search(i, q)).map(i => ({ i, r: rank(i) })).sort((a, b) => a.r - b.r || (b.i.price || 0) - (a.i.price || 0)).map(o => ({ ...o, text: text[o.r] }));
  }
  const sub = c => { const v = app.variantName(c); return ['Normal', ''].includes(v) ? app.numberOf(c) : v; };
  const chosen = c => sum(sides[picking].filter(l => catalog ? l.catalog && key(l.c) === key(c) : l.id === c.id), l => l.n);
  function pickBar() { const n = sum(sides[picking], l => l.n); $('deal-picked').textContent = n ? `${cards(n)}, ${money(total(picking))}` : 'Tippe Karten an'; }

  function drawPick() {
    const p = friend(), give = picking === 'give';
    $('deal-pick-title').textContent = give ? 'Was gibst du?' : 'Was bekommst du?';
    $('deal-from').hidden = give || !p; if (p) $('deal-from').firstElementChild.textContent = `Karten von ${p.name}`;
    for (const b of $('deal-from').children) b.setAttribute('aria-pressed', String((b.dataset.from === 'all') === catalog));
    $('deal-langs').hidden = !catalog; $('deal-query').placeholder = catalog ? 'z. B. Glurak 4/102' : 'Name, Set, Nummer';
    const waiting = !catalog && !give && loaded !== partner, list = catalog ? hits.map(i => ({ i, text: '' })) : waiting ? [] : ranked();
    $('deal-note').textContent = catalog ? ($('deal-query').value.trim() ? '' : 'Suche die Karte, die du bekommen sollst.') : waiting ? $('deal-error').textContent || 'Karten werden geladen …'
      : list.length ? '' : stock(picking).length ? 'Keine Karte passt dazu.' : give ? 'Deine Sammlung ist noch leer.' : `${p.name} hat noch keine Karten eingetragen.`;
    const nodes = list.map(({ i, text }) => {
      const b = app.pocket(i, 0, catalog ? kind(i) : sub(i), i.price, () => take(i, b));
      if (!catalog) b.append(el('span', text && text !== 'Tauschliste' ? 'target met' : 'target', [i.quantity > 1 ? `${i.quantity}×` : '', i.condition, text].filter(Boolean).join(', ')));
      count(b, i); return b;
    }), pages = [];
    for (let n = 0; n < nodes.length; n += 9) pages.push(el('div', 'page', ...nodes.slice(n, n + 9)));
    $('deal-cards').replaceChildren(...pages); pickBar();
  }
  function count(b, c) {
    b.querySelector('.count')?.remove(); const n = chosen(c); b.classList.toggle('taken', !!n); if (!n) return;
    const s = el('span', 'count', String(n)); s.setAttribute('aria-label', `${n} im Tausch`); b.append(s);
  }
  // Jeder Tipp legt ein Exemplar dazu. Sind alle dabei, nimmt der nächste sie wieder heraus.
  async function take(c, b) {
    const side = picking, fromCatalog = catalog, l = sides[side].find(x => fromCatalog ? x.catalog && key(x.c) === key(c) : x.id === c.id);
    if (l && !fromCatalog && l.n >= l.max) sides[side] = sides[side].filter(x => x !== l);
    else if (l) l.n = Math.min(l.n + 1, l.max);
    else if (!fromCatalog) sides[side].push({ id: c.id, c, n: 1, max: c.quantity, price: c.price });
    else {
      b.disabled = true;
      try {
        const [vs, ps] = (await Promise.all(['card_variants', 'variant_prices'].map(t => app.db.from(t).select('*').eq('card_id', c.card_id)))).map(check);
        const variants = app.rankVariants(vs, ps), added = { id: `katalog ${key(c)}`, catalog: true, c: { ...c, condition: 'NM' }, n: 1, max: 99, price: c.price, market: c.price, variants };
        if (variants.length) setVariant(added, variants[0]);
        sides[side].push(added);
      } catch (e) { $('deal-note').textContent = app.message(e); }
      b.disabled = false;
    }
    count(b, c); pickBar(); draw();
  }
  return { open, reset, refresh() { if ($('deal').open && !$('deal').contains(document.activeElement?.closest('input, select'))) draw(); } };
}
