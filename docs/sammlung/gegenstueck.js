// Dieselbe Karte in einer anderen Sprache finden. Deutsch und Englisch teilen sich eine Karte, japanische Karten sind
// eigene mit anderen Nummern. Ein eindeutiges Gegenstück gibt es dort nicht, deshalb wählt man es aus Vorschlägen.
import { gameId, LANGS, queryOf } from './spiele.js?v=6';
const $ = id => document.getElementById(id), LIMIT = 60;
const IN = { de: 'auf Deutsch', en: 'auf Englisch', ja: 'auf Japanisch' };
// „Glurak-ex“ und „Glurak ex“ sind derselbe Name.
const plainName = n => n.replace(/-(?=(?:ex|gx|v|vmax|vstar)$)/i, ' ').toLowerCase();

// app: db, el, check, message, pocket, numberOf, setName, sets(), owned(id, sprache)
export function initCounterpart(app) {
  const { el, check } = app;
  let ask = null, run = 0, timer, hints = null;
  const find = async q => check(await app.db.rpc('search_cards', {
    p_query: queryOf(q, ask.game), p_lang: ask.lang, ...(ask.game === 'pokemon' ? {} : { p_game: ask.game }), p_limit: 200, p_offset: 0 }));

  // Gleicher Name, gleicher Illustrator, gleiche KP, bei Gleichstand das Set, das zeitlich am nächsten liegt.
  async function suggest() {
    const { card, names } = ask, found = new Map();
    for (const list of await Promise.all(names.map(n => find(plainName(n))))) for (const c of list) if (c.card_id !== card.card_id) found.set(c.card_id, c);
    const ids = [card.card_id, ...found.keys()], parts = [];
    for (let n = 0; n < ids.length; n += 150) parts.push(ids.slice(n, n + 150));
    const facts = new Map((await Promise.all(parts.map(p => app.db.from('cards').select('id,illustrator,hp').in('id', p)))).flatMap(check).map(f => [f.id, f]));
    const day = new Map(app.sets().map(s => [s.id, Date.parse(s.release_date)])), own = facts.get(card.card_id) || {}, known = new Set(names.map(plainName));
    const rank = c => {
      const f = facts.get(c.card_id) || {};
      return 2 * [c.name, ...(c.other_names || [])].some(n => known.has(plainName(n))) + 2 * (!!own.illustrator && f.illustrator === own.illustrator) + (!!own.hp && f.hp === own.hp);
    };
    const gap = c => { const d = Math.abs(day.get(c.set_id) - day.get(card.set_id)); return Number.isNaN(d) ? Infinity : d; };
    return [...found.values()].map(c => [c, rank(c), gap(c)]).sort((a, b) => b[1] - a[1] || (a[2] === b[2] ? 0 : a[2] - b[2])).map(([c]) => c);
  }

  async function draw() {
    const mine = ++run, q = $('twin-query').value.trim(), note = $('twin-note'); $('twin-list').replaceChildren(); note.textContent = 'Karten werden gesucht …';
    try {
      const list = q ? await find(q) : await (hints ||= suggest()); if (mine !== run) return;
      const same = ask.card.card_id.startsWith('ja:') === (ask.lang === 'ja');
      note.textContent = !list.length ? q ? 'Nichts gefunden. Versuche nur den Namen oder nur die Nummer.' : `Keinen Vorschlag ${IN[ask.lang]} gefunden. Suche nach Name oder Nummer.`
        : q ? '' : same ? `Genau diese Karte gibt es im Katalog nicht ${IN[ask.lang]}. Das sind ähnliche, die ähnlichsten zuerst.` : 'Tippe auf deine Karte, die ähnlichsten stehen vorn. Vergleiche Bild und Nummer.';
      $('twin-list').replaceChildren(...list.slice(0, LIMIT).map(c => app.pocket(c, app.owned(c.card_id, c.lang), `${app.numberOf(c)} ${app.setName(c)}`, c.price, () => { const { pick } = ask; $('twin').close(); pick(c); })));
    } catch (e) { if (mine === run) { if (!q) hints = null; note.textContent = app.message(e); } }
  }
  $('twin-query').oninput = () => { clearTimeout(timer); timer = setTimeout(draw, 250); };
  $('twin-query').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('twin-query').blur(); } };
  $('twin').addEventListener('close', () => { clearTimeout(timer); run++; $('twin-list').replaceChildren(); });

  // names: alle bekannten Namen der Karte. Japanische Schrift hilft bei der Suche in den anderen Sprachen nicht.
  return function choose(card, names, lang, pick) {
    ask = { card, lang, pick, game: gameId(card.card_id), names: [...new Set(names.filter(n => n && /[a-z]/i.test(n)))] }; hints = null;
    $('twin-title').textContent = `Karte ${IN[lang]} wählen`; $('twin-query').value = ''; $('twin-query').setAttribute('aria-label', `Karte suchen, ${LANGS[lang]}`);
    $('twin').showModal(); $('twin').scrollTop = 0; draw();
  };
}
