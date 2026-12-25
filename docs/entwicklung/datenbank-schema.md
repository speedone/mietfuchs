# Datenbank: Schema, Migrationen, Repository

Hintergrund und Entscheidungen zu `server/src/db/`. Verbindliche Regeln stehen in `server/src/db/CLAUDE.md` und `.claude/rules/`.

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
  Beschreibung in [../CLAUDE.md](../../server/src/CLAUDE.md) unter „Kaution“.
- **Kontoauszug** (#188): sechs Tabellen in Schritt 0102, ohne Objektbezug (ein Konto empfängt Mieten mehrerer Häuser):
  `bank_accounts` (`kind` `mixed` Voreinstellung, `rental` nur mit `rental_confirmed_at`), `bank_imports` (ein Auszug, nicht
  eine Datei; eindeutig je Konto, Prüfsumme und Zeitraum), `bank_days` (Tagessummen laut Auszug, private eingeschlossen),
  `bank_transactions` (nur Umsätze der Vermietung bzw. jeder auf einem Mietkonto), `bank_transaction_links` (genau ein
  Ziel, Zahlung oder Kautionsbuchung, je Ziel höchstens ein Link, **kein Betrag**) und `tenancy_payers`. Konto und Import
  kaskadieren auf Tage, Umsätze und Links; mit der Zahlung fällt nur der Link, der Umsatz ist dann wieder offen.
  Indizes: `bank_transactions(account_id, booking_date)` und `(fingerprint)` für den Abgleich, `tenancy_payers(iban)`
  und `bank_transaction_links(transaction_id)` für Vorschlag und Summe je Umsatz. Beschreibung in
  [../CLAUDE.md](../../server/src/CLAUDE.md) unter „Kontoauszug“. Schritt 0110 fügt `bank_transactions.answer_tenancy_id` und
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
  und schreibt [rentIncreases.ts](../../server/src/db/rentIncreases.ts), nur Zeilen; Regeln, Marken und Übernahme in die Staffel stehen in
  ../rentIncreaseSave.ts, die Routen in index.ts. Ein offenes Verlangen (Entwurf oder versandt ohne Antwort) sperrt den
  Wechsel der Wohnung in ein anderes Objekt (`guardUnit`). Beschreibung in [../CLAUDE.md](../../server/src/CLAUDE.md) unter „Mieterhöhung“.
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
- **Bezugszähler und Rest** (#98, `cost_item_meter_rest` mit `_units`, `_behind`, `_subs`, [meterRest.ts](../../server/src/db/meterRest.ts)): eine Zeile
  je Position nach Verbrauch, `null` der Listen `unitIds` und `behindMeterIds` heißt `unit_ids_all`/`behind_all` ohne Zeilen.
  Zähler sind `RESTRICT`, das Repository sagt vorher mit einem Satz (409), welche Position einen Zähler braucht; ein Zähler
  mit Wohnung wird nur über die Wohnung gelöscht, auch dort die Sperre. `meters.scope` ist nur `common` oder `NULL`. Das Ziel
  einer Zielgruppe trägt seine Wohnungen als JSON (`target_unit_ids`); beim Löschen einer Wohnung nimmt
  `dropUnitFromMeterRest` sie heraus, eine leere Gruppe geht an den Vermieter (sonst scheiterte jedes spätere Speichern
  der Position an der Prüfung); die Löschfrage zählt diese Angaben mit (`meterRestUnitLinks`). Eine Wohnung, die im Rest
  oder in der Gruppe eines Zwischenzählers steht, wechselt das Objekt nicht (`guardUnit`, `meterRestUnitRefs`). Die zwei Schritte 0085 (Tabellen, Spalte) und 0086 (Bedingungen an
  `meters`, Neubau) sind getrennt, weil drizzle-kit eine neue Spalte samt Bedingung in einem Schritt falsch umbaut. Schritt 0087 nimmt den Rest-Schlüssel
  `standard` („tragen Sie (wie bisher)“ mit Zwischenzähler) in die Bedingung auf (Neubau von `cost_item_meter_rest`).
- **Zimmer einer Wohnung** (#573, [rooms.ts](../../server/src/db/rooms.ts)): `units.parent_unit_id` verweist auf die Wohnung, in der die Einheit als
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
  [../CLAUDE.md](../../server/src/CLAUDE.md) unter „Zähler“.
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
- **Zeilen zu einem Abschluss** (#699 `settlement_dispatches`, #1016 `settlement_objections`): `closingRef()` gibt der Tabelle vier Verweise (gültiger und
  früherer Abschluss, je Objekt und Heizperiode), `closingCheck()` verlangt genau einen. Beim Wiederöffnen hängt
  `moveClosingRows` sie um; `tenancy_id` steht ohne Fremdschlüssel. Siehe zeitraum-fristen.md, „Versand je Mieter“ und „Einwendungen“.
- **Der eingefrorene Berechnungsstand bleibt JSON**: ein Archivstück, das wortgleich bleiben soll,
  auch wenn spätere Versionen anders rechnen. Seit #415 trägt er auch das Anschreiben (`letters`).
- **Formatkennung im Stand** (#759, [../frozenStand.ts](../../server/src/frozenStand.ts)): Beim Abschließen (auch Wiederabschließen,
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
- **Übernommene Stufe** (#762, Schritt 0112, `tenancy_letter_taken_steps`, [letters.ts](../../server/src/db/letters.ts)): je Mietverhältnis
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
  „für alle Objekte“; Wohnung CASCADE, Gerät SET NULL; Meldung oder Schaden `damage_id` seit #1224 ohne Fremdschlüssel,
  `detachDamages` leert ihn, `reminderViolations` prüft das Objekt). Wandern mit Backup und Vorversion, stehen in Journal und
  Rücksprung; der eingefrorene Eingang, der Validator und der Umstieg kennen sie nicht.
- **Gespeicherte Ansichten der Berichte** (#1147, Schritt 0164): `report_views`, installationsweit, die Auswahl als JSON (`settings`) und
  bewusst ohne Fremdschlüssel auf die Objekte: Ein gelöschtes nennt die Ansicht beim Öffnen. Doppelte Namen prüft
  [reportViews.ts](../../server/src/db/reportViews.ts) ohne Groß und Klein. Journal (Bereich `settings`), Rücksprung, Backup und Vorversion kennen
  sie; der eingefrorene Eingang, der Validator und der Umstieg nicht.
- **Arbeiten** (#801, Schritt 0120, [works.ts](../../server/src/db/works.ts)): `works` (Objekt RESTRICT, Wohnung CASCADE, `guardUnit`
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
- **Texte des Schreibens zur Mieterhöhung** (#793, Schritt 0126, [rentLetterTexts.ts](../../server/src/db/rentLetterTexts.ts)): zwei
  Tabellen wie die Texte des Anschreibens, `rent_letter_texts` (Art und Baustein als Schlüssel) und
  `property_rent_letter_texts` (Objekt CASCADE, Art und Baustein), CHECK auf die Arten `comparison`/`index` und die fünf
  Bausteine. Im Journal Bereich `units` wie `rent_increases`; Backup und Vorversionen tragen
  sie als Teil der Datei, Umstieg und Validator kennen sie nicht (die alte `db.json` hatte keine).
- **Unterlagen** (#802, Schritte 0124 und 0125, [folders.ts](../../server/src/db/folders.ts), [serials.ts](../../server/src/db/serials.ts)): 0124 legt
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
- **Umsatzsteuer** (#316, Schritte 0129 und 0130, [vatData.ts](../../server/src/db/vatData.ts), [issuedInvoices.ts](../../server/src/db/issuedInvoices.ts)): 0129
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
- **Aufrechnung im Anschreiben** (#1013, Schritt 0145, [letterOffsets.ts](../../server/src/db/letterOffsets.ts)): `tenancy_letter_offsets`
  (Mietverhältnis und Dokument, eine Zeile heißt gewählt, mit `benefits_confirmed_on`, dem Tag der Bestätigung zu
  Bürgergeld und Sozialhilfe; CASCADE mit dem Mietverhältnis) und `letter_offset_payments`
  (je gebundener Zahlung Mietverhältnis und Dokument, CASCADE mit Zahlung und Mietverhältnis), dazu
  `payments.designated_component` (NULL oder `baseRent`) und der Baustein `creditOffset` in den drei CHECK-Listen der
  Anschreiben. Keine Datenanweisung: ohne Zeile keine Aufrechnung, alles wie vorher. Journal (Beschriftungen in
  client/src/journalView.ts), Rücksprung (Schritt „Anschreiben an einen Mieter“ wählt sie manchmal, „Abrechnung 2021 mit
  Aufrechnung abschließen“ bucht sicher; der Lauf mit Abschluss prüft beide Tabellen und die Spalte), Backup und
  Vorversion nehmen die Tabellen mit; der eingefrorene Eingang, der Validator und der Umstieg kennen sie nicht.
- **Ratenvereinbarung** (#988, Schritt 0148, [installments.ts](../../server/src/db/installments.ts)): drei neue Tabellen mit Bedingungen in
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
- **Leistungszeitraum je Zeile** (#1033, Schritt 0190): `assessment_lines.service_from` und `service_to`, nur aus einer
  E-Rechnung und nur, wenn er von dem des Belegs abweicht, so wie sie ihn nennt (auch nur eine Seite), ohne Bedingung. Dazu
  `assessments.by_payment`: Der Beleg bucht nach Zahlung statt nach Leistungszeitraum, und
  `assessments.paid_on`: das vom Nutzer angegebene Zahlungsdatum, nur mit `by_payment`. Keine Datenanweisung: Schon
  gespeicherte Belege buchen wie vorher, bis sie erneut ausgewertet werden.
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
- **Vorgaben der Anpassung der Vorauszahlung** (#947, Schritt 0142, [letters.ts](../../server/src/db/letters.ts)): zwei neue Tabellen,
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
- **Termine der Vorlage** (#1038, Schritt 0150, [letters.ts](../../server/src/db/letters.ts)): zwei neue Tabellen wie bei #947,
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
- **Texte des Anschreibens** (#415, [letters.ts](../../server/src/db/letters.ts)): eine Tabelle je Ebene, Zeilen je Baustein statt
  Spalten (alle Bausteine haben dieselbe Gestalt); die Datenbank sichert nur den Baustein, die Platzhalter prüft
  shared/letter.ts vor dem Schreiben. Der Schlüssel `doc` je Mieter nennt seit Schritt 0068 das Objekt
  (`<Objekt>:<Zeitraum>`, Datenanweisung im selben Schritt). Ein neuer Baustein erweitert die Bedingung `…_block_known` der drei
  Tabellen (Neubau, ohne Datenanweisung): `paymentPurpose` in 0094, `creditMovedOut` in 0107 (#691), `backPaymentDebit` in 0141 (#945). Siehe server/src/CLAUDE.md.
- **[schema.test.ts](../../server/test/schema.test.ts)** hält Schema und `shared/types.ts` zur
  Übersetzungszeit zusammen (die Typen bleiben von Hand geschrieben, der Browser kennt kein Drizzle).

## Migrationen

- **Erzeugt mit `npm --prefix server run db:generate`, nie von Hand.** Ausnahme
  Datenanweisungen: Braucht eine neue Pflichtspalte Werte, wird sie zuerst ohne Pflicht erzeugt, die
  Daten werden an diesen Schritt angehängt, ein zweiter erzeugter Schritt zieht die Pflicht nach (nur
  vor der Veröffentlichung; [../../drizzle/README.md](../../server/drizzle/README.md)).
- **Datenschritte in TypeScript** (#455): Reicht SQL nicht, steht unter dem `tag` des Schrittes eine
  Funktion in [dataSteps/index.ts](../../server/src/db/dataSteps/index.ts) (`DATA_STEPS`); `applyMigrations` ruft sie nach
  den Anweisungen, vor der Marke, in derselben Transaktion (wirft sie, rollt der Schritt zurück). Eingefroren
  wie SQL: rohes SQL über `connection`, nur `import type` aus `../client.ts`, nie schema.ts, shared/ oder
  Repository (Wächter in data-steps.test.ts); nach der Veröffentlichung nie geändert
  ([../../drizzle/README.md](../../server/drizzle/README.md)).
- **Ein Schritt wird nie gelöscht und nie geändert**, ein Fehler wird mit einem neuen Schritt
  geradegerückt; ein Test hält die Marke jedes Schrittes fest (`VEROEFFENTLICHT` in server/test/migrations.test.ts).
  **Ein neuer Schritt bekommt seine Marke im selben PR**: Ohne sie ist der Test rot und nennt die fertige Zeile (bis
  zum 27.11.2026 übersprang er Schritte ohne Marke still, 14 veröffentlichte fehlten).
- Für die Programmdatei bettet [scripts/embed-migrations.mjs](../../scripts/embed-migrations.mjs)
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
  selben Stichtag gilt der letzte (Regel einmal in [../schedule.ts](../../server/src/schedule.ts)); die
  Jahreskorrektur eines Kalenderobjekts braucht eine vierstellige Jahreszahl. **Ausnahme
  Personenstaffel**: Die erste Stufe gilt ab Einzug, „es gilt der letzte“ verschöbe dort
  Personentage; `straightenPersonHistory` zieht deshalb den Stichtag der ersten Stufe auf den Einzug
  vor (rechnend geprüft in schedule.test.ts).
- **Merkmale der Wohnung** (#1156, Schritt 0163, [unitFeatures.ts](../../server/src/db/unitFeatures.ts)): Tabelle `unit_features`
  (Einheit CASCADE, Schlüssel aus Einheit und Begriff), kein eigenes Verzeichnis der Begriffe: Ein Begriff besteht, solange ihn
  eine Wohnung trägt, die Startliste liegt nur im Client. Dieselben sind sie ohne Groß- und Kleinschreibung und überzählige
  Leerzeichen; das Repository setzt beim Schreiben die Schreibweise der ersten Verwendung über alle Objekte. Umbenennen und
  Löschen ist je eine Gruppe im Journal. Der eingefrorene Eingang (`SnapshotUnit`) kennt sie nicht.
- **Kauf am Objekt** (#1148, Schritt 0174): `purchase_price_cents`, `purchase_costs_cents`, `rented_purchase_price_cents` an `properties`,
  alle leer heißt nicht eingetragen, ohne Bedingung wie Schritt 0122 (die Grenzen und „vermieteter Teil höchstens der ganze Kaufpreis“
  prüft `mergeProperty`). Nicht zu verwechseln mit `building_acquisition_cost_cents`: Das ist nur das Gebäude, für die 15-%-Grenze.
  Der eingefrorene Eingang kennt sie nicht; gelesen werden sie nur vom Bericht „Rendite und Geldfluss“.
- **Marktlokation** (#1263, Schritt 0181): `meters.market_location`, nur bei Strom (`mergeMarketLocation`), ohne Bedingung und ohne
  Eindeutigkeit: HT und NT teilen eine, und eine unstimmige Nummer ist nur ein Hinweis (shared/marketLocation.ts). Der Zählerwechsel ist
  eine Ablesung am selben Zähler, deshalb bleibt sie von selbst.
- **Zwei Tarife** (#1023, Schritt 0189): `meters.two_tariffs` (1 oder NULL), `readings.low_value` und `readings.old_end_low_value`. `value` und
  `old_end_value` sind immer die **Summe** aus HT und NT, die neuen Spalten der Teil NT; so liest die Verteilung nur die Summe, und
  eingefrorene Stände bleiben, wie sie sind. Wann beide Stände Pflicht sind, prüft `guardTariffs` mit shared/tariffs.ts (die Regel hängt am Zähler
  und an den übrigen Ablesungen, also keine Prüfbedingung).
- **Darlehen** (#1148, Schritt 0178): `loans` trägt **keine** `property_id`, denn ein Darlehen reicht über Objekte. `loan_splits` sind die Stufen
  „gültig ab“ (NULL nur bei der ersten), `loan_parts` ihre Teile in Euro des ursprünglichen Betrags (NULL: das ganze Darlehen); der Rest
  „privat oder nicht zugeordnet“ wird gerechnet, nie gespeichert. `loan_terms` (Konditionen), `loan_years` (Jahreswerte der Bank, NULL
  ist nicht 0), `loan_repayments` (Sondertilgung, Tilgungszuschuss, Ablösung) und `loan_files` (Belege aus `uploads/`, ohne Fremdschlüssel wie
  `cost_items.invoice_file`) hängen mit CASCADE daran. Objekt und Wohnung eines Teils sind RESTRICT: Ein Objekt mit Darlehen lässt sich
  nicht löschen, eine Wohnung nicht verschieben; beim Löschen einer Wohnung fällt ihr Teil ans Objekt (`releaseLoanUnit`). „Teile höchstens
  der Darlehensbetrag“ und „Wohnung gehört zum Objekt des Teils“ prüfen `splitProblem` und `loanViolations`, auch beim Wiederherstellen.
  Geld fließt nur bei einer Sondertilgung (`extra`); eine Ablösung (`payoff`) zahlt das neue Darlehen, das `new_loan_id` freiwillig nennt
  (SET NULL). Der Darlehensbetrag gilt für alle Jahre: Eine Aufstockung ist deshalb ein zweites Darlehen, danach fragt nur das Fenster.
  `first_payment_on` (erste volle Rate) liest nur die Schätzung; `payment_cents` ist bei `linear` die feste Tilgung ohne Zinsen.
  Drei geleerte Jahreswerte entfernen die Zeile in `loan_years`, der Auszug in `loan_files` bleibt.
  Das Darlehen steht nicht in `readStock`; Steuerübersicht, Abrechnung und Mietkonto lesen es nicht (darlehen-waechter.test.ts). Die Suche findet es über Bezeichnung und Bank, nicht über die IBAN.
- **Zuordnung zur Finanzierung** (#1148, Schritt 0179, [itemFinancing.ts](../../server/src/db/itemFinancing.ts)): `cost_item_financing`,
  höchstens eine Zeile je Kostenposition: `interest` (enthält die Zinsen von `loan_id`), `other` (Darlehen freiwillig) oder `none`. Keine Zeile
  heißt: Die Beschreibung entscheidet. Beide Verweise CASCADE; beim Löschen des Darlehens leert `removeLoan` vorher den Verweis bei `other`.
  Eigene Route und Antwort (`GET /api/item-financing`), nicht an `CostItem` und nicht in `readStock`: Nur der Bericht liest sie.
- **Runde einer Mieterhöhung** (#1154, Schritt 0165, [rentIncreaseRounds.ts](../../server/src/db/rentIncreaseRounds.ts)): zwei neue
  Tabellen, die Zugehörigkeit mit dem Schreiben als Schlüssel (beide Seiten CASCADE). Keine Spalte an `rent_increases`: Angehängt
  verlöre sie das `ON DELETE`. Siehe [mieterhoehung.md](mieterhoehung.md).
- **Fehler der Datenbank werden übersetzt** ([errors.ts](../../server/src/db/errors.ts)): Drizzles Meldung enthält SQL
  **samt Werten des Nutzers**; `databaseProblem` nimmt die innerste Meldung von SQLite und macht aus
  FOREIGN KEY, UNIQUE, CHECK, NOT NULL einen deutschen Satz. Verletzte Zusicherung = 400,
  Schreibschutz und volle Platte = 503. Angeschlossen in der Fehlerbehandlung von index.ts, ein Test
  über eine echte Route hält das fest.
