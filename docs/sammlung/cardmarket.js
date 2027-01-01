import { gameId, GAMES, RARITIES } from './spiele.js?v=6';

// Zeilen für Wants-Listen bei Cardmarket. Dort gibt es je Liste ein Feld „Deckliste hinzufügen“, eine Karte je Zeile.
//
// Dokumentiert ist für Pokémon „2x Umbreon EX Moon Mirage Onyx“, also Name und Attacken. Das trifft jeden Druck der Karte.
// Bei Magic und Yu-Gi-Oh! ist „4x High Tide (V.1) (Fallen Empires)“ dokumentiert, bei Lorcana nur der Name sicher.
// Pokémon brauchen auch mit Set die Attacken. Von Oliver bei Cardmarket getestet (30.12.2026): „Alolan Exeggutor Scale Up
// Mega Drain (V.1) (30th Celebration)“ wird angenommen, ohne Attacken abgelehnt. Kartennummern und Reverse kennt das Feld nicht.
export const LIMIT = 150;   // Einträge je Wants-Liste

const PLAIN = ['normal', 'holo', 'reverse', 'foil'];

// Holt die Namen zu Karten { card_id, variant_key? }. Ohne Ausführung zählt die schlichteste.
export async function loadLines(db, check, cards) {
  const ids = [...new Set(cards.map(c => c.card_id))], found = new Map();
  const parts = []; for (let n = 0; n < ids.length; n += 100) parts.push(ids.slice(n, n + 100));
  const rows = (await Promise.all(parts.map(async part => check(await db.from('cardmarket_lines').select('*').in('card_id', part).order('card_id').order('variant_key'))))).flat();
  for (const r of rows) found.set(r.card_id, [...(found.get(r.card_id) || []), r]);
  for (const l of found.values()) l.sort((a, b) => PLAIN.indexOf(a.finish) - PLAIN.indexOf(b.finish) || a.product_id - b.product_id);
  return cards.map(card => ({ card, product: (found.get(card.card_id) || []).find(r => !card.variant_key || r.variant_key === card.variant_key) || null }));
}

// exact: genau dieser Druck, soweit er sich angeben lässt. Sonst jeder Druck mit gleichem Namen und gleichen Attacken.
// Normal und Reverse sind bei Cardmarket dasselbe Produkt und stehen deshalb zusammen mit 2x da.
export function writeLines(found, exact) {
  const lines = new Map(), loose = new Set(), reverse = new Set(), foil = new Set(), unknown = [];
  for (const { card, product: p } of found) {
    if (!p) { unknown.push(card); continue; }
    const pokemon = gameId(p.card_id) === 'pokemon', pinned = exact && p.expansion;
    const name = `${pokemon ? p.name.replace(' - ', ' ') : p.name}${p.attacks ? ' ' + p.attacks : ''}`;
    const text = pinned ? `${name}${p.version ? ` (V.${p.version})` : ''} (${p.expansion})` : name;
    lines.set(text, (lines.get(text) || 0) + 1);
    if (exact && !pinned) loose.add(text);
    if (card.variant_key && p.finish === 'reverse') reverse.add(card);
    if (card.variant_key && p.finish === 'foil') foil.add(card);
  }
  const all = [...lines].map(([text, n]) => `${n}x ${text}`), parts = [];
  for (let n = 0; n < all.length; n += LIMIT) parts.push(all.slice(n, n + LIMIT).join('\n'));
  return { parts, count: all.length, loose: loose.size, reverse: reverse.size, foil: foil.size, unknown };
}

const COPY = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="8.5" width="11.5" height="12" rx="2"/><path d="M15.5 5.5V5A1.5 1.5 0 0 0 14 3.5H5.5A1.5 1.5 0 0 0 4 5v9a1.5 1.5 0 0 0 1.5 1.5"/></svg>';
const $ = id => document.getElementById(id);

// Seltenheiten einer Karte. Bei Yu-Gi-Oh! ist das die Ausführung. Ohne Ausführung nennt der Katalog dort alle, getrennt mit „ / “.
const NONE = 'Ohne Angabe', BASIC = ['Häufig', 'Gewöhnlich', 'Common', 'Ungewöhnlich', 'Nicht ganz so häufig', 'Selten', 'Rare'];
export const raritiesOf = c => RARITIES[c.finish] ? [RARITIES[c.finish]] : !c.rarity || c.rarity === 'Keine' ? [NONE] : gameId(c.card_id) === 'yugioh' ? c.rarity.split(' / ') : [c.rarity];
// Auswahl zum Antippen: erst die gewöhnlichen Seltenheiten, dann die übrigen nach Durchschnittspreis. [Name, Anzahl]
export function rarityChoices(cards) {
  const by = new Map(); for (const c of cards) for (const r of raritiesOf(c)) by.set(r, [...(by.get(r) || []), c]);
  const cost = l => { const p = l.filter(c => c.price != null); return p.length ? p.reduce((n, c) => n + c.price, 0) / p.length : Infinity; };
  const rank = ([r, l]) => r === NONE ? [2, 0] : BASIC.includes(r) ? [0, BASIC.indexOf(r)] : [1, cost(l)];
  return [...by].map(e => [e, rank(e)]).sort(([, a], [, b]) => a[0] - b[0] || (a[1] === b[1] ? 0 : a[1] - b[1])).map(([[r, l]]) => [r, l.length]);
}
// Ohne gewählte Seltenheit gelten alle. Mit Preisgrenze fallen Karten ohne bekannten Preis heraus, sie könnten teuer sein.
export const pickCards = (cards, rarities, max) => cards.filter(c => (!rarities.size || raritiesOf(c).some(r => rarities.has(r))) && (max == null || c.price != null && c.price <= max));

// Fenster „Cardmarket“: fehlende Karten auf die Wunschliste setzen oder als Text für Cardmarket kopieren.
// app: db, wishes(), check, message, money, cents, cards(zahl), toast, el, refresh
export function initWants(app) {
  const { check, money, cards } = app;
  // choices: [{ label, cards }] mit Karten { card_id, lang, langs (die auch zählen), variant_key oder null, price, rarity, finish }. wishable: Es sind Lücken, keine Wünsche.
  let choices = [], at = 0, wishable = false, exact = true, found = null, run = 0;
  const rarities = new Set(); let max = null;   // Auswahl nach Seltenheit und Preis je Karte
  const base = () => choices[at].cards, chosen = () => pickCards(base(), rarities, max), game = () => gameId(base()[0]?.card_id || '');
  const same = (w, c) => w.card_id === c.card_id && (c.langs || [c.lang]).includes(w.lang), covers = (w, c) => same(w, c) && (!w.variant_key || w.variant_key === c.variant_key);
  // Nur Wünsche ohne eigene Angaben lassen sich gesammelt wieder streichen.
  const bare = () => app.wishes().filter(w => w.max_price == null && !w.note && chosen().some(c => same(w, c) && (w.variant_key || null) === c.variant_key));

  function open(title, list, gaps, first = 0) {
    choices = list; at = first; wishable = gaps; found = null; exact = true; clear(); $('wants-title').textContent = title; $('wants-error').textContent = '';
    $('wants-range').hidden = list.length < 2;
    $('wants-range').replaceChildren(...list.map((c, n) => { const b = app.el('button', '', c.label); b.type = 'button'; b.onclick = () => { const before = game(); at = n; if (game() !== before) clear(); pick(); }; return b; }));
    pick(); $('wants').showModal(); $('wants').scrollTop = 0;
  }
  function clear() { rarities.clear(); max = null; $('wants-max').value = ''; $('wants-max').removeAttribute('aria-invalid'); }
  function drawPick() {
    const list = rarityChoices(base()); for (const r of rarities) if (!list.some(([name]) => name === r)) list.push([r, 0]);
    const chip = (text, on, act) => { const b = app.el('button', 'chip', text); b.type = 'button'; b.setAttribute('aria-pressed', String(on)); b.onclick = () => { const n = [...$('wants-rarity').children].indexOf(b); act(); draw(); $('wants-rarity').children[n]?.focus({ preventScroll: true }); }; return b; };
    $('wants-pick').hidden = base().length < 2 && !rarities.size && max == null;
    $('wants-rarity').hidden = list.length < 2;
    $('wants-rarity').replaceChildren(chip('Alle', !rarities.size, () => rarities.clear()), ...list.map(([r, n]) => chip(`${r} ${n}`, rarities.has(r), () => rarities.delete(r) || rarities.add(r))));
  }
  $('wants-max').oninput = () => {
    const value = app.cents($('wants-max').value), wrong = Number.isNaN(value);
    $('wants-max').setAttribute('aria-invalid', String(wrong)); if (!wrong) { max = value; draw(); }
  };
  function pick() { $('wants-error').textContent = ''; found = null; draw(); lookUp(); }
  async function lookUp() {
    const mine = ++run; if (!base().length) return;
    try { const next = await loadLines(app.db, check, base()); if (mine === run) { found = next; draw(); } }
    catch (e) { if (mine === run) $('wants-text').textContent = ['PGRST205', '42P01'].includes(e?.code) ? 'Die Liste für Cardmarket gibt es, sobald die Datenbank aktualisiert ist.' : app.message(e); }
  }
  function draw() {
    drawPick();
    const list = chosen(), all = base().length, less = list.length < all, open = list.filter(c => !app.wishes().some(w => covers(w, c))), unpriced = list.filter(c => c.price == null).length;
    for (const [n, b] of [...$('wants-range').children].entries()) b.setAttribute('aria-pressed', String(n === at));
    const part = (main, sub) => app.el('p', '', app.el('b', '', main), app.el('span', 'quiet', sub));
    $('wants-sum').className = list.length ? 'filled' : '';
    $('wants-sum').replaceChildren(...!all ? [wishable ? 'Hier fehlt nichts.' : 'Hier steht keine Karte.'] : !list.length ? ['Keine Karte passt zu deiner Auswahl.']
      : [part(cards(list.length), less ? `von ${all} ausgewählt` : wishable ? list.length === 1 ? 'fehlt' : 'fehlen' : 'in der Liste'),
        part(money(list.reduce((n, c) => n + (c.price || 0), 0)), unpriced ? `ungefähr, ${unpriced} ohne Preis` : 'ungefährer Preis')]);
    $('wants-wish').hidden = !wishable || !list.length; $('wants-wish').disabled = !open.length;
    $('wants-wish').textContent = !open.length ? 'Steht alles auf der Wunschliste' : open.length < list.length ? `Restliche ${open.length} auf die Wunschliste` : less ? `Diese ${cards(open.length)} auf die Wunschliste` : 'Auf die Wunschliste';
    $('wants-unwish').hidden = !wishable || !bare().length; $('wants-unwish').textContent = `${cards(bare().length)} von der Wunschliste nehmen`;
    $('wants-market').hidden = !list.length; $('wants-market-title').hidden = !wishable; $('wants-step-print').hidden = !GAMES[game()].exact; $('wants-link').href = `https://www.cardmarket.com/de/${GAMES[game()].market}/Wants`;
    for (const b of $('wants-print').children) b.setAttribute('aria-pressed', String((b.dataset.print === 'exact') === exact));
    $('wants-print-note').textContent = exact ? 'Cardmarket sucht die Karte nur aus dem jeweiligen Set.' : `Cardmarket nimmt jeden Druck mit gleichem Namen${game() === 'pokemon' ? ' und gleichen Attacken' : ''}, auch aus anderen Sets.`;
    $('wants-copies').replaceChildren(); $('wants-notes').replaceChildren(); $('wants-preview').hidden = $('wants-direct').hidden = true; $('wants-text').textContent = found ? '' : 'Namen bei Cardmarket werden geladen …';
    if (!found || !list.length) return;
    const wanted = new Set(list), lines = found.filter(f => wanted.has(f.card));
    const named = !GAMES[game()].exact, { parts, count, loose, reverse, foil, unknown } = writeLines(lines, exact && !named), notes = [];
    $('wants-copies').replaceChildren(...parts.map((text, n) => {
      const b = app.el('button', 'primary with-icon'); b.innerHTML = COPY; b.append(parts.length > 1 ? `Teil ${n + 1} von ${parts.length} kopieren` : 'Liste kopieren'); b.type = 'button';
      b.onclick = async () => {
        try { await navigator.clipboard.writeText(text); app.toast(parts.length > 1 ? `Teil ${n + 1} kopiert` : 'Liste kopiert'); }
        catch { $('wants-preview').open = true; app.toast('Kopieren hat nicht geklappt. Markiere den Text unten.'); }
      };
      return b;
    }));
    $('wants-preview').hidden = !count; $('wants-lines').value = parts.join('\n\n');
    if (named) notes.push(`Bei ${GAMES[game()].name} steht nur der Name in der Liste. Cardmarket nimmt dann jeden Druck, auch aus anderen Sets.`);
    if (loose) notes.push(`${loose === 1 ? 'Eine Zeile lässt' : `${loose} Zeilen lassen`} sich beim Einfügen nicht auf den Druck festlegen. Dort gilt jeder Druck.`);
    if (reverse) notes.push(`${reverse} Reverse-${reverse === 1 ? 'Karte steht' : 'Karten stehen'} als normale Karte in der Liste. „Reverse Holo“ stellst du bei Cardmarket am Eintrag ein.`);
    if (foil) notes.push(`${cards(foil)} in Foil ${foil === 1 ? 'steht' : 'stehen'} ohne diesen Zusatz in der Liste. „Foil“ stellst du bei Cardmarket am Eintrag ein.`);
    if (parts.length > 1) notes.push(`Eine Wants-Liste fasst ${LIMIT} Einträge, deshalb sind es ${parts.length} Teile für ${parts.length} Listen.`);
    if (unknown.length) notes.push(`${cards(unknown.length)} ohne Zuordnung zu Cardmarket ${unknown.length === 1 ? 'fehlt' : 'fehlen'} in der Liste: ${unknown.slice(0, 8).map(app.label).join(', ')}${unknown.length > 8 ? ` und ${unknown.length - 8} weitere` : ''}`);
    $('wants-notes').replaceChildren(...notes.map(t => app.el('li', '', t)));
    // Erkennt Cardmarket eine Zeile nicht, führt der Link zur Karte selbst. Dort steht ein Knopf für die Wants-Liste.
    const direct = new Map(lines.filter(f => f.product).map(f => [f.product.product_id, f.card]));
    $('wants-direct').hidden = !direct.size; $('wants-direct-count').textContent = cards(direct.size);
    $('wants-links').replaceChildren(...[...direct].map(([id, c]) => { const a = app.el('a', '', app.label(c)); a.href = `https://www.cardmarket.com/de/${GAMES[game()].market}/Products?idProduct=${id}`; a.target = '_blank'; a.rel = 'noopener'; return app.el('li', '', a); }));
    if (!count) $('wants-text').textContent = 'Zu diesen Karten kennen wir keine Produkte bei Cardmarket.';
  }
  $('wants-print').onclick = e => { const b = e.target.closest('[data-print]'); if (b) { exact = b.dataset.print === 'exact'; draw(); } };

  async function save(button, work) {
    button.disabled = true; $('wants-error').textContent = '';
    try { app.toast(await work()); await app.refresh(); } catch (e) { $('wants-error').textContent = app.message(e); }
    button.disabled = false; if ($('wants').open) draw();
  }
  $('wants-wish').onclick = () => save($('wants-wish'), async () => {
    const rows = chosen().filter(c => !app.wishes().some(w => covers(w, c))).map(c => ({ card_id: c.card_id, lang: c.lang, variant_key: c.variant_key }));
    check(await app.db.from('wishlist_items').upsert(rows, { onConflict: 'user_id,card_id,lang,variant_key', ignoreDuplicates: true }));
    return `${cards(rows.length)} auf die Wunschliste gesetzt`;
  });
  $('wants-unwish').onclick = () => save($('wants-unwish'), async () => {
    const ids = bare().map(w => w.id);
    for (let n = 0; n < ids.length; n += 100) check(await app.db.from('wishlist_items').delete().in('id', ids.slice(n, n + 100)));
    return `${cards(ids.length)} von der Wunschliste genommen`;
  });
  return { open };
}
