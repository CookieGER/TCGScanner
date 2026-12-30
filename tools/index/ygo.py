"""Baut das Kartenverzeichnis für Yu-Gi-Oh! in docs/data/yugioh.

  ygo.py load                          Kartendaten und Bilder laden (rund 2,5 GB), Bildliste für index.mjs schreiben
  ART=.1,.17,.8,.55 node index.mjs     Bildvektoren berechnen
  ygo.py build                         cards.json, index.bin und projection.bin schreiben

Arbeitet mit /tmp/data, /tmp/img und /tmp/emb, die vorher leer sein müssen. YGOPRODeck möchte, dass jedes Bild nur
einmal geholt wird. Alle Drucke einer Karte teilen sich ein Motiv, den Druck nennt die Nummer unter dem Bild (LOB-DE005).
"""
import io
import json
import sys
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / 'tools' / 'data'), str(ROOT / 'tools')]
import sync  # noqa: E402
import ygo as ygo_data  # noqa: E402

SOURCE, OUT = Path('/tmp/data/ygo.json'), ROOT / 'docs' / 'data' / 'yugioh'
DIM, VIEWS = 256, [[0.1, 0.17, 0.8, 0.55]]   # nur das Motiv


def load():
    for d in ('/tmp/img', '/tmp/emb', '/tmp/data'):
        Path(d).mkdir(exist_ok=True)
    cards = sync.get_json(f'{sync.YGO}/cardinfo.php?misc=yes')['data']
    german = ygo_data.german_names(cards, sync.get_json(f'{sync.YGO}/cardinfo.php?language=de')['data'], sync.get_json(sync.YGO_NAMES))
    sets, set_texts, prints, texts, *_ = ygo_data.rows(cards, german, sync.get_json(f'{sync.YGO}/cardsets.php'), [], [])
    names, dates, titles = {}, {s[0]: s[4] or '' for s in sets}, {t[0]: t[2] for t in set_texts}
    for card_id, lang, name, _, _, _, image, _ in texts:
        names.setdefault(card_id, {'image': image[4:]})[lang] = name
    rows, out = {}, []
    # Die neuesten Drucke stehen vorn, bei Gleichstand gewinnt der erste.
    for card_id, set_id, number, *_ in sorted(prints, key=lambda p: dates[p[1]], reverse=True):
        n = names[card_id]
        out.append([set_id[4:], number, n['en'], n.get('de'), rows.setdefault(n['image'], len(rows)), int(n['image']), int('de' in n)])
    # Overframes sind eigene Einträge mit eigenem Bild. Gibt es einen Druck nur so, ersetzen sie den gewöhnlichen.
    where, more = {f'{c[0]}-{c[1].lower()}': n for n, c in enumerate(out)}, {}
    for group, codes in ygo_data.OVERFRAMES.items():
        for code in codes:
            entry = [*out[where[code]][:4], rows.setdefault(f'of-{code}', len(rows)), f'of-{code}', 1]
            if group == 'only':
                out[where[code]] = entry
            else:
                more[where[code]] = entry
    out = [e for n, c in enumerate(out) for e in ([c, more[n]] if n in more else [c])]
    json.dump({'cards': out, 'sets': {s[4:]: [t, None] for s, t in titles.items()}}, open(SOURCE, 'w'))
    json.dump(list(rows), open('/tmp/data/manifest.json', 'w'))
    from PIL import Image
    pace, turn = threading.Lock(), [time.monotonic()]

    def fetch(job):
        n, number = job
        with pace:
            turn[0] = max(turn[0] + (.1 if number.isdigit() else 1.1), time.monotonic())
            wait = turn[0] - time.monotonic()
        time.sleep(wait)
        req = urllib.request.Request(f'{sync.YGO_PICTURES}/{number}.jpg' if number.isdigit() else ygo_data.overframe_url(number), headers={'User-Agent': 'tcg-catalog-sync'})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                image = Image.open(io.BytesIO(r.read())).convert('RGB')
            image.resize((360, round(image.height * 360 / image.width)), Image.LANCZOS).save(f'/tmp/img/{n}.webp', quality=70)
        except OSError as e:
            print(number, e)

    with ThreadPoolExecutor(12) as pool:
        list(pool.map(fetch, [(n, i) for n, i in enumerate(rows) if not Path(f'/tmp/img/{n}.webp').exists()]))
    Path('/tmp/dl.log').write_text('ok')
    print(f"{sum(1 for _ in Path('/tmp/img').iterdir())} von {len(rows)} Bildern, {len(out)} Karten")


def build():
    data, total = json.load(open(SOURCE)), len(json.load(open('/tmp/data/manifest.json')))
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
        packed.append([sets.setdefault(code, len(sets)), number, names.setdefault((english, german), len(names)), row, picture, has_german])
    json.dump({'dim': DIM, 'inDim': vectors.shape[1], 'scale': 127 * 3, 'views': VIEWS, 'model': 'mobilenet_v3_large.tflite', 'rows': total, 'prefix': 'ygo:',
               'codes': list(sets),   # JavaScript stellt Schlüssel wie 2020 sonst nach vorn
               'sets': {code: data['sets'][code] for code in sets}, 'names': [[e, *([g] if g and g != e else [])] for e, g in names], 'packed': packed},
              open(OUT / 'cards.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    print(f'{total} Motive, {len(packed)} Karten')


if __name__ == '__main__':
    {'load': load, 'build': build}[sys.argv[1]]()
