# TCGScanner

Web-App zum Scannen und Verwalten von Sammelkarten. Den Anfang machen deutsche Pokémon-Karten.

## Scanner-Test

`docs/` enthält eine Testseite ohne Build-Schritt. Sie erkennt Karten direkt im Browser:

1. MobileNet V3 berechnet einen Bildvektor, der mit `docs/data/index.bin` verglichen wird.
2. Tesseract liest die Kartennummer, zum Beispiel 006/165.
3. Nennen beide dieselbe Karte, wird der Treffer hervorgehoben.

Lokal starten: `python3 -m http.server -d docs 8000`, dann `http://localhost:8000` öffnen. Auf dem iPhone braucht die Kamera eine Adresse mit HTTPS.

## Kartenverzeichnis neu berechnen

Die Skripte in `tools/` laden die Kartenbilder von TCGdex, berechnen die Bildvektoren in Chromium und verdichten sie. Pfade und Reihenfolge stehen in `tools/index/README.md`. Die Bilder selbst liegen nicht im Repository.

Kartendaten und Bilder: [TCGdex](https://tcgdex.dev). Das Projekt steht in keiner Verbindung zu Nintendo oder The Pokémon Company.
