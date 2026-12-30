# TCGScanner-Sicherung

Tägliche Sicherung der Sammlungen aus [TCGScanner](https://github.com/CookieGER/TCGScanner), außerhalb der Datenbank. **Dieses Repository muss privat bleiben.**

Unter `sammlungen/` liegt je Person eine Datei. Sie wird nur bei Änderungen neu gespeichert, alle früheren Stände stehen unter „History“ der Datei. Schlägt ein Lauf fehl, schickt GitHub in der Regel eine E-Mail.

## Einrichten

Unter Settings → Secrets and variables → Actions die Secrets `DATABASE_URL` und `DATABASE_PASSWORD` anlegen, mit denselben Werten wie im Repository TCGScanner. Danach unter Actions → „Sammlungen sichern“ → „Run workflow“ einmal von Hand starten. Ändert sich das Datenbankpasswort, muss es in beiden Repositorys angepasst werden.

## Wiederherstellen

1. Die Datei unter `sammlungen/` öffnen, bei Bedarf über „History“ einen früheren Stand, und herunterladen.
2. In der App mit dem passenden Konto anmelden und die Datei im Fenster „Sicherung und Import“ wiederherstellen.

Ist die ganze Datenbank verloren, zuerst eine neue nach der Anleitung in TCGScanner einrichten, den Katalog laden lassen und die Konten neu anlegen.
