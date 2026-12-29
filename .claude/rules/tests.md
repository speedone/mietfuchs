---
paths:
  - "server/test/**"
  - "server/testing/**"
  - "client/src/**/*.test.ts"
  - "client/src/**/*.test.tsx"
  - "client/src/vitestSetup.ts"
---
# Tests

Drei Ebenen, beim Erweitern der Verteilung oder der Formulare jeweils mitdenken:

1. **Engine**: [server/test/calc.test.ts](../../server/test/calc.test.ts) und Geschwister (node:test).
   Neben Beispielfällen Invarianten über zufällige Bestände mit festem Startwert (Mieteranteile +
   Vermieteranteil = Gesamtkosten, keine negativen Anteile, Eigenanteil ≤ Vermieteranteil); die
   schiefen Konstellationen findet nur so ein Test. Zufall kommt aus `makeRng`/`makeDice` in
   [shared/testing/random.ts](../../shared/testing/random.ts), nie aus einer eigenen Formel (#1543).
2. **Integration**: `server/test/api-*.test.ts`, nach Thema getrennt, weil `node --test` nur
   Dateien parallelisiert. Ein neuer Test gehört in die Datei seines Themas. Gemeinsame Helfer
   (`startServerIn`, `startServerRaw`, nachgebaute Dienste) in [server/testing/api.ts](../../server/testing/api.ts).
3. **Client**: `client/src/**/*.test.ts(x)` mit vitest. Entscheidungslogik der Formulare liegt in
   reinen Modulen (`costForm.ts`, `unitForm.ts` …), die Seiten rendern nur. jsdom-Tests prüfen,
   was Logik nicht sieht: **Der angezeigte Wert eines Auswahlfelds muss dem gespeicherten
   entsprechen.** Steht der Wert nicht in den Optionen, zeigt der Browser den ersten Eintrag, ohne
   `change` zu senden, und gespeichert wird etwas anderes als das Sichtbare. Neue Selects deshalb
   über `meterTypeOptions`/`costKeyOptions` speisen.

**Wer für eine Prüfung einen Server startet, setzt drei Dinge, immer zusammen** (Tests, Skripte,
Proben von Hand):

- **`NKA_DATA_DIR`** auf einen Wegwerf-Ordner, sonst schreiben Umstieg, Wiederherstellen und
  Löschen in den echten Bestand des Entwicklers.
- **`CI=1`**, sonst öffnet die Betriebsart `binary`/`package` (auch nur nachgestellt mit
  `NKA_RUNTIME=binary`) bei jedem Start ein Browserfenster.
- **`NKA_UPDATE_URL`** auf einen geschlossenen Port, damit nichts zu GitHub hinausgeht.

Dazu empfohlen **`NKA_HOST=127.0.0.1`** (#528): Ohne lauscht der Server im Netz, und ein frischer Datenordner
verlangt erst ein Passwort (docs/entwicklung/anmeldung.md). `startServerIn`/`startServerRaw` setzen es; ein Test, der
das Netz oder die Anmeldung prüft, setzt `NKA_HOST: '0.0.0.0'` und bei Bedarf `NKA_AUTH` und meldet sich mit `signIn`
an (server/testing/api.ts). `npm run dev` lauscht über server/dev.env auf 127.0.0.1.

Vorlage dafür sind `startServerIn`/`startServerRaw` und
[scripts/umstieg-praxislauf.mjs](../../scripts/umstieg-praxislauf.mjs). `CI` steht dort **hinter** dem
`...env` des Aufrufers, damit es nicht überschrieben werden kann; ein Wächter in
api-start.test.ts verlangt es in jedem Serverstart unter `server/test/` und `server/testing/`.

**Frische Datenbank**: `openFreshDatabase(dataDir)` aus
[server/testing/freshDatabase.ts](../../server/testing/freshDatabase.ts) statt `openDatabase` auf einem
leeren Ordner (kopiert je Test eine einmal migrierte Vorlage und öffnet sie mit `openDatabase`).
Tests, die die Migrationskette selbst prüfen, bleiben bei der echten Kette (db-open,
db-changeover, migrations, legacy-guard, alles über `openDatabaseWithStock`).

**Testdaten über die Typen des Modells bauen**, nicht als freies Objektliteral; der Übersetzer
vergleicht sie dann mit `shared/types.ts` (Helfer wie `emptyDb`, `tenancy`). Fehlt ein Wert, wird
er mit `assert.fail` und Ansage geprüft und nicht mit `as` oder `!` behauptet. Helfer der Tests
liegen in `server/testing/`, weil `node --test` jede Datei unter `test/` ausführt.
[client/src/vitestSetup.ts](../../client/src/vitestSetup.ts) setzt die Wartezeit von `findBy…`/`waitFor`
auf fünf Sekunden.

**Kein Test hängt am heutigen Datum** (#1257). Nennen die Testdaten feste Jahre oder liegt ein Datum aus dem laufenden Jahr
womöglich noch in der Zukunft, bekommt die Datei einen festen Tag: im Client `fixedToday('2026-12-05')`
([fixedToday.ts](../../client/src/testing/fixedToday.ts), dazu das Jahr als feste Zahl), am Server `NKA_TEST_TODAY`. Sonst
wird sie an einem 1. Januar von selbst rot. Einmal die Woche laufen alle Tests mit vorgestellter Uhr
(`.github/workflows/andere-tage.yml`); lokal nachstellen: `NKA_TEST_CLOCK=+<Millisekunden>` und
`NODE_OPTIONS=--import=file://<Repo>/server/testing/clock.ts`.
