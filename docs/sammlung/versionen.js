// Versionshistorie, die neueste zuerst. Jede sichtbare Änderung an der App bekommt hier einen Eintrag:
// mittlere Zahl für neue Funktionen, letzte Zahl (1.7.1) für reine Korrekturen.
export const VERSIONS = [
  { version: '1.56.1', date: '2027-01-02', title: 'Mehr Termine im Kalender', news: [
    'Der Kalender für neue Sets zeigt jetzt auch die angekündigten Sets von Magic und Yu-Gi-Oh!.'] },
  { version: '1.56', date: '2027-01-02', title: 'Mehr im Binder', news: [
    'Hast du eine Karte mehrfach, steht die Anzahl im Binder an der Karte.',
    'Unter „Bearbeiten“ legst du je Binder fest, ob nur eine Sprache zählt oder Deutsch und Englisch zusammen. Karten in der anderen Sprache tragen eine kleine Fahne.'] },
  { version: '1.55', date: '2027-01-01', title: 'Neue Ansichten für die Sammlung', news: [
    'Ein neues Symbol neben „Auswählen“ wechselt zwischen Raster, Liste und „Nur Bilder“.',
    'Die Liste zeigt auch Set, Sprache, Zustand und Ausführung. „Nur Bilder“ zeigt möglichst viele Karten auf einmal.',
    'Das gilt auch für Ordner, Wünsche und „Abzugeben“. Die App merkt sich deine Wahl auf diesem Gerät.'] },
  { version: '1.54', date: '2027-01-01', title: 'Mehrere Karten löschen', news: [
    'Nach „Auswählen“ in der Sammlung löschst du mehrere Karten auf einmal. Die App nennt vorher die Anzahl, und danach kannst du es kurz rückgängig machen.',
    'In einem Ordner oder auf der Tauschliste kannst du stattdessen nur dort herausnehmen.',
    'Die Sprache einer Karte steht jetzt klein mit Fahne neben dem Bild, zum Beispiel „DE“. Ein Tipp darauf ändert sie.',
    'Am Computer sind die kurzen Hinweise am unteren Rand wieder zu sehen, auch „Rückgängig“.'] },
  { version: '1.53', date: '2027-01-01', title: 'Schärfe-Check für Binderseiten', news: [
    'Beim Fotografieren einer Binderseite prüft die App, ob das Bild scharf ist. Wenn nicht, macht sie kurz selbst weitere Bilder.',
    'Wird keines scharf, kannst du neu fotografieren oder trotzdem weitermachen.'] },
  { version: '1.52', date: '2027-01-01', title: 'Beim Prüfen nach Setkürzel suchen', news: [
    'Bei „Welche Karte ist es?“ kannst du jetzt auch das Kürzel eintippen, das auf der Karte steht, zum Beispiel „Geowaz JTG“ oder „JTG 81“. Die Reihenfolge ist egal.'] },
  { version: '1.51', date: '2027-01-01', title: 'Karten aus Cardmarket übernehmen', news: [
    'Unter „Import und Sicherung“ liest die App die Datei einer Cardmarket-Bestellung ein, mit Zustand, Sprache und Kaufpreis. Mehrere Bestellungen gehen auf einmal.',
    'Auch eine Wantliste geht: bei Cardmarket kopieren und unter „Liste von Cardmarket einfügen“ einsetzen.',
    'Vor dem Import wählst du je Karte, wie viele in deine Sammlung kommen. Das hilft, wenn ihr zusammen bestellt habt.',
    'Was noch nicht angekommen ist, kommt auf Wunsch in den Ordner „Unterwegs“. Ein Tipp auf „Alles angekommen“ löst ihn auf. Passende Wünsche werden erledigt.'] },
  { version: '1.50', date: '2027-01-01', title: 'Sprache einer Karte ändern', news: [
    'In jeder Karte deiner Sammlung lässt sich unter „Sprache“ jetzt auch zwischen Japanisch und Deutsch oder Englisch wechseln.',
    'Japanische Karten haben eigene Nummern. Die App schlägt deshalb passende Karten vor, und du tippst auf die richtige.',
    'Anzahl, Zustand, Kaufpreis, Notiz, Ordner und Tauschvormerkung bleiben erhalten. Bild und Preis wechseln mit.'] },
  { version: '1.49', date: '2027-01-01', title: 'Nach Illustrator sammeln', news: [
    'Automatische Ordner haben eine neue Regel „Illustrator“. Auch die Sammlung und die Wunschliste lassen sich danach filtern.',
    'Suche nach einem Namen, zum Beispiel „Arita“, und tippe auf „Illustrator“: Du siehst alle Karten, was du davon hast und was noch fehlt.',
    'In jeder Karte steht jetzt, wer sie gezeichnet hat. Ein Tipp auf den Namen zeigt alle Karten.',
    'Das gilt für Pokémon, Lorcana und Magic. Auf Karten von Yu-Gi-Oh! steht kein Illustrator.'] },
  { version: '1.48', date: '2027-01-01', title: 'Neu bei Freunden', news: [
    'In der Sammlung eines Freundes stehen unter „Alle Karten“ oben die neuesten Karten der letzten 30 Tage.',
    'Gefällt dir eine davon, gib ihr ein Herz. Nur der Besitzer sieht, von wem es kommt, und du kannst es jederzeit zurücknehmen.',
    'Unter „Freunde“ steht, wie viele Karten seit deinem letzten Besuch neu sind und welche deiner Karten deinen Freunden gefallen.'] },
  { version: '1.47', date: '2027-01-01', title: 'Tausch abschließen', news: [
    'Im Tauschrechner gibt es jetzt „Tausch abschließen“: Was du gibst, verschwindet aus deiner Sammlung, was du bekommst, kommt dazu. Passende Wünsche werden erledigt.',
    'Ist dein Freund in der App, kannst du ihm den Tausch vorschlagen. Erst wenn er zustimmt, ändern sich beide Sammlungen. Vorschläge und Antworten stehen unter „Tauschen“ bei „Freunde“.',
    'Auf Wunsch trägt die App den Tauschwert als Kaufpreis ein.',
    'Vor jedem Tausch entsteht eine Sicherung, du findest sie unter „Import und Sicherung“.'] },
  { version: '1.46', date: '2027-01-01', title: 'Sehen, wann das Foto gemacht ist', news: [
    'Beim Scannen erscheint „Foto gemacht“ mit grünem Haken, sobald alles aufgenommen ist. Ab dann kannst du das Handy bewegen, auch wenn die App noch Karten sucht.',
    'Bei Binderseiten entsteht das Foto jetzt sofort beim Auslösen, auch wenn noch eine Serie erkannt wird.'] },
  { version: '1.45.1', date: '2027-01-01', title: 'Kamerabild bleibt groß', news: [
    'Wenn du die App beim Scannen kurz verlässt und zurückkommst, soll das Kamerabild nicht mehr kleiner und mit schwarzem Rand erscheinen.'] },
  { version: '1.45', date: '2027-01-01', title: 'Bilder für japanische Karten', news: [
    'Fast 5.800 japanische Karten haben jetzt ein Bild, zum Beispiel aus M1L, M2, M2a, M3, SV11B und SV11W sowie aus vielen alten Reihen.',
    'Der Scanner vergleicht japanische Karten damit mit ihrem eigenen Bild statt mit dem der deutschen Fassung.'] },
  { version: '1.44', date: '2027-01-01', title: 'Beim Prüfen in allen Sprachen suchen', news: [
    'Bei „Welche Karte ist es?“ sucht die App jetzt in allen Sprachen. Darüber lässt sich auch eine einzelne wählen, dann stehen die Vorschläge in dieser Sprache da.',
    'Das gilt für einzelne Karten, die Serie und Binderseiten.',
    'Japanische Karten erkennt der Scanner zuverlässiger von selbst.'] },
  { version: '1.43.2', date: '2027-01-01', title: 'Freunde schneller finden', news: [
    '„Freunde“ steht jetzt auch wieder unter „Profil“ und öffnet dieselbe Seite wie unter „Tauschen“.'] },
  { version: '1.43.1', date: '2027-01-01', title: 'Volle Breite auf dem iPad', news: [
    'Wert, Reiter, Suche und Filter nutzen auf dem iPad jetzt die ganze Breite, genau wie die Karten darunter.',
    'Umschalter und Suchfeld teilen sich dort eine Zeile, und versiegelte Produkte stehen nebeneinander.'] },
  { version: '1.43', date: '2027-01-01', title: 'Schnellere Suche', news: [
    'Die Suche findet Karten schneller, vor allem bei Magic und Yu-Gi-Oh!.',
    'Der Fortschritt der Master-Sets erscheint schneller.',
    'Die Datenbank braucht weniger Platz. Deine Karten und die Preiskurven bleiben, wie sie sind.'] },
  { version: '1.42', date: '2027-01-01', title: 'Jede Folie glänzt anders', news: [
    'Illustration Rares, Special Illustration Rares, Vollbild-, ex- und Goldkarten ab „Karmesin & Purpur“ haben beim Neigen ihren eigenen Glanz, samt feinen Rillen.',
    'Foils von Lorcana glänzen dort, wo auch auf der echten Karte Folie sitzt.',
    'Foils von Magic schimmern auf der ganzen Karte. Bei Yu-Gi-Oh! glänzen je nach Seltenheit auch der Name oder ein feines Gitter.',
    'Reverse Holos ab „Mega-Entwicklung“ sind wie die echten Karten glatt, ohne Muster.'] },
  { version: '1.41', date: '2027-01-01', title: 'Karten neigen', news: [
    'Ziehst du mit dem Finger über eine vergrößerte Karte, neigt sie sich, und ein Glanz wandert mit.',
    'Bei gewöhnlichen Pokémon-Karten ab „Karmesin & Purpur“ schimmert bei Holo das Bild und bei Reverse Holo der Rest der Karte. Alle anderen Karten zeigen einen Lichtreflex.'] },
  { version: '1.40', date: '2027-01-01', title: 'Mehr Platz fürs Tauschen', news: [
    'Unten gibt es jetzt „Tauschen“ mit deinen Wünschen, den Karten zum Abgeben und deinen Freunden. Der Tauschrechner steht dort immer oben.',
    'Unter „Freunde“ siehst du auf einen Blick, wie viele Karten für dich und von dir passen. Auch Freundschaftsanfragen erscheinen dort.',
    'Die Sammlung hat nur noch drei Reiter: Karten, Ordner und Decks. Versiegelte Produkte erreichst du über den Umschalter neben „Karten“.',
    'Suche, Filter und Auswählen liegen in einer Zeile. Ein Tipp auf die Lupe öffnet das Suchfeld.'] },
  { version: '1.39', date: '2026-12-31', title: 'Binder aufschlagen', news: [
    'Beim Öffnen klappt das Cover auf, und die leeren Fächer liegen sofort da. Die Karten blenden an ihrem Platz ein.',
    'Binder und Master-Sets laden deutlich schneller, weil die Datenbank nur noch die Karten des Sets durchsieht.',
    'Einmal geöffnete Binder stehen beim nächsten Mal sofort da, auch ohne Netz.',
    'Behoben: Unter „Bearbeiten“ ließ sich ein Binder manchmal nicht speichern.'] },
  { version: '1.38', date: '2026-12-31', title: 'Aufgeräumt', news: [
    'Hat eine Karte nur eine Ausführung, steht sie jetzt neben dem Bild statt als Auswahl darunter. Anzahl und Zustand rücken nach oben.',
    'Unter „Tausch“ beginnen deine Karten weiter oben, Freunde und Tauschrechner stehen als Zeilen darüber.',
    'Set-Binder und Ordner haben Überschriften, mit „+ Neu“ legst du dort neue an.',
    'Ein- und Ausschalten geht überall mit demselben Schalter, auch „Als Master-Sets zählen“ unter „Suchen“.',
    'Erklärtexte sind kürzer. „Backup“ heißt jetzt überall „Sicherung“, die „Wantliste“ im Binder „Cardmarket“.'] },
  { version: '1.37', date: '2026-12-31', title: 'Schneller und ruhiger', news: [
    'Öffnest du eine Karte, ist ihr Bild sofort da und nichts rutscht mehr nach unten, während die Preise laden.',
    'Sets zeigen gleich ihre Kartenplätze. Einmal geöffnete Sets erscheinen sofort, auch ohne Netz.',
    'Entfernte Karten verschwinden sofort. Statt einer Nachfrage steht kurz „Rückgängig“ da und bringt alles zurück, auch Ordner, Tauschzahl, Kaufpreis und Notiz.',
    'Große Sammlungen starten, sortieren und filtern schneller.',
    'Knöpfe geben beim Drücken nach, und beim ersten Laden zeigt der Scanner, wie viel noch fehlt.'] },
  { version: '1.36', date: '2026-12-30', title: 'Schönere Binder', news: [
    'Bei Bindern ohne eigenes Cover füllt deine wertvollste Karte jetzt den ganzen Einband, der Buchrücken nimmt ihre Farben auf.',
    'Hast du noch keine Karte aus dem Set, zeigt der Binder blass die wertvollste Karte des Sets.',
    'Unter „Ändern“, „Cover gestalten“ blendest du auf Wunsch das Set-Logo ein, auch auf eigenen Covern. Gibt es kein Logo, steht dort der Name des Sets.'] },
  { version: '1.35', date: '2026-12-30', title: 'Einfacher zwischen den Spielen wechseln', news: [
    'Oben in der Sammlung und unter „Decks“ steht jetzt „Alle Spiele“. Ein Tipp darauf zeigt nur Pokémon, Lorcana, Magic oder Yu-Gi-Oh!, mit eigenem Wert und Verlauf. „Suchen“ und Scannen stellen sich gleich mit um.',
    'Unter „Suchen“ wechselst du das Spiel in der Überschrift.',
    'Unter „Profil“ legst du bei „Meine Spiele“ fest, was du sammelst. Bei nur einem Spiel verschwindet die Auswahl.',
    'Erkennt der Scanner eine Karte nicht sicher, kannst du direkt das Spiel wechseln.',
    'Neue Binder zeigen nur noch die Sets eines Spiels. Karten für ein Deck zu suchen, verstellt Suche und Scanner nicht mehr.',
    'Behoben: Im Tauschrechner ließ sich nicht in allen Karten suchen.'] },
  { version: '1.34.1', date: '2026-12-30', title: 'Leere Ordner', news: [
    'Ein leerer Ordner zeigt jetzt drei blasse Kartenumrisse statt einer leeren Fläche.'] },
  { version: '1.34', date: '2026-12-30', title: 'Cover frei gestalten', news: [
    'Auf dem Cover eines Set-Binders verschiebst du jetzt auch Karte und Emoji mit dem Finger. Zwei Finger oder der Regler vergrößern sie.',
    '„Zurücksetzen“ bringt das Motiv an seinen ursprünglichen Platz.'] },
  { version: '1.33', date: '2026-12-30', title: 'Fehlende Pokémon-Karten und Bilder ergänzt', news: [
    'Fast 970 Karten haben jetzt ein Bild, und der Scanner kennt sie: McDonald’s-Karten, die Trainer- und Galar-Galerien, Glänzendes Schicksal (SV-Karten), Majestät der Drachen und mehr.',
    'Über 500 deutsche Karten, die es nur unter „Englisch“ gab, stehen jetzt auch unter „Deutsch“, vor allem die Promos zu Schwarz & Weiß und HeartGold & SoulSilver sowie Trainer Kits.',
    'Gibt es ein Motiv in mehreren Sets, etwa auch bei McDonald’s, fragt der Scanner öfter nach, welche Karte du hast.'] },
  { version: '1.32', date: '2026-12-30', title: 'Eigene Cover für Binder', news: [
    'Set-Binder bekommen ein eigenes Cover (Idee von Mike): eine Farbe und darauf eine Karte aus dem Set, ein eigenes Foto oder ein Emoji. Du findest es im Binder unter „Ändern“ und dort „Cover gestalten“.',
    'Ohne Auswahl liegt wie bisher deine wertvollste Karte aus dem Set vorn.',
    'Eigene Fotos siehst nur du. Sie stecken in der Sicherung, die du selbst als Datei speicherst, aber nicht in der nächtlichen.'] },
  { version: '1.31', date: '2026-12-30', title: 'Leichter zum Tausch vormerken', news: [
    'Öffnest du in Suche oder Set eine Karte, die du schon hast, merkst du sie dort direkt zum Tausch vor. Die Anzahl bleibt gleich.',
    'Nach „Auswählen“ in der Sammlung gibt es einen eigenen Knopf „Zum Tausch“, auch für viele Karten auf einmal.'] },
  { version: '1.30.1', date: '2026-12-30', title: 'Promokarten vervollständigt', news: [
    'Die MEP-Promos haben jetzt Bilder, und der Scanner erkennt sie. Bisher fehlten dort alle Bilder.',
    'Rund 30 MEP-Promos, die es nur unter „Englisch“ gab, stehen jetzt auch unter „Deutsch“, zum Beispiel Nidorina 101.',
    'Auch bei älteren Promos und einigen Trainer Kits sind fehlende Bilder ergänzt, bei neuen Promos zudem Preise.'] },
  { version: '1.30', date: '2026-12-30', title: 'Ansicht für den Computer', news: [
    'Im Browser am Computer steht das Menü jetzt links, und die Karten nutzen die ganze Breite.',
    'Eine geöffnete Karte erscheint neben der Übersicht. Du klickst einfach auf die nächste oder nimmst die Pfeiltasten.',
    'Esc schließt die Karte, die Taste / springt in die Suche. Auf iPhone und iPad bleibt alles wie bisher.'] },
  { version: '1.29', date: '2026-12-30', title: 'Freundschaftsanfragen fallen auf', news: [
    'Wartet eine Freundschaftsanfrage auf dich, steht unten am Punkt „Profil“ und dort bei „Freunde“ eine gelbe Markierung.',
    'Hast du Mitteilungen eingeschaltet, meldet sich auch dein Gerät. Das kann tagsüber bis zu einer Stunde dauern, nachts bleibt es still.'] },
  { version: '1.28', date: '2026-12-30', title: 'Schönere Kartenansicht und Cardmarket-Seite', news: [
    'In der geöffneten Karte stehen Preisverlauf, Kaufpreis und Notiz sowie Ordner und Tausch jetzt kompakt untereinander, jeweils mit Symbol. Zugeklappt siehst du darunter, was schon eingetragen ist.',
    '„Für Cardmarket“ führt dich jetzt in drei Schritten: Druck wählen, Liste kopieren, bei Cardmarket einfügen.',
    'Anzahl und Preis stehen dort groß oben. Hilfe, der Text und die einzelnen Karten lassen sich bei Bedarf aufklappen.',
    'Karten mit dem Aufdruck zum Jubiläum heißen in der Ausführung jetzt „30 Jahre“ statt „30th-anniversary“.'] },
  { version: '1.27', date: '2026-12-30', title: 'Tauschbare Karten auf einen Blick', news: [
    'Fehlt dir in einem Set eine Karte und ein Freund hat sie doppelt oder auf der Tauschliste, ist sie jetzt gelb umrandet und als „Tauschbar“ markiert.',
    'Tippst du im Set auf einen Freund, stehen diese Karten vorn.',
    'Dein Name lässt sich im Fenster „Freunde“ wieder ändern.'] },
  { version: '1.26.1', date: '2026-12-30', title: 'Hinweise verdecken keine Knöpfe', news: [
    'Kurze Hinweise wie „4 Karten auf die Wunschliste gesetzt“ stehen jetzt über den Knöpfen am unteren Rand.'] },
  { version: '1.26', date: '2026-12-30', title: 'Wantliste auswählen', news: [
    'In der Wantliste eines Set-Binders wählst du jetzt, welche fehlenden Karten du möchtest: nach Seltenheit, zum Beispiel nur Häufig, und mit einem Höchstpreis je Karte.',
    'Anzahl und Summe passen sich sofort an. Die Auswahl gilt für die Wunschliste und für den Text für Cardmarket.',
    'Auch aus der Wunschliste kannst du so nur einen Teil für Cardmarket kopieren.'] },
  { version: '1.25.2', date: '2026-12-30', title: 'Kein gelber Rand mehr', news: [
    'Beim Vergrößern einer Karte und nach dem Schließen von Fenstern erschien auf dem iPhone ein gelber Rand. Er ist weg.'] },
  { version: '1.25.1', date: '2026-12-30', title: 'Wantliste für Cardmarket', news: [
    'Bei Pokémon stehen jetzt auch die Attacken in der Liste. Ohne sie hat Cardmarket die Zeilen abgelehnt.',
    'Jede Karte der Liste lässt sich einzeln bei Cardmarket öffnen, falls eine Zeile dort nicht erkannt wird.',
    'Bei Yu-Gi-Oh! kannst du jetzt auch einen bestimmten Druck auswählen.',
    '„Teilen“ in Wunsch- und Tauschliste heißt jetzt „Als Text teilen“. Dieser Text ist zum Verschicken, nicht für Cardmarket.'] },
  { version: '1.25', date: '2026-12-30', title: 'Kartenbilder vergrößern', news: [
    'Tippe in einer geöffneten Karte auf das Bild, dann erscheint es groß. Noch einmal tippen bringt es zurück.',
    'Das geht überall, wo sich eine Karte öffnen lässt, auch in Sammlungen, die du per Link teilst.'] },
  { version: '1.24', date: '2026-12-30', title: 'Versiegelte Produkte', news: [
    'Displays, Booster, Top-Trainer-Boxen, Tins, Decks und Blister gehören jetzt in die Sammlung, für alle vier Spiele. Du findest sie unter „Suchen“ und dort „Versiegelt“.',
    'Dein Bestand steht in der Sammlung unter „Versiegelt“ und zählt zum Gesamtwert, zur Preiskurve und zur Statistik. Auch die Sicherung enthält ihn.',
    'Die Preise kommen täglich von Cardmarket. Widersprechen sich die Angaben bei alten, selten verkauften Produkten zu stark, zeigt die App keinen Preis.'] },
  { version: '1.23', date: '2026-12-30', title: 'Punktezähler', news: [
    'Unter „Decks“ öffnet „Punkte zählen“ einen Zähler zum Spielen: Preiskarten bei Pokémon, Legenden bei Lorcana, Lebenspunkte bei Magic und Yu-Gi-Oh!.',
    'Das iPhone liegt zwischen euch, die obere Hälfte ist zum Gegenüber gedreht. Links tippen zieht ab, rechts zählt dazu.',
    'Magic und Lorcana gehen mit bis zu vier Personen. Bei Magic zählt die App auch Giftmarken und Commander-Schaden, bei Yu-Gi-Oh! in Schritten von 50 bis 1000 oder halbiert.',
    'Dazu Münze, Würfel und ein Knopf, der die letzte Änderung zurücknimmt. Der Zähler funktioniert auch ohne Internet.'] },
  { version: '1.22.1', date: '2026-12-30', title: 'Eigene Kacheln für Overframes', news: [
    'Yu-Gi-Oh!-Karten, die es unter einer Nummer gerahmt und als Overframe gibt, stehen in der Suche und im Set jetzt mit zwei Kacheln, jede mit eigenem Bild und Preis.',
    'Im Fortschritt eines Sets zählt weiterhin jede Nummer einmal. Wer alle Ausführungen sammelt, schaltet auf Master-Sets um.'] },
  { version: '1.22', date: '2026-12-30', title: 'Overframes bei Yu-Gi-Oh!', news: [
    'Alle 74 bisher erschienenen Overframe-Karten haben ein eigenes Bild. Es erscheint, sobald du die passende Ausführung wählst.',
    '40 davon gibt es im selben Set auch gerahmt. Dort ist „Overframe Ultra Rare“ jetzt eine eigene Ausführung mit eigenem Cardmarket-Preis.',
    'Der Scanner unterscheidet Overframes von der gerahmten Fassung und schlägt die richtige Ausführung vor. Ob es Ultra oder Starlight Rare ist, wählst du selbst.'] },
  { version: '1.21.1', date: '2026-12-30', title: 'Aufgeräumte Set-Ansicht', news: [
    'Oben im Set stehen Fortschritt, fehlender Betrag, Binder und Master-Set jetzt zusammen in einer Kachel.',
    'Die Filter darunter passen in eine Zeile. Freunde erscheinen dort mit ihrem Bild.'] },
  { version: '1.21', date: '2026-12-30', title: 'Automatisches Foto und Spracherkennung', news: [
    'Der Scanner fotografiert von selbst, sobald eine Karte ruhig im Rahmen liegt, bei einzelnen Karten und in der Serie. Der Auslöser bleibt, „Auto“ oben links schaltet es ab.',
    'Liegt dieselbe Karte noch einmal da, löst die App nicht von selbst aus. So zählt nichts versehentlich doppelt.',
    'Auch beim Scannen einzelner Karten erkennt die App jetzt Deutsch, Englisch und Japanisch selbst. Der Knopf für Spiel und Sprache bleibt für unsichere Fälle.',
    'Karten, die es nur auf Englisch gibt, findet der Scanner nun auch, wenn Deutsch eingestellt ist.'] },
  { version: '1.20.3', date: '2026-12-30', title: 'Yu-Gi-Oh! vollständig auf Deutsch', news: [
    'Unter „Deutsch“ fehlten bei Yu-Gi-Oh! rund 3.900 Drucke, vor allem aus Sets seit Herbst 2022 wie Magnificent Maestros oder Supreme Darkness. Jetzt sind alle da, fast alle mit deutschem Namen.',
    'Der Scanner kennt die deutschen Namen dieser Karten ebenfalls.'] },
  { version: '1.20.2', date: '2026-12-30', title: 'Serien klarer abgesetzt', news: [
    'Unter „Suchen“ liegen die Sets einer aufgeklappten Serie eingerückt auf dunklerem Grund, die Serie steht als kräftige Zeile darüber.'] },
  { version: '1.20.1', date: '2026-12-30', title: 'Neues Logo', news: [
    'Die App hat ein neues Symbol: ein Kartenfächer mit goldener Karte. Auf dem iPhone erscheint es womöglich erst, wenn du die App neu zum Home-Bildschirm hinzufügst.'] },
  { version: '1.20', date: '2026-12-30', title: 'Neue Leisten, Profil und Profilbild', news: [
    'Unten gibt es jetzt fünf Punkte: Sammlung, Decks, Scannen, Suchen und Profil. Oben in der Sammlung stehen Karten, Ordner, Wünsche und Tausch.',
    'Unter „Profil“ liegen Freunde, Link zur Sammlung, Preisalarm, Import und Backup, Konto und diese Übersicht.',
    'Profilbild aus einem Foto oder einem Motiv deiner Karten. Es erscheint in der Freundesliste, sichtbar nur für dich und bestätigte Freunde.',
    'Aufgeräumter Scanner: Spiel und Sprache stecken in einem Knopf, der Hinweis liegt nicht mehr auf dem Rahmen. Denselben Knopf gibt es unter „Suchen“.',
    'Unter „Suchen“ lassen sich die Serien auf- und zuklappen, zum Beispiel Mega-Entwicklung oder Karmesin und Purpur. Anfangs ist nur die neueste offen.'] },
  { version: '1.19', date: '2026-12-30', title: 'Yu-Gi-Oh!', news: [
    'Yu-Gi-Oh! ist da: über 36.000 Drucke auf Deutsch und Englisch. Jede Seltenheit eines Drucks zählt als eigene Ausführung, die meisten mit Cardmarket-Preis. Setnamen und Bilder gibt es nur auf Englisch.',
    'Yu-Gi-Oh!-Karten scannen: Der Scanner erkennt das Motiv und liest Name und Nummer wie LOB-DE005. Die Seltenheit wählst du selbst.',
    'Yu-Gi-Oh!-Decks mit Extra Deck, Side Deck und Verbotsliste. Decklisten als Text oder YDK lassen sich einfügen.',
    'Preiskurven beginnen auch hier, sobald eine Karte in der Sammlung oder auf der Wunschliste liegt.'] },
  { version: '1.18', date: '2026-12-30', title: 'Magic', news: [
    'Magic: The Gathering ist da: über 100.000 Drucke auf Deutsch und Englisch, mit Bildern und Cardmarket-Preisen für Normal und Foil. Setnamen gibt es nur auf Englisch.',
    'Magic-Karten scannen: Der Scanner erkennt das Motiv und liest Name, Nummer und Setkürzel. Bei Karten ohne Setkürzel (vor 2015) wählst du den Druck aus.',
    'Magic-Decks mit Regelprüfung für Commander, Standard, Pioneer, Modern, Pauper, Legacy und Vintage. Listen aus Arena, Moxfield und ManaBox lassen sich einfügen, ohne Sideboard.',
    'Preiskurven beginnen bei Magic, sobald eine Karte in der Sammlung oder auf der Wunschliste liegt.',
    'Die Suche ist bei allen Spielen schneller.'] },
  { version: '1.17', date: '2026-12-30', title: 'Lorcana', news: [
    'Disney Lorcana ist da: alle Sets auf Deutsch und Englisch samt Promos, mit Bildern und Cardmarket-Preisen für Normal und Foil.',
    'Unter „Suchen“ und im Scanner oben das Spiel wählen. Nummer, Sprache und Set liest der Scanner von der Karte ab.',
    'Lorcana-Decks mit Regelprüfung für Core Constructed und Infinity, Decklisten aus Dreamborn lassen sich einfügen.',
    'Sammlung und automatische Ordner lassen sich nach Spiel filtern.'] },
  { version: '1.16', date: '2026-12-30', title: 'Set-Binder und Wantliste', news: [
    'Ein Binder je Set, in dem jede Karte ihr festes Fach hat (in der Sammlung unter „Ordner“ oder in der Set-Ansicht). Was fehlt, liegt blass darin, mit Nummer und Preis',
    '4, 9 oder 12 Fächer je Seite, als Master-Set oder mit jeder Karte einmal. Am Computer liegt eine Doppelseite da',
    'Alles Fehlende einer Seite oder des ganzen Sets auf einmal auf die Wunschliste setzen',
    'Fehlende Karten und die Wunschliste als Text für Wants-Listen bei Cardmarket kopieren',
  ] },
  { version: '1.15', date: '2026-12-30', title: 'Decks', news: [
    'Decks bauen (in der Sammlung unter „Decks“) und sehen, welche Karten dir fehlen und was sie kosten. Jeder Druck einer Karte zählt.',
    'Die App prüft die Regeln für Standard und Erweitert: 60 Karten, höchstens vier gleiche, erlaubte Karten.',
    'Decklisten aus Pokémon TCG Live und Limitless einfügen, eigene teilen, Fehlendes auf die Wunschliste setzen.'] },
  { version: '1.14', date: '2026-12-30', title: 'Preisalarm', news: [
    'Mitteilung aufs iPhone, wenn ein Wunschpreis erreicht ist oder eine Karte aus deiner Sammlung stark steigt.',
    'Einschalten im Konto unter „Preisalarm“, auf jedem Gerät einmal. Dort stehen auch die letzten Alarme.'] },
  { version: '1.13', date: '2026-12-30', title: 'Master-Sets und automatische Ordner', news: [
    'Der Set-Fortschritt zählt auf Wunsch jede Ausführung einzeln: Normal, Holo und Reverse.',
    'Automatische Ordner füllen sich nach Regeln, zum Beispiel „alle Glurak“ oder „alles ab 20 €“.',
    'Suche und Filter lassen sich direkt als automatischer Ordner speichern.'] },
  { version: '1.12', date: '2026-12-30', title: 'Sammlung per Link zeigen', news: [
    'Ein Link zeigt deine Sammlung auch Leuten ohne Konto (im Kontofenster), auf Wunsch mit Preisen und Wunschliste.',
    'Der Link lässt sich jederzeit abschalten.'] },
  { version: '1.11', date: '2026-12-30', title: 'Kalender für neue Sets', news: [
    'Unter „Suchen“ steht das nächste Set mit Termin. Ein Tipp öffnet den Kalender für Deutsch, Englisch und Japanisch.',
    'Unbestätigte Termine stehen getrennt von den offiziellen.'] },
  { version: '1.10', date: '2026-12-30', title: 'Statistik und Tauschrechner', news: [
    'Statistik hinter der Wert-Kachel: Gewinn seit dem Kauf, wertvollste Karten, Verteilung nach Set und Seltenheit.',
    'Tauschrechner unter „Tausch“: beide Seiten zusammenstellen und sehen, ob der Tausch fair ist. Mit einem Freund oder jeder anderen Person.'] },
  { version: '1.9', date: '2026-12-30', title: 'Viele Karten auf einmal', news: [
    'Im Scanner auf „Binderseite“ wechseln und alle Karten einer Seite auf einmal erfassen, auch in Toploadern und mit leeren Fächern.',
    'Mit „Serie“ fotografierst du Karte für Karte ohne Pause und prüfst alles am Ende. Die Liste bleibt auf dem Gerät, bis du sie übernimmst.',
    'Sichere Treffer sind sofort bereit, unsichere bestätigst du mit einem Tipp. Zustand und Ordner gelten für alle zusammen.'] },
  { version: '1.8', date: '2026-12-30', title: 'Freunde', news: [
    'Freunde hinzufügen (im Kontofenster) und die eigene Sammlung für sie freigeben, jederzeit widerrufbar.',
    'Beim Ansehen einer Karte und in jedem Set siehst du, ob ein Freund sie hat.',
    'Tauschabgleich: Was der andere sucht und du hast, und umgekehrt.'] },
  { version: '1.7', date: '2026-12-30', title: 'Sofort da, auch ohne Netz', news: [
    'Die App startet sofort mit deinem letzten Stand und lässt sich ohne Internet ansehen.',
    'Scanner und Kartenbilder bleiben auf dem Gerät und werden nicht jedes Mal neu geladen.',
    'Liegt eine neue Version bereit, sagt dir die App Bescheid.',
    'Am Computer und Tablet liegen mehrere Ordnerseiten nebeneinander.',
    'Diese Versionshistorie.'] },
  { version: '1.6', date: '2026-12-30', title: 'Aufgeräumt', news: [
    'Der Wert steht als Kachel mit kleiner Kurve oben, ein Tipp öffnet den Verlauf.',
    'Karten, Ordner, Wünsche und Tausch sind feste Ansichten, Ordner zeigen ihre wertvollsten Karten.',
    'Sortieren und Filtern in einem Fenster, Fenster lassen sich wegwischen.',
    'Speichern geht deutlich schneller.'] },
  { version: '1.5', date: '2026-12-30', title: 'Englisch und Japanisch', news: [
    'Englische und japanische Karten in Suche, Sammlung und Scanner.'] },
  { version: '1.4', date: '2026-12-30', title: 'Sicherung und Import', news: [
    'Sammlung als Datei sichern und wiederherstellen, dazu eine automatische Sicherung jede Nacht.',
    'Import aus Collectr, TCGplayer, Sparkl und anderen Apps.'] },
  { version: '1.3', date: '2026-12-30', title: 'Preisentwicklung', news: [
    'Kurven für die ganze Sammlung und für jede Karte.', 'Liste der größten Veränderungen.'] },
  { version: '1.2', date: '2026-12-30', title: 'Mehr Ordnung', news: [
    'Ordner, Wunschliste mit Wunschpreis und Tauschliste.', 'Mehrere Karten auf einmal einsortieren.', 'Fehlende Karten eines Sets anzeigen.'] },
  { version: '1.1', date: '2026-12-30', title: 'Scanner', news: ['Karten mit der Kamera erkennen und gleich hinzufügen.'] },
  { version: '1.0', date: '2026-12-30', title: 'Die Sammlung', news: [
    'Anmeldung, Kartensuche, Sammlung mit Cardmarket-Preisen, Sortieren und Filtern.'] },
];

export function initVersions({ el, toast }) {
  const $ = id => document.getElementById(id), now = VERSIONS[0].version;
  const day = d => new Date(d + 'T12:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  $('version-now').textContent = `Version ${now}`;
  $('versions-open').onclick = () => {
    $('versions-list').replaceChildren(...VERSIONS.map(v => el('section', '', el('h3', '', `${v.version} ${v.title}`), el('p', 'quiet', day(v.date)), el('ul', '', ...v.news.map(n => el('li', '', n))))));
    $('versions').showModal(); $('versions').scrollTop = 0;
  };
  try {
    const before = localStorage.getItem('version'); localStorage.setItem('version', now);
    if (before && before !== now) toast(`Neue Version ${now}. Was neu ist, steht unter „Profil“.`);
  } catch { /* privater Modus */ }
}
