// Tausch abschließen: allein in der eigenen Sammlung oder als Vorschlag an einen Freund. Erst wenn der Freund annimmt,
// tauscht die Datenbank die Karten in beiden Sammlungen aus (Migration 0031). Hier wird nichts auf dem Gerät gespeichert.
import { portrait } from './profil.js?v=7';

const $ = id => document.getElementById(id);
const sum = (list, f) => list.reduce((n, i) => n + f(i), 0), count = list => sum(list, l => l.quantity);
const MISSING = ['PGRST202', '42883'];   // Die Datenbank ist noch nicht aktualisiert.

// app: db, el, check, message, money, cards(zahl), toast, face, variantName, numberOf, title, setName, foreign, person(id), reload() (Freunde neu laden), refresh() (Sammlung neu laden)
export function initTrades(app) {
  const { el, check, cards, money } = app;
  // Zeilen aus trade_list, dazu kommt beim Abschließen ein Entwurf: { state: 'draft', id, friend_id, mine, give, get, done }
  let list = [], known = false, shown = null;
  const name = t => app.person(t.friend_id)?.name || 'Dein Freund', incoming = t => !t.mine && t.state === 'open', answered = t => t.mine && ['done', 'declined'].includes(t.state);
  // Was auf mich wartet: Vorschläge an mich und Antworten, die ich noch nicht weggelegt habe
  const news = () => list.filter(t => incoming(t) || answered(t));
  const headline = t => incoming(t) ? `${name(t)} schlägt einen Tausch vor` : t.state === 'done' ? `${name(t)} hat den Tausch angenommen` : t.state === 'declined' ? `${name(t)} hat den Tausch abgelehnt` : `Vorschlag an ${name(t)}`;

  async function fetch() {
    const { data, error } = await app.db.rpc('trade_list');
    if (error && !MISSING.includes(error.code)) throw error;
    return data || [];
  }
  function set(next) {
    const open = new Set(list.filter(t => t.mine && t.state === 'open').map(t => t.id)), moved = known && next.some(t => t.state === 'done' && open.has(t.id));
    list = next; known = true;
    if (shown && shown.state !== 'draft' && $('trade').open) { const t = list.find(t => t.id === shown.id); if (t && t.state !== shown.state) show(t); else if (!t) $('trade').close(); }
    // Der Freund hat gerade angenommen, die eigene Sammlung ist also eine andere.
    if (moved) app.refresh();
  }
  function reset() { list = []; known = false; shown = null; }

  // Zeilen für die Ansicht „Freunde“, was auf eine Antwort von mir wartet zuerst
  function rows() {
    const rank = t => incoming(t) ? 0 : answered(t) ? 1 : 2;
    return list.toSorted((a, b) => rank(a) - rank(b)).map(t => {
      const b = el('button', 'friend-row', portrait(app.person(t.friend_id) || {}), el('span', 'who', el('b', '', headline(t)),
        el('span', rank(t) < 2 ? 'sub asking' : 'sub', t.state === 'open' && t.mine ? 'Wartet auf Antwort' : `Du gibst ${cards(count(t.give))}, du bekommst ${cards(count(t.get))}`)));
      b.type = 'button'; b.onclick = () => show(t);
      b.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>'); return b;
    });
  }

  // --- Fenster mit beiden Seiten ---
  function line(c, absent) {
    return el('div', 'deal-line', app.face(c), el('span', 'name', `${c.quantity > 1 ? c.quantity + '× ' : ''}${app.title(c)}`), el('span', 'sub', `${app.numberOf(c)} ${app.setName(c)}${app.foreign(c)}`),
      el('span', 'sub', [app.variantName(c), c.condition].filter(Boolean).join(', ')), el('span', 'sub', money(c.price)), ...(absent && !c.listed ? [el('span', 'sub absent', absent)] : []));
  }
  function side(id, title, lines, absent) {
    $(id).hidden = !lines.length;
    $(id).replaceChildren(el('div', 'row-head', el('h3', '', title), el('span', 'quiet', `${cards(count(lines))}, ${money(sum(lines, l => (l.price || 0) * l.quantity))}`)), el('div', 'deal-lines', ...lines.map(l => line(l, absent))));
  }
  function show(t) {
    shown = t; const who = t.friend_id ? name(t) : '', draft = t.state === 'draft', friend = draft && t.friend_id;
    $('trade-title').textContent = draft ? 'Tausch abschließen' : `Tausch mit ${who}`; $('trade-error').textContent = '';
    $('trade-note').textContent = friend ? `${who} bekommt deinen Vorschlag in der App. Erst mit der Zustimmung werden die Karten in beiden Sammlungen ausgetauscht.`
      : draft ? 'Was du gibst, verschwindet aus deiner Sammlung. Was du bekommst, kommt dazu.'
        : incoming(t) ? `${who} schlägt dir diesen Tausch vor. Nimmst du an, werden die Karten in beiden Sammlungen ausgetauscht.`
          : t.state === 'done' ? `${who} hat angenommen. Beide Sammlungen sind angepasst.`
            : t.state === 'declined' ? `${who} hat abgelehnt. An den Sammlungen hat sich nichts geändert.`
              : `Wartet auf ${who}. Bis zur Zustimmung ändert sich an den Sammlungen nichts.`;
    const pending = draft || t.state === 'open';
    side('trade-give', 'Du gibst', t.give, pending && !t.mine && 'Steht nicht in deiner Sammlung, dort wird nichts abgezogen.');
    side('trade-get', 'Du bekommst', t.get, pending && t.mine && who && `Steht nicht in der Sammlung von ${who}, dort wird nichts abgezogen.`);
    $('trade-cost').checked = false; $('trade-cost').closest('label').hidden = !t.get.length || !(draft || incoming(t));
    $('trade-yes').textContent = friend ? `${who} den Tausch vorschlagen` : draft ? 'In meine Sammlung eintragen' : 'Annehmen'; $('trade-yes').hidden = !(draft || incoming(t));
    $('trade-no').textContent = friend ? 'Nur in meiner Sammlung eintragen' : incoming(t) ? 'Ablehnen' : t.state === 'open' ? 'Vorschlag zurückziehen' : 'Ausblenden';
    $('trade-no').hidden = draft && !friend; $('trade-no').className = t.state === 'open' ? 'danger' : '';
    if (!$('trade').open) $('trade').showModal(); $('trade').scrollTop = 0;
  }
  async function act(run) {
    const t = shown, buttons = [$('trade-yes'), $('trade-no')]; buttons.forEach(b => { b.disabled = true; }); $('trade-error').textContent = '';
    try { await run(t); }
    catch (e) { if (shown === t) $('trade-error').textContent = MISSING.includes(e?.code) ? 'Das geht, sobald die Datenbank aktualisiert ist.' : app.message(e); }
    buttons.forEach(b => { b.disabled = false; });
  }
  const finish = (t, text) => { if (shown === t) $('trade').close(); app.toast(text); };
  const payload = lines => lines.map(l => ({ item_id: l.item_id || null, card_id: l.card_id, variant_key: l.variant_key, lang: l.lang, condition: l.condition, quantity: l.quantity, price: l.price ?? null }));
  const sides = t => ({ p_give: payload(t.give), p_get: payload(t.get), p_cost: $('trade-cost').checked });
  // Antworten, die zu spät kommen: Der Vorschlag wurde zurückgezogen oder schon beantwortet.
  const late = async t => { finish(t, 'Der Vorschlag hat sich inzwischen geändert'); await app.reload(); };

  const alone = async t => { check(await app.db.rpc('trade_complete', { p_id: t.id, ...sides(t) })); finish(t, 'Tausch eingetragen'); t.done(); await app.refresh(); };
  $('trade-yes').onclick = () => act(async t => {
    if (t.state !== 'draft') {
      if (!check(await app.db.rpc('trade_accept', { p_trade: t.id, p_cost: $('trade-cost').checked }))) return late(t);
      list = list.filter(x => x !== t); finish(t, 'Tausch in beiden Sammlungen eingetragen'); return app.refresh();
    }
    if (!t.friend_id) return alone(t);
    check(await app.db.rpc('trade_propose', { p_id: t.id, p_friend: t.friend_id, ...sides(t) })); finish(t, `Vorschlag an ${name(t)} gesendet`); t.done(); await app.reload();
  });
  $('trade-no').onclick = () => act(async t => {
    if (t.state === 'draft') return alone(t);
    const ok = check(await (incoming(t) ? app.db.rpc('trade_decline', { p_trade: t.id }) : app.db.rpc('trade_remove', { p_trade: t.id, p_open: t.state === 'open' })));
    if (!ok) return late(t);
    if (shown === t) $('trade').close(); if (!answered(t)) app.toast(incoming(t) ? 'Tausch abgelehnt' : 'Vorschlag zurückgezogen'); await app.reload();
  });
  $('trade').addEventListener('close', () => { shown = null; $('trade-give').replaceChildren(); $('trade-get').replaceChildren(); });

  return {
    fetch, set, reset, rows, news, headline, openNews() { const [t] = news().sort((a, b) => answered(a) - answered(b)); if (t) show(t); },
    // friend: Id oder null. done() räumt den Rechner auf, sobald der Tausch eingetragen oder vorgeschlagen ist.
    draft: (friend, give, get, done) => show({ state: 'draft', id: crypto.randomUUID(), friend_id: friend, mine: true, give, get, done }),
  };
}
