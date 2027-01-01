// Sicherung der Sammlung als Datei, Wiederherstellen und Import aus anderen Apps.
import { FIELDS, chooseVariant, decode, guessColumns, matchCards, parseTable, readRows, toData } from './import.js?v=10';
import { isMarketTable, matchMarket, parseText, readMarketTable } from './markt.js?v=1';

const WHY = { before_load: 'Vor einem Import oder Wiederherstellen', before_trade: 'Vor einem Tausch' };
const $ = id => document.getElementById(id);
class Hint extends Error {}   // Hinweis für die Person, kein technischer Fehler
const UNDERWAY = 'Unterwegs';   // Ordner für bestellte Karten, siehe „Alles angekommen“ in ordnung.js
const TCGDEX = 'https://api.tcgdex.net/v2/en', LANGS = { de: 'Deutsch', en: 'Englisch', ja: 'Japanisch' };
const today = () => new Date().toLocaleDateString('sv-SE');
const when = t => new Date(t).toLocaleString('de-DE', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const rowsText = n => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Zeile' : 'Zeilen'}`;

// app: db, sealed() (versiegelt.js), el, check, message, cards, toast, variantName, numberOf, face, refresh, items(), folderNames(item), sets(), userId()
export function initBackup(app) {
  const { el, check, cards } = app;
  const message = e => e instanceof Hint ? e.message : ['PGRST202', 'PGRST205', '42P01', '42883'].includes(e?.code) ? 'Die Datenbank ist dafür noch nicht aktualisiert.' : app.message(e);

  async function pages(query) {
    const all = [];
    for (let from = 0; ; from += 1000) { const part = check(await query().range(from, from + 999)); all.push(...part); if (part.length < 1000) return all; }
  }
  async function inChunks(list, size, load) {
    const all = []; for (let n = 0; n < list.length; n += size) all.push(...await load(list.slice(n, n + size))); return all;
  }

  // Auf dem iPhone öffnet sich das Teilen-Menü mit „In Dateien sichern“, am Computer der normale Download.
  async function deliver(name, type, text) {
    const file = new File([text], name, { type });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
    }
    const a = el('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
  }
  const cell = v => { v = String(v ?? ''); return /[";\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v; };
  // Semikolon, Komma in Zahlen und die Kennung am Anfang: So öffnet das deutsche Excel die Datei richtig.
  const csv = rows => '\ufeff' + rows.map(r => r.map(cell).join(';')).join('\r\n') + '\r\n';
  const euro = c => c == null ? '' : (c / 100).toFixed(2).replace('.', ',');

  // --- Fenster „Sicherung und Import“ ---
  function open() {
    $('account-dialog').close(); $('backup-note').textContent = ''; $('backup').showModal(); listBackups();
  }
  $('backup-open').onclick = $('empty-import').onclick = open;

  async function listBackups() {
    $('backup-auto').textContent = ''; $('backup-list').replaceChildren(); $('backup-older').hidden = true;
    try {
      const list = check(await app.db.from('collection_backups').select('id,created_at,reason,cards').order('created_at', { ascending: false }).limit(60));
      $('backup-auto').textContent = list.length ? `Zuletzt am ${when(list[0].created_at)}.` : 'Die erste entsteht in der kommenden Nacht.';
      $('backup-older').hidden = !list.length;
      $('backup-list').replaceChildren(...list.map(b => {
        const n = el('button', 'saved', el('span', '', when(b.created_at)), el('span', '', cards(b.cards)), ...(WHY[b.reason] ? [el('span', 'sub', WHY[b.reason])] : []));
        n.type = 'button'; n.onclick = () => busy(n, async () => showBackup(check(await app.db.from('collection_backups').select('data').eq('id', b.id).single()).data, `Stand vom ${when(b.created_at)}`));
        return n;
      }));
    } catch (e) { $('backup-auto').textContent = message(e); }
  }
  async function busy(button, run) {
    button.disabled = true; $('backup-note').textContent = '';
    try { await run(); } catch (e) { $('backup-note').textContent = message(e); }
    button.disabled = false;
  }

  $('backup-save').onclick = () => busy($('backup-save'), async () => {
    const data = check(await app.db.rpc('collection_json', { p_user: app.userId() }));
    // Die Fotos der Binder-Cover nennt die Datenbank nur mit Nummer, in der Datei liegen sie bei.
    const ids = (data.binders || []).map(b => b.photo).filter(Boolean);
    if (ids.length) data.binder_photos = check(await app.db.from('binder_photos').select('id,data').in('id', ids));
    if (await deliver(`kartensammlung-${today()}.json`, 'application/json', JSON.stringify({ ...data, saved_at: new Date().toISOString() }, null, 1))) app.toast('Sicherung erstellt');
  });
  $('backup-table').onclick = () => busy($('backup-table'), async () => {
    const rows = app.items().map(i => [i.name, i.set_name || i.set_id, app.numberOf(i), app.variantName(i), LANGS[i.lang] || i.lang, i.condition, i.quantity, i.trade_quantity || 0,
      euro(i.purchase_price), i.purchase_date, euro(i.price), euro(i.price == null ? null : i.price * i.quantity), app.folderNames(i).join(', '), i.note, i.created_at.slice(0, 10)]);
    const stock = app.sealed(), setNames = new Map(app.sets().map(s => [s.id, s.name]));
    rows.push(...stock.items().map(i => [i.title, setNames.get(i.set_id), '', `Versiegelt: ${stock.kindName(i)}`, stock.langs[i.lang], '', i.quantity, 0,
      euro(i.purchase_price), i.purchase_date, euro(i.price), euro(i.price == null ? null : i.price * i.quantity), '', i.note, i.created_at.slice(0, 10)]));
    await deliver(`kartensammlung-${today()}.csv`, 'text/csv', csv([['Name', 'Set', 'Nummer', 'Ausführung', 'Sprache', 'Zustand', 'Anzahl', 'Zum Tauschen',
      'Kaufpreis', 'Gekauft am', 'Preis heute', 'Wert heute', 'Ordner', 'Notiz', 'Hinzugefügt am'], ...rows]));
  });

  $('backup-file').onchange = async () => {
    const files = [...$('backup-file').files], [file] = files; $('backup-file').value = ''; if (!file) return;
    $('backup-pick').classList.add('off'); $('backup-note').textContent = 'Datei wird gelesen …';
    try {
      if (files.length > 1) { await showOrders(files); $('backup-note').textContent = ''; $('backup-pick').classList.remove('off'); return; }
      if (file.size > 20e6) throw new Hint('Die Datei ist zu groß.');
      const buffer = await file.arrayBuffer(), text = decode(buffer);
      if (text.startsWith('PK')) throw new Hint('Das ist eine Excel-Datei. Speichere sie als CSV und wähle sie dann aus.');
      if (/^\ufeff?\s*[{[]/.test(text)) {
        let data; try { data = JSON.parse(text.replace(/^\ufeff/, '')); } catch { throw new Hint('Die Datei ist beschädigt.'); }
        if (data.format !== 'kartensammlung') throw new Hint('Das ist keine Sicherung aus dieser App. Aus anderen Apps brauche ich eine CSV-Datei.');
        if (data.version !== 1) throw new Hint('Diese Sicherung stammt aus einer neueren Version der App.');
        showBackup(data, `Sicherung „${file.name}“`);
      } else { const rows = parseTable(text); await (isMarketTable(rows.header) ? showMarket({ ...rows, order: true, read: () => readMarketTable(rows) }, `„${file.name}“`) : showTable(rows, file.name)); }
      $('backup-note').textContent = '';
    } catch (e) { $('backup-note').textContent = message(e); }
    $('backup-pick').classList.remove('off');
  };

  // Wer bei mehreren Händlern bestellt, hat je Bestellung eine Datei.
  async function showOrders(files) {
    const tables = [], seen = new Set();
    for (const f of files) {
      if (f.size > 20e6) throw new Hint(`„${f.name}“ ist zu groß.`);
      const text = decode(await f.arrayBuffer()), rows = parseTable(text); if (seen.has(text)) continue; seen.add(text);
      if (!isMarketTable(rows.header)) throw new Hint(`„${f.name}“ ist keine Bestellung von Cardmarket. Mehrere Dateien auf einmal gehen nur damit.`);
      tables.push(rows);
    }
    await showMarket({ header: tables[0].header, rows: tables.flatMap(t => t.rows), order: true, read: () => tables.flatMap(readMarketTable).map((e, row) => ({ ...e, row })) }, tables.length === 1 ? 'einer Bestellung' : `${tables.length} Bestellungen`);
  }

  // --- Kopierter Text aus Cardmarket ---
  $('market-open').onclick = () => { $('market-error').textContent = ''; $('market').showModal(); };
  $('market-form').onsubmit = async e => {
    e.preventDefault(); $('market-go').disabled = true; $('market-error').textContent = '';
    try {
      const text = $('market-text').value, rows = parseTable(text);
      await showMarket(isMarketTable(rows.header) ? { ...rows, order: true, read: () => readMarketTable(rows) } : { ...parseText(text), read: () => parseText(text).entries }, 'deinem Text');
    } catch (err) { $('market-error').textContent = message(err); }
    $('market-go').disabled = false;
  };

  // --- Vorschau, gemeinsam für Sicherung und Import ---
  let plan = null, table = null, run = 0;   // plan(): { data, replace, count }
  function preview(title) {
    $('load-title').textContent = title; $('load-error').textContent = '';
    for (const id of ['load-options', 'load-check', 'load-missing', 'load-columns', 'load-found', 'load-wants', 'load-wished']) $(id).hidden = true;
    delete $('load-go').dataset.armed; if (!$('load').open) $('load').showModal(); $('load').scrollTop = 0;
  }
  function drawGo() {
    const { count, wishes, decks, sealed, replace } = plan(); delete $('load-go').dataset.armed;
    $('load-go').disabled = !count && !wishes && !decks && !sealed && !replace;
    $('load-go').textContent = replace ? `Durch diesen Stand ersetzen (${cards(count)})` : count ? `${cards(count)} importieren` : wishes ? `${wishes} ${wishes === 1 ? 'Wunsch' : 'Wünsche'} importieren` : decks ? `${decks} ${decks === 1 ? 'Deck' : 'Decks'} importieren` : sealed ? 'Versiegelte Produkte importieren' : 'Nichts zu importieren';
  }
  const sum = list => list.reduce((n, i) => n + i.quantity, 0);
  const owned = () => new Set(app.items().map(i => `${i.card_id} ${i.lang} ${i.variant_key}`));

  function showBackup(data, title) {
    table = null; preview('Wiederherstellen');
    const items = data.items || [], filled = app.items().length > 0 || app.sealed().count() > 0, closed = sum(data.sealed || []);
    $('load-summary').textContent = `${title}: ${cards(sum(items))}, ${(data.folders || []).length} Ordner, ${data.decks ? `${data.decks.length} ${data.decks.length === 1 ? 'Deck' : 'Decks'}, ` : ''}${closed ? `${closed} ${closed === 1 ? 'versiegeltes Produkt' : 'versiegelte Produkte'}, ` : ''}Wunschliste mit ${cards((data.wishes || []).length)}.`;
    $('load-options').hidden = !filled;
    options([['load-mode', filled]]); $('load-mode').value = 'replace';
    plan = () => {
      if (!filled || $('load-mode').value === 'replace') return { data, replace: filled, count: sum(items) };
      const have = owned(), fresh = items.filter(i => !have.has(`${i.card_id} ${i.lang || 'de'} ${i.variant_key}`));
      return { data: { ...data, items: fresh }, replace: false, count: sum(fresh), wishes: (data.wishes || []).length, decks: (data.decks || []).length, sealed: closed };
    };
    drawGo();
  }
  const options = shown => { for (const id of ['load-mode', 'load-lang', 'load-known', 'load-prices', 'load-folders', 'load-underway']) $(id).parentElement.hidden = !shown.find(([k]) => k === id)?.[1]; };

  // Setnamen und Kartennamen auf Englisch, solange der eigene Katalog sie nicht hat. Ohne sie geht der Import nur mit deutschen Listen.
  let english;
  function loadEnglish() {
    if (app.sets().some(s => s.set_texts.some(t => t.lang === 'en'))) return Promise.resolve({ sets: new Map(), cards: new Map() });
    const get = async what => { const r = await fetch(`${TCGDEX}/${what}`); if (!r.ok) throw new Hint('Der englische Katalog ist gerade nicht erreichbar.'); return new Map((await r.json()).map(x => [x.id, x.name])); };
    return english ||= Promise.all([get('sets'), get('cards')]).then(([sets, cards]) => ({ sets, cards })).catch(e => { english = null; throw e; });
  }
  const loadCards = ids => inChunks(ids, 60, part => pages(() => app.db.from('cards').select('id,set_id,number,card_texts(lang,name,other_names,image_url)').in('set_id', part).order('id')))
    .then(list => list.map(c => ({ ...c, texts: c.card_texts })));

  function fillLangs() {
    const langs = [...new Set(app.sets().flatMap(s => s.set_texts.map(t => t.lang)))].filter(l => LANGS[l]);
    $('load-lang').replaceChildren(...Object.keys(LANGS).filter(l => langs.includes(l)).map(l => new Option(LANGS[l], l)));
  }
  // Käufe und Listen von Cardmarket. read() liefert die Einträge bei jeder Auswertung neu.
  async function showMarket(parsed, fileName) {
    if (!parsed.rows.length) throw new Hint('Ich finde darin keine Karten. Jede Karte braucht eine Anzahl wie „1x“ oder Set und Nummer wie „(PRE 161)“.');
    table = { ...parsed, fileName, market: true }; fillLangs();
    $('load-prices').checked = !!parsed.order; $('load-known').value = 'skip'; $('load-underway').checked = false;
    await analyse();
  }
  const LINE = 'card_id,product_id:cardmarket_product_id';
  const withTexts = list => list.map(c => ({ ...c, texts: c.card_texts })), CARD = 'id,set_id,number,card_texts(lang,name,other_names,image_url)';
  const market = {
    products: ids => inChunks(ids, 100, part => pages(() => app.db.from('card_variants').select(LINE).in('cardmarket_product_id', part).order('card_id').order('variant_key'))),
    lines: names => pages(() => app.db.from('cardmarket_products').select('product_id,name,attacks,version,expansion').in('expansion', names).order('product_id')),
    cards: ids => inChunks(ids, 100, part => pages(() => app.db.from('cards').select(CARD).in('id', part).order('id'))).then(withTexts),
    inSets: ids => loadCards(ids),
    // Erst die Karten zu den Namen, dann alle ihre Sprachen.
    named: (names, numbers) => inChunks(names, 40, part => pages(() => app.db.from('cards').select('id,card_texts!inner(name)').in('card_texts.name', part).in('number', numbers).order('id')))
      .then(list => market.cards([...new Set(list.map(c => c.id))])),
  };

  async function showTable(parsed, fileName) {
    if (!parsed.rows.length) throw new Hint('In der Datei stehen keine Karten.');
    table = { ...parsed, fileName, columns: guessColumns(parsed.header) };
    fillLangs();
    $('load-columns').open = false; $('load-prices').checked = !/usd|\$/i.test(parsed.header[table.columns.price] || ''); $('load-known').value = 'skip';
    $('load-fields').replaceChildren(...Object.entries(FIELDS).map(([field, [label]]) => {
      const s = el('select'); s.append(new Option('nicht dabei', ''), ...parsed.header.map((h, n) => new Option(h || `Spalte ${n + 1}`, n)));
      s.value = table.columns[field] ?? ''; s.onchange = () => { s.value === '' ? delete table.columns[field] : table.columns[field] = Number(s.value); analyse(); };
      return el('label', '', label, s);
    }));
    await analyse();
  }

  async function analyse() {
    const mine = ++run, t = table; preview('Import prüfen'); $('load-columns').hidden = !!t.market; $('load-go').disabled = true; $('load-go').textContent = 'Karten werden zugeordnet …';
    $('load-summary').textContent = t.market ? `${rowsText(t.rows.length)} in ${t.fileName}` : `${rowsText(t.rows.length)} in „${t.fileName}“`;
    try {
      if (!t.market && t.columns.name === undefined && t.columns.number === undefined) {
        $('load-columns').open = true; $('load-go').textContent = 'Nichts zu importieren';
        throw new Hint('Ich finde keine Spalte mit Kartennamen oder Nummern. Ordne die Spalten unten selbst zu.');
      }
      const entries = t.market ? t.read() : readRows(t, t.columns), extra = await loadEnglish();
      const sets = app.sets().map(s => ({ ...s, names: [...s.set_texts.map(x => x.name), extra.sets.get(s.id)].filter(Boolean) }));
      if (t.market) await matchMarket(entries, sets, market, $('load-lang').value || 'de');
      else await matchCards(entries, sets, loadCards, $('load-lang').value || 'de', extra.cards);
      const ids = [...new Set(entries.filter(e => e.card).map(e => e.card.id))], byCard = new Map();
      const variants = await inChunks(ids, 100, part => pages(() => app.db.from('card_variants').select('card_id,variant_key,finish,subtype,stamps,foil,size,cardmarket_product_id').in('card_id', part).order('card_id').order('variant_key')));
      for (const v of variants) byCard.set(v.card_id, [...(byCard.get(v.card_id) || []), v]);
      if (mine !== run || table !== t) return;
      for (const e of entries) if (e.card && !e.wish) {
        const { variant, unsure } = chooseVariant(e, (byCard.get(e.card.id) || []).filter(v => !e.only || v.cardmarket_product_id === e.only), app.variantName);
        if (!variant) { e.problem = 'Ausführung fehlt im Katalog'; e.card = null; }
        else { e.variant = variant; if (unsure && !e.unsure) e.unsure = `Ausführung „${e.finish || 'laut Name'}“ fehlt im Katalog`; }
      }
      t.market ? drawMarket(entries) : drawTable(entries);
    } catch (e) { if (mine === run) { $('load-error').textContent = message(e); if ($('load-go').textContent.endsWith('…')) $('load-go').textContent = 'Nichts zu importieren'; } }
  }

  const describe = e => [e.name, e.set, e.number, e.finish].filter(Boolean).join(', ') || (e.product ? `Cardmarket-Nummer ${e.product}` : `Zeile ${e.row + 2}`);
  function drawMissing(missing) {
    $('load-missing').hidden = !missing.length; $('load-missing-title').textContent = `Nicht dabei (${rowsText(missing.length)})`;
    $('load-missing-list').replaceChildren(...missing.slice(0, 200).map(e => el('li', '', describe(e), el('span', 'sub', e.problem))), ...(missing.length > 200 ? [el('li', '', `und ${missing.length - 200} weitere`)] : []));
    $('load-missing-save').onclick = () => deliver(`nicht-importiert-${today()}.csv`, 'text/csv', csv([[...table.header, 'Grund'], ...missing.map(e => [...table.rows[e.row], e.problem])]));
  }
  // Bei Cardmarket bestellen oft mehrere zusammen. Deshalb steht jede Karte da, mit der Anzahl, die in die eigene Sammlung soll.
  function drawMarket(entries) {
    const found = entries.filter(e => e.card), missing = entries.filter(e => !e.card), take = new Map(), { order, fileName } = table, steps = [];
    const setOf = e => app.sets().find(s => s.id === e.card.set_id), number = new Intl.Collator('de', { numeric: true });
    found.sort((a, b) => number.compare(setOf(a)?.name || a.card.set_id, setOf(b)?.name || b.card.set_id) || number.compare(a.card.number, b.card.number));
    const row = e => {
      const same = app.items().filter(i => i.card_id === e.card.id && i.lang === e.cardLang), mine = same.filter(i => i.variant_key === e.variant.variant_key);
      const again = order ? e.price && mine.some(i => i.condition === e.condition && i.purchase_price === e.price) : same.length > 0;
      const most = order ? e.quantity : 99, text = e.card.texts.find(t => t.lang === e.cardLang), title = `${text.name}, ${setOf(e)?.name || e.card.set_id} ${e.card.number}`;
      const less = el('button', '', '−'), more = el('button', '', '+'), shown = el('output', ''); less.type = more.type = 'button';
      less.setAttribute('aria-label', `${title}: eine weniger`); more.setAttribute('aria-label', `${title}: eine mehr`);
      const box = el('div', 'variant match amount', app.face({ name: text.name, image_url: text.image_url }),
        el('span', '', el('b', '', title), el('span', 'sub', [app.variantName(e.variant), LANGS[e.cardLang], order && e.condition, e.price && `${euro(e.price)} €`].filter(Boolean).join(', ')),
          ...(e.unsure ? [el('span', 'sub', `${e.unsure}${e.name ? ` Bei Cardmarket: ${describe(e)}` : ''}`)] : []),
          ...(again ? [el('span', 'sub', order ? 'Zum gleichen Preis schon in deiner Sammlung, vielleicht schon importiert' : 'Hast du schon')] : mine.length ? [el('span', 'sub', `Hast du schon ${sum(mine)}-mal`)] : [])),
        el('span', 'steps', less, shown, more));
      const set = n => { take.set(e, n); shown.textContent = order ? `${n} von ${most}` : n; less.disabled = !n; more.disabled = n >= most; box.classList.toggle('none', !n); };
      less.onclick = () => { set(take.get(e) - 1); drawGo(); }; more.onclick = () => { set(take.get(e) + 1); drawGo(); };
      steps.push(all => set(all ? e.quantity : 0)); set(again || e.mismatch ? 0 : e.quantity); return box;
    };
    const sure = found.filter(e => !e.unsure), unsure = found.filter(e => e.unsure);
    $('load-summary').textContent = `${cards(sum(found))} in ${fileName} erkannt. Wähle, wie viele davon in deine Sammlung kommen.`;
    $('load-options').hidden = !found.length; options([['load-lang', $('load-lang').options.length > 1 && entries.some(e => !e.lang && !/^Sprache/.test(e.problem || ''))], ['load-prices', found.some(e => e.price)], ['load-underway', true]]);
    $('load-wants').hidden = order || !found.length;
    $('load-check-list').replaceChildren(...unsure.map(row)); $('load-check').hidden = !unsure.length; $('load-check-title').textContent = `Bitte prüfen (${unsure.length})`;
    $('load-found-list').replaceChildren(...sure.map(row)); $('load-found').hidden = !sure.length;
    $('load-all').onclick = () => { steps.forEach(s => s(true)); drawGo(); }; $('load-none').onclick = () => { steps.forEach(s => s(false)); drawGo(); };
    drawMissing(missing);
    plan = () => {
      const chosen = found.filter(e => take.get(e)).map(e => ({ ...e, quantity: take.get(e), folder: $('load-underway').checked ? UNDERWAY : '' })), data = toData(chosen, { prices: $('load-prices').checked, folders: true });
      // Dieselbe Regel wie in collection_load.
      const done = new Set(chosen.flatMap(e => app.wishesFor({ card_id: e.card.id, lang: e.cardLang }).filter(w => !w.variant_key || w.variant_key === e.variant.variant_key).map(w => w.id))).size;
      $('load-wished').hidden = !done; $('load-wished').textContent = done === 1 ? 'Ein Wunsch ist damit erfüllt und verschwindet von der Wunschliste.' : `${done} Wünsche sind damit erfüllt und verschwinden von der Wunschliste.`;
      return { data, replace: false, count: sum(data.items), wishes: 0 };
    };
    drawGo();
  }
  function drawTable(entries) {
    const found = entries.filter(e => e.card), unsure = found.filter(e => e.unsure), missing = entries.filter(e => !e.card), chosen = new Set(found);
    const have = owned(), known = e => e.wish ? app.wishesFor({ card_id: e.card.id, lang: e.cardLang }).length > 0 : have.has(`${e.card.id} ${e.cardLang} ${e.variant.variant_key}`), folders = new Set(found.map(e => e.folder).filter(Boolean));
    $('load-summary').textContent = `${rowsText(found.length)} von ${entries.length.toLocaleString('de-DE')} erkannt in „${table.fileName}“.`;
    $('load-options').hidden = false; $('load-known-count').textContent = rowsText(found.filter(known).length);
    options([['load-lang', $('load-lang').options.length > 1 && entries.some(e => !e.lang)], ['load-known', found.some(known)], ['load-prices', found.some(e => e.price)], ['load-folders', folders.size > 0]]);
    $('load-folders-names').textContent = [...folders].slice(0, 3).join(', ') + (folders.size > 3 ? ` und ${folders.size - 3} weitere` : '');
    $('load-check').hidden = !unsure.length; $('load-check-title').textContent = `Bitte prüfen (${unsure.length})`;
    $('load-check-list').replaceChildren(...unsure.map(e => {
      const box = el('input'), text = e.card.texts.find(t => t.lang === e.cardLang), set = app.sets().find(s => s.id === e.card.set_id); box.type = 'checkbox'; box.checked = !e.mismatch; if (e.mismatch) chosen.delete(e);
      box.onchange = () => { box.checked ? chosen.add(e) : chosen.delete(e); drawGo(); };
      return el('label', 'variant match', box, app.face({ name: text.name, image_url: text.image_url }), el('span', '', el('b', '', `${text.name}, ${set?.name || e.card.set_id} ${e.card.number}${e.variant ? `, ${app.variantName(e.variant)}` : ''}`),
        el('span', 'sub', `In der Datei: ${describe(e)}`), el('span', 'sub', e.unsure)));
    }));
    drawMissing(missing);
    plan = () => {
      const skip = $('load-known').value === 'skip', take = found.filter(e => chosen.has(e) && !(skip && known(e)));
      const data = toData(take, { prices: $('load-prices').checked, folders: $('load-folders').checked });
      return { data, replace: false, count: sum(data.items), wishes: data.wishes.length };
    };
    drawGo();
  }
  for (const id of ['load-mode', 'load-known', 'load-prices', 'load-folders', 'load-underway']) $(id).onchange = () => drawGo();
  $('load-lang').onchange = analyse;
  $('load').addEventListener('close', () => { run++; table = null; });

  $('load-go').onclick = async () => {
    const b = $('load-go'), { data, replace, count, wishes } = plan();
    if (replace && !b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Wirklich ersetzen? Der jetzige Stand wird vorher gesichert.'; return; }
    b.disabled = true; b.textContent = 'Wird gespeichert …'; $('load-error').textContent = '';
    try {
      const { binder_photos: photos, ...rest } = data;
      if (photos?.length) check(await app.db.from('binder_photos').upsert(photos.map(({ id, data }) => ({ id, data })), { onConflict: 'user_id,id', ignoreDuplicates: true }));
      const { cards: loaded, skipped } = check(await app.db.rpc('collection_load', { p_data: rest, p_replace: replace }));
      await app.refresh(); $('load').close(); if ($('market').open) { $('market').close(); $('market-text').value = ''; }
      const text = replace || !table && !count ? 'Stand wiederhergestellt' : loaded ? `${cards(loaded)} importiert` : `${wishes} auf die Wunschliste gesetzt`;
      if (skipped.length) { $('backup-note').textContent = `${text}. Diese Karten kennt der Katalog nicht, sie fehlen jetzt: ${skipped.map(s => `${s.name || s.card_id} ${s.number || ''}`.trim()).join(', ')}`; listBackups(); }
      else { $('backup').close(); app.toast(text); }
    } catch (e) { $('load-error').textContent = message(e); drawGo(); }
  };

  return { open };
}
