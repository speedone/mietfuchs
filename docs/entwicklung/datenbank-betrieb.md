# Datenbank: Treiber, Start, Schlange, Umstieg

Hintergrund und Entscheidungen zu `server/src/db/`. Verbindliche Regeln stehen in `server/src/db/CLAUDE.md` und `.claude/rules/`.

## Treiber und Verbindung

- **Treiber `drizzle-orm/sqlite-proxy`**, bewusst: `better-sqlite3` ist ein natives Modul (nicht für
  alle Ziele in die Bun-Programmdatei einbettbar, #21), und `drizzle-orm/node-sqlite` der
  1.0-Vorabreihe rollt gescheiterte Transaktionen nicht zurück und lässt `NOT NULL` an
  Text-Primärschlüsseln weg. Kommt die stabile 1.0, ist nur [client.ts](../../server/src/db/client.ts) betroffen.
- **Node und Bun unterscheidet allein client.ts** (`globalThis.Bun`): `node:sqlite` mit
  `setReturnArrays(true)` gegen `bun:sqlite` mit `values()`, dazu die Herkunft der Migrationen.
- **`PRAGMA foreign_keys = ON` je Verbindung**, und `openNode` öffnet mit
  `enableForeignKeyConstraints: false`, damit diese Zeile wirklich die Arbeit tut: Sonst wären die
  Fremdschlüssel unter Node an, unter Bun still aus. open.ts prüft danach, dass der Wert 1 ist.
- **Ohne WAL**, denn `rename` (Umstieg, Wiederherstellen) bewegt nur die Hauptdatei.

## Beim Start

- **Erst prüfen, dann schreiben**: Datenordner beschreibbar (`writable` aus paths.ts),
  Fremdschlüssel aktiv, `PRAGMA integrity_check`, Schreibprobe, und ob die Datei aus einer
  **neueren** Version stammt (eine unbekannte Marke in `__drizzle_migrations`; `unknownSteps`).
  Schreibschutz zweistufig: Die Rechteprüfung weckt nur den Verdacht (sie lügt auf
  Netzlaufwerken), bestätigt wird mit `PRAGMA user_version` auf denselben Wert (`BEGIN IMMEDIATE`
  taugt nicht, SQLite sperrt erst beim ersten Schreiben). **Eine beschädigte oder neuere Datei wird
  nie angefasst**, auch nicht beiseitegelegt. Eine **gesperrte** Datei (`database is locked`, meist ein zweites
  Mietfuchs auf demselben Ordner) ist nicht beschädigt und bekommt eine eigene Meldung ohne den Rat zum Backup
  (`isLocked`, #603), beim Öffnen, bei der Prüfung, der Sicherung und den Migrationen. Jede Meldung sagt, was los ist und was zu tun ist; die
  Meldung von SQLite steht höchstens am Ende als „Technischer Befund“.
- **Netzlaufwerk = Warnung, kein Abbruch.** Gefragt wird nach dem **wirklichen** Ort (Symlinks
  aufgelöst), unter Linux über `/proc/self/mounts` (längster passender Einhängepunkt, bei gleicher
  Länge der spätere), unter Windows am UNC-Pfad. Die Plattform kommt in `networkLocation` hinein,
  gerechnet mit `path.win32`/`path.posix` (`path.posix.dirname` eines UNC-Pfads ergibt „.“). Nicht
  erkannt: verbundene Laufwerke (Z:), macOS, VM-Freigaben.
- **Scheitert das Öffnen oder der Umstieg, startet der Server trotzdem, aber ohne Daten**: Die
  Datenrouten antworten **503** statt mit einer leeren Liste, `/healthz` nennt es unter `checks`. Nach
  einem gescheiterten Umstieg ist die Datenbank offen, aber leer; eine leere Antwort wäre dann eine
  falsche Auskunft, und was der Vermieter hineinschriebe, hängte seine `db.json` für immer ab. Die
  Frage „trägt die Datenbank den Bestand?“ steht einmal in [../health.ts](../../server/src/health.ts)
  (`databaseUnavailable`). Der Umstiegsstand in index.ts ist veränderlich, weil ein eingespieltes
  Backup das Problem beheben kann.
- **Vor dem Anwenden ausstehender Migrationen** legt der Server `mietfuchs.sqlite.vor-<Schritt>` an
  (`backupBeforeMigrating`); scheitert das, wird nicht migriert. Liegt eine gleichnamige schon da,
  wird sie als `….vom-JJJJ-MM-TT-HHMM` beiseitegelegt, nie wiederverwendet. Aufgeräumt werden sie mit den
  Sicherungspunkten (unten): die drei jüngsten und alle aus zwölf Monaten bleiben.

## Die Schlange

**Alle Zugriffe laufen nacheinander** durch `createLane` in open.ts (`opened.write(...)`,
`opened.read(...)`; in index.ts nur über `readData`/`writeData`, nie `database.db` direkt). Alle
Anfragen teilen **eine** Verbindung: Eine Transaktion mit asynchronem Rumpf gibt die Kontrolle ab,
und ein fremdes Einfügen landete sonst darin und verschwände mit ihr, nachdem es „gespeichert“
gemeldet hat. Deshalb geht **jeder** Schreibvorgang durch die Schlange, Lesevorgänge ebenso (sie
sähen sonst nicht festgeschriebene Stände); ein Lesevorgang **innerhalb** eines Schreibvorgangs läuft
durch. Ein Schreibvorgang im Schreibvorgang **wirft** sofort (nicht als abgelehntes Versprechen,
sonst beendete Node den Prozess). Das Kennzeichen in `AsyncLocalStorage` ist ein veränderliches
Kärtchen, das am Ende ungültig wird, weil Zeitgeber den Speicher überleben. Nach 30 Sekunden gibt
es eine Meldung, abgebrochen wird nie.

**Geschrieben wird nur in `write`, nie in `read`**, auch nicht in einer Transaktion darin: Davon hängt neben dem
Journal der **Zwischenspeicher des Bestands** ab (#651). `readStock` gibt denselben Bestand zurück, solange die
Marke der Verbindung gleich bleibt ([stockCache.ts](../../server/src/db/stockCache.ts), angemeldet in open.ts: eigene Schreibvorgänge,
`data_version` für fremde Verbindungen, `total_changes()` als Absicherung; während eines Schreibvorgangs und in
einer offenen Transaktion, etwa dem Probelauf in dryRun.ts, `null`, dann wird frisch gelesen und nichts gemerkt). Eine Transaktion oder zweite Verbindung hat keine Marke.
**Nach einem Schreiben wird nur neu gelesen, was sich geändert hat**: Die Verbindung zählt je Tabelle die geänderten
Zeilen (`ensureStockCounts`, TEMP-Tabelle `stock_counts` und je Tabelle drei TEMP-Trigger, angelegt nach dem Journal;
auch Löschungen über `ON DELETE CASCADE` zählen, ein zurückgerollter Vorgang rollt die Zählung mit zurück). Jede
Sammlung des Bestands (`STOCK_READERS` in read.ts) merkt sich, aus welchen Tabellen sie gelesen wurde
(`listeningToSql` in client.ts hört das SQL mit; jedes Wort, das wie eine Tabelle heißt, zählt), und wird übernommen,
wenn sich keine davon geändert hat. Ändert sich nichts, bleibt es derselbe Bestand samt Gemerktem. Alles neu gelesen
wird nach dem Schreiben einer anderen Verbindung oder wenn sich der Aufbau der Datei geändert hat (`foreign` mit
`data_version` und `schema_version`, sonst könnten Trigger fehlen). Das Journal selbst wird nicht gezählt (gilt als
immer geändert). Eine neue Sammlung im Bestand braucht nur ihren Leser in `STOCK_READERS`; der Übersetzer verlangt
einen für jedes Feld von `Stock`. **Der Bestand ist tief
eingefroren**, auf jedem Weg: Wer darin sortieren, anhängen oder Felder setzen will, kopiert vorher
(`structuredClone`, `slice`, Spread), sonst wirft es (`TypeError`). Darauf baut die gemerkte sortierte Staffel
in `rateAtMonth` (shared/monthRate.ts): nur für eine eingefrorene Staffel, eine offene wird jedes Mal neu sortiert.
**Die Stände der Abschlüsse kommen als Text** (#1084, `withFrozenStand` in read.ts): `settlement` und die Felder des
Übertrags sind Zugriffsfunktionen am eingefrorenen Eintrag, entpackt beim ersten Zugriff (der ganze Stand danach tief
eingefroren und behalten, der Übertrag als Auszug, server/src/CLAUDE.md, „Erste Anfrage nach dem Start“). Aufgeschoben
wird nur, wenn das Ende des Textes ein bekanntes Format nennt (`knownFormatAtEnd`); sonst wird sofort entpackt, und ein
Stand aus einer neueren Version wirft wie bisher beim Lesen. Der Text steht nur in `UNOPENED` (standText.ts) und wird nach
dem ersten erfolgreichen Entpacken freigegeben; scheitert es, bleibt er, und jeder Zugriff meldet den Fehler. `sameValue`
(propertyMemo.ts) vergleicht zwei Einträge, deren Stand noch Text ist, über Text und Felder, ohne zu entpacken. Ablesungen und Zahlungen liest read.ts ohne Drizzle je
Zeile (`plainRows`), gleich im Ergebnis (stock-zeilen-ohne-drizzle.test.ts).
`coveredDays` in calc.ts merkt sich Werte für die Listen, die `readingsOf` je Aufruf von `computeSettlement` selbst
gruppiert und einfriert; der Speicher lebt also nur innerhalb eines Aufrufs.
**Ergebnisse je Bestand** merkt [stockMemo.ts](../../server/src/stockMemo.ts) (`onStock(stock, key, compute)`): offene Abrechnung
(auch der Vergleich einer abgeschlossenen und der Export), Steuer je Objekt (auch in der Übersicht aller Objekte),
Verbrauch und Mietkonto, heute am Ausschnitt des Objekts (unten). **Der Schlüssel nennt alles außer dem Bestand,
woran das Ergebnis hängt**: Objekt, Zeitraum mit Beginn und Ende oder Jahr, den Tag (`today()` einmal gelesen, für
Schlüssel und `asOf`). Gemerkt wird am selben Bestand, aus dem gerechnet wurde, nie an einem zweiten `readStock`.
Was nach dem Rechnen aus der Datenbank dazukommt (Anschreiben, Kautionen in der Steuer), gehört nicht hinein. Ein
offener Bestand wird nie gemerkt, ein Fehler nicht, das Ergebnis ist eingefroren.
**Abrechnung, Verbrauch, Steuer, Mietkonto und die offene Grundmiete der Aufrechnung merkt [propertyMemo.ts](../../server/src/propertyMemo.ts)
am Ausschnitt des Objekts** (`onProperty`, `propertySliceOf`): die sieben Sammlungen von `narrowToProperty` eingegrenzt,
alles andere ganz, dazu die Mietverhältnisse anderer Objekte, die eine Kleinreparatur einer Position nennt. Gleicht der
Ausschnitt eines neuen Bestands dem vorigen Feld für Feld, ist es derselbe Gegenstand, und ein Schreiben an einem
anderen Objekt lässt das Gemerkte stehen. Gerechnet wird aus dem Ausschnitt, nie aus dem ganzen Bestand; wer eine
Berechnung dorthin holt, prüft, was sie außerhalb des Schnappschusses liest, und nimmt sie in den Zufallstest
(stock-memo-objekt.test.ts) auf, der jedes Gemerkte nach zufälligen Schreibvorgängen mit dem frisch Gerechneten vergleicht.

**Eine zweite Verbindung auf die Datei gibt es nur in Tests**, und die Schlange ordnet sie nicht.
Ohne WAL und ohne `busy_timeout` scheitert ein Schreiben dort sofort mit „database is locked“, wenn
der Server gerade liest. Öffne sie deshalb mit `besideServer` aus server/testing/api.ts (wartet bis
zu fünf Sekunden), wie `inDatabase` es tut. Auch ein **Lesen** scheitert so, wenn es in das Festschreiben des Servers
fällt, und umgekehrt scheitert das Schreiben des Servers an einem Leser, denn er wartet nie (#694): Wer auf
Hintergrundarbeit des Servers wartet, fragt deshalb über die Schnittstelle nach und nicht in einer Schleife an der Datei
(api-journal.test.ts, Prüfsummen). Die Hauptverbindung des Servers bekommt kein
`busy_timeout`: Im Betrieb gibt es keinen zweiten Schreiber, und ein Warten dort verdeckte genau den
Fehler, dass doch einer dazukam. Und die Startzeile „läuft auf …“ kommt erst nach der Vorversion
beim Start, denn wer auf sie wartet, hält den Server für fertig.

## Eingefrorener Eingang und Validator

- **Der eingefrorene Eingang** ([../legacy/](../../server/src/legacy), eigenes [README](../../server/src/legacy/README.md)) bringt
  eine alte `db.json` **auf den Stand nach Migration 0000**, danach läuft die übrige Kette (Muster
  wie Djangos „historical models“). So steht jede Datenregel nur einmal da, in der Kette. **Vier
  Dateien hängen an einer Prüfsumme** (`schema.ts`, `write.ts`, `migrate.ts`, `schedule.ts`,
  legacy-schema.test.ts), dazu Wächter: kein Import aus `db/schema.ts`, aus lebendem Code nur der
  Zeichenvergleich (`apportion.ts`) und die KI-Einstellungen (`ai/settings.ts`; die Regeln für
  Staffeln liegen seit #759 als Kopie in `legacy/schedule.ts`), der Umstieg liest mit
  `legacy/read.ts` (das bewusst nicht eingefroren ist). Dass eine alte `db.json` dabei byteweise
  dasselbe ergibt wie vor #759, hält legacy-eingang-gleich.test.ts fest. Die enge Ausnahme für eine Änderung steht im
  README; die neue Marke gehört in denselben Commit. Fachliches ist eingefroren, Einstellungen
  bleiben am lebenden Stand (`legacy/write.ts` klemmt vier Aufzählungen).
- **Der Validator** ([../legacy/validate.ts](../../server/src/legacy/validate.ts), #59) prüft den **rohen** Inhalt
  einer `db.json` vor jeder Übernahme (Wiederherstellen, Umstieg) und liefert **Befunde mit Ort und
  Grund**, keinen Wahrheitswert. Erlaubte Werte aus schema.ts.
- **Kaputt oder krumm**: **Abgelehnt** wird, was sich nicht übernehmen lässt, ohne eine Zahl zu
  ändern oder Erfasstes zu verlieren. **Hingenommen** wird, was durch gewöhnliche Bedienung oder in
  alten Beständen entsteht und sich nach einer **schon vorhandenen** Regel geraderücken lässt (alte
  Formate, fehlende Sammlungen, Verweise auf gelöschte Wohnungen, doppelte Stichtage, fehlende
  Fläche/Beteiligung/Personenzahl, Zähler mit leerer Wohnungs-Kennung, fehlende Anzeigefelder).
  Das steht als `adjustments` im Ergebnis und ist die **Vorschrift für den Umstieg**
  (`straightenForDatabase` in legacy/migrate.ts).
- **Geradegerückt wird rechnend geprüft, über alle vier Rechnungen** (Abrechnung, Mietkonto,
  Steuer, Verbrauch; validate.test.ts). Ein Fall bewegt eine Zahl, der feste Monatsbetrag neben einer
  leeren Staffel (danach sagen alle drei Rechnungen dasselbe), und steht überall ausdrücklich dabei.

## Der Umstieg aus der db.json

[changeover.ts](../../server/src/db/changeover.ts): Beim ersten Start wandert die `db.json` ohne Zutun in die Datenbank:
erkennen, **prüfen bevor irgendetwas geschrieben wird**, in `mietfuchs.sqlite.umstieg` schreiben,
importieren, nachrechnen, erst dann per `rename` aktivieren. Danach heißt die Datei
**`db.json.abgeloest`** (der Rückweg, unter einem unmissverständlichen Namen);
`umstieg-protokoll.txt` nennt, was übernommen wurde.

- **Die centgenaue Regression ist die Bedingung fürs Aktivieren** ([regression.ts](../../server/src/db/regression.ts)):
  Abrechnung, Verbrauch, Mietkonto und Steuer für jedes Jahr mit Bestand **und jedes Jahr
  dazwischen** (bei offenem Mietverhältnis bis heute), aus beiden Beständen. Ein Cent Abweichung,
  und es wird nicht aktiviert. Ausgenommen sind genau sieben Anzeigeangaben (`unitName`,
  `tenantName`, `description`, `basisText`, `warnings`, `notices`, `steps`). Verglichen wird mit dem
  Bestand, wie Mietfuchs ihn **heute** rechnet, nicht mit dem geradegerückten (einzige benannte
  Ausnahme: `standToCompare`).
- **Scheitert ein Schritt, bleibt alles unberührt**, Mietfuchs arbeitet mit der `db.json` weiter und
  versucht es beim nächsten Start erneut. Jeder Abbruch hat einen Test (db-changeover.test.ts, mit
  benannten Griffen für Einfügen und Regression). `runChangeover` **wirft nie**.
- Vor dem `rename` werden die Verbindungen geschlossen (Windows) und Beidateien geprüft; `rename`
  mit Wiederholungen.
- **[read.ts](../../server/src/db/read.ts) und [write.ts](../../server/src/db/write.ts) sind mechanisch**, eine Spalte je Feld. read.ts liest
  `ORDER BY rowid`: Bei zwei Ablesungen am selben Tag entscheidet die Reihenfolge über den Verbrauch.
  Fehlt die Zeile der Einstellungen, gelten die Vorgaben aus [../defaults.ts](../../server/src/defaults.ts),
  entschieden an der **Zeile**, nie an einem Wert (ein geleertes Feld bleibt leer).
- **Der Nutzer erfährt es in der Oberfläche** (`database.changeover` in `/healthz`, Anzeige in
  client/src/components/Database.tsx): gelungen, gescheitert (mit der Zusage, dass weitergearbeitet
  wird) oder `stale` (#89: Datenbank hat Daten und daneben liegt eine `db.json`; Hinweis mit dem Weg
  übers Backup).
- **Hinweis nach einem Update** (`database.migrated`, `{ steps, backup, at }`): nennt die Sicherung
  von `backupBeforeMigrating` mit dem Rückweg aus MIGRATION.md. `null` bei neuer Datenbank, nach dem
  Umstieg und nach dem Wiederherstellen. Er übersteht einen Neustart über `sicherung-vor-update.json`
  im Datenordner ([migrationNotice.ts](../../server/src/db/migrationNotice.ts), bewusst nicht in der Datenbank) und
  verschwindet mit „Verstanden“ (`POST /api/database/migrated/seen`, Schlüssel `Name@Zeitpunkt`),
  einem eingespielten Backup oder fehlender Sicherung. Entschieden wird erst nach dem Umstieg
  (`noteAfterChangeover`).
- **Ein angefangenes Update** (#1523): Jeder Schritt hat seine eigene Transaktion, ein Fehler in einem späteren lässt die
  früheren stehen. Vor der Sicherung schreibt open.ts `update-angefangen.json` (Sicherung, Schritte und jüngste
  Journalgruppe beim Beginn), und erst wenn der Hinweis auf die Sicherung festgehalten ist (`keepUpdateStart`), räumt der
  Server sie weg; sie übersteht also auch einen harten Abbruch. Der nächste
  Start setzt fort (`resumedUpdate`), legt **keine** weitere Sicherung an (sie trüge den halb umgestellten Stand und
  brauchte Platz, der bei voller Platte fehlt) und nennt die erste, im Fehler wie nach dem Gelingen. Neu gesichert wird,
  wenn die Datei wieder auf dem Stand vom Beginn steht oder seitdem im Journal etwas dazukam (der Abbruch kann auf dem Stand
  einer dazwischenliegenden Version stehen). Der Fehler ist `UnfinishedUpdateError`; Konsole, `/healthz`
  (`updateUnfinished`), Datenrouten und Oberfläche tragen denselben Satz, ohne Pfad und ohne „nichts verändert“,
  auch wenn die Datei beim nächsten Start gesperrt, schreibgeschützt oder beschädigt ist (`failBlocked`). Fehlt die Sicherung, ist sie
  leer oder der Vermerk unlesbar, sagt der Satz das; eine Sicherung von mittendrin nennt er nie als Weg zurück. Grenze: Vor
  0.13.0 gab es kein Journal, Arbeit mit einer so alten Zwischenversion bleibt unerkannt.
- **Die Datenbankdatei bewegt nur [databaseFiles.ts](../../server/src/db/databaseFiles.ts)** (#1530): SQLite findet
  ein liegengebliebenes `-journal` nur am Namen. Bleibt es allein zurück, sind die bewegte und die neue Datei unlesbar.
