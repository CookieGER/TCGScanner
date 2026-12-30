import { gameId, GAMES } from './spiele.js?v=6';

// Zeilen für Wants-Listen bei Cardmarket. Dort gibt es je Liste ein Feld „Deckliste hinzufügen“, eine Karte je Zeile.
//
// Dokumentiert ist für Pokémon „2x Umbreon EX Moon Mirage Onyx“, also Name und Attacken. Das trifft jeden Druck der Karte.
// Bei Magic und Yu-Gi-Oh! ist „4x High Tide (V.1) (Fallen Empires)“ dokumentiert, bei Lorcana nur der Name sicher.
// Für Pokémon belegt ein fremder Test „Spewpa (V.2) (Perfect Order)“. Ohne Version lehnt Cardmarket den bloßen Namen
// eines Pokémon ab, dann bleibt es bei Name und Attacken. Kartennummern und Reverse kennt das Feld nicht.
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
    const pokemon = gameId(p.card_id) === 'pokemon', pinned = exact && p.expansion && (!pokemon || p.version || !p.attacks);
    const text = pinned ? `${p.name}${p.version ? ` (V.${p.version})` : ''} (${p.expansion})` : `${pokemon ? p.name.replace(' - ', ' ') : p.name}${p.attacks ? ' ' + p.attacks : ''}`;
    lines.set(text, (lines.get(text) || 0) + 1);
    if (exact && !pinned) loose.add(text);
    if (card.variant_key && p.finish === 'reverse') reverse.add(card);
    if (card.variant_key && p.finish === 'foil') foil.add(card);
  }
  const all = [...lines].map(([text, n]) => `${n}x ${text}`), parts = [];
  for (let n = 0; n < all.length; n += LIMIT) parts.push(all.slice(n, n + LIMIT).join('\n'));
  return { parts, count: all.length, loose: loose.size, reverse: reverse.size, foil: foil.size, unknown };
}

const $ = id => document.getElementById(id);

// Fenster „Wantliste“: fehlende Karten auf die Wunschliste setzen oder als Text für Cardmarket kopieren.
// app: db, wishes(), check, message, money, cards(zahl), toast, el, refresh
export function initWants(app) {
  const { check, money, cards } = app;
  // choices: [{ label, cards }] mit Karten { card_id, lang, variant_key oder null, price }. wishable: Es sind Lücken, keine Wünsche.
  let choices = [], at = 0, wishable = false, exact = true, found = null, run = 0;
  const chosen = () => choices[at].cards, game = () => gameId(chosen()[0]?.card_id || '');
  const same = (w, c) => w.card_id === c.card_id && w.lang === c.lang, covers = (w, c) => same(w, c) && (!w.variant_key || w.variant_key === c.variant_key);
  // Nur Wünsche ohne eigene Angaben lassen sich gesammelt wieder streichen.
  const bare = () => app.wishes().filter(w => w.max_price == null && !w.note && chosen().some(c => same(w, c) && (w.variant_key || null) === c.variant_key));

  function open(title, list, gaps, first = 0) {
    choices = list; at = first; wishable = gaps; found = null; exact = game() !== 'pokemon'; $('wants-title').textContent = title; $('wants-error').textContent = '';
    $('wants-range').hidden = list.length < 2;
    $('wants-range').replaceChildren(...list.map((c, n) => { const b = app.el('button', '', c.label); b.type = 'button'; b.onclick = () => { at = n; pick(); }; return b; }));
    pick(); $('wants').showModal(); $('wants').scrollTop = 0;
  }
  function pick() { $('wants-error').textContent = ''; found = null; draw(); lookUp(); }
  async function lookUp() {
    const mine = ++run; if (!chosen().length) return;
    try { const next = await loadLines(app.db, check, chosen()); if (mine === run) { found = next; draw(); } }
    catch (e) { if (mine === run) $('wants-text').textContent = ['PGRST205', '42P01'].includes(e?.code) ? 'Die Liste für Cardmarket gibt es, sobald die Datenbank aktualisiert ist.' : app.message(e); }
  }
  function draw() {
    const list = chosen(), open = list.filter(c => !app.wishes().some(w => covers(w, c))), unpriced = list.filter(c => c.price == null).length;
    for (const [n, b] of [...$('wants-range').children].entries()) b.setAttribute('aria-pressed', String(n === at));
    $('wants-sum').textContent = !list.length ? 'Hier fehlt nichts.' : `${wishable ? `${cards(list.length)} ${list.length === 1 ? 'fehlt' : 'fehlen'}` : cards(list.length)}, zusammen etwa ${money(list.reduce((n, c) => n + (c.price || 0), 0))}${unpriced ? `. ${unpriced} davon ohne Preis` : ''}`;
    $('wants-wish').hidden = !wishable || !list.length; $('wants-wish').disabled = !open.length;
    $('wants-wish').textContent = !open.length ? 'Steht alles auf der Wunschliste' : open.length < list.length ? `Restliche ${open.length} auf die Wunschliste` : 'Auf die Wunschliste';
    $('wants-unwish').hidden = !wishable || !bare().length; $('wants-unwish').textContent = `${cards(bare().length)} von der Wunschliste nehmen`;
    $('wants-market').hidden = !list.length; $('wants-print').hidden = !GAMES[game()].exact; $('wants-link').href = `https://www.cardmarket.com/de/${GAMES[game()].market}/Wants`;
    for (const b of $('wants-print').children) b.setAttribute('aria-pressed', String((b.dataset.print === 'exact') === exact));
    $('wants-copies').replaceChildren(); $('wants-notes').replaceChildren(); $('wants-preview').hidden = $('wants-direct').hidden = true; $('wants-text').textContent = found ? '' : 'Namen bei Cardmarket werden geladen …';
    if (!found) return;
    const named = !GAMES[game()].exact, { parts, count, loose, reverse, foil, unknown } = writeLines(found, exact && !named), notes = [];
    $('wants-copies').replaceChildren(...parts.map((text, n) => {
      const b = app.el('button', 'primary', parts.length > 1 ? `Teil ${n + 1} von ${parts.length} kopieren` : 'Liste kopieren'); b.type = 'button';
      b.onclick = async () => {
        try { await navigator.clipboard.writeText(text); app.toast(parts.length > 1 ? `Teil ${n + 1} kopiert` : 'Liste kopiert'); }
        catch { $('wants-preview').open = true; app.toast('Kopieren hat nicht geklappt. Markiere den Text unten.'); }
      };
      return b;
    }));
    $('wants-preview').hidden = !count; $('wants-lines').value = parts.join('\n\n');
    if (named) notes.push(`Bei ${GAMES[game()].name} steht nur der Name in der Liste. Cardmarket nimmt dann jeden Druck, auch aus anderen Sets.`);
    else if (!exact) notes.push(`Cardmarket nimmt dann jeden Druck mit gleichem Namen${game() === 'pokemon' ? ' und gleichen Attacken' : ''}, auch aus anderen Sets.`);
    if (exact && game() === 'pokemon') notes.push('Für Pokémon beschreibt Cardmarket diese Schreibweise nicht. Werden Zeilen rot gemeldet, nimm „Jeder Druck“.');
    if (loose) notes.push(`${loose === 1 ? 'Eine Zeile lässt' : `${loose} Zeilen lassen`} sich beim Einfügen nicht auf den Druck festlegen. Dort gilt jeder Druck.`);
    if (reverse) notes.push(`${reverse} Reverse-${reverse === 1 ? 'Karte steht' : 'Karten stehen'} als normale Karte in der Liste. „Reverse Holo“ stellst du bei Cardmarket am Eintrag ein.`);
    if (foil) notes.push(`${cards(foil)} in Foil ${foil === 1 ? 'steht' : 'stehen'} ohne diesen Zusatz in der Liste. „Foil“ stellst du bei Cardmarket am Eintrag ein.`);
    if (parts.length > 1) notes.push(`Eine Wants-Liste fasst ${LIMIT} Einträge, deshalb sind es ${parts.length} Teile für ${parts.length} Listen.`);
    if (unknown.length) notes.push(`${cards(unknown.length)} ohne Zuordnung zu Cardmarket ${unknown.length === 1 ? 'fehlt' : 'fehlen'} in der Liste: ${unknown.slice(0, 8).map(app.label).join(', ')}${unknown.length > 8 ? ` und ${unknown.length - 8} weitere` : ''}`);
    $('wants-notes').replaceChildren(...notes.map(t => app.el('li', '', t)));
    // Erkennt Cardmarket eine Zeile nicht, führt der Link zur Karte selbst. Dort steht ein Knopf für die Wants-Liste.
    const direct = new Map(found.filter(f => f.product).map(f => [f.product.product_id, f.card]));
    $('wants-direct').hidden = !direct.size;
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
