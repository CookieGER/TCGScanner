// Prüfliste für viele Karten auf einmal: eine ganze Binderseite oder eine Serie einzeln fotografierter Karten.
import { findCards, photo, resolveCard, resolveFrames } from '../binder.js?v=7';
import { MARGIN } from '../capture.js?v=14';
import { readStand, saveStand } from './geraet.js?v=2';
import { prepareCard } from '../align.js?v=2';
import { isPrivate, picture as privatePicture } from './bilder.js?v=4';

const $ = id => document.getElementById(id);

// tools: pocket, el, ownedCount, numberOf, language, cards(zahl), message, variantName, money, lookup(ids), folders(), openFolder(), addMany(liste, ordner, zustand)
// scan: toCard(treffer), choose({ picture, results, ... }), hint(text), saved(text, anzahl), changed() nach jeder Änderung der Serie, scanner(spiel)
export function initPage(tools, scan) {
  const { el, pocket } = tools;
  let scanner, run = 0, list = [], plan = null, planned = [], working = false, folder = null;
  let serial = false, series = [], owner = null;           // serial: Die offene Liste ist die Serie. Sie bleibt, bis sie übernommen ist.

  // Vergleichsbilder kommen von TCGdex. Fehlt eines oder das Netz, zählen Bildmodell und Schrift.
  const pictures = new Map();            // nach Adresse, die Zeilen zählt jedes Spiel für sich
  // Mit Sprache: das Bild in dieser Sprache, für Deutsch gegen Englisch.
  function picture(row, lang) {
    if (!scanner.game.compare) return null;   // Die Quelle erlaubt nur das Anzeigen der Bilder.
    if (lang && lang !== scanner.pictureLang(row) && scanner.picture(row).startsWith('pkm:')) return null;   // nur in einer Sprache abgelegt
    const url = lang ? scanner.picture(row).replace(/\/(de|en)\//, `/${lang}/`) : scanner.picture(row), at = lang ? `${url} text` : url;
    if (!pictures.has(at)) {
      if (pictures.size > 600) pictures.clear();
      const slow = AbortSignal.timeout?.(6000);
      pictures.set(at, (isPrivate(url) ? privatePicture(url) : fetch(url, { signal: slow }).then(r => r.ok ? r.blob() : null))
        .then(async blob => blob ? createImageBitmap(blob).then(i => lang ? i : prepareCard(i)) : null).catch(() => { pictures.delete(at); return null; }));
    }
    return pictures.get(at);
  }

  const tag = (results, game) => { results.forEach(r => { r.game = game; }); return results; };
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

  function present(leaving = false) {
    $('page-folder').replaceChildren(new Option('Kein Ordner', ''), ...tools.folders().map(f => new Option(f.name, f.id)));
    $('page-folder').value = tools.folders().some(f => f.id === (folder ?? tools.openFolder())) ? folder ?? tools.openFolder() : '';
    $('page-folder-row').hidden = !tools.folders().length; $('page-error').textContent = '';
    $('page').showModal(); $('page').scrollTop = 0; summary();
    $('page-close').textContent = serial ? 'Weiter scannen' : 'Neu scannen'; $('page-later').hidden = !leaving;
  }

  // Eine einzelne Karte, auf die jemand wartet. Dieselbe Erkennung wie in der Serie, samt Sprache.
  async function single(loaded, frames) {
    await idle(); scanner = loaded; const lang = tools.language(), game = scan.game();
    const found = await resolveFrames(scanner, frames, lang, picture, MARGIN); tag(found.results, game); return found;
  }

  // get liefert das Foto als Bild oder Canvas.
  async function open(loaded, get, alive) {
    scanner = loaded; const mine = ++run, here = () => mine === run && alive();
    if (active) { scan.hint('Die Serie wird noch zu Ende erkannt …'); await idle(); if (!here()) return true; }
    serial = false; list = []; plan = null; working = true;
    const src = photo(await get()); if (!here()) return true;
    scan.hint('Karten werden gesucht …'); await new Promise(r => setTimeout(r, 30));
    const found = await findCards(scanner, src, picture, t => { if (here()) scan.hint(t + ' …'); });
    if (!here()) return true;
    if (!found.length) { working = false; src.width = 0; return false; }
    const width = place(found);
    list = found.map(c => ({ row: c.row + 1, column: c.column, state: 'wait', picture: null, results: [], node: el('div', 'slot') }));
    $('page-grid').style.setProperty('--columns', width); $('page-grid').replaceChildren(...list.map(s => s.node));
    list.forEach(s => { if (s.column) { s.node.style.gridColumn = s.column; s.node.style.gridRow = s.row; } draw(s); });
    present();

    const lang = tools.language(), game = scan.game();
    for (let i = 0; i < found.length; i++) {
      await new Promise(r => setTimeout(r)); if (mine !== run || !$('page').open) break;
      const s = list[i]; let r = null;
      try { r = await resolveCard(scanner, src, found[i], lang, picture); } catch (e) { console.error(e); r = { results: [], known: false, picture: null }; }
      if (mine !== run) break;
      if (!r) { s.state = 'gone'; s.node.remove(); summary(); continue; }
      s.picture = r.picture; s.results = tag(r.results, game);
      if (r.known) take(s, r.results[0]); s.state = !r.known ? 'unknown' : r.results[0].sure ? 'sure' : 'check';
      draw(s); summary();
    }
    src.width = 0;
    if (mine === run) { working = false; summary(); }
    return true;
  }

  // --- Serie: aufnehmen, nebenher erkennen, am Ende prüfen ---
  const queue = []; let active = false, stash = null;    // stash: halb gespeicherter Plan der Serie
  // Der Scanner kann nur eine Sache zur Zeit.
  const idle = async () => { while (active) await new Promise(r => setTimeout(r, 100)); };
  const slot = more => ({ state: 'wait', picture: null, results: [], node: el('div', 'slot'), ...more });
  function add(frames) { const s = slot({ frames, lang: tools.language(), game: scan.game() }); series.push(s); draw(s); queue.push(s); if (serial && $('page').open) { list = series; $('page-grid').append(s.node); summary(); } work(); scan.changed(); }
  async function work() {
    if (active) return; active = true;
    try {
      for (let s; (s = queue[0]);) {
        scanner = await scan.scanner(s.game);
        await new Promise(r => setTimeout(r, 30)); let r = null;
        if (series.includes(s)) try { r = await resolveFrames(scanner, s.frames, s.lang, picture, MARGIN); } catch (e) { console.error(e); }
        queue.shift(); s.frames.forEach(f => { f.width = f.height = 0; }); s.frames = null;
        if (series.includes(s)) {
          s.picture = r?.picture || null; s.results = tag(r?.results || [], s.game);
          if (r?.known) take(s, r.results[0]); s.state = !r?.known ? 'unknown' : r.results[0].sure ? 'sure' : 'check'; draw(s); keep();
          if (!$('page').open) scan.hint(s.state === 'sure' ? `${s.card.name} erkannt. Nächste Karte?` : 'Eine Karte musst du am Ende prüfen. Nächste Karte?');
          if (serial) summary();
        }
        scan.changed();
      }
    } finally { active = false; }
  }
  // Die offene Serie liegt auf dem Gerät. So übersteht sie, dass iOS die App im Hintergrund beendet.
  const key = () => `serie ${owner}`;
  let keepTimer;
  function keep() {
    clearTimeout(keepTimer); const mine = owner;
    keepTimer = setTimeout(() => { if (mine === owner) saveStand(key(), series.filter(s => s.state !== 'wait').map(s => ({ state: s.state, off: s.off, results: s.results, chosen: s.result, variant: s.variant, photo: s.picture ? s.url ||= s.picture.toDataURL('image/jpeg', 0.85) : null }))); }, 400);
  }
  async function restore() {
    if (owner === tools.userId()) return;
    owner = tools.userId(); series = []; stash = null; queue.length = 0; const mine = owner, saved = await readStand(key()); if (mine !== owner || !saved?.length) return;
    for (const g of new Set(saved.flatMap(s => [s.chosen, ...s.results]).filter(Boolean).map(r => r.game || 'pokemon'))) await scan.scanner(g);
    const old = await Promise.all(saved.map(async o => {
      const s = slot({ state: o.state, results: o.results, url: o.photo });
      if (o.photo) { const i = new Image(); i.src = o.photo; await i.decode().catch(() => {}); if (i.width) { s.picture = document.createElement('canvas'); s.picture.width = i.width; s.picture.height = i.height; s.picture.getContext('2d').drawImage(i, 0, 0); } }
      if (o.chosen) { take(s, o.chosen); s.off = o.off; s.wanted = o.variant; } draw(s); return s;
    }));
    if (mine === owner) series = [...old, ...series];
  }
  function review(leaving = false) {
    serial = true; run++; list = series; plan = stash?.plan || null; planned = stash?.planned || []; working = false; $('page-grid').style.setProperty('--columns', 3); $('page-grid').replaceChildren(...series.map(s => s.node)); series.forEach(draw); present(leaving);
  }
  $('page-later').onclick = () => { $('page').close(); $('scan').close(); };

  function take(s, result) { s.result = result; s.card = scan.toCard(result); s.wanted = s.card.variant_key; s.variants = null; s.off = false; loadVariants(s); }
  // Ausführungen und Preise kommen gesammelt aus der Datenbank.
  let waiting = [], timer;
  function loadVariants(s) { waiting.push(s); clearTimeout(timer); timer = setTimeout(fetchVariants, 250); }
  async function fetchVariants() {
    const batch = waiting.splice(0); if (!batch.length) return;
    try {
      const all = await tools.lookup([...new Set(batch.map(s => s.card.card_id))]);
      for (const s of batch) { s.variants = all.get(s.card.card_id) || []; s.variant = (s.variants.find(v => v.variant_key === s.wanted) || s.variants[0])?.variant_key; draw(s); }
      $('page-error').textContent = '';
    } catch (e) { batch.forEach(s => { s.failed = true; draw(s); }); $('page-error').textContent = tools.message(e); }
    if ($('page').open) summary();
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
      pick.onchange = () => { s.variant = pick.value; draw(s); if (serial) keep(); }; s.node.append(pick);
    }
  }

  function choose(s) {
    if (plan) return;
    if (s.failed) { s.failed = false; loadVariants(s); }
    scan.choose({
      picture: s.picture, results: s.results, chosen: s.card, off: s.off,
      pick(result) { take(s, result); s.state = 'sure'; draw(s); summary(); if (serial) keep(); },
      drop() { if (s.card) { s.off = !s.off; draw(s); } else { s.state = 'gone'; s.node.remove(); if (serial) { list = series = series.filter(x => x !== s); scan.changed(); if (!series.length) setTimeout(() => $('page').close()); } } summary(); if (serial) keep(); },
    });
  }

  function summary() {
    const live = list.filter(s => s.state !== 'gone'), count = state => live.filter(s => s.state === state && !s.off).length, take = live.filter(ready).length;
    const open = count('wait'), check = count('check'), unknown = count('unknown');
    $('page-title').textContent = tools.cards(live.length) + (serial ? ' in der Serie' : ' gefunden');
    const known = live.filter(s => ready(s) && tools.ownedCount(s.card.card_id, s.card.lang)).length;
    $('page-note').textContent = open ? `Noch ${open} zu erkennen …` : [check && `${check} bitte prüfen: antippen und bestätigen.`, unknown && `${unknown} nicht erkannt.`, !check && !unknown && 'Tippe auf eine Karte, um sie zu ändern.'].filter(Boolean).join(' ');
    $('page-owned').hidden = !known || !!plan; $('page-owned').textContent = known === 1 ? 'Eine hast du schon. Weglassen?' : `${known} hast du schon. Weglassen?`;
    $('page-save').disabled = working || !take || waiting.length > 0 || live.some(s => s.card && !s.variants && !s.failed && !s.off);
    $('page-save').textContent = plan ? 'Noch einmal versuchen' : take ? `${tools.cards(take)} übernehmen` : 'Übernehmen';
  }
  $('page-owned').onclick = () => { for (const s of list) if (ready(s) && tools.ownedCount(s.card.card_id, s.card.lang)) { s.off = true; draw(s); } summary(); if (serial) keep(); };
  $('page-folder').onchange = () => { folder = $('page-folder').value; };

  $('page-save').onclick = async () => {
    const mine = run, inSeries = serial; if (!plan) planned = list.filter(ready);
    $('page-save').disabled = true; $('page-error').textContent = '';
    try {
      // Der Plan bleibt bei einem Fehler stehen. Ein zweiter Versuch schreibt dasselbe noch einmal, nichts doppelt.
      plan ||= await tools.addMany(planned.map(s => ({ card: s.card, variant_key: s.variant })), $('page-folder').value, $('page-condition').value);
      planned.forEach(draw); $('page-folder').disabled = $('page-condition').disabled = true;
      await plan.save(); const n = planned.length; plan = null; $('page-folder').disabled = $('page-condition').disabled = false;
      if (inSeries) { // Offene Karten bleiben in der Serie, bewusst weggelassene nicht.
        series = series.filter(s => !planned.includes(s) && !s.off); planned.forEach(s => s.node.remove()); keep(); scan.changed();
        if (serial) { list = series; $('page-grid').replaceChildren(...series.map(s => s.node)); series.forEach(draw); if (!series.length) $('page').close(); }
      } else if (mine === run) $('page').close();
      planned = []; scan.saved(`${tools.cards(n)} hinzugefügt`, n);
    } catch (e) { $('page-error').textContent = tools.message(e); }
    if ($('page').open && mine === run) summary();
  };
  $('page').addEventListener('close', () => {
    if (serial) { stash = plan && { plan, planned }; $('page-folder').disabled = $('page-condition').disabled = false; scan.changed(); return; }                                      // eine Serie bleibt, auch ein halb gespeicherter Plan
    run++; working = false; plan = null; list = []; $('page-grid').replaceChildren(); $('page-folder').disabled = $('page-condition').disabled = false;
  });

  return { open, single, idle, add, review, restore, get series() { return series.length; }, get waiting() { return queue.length; }, stop() { if (!serial) run++; if ($('page').open) $('page').close(); } };
}
