"""Baut das Kartenverzeichnis für Lorcana in docs/data/lorcana.

  lorcana.py load                        Kartendaten und kleine Bilder laden, Bildliste für index.mjs schreiben
  ART=.05,.04,.9,.46 node index.mjs      Bildvektoren berechnen
  lorcana.py build                       cards.json, index.bin und projection.bin schreiben

Arbeitet wie languages.py mit /tmp/data, /tmp/img und /tmp/emb, die vorher leer sein müssen.
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools' / 'data'))
import lorcana  # noqa: E402
import sync  # noqa: E402

SOURCE, OUT = Path('/tmp/data/lorcana.json'), ROOT / 'docs' / 'data' / 'lorcana'
BASE = 'https://api.lorcana.ravensburger.com/images/'
VIEWS = [[0, 0, 1, 1], [0.05, 0.04, 0.9, 0.46]]   # ganze Karte und Motiv
DIM = 256


def catalog():
    data = json.load(open(SOURCE))
    sets, set_texts, cards, texts, *_ = lorcana.rows(data['de'], data['en'])
    return sets, set_texts, cards, {(t[0], t[1]): t for t in texts}


def save_image(job):
    n, url = job
    path = Path(f'/tmp/img/{n}.webp')   # Der Browser erkennt das Format am Inhalt.
    try:
        request = sync.urllib.request.Request(url, headers={'User-Agent': 'tcg-catalog-sync'})
        path.exists() or path.write_bytes(sync.urllib.request.urlopen(request, timeout=40).read())
        return 1
    except OSError:
        return 0


def load():
    for d in ('/tmp/img', '/tmp/emb', '/tmp/data'):
        Path(d).mkdir(exist_ok=True)
    json.dump({lang: sync.get_json(sync.LORCANA.format(lang)) for lang in ('de', 'en')}, open(SOURCE, 'w'))
    _, _, cards, texts = catalog()
    # Das Motiv ist in beiden Sprachen gleich, ein Bild je Karte genügt.
    images = [(texts.get((c[0], 'de')) or texts[c[0], 'en'])[6] for c in cards]
    json.dump(images, open('/tmp/data/manifest.json', 'w'))
    with ThreadPoolExecutor(8) as pool:
        ok = sum(pool.map(save_image, enumerate(images)))
    Path('/tmp/dl.log').write_text('ok')
    print(f'{ok} von {len(images)} Bildern')


def build():
    sets, set_texts, cards, texts = catalog()
    vectors, parts, projection = [], [], []
    entries, rest = [], []
    for n, c in enumerate(cards):
        de, en = texts.get((c[0], 'de')), texts.get((c[0], 'en'))
        entry = {'id': c[0], 'l': c[2], 's': c[1]}
        for key, t in (('n', de), ('e', en)):
            if t:
                entry[key] = t[2]
        path = Path(f'/tmp/emb/{n}')
        if path.exists():
            vectors.append(np.fromfile(path, '<f4').reshape(len(VIEWS), -1))
            entries.append(entry | {k: t[6].removeprefix(BASE) for k, t in (('im', de), ('ie', en)) if t})
        else:
            rest.append(entry)
    vectors = np.stack(vectors)
    for k in range(len(VIEWS)):   # wie in ../build_index.py
        mean = vectors[:, k].mean(0)
        x = vectors[:, k] - mean
        w, u = np.linalg.eigh(x.T @ x / len(x))
        p = (u[:, ::-1][:, :DIM] / np.sqrt(w[::-1][:DIM])).T
        y = x @ p.T
        y /= np.linalg.norm(y, axis=1, keepdims=True)
        parts.append(np.clip(np.round(y * 127 * 3), -127, 127))
        projection += [mean, p.ravel()]
    OUT.mkdir(parents=True, exist_ok=True)
    np.stack(parts, 1).astype('int8').tofile(OUT / 'index.bin')
    np.concatenate(projection).astype('<f4').tofile(OUT / 'projection.bin')
    names = {(t[0], t[1]): t[2] for t in set_texts}
    listed = {}
    for s in sets:
        listed[s[0]] = {'n': names.get((s[0], 'de')), 'e': names.get((s[0], 'en')), 'o': s[5], 'k': s[3]}
    json.dump({'dim': DIM, 'inDim': vectors.shape[2], 'scale': 127 * 3, 'views': VIEWS, 'model': 'mobilenet_v3_large.tflite',
               'sets': listed, 'cards': entries, 'rest': rest, 'ja': []},
              open(OUT / 'cards.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    print(f'{len(entries)} Karten mit Bild, {len(rest)} ohne')


if __name__ == '__main__':
    {'load': load, 'build': build}[sys.argv[1]]()
