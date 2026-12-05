# Umsatzsteuer Stufe 0 und Stufe 1: Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stufe 0 bringt verhaltensneutral Texte und drei reine Bausteine auf `main`; Stufe 1 lässt einen Vermieter mit Laden, Praxis oder Büro mit Option die Betriebskostenabrechnung 2026 netto umlegen und als Rechnung und E-Rechnung (EN 16931, CII) ausstellen, ohne dass ein Vermieter ohne Umsatzsteuer eine Zahl anders sieht.

**Architecture:** Eine Auflösung (`vatTreatmentAt`, shared/vat.ts) macht aus Art der Einheit, Steuerstaffel des Mietverhältnisses und Vermieterstatus die Behandlung je Monat; der Schnappschuss reicht sie als Monatsliste herein. Verteilt wird weiter brutto nach Hare, die enthaltene Steuer innerhalb der Anteile (`distributeWithinShares`); was der Mieter trägt, steht in genau einem Feld `Statement.charge`, das alle Leser nehmen. Die Rechnung entsteht beim oder nach dem Abschluss aus einem Rechnungsmodell, aus dem CII-XML, lesbare PDF und Druck stammen; das Archiv `issued_invoices` ist nur anfügbar und gegen Rücksprung und Einspielen gesperrt (Muster `LOCKED_TABLES`).

**Tech Stack:** Node 24 (TS ohne Build), Express 5, SQLite/Drizzle, React 19, Vite, vitest, node:test, fast-xml-parser (Lesen), pdf-lib (Client), yazl (ZIP im Server).

**Spec:** [docs/superpowers/specs/2026-11-29-umsatzsteuer-design.md](../specs/2026-11-29-umsatzsteuer-design.md), **siebte Fassung vom 06.12.2026** (Quellen im Original 17.3, Durchsicht dieses Plans 17.4). Abschnitte 0.1, 0.2, 0.3, 2.3, 2.9, 3, 5, 6, 7, 8, 9, 15, 16, 17.3. Schnittstelle zu 0.22: [2026-12-05-unterlagen-archivieren-wartung.md](2026-12-05-unterlagen-archivieren-wartung.md) (liegt im Zweig `spec-archiv`).

## Global Constraints

- **Wer keine Umsatzsteuer hat, merkt nichts**: Voreinstellungen `Unit.kind = null`, `Tenancy.vat` leer, Status `none` ergeben das bisherige Verhalten. Golden-Tests (settlement-golden, period-golden, heating-golden, heating-period-golden, db-golden, die Steuer-Golden über `server/testing/taxGolden.ts` in `calc-steuer-*.test.ts`) bleiben centgenau grün, ihre `expected.json` werden **nie** neu erzeugt.
- Ab Stufe 1 läuft `server/test/vat-neutral.test.ts` in jedem PR des Sammelzweigs (Task S1-1.1): bisherige Felder wert- und centgleich zu `main`, neue nur additiv (I5).
- Geld in Cent als Integer; Steuer kaufmännisch gerundet, **einmal je Rechnung und Satz** (6.1 Nr. 4); Steuer je Monat und Bestandteil (5.4).
- Datum in UTC, inklusive Grenzen; Monat `JJJJ-MM`, Tag `JJJJ-MM-TT`; Wechsel der Behandlung **nach Monaten** mit `monthShare` im angebrochenen Monat (2.3, Auslegung).
- Kein Steuersatz als Eingabe: Satz aus dem Register je Monat (`ustg.standard-rate`, neu `ustg.reduced-rate`), über `/api/law-overrides` nicht überschreibbar (Stelle 61).
- Stufenregel 0.3: Eine Stelle, die Stufe 1 nicht trennt, rechnet brutto wie heute oder zeigt `vat.not-yet` mit Betrag. Keine Frage, deren Antwort Stufe 1 nicht verarbeitet (kein Stellplatz-Fragenbaum, keine Teiloption, kein Vorwegabzug, keine Absicht im Leerstand).
- Formatwechsel nur in Stufe 1: eingefrorener Stand Format 2 mit `firstStep`, Abrechnungs-JSON `version` 2, neue CSV-Spalten nur am Ende (5.8).
- Jede neue Tabelle zieht mit: `migrations.test.ts` (`VEROEFFENTLICHT`-Marke), api-umzug `LAST_STEP_INDEX`/`undoLastStep`, db/journal.ts `TABLE_KINDS`, client/src/journalView.ts `FIELD_LABELS`/`TABLE_FIELD_LABELS`, schema.test.ts, Backup, Validator (server/src/legacy/validate.ts), `crossPropertyViolations`, Umzug einer Wohnung.
- Server-Importe mit `.ts`, `import type`, kein `enum`; Bezeichner englisch, Kommentare, Texte, Testnamen, Commits deutsch; Oberfläche siezen; **kein Geviertstrich**; keine fremden Softwarenamen; Auswahltexte kurz.
- **Jede Rechtsaussage in einem Oberflächentext** (Lexikon, Anleitung, Hinweis, Hilfetext einer Frage, Druck, Frist) nennt im Plan ihre Quelle als „Quelle:“ mit Registerparameter (`ustg.*`, `bgb.*`) oder Abschnitt der Spezifikation, und der Text selbst trägt die Fundstelle (`norm` bzw. Klammer). Zulässig ist nur, was Tabelle 2.9 der sechsten Fassung als Gesetz, Verwaltung oder Rechtsprechung im Original führt; nichts, was 17.3 „nicht belegt“ nennt (Anlage V 2026, BGH VIII ZR 78/05 und VIII ZR 251/05 im amtlichen Text, EuGH C-332/14). Texte sagen „Mietfuchs rechnet mit Ihren Angaben und ersetzt keine Steuerberatung“ an Frage 2 und an jeder Steuerstelle.
- `npm run typecheck` vor jedem Commit; nur gezielte Tests; jeder Serverstart mit `NKA_DATA_DIR`=Wegwerf, `CI=1`, `NKA_UPDATE_URL=http://127.0.0.1:9`, `NKA_HOST=127.0.0.1`.
- Commits deutsch, `Refs #316` (Art der Einheit zusätzlich `Refs #697`), nie `Fixes`; letzte Zeile `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Bestand mit Option, der heute brutto erfasst ist** (238,00 € als Vorauszahlung): Setzt der Vermieter „zuzüglich Umsatzsteuer“, darf weder das Mietkonto noch eine abgeschlossene Abrechnung eine andere Zahl zeigen; erst nach bestätigtem Umstieg rechnet Mietfuchs netto. → Test in Task S1-4.4 („Umstieg der Staffeln lässt Salden des Mietkontos gleich“).
2. **Wiederöffnen nach ausgestellter Rechnung, Rücksprung im Verlauf, älteres Backup**: Der nächste Abschluss desselben Mieters und Zeitraums ist eine Berichtigung (Art `K`, Bezug), auch wenn der Abschluss per Rücksprung verschwand; das Archiv verliert keine Zeile. → Tests in Task S1-7.2.
3. **Position ohne Angabe zur enthaltenen Steuer** (auch Brennstofflieferung, Vorratsschicht, Gebühr der Gemeinde): Abschluss gesperrt mit Position und Mieter in der 409, „trotz Warnungen abschließen“ hebt das nicht auf; im Objekt ohne Mieter mit Umsatzsteuer keine Sperre. → Tests in Task S1-6a.3 und PR S1-6d.
4. **Mieter mit Umsatzsteuer und Teilzahlungen über den Jahreswechsel** (50,00 € und 9,50 € getrennt, Rücknahme einer Zahlung): Tilgung brutto wie heute, Steuer im Gezahlten kumulativ, Summe eines voll bezahlten Monats = Steuer des Solls. → Test in Task S1-5.1 (I6 mit Zufallsbestand).
5. **Abrechnungszeitraum über den Jahreswechsel und Satzwechsel im Zeitraum** (07/2026 bis 06/2027; 2020 mit 16 %): Rechnung mit zwei Sätzen, E-Rechnung, sobald ein Monat sie verlangt; Aufteilen und Rhythmuswechsel teilen die Steuer ohne Restcent-Verlust (I8). → Tests in Task S1-4.3 und S1-6a.1 (G3).
6. **Kleine Beträge und Teiljahre** (101 Cent, f = 1/2; Vorauszahlungen teils offen): keine negative Vorsteuer, nur vereinnahmte Vorauszahlungen abgesetzt. → Tests in Task S1-6a.1 (E22, E24).

---

## Abgleich mit `origin/main` (e7e6db04, 05.12.2026)

### Einhängepunkte aus 6.4, heute

Alle unten genannten Dateien und Funktionen bestehen auf `origin/main`; abweichend nur, was in der rechten Spalte steht.

| Spec 6.4 | heute | Abweichung |
| --- | --- | --- |
| shared/law/ustg.ts `ustgStandardRate` | :32, `checkOnly: true` | daneben `ustgGasHeatNetworkRate`, `ustgSmallBusiness`, **`ustgInvoiceRetentionYears`** (neu, #802) |
| shared/vat.ts | fehlt | entsteht in S0-4 |
| shared/monthRate.ts `monthSoll` | :108 | `MonthSoll` hat seit #829 fünf Bestandteile (`parkingRent` neu) |
| server/src/calc.ts `computePrepaymentCents` | :1229 | |
| server/src/rentAllocation.ts `allocateRentPayments`, `claimOf` | :228, :138 | Tilgung kennt `caretakerOffset` (#830) |
| calc.ts `rentLedger` | :1652 | |
| server/src/ledgerStatements.ts, server/src/markPaid.ts `planMarkPaid` | :105 | |
| calc.ts `computeSettlement`, `distributeCents`, `distributeLaborCents` | :4082, :3630, :3665 | einziger Aufrufer von `distributeLaborCents` calc.ts:7953 |
| calc.ts `prepaymentOverridden` | :2352 ff. | |
| calc.ts `taxReport`, `receivedIncome`, `splitForTax`, `taxUsage` | :2193, :2027, :3133, :3116 | |
| calc.ts `isGarageLike` | :4251 (innere Funktion in `computeSettlement`) | |
| server/src/taxOverview.ts, server/src/taxReceipts.ts | vorhanden | |
| server/src/settlementClaims.ts `balancesIn`, `closedBalancesOf`, `settlementLedgerOf`, `openSettlementsOf` | :96, :113, :166, :219 | |
| server/src/settlementDiff.ts `deviation` | **heißt `compareWithFrozen`** (:78), Ergebnis `SettlementDeviation[]` | |
| client/src/settlementReminder.ts, client/src/closedStand.ts, client/src/despiteErrors.ts | vorhanden | |
| server/src/bank/match.ts `lookupTenancy`, `suggest`, `suggestWithSettlement`; importSuggest.ts, linkPlan.ts, settlementMatch.ts | :151, :225, :232 | |
| server/src/bookingPlan.ts, server/src/db/booking.ts, server/src/db/periodChange.ts, server/src/serviceSplit.ts | vorhanden | |
| server/src/invoiceAmounts.ts `vatRatePercent`, `vatExplainsGap` | `vatExplainsGap` :100; **`vatRatePercent` ist kein Export**, sondern ein Feld von `RawExtraction` (:52), das `normalizeAmounts` verwirft | KI erst Stufe 2 |
| server/src/eInvoice/ `readEInvoice`, `readModel`, `toRawExtraction`, `vatGroups` | `readEInvoice` liegt in **eInvoice/index.ts** (:70), `readModel` read.ts:253, `checkEInvoice` check.ts:71, Typen in shared/types.ts (`EInvoice` :4384) | Modell kennt **kein** BT-22, BT-32, BT-24, BT-120 (S0-3 ergänzt) |
| client/src/eInvoicePdf.ts, client/src/eInvoiceView.ts | vorhanden, pdf-lib nur im Client | |
| server/src/fuel.ts, fuelStock.ts, db/fuel.ts, db/fuelStock.ts, db/separateSettlement.ts, db/heatingSettlements.ts | vorhanden | |
| server/src/settlementExport.ts | `EXPORT_VERSION = 1` (:27) | |
| server/src/tenantOverview.ts `OVERVIEW_CSV_HEADER` | :239, 27 Spalten | |
| server/src/frozenStand.ts `FROZEN_FORMATS` | :45, `FROZEN_FORMAT = 1` (:34) | |
| shared/settlementTotals.ts, shared/letter.ts, client/src/letterView.ts | vorhanden | |
| server/src/upcomingDeadlines.ts, shared/deadlines.ts | vorhanden; `calendarUid` :203 (iCal schon da) | |
| server/src/rentIncrease.ts, shared/deposit.ts (`depositLimit` :82), client/src/depositLetter.ts | vorhanden | **shared/depositLetter.ts gibt es nicht** (Stelle 57): client/src/depositLetter.ts |
| Dokumentenablage (16.1) | **schon auf `main`** (#824): Tabelle `documents` mit `issued_invoice_number`, `locked_until`/`lock_rule`, Arten `rechnung`, `e-rechnung`, `dauerrechnung` in CHECK und `DOCUMENT_KINDS`; Sperre `retentionLock`, `LOCKED_TABLES = ['documents']`, `keepLocked` in server/src/retention.ts | Stufe 1 legt **keine** Ablage an, sondern schreibt hinein |

### Was die Spezifikation anders annimmt als der Code

- **Stelle 62**: `LetterField` (Platzhalter) steht in keiner CHECK-Liste; nur `LETTER_BLOCKS` (schema.ts:160). Neue Platzhalter brauchen keine Migration.
- **Stellplatz am Mietverhältnis** (#829, `Tenancy.parking`/`parkingRents`, Bestandteil `parkingRent`) ist nach der Spezifikation gekommen; in Stufe 1 trägt `parkingRent` beim Mieter mit Option Steuer wie jeder Bestandteil, der Stellplatz-Fragenbaum (Stufe 2) muss `parking: 'separate'` als „Mieter hat eine Wohnung bei Ihnen“ lesen.
- **Hauswarttätigkeiten** (#830): Vergütungen tilgen als `caretakerOffset`; `vatInPaid` behandelt sie wie Zahlungen (die Miete gilt als gezahlt).
- **Schlüssel „nach Anzahl der Geräte“** (#840) ist da: Stelle 72 ist für Stufe 1 schon gedeckt, weil `distributeWithinShares` hinter jedem Schlüssel greift.
- **Golden C2** braucht den Vorwegabzug (Stufe 2), steht aber in 0.2 Nr. 10 unter Stufe 1: siehe Entscheidung E3.
- **Sechste Fassung, Folgen für diesen Plan**: Steuer der Nachzahlung im Zeitraum der Zahlung (2.3, E16); Restrechnung als dritter Weg, aber nicht in Stufe 1 (15.14, E17); Dauerrechnung ab 2027 nur unter § 27 Abs. 38 Nr. 2 (15.9, E18); Abrechnungsfrist Gewerbe angemessen, regelmäßig zwölf Monate, ohne Ausschluss (Stelle 35, E19); keine Vorwegabzug-Frage bei der Grundsteuer (Abschnitt 4, Stufe 2, E20); JStG 2026 vor dem Merge gegenlesen (2.10 Nr. 8, S1-10).
- **Mieterhöhung, Kautionsgrenze, § 35a, verbilligte Vermietung, Zeile 26** an der Art stehen in Schritt 1 (Abschnitt 9), laut 0.2 aber in Stufe 2. Dieser Plan nimmt davon nur einen kleinen Wächter in Stufe 1 (E26: Mieterhöhung nach § 558, § 35a-Bescheinigung und Kautionsgrenze schalten bei gewählter Art Gewerbe, Stellplatz, Lager ab); verbilligte Vermietung und Zeile 26 bleiben Stufe 2.
- **S0-3 ist schon umgesetzt** (Zweig `feat/ust-cii-schreiber`, 58d08b87): `seller.id` (BT-29), `vatId` (BT-31), `taxNumber` (BT-32), `dueDate`, `paymentTerms`; geprüft werden BR-09, BR-11, BR-16, BR-CO-10/13/14/15/16/18/25/26, BR-S-02/08/09, BR-E-02/08/09/10. Der Plantext unten folgt dem Zweig.

## Entscheidungen im Plan

- **E1 Typen zuerst, Felder später**: S0-4 legt die Steuertypen in shared/types.ts als eigenständige Typen an, ohne sie an `Unit`/`Tenancy` zu hängen. Grund: `vatTreatmentAt` braucht Typen, ein Feld ohne Speicher wäre eine Lüge.
- **E2 Tabellen nur, was Stufe 1 liest**: `vat_payments`, `vat_other_turnover`, `tenancy_invoices`, `Unit.vatIntent`, Spalten `cash`/`period` am Status kommen in Stufe 2. Grund: Stufenregel 0.3 Nr. 2 und die vor dem Merge neu erzeugte Kette.
- **E3 Golden C2 und die Vorsteuerseite von C4 nach Stufe 2**; Stufe 1 prüft C1, C1b, C3, C4 (nur netto umgelegt 250,00), C5, C6, D, G1, G3, G4, G4b. Grund: Vorwegabzug und Vorsteuer nach Fläche sind Stufe 2.
- **E4 Frage 3 hat in Stufe 1 zwei Antworten** („Ja, bestätigt am“ · „Nein oder weiß nicht“); „Nur in einem Teil der Räume“ kommt mit der Teiloption (Stufe 2). `VatConfirmation.answer` kennt `'partial'` schon (Typ), der Server nimmt es in Stufe 1 nicht an.
- **E5 Art der Einheit am Monatsersten** für die Behandlung eines Monats. Grund: Teilleistung je Monat (Rz. 24); ein Umbau mitten im Monat ist der Ausnahmefall G2 (Stufe 2).
- **E6 Status `regular` aus der Option**: Speichert ein Mietverhältnis `opted` ab Monat M und gilt am 01. M kein Status, schreibt derselbe Aufruf `{ from: M-01, status: 'regular' }` (Frage 5 „entfällt“); ist dort `smallBusiness`, antwortet die Route 409 mit dem Satz aus Abschnitt 4 Zeile 5. Hat das Objekt `ownVatEntity`, gilt und entsteht die Stufe am Objekt (`property_vat_status`), nicht in den Einstellungen.
- **E7 E-Rechnung immer bei Option über 250 € brutto (BT-112)**, auch wo § 27 Abs. 38 noch eine sonstige Rechnung erlaubt. Grund: EN 16931 ist immer zulässig (UStAE 14.1 Abs. 11 Satz 3), jeder Unternehmer muss seit 2025 empfangen können ([BMF-FAQ] Frage 12); eine Regel statt einer Datumsweiche. Bis 250 € sonstige Rechnung. Der Mieter mit Option gilt als im Inland ansässig (er nutzt die Räume im Inland unternehmerisch).
- **E8 Rechnungsmodell im Archiv, Dateien in der Ablage**: `issued_invoices.model` hält das Rechnungsmodell als JSON (Fingerabdruck SHA-256 darüber); die XML liegt als Dokument `e-rechnung`, die lesbare PDF als Dokument `rechnung`, beide mit `issued_invoice_number` und `retentionLock`. Die PDF setzt der Client mit dem vorhandenen Weg `eInvoiceView`/`eInvoicePdf` aus dem zurückgelesenen XML und legt sie ab; die ZIP-Route packt beides mit yazl. Grund: ein PDF-Weg, keine zweite pdf-lib im Server (0.22 Task 5 bringt sie mit, Stufe 1 hängt nicht daran). Ausnahme Kleinbetrag bis 250 € brutto (keine XML): Der Client setzt die PDF aus dem `InvoiceModel` (`GET /api/invoices/:number/model`) mit demselben Seitenbau.
- **E9 `issued_invoices` in `LOCKED_TABLES`** mit `locked_until = retentionLock(issuedOn)`; Rücksprung und Einspielen stellen Zeilen wieder her (`keepLocked`). Grund: Mechanismus besteht, das Archiv muss 8 Jahre halten.
- **E10 Wiederöffnen nach Rücknahme erlaubt, Berichtigung nicht** (geändert nach der Durchsicht, Spec 6.3 Nr. 2, 6.6, G4 siebte Fassung): Wiederöffnen läuft immer. Schließt der Vermieter neu ab, stellt `issueInvoice` für einen Mieter mit `endReason: 'withdrawn'` ohne `consentOn` keine Berichtigung `K` aus; die alte Rechnung bleibt maßgeblich, das Statement zeigt `vat.option-withdrawn`, das Archiv bleibt unverändert. Grund: Die Korrektur eines anderen Mieters (W1) darf nicht an der Zustimmung des Finanzamts zum Laden hängen.
- **E11 vat-neutral gegen eine Fixture vom Abzweig**: Ein Test kann `main` nicht zur Laufzeit rechnen. S1-1.1 erzeugt einmal am Abzweigpunkt `server/test/fixtures/vat-neutral/*.json` aus allen Golden-Beständen (Abrechnung, Mietkonto, Steuer, beide Exporte, eingefrorener Stand); der Test vergleicht danach mit entfernten neuen Pfaden. Ausdrücklich erlaubte Wertänderungen: Abrechnungs-JSON `version` 1→2, `mietfuchsFormat` 1→2. Bei **jedem** Umstellen des Sammelzweigs auf `main` wird die Fixture in einem eigenen Worktree von `main` neu erzeugt (`git worktree add`, dort das Skript) und mitcommittet; die Differenz zur vorigen Fixture gehört in die PR-Beschreibung.
- **E12 Kostenart „Sonstige, nur Gewerbe laut Vertrag“** verteilt nur auf Einheiten der Art `gewerbe` unter den Teilnehmern; bleibt keine, trägt der Vermieter mit Hinweis `gewerbe.only-no-unit` (warning). Grund: 15.15 „nie in der Abrechnung eines Wohnungsmieters“.
- **E13 Gebühren ohne Angabe sperren wie jede Position**: `vat.municipal-ask` ist der Hinweis am Formular (Müllabfuhr, Straßenreinigung, Niederschlagswasser, Wasser/Abwasser), die Berechnung kennt dafür nur `vat.input-unknown`. Grundsteuer, „Sach- und Haftpflichtversicherung“ und Schlüssel „laut Gemeinschaftsabrechnung“ gelten ohne Angabe als 0 (6.1).
- **E14 Anschrift des Mieters**: `correspondenceAddress` des Mietverhältnisses, sonst `Property.address`; Name `tenantName`. Kein neues Feld.
- **E15 Ausgangssteuer mit dem Satz der Miete** (Klarstellung): Alle Umlagen tragen den Satz der Hauptleistung des Monats (2.3, Rz. 24; Nebenkosten teilen das Schicksal der Miete), auch wenn die Eingangsrechnung 7 % trägt; `byRate` trennt nur Satzwechsel über die Zeit (G3). Der 7-%-Satz wirkt nur auf die enthaltene Vorsteuer. So rechnet Abschnitt 3 (C1: 19 % auf 2.300,00 = 437,00, obwohl Wasser 7 % enthält); die Spezifikation sagt es nirgends ausdrücklich.
- **E16 Steuer der Nachzahlung hängt an der Zahlung** (Spec 2.3 sechste Fassung, UStAE 17.1 Abs. 2 Satz 4 mit BFH XI R 4/17): Stufe 1 hat keine Steuerseite, speichert aber nirgends ein „Steuerdatum = Datum der Abrechnung“. Jede Zahlung oder Verrechnung auf den Saldo einer Abrechnung bekommt ihre Steuer als Scheibe mit `paidOn` (`vatInPaid` über `charge.balance`), Raten anteilig, Guthaben ebenso mit dem Tag der Auszahlung. Grund: Stufe 2 summiert dann nur nach `paidOn`, für Soll- und Ist-Versteuerer gleich.
- **E17 Restrechnung nicht in Stufe 1** (Spec 15.14): `PrepaymentInvoicedStep.answer` bleibt `'yes' | 'no' | 'unknown'`, bei „Ja“ immer Endrechnung mit Absetzung (BT-113/BT-22, geduldet bis 30.06.2030, [BMF-E26] Rn. 3). Grund: Die Restrechnung muss ein eigenes Dokument neben der Abrechnung sein und gibt es bei Guthaben nicht; die Wahl kommt mit Stufe 3.
- **E18 Keine Dauerrechnung in Stufe 1, Hinweis an Frage 10** (Spec 15.9): Der Hilfetext von Frage 10 sagt, dass nur ein unbedingter Steuerausweis zählt und ein Vertrag ab 2027 bei E-Rechnungspflicht nur unter § 27 Abs. 38 Nr. 2 genügt. Die Bestätigung „Vorjahresumsatz höchstens 800.000 €“ am Vermieterstatus gehört zu Stufe 2 und wird hier nicht angelegt (E2).
- **E19 Frist der Gewerbeabrechnung als Hinweis**: Demnächst fällig führt für Gewerbeeinheiten das Ende des Zeitraums plus zwölf Monate als `hint` mit dem Text aus Stelle 35, nie als `warning` oder Sperre, und ohne das Wort „Ausschlussfrist“. Grund: BGH XII ZR 22/07 Leitsatz 2 (keine Ausschlussfrist), Rn. 38 („sofern die Parteien nichts anderes vereinbart haben“).
- **E20 Vorwegabzug bei der Grundsteuer**: nicht Stufe 1; der Plan für Stufe 2 übernimmt aus Abschnitt 4, dass bei der Kostenart Grundsteuer keine Frage gestellt wird (VIII ZR 79/16). Hier nur vermerkt, damit `GEWERBE_ONLY_CATEGORY` und die Kostenarten aus S1-1.3 dafür keinen Schalter vorwegnehmen.
- **E21 Zuschlag nicht vereinbart: herausrechnen** (Spec 6.1 Nr. 3a, Fall C6): Bei `onTop` `'no'`/`'unknown'` und bei nicht bestätigtem Umstieg (`amountsBasis 'gross'`) kommt keine Steuer hinzu ([BGH-29/24] Leitsatz 1). Der Mieter trägt sein Kostenbrutto wie bisher (`costsCents = totalShareCents`), die Steuer je Satz ist round(x × r / (100 + r)) (UStAE 10.1 Abs. 3 Satz 4), die Rechnung weist sie als enthalten aus, Hinweis `vat.not-agreed` beziffert. I2 gilt nur bei `onTop 'yes'`; hier gilt brutto = Σ Anteile.
- **E22 Nur vereinnahmte Vorauszahlungen absetzen** (Spec 6.1 Nr. 5, § 14 Abs. 5 Satz 2 „vereinnahmten“): Bei `invoiced` werden `prepayment.netCents`/`vatCents` aus den gezahlten Scheiben (`vatInPaid`) gebildet, nicht aus dem Soll; offenes Soll wird nicht abgesetzt, Hinweis `vat.prepayment-unpaid` mit Betrag. Der zivilrechtliche Saldo (`balanceCents`) rechnet wie heute. **Entscheidung beim Bau von S1-3 (06.12.):** `charge.balance` bleibt der zivilrechtliche Saldo über das ganze Soll, die Rechnung nennt den Zahlbetrag eigens. Invarianten: I4a `charge.balance.grossCents = prepaymentCents − costsCents`; I4b `charge.prepayment.grossCents + charge.prepayment.openGrossCents = prepaymentCents`; in der Rechnung `payable = costsCents − prepayment.grossCents` (offenes Soll steht dort als noch zu zahlen, nicht als abgesetzt).
- **E23 Status in zwei Tabellen**: `vat_status(from PK, status)` für die Einstellungen und `property_vat_status(property_id → properties CASCADE, from, status, PK(property_id, from))` für Objekte mit `ownVatEntity`. Grund: SQLite behandelt `NULL` in einem Primärschlüssel nicht als gleich; zwei Stufen der Einstellungen mit gleichem `from` wären sonst möglich.
- **E24 Rundung der Teilung nach Spec 6.1 Nr. 3 (siebte Fassung)**: steuerpflichtig brutto = round(f × Σ Anteile), steuerfrei = Rest, zugeordnete Vorsteuer = min(round(f × Σ Steuer darin), steuerpflichtig brutto), netto = steuerpflichtig brutto − Vorsteuer; netto je Satz über `largestRemainder` nach den Monatsgewichten.
- **E25 Sätze der Knöpfe aus dem Register**: „19 % herausrechnen“ und „7 %“ heißen nach `ustgStandardRate`/`ustgReducedRate` am Rechnungsdatum, sonst am Ende des Leistungszeitraums der Position (2020-08: „16 %“ und „5 %“).
- **E26 Kleiner Wächter für Gewerbe in Stufe 1**: Bei gewählter Art Gewerbe, Stellplatz oder Lager zeigt die Mieterhöhung (§ 558) den Zustand „gilt nicht für diese Einheit“ mit Satz „Die Regeln zur Mieterhöhung gelten nur für Wohnraum (§ 578 BGB).“ (Spec Stelle 12), die § 35a-Bescheinigung entfällt mit „Für Gewerbe gibt es keine Bescheinigung nach § 35a EStG.“ (Stelle 52), die Kautionsgrenze mit „Die Grenze von drei Monatsmieten gilt nur für Wohnraum (§ 551, § 578 BGB).“ (Stelle 35). Ohne gewählte Art alles wie heute.
- **E27 Getrennte Heizkostenabrechnung als eigene Rechnung `H`**: eigene Nummer (Art `H`), eigene E-Rechnung, Frage 10 eigens für die Heizvorauszahlung (`prepaymentInvoiced` mit `scope: 'heating'`), Berichtigung `K` mit Bezug auf die `H`-Nummer (Spec 0.2 Nr. 6, 5.6).
- **E28 Kennung des Vermieters in BT-29**: `seller.id` ist die Steuernummer, ohne sie das Objekt-Kurzzeichen; BT-31 die USt-IdNr., BT-32 die Steuernummer. So genügt eine Rechnung mit nur Steuernummer BR-CO-26 (BT-29) und BR-S-02/BR-E-02 (BT-32).

## Gemeinsame Schnittstellen

In shared/types.ts (S0-4), an Unit/Tenancy/Settings/Property gehängt erst in S1-1 bzw. S1-4:

```ts
export type UnitKind = 'wohnung' | 'gewerbe' | 'stellplatz' | 'lager'
export type UnitKindChange = { from: string; kind: UnitKind }                       // ab Tag
export type VatTreatmentKind = 'exempt' | 'parking' | 'opted'
export type VatOnTop = 'yes' | 'no' | 'unknown'
export type VatEndReason = 'usageLeft' | 'withdrawn' | 'contractEnd'
export type TenancyVatStep = { from: string; treatment: VatTreatmentKind; onTop: VatOnTop; amountsBasis: 'gross' | 'net'; optedAreaM2: number | null; endReason: VatEndReason | null; consentOn: string | null } // from: Monat; amountsBasis 'gross' = Umstieg nicht bestätigt (E21)
export type VatConfirmation = { year: number; answer: 'yes' | 'partial' | 'no'; areaM2: number | null; confirmedOn: string }
export type LandlordVatStatus = 'none' | 'smallBusiness' | 'regular'
export type LandlordVatStep = { from: string; status: LandlordVatStatus }          // ab Tag
export type PrepaymentInvoicedStep = { from: string; scope: 'operating' | 'heating'; answer: 'yes' | 'no' | 'unknown' } // ab Monat; scope nach E27
export type VatFallback = 'status-missing' | 'option-small-business' | 'option-on-home' | 'option-refused'
export type MonthVat = { month: string; taxable: boolean; rate: number; share: number; onTop: VatOnTop; fallback: VatFallback | null; wouldBeRate: number }
export type VatByRate = { rate: number; netCents: number; vatCents: number }
export type StatementCharge = {
  costsCents: number; netCents: number; exemptCents: number; outputVatCents: number; assignedInputVatCents: number
  byRate: VatByRate[]
  prepayment: { grossCents: number; netCents: number; vatCents: number; invoiced: boolean }
  balance: { grossCents: number; netCents: number; vatCents: number }
}
export type InvoiceKind = 'B' | 'H' | 'D' | 'K'
export type StatementInvoice = { number: string; kind: InvoiceKind; issuedAt: string; corrects: string | null; eInvoiceFile: string | null }
```

`share` ist in Stufe 1 immer 1 (Teiloption Stufe 2), `wouldBeRate` der Satz, den der Monat ohne Rückfall hätte (für bezifferte Hinweise). `assignedInputVatCents` ist zusätzlich zur Gestalt in 5.5 (additiv), weil Rechenweg und I2 die zugeordnete Vorsteuer nennen.

---

## Stufe 0: einzelne PRs gegen `main`, ohne Migration, verhaltensneutral

Jeder PR: Golden in allen Feldern gleich, kein Nutzer sieht Neues außer den Texten aus S0-1; Durchsicht mit frischem Kontext vor dem PR.

### PR S0-1: Texte zur E-Rechnung 2026 und zum Ende der Option

**Files:**
- Modify: `shared/glossary.ts` (neu `eInvoice2026`, `optionEnd`), `shared/guides.ts` (neue Anleitung `mixedUseHouse`; Lücken-Eintrag in der Anleitung zur Garage und in `mixedUseHouse`)
- Test: `client/src/helpView.test.ts`, `client/src/pages/Hilfe.test.tsx`, `server/test/anrede.test.ts`, `server/test/geviertstrich.test.ts` (laufen nur mit)

- [ ] **Step 1: Failing test** in helpView.test.ts „Lexikon E-Rechnung 2026 nennt Termine, Frist und Duldung mit Quelle“: Eintrag `eInvoice2026` (`topic: 'tax'`) enthält `'31.12.2026'`, `'30.06.2027'`, `'§ 26a Abs. 2 Nr. 1'`, `'nicht im Gesetz'`, `'Voranmeldung'`, `'25.000 €'` und den Satz „Mietfuchs rechnet mit Ihren Angaben und ersetzt keine Steuerberatung.“; `norm` enthält `'§ 27 Abs. 38'` und `'§ 14 Abs. 2 Satz 2'`; Satz zur Dauerrechnung ab 2027 mit `'§ 27 Abs. 38 Nr. 2'` und `'UStAE 14.1 Abs. 19 Satz 4'`. Quelle: Spec 0.1 (Tabelle mit neuer Zeile ab 01.01.2027), 2.4, 15.9; Duldung [BMF-FAQ] Frage 11 als „nicht im Gesetz“. Zweiter Test „Lexikon Option beenden trennt Rücknahme und Wegfall“: `optionEnd` enthält `'§ 14c Abs. 1 Satz 2'`, `'§ 14c Abs. 1 Satz 3'`, `'Zustimmung'` (Quelle: Spec 2.3, 15.16). Dritter: `relatedGuides('mixedUseHouse')` ist nicht leer, Abschnitt `luecken` nennt „Mietfuchs rechnet noch keine Umsatzsteuer“.
- [ ] **Step 2:** `npm --prefix client test -- helpView` → FAIL.
- [ ] **Step 3:** Einträge schreiben, Inhalt aus 0.1 (Tabelle der Termine), 0.2 Stufe 0, 15.16 (Tabelle der drei Gründe, ohne Mietfuchs-Bedienung, die es noch nicht gibt), Anleitung „gemischt genutztes Haus“ nach #697 Punkt 4 (Flächen erfassen, Gewerbe heute als Wohnung mit eigenen Positionen, was Mietfuchs ab dem Release „Gewerbe und Umsatzsteuer“ kann, ohne Datum).
- [ ] **Step 4:** helpView, Hilfe, anrede, geviertstrich → PASS; `npm run typecheck`.
- [ ] **Step 5:** Commit „Lexikon: E-Rechnung für die Abrechnung 2026 und Ende der Option, Anleitung gemischt genutztes Haus (Refs #316, Refs #697)“; CHANGELOG „Hinzugefügt“.

### PR S0-2: `distributeWithinShares`

**Files:**
- Modify: `server/src/calc.ts` (`distributeLaborCents` wird Aufruf der neuen Funktion; Aufrufer :7953 unverändert)
- Test: `server/test/calc.test.ts`

**Interfaces:**
- Produces: `export function distributeWithinShares(partCents: number, totalCents: number, recipients: Recipient[], shares: number[]): { cents: number[]; exact: number[] }` in calc.ts. Bei `totalCents < 0` Spiegelbild (Vorzeichen von Teil und Anteilen umkehren, rechnen, zurückdrehen), sonst Rumpf von `distributeLaborCents`. `distributeLaborCents` bleibt als `export const distributeLaborCents = distributeWithinShares`.

- [ ] **Step 1: Failing tests** „Steuer innerhalb der Anteile: Restcent an den Laden (Fall C3)“: Empfänger `{key:'laden',raw:13333.2}`, `{key:'w1',raw:10666.56}`, `{key:'w2',raw:9333.24}`, `shares = distributeCents(33333, r)` ist `[13333, 10667, 9333]`, `distributeWithinShares(5322, 33333, r, shares).cents` ist `[2129, 1703, 1490]`, `exact` gerundet auf 4 Stellen `[2128.8, 1703.04, 1490.16]`. „Gutschrift spiegelbildlich“: dieselben Zahlen negativ ergeben `[-2129, -1703, -1490]`. „gleich wie der Lohnanteil“: 2.000 Zufallsfälle (fester Startwert) mit positiven Beträgen ergeben dasselbe wie eine im Test gehaltene Kopie des bisherigen Rumpfs.
- [ ] **Step 2:** `npm --prefix server test -- --test-name-pattern "Steuer innerhalb|Gutschrift spiegelbildlich|gleich wie der Lohnanteil"` → FAIL.
- [ ] **Step 3:** umsetzen wie oben.
- [ ] **Step 4:** calc.test.ts ganz, settlement-golden → PASS; typecheck.
- [ ] **Step 5:** Commit „Verteilung: Teilbetrag innerhalb der Anteile allgemein, auch für Gutschriften (Refs #316)“.

### PR S0-3: CII-Schreiber mit Gegenprobe

**Files:**
- Create: `server/src/eInvoice/write.ts`
- Modify: `server/src/eInvoice/read.ts` (liest zusätzlich BT-22, BT-24, BT-32, BT-120), `shared/types.ts` (`EInvoice`, `EInvoiceVatGroup` additiv), Test-Literale, die `EInvoice` bauen
- Test: `server/test/e-invoice-write.test.ts` (neu), `server/test/e-invoice.test.ts`, `client/src/eInvoiceView.test.ts`

**Interfaces:**
- Produces (shared/types.ts, additiv): `EInvoice.sellerTaxNumber: string | null` (BT-32), `EInvoice.notes: string[]` (BT-22), `EInvoice.specificationId: string | null` (BT-24), `EInvoiceVatGroup.exemptionReason: string | null` (BT-120).
- Produces (write.ts):
  ```ts
  export type CiiLine = { id: string; name: string; netCents: number; vat: { category: 'S' | 'E'; rateBasisPoints: number } }
  export type CiiVatGroup = { category: 'S' | 'E'; rateBasisPoints: number; basisCents: number; taxCents: number; exemptionReason: string | null }
  export type CiiInvoice = {
    typeCode: '380' | '381' | '384'; number: string; issueDate: string
    seller: { name: string; address: EInvoiceAddress; id: string | null /* BT-29 */; vatId: string | null /* BT-31 */; taxNumber: string | null /* BT-32 */ }
    buyer: { name: string; address: EInvoiceAddress }
    periodStart: string; periodEnd: string
    precedingInvoice: { number: string; date: string } | null
    dueDate: string | null; paymentTerms: string | null   // BT-9, BT-20 (BR-CO-25)
    notes: string[]; lines: CiiLine[]; vatGroups: CiiVatGroup[]
    totals: { lineNet: number; taxExclusive: number; tax: number; taxInclusive: number; prepaid: number; payable: number }
    iban: string | null
  }
  export const EN16931_SPEC_ID = 'urn:cen.eu:en16931:2017'
  export function en16931Violations(inv: CiiInvoice): string[]   // BR-09, BR-11, BR-16, BR-CO-10/13/14/15/16/18/25, BR-CO-26 (BT-29 oder BT-31), BR-S-02 und BR-E-02 (BT-31 oder BT-32; BT-63 nicht verwendet), BR-S-08/09, BR-E-08/09/10
  export function writeCii(inv: CiiInvoice): string             // wirft bei Verstößen
  ```
- [ ] **Step 1: Failing tests** in e-invoice-write.test.ts:
  - „E-Rechnung schreiben: Gegenprobe mit dem eigenen Leser (Fall C1)“: `CiiInvoice` mit Nummer `HS4K-B-2026-M7K3-20270115093012`, je Kostenposition eine Zeile S 19 % mit Netto aus C1 (Grundsteuer 50000, Versicherung 40000, Hauswart 80000, Wasser 20000, Müll 20000, Fettabscheider 20000), `vatGroups` eine Gruppe S 1900 Basis 230000 Steuer 43700 (E15) → `readModel(writeCii(x), 'cii')` hat `number`, `issueDate`, `typeCode '380'`, `sellerTaxNumber`, `notes`, `specificationId === EN16931_SPEC_ID`, `lines`, `vatGroups`, `totals.taxInclusive === 273700`, `totals.prepaid === 285600`, `totals.payable === -11900`; `checkEInvoice(...)` ohne `refused`.
  - „E-Rechnung schreiben: steuerfreier Teil mit Befreiungsgrund“ (G1): Gruppe E mit `exemptionReason 'Steuerfrei nach § 4 Nr. 12 UStG'` wird gelesen.
  - „E-Rechnung schreiben: Berichtigung 384 mit Bezug“: `precedingInvoice` kommt als `{ number, date }` zurück.
  - „Geschäftsregeln: jede Regel einzeln verletzt“: je Regel eine verfälschte Kopie, `en16931Violations` enthält genau die Kennung (`'BR-CO-16'` usw.).
  - „Sonderzeichen im Namen“ (`&`, `<`, Umlaute) übersteht die Gegenprobe.
  - „Geschäftsregeln: nur Steuernummer“: `seller = { id: '12/345/67890', vatId: null, taxNumber: '12/345/67890' }` → `[]`; dasselbe mit `id: null` → `['BR-CO-26']`; „USt-IdNr. genügt für BR-CO-26 und BR-S-02“ (`id`, `taxNumber` null).
  - Folgeaufgabe in S1-7.1: Anschrift in Zeilen, PLZ, Ort, Land (Voreinstellung `DE`) zerlegen, damit BR-08 bis BR-11 aus echten Daten halten; BR-09/BR-11 prüft der Schreiber schon.
- [ ] **Step 2:** `npm --prefix server test -- --test-name-pattern "E-Rechnung schreiben|Geschäftsregeln"` → FAIL.
- [ ] **Step 3:** Leser erweitern (bestehende Tests grün, neue Felder in KoSIT-Fixtures stichprobenartig geprüft), Schreiber als Zeichenkettenbau mit Escape, Namensräume `rsm`, `ram`, `udt` wie in `server/testing/eInvoiceXml.ts`; Beträge mit zwei Stellen, Satz als `19.00`.
- [ ] **Step 4:** e-invoice, e-invoice-write, eInvoiceView (Client) → PASS; typecheck.
- [ ] **Step 5:** Commit „E-Rechnung: Schreiber für EN 16931 in CII, mit eigenem Leser gegengeprüft (Refs #316)“. Im PR die Prüfung der C1-Datei mit dem öffentlichen Prüfwerkzeug vermerken (BR-CO-16 mit negativem BT-115; lehnt es ab, steht der Befund im PR und S1-7 nimmt 381).

### PR S0-4: `vatTreatmentAt` ohne Aufrufer

**Files:**
- Create: `shared/vat.ts`
- Modify: `shared/types.ts` (Typen aus „Gemeinsame Schnittstellen“, ohne Felder an Unit/Tenancy)
- Test: `server/test/vat.test.ts` (neu)

**Interfaces:**
- Produces:
  ```ts
  export type VatTenancyInput = { vat?: readonly TenancyVatStep[]; vatConfirmations?: readonly VatConfirmation[] }
  export function vatStepAt(steps: readonly TenancyVatStep[] | undefined, month: string): TenancyVatStep | null
  export function vatTreatmentAt(t: VatTenancyInput, unitKind: UnitKind | null, status: LandlordVatStatus, month: string): MonthVat
  ```
  Regeln (5.3): keine Stufe oder `exempt` → steuerfrei ohne Rückfall; `parking`/`opted` bei `none` → `status-missing`; `opted` bei `smallBusiness` → `option-small-business`; `parking` bei `smallBusiness` → steuerfrei ohne Rückfall; `opted` an Art ≠ `gewerbe` (auch `null`) → `option-on-home`; Bestätigung des Jahres `no` → `option-refused`; fehlt die des Jahres, gilt die letzte frühere, fehlt jede, steuerpflichtig. Satz `valueAt(ustgStandardRate, month + '-01')`.
- [ ] **Step 1: Failing tests** „Behandlung: Laden mit Option ist steuerpflichtig zu 19 %“ (`{taxable:true, rate:19, share:1, onTop:'yes', fallback:null}`); je Zeile der Tabelle 5.3 ein Test mit `taxable:false` und dem `fallback`, `wouldBeRate: 19`; „Option ab Juli“: Stufen `[{from:'2026-07', treatment:'opted'…}]` → `'2026-06'` steuerfrei, `'2026-07'` steuerpflichtig; „Satz 2020“: `'2020-07'` → `rate 16`, `'2021-01'` → 19; „Bestätigung fehlt: Vorjahr gilt“; „Bestätigung Nein“.
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; typecheck.
- [ ] **Step 5:** Commit „Umsatzsteuer: Behandlung je Monat als reine Regel, noch ohne Aufrufer (Refs #316)“.

---

## Stufe 1: Sammelzweig `feat/umsatzsteuer-1`

**Ablauf.** Zweig von `main` **nach** 0.22 PR 1 (Unterlagen-Datenmodell; Migrationsnummern danach) und nach allen Stufe-0-PRs. Je Schritt ein PR gegen den Sammelzweig in der Reihenfolge unten, mit Durchsicht (frischer Kontext, Befunde mit vorher rotem Test) und `Refs #316`. Jeder PR erzeugt seine Schema-Schritte mit `db:generate` (laufende Kette); beim Umstellen auf `main` nur Nummernkonflikte lösen. Vor dem Merge nach `main` (S1-10) werden die Schema-Schritte einmal neu erzeugt. Termin: gemergt bis 28.02.2027, Release bis 15.03.2027.

Golden-Bestände für Umsatzsteuer: `server/testing/vatCases.ts` (Fälle aus Abschnitt 3, über die Typen des Modells gebaut), Test `server/test/vat-golden.test.ts`. Erwartungen sind die Zahlen aus Abschnitt 3, von Hand, nie aus dem Code.

### PR S1-1 (Schritt 1): Art der Einheit, Gewerbe ohne Wohnraumnormen, Wächter

#### Task S1-1.1: vat-neutral-Wächter

**Files:**
- Create: `server/scripts/vat-neutral-fixture.mjs`, `server/test/fixtures/vat-neutral/` (erzeugt), `server/test/vat-neutral.test.ts`, `server/testing/vatNeutral.ts`
- Test: `server/test/vat-neutral.test.ts`

**Interfaces:**
- Produces: `neutralProjection(stock: string): NeutralResult` (rechnet je Golden-Bestand und für den Bestand des Praxislaufs `computeSettlement`, `rentLedger`, `taxReport`, `settlementExportJson`, `settlementExportCsv`, Ergebnis je Mieter CSV, gestempelten Stand, dazu `settlementClaims`/`openSettlementsOf`, `upcomingDeadlines` mit festem `today`, die Briefe aus shared/letter.ts, `suggestWithSettlement` und `compareWithFrozen` gegen einen Stand der Fassung 1) und `stripVatPaths(r: NeutralResult): NeutralResult` (entfernt `statements[].charge`, `statements[].invoice`, `rows[].inputVatCents`, `letters.*.adjustment.basis`, Mietkonto `sollVatCents`/`paidVatCents`, Steuer `vatNotYet`, Spalten der CSV nach Spalte 27, setzt `version` und `mietfuchsFormat` auf den Wert der Fixture).
- [ ] **Step 1:** Skript auf dem Abzweigpunkt ausführen (`node server/scripts/vat-neutral-fixture.mjs`), Fixtures committen. Test „vat-neutral: jeder Golden-Bestand rechnet wie main“ (je Bestand ein `test`), dazu „vat-neutral: charge entspricht den alten Feldern“ (ab S1-6a aktiv, bis dahin `todo`): `costsCents === totalShareCents`, `balance.grossCents === balanceCents`, alle Steuerfelder 0, `prepayment.invoiced === false`.
- [ ] **Step 2:** `npm --prefix server test -- --test-name-pattern "vat-neutral"` → PASS (Grundlinie).
- [ ] **Step 3:** Commit „Umsatzsteuer: Wächter, dass ein Bestand ohne Umsatzsteuer wie main rechnet (Refs #316)“.

#### Task S1-1.2: `Unit.kind` als Staffel ab Tag

**Files:**
- Modify: `server/src/db/schema.ts` (Spalte `units.kind` nullable mit CHECK, Tabelle `unit_kind_changes(unit_id → units CASCADE, from, kind, PK(unit_id, from))`), Migration per `db:generate`, `shared/types.ts` (`Unit.kind?: UnitKind | null`, `Unit.kindChanges?: UnitKindChange[]`), db/read.ts, Repository, Validator, Backup, alle Mitzieh-Stellen
- Create: `shared/unitKind.ts`
- Modify: `client/src/unitForm.ts`, `client/src/pages/Stammdaten.tsx`, `server/src/snapshot.ts` (`SnapshotUnit` um `kind`, `kindChanges`), calc.ts `isGarageLike`
- Test: `server/test/unitKind.test.ts` (neu), `server/test/api-stammdaten-art.test.ts` (neu), `client/src/unitForm.test.ts`, schema/migrations/api-umzug/journal-Tests

**Interfaces:**
- Produces: `kindAt(u: Pick<Unit, 'kind' | 'kindChanges' | 'parentUnitId'>, day: string, parent?: Pick<Unit, 'kind' | 'kindChanges'>): UnitKind | null` (Zimmer erbt die Wohnung, Stelle 50), `isNonResidential(kind: UnitKind | null): boolean` (`gewerbe`, `stellplatz`, `lager`), `garageLike(kind: UnitKind | null, presumed: boolean): boolean` (`null` → Vermutung, sonst `stellplatz`/`lager`), `UNIT_KIND_LABELS: Record<UnitKind, string>` = Wohnung · Gewerbe (Laden, Praxis, Büro) · Stellplatz oder Garage · Lager oder Keller.
- [ ] **Step 1: Failing tests:** „Art: nicht gewählt bleibt null und rechnet mit der Vermutung“ (Einheit „Garage 1“ mit 0 m² bleibt in `garageLikeUnitIds`); „Art Wohnung schaltet die Vermutung ab“; „Art ab Tag: Umbau zum 01.09.“ (`kindAt` am 31.08. `gewerbe`, am 01.09. `wohnung`); „Zimmer erbt die Art der Wohnung“; API: PUT Einheit mit `kind: 'gewerbe'` speichert, GET liefert es, Rücksprung entfernt es, Backup alter Form ohne Spalte liest `null`; Client „Auswahl Art zeigt das Gespeicherte“ (jsdom, Wert `''` = „nicht gewählt“ steht in den Optionen), „bei Gewerbe heißt die Fläche Nutzfläche, Personen entfallen“.
- [ ] **Step 2:** gezielt → FAIL.
- [ ] **Step 3:** umsetzen; das Formular zeigt die Frage „Was ist diese Einheit?“ ohne Voreinstellung, auch bei neuen Einheiten (`null`, Spec Abschnitt 4 siebte Fassung); Garagenvermutung und `outsideHeating` bleiben unverändert. Test dazu: „neue Einheit ohne Wahl ist null, Garage 1 bleibt vermutet“.
- [ ] **Step 4:** gezielt + settlement-golden, db-golden, vat-neutral → PASS; typecheck.
- [ ] **Step 5:** Commit „Einheit: Art als Staffel ab Tag, ohne Wahl wie bisher (Refs #316, Refs #697)“.

#### Task S1-1.3: Gewerbe ohne Wohnraumnormen und Positionen nur für Gewerbe

**Files:**
- Modify: `shared/letter.ts` (Bausteine `adjustSuggestion`/`adjustCustom` ohne „gemäß § 560 Abs. 4 BGB“ bei Gewerbe: „nach Ihrem Vertrag“), Mieterhöhung (`rentIncrease`-Zustand), § 35a-Bescheinigung, `depositLimit` (E26), `shared/period.ts` bzw. Aufrufer von `settlementDeadline` (keine Ausschlussfrist bei Gewerbe), `server/src/upcomingDeadlines.ts`, calc.ts (Fristtexte § 556 Abs. 3 nur für Wohnraum; Kostenart nach E12; BetrKV-Hinweise #258 entfallen für Gewerbeeinheiten), `shared/categories.ts` (`'Sonstige, nur Gewerbe laut Vertrag'`, `GEWERBE_ONLY_CATEGORY`), `shared/glossary.ts`
- Test: `server/test/letter.test.ts`, `server/test/deadlines.test.ts`, `server/test/fristen-cockpit.test.ts`, `server/test/calc.test.ts`, `server/test/vat-golden.test.ts` (neu, Fall D), `server/testing/vatCases.ts` (neu)

**Interfaces:**
- Consumes: S1-1.2 `kindAt`.
- Produces: `vatCases.ts` mit `caseC(options: { option: boolean; prepaymentInvoiced?: 'yes' | 'no'; c5?: boolean; optionFrom?: string }): Db`, `caseG3(): Db`, `caseG4(): Db`, `caseB(): Db` (alle über `emptyDb`, `tenancy`).
- [ ] **Step 1: Failing tests:** „Fall D: Laden ohne Option zahlt 104,00 € nach“ (Laden `balanceCents === -10400`, W1 `-5280`, W2 `3380`, Summe der Anteile 600300); „Anschreiben an Gewerbe ohne § 560“ (Text enthält „nach Ihrem Vertrag“, nicht „§ 560“); „Wohnung behält § 560“; „Frist an Gewerbe: angemessen, ohne Ausschluss“ (E19; Demnächst fällig nennt für den Laden als `hint` mit Datum 31.12.2027 „Abrechnung in angemessener Frist, in der Regel bis zwölf Monate nach Ende des Zeitraums, sofern Ihr Vertrag nichts anderes sagt; danach kann der Mieter die Vorauszahlungen einbehalten, Nachforderungen bleiben möglich (BGH XII ZR 22/07)“, Text ohne „Ausschlussfrist“; für W1 den 31.12.2027 wie heute; Quelle: Spec Stelle 35, 2.9); „Lexikon Abrechnungsfrist Gewerbe“ (`norm` enthält `'BGH XII ZR 22/07'`, `'§ 578 BGB'`); „Position nur für Gewerbe trifft nur den Laden“ (C5-Position 119000 nur beim Laden, W1/W2 ohne Zeile); „Hilfetext der Kostenart nur Gewerbe“ (nennt „nach Ihrem Vertrag“, Verwaltung als Beispiel mit „(BGH XII ZR 22/07)“; Quelle: Spec 15.15); „ohne Gewerbeeinheit trägt der Vermieter“ (Hinweis `gewerbe.only-no-unit`); E26: „Mieterhöhung bei Gewerbe gilt nicht für diese Einheit“ (Zustand und Satz mit „§ 578 BGB“; Quelle: Spec Stelle 12), „§ 35a-Bescheinigung entfällt bei Gewerbe“ (Stelle 52), „keine Kautionsgrenze bei Gewerbe“ (`depositLimit` ohne Warnung, Satz mit „§ 551“; Stelle 35), je mit Gegenprobe „Art nicht gewählt: wie heute“.
- [ ] **Step 2-4:** FAIL → umsetzen → PASS, dazu settlement-golden, period-golden, letter-design, vat-neutral; typecheck.
- [ ] **Step 5:** Commit „Gewerbe: Anschreiben und Fristen ohne Wohnraumnormen, Positionen nur für Gewerbe (Refs #316, Refs #697)“.

PR S1-1 schließen: server/src/CLAUDE.md (Abschnitt Objekte: Art der Einheit), db/CLAUDE.md (Schritt), CHANGELOG, Durchsicht (Daten: Migration, Rücksprung, Backup, Umzug), `Refs #316 Refs #697`.

### PR S1-3 (Schritt 3): Regeln in shared/

#### Task S1-3.1: Register und Soll mit Steuer

**Files:**
- Modify: `shared/law/ustg.ts` (`ustgStandardRate` ohne `checkOnly`; neu `ustgReducedRate` 7 %, 01.07.-31.12.2020 5 %, Fundstelle § 12 Abs. 2 und § 28 Abs. 2 a. F. am Original lesen), Liste der nicht überschreibbaren Parameter für `/api/law-overrides`, `shared/monthRate.ts`, `shared/vat.ts`
- Test: `server/test/law-history.test.ts`, `server/test/law-literals.test.ts`, `server/test/law-release.test.ts`, `server/test/vat.test.ts`, `server/test/monthRate.test.ts` (falls fehlend neu)

**Interfaces:**
- Produces:
  ```ts
  export type MonthSollVat = { gross: MonthSoll; vat: MonthSoll }
  export function monthSollWithVat(t: Parameters<typeof monthSoll>[0], month: string, vat: MonthVat | null): MonthSollVat
  // monthSoll(t, month, vat?) === monthSollWithVat(t, month, vat ?? null).gross
  export function vatOfRate(rateCents: number, v: MonthVat): { grossCents: number; vatCents: number }
  ```
  `onTop 'yes'`: brutto = Rate + round(Rate × Satz / 100); sonst brutto = Rate, Steuer round(Rate × Satz / (100 + Satz)); steuerfrei: Steuer 0. Alle fünf Bestandteile.
- [ ] **Step 1: Failing tests:** „Soll Fall B: 50,00 zuzüglich Steuer“ (`parkingRent`/`baseRent` 5000 → brutto 5950, Steuer 950); „Soll B2: 50,00 enthalten“ (5000, Steuer 798); „Soll Laden C“ (Kaltmiete 150000 + 28500, Vorauszahlung 20000 + 3800, Summe brutto 202300); „angebrochener Monat: erst Rate nach Tagen, dann Steuer“; „ohne Behandlung unverändert“ (Zufallsbestand: `monthSoll(t, m)` gleich wie vorher); Register: „Regelsatz ist nicht überschreibbar“ (PUT `/api/law-overrides` mit `ustg.standard-rate` → 400), `ustg.reduced-rate` 2020-08 → 5, 2021 → 7.
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; law-*, invoiceAmounts-Tests unverändert grün (dort weiter `valueAt`); typecheck.
- [ ] **Step 5:** Commit „Umsatzsteuer: Sätze im Register, Soll je Bestandteil mit Steuer (Refs #316)“.

#### Task S1-3.2: Steuer im Gezahlten, `charge`, Rechnungsnummer

**Files:**
- Modify: `shared/vat.ts`, `shared/types.ts` (`Statement.charge?: StatementCharge`, `Statement.invoice?: StatementInvoice`)
- Create: `shared/invoiceNumber.ts`
- Test: `server/test/vat.test.ts`, `server/test/invoiceNumber.test.ts` (neu)

**Interfaces:**
- Produces:
  ```ts
  export type PaidSlice = { paidOn: string; month: string | null; component: string; cents: number }
  export function vatInPaid(slices: readonly PaidSlice[], soll: ReadonlyMap<string, MonthSollVat>): (PaidSlice & { vatCents: number })[]
  export function monthWeights(t: { start: string; end: string | null }, from: string, to: string): { month: string; weight: number }[]   // monthShare days/of
  export function chargeOf(st: Pick<Statement, 'totalShareCents' | 'prepaymentCents' | 'balanceCents'> & { charge?: StatementCharge }): StatementCharge
  export function eInvoiceDue(charge: StatementCharge, taxable: boolean, smallBusiness: boolean): boolean  // E7: taxable && !smallBusiness && Summe brutto > 25000
  // shared/invoiceNumber.ts
  export const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ23456789'
  export function newCode(taken: ReadonlySet<string>, random: () => number): string        // 4 Zeichen
  export function invoiceNumber(p: { propertyCode: string; kind: InvoiceKind; period: string; tenancyCode: string; at: string /* ISO, UTC */ }): string
  export function nextFreeNumber(p: Parameters<typeof invoiceNumber>[0], taken: ReadonlySet<string>): string  // nächste Sekunde
  ```
  `vatInPaid`: je Monat und Bestandteil kumulativ: nach Gezahltem p Steuer round(p × Steuer / Brutto), Scheibe = Differenz; `month === null` oder Bestandteil ohne Soll: 0. Für den Saldo einer Abrechnung (E16) ist der Schlüssel `settlement:<Zeitraum>` mit Soll `charge.balance` (brutto und Steuer, beim Guthaben negativ), dieselbe Rechnung.
- [ ] **Step 1: Failing tests:** „Steuer im Gezahlten #769“ (Scheiben 5000 und 950 für `'2026-03'`/`parkingRent`, Soll 5950/950 → `vatCents` 798 und 152); „Rücknahme einer Zahlung nimmt ihre Steuer zurück“; „Nachzahlung C5 in zwei Raten“ (Soll 107100/17100, Scheiben 50000 am `'2027-04-15'` und 57100 am `'2027-05-10'` → `vatCents` 7983 und 9117, kein Wert mit dem Datum der Abrechnung; Quelle: Spec 2.3, Fall C5); „chargeOf eines alten Stands“ (`{totalShareCents: 250400, prepaymentCents: 240000, balanceCents: -10400}` → `costsCents 250400`, `balance.grossCents -10400`, Steuerfelder 0, `invoiced false`); „Gewichte: Option ab 15.“ (Monat mit 17/31); Nummer: `invoiceNumber({propertyCode:'HS4K',kind:'B',period:'2026',tenancyCode:'M7K3',at:'2027-01-15T09:30:12Z'})` = `'HS4K-B-2026-M7K3-20270115093012'`; „vergebene Nummer: nächste Sekunde“; „Kurzzeichen nur aus dem Alphabet, eindeutig“ (1.000 Ziehungen); `eInvoiceDue` bei 25000 → false, 25001 → true, bei Kleinunternehmer false.
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; typecheck.
- [ ] **Step 5:** Commit „Umsatzsteuer: Steuer im Gezahlten, ein Feld für das, was der Mieter trägt, Rechnungsnummer (Refs #316)“.

PR S1-3 schließen: Durchsicht Recht/Steuer an 5.3, 5.4, 5.6 (12 „vor Schritt 3“), CHANGELOG nichts (nicht sichtbar).

### PR S1-4 (Schritt 4): Datenmodell und Formulare

#### Task S1-4.1: Tabellen und Felder

**Files:**
- Modify: `server/src/db/schema.ts`, Migration per `db:generate`, `shared/types.ts`, db/read.ts, Repository, `server/src/legacy/validate.ts`, Backup, `server/src/retention.ts` (`LOCKED_TABLES = ['documents', 'issued_invoices']`, Teil für `issued_invoices` in `lockedRows`/`keepLocked`), snapshot.ts, alle Mitzieh-Stellen
- Test: schema, migrations, api-umzug, journal, validate, db-backup, retention, api-ruecksprung, `server/test/vat-model.test.ts` (neu)

**Interfaces:**
- Produces (Tabellen):
  - `vat_status(from PK, status CHECK)` (Einstellungen) und `property_vat_status(property_id → properties CASCADE, from, status CHECK, PK(property_id, from))` (E23).
  - Spalten `settings.tax_number`, `settings.vat_id`, `properties.tax_number`, `properties.vat_id`, `properties.own_vat_entity` (0/1), `properties.code`, `tenancies.code` (je CHECK `GLOB '[A-Z2-9][A-Z2-9][A-Z2-9][A-Z2-9]'`, eindeutig).
  - `tenancy_vat(tenancy_id → tenancies CASCADE, from, treatment, on_top, amounts_basis CHECK IN ('gross','net') DEFAULT 'gross', opted_area_m2 NULL, end_reason NULL, consent_on NULL, PK(tenancy_id, from))`; CHECK `end_reason` nur bei `exempt`, `consent_on` nur bei `withdrawn`.
  - `tenancy_vat_confirmations(tenancy_id CASCADE, year, answer, area_m2 NULL, confirmed_on, PK(tenancy_id, year))`.
  - `tenancy_prepayment_invoiced(tenancy_id CASCADE, from, scope CHECK IN ('operating','heating'), answer, PK(tenancy_id, scope, from))` (E27).
  - Spalten `cost_items.input_vat_cents` (NULL, CHECK `input_vat_cents IS NULL OR (amount_cents >= 0 AND input_vat_cents BETWEEN 0 AND amount_cents) OR (amount_cents < 0 AND input_vat_cents BETWEEN amount_cents AND 0)`), `cost_items.input_vat_by_rate` (JSON NULL), `cost_items.invoice_date` (ISO NULL).
  - `issued_invoices(number PK, kind, property_id TEXT, tenancy_id TEXT, period, plant_id NULL, issued_at, corrects NULL, reason NULL, fingerprint, model, e_invoice 0/1, locked_until, lock_rule)` **ohne Fremdschlüssel** (Muster `documents.equipment_id`), Repository ohne UPDATE und DELETE.
  - Typen: `Settings.vatStatus: LandlordVatStep[]`, `Settings.taxNumber/vatId: string | null`; `Property.vatStatus?`, `taxNumber?`, `vatId?`, `ownVatEntity?`, `code?`; `Tenancy.vat?`, `vatConfirmations?`, `prepaymentInvoiced?`, `code?`; `CostItem.inputVatCents?: number | null`, `inputVatByRate?: VatByRate[] | null`, `invoiceDate?: string | null`.
  - `SnapshotTenancy` um `vatMonths: MonthVat[]` je Monat des Zeitraums, aufgelöst im Schnappschuss mit `vatTreatmentAt` (Status: Objekt mit `ownVatEntity` → dessen Staffel, sonst Einstellungen); calc.ts liest keine Einstellungen.
- [ ] **Step 1: Failing tests** in vat-model.test.ts: „Rücksprung lässt ausgestellte Rechnungen stehen“ (Zeile in `issued_invoices`, Rücksprung über ihren Eintrag, Zeile bleibt); „Backup ohne Archiv: gesperrte Zeilen kommen mit“; „Schnappschuss löst die Staffeln auf“ (Laden mit Option ab `'2026-07'` → `vatMonths` Juni steuerfrei, Juli `taxable`); „CHECK: Steuer größer als Betrag wird abgelehnt“; „Mieterwechsel übernimmt keine Steuerangaben“ (`POST /api/tenancies/:id/change` → Nachmieter ohne `vat`, `vatConfirmations`, `prepaymentInvoiced`, Stelle 58); Validator: „unbekannte Behandlung wird abgelehnt“, „alter Bestand ohne Felder wird hingenommen“, „Σ inputVatByRate.vatCents ≠ inputVatCents wird abgelehnt“; schema.test „zwei Statusstufen der Einstellungen mit gleichem from: abgelehnt“ (E23); „Objekt mit ownVatEntity schreibt den Status am Objekt“ (E6). Sperre: Format je Tabelle in `lockedRows` (`{ documents: [...], issued_invoices: [...] }`), die alte reine Liste der Dokumente wird weiter gelesen („Vorversion mit alter Sperrliste wird eingelesen“); „Vorversion wiederherstellen behält Archivzeilen“; „Backup mit Archiv-XML und -PDF“ (Dokumente `e-rechnung`/`rechnung` kommen mit); „Einspielen in einen leeren Datenordner“ (Archiv vollständig); „Umzug einer Wohnung: Archivzeilen sind keine Verletzung“ (`crossPropertyViolations` übergeht `issued_invoices`).
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; vat-neutral, db-golden; typecheck.
- [ ] **Step 5:** Commit „Umsatzsteuer: Datenmodell, Archiv ausgestellter Rechnungen nur anfügbar und gesperrt (Refs #316)“.

#### Task S1-4.2: Mietverhältnis, Vermieter, Objekt

**Files:**
- Create: `client/src/vatForm.ts`, `client/src/components/VatTenancyFields.tsx`, `client/src/vatSettingsForm.ts`
- Modify: `client/src/pages/Stammdaten.tsx`, `client/src/pages/Einstellungen.tsx`, Objektformular, Server-Routen von Mietverhältnis, Einstellungen, Objekt (E6, Rückfrage 409 mit Liste bei Statuswechsel, der Mietverhältnisse mit Umsatzsteuer berührt), `client/src/cockpitChecks.ts` (`vat.option-unconfirmed`)
- Test: `client/src/vatForm.test.ts`, `client/src/pages/Stammdaten.vat.test.tsx`, `server/test/api-umsatzsteuer-stamm.test.ts` (neu), `client/src/formBodies.server.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type VatForm = { agreed: 'no' | 'yes'; from: string; usage: '' | 'yes' | 'no'; confirmedOn: string; onTop: '' | VatOnTop; prepaymentInvoiced: '' | 'yes' | 'no' | 'unknown'; endReason: '' | VatEndReason; consentOn: string }
  export function vatFormOf(t: Tenancy, unitKind: UnitKind | null, year: number): VatForm
  export function vatQuestions(f: VatForm, ctx: { unitKind: UnitKind | null; issuedAfter: { count: number; vatCents: number } | null }): ('agreed' | 'usage' | 'onTop' | 'prepaymentInvoiced' | 'endReason' | 'consentOn')[]
  export function vatBody(f: VatForm, start: string): { body: { vat: TenancyVatStep[]; vatConfirmations: VatConfirmation[]; prepaymentInvoiced: PrepaymentInvoicedStep[] } } | { problems: Problem<keyof VatForm>[] }
  ```
  Fragen und Wortlaut aus Abschnitt 4 (Laden, Zeilen 2, 3, 4, 10, 11) und 15.16; Frage 2 nur bei Art `gewerbe`; Frage 3 mit zwei Antworten (E4), „Nein oder weiß nicht“ speichert `answer: 'no'` mit dem Satz aus Abschnitt 4; Frage 11 nur, wenn `issuedAfter` nicht `null` ist; Steuerberatungssatz an Frage 2.
- [ ] **Step 1: Failing tests:** „Wohnung fragt nichts“ (`vatQuestions` leer bei Art `wohnung` und `null`); „Gewerbe Nein fragt nichts weiter“; „Gewerbe Ja fragt Nutzung, Zuschlag“ (nicht Frage 10: die kommt bei der ersten Rechnung, S1-7); „Ende mit Rechnungen danach fragt den Grund“, „Rücknahme zeigt das Feld Zustimmung“; jsdom „Auswahl Zuschlag zeigt das Gespeicherte“ für jedes Select; API: „Option setzt den Status regelmäßig“ (E6), „Option bei Kleinunternehmer: 409 mit Satz § 19 Abs. 1 Satz 2“, „Statuswechsel fragt mit Liste nach“; Cockpit „Bestätigung 2027 fehlt: Hinweis im Januar“ (`vat.option-unconfirmed`, `today = '2027-01-10'`).
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; Brückentest; typecheck.
- [ ] **Step 5:** Commit „Umsatzsteuer am Mietverhältnis: Fragen in der Reihenfolge, Bestätigung je Jahr, Ende mit Grund (Refs #316)“.

#### Task S1-4.3: Kostenposition, Belege, Aufteilen, Sammelerfassung

**Files:**
- Create: `client/src/inputVatForm.ts`, `client/src/components/InputVatField.tsx`, `client/src/pages/UstNachtragen.tsx` (Sammelerfassung, Stelle 68)
- Modify: `client/src/costForm.ts`, `client/src/belegeView.ts`, `client/src/pages/BelegeEingang.tsx` (kompakte Maske), `server/src/bookingPlan.ts`, `server/src/db/booking.ts`, `server/src/eInvoice/toRaw.ts`, `server/src/serviceSplit.ts`, `server/src/db/periodChange.ts`, `client/src/carryOver.ts`, Route `PATCH /api/cost-items/input-vat` (Sammelerfassung, eine Gruppe im Journal)
- Test: `client/src/inputVatForm.test.ts`, `client/src/costForm.test.ts`, `client/src/pages/UstNachtragen.test.tsx`, `server/test/booking.test.ts`, `server/test/e-invoice.test.ts`, `server/test/invariant-vat-teilen.test.ts` (neu, I8), `server/test/api-ust-nachtragen.test.ts` (neu)

**Interfaces:**
- Produces:
  ```ts
  export type InputVatChoice = '' | 'amount' | 'rate' | 'none' | 'parts'
  export type InputVatForm = { choice: InputVatChoice; amount: string; rate: number | null; parts: { rate: number; net: string }[]; invoiceDate: string }
  export function inputVatOf(f: InputVatForm, amountCents: number): { inputVatCents: number | null; inputVatByRate: VatByRate[] | null } | { problem: string }
  export function showsInputVat(propertyHasVatTenancyIn: (from: string, to: string) => boolean, item: Pick<CostItem, 'period' | 'serviceFrom' | 'serviceTo'>): boolean
  export function municipalAsk(category: string): boolean        // E13
  export function splitInputVat(inputVatCents: number, partAmounts: readonly number[]): number[]   // serviceSplit.ts, distributeCents nach Beträgen
  export function inputVatFromEInvoice(inv: EInvoice, lineIds?: readonly string[]): { inputVatCents: number; inputVatByRate: VatByRate[] }
  ```
  „19 % herausrechnen“: round(Betrag × 19 / 119); „7 %“ entsprechend, Knopf 7 % zuerst bei `Wasser/Abwasser`, nie vorausgewählt; „aus Teilbeträgen“: Netto je Satz, Steuer je Satz round(netto × Satz / 100), Summe netto + Steuer muss den Betrag treffen (sonst `problem`). Leer heißt „nicht angegeben“. Vorjahr übernehmen setzt `inputVatCents`, `inputVatByRate`, `invoiceDate` auf `null`.
- [ ] **Step 1: Failing tests:** „Hauswart 2.380,00 mit 19 %“ → 38000; E25 „Knöpfe heißen nach dem Register“ (Rechnungsdatum 2020-08-15: Knöpfe „16 %“ und „5 %“, 2.380,00 mit 16 % → round(238000 × 16 / 116) = 32828); „Wasser 535,00 mit 7 %“ → 3500; „Stadtwerke aus Teilbeträgen“ (Wasser 50000 netto 7 %, Abwasser 30000 netto 19 % → `inputVatCents 9200`, Betrag 89200); „Teilbeträge treffen den Betrag nicht“ → `problem`; „Feld nur im Objekt mit Mieter mit Umsatzsteuer“; „Müll fragt nach dem Bescheid“ (`municipalAsk('Müllabfuhr') === true`, Grundsteuer `false`); „E-Rechnung belegt die Steuer vor“ (KoSIT 03.01a CII: Summe `vatGroups.taxCents`, je Teil bei `lineIds`); „Vorjahr übernimmt die Steuer nicht“; I8 „Aufteilen und zurück: Steuer der Teile ergibt die Steuer der Rechnung“ (Zufallsbestand, Rhythmus 12 → 7/2026 → 12); Sammelerfassung: „alle Positionen des Zeitraums, die einen Mieter mit Umsatzsteuer treffen“ (Objekt C: sechs Zeilen, Grundsteuer und Versicherung vorbelegt „keine“), „Speichern in einem Schritt“ (ein Journal-Eintrag, Rücksprung nimmt alle zurück); jsdom „Auswahl des Satzes zeigt das Gespeicherte“.
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; booking, period-golden, vat-neutral; typecheck.
- [ ] **Step 5:** Commit „Kostenposition: enthaltene Umsatzsteuer, Rechnungsdatum, Sammelerfassung, Vorbelegung aus der E-Rechnung (Refs #316)“.

#### Task S1-4.4: Umstieg der Staffeln (15.11)

**Files:**
- Create: `client/src/vatConvert.ts`
- Modify: `client/src/components/VatTenancyFields.tsx`, Route des Mietverhältnisses (bestätigter Umstieg schreibt Staffeln und `tenancy_vat` in einer Gruppe), `client/src/prepaymentSteps.ts`
- Test: `client/src/vatConvert.test.ts`, `server/test/api-umsatzsteuer-umstieg.test.ts` (neu)

**Interfaces:**
- Produces: `convertSteps(steps: readonly { from: string; monthlyCents: number }[], from: string, rateAt: (month: string) => number): { from: string; grossCents: number; netCents: number; vatCents: number; offCents: number }[]` mit netto = round(brutto × 100 / (100 + Satz)), Steuer = round(netto × Satz / 100), `offCents = netto + Steuer − brutto`. Hinweis `vat.staffel-convert` am Mietverhältnis, solange „zuzüglich“ gesetzt und der Umstieg nicht bestätigt ist; ohne Bestätigung rechnet Mietfuchs `onTop` wie `'no'` (brutto enthalten).
- [ ] **Step 1: Failing tests:** „238,00 brutto wird 200,00 + 38,00“ (`offCents 0`); „Rundung meldet Abweichung“ (100,00 brutto → 84,03 + 15,97, `offCents 0`; 0,05 → `offCents ≠ 0` an einem gesuchten Fall); „Umstieg der Staffeln lässt Salden des Mietkontos gleich“ (Laden mit Zahlungen 2026, vor und nach Umstieg `rentLedger` gleiche Salden je Monat, Review Focus 1); „abgeschlossene Abrechnung bleibt eingefroren“; „ohne Bestätigung brutto enthalten“; „Umstieg nicht bestätigt bleibt gespeichert“ (PUT mit „zuzüglich“ → GET `amountsBasis 'gross'`; Bestätigung → `'net'`; Rücksprung stellt `'gross'` wieder her; Abrechnung rechnet bis dahin nach E21).
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; invariant-mietkonto; typecheck.
- [ ] **Step 5:** Commit „Umsatzsteuer: Umstieg brutto erfasster Staffeln mit Vorschau und Bestätigung (Refs #316)“.

PR S1-4 schließen: db/CLAUDE.md (Tabellen, Archiv), server/src/CLAUDE.md (Abschnitt Umsatzsteuer), daten-backup.md (Backup ohne Archiv, Grenze beim alten Backup), Durchsicht Daten, CHANGELOG.

### PR S1-5 (Schritt 5 mit 6a.1): Mietkonto und Netto-Umlage in einem PR

Mietkonto (Soll mit Steuer) und Abrechnung (netto umlegen, `charge`, Saldo) gehen zusammen in den Sammelzweig, damit er nie einen Stand hat, in dem Mietkonto und Abrechnung verschiedene Vorauszahlungen oder Salden zeigen. Task S1-6a.1 behält ihren Namen, gehört aber zu diesem PR.

#### Task S1-5.1: Soll brutto, davon USt, Steuer im Gezahlten

**Files:**
- Modify: `server/src/rentAllocation.ts` (`AllocationTenancy.vatMonths?: ReadonlyMap<string, MonthVat>`, `claimOf` über `monthSoll(t, month, vat)`), calc.ts `rentLedger`/`ledgerRows`, `computePrepaymentCents` (brutto mit Steuer), `shared/types.ts` (`RentLedgerRow.sollVatCents?`, `paidVatCents?`), `server/src/ledgerStatements.ts`, `server/src/markPaid.ts`, Mietkonto-Seite (Spalte „davon USt“ nur mit Steuer), Zahlung erfassen (Anzeige „davon USt“, Stelle 9)
- Test: `server/test/invariant-mietkonto-ust.test.ts` (neu), `server/test/markPaid.test.ts`, `server/test/calc-rueckstand.test.ts`, `server/test/ledger-statements.test.ts`, `server/test/api-kontoauszug.test.ts`, `server/test/calc.test.ts` („Abrechnung und Mietkonto zeigen dieselbe Vorauszahlung“)

**Interfaces:**
- Consumes: S1-3 `monthSollWithVat`, `vatInPaid`; S1-4 `SnapshotTenancy.vatMonths`.
- [ ] **Step 1: Failing tests:** „Mietkonto Laden: Soll 2.023,00, davon 323,00 USt“ (`sollVatCents 32300`); I6 „voll bezahlter Monat trägt genau die Steuer des Solls“ (Zufallsbestand, fester Startwert, drei Jahre, Teilzahlungen und Rücknahmen, Σ `paidVatCents` je voll bezahltem Monat = `sollVatCents`, Review Focus 4); „Monate als bezahlt plant brutto“ (Soll − gezahlt, `planMarkPaid` mit Laden: Betrag 202300); „Rückstand brutto, keine Steuer auf Zinsen“ (dueOracle); „Kontoauszug: 2.023,00 ist grün wie heute“ (Vorschlag `matched` bei Brutto-Soll); „Abrechnung und Mietkonto zeigen dieselbe Vorauszahlung“ mit Laden (`computePrepaymentCents` 285600).
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; invariant-mietkonto, invariant-tilgung, invariant-kontoauszug-monat, vat-neutral; typecheck.
- [ ] **Step 5:** Commit „Mietkonto: Soll brutto mit davon Umsatzsteuer, Steuer im Gezahlten (Refs #316)“.

#### Task S1-6a.1: Netto umlegen, `charge`, Saldo

**Files:**
- Modify: calc.ts `computeSettlement` (Zeilen bekommen `inputVatCents` über `distributeWithinShares`; je Statement `charge` aus den Monaten der Behandlung, 6.1 Nr. 3 bis 5; `balanceCents = prepaymentCents − charge.costsCents`), Überschreibung der Vorauszahlung (Stelle 54: Steuer darin im Verhältnis Steuer/Brutto des Solls der Monate), Vorschlag der neuen Vorauszahlung und `adjustment.basis` (Stelle 13, in Staffelart), `shared/types.ts` (`SettlementRow.inputVatCents?`)
- Test: `server/test/vat-golden.test.ts`, `server/test/invariant-vat.test.ts` (neu), `server/test/vat-neutral.test.ts`

**Interfaces:**
- Produces: `chargeFor(rows: readonly { shareCents: number; inputVatCents: number }[], months: readonly { weight: number; vat: MonthVat }[], prepayment: { grossCents: number; netCents: number; vatCents: number }, invoiced: boolean): StatementCharge` in calc.ts (exportiert für Tests). Nach E24: f = Σ Gewichte der steuerpflichtigen Monate / Σ Gewichte; steuerpflichtig brutto B = round(f × Σ Anteile), steuerfrei = Σ Anteile − B, zugeordnete Vorsteuer V = min(round(f × Σ Steuer darin), B), netto N = B − V; N je Satz r über `largestRemainder` nach Σ Gewichte der Monate mit Satz r; Steuer_r = round(N_r × r / 100) bei `onTop 'yes'`. Bei Zuschlag nicht vereinbart (E21): Steuer_r = round(B_r × r / (100 + r)) mit B_r als Teil von B je Satz, `costsCents = Σ Anteile`. `prepayment` sind die vereinnahmten Scheiben (E22). Ohne steuerpflichtigen Monat: `costsCents = totalShareCents`, Steuerfelder 0. Signatur dafür: `chargeFor(rows, months, prepaid: { grossCents; netCents; vatCents; openGrossCents }, invoiced)`.
- [ ] **Step 1: Failing tests** (vat-golden.test.ts, Zahlen aus Abschnitt 3): „Fall C1“ (Laden `charge.netCents 230000`, `outputVatCents 43700`, `costsCents 273700`, `assignedInputVatCents 20400`, `prepayment` 240000/45600/285600, `balance` 11900 = 10000 + 1900; W1 `balanceCents -5280`, W2 `3380`; Σ Anteile 600300); „Fall C1b“ (gleiche Zahlen, `prepayment.invoiced false`); „Fall C3“ (Allgemeinstrom: Zeile Laden `inputVatCents 2129`, netto 11204); „Fall C4 netto“ (Wasser nach Zählern 50/30/20: Laden Anteil 26750, darin 1750, netto 25000); „Fall C5“ (`netCents 330000`, `outputVatCents 62700`, `costsCents 392700`, `balance` −107100 = −90000 − 17100); „Fall G1“ (`netCents` steuerpflichtig 115000, `outputVatCents 21850`, `exemptCents 125200`, `assignedInputVatCents 10200`, `costsCents 262050`, Vorauszahlung 262800, `balance` 750 = −200 + 950); „Fall G3“ (`byRate` `[{rate:16, netCents:115000, vatCents:18400}, {rate:19, netCents:115000, vatCents:21850}]`, Steuer 40250); „Überschreibung der Vorauszahlung mit Steuer“ (Laden, überschrieben 280000 → `prepayment.vatCents` round(280000 × 45600 / 285600) = 44706); E24 „101 Cent ohne Steuer, halbes Jahr: keine negative Vorsteuer“ (Σ Anteile 101, Steuer 0, f = 1/2 → steuerpflichtig 51, steuerfrei 50, Vorsteuer 0, netto 51); G1 weiter 125200 / 10200 / 115000; E21 „Fall C6: Zuschlag nicht vereinbart“ (`costsCents 250400`, `outputVatCents 39980`, `netCents 210420`, `assignedInputVatCents 20400`, Vorauszahlung 240000/38319, `balance` −10400 = −8739 − 1661, Hinweis `vat.not-agreed` 39980; Quelle: Spec 6.1 Nr. 3a, Fall C6); E22 „Vorauszahlungen teils offen“ (C1, Dezember 238,00 nicht gezahlt: `prepayment` 261800/41800, Hinweis `vat.prepayment-unpaid` 23800; Quelle: Spec 6.1 Nr. 5, § 14 Abs. 5 Satz 2); Stelle 13 „Vorschlag Laden C1 netto“ (`adjustment.basis 'net'`, Betrag aus `charge.netCents` mit der Rundung von heute; Übernahme ins Anschreiben schreibt eine netto-Stufe der Vorauszahlung) und „Wohnung W1: Vorschlag und Übernahme wie main“. I2 in invariant-vat.test.ts nur für `onTop 'yes'`. invariant-vat.test.ts I1 bis I4 über 500 Zufallsbestände mit festem Startwert (Mieter mit Option, Satzwechsel, Option im Jahr, Gutschriften, Zimmer, Leerstand). vat-neutral „charge entspricht den alten Feldern“ jetzt aktiv.
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; alle Golden, invariant-verteilung, invariant-vorauszahlung-gezahlt; typecheck.
- [ ] **Step 5:** Commit „Abrechnung: netto umlegen, Steuer einmal je Satz, was der Mieter trägt in charge (Refs #316)“.

PR S1-5 schließen: Kaution, Netto-Vorschläge im Kontoauszug und Sammelüberweisung bleiben Stufe 2 (Stellen 7, 11, 49, 57 unverändert brutto, Test in S1-5.1 deckt Stelle 7); zweite, unabhängige Bruchrechnung aller Fälle (Abschnitt 12); Durchsicht Geld.

### PR S1-6a (Schritt 6a): Hinweise und Sperre

#### Task S1-6a.2: Rückfälle, Satzwechsel, Hinweise

**Files:**
- Modify: calc.ts (Hinweise), `shared/notices.ts` (Stufen), `client/src/notices.ts`
- Test: `server/test/vat-golden.test.ts`, `server/test/calc.test.ts`

- [ ] **Step 1: Failing tests:** je Hinweis aus 6.6, den Stufe 1 erzeugt, ein Test mit Code, Stufe und Betrag: `vat.input-unknown` (error, Subjekt Position, Text nennt Mieter), `vat.status-missing`/`option-small-business`/`option-on-home`/`option-refused` (warning, beziffert mit der Steuer, die `wouldBeRate` ergeben hätte), `vat.not-agreed` (hint, beziffert), `vat.treatment-changed` (hint bei G1, G3), `vat.usage-left-option` (hint, § 15a-Satz aus 15.7), `vat.reverse-charge` (hint, wenn `inputVatByRate` leer und Position aus E-Rechnung mit Kategorie `AE`); „Grundsteuer ohne Angabe sperrt nicht“ (E13); „jeder Steuerhinweis trägt seine Fundstelle“ (Tabelle aller Codes aus 6.6 mit erwarteter Norm im Text, etwa `vat.option-refused` → „§ 14c Abs. 1“, `vat.usage-left-option` → „§ 15a UStG“, `vat.not-agreed` → „BGH XII ZR 29/24“; Quelle: Spec 6.6, 2.9); „Objekt ohne Mieter mit Umsatzsteuer: keine Steuerhinweise“ (Review Focus 3, zweite Hälfte).
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; vat-neutral (Wortlaut bestehender Warnungen unverändert); typecheck.
- [ ] **Step 5:** Commit „Abrechnung: Hinweise der Umsatzsteuer, beziffert (Refs #316)“.

#### Task S1-6a.3: Sperre des Abschlusses an beiden Routen

**Files:**
- Modify: `server/src/closeQuestion.ts`, `server/src/index.ts` (`POST /api/settlement/:period/close`, `POST /api/heating-settlement/:plant/:period/close`, `DELETE …/close` mit E10), `client/src/despiteErrors.ts`
- Test: `server/test/closeQuestion.test.ts`, `server/test/api-abschluss-ust.test.ts` (neu), `client/src/despiteErrors.test.ts`

- [ ] **Step 1: Failing tests:** „Position ohne Steuerangabe sperrt den Abschluss für alle“ (409, Body nennt Position und Mieter); „trotz Warnungen hebt die Sperre nicht auf“ (`despiteErrors` mit passender Marke → weiter 409, Stelle 65); „gleiche Sperre bei der getrennten Heizkostenabrechnung“; „fehlende Steuernummer sperrt nicht den Abschluss“; Client „Knopf trotz Warnungen fehlt bei Steuersperre“; E10 „Wiederöffnen nach Rücknahme ohne Zustimmung ist erlaubt“ (200).
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; api-heizung; typecheck.
- [ ] **Step 5:** Commit „Abschließen: falsche Steuer im Stand wird nie eingefroren (Refs #316)“.

PR S1-6a schließen: Durchsicht Geld (Sperre an beiden Routen).

### PR S1-6b (Schritt 6b): Druck und Leser

**Files:**
- Modify: `shared/letter.ts` (Platzhalter `{Rechnungsnummer}`, `{SteuernummerVermieter}`, `{ErgebnisNetto}`, `{ErgebnisUmsatzsteuer}`; `LetterField` erweitern, keine Migration), `client/src/letterView.ts`, `client/src/pages/Abrechnung.tsx` (Rechnung auf einer Seite, „Entwurf, keine Rechnung“, Fußsatz), Rechenweg (`CalcSteps`), `client/src/controlView.ts` (Abschnitt „Umsatzsteuer“ je Mieter und Position), `shared/settlementTotals.ts` (Kachel „Umsatzsteuer berechnet“ nur mit Steuer), `client/src/settlementOverview.ts` (unverändert, Test), `shared/epcQr.ts` (Zweck mit Rechnungsnummer), `server/src/settlementClaims.ts` (offener Rest aus `chargeOf(...).balance.grossCents`, „davon Umsatzsteuer“ anteilig über `vatInPaid` auf den Saldo), `client/src/settlementReminder.ts`, `client/src/settlementClaimsView.ts`
- Test: `client/src/letterView.test.ts`, `server/test/letter.test.ts`, `client/src/controlView.test.ts`, `client/src/settlementOverview.test.ts`, `server/test/settlement-claims.test.ts`, `client/src/settlementReminder.test.ts`, `client/src/pages/Abrechnung.nachdruck.test.tsx`, `server/test/kacheln-altstand.test.ts`

**Interfaces:**
- Consumes: `chargeOf`, `Statement.invoice` (vor S1-7 immer leer).
- Produces: `invoiceLines(st: Statement): { label: string; grossCents: number; vatCents: number; netCents: number }[]` und `invoiceFooter(st: Statement, eInvoice: boolean): string` in shared/letter.ts; Fußsätze wörtlich aus Abschnitt 4 („Diese Abrechnung ist eine Rechnung. Die maßgebliche Fassung ist die E-Rechnung Nr. {Nummer}.“ bzw. „… im Sinne des § 14 UStG.“).
- [ ] **Step 1: Failing tests:** „Druck Laden C1: Rechnung auf einer Seite“ (Summe netto 2.300,00, „Umsatzsteuer 19 % auf 2.300,00“ 437,00, Summe brutto 2.737,00, Vorauszahlungen netto 2.400,00, Steuer 456,00, brutto 2.856,00, Guthaben 119,00 = 100,00 + 19,00); „C1b zieht nur bereits gezahlt 2.856,00 € ab“ (keine Steuer der Vorauszahlungen im Druck); „offene Abrechnung druckt Entwurf, keine Rechnung“; „Wohnungsmieter drucken wie heute“ (Nachdruck-Fixture Fassung 1 unverändert); „Kontrollansicht: Liste der Umsatzsteuer“ (je Position Anteil, darin Steuer, netto); „Kachel auf Mieter umgelegt bleibt brutto“; „Kostenvergleich unverändert“; „offener Rest C5 1.071,00, darin 171,00 USt; Teilzahlung 500,00 trägt 79,83“ (50000 × 17100 / 107100 gerundet); „Steuer der Nachzahlung hängt am Zahlungstag“ (offene Posten zeigen „davon Umsatzsteuer“ je Zahlung mit deren Datum, E16); „Erinnerung nennt Rechnung Nr. …, keine Steuer auf Zinsen“; „QR-Zweck mit Rechnungsnummer, Betrag brutto“.
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; vat-neutral, letter-design; typecheck.
- [ ] **Step 5:** Commit „Druck: Abrechnung als Rechnung auf einer Seite, Rechenweg, Kontrolle, offene Posten mit davon Umsatzsteuer (Refs #316)“.

PR S1-6b schließen: Safari-Druck von Hand (Laden C1, W1), Bildschirmfotos betroffener Seiten, Durchsicht.

### PR S1-6c (Schritt 6c): Exporte, eingefrorener Stand, Vergleich, Steuerbanner

**Files:**
- Modify: `server/src/frozenStand.ts` (`FROZEN_FORMAT = 2`, Eintrag `{ format: 2, firstStep: <erster Schritt des Zweigs>, since: <Version>, what: 'Umsatzsteuer: charge, invoice, Steuer im Vorrat' }`, `FrozenExtract` um `statements[].charge.balance.netCents`, `.balance.vatCents`, `.prepayment.vatCents`, `statements[].invoice.number`, `letters.*.adjustment.basis`, Pfadliste; die Pfade für Brennstoff und Vorrat kommen in S1-6d), `openFrozen` liest 0, 1, 2; `server/src/settlementExport.ts` (`EXPORT_VERSION = 2`, `charge`, `rows[].inputVatCents`, neue Werte der Spalte `Zeile`); `server/src/tenantOverview.ts` (`Kosten (EUR)` = `charge.costsCents`, neun Spalten am Ende: `Kosten netto (EUR)`, `steuerfrei (EUR)`, `Umsatzsteuer auf Kosten (EUR)`, `Vorauszahlungen netto (EUR)`, `Umsatzsteuer auf Vorauszahlungen (EUR)`, `Ergebnis netto (EUR)`, `Umsatzsteuer im Ergebnis (EUR)`, `Rechnungsnummer`, `E-Rechnung`), `shared/tenantOverview.ts`; `server/src/settlementDiff.ts` (`compareWithFrozen` vergleicht `charge.balance.netCents`/`vatCents` und Nummer; Satz „Eine Änderung braucht eine Berichtigung der Rechnung Nr. …“), `client/src/closedStand.ts`; calc.ts `taxReport` (`vatNotYet: { tenancyId: string; tenantName: string; vatCents: number }[]`, Summe `vatInPaid` des Jahres), `client/src/taxView.ts`, `client/src/pages/Steuer.tsx` (Banner `vat.not-yet` mit Satz aus 0.3 Nr. 1); `server/test/fixtures/` Nachdruck-Fixture der Fassung 2; docs/daten-backup.md
- Test: `server/test/frozen-format.test.ts`, `frozen-pfade.test.ts`, `frozen-leser.test.ts`, `export-zusage.test.ts`, `api-abrechnung-export.test.ts`, `tenant-overview.test.ts`, `settlement-diff.test.ts`, `client/src/closedStand.test.ts`, `client/src/taxView.test.ts`, `server/test/settlementMatch` (Stelle 8 im bestehenden Kontoauszug-Test)

- [ ] **Step 1: Failing tests:** „Format 2 hat einen Migrationsschritt“ (bestehender Wächter mit neuem Eintrag); „Stand der Fassung 1 druckt über chargeOf“; „JSON version 2: totalShareCents bleibt Summe der Zeilen, balance aus charge“ (C1 Laden `totalShareCents 250400`, `balanceCents 11900`); „CSV je Mieter: alte Kopfzeile ist Präfix der neuen“, „Kosten (EUR) des Ladens 2.737,00, neue Spalten leer bei W1“; „Abrechnungs-CSV: Zeile Summe netto und Umsatzsteuer 19 %“; „Vergleich: geänderte Steuer mit ausgestellter Rechnung nennt Berichtigung“; „Steuerseite 2026 nennt die vereinnahmte Steuer des Ladens“ (Laden ganzjährig bezahlt, Kaltmiete und Vorauszahlung: `vatNotYet[0].vatCents` = 12 × 32300 = 387600, wie Zeile 27 in Abschnitt 3); „Kontoauszug erkennt Guthaben 119,00 am Betrag“ (Stelle 8).
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; vat-neutral (erlaubte Änderungen E11), tax-golden; typecheck.
- [ ] **Step 5:** Commit „Exporte und Abschluss: Format 2, JSON version 2, Spalten der Umsatzsteuer am Ende, Steuerseite mit vereinnahmter Steuer (Refs #316)“; CHANGELOG „Geändert“ (JSON, wer betroffen ist) und „Hinzugefügt“ (CSV).

### PR S1-6d (Schritt 6d): Heizung

**Files:**
- Modify: `server/src/frozenStand.ts` (`FrozenExtract` um `heating[].fuel.carries[].inputVatCents`, `heating[].stock.*.layers[].vatCents`, Pfadliste), `server/src/db/schema.ts` (Spalten `fuel_deliveries.input_vat_cents`, `fuel_delivery_parts.input_vat_cents`, `cost_item_amounts.vat_cents` für Messdienst je Mietverhältnis, Vorratsschicht `vat_cents`), Migration, `shared/types.ts` (`FuelDelivery.inputVatCents`, `tenancyAmountsVat`), `server/src/fuel.ts`, `server/src/fuelStock.ts`, `server/src/db/fuel.ts`, `server/src/db/fuelStock.ts`, `server/src/db/separateSettlement.ts`, `server/src/db/heatingSettlements.ts`, `server/src/co2Refund.ts`, calc.ts (Betriebsstrom-Abzug, CO₂-Zeilen, § 5a, Contracting), Formulare der Lieferung und der Messdienstbeträge
- Test: `server/test/fuel-stock-invariant.test.ts`, `fuel-invariant.test.ts`, `heating-golden.test.ts`, `heating-period-golden.test.ts`, `api-heizung.test.ts`, `invariant-betriebsstrom-steuer.test.ts`, `server/test/vat-heizung.test.ts` (neu), co2Refund-Tests

**Interfaces:**
- Produces: `layerVat(layer: { costCents: number }, deliveryVat: { amountCents: number; inputVatCents: number }): number` (Steuer einer Schicht im Verhältnis ihres Werts, Restcent über `distributeCents` je Lieferung), `derivedVat(sourceShareCents: readonly number[], sourceVatCents: readonly number[], derivedCents: number): number` (abgeleitete Zeilen im Verhältnis ihrer Quellen).
- [ ] **Step 1: Failing tests:** „Heizöl 2.380,00 mit 380,00: Übertrag in den Vorrat trägt seine Steuer“ (zwei Schichten, Σ `vatCents` der Schichten + verbrauchte Steuer = 38000); „Lieferung ohne Angabe sperrt nur mit Mieter mit Umsatzsteuer an der Anlage“; „Messdienst je Nutzer netto und Steuer“ (Laden 41000 + 7790 aus `tenancyAmountsVat`; ohne Angabe anteilig nach Beträgen); „Betriebsstrom-Abzug trägt anteilige Steuer“; „CO₂-Erstattung mindert Entgelt samt Steuer“ (Stelle 55, herausgerechnet, Hinweis am Feld); „getrennte Heizkostenabrechnung: eigenes charge, Heizvorauszahlung mit Steuer“; I3 je Lieferung; „Vorrat 2025 Format 1, Steuer nachgetragen, Abschluss 2026“ (Lieferung 2025 mit 380,00 nachgetragen, eingefrorene Schichten der Fassung 1 ohne `vatCents`: Steuer der Schicht aus `layerVat` über den Wert, Restcent = Steuer der Lieferung − schon in eingefrorenen Ständen enthaltene Steuer; Σ über 2025 und 2026 = 38000).
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; alle Heiz-Golden unverändert, vat-neutral; typecheck.
- [ ] **Step 5:** Commit „Heizung: Steuer je Lieferung und Vorratsschicht, Messdienst je Nutzer, getrennte Heizkostenabrechnung (Refs #316)“.

PR S1-6d schließen: docs/heizung.md (Abschnitt Umsatzsteuer), Durchsicht Geld (Vorrat, Überträge, eingefrorene Schichten).

### PR S1-7 (Schritt 7): Rechnung und E-Rechnung

#### Task S1-7.1: Rechnungsmodell und Ausstellen beim Abschluss

**Files:**
- Create: `server/src/invoice.ts` (Rechnungsmodell, CII-Abbildung, Ausstellen), `server/src/db/issuedInvoices.ts`
- Modify: `server/src/index.ts` (Abschluss stellt aus; `POST /api/invoices/issue` „Rechnung ausstellen“ für später; `GET /api/invoices/:number/zip`; `POST /api/invoices/:number/pdf`), Mietverhältnis-Formular Frage 10 vor der ersten Rechnung, Kurzzeichen beim ersten Bedarf, `client/src/pages/Abrechnung.tsx` (Knopf, Satz „Rechnung noch nicht ausgestellt: {fehlende Angabe}“), Client setzt die PDF über `eInvoiceView`/`eInvoicePdf` aus dem zurückgelesenen XML und legt sie ab (E8), `server/src/upcomingDeadlines.ts` (`vat.invoice-due`, feste `calendarUid`)
- Test: `server/test/invoice.test.ts` (neu), `server/test/api-rechnung.test.ts` (neu), `client/src/invoiceIssue.test.ts` (neu), `server/test/fristen-cockpit.test.ts`

**Interfaces:**
- Consumes: S0-3 `writeCii`, `CiiInvoice`; S1-3 `invoiceNumber`, `nextFreeNumber`, `newCode`, `eInvoiceDue`; S1-4 `issued_invoices`, `documents`; `retentionLock`.
- Produces:
  ```ts
  export type InvoiceModel = { number: string; kind: InvoiceKind; issuedOn: string; corrects: { number: string; date: string } | null; reason: VatEndReason | 'reopen' | null
    seller: CiiInvoice['seller']; buyer: CiiInvoice['buyer']; periodStart: string; periodEnd: string
    lines: { costItemId: string; label: string; grossCents: number; vatInCents: number; netCents: number }[]
    charge: StatementCharge; eInvoice: boolean; iban: string | null }
  export function invoiceBlockers(ctx: InvoiceContext): Notice[]   // 6.3 Nr. 2: vat.invoice-data-missing (Steuernummer/USt-IdNr., Anschrift), vat.prepayment-invoice-unknown (Frage 10 fehlt oder 'unknown'), vat.option-withdrawn (Berichtigung ohne Zustimmung)
  export function invoiceModelOf(st: Statement, ctx: InvoiceContext, number: string, issuedOn: string, corrects: InvoiceModel['corrects']): InvoiceModel
  export function toCii(m: InvoiceModel): CiiInvoice     // BT-113 brutto; BT-22 mit netto/Steuer nur bei charge.prepayment.invoiced; E-Gruppe 'Steuerfrei nach § 4 Nr. 12 UStG'; seller.id nach E28
  export function splitAddress(text: string): EInvoiceAddress   // Zeilen, PLZ (5 Ziffern), Ort, Land 'DE' als Voreinstellung (BR-08 bis BR-11)
  ```
  Jede CII-Zeile trägt Kategorie und Satz: Die Netto-Zeilen werden je Satz S und für E mit `distributeCents` nach den Zeilenbeträgen auf `charge.byRate[].netCents` bzw. `charge.exemptCents` geteilt, so dass Σ Zeilen je Gruppe die Gruppe centgenau trifft (BR-S-08, BR-E-08).
  ```ts
  export async function issueInvoice(db: Executor, input: { statement: Statement; ctx: InvoiceContext; at: string }): Promise<{ number: string } | { blockers: Notice[] }>
  ```
  `InvoiceContext` = Vermieter (Name, Anschrift, Steuernummer, USt-IdNr., IBAN, Status), Mieter (Name, Anschrift nach E14, Kurzzeichen), Objekt-Kurzzeichen, Antwort Frage 10 im Zeitraum, Ende mit Grund, frühere Rechnung desselben Mieters und Zeitraums aus dem Archiv.
- [ ] **Step 1: Failing tests:** „Abschluss C1 stellt E-Rechnung aus“ (Archivzeile `kind 'B'`, Nummer nach Muster, Dokument `e-rechnung` mit `issued_invoice_number` und `locked_until '2035-12-31'` bei Ausstellung 2027; XML zurückgelesen `taxInclusive 273700`, `prepaid 285600`, `payable -11900`, BT-22 nennt „Vorauszahlungen netto 2.400,00 €, Umsatzsteuer 456,00 €“); „C1b: BT-22 ohne Steuer der Vorauszahlungen, BG-23 mit 437,00“; „fehlende Steuernummer: Abschluss läuft, Rechnung wartet“ (`blockers` nennt sie, Statement druckt Entwurf); „Frage 10 Weiß ich nicht: keine Rechnung, Satz Bitte sehen Sie im Mietvertrag nach“; „Hilfetext Frage 10“ (enthält „festen Betrag“, „sofern der Vermieter optiert“, `'UStAE 14.1 Abs. 18 Satz 3'`, `'§ 27 Abs. 38 Nr. 2'`; Quelle: Spec 15.14, 15.9, E18); „Ja führt zur Endrechnung, nie zur Restrechnung“ (E17); „Kleinbetrag bis 250,00 € ohne E-Rechnung“ (Dokument `rechnung` erst mit PDF, die PDF entsteht aus dem `InvoiceModel`, E8); „Geschäftsregeln aus echten Fällen“ (`en16931Violations(toCii(m))` ist `[]` für G1, G3 und die Berichtigung aus G4, automatisch in CI); „Rechnung nur mit Steuernummer“ (`seller.id` = Steuernummer, keine Verletzung, E28); „Anschrift zerlegt“ (`splitAddress('Hauptstr. 5, 12345 Musterstadt')` → Zeile, PLZ, Ort, `DE`); „Wohnungsmieter bekommen keine Rechnung“; „Zip enthält XML und PDF“ (nach `POST …/pdf`); „Frist: Rechnung 2026 bis 30.06.2027, ab 31.05.2027 warning“ (`vat.invoice-due` in Demnächst fällig, Text nennt § 26a Abs. 2 Nr. 1); Client „PDF aus dem zurückgelesenen XML, Fußzeile Lesbare Darstellung der E-Rechnung Nr. …; maßgeblich ist die XML-Datei.“
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; typecheck.
- [ ] **Step 5:** Commit „Rechnung und E-Rechnung beim Abschluss, abgelegt und gesperrt, Frist im Cockpit (Refs #316)“.

#### Task S1-7.2: Berichtigung, Rücknahme, Wegfall

**Files:**
- Modify: `server/src/invoice.ts`, Wiederöffnen/Abschluss (Archiv entscheidet, nicht der Verlauf), Formular Ende der Umsatzsteuer (Feld Zustimmung), Cockpit `vat.option-withdrawn`, Wiederherstellen-Vorschau (weniger Rechnungen im Backup als im Bestand: Satz)
- Test: `server/test/vat-golden.test.ts` (G4, G4b), `server/test/api-rechnung-berichtigung.test.ts` (neu)

- [ ] **Step 1: Failing tests:** „Wiederöffnen und Abschließen ist Berichtigung“ (zweite Archivzeile `kind 'K'`, `corrects` = erste Nummer, XML `typeCode '384'`, `precedingInvoice`); „Rücksprung über den Abschluss, dann Abschluss: wieder Berichtigung“ (Review Focus 2); „älteres Backup: Archiv bleibt, Vorschau nennt die Grenze“; G4 „Rücknahme der Option nach ausgestellter Rechnung“ (Stand eingefroren, `vat.option-withdrawn` nennt 437,00 und die drei Schritte; „W1 korrigierbar, Archiv unverändert“: Wiederöffnen, W1 ändern, neu abschließen → W1 neu, für den Laden keine Zeile `K`, alte Rechnung maßgeblich, Statement mit `vat.option-withdrawn`, E10; nach `consentOn '2027-09-01'` und neuem Abschluss Berichtigung `K` ohne Steuer, `costsCents 250400`, `reason 'withdrawn'`); G4b „Wegfall beim Mieter: Berichtigung sofort angeboten“ (`vat.option-refused` mit Angebot, `reason 'usageLeft'`); „Guthaben nach Abschluss ist keine Berichtigung“ (Zahlung ändert nichts am Archiv).
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; typecheck.
- [ ] **Step 5:** Commit „Rechnung: Berichtigung über das Archiv, nach Rücknahme der Option erst mit Zustimmung (Refs #316)“.

#### Task S1-7.3: Getrennte Heizkostenabrechnung als Rechnung `H` (E27)

**Files:**
- Modify: `server/src/invoice.ts` (`invoiceModelOf` für die getrennte Heizkostenabrechnung, Art `H`), `server/src/index.ts` (`POST /api/heating-settlement/:plant/:period/close` stellt aus), Frage 10 mit `scope 'heating'` am Mietverhältnis, Wiederöffnen der Heizabrechnung (Berichtigung `K` mit Bezug auf die `H`-Nummer)
- Test: `server/test/api-rechnung-heizung.test.ts` (neu)

- [ ] **Step 1: Failing tests:** „Heizkostenabrechnung des Ladens ist eigene Rechnung H“ (Archivzeile `kind 'H'`, eigene Nummer `…-H-2026-…`, eigenes Dokument `e-rechnung`, `plant_id` gesetzt); „Frage 10 für die Heizvorauszahlung getrennt“ (Betriebskosten „Ja“, Heizung „Weiß ich nicht“ → Rechnung `B` ausgestellt, `H` wartet mit `vat.prepayment-invoice-unknown`); „Berichtigung bezieht sich auf H“ (Wiederöffnen der Heizabrechnung → `K` mit `corrects` = `H`-Nummer, `typeCode '384'`); „Wohnungsmieter ohne Rechnung“; `en16931Violations(toCii(h)) = []`. Quelle: Spec 0.2 Nr. 6, 5.6, 6.5.
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; api-heizung, heating-golden; typecheck.
- [ ] **Step 5:** Commit „Rechnung: getrennte Heizkostenabrechnung als eigene Rechnung mit E-Rechnung (Refs #316)“.

PR S1-7 schließen: je Fall (C1, C1b, C5, C6, G1, G3, G4 Berichtigung, H) die erzeugte XML einmal mit dem öffentlichen Prüfwerkzeug prüfen, Ergebnis in die PR-Beschreibung (nicht in CI); BR-CO-16 mit negativem BT-115 klären, sonst 381 für Guthaben; UStAE 14.11 und 15.2a in der Fassung vom 13.11.2026 gegenlesen (17.3 nennt im Original nur 13.1, 13.4, 13.5, 14.1, 14.5 Abs. 17, 14.8, 17.1); EN 16931 für BR-CO-16 lesen (17.1, weiter offen); Durchsicht Recht/Steuer und Daten.

### PR S1-9 (Schritt 9): Texte

**Files:**
- Modify: `shared/glossary.ts` (`garageVat` bleibt bis Stufe 2, Stufenregel 0.3 Nr. 2; neu: Option, Bestätigung je Jahr, Rechnung über die Vorauszahlungen (unbedingter Ausweis, Restrechnung als spätere Wahl), Steuer der Nachzahlung im Zeitraum der Zahlung mit der anderen Lesart (Spec 2.3), Stellplatz und Gebäudekomplex (C-173/88 Rn. 16 gegen die weitere „Nähe“ des UStAE, 2.1), enthaltene Umsatzsteuer, Gebühren der Gemeinde, Rechnungsnummer, Berichtigung, E-Rechnung im Kernformat, Aufbewahrung acht Jahre mit § 147 Abs. 3 Satz 5 AO, § 546a offen, § 13b), `shared/guides.ts` (Anleitung „Laden mit Umsatzsteuer abrechnen“; `mixedUseHouse` aus S0-1 auf den neuen Stand), `docs/funktionsweise.md`, `docs/daten-backup.md` (Exporte, Archiv), `README.md` (Funktionsliste, Sprungmarken erhalten), Hilfe, `CHANGELOG.md`
- Test: `client/src/helpView.test.ts`, `client/src/pages/Hilfe.test.tsx`, anrede, geviertstrich, `server/test/law-wording.test.ts`

- [ ] **Step 1: Failing tests:** neue Einträge vorhanden und mit `norm`; Anleitung „Laden mit Umsatzsteuer abrechnen“ verlinkt Sammelerfassung und Umstieg; „Was Mietfuchs (noch) nicht kann“ nennt Anlage V, Voranmeldung, Stellplatz, Vorwegabzug, Dauerrechnung als nächstes Release und die Restrechnung danach; „Steuer der Nachzahlung“ mit `norm` `'UStAE 17.1 Abs. 2 Satz 4'`; kein Eintrag zitiert VIII ZR 78/05, VIII ZR 251/05, C-332/14 oder die Anlage V 2026 (Wächter in helpView.test.ts über alle `norm`; Quelle: Spec 17.3).
- [ ] **Step 2-5:** FAIL → schreiben → PASS → Commit „Texte: Lexikon, Anleitung und Doku zur Abrechnung mit Umsatzsteuer (Refs #316)“.

### PR S1-10 (Schritt 10): Integration und Merge nach `main`

- [ ] **Step 1:** Zweig auf `main` umstellen; Schema-Schritte des Zweigs einmal neu erzeugen (`npm --prefix server run db:generate` gegen den letzten Stand), Datenschritte unverändert; Test „Kette gleich schema.ts“ (Datenbank aus der Kette gegen `schema.ts`) neu in `server/test/migrations.test.ts`, Marken in `VEROEFFENTLICHT`; `FROZEN_FORMATS[1].firstStep` auf den neuen ersten Schritt.
- [ ] **Step 1b:** JStG 2026 nach der Verkündung gegen BR-Drs. 693/26 lesen (§§ 14, 19, 27 Abs. 38, 18 Abs. 2; Spec 2.10 Nr. 8); weicht der Text ab, Spec und Register vor dem Merge nachziehen, Ergebnis in die PR-Beschreibung.
- [ ] **Step 2:** vat-neutral-Fixture wie bei jedem Umstellen (E11) in einem Worktree von `main` neu erzeugen; Differenz zur vorigen Fixture in der PR-Beschreibung begründen.
- [ ] **Step 3:** Integrationsdurchsicht `main..feat/umsatzsteuer-1` unter Geld (I1 bis I6, I8, Fälle Abschnitt 3) und Daten (Kette, Umstieg, Backup, Vorversion, Rücksprung, Stand mit und ohne `charge`, Exporte, Archiv); Praxislauf `scripts/umstieg-praxislauf.mjs`; Browserlauf; Bedienläufe als Laie für C, D, G1, G4 und „nur Wohnungen“ (sichtbar neu nur Art der Einheit und Texte); Label `full-check`.
- [ ] **Step 4:** Merge der Reihe nach mit grüner CI bis 28.02.2027; Release bis 15.03.2027.

---

## Abdeckung Abschnitt 7 (Stufe 1)

| Stelle | PR | | Stelle | PR |
| --- | --- | --- | --- | --- |
| 1 Einheit (Art) | S1-1.2 | | 33 Ergebnis je Mieter | S1-6c |
| 2 Mietverhältnis (Fragen 2-4, 10, 11, Staffeln) | S1-4.2, S1-4.4, S1-7.1 | | 34 Cockpit (Bestätigung, Sperre, Frist § 14 Abs. 2) | S1-4.2, S1-6a.3, S1-7.1 |
| 3 Einstellungen/Objekt (Status, Steuernummer) | S1-4.2 | | 35 Fristen, § 560 bei Gewerbe | S1-1.3 |
| 4 Mietkonto | S1-5.1 | | 40 Abrechnung JSON/CSV | S1-6c |
| 5 Monate als bezahlt | S1-5.1 | | 41 Verlauf | S1-4.1 (+ je Tabelle) |
| 6 Rückstand | S1-5.1 | | 42 Backup, Vorversion, Umstieg | S1-4.1, S1-10 |
| 7 Kontoauszug (brutto wie heute) | S1-5.1 | | 43 Eingefrorener Stand | S1-6c |
| 8 Nachzahlung/Guthaben am Betrag | S1-6c | | 44 Validator | S1-4.1 |
| 9 Zahlungen erfassen (davon USt) | S1-5.1 | | 45 Rechtsregister | S1-3.1 |
| 10 QR-Code | S1-6b | | 46-48 Texte | S0-1, S1-9 |
| 13 Vorauszahlung, `adjustment.basis` | S1-6a.1, S1-1.3 | | 50 Zimmer erbt Art | S1-1.2 |
| 14 Kostenposition | S1-4.3 | | 54 Überschriebene Vorauszahlung | S1-6a.1 |
| 15 Belegbuchung (ohne KI) | S1-4.3 | | 55 CO₂-Erstattung | S1-6d |
| 16 E-Rechnung lesen | S1-4.3 | | 56 Vergleich, zwei Stände | S1-6c |
| 17 Aufteilen, Rhythmus | S1-4.3 | | 58 Mieterwechsel | S1-4.1 |
| 18 Vorjahr übernehmen | S1-4.3 | | 59 Zeitraum über den Jahreswechsel | S1-4.3, S1-6a.1, S1-7.1 |
| 19-23 Heizung | S1-6d (23 auch S1-7) | | 61 Rechtswerte nicht überschreibbar | S1-3.1 |
| 24 Engine | S1-6a | | 62 Anschreiben-Platzhalter | S1-6b |
| 25 Kontrollansicht | S1-6b | | 63, 64 Offene Posten, Erinnerung | S1-6b |
| 26 Kacheln | S1-6b | | 65 trotz Warnungen, vorläufiger Stand | S1-6a.3, S1-6b |
| 27, 28 Druck, Rechenweg | S1-6b | | 67 Ablage ausgestellter Rechnungen | S1-7.1 |
| 29 Abschließen, Wiederöffnen | S1-6a.3, S1-7.2 | | 68 Sammelerfassung | S1-4.3 |
| 30 Rechnung und E-Rechnung | S1-7 | | 69 Umstieg der Staffeln | S1-4.4 |
| 32 Kostenvergleich (unverändert) | S1-6b (Test) | | 70 Steuerbanner | S1-6c |

Stufe 2 oder später (bis dahin brutto wie heute bzw. `vat.not-yet`): 11, 12, 31, 36 bis 39, 49, 51, 52, 57, 60, 66, 71, 72 (72 in Stufe 1 schon durch `distributeWithinShares` gedeckt); 53 ohne Geld.
