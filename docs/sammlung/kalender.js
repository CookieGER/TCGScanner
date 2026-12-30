import { CHECKED, RELEASES } from './termine.js?v=1';

// Kalender für neue Sets: angekündigte aus termine.js, erschienene aus dem Katalog.
const GAMES = { pokemon: 'Pokémon' };  // Weitere Spiele hier ergänzen. Ab zwei Spielen steht der Name an jeder Zeile.
const RECENT_DAYS = 240;

export function initCalendar({ el, sets, language, setName, owned, openSet }) {
  const $ = id => document.getElementById(id);
  const at = d => new Date(d + 'T12:00'), noon = () => new Date(new Date().setHours(12, 0, 0, 0));
  const daysTo = d => Math.round((at(d) - noon()) / 864e5);
  const long = d => at(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  const until = n => n === 0 ? 'heute' : n === 1 ? 'morgen' : n < 0 ? '' : `in ${n} Tagen`;

  function entries() {
    const lang = language(), known = new Set(), list = [];
    for (const s of sets()) {
      const text = s.set_texts.find(t => t.lang === lang); if (!text || !s.release_date) continue;
      const set = { ...s, ...text, lang };
      known.add(s.id).add(text.name);
      list.push({ game: s.game_id || 'pokemon', name: setName({ ...set, set_name: text.name }), series: text.series_name, date: s.release_date, confirmed: true, set });
    }
    // Steht ein angekündigtes Set schon im Katalog, gilt der Katalog.
    for (const r of RELEASES) if (r.names[lang] && !known.has(r.names[lang]) && !r.ids.some(i => known.has(i))) list.push({ ...r, name: r.names[lang] });
    return list.map(r => ({ ...r, days: daysTo(r.date) }));
  }
  const coming = list => list.filter(r => r.days >= 0).sort((a, b) => a.date.localeCompare(b.date));

  // Der Einstieg über der Set-Liste zeigt gleich den nächsten Termin.
  function tile() {
    const next = coming(entries())[0];
    const b = el('button', 'next-set', el('span', 'quiet', next ? 'Nächstes Set' : 'Neue Sets'), el('b', '', next ? next.name : 'Kalender öffnen'),
      ...(next ? [el('span', '', `${next.confirmed ? '' : 'Unbestätigt: '}${long(next.date)}${next.days ? ', ' : ' ('}${until(next.days)}${next.days ? '' : ')'}`)] : []));
    b.type = 'button'; b.setAttribute('aria-haspopup', 'dialog'); b.onclick = open; return b;
  }

  function row(r, games) {
    const date = el('time', 'day', el('b', '', String(at(r.date).getDate())), el('span', '', at(r.date).toLocaleDateString('de-DE', { month: 'short' }).replace('.', '')));
    date.dateTime = r.date; date.setAttribute('aria-label', long(r.date));
    const total = r.set && (r.set.total_count || r.set.official_count), have = r.set ? owned(r.set.id) : 0;
    const about = [games > 1 && GAMES[r.game], r.series].filter(Boolean).join(', ');
    const side = r.days >= 0 ? until(r.days) : total ? `${have ? `${have} von ` : ''}${total}` : '';
    const line = el(r.set ? 'button' : 'div', 'release', date, el('span', 'name', r.name), el('span', 'side', side), el('span', 'sub', [about, r.days >= 0 && r.note].filter(Boolean).join('. ')));
    if (r.set) { line.type = 'button'; line.onclick = () => { $('calendar').close(); openSet(r.set); }; }
    return line;
  }
  function draw() {
    const all = entries(), games = new Set(all.map(r => r.game)).size, next = coming(all);
    const past = all.filter(r => r.days < 0 && r.days >= -RECENT_DAYS && r.confirmed).sort((a, b) => b.date.localeCompare(a.date));
    const section = (title, list, hint) => list.length ? [el('section', '', el('h3', '', title), ...(hint ? [el('p', 'quiet', hint)] : []), ...list.map(r => row(r, games)))] : [];
    const official = next.filter(r => r.confirmed), rumoured = next.filter(r => !r.confirmed);
    $('calendar-list').replaceChildren(
      ...(official.length ? section('Angekündigt', official) : [el('p', 'quiet', 'Für diese Sprache ist gerade kein neues Set offiziell angekündigt.')]),
      ...section('Noch nicht bestätigt', rumoured, 'Aus Berichten der Szene. Name und Termin können sich ändern.'),
      ...section('Zuletzt erschienen', past));
    $('calendar-note').textContent = `Ankündigungen zuletzt geprüft am ${long(CHECKED)}.`;
  }
  function open() { draw(); $('calendar').showModal(); $('calendar').scrollTop = 0; }
  return { tile, draw };
}
