// Eigene Sammlung per Link zeigen: Link erstellen, einstellen, weitergeben und abschalten. Die Ansicht dazu ist zeigen.html.
const $ = id => document.getElementById(id);

// app: db, userId(), check, message, toast
export function initShare(app) {
  let link = null, run = 0;
  const table = () => app.db.from('share_links'), address = () => new URL(`zeigen.html#${link.token}`, location.href.split('#')[0]).href;
  const settings = () => ({ name: $('share-name').value.trim() || null, show_prices: $('share-prices').checked, show_wishes: $('share-wishes').checked });
  const fields = () => $('share').querySelectorAll('input:not([readonly]), .act');

  function draw() {
    $('share-off').hidden = !!link; $('share-on').hidden = !link; state(link);
    if (link) { $('share-url').value = address(); $('share-view').href = address(); }
  }
  function fill() { $('share-name').value = link.name || ''; $('share-prices').checked = link.show_prices; $('share-wishes').checked = link.show_wishes; }

  // Fragt bei jedem Öffnen nach, damit ein auf einem anderen Gerät abgeschalteter Link hier nicht weiter als aktiv gilt.
  async function open() {
    const mine = ++run; link = null; $('share-off').hidden = $('share-on').hidden = $('share-form').hidden = true;
    $('share-error').textContent = ''; $('share-remove').textContent = 'Link abschalten'; $('share-remove').dataset.armed = '';
    $('share').showModal(); $('share').scrollTop = 0;
    try {
      const [[row], [profile]] = (await Promise.all([table().select('*'), app.db.from('profiles').select('name')])).map(app.check);
      if (mine !== run) return;
      link = row || null;
      if (link) fill(); else { $('share-name').value = profile?.name || ''; $('share-prices').checked = $('share-wishes').checked = false; }
      $('share-form').hidden = false; draw();
    } catch (e) { if (mine === run) $('share-error').textContent = app.message(e); }
  }
  // Beim Ändern bleibt alles bedienbar: Sonst ginge der Tipp verloren, mit dem man das Namensfeld verlässt.
  async function act(work, lock = true) {
    const mine = run; if (lock) fields().forEach(f => { f.disabled = true; }); $('share-error').textContent = '';
    try { await work(); } catch (e) { if (mine === run) { if (link) fill(); $('share-error').textContent = app.message(e); } }
    fields().forEach(f => { f.disabled = false; });
  }

  $('share-create').onclick = () => act(async () => { [link] = app.check(await table().insert(settings()).select('*')); draw(); });
  // Ist der Link schon da, gilt jede Änderung sofort.
  $('share-form').onchange = () => link && act(async () => {
    const [row] = app.check(await table().update(settings()).eq('user_id', app.userId()).select('*'));
    if (!row) { link = null; draw(); $('share-error').textContent = 'Der Link wurde inzwischen abgeschaltet.'; return; }
    link = row; draw(); app.toast('Gespeichert');
  }, false);
  $('share-form').onsubmit = e => { e.preventDefault(); document.activeElement?.blur(); };
  $('share-send').onclick = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Meine Kartensammlung', url: address() });
      else { await navigator.clipboard.writeText(address()); app.toast('Link kopiert'); }
    } catch (e) { if (e?.name !== 'AbortError') $('share-error').textContent = 'Das hat nicht geklappt. Du kannst den Link oben markieren und kopieren.'; }
  };
  $('share-url').onfocus = () => $('share-url').select();
  $('share-remove').onclick = () => {
    if (!$('share-remove').dataset.armed) { $('share-remove').dataset.armed = '1'; $('share-remove').textContent = 'Wirklich abschalten? Der Link ist dann für immer ungültig.'; return; }
    act(async () => {
      app.check(await table().delete().eq('user_id', app.userId()));
      link = null; $('share-remove').textContent = 'Link abschalten'; $('share-remove').dataset.armed = ''; draw(); app.toast('Link abgeschaltet');
    });
  };
  // Zeigt in der Profilansicht, ob gerade ein Link aktiv ist.
  const state = on => { $('share-state').textContent = on ? 'An' : 'Aus'; };
  async function peek() {
    $('share-state').textContent = '';
    try { state(app.check(await table().select('token')).length); } catch { /* ohne Netz bleibt es leer */ }
  }
  $('share-open').onclick = open;
  $('share').addEventListener('close', () => { run++; });
  return { peek };
}
