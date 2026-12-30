// Punktezähler zum Spielen. Das iPhone liegt zwischen den Spielern, die obere Hälfte steht deshalb auf dem Kopf.
// Der Stand liegt nur auf dem Gerät und braucht keine Datenbank.
import { GAMES as NAMES } from './spiele.js?v=6';

// start: Anfangswerte zur Wahl, der erste ist vorgegeben. steps: Schrittweiten zur Wahl.
// won/lost: Text, sobald der Stand den Sieg oder die Niederlage bedeutet. Weiterzählen geht trotzdem, Karten ändern die Regeln.
const RULES = {
  pokemon: { points: ['Preiskarte', 'Preiskarten'], start: [6, 3], startName: 'Preiskarten', players: [2], min: 0, capped: true, pips: true, won: v => v === 0 && 'Alle Preiskarten genommen' },
  lorcana: { points: ['Legende', 'Legenden'], start: [0], players: [2, 3, 4], min: 0, won: v => v >= 20 && '20 Legenden erreicht' },
  magic: { points: ['Lebenspunkt', 'Lebenspunkte'], start: [20, 40], startName: 'Lebenspunkte', startLabels: { 40: '40 (Commander)' }, players: [2, 3, 4], poison: true, commander: 40, lost: v => v <= 0 && 'Keine Lebenspunkte mehr' },
  yugioh: { points: ['Lebenspunkt', 'Lebenspunkte'], start: [8000], players: [2], min: 0, steps: [50, 100, 500, 1000], halve: true, lost: v => v === 0 && 'Keine Lebenspunkte mehr' },
};
const KEY = 'punktestand', PAUSE = 12 * 3600e3, UNDO = 100;
const $ = id => document.getElementById(id);
const number = n => n.toLocaleString('de-DE', { useGrouping: n >= 10000 || n <= -10000 }).replace('-', '−');
const signed = n => (n > 0 ? '+' : '') + number(n);

// app: el, game() liefert das zuletzt gewählte Spiel, playable() die Spiele mit Karten im Katalog
export function initCounter({ el, game, playable }) {
  // match: { game, start, turned, players: [{ points, poison, from: [Schaden je Commander] }], time }
  let match = null, past = [], shown = [], step = 100, burst = null, burstTimer, note = '', noteTimer, panels = [];

  const fresh = (game, count, start) => ({ game, start, players: Array.from({ length: count }, () => ({ points: start, poison: 0, from: Array(count).fill(0) })) });
  const usable = m => RULES[m?.game]?.players.includes(m.players?.length) && m.players.every(p => Number.isFinite(p.points) && Number.isFinite(p.poison) && p.from?.length === m.players.length);
  let turned = true;
  function keep() { try { localStorage.setItem(KEY, JSON.stringify({ match, turned, time: Date.now() })); } catch { /* privater Modus */ } }
  function restore() {
    try { const old = JSON.parse(localStorage.getItem(KEY)); if (!old || !usable(old.match)) return; turned = old.turned !== false;
      // Nach langer Pause beginnt ein neues Spiel mit denselben Einstellungen.
      match = Date.now() - old.time < PAUSE ? old.match : fresh(old.match.game, old.match.players.length, old.match.start);
    } catch { /* unlesbar oder privater Modus */ }
  }

  // --- Zählen ---
  // Wer mehrmals schnell tippt, macht eine einzige Änderung. Sie steht als Summe da und geht auf einmal zurück.
  function endBurst() { clearTimeout(burstTimer); burst = null; }
  function remember() { past.push(structuredClone(match)); if (past.length > UNDO) past.shift(); }
  const read = (p, what) => what === 'points' ? p.points : what === 'poison' ? p.poison : p.from[what];
  function change(n, by) {
    const r = RULES[match.game], p = match.players[n], what = shown[n], before = read(p, what);
    const least = what === 'points' ? r.min ?? -Infinity : 0, most = what === 'points' && r.capped ? match.start : 99999;
    const after = Math.max(least, Math.min(most, before + by)); if (after === before) return;
    if (burst?.n !== n || burst.what !== what) { endBurst(); remember(); burst = { n, what, sum: 0 }; }
    if (what === 'points') p.points = after; else if (what === 'poison') p.poison = after;
    else { p.from[what] = after; p.points -= after - before; }   // Commander-Schaden kostet auch Lebenspunkte
    burst.sum += after - before; note = '';
    clearTimeout(burstTimer); burstTimer = setTimeout(() => { endBurst(); draw(); }, 2000);
    keep(); draw();
  }
  function undo() { if (!past.length) return; endBurst(); const same = past.at(-1).game === match.game && past.at(-1).players.length === match.players.length; match = past.pop(); note = ''; keep(); same ? draw() : build(); }
  function begin(next) { endBurst(); if (match) remember(); match = next; note = ''; keep(); build(); }

  // Münze und Würfel stehen bei jedem Spieler, damit alle das Ergebnis lesen können.
  function chance(sides) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0] % sides; endBurst();
    note = sides === 2 ? `Münze: ${n ? 'Zahl' : 'Kopf'}` : `Würfel: ${n + 1}`; draw();
    for (const p of panels) p.note.animate?.([{ opacity: 0 }, { opacity: 1 }], 250);   // Auch gleiche Ergebnisse sind als neuer Wurf zu sehen.
    clearTimeout(noteTimer); noteTimer = setTimeout(() => { note = ''; if (match) draw(); }, 6000);
  }

  // --- Anzeige ---
  const button = (cls, label, onclick, ...kids) => { const b = el('button', cls, ...kids); b.type = 'button'; if (label) b.setAttribute('aria-label', label); if (onclick) b.onclick = onclick; return b; };
  // Gedrückt halten zählt weiter.
  function tapper(sign, n) {
    const b = button(sign < 0 ? 'less' : 'more', `Spieler ${n + 1}: ${sign < 0 ? 'weniger' : 'mehr'}`, null, el('span', '', sign < 0 ? '−' : '+')); let wait, again, held = false;
    const by = () => change(n, sign * (RULES[match.game].steps ? step : 1)), stop = () => { clearTimeout(wait); clearInterval(again); };
    b.onpointerdown = () => { stop(); held = false; wait = setTimeout(() => { held = true; by(); again = setInterval(by, 130); }, 450); };
    b.onpointerup = b.onpointerleave = b.onpointercancel = stop; b.oncontextmenu = e => e.preventDefault();
    b.onclick = () => { stop(); if (held) held = false; else by(); };
    return b;
  }
  function build() {
    const r = RULES[match.game], count = match.players.length; shown = match.players.map(() => 'points');
    $('match-board').className = `of-${count}${turned ? ' turned' : ''}`;
    panels = match.players.map((_, n) => {
      const value = el('span', 'value'), name = el('span', 'what'), note = el('span', 'note'), pips = r.pips ? el('span', 'pips') : null;
      const extras = el('span', r.commander === match.start ? 'extras many' : 'extras');
      const part = (what, label, text) => { const b = button('', '', () => { shown[n] = what; endBurst(); draw(); }, text, el('b')); b.what = what; b.label = label; return b; };
      if (r.poison) extras.append(part('points', 'Lebenspunkte', 'Leben '), part('poison', 'Giftmarken', 'Gift '));
      if (r.commander === match.start) match.players.forEach((_, from) => { if (from !== n) { const b = part(from, `Commander-Schaden von Spieler ${from + 1}`, el('i')); b.dataset.from = from; extras.append(b); } });
      if (r.steps) for (const s of r.steps) { const b = button('', `Schritte von ${s}`, () => { step = s; draw(); }, String(s)); b.step = s; extras.append(b); }
      if (r.halve) extras.append(button('', `Spieler ${n + 1}: Lebenspunkte halbieren`, () => { endBurst(); change(n, -Math.floor(match.players[n].points / 2)); endBurst(); draw(); }, '½'));
      const box = el('section', 'side', tapper(-1, n), tapper(1, n), el('div', 'middle', note, value, name, ...(pips ? [pips] : [])), ...(extras.childNodes.length ? [extras] : []));
      box.dataset.side = n; box.setAttribute('aria-label', `Spieler ${n + 1}`); note.setAttribute('role', 'status');
      return { box, value, name, note, pips, extras };
    });
    $('match-board').replaceChildren(...panels.map(p => p.box)); draw();
  }
  function draw() {
    const r = RULES[match.game];
    panels.forEach((s, n) => {
      const p = match.players[n], what = shown[n], v = read(p, what);
      s.value.textContent = number(v); s.value.dataset.length = Math.min(5, s.value.textContent.length);
      s.name.textContent = what === 'points' ? r.points[v === 1 ? 0 : 1] : what === 'poison' ? v === 1 ? 'Giftmarke' : 'Giftmarken' : 'Commander-Schaden';
      s.note.textContent = burst?.n === n && burst.sum ? signed(burst.sum) : note;
      const won = r.won?.(p.points), lost = r.lost?.(p.points) || r.poison && p.poison >= 10 && '10 Giftmarken' || r.commander === match.start && p.from.some(d => d >= 21) && '21 Commander-Schaden';
      if (won || lost) s.name.textContent = won || lost;
      s.box.classList.toggle('won', !!won); s.box.classList.toggle('lost', !!lost);
      s.pips?.replaceChildren(...Array.from({ length: match.start }, (_, i) => el('i', i < v ? '' : 'gone')));
      for (const b of s.extras.children) {
        if (b.what !== undefined) { const x = read(p, b.what); b.setAttribute('aria-pressed', String(b.what === what)); b.lastElementChild.textContent = number(x); b.setAttribute('aria-label', `Spieler ${n + 1}, ${b.label}: ${x}`); }
        if (b.step) b.setAttribute('aria-pressed', String(b.step === step));
      }
    });
    $('match-undo').disabled = !past.length;
  }

  // --- Bildschirm anlassen, solange der Zähler offen ist ---
  let awake = null;
  async function stayAwake() {
    if (!$('match').open || document.hidden || awake && !awake.released) return;
    try { const lock = await navigator.wakeLock.request('screen'); if ($('match').open) awake = lock; else lock.release(); } catch { /* ältere Geräte oder Stromsparmodus */ }
  }
  document.addEventListener('visibilitychange', stayAwake);
  $('match').addEventListener('close', () => { endBurst(); awake?.release().catch(() => {}); awake = null; });

  // --- Neues Spiel ---
  let chosen;   // { game, count, start }
  const group = (id, options, value, pick) => $(id).replaceChildren(...options.map(([v, name]) => { const b = button('', '', () => { pick(v); drawSetup(); }, name); b.setAttribute('aria-pressed', String(v === value)); return b; }));
  function drawSetup() {
    const r = RULES[chosen.game], some = playable().filter(g => RULES[g]), games = some.length ? some : Object.keys(RULES);
    if (!r.players.includes(chosen.count)) chosen.count = r.players[0]; if (!r.start.includes(chosen.start)) chosen.start = r.start[0];
    group('match-game', games.map(g => [g, NAMES[g].name]), chosen.game, g => { chosen.game = g; });
    group('match-count', r.players.map(n => [n, String(n)]), chosen.count, n => { chosen.count = n; }); $('match-count-row').hidden = r.players.length < 2;
    group('match-start', r.start.map(n => [n, r.startLabels?.[n] || String(n)]), chosen.start, n => { chosen.start = n; }); $('match-start-row').hidden = r.start.length < 2; $('match-start-name').textContent = r.startName || '';
    $('match-turned').setAttribute('aria-checked', String(turned));
  }
  function setup() { chosen = { game: match.game, count: match.players.length, start: match.start }; drawSetup(); $('match-setup').showModal(); }
  $('match-turned').onclick = () => { turned = !turned; $('match-board').classList.toggle('turned', turned); keep(); drawSetup(); };
  $('match-begin').onclick = () => { begin(fresh(chosen.game, chosen.count, chosen.start)); $('match-setup').close(); };

  $('match-new').onclick = setup; $('match-undo').onclick = undo;
  $('match-coin').onclick = () => chance(2); $('match-die').onclick = () => chance(6);
  $('match-open').onclick = () => {
    if (!match) restore();
    if (!match) { const g = RULES[game()] ? game() : 'pokemon'; match = fresh(g, 2, RULES[g].start[0]); }
    note = ''; build(); $('match').showModal(); stayAwake();
  };
}
