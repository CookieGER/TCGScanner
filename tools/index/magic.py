"""Baut das Kartenverzeichnis für Magic in docs/data/magic.

  magic.py load                          Kartendaten und Bilder laden (rund 2,5 GB), Bildliste für index.mjs schreiben
  ART=.07,.11,.86,.44 node index.mjs     Bildvektoren berechnen
  magic.py build                         cards.json, index.bin und projection.bin schreiben

Arbeitet mit /tmp/data, /tmp/img und /tmp/emb, die vorher leer sein müssen.
Dasselbe Motiv steckt oft in vielen Drucken. Verglichen wird je Motiv und Rahmen, den Druck nennt die Zeile
unten links auf der Karte. Das hält das Verzeichnis klein genug für ein iPhone.
"""
import base64
import json
import subprocess
import sys
import uuid
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools' / 'data'))
import magic  # noqa: E402
import sync  # noqa: E402

SOURCE, OUT = Path('/tmp/data/magic.json'), ROOT / 'docs' / 'data' / 'magic'

DIM, VIEWS = 256, [[0.07, 0.11, 0.86, 0.44]]   # Verglichen wird nur das Motiv, der Rahmen hilft kaum.


def look(card):
    """Drucke mit gleichem Ergebnis sehen für den Bildvergleich gleich aus."""
    face, effects = (card.get('card_faces') or [{}])[0], card.get('frame_effects') or []
    wide = card['border_color'] == 'borderless' or card.get('full_art') or 'extendedart' in effects
    return (card.get('illustration_id') or face.get('illustration_id') or card['id'], bool(wide),
            card['frame'] in ('1993', '1997'), 'showcase' in effects)


def load():
    for d in ('/tmp/img', '/tmp/emb', '/tmp/data'):
        Path(d).mkdir(exist_ok=True)
    prints, sets = {}, sync.get_json(f'{sync.SCRYFALL}/sets')['data']
    for c in sync.scryfall_cards():
        prints.setdefault((c['set'], c['collector_number']), {})[c['lang']] = c
    german = {c['oracle_id']: magic.name_of(c) for b in prints.values() for c in b.values() if c['lang'] == 'de' and c.get('oracle_id')}
    rows, pictures, cards = {}, [], []
    # Das neueste scharfe Bild steht für alle Drucke mit demselben Aussehen.
    for (code, number), both in sorted(prints.items(), key=lambda p: next(iter(p[1].values()))['released_at'], reverse=True):
        c = both.get('en') or both['de']
        if c['image_status'] not in ('lowres', 'highres_scan'):
            row = None
        else:
            row = rows.setdefault(look(c), len(pictures))
            if row == len(pictures):
                pictures.append(c['id'])
        cards.append([code, number, c['name'], german.get(c.get('oracle_id')) if 'de' not in both else magic.name_of(both['de']),
                      row, c['id'], int('de' in both)])
    json.dump({'cards': cards, 'sets': {s['code']: [s['name'], s.get('printed_size')] for s in sets}}, open(SOURCE, 'w'))
    json.dump(pictures, open('/tmp/data/manifest.json', 'w'))
    # curl hält die Verbindungen offen, das spart bei so vielen kleinen Dateien die meiste Zeit.
    jobs = ''.join(f'url = "https://cards.scryfall.io/grid/front/{p[0]}/{p[1]}/{p}.webp"\noutput = "/tmp/img/{n}.webp"\n'
                   for n, p in enumerate(pictures) if not Path(f'/tmp/img/{n}.webp').exists())
    subprocess.run(['curl', '-sS', '--fail', '-A', 'tcg-catalog-sync', '--parallel', '--parallel-max', '40', '--retry', '3', '-K', '-'],
                   input=jobs, text=True)
    Path('/tmp/dl.log').write_text('ok')
    print(f"{sum(1 for _ in Path('/tmp/img').iterdir())} von {len(pictures)} Bildern, {len(cards)} Karten")


def build():
    data = json.load(open(SOURCE))
    total = len(json.load(open('/tmp/data/manifest.json')))
    vectors = np.stack([np.fromfile(f'/tmp/emb/{n}', '<f4').reshape(2, -1)[1] for n in range(total)])   # Ansicht 1 ist das Motiv
    mean = vectors.mean(0)
    x = vectors - mean
    w, u = np.linalg.eigh(x.T @ x / len(x))      # wie in ../build_index.py
    p = (u[:, ::-1][:, :DIM] / np.sqrt(w[::-1][:DIM])).T
    y = x @ p.T
    y /= np.linalg.norm(y, axis=1, keepdims=True)
    OUT.mkdir(parents=True, exist_ok=True)
    np.clip(np.round(y * 127 * 3), -127, 127).astype('int8').tofile(OUT / 'index.bin')
    np.concatenate([mean, p.ravel()]).astype('<f4').tofile(OUT / 'projection.bin')
    names, sets, packed = {}, {}, []
    for code, number, english, german, row, picture, has_german in data['cards']:
        packed.append([sets.setdefault(code, len(sets)), number, names.setdefault((english, german), len(names)), row,
                       base64.b64encode(uuid.UUID(picture).bytes).decode().rstrip('='), has_german])
    json.dump({'dim': DIM, 'inDim': vectors.shape[1], 'scale': 127 * 3, 'views': VIEWS, 'model': 'mobilenet_v3_large.tflite', 'rows': total,
               'sets': {code: data['sets'][code] for code in sets}, 'names': [[e, *([g] if g and g != e else [])] for e, g in names], 'packed': packed},
              open(OUT / 'cards.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    print(f'{total} Motive, {len(packed)} Karten')


if __name__ == '__main__':
    {'load': load, 'build': build}[sys.argv[1]]()
