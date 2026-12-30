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

Für neue Karten reichen die Schritte 5 bis 7, auch für deutsche und für Promos, deren Bild erst später kam. `languages.py` braucht `numpy` und `tools/data/requirements.txt`.

# Lorcana

Lorcana hat ein eigenes Verzeichnis in `docs/data/lorcana`. Mit leeren Arbeitsordnern und denselben Voraussetzungen wie oben:

1. `python3 lorcana.py load`
2. `ART=.05,.04,.9,.46 node index.mjs`
3. `python3 lorcana.py build`, danach bei `lorcana` in `docs/scanner.js` die Nummer der Daten hochzählen.

Neue Lorcana-Karten erscheinen von selbst in der Suche. Der Scanner kennt sie erst nach diesen Schritten.

# Magic

Magic hat ein eigenes Verzeichnis in `docs/data/magic`. Mit leeren Arbeitsordnern:

1. `python3 magic.py load` lädt rund 2,5 GB Bilder.
2. `ART=.07,.11,.86,.44 node index.mjs` braucht etwa 25 Minuten.
3. `python3 magic.py build`, danach bei `magic` in `docs/scanner.js` die Nummer der Daten hochzählen.

# Yu-Gi-Oh!

Yu-Gi-Oh! hat ein eigenes Verzeichnis in `docs/data/yugioh`. Mit leeren Arbeitsordnern:

1. `python3 ygo.py load` lädt rund 2 GB Bilder, höchstens zehn je Sekunde.
   Die Overframes aus `tools/data/overframe.json` kommen von Yugipedia, höchstens eins je Sekunde.
2. `ART=.1,.17,.8,.55 node index.mjs`
3. `python3 ygo.py build`, danach bei `yugioh` in `docs/scanner.js` die Nummer der Daten hochzählen.
