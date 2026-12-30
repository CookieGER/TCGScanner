# Ablauf

Die Skripte arbeiten mit `/tmp/data`, `/tmp/img` und `/tmp/emb`.

1. `cards_de.json`, `cards_en.json` und `sets_de.json` von `https://api.tcgdex.net/v2/{de,en}/{cards,sets}` nach `/tmp/data` laden.
2. `python3 download.py > /tmp/dl.log` lädt die Bilder. Karten aus TCG Pocket bleiben außen vor.
3. `node index.mjs` berechnet die Bildvektoren (benötigt Playwright).
4. `python3 ../build_index.py /tmp/data/manifest.json /tmp/emb` schreibt `docs/data`.

Danach kommen Englisch und Japanisch dazu:

5. `/tmp/img`, `/tmp/emb` und `/tmp/dl.log` leeren, dann `python3 languages.py load`.
6. `node index.mjs` noch einmal.
7. `python3 languages.py build` ergänzt `docs/data`. Danach `DATA` in `docs/scanner.js` hochzählen.

Für neue Karten in diesen beiden Sprachen reichen die Schritte 5 bis 7. `languages.py` braucht `numpy` und `tools/data/requirements.txt`.
