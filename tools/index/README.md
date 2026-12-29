# Ablauf

Die Skripte arbeiten mit `/tmp/data`, `/tmp/img` und `/tmp/emb`.

1. `cards_de.json`, `cards_en.json` und `sets_de.json` von `https://api.tcgdex.net/v2/{de,en}/{cards,sets}` nach `/tmp/data` laden.
2. `mobilenet_v3_small.tflite` (nur zum Vergleich) nach `/tmp/models` legen, dann: `python3 download.py > /tmp/dl.log` lädt die Bilder. Karten aus TCG Pocket bleiben außen vor.
3. `node index.mjs` berechnet die Bildvektoren (benötigt Playwright).
4. `python3 ../build_index.py /tmp/data/manifest.json /tmp/emb large` schreibt `docs/data`.
