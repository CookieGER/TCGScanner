"""Hält Katalog und Preise in der Datenbank aktuell.

  python sync.py migrate   Datenbankschema anlegen oder ergänzen
  python sync.py catalog   neue Karten von TCGdex holen, alte reihum auffrischen
  python sync.py lorcana   Lorcana-Karten samt Deckregeln von LorcanaJSON übernehmen
  python sync.py magic     Magic-Karten samt Deckregeln von Scryfall übernehmen (im Zeitplan nur montags)
  python sync.py ygo       Yu-Gi-Oh!-Karten samt Deckregeln von YGOPRODeck übernehmen (im Zeitplan nur montags)
  python sync.py pictures  fehlende Kartenbilder von Yu-Gi-Oh! und Pokémon-Promos ablegen, braucht SUPABASE_URL und SUPABASE_SECRET_KEY
  python sync.py rules     Angaben für den Deckbau (Regelname, Formate) auffrischen
  python sync.py products  Produktnamen von Cardmarket für Wants-Listen auffrischen
  python sync.py prices    Cardmarket-Preise des Tages speichern
  python sync.py sealed    versiegelte Produkte mit Preis von Cardmarket übernehmen
  python sync.py backup    geänderte Sammlungen in der Datenbank sichern
  python sync.py compact   Tabellen einmalig dicht packen
  python sync.py alerts    Preisalarme ermitteln und als Mitteilung verschicken
  python sync.py requests  neue Freundschaftsanfragen und Tauschvorschläge als Mitteilung verschicken

Zugang über DATABASE_URL und optional DATABASE_PASSWORD (ersetzt das Passwort in der URL).
"""
import base64
import datetime as dt
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import psycopg
import psycopg.rows
from PIL import Image

import lorcana as lorcana_data
import magic as magic_data
import sealed as sealed_data
import ygo as ygo_data

API = os.environ.get('TCGDEX_URL', 'https://api.tcgdex.net/v2')
ASSETS = 'https://assets.tcgdex.net'
PRICE_FILES = os.environ.get('PRICE_FILE_URL', 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_{}.json')
# Nummer bei Cardmarket und wie viele Produkte die Datei mindestens haben muss.
PRICE_GAMES = {'pokemon': (6, 50000), 'lorcana': (19, 2500), 'magic': (1, 90000), 'yugioh': (3, 60000)}
# Bei Spielen mit sehr vielen Karten entsteht ein Preisverlauf nur für Karten in Sammlungen und Wunschlisten.
# Aktuelle Preise gibt es für alle. Sonst reicht der kostenlose Platz der Datenbank nicht.
OWNED_HISTORY = ['magic', 'yugioh']
YGO = os.environ.get('YGO_URL', 'https://db.ygoprodeck.com/api/v7')
YGO_NAMES = os.environ.get('YGO_NAMES_URL', 'https://dawnbrandbots.github.io/yaml-yugi/cards.json')
YGO_PICTURES = os.environ.get('YGO_PICTURES_URL', 'https://images.ygoprodeck.com/images/cards')
SUPABASE = os.environ.get('SUPABASE_URL', '')
PICTURE_MINUTES = 30
PICTURE_LIMIT = 900_000_000   # Supabase erlaubt gratis 1 GB
SCRYFALL = os.environ.get('SCRYFALL_URL', 'https://api.scryfall.com')
PRODUCT_FILE = os.environ.get(
    'PRODUCT_FILE_URL',
    'https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_{}.json')
SEALED_FILE = os.environ.get(
    'SEALED_FILE_URL',
    'https://downloads.s3.cardmarket.com/productCatalog/productList/products_nonsingles_{}.json')
# So viele Produkte müssen je Spiel mindestens übrig bleiben, sonst wirkt die Liste unvollständig.
SEALED_LEAST = {'pokemon': 3500, 'lorcana': 120, 'magic': 2500, 'yugioh': 1800}
LORCANA = os.environ.get('LORCANA_URL', 'https://lorcanajson.org/files/current/{}/allCards.json')
MIGRATIONS = Path(__file__).resolve().parents[2] / 'supabase' / 'migrations'
JA_SETS = json.loads((Path(__file__).parent / 'ja_sets.json').read_text('utf-8'))
# Von Hand geprüft: Bilder und deutsche Drucke, die TCGdex fehlen (README, „Fehlende Pokémon-Karten und Bilder“).
GAPS = json.loads((Path(__file__).parent / 'luecken.json').read_text('utf-8'))
JA = 'ja:'               # Präfix, weil sich japanische Set-IDs mit internationalen überschneiden (neo1)
REFRESH_PER_RUN = 2500   # bei täglichem Lauf ist jede Karte nach etwa zwei Wochen wieder dran
KEEP_DAILY_DAYS = 30     # danach ein Wert pro Woche, außer für Karten in einer Sammlung


def get_json(url, tries=5, body=None):
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'tcg-catalog-sync', 'Accept': 'application/json', 'Content-Type': 'application/json'},
                                         data=json.dumps(body).encode() if body else None)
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

def outdated(conn):
    """Fehlen der Datenbank noch Migrationen? Gleich nach einem Merge ist das normal, daten.yml spielt sie ein."""
    done = {r[0] for r in conn.execute('select name from sync.migrations')}
    conn.commit()
    return sorted(f.name for f in MIGRATIONS.glob('*.sql') if f.name not in done)


def migrate(conn):
    conn.execute('create schema if not exists sync')
    conn.execute('create table if not exists sync.migrations (name text primary key, applied_at timestamptz default now())')
    done = {r[0] for r in conn.execute('select name from sync.migrations')}
    for f in sorted(MIGRATIONS.glob('*.sql')):
        if f.name not in done:
            conn.execute(f.read_text('utf-8'))
            conn.execute('insert into sync.migrations (name) values (%s)', [f.name])
            print('Schema ergänzt:', f.name)
    if not conn.execute('select 1 from sync.push_keys').fetchone():
        conn.execute('insert into sync.push_keys (public_key, private_key) values (%s, %s)', new_push_keys())
        print('Schlüssel für Mitteilungen angelegt')
    conn.commit()


def new_push_keys():
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
    key = ec.generate_private_key(ec.SECP256R1())
    raw = key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint), key.private_numbers().private_value.to_bytes(32, 'big')
    return [base64.urlsafe_b64encode(b).rstrip(b'=').decode() for b in raw]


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

    # Manchmal steht die Nummer nur an einer Ausführung, obwohl Cardmarket mehrere darunter führt:
    # die unbegrenzte Auflage bei der ersten, einfache Reverse-Karten bei der normalen Karte.
    def plain(i):
        v = variants[i]
        return not v.get('foil') and (v.get('subtype') or 'unbegrenzt') == 'unbegrenzt' and (v.get('size') or '').lower() != 'jumbo'

    known = [(i, p) for i, p in enumerate(products) if p and plain(i) and set(variants[i].get('stamp') or []) <= {'1. Auflage'}]
    for i, v in enumerate(variants):
        if not products[i] and plain(i) and not v.get('stamp'):
            same = [p for k, p in known if finishes[k] == finishes[i]] \
                or [p for k, p in known if finishes[i] == 'reverse' and not variants[k].get('stamp')]
            products[i] = same[0] if same else None

    out = []
    for i, v in enumerate(variants):
        foil = finishes[i] == 'reverse'
        sharing = {f == 'reverse' for f, p in zip(finishes, products) if p == products[i]}
        out.append((card['id'], keys[i], finishes[i], v.get('subtype'), v.get('stamp') or [], v.get('foil'),
                    v.get('size'), products[i], 'foil' if foil else 'main', len(sharing) == 1))
    return out


# Die englische und die japanische Abfrage liefern englische Begriffe, die deutsche übersetzte.
# In der Datenbank stehen einheitlich die deutschen, sonst passt die Sortierung der Ausführungen nicht.
WORDS = {
    'standard': 'Standard', 'jumbo': 'Jumbo',
    'unlimited': 'unbegrenzt', 'shadowless': 'schattenlos', '1999-2000-copyright': 'Copyright 1999-2000',
    'no-e-reader': 'Kein e-Reader', 'no-rarity': 'ohne Seltenheitssymbol',
    'cosmos': 'Kosmos', 'pokeball': 'Pokéball', 'masterball': 'Meisterball', 'energy': 'Energie', 'gold': 'Gold',
    'rainbow': 'Rainbow', 'galaxy': 'Galaxie', 'loveball': 'Sympaball', 'quickball': 'Flottball',
    'duskball': 'Finsterball', 'friendball': 'Freundesball', 'team-rocket': 'Team Rocket',
    '1st-edition': '1. Auflage', '1st edition': '1. Auflage', 'set-logo': 'Set-Logo', 'staff': 'Mitarbeiter',
    'pre-release': 'Vorveröffentlichung', 'snowflake': 'Schneeflocke', '25th-celebration': '25. Jubiläum',
    'professor-program': 'Professorenprogramm', 'national-championships': 'Nationale Meisterschaften',
    'pokemon': 'Pokémon', 'trainer': 'Trainer',
    'grass': 'Pflanze', 'fire': 'Feuer', 'water': 'Wasser', 'lightning': 'Elektro', 'psychic': 'Psycho',
    'fighting': 'Kampf', 'darkness': 'Unlicht', 'metal': 'Metall', 'dragon': 'Drache', 'fairy': 'Fee', 'colorless': 'Farblos',
    'none': 'Keine', 'common': 'Häufig', 'uncommon': 'Ungewöhnlich', 'rare': 'Selten', 'ultra rare': 'Ultra Selten',
    'double rare': 'Doppelselten', 'holo rare': 'Holografisch Selten', 'illustration rare': 'Selten, Illustration',
    'special illustration rare': 'Selten, besondere Illustration', 'secret rare': 'Versteckt Selten',
    'hyper rare': 'Hyperselten', 'mega hyper rare': 'Mega Hyper Selten', 'rare holo': 'Selten, Holografisch',
    'ace spec rare': 'ASS-KLASSE', 'radiant rare': 'Selten, Strahlend', 'black white rare': 'Schwarz-Weiß Selten',
}


def german(word):
    return WORDS.get(word.lower(), word) if word else word


def in_german(card):
    """Übersetzt die festen Begriffe einer englisch oder japanisch abgefragten Karte."""
    return card | {
        'category': german(card.get('category')), 'rarity': german(card.get('rarity')),
        'types': [german(t) for t in card.get('types') or []],
        'variants_detailed': [v | {'size': german(v.get('size')), 'foil': german(v.get('foil')),
                                   'subtype': german(v.get('subtype')), 'stamp': [german(t) for t in v.get('stamp') or []]}
                              for v in card.get('variants_detailed') or []]}


# Scrydex antwortet auch ohne Bild mit Status 200 und schickt dann diese Kartenrückseite. Erkennbar an der Größe.
SCRYDEX_BLANK = (275368, 368235)   # internationale und japanische Rückseite


def exists(url):
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, method='HEAD', headers={'User-Agent': 'tcg-catalog-sync'}), timeout=30) as r:
                return 'scrydex' not in url or r.headers.get('Content-Length') not in map(str, SCRYDEX_BLANK)
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return False
        except OSError:
            pass
        time.sleep(2 ** attempt)
    return False


def fetch_card(job):
    """job = (Sprache, ID bei TCGdex, Serie). Liefert die Karte oder den Fehler."""
    lang, card_id, series = job
    try:
        card = get_json(f"{API}/{lang}/cards/{urllib.parse.quote(card_id, safe='')}")
    except RuntimeError as e:
        return e
    if f'{lang}:{card_id}' in GAPS['broken']:
        card['image'] = None
    if not card.get('image'):
        # Viele Bilder, vor allem japanische und die neuer Promos, liegen bei TCGdex, ohne an der Karte zu stehen.
        def unlisted(lang):
            guess = f"{ASSETS}/{lang}/{series}/{urllib.parse.quote(card['set']['id'])}/{urllib.parse.quote(card['localId'])}"
            return guess if exists(guess + '/low.webp') else None
        card['image'] = unlisted(lang)
        if lang == 'de':
            card['image_en'] = unlisted('en')
        elif lang == 'en':
            card['image'] = card['image'] or unlisted('de')
    return (card if lang == 'de' else in_german(card)) | {'lang': lang}


def fetch_set(set_id, hidden_cards=None, lang='de'):
    quoted = urllib.parse.quote(set_id, safe='')
    if hidden_cards is None:
        return get_json(f'{API}/{lang}/sets/{quoted}')
    # Eckdaten aus dem englischen Set, der deutsche Name steht an den Karten.
    first = get_json(f"{API}/de/cards/{urllib.parse.quote(hidden_cards[0], safe='')}")
    return get_json(f'{API}/en/sets/{quoted}') | {
        'name': first['set']['name'], 'cards': [{'id': i} for i in hidden_cards]}


def german_sets(pool):
    overview = [s['id'] for s in get_json(f'{API}/de/sets')]
    listed = [c['id'] for c in get_json(f'{API}/de/cards')]
    # Einige alte Sets (POP-Serien, Trainer Kits) fehlen in der deutschen Set-Liste.
    hidden = {}
    for i in listed:
        hidden.setdefault(i.rsplit('-', 1)[0], []).append(i)
    hidden = {s: ids for s, ids in hidden.items() if s not in overview}
    sets = list(pool.map(lambda i: fetch_set(i, hidden.get(i)), overview + list(hidden)))
    # Karten aus dem Handyspiel TCG Pocket gibt es nicht gedruckt.
    pocket = {s['id'] for s in sets if s['serie']['id'] == 'tcgp'}
    sets = [s for s in sets if s['serie']['id'] != 'tcgp']
    missing = set(listed) - {c['id'] for s in sets for c in s['cards']} - {
        i for i in listed if i.rsplit('-', 1)[0] in pocket}
    if missing:
        print(f'{len(missing)} Karten ohne Set übersprungen, z. B. {min(missing)}')
    return sets


def foreign_sets(pool, lang):
    """Englische oder japanische Sets. Sets, zu denen TCGdex noch keine Karten hat, bleiben weg."""
    ids = [s['id'] for s in get_json(f'{API}/{lang}/sets')]
    sets = pool.map(lambda i: fetch_set(i, lang=lang), ids)
    return [s for s in sets if s['serie']['id'] != 'tcgp' and s['cards']]


def catalog(conn):
    with ThreadPoolExecutor(8) as pool:
        de, en, ja = german_sets(pool), foreign_sets(pool, 'en'), foreign_sets(pool, 'ja')
        jobs = {}   # ID in der Datenbank -> (Sprache, ID bei TCGdex, Serie)
        for lang, sets, prefix in (('de', de, ''), ('en', en, ''), ('ja', ja, JA)):
            for s in sets:
                for c in s['cards']:
                    jobs.setdefault(prefix + c['id'], (lang, c['id'], s['serie']['id']))
        count = {lang: sum(j[0] == lang for j in jobs.values()) for lang in ('de', 'en', 'ja')}
        if len(de) < 100 or count['de'] < 15000 or count['en'] < 1000 or count['ja'] < 10000:
            sys.exit(f'Katalog wirkt unvollständig ({len(de)} deutsche Sets, Karten {count}), Abbruch.')
        store_sets(conn, de, en, ja)

        own = own_pictures(conn)
        # Verzeichnete Bilder, die es bei TCGdex nicht gibt. Ohne Adresse kommt das Bild aus einer anderen Quelle.
        broken = {lang: [i if lang == 'ja' else i[3:] for i in GAPS['broken'] if i.startswith(lang + ':')] for lang in ('de', 'en', 'ja')}
        for lang, ids in broken.items():
            conn.execute('update public.card_texts set image_url = null where lang = %s and card_id = any(%s) and image_url like %s',
                         [lang, ids, f'{ASSETS}/{lang}/%'])
        checked = dict(conn.execute('select id, checked_at from public.cards').fetchall())
        stored = set(conn.execute('select card_id, lang from public.card_texts').fetchall())
        conn.commit()
        # Neu ist auch eine bisher nur englische Karte, die es jetzt auf Deutsch gibt.
        new = [i for i, job in jobs.items() if (i, job[0]) not in stored]
        known = sorted((i for i, job in jobs.items() if (i, job[0]) in stored), key=checked.get)
        todo = new + known[:max(0, REFRESH_PER_RUN - len(new))]
        # Karten ohne Bild jeden Tag noch einmal, bei neuen Promos kommt es oft erst nach Wochen. Japanische wären zu viele,
        # und bei älteren Reihen aus luecken.json genügt der normale Turnus.
        due = set(todo)
        todo += [r[0] for r in conn.execute('''select distinct t.card_id from public.card_texts t join public.cards c on c.id = t.card_id
            join public.sets s on s.id = c.set_id where s.game_id = 'pokemon' and t.lang in ('de', 'en') and coalesce(t.image_url, 'pkm:') like 'pkm:%%' and t.card_id <> all(%s)''', [
                [i for i in GAPS['pictures'] if i not in broken['de'] + broken['en']]]) if r[0] in jobs and r[0] not in due]
        conn.commit()
        # Namen vor den japanischen Karten, deren deutsche Bezeichnung daraus entsteht.
        todo.sort(key=lambda i: jobs[i][0] == 'ja')
        english = {c['id']: c for c in get_json(f'{API}/en/cards') if c['id'] in jobs}
        for i in broken['en']:
            english.get(i, {}).pop('image', None)
        products = {p['idProduct']: re.sub(r'\s*[\[(].*$', '', p['name']) for p in get_json(PRODUCT_FILE.format(PRICE_GAMES['pokemon'][0]))['products']}
        failed, names = [], None
        for lang_ja in (False, True):
            part = [i for i in todo if (jobs[i][0] == 'ja') == lang_ja]
            if lang_ja:
                names = german_names(conn)
            for start in range(0, len(part), 500):
                batch = list(pool.map(lambda i: fetch_card(jobs[i]), part[start:start + 500]))
                failed += [str(c) for c in batch if isinstance(c, Exception)]
                for c in batch:
                    if not isinstance(c, Exception) and c.get('image_en') and c['id'] in english and not english[c['id']].get('image'):
                        english[c['id']]['image'] = c['image_en']
                store_cards(conn, [c for c in batch if not isinstance(c, Exception)], english, products, names, own)
                print(f"{'Japanisch: ' if lang_ja else ''}{min(start + 500, len(part))} von {len(part)} Karten", flush=True)
            if not lang_ja:
                store_english(conn, english)
                store_missing_german(conn, [i for i, job in jobs.items() if job[0] == 'en'], own)
    print(f"Katalog: {len(de)} deutsche, {len(en)} englische, {len(ja)} japanische Sets. "
          f"Karten: {count['de']} deutsch, {count['en']} nur englisch, {count['ja']} japanisch, davon {len(new)} neu")
    if failed:
        # Der nächste Lauf versucht sie erneut, weil sie in der Datenbank noch fehlen.
        print(f'{len(failed)} Karten nicht abrufbar, z. B. {failed[0]}')
        if len(failed) > len(todo) * 0.02:
            sys.exit(1)


JA_SERIES = {
    'PMCG': 'Klassik (1996–1999)', 'neo': 'Neo', 'VS': 'VS und web', 'web': 'VS und web', 'e': 'e-Card', 'ADV': 'EX (ADV)', 'PCG': 'EX (PCG)',
    'L': 'HeartGold & SoulSilver', 'BW': 'Schwarz & Weiß', 'XY': 'XY', 'XYb': 'XY BREAK', 'SM': 'Sonne & Mond',
    'S': 'Schwert & Schild', 'SV': 'Karmesin & Purpur', 'M': 'Mega-Entwicklung',
}


def store_sets(conn, de, en, ja):
    german = {s['id'] for s in de}
    rows = [(s, s['id'], (s.get('abbreviation') or {}).get('official')) for s in de + [s for s in en if s['id'] not in german]]
    # Auf japanischen Karten steht das Set-Kürzel selbst (SV2a).
    rows += [(s, JA + s['id'], s['id']) for s in ja]
    texts = [(s['id'], lang, s['name'], s['serie']['name'], s.get('logo'), []) for lang, sets in (('de', de), ('en', en)) for s in sets]
    texts += [(JA + s['id'], 'ja', JA_SETS.get(s['id'], s['name']), JA_SERIES.get(s['serie']['id'], s['serie']['name']), s.get('logo'), [s['name']]) for s in ja]
    with conn.transaction(), conn.cursor() as cur:
        upsert(cur, 'sets', ['id'],
               ['id', 'game_id', 'series_id', 'abbreviation', 'release_date', 'official_count', 'total_count'],
               [(i, 'pokemon', s['serie']['id'], short, s.get('releaseDate'),
                 # Promo-Reihen haben keine Gesamtzahl.
                 s['cardCount'].get('official') or None, s['cardCount'].get('total')) for s, i, short in rows])
        upsert(cur, 'set_texts', ['set_id', 'lang'], ['set_id', 'lang', 'name', 'series_name', 'logo_url', 'other_names'], texts)


def german_names(conn):
    """Deutsche Namen zum Nachschlagen: nach englischem Kartennamen und nach Pokédex-Nummer."""
    by_english = dict(conn.execute('''
        select e.name, mode() within group (order by d.name) from public.card_texts e
        join public.card_texts d on d.card_id = e.card_id and d.lang = 'de' where e.lang = 'en' group by e.name''').fetchall())
    by_dex = dict(conn.execute('''
        select distinct on (dex) dex, name from (
          select c.dex_ids[1] as dex, t.name, count(*) as n from public.cards c
          join public.card_texts t on t.card_id = c.id and t.lang = 'de'
          where cardinality(c.dex_ids) = 1 and t.name !~ '[ -]' group by 1, 2) q
        order by dex, n desc, name''').fetchall())
    conn.commit()
    return by_english, by_dex


def other_names(card, products, names):
    """Deutscher und englischer Name einer japanischen Karte, soweit bekannt."""
    by_english, by_dex = names
    ids = [product_of(v) for v in card['variants_detailed']] + [product_of(card)]
    english = next((products[i] for i in ids if i in products), None)
    # Cardmarket hängt bei manchen Trainern die abgebildete Figur an: Boss's Orders - Ghetsis
    german = by_english.get(english) or by_english.get((english or '').split(' - ')[0])
    if not german and not english and len(card.get('dexId') or []) == 1:
        german = by_dex.get(card['dexId'][0])
        suffix = re.search(r'(?:ex|EX|GX|VMAX|VSTAR|V)$', card['name'])
        if german and suffix:
            german += ' ' + suffix[0]
    return [n for n in dict.fromkeys([german, english]) if n]


def store_english(conn, english):
    """Englische Zeile zu allen Karten, die es auch auf Deutsch gibt. Name und Bild reichen dafür aus der Kartenliste."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute('create temp table liste (id text primary key, name text, image text) on commit drop')
        with cur.copy('copy liste from stdin') as copy:
            for c in english.values():
                copy.write_row([c['id'], c['name'], c.get('image')])
        cur.execute('''
            insert into public.card_texts as t (card_id, lang, name, category, rarity, types, image_url, other_names)
            select l.id, 'en', l.name, d.category, d.rarity, d.types, coalesce(l.image, d.image_url),
                   array_remove(array[d.name], l.name)
            from liste l join public.card_texts d on d.card_id = l.id and d.lang = 'de'
            on conflict (card_id, lang) do update set name = excluded.name, category = excluded.category,
              rarity = excluded.rarity, types = excluded.types, other_names = excluded.other_names,
              -- Ein nicht verzeichnetes englisches Bild kennt nur der Lauf, der es gefunden hat.
              image_url = case when t.image_url like %(en)s and excluded.image_url not like %(en)s then t.image_url else excluded.image_url end
            where (t.name, t.category, t.rarity, t.types, t.other_names) is distinct from
              (excluded.name, excluded.category, excluded.rarity, excluded.types, excluded.other_names)
              or t.image_url is distinct from excluded.image_url and not coalesce(t.image_url like %(en)s and excluded.image_url not like %(en)s, false)''',
                    {'en': ASSETS + '/en/%'})
        cur.execute('''
            update public.card_texts d set other_names = array_remove(array[l.name], d.name)
            from liste l where d.card_id = l.id and d.lang = 'de' and d.other_names is distinct from array_remove(array[l.name], d.name)''')


# TCGdex trägt die deutschen Fassungen neuer Promos oft erst Monate später nach. Bei älteren Reihen ist die Lücke
# meist echt, dort gab es die Karte nie auf Deutsch. Belegte Ausnahmen stehen in luecken.json.
GERMAN_BEHIND = ['mep']
# Vom Kartenbild abgelesen, wo der erschlossene Name fehlt oder falsch wäre. None: gibt es nur auf Englisch.
GERMAN_NAMES = {'mep-120': 'Feierliche Fanfare', 'mep-028': None} | GAPS['german']


def store_missing_german(conn, only_english, own={}):
    """Deutsche Zeile für Promos, die TCGdex bisher nur englisch führt. Den Namen verraten andere Drucke, sonst
    die Pokédex-Nummer. Sobald TCGdex die deutsche Karte hat, ersetzt sie diese Zeile."""
    by_english, by_dex = german_names(conn)
    rows, sets = [], GERMAN_BEHIND + sorted({i.rsplit('-', 1)[0] for i in GAPS['german']})
    for card_id, number, dex, name, *rest in conn.execute('''
            select c.id, c.number, c.dex_ids, t.name, t.category, t.rarity, t.types, t.image_url from public.cards c
            join public.card_texts t on t.card_id = c.id and t.lang = 'en'
            where (c.set_id = any(%s) or c.id = any(%s)) and c.id = any(%s)''', [GERMAN_BEHIND, list(GAPS['german']), only_english]).fetchall():
        *fixed, image = rest
        if card_id in own and not own[card_id].startswith('en-'):
            image = 'pkm:' + own[card_id]
        elif card_id not in GAPS['pictures'] and '/en/' in (image or '') and exists(image.replace('/en/', '/de/') + '/low.webp'):
            image = image.replace('/en/', '/de/')
        german = GERMAN_NAMES[card_id] if card_id in GERMAN_NAMES else \
            by_english.get(name) or (by_dex.get(dex[0]) if len(dex) == 1 and ' ' not in name else None)
        if german and (number.isdigit() or card_id in GAPS['german']):
            rows.append((card_id, 'de', german, *fixed, image, [name] if name != german else []))
    with conn.transaction(), conn.cursor() as cur:
        upsert(cur, 'card_texts', ['card_id', 'lang'], ['card_id', 'lang', 'name', 'category', 'rarity', 'types', 'image_url', 'other_names'], rows)
        # Manche Trainer Kits fehlen TCGdex auf Deutsch ganz. Die Reihe heißt bei den vorhandenen ebenfalls „Trainer kits“.
        cur.executemany('''insert into public.set_texts (set_id, lang, name, series_name, logo_url, other_names)
            select set_id, 'de', %s, series_name, logo_url, array[name] from public.set_texts where set_id = %s and lang = 'en'
            on conflict (set_id, lang) do nothing''', [(name, i) for i, name in GAPS['sets'].items()])
        # Die Gesamtzahl der Reihe muss dazu passen, sonst stimmt der Fortschritt nicht.
        cur.execute('''update public.set_texts t set total_count = n.n from (
                select c.set_id, x.lang, count(*) as n from public.cards c join public.card_texts x on x.card_id = c.id
                where c.set_id = any(%s) group by 1, 2) n
            where t.set_id = n.set_id and t.lang = n.lang and t.total_count is distinct from n.n''', [sets])
    if rows:
        print(f'{len(rows)} Karten führt TCGdex nur englisch, der deutsche Name ist erschlossen')


def store_cards(conn, cards, english, products, names, own={}):
    now = dt.datetime.now(dt.timezone.utc)
    rows, texts, variants = [], [], []
    for c in cards:
        prefix = JA if c['lang'] == 'ja' else ''
        c = c | {'id': prefix + c['id']}
        digits = re.search(r'\d+', c['localId'])
        rows.append((c['id'], prefix + c['set']['id'], c['localId'], int(digits[0]) if digits else None,
                     c.get('dexId') or [], to_int(c.get('hp')), c.get('illustrator'), now))
        image = c.get('image') or english.get(c['id'], {}).get('image') or c.get('image_en') or (f"pkm:{own[c['id']]}" if c['id'] in own else None)
        others = other_names(c, products, names) if prefix else \
            [n for n in [english.get(c['id'], {}).get('name')] if n and n != c['name']]
        texts.append((c['id'], c['lang'], c['name'], c.get('category'), c.get('rarity'), c.get('types') or [], image, others))
        variants += variants_of(c)
    with conn.transaction(), conn.cursor() as cur:
        upsert(cur, 'cards', ['id'],
               ['id', 'set_id', 'number', 'sort_number', 'dex_ids', 'hp', 'illustrator', 'checked_at'], rows)
        upsert(cur, 'card_texts', ['card_id', 'lang'],
               ['card_id', 'lang', 'name', 'category', 'rarity', 'types', 'image_url', 'other_names'], texts)
        upsert(cur, 'card_variants', ['card_id', 'variant_key'],
               ['card_id', 'variant_key', 'finish', 'subtype', 'stamps', 'foil', 'size',
                'cardmarket_product_id', 'price_column', 'single_finish'], variants)


# --- Lorcana ----------------------------------------------------------------

def lorcana(conn):
    """Zwei Dateien enthalten alles, deshalb wird jeden Tag der ganze Katalog aufgefrischt."""
    german, english = (get_json(LORCANA.format(lang)) for lang in ('de', 'en'))
    if len(german['cards']) < 3000 or len(english['cards']) < 3000:
        sys.exit(f"Lorcana wirkt unvollständig ({len(german['cards'])} deutsche Karten), Abbruch.")
    *parts, skipped = lorcana_data.rows(german, english)
    new = store_catalog(conn, *parts)
    with conn.transaction(), conn.cursor() as cur:
        upsert_changed(cur, 'foil_masks', ['card_id', 'lang'], ['card_id', 'lang', 'url'], lorcana_data.foil_masks(german, english, {c[0] for c in parts[2]}))
    print(f'Lorcana: {len(parts[0])} Sets, {len(parts[2])} Karten, {new} neu oder geändert' + (f". Übersprungen: {', '.join(skipped)}" if skipped else ''))


# --- Magic ------------------------------------------------------------------

def magic(conn):
    """Die Massendatei hat über 200 MB, und neue Sets stehen Wochen vorher darin. Einmal pro Woche genügt."""
    if only_mondays(conn, 'magic'):
        return print('Magic wird montags aufgefrischt.')
    parts = magic_data.rows(scryfall_cards(), get_json(f'{SCRYFALL}/sets')['data'])
    if len(parts[2]) < 95000:
        sys.exit(f'Magic wirkt unvollständig ({len(parts[2])} Karten), Abbruch.')
    print(f'Magic: {len(parts[0])} Sets, {len(parts[2])} Karten, {store_catalog(conn, *parts)} neu oder geändert')


def only_mondays(conn, game):
    return os.environ.get('GITHUB_EVENT_NAME') == 'schedule' and dt.date.today().weekday() != 0 \
        and conn.execute('select exists (select 1 from public.sets where game_id = %s)', [game]).fetchone()[0]


# --- Yu-Gi-Oh! ----------------------------------------------------------------

def ygo(conn):
    if only_mondays(conn, 'yugioh'):
        return print('Yu-Gi-Oh! wird montags aufgefrischt.')
    number, least = PRICE_GAMES['yugioh']
    products = get_json(PRODUCT_FILE.format(number))['products']
    guide = get_json(PRICE_FILES.format(number))['priceGuides']
    cards = get_json(f'{YGO}/cardinfo.php?misc=yes')['data']
    german = ygo_data.german_names(cards, get_json(f'{YGO}/cardinfo.php?language=de')['data'], get_json(YGO_NAMES))
    if min(len(products), len(guide)) < least or len(cards) < 14000 or len(german) < 13500:
        sys.exit(f'Yu-Gi-Oh! wirkt unvollständig ({len(cards)} Karten, {len(german)} deutsche Namen), Abbruch.')
    parts = ygo_data.rows(cards, german, get_json(f'{YGO}/cardsets.php'), products, guide)
    print(f'Yu-Gi-Oh!: {len(parts[0])} Sets, {len(parts[2])} Karten, {sum(v[7] is not None for v in parts[4])} von '
          f'{len(parts[4])} Ausführungen mit Preis, {store_catalog(conn, *parts)} neu oder geändert')


def store_picture(secret, path, source, width, quality=70):
    """Holt ein Bild, verkleinert es und legt es im geschützten Bereich „karten“ ab."""
    with urllib.request.urlopen(urllib.request.Request(source, headers={'User-Agent': 'tcg-catalog-sync'}), timeout=60) as r:
        data = r.read()
    if 'scrydex' in source and len(data) in SCRYDEX_BLANK:
        raise urllib.error.HTTPError(source, 404, 'nur Kartenrückseite', None, None)
    image = Image.open(io.BytesIO(data))
    if image.mode != 'RGB':   # durchsichtige Ecken würden sonst schwarz
        image = image.convert('RGBA')
        image = Image.alpha_composite(Image.new('RGBA', image.size, 'white'), image).convert('RGB')
    out, width = io.BytesIO(), min(width, image.width)
    image.resize((width, round(image.height * width / image.width)), Image.LANCZOS).save(out, 'WEBP', quality=quality)
    req = urllib.request.Request(f'{SUPABASE}/storage/v1/object/karten/{path}', data=out.getvalue(), method='POST', headers={
        'apikey': secret, 'Authorization': f'Bearer {secret}', 'Content-Type': 'image/webp', 'x-upsert': 'true',
        'Cache-Control': 'max-age=31536000', 'User-Agent': 'tcg-catalog-sync'})
    urllib.request.urlopen(req, timeout=60).close()


def pictures(conn):
    """Legt fehlende Yu-Gi-Oh!-Bilder verkleinert im geschützten Speicher ab. YGOPRODeck erlaubt kein Verlinken und möchte,
    dass jedes Bild nur einmal geholt wird. Was in einem Lauf nicht fertig wird, folgt im nächsten."""
    secret = (os.environ.get('SUPABASE_SECRET_KEY') or '').strip()
    if not secret:
        return print('::notice::SUPABASE_SECRET_KEY fehlt, Yu-Gi-Oh! und manche Promos bleiben ohne Kartenbilder.')
    if not conn.execute('''select exists (select 1 from storage.buckets where id = 'karten') and exists (select 1 from pg_policies
            where schemaname = 'storage' and policyname = 'kartenbilder lesen')''').fetchone()[0]:
        sys.exit('Die Ablage "karten" ist nicht eingerichtet (siehe Migration 0018), Abbruch.')
    promo_pictures(conn, secret)
    wanted = {r[0][4:] for r in conn.execute("select distinct image_url from public.card_texts where image_url like 'ygo:%'")} | set(ygo_data.OVERFRAME_PICTURES)
    stored = {r[0][4:-5] for r in conn.execute("select name from storage.objects where bucket_id = 'karten' and name like 'ygo/%'")}
    conn.commit()
    todo, end, failed = sorted(wanted - stored, key=lambda n: (n.isdigit(), int(n) if n.isdigit() else 0), reverse=True), time.monotonic() + PICTURE_MINUTES * 60, []
    pace, turn = threading.Lock(), [time.monotonic()]

    def copy(number):
        own = number in ygo_data.OVERFRAME_PICTURES
        with pace:   # höchstens zehn Bilder je Sekunde, bei Yugipedia eins
            turn[0] = max(turn[0] + (1.1 if own else .1), time.monotonic())
            wait = turn[0] - time.monotonic()
        time.sleep(wait)
        if time.monotonic() > end or len(failed) >= 50:
            return False
        try:
            store_picture(secret, f'ygo/{number}.webp', ygo_data.overframe_url(number) if own else f'{YGO_PICTURES}/{number}.jpg', 360)
            return True
        except (OSError, ValueError) as e:
            failed.append(f'{number}: {e}')
            return False

    with ThreadPoolExecutor(12) as pool:
        done = sum(pool.map(copy, todo))
    print(f'Kartenbilder: {done} neu abgelegt, {len(todo) - done} fehlen noch')
    if failed:
        print(f'::warning::{len(failed)} Bilder ließen sich nicht ablegen, zum Beispiel {failed[0]}')


# --- Eigene Bilder für Pokémon --------------------------------------------------

# Neue Promos stehen bei TCGdex oft monatelang ohne Bild. Limitless hat sie meist auch auf Deutsch, Scrydex die
# übrigen auf Englisch.
LIMITLESS = os.environ.get('LIMITLESS_URL', 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci')
SCRYDEX = 'https://images.scrydex.com/pokemon'
PROMO_SETS = {'mep': 'MEP', 'svp': 'SVP', 'swshp': 'SP', 'smp': 'SMP', 'hgssp': 'HSP'}


def file_name(card_id):
    """Name in der Ablage. Zwei Icognito heißen bei TCGdex „exu-!“ und „exu-%3F“."""
    return card_id.replace('%3F', 'frage').replace('!', 'ausruf')


# Japanische Karten: Limitless hat die neueren Sets unter ihrem Kürzel, Scrydex die meisten, manche unter anderem Namen.
SCRYDEX_JA = {**{f'PMCG{i}': f'base{i}' for i in range(1, 5)}, 'PMCG5': 'gym1', 'PMCG6': 'gym2', 'BW8a': 'bw8s',
              **{f'E{i}': f'ecard{i}' for i in range(1, 6)}}
JA_ENERGY = {'GRA': 'G', 'FIR': 'R', 'WAT': 'W', 'LIG': 'L', 'PSY': 'P', 'FIG': 'F', 'DAR': 'D', 'MET': 'M'}
# Bei TCGdex vertauschte Nummern, nach dem Namen auf dem Bild zugeordnet.
JA_NUMBERS = {'S8-126': '127', 'S8-127': '128', 'S8-128': '129', 'S8-129': '126'}


def ja_sources(card_id):
    """Wie promo_sources, für eine japanische Karte ohne „ja:“. Der Name in der Ablage beginnt mit „ja-“."""
    set_id, number = card_id.rsplit('-', 1)
    code, number = set_id.replace('-', ''), JA_NUMBERS.get(card_id, number)
    if number.isdigit():
        number = str(int(number))
    swsh = re.fullmatch(r'S(\d+\w?)', set_id)
    scrydex = SCRYDEX_JA.get(set_id) or ('swsh' + swsh[1].lower() if swsh else code.lower())
    sources = []
    # Ältere Reihen hat Limitless nicht.
    if re.match('M|S|CP|WCS|XY', code) and (number.isdigit() or number in JA_ENERGY):   # sonst stünde „R“ bei Limitless für Feuer-Energie, bei TCGdex für ein Mew
        sources.append(f"{LIMITLESS.removesuffix('i')}/{code}/{code}_{JA_ENERGY.get(number, number)}_R_JP_LG.png")
    if number not in JA_ENERGY:
        sources.append(f'{SCRYDEX}/{scrydex}_ja-{number}/large')
    return [('ja-' + card_id, source) for source in sources]


def promo_sources(card_id):
    """Mögliche Bilder einer Karte als (Name in der Ablage, Adresse), das deutsche zuerst. Am „en-“ im Namen erkennt
    der Scanner, dass der Text auf dem Bild englisch ist."""
    if card_id.startswith(JA):
        return ja_sources(card_id[len(JA):])
    if card_id in GAPS['pictures']:   # „DE:BRS_TG1“ oder „EN:…“ bei Limitless, „scrydex:mcd11-1“ englisch bei Scrydex
        place, name = GAPS['pictures'][card_id].split(':')
        if place == 'scrydex':
            return [('en-' + file_name(card_id), f'{SCRYDEX}/{name}/large')]
        return [(('' if place == 'DE' else 'en-') + file_name(card_id), f"{LIMITLESS}/{name.split('_')[0]}/{name}_R_{place}_LG.png")]
    set_id, number = card_id.rsplit('-', 1)
    digits = re.fullmatch(r'(?:SWSH|SM|HGSS)?(\d+)', number)
    code = PROMO_SETS.get(set_id)
    if not code or not digits:
        return []
    plain = number if number[0].isalpha() else int(number)
    return [(prefix + card_id, f'{LIMITLESS}/{code}/{code}_{int(digits[1]):03}_R_{lang}_LG.png') for prefix, lang in (('', 'DE'), ('en-', 'EN'))] \
        + [('en-' + card_id, f'{SCRYDEX}/{set_id}-{plain}/large')]


def promo_pictures(conn, secret):
    """Ergänzt Bilder, die TCGdex fehlen. In der Datenbank steht dann „pkm:mep-116“. Sobald TCGdex ein eigenes hat, gilt dieses."""
    missing = {r[0]: r[1] for r in conn.execute('''select distinct t.card_id, extract(epoch from s.release_date)::bigint
        from public.card_texts t join public.cards c on c.id = t.card_id join public.sets s on s.id = c.set_id
        where (c.set_id = any(%(sets)s) or c.id = any(%(gaps)s)) and t.lang in ('de', 'en') and t.image_url is null
          or c.id = any(%(german)s) and t.lang = 'de' and t.image_url like %(en)s or t.card_id like 'ja:%%' and t.image_url is null''', {
        'sets': list(PROMO_SETS), 'gaps': list(GAPS['pictures']), 'en': ASSETS + '/en/%',
        'german': [i for i, source in GAPS['pictures'].items() if source.startswith('DE:')]})}
    stored = own_pictures(conn)
    conn.commit()
    used = conn.execute("select coalesce(sum((metadata->>'size')::bigint), 0)::bigint from storage.objects").fetchone()[0]
    conn.commit()
    # Internationale zuerst, sie sind wenige, dann die neuesten japanischen Reihen. Was nicht mehr in die Zeit oder den Gratisspeicher passt, bleibt weg.
    todo = sorted(missing.keys() - stored.keys(), key=lambda i: (i.startswith(JA), -(missing[i] or 0), i)) if used < PICTURE_LIMIT else []
    done, failed, end = {}, [], time.monotonic() + PICTURE_MINUTES * 60
    pace, turn = threading.Lock(), [time.monotonic()]

    def copy(card_id):
        for name, source in promo_sources(card_id):
            if time.monotonic() > end or len(failed) >= 50:
                return
            with pace:   # höchstens acht Abrufe je Sekunde
                turn[0] = max(turn[0] + .125, time.monotonic())
                wait = turn[0] - time.monotonic()
            time.sleep(wait)
            try:
                store_picture(secret, f'pkm/{name}.webp', source, *((400, 75) if name.startswith('ja-') else (600, 80)))
                done[card_id] = name
                return
            except urllib.error.HTTPError as e:
                if e.code not in (403, 404):
                    return failed.append(f'{card_id}: {e}')
            except (OSError, ValueError) as e:
                return failed.append(f'{card_id}: {e}')

    with ThreadPoolExecutor(12) as pool:
        list(pool.map(copy, todo))
    with conn.transaction(), conn.cursor() as cur:
        cur.executemany("update public.card_texts set image_url = %s where card_id = %s and lang in ('de', 'en', 'ja') and (image_url is null or lang = 'de' and image_url like %s and %s)",
                        [('pkm:' + name, card_id, ASSETS + '/en/%', not name.startswith('en-')) for card_id, name in (stored | done).items() if card_id in missing])
    print(f'Eigene Bilder für Pokémon: {len(done)} neu abgelegt, {len(missing.keys() - stored.keys() - done.keys())} fehlen noch, Ablage vorher {used / 1e6:.0f} MB')
    if used >= PICTURE_LIMIT:
        print('::warning::Der Gratisspeicher für Bilder ist fast voll, es kommen keine neuen dazu.')
    if failed:
        print(f'::warning::{len(failed)} Pokémon-Bilder ließen sich nicht ablegen, zum Beispiel {failed[0]}')


def own_pictures(conn):
    """Karten, zu denen ein eigenes Bild in der Ablage liegt, mit dessen Namen."""
    if not conn.execute("select to_regclass('storage.objects')").fetchone()[0]:
        return {}
    ids = {file_name(i): i for i in GAPS['pictures']}
    def card_id(name):
        plain = name.removeprefix('en-')
        return JA + name[3:] if name.startswith('ja-') else ids.get(plain, plain)
    return {card_id(name): name for name in (r[0][4:-5] for r in conn.execute("select name from storage.objects where bucket_id = 'karten' and name like 'pkm/%'"))}


# --- Magic, Download ----------------------------------------------------------

def scryfall_cards():
    bulk = next(b for b in get_json(f'{SCRYFALL}/bulk-data')['data'] if b['type'] == 'all_cards')
    with tempfile.TemporaryFile() as file:
        request = urllib.request.Request(bulk['jsonl_download_uri'], headers={'User-Agent': 'tcg-catalog-sync'})
        with urllib.request.urlopen(request, timeout=120) as r:
            shutil.copyfileobj(r, file)
        file.seek(0)
        with gzip.open(file, 'rt', encoding='utf-8') as lines:
            yield from magic_data.cards_in(lines)


def store_catalog(conn, sets, set_texts, cards, texts, variants, rule_rows):
    with conn.transaction(), conn.cursor() as cur:
        upsert_changed(cur, 'sets', ['id'], ['id', 'game_id', 'series_id', 'abbreviation', 'release_date', 'official_count', 'total_count'], sets)
        upsert_changed(cur, 'set_texts', ['set_id', 'lang'], ['set_id', 'lang', 'name', 'series_name', 'logo_url', 'other_names'], set_texts)
        new = upsert_changed(cur, 'cards', ['id'], ['id', 'set_id', 'number', 'sort_number', 'dex_ids', 'hp', 'illustrator'], cards)
        upsert_changed(cur, 'card_texts', ['card_id', 'lang'],
                       ['card_id', 'lang', 'name', 'category', 'rarity', 'types', 'image_url', 'other_names'], texts)
        upsert_changed(cur, 'card_variants', ['card_id', 'variant_key'],
                       ['card_id', 'variant_key', 'finish', 'subtype', 'stamps', 'foil', 'size',
                        'cardmarket_product_id', 'price_column', 'single_finish'], variants)
        upsert_changed(cur, 'card_rules', ['card_id'], ['card_id', 'play_key', 'rule_name', 'kind', 'traits', 'formats'], rule_rows)
        cur.execute('''update public.set_texts t set total_count = n.n from (
              select c.set_id, x.lang, count(*)::int as n from public.cards c join public.card_texts x on x.card_id = c.id
              join public.sets s on s.id = c.set_id where s.game_id = %s group by 1, 2) n
            where t.set_id = n.set_id and t.lang = n.lang and t.total_count is distinct from n.n''', [sets[0][1]])
    return new


def upsert_changed(cur, table, keys, columns, rows):
    """Wie upsert, schreibt aber nur Zeilen, die sich unterscheiden. Das hält die Datenbank klein."""
    names = ', '.join(columns)
    cur.execute(f'create temp table neu_{table} on commit drop as select {names} from public.{table} limit 0')
    with cur.copy(f'copy neu_{table} ({names}) from stdin') as copy:
        for row in rows:
            copy.write_row(row)
    rest = [c for c in columns if c not in keys]
    cur.execute(f'''insert into public.{table} as t ({names}) select {names} from neu_{table}
                    on conflict ({', '.join(keys)}) do update set {', '.join(f'{c} = excluded.{c}' for c in rest)}
                    where ({', '.join('t.' + c for c in rest)}) is distinct from ({', '.join('excluded.' + c for c in rest)})''')
    return cur.rowcount


# --- Namen bei Cardmarket -----------------------------------------------------

# Cardmarket nennt in der Produktliste keine Namen der Erweiterungen. Meist sind es die englischen Setnamen.
EXPANSIONS = {'svp': 'SV Black Star Promos'}


def link_products(conn, listed):
    """Sucht Pokémon-Karten ohne Cardmarket-Nummer das Produkt heraus, vor allem neuen Promos.

    Nur wo es eindeutig ist: Die Karte hat eine einzige Ausführung, ihr Name kommt im Set einmal ohne Nummer vor,
    und in der Erweiterung des Sets ist genau ein Produkt dieses Namens noch frei."""
    cards = conn.execute('''
        select c.set_id, c.id, v.variant_key, v.cardmarket_product_id, t.name, count(*) over (partition by c.id)
        from public.cards c join public.sets s on s.id = c.set_id join public.card_variants v on v.card_id = c.id
        join public.card_texts t on t.card_id = c.id and t.lang = 'en' where s.game_id = 'pokemon' ''').fetchall()
    counts, used, open_cards = {}, set(), {}
    for set_id, card_id, key, product, name, variants in cards:
        if product:
            used.add(product)
            if product in listed:
                counts.setdefault(set_id, Counter())[listed[product]['idExpansion']] += 1
        else:
            open_cards.setdefault((set_id, name), []).append((card_id, key, variants))
    free = {}
    for p in listed.values():
        if p['idProduct'] not in used:
            free.setdefault((p['idExpansion'], p['bare']), []).append(p['idProduct'])
    found = []
    for (set_id, name), entries in open_cards.items():
        if len(entries) == 1 and entries[0][2] == 1 and set_id in counts:
            products = free.get((counts[set_id].most_common(1)[0][0], name), [])
            if len(products) == 1:
                found.append((products[0], *entries[0][:2]))
    with conn.transaction(), conn.cursor() as cur:
        cur.executemany('update public.card_variants set cardmarket_product_id = %s where card_id = %s and variant_key = %s', found)
    print(f'{len(found)} Karten ohne Cardmarket-Nummer über Name und Erweiterung zugeordnet' + (f", z. B. {', '.join(sorted(f[1] for f in found)[:12])}" if found else ''))


def product_names(conn):
    """Name, Attacken, Version und Erweiterung je Produkt, wie sie eine Wants-Liste braucht.

    Cardmarket zählt Versionen (V.1, V.2) je Erweiterung über Karten mit gleichem Namen und gleichen Attacken,
    in der Reihenfolge der Produktnummern."""
    listed = []
    for game, (number, least) in PRICE_GAMES.items():
        part = get_json(PRODUCT_FILE.format(number))['products']
        if len(part) < least:
            sys.exit(f'Produktliste für {game} wirkt unvollständig ({len(part)} Produkte), Abbruch.')
        listed += part
    same, meanings = {}, {}
    for p in sorted(listed, key=lambda p: p['idProduct']):
        p['name'] = p['name'].replace('""', '"')
        p['bare'] = re.sub(r'\s*\[.*$', '', p['name'])
        same.setdefault((p['idExpansion'], p['idMetacard']), []).append(p['idProduct'])
        meanings.setdefault((p['idExpansion'], p['bare']), set()).add(p['idMetacard'])
    listed = {p['idProduct']: p for p in listed}
    link_products(conn, listed)

    linked = conn.execute('''
        select distinct v.cardmarket_product_id, c.set_id, coalesce(e.name, j.name) from public.card_variants v
        join public.cards c on c.id = v.card_id
        left join public.set_texts e on e.set_id = c.set_id and e.lang = 'en'
        left join public.set_texts j on j.set_id = c.set_id and j.lang = 'ja'
        where v.cardmarket_product_id is not null''').fetchall()
    # Sonderdrucke führt Cardmarket oft in einer anderen Erweiterung. Zum Set gehört die häufigste.
    counts = {}
    for product, set_id, _ in linked:
        if product in listed:
            of = counts.setdefault(set_id, {})
            of[listed[product]['idExpansion']] = of.get(listed[product]['idExpansion'], 0) + 1
    rows = {}
    for product, set_id, set_name in linked:
        p = listed.get(product)
        if not p:
            continue
        prints, attacks = same[p['idExpansion'], p['idMetacard']], re.search(r'\[(.*)\]', p['name'])
        expansion = EXPANSIONS.get(set_id, set_name)
        # Namen mit „&“ erkennt das Einfügefeld nicht als Erweiterung, Namen wie „Boss's Orders - Ghetsis“ lehnt es
        # zusammen mit einer Erweiterung ab. Teilen sich verschiedene Karten einen Namen, bliebe offen, welche gemeint ist,
        # außer bei Pokémon mit Attacken, denn die stehen in der Zeile.
        # Bei Lorcana erwartet Cardmarket Kürzel statt Setnamen, die Produktliste nennt sie nicht. Dort bleibt es beim Namen.
        exact = expansion and not set_id.startswith('lor:') and '&' not in expansion and ' - ' not in p['bare'] \
            and (attacks or len(meanings[p['idExpansion'], p['bare']]) == 1) and p['idExpansion'] == max(counts[set_id], key=counts[set_id].get)
        rows[product] = (product, p['bare'], attacks and attacks[1].replace(' | ', ' ') or None,
                         prints.index(product) + 1 if len(prints) > 1 else None, expansion if exact else None)
    with conn.transaction(), conn.cursor() as cur:
        upsert_changed(cur, 'cardmarket_products', ['product_id'], ['product_id', 'name', 'attacks', 'version', 'expansion'], rows.values())
        cur.execute('''delete from public.cardmarket_products p
                       where not exists (select 1 from neu_cardmarket_products n where n.product_id = p.product_id)''')
    print(f'Cardmarket-Namen: {len(rows)} Produkte, davon {sum(bool(r[4]) for r in rows.values())} eindeutig mit Erweiterung')


# --- Deckregeln --------------------------------------------------------------

# In einer Abfrage lassen sich tausend Karten holen, daher werden die Angaben jeden Tag vollständig erneuert.
# Die Seltenheit fehlt bei vielen japanischen Karten und würde dann die ganze Antwort scheitern lassen.
RULE_FIELDS = 'id name hp category stage evolveFrom energyType legal{standard expanded}'
MOVES = 'attacks{name} abilities{name}'
FORMATS = ('standard', 'expanded')
BASIC_ENERGY = re.compile(r'(?:Basic )?(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) Energy')
JA_BASIC_ENERGY = re.compile(r'(?:基本)?(草|炎|水|雷|超|闘|悪|鋼|フェアリー)エネルギー')
# Die ASS-KLASSE-Karten der Schwarz-&-Weiß-Zeit haben bei TCGdex keine eigene Seltenheit.
OLD_ACE_SPECS = {'Computer Search', 'Crystal Edge', 'Crystal Wall', 'Dowsing Machine', 'G Booster', 'G Scope', 'Gold Potion',
                 'Life Dew', 'Master Ball', 'Rock Guard', 'Scoop Up Cyclone', 'Scramble Switch', 'Victory Piece'}


def rule_page(lang, page, size, moves=True):
    query = (f'{{cards(filters:{{name:""}},pagination:{{page:{page},itemsPerPage:{size}}}) @locale(lang:"{lang}")'
             f'{{{RULE_FIELDS} {MOVES if moves else ""}}}}}')
    answer = get_json(API + '/graphql', body={'query': query})
    if not answer.get('errors'):
        return answer['data']['cards']
    if 'Cannot return null' not in answer['errors'][0]['message'] or size == 1 and not moves:
        raise RuntimeError(f"Deckregeln: {answer['errors'][0]['message']}")
    if size == 1:
        return rule_page(lang, page, 1, False)
    # Eine einzelne Karte mit einer Lücke lässt die ganze Seite scheitern, daher in kleineren Teilen.
    return [c for n in range(10) for c in rule_page(lang, (page - 1) * 10 + n + 1, size // 10, moves)]


def rule_of(card, lang, ace_specs):
    """(ID, Spielschlüssel, Regelname, Art, Merkmale, Formate) einer Karte.

    Drucke mit gleichem Spielschlüssel sind im Spiel dieselbe Karte, auch mit anderem Bild. Bei Pokémon gehören
    dazu KP, Attacken und Fähigkeiten, bei Trainer- und Energiekarten entscheidet der Name."""
    prefix, name = (JA if lang == 'ja' else ''), card['name'].strip()
    legal = {f for f in FORMATS if (card.get('legal') or {}).get(f)}
    basic = BASIC_ENERGY.fullmatch(name) or JA_BASIC_ENERGY.fullmatch(name)
    traits = []
    if card['category'] == 'Energy' and basic and card.get('energyType') != 'Special':
        kind, key, name, traits = 'energy', 'energy:' + basic[1].lower(), basic[1] + (' Energy' if lang == 'en' else 'エネルギー'), ['basic_energy']
    elif card['category'] != 'Pokemon':
        kind = card['category'].lower()
        if card['id'] in ace_specs or name in OLD_ACE_SPECS and re.match(r'bw\d', card['id']):
            traits.append('ace_spec')
        # Manche ASS-KLASSE-Karte heißt wie eine ältere, gewöhnliche Karte.
        key = f"{kind}:{'ace:' if traits else ''}{name}"
    else:
        kind = 'pokemon'
        name = re.sub(r'\s*(δ|LV\.\s?X)', '', name).strip()   # zählen für die Vier-Karten-Regel nicht zum Namen
        if card.get('stage') in ('Basic', 'Baby') or not card.get('stage') and not card.get('evolveFrom'):
            traits.append('basic')
        if name.startswith(('Radiant ', 'かがやく')):
            traits.append('radiant')
        if name.endswith(('★', '☆', ' Star')) and '◇' not in name:
            traits.append('star')
        moves = [sorted(re.sub(r'\W', '', m['name'] or '').lower() for m in card.get(k) or []) for k in ('attacks', 'abilities')]
        key = f"pokemon:{card['name']}:{card.get('hp')}:{moves}" if any(moves) else f"pokemon:{card['id']}"
    if '◇' in name:
        traits.append('prism')
    return prefix + card['id'], f"{prefix}{kind}:{hashlib.md5(key.encode()).hexdigest()}", prefix + name, kind, traits, legal


def rules(conn):
    ace_specs = {c['id'] for c in get_json(f"{API}/en/cards?rarity=eq:{urllib.parse.quote('ACE SPEC Rare')}")} \
        | {c['id'] for c in get_json(f"{API}/ja/cards?rarity=eq:{urllib.parse.quote('ACE SPEC Rare')}")}
    rows = []
    with ThreadPoolExecutor(8) as pool:
        for lang in ('en', 'ja'):
            total = len(get_json(f'{API}/{lang}/cards'))
            pages = pool.map(lambda p: rule_page(lang, p, 1000), range(1, total // 1000 + 2))
            part = {c['id']: c for page in pages for c in page}
            if len(part) < total * 0.98:
                sys.exit(f'Deckregeln unvollständig ({lang}: {len(part)} von {total}), Abbruch.')
            rows += [rule_of(c, lang, ace_specs) for c in part.values()]
    # Ist ein Druck erlaubt, sind es auch ältere Drucke derselben Karte.
    formats = {}
    for _, key, _, _, _, legal in rows:
        formats.setdefault(key, set()).update(legal)
    if sum('standard' in f for f in formats.values()) < 500:
        sys.exit('Deckregeln ohne spielbare Karten, Abbruch.')
    with conn.transaction(), conn.cursor() as cur:
        cur.execute('create temp table neu (card_id text primary key, play_key text, rule_name text, kind text, traits text[], formats text[]) on commit drop')
        with cur.copy('copy neu from stdin') as copy:
            for card_id, key, name, kind, traits, _ in rows:
                copy.write_row([card_id, key, name, kind, traits, sorted(formats[key])])
        cur.execute('''
            insert into public.card_rules as r (card_id, play_key, rule_name, kind, traits, formats)
            select n.* from neu n join public.cards c on c.id = n.card_id
            on conflict (card_id) do update set play_key = excluded.play_key, rule_name = excluded.rule_name,
              kind = excluded.kind, traits = excluded.traits, formats = excluded.formats
            where (r.play_key, r.rule_name, r.kind, r.traits, r.formats) is distinct from
              (excluded.play_key, excluded.rule_name, excluded.kind, excluded.traits, excluded.formats)''')
        changed = cur.rowcount
    without = conn.execute('select count(*) from public.cards c where not exists (select 1 from public.card_rules r where r.card_id = c.id)').fetchone()[0]
    print(f"Deckregeln: {changed} geändert, {without} Karten ohne Angaben")


# --- Preise -----------------------------------------------------------------

FIELDS = ['trend', 'low', 'avg1', 'avg7', 'avg30',
          'trend-holo', 'low-holo', 'avg1-holo', 'avg7-holo', 'avg30-holo']
COLUMNS = [f.replace('-holo', '_foil') for f in FIELDS]


def cents(v):
    return None if v is None else round(v * 100)


def prices(conn):
    # Produktnummern sind bei Cardmarket über alle Spiele hinweg eindeutig, die Dateien lassen sich zusammenlegen.
    # Ohne Pokémon bricht der Lauf ab. Fehlt ein anderes Spiel, kommen dessen Preise am nächsten Tag.
    entries, day = [], None
    for game, (number, least) in PRICE_GAMES.items():
        try:
            guide = get_json(PRICE_FILES.format(number))
            created = dt.datetime.strptime(guide['createdAt'], '%Y-%m-%dT%H:%M:%S%z')
            if len(guide['priceGuides']) < least:
                raise RuntimeError(f"Preisdatei wirkt unvollständig ({len(guide['priceGuides'])} Produkte)")
            if day and created.date() != day:
                raise RuntimeError(f'Preisdatei ist vom {created.date()} statt vom {day}')
        except (RuntimeError, KeyError, ValueError) as e:
            if game == 'pokemon':
                sys.exit(f'{e}, Abbruch.')
            print(f'::warning::Preise für {game} fehlen heute: {e}')
            continue
        if game == 'pokemon':
            source_time, day = created, created.date()
        entries += guide['priceGuides']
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
            for p in entries:
                if p['idProduct'] in wanted:
                    copy.write_row([p['idProduct'], *(cents(p.get(f, p.get(f.replace('-holo', '-foil')))) for f in FIELDS)])
                    found += 1
        # Ein Wunsch ohne Ausführung meint alle Ausführungen der Karte.
        cur.execute('''create temp table ohne_verlauf on commit drop as
            select v.cardmarket_product_id as product_id from public.card_variants v
            join public.cards c on c.id = v.card_id join public.sets s on s.id = c.set_id
            where s.game_id = any(%s) and v.cardmarket_product_id is not null
            group by 1 having not bool_or(
              exists (select 1 from public.collection_items i where i.card_id = v.card_id)
              or exists (select 1 from public.wishlist_items w where w.card_id = v.card_id))''', [OWNED_HISTORY])
        cur.execute('create index on ohne_verlauf (product_id)')
        cur.execute('analyze ohne_verlauf')
        # Verglichen wird mit dem letzten Stand vor diesem Tag. So bleibt ein zweiter
        # Lauf am selben Tag folgenlos.
        cur.execute('delete from public.price_history where day = %s and product_id in (select product_id from neu)', [day])
        cur.execute('''
            insert into public.price_history (product_id, day, price, price_foil)
            select n.product_id, %s, n.price, n.price_foil
            from (select product_id, public.plausible_price(trend, avg30) as price,
                         public.plausible_price(trend_foil, avg30_foil) as price_foil from neu) n
            left join lateral (select * from public.price_history h where h.product_id = n.product_id
                               order by h.day desc limit 1) h on true
            where (h.product_id is null
               or (h.price, h.price_foil) is distinct from (n.price, n.price_foil))
              and not exists (select 1 from ohne_verlauf o where o.product_id = n.product_id)''', [day])
        changed = cur.rowcount
        # Nur was sich unterscheidet, sonst schreibt jeder Lauf alle Zeilen neu. Ein leerer Tag heißt: vom letzten Abruf.
        cur.execute('''update public.prices_current p set day = %s
                       where p.day is null and not exists (select 1 from neu n where n.product_id = p.product_id)''', [latest or day])
        cur.execute(f'''
            insert into public.prices_current as p (product_id, {', '.join(COLUMNS)})
            select product_id, {', '.join(COLUMNS)} from neu
            on conflict (product_id) do update set day = null, {', '.join(f'{c} = excluded.{c}' for c in COLUMNS)}
            where p.day is not null or ({', '.join('p.' + c for c in COLUMNS)}) is distinct from ({', '.join('excluded.' + c for c in COLUMNS)})''')
        written = cur.rowcount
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
    print(f'Preise vom {day}: {found} von {len(wanted)} Produkten, {changed} neue Werte im Verlauf, {written} aktuelle Preise geschrieben, '
          f'{thinned} alte Werte ausgedünnt, Datenbank {size} MB')
    if size > 400:
        print(f'::warning::Die Datenbank belegt {size} von 500 MB des kostenlosen Tarifs. Preisverlauf kürzen (KEEP_DAILY_DAYS, OWNED_HISTORY).')


# --- Versiegelte Produkte ----------------------------------------------------

def sealed(conn):
    linked = conn.execute('''select distinct v.cardmarket_product_id, c.set_id from public.card_variants v
                             join public.cards c on c.id = v.card_id where v.cardmarket_product_id is not null''').fetchall()
    names = {}
    for set_id, lang, name in conn.execute('select set_id, lang, name from public.set_texts').fetchall():
        names.setdefault(set_id, {})[lang] = name
    conn.commit()
    failed = False
    for game, (number, _) in PRICE_GAMES.items():
        try:
            guide = get_json(PRICE_FILES.format(number))
            day = dt.datetime.strptime(guide['createdAt'], '%Y-%m-%dT%H:%M:%S%z').date()
            expansion = {p['idProduct']: p['idExpansion'] for p in get_json(PRODUCT_FILE.format(number))['products']}
            set_of = sealed_data.set_of_expansion([(expansion[p], s) for p, s in linked if p in expansion])
            rows = sealed_data.rows(game, get_json(SEALED_FILE.format(number))['products'], guide['priceGuides'], set_of, names)
            if len(rows) < SEALED_LEAST[game]:
                raise RuntimeError(f'Liste wirkt unvollständig ({len(rows)} Produkte)')
        except (RuntimeError, KeyError, ValueError) as e:
            failed = True
            print(f'::warning::Versiegelte Produkte für {game} fehlen heute: {e}')
            continue
        store_sealed(conn, game, day, rows)
        print(f'{game}: {len(rows)} versiegelte Produkte, {sum(r[8] is not None for r in rows)} mit Preis, {sum(r[2] is not None for r in rows)} einem Set zugeordnet')
    if failed:
        sys.exit(1)


def store_sealed(conn, game, day, rows):
    with conn.transaction(), conn.cursor() as cur:
        upsert_changed(cur, 'sealed_products', ['id'], ['id', 'game_id', 'set_id', 'kind', 'name', 'title', 'lang', 'added',
                                                        'price', 'trend', 'low', 'average', 'price_day'], [(*r, day) for r in rows])
        # Was Cardmarket nicht mehr führt, verschwindet, sofern es niemand besitzt.
        cur.execute('''delete from public.sealed_products p where p.game_id = %s
              and not exists (select 1 from neu_sealed_products n where n.id = p.id)
              and not exists (select 1 from public.sealed_items i where i.product_id = p.id)''', [game])
        # Wie bei den Karten nur Änderungen, verglichen mit dem letzten Stand vor diesem Tag.
        cur.execute('''delete from public.sealed_price_history h using neu_sealed_products n where n.id = h.product_id and h.day = %s''', [day])
        cur.execute('''
            insert into public.sealed_price_history (product_id, day, price)
            select n.id, %s, n.price from neu_sealed_products n
            left join lateral (select price from public.sealed_price_history h where h.product_id = n.id order by h.day desc limit 1) h on true
            where n.price is not null and n.price is distinct from h.price
              and exists (select 1 from public.sealed_items i where i.product_id = n.id)''', [day])


# --- Sicherung ---------------------------------------------------------------

def backup(conn):
    made = conn.execute('select public.make_backups()').fetchone()[0]
    conn.commit()
    print(f'{made} geänderte Sammlungen gesichert')


# --- Aufräumen ---------------------------------------------------------------

def compact(conn):
    """Packt die Tabellen einmalig dicht, seit die Läufe nur noch Änderungen schreiben (Migration 0030).

    Währenddessen ist jeweils eine Tabelle kurz gesperrt. Für ein weiteres Mal genügt ein neuer Name."""
    name = 'dicht gepackt 1'
    if conn.execute('select 1 from sync.migrations where name = %s', [name]).fetchone():
        return print('Nichts aufzuräumen')
    size = lambda: conn.execute('select pg_database_size(current_database()) / 1048576').fetchone()[0]
    before = size()
    tables = [r[0] for r in conn.execute('''select format('%I.%I', schemaname, tablename) from pg_tables where schemaname = 'public'
                                            order by pg_total_relation_size(format('%I.%I', schemaname, tablename)::regclass)''')]
    conn.commit()
    conn.autocommit = True   # VACUUM läuft nicht in einer Transaktion
    for table in tables:
        conn.execute(f'vacuum (full, analyze) {table}')
    conn.execute('insert into sync.migrations (name) values (%s)', [name])
    print(f'Datenbank von {before} auf {size()} MB verkleinert')


# --- Preisalarm ---------------------------------------------------------------

# Kontakt, den die Push-Dienste verlangen. Er ist absichtlich neutral und nicht erreichbar.
PUSH_CONTACT = os.environ.get('PUSH_CONTACT', 'mailto:webpush@example.com')
APP_URL = os.environ.get('APP_URL', 'http://localhost:8000/sammlung/')


def euro(c):
    return f'{c / 100:,.2f} €'.translate(str.maketrans(',.', '.,'))


def alert_text(alerts):
    """Titel und Text einer Mitteilung. Mehrere Alarme eines Tages kommen zusammen."""
    def name(a):
        # Wie in der App steht bei japanischen Karten der deutsche oder englische Name.
        return (a['other_names'] or [a['name']])[0] if a['lang'] == 'ja' else a['name']

    def percent(a):
        return f"+{round((a['price'] / a['reference'] - 1) * 100)} %"

    if len(alerts) == 1:
        a = alerts[0]
        card = f"{name(a)} ({a['set_name'] or a['set_id']}, Nr. {a['number']})"
        if a['kind'] == 'wish':
            return 'Wunschpreis erreicht', f"{card} kostet {euro(a['price'])}. Dein Wunschpreis: {euro(a['reference'])}."
        return f'{name(a)} steigt stark', f"{card}: {euro(a['price'])} statt {euro(a['reference'])} am {a['since']:%d.%m.} ({percent(a)})"
    lines = [f"{name(a)}: {euro(a['price'])} ({'Wunschpreis' if a['kind'] == 'wish' else percent(a)})" for a in alerts]
    more = len(lines) - 4
    if more > 1:
        lines[4:] = [f'und {more} weitere']
    return f'{len(alerts)} Preisalarme', '\n'.join(lines)


def send_push(device, keys, title, body, page='#alarm'):
    """Liefert 'ok', 'gone' (Gerät hat sich abgemeldet) oder den Fehler ohne Angaben zum Gerät: Das Protokoll ist öffentlich."""
    import pywebpush
    # Dieses Format zeigt das iPhone ab iOS 18.4 ohne Mithilfe der App an, alle anderen über sw.js.
    data = {'web_push': 8030, 'notification': {'title': title, 'body': body, 'lang': 'de', 'navigate': APP_URL + page}}
    endpoint, p256dh, auth = device
    try:
        pywebpush.webpush({'endpoint': endpoint, 'keys': {'p256dh': p256dh, 'auth': auth}}, json.dumps(data, ensure_ascii=False),
                          vapid_private_key=keys, vapid_claims={'sub': PUSH_CONTACT}, ttl=12 * 3600,
                          headers={'Urgency': 'high'}, timeout=30)
        return 'ok'
    except pywebpush.WebPushException as e:
        if e.response is None:
            return 'Verschlüsselung fehlgeschlagen'
        if e.response.status_code in (404, 410):
            return 'gone'
        reason = re.search(r'"reason"\s*:\s*"(\w+)"', e.response.text or '')
        return f"HTTP {e.response.status_code}{' ' + reason[1] if reason else ''}"
    except Exception as e:
        return type(e).__name__


def push_sender(conn):
    """Liefert die Geräte je Person, den Versand an alle Geräte einer Person und die Zählung der Ergebnisse."""
    key = conn.execute('select private_key from sync.push_keys').fetchone()[0]
    devices = {}
    for user, *device in conn.execute('select user_id, endpoint, p256dh, auth from public.push_devices').fetchall():
        devices.setdefault(user, []).append(device)
    conn.commit()
    results = {}

    def deliver(user, title, body, page='#alarm'):
        got = []
        for device in devices.get(user, []):
            result = send_push(device, key, title, body, page)
            if result == 'gone':
                conn.execute('delete from public.push_devices where endpoint = %s', [device[0]])
                conn.commit()
            results[result] = results.get(result, 0) + 1
            got.append(result)
        # Klappt es bei keinem Gerät, versucht es der nächste Lauf noch einmal.
        return 'ok' in got or all(g == 'gone' for g in got)
    return devices, deliver, results


def finish_push(text, results):
    print(f"{text}, Versand: {', '.join(f'{n}× {r}' for r, n in results.items()) or 'nichts zu verschicken'}")
    if set(results) - {'ok', 'gone'}:
        sys.exit(1)


def requests(conn):
    """Offene Freundschaftsanfragen, Tauschvorschläge und die Antworten darauf melden. Das Protokoll ist öffentlich, deshalb stehen dort keine Namen."""
    # Eine Zeile ohne Gegenstück ist eine Anfrage. Nach zwei Tagen kommt keine Mitteilung mehr, in der App steht sie trotzdem.
    waiting = conn.execute("""select l.user_id, l.friend_id, p.name from public.friend_links l
                               left join public.profiles p on p.user_id = l.user_id
                               where l.handled_at is null and l.created_at > now() - interval '2 days'
                                 and not exists (select 1 from public.friend_links r
                                                 where r.user_id = l.friend_id and r.friend_id = l.user_id)
                               order by l.created_at""").fetchall()
    conn.commit()
    _, deliver, results = push_sender(conn)
    for sender, receiver, name in waiting:
        if deliver(receiver, 'Freundschaftsanfrage', f'{name or "Jemand"} möchte mit dir befreundet sein.', '#freunde'):
            conn.execute('update public.friend_links set handled_at = now() where user_id = %s and friend_id = %s', [sender, receiver])
            conn.commit()
    # Ein Vorschlag geht an den Freund, die Antwort zurück an die Person, die ihn gemacht hat.
    trades = conn.execute("""select t.id, t.state, case when t.state = 'open' then t.friend_id else t.user_id end, p.name
                              from public.trades t
                              left join public.profiles p on p.user_id = case when t.state = 'open' then t.user_id else t.friend_id end
                              where t.handled_at is null and t.created_at > now() - interval '14 days'
                              order by t.created_at""").fetchall()
    conn.commit()
    texts = {'open': ('Tauschvorschlag', 'schlägt dir einen Tausch vor.'),
             'done': ('Tausch angenommen', 'hat zugestimmt. Eure Sammlungen sind angepasst.'),
             'declined': ('Tausch abgelehnt', 'hat deinen Vorschlag abgelehnt.')}
    for trade, state, receiver, name in trades:
        title, text = texts[state]
        if deliver(receiver, title, f'{name or "Jemand"} {text}', '#tausch'):
            # Hat sich der Stand während des Versands geändert, meldet ihn der nächste Lauf.
            conn.execute('update public.trades set handled_at = now() where id = %s and state = %s', [trade, state])
            conn.commit()
    finish_push(f'{len(waiting)} neue Anfragen, {len(trades)} Neuigkeiten zu Tauschen', results)


def alerts(conn):
    made = conn.execute('select public.make_price_alerts()').fetchone()[0]
    conn.commit()
    devices, deliver, results = push_sender(conn)
    waiting = {}
    with conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
        # Was nach zwei Tagen nicht zugestellt ist, interessiert nicht mehr. In der App steht es trotzdem.
        for a in cur.execute("""select * from public.price_alert_view
                                where handled_at is null and created_at > now() - interval '2 days'
                                order by kind desc, price desc, id"""):
            waiting.setdefault(a['user_id'], []).append(a)
    conn.commit()

    for user, some in waiting.items():
        if deliver(user, *alert_text(some)):
            conn.execute('update public.price_alerts set handled_at = now() where id = any(%s)', [[a['id'] for a in some]])
            conn.commit()
    if os.environ.get('PUSH_TEST') == 'true':
        for user in devices:
            deliver(user, 'Preisalarm funktioniert', 'Das ist eine Testmitteilung. So meldet sich die App, wenn sich ein Preis bewegt.')
    finish_push(f'{made} neue Preisalarme, {sum(map(len, devices.values()))} Geräte angemeldet', results)


if __name__ == '__main__':
    commands = {'pictures': pictures, 'migrate': migrate, 'catalog': catalog, 'lorcana': lorcana, 'magic': magic, 'ygo': ygo, 'rules': rules, 'products': product_names, 'prices': prices, 'sealed': sealed, 'backup': backup, 'compact': compact, 'alerts': alerts, 'requests': requests}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        sys.exit(__doc__)
    with connect() as connection:
        # Mitteilungen laufen nach eigenem Zeitplan. Sie warten, bis die Datenbank zum Programm passt, statt zu scheitern.
        if sys.argv[1] in ('alerts', 'requests') and (missing := outdated(connection)):
            print('Die Datenbank wird gerade aktualisiert, der nächste Lauf holt alles nach. Es fehlt:', ', '.join(missing))
        else:
            commands[sys.argv[1]](connection)
