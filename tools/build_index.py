"""Verdichtet die Bildvektoren zum Verzeichnis für docs/data.
Aufruf: build_index.py manifest.json vektor-ordner modell(small|large) [dimensionen]"""
import json, os, sys
import numpy as np
man, emb, model = json.load(open(sys.argv[1])), sys.argv[2], sys.argv[3]
dim = int(sys.argv[4]) if len(sys.argv) > 4 else 256
SMALL = 1024
extra = json.load(open(os.path.join(os.path.dirname(sys.argv[1]), 'without_image.json')))  # nur über die Suche zu finden
keep, V = [], []
for i, c in enumerate(man):
    p = f'{emb}/{i}'
    if os.path.exists(p):
        v = np.fromfile(p, dtype='<f4')
        V.append(v[:SMALL] if model == 'small' else v[SMALL:]); keep.append(c)
    else: extra.append(c)
V = np.stack(V); mean = V.mean(0); X = V - mean
w, U = np.linalg.eigh(X.T @ X / len(X)); w, U = w[::-1][:dim], U[:, ::-1][:, :dim]
P = (U / np.sqrt(np.sqrt(w))).T.astype('<f4')          # halbes Whitening
Y = X @ P.T; Y /= np.linalg.norm(Y, axis=1, keepdims=True)
out = os.path.join(os.path.dirname(__file__), '..', 'docs', 'data')
np.clip(np.round(Y * 127), -127, 127).astype('int8').tofile(f'{out}/index.bin')
np.concatenate([mean.astype('<f4'), P.ravel()]).astype('<f4').tofile(f'{out}/projection.bin')
sets = {c['s']: {'n': c['sn'], 'o': c['o']} for c in keep + extra}
cards = [{'id': c['id'], 'n': c['n'], 'l': c['l'], 's': c['s'], 'im': c['im'].replace('https://assets.tcgdex.net/', '')} for c in keep]
rest = [{'id': c['id'], 'n': c['n'], 'l': c['l'], 's': c['s']} for c in extra]
json.dump({'dim': dim, 'inDim': V.shape[1], 'model': f'mobilenet_v3_{model}.tflite', 'sets': sets, 'cards': cards, 'rest': rest}, open(f'{out}/cards.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(cards), 'Karten,', len(rest), 'ohne Bild,', V.shape[1], '->', dim)
