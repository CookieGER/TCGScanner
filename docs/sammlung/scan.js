// Scannen in der Sammlung: Kamera, Treffer, dann das normale Kartenfenster zum Hinzufügen.
import { GAMES, LANGS, overframeKey, queryOf } from './spiele.js?v=6';
const $ = id => document.getElementById(id);
const FAILED = 'Der Scanner konnte nicht geladen werden. Prüfe dein Internet und öffne ihn noch einmal.';
const HINTS = { card: 'Karte in den Rahmen legen', page: 'Ganze Seite in den Rahmen nehmen', series: 'Karte für Karte fotografieren, geprüft wird am Ende' };
const HANDSFREE = { card: 'Karte ruhig in den Rahmen legen, das Foto kommt von selbst', series: 'Karte für Karte hinlegen, das Foto kommt von selbst' };
const TICK = 150;                          // so oft (ms) schaut die App für das automatische Foto auf die Kamera

// Drei Arten: eine Karte und gleich speichern, eine ganze Binderseite oder eine Serie, beide mit Prüfliste (seite.js).
// tools: sets(), openCard(karte), pocket(karte, anzahl, unterzeile, preis, onclick), el, ownedCount(id, sprache), numberOf(karte), language(), game()
export function initScan(tools) {
  const { openCard, pocket, el, ownedCount, numberOf, language, game } = tools;
  const scanners = {}, loading = {};                                        // je Spiel einer, geladen erst bei Bedarf
  let capture, scanner, results = [], run = 0, busy = false, added = 0, mode = 'card', page, choosing = null;
  let watch, auto = true; try { auto = localStorage.getItem('foto-automatisch') !== '0'; } catch { /* privater Modus */ }
  const video = () => $('scan-video'), dialog = $('scan'), hint = t => { $('scan-hint').textContent = t; };
  const ready = () => auto && video().srcObject && HANDSFREE[mode] || HINTS[mode];
  const controls = () => {
    for (const b of $('scan-mode').children) { b.setAttribute('aria-pressed', String(b.dataset.mode === mode)); b.disabled = busy; }
    $('scan-shot').setAttribute('aria-label', mode === 'page' ? 'Binderseite scannen' : 'Karte scannen'); dialog.classList.toggle('whole', mode === 'page'); dialog.classList.toggle('series', mode === 'series'); $('scan-file').multiple = mode === 'series';
    $('scan-auto').hidden = mode === 'page'; $('scan-auto').setAttribute('aria-pressed', String(auto));
    const full = mode === 'series' && page?.waiting >= 6;                      // Bilder brauchen Speicher, bei Rückstand kurz warten
    $('scan-shot').disabled = busy || !scanner || !video().srcObject || full;
    $('scan-file').disabled = busy || !scanner;
    const n = mode === 'series' && page?.series || 0; $('scan-review').hidden = !n; $('scan-review').textContent = `${tools.cards(n)} prüfen`; for (const b of dialog.querySelectorAll('.pool-open')) b.disabled = busy; $('scan-photo').classList.toggle('off', $('scan-file').disabled);
  };
  // Während eine Seite noch erkannt wird, darf die Auswahl die Sprache des Scanners nicht verstellen.
  const within = (scanner, lang, work) => { const before = scanner.lang; scanner.setLang(lang); try { return work(); } finally { scanner.setLang(before); } };
  // Jeder Treffer weiß, aus welchem Spiel er stammt. Serien von früher kennen nur Pokémon.
  const toCard = r => { const s = scanners[r.game || 'pokemon']; return within(s, r.pool || s.lang, () => describe(s, r)); };
  const describe = (scanner, r, lang = r.lang || scanner.lang) => {
    const card = scanner.inLang(r.card, lang) || r.card, set = scanner.pools[lang].sets[card.s];
    return {
      card_id: card.id, lang, name: card.n, other_names: card.t, number: card.l,
      set_id: card.s, set_name: set.n, abbreviation: set.k, official_count: set.o,
      image_url: scanner.stored(card), ...(card.o && { variant_key: overframeKey(card.id) }),
    };
  };

  // Etwa 40 MB beim ersten Mal, deshalb erst laden, wenn jemand scannen will.
  function load(which = game()) {
    return (loading[which] ||= (async () => {
      const { Scanner } = await import('../scanner.js?v=17'), s = new Scanner();
      await s.init(t => hint(`${t} …`), which); scanners[which] = s;
    })().catch(e => { delete loading[which]; throw e; })).then(() => { scanner = scanners[game()]; return scanners[which]; });
  }
  // Das Spiel wurde im offenen Scanner gewechselt.
  async function switchGame() {
    const mine = run; watch?.forget(); scanner = scanners[game()]; controls(); if (scanner) return hint(ready());
    hint('Scanner wird geladen …');
    try { await load(); if (mine === run) hint(video().srcObject ? ready() : 'Nutze unten „Foto“.'); } catch (e) { console.error(e); if (mine === run) hint(FAILED); }
    if (mine === run) controls();
  }

  async function camera() {
    const mine = run; capture ||= await import('../capture.js?v=17');
    if (mine !== run) return;
    try { await capture.startCamera(video(), () => mine === run, mode === 'page'); return ''; } catch (e) {
      if (mine !== run) return;
      capture.stopCamera(video());
      return e.name === 'NotAllowedError' ? 'Kamera nicht erlaubt. Nutze unten „Foto“.' : 'Keine Kamera gefunden. Nutze unten „Foto“.';
    }
  }

  // Anzeige im Rahmen: erst wenn alle nötigen Bilder aufgenommen sind. Ab dann darf das Handy weg.
  let takenTimer;
  function taken(on, brief = false) {
    clearTimeout(takenTimer); dialog.classList.remove('taken'); $('scan-taken').textContent = '';
    if (!on) return;
    void dialog.offsetWidth; dialog.classList.add('taken'); $('scan-taken').textContent = 'Foto gemacht';
    if (brief) takenTimer = setTimeout(() => taken(false), 1200);
  }

  // Seite fotografieren. Ein scharfes Bild zählt sofort. Sonst macht die App kurz weiter und fragt erst, wenn keines scharf wurde.
  const RETRY = 1200;
  async function sharpPage(mine) {
    const end = Date.now() + RETRY; let best = null, grade = -1;
    for (;;) {
      const shot = capture.pageFromVideo(video(), $('scan-frame')), s = capture.sharpness(shot) ?? 100;   // ohne Urteil nicht stören
      if (s > grade) { if (best) best.width = best.height = 0; best = shot; grade = s; } else shot.width = shot.height = 0;
      if (grade >= capture.SHARP || Date.now() > end) break;
      hint('Noch unscharf, kurz stillhalten …'); await new Promise(r => setTimeout(r, 120)); if (mine !== run) return null;
    }
    if (grade >= capture.SHARP || await keepBlurry()) return best;
    best.width = best.height = 0; return null;                              // in Ruhe neu ausrichten und selbst auslösen
  }
  let decide = null;
  function keepBlurry() {
    hint(''); $('scan-blurry').hidden = false; $('blurry-again').focus({ preventScroll: true });
    return new Promise(done => { decide = keep => { decide = null; $('scan-blurry').hidden = true; done(keep); }; });
  }
  $('blurry-again').onclick = () => decide?.(false);
  $('blurry-keep').onclick = () => decide?.(true);

  async function open() {
    const mine = ++run; taken(false); watch?.forget(); scanner = scanners[game()]; busy = false; added = 0; results = []; count(); controls();
    if (mode === 'series') seriesReady().catch(e => console.error(e));
    dialog.showModal(); hint(scanner ? ready() : 'Scanner wird geladen …');
    try {
      const [problem] = await Promise.all([camera().finally(controls), load()]);
      if (mine === run) hint(problem || ready());
    } catch (e) { console.error(e); if (mine === run) hint(FAILED); }
    if (mine === run) { controls(); look(mine); }
  }
  dialog.addEventListener('close', () => { run++; decide?.(false); taken(false); dialog.classList.remove('seen'); busy = false; page?.stop(); capture?.stopCamera(video()); });
  const count = () => { $('scan-count').textContent = added ? `${added} neu` : ''; };

  // Automatisches Foto: Liegt eine Karte ruhig im Rahmen, löst die App selbst aus. Wann genau, entscheidet auto.js.
  $('scan-auto').onclick = () => {
    auto = !auto; try { localStorage.setItem('foto-automatisch', auto ? '1' : '0'); } catch { /* privater Modus */ }
    watch?.forget(); dialog.classList.remove('seen'); controls(); if (scanner && !busy) hint(ready());
  };
  let ticking = 0;
  async function look(mine) {
    const own = ++ticking;
    try { if (!watch) { const { Watch } = await import('../auto.js?v=10'); watch ||= new Watch(); } } catch (e) { return console.error(e); }   // dann eben nur von Hand
    while (own === ticking && mine === run) {
      // Nur solange die Kamera zu sehen ist und der Auslöser frei wäre. Danach beginnt das Beobachten von vorn.
      if (!auto || mode === 'page' || document.hidden || !capture || !video().videoWidth || $('scan-shot').disabled || document.querySelectorAll('dialog[open]').length > 1) { watch.reset(); dialog.classList.remove('seen'); }
      else try {
        const state = watch.look(capture.glance(video(), $('scan-frame'))); dialog.classList.toggle('seen', state === 'card' || state === 'shoot');
        if (state === 'shoot') shoot(true);
        else if (state === 'same') hint('Dieselbe Karte noch einmal? Dann drücke den Auslöser.');
      } catch (e) { console.error(e); return; }
      await new Promise(r => setTimeout(r, TICK));
    }
  }

  // Karte oder ganze Seite. Die Seite braucht ein feineres Kamerabild, deshalb startet die Kamera neu.
  $('scan-mode').onclick = async e => {
    const next = e.target.closest('[data-mode]')?.dataset.mode; if (!next || busy || mode === next) return;
    const fine = mode === 'page' || next === 'page'; mode = next; const mine = ++run; if (scanner) hint(ready()); controls();
    if (mode === 'series') await seriesReady().catch(e => console.error(e));
    const problem = fine || !video().srcObject ? await camera() : ''; if (mine !== run) return;
    watch?.forget(); look(mine); hint(problem || (scanner ? ready() : 'Scanner wird geladen …')); controls();
    if (!scanner) load().then(() => { if (mine === run) { hint(problem || ready()); controls(); } }).catch(() => { if (mine === run) hint(FAILED); });
  };
  // Die Prüfliste lädt erst, wenn sie gebraucht wird.
  const list = async () => page ||= (await import('./seite.js?v=15')).initPage(tools, { toCard, choose, hint, saved, changed: controls, scanner: load, game });
  async function seriesReady() { await (await list()).restore(); controls(); }
  // Aufnehmen und sofort weiter, erkannt wird nebenher.
  async function shootSeries(get) {
    const mine = run; busy = true; controls(); hint('Kurz stillhalten …');
    try {
      await seriesReady(); for await (const frames of get()) { if (mine !== run) return; page.add(frames); }
      if (mine === run) hint('Aufgenommen. Nächste Karte?');
    } catch (e) { console.error(e); if (mine === run) hint('Das hat nicht geklappt. Bitte noch einmal.'); }
    if (mine === run) { busy = false; controls(); }
  }
  $('scan-review').onclick = () => page.review();
  // Offene Karten einer Serie erst zeigen. Schließen heißt dort: später weitermachen, die Liste bleibt.
  $('scan-done').onclick = () => { if (mode === 'series' && page?.series) page.review(true); else dialog.close(); };
  // Zuerst das Foto, dann alles Weitere: So muss niemand stillhalten, während noch etwas lädt oder eine Serie fertig wird.
  async function scanPage(get, live = false) {
    const mine = run; busy = true; controls(); hint('Kurz stillhalten …');
    try {
      const shot = await get(); if (mine !== run) return;
      if (!shot) hint('Halte das Handy ruhig und löse noch einmal aus.');
      else {
        if (live) taken(true);
        hint('Karten werden gesucht …');
        const found = await (await list()).open(scanner, () => shot, () => mine === run); if (mine !== run) return;
        hint(found ? ready() : 'Keine Karten gefunden. Geh näher heran und achte auf Spiegelungen.');
      }
    } catch (e) { console.error(e); if (mine === run) hint('Das hat nicht geklappt. Bitte noch einmal.'); }
    if (mine === run) { busy = false; taken(false); controls(); }
  }
  async function scan(get, unasked = false) {
    const mine = run; busy = true; controls(); hint('Kurz stillhalten …');
    try {
      const frames = await get(); if (mine !== run) return;
      hint('Karte wird erkannt …'); const sheet = await list(); await sheet.idle(); if (mine !== run) return; await new Promise(r => setTimeout(r, 30));
      const found = await sheet.single(scanner, frames); if (mine !== run) return;
      // Von selbst ausgelöst und nichts erkannt: Da lag vielleicht gar keine Karte, also nicht mit einer Auswahl stören.
      if (unasked && !found.known) hint(`Nicht erkannt.${tools.playing() ? ` Eingestellt ist ${tools.playing()}.` : ''} Lege die Karte neu hin oder drücke den Auslöser.`);
      else { results = found.results; hint(ready()); results[0].sure ? pick(results[0]) : showHits(); }
    } catch (e) { console.error(e); if (mine === run) hint('Das hat nicht geklappt. Bitte noch einmal.'); }
    if (mine === run) { busy = false; taken(false); controls(); }
  }
  function shoot(unasked = false) {
    if (mode === 'page') { const mine = run; return scanPage(() => sharpPage(mine), true); }
    // Auch nach einem Foto von Hand weiß die App, welche Karte sie schon hat.
    const burst = async () => { const mine = run, frames = await capture.burst(video(), $('scan-frame')); if (mine === run) taken(true, mode === 'series'); try { watch?.taken(capture.glance(video(), $('scan-frame'))); } catch (e) { console.error(e); } return frames; };
    return mode === 'series' ? shootSeries(async function* () { yield await burst(); }) : scan(burst, unasked);
  }
  $('scan-shot').onclick = () => shoot();
  $('scan-file').onchange = e => { const all = [...e.target.files], f = all[0]; e.target.value = ''; if (!f) return;
    if (mode === 'series') return shootSeries(async function* () { for (const x of all) { while (page.waiting >= 6) await new Promise(r => setTimeout(r, 200)); yield [await capture.fromFile(x)]; } });
    mode === 'page' ? scanPage(() => createImageBitmap(f)) : scan(async () => [await capture.fromFile(f)]); };

  const pick = r => { openCard(toCard(r)); $('card-other').hidden = false; };
  const tile = r => {
    const c = toCard(r), b = pocket(c, ownedCount(c.card_id, c.lang), `${numberOf(c)} ${c.set_name}`, undefined, () => { if (!choosing) return pick(r); const done = choosing.pick; $('hits').close(); done(r); });
    if (choosing?.chosen?.card_id === c.card_id && choosing.chosen.lang === c.lang) b.setAttribute('aria-pressed', 'true');
    return b;
  };
  // Auswahl für eine Karte einer Binderseite, daneben ihr Foto.
  function choose(slot) {
    choosing = slot; results = slot.results; const photo = $('hits-photo');
    photo.replaceChildren(...(slot.picture ? [slot.picture] : [])); $('hits-drop').textContent = slot.off ? 'Doch übernehmen' : 'Weglassen'; showHits();
  }
  $('hits-drop').onclick = () => { const drop = choosing?.drop; $('hits').close(); drop?.(); };
  $('hits').addEventListener('close', () => { choosing = null; });
  // Der Scanner sucht nur im eingestellten Spiel. Wer das falsche gewählt hat, kommt von hier aus weiter.
  $('hits-game').onclick = () => { $('hits').close(); tools.askGame(); };
  function showHits() {
    $('hits-game').hidden = !!choosing || !tools.playing();
    $('hits-slot').hidden = !choosing; $('hits-close').textContent = choosing ? 'Zurück' : 'Neu scannen';
    $('hits-query').value = ''; find = ''; listHits();
    if (!$('hits').open) $('hits').showModal();
    $('hits').scrollTop = 0;
  }
  // Gesucht wird in allen Sprachen oder in einer. Ohne Suchtext stehen hier die Vorschläge, auch in der gewählten Sprache.
  let find = '';
  function listHits() {
    // Karten einer Serie können aus einem anderen Spiel stammen als dem gerade eingestellten.
    const playing = choosing && results[0]?.game || game(), known = scanners[playing], langs = GAMES[playing].langs, q = queryOf($('hits-query').value.trim(), playing), codes = new Map(tools.sets().map(s => [s.id, s.abbreviation]));
    for (const b of $('hits-langs').children) { b.hidden = !!b.dataset.find && !langs.includes(b.dataset.find); b.setAttribute('aria-pressed', String(b.dataset.find === find)); }
    const as = lang => r => ({ ...r, pool: lang, lang, game: playing }), inLang = lang => within(known, lang, () => known.search(q, 30, codes)).map(as(lang));
    let list = results;
    if (q) {
      // Abwechselnd, damit keine Sprache unter den Treffern einer anderen verschwindet. Die eingestellte kommt zuerst.
      const all = (find ? [find] : [language(), ...langs.filter(l => l !== language())].filter(l => langs.includes(l))).map(inLang);
      list = []; for (let i = 0; i < 30; i++) for (const part of all) if (part[i]) list.push(part[i]);
    } else if (find) {
      const seen = new Set(); list = [...results.filter(r => r.lang === find), ...results.slice(0, 4).flatMap(r => known.versions(r.card, find).map(as(find)))].filter(r => !seen.has(r.card.id + !!r.card.o) && seen.add(r.card.id + !!r.card.o));
    }
    $('hits-list').replaceChildren(...list.map(tile));
    $('hits-note').textContent = list.length ? '' : q ? 'Nichts gefunden. Versuche nur den Namen oder nur die Nummer.' : find ? `Kein Vorschlag auf ${LANGS[find]}. Suche nach Name, Nummer oder Setkürzel.` : '';
  }
  $('hits-query').oninput = listHits;
  $('hits-langs').onclick = e => { const b = e.target.closest('[data-find]'); if (b) { find = b.dataset.find; listHits(); } };
  $('hits-query').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('hits-query').blur(); } };
  $('card-other').onclick = () => { $('card').close(); if (!$('hits').open) showHits(); };

  // iOS hält die Kamera an, wenn die App in den Hintergrund geht.
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !dialog.open || !video().srcObject || capture.cameraLive(video())) return;
    const mine = run, problem = await camera(); if (mine === run) { if (problem) hint(problem); controls(); }
  });

  // Nach dem Speichern zurück zur Kamera. Liefert false, wenn gerade nicht gescannt wird.
  function saved(text, quantity) {
    if (!dialog.open) return false;
    $('hits').close(); added += quantity; count(); hint(`${text}. Nächste ${mode === 'page' ? 'Seite' : 'Karte'}?`); return true;
  }
  return { open, saved, switchGame };
}
