// Statistik im Fenster „Wert der Sammlung“: Gewinn seit dem Kauf, wertvollste Karten, Verteilung nach Set und Seltenheit.
const $ = id => document.getElementById(id);
const TOP = 10, BARS = 6, UNKNOWN = 'Ohne Angabe';
const sum = (list, f) => list.reduce((n, i) => n + f(i), 0);
const share = new Intl.NumberFormat('de-DE', { style: 'percent', maximumFractionDigits: 0 });
const part = (n, all) => !all ? '' : n && n / all < 0.01 ? 'unter 1 %' : share.format(n / all);

// app: items(), sealed() (Bestand aus versiegelt.js), el, money, cards(zahl), setName, row(zeile) und change(vorher, jetzt) aus verlauf.js, filterBy(feld, wert)
export function initStats(app) {
  const { el, money, cards } = app;
  let view = 'trend', by = 'value';
  const full = new Set();  // Verteilungen, die vollständig gezeigt werden
  const title = text => el('h3', '', text), note = text => el('p', 'quiet', text);

  function profit(items) {
    const bought = items.filter(i => i.purchase_price != null && i.price != null);
    if (!bought.length) return [title('Gewinn seit dem Kauf'), note('Trage bei einer Karte unter „Kaufpreis und Notiz“ ein, was du bezahlt hast. Dann siehst du hier Gewinn und Verlust.')];
    const paid = sum(bought, i => i.purchase_price * i.quantity), now = sum(bought, i => i.price * i.quantity), n = sum(bought, i => i.quantity), all = sum(items, i => i.quantity);
    const total = app.change(paid, now); total.classList.add('figure');
    const moved = bought.map(i => ({ i, from: i.purchase_price, d: i.price - i.purchase_price })).sort((a, b) => b.d - a.d);
    const group = (name, list) => list.length ? [note(name), ...list.map(app.row)] : [];
    return [title('Gewinn seit dem Kauf'), total,
      note(`Bezahlt ${money(paid)}, jetzt ${money(now)}. ${n === all ? 'Alle Karten sind dabei.' : `Gerechnet mit ${n.toLocaleString('de-DE')} von ${cards(all)}, bei den anderen fehlt der Kaufpreis oder der heutige Preis.`}`),
      ...group('Am meisten gewonnen, je Karte', moved.filter(m => m.d > 0).slice(0, 3)), ...group('Am meisten verloren, je Karte', moved.filter(m => m.d < 0).reverse().slice(0, 3))];
  }

  function best(items, worth) {
    const same = new Map();  // Dieselbe Karte in mehreren Einträgen steht nur einmal da.
    for (const i of items) if (i.price) { const k = `${i.card_id} ${i.variant_key} ${i.lang}`, s = same.get(k); s ? s.n += i.quantity : same.set(k, { i, n: i.quantity }); }
    const list = [...same.values()].sort((a, b) => b.i.price - a.i.price).slice(0, TOP);
    if (!list.length) return [];
    const together = sum(list, s => s.i.price * s.n);
    return [title('Wertvollste Karten'), note(`Zusammen ${money(together)}, das sind ${part(together, worth)} vom Wert aller Karten.`), ...list.map(app.row)];
  }

  function spread(name, field, items, keyOf, nameOf) {
    const groups = new Map();
    for (const i of items) { const k = keyOf(i), g = groups.get(k) || { k, name: nameOf(i), n: 0, value: 0 }; g.n += i.quantity; g.value += (i.price || 0) * i.quantity; groups.set(k, g); }
    const list = [...groups.values()].sort((a, b) => b[by] - a[by] || b.n - a.n), most = list[0][by], all = sum(list, g => g[by]);
    const shown = full.has(field) || list.length <= BARS + 1 ? list : list.slice(0, BARS), rest = list.slice(shown.length);
    const rows = shown.map(g => {
      const bar = el('span', 'share'); bar.style.setProperty('--part', most ? g[by] / most : 0);
      const b = el('button', 'spread', el('span', 'name', g.name), el('span', 'num', by === 'value' ? money(g.value) : cards(g.n)), el('span', 'of', part(g[by], all)), bar);
      b.type = 'button'; b.disabled = !g.k; b.onclick = () => { $('value').close(); app.filterBy(field, g.k); }; return b;
    });
    if (rest.length) {
      const amount = sum(rest, g => g[by]), more = el('button', 'plain', `${rest.length} weitere anzeigen, zusammen ${by === 'value' ? money(amount) : cards(amount)}`);
      more.type = 'button'; more.onclick = () => { full.add(field); draw(); }; rows.push(more);
    }
    return el('section', '', title(name), ...rows);
  }

  function closed(cardWorth) {
    const stock = app.sealed(), worth = stock.worth(), bought = stock.items().filter(i => i.purchase_price != null && i.price != null);
    if (!stock.count()) return [];
    const out = [title('Versiegelte Produkte'), note(`${stock.products(stock.count())}, zusammen ${money(worth)}, das sind ${part(worth, worth + cardWorth)} vom Gesamtwert.`)];
    if (bought.length) {
      const total = app.change(sum(bought, i => i.purchase_price * i.quantity), sum(bought, i => i.price * i.quantity)); total.classList.add('figure');
      const n = sum(bought, i => i.quantity); out.push(total, note(`Seit dem Kauf. ${n === stock.count() ? 'Alle Produkte sind dabei.' : `Gerechnet mit ${n} von ${stock.products(stock.count())}, bei den anderen fehlt der Kaufpreis oder der heutige Preis.`}`));
    }
    return [el('section', '', ...out)];
  }

  function draw() {
    const items = app.items(), stats = view === 'stats';
    for (const b of $('value-parts').children) b.setAttribute('aria-pressed', String(b.dataset.part === view));
    $('value-trend').hidden = stats; $('value-stats').hidden = !stats;
    if (!stats || !$('value').open) return;
    const worth = sum(items, i => (i.price || 0) * i.quantity);
    if (!items.length) { $('value-stats').replaceChildren(...closed(worth)); return; }
    const top = best(items, worth);
    const choice = el('div', 'segments', ...[['value', 'Nach Wert'], ['n', 'Nach Anzahl']].map(([k, text]) => {
      const b = el('button', '', text); b.type = 'button'; b.setAttribute('aria-pressed', String(by === k));
      b.onclick = () => { by = k; draw(); $('value-stats').querySelector('.segments [aria-pressed=true]').focus(); }; return b;
    }));
    choice.setAttribute('role', 'group'); choice.setAttribute('aria-label', 'Verteilung berechnen');
    // Ohne einen einzigen Kaufpreis steht nur ein Hinweis da, er kommt dann zuletzt.
    const gain = el('section', '', ...profit(items)), known = items.some(i => i.purchase_price != null && i.price != null);
    $('value-stats').replaceChildren(...(known ? [gain] : []), ...(top.length ? [el('section', '', ...top)] : []), ...closed(worth),
      el('section', '', title('Verteilung der Karten'), choice, note('Tippe auf eine Zeile, um ihre Karten zu sehen.')),
      spread('Sets', 'set-filter', items, i => i.set_id, app.setName),
      spread('Seltenheit', 'rarity-filter', items, i => i.rarity || '', i => !i.rarity ? UNKNOWN : i.rarity === 'Keine' ? 'Ohne Seltenheit' : i.rarity), ...(known ? [] : [gain]));
  }
  $('value-parts').onclick = e => { const next = e.target.closest('[data-part]')?.dataset.part; if (next) { view = next; draw(); } };
  $('value-open').addEventListener('click', () => { full.clear(); draw(); });
  return { draw };
}
