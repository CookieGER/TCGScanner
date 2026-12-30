// Scannen in der Sammlung: Kamera, Treffer, dann das normale Kartenfenster zum Hinzufügen.
const $ = id => document.getElementById(id);
const HINT = 'Karte in den Rahmen legen';

// tools: openCard(karte), pocket(karte, anzahl, unterzeile, preis, onclick), el, ownedCount(id, sprache), numberOf(karte), language()
export function initScan({ openCard, pocket, el, ownedCount, numberOf, language }) {
  let capture, scanner, loading, results = [], run = 0, busy = false, added = 0;
  const video = $('scan-video'), dialog = $('scan'), hint = t => { $('scan-hint').textContent = t; };
  const controls = () => {
    $('scan-shot').disabled = busy || !scanner || !video.srcObject;
    $('scan-file').disabled = busy || !scanner; $('scan-photo').classList.toggle('off', $('scan-file').disabled);
  };
  const toCard = (r, lang = r.lang || scanner.lang) => {
    const card = scanner.inLang(r.card, lang) || r.card, set = scanner.pools[lang].sets[card.s];
    return {
      card_id: card.id, lang, name: card.n, other_names: card.t, number: card.l,
      set_id: card.s, set_name: set.n, abbreviation: set.k, official_count: set.o,
      image_url: card.im ? `https://assets.tcgdex.net/${card.im}` : null,
    };
  };

  // Etwa 40 MB beim ersten Mal, deshalb erst laden, wenn jemand scannen will.
  function load() {
    return loading ||= (async () => {
      const { Scanner } = await import('../scanner.js?v=4'), s = new Scanner();
      await s.init(t => hint(`${t} …`)); scanner = s;
    })().catch(e => { loading = null; throw e; });
  }

  async function camera() {
    const mine = run; capture ||= await import('../capture.js?v=2');
    if (mine !== run) return;
    try { await capture.startCamera(video, () => mine === run); return ''; } catch (e) {
      if (mine !== run) return;
      capture.stopCamera(video);
      return e.name === 'NotAllowedError' ? 'Kamera nicht erlaubt. Nutze unten „Foto“.' : 'Keine Kamera gefunden. Nutze unten „Foto“.';
    }
  }

  async function open() {
    const mine = ++run; busy = false; added = 0; results = []; count(); controls();
    dialog.showModal(); hint(scanner ? HINT : 'Scanner wird geladen …');
    try {
      const [problem] = await Promise.all([camera().finally(controls), load()]);
      if (mine === run) hint(problem || HINT);
    } catch (e) { console.error(e); if (mine === run) hint('Der Scanner konnte nicht geladen werden. Prüfe dein Internet und öffne ihn noch einmal.'); }
    if (mine === run) controls();
  }
  dialog.addEventListener('close', () => { run++; busy = false; capture?.stopCamera(video); });
  const count = () => { $('scan-count').textContent = added ? `${added} neu` : ''; };

  async function scan(get) {
    const mine = run; busy = true; controls(); hint('Kurz stillhalten …');
    try {
      const frames = await get(); if (mine !== run) return;
      hint('Karte wird erkannt …'); await new Promise(r => setTimeout(r, 30));
      scanner.setLang(language());
      const found = await scanner.identify(frames); if (mine !== run) return;
      results = found.results; results[0].lang = found.lang; hint(HINT);
      results[0].sure ? pick(results[0]) : showHits();
    } catch (e) { console.error(e); if (mine === run) hint('Das hat nicht geklappt. Bitte noch einmal.'); }
    if (mine === run) { busy = false; controls(); }
  }
  $('scan-shot').onclick = () => scan(() => capture.burst(video, $('scan-frame')));
  $('scan-file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) scan(async () => [await capture.fromFile(f)]); };

  const pick = r => { openCard(toCard(r)); $('card-other').hidden = false; };
  const tile = r => { const c = toCard(r); return pocket(c, ownedCount(c.card_id, c.lang), `${numberOf(c)} ${c.set_name}`, undefined, () => pick(r)); };
  function showHits() {
    $('hits-query').value = ''; $('hits-note').textContent = ''; $('hits-list').replaceChildren(...results.map(tile));
    if (!$('hits').open) $('hits').showModal();
    $('hits').scrollTop = 0;
  }
  $('hits-query').oninput = () => {
    const q = $('hits-query').value.trim(), list = q ? scanner.search(q) : results;
    $('hits-list').replaceChildren(...list.map(tile));
    $('hits-note').textContent = list.length ? '' : 'Nichts gefunden. Versuche nur den Namen oder nur die Nummer, z. B. 4/102.';
  };
  $('hits-query').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('hits-query').blur(); } };
  $('card-other').onclick = () => { $('card').close(); if (!$('hits').open) showHits(); };

  // iOS hält die Kamera an, wenn die App in den Hintergrund geht.
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !dialog.open || !video.srcObject || capture.cameraLive(video)) return;
    const mine = run, problem = await camera(); if (mine === run) { if (problem) hint(problem); controls(); }
  });

  return {
    open,
    // Nach dem Speichern zurück zur Kamera. Liefert false, wenn gerade nicht gescannt wird.
    saved(text, quantity) {
      if (!dialog.open) return false;
      $('hits').close(); added += quantity; count(); hint(`${text}. Nächste Karte?`); return true;
    },
  };
}
