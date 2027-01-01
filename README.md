# TCGScanner

Web-App zum Scannen und Verwalten von Sammelkarten. Dabei sind Pokémon (Deutsch, Englisch, Japanisch), Disney Lorcana, Magic: The Gathering und Yu-Gi-Oh! (jeweils Deutsch, Englisch).

## Sammlung

`docs/sammlung/` ist die App: anmelden, Karten suchen, hinzufügen, filtern und sortieren. Auch sie kommt ohne Build-Schritt aus und spricht über `@supabase/supabase-js` direkt mit Supabase. Adresse und öffentlicher Schlüssel stehen in `docs/sammlung/config.js`. Der Schlüssel darf öffentlich sein, den Zugriff regelt die Row Level Security in der Datenbank.

- Konten legt man in Supabase unter Authentication an. „Allow new users to sign up“ muss ausgeschaltet sein.
- Der Wert einer Karte ist der Cardmarket-Trend. Weicht er mehr als das Zehnfache vom 30-Tage-Schnitt ab, zählt der Schnitt.

### Aufbau der Oberfläche

- Oben steht der Wert als Kachel mit kleiner Kurve. Ein Tipp öffnet Verlauf und Statistik.
- Die Leiste unten führt zu Sammlung, Tauschen, Suchen und Profil. Sammlung und Tauschen teilen sich `#view-collection` (`AREAS` in `app.js`), was darin steht, entscheidet `order.scope`, der Scanner öffnet sich als Fenster darüber.
- Die Sammlung hat die Reiter Karten, Ordner und Decks, Tauschen hat Wünsche, Abzugeben und Freunde. Versiegelte Produkte erreicht man über den Umschalter neben „Karten“. Sortieren und Filtern liegen zusammen hinter einem Knopf, die Sortierung merkt sich das Gerät.
- Das Spiel wählt man in der Wert-Kachel, bei „Tauschen“ und bei „Suchen“ in der Überschrift (`.switch`, Fenster `#which`). `view` gilt für Sammlung und Tauschen und kennt „Alle Spiele“, `game` gilt für Suche und Scanner und ist immer genau eines. `view` stellt `game` mit um, nicht umgekehrt.
- Zur Wahl stehen die Spiele, von denen es schon etwas gibt, und die unter „Meine Spiele“ gewählten (`profiles.games`). Bei nur einem Spiel fehlt die Auswahl überall.
- Kommt eine Karte aus einem anderen Spiel dazu, springt `view` auf „Alle Spiele“, damit sie zu sehen ist.
- Die Sprache steht im Knopf `.pool-open`, im Scanner zusammen mit dem Spiel.
- Unter „Suchen“ sind die Serien zugeklappt, bis auf die neueste. Was man auf- oder zuklappt, merkt sich das Gerät.
- `profil.js` verwaltet Name und Profilbild. Das Bild wird auf dem Gerät auf 192 × 192 Punkte verkleinert und steht als JPEG in `profiles.avatar`.
- Fenster kommen von unten und lassen sich an der Kopfzeile wegwischen (`fenster.js`). Die wichtigste Schaltfläche bleibt in der Leiste `.bar` am unteren Rand sichtbar.
- Das Bild in einer geöffneten Karte lässt sich antippen und erscheint groß (`gross.js`), in der App und in der Ansicht per Link. Ziehen neigt es, dabei schimmert die Folie je nach Spiel, Seltenheit und Ausführung (`foilOf` in `neigen.js`). Wo sie bei Lorcana sitzt, steht in der Tabelle `foil_masks`.
- Nach dem Speichern einer Karte lädt die App nur diesen Eintrag neu (`refreshOne`), nicht die ganze Sammlung.

### Schnellstart und Betrieb ohne Netz

- `docs/sw.js` hält alle Dateien der App auf dem Gerät. Er folgt ab `sammlung/index.html` den Verweisen, neue Module müssen also nirgends eingetragen werden. Bei jedem Start fragt er im Hintergrund nach Änderungen, tauscht den ganzen Satz auf einmal aus, und die App bietet „Jetzt laden“ an.
- Die großen Dateien des Scanners werden nur einmal geladen. Ändert sich etwas in `docs/data/` oder `docs/vendor/`, muss sich die Adresse ändern (`?v=` oder Ordnername), sonst bleibt die alte Fassung auf den Geräten.
- `docs/sammlung/computer.css` und `computer.js` bilden die Ansicht für den Computer. Wann sie gilt, steht nur einmal, als `media` am Verweis in `index.html` (ab 1000 Pixeln Breite, mit Maus). Auf iPhone und iPad bleiben beide ohne Wirkung. Regeln für alle Geräte gehören in `style.css`.
- `docs/sammlung/geraet.js` merkt sich den letzten Stand der Sammlung. Er steht beim Start sofort da, danach kommt der aktuelle aus der Datenbank. Beim Abmelden wird er gelöscht. Neue persönliche Daten, die auch ohne Netz sichtbar sein sollen, gehören in `keepStand`.
- Ohne Netz lässt sich alles ansehen, aber nichts ändern.

### Versionen

Jede sichtbare Änderung bekommt einen Eintrag oben in `docs/sammlung/versionen.js`. Die App zeigt die Historie im Profil.

### Sprachen

- Deutsche und englische Drucke sind dieselbe Karte mit derselben ID und demselben Preis, denn Cardmarket trennt sie nicht.
- Japanische Karten sind eigene Karten mit dem Präfix `ja:` und eigenen Cardmarket-Preisen. Die App zeigt den deutschen Namen dazu, ersatzweise den englischen. Er stammt aus der Produktliste von Cardmarket oder der Pokédex-Nummer.
- Bei einer Karte der Sammlung wechselt „Sprache“ zwischen Deutsch und Englisch direkt. Für Japanisch gibt es kein eindeutiges Gegenstück, dort schlägt `docs/sammlung/gegenstueck.js` Karten vor, sortiert nach Name, Illustrator, KP und Erscheinungstag. Der Eintrag bleibt derselbe (`openCard` mit `swapped`), nur Karte, Sprache und Ausführung ändern sich.
- Die lateinischen Namen der japanischen Sets stehen in `tools/data/ja_sets.json`. Fehlt dort ein neues Set, erscheint der japanische Name.
- Japanische Sets ohne Karten bei TCGdex fehlen. Sie kommen beim täglichen Lauf von selbst dazu, sobald TCGdex sie hat.

### Promokarten

TCGdex führt neue Promos (Reihe `mep`) früh, aber lückenhaft. `sync.py` gleicht das aus:

- Viele Bilder liegen bei TCGdex, ohne an der Karte zu stehen. `fetch_card` probiert ihre Adresse aus. Karten ohne Bild sind jeden Tag dran, nicht nur alle zwei Wochen.
- Gibt es auch dort keines, holt `sync.py pictures` es von Limitless (deutsch), ersatzweise von Scrydex (englisch), und legt es wie bei Yu-Gi-Oh! geschützt ab. In `image_url` steht dann `pkm:mep-116`, bei englischem Bild `pkm:en-…`. Hat TCGdex später ein eigenes Bild, gilt dieses. Welche Reihen das betrifft, steht in `PROMO_SETS`.
- Promos, die TCGdex nur englisch führt, bekommen in den Reihen aus `GERMAN_BEHIND` eine deutsche Zeile mit erschlossenem Namen (`store_missing_german`).
- Fehlt die Cardmarket-Nummer, sucht `link_products` sie über Name und Erweiterung, aber nur, wenn genau ein Produkt passt.

### Fehlende Pokémon-Karten und Bilder

Auch bei älteren Reihen hat TCGdex Lücken. Von Hand geprüfte Ergänzungen stehen in `tools/data/luecken.json`:

- `pictures`: Woher ein fehlendes Bild kommt. `DE:BRS_TG1` ist deutsch bei Limitless, `EN:…` englisch, `scrydex:mcd11-1` englisch bei Scrydex. Scrydex liefert für unbekannte Karten eine Kartenrückseite statt eines Fehlers, `SCRYDEX_BLANK` fängt das ab. Abgelegt werden die Bilder wie bei den Promos.
- `german`: Deutsche Namen zu Karten, die TCGdex nur englisch führt. Nur eintragen, wenn die Karte wirklich auf Deutsch erschienen ist, am besten nach einem deutschen Kartenbild.
- `sets`: Deutsche Namen der Trainer Kits, die TCGdex auf Deutsch nicht kennt. Der Scanner bietet diese Karten nicht als deutsche an, weil sie dieselben Bilder wie normale Karten zeigen.
- `broken`: Bilder, die TCGdex nennt, aber nicht ausliefert (`de:bw3-19`).

Japanische Karten ohne Bild bei TCGdex brauchen keinen Eintrag: `ja_sources` leitet die Adresse aus Set und Nummer ab, zuerst Limitless, dann Scrydex. Abweichende Namen und vertauschte Nummern stehen in `SCRYDEX_JA` und `JA_NUMBERS`. Die Bilder heißen `pkm:ja-M1L-077` und sind 400 Punkte breit (im Schnitt rund 40 KB). Neue Sets kommen so von selbst dazu. Ab `PICTURE_LIMIT` (900 MB) legt der Datenlauf nichts mehr ab, damit der Gratisspeicher von 1 GB nicht überläuft.

Ohne Bild bleiben rund 130 internationale und neun japanische Karten, vor allem ältere Trainer Kits und das „My First Battle“-Set.

### Mehrere Kartenspiele

`docs/sammlung/spiele.js` sagt, was die App über ein Spiel wissen muss: Name, Sprachen, Beispiele, Ausführungen. Zu welchem Spiel eine Karte gehört, steht am Anfang ihrer ID: `lor:` ist Lorcana, `mtg:` ist Magic, `ygo:` ist Yu-Gi-Oh!, ohne Vorsatz oder mit `ja:` ist es Pokémon. Zur Wahl steht ein Spiel erst, wenn der Katalog Sets davon hat.

Ein weiteres Spiel braucht:

- einen Eintrag in `GAMES` in `spiele.js`, `kalender.js` und `deckregeln.js`,
- eine Migration, die das Spiel in `games` einträgt, und einen Befehl in `sync.py`, der Karten, Ausführungen und `card_rules` füllt,
- die Nummer der Cardmarket-Dateien in `PRICE_GAMES` (`sync.py`),
- Bildvektoren in `docs/data/` und einen Eintrag in `GAMES` in `docs/scanner.js`,
- vorher eine Rechnung zum Platz in der Datenbank. Ein Wert im Preisverlauf belegt etwa 94 Byte.

Lorcana:

- Promos haben eigene Sets (`lor:P1`), weil ihre Nummern sonst doppelt wären.
- Normal und Foil sind bei Cardmarket ein Produkt mit zwei Preisen.
- Die Kartenbilder lassen sich anzeigen, aber nicht auslesen, weil der Bildserver das anderen Seiten nicht erlaubt. Der genaue Bildvergleich bei Binderseiten und die Ablage auf dem Gerät entfallen deshalb.

Magic:

- Die Karten kommen aus den Massendaten von Scryfall (`sync.py magic`, `tools/data/magic.py`), im Zeitplan nur montags. Nur gedruckte Karten auf Deutsch oder Englisch, ohne Art Series und Sammlerstücke.
- Setnamen gibt es dort nur auf Englisch. Fehlt ein deutsches Bild, erscheint das englische.
- `image_url` enthält nur die Kennung (`scryfall:…`), `pictureUrl` in `spiele.js` macht daraus die Adresse.
- Ein Preisverlauf entsteht nur für Karten in Sammlungen und Wunschlisten (`OWNED_HISTORY` in `sync.py`), aktuelle Preise gibt es für alle. Der ganze Verlauf passt nicht in die 500 MB des kostenlosen Tarifs.
- Viele Drucke gibt es nur auf Englisch. Wie viele Karten ein Set je Sprache hat, steht in `set_texts.total_count`.
- Commander stehen nicht gesondert im Deck. Geprüft wird, ob eine legendäre Kreatur zu allen Farben passt. Für Sideboards fehlt die Oberfläche.

Yu-Gi-Oh!:

- Die Karten kommen von YGOPRODeck (`sync.py ygo`, `tools/data/ygo.py`), im Zeitplan nur montags. Eine Karte ist ein Druck (`ygo:lob-005`), auf Deutsch und Englisch derselbe. Setnamen und Bilder gibt es nur auf Englisch, die Setkürzel sind die englischen. Einzelne alte deutsche Sets heißen auf der Karte anders.
- Overframes (Motiv über den Rahmen hinaus) trennt YGOPRODeck nicht von der gerahmten Fassung. `tools/data/overframe.json` listet sie von Hand, mit dem Bildnamen bei Yugipedia, `spiele.js` nennt dieselben Drucke für die Anzeige. Bei neuen Sets beide Listen ergänzen und das Verzeichnis des Scanners neu berechnen.
- YGOPRODeck kennt für viele Karten seit Herbst 2022 keinen deutschen Namen. Die übrigen kommen aus [yaml-yugi](https://github.com/DawnbrandBots/yaml-yugi). Wo auch dort keiner steht, trägt die deutsche Zeile den englischen Namen, damit die Karte in der Übersicht nicht fehlt.
- Jede Seltenheit eines Drucks ist eine Ausführung, `finish` enthält ihr Kürzel. Die Namen dazu stehen in `RARITIES` in `spiele.js`, die Reihenfolge ist dieselbe wie in `tools/data/ygo.py`.
- Cardmarket nennt in seinen freien Dateien weder Set noch Seltenheit. `products_of` ordnet das Set über seinen Inhalt zu und die Seltenheiten über die Reihenfolge der Produktnummern, geprüft an den Preisen. Das ist erschlossen, nicht dokumentiert. Wo es nicht aufgeht, fehlt der Preis, bei rund 9 % der Ausführungen.
- YGOPRODeck verbietet das Verlinken der Bilder. `sync.py pictures` legt verkleinerte Kopien im geschützten Bereich `karten` von Supabase Storage ab, `docs/sammlung/bilder.js` lädt sie nach der Anmeldung. Wer eine Sammlung per Link ansieht, bekommt sie nicht zu sehen.
- Decks: Das Side Deck steht in `deck_cards.zone`, Karten fürs Extra Deck erkennt die App an ihrer Art. Listen lassen sich als Text oder YDK einfügen. Verbotene und begrenzte Karten stehen als Merkmal `max:N` in `card_rules`.

### Kalender für neue Sets

`docs/sammlung/kalender.js` zeigt über der Set-Liste das nächste Set und öffnet den Kalender.

- Erschienene Sets kommen aus dem Katalog. Angekündigte stehen in `docs/sammlung/termine.js` und werden von Hand gepflegt, denn eine freie Datenquelle mit deutschen Namen gibt es dafür nicht.
- Bei jeder Durchsicht `CHECKED` auf den Tag setzen und die Nummer hinter `termine.js?v=` in `kalender.js` erhöhen. `confirmed: true` nur, wenn der Hersteller Name und Datum genannt hat.
- Taucht ein Set im Katalog auf, verdrängt es den Eintrag über `ids` oder den Namen.
- Weitere Spiele: Eintrag in `GAMES` und Termine mit passendem `game`. Ab zwei Spielen steht der Name des Spiels an jeder Zeile.

### Preisentwicklung

`docs/sammlung/verlauf.js` zeichnet die Kurven für die ganze Sammlung und für jede Karte und listet die größten Veränderungen auf. Tagespreise gibt es ab dem 30.12.2026, frühere bietet Cardmarket nicht an.

- Die Sammlungskurve bewertet die heutigen Karten mit den Preisen von damals. Eine neu eingetragene Karte lässt sie also nicht springen.
- Auch im Verlauf gilt der bereinigte Preis. `sync.py` speichert ihn beim Abruf in `price_history.price` und `price_foil`.

### Versiegelte Produkte

`docs/sammlung/versiegelt.js` enthält Suche, Bestand und Fenster, `tools/data/sealed.py` bereitet die Daten auf (`sync.py sealed`, täglich).

- Quelle sind die freien Produktlisten von Cardmarket (`products_nonsingles_N.json`) und dieselben Preisdateien wie bei den Karten. `CATEGORIES` legt fest, was in die App kommt. Münzen, Sammelposten, leere Tins und Sets aus Einzelkarten bleiben draußen.
- Das Set ergibt sich aus der Erweiterungsnummer, die Karten und Produkte bei Cardmarket teilen. Daraus entsteht bei Pokémon die deutsche Bezeichnung (`title`), sonst bleibt die englische.
- `price_of` prüft den Trend gegen Durchschnitt und günstigstes Angebot. Einen 30-Tage-Schnitt gibt es für diese Produkte nicht. Widersprechen sich die Angaben um mehr als das Zehnfache, bleibt der Preis leer.
- Einen Verlauf gibt es nur für Produkte, die jemand besitzt (`sealed_price_history`), beginnend mit dem Preis beim Eintragen.
- Produktfotos sind nicht frei verfügbar. Die App zeichnet die Art des Produkts und verlinkt die Seite bei Cardmarket.
- Ordner, Wünsche, Tausch, Freunde, Link-Ansicht und Preisalarm kennen versiegelte Produkte nicht.

### Statistik

`docs/sammlung/statistik.js` rechnet im Browser aus den geladenen Einträgen, ohne eigene Abfrage.

- Der Gewinn seit dem Kauf zählt nur Karten, die einen Kaufpreis und einen heutigen Preis haben. Wie viele das sind, steht dabei.
- Ein Tipp auf eine Zeile der Verteilung filtert die Sammlung danach.

### Ordnung

`docs/sammlung/ordnung.js` enthält Ordner, Wunschliste, Tauschliste und die Mehrfachauswahl.

- Eine Karte kann in mehreren Ordnern liegen. Ordner gelten für den ganzen Eintrag. Wer Exemplare trennen will, legt einen zweiten Eintrag an. Beim Hinzufügen werden nur Einträge mit gleichen Angaben und gleichen Ordnern zusammengezählt.
- Die Tauschliste ist eine Zahl am Eintrag (`trade_quantity`), nie größer als die Anzahl.
- Vormerken ändert nie die Anzahl. Es geht im Eintrag selbst, nach „Auswählen“ über „Zum Tausch“ und beim Öffnen einer vorhandenen Karte aus Suche, Set oder Scanner (Bereich „Schon in deiner Sammlung“, speichert sofort).
- Die Ansicht (`layout` in `app.js`: Raster, Liste, Nur Bilder) gilt für Karten, Ordner, Wünsche und „Abzugeben“ und bleibt auf dem Gerät gespeichert. Zeilen und Bilder sind auch `.pocket`, damit Auswahl und Tasten gleich arbeiten.
- Gelöscht wird einzeln oder nach „Auswählen“ gesammelt (`removeItems` in `app.js`), immer ganze Einträge. Bei mehreren fragt die App nach. „Rückgängig“ setzt die gelöschten Zeilen samt Ordnern wieder ein, Herzen von Freunden kommen nicht zurück.
- Ein Wunsch gilt für eine bestimmte Ausführung oder für alle. Er verschwindet, sobald eine passende Karte in die Sammlung kommt.

- Automatische Ordner haben Regeln (`folders.rules`) statt fester Karten. Ihren Inhalt berechnet die App, in `folder_items` steht dazu nichts.

### Illustratoren

- `cards.illustrator` hält die Angabe der Quelle. Bei mehreren Namen („A / B“, „A & B“) zählt die Karte für jeden. Verglichen wird ein Schlüssel ohne Leer- und Satzzeichen, weil die Quellen denselben Namen verschieden schreiben. Aufteilung und Schlüssel stehen doppelt, in `docs/sammlung/zeichner.js` und in der Datenbank (`artist_names`, `artist_keys`), und müssen gleich bleiben.
- Ein Illustrator öffnet sich in der Suche wie ein Set (`openSet` mit `artist`), ohne Master-Set und Binder. Die Sprache lässt sich dort wechseln.
- Yu-Gi-Oh! nennt keinen Illustrator. Bei Pokémon fehlt die Angabe bei rund 2 % der deutschen und 13 % der japanischen Karten, dort vor allem in alten Reihen.

### Master-Sets

In der Set-Ansicht zählt der Schalter „Master-Set“ (in der Set-Liste „Als Master-Sets zählen“) jede Karte in jeder gewöhnlichen Ausführung. Was dazugehört, legt die Sicht `master_variants` fest: Normal, Holo und Reverse samt Musterfolien. Stempel, andere Auflagen, Übergrößen und Folien aus Themendecks sind Sonderdrucke. Sie zählen nur, wenn es die Karte nicht anders gibt.

### Set-Binder und Cardmarket

`docs/sammlung/setbinder.js` zeigt ein Set als Binder. In `binders` steht nur Set, Sprache, Art und Fächerzahl, den Inhalt berechnet die App aus Katalog und Sammlung. Ein Binder füllt sich deshalb von selbst. Mit `any_lang` füllen deutsche und englische Karten dasselbe Fach, sie haben im Katalog dieselbe ID. Japanische Sets sind eigene Sets. Kommt dann eine Karte in der anderen Sprache dazu, löscht der Trigger `any_lang_wish` auch den Wunsch. Beim Öffnen liegen sofort leere Hüllen da, die Karten kommen aus demselben Vorrat auf dem Gerät wie in der Set-Ansicht (`keptSet` und `freshSet` in `app.js`) und werden nach einer Stunde nebenher erneuert.

Das Cover (`cover.js`) besteht aus einer Farbe und höchstens einem Motiv: Karte des Sets, Emoji oder eigenes Foto. Karte und Emoji lassen sich verschieben und vergrößern (`place`: Mitte und Vergrößerung, leer ist der Startwert). Ohne eigenes Motiv füllt die wertvollste eigene Karte den Einband. Gibt es keine, liefert `binder_fronts` die wertvollste des Sets, die App zeigt sie blass. `logo` blendet das Set-Logo ein, ersatzweise den Setnamen. Fotos verkleinert die App auf 273 × 384 Punkte (höchstens 100.000 Zeichen) und legt sie in `binder_photos` ab, lesbar nur für die eigene Person. Ein neues Foto bekommt eine neue Nummer, deshalb lädt die App jedes nur einmal. Die nächtliche Sicherung merkt sich nur die Nummer, die selbst gespeicherte Datei enthält auch das Foto.

`docs/sammlung/cardmarket.js` schreibt fehlende Karten als Text für das Feld „Deckliste hinzufügen“ einer Wants-Liste:

- „Jeder Druck“ schreibt bei Pokémon Name und Attacken, `1x Umbreon EX Moon Mirage Onyx`. So steht es in der Anleitung von Cardmarket, trifft aber auch Drucke aus anderen Sets.
- „Dieser Druck“ schreibt `4x High Tide (V.1) (Fallen Empires)`. Das ist für Magic und Yu-Gi-Oh! dokumentiert. Pokémon brauchen zusätzlich die Attacken, `1x Alolan Exeggutor Scale Up Mega Drain (V.1) (30th Celebration)`, sonst lehnt Cardmarket sie ab (dort ausprobiert am 30.12.2026).
- Karten- und Setnamen müssen englisch sein, auch auf der deutschen Seite.
- Steht eine Karte schon ohne Set in der Wants-Liste, zählt Cardmarket neue Zeilen dort dazu, und die Angabe des Sets geht verloren. Deshalb am besten in eine leere Liste einfügen.
- „Karten einzeln bei Cardmarket öffnen“ verlinkt jede Karte über ihre Produktnummer, falls eine Zeile nicht erkannt wird.
- `sync.py products` bereitet die Namen täglich aus der Produktliste vor (`cardmarket_products`). Die Versionsnummer ist der Rang der Produktnummer unter gleichen Karten einer Erweiterung. Verglichen mit bekannten Adressen bei Cardmarket stimmt das, dokumentiert ist es nicht.
- Fehlt `expansion`, lässt sich der Druck nicht eindeutig angeben, und es bleibt bei Name und Attacken. Das betrifft Setnamen mit „&“, Trainer wie „Boss's Orders - Ghetsis“, Sonderdrucke in anderen Erweiterungen und verschiedene Karten gleichen Namens in einem Set, wenn keine Attacken sie unterscheiden.
- Bei Lorcana erwartet Cardmarket Kürzel wie `(PR1)` statt Setnamen, die Liste der Kürzel fehlt uns. Dort steht nur der Name, und Cardmarket nimmt jeden Druck. Wants-Listen gelten je Spiel, die Wunschliste wird danach getrennt.
- „Welche Karten?“ grenzt die Liste nach Seltenheit und Höchstpreis je Karte ein, für die Wunschliste und den Text. Mit Höchstpreis fallen Karten ohne bekannten Preis heraus.
- Reverse, Foil und Kartennummern kennt das Feld nicht. Eine Wants-Liste fasst 150 Einträge, längere Listen teilt die App auf.

### Preisalarm

`docs/sammlung/alarm.js` meldet das Gerät an und zeigt Einstellungen und letzte Alarme. Wann gemeldet wird, steht in `make_price_alerts` (Migration 0010).

- Wunschpreis: einmal beim Erreichen. Erst wenn der Preis danach 5 % über dem Wunsch lag, zählt ein neues Erreichen. War er schon beim Eintragen erreicht, kommt keine Mitteilung.
- Anstieg: Karten der Sammlung, verglichen mit dem Preis vor einer Woche, ab dem eingestellten Prozentwert und mindestens 2 €.
- `.github/workflows/preisalarm.yml` ermittelt und verschickt morgens (`sync.py alerts`), getrennt vom nächtlichen Preisabruf. Von Hand gestartet schickt er auf Wunsch eine Testmitteilung an alle Geräte.
- Das Schlüsselpaar für den Versand legt `sync.py migrate` an. Es liegt im Schema `sync`, das von außen nicht erreichbar ist. Wird es ersetzt, melden sich die Geräte beim nächsten Öffnen der App neu an.
- Auf dem iPhone braucht es iOS 16.4 und die App auf dem Home-Bildschirm.

### Decks

`docs/sammlung/decks.js` ist die Oberfläche, `docs/sammlung/deckregeln.js` enthält die Regeln und das Lesen und Schreiben von Decklisten.

- Ob eine Karte fehlt, entscheidet der Spielschlüssel (`card_rules.play_key`). Er ist bei allen Drucken gleich, die im Spiel dieselbe Karte sind. Bei Pokémon gehören Name, KP, Attacken und Fähigkeiten dazu, bei Trainer- und Energiekarten nur der Name. Japanische Karten zählen getrennt.
- `sync.py rules` erneuert diese Angaben täglich. Ist ein Druck in einem Format erlaubt, gelten es auch ältere Drucke derselben Karte. Verbotene Karten kennt TCGdex.
- Jedes Deck rechnet mit der ganzen Sammlung. Liegt eine Karte auch in einem anderen Deck, steht das an der Zeile.
- Der Preis für Fehlendes nimmt den günstigsten Druck. Basis-Energien stehen getrennt und kosten nichts.
- Lorcana: mindestens 60 Karten, höchstens zwei Tintenfarben, höchstens vier gleiche. Ausnahmen stehen als Merkmal `max:N` an der Karte. Decklisten kommen im Format von Dreamborn.
- Ein weiteres Spiel braucht einen Eintrag in `GAMES` (Deckgröße, Formate, Abschnitte, Prüfung) und eigene Zeilen in `card_rules`. Ein Side Deck bekommt es mit `side`.

### Punktezähler

`docs/sammlung/zaehler.js` zählt Punkte beim Spielen, zu öffnen unter „Sammlung“, „Decks“. `RULES` beschreibt je Spiel Startwert, Anzahl der Spieler, Schrittweiten und Ende.

- Der Stand liegt nur im Speicher des Geräts (`punktestand`). Nach zwölf Stunden Pause beginnt ein neues Spiel mit denselben Einstellungen.
- Schnelles Tippen gilt als eine Änderung und geht mit einem Schritt zurück. Auch ein versehentlich gestartetes neues Spiel lässt sich zurücknehmen.
- Das Ende wird nur angezeigt, weiterzählen geht immer, weil einzelne Karten die Regeln ändern.
- Commander-Schaden zieht zugleich Lebenspunkte ab. Es gibt ihn nur bei 40 Lebenspunkten.
- Der Bildschirm bleibt an, solange der Zähler offen ist (auf dem Home-Bildschirm ab iOS 18.4).

### Freunde und Tauschabgleich

`docs/sammlung/freunde.js` enthält Anfragen, Freigabe, den Bestand der Freunde und den Tauschabgleich.

- Man fragt über die E-Mail-Adresse des Kontos an. Jede Seite entscheidet selbst, ob sie die eigene Sammlung freigibt, und kann das jederzeit zurücknehmen.
- Die Zugriffsregeln der Sammlung bleiben „nur eigene Einträge“. Freunde lesen nur über die Funktionen `friend_items` und `friend_wishes`. Kaufpreis, Kaufdatum, Notiz, Ordner und Wunschpreis liefern sie nicht. Wer Sammlungsdaten um Persönliches erweitert, muss dort nichts tun, solange es privat bleiben soll.
- Neue Karten liefert `friend_news` (je Freund höchstens zwölf aus 30 Tagen), Herzen laufen über `friend_heart` und `friend_hearts`. Ein Herz hängt am Eintrag in der Sammlung: Wird er gelöscht oder die Sammlung durch eine Sicherung ersetzt, ist es weg. Herzen lösen keine Mitteilung aus.
- Das Profilbild liefert `friend_list` nur bei einer beidseitig bestätigten Freundschaft, nicht bei offenen Anfragen.
- Wer sehen darf, entscheidet allein `friends_sharing_with_me`.
- Der Abgleich vergleicht Wunschlisten mit dem Bestand der anderen Seite und zeigt zusätzlich Tauschkarten, die drüben fehlen. Sprache und gewünschte Ausführung müssen passen.
- In der Set-Ansicht gilt eine Karte als tauschbar, wenn sie mir fehlt und ein Freund sie auf der Tauschliste oder in derselben Ausführung und Sprache mindestens doppelt hat. Mit Master-Set zählt jede Ausführung einzeln.
- Neue Anfragen meldet `.github/workflows/anfragen.yml` tagsüber halbstündlich als Mitteilung (`sync.py requests`), an Geräte, die im Preisalarm eingeschaltet sind. Jede Anfrage höchstens einmal.
- Freundschaften und Freigaben stehen nicht in der Sicherung, sonst könnte ein alter Stand eine zurückgenommene Freigabe wiederherstellen.

### Tauschrechner

`docs/sammlung/tausch.js` stellt zwei Seiten gegenüber und vergleicht ihren Wert. `docs/sammlung/abschluss.js` trägt den Tausch ein.

- „Du gibst“ kommt aus der eigenen Sammlung, „Du bekommst“ aus der Sammlung eines Freundes oder aus dem ganzen Katalog.
- Fair heißt: höchstens 5 % oder 50 Cent Unterschied (`FAIR`, `FAIR_CENTS`). Fehlt ein Preis, gibt es kein Urteil.
- Auf dem Gerät wird kein Tausch gespeichert, auch weil Daten von Freunden dort nicht bleiben sollen.
- Allein ändert `trade_complete` nur die eigene Sammlung. Mit einem Freund legt `trade_propose` einen Vorschlag an (`trades`), und erst `trade_accept` des Freundes tauscht die Karten in beiden Sammlungen aus, ganz oder gar nicht. Die Zugriffsregel der Sammlung bleibt „nur eigene Einträge“, `trades` ist nur über die Funktionen erreichbar.
- Abgezogen wird zuerst vom gewählten Eintrag, dann von gleichen Karten, die zum Tauschen vorgemerkt sind. Für Karten aus dem Katalog wird niemandem etwas abgezogen. Fehlt beim Annehmen eine Karte, ändert sich nichts.
- Neue Karten erfüllen passende Wünsche, wie beim Hinzufügen von Hand. Der Tauschwert wird nur auf Wunsch zum Kaufpreis, jede Seite entscheidet das für sich.
- Vor jedem Tausch entsteht eine Sicherung (`before_trade`), je Person bleiben die letzten fünf.
- Vorschläge und Antworten meldet `anfragen.yml` wie Freundschaftsanfragen. Endet die Freundschaft, verschwinden sie.

### Sammlung per Link

`docs/sammlung/teilen.js` ist das Fenster im Konto, `docs/sammlung/zeigen.html` mit `zeigen.js` die öffentliche Ansicht ohne Anmeldung.

- Je Person gibt es höchstens einen Link (`share_links`). Abschalten löscht ihn, ein neuer bekommt ein neues Kennwort. Das Kennwort vergibt die Datenbank. Es steht hinter dem `#` und landet deshalb nicht in Serverprotokollen.
- Ohne Anmeldung ist nur die Funktion `shared_collection` aufrufbar, und nur ein gültiges Kennwort liefert etwas. Sie zählt jede Angabe einzeln auf. Neue Spalten der Sammlung bleiben also privat, bis man sie dort einträgt.
- Preise und Wunschliste sind anfangs aus. Sind die Preise aus, verlassen sie die Datenbank gar nicht erst.
- Der Link steht nicht in der Sicherung, aus demselben Grund wie die Freundschaften.

### Sicherung und Import

`docs/sammlung/sicherung.js` ist das Fenster dazu, `docs/sammlung/import.js` liest fremde CSV-Dateien und ordnet die Zeilen dem Katalog zu.

- Die Sicherungsdatei (JSON) enthält Karten, versiegelte Produkte, Ordner, Decks, Wunsch- und Tauschliste. Die Tabelle für Excel ist nur zum Ansehen und Weitergeben gedacht.
- Der tägliche Lauf legt geänderte Sammlungen in `collection_backups` ab: 30 Tage lang jeden Stand, danach ein Jahr lang einen pro Monat. Das hilft bei Versehen, aber nicht, wenn die Datenbank selbst verloren geht. Dafür ist die Datei da.
- `docs/sammlung/markt.js` liest Käufe aus Cardmarket: die Datei je Bestellung (`ArticlesFromShipment….csv`, auch mehrere) über die Produktnummer, kopierten Text wie eine Wants-Liste über Set und Nummer oder „(V.1) (Erweiterung)“. Die Vorschau fragt je Karte nach der Anzahl. Noch nicht Angekommenes liegt im Ordner „Unterwegs“, `ordnung.js` löst ihn auf.
- Wiederherstellen und Import laufen über `collection_load`, ganz oder gar nicht. Vorher entsteht immer eine Sicherung.
- Die Spalten von Collectr und TCGplayer sind bekannt. Bei anderen Apps werden sie am Namen erkannt oder von Hand zugeordnet. Abweichende Setnamen stehen in `ALIAS`.
- Bewertungen wie PSA 9 landen in der Notiz, andere Spiele und versiegelte Produkte werden beim CSV-Import übersprungen und aufgelistet.

### Scannen

`docs/sammlung/scan.js` öffnet die Kamera und nutzt dieselbe Erkennung wie die Testseite (`docs/scanner.js`, `docs/capture.js`). Der Scanner lädt erst beim ersten Öffnen, etwa 45 MB. Die Sprache erkennt er selbst (`resolveFrames` in `docs/binder.js`, wie bei Serie und Binderseite). Die gewählte Sprache kommt zuerst dran, die anderen nur, wenn sie besser passen. Karten, die es nur auf Englisch gibt, findet er so auch bei eingestelltem Deutsch. Bei japanischen Karten zählen nur Bild und Nummer. Bei einem sicheren Treffer erscheint gleich das Kartenfenster, sonst eine Auswahl. Ob eine Karte Normal, Holo oder Reverse Holo ist, erkennt der Scanner nicht, das wählt man selbst.

In der Auswahl „Welche Karte ist es?“ sucht `listHits` in allen Sprachen des Spiels. Wählt man dort eine Sprache, zeigt `versions` in `docs/scanner.js` die Vorschläge in dieser Sprache: gleiche Karte, gleiches Motiv oder gleicher Name.

#### Automatisches Foto

Bei „Karte“ und „Serie“ löst die App selbst aus. `docs/auto.js` sieht dafür mehrmals je Sekunde ein kleines Kamerabild an:

- Ausgelöst wird, wenn 0,6 Sekunden lang nichts wackelt und Kartenkanten am Rahmen zu sehen sind.
- Die zuletzt aufgenommene Karte löst kein zweites Mal aus, auch wenn sie zwischendurch weg war. Für ein weiteres Exemplar drückt man den Auslöser.
- Über einem offenen Fenster, während einer Erkennung im Einzelscan und bei sechs wartenden Karten in der Serie pausiert es.
- „Auto“ oben links schaltet es ab, das Gerät merkt sich das.

#### Ganze Binderseiten

Im Scanner gibt es neben „Karte“ den Modus „Binderseite“ (`docs/sammlung/seite.js`). Er erkennt beliebig viele Karten auf einem Foto, eine Fächerzahl muss niemand einstellen.

1. `docs/binder.js` sucht Rechtecke im Kartenformat. Alle Karten einer Seite sind etwa gleich groß, das sortiert Fächer, Nähte und Toploader aus.
2. Das Bildmodell schlägt je Fundstelle Karten vor. `docs/align.js` legt deren Vergleichsbild (von TCGdex geladen) genau auf das Foto. Die Übereinstimmung entscheidet: richtige Karten erreichen meist über 0,75, falsche selten 0,6. Die Schwelle ist `MATCH`.
3. Sichere Karten verraten Größe und Schräge der Seite, damit sucht ein zweiter Durchgang die übrigen.
4. Der Namenszug im Vergleichsbild zeigt, ob der Druck wirklich deutsch ist. Name und Nummer liest Tesseract, wo das Bild nicht reicht, etwa bei Promos ohne Vergleichsbild. Fehlt das eigene Bild einer japanischen Karte, stehen die ähnlichsten japanischen Karten oben und warten auf Bestätigung.

Bei Magic teilen sich viele Drucke ein Motiv und damit eine Zeile im Verzeichnis. Den Druck bestimmen Nummer und Setkürzel unten links, sonst wählt man ihn aus. Bei Yu-Gi-Oh! ist es ebenso, dort steht die Nummer unter dem Bild (`LOB-DE005`). Die Seltenheit erkennt der Scanner nicht.

Bei Lorcana gibt es kein Vergleichsbild. Dort entscheiden der gelesene Name und der Abstand zum zweitbesten Treffer, es bleiben also mehr Karten zum Bestätigen.

Von Hand sucht `search` in `scanner.js` nach Name, Nummer, Setname oder aufgedrucktem Kürzel („Geowaz JTG“). Die Kürzel kommen aus der Tabelle `sets` (`abbreviation`).

Übernommen werden nur sichere und von Hand bestätigte Karten. `addMany` in `app.js` lässt sich nach einem Verbindungsfehler wiederholen, ohne doppelt zu zählen. Ohne Netz fehlen die Vergleichsbilder, sofern sie nicht schon auf dem Gerät liegen, dann muss man mehr Karten bestätigen.

#### Serien-Scan

Für eine Seite genügt ein einziges scharfes Kamerabild, meist das erste beim Auslösen. `sharpness` in `docs/capture.js` misst die Schärfe. Unter `SHARP` folgen bis zu 1,2 Sekunden lang weitere Bilder, danach fragt die App. Die Schwelle stammt von vier echten Binderfotos, künstlich unscharf gemacht: Darunter erkannte der Scanner weniger als halb so viele Karten sicher. Einzelkarte und Serie nehmen drei Bilder in rund 0,4 Sekunden auf. „Foto gemacht“ (`taken` in `scan.js`) erscheint erst, wenn alle Bilder da sind.

Der Modus „Serie“ nimmt Karte für Karte auf und erkennt nebenher (`resolveFrames` in `binder.js`), auch mehrere ausgewählte Fotos auf einmal. Geprüft wird am Ende in derselben Liste wie bei Binderseiten. Die Serie liegt bis zum Übernehmen auf dem Gerät (`geraet.js`) und übersteht einen Neustart der App. Beim Abmelden wird sie gelöscht.

## Scanner-Test

`docs/` enthält eine Testseite (`docs/index.html`) ohne Build-Schritt. Sie erkennt Karten direkt im Browser:

1. `docs/rectify.js` findet die Kartenkanten und entzerrt die Karte.
2. MobileNet V3 berechnet je einen Bildvektor für die ganze Karte und das Motiv, beide in Graustufen. So stört der Glanz von Holo-Karten weniger. Verglichen wird mit `docs/data/index.bin`.
3. Tesseract liest Kartenname und Kartennummer, zum Beispiel 006/165.
4. Passt die Nummer und zusätzlich Bild oder Name, wird der Treffer hervorgehoben.

Pro Scan wertet die Seite drei kurz nacheinander aufgenommene Bilder aus.

Lokal starten: `python3 -m http.server -d docs 8000`, dann `http://localhost:8000` öffnen. Auf dem iPhone braucht die Kamera eine Adresse mit HTTPS.

## Kartenverzeichnis neu berechnen

Die Skripte in `tools/` laden die Kartenbilder von TCGdex, berechnen die Bildvektoren in Chromium und verdichten sie. Pfade und Reihenfolge stehen in `tools/index/README.md`. Die Bilder selbst liegen nicht im Repository.

## Katalog und Preise

`tools/data/sync.py` füllt eine Postgres-Datenbank (Supabase) mit dem deutschen, englischen und japanischen Pokémon-Katalog von TCGdex und den Tagespreisen aus der öffentlichen Preisdatei von Cardmarket. `.github/workflows/daten.yml` startet das Skript täglich und nach jedem Merge, der Schema oder Skript ändert. Das Schema liegt in `supabase/migrations/`, neue Dateien dort werden beim nächsten Lauf eingespielt.

- Lorcana kommt täglich als Ganzes von LorcanaJSON (`sync.py lorcana`, `tools/data/lorcana.py`). Geschrieben werden nur geänderte Zeilen.
- Gespeichert werden nur geänderte Preise, in Cent. Fehlt ein Tag im Verlauf, gilt der letzte Wert davor.
- Auch bei aktuellen Preisen und Produktnamen schreibt ein Lauf nur, was sich unterscheidet. Sonst bläht jeder Lauf die Datenbank auf. Deshalb ist `prices_current.day` leer, solange der Preis vom letzten Abruf stammt. Die Ansicht `variant_prices` setzt den Tag ein.
- `sync.py compact` packt alle Tabellen einmal dicht und sperrt sie dabei nacheinander kurz. Für ein weiteres Mal genügt dort ein neuer Name.
- Nach 30 Tagen bleibt ein Wert pro Woche. Karten, die in einer Sammlung liegen, behalten alle Tageswerte.
- Cardmarket fasst Zustände und alle Sprachen außer Japanisch in einem Preis zusammen.
- Katalog und Preise sind nur nach Anmeldung lesbar, eine Sammlung nur für die Person, der sie gehört, für Freunde, denen sie freigegeben wurde, und über einen Link, den die Person selbst erstellt.

Zugang: Die Repository-Secrets `DATABASE_URL` (Session Pooler) und `DATABASE_PASSWORD`. Ohne sie tut der Lauf nichts. `SUPABASE_SECRET_KEY` ist der geheime Schlüssel für die Ablage der Bilder von Yu-Gi-Oh! und manchen Promos, ohne ihn bleiben sie weg.

Kartendaten und Bilder: [TCGdex](https://tcgdex.dev) für Pokémon, einzelne Promobilder von [Limitless](https://limitlesstcg.com) und [Scrydex](https://scrydex.com), [LorcanaJSON](https://lorcanajson.org) und Ravensburger für Lorcana, [Scryfall](https://scryfall.com) für Magic, [YGOPRODeck](https://ygoprodeck.com) für Yu-Gi-Oh!. Preise: Cardmarket. Das Projekt steht in keiner Verbindung zu Nintendo, The Pokémon Company, Disney, Ravensburger, Wizards of the Coast oder Konami.
