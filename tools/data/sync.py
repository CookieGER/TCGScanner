"""Hält Katalog und Preise in der Datenbank aktuell.

  python sync.py migrate   Datenbankschema anlegen oder ergänzen
  python sync.py catalog   neue Karten von TCGdex holen, alte reihum auffrischen
  python sync.py prices    Cardmarket-Preise des Tages speichern
  python sync.py backup    geänderte Sammlungen in der Datenbank sichern

Zugang über DATABASE_URL und optional DATABASE_PASSWORD (ersetzt das Passwort in der URL).
"""
import datetime as dt
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import psycopg

API = os.environ.get('TCGDEX_URL', 'https://api.tcgdex.net/v2')
PRICE_FILE = os.environ.get(
    'PRICE_FILE_URL',
    'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_6.json')
MIGRATIONS = Path(__file__).resolve().parents[2] / 'supabase' / 'migrations'
LANG = 'de'
REFRESH_PER_RUN = 1500   # bei täglichem Lauf ist jede Karte nach etwa zwei Wochen wieder dran
KEEP_DAILY_DAYS = 90     # danach ein Wert pro Woche, außer für Karten in einer Sammlung


def get_json(url, tries=5):
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'tcg-catalog-sync'})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except (OSError, ValueError) as e:
            if isinstance(e, urllib.error.HTTPError) and e.code == 404 or attempt == tries - 1:
                raise RuntimeError(f'{url}: {e}') from e
            time.sleep(2 ** attempt)


def connect():
    password = os.environ.get('DATABASE_PASSWORD')
    # Ohne vorbereitete Anweisungen funktioniert auch der Transaction Pooler.
    return psycopg.connect(os.environ['DATABASE_URL'].strip(), prepare_threshold=None,
                           **({'password': password.strip()} if password else {}))


def upsert(cur, table, keys, columns, rows):
    if not rows:
        return
    updates = [c for c in columns if c not in keys]
    cur.executemany(
        f"insert into public.{table} ({', '.join(columns)}) values ({', '.join(['%s'] * len(columns))}) "
        f"on conflict ({', '.join(keys)}) do update set {', '.join(f'{c} = excluded.{c}' for c in updates)}",
        rows)


# --- Schema -----------------------------------------------------------------

def migrate(conn):
    conn.execute('create schema if not exists sync')
    conn.execute('create table if not exists sync.migrations (name text primary key, applied_at timestamptz default now())')
    done = {r[0] for r in conn.execute('select name from sync.migrations')}
    for f in sorted(MIGRATIONS.glob('*.sql')):
        if f.name not in done:
            conn.execute(f.read_text('utf-8'))
            conn.execute('insert into sync.migrations (name) values (%s)', [f.name])
            print('Schema ergänzt:', f.name)
    conn.commit()


# --- Katalog ----------------------------------------------------------------

def to_int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def product_of(v):
    return (v.get('thirdParty') or {}).get('cardmarket')


def variants_of(card):
    """Varianten einer Karte mit festem Schlüssel und passender Preisspalte."""
    variants = card.get('variants_detailed') or []
    products = [product_of(v) for v in variants]
    if not any(products):
        # Bei gut 6.000 Karten steht die Cardmarket-Nummer nur an der Karte selbst.
        # Sie gilt für die Grundausführungen, nicht für Stempel oder Sonderfolien.
        top = (card.get('thirdParty') or {}).get('cardmarket') \
            or ((card.get('pricing') or {}).get('cardmarket') or {}).get('idProduct')
        plain = [not v.get('foil') and not v.get('subtype') and (v.get('size') or '').lower() != 'jumbo'
                 and set(v.get('stamp') or []) <= {'1. Auflage'} for v in variants]
        products = [top if p else None for p in plain]
    finishes = [v['type'].lower() for v in variants]

    # variantId ist nicht immer eindeutig. Neuere Cardmarket-Produkte haben höhere
    # Nummern, daher behält die älteste Variante ihren Schlüssel, wenn später eine dazukommt.
    order = sorted(range(len(variants)), key=lambda i: (products[i] is None, products[i] or 0, i))
    keys, used = {}, set()
    for i in order:
        base = variants[i]['variantId']
        key, n = base, 2
        if key in used:
            key = f'{base}:{products[i] or n}'
        while key in used:
            n += 1
            key = f'{base}:{products[i] or ""}:{n}'
        used.add(key)
        keys[i] = key

    out = []
    for i, v in enumerate(variants):
        foil = finishes[i] == 'reverse'
        sharing = {f == 'reverse' for f, p in zip(finishes, products) if p == products[i]}
        out.append((card['id'], keys[i], finishes[i], v.get('subtype'), v.get('stamp') or [], v.get('foil'),
                    v.get('size'), products[i], 'foil' if foil else 'main', len(sharing) == 1))
    return out


def fetch_card(card_id):
    try:
        return get_json(f"{API}/{LANG}/cards/{urllib.parse.quote(card_id, safe='')}")
    except RuntimeError as e:
        return e


def fetch_set(set_id, hidden_cards=None):
    quoted = urllib.parse.quote(set_id, safe='')
    if hidden_cards is None:
        return get_json(f'{API}/{LANG}/sets/{quoted}')
    # Eckdaten aus dem englischen Set, der deutsche Name steht an den Karten.
    first = get_json(f"{API}/{LANG}/cards/{urllib.parse.quote(hidden_cards[0], safe='')}")
    return get_json(f'{API}/en/sets/{quoted}') | {
        'name': first['set']['name'], 'cards': [{'id': i} for i in hidden_cards]}


def catalog(conn):
    with ThreadPoolExecutor(8) as pool:
        overview = [s['id'] for s in get_json(f'{API}/{LANG}/sets')]
        listed = [c['id'] for c in get_json(f'{API}/{LANG}/cards')]
        # Einige alte Sets (POP-Serien, Trainer Kits) fehlen in der deutschen Set-Liste.
        hidden = {}
        for i in listed:
            hidden.setdefault(i.rsplit('-', 1)[0], []).append(i)
        hidden = {s: ids for s, ids in hidden.items() if s not in overview}
        sets = list(pool.map(lambda i: fetch_set(i, hidden.get(i)), overview + list(hidden)))
        # Karten aus dem Handyspiel TCG Pocket gibt es nicht gedruckt.
        pocket = {s['id'] for s in sets if s['serie']['id'] == 'tcgp'}
        sets = [s for s in sets if s['serie']['id'] != 'tcgp']
        ids = [c['id'] for s in sets for c in s['cards']]
        missing = set(listed) - {c['id'] for s in sets for c in s['cards']} - {
            i for i in listed if i.rsplit('-', 1)[0] in pocket}
        if missing:
            print(f'{len(missing)} Karten ohne Set übersprungen, z. B. {min(missing)}')
        if len(sets) < 100 or len(ids) < 15000:
            sys.exit(f'Katalog wirkt unvollständig ({len(sets)} Sets, {len(ids)} Karten), Abbruch.')
        english = {c['id']: c for c in get_json(f'{API}/en/cards')}

        with conn.transaction(), conn.cursor() as cur:
            upsert(cur, 'sets', ['id'],
                   ['id', 'game_id', 'series_id', 'abbreviation', 'release_date', 'official_count', 'total_count'],
                   [(s['id'], 'pokemon', s['serie']['id'], (s.get('abbreviation') or {}).get('official'),
                     s.get('releaseDate'), s['cardCount'].get('official'), s['cardCount'].get('total')) for s in sets])
            upsert(cur, 'set_texts', ['set_id', 'lang'], ['set_id', 'lang', 'name', 'series_name', 'logo_url'],
                   [(s['id'], LANG, s['name'], s['serie']['name'], s.get('logo')) for s in sets])

        checked = dict(conn.execute('select id, checked_at from public.cards').fetchall())
        conn.commit()
        new = [i for i in ids if i not in checked]
        known = sorted((i for i in ids if i in checked), key=checked.get)
        todo = new + known[:max(0, REFRESH_PER_RUN - len(new))]
        failed = []
        for start in range(0, len(todo), 500):
            batch = list(pool.map(fetch_card, todo[start:start + 500]))
            failed += [str(c) for c in batch if isinstance(c, Exception)]
            store_cards(conn, [c for c in batch if not isinstance(c, Exception)], english)
            print(f'{min(start + 500, len(todo))} von {len(todo)} Karten', flush=True)
    print(f'Katalog: {len(sets)} Sets, {len(ids)} Karten, davon {len(new)} neu')
    if failed:
        # Der nächste Lauf versucht sie erneut, weil sie in der Datenbank noch fehlen.
        print(f'{len(failed)} Karten nicht abrufbar, z. B. {failed[0]}')
        if len(failed) > len(todo) * 0.02:
            sys.exit(1)


def store_cards(conn, cards, english):
    now = dt.datetime.now(dt.timezone.utc)
    rows, texts, variants = [], [], []
    for c in cards:
        digits = re.search(r'\d+', c['localId'])
        rows.append((c['id'], c['set']['id'], c['localId'], int(digits[0]) if digits else None,
                     c.get('dexId') or [], to_int(c.get('hp')), c.get('illustrator'), now))
        image = c.get('image') or english.get(c['id'], {}).get('image')
        texts.append((c['id'], LANG, c['name'], c.get('category'), c.get('rarity'), c.get('types') or [], image))
        variants += variants_of(c)
    with conn.transaction(), conn.cursor() as cur:
        upsert(cur, 'cards', ['id'],
               ['id', 'set_id', 'number', 'sort_number', 'dex_ids', 'hp', 'illustrator', 'checked_at'], rows)
        upsert(cur, 'card_texts', ['card_id', 'lang'],
               ['card_id', 'lang', 'name', 'category', 'rarity', 'types', 'image_url'], texts)
        upsert(cur, 'card_variants', ['card_id', 'variant_key'],
               ['card_id', 'variant_key', 'finish', 'subtype', 'stamps', 'foil', 'size',
                'cardmarket_product_id', 'price_column', 'single_finish'], variants)


# --- Preise -----------------------------------------------------------------

FIELDS = ['trend', 'low', 'avg1', 'avg7', 'avg30',
          'trend-holo', 'low-holo', 'avg1-holo', 'avg7-holo', 'avg30-holo']
COLUMNS = [f.replace('-holo', '_foil') for f in FIELDS]


def cents(v):
    return None if v is None else round(v * 100)


def prices(conn):
    guide = get_json(PRICE_FILE)
    source_time = dt.datetime.strptime(guide['createdAt'], '%Y-%m-%dT%H:%M:%S%z')
    day = source_time.date()
    if len(guide['priceGuides']) < 50000:
        sys.exit(f"Preisdatei wirkt unvollständig ({len(guide['priceGuides'])} Produkte), Abbruch.")
    if dt.datetime.now(dt.timezone.utc) - source_time > dt.timedelta(days=4):
        sys.exit(f'Preisdatei ist veraltet (Stand {day}), Abbruch.')
    latest = conn.execute('select max(day) from public.price_imports').fetchone()[0]
    if latest and day < latest:
        sys.exit(f'Preisdatei ({day}) ist älter als der gespeicherte Stand ({latest}), Abbruch.')

    with conn.transaction(), conn.cursor() as cur:
        cur.execute('select distinct cardmarket_product_id from public.card_variants where cardmarket_product_id is not null')
        wanted = {r[0] for r in cur}
        if not wanted:
            sys.exit('Noch kein Katalog vorhanden, zuerst "catalog" ausführen.')
        cur.execute(f"create temp table neu (product_id int primary key, {', '.join(c + ' int' for c in COLUMNS)}) on commit drop")
        found = 0
        with cur.copy(f"copy neu (product_id, {', '.join(COLUMNS)}) from stdin") as copy:
            for p in guide['priceGuides']:
                if p['idProduct'] in wanted:
                    copy.write_row([p['idProduct'], *(cents(p.get(f)) for f in FIELDS)])
                    found += 1
        # Verglichen wird mit dem letzten Stand vor diesem Tag. So bleibt ein zweiter
        # Lauf am selben Tag folgenlos.
        cur.execute('delete from public.price_history where day = %s', [day])
        cur.execute('''
            insert into public.price_history (product_id, day, trend, low, trend_foil, low_foil, price, price_foil)
            select n.product_id, %s, n.trend, n.low, n.trend_foil, n.low_foil, n.price, n.price_foil
            from (select *, public.plausible_price(trend, avg30) as price,
                         public.plausible_price(trend_foil, avg30_foil) as price_foil from neu) n
            left join lateral (select * from public.price_history h where h.product_id = n.product_id
                               order by h.day desc limit 1) h on true
            where h.product_id is null
               or (h.trend, h.low, h.trend_foil, h.low_foil, h.price, h.price_foil)
                  is distinct from (n.trend, n.low, n.trend_foil, n.low_foil, n.price, n.price_foil)''', [day])
        changed = cur.rowcount
        cur.execute(f'''
            insert into public.prices_current (product_id, day, {', '.join(COLUMNS)})
            select product_id, %s, {', '.join(COLUMNS)} from neu
            on conflict (product_id) do update set day = excluded.day,
              {', '.join(f'{c} = excluded.{c}' for c in COLUMNS)}''', [day])
        cur.execute('''
            insert into public.price_imports (day, source_time, products, changed) values (%s, %s, %s, %s)
            on conflict (day) do update set source_time = excluded.source_time, products = excluded.products,
              changed = excluded.changed, imported_at = now()''', [day, source_time, found, changed])
        cur.execute('''
            delete from public.price_history h
            where h.day < %s
              and exists (select 1 from public.price_history n
                          where n.product_id = h.product_id and n.day > h.day
                            and n.day < (date_trunc('week', h.day) + interval '7 days')::date)
              and not exists (select 1 from public.collection_items i
                              join public.card_variants v using (card_id, variant_key)
                              where v.cardmarket_product_id = h.product_id)''',
                    [day - dt.timedelta(days=KEEP_DAILY_DAYS)])
        thinned = cur.rowcount
    size = conn.execute('select pg_database_size(current_database()) / 1048576').fetchone()[0]
    print(f'Preise vom {day}: {found} von {len(wanted)} Produkten, {changed} geändert, '
          f'{thinned} alte Werte ausgedünnt, Datenbank {size} MB')


# --- Sicherung ---------------------------------------------------------------

def backup(conn):
    made = conn.execute('select public.make_backups()').fetchone()[0]
    conn.commit()
    print(f'{made} geänderte Sammlungen gesichert')


if __name__ == '__main__':
    commands = {'migrate': migrate, 'catalog': catalog, 'prices': prices, 'backup': backup}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        sys.exit(__doc__)
    with connect() as connection:
        commands[sys.argv[1]](connection)
