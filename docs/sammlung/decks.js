// Decks: zusammenstellen, Regeln prüfen und sehen, was in der Sammlung fehlt.
import { gameId, GAMES as CATALOG, LANGS, queryOf } from './spiele.js?v=6';
import { compare, gameOf, GAMES, parseList, sizeNow, sizeOf, writeList } from './deckregeln.js?v=4';

const $ = id => document.getElementById(id);
const sum = (list, f) => list.reduce((n, i) => n + f(i), 0);
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
// So heißen die Promo-Reihen in Pokémon TCG Live.
const PROMOS = { 'PR-ME': 'mep', 'PR-SV': 'svp', 'PR-SW': 'swshp', 'PR-SM': 'smp', 'PR-XY': 'xyp', 'PR-BLW': 'bwp' }, PROMO_IDS = new Set(Object.values(PROMOS));
const NOT_READY = ['PGRST205', 'PGRST202', '42P01'];

// app: db, items(), sets(), wishes(), userReady(), language(), el, check, message, money, cards(zahl), toast, pocket, face, title, setName, numberOf, foreign, words, search(karte, wörter), openCard, refresh, changed
export function initDecks(app) {
  const { el, check, money, cards } = app;
  // Deck: id, game_id, name, format, created_at, cards. ready: Die Datenbank kennt Decks.
  let decks = [], ready = false, openId = null, onlyMissing = false, notes = '';
  const current = () => decks.find(d => d.id === openId);
  const total = sizeNow, keyOf = c => `${c.zone || 'main'} ${c.card_id} ${c.lang}`;

  let ownedFor = null, owned;
  function ownedOf(id) {
    if (ownedFor !== app.items()) { ownedFor = app.items(); owned = new Map(); for (const i of ownedFor) owned.set(i.card_id, (owned.get(i.card_id) || 0) + i.quantity); }
    return owned.get(id) || 0;
  }
  // Basis-Energien stehen getrennt, die meisten sammeln sie nicht.
  function lacking(d) {
    const rows = compare(d.cards, ownedOf), missing = rows.filter(c => c.missing), special = missing.filter(c => !gameOf(d).unlimited(c));
    return { rows, special, count: sum(special, c => c.missing), energy: sum(missing, c => c.missing) - sum(special, c => c.missing),
      cost: sum(special, c => (c.best_price || 0) * c.missing), unpriced: special.some(c => c.best_price == null) };
  }

  async function pages(query) {
    const all = [];
    for (let from = 0; ; from += 1000) { const part = check(await query().range(from, from + 999)); all.push(...part); if (part.length < 1000) return all; }
  }
  let run = 0, edits = 0;
  async function load() {
    const mine = ++run, before = edits;
    try {
      const [list, rows] = await Promise.all([
        pages(() => app.db.from('decks').select('id,game_id,name,format,created_at').order('id')),
        pages(() => app.db.from('deck_view').select('*').order('deck_id').order('card_id').order('lang').order('zone'))]);
      if (mine !== run || edits !== before || saving) return;   // Inzwischen geändert, der Stand hier ist neuer.
      const of = new Map(list.map(d => [d.id, { ...d, cards: [] }]));
      for (const { deck_id, ...c } of rows) of.get(deck_id)?.cards.push(c);
      const next = [...of.values()].sort((a, b) => collator.compare(a.name, b.name)), changed = !ready || JSON.stringify(next) !== JSON.stringify(decks);
      ready = true; decks = next; if (changed) app.changed();
    } catch (e) { if (mine === run && NOT_READY.includes(e?.code)) { ready = false; app.changed(); } }   // Ohne Netz bleibt der letzte Stand.
  }
  function reset() { run++; edits++; decks = []; ready = false; openId = null; pending.clear(); undo = null; $('decks').replaceChildren(); }

  // --- Übersicht ---
  function draw() {
    if (!$('decks').hidden) drawList();
    if ($('deck').open) drawDeck(); if ($('deck-pick').open) markPicked();
  }
  function drawList() {
    if (!ready) { $('decks-count').textContent = ''; $('decks').replaceChildren(el('p', 'quiet', 'Decks gibt es, sobald die Datenbank aktualisiert ist und du verbunden bist.')); return; }
    const add = el('button', 'folder add', '+ Neues Deck'); add.type = 'button'; add.onclick = () => edit(null);
    const view = app.view(), list = decks.filter(d => !view || d.game_id === view);
    $('decks-count').textContent = list.length ? `${list.length} ${list.length === 1 ? 'Deck' : 'Decks'}` : '';
    $('decks').replaceChildren(...list.map(d => {
      const n = total(d), l = lacking(d), { size } = sizeOf(d);
      const fan = el('span', 'fan', ...d.cards.filter(c => c.kind !== 'energy').toSorted((a, b) => (b.best_price || 0) - (a.best_price || 0)).slice(0, 3).map(c => app.face(c)));
      const b = el('button', 'folder', fan, el('span', 'name', d.name), ...(!view && app.myGames().length > 1 ? [el('span', 'sub', GAMES[d.game_id]?.name || d.game_id)] : []), el('span', 'sub', `${n} von ${size} Karten`),
        el('span', l.count || !n ? 'sub' : 'sub good', !n ? 'Noch leer' : l.count ? `${l.count} ${l.count === 1 ? 'fehlt' : 'fehlen'}, ${money(l.cost)}` : l.energy ? `Nur ${gameOf(d).basics?.[1] || 'Energien'} fehlen` : 'Alles vorhanden'));
      b.type = 'button'; b.onclick = () => open(d.id); return b;
    }), add);
  }

  // --- Ein Deck ---
  function open(id, text = '') { openId = id; onlyMissing = false; notes = text; $('deck-error').textContent = ''; drawDeck(); if (!$('deck').open) $('deck').showModal(); $('deck').scrollTop = 0; }

  function drawDeck() {
    const d = current(); if (!d) { $('deck').close(); return; }
    const game = gameOf(d), { size, open } = sizeOf(d), n = total(d), l = lacking(d), problems = game.problems(d.cards, d.format, app.title);
    $('deck-title').textContent = d.name;
    $('deck-count').textContent = `${n} von ${size} Karten, ${game.formats[d.format] || d.format}${d.cards.length && n < sum(d.cards, c => c.quantity) ? `, dazu ${sum(d.cards, c => c.quantity) - n} im Extra und Side Deck` : ''}`;
    const lines = [...problems.map(p => el('li', 'bad', p.text)), ...(n > size && !open ? [el('li', 'bad', `${cards(n - size)} zu viel`)] : n && n < size ? [el('li', '', `Noch ${cards(size - n)} bis zum vollständigen Deck`)] : [])];
    if ((n === size || open && n > size) && !problems.length && d.cards.every(c => c.kind)) lines.push(el('li', 'good', 'Das Deck erfüllt die Regeln.'));
    $('deck-rules').replaceChildren(...lines);
    $('deck-missing').hidden = !d.cards.length;
    $('deck-missing-count').textContent = l.count ? `Dir fehlen ${cards(l.count)}` : l.energy ? `Dir fehlen nur ${gameOf(d).basics?.[1] || 'Basis-Energien'}` : 'Du hast alle Karten';
    $('deck-missing-cost').textContent = [l.count && `Zusammen ab etwa ${money(l.cost)}${l.unpriced ? ', nicht jede hat einen Preis' : ''}, jeweils im günstigsten Druck.`,
      l.energy && (l.count ? `Dazu ${l.energy} ${(gameOf(d).basics || ['Basis-Energie', 'Basis-Energien'])[l.energy === 1 ? 0 : 1]}.` : `Es sind ${l.energy}.`)].filter(Boolean).join(' ');
    const wishable = l.special.filter(c => !wished(c)); $('deck-wish').hidden = !l.count; $('deck-wish').disabled = !wishable.length;
    $('deck-wish').textContent = wishable.length ? 'Fehlende auf die Wunschliste' : 'Fehlende stehen auf der Wunschliste';
    $('deck-show').hidden = !(l.count + l.energy); if ($('deck-show').hidden) onlyMissing = false;
    for (const b of $('deck-show').children) b.setAttribute('aria-pressed', String((b.dataset.show === 'missing') === onlyMissing));
    $('deck-notes').textContent = notes; $('deck-share').hidden = !d.cards.length;
    const known = new Set(Object.keys(game.sections)), shown = l.rows.filter(c => !onlyMissing || c.missing);
    $('deck-list').replaceChildren(...Object.entries({ ...game.sections, '': 'Weitere', ...(game.side && { side: game.side }) }).flatMap(([kind, title]) => {
      const mine = c => kind === 'side' || c.zone === 'side' ? kind === c.zone : kind ? c.kind === kind : !known.has(c.kind), list = shown.filter(mine).sort((a, b) => (kind === 'pokemon' ? (a.dex_ids?.[0] ?? 1e9) - (b.dex_ids?.[0] ?? 1e9) : 0) || collator.compare(app.title(a), app.title(b)) || collator.compare(a.card_id, b.card_id));
      return list.length ? [el('section', '', el('h3', '', `${title} (${sum(d.cards.filter(mine), c => c.quantity)})`), ...list.map(c => line(d, c, problems)))] : [];
    }));
  }
  const wished = c => app.wishes().some(w => (c.prints || [c.card_id]).includes(w.card_id));

  function line(d, c, problems) {
    const label = app.title(c), elsewhere = decks.filter(o => o !== d && !gameOf(d).unlimited(c) && o.cards.some(x => x.play_key && x.play_key === c.play_key)).map(o => `„${o.name}“`);
    const look = el('button', 'deck-look', app.face(c)); look.type = 'button'; look.setAttribute('aria-label', `${label} ansehen`); look.onclick = () => app.openCard({ ...c, price: undefined });
    const less = el('button', '', '−'), more = el('button', '', '+'); less.type = more.type = 'button';
    less.setAttribute('aria-label', c.quantity > 1 ? `${label}: eine weniger` : `${label} aus dem Deck nehmen`); more.setAttribute('aria-label', `${label}: eine mehr`);
    less.dataset.step = `${keyOf(c)} -`; more.dataset.step = `${keyOf(c)} +`;
    less.onclick = () => change(d, c, -1); more.onclick = () => change(d, c, 1);
    const state = c.missing ? el('span', 'deck-state lacks', c.have ? `${c.have} von ${c.quantity} da` : c.quantity > 1 ? `Fehlt ${c.quantity}×` : 'Fehlt', ...(c.best_price != null && !gameOf(d).unlimited(c) ? [`, ab ${money(c.best_price)}`] : [])) : el('span', 'deck-state good', 'Vorhanden');
    const swap = gameOf(d).side ? el('button', 'plain deck-swap', c.zone === 'side' ? 'Zurück ins Deck' : `Eine ins ${gameOf(d).side}`) : null;
    if (swap) { swap.type = 'button'; swap.onclick = () => { const zone = c.zone === 'side' ? 'main' : 'side', by = zone === 'main' ? c.quantity : 1, there = d.cards.find(x => keyOf(x) === keyOf({ ...c, zone })); change(d, c, -by); change(d, there || { ...c, zone }, by); }; }
    return el('div', problems.some(p => p.hits(d.cards.find(x => keyOf(x) === keyOf(c)))) ? 'deck-line wrong' : 'deck-line', look, el('span', 'name', label), el('span', 'sub', `${app.setName(c)} ${app.numberOf(c)}${app.foreign(c)}`),
      state, ...(elsewhere.length ? [el('span', 'sub', `Auch in ${elsewhere.join(', ')}`)] : []), el('span', 'deal-count', less, el('span', 'n', String(c.quantity)), more), ...(swap ? [swap] : []));
  }
  $('deck-show').onclick = e => { const b = e.target.closest('[data-show]'); if (b) { onlyMissing = b.dataset.show === 'missing'; drawDeck(); } };

  // --- Ändern: sofort sichtbar, gespeichert wird nacheinander und immer die ganze Anzahl ---
  const pending = new Map(); let saving = null, undo = null;
  function change(d, c, by) {
    undo ||= structuredClone(decks);
    const key = keyOf(c), row = d.cards.find(x => keyOf(x) === key), quantity = Math.min(250, (row?.quantity || 0) + by); edits++;
    if (quantity < 1) d.cards = d.cards.filter(x => x !== row); else if (row) row.quantity = quantity; else d.cards.push({ ...c, zone: c.zone || 'main', quantity });
    pending.set(`${d.id} ${key}`, { deck_id: d.id, zone: c.zone || 'main', card_id: c.card_id, lang: c.lang, quantity });
    const step = document.activeElement?.dataset?.step;
    app.changed(); if (step) document.querySelector(`#deck [data-step="${CSS.escape(step)}"]`)?.focus();
    saving ||= save().finally(() => { saving = null; });
  }
  async function save() {
    const table = () => app.db.from('deck_cards');
    try {
      while (pending.size) {
        const [key, row] = pending.entries().next().value; pending.delete(key);
        if (row.quantity > 0) check(await table().upsert(row, { onConflict: 'deck_id,zone,card_id,lang' }));
        else check(await table().delete().eq('deck_id', row.deck_id).eq('zone', row.zone).eq('card_id', row.card_id).eq('lang', row.lang));
      }
      undo = null; $('deck-error').textContent = $('deck-pick-error').textContent = '';
    } catch (e) {
      // Was gespeichert wurde, weiß nur die Datenbank. Bis sie antwortet, gilt der Stand vor den Änderungen.
      pending.clear(); if (undo) decks = undo; undo = null; edits++;
      $('deck-error').textContent = $('deck-pick-error').textContent = app.message(e); app.changed(); setTimeout(load);
    }
  }

  $('deck-wish').onclick = async () => {
    const d = current(), rows = new Map();
    for (const c of lacking(d).special) if (!wished(c)) {
      const key = c.play_key || c.card_id, n = (rows.get(key)?.n || 0) + c.missing;
      rows.set(key, { n, row: { card_id: c.card_id, lang: c.lang, note: `${n}× für Deck „${d.name}“` } });
    }
    $('deck-wish').disabled = true; $('deck-error').textContent = '';
    try { check(await app.db.from('wishlist_items').insert([...rows.values()].map(r => r.row))); app.toast(`${cards(rows.size)} auf die Wunschliste gesetzt`); await app.refresh(); }
    catch (e) { $('deck-error').textContent = app.message(e); }
    if (current()) drawDeck();
  };
  $('deck-share').onclick = async () => {
    const d = current(), text = writeList(d, d.cards);
    try {
      if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); app.toast('Deckliste kopiert'); }
    } catch (err) { if (err?.name !== 'AbortError') app.toast('Teilen hat nicht geklappt'); }
  };

  // --- Anlegen, umbenennen, löschen ---
  let editing = null;
  function edit(d) {
    editing = d; $('deck-edit-title').textContent = d ? 'Deck bearbeiten' : 'Neues Deck'; $('deck-name').value = d?.name || '';
    const some = d ? [d.game_id] : app.myGames().filter(g => GAMES[g]);
    $('deck-game').replaceChildren(...some.map(g => new Option(GAMES[g].name, g))); $('deck-game').value = d?.game_id || (some.includes(app.game()) ? app.game() : some[0]);
    $('deck-game-row').hidden = some.length < 2; formats(d?.format);
    $('deck-paste-box').hidden = !!d; $('deck-paste-box').open = false; $('deck-paste').value = '';
    $('deck-remove').hidden = !d; $('deck-remove').textContent = 'Deck löschen'; $('deck-remove').dataset.armed = '';
    $('deck-edit-error').textContent = ''; $('deck-save').disabled = false; $('deck-save').textContent = d ? 'Speichern' : 'Anlegen'; $('deck-edit').showModal(); $('deck-name').focus();
  }
  function formats(chosen) {
    const game = GAMES[$('deck-game').value] || GAMES.pokemon;
    $('deck-format').replaceChildren(...Object.entries(game.formats).map(([k, n]) => new Option(n, k))); $('deck-format').value = chosen || Object.keys(game.formats)[0];
    $('deck-paste-from').textContent = `Kopierte Liste, z. B. aus ${game.listFrom}`; $('deck-paste').placeholder = game.example;
  }
  $('deck-game').onchange = () => formats();
  $('deck-change').onclick = () => edit(current());
  $('deck-form').onsubmit = async e => {
    e.preventDefault(); const name = $('deck-name').value.trim(), format = $('deck-format').value, text = $('deck-paste').value.trim(), d = editing;
    if (!name) { $('deck-edit-error').textContent = 'Gib dem Deck einen Namen.'; return; }
    $('deck-save').disabled = true; $('deck-edit-error').textContent = '';
    try {
      // Erst zuordnen, dann anlegen: Scheitert das Lesen, bleibt kein leeres Deck zurück.
      const list = !d && text ? await match(text, format, $('deck-game').value) : null;
      if (list && !list.cards.length) throw new Error(`In der Liste erkenne ich keine Karte. Eine Zeile sieht so aus: ${GAMES[$('deck-game').value].example}`);
      const table = app.db.from('decks'), row = { name, format };
      const [saved] = check(d ? await table.update(row).eq('id', d.id).select('id,game_id,name,format,created_at') : await table.insert({ ...row, game_id: $('deck-game').value }).select('id,game_id,name,format,created_at'));
      if (!saved) throw new Error('Das Deck gibt es nicht mehr.');
      edits++;
      if (d) { const now = decks.find(x => x.id === d.id); if (now) Object.assign(now, saved); }
      else decks.push({ ...saved, cards: [] });
      decks.sort((a, b) => collator.compare(a.name, b.name));
      if (list) {
        const { error } = await app.db.from('deck_cards').insert(list.cards.map(c => ({ ...c, deck_id: saved.id })));
        if (error) { await app.db.from('decks').delete().eq('id', saved.id); decks = decks.filter(x => x.id !== saved.id); throw error; }
        await load();
      }
      $('deck-edit').close(); if (!d) app.reveal(saved.game_id); app.changed();
      if (!d) open(saved.id, list?.bad.length ? `Nicht erkannt und deshalb nicht im Deck: ${list.bad.join('; ')}` : '');
    } catch (err) { $('deck-edit-error').textContent = err?.code === '23505' ? 'Ein Deck mit diesem Namen gibt es schon.' : err?.code || !(err instanceof Error) || err.name === 'TypeError' ? app.message(err) : err.message; }
    $('deck-save').disabled = false;
  };
  $('deck-remove').onclick = async () => {
    const b = $('deck-remove'); if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Wirklich löschen? Deine Karten bleiben in der Sammlung.'; return; }
    b.disabled = true;
    try {
      await saving; check(await app.db.from('decks').delete().eq('id', editing.id)); edits++; decks = decks.filter(d => d.id !== editing.id);
      $('deck-edit').close(); $('deck').close(); app.toast('Deck gelöscht'); app.changed();
    } catch (e) { $('deck-edit-error').textContent = app.message(e); }
    b.disabled = false;
  };

  // --- Deckliste zuordnen: erst über Set und Nummer, sonst über den Namen ---
  const same = t => app.words((t || '').replace(/[-–'’.]/g, ' ')).join(' ');
  async function match(text, format, game) {
    const { lines, bad } = parseList(text, !!GAMES[game].side), bySet = new Map();
    const put = (code, id) => bySet.set(code, [...(bySet.get(code) || []), id]);
    // Unterreihen wie die Galarian Gallery (CRZ:GG) stehen in Listen als CRZ oder CRZ-GG.
    for (const s of app.sets()) if (s.abbreviation && gameId(s.id) === game && !s.id.startsWith('ja:')) { const code = s.abbreviation.toUpperCase(); for (const c of new Set([code, code.split(':')[0], code.replace(':', '-')])) put(c, s.id); }
    if (game === 'pokemon') for (const [code, id] of Object.entries(PROMOS)) put(code, id);
    const setIds = code => bySet.get(code) || [];
    const ids = [...new Set(lines.flatMap(l => l.set ? setIds(l.set) : []))], printed = new Map(), nr = (n, set) => PROMO_IDS.has(set) ? n.replace(/^\D*0*/, '') : n.toLowerCase().replace(/^([a-z]*)0+(?=\d)/, '$1');
    if (ids.length) for (const c of await pages(() => app.db.from('cards').select('id,set_id,number,card_texts(lang,name)').in('set_id', ids).order('id'))) printed.set(`${c.set_id} ${nr(c.number, c.set_id)}`, c);
    const byName = [], result = new Map();
    const add = (l, id, langs) => { const lang = langs.includes('de') ? 'de' : langs[0], zone = l.zone || 'main', key = `${zone} ${id} ${lang}`, r = result.get(key); if (r) r.quantity += l.quantity; else result.set(key, { zone, card_id: id, lang, quantity: l.quantity }); };
    // Listen mit Kartennummern (YDK): Den Druck nennen sie nicht, es wird der neueste.
    const plays = [...new Set(lines.flatMap(l => l.play || []))], prints = new Map();
    for (let n = 0; n < plays.length; n += 50) for (const p of await pages(() => app.db.from('card_rules').select('card_id,play_key,cards(set_id,card_texts(lang))').in('play_key', plays.slice(n, n + 50)).order('card_id'))) prints.set(p.play_key, [...(prints.get(p.play_key) || []), p]);
    const other = plays.filter(p => !prints.has(p)).map(p => p.replace(/^.*:/, 'alt:'));   // andere Motive derselben Karte
    if (other.length) for (const p of await pages(() => app.db.from('card_rules').select('card_id,play_key,traits,cards(set_id,card_texts(lang))').overlaps('traits', other).order('card_id')))
      for (const t of p.traits.filter(t => other.includes(t))) { const k = t.replace('alt:', `${game}:`); prints.set(k, [...(prints.get(k) || []), p]); }
    const newest = new Map(app.sets().map(s => [s.id, s.release_date || '']));
    for (const l of lines) {
      if (l.play) {
        const p = (prints.get(l.play) || []).sort((a, b) => newest.get(b.cards.set_id)?.localeCompare(newest.get(a.cards.set_id)))[0];
        if (p) add(l, p.card_id, p.cards.card_texts.map(t => t.lang)); else bad.push(`Nummer ${l.line}`); continue;
      }
      const c = l.set && setIds(l.set).map(id => printed.get(`${id} ${nr(l.number, id)}`)).find(Boolean), first = t => same(t).replace(/^(basic|basis) /, '').split(' ')[0];
      if (c && c.card_texts.some(t => first(t.name) === first(l.name))) add(l, c.id, c.card_texts.map(t => t.lang)); else byName.push(l);
    }
    if (byName.length) {
      const plain = n => n.replace(/^(Basic |Basis-)/i, ''), names = [...new Set(byName.flatMap(l => [l.name, plain(l.name), l.set ? `${l.name} ${l.set} ${l.number}` : l.name]))], hits = [];
      for (let n = 0; n < names.length; n += 40) hits.push(...await pages(() => app.db.from('card_texts').select('card_id,lang,name').in('name', names.slice(n, n + 40)).in('lang', ['de', 'en']).order('card_id').order('lang')));
      const cardIds = [...new Set(hits.map(h => h.card_id))], play = new Map(), released = new Map(app.sets().map(s => [s.id, s.release_date || '']));
      const parts = []; for (let n = 0; n < cardIds.length; n += 200) parts.push(cardIds.slice(n, n + 200));
      for (const p of (await Promise.all(parts.map(ids => app.db.from('card_rules').select('card_id,formats,cards(set_id)').in('card_id', ids)))).flatMap(check)) play.set(p.card_id, p);
      for (const l of byName) {
        const fits = hits.filter(h => gameId(h.card_id) === game && play.has(h.card_id) && [same(l.name), same(plain(l.name))].includes(same(h.name)));
        const rank = h => (format === 'free' || play.get(h.card_id).formats.includes(format) ? 1 : 0), date = h => released.get(play.get(h.card_id).cards.set_id) || '';
        const best = fits.sort((a, b) => rank(b) - rank(a) || date(b).localeCompare(date(a)))[0];
        // Bei Pokémon gibt es unter einem Namen verschiedene Karten, das Raten wäre dort meist falsch.
        const kinds = best && new Set(fits.filter(h => rank(h) === rank(best)).map(h => h.card_id));
        if (best && (await onlyOne(kinds))) add(l, best.card_id, check(await app.db.from('card_texts').select('lang').eq('card_id', best.card_id)).map(t => t.lang)); else bad.push(l.line);
      }
    }
    return { cards: [...result.values()].map(c => ({ ...c, quantity: Math.min(c.quantity, 250) })), bad };
  }
  async function onlyOne(ids) { return new Set(check(await app.db.from('card_rules').select('play_key').in('card_id', [...ids].slice(0, 200))).map(r => r.play_key)).size === 1; }

  // --- Karten hinzufügen ---
  // Die Sprache gilt nur für dieses Fenster. Suche und Scanner behalten ihre Einstellung.
  let all = false, language = 'de', hits = [], hitRun = 0, timer; const play = new Map();   // Angaben aus card_play, soweit geladen
  $('deck-add').onclick = () => {
    const d = current(), langs = CATALOG[d.game_id].langs; if (!langs.includes(language = app.language())) language = langs[0];
    $('deck-langs').replaceChildren(...langs.map(l => { const b = el('button', '', LANGS[l]); b.type = 'button'; b.onclick = () => { language = l; find(); }; return b; }));
    all = !app.items().some(i => gameId(i.card_id) === d.game_id); hits = []; hitRun++; $('deck-query').value = ''; $('deck-pick-error').textContent = ''; $('deck-pick').showModal(); $('deck-pick').scrollTop = 0; find();
  };
  $('deck-from').onclick = e => { const b = e.target.closest('[data-from]'); if (b) { all = b.dataset.from === 'all'; find(); } };
  $('deck-query').oninput = () => { clearTimeout(timer); timer = setTimeout(find, 250); };
  $('deck-query').onkeydown = e => { if (e.key === 'Enter') $('deck-query').blur(); };
  $('deck-pick').addEventListener('close', () => { hitRun++; $('deck-cards').replaceChildren(); $('deck').scrollTop = 0; });

  async function find() {
    const q = $('deck-query').value.trim(), mine = ++hitRun, d = current(), wanted = app.words(q); if (!d) return;
    for (const b of $('deck-from').children) b.setAttribute('aria-pressed', String((b.dataset.from === 'all') === all));
    $('deck-langs').hidden = !all; for (const b of $('deck-langs').children) b.setAttribute('aria-pressed', String(b.textContent === LANGS[language])); $('deck-pick-note').textContent = all && !q ? 'Suche nach Name, Set oder Nummer.' : 'Karten werden geladen …';
    try {
      let list = [], more = false;
      if (all) { if (q) list = check(await app.db.rpc('search_cards', { p_query: queryOf(q, d.game_id), p_lang: language, ...(d.game_id === 'pokemon' ? {} : { p_game: d.game_id }), p_limit: 60, p_offset: 0 })); }
      else {
        const seen = new Set();
        for (const i of app.items()) if (gameId(i.card_id) === d.game_id && !seen.has(`${i.card_id} ${i.lang}`) && (!wanted.length || app.search(i, wanted))) { seen.add(`${i.card_id} ${i.lang}`); list.push(i); }
      }
      if (mine !== hitRun) return;
      const unknown = [...new Set(list.map(c => c.card_id).filter(id => !play.has(id)))], parts = [];
      for (let n = 0; n < unknown.length; n += 150) parts.push(unknown.slice(n, n + 150));
      for (const p of (await Promise.all(parts.map(ids => app.db.from('card_play').select('*').in('card_id', ids)))).flatMap(check)) play.set(p.card_id, p);
      if (mine !== hitRun) return;
      const allowed = c => gameOf(d).allowed(play.get(c.card_id) || {}, d.format);
      // Eigene Karten: was ins Format passt, zuerst, dann nach Namen.
      if (!all) { list.sort((a, b) => allowed(b) - allowed(a) || collator.compare(app.title(a), app.title(b))); more = list.length > 90; list = list.slice(0, 90); }
      hits = list; $('deck-pick-note').textContent = list.length ? more ? 'Es gibt mehr Treffer, suche genauer.' : '' : all ? q ? 'Nichts gefunden. Versuche nur den Namen oder nur die Nummer, z. B. 4/102.' : 'Suche nach Name, Set oder Nummer.' : 'In deiner Sammlung passt nichts dazu. Suche unter „Alle Karten“.';
      $('deck-cards').replaceChildren(el('div', 'page', ...list.map(c => {
        const p = play.get(c.card_id) || {}, ok = allowed(c), have = (p.prints || [c.card_id]).reduce((n, id) => n + ownedOf(id), 0);
        const b = app.pocket(c, 0, `${app.numberOf(c)} ${app.setName(c)}`, undefined, () => pick(c)); b.classList.toggle('missing', !ok);
        b.append(el('span', ok && have ? 'deck-have good' : 'deck-have', !ok ? 'Nicht im Format' : have ? `Du hast ${have}` : money(p.best_price)));
        return b;
      })));
      markPicked();
    } catch (e) { if (mine === hitRun) $('deck-pick-note').textContent = app.message(e); }
  }
  function pick(c) {
    const d = current(), p = play.get(c.card_id) || {}, row = d.cards.find(x => keyOf(x) === keyOf(c));
    const { card_id, lang = 'de', name, other_names, rarity, image_url, number, sort_number, dex_ids, set_id, set_name, abbreviation, official_count, release_date } = c;
    change(d, row || { card_id, lang, name, other_names, rarity, image_url, number, sort_number, dex_ids, set_id, set_name, abbreviation, official_count, release_date, ...p }, 1);
  }
  function markPicked() {
    const d = current(); if (!d) return; const n = total(d);
    $('deck-picked').textContent = `${n} von ${sizeOf(d).size} Karten`;
    const nodes = $('deck-cards').firstElementChild?.children || [];
    hits.forEach((c, i) => {
      const b = nodes[i]; if (!b) return; b.querySelector('.count')?.remove();
      const k = play.get(c.card_id)?.play_key, inDeck = sum(d.cards.filter(x => k ? x.play_key === k : x.card_id === c.card_id), x => x.quantity);
      b.classList.toggle('taken', inDeck > 0); if (inDeck) { const s = el('span', 'count', String(inDeck)); s.setAttribute('aria-label', `${inDeck} im Deck`); b.append(s); }
    });
  }

  return { load, reset, draw, games: () => decks.map(d => d.game_id), snapshot: () => ({ ready, decks }), restore: s => { if (s) ({ ready, decks } = s); } };
}
