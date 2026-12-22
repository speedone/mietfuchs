# Die Datenbank

SQLite (#55), Schema in [schema.ts](schema.ts), geöffnet in [open.ts](open.ts), geschrieben über
[repository.ts](repository.ts). Die Grenze zur Berechnung zieht der Schnappschuss
(server/src/snapshot.ts); ein zweites Backend (PostgreSQL) wäre eine neue Datei, kein Umbau.

## Treiber und Verbindung

- **Treiber `drizzle-orm/sqlite-proxy`**, bewusst: `better-sqlite3` ist ein natives Modul (nicht für
  alle Ziele in die Bun-Programmdatei einbettbar, #21), und `drizzle-orm/node-sqlite` der
  1.0-Vorabreihe rollt gescheiterte Transaktionen nicht zurück und lässt `NOT NULL` an
  Text-Primärschlüsseln weg. Kommt die stabile 1.0, ist nur [client.ts](client.ts) betroffen.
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
  Frage „trägt die Datenbank den Bestand?“ steht einmal in [../health.ts](../health.ts)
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
Marke der Verbindung gleich bleibt ([stockCache.ts](stockCache.ts), angemeldet in open.ts: eigene Schreibvorgänge,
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
**Ergebnisse je Bestand** merkt [stockMemo.ts](../stockMemo.ts) (`onStock(stock, key, compute)`): offene Abrechnung
(auch der Vergleich einer abgeschlossenen und der Export), Steuer je Objekt (auch in der Übersicht aller Objekte),
Verbrauch und Mietkonto, heute am Ausschnitt des Objekts (unten). **Der Schlüssel nennt alles außer dem Bestand,
woran das Ergebnis hängt**: Objekt, Zeitraum mit Beginn und Ende oder Jahr, den Tag (`today()` einmal gelesen, für
Schlüssel und `asOf`). Gemerkt wird am selben Bestand, aus dem gerechnet wurde, nie an einem zweiten `readStock`.
Was nach dem Rechnen aus der Datenbank dazukommt (Anschreiben, Kautionen in der Steuer), gehört nicht hinein. Ein
offener Bestand wird nie gemerkt, ein Fehler nicht, das Ergebnis ist eingefroren.
**Abrechnung, Verbrauch, Steuer, Mietkonto und die offene Grundmiete der Aufrechnung merkt [propertyMemo.ts](../propertyMemo.ts)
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

## Schema

- **Verschachtelte Listen sind Tabellen** (Staffeln, Jahreskorrektur, vereinbarte Anteile …), damit
  sich Zusicherungen schreiben lassen. **Einstellungen haben echte Spalten** (#60; ein unbekanntes
  Feld hat keinen Ort); die KI-Plätze sind Zeilen in `ai_slots`. **Kein Feld für API-Schlüssel**,
  die bleiben in `data/secrets.json`. `settings.open_with` (#735, Schritt 0109) trägt die Kennung eines Browsers ohne
  Bedingung (ein weiterer Browser braucht so keinen Neubau); read.ts liest eine unbekannte als „ohne Wert“.
- **Kautionsbuchungen** (#228): `deposit_entries` in Schritt 0097 (mit `tenancies.deposit_form`), die Bedingung an
  `tenancies` in 0098 (Neubau, getrennt wie 0092/0093). Eine Buchung fällt mit ihrem Mietverhältnis und mit der
  Zahlung, auf die `payment_id` verweist (beide CASCADE). Keine Datenanweisung; ein Bestand von vorher hat keine
  Buchung und liest sich wie zuvor. Der Einbehalt (`tenancies.deposit_hold_cents`, `deposit_hold_note`) in 0099, die
  Bedingung „größer 0“ in 0100 (Neubau, getrennt wie oben), die Indizes auf `tenancy_id` und `payment_id` in 0101.
  Beschreibung in [../CLAUDE.md](../CLAUDE.md) unter „Kaution“.
- **Kontoauszug** (#188): sechs Tabellen in Schritt 0102, ohne Objektbezug (ein Konto empfängt Mieten mehrerer Häuser):
  `bank_accounts` (`kind` `mixed` Voreinstellung, `rental` nur mit `rental_confirmed_at`), `bank_imports` (ein Auszug, nicht
  eine Datei; eindeutig je Konto, Prüfsumme und Zeitraum), `bank_days` (Tagessummen laut Auszug, private eingeschlossen),
  `bank_transactions` (nur Umsätze der Vermietung bzw. jeder auf einem Mietkonto), `bank_transaction_links` (genau ein
  Ziel, Zahlung oder Kautionsbuchung, je Ziel höchstens ein Link, **kein Betrag**) und `tenancy_payers`. Konto und Import
  kaskadieren auf Tage, Umsätze und Links; mit der Zahlung fällt nur der Link, der Umsatz ist dann wieder offen.
  Indizes: `bank_transactions(account_id, booking_date)` und `(fingerprint)` für den Abgleich, `tenancy_payers(iban)`
  und `bank_transaction_links(transaction_id)` für Vorschlag und Summe je Umsatz. Beschreibung in
  [../CLAUDE.md](../CLAUDE.md) unter „Kontoauszug“. Schritt 0110 fügt `bank_transactions.answer_tenancy_id` und
  `answer_as` an (#763, die Antwort beim Einlesen) und `payments.designated_settlement` (#763, für welche Abrechnung eine
  Zahlung der Art „Abrechnung“ bestimmt ist, § 366 Abs. 1 BGB), 0111 die Bedingungen (Art bekannt, beide oder keine; die
  Bestimmung nur an `kind = 'settlement'` und in der Form `objekt:…|JJJJ-MM` bzw. `anlage:…|JJJJ-MM`; Neubau beider
  Tabellen, getrennt wie 0085/0086). Bewusst ohne Fremdschlüssel (drizzle-kit setzte bei ALTER kein ON DELETE, eine Antwort hinderte dann das
  Löschen eines Mietverhältnisses; die Bestimmung zeigt auf einen Abschluss, der wieder geöffnet werden kann). Keine Datenanweisung; ältere Umsätze und Backups kommen ohne Antwort an.
- **Mieterhöhung** (#191, Entwurf docs/superpowers/specs/2026-11-20-mieterhoehung-design.md): Schritt 0103 legt
  `base_rents.reason` (Art der Stufe, `NULL` heißt `agreement`), `index_month`/`index_tenths`/`index_base` (Indexwert
  in Zehnteln, alle drei oder keiner), `tenancies.rent_kind` und `rent_increase_excluded` (`NULL` nicht beantwortet),
  `properties.rent_cap_reduced` (`NULL` unbekannt) und die Tabelle `rent_increases` an (je Mietverhältnis, CASCADE;
  `basis` ist JSON wie ein Abschluss, `agreed_cents` genau bei `partial`). Die Bedingungen an den drei bestehenden
  Tabellen in 0104 (Neubau, getrennt wie 0092/0093). Keine Datenanweisung; db.json und ältere Backups kommen ohne
  Angaben an. Dass Indexwert und die Arten `index`/`staggered` zur Art der Miete passen, prüft das Repository
  (`rentScheduleProblem` in `guardTenancy`, `RentDataError`), denn es hängt an zwei Tabellen. `rent_increases` liest
  und schreibt [rentIncreases.ts](rentIncreases.ts), nur Zeilen; Regeln, Marken und Übernahme in die Staffel stehen in
  ../rentIncreaseSave.ts, die Routen in index.ts. Ein offenes Verlangen (Entwurf oder versandt ohne Antwort) sperrt den
  Wechsel der Wohnung in ein anderes Objekt (`guardUnit`). Beschreibung in [../CLAUDE.md](../CLAUDE.md) unter „Mieterhöhung“.
- **Sammelbetrag des Messdienstes** (#704): Schritt 0108 fügt `cost_items.includes_water` an (nur `1` oder `NULL`, ohne
  Bedingung: Wo die Angabe gilt, hängt an Kostenart und Schlüssel, und die Kostenarten sind Text; das Repository
  schreibt sie nur über `allowsIncludesWater`) und baut `co2_statements` neu, weil die Bedingung an `method` den Wert
  `serviceEnclosed` aufnimmt (Angaben nicht eingetragen, die Abrechnung des Messdienstes liegt bei). Zwei Tabellen in einem Schritt; die Regel „neue Spalte und Bedingung nie in einem Schritt“
  gilt je Tabelle. Keine Datenanweisung; db.json und ältere Backups kommen ohne Angabe an. Beschreibung in
  docs/heizung.md unter „CO₂ beim Messdienst“.
- **Schätzung des Betriebsstroms** (#891): Schritt 0139 legt `operating_power_estimates` (eindeutig je `plant_id` und
  `period`, CASCADE mit der Anlage, `general_item_id` und `deduction_id` SET NULL auf `cost_items`) und
  `operating_power_devices` (je Schätzung und `position`, CASCADE; Leistung über 0, Laufzeit bis 24 Stunden, Tage 1 bis
  366 oder leer) an, zwei neue Tabellen mit Bedingungen in einem Schritt. Keine Datenanweisung, keine Spalte an
  bestehenden Tabellen: Nichts am Bestand, an der Verschmelzung oder an den Rechnungen ändert sich; db.json und ältere
  Backups kommen ohne Schätzung an (die Karte öffnet dann wie bisher leer). Gelesen und geschrieben nur in
  db/operatingPower.ts; Beschreibung in docs/heizung.md unter „Betriebsstrom der Heizung“.
- **Löschverhalten**: Eine Wohnung kaskadiert auf Mietverhältnisse, Zähler, Ablesungen, Zahlungen,
  Anteile, Teilnehmer, Einzel- und Eigenbeträge, Pauschalen, `unit_no_connection`.
  `cost_item_contract` (#258) fällt mit der Kostenposition und mit dem Mietverhältnis weg.
  `cost_items.direct_unit_id` ist **`SET NULL`**: die Rechnung gehört weiter in ihre Abrechnung.
  Aufs Objekt verweisen Wurzeln mit `RESTRICT`. Eine Wohnung mit Rechnungen einer Etagenheizung
  löscht die Route nicht (409, `dependents.fuelDeliveries`); ebenso keine Wohnung mit Zimmern (409, `dependents.rooms`).
- **Quellen aufgeteilter Rechnungen** (#455): `cost_sources` (Objekt, Regel `days`); `cost_items.source_id` verweist darauf mit
  **`RESTRICT`**: Eine Quelle mit Teilen wird nicht gelöscht, die Teile gehen zuerst (der letzte Teil löscht die Quelle
  im Repository mit). In der erzeugten Datenbank stand dieser Fremdschlüssel bis zum Schritt
  …_verteilung_82b_bedingungen (#262), der `cost_items` neu baut, als NO ACTION (drizzle lässt ON DELETE bei ALTER ADD
  weg); seitdem steht er als `RESTRICT` da (db-verteilung.test.ts). Unter `defer_foreign_keys` (Rücksprung) prüft
  SQLite auch `RESTRICT` erst beim Festschreiben, nicht sofort (nachgemessen): Das Löschen einer Quelle mit Teil geht
  in der Transaktion durch, das COMMIT scheitert. Aufs Objekt verweist die Quelle mit `RESTRICT`. Bestehende Teile hat der Datenschritt 0077 (TypeScript,
  siehe Migrationen) einer Quelle zugeordnet: was 0.13.1 als eine Rechnung behandelte, was ein Wechsel von 0.13.1 aus
  einer machte, und, darüber hinaus, Teile einer Rechnung, an deren einem Teil der Beleg hängt; nie eine zweimal
  erfasste Rechnung mit gleichem Betrag als eine, und von zwei solchen Fassungen jede für sich nur, wenn jede
  vollständig ist (Regel und bekannte Grenze im Kopf des Schrittes, server/src/CLAUDE.md); Backups älterer Stände laufen beim Einspielen durch dieselbe Kette.
- **Bezugszähler und Rest** (#98, `cost_item_meter_rest` mit `_units`, `_behind`, `_subs`, [meterRest.ts](meterRest.ts)): eine Zeile
  je Position nach Verbrauch, `null` der Listen `unitIds` und `behindMeterIds` heißt `unit_ids_all`/`behind_all` ohne Zeilen.
  Zähler sind `RESTRICT`, das Repository sagt vorher mit einem Satz (409), welche Position einen Zähler braucht; ein Zähler
  mit Wohnung wird nur über die Wohnung gelöscht, auch dort die Sperre. `meters.scope` ist nur `common` oder `NULL`. Das Ziel
  einer Zielgruppe trägt seine Wohnungen als JSON (`target_unit_ids`); beim Löschen einer Wohnung nimmt
  `dropUnitFromMeterRest` sie heraus, eine leere Gruppe geht an den Vermieter (sonst scheiterte jedes spätere Speichern
  der Position an der Prüfung); die Löschfrage zählt diese Angaben mit (`meterRestUnitLinks`). Eine Wohnung, die im Rest
  oder in der Gruppe eines Zwischenzählers steht, wechselt das Objekt nicht (`guardUnit`, `meterRestUnitRefs`). Die zwei Schritte 0085 (Tabellen, Spalte) und 0086 (Bedingungen an
  `meters`, Neubau) sind getrennt, weil drizzle-kit eine neue Spalte samt Bedingung in einem Schritt falsch umbaut. Schritt 0087 nimmt den Rest-Schlüssel
  `standard` („tragen Sie (wie bisher)“ mit Zwischenzähler) in die Bedingung auf (Neubau von `cost_item_meter_rest`).
- **Zimmer einer Wohnung** (#573, [rooms.ts](rooms.ts)): `units.parent_unit_id` verweist auf die Wohnung, in der die Einheit als
  Zimmer liegt (`NULL` keine; `RESTRICT`, die Bedingung `units_parent_valid` verbietet nur den Verweis auf sich selbst); eine
  Einheit, auf die eine andere verweist, heißt Wohnung mit Zimmern, ein eigenes Feld dafür gibt es nicht. `cost_items.room_split`
  (`area`/`persons`, `NULL` heißt Fläche) wird nur beim Schlüssel `meter` gespeichert (`roomSplitOf`). **Alle übrigen Regeln kennt nur
  das Repository**, je ein Satz (400, bei einem fremden Objekt `CrossPropertyError`, Löschen 409): `guardRooms` beim Speichern
  einer Einheit (Wohnung desselben Objekts, eine Ebene, nicht sie selbst; die Wohnung hat kein Mietverhältnis, ist nicht
  selbstgenutzt, hat keine Nutzungswechsel, nur Zähler für Kaltwasser, Strom und Sonstiges und wird nirgends als Empfänger
  genannt), `guardRoomTenancy`, `guardRoomMeter`, `guardRoomRecipients` an der jeweiligen Route, `guardRoomsRemoval` beim Löschen
  (die Löschfrage zählt `dependents.rooms`). `roomViolations` prüft denselben Bestand als Ganzes und ist Teil von
  `crossPropertyViolations` (Wiederherstellen, Rücksprung). Die Berechnung liest nichts davon aus der Datenbank, sie bekommt
  `parentUnitId` über den Schnappschuss. Die Schritte trennen Spalte und Bedingung, weil drizzle-kit beides in einem Schritt
  falsch umbaut (wie 0085/0086).
- **Geschätzte Ablesung** (#98): `readings.estimated` (nur `1` oder `NULL`) und `estimate_reason` in Schritt 0090, die
  Bedingungen (mit `IS`, weil beide Spalten `NULL` sein dürfen) in 0091, getrennt wie 0085/0086. Beschreibung in
  [../CLAUDE.md](../CLAUDE.md) unter „Zähler“.
- **Fälligkeit der Miete** (#334): `tenancies.rent_due` (`startWorkday`, `dayOfMonth`, `inArrears`, `NULL` heißt
  gesetzlich), `rent_due_day` (ganzzahlig 1 bis 31, genau beim festen Tag) und `first_rent_at_start` (nur `1` oder `NULL`)
  in Schritt 0092, die Bedingungen mit `IS` und `typeof` in 0093 (Neubau von `tenancies`, getrennt wie 0085/0086). Keine
  Datenanweisung; Backups und db.json kommen gesetzlich an. Das Repository (`mergedRentDue`) nimmt bei einem Wechsel der
  Regel den Tag mit und lehnt Widersprüche mit einem Satz ab (`RENT_DUE_TEXTS` in errors.ts, dieselben an den Bedingungen).
- **Prüfbedingungen je Feld entschieden**: bewusst ohne Bedingung `cost_items.amount_cents`
  (Gutschrift), `labor_35a_cents` (calc.ts erklärt einen ungültigen Lohnanteil) und
  `payments.amount_cents` (Rücklastschrift). Aufzählungen bekommen Bedingungen, denn
  `text({ enum })` bindet nur den Übersetzer. Bedingungen an NULL-fähigen Spalten vergleichen mit
  `IS`, weil `NULL = …` kein Verstoß ist.
- **Indizes nur, wo der Schnappschuss filtert oder eine Wache je Zeile sucht**: `cost_items(property_id, period)`;
  eindeutig `closed_settlements(property_id, period)` (je Objekt und Zeitraum höchstens ein Abschluss), dazu die
  Verläufe und Heizperioden; `deposit_entries(tenancy_id)` und `(payment_id)`, weil `guardPayment` bei jeder Zahlung
  und der Fremdschlüssel beim Löschen dort sucht.
- **Der eingefrorene Berechnungsstand bleibt JSON**: ein Archivstück, das wortgleich bleiben soll,
  auch wenn spätere Versionen anders rechnen. Seit #415 trägt er auch das Anschreiben (`letters`).
- **Formatkennung im Stand** (#759, [../frozenStand.ts](../frozenStand.ts)): Beim Abschließen (auch Wiederabschließen,
  auch Weg d) setzt die Route `mietfuchsFormat` (ganze Zahl, heute 2) und `mietfuchsVersion` (`APP_VERSION`) in das JSON
  (`stampFrozen`); keine Spalte, keine Migration: Die Kennung wandert mit dem Stand in den Verlauf, ins Backup, in
  Vorversionen und den Rücksprung, und SQL liest sie mit `json_extract(settlement, '$.mietfuchsFormat')`. Ohne Kennung
  (alles bis 0.19.0, Stände aus einer db.json) ist der Stand Format 0 und liest sich wie Format 1. **Format 2** (#316,
  ab 0.22.0, erster Schritt `0127_einheit_art`) trägt bei Mietern mit Umsatzsteuer `charge` und `invoice`; die Leser nehmen
  ohne sie die alten Felder (`chargeOf`), Formate 0 und 1 lesen sich unverändert. Die Pfade von `invoice` füllt der Abschluss
  seit S1-7.1 für Mieter mit Umsatzsteuer (Beispielbestand ohne, daher `NOT_YET_WRITTEN` in frozen-pfade.test.ts). **Jeder Leser** geht
  durch `openFrozen`; ein höheres oder unlesbares Format wirft `NewerFrozenFormat` (503 mit Satz, wie eine Datei aus
  einer neueren Version), statt still 0 zu lesen. **Ein Format ab 2 kommt nur mit einem Migrationsschritt**
  (`FROZEN_FORMATS[].firstStep`, frozen-format.test.ts): So erkennt jede ältere Version die Datei schon an der unbekannten
  Marke (`unknownSteps`) und rührt sie nicht an; `openFrozen` ist nur das Netz dahinter. Der Schritt darf in keiner
  früher veröffentlichten Version stehen (`since`, `versionBringing`; Gegenbeispiel im Test). **Was weiterwirkt, ist
  Speicherformat** (`FrozenExtract`): womit spätere Jahre rechnen, was „In die Staffel übernehmen“ fortschreibt
  (Anpassung im Anschreiben, Sperre bei Fehlern, getrennte Heizung), was der Vergleich mit der heutigen Rechnung liest
  (Salden, Rechtswerte) und die obersten Felder des Exports. **Wie weit der Schutz reicht**: `FROZEN_EXTRACT_COVERED`
  verlangt zur Übersetzungszeit, dass jeder Pfad davon, auch optionale und verschachtelte, in `StoredSettlement` (dem
  Typ, den die Routen stempeln: `ComputedSettlement` mit `letters`) als Schlüssel mit passendem Typ steht; eine
  Umbenennung dort übersetzt nicht. Ob die Berechnung ein optionales Feld auch füllt, prüft frozen-pfade.test.ts an
  frisch über die API abgeschlossenen Ständen (`FROZEN_EXTRACT_PATHS`), was die Leser aus den Ständen veröffentlichter
  Versionen machen, frozen-leser.test.ts (Werte in fixtures/frozen-leser.json, je Teilauszug gefüllt oder mit Grund in
  `NOT_YET_FED`), und dass kein Zugriff auf einen gespeicherten Stand an `openFrozen` vorbeigeht, ein Quelltext-Wächter
  dort (zeilenweise, nur unter dem Namen `settlement`). Wer ein Feld davon umbenennt, erhöht `FROZEN_FORMAT` (mit
  Schritt) und liest den alten Namen weiter. **Nur additiv** kommt ein optionales Feld ohne neues Format dazu (Leser
  tolerieren sein Fehlen): so #1101 `areaBasisM2`, `areaBasisMissingUnits`, `statements[].rows[].category`, `landlord.rows[].category` und
  `landlord.rows[].shareCents` für die Auswertung „Betriebskosten je m²“; ein Stand davor zeigt die Beträge ohne €/m². **Nicht darin** (reine Anzeige): Texte, Rechenweg, Hinweistexte, die übrigen
  Felder von Zeilen und Heizblock, das Anschreiben außer der Anpassung; sie druckt der Nachdruck, wie sie stehen
  (Abrechnung.nachdruck.test.tsx an den Fixtures). Der Export ist an seiner Form gebunden (export-zusage.test.ts), aber
  an einem frisch gerechneten Stand; aus einem Abschluss nimmt `frozenExportable` die obersten Felder, die in
  `FrozenExtract` stehen. **Schreiben nur gestempelt**: `closeSettlement` und `closeHeatingSettlement` nehmen nur
  `StorableSettlement`, den nur `stampFrozen` erzeugt; Tests mit einem Stand von vor der Kennung nehmen
  `formatZeroStand` (server/testing/frozenStands.ts). **Grenze**: Ein einziger unlesbarer Stand lässt jedes `readStock`
  scheitern (503 über alle Objekte), davor steht `unknownSteps`. Backup herunterladen und ein Backup einspielen gehen
  weiter (api-abschluss.test.ts), und die Meldung nennt den Rückweg.
- **Übernommene Stufe** (#762, Schritt 0112, `tenancy_letter_taken_steps`, [letters.ts](letters.ts)): je Mietverhältnis
  und `doc`, was „In die Staffel übernehmen“ übernommen hat (`from_month`, `cents`, `heating_cents` höchstens `cents`),
  CASCADE mit dem Mietverhältnis; eine neue Tabelle mit Bedingungen in einem Schritt (keine Spalte an einer bestehenden).
  Getrennt von `tenancy_letter_adjustments`, damit das Festhalten die Wahl des Nutzers nicht einfriert. Entfällt mit den
  übrigen Zeilen eines Schlüssels (`dropLetterDocs`, `dropOpenTenancyLetters`). Keine Datenanweisung.
- **Gezahlte Vorauszahlung beim Abschluss** (#790, Schritt 0114, `prepayment_paid_choices`): je Mietverhältnis und
  Zeitraum der Betrag, den „Gezahlte ansetzen“ als Jahreskorrektur eingetragen hat, CASCADE mit dem Mietverhältnis; eine
  neue Tabelle mit Bedingungen in einem Schritt. Besteht nur, solange der Zeitraum abgeschlossen ist: Wiederöffnen nimmt
  die Korrektur bei gleichem Betrag und den Vermerk weg (server/src/CLAUDE.md, Mietkonto), außer für einen Mieter mit
  Rechnung des Zeitraums im Archiv (`issued_invoices`, Integrationsdurchsicht Geld S1-10, M2). Wandert mit Backup und
  Vorversion; der eingefrorene Eingang und der Validator kennen sie nicht (die db.json kennt keine Wahl). Keine
  Datenanweisung; eine vor dem Schritt mit „Gezahlte ansetzen“ eingetragene Korrektur bleibt beim Wiederöffnen stehen.
- **Hauswarttätigkeiten des Mieters** (#830, Schritt 0116): `tenancy_caretaker_tasks` (Schlüssel Mietverhältnis, Art
  und ab-Monat, `until` wahlweise und nie vor `from`, Bedingung auf die drei Arten von `CARETAKER_TASKS`; dass sich zwei
  Einträge derselben Art nicht überschneiden, prüft die Route), `tenancy_caretaker_fees` (Staffel wie
  `tenancy_direct_charges`), beide CASCADE mit dem Mietverhältnis, und `cost_item_caretaker` (eine Zeile je als „vom
  Mieter als Hauswart erledigt“ markierter Kostenposition, CASCADE mit ihr; eine eigene Tabelle statt einer Spalte, weil
  `cost_items` Bedingungen trägt), drei neue Tabellen in einem Schritt. Gelesen in read.ts nur mit Einträgen (sonst
  fehlt das Feld, die Golden-Stände bleiben), geschrieben in `writeTenancyChildren` bzw. beim Speichern der Position
  (ganz ersetzt). Wandern mit Backup und Vorversion; der eingefrorene Eingang, der Validator und der Umstieg kennen sie
  nicht (die db.json kennt keine Hauswarttätigkeit). Keine Datenanweisung.
- **Ausstattung** (#801, Schritt 0118): `equipment` (Objekt RESTRICT wie jede Wurzel, ein Objekt mit Ausstattung lässt
  sich nicht löschen; Wohnung wahlweise, CASCADE mit ihr; `replacesId` auf das ersetzte Gerät, Antworten der Fragen je
  Art als JSON). Die Ortsregel je Art und das Teildatum prüft die Route mit
  shared/equipment.ts. Wandert mit Backup und Vorversion, steht in Journal und Rücksprung; der eingefrorene Eingang, der
  Validator und der Umstieg kennen sie nicht (die db.json kennt keine Ausstattung).
- **Prüfungen und Termine** (#801, Schritt 0119): `equipment_duty_settings` (Schlüssel Gerät und Pflicht, CASCADE mit dem
  Gerät; nur Abweichungen, die Pflichten selbst rechnet `dutiesOf`) und `custom_reminders` (Objekt RESTRICT, leer heißt
  „für alle Objekte“; Wohnung CASCADE, Gerät SET NULL). Wandern mit Backup und Vorversion, stehen in Journal und
  Rücksprung; der eingefrorene Eingang, der Validator und der Umstieg kennen sie nicht.
- **Arbeiten** (#801, Schritt 0120, [works.ts](works.ts)): `works` (Objekt RESTRICT, Wohnung CASCADE, `guardUnit`
  sperrt nur das Verschieben einer Wohnung mit Arbeiten; Gerät SET NULL; `duty_key` nur bei Prüfung und Wartung, CHECK) und
  `work_cost_items` (Arbeit und Kostenposition, je CASCADE; **kein Betrag an der Arbeit**, Geld nur über die Position).
  Dazu `documents.equipment_id` und `documents.work_id` **ohne Fremdschlüssel**: drizzle-kit setzt bei `ALTER TABLE …
  ADD` kein `ON DELETE`, und ein Neubau von `documents` lohnte für zwei Verweise nicht. Die Verweise leert das Repository
  selbst (`detachDocuments` beim Löschen von Gerät und Arbeit, `detachDocumentsOfUnit` beim Löschen der Wohnung), und
  `documentViolations` prüft sie beim Wiederherstellen. Journal (Bereich `equipment`), Rücksprung, Backup und Vorversion
  kennen beide Tabellen; der eingefrorene Eingang, der Validator und der Umstieg nicht.
- **Schlüssel nach Geräten** (#801, Schritt 0121): `cost_item_device` (eine Zeile je Position mit `key = 'devices'`,
  Art als Text ohne CHECK, geprüft im Repository mit shared/deviceKey.ts; CASCADE mit der Position) und
  `cost_item_key_agreed` (Position und Mietverhältnis, je CASCADE). Eigene Tabellen statt einer Spalte wie
  `cost_item_caretaker`; der Schritt baut `cost_items` trotzdem neu, weil die Bedingung `cost_items_key_known` den neuen
  Schlüssel aufnimmt. Gelesen in read.ts nur bei diesem Schlüssel (sonst fehlen die Felder, die Golden-Stände bleiben),
  geschrieben beim Speichern der Position (ganz ersetzt). Journal (Bereich `costs`), Rücksprung, Backup und Vorversion
  kennen beide Tabellen; der eingefrorene Eingang, der Validator und der Umstieg nicht (die db.json kennt den Schlüssel
  nicht, `LegacyCostKey`). Keine Datenanweisung.
- **Schäden** (#801, Schritt 0122): Tabelle `damages` (Objekt RESTRICT, Wohnung CASCADE, Gerät und Mietverhältnis SET
  NULL; Ursache, Versicherung und Stand per CHECK, `done_on` nur bei Stand `done`), dazu `works.damage_id` und
  `documents.damage_id` per `ALTER TABLE ADD` **ohne Fremdschlüssel** (wie `equipment_id`/`work_id` der Dokumente) und
  am Objekt `building_acquisition_cost_cents` und `acquisition_warn_percent` (beide leer: keine Summe zur 15-%-Grenze).
  Die Verweise leert `detachDamages` (db/damages.ts) beim Löschen des Schadens und der Wohnung, in jedem Pfad;
  `crossPropertyViolations` prüft beim Wiederherstellen, dass Wohnung, Gerät, Mietverhältnis und die Verweise von Arbeit
  und Dokument im selben Objekt liegen. Journal (Bereich `equipment`), Rücksprung, Backup und Vorversion kennen die
  Tabelle; der eingefrorene Eingang, der Validator und der Umstieg nicht. Keine Datenanweisung.
- **Meldungen** (#893, Schritte 0152 und 0153): 0152
  `ALTER TABLE damages ADD kind` (NULL = Schaden, `'request'` = Meldung), 0153 Neubau von `damages` mit den Bedingungen
  `damages_kind_known` und dem Stand `declined` („abgelehnt oder zurückgezogen“, ohne Tag) in `damages_status_known`;
  Spalte und Bedingung nie im selben Schritt. Keine Datenanweisung: alle bisherigen Zeilen bleiben Schäden. `toDamage`
  liest jeden anderen Wert als NULL. Journal, Rücksprung, Backup und Vorversion nehmen die Spalte mit; der eingefrorene
  Eingang, der Validator und der Umstieg kennen sie nicht. `undoLastStep` in api-umzug.test.ts hat für 0153 nichts
  zurückzunehmen.
- **Zahlung auf eine Forderung** (#1035, Schritte 0155 bis 0157, nach 0154 aus #1028, das nur `assessments` berührt):
  0155 `ALTER TABLE payments ADD
  designated_claim`; 0156 Neubau von `payments` mit `tenantClaim` in `payments_kind_known`, `payments_designated_claim_valid`
  (genau bei `tenantClaim`, Form `kleinreparatur:…` oder `forderung:…`) und `payments_claim_fields_valid`, danach angehängt eine
  **Datenanweisung**: Jede bezahlte Kleinreparatur (`paid_on` und `paid_cents` gesetzt) wird eine Zahlung `kleinreparatur-<Position>`
  am Tag und über den Betrag wie gespeichert, Notiz „Erstattung Kleinreparatur“; 0157 Neubau von `cost_item_small_repair`
  ohne `paid_on`/`paid_cents`. Spalte, Bedingung und Wegfall je in eigenem Schritt, die Daten vor dem Wegfall gelesen
  (db-forderung.test.ts prüft die Kette mit Bestand). Die Fremdschlüssel auf `payments` (Verknüpfung im Kontoauszug,
  Kaution, Aufrechnung) bleiben. Journal (Beschriftung „Für Forderung“), Rücksprung, Backup und Vorversion nehmen die
  Spalte mit; der eingefrorene Eingang, der Validator und der Umstieg kennen die Art nicht (die db.json kennt sie nicht).
  `undoLastStep` in api-umzug.test.ts hat für 0157 nichts zurückzunehmen.
- **Gespeicherte Forderung** (#900, Schritte 0158 und 0159): 0158 legt `tenant_claims` an (Mietverhältnis CASCADE, Schaden
  SET NULL, Bedingungen `tenant_claims_kind_known`, `_amount_positive`, `_reason_complete`, `_taxable_known`,
  `_date_valid`, Indizes je Mietverhältnis und Schaden); 0159 baut `deposit_entries` neu und lockert
  `deposit_entries_payment_valid` auf „Zahlung nur bei `applied`“, damit eine Verrechnung mit Schaden oder Sonstigem eine
  gebundene Zahlung der Art `tenantClaim` tragen kann. Keine Datenanweisung. Eigener Leser in `STOCK_READERS`; Journal
  („Forderung“), Rücksprung (revertFlows), Backup und Vorversion nehmen die Tabelle mit; der eingefrorene Eingang, der
  Validator und der Umstieg kennen sie nicht. `undoLastStep` hat für 0159 nichts zurückzunehmen.
- **Sammelerledigung** (#801, Praxisrunde A, Schritt 0123): `work_equipment` (Arbeit und Gerät, je CASCADE): die Geräte,
  für die eine Prüfung oder Wartung am Haus ihre `duty_key` erledigt (`WorkEntry.dutyEquipmentIds`). Ein einzelnes Gerät
  steht weiter in `works.equipment_id` ohne Zeile hier; ein gelöschtes Gerät fällt aus der Arbeit, die Arbeit bleibt.
  `workDoneOf` zählt beide Wege, `workViolations` prüft das Objekt der Geräte, `followEquipment` setzt die Wohnung der
  Arbeit neu (gemeinsame Wohnung der Geräte, sonst das Haus). Journal (Bereich `equipment`), Rücksprung, Backup und
  Vorversion kennen die Tabelle; der eingefrorene Eingang, der Validator und der Umstieg nicht. Keine Datenanweisung.
- **Texte des Schreibens zur Mieterhöhung** (#793, Schritt 0126, [rentLetterTexts.ts](rentLetterTexts.ts)): zwei
  Tabellen wie die Texte des Anschreibens, `rent_letter_texts` (Art und Baustein als Schlüssel) und
  `property_rent_letter_texts` (Objekt CASCADE, Art und Baustein), CHECK auf die Arten `comparison`/`index` und die fünf
  Bausteine. Im Journal Bereich `units` wie `rent_increases`; Backup und Vorversionen tragen
  sie als Teil der Datei, Umstieg und Validator kennen sie nicht (die alte `db.json` hatte keine).
- **Unterlagen** (#802, Schritte 0124 und 0125, [folders.ts](folders.ts), [serials.ts](serials.ts)): 0124 legt
  `document_folders` an (eigene Ordner; Objekt RESTRICT und leer für einen Ordner ganz oben, `parent_folder_id` CASCADE,
  Wohnung, Mietverhältnis, Gerät, Schaden und Arbeit **ohne Fremdschlüssel**, CHECK: Name 1 bis 120 Zeichen, nicht der
  eigene Elternordner, höchstens ein Platz, kein Platz ohne Objekt) und `serial_counter` (eine Zeile, die nächste
  Belegnummer), dazu `folder_id` und `serial` an `documents` und `uploads`, `permanent`, `valid_until`, `generated_ref`
  an `documents`, `archived_on`, `archive_reason`, `sale_contract_on` am Objekt (ohne CHECK, geprüft im Repository) und
  eindeutige Indizes auf `serial`. Datenanweisung `numberDocuments` (dataSteps/0124_unterlagen.ts, eingefroren):
  Nummern nach Zeitpunkt des Anlegens für alle Dokumente und die verknüpften Belege, `permanent` für die fünf Arten, die
  es vor 0125 gab. 0125 baut `documents` neu für die neuen Arten (Kaufvertrag, Grundbuch, Teilungserklärung, Darlehen,
  Energieausweis, Bescheid, Abrechnung) und die Bedingungen der neuen Spalten (`documents_note_valid` erlaubt eine Datei
  ohne Text bei jeder Art außer Notiz und eine Zeile ohne Datei nur als Notiz oder mit `generated_ref`). **Der Zähler steht
  nicht im Journal** (`NOT_JOURNALED`, auch nicht in `dumpStock`): Ein Rücksprung setzt ihn nie zurück, eine vergebene
  Nummer kommt nicht wieder. **Beim Einspielen** (Backup, Sicherung) liest `serialNow` in index.ts vorher die nächste
  freie Nummer der Installation, danach hebt `raiseSerialCounter` den Zähler darauf. **Ein Archiv von vor 0.22** (der
  Schritt 0124 läuft erst bei seiner Prüfung, `archiveDatabaseProblem` mit `serialFloor`) bekommt vom Datenschritt
  Nummern ab 1; sie rücken danach um die bisher vergebenen nach oben (`shiftSerials`), sonst kämen Nummern der
  Installation wieder (Integrationsdurchsicht 0.22). Das gilt für Backup, Sicherung, Vorversion und Umzug
  (auch mit eigenem Bestand: `replace`, `readopt`). Eine frisch migrierte Datenbank und ein Einspielen in eine
  Installation ohne Nummern beginnen weiter bei 1. Neue Nummern vergibt `nextSerial` (Höchstes aus Zähler, Dokumenten und Belegen),
  verknüpfte Belege nummeriert `numberLinkedUploads` nach jedem Schreibvorgang (open.ts), ebenso hält
  `reconcileFolders` Ordner und Plätze zusammen. `serialViolations` und `folderViolations` laufen in
  `crossPropertyViolations`. Journal (Bereich `documents`), Rücksprung, Backup und Vorversion kennen die Tabelle; der
  eingefrorene Eingang, der Validator und der Umstieg nicht.
- **Art der Einheit** (#316, #697, Schritte 0127 und 0128): 0127 legt `unit_kind_changes` an (Einheit CASCADE, Schlüssel
  (Einheit, ab), CHECK auf Art und Datum) und `kind` an `units` (ohne Voreinstellung, `null` = nicht gewählt); 0128 baut
  `units` neu für die Bedingung `units_kind_known`, getrennt, weil eine neue CHECK den Neubau erzwingt. Keine
  Datenanweisung: Ein alter Bestand liest sich ohne Art. Journal (Bereich `units`), Rücksprung, Backup und Vorversion
  kennen die Tabelle; der eingefrorene Eingang, der Validator und der Umstieg nicht.
- **Umsatzsteuer** (#316, Schritte 0129 und 0130, [vatData.ts](vatData.ts), [issuedInvoices.ts](issuedInvoices.ts)): 0129
  legt `vat_status` (Status des Vermieters ab Tag, Einstellungen; `from` ist der Schlüssel, zwei Stufen am selben Tag
  gibt es nicht, E23), `property_vat_status` (Objekt mit eigenem Status, CASCADE), `tenancy_vat` (Steuerstaffel je
  Mietverhältnis ab Monat, `amounts_basis` mit Voreinstellung `gross`: Bis zum bestätigten Umstieg sind die Beträge brutto
  erfasst, E21), `tenancy_vat_confirmations` (Frage 3 je Jahr), `tenancy_prepayment_invoiced` (Frage 10 je Umfang `all`
  bzw. `heating` ab Monat, E27; alle drei CASCADE mit dem Mietverhältnis) und `issued_invoices` an, dazu Steuernummer und
  USt-IdNr. an `settings` und `properties`, `properties.own_vat_entity`, `properties.code` und `tenancies.code`
  (Kurzzeichen der Rechnungsnummer, eindeutig, entstehen erst mit der ersten Rechnung) und an `cost_items`
  `input_vat_cents`, `input_vat_by_rate` (JSON) und `invoice_date`. 0130 baut `cost_items`, `properties` und `tenancies`
  neu für die Bedingungen (Steuer zwischen 0 und dem Betrag, bei einer Gutschrift spiegelbildlich; je Satz nur mit Summe;
  Kurzzeichen aus vier Zeichen `[A-Z2-9]`), getrennt wie 0127/0128. Keine Datenanweisung: Ein Bestand ohne Umsatzsteuer
  liest sich wie vorher (read.ts setzt jedes Feld nur mit Wert). Die Angaben prüft vatData.ts beim Speichern (400 mit
  Satz; „nur ein Teil der Räume“ noch nicht, E4); dass die Teile je Satz die Summe ergeben, prüft `requireInputVat`.
  0131 fügt `assessment_lines` `input_vat_cents` und `input_vat_by_rate` (JSON) an, die enthaltene Steuer einer Zeile aus
  der E-Rechnung; ohne CHECK wie `labor_35a_cents` (die Spanne prüft eInvoice/toRaw.ts, an der Position sichert sie
  `cost_items_input_vat_valid`), deshalb kein zweiter Schritt für Bedingungen.
  0132 fügt `cost_item_amounts.vat_cents` an (Steuer je Einzelbetrag laut Messdienst, `tenancyAmountsVat`, S1-6d;
  `NULL` heißt nicht angegeben), 0133 baut die Tabelle neu für die Bedingung (0 bis zum Einzelbetrag), getrennt wie
  0127/0128. Dass die Steuer nur zu einem Einzelbetrag und nur beim Schlüssel `amounts` steht, prüft das Repository
  (`guardAmountsVat`). Keine Datenanweisung.
  0134 fügt `heating_periods.opening_vat_cents` an (im Anfangsbestand enthaltene Steuer, S1-6d; `NULL` heißt nicht
  angegeben), 0135 baut die Tabelle neu für die Bedingung (0 bis zum Wert des Anfangsbestands). Die Steuer einer
  Lieferung hat keine eigene Spalte: Sie ist die Summe `inputVatCents` ihrer Positionen (snapshot.ts `stockChainsOf`). 0136 baut `tenancy_vat` neu für den Grund `misentered` (N2: falsch eingetragene Monate einer Rechnung, mit Tag der Zustimmung wie `withdrawn`); der Validator prüft den Grund nicht, Backup und Wiederherstellen nehmen ihn mit der Tabelle.
  **Das Archiv der ausgestellten Rechnungen** (`issued_invoices`, E8/E9) ist nur anfügbar: issuedInvoices.ts kennt kein
  UPDATE und kein DELETE, eine Berichtigung ist eine neue Zeile der Art `K` mit `corrects` (Bedingung). Ohne
  Fremdschlüssel (eine Rechnung bleibt, auch wenn Mietverhältnis oder Objekt gelöscht werden; eine verschobene Wohnung
  lässt ihre Zeilen, wie sie ausgestellt wurden, `crossPropertyViolations` übergeht die Tabelle). Jede Zeile trägt
  `retentionLock(Ausstellung)`; die Tabelle steht in `LOCKED_TABLES` (server/src/retention.ts): Rücksprung, Backup,
  Vorversion und Umzug holen eine gesperrte Zeile ganz zurück, wie sie war. Die Sperrliste `gesperrt-vor-restore.json`
  steht seitdem je Tabelle (`{ documents, issued_invoices }`), eine reine Liste (das Format vor dem Zusammenführen mit der
  Umsatzsteuer) wird als Dokumente gelesen.
  Journal (Status `settings`, Mietverhältnis `units`, Archiv `settlements`), Rücksprung, Backup und Vorversion kennen alle
  Tabellen; der eingefrorene Eingang und der Umstieg nicht. **Eine db.json kennt keine Umsatzsteuer**: Der Umstieg
  übernimmt keine Angabe dazu (Steuerstaffel, Bestätigungen, Frage 10, Status, enthaltene Steuer, Rechnungsdatum), auch
  wenn sie von Hand darin steht; sie fällt beim Umstieg weg, und der Bestand rechnet ohne Steuer wie vorher. Der
  Validator nimmt solche Angaben deshalb hin und prüft nur zwei Dinge, die einen von Hand bearbeiteten Stand als
  unlesbar zeigen: eine unbekannte Behandlung in der Staffel und Steuer je Satz ohne passende Summe (beides abgelehnt,
  vat-model.test.ts). Alles Übrige ignoriert er (Durchsicht S1-4).
- **Notiz an der Kostenposition** (Discussion #703, Schritt 0137): Spalte `cost_items.note`, NULL heißt keine. Ohne
  Bedingung, die Länge (`COST_NOTE_MAX`, 2.000) prüft `readCostNote` im Repository, nur bei neuer oder geänderter Notiz
  (eine zusammengefasste darf darüber liegen); eine Bedingung hätte die Tabelle neu gebaut. Keine Datenanweisung. Teile einer Rechnung tragen sie (`same`), beim Zusammenfassen zählt sie nicht, und
  `rewriteCostItemFamily` gibt die Notiz eines wegfallenden Teils dem bleibenden (jede verschiedene einmal, erkannt am ganzen Text, nicht an Absätzen). Journal,
  Rücksprung, Backup und Vorversion nehmen die Spalte mit; der eingefrorene Eingang, der Validator und der Umstieg kennen
  sie nicht (die db.json kennt keine Notiz an der Position).
- **Mieternummer** (#902, Schritt 0138): Spalte `tenancies.tenant_number`, NULL heißt keine. Ohne Bedingung und ohne
  Eindeutigkeit (dieselbe Nummer an zwei Mietverhältnissen ist erlaubt, das Formular sagt es nur an); getrimmt und auf
  eine Zeile von höchstens 200 Zeichen gebracht von `nullableLine` in `mergeTenancy`. Keine Datenanweisung. Journal,
  Rücksprung, Backup und Vorversion nehmen die Spalte mit; der eingefrorene Eingang, der Validator und der Umstieg kennen
  sie nicht (die db.json kennt keine Mieternummer). Der Mieterwechsel übernimmt sie nicht (`changeTenant` baut den
  Nachmieter allein aus seinem Rumpf).
- **Positionen gleicher Kostenart zusammenfassen** (#946, Schritt 0140): Spalte `properties.combine_same_category`, NULL
  heißt nein; gespeichert wird nur ja (`propertyRow`), gelesen nur ja (`read.ts`), ohne Bedingung und ohne
  Datenanweisung. Journal, Rücksprung, Backup und Vorversion nehmen die Spalte mit; der eingefrorene Eingang, der
  Validator und der Umstieg kennen sie nicht.
- **Zahlungsweg** (#945, Schritt 0141): Spalte `tenancies.payment_method`, NULL heißt Überweisung; das Repository schreibt
  nur `'lastschrift'` oder NULL (`mergeTenancy`, Unbekanntes und `'ueberweisung'` werden NULL), read.ts liest nur
  `'lastschrift'`. Ohne Bedingung (spart den Neubau von `tenancies`). Derselbe Schritt nimmt den Baustein `backPaymentDebit` in
  die Bedingung `…_block_known` der drei Tabellen der Texte des Anschreibens auf (Neubau wie 0107). Keine Datenanweisung.
  Journal, Rücksprung, Backup und Vorversion nehmen die Spalte mit; der eingefrorene Eingang, der Validator und der Umstieg
  kennen sie nicht. Der Mieterwechsel übernimmt sie nicht (ein neues Mandat erteilt der Nachmieter selbst).
- **Anschrift des Eingangs** (#964, Schritt 0143): Spalte `units.address`, NULL heißt die Anschrift des Objekts;
  das Repository schreibt sie getrimmt als eine Zeile (`nullableLine`, leer wird NULL), read.ts lässt NULL weg. Keine
  Bedingung, keine Datenanweisung. Journal (Beschriftung „Anschrift (Eingang)“), Rücksprung, Backup und Vorversion nehmen
  die Spalte mit; der eingefrorene Eingang, der Validator und der Umstieg kennen sie nicht (`NOT_IN_DB_JSON`).
- **Aufrechnung im Anschreiben** (#1013, Schritt 0145, [letterOffsets.ts](letterOffsets.ts)): `tenancy_letter_offsets`
  (Mietverhältnis und Dokument, eine Zeile heißt gewählt, mit `benefits_confirmed_on`, dem Tag der Bestätigung zu
  Bürgergeld und Sozialhilfe; CASCADE mit dem Mietverhältnis) und `letter_offset_payments`
  (je gebundener Zahlung Mietverhältnis und Dokument, CASCADE mit Zahlung und Mietverhältnis), dazu
  `payments.designated_component` (NULL oder `baseRent`) und der Baustein `creditOffset` in den drei CHECK-Listen der
  Anschreiben. Keine Datenanweisung: ohne Zeile keine Aufrechnung, alles wie vorher. Journal (Beschriftungen in
  client/src/journalView.ts), Rücksprung (Schritt „Anschreiben an einen Mieter“ wählt sie manchmal, „Abrechnung 2021 mit
  Aufrechnung abschließen“ bucht sicher; der Lauf mit Abschluss prüft beide Tabellen und die Spalte), Backup und
  Vorversion nehmen die Tabellen mit; der eingefrorene Eingang, der Validator und der Umstieg kennen sie nicht.
- **Ratenvereinbarung** (#988, Schritt 0148, [installments.ts](installments.ts)): drei neue Tabellen mit Bedingungen in
  einem Schritt, `installment_plans` (Mietverhältnis CASCADE, `subject` `settlement`/`arrears`, `designation` genau bei
  `settlement`, Betrag über 0, Tag als Datum, `acceleration` 0/1, `created_on` als Datum: der Tag des Anlegens, nur
  vom Server gesetzt, ab ihm zählen Zahlungen als Rate; `agreed_on` ist nur der gedruckte Tag), `installment_plan_rates` (je Vereinbarung und
  `position`, CASCADE) und `installment_plan_months` (je Vereinbarung und Monat, CASCADE). Keine Spalte an bestehenden
  Tabellen, keine Datenanweisung: ohne Zeile rechnet alles wie vorher. Journal (Bereich `payments`, Titel mit Mieter,
  Betrag und Tag), Rücksprung (fester Schritt im Generator), Backup und Vorversion nehmen die Tabellen mit; der
  eingefrorene Eingang, der Validator und der Umstieg kennen sie nicht.
- **Zeitraum eines Belegs im Posteingang** (#1029, Schritt 0149): Spalte `uploads.period` (`PeriodKey`), NULL heißt
  „nach Jahr und Rechnungsdatum“. Ohne Bedingung: Ob es den Zeitraum für das Objekt gibt und ob er im Jahr des Belegs
  beginnt, prüfen die Routen (`placementPeriod` in index.ts; beim Hochladen fällt ein ungültiger still weg, `PUT
  /api/uploads/:file` antwortet 400, und 409, wenn eine Auswertung am Beleg danach nicht in den gewählten
  Zeitraum buchte, `periodAfterPlacing` in shared/assessment.ts, auch beim Wechsel des Objekts; sonst zieht sie in genau
  den gewählten). Beim
  Kalenderobjekt wird keiner gespeichert. `placeUpload` leert ihn, wenn Objekt oder Jahr ohne neuen Zeitraum wechseln, die
  Route ebenso bei geändertem Rechnungsdatum, `removeProperty` mit dem Objekt. Keine Datenanweisung: ältere Belege ordnen sich nach Jahr und
  Rechnungsdatum. Journal, Rücksprung, Backup und Vorversion nehmen die Spalte mit; der eingefrorene Eingang, der
  Validator und der Umstieg kennen sie nicht (`describeFile` setzt `null`).
- **Leistungszeitraum an der Auswertung** (#983, Schritt 0144): `assessments.service_from` und `service_to`, beide oder
  keiner, ohne Bedingung (geprüft in `serviceOfExtraction` in index.ts und beim Lesen in `periodOfService`). Keine
  Datenanweisung: ältere Auswertungen buchen wie vorher nach dem Jahr. Beim erneuten Auswerten zieht er mit dem Jahr, nur
  solange keine Zeile gebucht ist. Journal, Rücksprung, Backup und Vorversion nehmen die Spalten mit; der eingefrorene
  Eingang, der Validator und der Umstieg kennen sie nicht.
- **Leistungsbeginn ohne Ende an der Auswertung** (#1028, Schritt 0154): `assessments.service_start`, nur gesetzt, wenn
  die Auswertung einen gültigen Beginn und kein Ende gelesen hat, nie zusammen mit `service_from`/`service_to`; ohne
  Bedingung, geprüft in `serviceOfExtraction` (assessment.ts) und beim Lesen in `dayOfAssessment`. Keine Datenanweisung:
  ältere Auswertungen buchen wie vorher nach dem Rechnungsdatum. Beim erneuten Auswerten zieht er mit, nur solange keine
  Zeile gebucht ist. Journal, Rücksprung, Backup und Vorversion nehmen die Spalte mit; der eingefrorene Eingang, der
  Validator und der Umstieg kennen sie nicht.
- **Kleinreparaturklausel** (#982, Schritt 0146): `tenancy_small_repair` (je Mietverhältnis höchstens eine Zeile,
  CASCADE mit ihm: Grenze je Reparatur, wahlweise Jahresgrenze in Cent und Anteil der Jahresmiete in Zehntelprozent mit
  Bezug `cold`/`gross`, mindestens eine der beiden Jahresgrenzen ist keine Pflicht, denn ein Vertrag ohne ist unwirksam und
  soll trotzdem stehen) und `cost_item_small_repair` (Zuordnung der Position zum Mietverhältnis mit `repaired_on` und
  wahlweise `paid_on` mit `paid_cents`, nur zusammen, CHECK `cost_item_small_repair_paid_valid`, CASCADE mit beiden). Die Grenzen der Eingabe stehen als CHECK und gleich in shared/smallRepair.ts
  (api-kleinreparatur.test.ts vergleicht). Keine Datenanweisung. Beide Tabellen schreibt das Repository neu
  (`writeTenancyChildren`, `writeCostItemShares`); Journal (`units` bzw. `costs`), Rücksprung, Backup und Vorversion nehmen
  sie mit; der eingefrorene Eingang, der Validator und der Umstieg kennen sie nicht.
- **Vorwegabzug für Gewerbe** (#1015, Schritt 0147): neue Tabelle `cost_item_commercial_share` (eine Zeile je Position,
  CASCADE mit ihr), `mode` `amount` oder `percent` mit `amount_cents` bzw. `basis_points`; Bedingungen `…_mode_known` und
  `…_complete` (genau das Feld der Art, Betrag nicht 0, Prozent 1 bis 10.000 Basispunkte). Keine Zeile heißt kein Vorwegabzug.
  Was erlaubt ist (Schlüssel, Kostenart, Vorzeichen, Betrag), prüft das Repository mit `commercialShareProblem`
  (shared/commercialShare.ts), nicht die Datenbank; read.ts liest eine Zeile nur mit dem Feld ihrer Art. Keine
  Datenanweisung. Journal (Gruppe der Kosten), Rücksprung, Backup und Vorversion nehmen die Tabelle mit; der eingefrorene
  Eingang, der Validator und der Umstieg kennen sie nicht (die db.json kannte keinen Vorwegabzug). Teile einer Rechnung
  tragen dieselbe Zeile (`whole` in SPLIT_FIELDS).
- **Vorgaben der Anpassung der Vorauszahlung** (#947, Schritt 0142, [letters.ts](letters.ts)): zwei neue Tabellen,
  `letter_adjust_rules` (eine Zeile, `id = 1`) und `property_letter_adjust_rules` (je Objekt, CASCADE mit ihm), je mit
  `raise`, `lower`, `raise_min_cents`, `lower_min_cents`, `step_cents`; NULL je Spalte heißt „Ebene darüber“, ohne jede
  Angabe löscht `save…AdjustRules` die Zeile. Bedingungen in der Tabelle selbst (Neubau entfällt, die Tabellen sind neu):
  0/1, Schwellen ganzzahlig 0 bis 100000, Schritt aus 100/500/1000/2000/5000, dieselben Grenzen wie `parseAdjustRules`
  (shared/adjustRules.ts). Keine Datenanweisung, keine Spalte an bestehenden Tabellen. **Journal**: `TABLE_KINDS`
  `settlements` wie die Texte, Beschriftungen in client/src/journalView.ts, Verlaufssatz nur der Vorgaben in
  journalRoutes.ts. **Rücksprung**: über die Trigger wie jede Tabelle; revertFlows.ts schickt Vorgaben in beiden Läufen der
  Texte mit (ohne zusätzliche Ziehung, sonst verschöbe sich der feste Lauf). **Backup** und **Vorversion** nehmen beide
  Tabellen mit (ganze Datenbank). Der **eingefrorene Eingang**, der **Validator** und der **Umstieg** kennen sie nicht:
  Die db.json kennt kein Anschreiben, ältere Backups kommen ohne Vorgaben an, und dann gilt das Verhalten vor #947. Das
  abgeschlossene Anschreiben friert wie bisher mit dem Stand ein; die Vorgaben selbst frieren nicht ein, ihr Ergebnis steht
  im Brief (`adjustment.withheld`, additiv im Stand).
- **Termine der Vorlage** (#1038, Schritt 0150, [letters.ts](letters.ts)): zwei neue Tabellen wie bei #947,
  `letter_dates` (eine Zeile, `id = 1`) und `property_letter_dates` (je Objekt, CASCADE), je mit `credit_days`,
  `debit_days`, `adjust_from_months`; NULL je Spalte heißt „Ebene darüber“, ohne jede Angabe löscht `save…LetterDates` die
  Zeile. Bedingungen in der Tabelle (ganzzahlig, 1 bis 365, Einzug ab 14, Monate 1 bis 12), dieselben Grenzen wie
  `parseLetterDates` (shared/letterDates.ts). Keine Datenanweisung, keine Spalte an bestehenden Tabellen. Journal
  (`TABLE_KINDS` `settlements`, Beschriftungen in client/src/journalView.ts, eigener Verlaufssatz in journalRoutes.ts),
  Rücksprung (revertFlows.ts schickt Termine in beiden Läufen der Texte mit, ohne zusätzliche Ziehung), Backup und
  Vorversion nehmen beide Tabellen mit; der eingefrorene Eingang, der Validator und der Umstieg kennen sie nicht (ohne
  Zeile gilt das Verhalten vor #1038). Was ein Anschreiben davon nutzt, friert als `letters.*.dates` mit dem Stand ein (im Auszug `FrozenExtract` auch `dates.adjustFromMonths`, gelesen von `frozenStepLetters`).
- **Mieternummer im Druck** (#1011, Schritt 0151): Spalte `settings.print_tenant_number`, NULL heißt nein (wie die
  übrigen Schalter des Drucks); read.ts liest sie nur mit Wert, write.ts schreibt `orNull`. Ohne Bedingung, keine
  Datenanweisung. Journal (Beschriftung in client/src/journalView.ts), Rücksprung, Backup und Vorversion nehmen die Spalte
  mit; der eingefrorene Eingang, der Validator und der Umstieg kennen sie nicht. Die Nummer selbst friert als Wert
  `Mieternummer` im Anschreiben ein (kein Schalter darin, der Druck entscheidet).
- **Texte des Anschreibens** (#415, [letters.ts](letters.ts)): eine Tabelle je Ebene, Zeilen je Baustein statt
  Spalten (alle Bausteine haben dieselbe Gestalt); die Datenbank sichert nur den Baustein, die Platzhalter prüft
  shared/letter.ts vor dem Schreiben. Der Schlüssel `doc` je Mieter nennt seit Schritt 0068 das Objekt
  (`<Objekt>:<Zeitraum>`, Datenanweisung im selben Schritt). Ein neuer Baustein erweitert die Bedingung `…_block_known` der drei
  Tabellen (Neubau, ohne Datenanweisung): `paymentPurpose` in 0094, `creditMovedOut` in 0107 (#691), `backPaymentDebit` in 0141 (#945). Siehe server/src/CLAUDE.md.
- **[schema.test.ts](../../test/schema.test.ts)** hält Schema und `shared/types.ts` zur
  Übersetzungszeit zusammen (die Typen bleiben von Hand geschrieben, der Browser kennt kein Drizzle).

## Migrationen

- **Erzeugt mit `npm --prefix server run db:generate`, nie von Hand.** Ausnahme
  Datenanweisungen: Braucht eine neue Pflichtspalte Werte, wird sie zuerst ohne Pflicht erzeugt, die
  Daten werden an diesen Schritt angehängt, ein zweiter erzeugter Schritt zieht die Pflicht nach (nur
  vor der Veröffentlichung; [../../drizzle/README.md](../../drizzle/README.md)).
- **Datenschritte in TypeScript** (#455): Reicht SQL nicht, steht unter dem `tag` des Schrittes eine
  Funktion in [dataSteps/index.ts](dataSteps/index.ts) (`DATA_STEPS`); `applyMigrations` ruft sie nach
  den Anweisungen, vor der Marke, in derselben Transaktion (wirft sie, rollt der Schritt zurück). Eingefroren
  wie SQL: rohes SQL über `connection`, nur `import type` aus `../client.ts`, nie schema.ts, shared/ oder
  Repository (Wächter in data-steps.test.ts); nach der Veröffentlichung nie geändert
  ([../../drizzle/README.md](../../drizzle/README.md)).
- **Ein Schritt wird nie gelöscht und nie geändert**, ein Fehler wird mit einem neuen Schritt
  geradegerückt; ein Test hält die Marke jedes Schrittes fest (`VEROEFFENTLICHT` in server/test/migrations.test.ts).
  **Ein neuer Schritt bekommt seine Marke im selben PR**: Ohne sie ist der Test rot und nennt die fertige Zeile (bis
  zum 27.11.2026 übersprang er Schritte ohne Marke still, 14 veröffentlichte fehlten).
- Für die Programmdatei bettet [scripts/embed-migrations.mjs](../../../scripts/embed-migrations.mjs)
  die Schritte in ein gitignoriertes Modul ein (Zeilenenden vereinheitlicht, sonst hinge die Marke
  am Rechner); ein Test hält beide Wege gegeneinander.

## Repository: was mit einem Datensatz geschieht

- **`PUT` ergänzt und ersetzt nicht** (die Oberfläche schickt Teilrümpfe); zusammengeführt nach
  **Anwesenheit eines Schlüssels**, nicht nach seinem Wert, sonst ließe sich nichts leeren. Die
  Hauptzeile wird geändert, nicht gelöscht und neu eingefügt (`rowid` und Reihenfolge bleiben). Ein
  unbekanntes Feld hat keine Spalte. Sammlungen hängen an `withCollection`, damit der Übersetzer
  sagt, was fehlt.
- **Zwei Fenster, ein Datensatz** (`requireUnchanged`, `StaleRecordError`): Ein Formular schickt alle Angaben, das
  zweite Speichern schrieb also den Stand von vorher zurück. Trägt der Rumpf `ifUnchanged` mit dem Datensatz, wie das
  Formular ihn geladen hat (das Objekt aus der Liste), muss er dem gespeicherten im Inhalt gleichen (`recordMark` in
  shared/recordMark.ts: Schlüssel sortiert, fehlend gleich `null`, ohne das, was nur die Liste dazusetzt, `LIST_ONLY_FIELDS`), sonst 409 mit `stale`
  und `current`. **Ohne die Angabe gilt wie bisher der letzte** (ältere Tabs, Skripte, Teilrümpfe), und **ein Rumpf, der
  genau den geltenden Stand herstellt, ist Erfolg** (Doppelklick, Wiederholung). Keine Spalte, keine Migration. Gilt in
  `updateEntity` für Wohnung, Kostenposition, Zähler, Ablesung und Zahlung, in `updateProperty` und beim Aufteilen einer
  gespeicherten Position (`saveCostItemSplit`, dort ohne die Ausnahme). Das Mietverhältnis behält seine Marke als Text
  (`tenancyStamp`, `StaleTenancyError`): Die Liste schreibt dort die Schlüssel der Jahreskorrektur um. Wer der Liste
  einer Sammlung ein Feld dazusetzt, das nicht gespeichert ist, trägt es in `LIST_ONLY_FIELDS` ein (shared/recordMark.ts, für beide Seiten;
  der Wächter-Test wird sonst rot), sonst lehnte jedes Speichern ab. Ein `PUT` auf einen gelöschten Datensatz ist eine 404 mit Satz je
  Sammlung (`GONE` in index.ts, auch für Teilrümpfe ohne Formular). Geprüft in api-gleichzeitig.test.ts; ein Wächter dort
  speichert jeden Datensatz jeder Liste mit seinem Stand aus der Liste und verlangt 200. **`PUT /api/settings`** hat
  dieselbe Erkennung in eigener Gestalt (`seenPartChanged`, in index.ts an der Route): Die Einstellungen sind eine Zeile,
  mehrere Karten schreiben je ihren Teil, und die Antwort ist angereichert. `ifUnchanged` trägt deshalb **nur die
  Schlüssel, die die Karte schreibt**, wie `GET /api/settings` sie geliefert hat, und nur die werden verglichen (in die
  Tiefe, `ai.text`; gegen `settingsForClient()`, also die wirksamen KI-Werte). `consent`, `aiKeys`, die Antwort zur
  Update-Prüfung und die Vorgaben des Anschreibens haben eigene Wege und gehören in keinen Vergleich einer anderen Karte. Fehlend, `null` und leerer
  Text gelten dabei als gleich, eine fehlende Zahlungsfrist als die Voreinstellung (30 Tage). Lesen, Prüfen und Schreiben
  laufen in **einem** Schreibvorgang auf dem Stand der Datenbank, nicht auf dem Zwischenspeicher der Einstellungen.
- **Was krumm hereinkommt, wird geradegerückt, nicht abgelehnt**: Bei zwei Staffeleinträgen zum
  selben Stichtag gilt der letzte (Regel einmal in [../schedule.ts](../schedule.ts)); die
  Jahreskorrektur eines Kalenderobjekts braucht eine vierstellige Jahreszahl. **Ausnahme
  Personenstaffel**: Die erste Stufe gilt ab Einzug, „es gilt der letzte“ verschöbe dort
  Personentage; `straightenPersonHistory` zieht deshalb den Stichtag der ersten Stufe auf den Einzug
  vor (rechnend geprüft in schedule.test.ts).
- **Fehler der Datenbank werden übersetzt** ([errors.ts](errors.ts)): Drizzles Meldung enthält SQL
  **samt Werten des Nutzers**; `databaseProblem` nimmt die innerste Meldung von SQLite und macht aus
  FOREIGN KEY, UNIQUE, CHECK, NOT NULL einen deutschen Satz. Verletzte Zusicherung = 400,
  Schreibschutz und volle Platte = 503. Angeschlossen in der Fehlerbehandlung von index.ts, ein Test
  über eine echte Route hält das fest.

## Eingefrorener Eingang und Validator

- **Der eingefrorene Eingang** ([../legacy/](../legacy), eigenes [README](../legacy/README.md)) bringt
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
- **Der Validator** ([../legacy/validate.ts](../legacy/validate.ts), #59) prüft den **rohen** Inhalt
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

## Backup und Wiederherstellen

[backup.ts](backup.ts), [../restoreFiles.ts](../restoreFiles.ts), [../zipRead.ts](../zipRead.ts).

- Das Archiv enthält `mietfuchs.sqlite` (über **`VACUUM INTO`**, nie als Dateikopie der offenen
  Datei) und `mietfuchs-backup.json` (Version, Zeitpunkt; nur Auskunft) samt Belegen und, seit #415 Teil 2b,
  Logo und Briefpapier unter `briefpapier/` (nur Namen der eigenen Gestalt, beim Wiederherstellen ebenso geprüft
  und erst nach vollständiger Prüfung an ihren Platz bewegt), seit #802 die Dokumente unter `dokumente/`, die eine Zeile
  von `documents` nennt (Name nach `DOCUMENT_FILE_NAME`, bis 25 MB, kein Skript; geprüft wie das Briefpapier, bereitgelegt
  als `dokument-<i>` und mit `applyBackup` bewegt). **Ausnahme XML** (#316, Integrationsdurchsicht Daten S1-10, 1): eine
  E-Rechnung, aber nur, wenn die mitgebrachte Datenbank genau diese Datei als Dokument `e-rechnung` nennt
  (`eInvoiceFilesIn` in index.ts, nur lesend); jedes andere XML bleibt „ungültiger Eintrag“. Dateien in `dokumente/`, die der eingespielte Stand nicht nennt,
  bleiben liegen wie beim Briefpapier (Abweichung vom Entwurf 11.4, der sie in den Papierkorb legen wollte). Grund: Der
  Abgleich legt nie etwas in den Papierkorb (Gegenprüfung von PR #439, siehe „Rücksprung und Papierkorb“); eine Datei
  ohne Zeile ist harmlos und kann eine sein, die der Vermieter von Hand zurückgeholt hat, und ein späterer Rücksprung
  oder eine Vorversion kann sie wieder nennen. Ins nächste Backup kommt sie nicht, denn es packt nur genannte Dateien.
  **Gesperrte Dokumente** (`locked_until` ≥ heute, server/src/retention.ts) des bisherigen Stands kommen beim Einspielen
  mit (`keepLockedAfter` nach `keepConsent`); ein fehlender Bezug steht dann auf NULL.
- **Genau eine Ablage kommt ins Archiv, die, die den Bestand trägt**: die Datenbank nur, wenn
  `databaseUnavailable` `null` sagt, sonst die `db.json`. **Beim Wiederherstellen gilt eine `db.json`
  im Archiv vor der Datenbank.** Ohne diese Regeln sah der Vermieter nach „ok“ ein veraltetes oder
  leeres Haus und der Umstieg lief nie wieder.
- **Ein Archiv ohne Datenbank** (alles von vor der Datenbank): Die Datenbank wird mit
  `runChangeover` aus der `db.json` neu aufgebaut (dieselbe Regression); die alte wandert beiseite,
  damit der Umstieg sie leer vorfindet. **Danach die Einstellungen neu einlesen**, sonst schriebe das
  nächste `PUT /api/settings` den alten Stand aus dem Zwischenspeicher zurück.
- Eine mitgebrachte Datenbank wird **vor** dem Austausch geprüft (`unknownSteps`, wie beim Öffnen).
  Ersetzt wird wie beim Umstieg (Schlange leerlaufen, schließen, ersetzen, öffnen), die bisherige als
  `mietfuchs.sqlite.vor-restore` (eine schon vorhandene wird wie bei `backupBeforeMigrating` als
  `….vom-JJJJ-MM-TT-HHMM` beiseitegelegt, `setAsideName`, nie überschrieben), bewegt mit `replaceFile` samt Wiederholungen (Virenscanner unter
  Windows). **Ihre Dateizeit wird danach auf den Zeitpunkt des Einspielens gesetzt** (derselbe wie die Schranke im
  Verlauf; Durchsicht von PR #442, M1): `rename` behielte die letzte Änderung des Stands, und Zeitachse, Aufräumen und
  `setAsideName` lesen aus ihr den Zeitpunkt der Sicherung. **Zustimmungen** (`CONSENT_COLUMNS`) bringt ein
  eingespielter Stand nie mit, ob Backup oder Sicherung (`consentNow`/`keepConsent` in `restoreDatabase`, Regel aus
  #439, Durchsicht von PR #442, M3): Jede Zeile trägt danach die Zustimmung von vorher, eine neu entstandene keine; auf
  einem neuen Rechner oder ohne lesbare Datenbank gilt also keine. Die Rückfrage vor dem Wiederherstellen sagt es, samt
  der Kontoart; ein Konto „nur für die Vermietung“, das dabei Mischkonto wird, nennt danach ein Satz in `notes` (`keepConsent`,
  Praxistest vor 0.22). Die Oberfläche lädt trotzdem neu; `notes` reisen im Speicher der Sitzung in die Ankunft
  (`keepArrivalNotes` in client/src/relocation.ts, Durchsicht S2).
  **Einzige Ausnahme ist der Umzug ins Programmfenster** (#517, `ConsentRule` `archive` an `applyBackup` und
  `restoreDatabase`): Er bringt keinen früheren Stand zurück, sondern den von jetzt aus dem alten Ordner in einen neuen
  ohne Bestand, und dort gäbe es sonst keine. Das Wiederherstellen ist zweigeteilt (`stageArchiveDatabase` prüft und
  legt ab, `applyBackup` tauscht aus), damit der Umzug dazwischen die Kopie mit dem Original vergleicht. Geprüft werden auch Verweise über Objekte, Zeiträume und Heizanlagen
  (`crossPropertyViolations`, `orphanPeriodKeys`, `heatingPlantViolations`).
- **ZIP schreiben** mit yazl als Strom, Namen als UTF-8 mit Kennzeichen (ein Test liest das Backup mit
  adm-zip zurück, wie ältere Versionen). Das Backup packt alles (Bit 3 bei gespeicherten Einträgen
  verträgt kein Stromleser), das Steuer-ZIP entsteht aus dem Speicher (`addBuffer`). Der
  `error`-Horcher von yazl hängt ab `createZip`.
- **ZIP lesen** mit yauzl über zipRead.ts: erst nur das Verzeichnis prüfen (Zahl, Größe, Packdichte,
  Namen; Grenzen begründet an `RESTORE_LIMITS` in index.ts), dann als Strom auspacken, nachzählen
  und die CRC prüfen. Namen wie adm-zip (ohne Kennzeichen UTF-8, wenn gültig, sonst CP437, dann NFC).
  Ausgepackt wird nach `restore-<id>/` im Datenordner, die Belege wandern erst nach vollständiger
  Prüfung. Platzbedarf in restoreFiles.ts (`NKA_TEST_FREE_BYTES` für Tests). Reste
  (`restore-upload-<id>.zip`, `restore-<16 Hex>/`, dazu der Schnappschuss eines abgebrochenen Backups
  `mietfuchs.sqlite.<16 Hex>.backup` samt `-journal`, `-wal`, `-shm`, und die geprüfte Kopie vor dem Umschalten
  `mietfuchs.sqlite.kopie-<16 Hex>` samt Beidateien) räumt der Start weg, nie Ordner des Nutzers. **Die Kopie heißt erst
  unmittelbar vor dem Austausch `mietfuchs.sqlite.restore-<id>`** (`exchangeName` am Anfang von `restoreDatabase`,
  Durchsicht Daten K2): Ab dann kann sie die einzige Kopie der neuen Daten sein, und unter diesem Namen bleibt sie liegen. Eine vorhandene
  `db.json.vor-restore` wird beim nächsten Einspielen wie die der Datenbank mit Datum beiseitegelegt (`setAsideName`).
  Der Kontoauszugsleser (`server/src/bank/read.ts`) liest noch mit adm-zip und eigenen Grenzen.
- Wiederherstellen setzt **keinen vorhandenen Stand voraus** (siehe server/src/CLAUDE.md, API).
- **Letztes Backup** ([../backupMark.ts](../backupMark.ts)): Wann zuletzt ein Archiv **vollständig gesendet** wurde
  (`sendZip` meldet es; nur bei `GET`, ein `HEAD` sendet keinen Rumpf), steht in `letztes-backup.json` im Datenordner (Zwischendatei und Umbenennen wie secrets.json),
  **nie in der Datenbank**: Ein eingespieltes Backup oder eine Vorversion brächte sonst den alten Zeitpunkt mit. Nicht
  im Backup, nicht im Umzug; im umgezogenen und im nicht beschreibbaren Ordner wird nicht geschrieben (der Zeitpunkt
  gilt dann, solange der Server läuft), ein Fehler steht nur auf der Konsole. `GET /api/backup/status` (`BackupStatus`)
  nennt Zeitpunkt und `reminder` (`never`, `old` nach `BACKUP_REMINDER_DAYS`, `closed` bei einem
  Abschluss seit dem Backup; nur mit Bestand nach `carriesStock`, nie im umgezogenen Ordner oder ohne lesbare
  Datenbank). Das Alter in Tagen rechnet die Oberfläche in Kalendertagen ihres Ortes (`calendarDaysSince`) und sagt
  „heruntergeladen“, nie „gesichert“ (client/src/backupView.ts). Der Beispielbestand (scripts/demo-stock.mjs) ruft
  nach dem Aufbau einmal ein Backup ab, damit Bildschirmfotos und Browserlauf keine Erinnerung zeigen. Tests:
  api-backup-fuehrung.test.ts.
- **Nicht beschreibbarer Datenordner**: Der Schnappschuss weicht in einen eigenen Ordner unter `os.tmpdir()` aus (`mkdtemp`, `VACUUM INTO` liest nur) und wird mit ihm weggeräumt; nach einem Absturz räumt der nächste Start
  liegengebliebene `mietfuchs-backup-*` nach Muster, Alter (eine Stunde) und Benutzerkonto weg (`cleanBackupTempDirs`).
  **Fehler von `GET /api/backup` gehen über `backupFailure`**: Der Knopf ist ein Link in einen unsichtbaren Rahmen (client/CLAUDE.md), und wer
  `text/html` verlangt, bekommt eine lesbare Seite statt JSON. Was kein ZIP ist, nennt den unvollständigen Download
  und `NOTHING_CHANGED` (`NOT_A_ZIP`); beim Einspielen im Umzug ohne eigenen Bestand steht dafür
  `RELOCATION_NOTHING_TAKEN`, denn dort gibt es keine bisherigen Daten.

## Automatische Vorversionen (#318, Schritt 1)

[priorVersions.ts](priorVersions.ts): Gegen einen Bedienfehler im laufenden Betrieb (eine gelöschte
Wohnung kaskadiert auf alles darunter) half bisher nichts von selbst. Deshalb legt der Server
`vorversionen/vorversion-JJJJ-MM-TT-HHMMSS.sqlite` (UTC, sortiert als Text) im Datenordner an.

- **Wann**: beim Start (vor `finishStartup`, also bevor wartende Anfragen laufen) und danach per
  `setInterval` einmal am Tag (`unref`). Neu nur, wenn die jüngste älter als 7 Tage ist oder es keine
  gibt, **und** die Datenbank einen Bestand trägt (`carriesStock`: Wohnungen, Mietverhältnisse, Zähler
  oder Kostenpositionen; eine frische hat nur Objekt und Einstellungen), **und** `databaseUnavailable`
  `null` sagt, **und** kein Wiederherstellen läuft (`mayCreatePriorVersion`, im Rumpf von
  `opened.write` vor dem VACUUM noch einmal gefragt). Behalten werden 4, die älteste fällt weg. Eine
  jüngste bis einen Tag „aus der Zukunft“ gilt als frisch, eine weiter voraus zählt nicht. Der Zeitpunkt kommt aus dem Namen,
  nicht aus der Dateizeit; die Auswahl sind reine Funktionen (prior-versions.test.ts), daher kein
  Testgriff für die Uhr: Die Integrationstests legen Dateien mit passend alten Namen hin.
- **Wie**: `VACUUM INTO` durch die Schlange (`opened.write`), wie der Schnappschuss fürs Backup, erst
  als `.entsteht-…`, dann `PRAGMA integrity_check` und `replaceFile`; scheitert die Prüfung, wird sie
  verworfen und **nichts rotiert**. Eine alte, die sich nicht löschen lässt, hält die übrigen nicht auf.
  Reste des Zwischennamens räumt der nächste Versuch weg. `checkPriorVersion` in
  index.ts **wirft nie**, ein Fehler steht nur auf der Konsole.
- **Nicht** im Backup-ZIP (es packt nur `uploads/` und den Schnappschuss) und nicht in den `checks`
  von `/healthz`.
- **Einspielen** (`POST /api/prior-versions/:name/restore` mit Vorschau `…/restore/preview`; die Liste kommt aus der
  Zeitachse, `GET /api/journal?snapshots=1`, eine eigene Route gibt es nicht mehr): für jeden Sicherungspunkt, nicht nur die wöchentlichen (siehe „Sicherungspunkte im
  Verlauf“ unten). 503 nur, wo die Daten noch in der `db.json` stehen (gescheiterter Umstieg, `stale` mit `pending`;
  `priorVersionsBlocked`). **Lässt sich die Datenbank nicht öffnen, gehen Vorschau und Einspielen**, das ist der
  Rettungsfall, und `restoreDatabase` kommt ohne offene Datenbank aus. Weiter: nur ein Name nach dem Muster seiner Art
  (`parseSnapshotName`, prüft auch `path.basename`), sonst 400, fehlt die Datei 404; dann nur mit der Marke der
  Vorschau, sonst 409 mit neuer Vorschau. Dann derselbe Weg wie eine Datenbank aus dem
  Backup: Kopie nach `mietfuchs.sqlite.kopie-<id>`, `archiveDatabaseProblem(…, 'priorVersion')`
  (die Meldungen sagen dann „Sicherung“ statt „Archiv“; ein Wächter liest den Rumpf; Integrität,
  `unknownSteps`, Migrationskette nachholen, Verweise), `restoreDatabase` (bisherige als
  `mietfuchs.sqlite.vor-restore`, Hinweis nach dem Update weg, Schranke `priorVersion`, Zustimmungen angleichen),
  `refreshSettings`; gesperrt über `restoreRunning` wie `/api/restore`. Die Sicherung selbst bleibt unverändert. Die
  `db.json` wird nicht angefasst; Belege, auf die der Stand verweist und die im Papierkorb liegen, holt der Abgleich
  zurück (`reconcileFiles`, #318), die übrigen fehlenden nennt die Antwort in `notes`. Die Oberfläche (Seite Verlauf) lädt
  danach **immer** neu (jede Seite hält sonst den alten Stand) und zeigt die Hinweise einmal nach dem Neuladen
  (sessionStorage, mit try/catch).

## Änderungsjournal und Verlauf (#318, Schritte 2 und 3)

[journal.ts](journal.ts), Entwurf in
[docs/superpowers/specs/2026-10-24-journal-design.md](../../../docs/superpowers/specs/2026-10-24-journal-design.md).
Neben dem Bestand steht, was jede schreibende Anfrage geändert hat: `change_groups` (eine Gruppe je Anfrage, mit Satz,
Route, Zahl der Migrationsschritte) und `change_log` (je Zeile Tabelle, Schlüssel, Art, `before`/`after` als JSON über
**alle** Spalten, ein BLOB als `{"$blob": hex}`). Keine Berechnung liest es.

- **Titel nennen den Gegenstand** (#764, `TITLE_LABEL` in db/journal.ts, nur für Titel, die Verweise der Einzelheiten bleiben bei `LABEL`): Zahlung und Kautionsbuchung mit Mieter, Betrag und Datum, Ablesung mit dem Zähler, Mieterhöhung mit Mieter und Monat, abgeschlossene Abrechnung mit dem Zeitraum in Worten (`periodLabel` nach dem Rhythmus des Objekts, nie der Schlüssel). Nur aus dem Bild der Zeile und den Zeilen, auf die sie verweist, auch gelöschten (der Verlauf zeigt gelöschte Namen ohnehin, siehe Hinweis der Seite); was fehlt, fehlt im Titel.

- **Die Trigger stehen nicht in der Datei**: `ensureJournal` legt sie bei jedem Öffnen nach `applyMigrations` als
  TEMP TRIGGER an (je Tabelle AFTER INSERT/UPDATE/DELETE, Spalten aus `PRAGMA table_info`). Für eine neue Tabelle und
  für einen Schritt, der eine Tabelle neu baut (CREATE `__new_x`, DROP, RENAME, wobei Trigger wegfallen), brauchst du
  **nichts zu tun**; keine Datenanweisung. Der Wächter in journal.test.ts verlangt drei Trigger mit allen Spalten je
  Tabelle (außer Journal, `__drizzle_migrations`, `sqlite_*`). Migrationen, Umstieg, eingefrorener Eingang und
  Backup-Schnappschüsse laufen ohne Trigger. `recursive_triggers` ist an, damit ein `REPLACE` sein Löschen meldet.
- **Die Gruppe legt der erste Trigger an**, in der Transaktion der Arbeit: `opened.write(work, journal)` schreibt
  Kennung und Angaben nur in die TEMP-Tabelle `journal_current` (keine Festschreibung), jeder Trigger fügt die Gruppe
  ein, **wenn es sie noch nicht gibt** (nicht `INSERT OR IGNORE`: im Rumpf eines Triggers gilt die Konfliktregel des
  äußeren Befehls, ein Upsert machte daraus ABORT). Zurückgerollt oder ohne Änderung entsteht keine; eine Gruppe, die
  nach `collapse` nichts ändert (Unterliste gelöscht und gleich wieder eingefügt), entfernt `endGroup` gleich wieder,
  **und gibt jeder dabei neu eingefügten Zeile ihre alte `rowid` zurück** (`restoreRowids`, #494): Sonst trüge eine
  verschobene Zeile die `rowid`, die ein späterer Rücksprung für eine früher gelöschte braucht („UNIQUE constraint
  failed: ….rowid“, schon in der Vorschau), und der Stand vor der Gruppe wäre nicht mehr zeilengleich herzustellen.
  Nur wenn die Zeilen untereinander in derselben Reihenfolge stehen; eine umsortierte Unterliste ist eine Änderung
  (gelesen wird nach `rowid`, die Antwort zeigt schon die neue Reihenfolge), dann bleibt die Gruppe stehen. **Die
  Reihenfolge einer ganz ersetzten Unterliste ist kein Inhalt**: Die Staffeln und Korrekturen eines Mietverhältnisses
  schreibt `writeTenancyChildren` nach Stichtag bzw. Zeitraum sortiert (gerechnet wird ohnehin sortiert), damit ergibt
  dieselbe Staffel in anderer Reihenfolge keinen Eintrag, und Antwort und Bestand laufen nie auseinander.
  `endGroup` leert zuerst `journal_current` und **wirft nie**. Vorher kosteten Anlegen und Objekt zwei Festschreibungen
  je Anfrage und verdoppelten 300 `PUT` (Durchsicht von PR #430).
- **Ohne `journal` wird nichts erfasst** (Systemarbeit). `writeData` in index.ts reicht `journal` aus der laufenden
  Anfrage (AsyncLocalStorage `requestScope`, nach `express.json()`, hinter multer noch einmal als Sicherung), **nur für
  POST/PUT/DELETE mit Satz**: Eine Route ohne Satz wird nicht erfasst und steht auf der Konsole. Hintergrundarbeit, die
  eine Anfrage anstößt, startet mit `requestScope.exit` (`backfillUploads`), sonst landete sie in deren Gruppe. Eine
  Anfrage ist eine Gruppe, solange keine andere dazwischen schreibt.
- **Satz je Route** in [../journalRoutes.ts](../journalRoutes.ts); journal-routes.test.ts verlangt ihn für jede Route,
  deren Rumpf `writeData(` aufruft (Vorschauen ausgenommen, sie rollen zurück).
- **Das Objekt bestimmt der Verlauf beim Lesen** (`groupProperties`): `property_id` der Zeile oder über die
  Fremdschlüssel, zuerst in der eigenen Gruppe, dann im Bestand, dann die jüngste Fassung im Journal (Index
  `change_log(table_name, row_key)`); Vorher- und Nachher-Bild zählen beide (eine Wohnung mit Objektwechsel steht bei
  beiden). Installationsweit ist eine Gruppe ohne Objekt, eine, die ein Objekt löscht, und eine, deren Objekt nicht mehr
  besteht. `Resolver` merkt sich Treffer je Lesevorgang.
- **Eingefrorene Abrechnungen** (`settlement` der vier Abschlusstabellen, `OMITTED_COLUMNS`) stehen nur als
  `{"$omitted":1,"length":N}` darin. Alles andere vollständig, damit Rückgängig (Schritt 4) jede Zeile wiederherstellen
  kann.
- **Aufbewahrung**: 12 Monate (`pruneJournal`), beim Öffnen und im Takt der Vorversion (einmal am Tag).
  `secure_delete = FAST` überschreibt gelöschten Inhalt, soweit es nichts zusätzlich kostet. **Backup** ohne Journal,
  außer `GET /api/backup?journal=1` (`stripJournal` leert den Schnappschuss und macht VACUUM); Vorversionen enthalten es
  immer. Ein endgültiges Löschen eines ehemaligen Mieters, das das Journal bereinigt, gibt es noch nicht (Grenze).
- **Lesen**: `GET /api/journal?property=&before=&limit=&from=&to=&kind=&q=` (Einträge mit `title`, `propertyIds`, `installationWide`, Zahl
  der Änderungen), `GET /api/journal/:id` (Änderungen samt `refs`, den Namen der Zeilen, auf die eine Spalte verweist;
  `collapse` fasst unverändert gelöscht-und-neu-eingefügte Zeilen zusammen, gespeichert bleibt die wirkliche Folge).
  Seite „Verlauf“ (client/src/pages/Verlauf.tsx, Feldnamen und Aufzählungen in client/src/journalView.ts).
- **Ein Eintrag je Aktion** (Schritt 4): Jede Gruppe trägt `request_id` (Kennung der Anfrage aus index.ts). Schreibt eine
  Anfrage mehrmals und eine andere dazwischen (Beleg speichern, KI-Auswertung, Auswertung speichern), entstehen mehrere
  Gruppen; der Verlauf zeigt sie als einen Eintrag (`id` = jüngste, `firstId` = älteste Gruppe, `entryRows`). Routen mit
  mehr als einem `writeData` stehen mit Grund in `MULTI_WRITE_ROUTES` (journalRoutes.ts); journal-routes.test.ts zählt
  die Schreibvorgänge je Route über die Funktionen von index.ts hinweg. Der Abbruch einer KI-Auswertung schreibt im
  Kontext der ausgewerteten Anfrage (`requestScope.run`).
- **Filter** in `GET /api/journal`: `from`/`to` (ISO-Zeitpunkte, `to` ausschließlich; die Oberfläche rechnet Tage in
  ihrer Zeitzone um), `kind` (Bereich aus `TABLE_KINDS`, Liste in shared/journal.ts; ein Wächter verlangt einen Bereich
  je erfasster Tabelle), `q` (LIKE in Satz und Zeilen, `%` und `_` sind Text; Groß und Klein nur bei ASCII gleich). Was
  sich in SQL sagen lässt, filtert SQL, das Objekt danach (`groupProperties`); die Zeilen einer Seite kommen in einem
  Zug. 1000 Einträge: jede Seite und jeder Filter unter 200 ms (api-journal-viele.test.ts).

## Rücksprung und Papierkorb (#318, Schritte 4 und 5)

[revert.ts](revert.ts), Papierkorb in [../trash.ts](../trash.ts). **Zurückgenommen wird immer ein Ende des Journals**:
`POST /api/journal/:id/revert` mit `mode` `including` (der Eintrag und alles danach: Stand vor dem Eintrag) oder
`after` (nur alles danach: Stand nach dem Eintrag), streng rückwärts, neueste Zeile zuerst, in einer Transaktion durch
die Schlange. „Rückgängig“ am obersten Eintrag ist derselbe Weg. **Kein selektives Rückgängig**: Ein Rücksprung kehrt in
einen Zustand zurück, der bestand und den jede Schreibprüfung zugelassen hatte; einen Eintrag mitten heraus zu nehmen
bräuchte eine Abhängigkeitsregel, deren Fehler einen nie geprüften Bestand ergäben.

- **Vorschau zuerst** (`…/revert/preview`, in `DRY_RUN_ROUTES`): Einträge des Bereichs mit Satz und Zahl der
  Änderungen, Grenzen als Sätze (`refusals`), Dateien aus dem und in den Papierkorb, Marke (`token`, über Bereich und
  Einträge). Der Probelauf schreibt und rollt zurück. Ohne passende Marke oder mit Grenze: 409 mit neuer Vorschau.
  `kind: 'journal'`. Geht der Rücksprung Schritt für Schritt nicht, trägt aber eine Sicherung genau den Stand, antwortet
  dieselbe Route mit der Vorschau `kind: 'snapshot'` (siehe „Sicherungspunkte im Verlauf“).
- **Gegenstück je Zeile** (`inverse`): Einfügen wird gelöscht, Löschen mit Vorher-Bild **samt `rowid`** wieder eingefügt
  (die Trigger schreiben sie als `$rowid` ins Bild, `collapse` blendet sie aus; read.ts liest `ORDER BY rowid`); trägt
  eine Zeile mit anderem Schlüssel diese `rowid`, rückt sie ans Ende (#494). Das ist eine, deren `rowid` das Journal
  nicht kennt: ohne Journal entstanden (`unjournaled`) oder von einer Gruppe ohne Änderung in 0.13 verschoben, bevor
  `restoreRowids` es verhinderte; ein schon betroffener Verlauf heilt so. **Grenze**: Dieses Verschieben wird nicht
  erfasst, nach der Rücknahme des Rücksprungs steht die Zeile nicht wieder auf ihrer alten `rowid` (harmlos, nur die
  Reihenfolge). Eine Änderung bekommt ihr Vorher-Bild. `defer_foreign_keys`, weil eine Kaskade Eltern und Kinder in der Reihenfolge von
  SQLite meldet. Danach das **Sicherheitsnetz**: `PRAGMA foreign_key_check`, `crossPropertyViolations`,
  `orphanPeriodKeys`, `heatingPlantViolations` (dieselben wie beim Wiederherstellen); ein Verstoß rollt alles zurück
  (409). Durch die Bauart greift es nicht; ein Test verfälscht das Journal, um es auszulösen.
- **Der Rücksprung ist selbst eine Gruppe** („Rückgängig: …“, „Zurückgekehrt zum Stand vor/nach … vom …“) und lässt sich
  ebenso zurücknehmen. `change_groups.reverted_by` markiert die zurückgenommenen; wird ein Rücksprung zurückgenommen,
  gelten seine Gruppen wieder. Nach dem Rücksprung liest index.ts die Einstellungen neu (`refreshSettings`).
- **Grenzen** (jede mit Satz und Test in api-ruecksprung.test.ts): Eine Gruppe im Bereich ändert eine Tabelle aus
  `FROZEN_TABLES` (Abschluss, Wiederöffnen, Versanddatum): abgelehnt, damit nie still ein zugestellter Stand verschwindet
  oder ohne Abschluss entsteht; „Wieder öffnen“ geht bewusst über die Seite Abrechnung, danach ist der Rücksprung bis
  dorthin möglich. Eine Gruppe mit anderem `schema_steps` (vor der letzten Migration): nur lesbar. Eine **Schranke**
  (`barrier`: Backup, Vorversion, Umstieg, eine Gruppe ohne Zeilen, gesetzt von `markBarrier` in index.ts): Über sie
  hinweg kein Rücksprung, ältere Einträge sind nur lesbar (`readOnly`).
- **Papierkorb** `papierkorb/<Ablage>/` im Datenordner (Ablagen `uploads`, `briefpapier` und `dokumente`, `FILE_STORES`): Das Löschen
  eines Belegs, der Abbruch einer Auswertung und ein Logo, das keine Gestaltung mehr nennt (`removeUnreferenced`),
  verschieben die Datei dorthin (`moveFile`: mit Wiederholungen wie `replaceFile`; auf ein anderes Laufwerk kopieren und
  die Quelle entfernen, scheitert das Entfernen, geht die Kopie wieder weg, nie zwei Exemplare). **Überschrieben wird
  nie**: Liegt am Ziel eine gleichnamige Datei, fällt bei gleichem Inhalt die Quelle weg (Papierkorb) bzw. bleibt liegen
  (Belegordner); bei anderem Inhalt bekommt sie im Papierkorb einen eigenen Namen (`x-2.pdf`, das Aufräumen behandelt ihn
  wie `x.pdf`), und das Zurückholen in den Belegordner wird abgelehnt (Konsole, `notes`). Der Rücksprung vergleicht
  die genannten Dateien vorher und nachher (`FILE_COLUMNS` in [fileRefs.ts](fileRefs.ts): `uploads.file`,
  `cost_items.invoice_file`, `assessments.file`, Logo und Briefpapier; ein Wächter in trash.test.ts verlangt jede Spalte
  `…_file`): wieder genannt heißt zurück aus dem Papierkorb (fehlt sie dort: abgelehnt), nicht mehr genannt heißt in den
  Papierkorb. **Verschoben wird nach dem Festschreiben**; scheitert es, steht es auf der Konsole. Der **Abgleich**
  (`reconcileFiles`, beim Start und nach dem Einspielen eines Backups oder einer Vorversion, dann mit Satz in `notes`)
  holt zurück, was der Bestand nennt und nur im Papierkorb liegt. **In den Papierkorb legt er nie etwas** (Gegenprüfung
  von PR #439): Ein Beleg im Ordner ohne Zeile ist harmlos und kann einer sein, den der Vermieter von Hand aus dem
  Papierkorb zurückgeholt hat. Ein nach dem Festschreiben gescheitertes Verschieben in den Papierkorb bleibt deshalb
  liegen; das steht auf der Konsole. Eine Zeile, die einen schon vorhandenen
  Beleg nur beschreibt (`placeUpload`, Löschen eines Belegs ohne Zeile), entsteht `unjournaled`: Ein Rücksprung, der sie
  entfernte, legte sonst einen Beleg in den Papierkorb, der vorher im Ordner lag. **Nicht im Backup**. Aufgeräumt mit der
  Aufbewahrung (`emptyTrash` in index.ts beim Start und täglich, `cleanTrash`): weg, was weder das Journal noch der
  Bestand nennt (`trashKeep`; Durchsicht von PR #439, M1: Nach dem Einspielen einer Vorversion nennt der Bestand einen
  Beleg, den der gealterte Verlauf nicht mehr kennt); nur Dateien unmittelbar in den Ablagen des Papierkorbs, nie Ordner.
- **Zustimmungen** (`CONSENT_COLUMNS`: `ai_slots.consent_*`, `settings.update_check`, die Kontoart `bank_accounts.kind`
  mit `rental_confirmed_at`, #188): Ein Rücksprung setzt und entfernt sie nie; jede Zeile trägt danach die Zustimmung
  von vorher, eine neu entstandene keine (beim Konto `fallback`: Mischkonto). Ein Widerruf bleibt ein
  Widerruf; die Vorschau sagt es in `notes`. Ein Wächter in trash.test.ts verlangt jede Spalte, die nach Zustimmung klingt.
- **Während einer KI-Auswertung** (`runningAiRequests` in index.ts) kein Rücksprung (Satz in der Vorschau, 409): Sie
  schriebe danach zu einem Beleg, den es nicht mehr gibt. Eine Kostenposition nimmt einen neu gesetzten oder geänderten
  `invoiceFile` nur, wenn die Datei im Belegordner liegt (`requireInvoiceFile`, Muster der IBAN).
- **Ein Rücksprung bleibt im Verlauf**, auch wenn er sich zu nichts zusammenfasst (`dropIfNoChange` und die Liste nehmen
  `REVERT_ROUTE` aus), denn an ihm hängt `reverted_by`. `newest` an jedem Eintrag sagt, ob er die neueste Gruppe
  insgesamt ist (nur dann „Rückgängig“).
- **Invariante** (invariant-ruecksprung.test.ts, Generator in server/testing/revertFlows.ts): Zufallsabläufe über die
  Routen samt Heizung, Stand nach jedem Eintrag gemerkt; Rücksprung vor bzw. nach einen Eintrag ergibt ihn zeilengleich
  (mit `rowid`), die Rücknahme den Endstand, mit Abschluss im Bereich die Ablehnung. Ein Schritt ohne Eintrag ändert den
  Bestand nicht, auch keine `rowid`; Schritte mit `unchanged` speichern Vorhandenes erneut und müssen das in den Läufen
  wirklich tun (#494, feste Fälle in api-ruecksprung-rowid.test.ts). Jede Route mit Satz steht im
  Generator oder mit Grund in `UNCOVERED_ROUTES` (nur kürzer werden lassen).
- **Kosten**: rund 0,4 ms je Zeile des Journals (Trigger und Drizzle). Ein Rücksprung über einen früheren Rücksprung nimmt
  dessen Zeilen mit; ein Bereich mit 10.000 Zeilen dauert Sekunden.

**Checkliste für Rückgängig**: Eine **neue Tabelle** braucht nichts, die Trigger entstehen beim Öffnen (dazu ein Bereich
in `TABLE_KINDS`, der Wächter in journal.test.ts sagt es). Eine **neue Ablage für Dateien** braucht den Papierkorb:
Eintrag in `FILE_STORES` (trash.ts) und `FILE_COLUMNS` (fileRefs.ts), Löschen über `moveToTrash`; eine **neue Spalte
mit Dateinamen** gehört in `FILE_COLUMNS`, eine **neue Zustimmung** in `CONSENT_COLUMNS` (beides verlangt trash.test.ts). Eine **neue
Abschlusstabelle** (eingefrorener Stand) gehört in `FROZEN_TABLES`. Eine **neue Schreibroute** braucht ihren Satz
(journalRoutes.ts), einen Schritt im Generator oder einen Grund in `UNCOVERED_ROUTES`, und schreibt sie mehrmals, einen
Eintrag in `MULTI_WRITE_ROUTES`.

## Sicherungspunkte im Verlauf (#318)

[snapshots.ts](snapshots.ts) (Namen, Zeitpunkte, Titel, Aufräumen, Einsortieren), [snapshotPreview.ts](snapshotPreview.ts)
(Vorschau und Marke), [releaseSteps.ts](releaseSteps.ts) (Schritte je veröffentlichter Nebenversion). Die Seite Verlauf
zeigt in einer Zeitachse die Änderungen **und** die ganzen Kopien der Datenbank im Datenordner; die frühere Karte
„Automatische Vorversionen“ der Einstellungen ist darin aufgegangen, das ZIP-Backup bleibt in den Einstellungen.

- **Drei Arten, je ein strenges Muster** (`parseSnapshotName`, `path.basename`, nie andere Dateien): wöchentlich
  (`vorversionen/vorversion-…sqlite`, „Wöchentliche Sicherung“), vor dem Update (`mietfuchs.sqlite.vor-<Schritt>` mit
  einem Schritt dieser Version, samt `….vom-JJJJ-MM-TT-HHMM[-n]`; „Vor dem Update auf Version X“, sonst „Vor einem
  Update“), vor dem Einspielen (`mietfuchs.sqlite.vor-restore` samt beiseitegelegten; „Vor dem Einspielen eines Backups“,
  auch nach dem Einspielen einer Sicherung). Nicht: `db.json.vor-restore`, Beidateien, Zwischenstände.
- **Zeitpunkt** (`timeFrom`): aus dem Namen (wöchentlich, `.vom-`; UTC), sonst aus der Merkdatei
  `sicherung-vor-update.json`, wenn sie diese Datei nennt (`notice`), sonst aus der Dateizeit (`file`, in der Oberfläche
  „laut Datei“). Die Dateizeit ist die des Entstehens: `VACUUM INTO` schreibt die Sicherung vor dem Update neu, und
  `restoreDatabase` setzt die von `….vor-restore` auf den Zeitpunkt des Einspielens (die umbenannte Arbeitsdatei trüge
  sonst die letzte Änderung des Stands; Durchsicht von PR #442, M1, eine `vor-restore` aus der Zeit davor trägt sie noch).
  Verlässlich ist sie nur, solange niemand den Datenordner ohne Zeiten kopiert hat; dann wirkt eine Sicherung jünger
  (das Aufräumen irrt so zur sicheren Seite).
- **Version** im Titel: aus der Merkdatei (`version`, nur wenn der Server eine veröffentlichte Version ist:
  `releaseStepsOf(APP_VERSION) === schemaSteps`), sonst aus dem Schritt im Namen über `RELEASE_STEPS` (die erste Version,
  die ihn enthielt; über mehrere Versionen hinweg nennt das die erste). **Beim Release einer Nebenversion
  `RELEASE_STEPS` ergänzen**; ein Wächter in snapshots.test.ts verlangt die Nebenversion aus server/package.json, und
  beim Tag prüft law-release.test.ts (`MIETFUCHS_RELEASE=1`, Schritt „Rechtsregister geprüft?“ in release.yml), dass
  der Eintrag so viele Schritte nennt, wie server/drizzle/*.sql hat (scripts/CLAUDE.md, Release). Nach
  „Verstanden“ ist die Merkdatei weg, dann gilt der Schritt.
- **Zeitachse**: `GET /api/journal?snapshots=1` sortiert die Sicherungspunkte (`kind: 'snapshot'`, Art, Zeitpunkt, Größe,
  Titel) zwischen die Gruppen (`interleaveSnapshots`): auf eine Seite, was älter ist als die Gruppe von `before` und nicht
  älter als die älteste Gruppe der Seite, auf die letzte alles Ältere. `limit` zählt nur Gruppen. Der Zeitraum gilt;
  Bereich und Suche blenden sie aus (kein Bereich, kein Text), das Objekt nicht (sie betreffen alle Objekte, wie die
  Einstellungen). Ohne `snapshots=1` bleibt die Antwort wie vorher. Lässt sich die Datenbank nicht lesen, kommen nur die
  Sicherungen (der Rettungsfall; vorher war das die Karte in den Einstellungen).
- **Die Vorschau entscheidet den Weg**: `POST /api/journal/:id/revert/preview` nimmt das Journal, wenn es geht. Sonst
  (Schranke, anderes Update; nicht bei laufender KI-Auswertung, ohne Einträge und **nie über einen Abschluss, ein
  Wiederöffnen oder ein Versanddatum**, `frozen` der Vorschau, Durchsicht von PR #442, M2: sonst umginge der Weg die
  Sperre, die einen zugestellten Stand schützt; die Ablehnung nennt die Abrechnungen mit Objekt und Jahr,
  `frozenLabels`, und „Wieder öffnen“) sucht
  `snapshotFallback` in index.ts eine Sicherung, deren **jüngste Gruppe** dieselbe ist (Kennung und Zeitpunkt) wie die
  letzte des gewünschten Stands (`mode: 'after'`: der Eintrag, `including`: die Gruppe davor), und antwortet mit ihrer
  Vorschau (`kind: 'snapshot'`, dazu `entry`, `mode` und `reasons`, die Grenzen des Journals). Eine Sicherung aus einem
  anderen Zweig der Geschichte (vor dem Einspielen eines Backups) hat dort eine andere Gruppe und passt nie.
  Zeitliche Nähe genügt bewusst nicht.
- **Vorschau einer Sicherung** (`previewSnapshot`, in `DRY_RUN_ROUTES`): geprüft an einer Kopie
  (`mietfuchs.sqlite.vorschau-<id>`, danach weg, Reste räumt `cleanRestoreLeftovers`) mit `archiveDatabaseProblem`;
  `refusals` mit dessen Satz; `later` (Einträge seither, ohne Schranken), `frozen` (Abrechnungen, die seither
  abgeschlossen, wieder geöffnet oder mit Versanddatum versehen wurden, mit Objekt und Jahr; ihr zugestellter Stand
  verschwindet, die Zeile der Sicherung bleibt dafür der ausdrückliche Weg), `missing` (genannte Belege und Logos weder
  im Ordner noch im Papierkorb), `fromTrash`, `consents` (die Zustimmungen von jetzt als Sätze), `notes`. **Gezählt wird
  nach der Kennung** der jüngsten Gruppe der Sicherung, wenn es sie im Verlauf gibt (Durchsicht K1), sonst nach dem
  Zeitpunkt; stammt er aus der Datei, ist `later` `null` und ein Satz sagt vorsichtshalber, dass sich Abschlüsse nicht
  sicher ausschließen lassen. `snapshotLastGroup` sieht vorher nach, ob die Datei besteht (K2: SQLite legte sonst eine
  leere mit dem Namen einer Sicherung an). Marke über Name, Größe, Dateizeit und die neueste Gruppe.
- **Zustimmungen** beim Einspielen einer Sicherung und eines Backups wie beim Rücksprung (siehe „Backup und
  Wiederherstellen“). Vorher brachte beides eine widerrufene Bestätigung zurück (Tests vorher rot).
- **Aufräumen** (`cleanSnapshots`, im Takt der Vorversionen, nicht während eines Wiederherstellens): Je Art (vor dem
  Update, vor dem Einspielen) bleiben die drei jüngsten **und** alle aus zwölf Monaten (Aufbewahrung des Verlaufs, dessen
  ältere Einträge auf die Sicherung vor dem Update verweisen; drei, damit eine Installation ohne Updates ihre letzten
  Rückwege behält). Die Datei der offenen Merkdatei bleibt immer. Nur Dateien nach den Mustern, nie Ordner.
- **Einspielen** siehe „Automatische Vorversionen“: dieselbe Route für alle Arten, mit Marke, Schranke
  `priorVersion` („Sicherung eingespielt“). Ist die Quelle selbst `….vor-restore`, wird sie dabei mit Datum
  beiseitegelegt und bleibt in der Zeitachse.

## Der Umstieg aus der db.json

[changeover.ts](changeover.ts): Beim ersten Start wandert die `db.json` ohne Zutun in die Datenbank:
erkennen, **prüfen bevor irgendetwas geschrieben wird**, in `mietfuchs.sqlite.umstieg` schreiben,
importieren, nachrechnen, erst dann per `rename` aktivieren. Danach heißt die Datei
**`db.json.abgeloest`** (der Rückweg, unter einem unmissverständlichen Namen);
`umstieg-protokoll.txt` nennt, was übernommen wurde.

- **Die centgenaue Regression ist die Bedingung fürs Aktivieren** ([regression.ts](regression.ts)):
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
- **[read.ts](read.ts) und [write.ts](write.ts) sind mechanisch**, eine Spalte je Feld. read.ts liest
  `ORDER BY rowid`: Bei zwei Ablesungen am selben Tag entscheidet die Reihenfolge über den Verbrauch.
  Fehlt die Zeile der Einstellungen, gelten die Vorgaben aus [../defaults.ts](../defaults.ts),
  entschieden an der **Zeile**, nie an einem Wert (ein geleertes Feld bleibt leer).
- **Der Nutzer erfährt es in der Oberfläche** (`database.changeover` in `/healthz`, Anzeige in
  client/src/components/Database.tsx): gelungen, gescheitert (mit der Zusage, dass weitergearbeitet
  wird) oder `stale` (#89: Datenbank hat Daten und daneben liegt eine `db.json`; Hinweis mit dem Weg
  übers Backup).
- **Hinweis nach einem Update** (`database.migrated`, `{ steps, backup, at }`): nennt die Sicherung
  von `backupBeforeMigrating` mit dem Rückweg aus MIGRATION.md. `null` bei neuer Datenbank, nach dem
  Umstieg und nach dem Wiederherstellen. Er übersteht einen Neustart über `sicherung-vor-update.json`
  im Datenordner ([migrationNotice.ts](migrationNotice.ts), bewusst nicht in der Datenbank) und
  verschwindet mit „Verstanden“ (`POST /api/database/migrated/seen`, Schlüssel `Name@Zeitpunkt`),
  einem eingespielten Backup oder fehlender Sicherung. Entschieden wird erst nach dem Umstieg
  (`noteAfterChangeover`).
