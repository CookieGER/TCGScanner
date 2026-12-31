// Versiegelte Produkte: suchen, eintragen, Bestand mit Wert. Getrennt von den Karten, weil Ordner, Tausch und Sets nur Karten kennen.
import { GAMES } from './spiele.js?v=6';

const $ = id => document.getElementById(id);
const PAGE = 40;
const KINDS = { display: 'Display', booster: 'Booster', trainer: 'Top-Trainer-Box', box: 'Box', tin: 'Tin', deck: 'Deck', blister: 'Blister', case: 'Karton' };
const GROUPS = [['Alle', null], ['Displays', ['display']], ['Booster', ['booster']], ['Boxen', ['trainer', 'box']], ['Tins', ['tin']], ['Decks', ['deck']], ['Blister', ['blister']], ['Kartons', ['case']]];
const LANGS = { de: 'Deutsch', en: 'Englisch', ja: 'Japanisch', zh: 'Chinesisch', xx: 'Andere Sprache' };
const kindName = p => p.kind === 'trainer' && p.game_id !== 'pokemon' ? 'Bundle' : KINDS[p.kind];
const products = n => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Produkt' : 'Produkte'}`;
const sum = (list, f) => list.reduce((n, i) => n + f(i), 0);

// Produktfotos gibt es nicht frei. Eine Zeichnung zeigt die Art, die Farbe hängt am Set, bei Pokémon liegt das Setlogo darauf.
const SHAPES = {
  display: '<path class="b" d="M12 8h56v32H12z"/><path class="c" d="M16 27h11v20H16zM28.500 24h11v23h-11zM41 27h11v20H41zM53.500 24h11v23h-11z"/><path class="a" d="M8 38h64v34H8z"/>',
  booster: '<path class="a" d="M21 6h38v68H21z"/><path class="c" d="M21 6h38v7H21zM21 67h38v7H21z"/>',
  trainer: '<path class="b" d="M8 12h64v18H8z"/><path class="a" d="M8 28h64v44H8z"/><path class="c" d="M8 28h64v3H8z"/>',
  box: '<path class="c" d="M8 20 18 9h54L62 20z"/><path class="b" d="M62 20 72 9v50L62 71z"/><path class="a" d="M8 20h54v51H8z"/>',
  tin: '<rect class="b" x="9" y="8" width="62" height="65" rx="13"/><rect class="a" x="13" y="12" width="54" height="57" rx="10"/><rect class="d" x="13" y="12" width="54" height="57" rx="10"/>',
  deck: '<path class="b" d="M54 13 64 8v58l-10 7z"/><path class="c" d="M20 13 30 8h34l-10 5z"/><path class="a" d="M20 13h34v60H20z"/>',
  blister: '<path class="b" d="M14 6h52v68H14z"/><path class="e" d="M34 10h12v4H34z"/><rect class="a" x="20" y="22" width="40" height="46" rx="5"/><rect class="d" x="20" y="22" width="40" height="46" rx="5"/>',
  case: '<path class="k3" d="M8 24 20 12h52L62 24z"/><path class="k2" d="M62 24 72 12v46L62 70z"/><path class="k1" d="M8 24h54v46H8z"/><path class="k3" d="M29 24h12v13H29z"/>',
};
function hue(text) { let h = 7; for (const c of String(text)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }

// app: db, el, check, message, money, cents, toast, sets(), game(), language(), trend (verlauf.js), changed() (Bestand geändert)
export function initSealed(app) {
  const { el, check, money } = app;
  let items = [], ready = false, group = 0, found = [], run = 0, searching = false, product = null, item = null;

  const setOf = p => p.set_id && app.sets().find(s => s.id === p.set_id);
  function art(p) {
    const box = el('span', 'art'), logo = setOf(p)?.set_texts.find(t => t.logo_url && (!p.lang || t.lang === p.lang))?.logo_url || setOf(p)?.set_texts.find(t => t.logo_url)?.logo_url;
    box.setAttribute('aria-hidden', 'true'); box.style.setProperty('--hue', hue(p.set_id || p.title.split(':')[0]));
    box.innerHTML = `<svg viewBox="0 0 80 80">${SHAPES[p.kind] || SHAPES.box}</svg>`;
    if (logo) { const i = new Image(); i.loading = 'lazy'; i.alt = ''; i.className = p.kind; i.onerror = () => i.remove(); i.src = `${logo}.webp`; box.append(i); }
    return box;
  }
  const count = id => sum(items.filter(i => i.product_id === id), i => i.quantity);
  // from: früherer Preis, dann steht die Veränderung dabei.
  function row(p, { sub, n, from, open }) {
    const b = el('button', 'product', art(p), el('span', 'name', p.title), el('span', 'sub', sub), el('span', 'price', p.price == null && p.low ? `ab ${money(p.low)}` : money(p.price), ...(from == null ? [] : [app.trend.change(from, p.price)])));
    if (n) { const c = el('span', 'count', String(n)); c.setAttribute('aria-label', `${n} in der Sammlung`); b.append(c); }
    b.type = 'button'; b.onclick = open; return b;
  }
  const ownRow = (i, from) => row(i, { sub: `${kindName(i)}, ${LANGS[i.lang]}`, n: i.quantity > 1 ? i.quantity : 0, from, open: () => open(i, i) });

  // --- Bestand ---
  // Liefert eine Funktion, die den neuen Stand übernimmt. Kennt die Datenbank die Tabellen noch nicht, bleibt der Bereich weg.
  async function load() {
    let next = [], ok = true;
    try {
      for (;;) {
        const part = check(await app.db.from('sealed_view').select('*').order('created_at', { ascending: false }).order('id').range(next.length, next.length + 999));
        next.push(...part); if (part.length < 1000) break;
      }
    } catch (e) { if (!['PGRST205', '42P01'].includes(e?.code)) throw e; ok = false; }
    return () => { ready = ok; items = next.map(i => ({ ...i, sealed: true })); drawMode(); };
  }
  function draw(visible) {
    $('sealed-own').hidden = !visible; if (!visible) return;
    const own = items.filter(app.inView), n = sum(own, i => i.quantity), add = el('button', own.length ? '' : 'primary', 'Produkt hinzufügen'); add.type = 'button';
    add.onclick = () => { show(true); app.openSearch(); };
    $('sealed-own').replaceChildren(
      el('p', 'quiet', n ? `${products(n)}, ${money(sum(own, i => (i.price || 0) * i.quantity))}` : 'Trage Displays, Booster, Boxen, Tins und Decks ein, die du verschlossen aufbewahrst. Ihr Wert zählt zur Sammlung.'),
      ...own.toSorted((a, b) => (b.price ?? -1) * b.quantity - (a.price ?? -1) * a.quantity).map(i => ownRow(i)), add);
  }

  // --- Suche ---
  function show(on) { searching = on && ready; drawMode(); }
  function drawMode() {
    if (!ready) searching = false;
    for (const b of $('search-what').children) b.setAttribute('aria-pressed', String((b.dataset.what === 'sealed') === searching));
    $('sealed-find').hidden = $('sealed-kinds').hidden = !searching;
  }
  $('sealed-kinds').append(...GROUPS.map(([name], n) => { const b = el('button', '', name); b.type = 'button'; b.onclick = () => { group = n; search(); }; return b; }));
  $('sealed-more').onclick = () => search(true);
  async function search(more = false) {
    const mine = ++run, q = $('query').value.trim();
    [...$('sealed-kinds').children].forEach((b, n) => b.setAttribute('aria-pressed', String(n === group)));
    if (!more) $('search-note').textContent = 'Suche läuft …'; $('sealed-more').disabled = true;
    try {
      const part = check(await app.db.rpc('search_sealed', { p_query: q, p_game: app.game(), p_kinds: GROUPS[group][1], p_limit: PAGE + 1, p_offset: more ? found.length : 0 }));
      if (mine !== run || !searching) return;
      found = [...(more ? found : []), ...part.slice(0, PAGE).map(({ only_lang, ...p }) => ({ ...p, lang: only_lang, only_lang }))];
      drawFound(); $('sealed-more').hidden = part.length <= PAGE;
      $('search-note').textContent = found.length ? '' : `Nichts gefunden. Versuche nur den Namen des Sets${group ? ' oder tippe auf „Alle“' : ''}. Viele Produkte heißen hier wie bei Cardmarket auf Englisch.`;
    } catch (e) { if (mine === run && searching) $('search-note').textContent = app.message(e); }
    if (mine === run) $('sealed-more').disabled = false;
  }
  const drawFound = () => $('sealed-results').replaceChildren(...found.map(p => row(p, { sub: [kindName(p), LANGS[p.only_lang]].filter(Boolean).join(', '), n: count(p.product_id), open: () => open(p) })));

  // --- Fenster zum Eintragen und Ändern ---
  const field = id => $('sealed-' + id);
  function open(p, existing = null) {
    product = p; item = existing;
    field('name').textContent = p.title; field('art').replaceChildren(art(p));
    const set = setOf(p);
    field('about').textContent = [kindName(p), set?.name, p.only_lang && LANGS[p.only_lang]].filter(Boolean).join(', ');
    field('original').textContent = p.title === p.name ? '' : `Bei Cardmarket: ${p.name}`;
    const rows = [[p.price == null || p.price === p.trend ? 'Trend' : 'Schnitt', p.price == null ? 'kein verlässlicher Preis' : money(p.price), p.price == null ? '' : 'big']];
    if (p.low) rows.push(['Ab', money(p.low)]);
    if (p.average && p.price === p.trend) rows.push(['Schnitt', money(p.average)]);
    if (existing?.purchase_price != null && p.price != null) rows.push(['Seit Kauf', (p.price > existing.purchase_price ? '+' : '') + money(p.price - existing.purchase_price)]);
    field('prices').replaceChildren(...rows.flatMap(([a, b, cls]) => [el('dt', '', a), el('dd', cls || '', b)]));
    const others = items.filter(i => i.product_id === p.product_id && i.id !== existing?.id);
    field('owned').textContent = others.length ? `${existing ? 'Außerdem' : 'Schon'} in deiner Sammlung: ${others.map(i => `${i.quantity}× ${LANGS[i.lang]}`).join('; ')}` : '';
    field('lang').replaceChildren(...Object.entries(LANGS).map(([k, n]) => new Option(n, k)));
    field('lang').value = existing?.lang ?? p.only_lang ?? app.language(); field('lang-row').hidden = !!p.only_lang;
    field('quantity').value = existing?.quantity ?? 1;
    field('paid').value = existing?.purchase_price != null ? (existing.purchase_price / 100).toFixed(2).replace('.', ',') : '';
    field('date').value = existing?.purchase_date ?? ''; field('note').value = existing?.note ?? '';
    field('extra').open = !!existing && (existing.purchase_price != null || !!existing.purchase_date || !!existing.note);
    field('market').href = `https://www.cardmarket.com/de/${GAMES[p.game_id].market}/Products?idProduct=${p.product_id}`;
    field('source').textContent = `Preise von Cardmarket${p.only_lang ? '' : ', alle Sprachen zusammen'}. Alte Produkte werden selten verkauft, ihr Preis ist deshalb nur ein Anhaltspunkt.`;
    field('save').textContent = existing ? 'Speichern' : 'Hinzufügen'; field('save').disabled = false; field('error').textContent = '';
    field('remove').hidden = !existing; field('remove').textContent = 'Aus der Sammlung entfernen';
    app.trend.product(items.some(i => i.product_id === p.product_id) && p.price != null ? p : null);
    $('sealed').showModal(); $('sealed').scrollTop = 0;
  }
  const step = d => { field('quantity').value = Math.max(1, (parseInt(field('quantity').value, 10) || 0) + d); };
  field('minus').onclick = () => step(-1); field('plus').onclick = () => step(1);

  // Lädt nur diesen Bestand neu. Scheitert das, steht das Gespeicherte beim nächsten Abruf da.
  async function reload() { try { (await load())(); app.changed(); if (searching) drawFound(); } catch { await app.refresh(); } }
  $('sealed-form').onsubmit = async e => {
    e.preventDefault();
    const quantity = Number(field('quantity').value), paid = app.cents(field('paid').value);
    field('error').textContent = !Number.isInteger(quantity) || quantity < 1 || quantity > 99999 ? 'Die Anzahl muss mindestens 1 sein.' : Number.isNaN(paid) ? 'Schreibe den Kaufpreis so: 12,50' : '';
    if (field('error').textContent) { if (Number.isNaN(paid)) field('extra').open = true; return; }
    const values = { product_id: product.product_id, lang: field('lang').value, quantity, purchase_price: paid, purchase_date: field('date').value || null, note: field('note').value.trim() || null };
    const same = !item && items.find(i => ['product_id', 'lang', 'purchase_price', 'purchase_date', 'note'].every(k => i[k] === values[k]));
    field('save').disabled = true;
    try {
      const table = app.db.from('sealed_items');
      const saved = check(item ? await table.update(values).eq('id', item.id).select('id')
        : same ? await table.update({ quantity: same.quantity + quantity }).eq('id', same.id).select('id') : await table.insert(values).select('id'));
      if (!saved.length) throw new Error('Der Eintrag ist nicht mehr vorhanden.');
      $('sealed').close(); app.toast(item ? 'Gespeichert' : `${quantity > 1 ? quantity + '× ' : ''}${product.title} hinzugefügt`);
      await reload();
    } catch (err) { field('error').textContent = app.message(err); }
    field('save').disabled = false;
  };
  field('remove').onclick = async () => {
    const b = field('remove'), i = item, name = product.title, table = () => app.db.from('sealed_items'); b.disabled = true;
    const back = row => ({ run: async () => { try { check(await table().upsert(row, { onConflict: 'id', ignoreDuplicates: true })); await reload(); } catch (err) { app.toast(app.message(err), { ...back(row), label: 'Noch einmal' }); } } });
    try {
      const [row] = check(await table().delete().eq('id', i.id).select('*')); $('sealed').close();
      app.toast(`${i.quantity > 1 ? i.quantity + '× ' : ''}${name} entfernt`, row && back(row)); await reload();
    } catch (err) { field('error').textContent = app.message(err); }
    b.disabled = false;
  };

  return {
    load, draw, search, show, ownRow, products, items: () => items, kindName, langs: LANGS,
    count: () => sum(items, i => i.quantity), worth: () => sum(items, i => (i.price || 0) * i.quantity),
    get ready() { return ready; }, get searching() { return searching; },
    reset() { items = []; ready = searching = false; found = []; group = 0; $('sealed-results').replaceChildren(); $('sealed-own').replaceChildren(); drawMode(); },
    // Für den Stand auf dem Gerät (geraet.js)
    snapshot: () => ({ ready, items }), restore(s) { if (s) { ({ ready, items } = s); drawMode(); } },
    redraw() { if (searching) drawFound(); },
  };
}
