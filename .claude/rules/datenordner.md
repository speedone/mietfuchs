---
paths:
  - "server/src/dataLocations.ts"
  - "server/src/instanceGuard.ts"
  - "server/src/relocation.ts"
  - "server/src/restoreFiles.ts"
  - "server/src/paths.ts"
  - "client/src/relocation.ts"
  - "client/src/pages/Umzug.tsx"
  - "client/src/components/NewerStock.tsx"
---
# Datenordner, zwei Instanzen, Umzug

Hintergrund: `docs/entwicklung/datenordner.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Ortsdatei und Zwilling

- **Ortsdatei**: `dataLocations.ts` schreibt nie mit `CI` (`ciSet`), nie unter Node, nie aus dem Store. Ein Fehler wird nur gemeldet, er hält den Start nicht auf.
- **Reihenfolge beim Start**: erst binden, dann nach dem Zwilling fragen, dann Lauf-Datei schreiben, dann Datenbank öffnen. Eine Lauf-Datei vor der Frage überschriebe die des laufenden Mietfuchs.
- **Nie den Start eines einzelnen verhindern**: keine Antwort auf einem Standardport, fremdes Programm, anderer Ordner, Lesefehler oder nicht beschreibbarer Ordner zählen als frei. Eine Lauf-Datei allein beweist nichts, nur `/healthz` mit demselben Datenordner.
- **Schweigen ist nicht frei**: Läuft die Frage an den Port aus der Lauf-Datei ab, wird bis `SILENT_WAIT_MS` nachgefragt (Migrationen halten die Ereignisschleife an). Eine abgelehnte Verbindung entscheidet sofort.
- **Tests** setzen `NKA_TEST_TWIN_PORTS` auf `[]`, sonst fragen sie das Mietfuchs des Entwicklers.

## Umzug ins Programmfenster

- **Nur vom Rechner selbst**: Die Routen unter `/api/relocation/` lassen nur `fromThisComputer` durch, außer der schnellen Frage und dem Fortschritt. Sonst nähmen sie aus dem Heimnetz beliebige Pfade an.
- **Kein Pfad beim Übernehmen**: `adopt` und `restore-backup` nehmen nur die Kennung aus `knownPlaces`. Allein `inspect` nimmt einen Pfad, und es liest nur.
- **Alter Ordner nur lesend**: `describeCandidate` öffnet mit `readOnly`, keine Dateizeit ändert sich. Mit liegengebliebenem `-journal` wird eine Kopie gelesen.
- **Übernehmen heißt kopieren, prüfen, umschalten**: Prüfsumme gegen das Original, dann `copyMismatch`, erst dann `applyBackup`, danach derselbe Vergleich. Jeder Abbruch davor lässt den alten Ordner unverändert und den neuen leer. Kurz vor dem Umschalten wird noch einmal nach dem alten Mietfuchs gefragt.
- **Name der Kopie**: bis zum Umschalten `mietfuchs.sqlite.kopie-<id>` (räumt der Start weg), erst unmittelbar vor dem Austausch `restore-<id>` (`exchangeName`), denn dann kann sie die einzige Kopie sein.
- **Entscheidung nur, wenn wirklich umgeschaltet**: `umzug.json` entsteht nur, wenn `switchedOver` gilt; `applyBackup` fängt einen gescheiterten Austausch ab.
- **Vorhandener Bestand** wird nur mit `replace: true` ersetzt und vorher als `vor-restore` gesichert. Den neueren Stand des alten Ordners übernimmt Mietfuchs nie von selbst.
- **Umgezogener Ordner ist nur zum Ansehen**: Der Vermerk `umgezogen.json` sperrt je Anfrage (423), nicht nur ab dem Start. Neue Hintergrundarbeit, die schreibt, muss dort ruhen (`movedNow`), und geöffnet wird eine Kopie (`movedView`).
- **„Später geändert“ zählt nur Nutzdaten** (`markStock`: Journal, sonst Prüfsumme über die Spalten von damals), nie die Dateizeit: Schon ein Start schreibt in die Datei.
- **Beenden wartet** auf ein laufendes Wiederherstellen oder eine Übernahme; Signale gehen über `shutDown` wie `/api/quit`.
- **Tests**: Mit `CI` und ohne `NKA_TEST_HOME` wird weder gesucht noch die Ortsdatei gelesen (`relocationHome`). Diese Schranke behalten, sonst liest ein Test den echten Benutzerordner.
