"""Verdichtet die Bildvektoren zum Verzeichnis für docs/data.
Aufruf: build_index.py manifest.json vektor-ordner [dimensionen]
Je Karte liegen zwei Vektoren hintereinander: ganze Karte und Motiv, beide in Graustufen."""
import json, os, sys
import numpy as np
man, emb = json.load(open(sys.argv[1])), sys.argv[2]
dim = int(sys.argv[3]) if len(sys.argv) > 3 else 256
VIEWS = [[0, 0, 1, 1], [0.06, 0.1, 0.88, 0.42]]  # wie in tools/index/embed.html
extra = json.load(open(os.path.join(os.path.dirname(sys.argv[1]), 'without_image.json')))  # nur über die Suche zu finden
keep, V = [], []
for i, c in enumerate(man):
    p = f'{emb}/{i}'
    if os.path.exists(p):
        V.append(np.fromfile(p, dtype='<f4').reshape(len(VIEWS), -1)); keep.append(c)
    else: extra.append(c)
V = np.stack(V); parts, projs = [], []
for k in range(len(VIEWS)):
    mean = V[:, k].mean(0); X = V[:, k] - mean
    w, U = np.linalg.eigh(X.T @ X / len(X)); w, U = w[::-1][:dim], U[:, ::-1][:, :dim]
    P = (U / np.sqrt(w)).T                               # Whitening
    Y = X @ P.T; Y /= np.linalg.norm(Y, axis=1, keepdims=True)
    parts.append(np.clip(np.round(Y * 127 * 3), -127, 127)); projs += [mean, P.ravel()]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'docs', 'data')
np.stack(parts, 1).astype('int8').tofile(f'{out}/index.bin')
np.concatenate(projs).astype('<f4').tofile(f'{out}/projection.bin')
sets = {c['s']: {'n': c['sn'], 'o': c['o']} for c in keep + extra}
cards = [{'id': c['id'], 'n': c['n'], 'l': c['l'], 's': c['s'], 'im': c['im'].replace('https://assets.tcgdex.net/', '')} for c in keep]
rest = [{'id': c['id'], 'n': c['n'], 'l': c['l'], 's': c['s']} for c in extra]
json.dump({'dim': dim, 'inDim': V.shape[2], 'scale': 127 * 3, 'views': VIEWS, 'model': 'mobilenet_v3_large.tflite', 'sets': sets, 'cards': cards, 'rest': rest}, open(f'{out}/cards.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(cards), 'Karten,', len(rest), 'ohne Bild')
