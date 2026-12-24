---
paths:
  - "server/src/db/schema.ts"
  - "server/drizzle/**"
  - "server/src/db/dataSteps/**"
  - "server/src/db/repository.ts"
  - "server/src/db/read.ts"
  - "server/src/db/write.ts"
  - "server/src/frozenStand.ts"
---
# Datenbank: Schema, Migrationen, Repository

Hintergrund: `docs/entwicklung/datenbank-schema.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen), Regeln zur Kette auch in `server/drizzle/README.md`.

## Migrationskette
- **Nur erzeugen** (`npm --prefix server run db:generate`), nie von Hand schreiben. Ausnahme: angehängte Datenanweisungen, solange der Schritt weder gepusht noch veröffentlicht ist.
- **Ein veröffentlichter Schritt wird nie gelöscht oder geändert** (auch `meta/`); Fehler behebt ein neuer Schritt. Jeder neue Schritt bekommt im selben PR seine Marke in `VEROEFFENTLICHT` (server/test/migrations.test.ts).
- **Neue Spalte und neue oder geänderte CHECK nie im selben Schritt** an derselben Tabelle: drizzle-kit kopiert beim Neubau die noch fehlende Spalte („no such column“). Neue Pflichtspalte: ohne Pflicht anlegen, Daten anhängen, Pflicht im zweiten Schritt.
- **`ALTER TABLE ADD` verliert `ON DELETE`** (drizzle-kit). Dann Neubau, oder bewusst ohne Fremdschlüssel: Das Repository leert den Verweis in jedem Löschpfad (wie `detachDocuments`, `detachDamages`), `crossPropertyViolations` prüft ihn beim Wiederherstellen.
- **Datenschritte in TypeScript** (`DATA_STEPS`) sind eingefroren wie SQL: rohes SQL über `connection`, nur `import type` aus `../client.ts` und Geschwistern, nie schema.ts, shared/ oder Repository.
- **Einen Wert, den ein Schritt umzieht**, liest die Datenanweisung, bevor ein späterer Schritt die alte Spalte entfernt.

## Neue Spalte oder Tabelle mitziehen
- read.ts und write.ts (eine Spalte je Feld). read.ts setzt ein neues Feld nur, wenn es einen Wert hat, sonst ändern sich Golden- und eingefrorene Stände.
- Neue Tabelle: Bereich in `TABLE_KINDS` (shared/journal.ts). Dateinamen-Spalte in `FILE_COLUMNS`, Zustimmung in `CONSENT_COLUMNS`, Abschlusstabelle in `FROZEN_TABLES`, neue Sammlung im Bestand braucht ihren Leser in `STOCK_READERS`.
- Der eingefrorene Eingang (server/src/legacy/), Validator und Umstieg werden **nicht** um neue Angaben erweitert: Die db.json kennt sie nicht.
- Keine Datenanweisung, wenn „keine Angabe“ das bisherige Verhalten ergibt: ältere Bestände und Backups müssen wie vorher rechnen.

## Schema-Regeln
- **CHECK je Feld entschieden**: keine an `cost_items.amount_cents` (Gutschrift), `labor_35a_cents`, `payments.amount_cents` (Rücklastschrift), `labor_35a_kind` (sonst Neubau von `cost_items`; `readLabor35aKind` prüft beim Schreiben und Lesen). Aufzählungen brauchen eine CHECK (`text({ enum })` bindet nur den Übersetzer); an NULL-fähigen Spalten mit `IS` vergleichen.
- **Kein Feld für API-Schlüssel** in der Datenbank; sie bleiben in `data/secrets.json`.
- **`issued_invoices` ist nur anfügbar** (kein UPDATE, kein DELETE; Berichtigung als neue Zeile), ohne Fremdschlüssel, mit `retentionLock`, in `LOCKED_TABLES`.
- **`serial_counter` steht nie im Journal** (`NOT_JOURNALED`): Eine vergebene Belegnummer kommt nicht wieder, auch nicht nach Rücksprung oder Einspielen (`raiseSerialCounter`, `shiftSerials`). Ebenso `api_sendings`: Sonst legte eine wiederholte Sendung nach dem Rückgängigmachen still wieder an.
- Regeln, die nur das Repository kennt (Zimmer, Objektbezüge, `guardUnit`), gehören auch in die Prüfung beim Wiederherstellen und Rücksprung (`crossPropertyViolations`).

## Eingefrorene Abschlüsse
- Der Berechnungsstand bleibt JSON und wird nie umgeschrieben. Schreiben nur gestempelt (`stampFrozen`, Typ `StorableSettlement`), jeder Leser geht durch `openFrozen`.
- **Additiv** darf ein optionales Feld dazukommen. Wer ein Feld aus `FrozenExtract` umbenennt oder anders deutet, erhöht `FROZEN_FORMAT`, liest den alten Namen weiter und bringt **einen Migrationsschritt** mit, der in keiner früheren Version stand (frozen-format.test.ts): Nur daran erkennt eine ältere Version die Datei als neuer.

## Repository
- **`PUT` ergänzt, ersetzt nicht**: zusammengeführt nach Anwesenheit eines Schlüssels, nicht nach seinem Wert. Die Hauptzeile wird geändert, nie gelöscht und neu eingefügt (`rowid`, Reihenfolge).
- **Gleichzeitiges Speichern**: Ein Feld, das nur die Liste dazusetzt, gehört in `LIST_ONLY_FIELDS` (shared/recordMark.ts), sonst lehnt `ifUnchanged` jedes Speichern mit 409 ab.
- **Nie eine rohe Datenbankmeldung weiterreichen**: Drizzles Text enthält SQL samt Werten des Nutzers; `databaseProblem` (errors.ts) übersetzt.
