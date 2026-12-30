// Ganze Binderseite: alle Karten eines Fotos erkennen, prüfen und zusammen übernehmen.
import { findCards, photo, resolveCard } from '../binder.js?v=1';
import { prepareCard } from '../align.js?v=1';

const $ = id => document.getElementById(id);

// tools: pocket, el, ownedCount, numberOf, language, cards(zahl), message, variantName, money, lookup(ids), folders(), openFolder(), addMany(liste, ordner, zustand)
// scan: toCard(treffer), choose({ picture, results, ... }), hint(text), saved(text, anzahl)
export function initPage(tools, scan) {
  const { el, pocket } = tools;
  let scanner, run = 0, list = [], plan = null, working = false, folder = null;

  // Vergleichsbilder kommen von TCGdex. Fehlt eines oder das Netz, zählen Bildmodell und Schrift.
  const pictures = new Map();
  function picture(row) {
    if (!pictures.has(row)) {
      if (pictures.size > 600) pictures.clear();
      pictures.set(row, fetch(`https://assets.tcgdex.net/${scanner.image(row)}/low.webp`, { signal: AbortSignal.timeout?.(6000) })
        .then(async r => r.ok ? prepareCard(await createImageBitmap(await r.blob())) : null).catch(() => { pictures.delete(row); return null; }));
    }
    return pictures.get(row);
  }

  // Spalte je Karte, damit die Übersicht aussieht wie die Seite im Ordner.
  function place(found) {
    if (!found.length) return 3;
    const mid = a => a.toSorted((x, y) => x - y)[a.length >> 1], rot = mid(found.map(c => c.rot)), w = mid(found.map(c => c.k)) * 63, columns = [];
    const at = found.map(c => ({ c, x: c.x * Math.cos(rot) + c.y * Math.sin(rot) })).sort((a, b) => a.x - b.x);
    for (const p of at) { const last = columns.at(-1); if (last && p.x - last.reduce((n, q) => n + q.x, 0) / last.length < 0.6 * w) last.push(p); else columns.push([p]); }
    const clash = columns.some(col => new Set(col.map(p => p.c.row)).size < col.length);
    columns.forEach((col, i) => col.forEach(p => { p.c.column = clash ? 0 : i + 1; }));
    return clash ? 3 : Math.max(3, columns.length);
  }

  // get liefert das Foto als Bild oder Canvas.
  async function open(loaded, get, alive) {
    scanner = loaded; const mine = ++run, here = () => mine === run && alive();
    list = []; plan = null; working = true;
    const src = photo(await get()); if (!here()) return true;
    scan.hint('Karten werden gesucht …'); await new Promise(r => setTimeout(r, 30));
    const found = await findCards(scanner, src, picture, t => { if (here()) scan.hint(t + ' …'); });
    if (!here()) return true;
    if (!found.length) { working = false; src.width = 0; return false; }
    const width = place(found);
    list = found.map(c => ({ row: c.row + 1, column: c.column, state: 'wait', picture: null, results: [], node: el('div', 'slot') }));
    $('page-grid').style.setProperty('--columns', width); $('page-grid').replaceChildren(...list.map(s => s.node));
    list.forEach(s => { if (s.column) { s.node.style.gridColumn = s.column; s.node.style.gridRow = s.row; } draw(s); });
    $('page-folder').replaceChildren(new Option('Kein Ordner', ''), ...tools.folders().map(f => new Option(f.name, f.id)));
    $('page-folder').value = tools.folders().some(f => f.id === (folder ?? tools.openFolder())) ? folder ?? tools.openFolder() : '';
    $('page-folder-row').hidden = !tools.folders().length; $('page-error').textContent = '';
    $('page').showModal(); $('page').scrollTop = 0; summary();

    const lang = tools.language();
    for (let i = 0; i < found.length; i++) {
      await new Promise(r => setTimeout(r)); if (mine !== run || !$('page').open) break;
      const s = list[i]; let r = null;
      try { r = await resolveCard(scanner, src, found[i], lang, picture); } catch (e) { console.error(e); r = { results: [], known: false, picture: null }; }
      if (mine !== run) break;
      if (!r) { s.state = 'gone'; s.node.remove(); summary(); continue; }
      s.picture = r.picture; s.results = r.results;
      if (r.known) take(s, r.results[0]); s.state = !r.known ? 'unknown' : r.results[0].sure ? 'sure' : 'check';
      draw(s); summary();
    }
    src.width = 0;
    if (mine === run) { working = false; summary(); }
    return true;
  }

  function take(s, result) { s.result = result; s.card = scan.toCard(result); s.variants = null; s.off = false; loadVariants(s); }
  // Ausführungen und Preise kommen gesammelt aus der Datenbank.
  let waiting = [], timer;
  function loadVariants(s) { waiting.push(s); clearTimeout(timer); timer = setTimeout(fetchVariants, 250); }
  async function fetchVariants() {
    const batch = waiting.splice(0); if (!batch.length) return;
    try {
      const all = await tools.lookup([...new Set(batch.map(s => s.card.card_id))]);
      for (const s of batch) { s.variants = all.get(s.card.card_id) || []; s.variant = s.variants[0]?.variant_key; draw(s); }
      $('page-error').textContent = '';
    } catch (e) { batch.forEach(s => { s.failed = true; draw(s); }); $('page-error').textContent = tools.message(e); }
    summary();
  }

  const ready = s => s.state === 'sure' && !s.off && !s.failed && s.variants?.length;
  function draw(s) {
    const pic = () => { if (!s.picture) return el('span', '', s.state === 'wait' ? 'Wird erkannt …' : 'Kein Bild'); const i = new Image(); i.alt = 'Foto der Karte'; i.src = s.url ||= s.picture.toDataURL('image/jpeg', 0.85); return i; };
    let b;
    if (s.card) {
      const price = s.variants?.find(v => v.variant_key === s.variant)?.price?.price;
      b = pocket(s.card, tools.ownedCount(s.card.card_id, s.card.lang), `${tools.numberOf(s.card)} ${s.card.set_name || ''}`, s.variants ? price ?? null : undefined, () => choose(s));
      if (!s.card.image_url && s.picture) b.querySelector('.face').replaceChildren(pic());       // ohne Katalogbild das eigene Foto zeigen
    } else { b = el('button', 'pocket', el('div', 'face', pic()), el('span', 'name', s.state === 'wait' ? '' : 'Nicht erkannt'), el('span', 'sub', s.state === 'wait' ? '' : 'Antippen und suchen')); b.type = 'button'; b.disabled = s.state === 'wait'; b.onclick = () => choose(s); }
    b.classList.toggle('dim', s.off || s.state === 'unknown');
    const missing = s.variants && !s.variants.length;
    const flag = s.state === 'wait' || s.state === 'unknown' ? '' : s.off ? 'Weggelassen' : missing ? 'Nicht im Katalog' : s.state === 'check' ? 'Bitte prüfen' : '';
    if (flag) b.append(el('span', `flag${s.off ? ' off' : ''}`, flag));
    s.node.replaceChildren(b);
    if (s.card && s.variants?.length > 1) {
      const pick = el('select', 'finish'); pick.setAttribute('aria-label', `Ausführung von ${s.card.name}`);
      pick.append(...s.variants.map(v => new Option(tools.variantName(v), v.variant_key))); pick.value = s.variant; pick.disabled = !!plan;
      pick.onchange = () => { s.variant = pick.value; draw(s); }; s.node.append(pick);
    }
  }

  function choose(s) {
    if (plan) return;
    if (s.failed) { s.failed = false; loadVariants(s); }
    scan.choose({
      picture: s.picture, results: s.results, chosen: s.card, off: s.off,
      pick(result) { take(s, result); s.state = 'sure'; draw(s); summary(); },
      drop() { if (s.card) { s.off = !s.off; draw(s); } else { s.state = 'gone'; s.node.remove(); } summary(); },
    });
  }

  function summary() {
    const live = list.filter(s => s.state !== 'gone'), count = state => live.filter(s => s.state === state && !s.off).length, take = live.filter(ready).length;
    const open = count('wait'), check = count('check'), unknown = count('unknown');
    $('page-title').textContent = tools.cards(live.length) + ' gefunden';
    const known = live.filter(s => ready(s) && tools.ownedCount(s.card.card_id, s.card.lang)).length;
    $('page-note').textContent = open ? `Noch ${open} zu erkennen …` : [check && `${check} bitte prüfen: antippen und bestätigen.`, unknown && `${unknown} nicht erkannt.`, !check && !unknown && 'Tippe auf eine Karte, um sie zu ändern.'].filter(Boolean).join(' ');
    $('page-owned').hidden = !known || !!plan; $('page-owned').textContent = known === 1 ? 'Eine hast du schon. Weglassen?' : `${known} hast du schon. Weglassen?`;
    $('page-save').disabled = working || !take || waiting.length > 0 || live.some(s => s.card && !s.variants && !s.failed && !s.off);
    $('page-save').textContent = plan ? 'Noch einmal versuchen' : take ? `${tools.cards(take)} übernehmen` : 'Übernehmen';
  }
  $('page-owned').onclick = () => { for (const s of list) if (ready(s) && tools.ownedCount(s.card.card_id, s.card.lang)) { s.off = true; draw(s); } summary(); };
  $('page-folder').onchange = () => { folder = $('page-folder').value; };

  $('page-save').onclick = async () => {
    const mine = run, some = list.filter(ready);
    $('page-save').disabled = true; $('page-error').textContent = '';
    try {
      // Der Plan bleibt bei einem Fehler stehen. Ein zweiter Versuch schreibt dasselbe noch einmal, nichts doppelt.
      plan ||= await tools.addMany(some.map(s => ({ card: s.card, variant_key: s.variant })), $('page-folder').value, $('page-condition').value);
      list.forEach(draw); $('page-folder').disabled = $('page-condition').disabled = true;
      await plan.save();
      if (mine === run) { plan = null; $('page').close(); }
      scan.saved(`${tools.cards(some.length)} hinzugefügt`, some.length);
    } catch (e) { $('page-error').textContent = tools.message(e); }
    if (mine === run && $('page').open) summary();
  };
  $('page').addEventListener('close', () => { run++; working = false; plan = null; list = []; $('page-grid').replaceChildren(); $('page-folder').disabled = $('page-condition').disabled = false; });

  return { open, stop() { run++; if ($('page').open) $('page').close(); } };
}
