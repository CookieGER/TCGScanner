// Preisentwicklung: Kurve für die ganze Sammlung, Kurve je Karte, größte Veränderungen und die kleine Kurve im Kopf der Sammlung.
const $ = id => document.getElementById(id);
const DAY = 86400000, H = 132, TOP = 12, BOTTOM = 24, GUTTER = 70;
const RANGES = [['7 T', 7, '7 Tage'], ['30 T', 30, '30 Tage'], ['3 M', 91, '3 Monate'], ['1 J', 365, '1 Jahr'], ['Alles', null, 'Gesamter Zeitraum']];
const ms = day => Date.parse(day + 'T00:00:00Z'), iso = t => new Date(t).toISOString().slice(0, 10);
const date = (t, o = { day: '2-digit', month: '2-digit', year: 'numeric' }) => new Date(t).toLocaleDateString('de-DE', { ...o, timeZone: 'UTC' });
const percent = new Intl.NumberFormat('de-DE', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });

function svg(tag, attrs, ...kids) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  e.append(...kids); return e;
}

// Ein Wert je Kalendertag. Gespeichert sind nur Änderungen, dazwischen gilt der letzte Wert.
function daily(days, values, from, to) {
  const known = days.map((d, i) => [ms(d), values[i]]), out = [];
  let i = 0, v = known[0][1];
  for (let t = Math.max(from, known[0][0]); t <= to; t += DAY) {
    while (i < known.length && known[i][0] <= t) v = known[i++][1];
    out.push({ t, v });
  }
  return out;
}

// tools: rpc(name, werte), el, money(cent), face(karte), openCard(karte, eintrag), variantName, numberOf, message(fehler), title(karte), foreign(karte), sealedRow(eintrag, vorher)
export function initTrend({ rpc, el, money, face, openCard, variantName, numberOf, message, title, foreign, sealedRow }) {
  let range = 30, items = [], run = 0, cardRun = 0, cache = new Map(), current = null, shownCard = null, productRun = 0, shownProduct = null;

  function change(from, to) {
    const d = to - from, e = el('span', 'change', d ? el('i', d > 0 ? 'up' : 'down', d > 0 ? '▲' : '▼') : '', `${d > 0 ? '+' : ''}${money(d)}${from && d ? ` (${percent.format(d / from)})` : ''}`);
    e.firstElementChild?.setAttribute('aria-hidden', 'true'); return e;
  }

  // Baut Textzeile, Kurve und Zeitraumwahl einmal auf und zeichnet sie danach nur neu.
  function chart(box, name) {
    const readout = el('p', 'readout'), plot = el('div', 'plot'), chips = el('div', 'chips');
    chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Zeitraum');
    readout.setAttribute('role', 'status');
    for (const [label, days, long] of RANGES) {
      const b = el('button', '', label); b.type = 'button'; b.setAttribute('aria-label', long);
      b.onclick = () => { range = days; drawAll(); }; chips.append(b);
    }
    box.replaceChildren(readout, plot, chips);
    let points = [], width = 0, at = null, x, y, mark;

    const summary = () => readout.replaceChildren(change(points[0].v, points.at(-1).v), ` seit ${date(points[0].t)}`);
    function point(i) {
      at = i; mark.style.display = i == null ? 'none' : '';
      if (i == null) return summary();
      const p = points[i];
      mark.firstChild.setAttribute('x1', x(p.t)); mark.firstChild.setAttribute('x2', x(p.t));
      mark.lastChild.setAttribute('cx', x(p.t)); mark.lastChild.setAttribute('cy', y(p.v));
      readout.replaceChildren(el('b', '', money(p.v)), ` am ${date(p.t)}`);
    }
    function render() {
      width = plot.clientWidth; if (!width || points.length < 2) return;
      const right = width - GUTTER, vs = points.map(p => p.v), min = Math.min(...vs), max = Math.max(...vs), last = points.at(-1);
      const start = points[0].t, end = last.t;
      // Mindestens 4 % Höhe, sonst sieht eine Schwankung von Cents wie ein Absturz aus.
      const pad = Math.max(0, max * 0.04 - (max - min)) / 2, lo = min - pad, span = (max + pad - lo) || 1;
      x = t => 6 + (t - start) / (end - start) * (right - 12);
      y = v => TOP + (1 - (v - lo) / span) * (H - TOP - BOTTOM);
      const ticks = y(min) - y(max) >= 18 ? [max, min] : [last.v];
      const short = end - start > 300 * DAY ? { month: '2-digit', year: 'numeric' } : { day: '2-digit', month: '2-digit' };
      mark = svg('g', { style: 'display:none' }, svg('line', { class: 'cross', y1: TOP - 6, y2: H - BOTTOM + 4 }), svg('circle', { class: 'dot', r: 5 }));
      const s = svg('svg', { width, height: H, tabindex: 0, role: 'img', 'aria-label': `${name}: ${date(start)} ${money(points[0].v)}, ${date(end)} ${money(last.v)}, niedrigster Wert ${money(min)}, höchster Wert ${money(max)}. Mit den Pfeiltasten einzelne Tage ansehen.` },
        ...ticks.flatMap(v => [svg('line', { class: 'grid', x1: 0, x2: right, y1: y(v), y2: y(v) }), svg('text', { x: width, y: y(v) + 4, 'text-anchor': 'end' }, money(v))]),
        svg('text', { x: 0, y: H - 4 }, date(start, short)), svg('text', { x: right, y: H - 4, 'text-anchor': 'end' }, date(end, short)),
        svg('path', { class: 'line', d: points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('') }),
        svg('circle', { class: 'dot', cx: x(end), cy: y(last.v), r: 4 }), mark);
      const follow = e => {
        const px = e.clientX - s.getBoundingClientRect().left;
        point(Math.min(points.length - 1, Math.max(0, Math.round((px - 6) / (right - 12) * (points.length - 1)))));
      };
      s.onpointerdown = s.onpointermove = follow;
      s.onpointerleave = s.onpointercancel = s.onblur = () => point(null);
      s.onkeydown = e => {
        const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return;
        e.preventDefault(); point(Math.min(points.length - 1, Math.max(0, (at ?? points.length) + d)));
      };
      plot.replaceChildren(s); point(null);
    }
    new ResizeObserver(() => { if (plot.clientWidth !== width) render(); }).observe(plot);

    return {
      drawn: () => points.length > 1, points: () => points,
      // Hält schon beim Laden die volle Höhe frei.
      wait: () => { if (!points.length) { box.hidden = plot.hidden = chips.hidden = false; readout.textContent = ''; } box.classList.add('busy'); },
      busy: on => box.classList.toggle('busy', on),
      hide: () => { box.hidden = true; box.classList.remove('busy'); points = []; plot.replaceChildren(); },
      note: text => { box.hidden = false; box.classList.remove('busy'); points = []; plot.replaceChildren(); plot.hidden = chips.hidden = true; readout.textContent = text; },
      draw(days, values, from, to) {
        // Bei Spielen mit sehr vielen Karten speichert die Datenbank den Verlauf nur für Karten, die jemand hat oder sucht.
        if (!days.length) return this.note('Die Preiskurve beginnt am Tag, nachdem die Karte in die Sammlung oder auf die Wunschliste gekommen ist.');
        points = daily(days, values, from, to);
        if (points.length < 2) return this.note(`Preise werden seit dem ${date(ms(days[0]))} täglich gespeichert. Ab dem zweiten Tag erscheint hier die Kurve.`);
        box.hidden = plot.hidden = chips.hidden = false; box.classList.remove('busy');
        RANGES.forEach(([, d], i) => chips.children[i].setAttribute('aria-pressed', d === range));
        summary(); render();
      },
    };
  }
  const total = chart($('trend-chart'), 'Wert der Sammlung'), single = chart($('card-trend'), 'Preis der Karte'), sealed = chart($('sealed-trend'), 'Preis des Produkts');
  const since = last => range == null ? 0 : last - range * DAY;
  let game = '';   // Leer steht für alle Spiele
  function drawAll() { drawTotal(); drawCard(); drawProduct(); }

  // --- Ganze Sammlung ---

  async function drawTotal() {
    const mine = ++run, last = Math.max(0, ...items.map(i => i.price_day ? ms(i.price_day) : 0));
    if (!last) { current = null; total.hide(); movers(); return; }
    const from = iso(since(last)), key = game ? `${from} ${game}` : from;
    total.busy(true);
    try {
      if (!cache.has(key)) {
        const store = cache, data = (await rpc('collection_price_history', { p_from: from, ...(game && { p_game: game }) }))[0];
        store.set(key, data);
      }
      if (mine !== run) return;
      current = cache.get(key);
      if (current.item_ids.length) total.draw(current.days, current.totals, 0, last); else total.hide();
    } catch (e) {
      if (mine !== run) return;
      current = null;
      // PGRST202: Die Datenbank kennt die Funktion noch nicht, das Update läuft erst.
      e?.code === 'PGRST202' ? total.hide() : total.note(message(e));
    }
    movers();
  }

  // Eine Karte als Zeile. Mit „from“ steht die Veränderung dabei, mit „n“ die Anzahl.
  function row({ i, from, n }) {
    if (i.sealed) return sealedRow(i, from);
    const b = el('button', 'mover', face(i), el('span', 'name', `${n > 1 ? n + '× ' : ''}${title(i)}`), el('span', 'sub', `${numberOf(i)}${foreign(i)}, ${variantName(i)}`), el('span', 'price', money(i.price)), ...(from == null ? [] : [change(from, i.price)]));
    b.type = 'button'; b.onclick = () => openCard(i, i); return b;
  }

  function movers() {
    drawSpark();
    const before = new Map(current?.item_ids.map((id, n) => [id, current.prices_before[n]]));
    // Gleiche Karten in verschiedenen Einträgen nur einmal zeigen.
    const seen = new Map();
    for (const i of items) if (before.has(i.id) && i.price != null && i.price !== before.get(i.id)) seen.set(i.sealed ? i.product_id : `${i.card_id} ${i.variant_key}`, { i, from: before.get(i.id), d: i.price - before.get(i.id) });
    const list = [...seen.values()];
    $('movers').hidden = !total.drawn();
    const group = (title, part) => part.length ? [el('section', '', el('h3', '', title), ...part.slice(0, 10).map(row))] : [];
    $('movers-since').textContent = !list.length ? 'In diesem Zeitraum hat sich kein Preis geändert.' : `Preis je Stück seit ${date(ms(current.days[0]))}`;
    $('movers-list').replaceChildren(...group('Gestiegen', list.filter(m => m.d > 0).sort((a, b) => b.d - a.d)), ...group('Gefallen', list.filter(m => m.d < 0).sort((a, b) => a.d - b.d)));
  }
  // Kleine Kurve ohne Achsen im Kopf der Sammlung, im selben Zeitraum wie das Fenster „Wert der Sammlung“.
  function drawSpark() {
    const points = total.points(), W = 76, S = 44, vs = points.map(p => p.v), max = Math.max(...vs), min = Math.min(...vs);
    if (points.length < 2) { $('spark').replaceChildren(); $('worth-change').replaceChildren(); return; }
    $('worth-change').replaceChildren(change(vs[0], vs.at(-1)), el('span', 'quiet', ` seit ${date(points[0].t, { day: 'numeric', month: 'numeric' })}`));
    const pad = Math.max(0, max * 0.04 - (max - min)) / 2, span = max - min + 2 * pad || 1;
    const at = (v, i) => `${(3 + i / (vs.length - 1) * (W - 8)).toFixed(1)} ${(4 + (1 - (v - min + pad) / span) * (S - 8)).toFixed(1)}`;
    const [cx, cy] = at(vs.at(-1), vs.length - 1).split(' ');
    $('spark').replaceChildren(svg('svg', { viewBox: `0 0 ${W} ${S}`, width: W, height: S }, svg('path', { class: 'line', d: 'M' + vs.map(at).join('L') }), svg('circle', { class: 'dot', cx, cy, r: 3.5 })));
  }
  $('value-open').onclick = () => { $('value').showModal(); $('value').scrollTop = 0; };

  // --- Einzelne Karte ---

  async function card(c, variant) {
    const mine = ++cardRun; shownCard = null;
    $('card-history').hidden = variant?.price?.price == null;
    if ($('card-history').hidden) return single.hide();
    single.wait();
    try {
      const data = (await rpc('variant_price_history', { p_card_id: c.card_id, p_variant_key: variant.variant_key }))[0];
      if (mine !== cardRun) return;
      // Vor dem Datenbank-Update liefert die alte Funktion noch einzelne Zeilen.
      if (!data?.days?.length) { $('card-history').hidden = true; return single.hide(); }
      shownCard = { ...data, last: ms(variant.price.day) }; drawCard();
    } catch (e) { if (mine === cardRun) single.note(message(e)); }
  }
  function drawCard() { if (shownCard) single.draw(shownCard.days, shownCard.prices, since(shownCard.last), shownCard.last); }

  // --- Einzelnes versiegeltes Produkt, null blendet die Kurve aus ---

  async function product(p) {
    const mine = ++productRun; shownProduct = null; $('sealed-history').hidden = true; sealed.hide();
    if (!p) return;
    try {
      const data = (await rpc('sealed_product_history', { p_product_id: p.product_id }))[0];
      if (mine !== productRun || !data?.days.length) return;
      $('sealed-history').hidden = false; shownProduct = { ...data, last: ms(p.price_day) }; drawProduct();
    } catch { /* Ohne Kurve bleibt das Fenster vollständig benutzbar. */ }
  }
  function drawProduct() { if (shownProduct) sealed.draw(shownProduct.days, shownProduct.prices, since(shownProduct.last), shownProduct.last); }

  return {
    product,
    // history: gespeicherte Kurven vom Gerät, solange die Datenbank noch nicht geantwortet hat.
    load(list, history, which = '') { items = list; game = which; cache = new Map(history); drawTotal(); },
    show(list, which) { items = list; game = which; drawTotal(); },
    history: () => cache, row, change,
    card,
    clearCard() { cardRun++; shownCard = null; $('card-history').hidden = true; single.hide(); },
  };
}
