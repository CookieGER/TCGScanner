// Preisalarm: Mitteilungen für dieses Gerät, Einstellungen und die letzten Alarme.
// Ermittelt und verschickt werden sie einmal am Tag von tools/data/sync.py, angezeigt von ../sw.js.
const $ = id => document.getElementById(id), FLAG = 'preisalarm', HASH = '#alarm';
const DEFAULTS = { wishes: true, rise_percent: 25 };
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

// app: db, items(), userId(), el, check, message, money, toast, face, openCard, variantName, numberOf, title, foreign
export function initAlarm(app) {
  const { el, check, message, money } = app;
  let key = null, settings = DEFAULTS, alerts = [], ready = false, synced = false, run = 0;

  // FLAG merkt sich, wer den Alarm auf diesem Gerät eingeschaltet hat.
  const flag = () => { try { return localStorage.getItem(FLAG); } catch { return null; } };
  const setFlag = v => { try { v ? localStorage.setItem(FLAG, v) : localStorage.removeItem(FLAG); } catch { /* privater Modus */ } };
  const isOn = () => supported && Notification.permission === 'granted' && flag() === app.userId();

  async function register() {
    const { pushManager } = await navigator.serviceWorker.ready, options = { userVisibleOnly: true, applicationServerKey: bytes(key) };
    let sub;
    try { sub = await pushManager.subscribe(options); }
    catch (e) {
      // Mit einem früheren Schlüssel angemeldet: einmal neu anmelden.
      const old = e?.name === 'InvalidStateError' && await pushManager.getSubscription(); if (!old) throw e;
      await old.unsubscribe(); sub = await pushManager.subscribe(options);
    }
    const { endpoint, keys } = sub.toJSON();
    check(await app.db.rpc('push_subscribe', { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth }));
  }
  const subscription = async () => supported ? (await navigator.serviceWorker.getRegistration('../'))?.pushManager.getSubscription() : null;

  // Lädt im Hintergrund. Kennt die Datenbank den Preisalarm noch nicht, bleibt er unsichtbar.
  async function load() {
    const mine = ++run, { db } = app;
    try {
      const [k, s, a] = (await Promise.all([db.rpc('push_key'), db.from('alert_settings').select('wishes,rise_percent'),
        db.from('price_alert_view').select('*').order('created_at', { ascending: false }).order('kind', { ascending: false }).order('price', { ascending: false }).order('id').limit(100)])).map(check);
      if (mine !== run) return;
      key = k; settings = s[0] || DEFAULTS; alerts = a; ready = !!k; draw(); openIfAsked();
      // Das Betriebssystem tauscht die Adresse des Geräts gelegentlich aus, daher einmal je Start melden.
      if (isOn() && !synced) { synced = true; await register(); }
    } catch (e) { if (mine === run) console.warn('Preisalarm nicht geladen', e); }
  }
  // Nach dem Abmelden darf das Gerät nichts mehr über die Sammlung anzeigen.
  function reset() {
    run++; key = null; settings = DEFAULTS; alerts = []; ready = synced = false; draw();
  }
  async function forget() {
    if (!flag()) return; setFlag(null);
    try {
      const sub = await subscription(); if (!sub) return;
      await Promise.race([app.db.rpc('push_unsubscribe', { p_endpoint: sub.endpoint }), new Promise(ok => setTimeout(ok, 3000))]);
      await sub.unsubscribe();
    } catch { /* Ohne Netz: Die Adresse ist trotzdem abgemeldet oder läuft ab. */ }
  }

  function draw() {
    $('alarm-open').hidden = !ready; if (!ready) return;
    const on = isOn(); $('alarm-on').textContent = on ? 'An' : 'Aus';
    const denied = supported && Notification.permission === 'denied', home = navigator.standalone === false;
    $('alarm-state').textContent = on ? 'Dieses Gerät bekommt Mitteilungen, auch bei neuen Freundschaftsanfragen.'
      : home ? 'Auf dem iPhone gehen Mitteilungen nur, wenn die App auf dem Home-Bildschirm liegt: in Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“. Öffne sie danach von dort und schalte den Alarm hier ein.'
        : !supported ? 'Dieser Browser kann keine Mitteilungen anzeigen. Auf dem iPhone brauchst du mindestens iOS 16.4.'
          : denied ? 'Mitteilungen sind für diese App gesperrt. Erlaube sie in den Einstellungen des Geräts unter „Mitteilungen“ und öffne die App neu.'
            : 'Dieses Gerät bekommt noch keine Mitteilungen.';
    $('alarm-switch').hidden = !on && (home || !supported || denied);
    $('alarm-switch').textContent = on ? 'Auf diesem Gerät ausschalten' : 'Mitteilungen einschalten'; $('alarm-switch').className = on ? '' : 'primary';
    $('alarm-wishes').checked = settings.wishes; $('alarm-rise').value = settings.rise_percent ?? '';
    // Ein anderswo gesetzter Wert, den die Auswahl nicht kennt, soll nicht als „Aus“ erscheinen.
    if ($('alarm-rise').selectedIndex < 0) { $('alarm-rise').append(new Option(`ab ${settings.rise_percent} %`, settings.rise_percent)); $('alarm-rise').value = settings.rise_percent; }
    const days = new Map(); for (const a of alerts) days.set(a.day, [...(days.get(a.day) || []), a]);
    $('alarm-list').replaceChildren(...days.size ? [...days].map(([day, list]) => el('section', '', el('h3', '', `Preise vom ${date(day)}`), ...list.map(row))) : [el('p', 'quiet', 'Noch keine Alarme.')]);
  }
  const date = d => new Date(d + 'T12:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  function row(a) {
    const variant = app.variantName(a), wish = a.kind === 'wish';
    const b = el('button', 'mover', app.face(a), el('span', 'name', app.title(a)), el('span', 'sub', `${app.numberOf(a)}${app.foreign(a)}${variant ? ', ' + variant : ''}`), el('span', 'price', money(a.price)),
      el('span', wish ? 'change' : 'change up', wish ? `Wunsch ${money(a.reference)}` : `+${Math.round((a.price / a.reference - 1) * 100)} % seit ${new Date(a.since + 'T12:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })}`));
    b.type = 'button';
    b.onclick = () => { const own = wish ? null : app.items().find(i => i.card_id === a.card_id && i.variant_key === a.variant_key); own ? app.openCard(own, own) : app.openCard(a); };
    return b;
  }

  function open() { $('alarm-error').textContent = ''; draw(); if (!$('alarm').open) $('alarm').showModal(); $('alarm').scrollTop = 0; }
  // Ein Tipp auf die Mitteilung öffnet die App mit #alarm.
  function openIfAsked() {
    if (location.hash !== HASH || !ready) return;
    history.replaceState(null, '', location.pathname + location.search);
    document.querySelectorAll('dialog[open]').forEach(d => d.close()); open();
  }
  addEventListener('hashchange', () => { if (location.hash === HASH && app.userId()) load(); });
  $('alarm-open').onclick = open;

  $('alarm-switch').onclick = async () => {
    const b = $('alarm-switch'); b.disabled = true; $('alarm-error').textContent = '';
    try {
      if (isOn()) { await forget(); app.toast('Mitteilungen ausgeschaltet'); }
      // Die Frage nach der Erlaubnis muss direkt auf den Tipp folgen, sonst lehnt das iPhone sie ab.
      else if (await Notification.requestPermission() === 'granted') { await register(); setFlag(app.userId()); synced = true; app.toast('Mitteilungen eingeschaltet'); }
    } catch (e) { $('alarm-error').textContent = message(e); }
    b.disabled = false; draw();
  };
  $('alarm-wishes').onchange = $('alarm-rise').onchange = async () => {
    const before = settings; settings = { wishes: $('alarm-wishes').checked, rise_percent: Number($('alarm-rise').value) || null }; $('alarm-error').textContent = '';
    try { check(await app.db.from('alert_settings').upsert({ user_id: app.userId(), ...settings })); }
    catch (e) { settings = before; draw(); $('alarm-error').textContent = message(e); }
  };

  // Zeile unter dem Wunschpreis
  function wishHint() {
    if (!ready) return [];
    if (!settings.wishes) return ['Der Alarm für Wunschpreise ist aus. ', link('Ändern')];
    return isOn() ? ['Du bekommst eine Mitteilung, sobald der Preis erreicht ist.'] : ['Auf Wunsch meldet sich dieses Gerät, sobald der Preis erreicht ist. ', link('Preisalarm einschalten')];
  }
  function link(text) { const b = el('button', 'plain', text); b.type = 'button'; b.onclick = () => { for (const id of ['wish', 'card', 'friends']) $(id).close(); open(); }; return b; }
  // Zeile im Fenster „Freunde“
  const friendHint = () => !ready || isOn() ? [] : ['Dieses Gerät kann dir neue Anfragen melden. ', link('Mitteilungen einschalten')];

  return { load, reset, forget, wishHint, friendHint };
}
