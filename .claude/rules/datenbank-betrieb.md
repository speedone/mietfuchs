---
paths:
  - "server/src/db/open.ts"
  - "server/src/db/client.ts"
  - "server/src/db/read.ts"
  - "server/src/db/stockCache.ts"
  - "server/src/db/changeover.ts"
  - "server/src/db/regression.ts"
  - "server/src/db/migrationNotice.ts"
  - "server/src/stockMemo.ts"
  - "server/src/propertyMemo.ts"
  - "server/src/health.ts"
  - "server/src/legacy/**"
---
# Datenbank: Treiber, Start, Schlange, Umstieg

Hintergrund: `docs/entwicklung/datenbank-betrieb.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Verbindung
- **Treiber bleibt `drizzle-orm/sqlite-proxy`**: keine nativen Module (Bun-Programmdatei); `drizzle-orm/node-sqlite` (1.0-Vorabreihe) rollt gescheiterte Transaktionen nicht zurück.
- Node gegen Bun unterscheidet allein client.ts (`globalThis.Bun`).
- `PRAGMA foreign_keys = ON` je Verbindung, `openNode` mit `enableForeignKeyConstraints: false`: sonst unter Node an, unter Bun still aus.
- **Kein WAL** (`rename` bewegt nur die Hauptdatei), kein `busy_timeout` an der Hauptverbindung, im Server keine zweite Verbindung. Tests nehmen `besideServer`.

## Schlange und Zwischenspeicher
- **Jeder Zugriff läuft durch die Schlange**, auch Lesen; in index.ts nur `readData`/`writeData`, nie `database.db`. Sonst landet ein fremdes Einfügen in einer offenen Transaktion und verschwindet nach „gespeichert“. Kein `write` in `write`.
- **Geschrieben wird nur in `write`, nie in `read`**: daran hängen Journal und Bestands-Zwischenspeicher.
- **Der Bestand ist tief eingefroren**: vor Sortieren, Anhängen oder Setzen kopieren.
- **Merk-Schlüssel nennen alles außer dem Bestand** (Objekt, Zeitraum mit Beginn und Ende oder Jahr, den einmal gelesenen Tag). Was nach dem Rechnen aus der Datenbank dazukommt (Anschreiben, Kautionen in der Steuer), nicht mitmerken.
- `onProperty` rechnet nur aus dem Ausschnitt des Objekts. Wer eine Berechnung dorthin holt, prüft, was sie außerhalb liest, und nimmt sie in stock-memo-objekt.test.ts auf.

## Start
- **Erst prüfen, dann schreiben.** Eine beschädigte oder neuere Datei (`unknownSteps`) wird nie angefasst, auch nicht beiseitegelegt. `database is locked` ist nicht beschädigt und rät nicht zum Backup.
- **Ohne lesbaren Bestand antworten Datenrouten 503** (`databaseUnavailable`), nie mit leeren Listen: Was der Vermieter dann hineinschriebe, hängte seine `db.json` für immer ab.
- **Vor ausstehenden Migrationen** sichert `backupBeforeMigrating`; scheitert das, wird nicht migriert. Eine vorhandene Sicherung wird beiseitegelegt, nie überschrieben.
- **Nach festgeschriebenen Schritten nie „nichts verändert“** (`UnfinishedUpdateError`, #1523): Genannt wird die Sicherung vor dem ersten Schritt, auch bei weiteren Starts.
- Netzlaufwerk ist Warnung, kein Abbruch.

## Eingefrorener Eingang, Validator, Umstieg
- **legacy/ ist eingefroren**: `schema.ts`, `write.ts`, `migrate.ts`, `schedule.ts` hängen an Prüfsummen (legacy-schema.test.ts), kein Import aus `db/schema.ts`. Ausnahmen nur nach server/src/legacy/README.md, neue Prüfsumme im selben Commit. Datenregeln stehen einmal, in der Migrationskette.
- **Validator**: abgelehnt wird, was nur mit geänderter Zahl oder verlorenen Angaben übernehmbar wäre; hingenommen, was sich nach einer schon vorhandenen Regel geraderücken lässt.
- **Umstieg aktiviert nur centgenau** (regression.ts: Abrechnung, Verbrauch, Mietkonto, Steuer je Jahr). Erst prüfen, in die `.umstieg`-Datei schreiben, nachrechnen, dann `rename`; die `db.json` wird zu `db.json.abgeloest`. Scheitert etwas, bleibt alles unberührt; `runChangeover` wirft nie.
- read.ts liest `ORDER BY rowid` (bei zwei Ablesungen am selben Tag zählt die Reihenfolge). Ob Einstellungen fehlen, entscheidet die Zeile, nie ein einzelner Wert.
