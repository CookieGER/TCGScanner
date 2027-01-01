"""Ergänzt das Kartenverzeichnis in docs/data um englische und japanische Karten.

  languages.py load     Kartendaten und Bilder nach /tmp/lang laden (rund 15 Minuten), Bildliste für index.mjs schreiben
  node index.mjs        Bildvektoren berechnen (liest /tmp/data/manifest.json, /tmp/img, schreibt /tmp/emb)
  languages.py build    docs/data/cards.json und index.bin ergänzen

Ausgangspunkt ist das deutsche Verzeichnis aus ../build_index.py. Dessen Projektion bleibt gültig.
Ein zweiter Lauf ersetzt die Ergänzungen des ersten. Deutsche Karten, die seitdem ein Bild haben, kommen dazu.

Japanische Karten ohne eigenes Bild verweisen auf Vektoren von Karten, die sehr wahrscheinlich dasselbe Motiv
zeigen: gleiche Karte bei Cardmarket (idMetacard) und gleicher Zeichner. Stichprobe an Karten mit Bild: 86 % passen.
"""
import json
import os
import re
import sys
import urllib.parse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools' / 'data'))
import sync  # noqa: E402

WORK, DATA = Path('/tmp/lang'), ROOT / 'docs' / 'data'
PREFIX = sync.ASSETS + '/'


def fetch_all(pool, sets, lang):
    jobs = [(lang, c['id'], s['serie']['id']) for s in sets for c in s['cards']]
    return [c for c in pool.map(sync.fetch_card, jobs) if not isinstance(c, Exception)]


def promo_image(card):
    return next((s for s in sync.promo_sources((sync.JA if card['lang'] == 'ja' else '') + card['id']) if sync.exists(s[1])), None)


def save_image(args):
    n, card = args
    path = Path(f'/tmp/img/{n}.webp')
    if not path.exists():
        try:
            with sync.urllib.request.urlopen(sync.urllib.request.Request(card.get('source') or card['im'] + '/low.webp', headers={'User-Agent': 'tcg-catalog-sync'}), timeout=30) as r:
                path.write_bytes(r.read())
        except OSError:
            return 0
    return 1


def load():
    WORK.mkdir(exist_ok=True)
    for d in ('/tmp/img', '/tmp/emb', '/tmp/data'):
        Path(d).mkdir(exist_ok=True)
    with ThreadPoolExecutor(24) as pool:
        de, en, ja = sync.german_sets(pool), sync.foreign_sets(pool, 'en'), sync.foreign_sets(pool, 'ja')
        have = {c['id'] for s in de for c in s['cards']}
        only = [s | {'cards': [c for c in s['cards'] if c['id'] not in have]} for s in en]
        listed = sync.get_json(f'{sync.API}/en/cards')
        out = {'sets': {'de': de, 'en': en, 'ja': ja}, 'de': fetch_all(pool, de, 'de'),
               'en': fetch_all(pool, only, 'en'), 'ja': fetch_all(pool, ja, 'ja'),
               'names': {c['id']: c['name'] for c in listed},
               'products': {p['idProduct']: [p['name'], p['idMetacard']] for p in sync.get_json(sync.PRODUCT_FILE.format(sync.PRICE_GAMES['pokemon'][0]))['products']}}
        # Promos, deren Bild TCGdex fehlt, liegen in der App unter „pkm:“ (sync.py pictures).
        # Wie in der Datenbank gilt vorher noch das englische Bild.
        pictures = {c['id']: c.get('image') for c in listed if 'en:' + c['id'] not in sync.GAPS['broken']}
        for c in out['de']:
            c['image'] = c.get('image') or pictures.get(c['id']) or c.get('image_en')
        # Belegte deutsche Drucke, die TCGdex nur englisch führt, zeigt die App mit deutschem Bild.
        scans = {i for i, source in sync.GAPS['pictures'].items() if source.startswith('DE:')}
        blank = [c for c in out['de'] + out['en'] if not c.get('image') or c['id'] in scans] + [c for c in out['ja'] if not c.get('image')]
        for c, found in zip(blank, pool.map(promo_image, blank)):
            if found:
                c['image'], c['source'] = 'pkm:' + found[0], found[1]
        json.dump(out, open(WORK / 'cards.json', 'w'), ensure_ascii=False)
        base = {c['id'] for c in json.load(open(DATA / 'cards.json'))['cards'] if 'n' in c}
        images = [{'id': (sync.JA if c['lang'] == 'ja' else '') + c['id'], 'im': c['image'], 'source': c.get('source')} for c in out['de'] + out['en'] + out['ja']
                  if c.get('image') and c['id'] not in base]
        json.dump(images, open('/tmp/data/manifest.json', 'w'))
        ok = sum(pool.map(save_image, enumerate(images)))
    Path('/tmp/dl.log').write_text('ok')
    print(f'{len(out["en"])} englische, {len(out["ja"])} japanische Karten, {ok} von {len(images)} Bildern')


def build():
    src = json.load(open(WORK / 'cards.json'))
    products = {int(k): v for k, v in src['products'].items()}
    names = {k: re.sub(r'\s*[\[(].*$', '', v[0]) for k, v in products.items()}
    meta = json.load(open(DATA / 'cards.json'))
    dim, in_dim, views = meta['dim'], meta['inDim'], len(meta['views'])

    pairs = defaultdict(Counter)
    dex = defaultdict(Counter)
    for c in src['de']:
        pairs[src['names'].get(c['id'])][c['name']] += 1
        if len(c.get('dexId') or []) == 1 and not re.search('[ -]', c['name']):
            dex[c['dexId'][0]][c['name']] += 1
    lookup = ({k: v.most_common(1)[0][0] for k, v in pairs.items()}, {k: v.most_common(1)[0][0] for k, v in dex.items()})

    # Nur das deutsche Verzeichnis übernehmen, frühere Ergänzungen fallen weg.
    cards = [c for c in meta['cards'] if 'n' in c]
    rest = [c for c in meta['rest'] if 'n' in c]
    old = np.fromfile(DATA / 'index.bin', 'int8').reshape(-1, views, dim)[:len(cards)]
    proj = np.fromfile(DATA / 'projection.bin', '<f4').reshape(views, dim + 1, in_dim)
    new = {}
    for n, c in enumerate(json.load(open('/tmp/data/manifest.json'))):
        if os.path.exists(f'/tmp/emb/{n}'):
            x = np.fromfile(f'/tmp/emb/{n}', '<f4').reshape(views, in_dim)
            y = np.stack([proj[k, 1:] @ (x[k] - proj[k, 0]) for k in range(views)])
            y /= np.linalg.norm(y, axis=1, keepdims=True)
            new[c['id']] = np.clip(np.round(y * meta['scale']), -127, 127).astype('int8')

    english = {s['id']: s for s in src['sets']['en']}
    sets = {i: {k: v for k, v in s.items() if k in 'no'} for i, s in meta['sets'].items() if not i.startswith(sync.JA) and 'n' in s}
    for i, s in sets.items():
        if i in english and english[i]['name'] != s['n']:
            s['e'] = english[i]['name']
    rows, vectors = {c['id']: n for n, c in enumerate(cards)}, []

    def add_vector(card_id):
        rows[card_id] = len(old) + len(vectors)
        vectors.append(new[card_id])

    # Deutsche Karten, die neu sind oder erst jetzt ein Bild haben, kommen hinten ans deutsche Verzeichnis. Dazu Karten,
    # die TCGdex nur englisch führt, mit erschlossenem Namen wie in der Datenbank (store_missing_german).
    # Trainer Kits (GAPS['sets']) nicht: Sie zeigen dieselben Bilder wie normale Karten, die sonst unsicher würden.
    behind = [c | {'name': sync.GERMAN_NAMES[c['id']] if c['id'] in sync.GERMAN_NAMES else
                   lookup[0].get(c['name']) or lookup[1].get((c.get('dexId') or [0])[0])} for c in src['en']
              if c['set']['id'] in sync.GERMAN_BEHIND and c['localId'].isdigit() or c['id'] in sync.GAPS['german'] and c['set']['id'] not in sync.GAPS['sets']]
    german_sets, unseen = {s['id']: s for s in src['sets']['de']}, {c['id']: c for c in rest}
    for c in src['de'] + [c for c in behind if c['name']]:
        if c['id'] in rows:
            continue
        s = c['set']['id']
        sets.setdefault(s, {'n': sync.GAPS['sets'].get(s) or (german_sets.get(s) or c['set'])['name'], 'o': (german_sets.get(s) or english[s])['cardCount'].get('official')})
        entry = {'id': c['id'], 'n': c['name'], 'l': c['localId'], 's': s}
        if c['id'] in new:
            unseen.pop(c['id'], None)
            add_vector(c['id'])
            cards.append(entry | {'im': c['image'].replace(PREFIX, '')})
        else:
            unseen.setdefault(c['id'], entry)
    rest = list(unseen.values())
    for c in cards:   # Das Bild gab es bei TCGdex, als der Vektor entstand, inzwischen fehlt es dort.
        if 'de:' + c['id'] in sync.GAPS['broken']:
            c['im'] = 'pkm:' + sync.promo_sources(c['id'])[0][0]
    for c in cards + rest:
        c.pop('e', None)
        if src['names'].get(c['id'], c['n']) != c['n']:
            c['e'] = src['names'][c['id']]
    german = set(rows) | {c['id'] for c in rest}

    for c in src['en']:
        if c['id'] in german:
            continue
        s = c['set']['id']
        sets.setdefault(s, {'e': english[s]['name'], 'o': english[s]['cardCount'].get('official')})
        entry = {'id': c['id'], 'e': c['name'], 'l': c['localId'], 's': s}
        if c['id'] in new:
            add_vector(c['id'])
            cards.append(entry | {'im': c['image'].replace(PREFIX, '')})
        else:
            rest.append(entry)
    for c in src['ja']:
        if sync.JA + c['id'] in new:
            add_vector(sync.JA + c['id'])

    # Ersatzmotive
    norm = lambda t: re.sub(r'\W', '', (t or '').lower())
    def metacards(c):
        ids = [sync.product_of(v) for v in c.get('variants_detailed') or []] + [sync.product_of(c)]
        return {products[i][1] for i in ids if i in products}
    same_card, same_dex = defaultdict(list), defaultdict(list)
    for c, i in [(c, c['id']) for c in src['de'] + src['en']] + [(c, sync.JA + c['id']) for c in src['ja']]:
        if i in rows and c.get('illustrator'):
            for m in metacards(c):
                same_card[m, norm(c['illustrator'])].append(rows[i])
            if c.get('dexId'):
                same_dex[tuple(c['dexId']), norm(c['illustrator'])].append(rows[i])

    ja, stand_in = [], 0
    for s in src['sets']['ja']:
        sets[sync.JA + s['id']] = {'n': sync.JA_SETS.get(s['id'], s['name']), 'o': s['cardCount'].get('official') or None, 'k': s['id']}
    for c in src['ja']:
        i, ill = sync.JA + c['id'], norm(c.get('illustrator'))
        entry = {'id': i, 'n': c['name'], 'l': c['localId'], 's': sync.JA + c['set']['id']}
        other = sync.other_names(c, names, lookup)
        if other:
            entry['t'] = other
        if i in rows:
            entry |= {'im': c['image'].replace(PREFIX, ''), 'v': [rows[i]]}
        elif ill:
            v = [r for m in metacards(c) for r in same_card.get((m, ill), [])] or same_dex.get((tuple(c.get('dexId') or []), ill), [])
            if v:
                entry['v'] = sorted(set(v))[:6]
                stand_in += 1
        ja.append(entry)
    np.concatenate([old, np.stack(vectors)]).tofile(DATA / 'index.bin')
    meta |= {'sets': sets, 'cards': cards, 'rest': rest, 'ja': ja}
    json.dump(meta, open(DATA / 'cards.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    print(f'{len(cards)} deutsche und englische Karten mit Bild, {len(rest)} ohne, {len(ja)} japanische, davon '
          f'{sum("im" in c for c in ja)} mit Bild und {stand_in} mit Ersatzmotiv')


if __name__ == '__main__':
    {'load': load, 'build': build}[sys.argv[1]]()
