// Freunde: Anfragen, Freigabe der eigenen Sammlung, Bestand der Freunde und Tauschabgleich.
const $ = id => document.getElementById(id);
const SLIM = 'id,friend_id,card_id,variant_key,lang,quantity,trade_quantity,finish,subtype,stamps,foil,size';
import { portrait } from './profil.js?v=7';
const sum = (list, f) => list.reduce((n, i) => n + f(i), 0);
const key = c => `${c.card_id} ${c.lang || 'de'}`;

// app: db, items(), wishes(), el, check, message, money, cards(zahl), toast, pocket, face, openCard, variantName, numberOf, title, setName, langs, search(karte, wörter), words(text), openDeal(id), trades (abschluss.js), alarmHint(), showTab() (Ansicht „Freunde“ zeigen), changed()
export function initFriends(app) {
  const { el, check, cards, money } = app;
  // people: Zeilen aus friend_list. Bei Freunden mit Freigabe kommen items, wishes und have (Karte -> Anzahl) dazu.
  let people = [], ready = false, run = 0;
  const friends = () => people.filter(p => p.state === 'friend'), sharing = () => friends().filter(p => p.items);
  const button = (text, cls, onclick) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = onclick; return b; };

  async function pages(query) {
    const all = [];
    for (let from = 0; ; from += 1000) { const part = check(await query().order('id').range(from, from + 999)); all.push(...part); if (part.length < 1000) return all; }
  }
  // Bestand eines Freundes mit Namen, Bildern und Preisen
  const full = id => pages(() => app.db.rpc('friend_items', { p_friend: id }).select('*'));
  let last = '';
  function reset() { run++; last = ''; people = []; ready = false; open = null; draw(); }

  // Lädt im Hintergrund. Scheitert es, bleibt der letzte Stand stehen und die eigene Sammlung läuft weiter.
  async function load() {
    const mine = ++run, { db } = app, setProfile = app.profile.begin();
    try {
      const [deals, ...rest] = await Promise.all([app.trades.fetch(), db.rpc('friend_list'), db.from('profiles').select('*')]), [list, profile] = rest.map(check);
      const some = list.some(p => p.state === 'friend' && p.shares_with_me);
      const [items, wishes] = some ? await Promise.all([pages(() => db.rpc('friend_items').select(SLIM)), pages(() => db.rpc('friend_wishes').select('*'))]) : [[], []];
      if (mine !== run) return;
      for (const p of list) if (p.state === 'friend' && p.shares_with_me) {
        p.items = items.filter(i => i.friend_id === p.friend_id); p.wishes = wishes.filter(w => w.friend_id === p.friend_id);
        p.have = count(p.items);
      }
      // Unverändert, dann bleibt alles stehen. Neu gezeichnet würde sonst bei jedem Start die ganze Sammlung.
      const now = JSON.stringify([list, profile[0], deals]), changed = !ready || now !== last; last = now;
      people = list; app.trades.set(deals); setProfile(profile[0]); ready = true; if (changed) app.changed(); openIfAsked();
      if ($('friends').open) drawFriends();
      if (open) { open = sharing().find(p => p.friend_id === open.friend_id) || null; open ? await loadOpen() : $('friend').close(); }
    } catch (e) {
      if (mine === run && $('friends').open) $('friends-error').textContent = app.message(e);
    }
  }
  const count = list => { const m = new Map(); for (const i of list) m.set(key(i), (m.get(key(i)) || 0) + i.quantity); return m; };

  // --- Marken an Karten und Zeile im Kartenfenster ---
  const who = c => sharing().filter(p => p.have.has(key(c)));
  // Mit part zählen nur die Exemplare, die zu dieser Kachel gehören (Overframe oder gerahmt).
  function mark(node, c, part) {
    const n = p => part ? p.items.filter(part).reduce((s, i) => s + i.quantity, 0) : p.have.get(key(c));
    node.querySelector('.friend')?.remove(); const has = who(c).filter(n); if (!has.length) return;
    node.append(el('span', 'friend', has.map(p => `${p.name}: ${n(p)}`).join(', ')));
  }
  // Was ein Freund abgeben kann: vorgemerkt zum Tauschen oder in derselben Ausführung und Sprache mindestens doppelt.
  const spares = new WeakMap();
  function spare(p) {
    if (!spares.has(p.items)) {
      const same = i => `${key(i)} ${i.variant_key}`, n = new Map(); for (const i of p.items) n.set(same(i), (n.get(same(i)) || 0) + i.quantity);
      spares.set(p.items, p.items.filter(i => i.trade_quantity || n.get(same(i)) > 1));
    }
    return spares.get(p.items);
  }
  function describe(c) {
    return sharing().flatMap(p => {
      const has = p.items.filter(i => i.card_id === c.card_id), wants = p.wishes.some(w => w.card_id === c.card_id && w.lang === c.lang);
      if (!has.length && !wants) return [];
      const list = has.map(i => `${i.quantity}× ${app.variantName(i)}${i.lang === c.lang ? '' : ` (${app.langs[i.lang] || i.lang})`}${i.trade_quantity ? `, ${i.trade_quantity} zum Tauschen` : ''}`).join('; ');
      return el('p', '', el('b', '', p.name), has.length ? ` hat: ${list}` : ' sucht sie', has.length && wants ? '. Sucht sie noch.' : '');
    });
  }

  // --- Tauschabgleich ---
  // Was die eine Seite sucht und die andere hat, dazu die Tauschlisten mit Karten, die drüben fehlen.
  const RANK = ['Tausch', 'doppelt', 'einzeln'];
  function offers(items, wishes, theirs) {
    const copies = new Map(); for (const i of items) copies.set(`${key(i)} ${i.variant_key}`, (copies.get(`${key(i)} ${i.variant_key}`) || 0) + i.quantity);
    const wished = new Map(); for (const w of wishes) wished.set(key(w), [...(wished.get(key(w)) || []), w.variant_key]);
    const order = (a, b) => a.rank - b.rank || (b.i.price || 0) - (a.i.price || 0);
    const all = items.map(i => ({ i, n: i.trade_quantity || 1, rank: i.trade_quantity ? 0 : copies.get(`${key(i)} ${i.variant_key}`) > 1 ? 1 : 2 }));
    const wanted = all.filter(o => wished.get(key(o.i))?.some(v => !v || v === o.i.variant_key));
    return { wanted: wanted.sort(order), extra: all.filter(o => !o.rank && !theirs.has(key(o.i)) && !wanted.includes(o)).sort(order) };
  }
  const match = p => { const mine = app.items(); return { give: offers(mine, p.wishes, p.have), get: offers(p.full || p.items, app.wishes(), count(mine)) }; };

  // --- Ansicht „Freunde“ unter „Tauschen“ ---
  // Je Freund eine Zeile, darunter, was für beide Seiten passt. Spiele zählen hier alle, deshalb fehlt die Spielauswahl.
  function drawTab(visible) {
    $('friends-view').hidden = $('friends-head').hidden = !visible; if (!visible) return;
    const fits = o => [...o.wanted.filter(x => x.rank < 2), ...o.extra], deals = new Map(sharing().map(p => { const { give, get } = match(p); return [p, [[fits(get), 'für dich'], [fits(give), 'von dir']].filter(([l]) => l.length)]; }));
    // Wer etwas zum Tauschen hat, steht oben.
    const rank = p => p.state === 'incoming' ? 0 : p.state === 'outgoing' ? 4 : deals.get(p)?.length ? 1 : p.items ? 2 : 3, list = people.toSorted((a, b) => rank(a) - rank(b)), n = friends().length;
    $('friends-open').hidden = !list.length; $('friends-count').textContent = n ? `${n} ${n === 1 ? 'Freund' : 'Freunde'}` : '';
    if (!ready) { $('friends-view').replaceChildren(el('p', 'quiet', 'Deine Freunde erscheinen, sobald du verbunden bist.')); return; }
    const hint = list.length ? [] : [el('p', 'quiet', 'Verbinde dich mit Freunden, die diese App nutzen. Dann siehst du, welche Karten ihr tauschen könnt.')];
    $('friends-view').replaceChildren(...hint, ...app.trades.rows(), ...list.map(p => {
      const sides = deals.get(p) || [];
      const text = p.state === 'incoming' ? 'Möchte mit dir befreundet sein' : p.state === 'outgoing' ? 'Anfrage wartet auf Antwort'
        : !p.items ? 'Teilt die eigene Sammlung noch nicht' : `Teilt ${cards(sum(p.items, i => i.quantity))} mit dir${sides.length ? '' : ', noch nichts Passendes'}`;
      const row = button('', 'friend-row', () => p.items ? openFriend(p, 'trade') : openFriends());
      row.append(portrait(p), el('span', 'who', el('b', '', p.name || p.email), el('span', p.state === 'incoming' ? 'sub asking' : 'sub', text)));
      row.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>');
      if (sides.length) row.append(el('span', 'sides', ...sides.map(([l, whose]) => {
        // Von Karten der Freunde liegt hier kein Bild vor, von den eigenen und den gewünschten schon.
        const shown = l.map(o => o.i.image_url ? o.i : app.wishes().find(w => key(w) === key(o.i))).find(Boolean);
        return el('span', '', ...(shown ? [app.face(shown)] : []), el('span', '', `${cards(l.length)} ${whose}`));
      })));
      return row;
    }), button('+ Freund hinzufügen', list.length ? 'plain' : 'primary', () => openFriends(true)));
  }

  // --- Fenster eines Freundes ---
  let open = null, part = 'trade', lacking = false;
  async function openFriend(p, which) {
    open = p; part = which; lacking = false; $('friend-query').value = ''; $('friend-error').textContent = '';
    drawFriend(); if (!$('friend').open) $('friend').showModal(); $('friend').scrollTop = 0;
    await loadOpen();
  }
  // Namen, Bilder und Preise kommen erst beim Öffnen, für den Abgleich im Hintergrund reicht die schmale Liste.
  async function loadOpen() {
    const p = open;
    try { const list = await full(p.friend_id); if (open !== p) return; p.full = list; drawFriend(); }
    catch (e) { if (open === p) { $('friend-error').textContent = app.message(e); $('friend-note').textContent = ''; } }
  }
  $('friend').addEventListener('close', () => { open = null; $('friend-list').replaceChildren(); });
  $('friend-parts').onclick = e => { const next = e.target.closest('[data-part]')?.dataset.part; if (next) { part = next; drawFriend(); } };
  let timer; $('friend-query').oninput = () => { clearTimeout(timer); timer = setTimeout(drawFriend, 120); };
  $('friend-lacking').onclick = () => { lacking = !lacking; drawFriend(); };

  const grid = nodes => { const out = []; for (let n = 0; n < nodes.length; n += 9) out.push(el('div', 'page', ...nodes.slice(n, n + 9))); return out; };
  const sub = i => { const v = app.variantName(i); return ['Normal', ''].includes(v) ? app.numberOf(i) : v; };
  function drawFriend() {
    if (!open) return;
    const p = open; $('friend-title').textContent = p.name;
    for (const b of $('friend-parts').children) b.setAttribute('aria-pressed', String(b.dataset.part === part));
    $('friend-tools').hidden = part !== 'cards' || !p.full; $('friend-lacking').setAttribute('aria-pressed', String(lacking));
    if (!p.full) { $('friend-note').textContent = 'Karten werden geladen …'; $('friend-list').replaceChildren(); return; }
    if (part === 'cards') {
      const mine = count(app.items()), wanted = app.words($('friend-query').value);
      const list = p.full.filter(i => (!lacking || !mine.has(key(i))) && (!wanted.length || app.search(i, wanted))).sort((a, b) => (b.price || 0) * b.quantity - (a.price || 0) * a.quantity);
      $('friend-note').textContent = !p.full.length ? `${p.name} hat noch keine Karten eingetragen.` : list.length ? cards(sum(list, i => i.quantity)) : 'Keine Karte passt dazu.';
      $('friend-list').replaceChildren(...grid(list.map(i => app.pocket(i, i.quantity > 1 ? i.quantity : 0, sub(i), i.price, () => app.openCard(i)))));
      return;
    }
    const { give, get } = match(p);
    const section = (name, list, own) => !list.length ? [] : [el('section', 'stack', el('h3', '', name),
      el('p', 'quiet', `${cards(sum(list, o => o.n))}, ${money(sum(list, o => (o.i.price || 0) * o.n))}`),
      ...grid(list.map(o => {
        const b = app.pocket(o.i, o.n > 1 ? o.n : 0, sub(o.i), o.i.price, () => app.openCard(o.i, own ? o.i : null));
        b.append(el('span', o.rank < 2 ? 'target met' : 'target', `${o.i.condition}, ${RANK[o.rank]}`)); return b;
      })))];
    const all = [...section(`${p.name} sucht, du hast`, give.wanted, true), ...section(`Du suchst, ${p.name} hat`, get.wanted, false),
      ...section(`Auf deiner Tauschliste, fehlt ${p.name}`, give.extra, true), ...section(`Auf der Tauschliste von ${p.name}, fehlt dir`, get.extra, false)];
    $('friend-note').textContent = all.length ? '' : 'Noch passt nichts zusammen. Der Abgleich nutzt eure Wunschlisten und Tauschlisten: Je mehr dort steht, desto mehr findet er.';
    $('friend-list').replaceChildren(button('Tausch zusammenstellen', 'primary', () => app.openDeal(p.friend_id)), ...all);
  }

  // --- Fenster „Freunde“ ---
  const drawList = () => { if ($('friends').open) drawFriends(); };
  function openFriends(adding = false) {
    $('account-dialog').close(); $('friends-error').textContent = ''; $('friend-email').value = ''; $('friends').querySelector('details').open = adding || !people.length;
    drawFriends(true); $('friends').showModal(); $('friends').scrollTop = 0; if (adding) ($('friend-name').value ? $('friend-email') : $('friend-name')).focus(); load();
  }
  // Ein Tipp auf die Mitteilung öffnet die App mit #freunde oder #tausch.
  function openIfAsked() {
    const trade = location.hash === '#tausch'; if (!trade && location.hash !== '#freunde' || !ready) return;
    history.replaceState(null, '', location.pathname + location.search);
    document.querySelectorAll('dialog[open]').forEach(d => d.close()); app.showTab(); trade ? app.trades.openNews() : openFriends();
  }
  addEventListener('hashchange', () => { if (['#freunde', '#tausch'].includes(location.hash) && app.userId()) load(); });
  $('profile-friends').onclick = app.showTab;
  $('friends-open').onclick = () => openFriends();
  $('friend-ask').onclick = () => people.some(p => p.state === 'incoming') ? openFriends() : app.showTab();

  function drawFriends(first = false) {
    if (first || !$('friend-name').value) $('friend-name').value = app.profile.name;
    $('friends-list').replaceChildren(...['incoming', 'friend', 'outgoing'].flatMap(s => people.filter(p => p.state === s)).map(p => {
      const box = el('section', 'friend-box'), id = p.friend_id;
      if (p.state === 'incoming') box.append(el('p', '', el('b', '', p.name), ` (${p.email}) möchte mit dir befreundet sein.`),
        button('Annehmen und Sammlung freigeben', 'primary', () => accept(id, true)), button('Nur annehmen', '', () => accept(id, false)),
        button('Ablehnen', 'danger', () => act(() => app.db.rpc('friend_remove', { p_friend: id }), 'Anfrage abgelehnt')));
      else if (p.state === 'outgoing') box.append(el('p', '', `Deine Anfrage an ${p.email} wartet auf Antwort.`),
        button('Anfrage zurückziehen', 'danger', () => act(() => app.db.rpc('friend_remove', { p_friend: id }), 'Anfrage zurückgezogen')));
      else {
        const c = el('input'); c.type = 'checkbox'; c.setAttribute('role', 'switch'); c.checked = p.i_share;
        c.onchange = () => act(() => app.db.rpc('friend_share', { p_friend: id, p_share: c.checked }), c.checked ? `${p.name} sieht jetzt deine Sammlung` : `${p.name} sieht deine Sammlung nicht mehr`);
        const gone = button('Freundschaft beenden', 'danger', () => {
          if (!gone.dataset.armed) { gone.dataset.armed = '1'; gone.textContent = 'Wirklich beenden? Danach seht ihr eure Karten nicht mehr.'; return; }
          act(() => app.db.rpc('friend_remove', { p_friend: id }), 'Freundschaft beendet');
        });
        box.append(el('div', 'person', portrait(p), el('div', '', el('h2', '', p.name), el('p', 'quiet', p.items ? `Teilt ${cards(sum(p.items, i => i.quantity))} mit dir` : 'Teilt die eigene Sammlung noch nicht mit dir'))),
          ...(p.items ? [button('Karten und Tausch ansehen', 'primary', () => openFriend(p, 'trade'))] : []),
          el('label', 'onoff', c, el('span', '', `Meine Sammlung für ${p.name} freigeben`)), gone);
      }
      return box;
    })); drawMe(); $('friends-alarm').replaceChildren(...app.alarmHint());
  }
  function drawMe() {
    const b = button('', 'person', () => { $('friends').close(); app.profile.open(); });
    b.append(portrait(app.profile.self()), el('b', '', app.profile.name || 'Noch ohne Namen'), el('span', 'link', 'Ändern')); $('friends-me').replaceChildren(b);
  }
  async function act(run, done) {
    const controls = $('friends').querySelectorAll('.friend-box button, .friend-box input, #friend-form button');
    controls.forEach(b => { b.disabled = true; }); $('friends-error').textContent = ''; let ok = false;
    try {
      const result = check(await run()), text = typeof done === 'function' ? done(result) : result === false ? null : done;
      if (text) { app.toast(text); ok = true; } else if (result === false) $('friends-error').textContent = 'Das hat sich inzwischen geändert. Die Liste ist jetzt aktuell.';
    } catch (e) { $('friends-error').textContent = app.message(e); }
    controls.forEach(b => { b.disabled = false; });
    drawFriends(); await load(); return ok;
  }
  // Ohne Namen wüsste die andere Seite nicht, wer da fragt.
  async function saveName() {
    const name = $('friend-name').value.trim();
    if (!name) { $('friends-error').textContent = 'Trage zuerst deinen Namen ein, damit dein Freund dich erkennt.'; $('friends').querySelector('details').open = true; $('friend-name').focus(); return false; }
    if (name === app.profile.name) return true;
    try { await app.profile.save({ name }); return true; }
    catch (e) { $('friends-error').textContent = app.message(e); return false; }
  }
  $('friend-name').onchange = async () => { if ($('friend-name').value.trim() && $('friend-name').value.trim() !== app.profile.name && await saveName()) app.toast('Name gespeichert'); };
  async function accept(id, share) { if (await saveName() && await act(() => app.db.rpc('friend_accept', { p_friend: id, p_share: share }), 'Ihr seid jetzt befreundet')) $('friends').querySelector('details').open = false; }
  // Die Eingabetaste schickt nichts ab: Ob die Sammlung freigegeben wird, entscheidet nur der angetippte Knopf.
  $('friend-form').onsubmit = e => { e.preventDefault(); document.activeElement?.blur(); };
  $('friend-ask-share').onclick = () => request(true); $('friend-ask-only').onclick = () => request(false);
  async function request(share) {
    if (!$('friend-form').reportValidity() || !await saveName()) return;
    const ok = await act(() => app.db.rpc('friend_request', { p_email: $('friend-email').value, p_share: share }), state => {
      const wrong = { unknown: 'Zu dieser E-Mail-Adresse gibt es kein Konto.', self: 'Das ist deine eigene Adresse.', already: 'Ihr seid schon befreundet.' }[state];
      if (wrong) { $('friends-error').textContent = wrong; return null; }
      return state === 'friend' ? 'Ihr seid jetzt befreundet' : 'Anfrage gesendet';
    });
    if (ok) { $('friend-email').value = ''; $('friends').querySelector('details').open = false; }
  }

  // Wird mit jeder Zeichnung der Sammlung aufgerufen.
  function draw(scope) {
    const asking = people.filter(p => p.state === 'incoming'), trades = app.trades.news(), n = asking.length + trades.length;
    // Zähler am Punkt „Tauschen“
    $('tab-asks').hidden = !n; $('tab-asks').textContent = n || ''; $('tab-asks').setAttribute('aria-label', `${n} ${n === 1 ? 'Neuigkeit' : 'Neuigkeiten'} von Freunden`);
    // Zeile „Freunde“ im Profil, sie führt zur selben Ansicht
    $('friends-state').classList.toggle('asking', !!n); $('friends-state').textContent = trades.length ? `${n} neu` : n ? `${n} ${n === 1 ? 'Anfrage' : 'Anfragen'}` : friends().map(p => p.name).join(', ');
    $('friend-ask').hidden = !n || scope === 'friends';
    $('friend-ask').textContent = !asking.length ? trades.length === 1 ? app.trades.headline(trades[0]) : `${trades.length} Neuigkeiten zu euren Tauschen` : asking.length === 1 ? `${asking[0].name} möchte mit dir befreundet sein` : `${asking.length} Freundschaftsanfragen`;
    drawTab(scope === 'friends'); drawFriend();
  }
  return { load, reset, draw, drawList, person: id => people.find(p => p.friend_id === id), mark, describe, sharing, spare, cards: full, has: (p, c) => p.have.has(key(c)) };
}
