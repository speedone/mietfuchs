---
paths:
  - "server/src/db/backup.ts"
  - "server/src/restoreFiles.ts"
  - "server/src/zipRead.ts"
  - "server/src/backupMark.ts"
  - "server/src/db/priorVersions.ts"
  - "server/src/db/journal.ts"
  - "server/src/journalRoutes.ts"
  - "server/src/requestContext.ts"
  - "server/src/dataAccess.ts"
  - "server/src/db/revert.ts"
  - "server/src/db/snapshot*.ts"
  - "server/src/trash.ts"
  - "server/src/db/fileRefs.ts"
  - "server/src/retention.ts"
---
# Backup, Vorversionen, Verlauf, Rücksprung

Hintergrund: `docs/entwicklung/datenbank-sicherung.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Backup und Einspielen
- Die Datenbank kommt **nur per `VACUUM INTO`** ins Archiv, nie als Kopie der offenen Datei.
- **Genau die Ablage, die den Bestand trägt**, kommt ins Archiv (Datenbank nur bei `databaseUnavailable === null`, sonst `db.json`); beim Einspielen gilt eine `db.json` im Archiv vor der Datenbank.
- **Erst alles prüfen, dann austauschen**; die bisherige Datenbank bleibt als `….vor-restore`, nichts wird überschrieben (`setAsideName`). Bewegt und kopiert wird sie mit `moveDatabase`/`copyDatabase`, nie allein: Ein zurückgelassenes `-journal` macht beide Dateien unlesbar (#1530). Danach die Einstellungen neu einlesen, sonst schreibt das nächste `PUT` den alten Stand zurück.
- **Der Austausch verträgt an jeder Stelle ein hartes Ende** (restoreExchange.ts, #1533): Was danach angeglichen wird, steht vorher im Vermerk. Ohne Datenbank, aber mit `restore-<id>` entsteht nie eine leere; eingesetzt wird nur, was der Vermerk nennt.
- **Zustimmungen** (`CONSENT_COLUMNS`) bringt weder Einspielen noch Rücksprung mit: Ein Widerruf bleibt ein Widerruf. Einzige Ausnahme ist der Umzug ins Programmfenster.
- **Gesperrte Dokumente** (`locked_until` ≥ heute) und gesperrte Zeilen aus `LOCKED_TABLES` überstehen Einspielen und Rücksprung.
- Wann zuletzt gesichert wurde, steht in `letztes-backup.json`, nie in der Datenbank.
- Wiederherstellen setzt keinen vorhandenen oder öffenbaren Stand voraus (Rettungsfall).

## Vorversionen und Sicherungspunkte
- Neu angelegte Vorversionen werden erst nach bestandenem `integrity_check` umbenannt; scheitert er, wird nichts rotiert. `checkPriorVersion` wirft nie.
- Gelöscht oder eingespielt werden nur Namen, die `parseSnapshotName` kennt.
- Zeitliche Nähe reicht nie als Ersatz für einen Rücksprung: Die Sicherung muss dieselbe jüngste Änderungsgruppe tragen, und der Weg umgeht nie Abschluss, Wiederöffnen oder Versanddatum.

## Journal
- Trigger entstehen beim Öffnen als TEMP TRIGGER: Neue oder neu gebaute Tabellen brauchen weder SQL noch Datenanweisung.
- **Jede schreibende Route braucht ihren Satz** (journalRoutes.ts), sonst wird sie nicht erfasst. Mehrere `writeData` je Anfrage: Eintrag in `MULTI_WRITE_ROUTES`. Hintergrundarbeit startet mit `requestScope.exit`.
- Ein geänderter Journal-Pfad darf `rowid`s nicht verschieben (`restoreRowids`), sonst scheitert ein späterer Rücksprung an „UNIQUE constraint failed“.

## Rücksprung
- **Kein selektives Rückgängig**: Zurückgenommen wird immer ein Ende des Journals, sonst entsteht ein nie geprüfter Bestand.
- Grenzen nicht aufweichen: Abschlüsse (`FROZEN_TABLES`), anderes `schema_steps`, Schranken (Einspielen, Umstieg), laufende KI-Auswertung. Jeder Weg, der die Datenbank am Journal vorbei ändert, setzt `markBarrier`.
- Jede neue Schreibroute bekommt einen Schritt in server/testing/revertFlows.ts oder einen Grund in `UNCOVERED_ROUTES`.

## Dateien und Papierkorb
- **Dateien werden nie überschrieben**; Belege löschen heißt `moveToTrash`, verschoben wird erst nach dem Festschreiben.
- Der Abgleich (`reconcileFiles`) holt nur zurück und **legt nie etwas in den Papierkorb**: Eine Datei ohne Zeile kann von Hand zurückgeholt sein.
- Aufgeräumt wird nur, was weder Journal noch Bestand nennt.
- Neue Dateiablage: `FILE_STORES` und `FILE_COLUMNS`. Zeilen, die eine schon vorhandene Datei nur beschreiben, entstehen `unjournaled`.
