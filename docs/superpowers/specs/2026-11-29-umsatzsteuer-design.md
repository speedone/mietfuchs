# Gewerbe und Umsatzsteuer: Stellplatz, Garage, Gewerbe mit Option, E-Rechnung (#316, #697)

Stand: **siebte Fassung vom 06.12.2026**: Befunde der unabhängigen Durchsicht des Umsetzungsplans eingearbeitet (Abschnitt
17.4: Rundung in 6.1 Nr. 3, Zuschlag nicht vereinbart, nur vereinnahmte Vorauszahlungen absetzen, Wiederöffnen nach Rücknahme,
Art der Einheit ohne Voreinstellung). Davor **sechste Fassung vom 06.12.2026**: Quellen im Original gelesen (05.12.2026) und an
jeder betroffenen Stelle eingearbeitet (Abschnitt 17.3). Davor **fünfte Fassung vom 05.12.2026**: Befunde der unabhängigen Rechtsprüfung vom 04.12.2026 an den Primärquellen
nachgelesen und bis in Bedienung, Datenmodell und Stufen gezogen; Widersprüche zwischen den Abschnitten aufgelöst statt nur
vermerkt (Abschnitt 17.2). Davor **vierte Fassung vom 04.12.2026** (Abschnitt 0: Termin, Stufen, Abgleich mit `main` bei f7831107 nach 0.20.0;
Abschnitte 15 und 16 neu; Änderungen und Gegenprüfung in Abschnitt 17). Was folgt, ist die dritte Fassung vom 29.11.2026,
an den in Abschnitt 17 genannten Stellen geändert. Dritte Fassung: Entwurf nach drei unabhängigen Gegenprüfungen (zuletzt Abschnitt 14) (Recht/Steuer, Modell/Bedienung) und
nach den Vorgaben des Auftraggebers: **„wenn wir das integrieren, dann auch vollständig an allen Stellen“**, Gewerbe und
Umsatzsteuer als **eigenes Release nach dem nächsten**, die **E-Rechnung im selben Vorhaben**. Kein Code. Grundlage: Issues
#316 (mit Nachtrag aus #769), #697, #323, #220, #698, #91, #773; der Code auf `main` bei 172d69da, dazu die Zweige
`feat/uebersicht-je-mieter` (shared/tenantOverview.ts) und `fix/heizkosten-anzeige-und-rueckbau` (shared/settlementTotals.ts,
`Settlement.undistributed`); Rechtsquellen wie in Abschnitt 2, abgerufen am 29.11.2026. Formvorlage:
`2026-11-12-kontoauszug-design.md`. Was sich gegenüber der ersten Fassung geändert hat, steht in Abschnitt 13, gegenüber der zweiten in Abschnitt 14.

Lesehilfe: **Belegt** heißt, die Aussage steht so in der genannten Quelle. **Auslegung** heißt, Mietfuchs leitet sie aus
belegten Sätzen ab und sagt das im Rechenweg oder im Lexikon. **Offen** heißt, keine Quelle entscheidet es; der Entwurf sagt,
was Mietfuchs dann tut.

## 0. Vierte Fassung (04.12.2026): Termin, Stufen, Abgleich mit `main`

Auftrag dieser Fassung: **vollständig und praxistauglich**, mit einem Termin, an dem die erste Stufe nutzbar sein muss. Die
Vorgabe der dritten Fassung „vollständig an allen Stellen, keine Teilstufe für Nutzer“ (Abschnitt 13) wird durch die
**Stufenregel** (0.3) ersetzt: Jede Stufe ist an den Stellen, die sie anfasst, vollständig, und an jeder anderen Stelle mit
Geld ist ein Mieter mit Umsatzsteuer entweder richtig brutto wie heute gerechnet oder sichtbar als „noch nicht getrennt“
markiert, mit Betrag. Grund: Der Termin in 0.1 lässt für alle Stellen aus Abschnitt 7 vor der Abrechnungssaison 2027 keine
Zeit, und eine fehlende Trennung, die Mietfuchs sagt, ist besser als keine Abrechnung oder eine falsche.

Neu gelesen am 04.12.2026 (Gesetze über gesetze-im-internet.de, beim Abruf teils nur in kurzen wörtlichen Stücken
wiedergegeben; wo das nicht reichte, steht „Wiedergabe“):

- [UStG] § 4 Nr. 10 Buchst. a, Nr. 12 Satz 1 Buchst. a und Satz 2; § 9 Abs. 1, 2; § 14 Abs. 1, 2, 4, 5; § 14b Abs. 1; § 15
  Abs. 1, 2, 4; § 18 Abs. 1, 2; § 19 Abs. 1 bis 3; § 27 Abs. 22, 22a, 38; Anlage 2 lfd. Nr. 34.
- [UStDV] § 33. [AO] § 149 Abs. 2, 3. [BGB] § 578 Abs. 1, 2.
- [BMF-E26] im Volltext der PDF des BMF (`2026-10-15-obligatorische-elektronische-rechnung.pdf`), GZ III C 5 - S
  7287-a/00019/021/017, Rn. 1 bis 29 und Anwendungsregelung.
- [BMF-FAQ] Stand **30.11.2026**, Fragen 2, 4, 7, 7b, 8, 11, 12, 12a.
- [BGH-29/24] im **Volltext mit Randnummern** (Datenbankkopie, ECLI:DE:BGH:2025:150125UXIIZR29.24.0): Leitsätze 1 bis 3,
  Rn. 12, 19, 22, 31.
- [BGH-78/05] BGH, Urteil vom 08.03.2006, VIII ZR 78/05, Rn. 22 bis 24, 26, 36, 39 in der Fassung von lexetius.com
  (2006,325); **nicht im Original** (nicht im amtlichen Portal; der BGH zitiert dieselbe Aussage als „Tz. 30 f.“, VIII ZR
  45/10 Rn. 21; sechste Fassung, 17.3).
- [BGH-93/15] BGH, Urteil vom 20.01.2016, VIII ZR 93/15, Leitsatz (Wiedergabe in mehreren Quellen, gleichlautend): Aufgabe
  von VIII ZR 1/06 für die formelle Ordnungsmäßigkeit; in der fünften Fassung im Volltext gelesen (lexetius.com, 2016,65),
  Abs. [15], [21]; in der sechsten im Original (NeuRIS KORE312712016): amtlich **Rn. 13** und **Rn. 19**.
- Sekundär, nur als Hinweis: Haufe vom 16.10.2026 zu einem **nicht veröffentlichten** BMF-Schreiben vom 12.10.2026 (GZ III C
  5 - S 7287-a/00019/015/077) an die Energiewirtschaft.

### 0.1 Termin: die Abrechnung 2026 an einen Mieter mit Option

| Datum | Was gilt | Quelle | Sicherheit |
| --- | --- | --- | --- |
| bis 31.12.2026 | sonstige Rechnung (Papier; elektronisch nur mit Zustimmung) für Umsätze nach dem 31.12.2024 und vor dem 01.01.2027 | § 27 Abs. 38 Nr. 1 UStG | Gesetz |
| ab 01.01.2027 | eine dann ausgestellte Rechnung über einen Umsatz **2026** an einen anderen Unternehmer für dessen Unternehmen, steuerpflichtig (Option oder Stellplatz), über 250 € brutto, nicht vom Kleinunternehmer: **nur noch als E-Rechnung**; Nr. 2 hilft nicht, sie gilt nur für Umsätze ab 2027 | § 14 Abs. 2 Satz 2 Nr. 1, § 27 Abs. 38 Nr. 1, 2 UStG; § 33 Satz 4 UStDV | Gesetz (Wortlaut) |
| bis 30.06.2027 | „kann eine bis zum 30. Juni 2027 ausgestellte und übermittelte Rechnung“ „über einen vor dem 1. Januar 2027 ausgeführten Umsatz auch als sonstige Rechnung erteilt werden“ | [BMF-FAQ] Frage 11; **nicht** in [BMF-E26]; laut Haufe aus dem unveröffentlichten Schreiben vom 12.10.2026, dessen Autor es für gegen den Wortlaut hält | Verwaltung, nicht im Bundessteuerblatt; **nicht tragend** |
| 30.06.2027 | Rechnung „innerhalb von sechs Monaten nach Ausführung der Leistung“, für die Monatsteilleistung Dezember 2026 also bis 30.06.2027 | § 14 Abs. 2 Satz 2 UStG | Gesetz; Bezug auf die letzte Teilleistung ist Auslegung |
| 31.07.2027 | Einkommensteuer- und Umsatzsteuererklärung 2026 ohne Berater („spätestens sieben Monate nach Ablauf des Kalenderjahres“) | § 149 Abs. 2 Satz 1 AO | Gesetz |
| 29.02.2028 | dieselben Erklärungen mit Berater (letzter Tag des Februar des zweiten Folgejahres) | § 149 Abs. 3 AO | Gesetz |
| ab 01.01.2027 | Gemeinden: Die Übergangsregel für § 2 Abs. 3 a. F. endet für Leistungen ab 2027; Gebühren können Umsatzsteuer tragen, ein Gebührenbescheid kann Rechnung sein | § 27 Abs. 22a i. V. m. § 2b UStG; [BMF-E26] Rn. 26, 27 | Gesetz, Verwaltung |
| ab 01.01.2027 | Dauerrechnung als Druck oder PDF an einen Unternehmer nur noch, soweit § 27 Abs. 38 Nr. 2 die sonstige Rechnung erlaubt (Umsätze 2027, Vorjahresumsatz bis 800.000 €); ist der Vertrag eine sonstige Rechnung und besteht E-Rechnungspflicht, zusätzlich eine berichtigende E-Rechnung | UStAE 14.1 Abs. 17 Satz 4, Abs. 19 Satz 4; [BMF-E24] Rn. 46 | Verwaltung (Original, Stand 13.11.2026) |
| ab 01.01.2028 | Dauerrechnung bei geänderten Angaben: sonstige Rechnung nur noch für Umsätze 2027 und nur bis 800.000 € Vorjahresumsatz; für Umsätze ab 2028 E-Rechnung | § 27 Abs. 38 Nr. 2 UStG; UStAE 14.1 Abs. 19 | Gesetz, Verwaltung |

**Folge für den Plan.** Ein Vermieter mit Ladenmieter schreibt die Abrechnung 2026 typischerweise zwischen Februar und Mai
2027, wenn Grundsteuer, Versicherung und Messdienst vorliegen. Deshalb:

- **Stufe 1 ist bis 28.02.2027 auf `main` gemergt und spätestens am 15.03.2027 veröffentlicht.** Harte Grenze ist der
  **30.06.2027** (sechs Monate nach der letzten Teilleistung 2026, Ende der Duldung der FAQ).
- Der Plan rechnet **nicht** mit der Duldung bis 30.06.2027: Sie steht weder im Gesetz noch im Bundessteuerblatt, und sie
  widerspricht dem Wortlaut von § 27 Abs. 38 Nr. 1. Sie richtet sich an den Aussteller und bindet die Verwaltung gegenüber
  beiden Seiten (Frage 11: „kann eine bis zum 30. Juni 2027 ausgestellte und übermittelte Rechnung … auch als sonstige
  Rechnung erteilt werden“; Frage 2: „Solange eine sonstige Rechnung ausgestellt werden darf, gilt eine solche Rechnung für
  den Vorsteuerabzug weiterhin als ordnungsmäßige Rechnung“; Frage 12b zum Empfänger, der von der Übergangsregel ausgehen
  durfte; FAQ Stand 30.11.2026, gelesen 05.12.2026; Gegenprüfung 17 Nr. 4, die den Satz aus Frage 2 Frage 11 zuschrieb),
  aber kein Gericht. Eine sonstige statt einer E-Rechnung ist keine
  Ordnungswidrigkeit ([BMF-E26] Rn. 28); **eine nicht oder nicht rechtzeitig ausgestellte Rechnung dagegen schon** (§ 26a
  Abs. 2 Nr. 1 UStG: wer „vorsätzlich oder leichtfertig … entgegen § 14 Abs. 2 Satz 2 eine Rechnung nicht oder nicht
  rechtzeitig ausstellt“, Geldbuße bis 5.000 € nach Abs. 3; gelesen 05.12.2026). Die sechs Monate
  sind damit die wirkliche Frist, beim Gewerbe die einzige mit Sanktion: § 556 Abs. 3 BGB gilt dort nicht (§ 578 BGB),
  zivilrechtlich gilt eine angemessene Frist, in der Regel zwölf Monate nach Ende des Zeitraums, aber ohne Ausschluss der
  Nachforderung (BGH XII ZR 22/07 Leitsätze 1, 2, Rn. 38, 39; Original, gelesen 05.12.2026); daran hängt
  der Hinweis `vat.invoice-due`. Das Lexikon (Stufe 0) nennt die Duldung mit Quelle als Ausweg für den, der vor Stufe 1
  abrechnen muss, und sagt, dass sie nicht im Gesetz steht; es nennt außerdem, was ab Januar 2027 vor Stufe 2 anfällt:
  Voranmeldungen 2027 (am zehnten Tag nach dem Zeitraum, § 18 Abs. 1) und der Wechsel aus der Kleinunternehmerregelung, wenn
  der Gesamtumsatz 2026 über 25.000 € lag (§ 19 Abs. 1); dafür rechnet Mietfuchs bis Stufe 2 nichts.
- Die Steuerseite (Anlage V 2026, Zahlen für die Umsatzsteuererklärung 2026) muss bis zum **31.07.2027** stehen: Stufe 2.
- Die Dauerrechnung als E-Rechnung muss bis zum **01.01.2028** stehen: Stufe 3.

### 0.2 Stufen

**Stufe 0: sofort, mit dem nächsten Release (Aufwand S, nichts am Geld).**

- Lexikon „E-Rechnung für die Abrechnung 2026 an Mieter mit Option“ (Termine aus 0.1, Duldung mit Quelle, Satz zur
  Steuerberatung; die sechs Monate als Frist, deren Versäumen eine Ordnungswidrigkeit ist, § 26a Abs. 2 Nr. 1; was ab
  Januar 2027 vor Stufe 2 anfällt: Voranmeldungen 2027 am zehnten Tag nach dem Zeitraum und der Wechsel aus der
  Kleinunternehmerregelung bei Gesamtumsatz 2026 über 25.000 €), Lexikon „Option beenden“ (unwirksame Option gegen
  Rücknahme, § 14c Abs. 1 Sätze 2 und 3, 15.16), Eintrag in „Was Mietfuchs (noch) nicht kann“, Anleitung „gemischt
  genutztes Haus“ (#697 Punkt 4).
- Verhaltensneutral auf `main`, ohne Migration: `distributeWithinShares` (Verallgemeinerung von `distributeLaborCents`), der
  CII-Schreiber als reine Funktion mit Gegenprobe gegen den vorhandenen Leser `server/src/eInvoice/read.ts` (kein Nutzer
  sieht ihn), `vatTreatmentAt` als reine Funktion ohne Aufrufer.

**Stufe 1: „Abrechnung 2026 als Rechnung und E-Rechnung“. Gemergt 28.02.2027, Release bis 15.03.2027, harte Grenze
30.06.2027.** Alles, was ein Vermieter mit Laden, Praxis oder Büro mit Option braucht, um die Abrechnung 2026 richtig
auszustellen, und alles, worauf deren Zahlen stehen:

1. Art der Einheit (`Unit.kind`, Staffel ab Tag) mit Gewerbe; für Gewerbe Anschreiben und Fristen ohne Wohnraumnormen (§ 578
   Abs. 1, 2 BGB verweist nicht auf §§ 556, 556a, 560; nur auf § 556c Abs. 1, 2), Abrechnungsfrist als Hinweis
   (angemessen, regelmäßig zwölf Monate, keine Ausschlussfrist; BGH XII ZR 22/07). Aus Schritt 1 nur dieser Teil.
2. Umsatzsteuer am Mietverhältnis (`Tenancy.vat` mit `exempt` und `opted`, `onTop`), Bestätigung je Jahr, Vermieterstatus,
   Steuernummer oder USt-IdNr., Anschrift für die Rechnung; **Umstieg der Staffeln** (15.11); **Frage, ob über die
   Vorauszahlungen eine Rechnung besteht** (15.14, § 14 Abs. 5 Satz 2), ohne Antwort keine Rechnung, mit „Nein“ der
   Rechenweg ohne Absetzung der Steuer; **Ende der Umsatzsteuer mit Grund** (Rücknahme der Option oder Wegfall der
   Voraussetzungen, 15.16) samt Sperre der Berichtigung bis zur Zustimmung des Finanzamts; Positionen nur für Gewerbe
   (15.15).
3. Enthaltene Steuer an der Kostenposition: Formular, kompakte Eingangsmaske (Lehre aus #795), Aufteilen, Rhythmus,
   Belegbuchung, **Sammelerfassung „Umsatzsteuer der Positionen nachtragen“** (15.11), Vorbelegung aus E-Rechnungen
   (`vatGroups`) und Voreinstellungen je Kostenart (15.1).
4. Regeln in shared/: Register, `vatTreatmentAt`, `monthSoll` brutto mit Steuer, `vatInPaid`, `Statement.charge` mit
   `chargeOf`, Rechnungsnummer und Kurzzeichen.
5. Mietkonto: Soll brutto mit Spalte „davon USt“, Tilgung unverändert; Monate als bezahlt brutto; Kontoauszug unverändert
   (grün beim Brutto-Soll, wie heute).
6. Abrechnungs-Engine (6.1 bis 6.3), Heizung (6.5) mit Lieferung und Vorrat, getrennte Heizkostenabrechnung als eigene
   Rechnung.
7. Druck „Rechnung auf einer Seite“, Rechenweg, Kontrollansicht, Kacheln, zwei Stände (#786) mit `charge`, offene Posten
   und Zahlungserinnerung (#784) brutto mit „davon USt“ (Stellen 63 bis 65).
8. Rechnung und E-Rechnung (Abschnitt 8): Nummer, Archiv in der gemeinsamen Dokumentenablage (16.1), CII-Schreiber, lesbare
   PDF aus demselben Modell, ZIP, Berichtigung (nach Rücknahme der Option erst mit Datum der Zustimmung, 15.16).
9. Formate: eingefrorener Stand Format 2, Abrechnungs-JSON `version` 2, „Ergebnis je Mieter“ mit Spalten am Ende (5.8).
10. Golden C1 bis C5 mit C1b (Abschnitt 3, 15.14, 15.15), D, G1, G3, G4 (Rücknahme), `vat-neutral.test.ts`, Steuerbanner (0.3).

**Stufe 2: „Steuer, Stellplatz, Vorwegabzug“. Release bis 30.06.2027** (vor den Erklärungen 2026, § 149 Abs. 2 AO):

- Anlage V Zeilen 26 bis 28, 79, 83, 84 (Vordruck 2026 vorher amtlich lesen), Steuerübersicht netto und brutto (15.8),
  Belege-ZIP mit Umsatzsteuer.csv und Ordnern aus der Dokumentenablage;
- „Zahlen für Ihre Umsatzsteuer“: Voranmeldung je Zeitraum und Jahreserklärung, nur Zahlen zum Übertragen (15.4);
- Vorsteueraufteilung nach § 15 Abs. 4 UStG (Nutzflächen), Absicht im Leerstand (2.6, 15.3);
- Zahlungen an und vom Finanzamt mit Zuordnung aus dem Kontoauszug (15.5), dazu die Sondervorauszahlung bei monatlicher
  Abgabe mit Fristverlängerung (§§ 47, 48 UStDV; 2.8) als eigene Zahlung und Frist;
- Löschsperre für **erhaltene** Rechnungen an Positionen, aus denen Vorsteuer abgezogen wird (§ 14b Abs. 1 Satz 1; 16.1);
  erst hier, weil Stufe 1 noch keine Vorsteuer abzieht;
- Stellplatz und Garage (`parking`, Fragen 1 bis 4 in Abschnitt 4 und 15.13, Frage 4 mit drei Antworten und auch beim
  Kleinunternehmer), Rechnung des Kleinunternehmers nach § 34a UStDV an ein Unternehmen oder eine juristische Person
  (15.10, Fall A2), Kleinunternehmergrenze (Fälle A, B, F),
  Kontoauszug mit Netto-Soll, Steuer und Brutto-Soll (#769: 50,00 und 9,50 €), Sammelüberweisung;
- Dauerrechnung als Druck (sonstige Rechnung) mit Hinweis bei Änderung (15.9);
- Vorwegabzug (#697 Teil 2), Teiloption (Fall E2), übrige Folgen der Art (Mieterhöhung, Kautionsgrenze, § 35a,
  verbilligte Vermietung, Zeile 26);
- KI liest den Steuerausweis (15.6); Kaution und Aufstellung mit „davon USt“; Mieterwechsel.

**Stufe 3: „E-Rechnung überall“. Release bis 30.11.2027** (vor dem 01.01.2028):

- Dauerrechnung als E-Rechnung, Mietvertrag als eingebetteter Anhang (BG-24) aus der Dokumentenablage; neue Dauerrechnung
  bei Mieterhöhung oder neuer Vorauszahlung als E-Rechnung;
- Angabe bei Ist-Versteuerung ab Rechnungen nach dem 31.12.2027 (JStG 2024 Art. 27, nur Wiedergabe; im heute abrufbaren
  § 14 Abs. 4 steht keine Nr. 6a; vor Stufe 3 am dann geltenden Text lesen);
- Schritt 0 (Nutzung als eine Staffel) als Aufräumen; XRechnung oder hybrides PDF nur, wenn ein Nutzer es braucht (8);
- Fristen der Umsatzsteuer im iCal-Export, falls 0.22 ihn bis dahin nicht schon mitbringt (16.3).

Der Arbeitsplan (Abschnitt 9) gilt je Stufe: Schritte 0 bis 10 sind darauf verteilt wie oben; für jede Stufe ein
eigener Sammelzweig (`feat/umsatzsteuer-1`, `feat/umsatzsteuer-2`, `feat/umsatzsteuer-3`; Stufe 0 ohne Sammelzweig, als
einzelne PRs gegen `main`) mit PRs je Schritt, Integrationsdurchsicht und Praxislauf, gemergt nach `main` als Ganzes
direkt vor ihrem Release, Stufe 1 bis zum 28.02.2027.

### 0.3 Stufenregel: was zwischen den Stufen gilt

1. **Keine Zahl behauptet eine Trennung, die sie nicht hat.** Eine Stelle, die eine Stufe noch nicht ändert, rechnet für einen
   Mieter mit Umsatzsteuer brutto wie heute (Kontoauszug, Tilgung, QR-Code: das ist richtig, denn gezahlt wird brutto) oder
   zeigt den Hinweis `vat.not-yet` mit Betrag und Stufe. In Stufe 1 betrifft das vor allem die Steuerseite: Für ein Objekt
   mit Mieter mit Umsatzsteuer steht dort „Die Mieten von {Mieter} enthalten {Betrag} € Umsatzsteuer (vereinnahmt 2026).
   Sie gehören in Zeile 27 der Anlage V; Mietfuchs trennt sie dort ab dem nächsten Release.“ Der Betrag kommt aus
   `vatInPaid`, das es ab Stufe 1 gibt.
2. **Eine Frage erscheint erst mit der Stufe, die ihre Antwort richtig verarbeitet.** Stellplatz mit Umsatzsteuer und
   Teiloption gibt es erst in Stufe 2; bis dahin bleibt der Lexikon-Hinweis zur Garage (#323) stehen.
3. Golden-Tests bleiben in jeder Stufe in allen bisherigen Feldern centgenau gleich (I5); `vat-neutral.test.ts` kommt mit
   Stufe 1 und läuft ab dann in jeder Stufe.
4. Formatwechsel (Format 2 des eingefrorenen Stands, `version` 2 des Abrechnungs-JSON, neue CSV-Spalten) nur in Stufe 1; die
   späteren Stufen fügen nur Felder hinzu.

### 0.4 Abgleich mit `main` (f7831107)

| Neu seit der dritten Fassung | Wo | Folge im Plan |
| --- | --- | --- |
| „Ergebnis je Mieter“ veröffentlicht (#773, 0.20.0) | server/src/tenantOverview.ts (`OVERVIEW_CSV_HEADER`), shared/tenantOverview.ts nur Typen | 5.8 neu: Spalten am Ende, Bedeutung von `Kosten (EUR)` bleibt |
| Kennzahlen gemergt (#760) | shared/settlementTotals.ts | Stelle 26 unverändert gültig |
| Offene Posten, Zahlung für eine Abrechnung, Zahlungserinnerung (#784, #763) | server/src/settlementClaims.ts (`balancesIn`, `closedBalancesOf`, `settlementLedgerOf`, `openSettlementsOf`), client/src/settlementReminder.ts, settlementClaimsView.ts | neue Stellen 63, 64 |
| Zwei Stände nach dem Abschluss, Abschließen mit Blick auf Warnungen, vorläufiger Stand mit Frist (#786, #787) | client/src/closedStand.ts, server/src/settlementDiff.ts (`deviation`), client/src/despiteErrors.ts | Stelle 56 erweitert, neue Stelle 65; die Sperre aus 6.3 Nr. 1 gilt auch für „trotz Warnungen abschließen“ |
| Mieterhöhung „Angaben fehlen“ (#803) | server/src/rentIncrease.ts, client/src/rentIncreaseForm.ts | Stelle 12: für Gewerbe, Stellplatz, Lager ein eigener Zustand „gilt nicht für diese Einheit“, nicht „Angaben fehlen“ |
| dieselbe IBAN an mehreren Mietverhältnissen, Aufteilung, Merken (#772, #779) | server/src/bank/match.ts (`lookupTenancy`, `suggest`, `suggestWithSettlement`), importSuggest.ts, linkPlan.ts | Stellen 7, 49; Netto-Soll und Steuer kommen in Stufe 2 in dieselbe Vorschlagslogik |
| Korrekturwege, Zahlung berichtigen (#775) | Mietkonto | Stelle 9: eine berichtigte Zahlung ändert `vatInPaid`, nie eine ausgestellte Rechnung |
| Ein Eingang für Belege (#783) | client/src/pages, belegeView.ts | Stellen 14, 15: Feld „enthaltene USt“ auch in der kompakten Maske |
| Formatkennung im Abschluss (#771) | server/src/frozenStand.ts `FROZEN_FORMATS` mit Format 1 | 5.7: Format 2 schließt daran an |
| E-Rechnung lesen liegt im Server | server/src/eInvoice/ (`read.ts`, `check.ts`, `toRaw.ts`); client/src/eInvoiceXml.ts prüft nur die Dateiart | 6.4, 8: Gegenprobe gegen `readModel` |
| Mietfuchs erzeugt PDF ohne Browser | client/src/eInvoicePdf.ts (E-Rechnung als A4-PDF mit pdf-lib), client/src/tenantFolder.ts (Belegmappe) | 8: Die Aussage der dritten Fassung „Mietfuchs erzeugt sein PDF heute nicht selbst“ ist überholt; Entscheidung neu begründet |
| Kaution | shared/deposit.ts, client/src/depositLetter.ts | Stelle 57 |
| calc.ts umgebaut (11.494 Zeilen) | | 6.4 nennt Funktionen statt Zeilen |

## 1. Ziel und Abgrenzung

### Ziel

Ein privater Vermieter, der eine Garage oder einen Stellplatz an jemanden ohne Wohnung bei ihm vermietet, ein Ladenlokal,
eine Praxis oder ein Büro im Haus hat, mit oder ohne Option nach § 9 UStG, kann mit dem Release „Gewerbe und
Umsatzsteuer“ **jede Stelle von Mietfuchs, an der Geld steht, richtig benutzen** (Abschnitt 7):

1. die Art jeder Einheit angeben (Wohnung, Gewerbe, Stellplatz/Garage, Lager), mit passenden Texten und Fristen und mit
   Vorwegabzug für Gewerbe, das höhere Kosten verursacht (#697),
2. am Vertrag sagen, ob Umsatzsteuer anfällt, und einmal, ob er Voranmeldungen abgibt; als Kleinunternehmer ohne
   Umsatzsteuer, aber mit dem richtigen Hinweis,
3. Mietkonto, Kontoauszug, Zahlungs-QR-Code, „Monate als bezahlt erfassen“ und Kaution mit Soll brutto und „davon
   Umsatzsteuer“ führen, auch wenn Miete und Steuer getrennt eingehen (#769: 50,00 € und 9,50 €),
4. die Betriebskostenabrechnung netto umlegen, die Umsatzsteuer ausweisen, die Vorauszahlungen mit ihrer Steuer absetzen,
   mit allen Angaben einer Rechnung, und **an Unternehmer als E-Rechnung** (EN 16931, Syntax CII) erzeugen,
5. die Dauerrechnung (Mietvertrag) ausstellen bzw. bei einer Änderung neu ausstellen,
6. die Anlage V mit den Zeilen 26, 27, 28, 79, 83 und 84 und eine Übersicht „Zahlen für Ihre Umsatzsteuer“ bekommen.

**Wer keine Umsatzsteuer hat, merkt nichts.** Die Voreinstellungen (Art „Wohnung“, Umsatzsteuer „keine“) ergeben das
heutige Verhalten. Neu sieht er die Frage nach der Art einer Einheit (vorbelegt „Wohnung“); nur wer eine Einheit selbst
auf „Stellplatz oder Garage“ stellt, wird gefragt, ob der Mieter eine Wohnung bei ihm hat, und nur wer „Gewerbe“ wählt, ob
Umsatzsteuer vereinbart ist (Voreinstellung „Nein“). Die Frage nach der Absicht im Leerstand erscheint erst nach einem
Mietverhältnis mit Umsatzsteuer. Golden-Tests (settlement-golden, tax-golden, tax-received-golden,
period-golden, heating-golden, heating-period-golden, db-golden) bleiben centgenau grün; Abschnitt 7 weist das je Stelle nach.

### Ausdrücklich nicht

- **Keine Umsatzsteuer-Voranmeldung, keine Jahreserklärung, keine Übermittlung an ELSTER**, keine Buchführung, kein
  Kontenrahmen. Mietfuchs liefert Zahlen aus seinem Bestand und sagt, was fehlt.
- **Keine Verwaltung für Dritte** (§ 34c GewO, #91).
- Keine Berichtigung nach § 15a UStG (nur Hinweis mit Anlass); keine Vorsteuer aus Anschaffung oder Herstellung des Gebäudes
  (Hinweis: nicht über die Abschreibung, § 9b EStG).
- Kein Mieterstrom, keine eigene Lieferung von Heizgas oder Heizöl durch den Vermieter (eigenständige Lieferungen, BFH XI R
  8/21; UStAE 4.12.1 Abs. 5 Satz 5), keine kurzfristige Beherbergung, keine Betriebsvorrichtungen.
- **Keine Steuerschuld nach § 13b UStG**: Bezieht der Vermieter etwa eine Werklieferung eines im Ausland ansässigen
  Handwerkers, schuldet er als Unternehmer die Steuer (§ 13b Abs. 2 Nr. 1, Abs. 5 Satz 1; auch bei Kleinunternehmern und
  bei nur steuerfreier Vermietung, weil auch sie Unternehmer sind). Mietfuchs rechnet das nicht; das Lexikon nennt es, und
  eine Kostenposition mit dem Vermerk „Steuerschuldnerschaft des Leistungsempfängers“ (KI oder E-Rechnung, Kategorie AE)
  bekommt einen Hinweis.
- Umsätze außerhalb der Vermietung (Photovoltaik, Nebentätigkeit) nur als eine Zahl je Jahr für die Kleinunternehmergrenze.
- Nutzungsentschädigung nach § 546a BGB nach Vertragsende: Mietfuchs führt sie wie Miete (so steht sie im Mietkonto); ob sie
  umsatzsteuerlich Entgelt ist, ist **offen** (UStAE 1.3 behandelt es nur für Leasing); das Lexikon sagt es.
- Mahngebühren und Verzugszinsen sind nicht steuerbar (echter Schadensersatz, UStAE 1.3 Abs. 1 und 6); Mietfuchs rechnet
  keine Mahngebühren, und wo es einen Rückstand oder Zinsen nennt, steht keine Umsatzsteuer darauf.

### Verhältnis zu anderen Issues

- **#697 Gewerbe** ist Teil dieses Vorhabens, nicht seine Voraussetzung von außen: Art der Einheit (Schritt 1) und
  Vorwegabzug (Schritt 2). Begründung, warum der Vorwegabzug unter „vollständig“ fällt: Ein Gewerbe mit Option steht
  praktisch immer in einem gemischt genutzten Haus; verursacht es höhere Kosten (Müll, Wasser, Versicherungszuschlag), ist
  die Abrechnung der Wohnungsmieter ohne Vorwegabzug angreifbar. Ein Release „Gewerbe“, das das nicht kann, wäre an genau
  dieser Stelle unvollständig. Wann ein Vorwegabzug geboten ist, wird in Schritt 2 an der Rechtsprechung des VIII. Senats im
  Volltext belegt (#697 nennt bewusst keine Entscheidung; die vierte Fassung nennt sie in 2.11). Die Rechenweise des Entwurfs (Rest nach
  dem Schlüssel über **alle** Einheiten, Fall C2) ist die der Gegenprüfung und mit derselben Belegpflicht versehen.
- **#220 Zahlungsdatum**: Die Vorsteuer hängt an Leistung und Rechnung (§ 15 Abs. 1 Satz 1 Nr. 1 UStG), ab Rechnungen nach
  dem 31.12.2027 bei Leistungen eines Ist-Versteuerers an der Zahlung (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 2 n. F., JStG 2024
  Art. 27). Die Kostenposition hat **kein Rechnungsdatum** (nur Leistungszeitraum, „Bezahlt am“, Steuerjahr); Schritt 4
  ergänzt es als freiwillige Angabe (vorbelegt aus E-Rechnung und KI). #220 bleibt sonst unberührt.
- **#698 § 35a EStG**: Für Gewerbe druckt Mietfuchs keine Bescheinigung (Schritt 1).
- **#141 Schlüssel merken**: Die enthaltene Umsatzsteuer wird aus dem Vorjahr nicht übernommen (wie Betrag und Lohnanteil).
- **#773 Ergebnis je Mieter**: mit 0.20.0 veröffentlicht; die Spalten für Umsatzsteuer kommen am Ende dazu (5.8, vierte
  Fassung).
- **#784, #786, #787, #803** (seit der dritten Fassung gemergt): Stellen 12, 56, 63 bis 65 (Abschnitt 0.4).
- **0.22 „Wartung in voller Ausprägung“** (#801, #802, #192): Dokumentenablage, Geräteschlüssel, iCal; Schnittstellen in
  Abschnitt 16.
- **#312, #323** sind erledigt; das Lexikon `garageVat` wird ersetzt.

## 2. Rechtslage

Fundstellen, alle abgerufen am 29.11.2026:

- [UStG] https://www.gesetze-im-internet.de/ustg_1980/ (`__2.html`, `__4.html`, `__9.html`, `__10.html`, `__12.html`,
  `__13.html`, `__13b.html`, `__14.html`, `__14c.html`, `__15.html`, `__15a.html`, `__17.html`, `__18.html`, `__19.html`,
  `__20.html`, `__27.html`). § 27 Abs. 38 und § 13b Abs. 2, 5 wörtlich gelesen.
- [UStDV] https://www.gesetze-im-internet.de/ustdv_1980/ (`__31.html`, `__33.html`, `__34a.html`, `__44.html`, `__46.html`).
- [EStG] https://www.gesetze-im-internet.de/estg/__9b.html, `__11.html`.
- [UStAE] konsolidierte Fassung, Stand 13.11.2026,
  https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf
  (darin gelesen: 1.3, 2.1, 3.10, 4.12.1, 4.12.2, 9.1, 9.2, 10.1, 14.5 Abs. 10 bis 17, 14.7a, 15.12, 15.17, 15a.2, 19.1 bis
  19.3); 13.1, 13.4, 13.5, 14.1, 14.5 Abs. 17, 14.8, 17.1: Original, Stand 13.11.2026 (gelesen 05.12.2026, 17.3).
- [BMF-E25] BMF-Schreiben vom 15.10.2025, III C 2 - S 7287-a/00019/007/243, BStBl I S. 1806,
  https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-10-15-einfuehrung-obligatorische-e-rechnung.pdf
- [BMF-E26] BMF-Schreiben vom 15.10.2026, III C 5 - S 7287-a/00019/021/017,
  https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2026-10-15-obligatorische-elektronische-rechnung.html
  (Original: im BMF-PDF gelesen am 05.12.2026, Rn. 2 bis 4, 10 bis 12, 17 bis 23, 26 bis 28 und Anwendungsregelung; vorher
  in einer textgleichen Kopie).
- [BMF-E24] BMF-Schreiben vom 15.10.2024, BStBl I S. 1320 (Kopie lstn.niedersachsen.de, die BMF-Adresse lieferte 404),
  Rn. 45 bis 48, 62 bis 65, gelesen 05.12.2026; vom [BMF-E25] geändert, nicht ersetzt.
- [BMF-FAQ] https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html (Stand 29.10.2026).
- [BMF-2020] BMF-Schreiben vom 30.06.2020, III C 2 - S 7030/20/10009 :004, BStBl I S. 584 (Kopie bvmed.de; Link des BMF lieferte 404); Rz. 24 wörtlich bestätigt 05.12.2026.
- [BMF-2020b] BMF-Schreiben vom 04.11.2020, III C 2 - S 7030/20/10009 :016, BStBl I S. 1129 (Kopie ingenieurkammer.de;
  BMF-Adresse 404): keine Aussage zur Nebenkostenabrechnung; Rz. 15 ordnet Sonderzahlungen zeitanteilig der Hauptleistung zu.
- [BMF-BG] BMF-Schreiben vom 09.04.2026, III C 2 - S 7104/00030/006/041, BStBl I S. 640 (Bruchteilsgemeinschaft; eingearbeitet
  in UStAE 2.1 Abs. 2a).
- [BGH-29/24] BGH, Urteil vom 15.01.2025, XII ZR 29/24; [BGH-6/20] BGH, Urteil vom 30.09.2020, XII ZR 6/20: Original
  (NeuRIS KORE304022020), gelesen 05.12.2026.
- [BGH-22/07] BGH, Urteil vom 27.01.2010, XII ZR 22/07 (Geschäftsraummiete, Abrechnungsfrist): Original (NeuRIS
  KORE315202010), gelesen 05.12.2026.
- [BGH-VIII] VIII ZR 93/15, VIII ZR 45/10, VIII ZR 118/11, VIII ZR 79/16: Original (NeuRIS), gelesen 05.12.2026. VIII ZR 78/05
  und VIII ZR 251/05: **nicht im Original** (nicht im Portal; nur zitiert in VIII ZR 45/10 Rn. 21, 22).
- [BFH] V R 15/21 vom 07.12.2023, XI R 8/21 vom 17.07.2024 (Volltext); V R 41/19 vom 10.12.2020, XI R 31/09 vom 10.08.2016,
  V R 37/14 vom 11.11.2015, V R 7/23 (Beschluss vom 17.08.2023) nur in Wiedergaben; XI B 33/12 (Beschluss vom 10.01.2013,
  NeuRIS STRE201350127) und XI R 4/17 (Urteil vom 10.04.2019, Leitsatz, Rn. 31, 46): Original, gelesen 05.12.2026.
- [EuGH] C-42/14 (16.04.2015) und C-173/88 (13.07.1989): Original (EUR-Lex, deutsche Fassung), gelesen 05.12.2026.
  C-332/14 **nicht im Original gelesen** (nicht belegt).
- [EStH] H 9b und H 11 EStH 2024, https://esth.bundesfinanzministerium.de/esth/2024/
- [AnlV25] Vordruck Anlage V 2025 („2025AnlV101 - September 2025 -“),
  https://www.finanzamt.nrw.de/dokumente/anlage-v-einkuenfte-aus-vermietungverpachtung-bebauter-grundstuecke-2025; Anleitung
  2024 in privater Kopie (wie client/src/anlageV.ts). Vordruck und Anleitung 2026: **nicht belegt** (am 05.12.2026 nicht
  amtlich abrufbar; nächste Quelle das BMF-Schreiben vom 13.08.2026 zu den Vordrucken, nicht gelesen).
- [JStG24] Jahressteuergesetz 2024 vom 02.12.2024, BGBl. 2024 I Nr. 387, Art. 25 und 27 (Wiedergabe).
- [JStG26] Jahressteuergesetz 2026, BR-Drs. 693/26 (Gesetzesbeschluss des Bundestags vom 12.11.2026), Art. 13 bis 17, 35:
  Original, gelesen 05.12.2026; **noch nicht verkündet** (Bundesrat bis 18.12.2026). §§ 14 (außer redaktionell Abs. 7
  Satz 2), 19, 27 Abs. 38, 18 Abs. 2 bleiben unverändert. Nach der Verkündung prüfen, ob der Text gleich blieb.

### 2.1 Befreiung und ihre Ausnahmen

- Steuerfrei ist „die Vermietung und die Verpachtung von Grundstücken“ (§ 4 Nr. 12 Satz 1 Buchst. a), für Wohnungen **und**
  Gewerberäume. „Nicht befreit sind … die Vermietung von Plätzen für das Abstellen von Fahrzeugen“ (Satz 2), dazu kurzfristige
  Beherbergung, Campingplätze, Betriebsvorrichtungen (zu diesen als Nebenleistung BFH V R 7/23 und BMF vom 19.10.2026, UStAE
  4.12.10; für Mietfuchs ohne Folge).
- Satz 19 % (§ 12 Abs. 1); der gesondert vereinbarte Stellplatz ist nie ermäßigt (UStAE 12.16 Abs. 5). Register:
  `ustg.standard-rate` mit 16 % vom 01.07. bis 31.12.2020.
- **Stellplatz als Nebenleistung**: steuerfrei, wenn derselbe Mieter beim selben Vermieter auch die Wohnung mietet, auch mit
  getrenntem und später geschlossenem Vertrag, und der Platz „Teil eines einheitlichen Gebäudekomplexes ist oder sich in
  unmittelbarer Nähe des Grundstücks befindet (z. B. Reihenhauszeile mit zentralem Garagengrundstück)“ (UStAE 4.12.2 Abs. 3
  Sätze 4 bis 9); Vorder- und Hinterhaus können ein Komplex sein (BFH V R 41/19 Rz. 20, Wiedergabe). Der EuGH verlangt nur
  denselben Gebäudekomplex, denselben Vermieter und denselben Mieter (C-173/88 Rn. 15, 16, Original); die „unmittelbare
  Nähe“ steht nur im UStAE (4.12.2 Abs. 3, Stand 13.11.2026) und erweitert die Befreiung. Mietet der Sohn, ist es
  eine eigenständige steuerpflichtige Leistung (Beispiel 3). Ein zeitlicher Zusammenhang wird nicht verlangt.
- **Folge für #769**: Ein Stellplatz in einem anderen Objekt ist nur dann steuerpflichtig, wenn er **nicht in unmittelbarer
  Nähe** liegt. Die Entfernung nennt keine Quelle (**offen**); der EuGH kennt nur den Gebäudekomplex (C-173/88 Rn. 16), die
  Nähe ist eine Erweiterung der Verwaltung, der Mietfuchs folgt und die das Lexikon so nennt. Mietfuchs fragt deshalb nach (Abschnitt 4) und entscheidet nicht
  aus den Objekten.

### 2.2 Option (§ 9 UStG) und Nebenkosten

- Option nur bei Umsatz „an einen anderen Unternehmer für dessen Unternehmen“ (Abs. 1) und, bei Grundstücken, nur soweit der
  Mieter es „ausschließlich für Umsätze verwendet oder zu verwenden beabsichtigt, die den Vorsteuerabzug nicht ausschließen.
  Der Unternehmer hat die Voraussetzungen nachzuweisen.“ (Abs. 2). Bagatelle 5 % (UStAE 9.2 Abs. 3); keine Option an Bank,
  Arzt, Gemeinde (9.2 Beispiel 4) und an einen Kleinunternehmer (9.2 Abs. 2 Satz 3); Nachweis formfrei, „im Einzelfall …
  zumindest eine jährliche Bestätigung“ (9.2 Abs. 4).
- Altbauten ohne § 9 Abs. 2 (§ 27 Abs. 2: anderes Unternehmensgebäude vor dem 01.01.1998 fertig und Baubeginn vor dem
  11.11.1993).
- Jeder selbständig nutzbare Teil gesondert (9.2 Abs. 1); Teiloption nur „nach räumlichen Gesichtspunkten (nicht dagegen eine
  bloße quotale Aufteilung)“ (9.1 Abs. 6).
- Formfrei, rücknehmbar bis zur Bestandskraft (9.1 Abs. 3 mit BFH V R 6/12, V R 7/12); nach Rücknahme Steuer nur mit
  berichtigten Rechnungen weg (9.1 Abs. 4). **Die Berichtigung nach einer Rücknahme braucht die Zustimmung des Finanzamts**:
  „in den Fällen der Rückgängigmachung des Verzichts auf die Steuerbefreiung nach § 9 gilt Absatz 2 Satz 3 bis 5
  entsprechend“ (§ 14c Abs. 1 Satz 3 UStG, gelesen 05.12.2026; Einzelheiten 2.3, Bedienung 15.16). Keine gesetzliche
  Mindestbindung; praktisch § 15a (zehn Jahre, § 15a Abs. 1 Satz 2; § 44 UStDV).
- **Kleinunternehmer können nicht optieren** (§ 19 Abs. 1 Satz 2; UStAE 9.1 Abs. 2).
- **Fallen die Voraussetzungen beim Mieter im Lauf des Jahres weg** (er wird Arztpraxis, Kleinunternehmer, nutzt teils
  vorsteuerschädlich über 5 %), ist die Option ab dann unzulässig; ausgewiesene Steuer wird nach § 14c Abs. 1 geschuldet
  (2.3), Vorsteuer kann nach § 15a zu berichtigen sein. Mietfuchs fragt die Bestätigung je Jahr ab und nennt den Fall.
- **Nebenkosten teilen das Schicksal der Miete**: UStAE 3.10 Abs. 5 und 4.12.1 Abs. 5 Satz 3 (Wärme, Wasser, Reinigung,
  Treppenlicht, Strom, Internet und TV als Nebenleistungen; Heizgas und Heizöl als Lieferung des Vermieters nicht, Satz 5).
  Die Rechtsprechung lässt bei Wahl des Anbieters oder Einzelzählern getrennte Leistungen zu (EuGH C-42/14 Tenor 2, Rn. 39,
  45: Zähler „ein wichtiges Indiz“, Original; BFH V R 37/14 vom 11.11.2015 Rz. 19; BFH XI R 8/21 für Mieterstrom; für Wärme offengelassen in
  V R 15/21). Der UStAE vom 13.11.2026 übernimmt das nicht. **Mietfuchs folgt dem UStAE**; das Lexikon nennt die Abweichung.
  Zivilrechtlich sieht der BGH Gebrauchsüberlassung und umgelegte Aufwendungen „als eine - auch umsatzsteuerrechtlich -
  einheitliche Leistung an den Mieter“, unter ausdrücklicher Würdigung von C-42/14 ([BGH-6/20] Rn. 15, dort Grundsteuer und
  Versicherung, nicht Wärme und Wasser; Rn. 16: keine durchlaufenden Posten).

### 2.3 Betriebskostenabrechnung mit Umsatzsteuer

- **Bemessung**: alles, was der Mieter aufwendet (§ 10 Abs. 1 Satz 2), auch eingeforderte Nebenkosten (UStAE 10.1 Abs. 3
  Satz 2); Betriebskosten sind „Bestandteil des steuerbaren Entgelts“, keine durchlaufenden Posten ([BGH-29/24] Rn. 13). Die
  Steuer fällt auf **alle** Umlagen: „Die Steuerpflicht entfällt mithin nicht anteilig insoweit, als einzelne Nebenkosten nicht
  mit Vorsteuern vorbelastet sind.“ ([BGH-6/20] Rn. 14).
- **Netto umlegen**: Der optierende Vermieter hat für vorsteuerbelastete Positionen „lediglich den Nettobetrag“ aufgewendet, er
  legt netto um und schlägt die Steuer auf die Summe ([BGH-29/24] Rn. 19: „Tatsächlich aufgewendet hat er für die
  umsatzsteuerbelasteten Betriebskostenpositionen lediglich den Nettobetrag“). Brutto umlegen und Steuer daraufrechnen ist
  der verbotene Weg. **Eigentumswohnung**: Gibt der Vermieter Kosten aus der Jahresabrechnung der Gemeinschaft weiter, muss
  er deren Umsatzsteuer nicht herausrechnen, wenn die Gemeinschaft nicht auf die Befreiung nach § 4 Nr. 13 UStG verzichtet
  hat ([BGH-29/24] Leitsatz 3; Rn. 22 als Grundsatz: die Bruttobeträge „einschließlich der darin enthaltenen
  Umsatzsteueranteile“ sind der tatsächliche Aufwand; Rn. 31 als Schluss: „nur die Bruttobeträge einzustellen“). Am
  Volltext gelesen am 04.12.2026; die Frage „Rn. 22 oder 31“ der dritten Fassung ist erledigt: beide.
- **Nur wenn vereinbart**: Die Übernahme der Steuer durch den Mieter muss vereinbart sein, und der Vermieter kann die
  Zahlung „nur verlangen, wenn er selbst umsatzsteuerpflichtig ist“ ([BGH-29/24] Leitsatz 1, Wiedergabe des Leitsatzes;
  Rn. 12 sagt es mit „er“ in einem Satz über die Verpflichtung des Mieters, maßgeblich ist der Leitsatz); die Option setzt
  voraus, dass der Mieter Unternehmer ist und die Räume unternehmerisch nutzt (Leitsatz 2); bei „Grundmiete zzgl.
  USt“ ist eine tatrichterliche Auslegung, die die Steuer auch auf die Nebenkosten erstreckt, „revisionsrechtlich nicht zu
  beanstanden“ ([BGH-6/20] Leitsatz, Rn. 17 bis 21; Rn. 9 gibt nur die Auslegung des Landgerichts wieder). Eine Regel des BGH
  ist das nicht; Mietfuchs fragt deshalb weiter nach dem Vertrag. Ohne Vereinbarung ist der Betrag „in
  Entgelt und darauf entfallende Umsatzsteuer aufzuteilen“ (UStAE 10.1 Abs. 3 Satz 4).
- **Entstehung**: Soll mit Ablauf des Voranmeldungszeitraums der Leistung, auch für Teilleistungen (§ 13 Abs. 1 Nr. 1 Buchst.
  a Sätze 1, 2; Monatsmiete als Teilleistung UStAE 13.4 Sätze 1, 2, 6, Beispiel 1); vorab vereinnahmte Vorauszahlungen mit Vereinnahmung
  (Satz 4; UStAE 13.5 Abs. 1). Ist auf Antrag bis 800.000 € Vorjahresumsatz (§ 20 Satz 1 Nr. 1).
- **Satz und Zeitpunkt der Nebenkosten**: Der Satz richtet sich „nach dem Zeitpunkt der Ausführung der jeweiligen
  Hauptleistung (z. B. monatlicher Zins … mit monatlichem Abschlag für die Nebenleistungen und jährlicher Abrechnung der
  Nebenleistungen)“ ([BMF-2020] Rz. 24). **Folge für Mietfuchs**: Die Nebenkosten eines Zeitraums werden den **Monaten** der
  Miete zugeordnet; wechseln Satz oder Steuerpflicht, wird **nach Monaten** geteilt (ein angebrochener Monat des
  Mietverhältnisses mit seinem Anteil nach Kalendertagen, `monthShare`, wie überall in Mietfuchs). Das ist eine Auslegung von
  Rz. 24 (die Rz. regelt den Satzwechsel, nicht den Beginn einer Option), gestützt durch die zeitanteilige Zuordnung in
  [BMF-2020b] Rz. 15 (dort Sonderzahlungen, Kopie); sie steht so im Rechenweg.
- **Abrechnungsspitze** (§ 17 Abs. 1; UStAE 17.1 Abs. 2): Ein **Guthaben** mindert Entgelt und Steuer erst mit der
  tatsächlichen Rückzahlung oder Verrechnung; Mietfuchs ordnet seine Steuer dem Datum der Auszahlung bzw. Verrechnung zu
  (Fall C: −19,00 € im März 2027; UStAE 17.1 Abs. 2 Satz 3: „in dem Besteuerungszeitraum, in dem die Rückgewähr erfolgt“).
  **Nachzahlung**: Die Berichtigung ist „für den Besteuerungszeitraum vorzunehmen, in dem die Änderung der
  Bemessungsgrundlage eingetreten ist“ (§ 17 Abs. 1 Satz 8 UStG), je Voranmeldungszeitraum (§ 18 Abs. 1 Satz 3: „§ 17 [ist]
  entsprechend anzuwenden“). Wann das bei einer nachträglichen Erhöhung des Entgelts ist, sagt die Verwaltung: „Dies gilt
  entsprechend für den Fall der nachträglichen Erhöhung des Entgelts (vgl. BFH-Urteil vom 10.04.2019 – XI R 4/17 …)“ (UStAE
  17.1 Abs. 2 Satz 4), also wie beim Guthaben im Zeitraum der **tatsächlichen Zahlung**; zu erklären ist der Steuerbetrag,
  „den der Unternehmer tatsächlich vereinnahmt hat“ (XI R 4/17 Rn. 31; alles Original, UStAE Stand 13.11.2026, gelesen
  05.12.2026). Ob eine Nachzahlung aus der Abrechnung eine solche Erhöhung ist oder schon Teil des vereinbarten Entgelts der
  monatlichen Teilleistungen (13.1 Abs. 1 Satz 3: Entstehung „nicht auf bereits fällige Entgeltansprüche beschränkt“; 13.4
  Satz 6), sagt keine gelesene Quelle zur Nebenkostenabrechnung. **Voreinstellung seit der sechsten Fassung**: Die Steuer der
  Nachzahlung gehört in den Zeitraum ihrer Zahlung bzw. Verrechnung, für Soll- und Ist-Versteuerer gleich, bei Raten je Rate
  anteilig; das Lexikon nennt die andere Lesart. Der **Satz** richtet sich weiter nach dem Monat der Miete (Rz. 24; XI R 4/17
  Rn. 46: Recht zur Zeit des Umsatzes), nur der **Zeitraum der Anmeldung** folgt der Zahlung. (Die fünfte Fassung nahm das
  Datum der Abrechnung und gab 17.1 Abs. 2 Satz 4 mit einem Satz wieder, der dort nicht steht; 17.3 Nr. 1.)
- **Mietminderung** mindert Entgelt und Steuer (§ 17 Abs. 1). In Mietfuchs ist eine Minderung eine geringere Zahlung oder
  eine geänderte Staffel; auf das Gezahlte entfällt anteilig Steuer (5.4), eine Minderung der Staffel mindert das Soll samt
  Steuer.
- **Die Abrechnung als Rechnung**: jedes Dokument, mit dem abgerechnet wird (§ 14 Abs. 1 Satz 1; UStAE 14.1 Abs. 1 Sätze 1, 3, 4: „Es
  reicht aus, wenn sich aus dem Inhalt des Dokuments ergibt, dass der Unternehmer über eine Leistung abrechnet“; die
  Nebenkostenabrechnung darunter zu fassen ist Subsumtion). BFH XI B 33/12 betrifft den Mietvertrag mit Zahlungsbelegen
  (Leitsatz 2, Rn. 14), nicht die Abrechnung; Leitsatz 1 (Rn. 10): eine spätere Rechnung wirkt nicht als Berichtigung zurück,
  wenn vorher keine Rechnung bestand (Original, gelesen 05.12.2026). Pflichtangaben § 14 Abs. 4 Satz 1 Nr. 1 bis 10, ab Rechnungen nach dem 31.12.2027 bei Ist-Versteuerung Nr. 6a
  „Versteuerung nach vereinnahmten Entgelten“ ([JStG24] Art. 27).
- **Rechnungsnummer**: „eine oder mehrere Zahlen- oder Buchstabenreihen“, „lückenlose Abfolge … nicht zwingend“ (UStAE 14.5
  Abs. 10); separate Nummernkreise etwa für „Bestandsobjekte“ zulässig, die Nummer muss einmalig und dem Kreis zuzuordnen sein
  (Abs. 11). Bei E-Rechnungen über Dauerschuldverhältnisse genügt eine einmalige Nummer aus dem Vertrag (Objekt-, Wohnungs-,
  Mieternummer, Abs. 12). Keine Nummer brauchen Kleinbetragsrechnung und Kleinunternehmer (Abs. 14).
- **Berichtigung** (UStAE 14.11 Abs. 1, im Original gelesen): durch ein Dokument, „das spezifisch und eindeutig auf die
  Rechnung bezogen ist“, regelmäßig mit der Nummer der ursprünglichen Rechnung; „eine neue Rechnungsnummer für dieses Dokument
  ist nicht erforderlich“ (Satz 5); es muss die Form der §§ 14, 14a erfüllen, bei einer E-Rechnung „ebenfalls in der für diese
  vorgeschriebenen Form (unter Verwendung des entsprechenden Rechnungstyps)“ (Satz 7). Eine bloße Änderung der Bemessungsgrundlage
  nach § 17 (Guthaben, Minderung) braucht keine Berichtigung (14.11 Abs. 4).
- **Vorauszahlungen absetzen** (§ 14 Abs. 5 Satz 2; UStAE 14.8 Abs. 7). **Nur wenn über die Teilentgelte Rechnungen
  ausgestellt sind**: abzusetzen sind die Teilentgelte und die Steuer darauf, „wenn über die Teilentgelte Rechnungen im Sinne
  der Absätze 1 bis 4 ausgestellt worden sind“ (§ 14 Abs. 5 Satz 2, gelesen 05.12.2026; Gegenprüfung 17 Nr. 2, MUSS). Ist der Mietvertrag keine
  Rechnung (keine Dauerrechnung, 15.9; ein Vertrag mit **bedingtem** Ausweis wie „zuzüglich Umsatzsteuer, sofern der
  Vermieter optiert“ ist keine, UStAE 14.1 Abs. 18 Satz 3; BFH XI B 33/12 Rn. 12), gibt es über die Vorauszahlungen 2026 keine Rechnung; dann weist die Abrechnung
  Entgelt und Steuer des **ganzen** Zeitraums aus, und die Vorauszahlungen werden nur als Zahlung abgezogen (BT-113 brutto,
  keine Steuer abgesetzt). Ist er eine, werden Teilentgelte und Steuer abgesetzt. Beides falsch herum ist teuer: im einen
  Fall fehlt dem Mieter die Rechnung für die Vorsteuer der Vorauszahlungen, im anderen steht die Steuer zweimal in Rechnungen
  (§ 14c Abs. 1). Mietfuchs fragt deshalb am Mietverhältnis (Stufe 1, 15.14) und stellt ohne Antwort keine Rechnung aus
  (6.3 Nr. 2). Die Verwaltung nennt die Folge einer Endrechnung, die trotz Rechnungen nicht absetzt: der auf die
  Vorauszahlungen entfallende Teil wird „zusätzlich nach § 14c Abs. 1 UStG geschuldet“, heilbar durch eine berichtigte
  Endrechnung nach § 17 Abs. 1 (UStAE 14.8 Abs. 10). **Dritter Weg bei „Ja“: die Restrechnung** nur über das restliche
  Entgelt, ohne Angabe der Vorauszahlungen (14.8 Abs. 11); für E-Rechnungen empfiehlt das BMF sie („Es bietet sich … an,
  stattdessen eine Restrechnung zu stellen“, [BMF-E24] Rn. 48). Wann Mietfuchs sie anbietet, steht in 15.14.
- **Dauerrechnung**: Vertrag mit den Angaben des § 14 Abs. 4 ist Rechnung (UStAE 14.1 Abs. 17); besteht
  E-Rechnungspflicht, ist zum Vertrag als sonstiger Rechnung zusätzlich eine berichtigende E-Rechnung auszustellen (14.1
  Abs. 17 Satz 4, Original, Stand 13.11.2026); Zeitraum aus den
  Zahlungsbelegen (14.1 Abs. 18; 14.5 Abs. 17). Bei E-Rechnungspflicht genügt **einmalig** eine E-Rechnung für den ersten
  Teilleistungszeitraum mit dem Vertrag als eingebettetem Anhang oder klarer Kennzeichnung als Dauerrechnung (14.5 Abs. 17
  Satz 4); ändern sich Pflichtangaben, „(z. B. bei einer Mieterhöhung)“, ist eine neue E-Rechnung nötig (Satz 5; 14.1 Abs. 19).
  Ohne E-Rechnung bleibt eine Dauerrechnung nur wirksam, wenn sie „zulässigerweise als sonstige Rechnung erteilt“ wurde (14.1
  Abs. 19 Satz 4): vor dem 01.01.2027 ([BMF-E24] Rn. 46) oder für Umsätze 2027 unter § 27 Abs. 38 Nr. 2 (Vorjahresumsatz bis
  800.000 €). Folgen für Stufe 1 und 2 in 15.9.
- **Rechnungspflicht** binnen sechs Monaten, „wenn der Umsatz nicht nach § 4 Nummer 8 bis 29 steuerfrei ist“ (§ 14 Abs. 2
  Satz 2, gelesen 05.12.2026); die Befreiung des Kleinunternehmers nach § 19 fällt nicht darunter. An einen Unternehmer für
  dessen Unternehmen (Nr. 1), als E-Rechnung nur, „wenn der leistende Unternehmer und der Leistungsempfänger im Inland …
  ansässig sind“ (Nr. 1 Halbsatz 2); an eine juristische Person, die nicht Unternehmer ist, als sonstige Rechnung (Nr. 2);
  an andere bei steuerpflichtigen Grundstücksleistungen (Nr. 3), darunter der Stellplatz
  (UStAE 14.2 Abs. 1 Satz 1 mit 3a.3 Abs. 4 Satz 4 Nr. 2), dann mit Hinweis auf die Aufbewahrungspflicht (Nr. 9; UStAE 14.5
  Abs. 23).
- **Kleinbetragsrechnung** bis 250 € brutto (§ 33 UStDV), immer als sonstige Rechnung zulässig. Maßgeblich ist der
  „Gesamtbetrag“ der Rechnung (§ 33 Satz 1), bei der Abrechnung also die Summe brutto (BT-112), nicht der Saldo nach den
  Vorauszahlungen: Ein Guthaben von 19 € macht eine Abrechnung über 2.737 € nicht zur Kleinbetragsrechnung (§ 33 Satz 1
  UStDV: „Eine Rechnung, deren Gesamtbetrag 250 Euro nicht übersteigt“, gelesen 05.12.2026; Gegenprüfung 17 Nr. 12).
- **Rundung** kaufmännisch, „nach Cent genau“ (UStAE 14.5 Abs. 20; [BMF-E26] Rn. 17); je Position oder je Rechnung ist nicht
  geregelt; Mietfuchs rundet einmal je Rechnung und Satz (Auslegung, § 14 Abs. 4 Nr. 8 „auf das Entgelt“).
- **§ 14c** (gelesen 05.12.2026): Weist der Vermieter für eine steuerfreie Vermietung (unwirksame oder fehlende Option,
  Stellplatz als Nebenleistung) Steuer aus, ist das ein **unrichtiger** Ausweis nach § 14c **Abs. 1** (UStAE 14c.1 Abs. 1
  Satz 5 und Satz 7 Nr. 3); „Berichtigt er den Steuerbetrag gegenüber dem Leistungsempfänger, ist § 17 Abs. 1 entsprechend
  anzuwenden“ (Satz 2), also ohne Zustimmung des Finanzamts. **Anders, wenn der Vermieter die Option zurücknimmt**: „in den
  Fällen der Rückgängigmachung des Verzichts auf die Steuerbefreiung nach § 9 gilt Absatz 2 Satz 3 bis 5 entsprechend“
  (Abs. 1 Satz 3). Dann kann die Steuer nur berichtigt werden, „soweit die Gefährdung des Steueraufkommens beseitigt worden
  ist“, das heißt, der Mieter hat die Vorsteuer nicht abgezogen oder an das Finanzamt zurückgezahlt (Abs. 2 Sätze 3, 4); die
  Berichtigung „ist beim Finanzamt gesondert schriftlich zu beantragen und nach dessen Zustimmung … für den
  Besteuerungszeitraum vorzunehmen, in dem die Voraussetzungen des Satzes 4 eingetreten sind“ (Satz 5). Mietfuchs trennt die
  beiden Fälle an der Stelle, an der die Umsatzsteuer eines Mietverhältnisses endet (15.16): **Wegfall der Voraussetzungen
  beim Mieter** (unwirksame Option, `vat.option-refused`) gegen **Rücknahme durch den Vermieter** (`vat.option-withdrawn`).
  Der **Kleinunternehmer** weist **unberechtigt** aus (Abs. 2 Satz 1); Berichtigung ebenfalls nur auf Antrag mit Zustimmung
  (Sätze 3 bis 5).
- **Kleinunternehmer-Rechnung** (§ 34a UStDV, gelesen 05.12.2026): vollständiger Name und Anschrift **beider Seiten** (Nr. 1),
  Steuernummer, USt-IdNr. oder Kleinunternehmer-Identifikationsnummer des Vermieters (Nr. 2), Ausstellungsdatum (Nr. 3), Art
  und Umfang der Leistung (Nr. 4), Entgelt in einer Summe mit Hinweis auf die Befreiung nach § 19 (Nr. 5), etwa
  „Steuerbefreiung für Kleinunternehmer nach § 19 UStG“ (UStAE 14.7a Abs. 1, umgangssprachlich zulässig); „immer als sonstige
  Rechnung“ (letzter Satz). Ob überhaupt eine Rechnung geschuldet ist, sagt § 14 Abs. 2 Satz 2 (siehe oben): an Unternehmer
  und juristische Personen ja, an Privatpersonen nicht (Nr. 3 setzt eine steuerpflichtige Leistung voraus).

### 2.4 E-Rechnung

- **Pflicht** zwischen inländischen Unternehmern (§ 14 Abs. 1 Sätze 3 und 6, Abs. 2 Satz 2 Nr. 1), nicht für steuerfreie Umsätze
  nach § 4 Nr. 8 bis 29, ausdrücklich auch bei Steuerpflicht durch Option ([BMF-E25] Rn. 17; UStAE 14.1 Abs. 4 Satz 10, Original, Stand 13.11.2026); nicht an Endverbraucher ([BMF-FAQ]
  Frage 4).
- **Übergang, doppelter Schlüssel aus Ausführung und Ausstellung** (§ 27 Abs. 38, wörtlich gelesen):
  - Nr. 1: sonstige Rechnung zulässig „bis zum 31. Dezember 2026 für einen nach dem 31. Dezember 2024 und vor dem 1. Januar 2027
    ausgeführten Umsatz“, ohne Umsatzgrenze;
  - Nr. 2: „bis zum 31. Dezember 2027 für einen nach dem 31. Dezember 2026 und vor dem 1. Januar 2028 ausgeführten Umsatz“, wenn
    der Gesamtumsatz des Vorjahres höchstens 800.000 € betrug;
  - Nr. 3: ebenso per EDI mit Zustimmung.
- **Folge, tragend für den Plan**: Die **Betriebskostenabrechnung 2026** an einen Mieter mit Option betrifft Umsätze von 2026;
  wird sie ab dem 01.01.2027 ausgestellt, greift Nr. 1 nicht mehr und Nr. 2 nicht, weil sie nur Umsätze ab 2027 erfasst: **Sie
  muss eine E-Rechnung sein.** Ausgenommen sind Kleinbetragsrechnungen bis 250 € brutto (§ 33 Satz 4 UStDV) und Rechnungen von
  Kleinunternehmern (§ 34a letzter Satz UStDV; [BMF-E25] Rn. 22). Die Duldung einer sonstigen Rechnung bis 30.06.2027
  ([BMF-FAQ] Frage 11) steht nicht im Gesetz und nicht im Bundessteuerblatt; der Plan baut nicht auf ihr (0.1). Für die **Dauerrechnung** eines Altvertrags gilt: ohne
  Änderung keine E-Rechnung nötig, wenn sie **zulässigerweise** als sonstige Rechnung erteilt wurde (14.1 Abs. 19 Satz 4), also
  vor dem 01.01.2027 ([BMF-E24] Rn. 46: „Für vor dem 1. Januar 2027 als sonstige Rechnung erteilte Dauerrechnungen …“) oder
  2027 unter § 27 Abs. 38 Nr. 2; ändert sich etwas, darf ein Vermieter mit Vorjahresumsatz bis
  800.000 € für Umsätze 2027 noch eine sonstige Rechnung ausstellen (Nr. 2), für Umsätze ab 2028 nicht mehr.
- **Folge einer sonstigen statt der geschuldeten E-Rechnung**: keine ordnungsmäßige Rechnung, „so dass diese Rechnung dem Grunde
  nach nicht zum Vorsteuerabzug berechtigt“ (UStAE 15.2a Abs. 1 Sätze 3 und 4). Der Mieter kann den Vorsteuerabzug aber
  ausnahmsweise nachweisen; bei einer „inhaltlich richtigen und vollständigen sonstigen Rechnung“ werden die Voraussetzungen
  „regelmäßig erfüllt sein“ (15.2a Abs. 1a Sätze 12, 13), und die nachträglich ausgestellte E-Rechnung berichtigt mit Rückwirkung
  (15.2a Abs. 7 Sätze 2 bis 4). Genau gefasst: Die Pflicht zur E-Rechnung bleibt beim Vermieter; der Mieter verliert den Abzug
  nicht ohne Weiteres, trägt aber das Risiko des Nachweises. Mietfuchs erzeugt deshalb die E-Rechnung, wo sie geschuldet ist, und
  macht sie nicht zur Bedingung eines Abschlusses (6.3).
- **Druck neben der E-Rechnung**: Ein Bildteil ohne abweichende Angaben ist ein „inhaltlich identisches Mehrstück“ (UStAE 14c.1
  Abs. 4a, Abs. 4 Satz 6); Vorsteuer nur aus dem strukturierten Teil. Der Druck darf also beiliegen, wenn er dieselben Angaben
  trägt.
- **Endrechnung**: Bis 30.06.2030 wird nicht beanstandet, wenn die Absetzung der Teilentgelte im strukturierten Teil als Summe
  im Feld BT-113 („Paid amount“) steht und die Einzelheiten im Freitext BT-22 ([BMF-E26] Rn. 3), alternativ in einem
  eingebetteten Anhang (Rn. 4, mit ausdrücklichem Hinweis auf die Anlage im strukturierten Teil). Voraus- und Abschlagsrechnungen aus der Zeit vor der Pflicht müssen keine E-Rechnung sein (Rn. 2).
- **Formate**: jedes Format nach EN 16931 „ist immer zulässig“ (UStAE 14.1 Abs. 11 Satz 3), XRechnung als nationale
  Ausprägung (Abs. 12 Satz 2, Abs. 13), das hybride ZUGFeRD ab 2.0.1 außer MINIMUM und BASIC-WL (Abs. 14 Satz 4); welches,
  entscheiden die Parteien (Abs. 12 Satz 5); [BMF-FAQ] Frage 7. Fundstellen gelesen am 05.12.2026 im Text des [BMF-E25], der
  14.1 so fasst; in der Fassung vom 13.11.2026 im Original bestätigt (05.12.2026).
  Die Steuernummer oder USt-IdNr. muss im strukturierten Teil stehen (14.5 Abs. 9 Satz 6). Weicht bei einem hybriden
  Format das Bild von den XML-Daten ab, gelten die XML-Daten ([BMF-FAQ] Frage 12a).
- **Neu aus [BMF-E26]** (gelesen 04.12.2026): Leistungsart, -umfang, -gehalt und ggf. -ort müssen so im strukturierten Teil
  stehen, dass sich Steuersatz und Vorsteuerberechtigung prüfen lassen (Rn. 10 bis 12; UStAE 14.5 Abs. 15 Satz 3 n. F.);
  Einzelheiten dürfen in einen eingebetteten Anhang (Rn. 12). Berichtigung als E-Rechnung mit einem Rechnungstyp für eine
  Berichtigung; welcher, ist technisch nicht festgelegt, maßgeblich ist, dass sich aus Rechnung und Berichtigung die Angaben
  „klar und eindeutig ergeben“ (Rn. 20, 21). Ein Geschäftsregelfehler ist umsatzsteuerlich kein Formatfehler; die Datei bleibt
  E-Rechnung, wenn die Pflichtangaben stimmen (Rn. 22, 23). Rechnungen auf Bruttobasis: bis 31.12.2027 genügen im
  strukturierten Teil die Summen je Satz, mit Einzelheiten im Anhang (Rn. 18, 19); Mietfuchs braucht das nicht, weil es die
  Steuer des Mieters vom Netto rechnet (6.1 Nr. 4). Keine Ordnungswidrigkeit bei sonstiger statt E-Rechnung (Rn. 28).
- **Übermittlung**: Ein Weg ist nicht vorgeschrieben, E-Mail genügt; für eine E-Rechnung braucht es keine Zustimmung des
  Empfängers, nur für eine sonstige elektronische Rechnung (§ 14 Abs. 1; [BMF-FAQ] Fragen 8, 11). Jeder Unternehmer, auch
  der Kleinunternehmer, muss E-Rechnungen empfangen können ([BMF-FAQ] Frage 12).

### 2.5 Kleinunternehmer (§ 19 UStG ab 01.01.2025)

- Steuerfrei, wenn der Gesamtumsatz im Vorjahr 25.000 € nicht überschritten hat und im laufenden Jahr 100.000 € nicht
  überschreitet (Abs. 1 Satz 1); schon der Umsatz, mit dem die Grenze überschritten wird, ist nicht mehr frei (UStAE 19.1 Abs. 2
  Satz 4). **Der Status wechselt also nicht nur zum Jahresbeginn**, sondern auch am Tag des überschreitenden Umsatzes.
- Gesamtumsatz nach vereinnahmten Entgelten ohne die nach § 4 Nr. 11 bis 29 steuerfreien Umsätze (Abs. 2 Satz 1 Nr. 1); der
  steuerpflichtige Stellplatz zählt, Photovoltaik-Einspeisung als Lieferung wohl auch (UStAE 2.5 Abs. 4; Auslegung).
- Verzicht (Abs. 3) „unwiderruflich“, erklärt „bis zum letzten Tag des Monats Februar des zweiten auf den
  Besteuerungszeitraum folgenden Kalenderjahres“, „bindet den Unternehmer mindestens für fünf Kalenderjahre“; Widerruf danach
  nur „von Beginn eines darauffolgenden Kalenderjahres an“ (§ 19 Abs. 3 UStG, gelesen 04.12.2026; UStAE 19.3 Abs. 3, 4).
  Folge für Mietfuchs: Der Status ist eine Staffel ab Tag (5.2); ein Verzicht kann rückwirkend für ein abgelaufenes Jahr
  erklärt werden, deshalb fragt Mietfuchs bei einem Wechsel des Status für ein Jahr mit abgeschlossenen Abrechnungen nach
  (Berichtigung, 5.6). Keine Option nach § 9 (Abs. 1 Satz 2). Rechnung nach § 34a UStDV, keine fortlaufende Nummer nötig.
- **Wer ist der Unternehmer?** Bruchteilsgemeinschaften können Unternehmer sein, wenn sie nach außen als solche auftreten
  (UStAE 2.1 Abs. 2a i. d. F. [BMF-BG]); Ehegatten mit **verschiedenen** Anteilen an mehreren Grundstücken bilden je
  Bruchteilsgemeinschaft gesonderte Unternehmer, mit gleichen Anteilen und gleichem Auftreten eines (Satz 5, 6). Mietfuchs
  bildet das ab: Ein Objekt ohne eigene Angabe gehört zum Vermieter aus den Einstellungen, ein Objekt mit eigener Angabe ist ein
  eigener Unternehmer (Abschnitt 5.2). Die frühere Rechtsprechung (BFH V R 65/17) ist damit für Mietfuchs ohne Folge.

### 2.6 Vorsteuer

- § 15 Abs. 1, 2, 4: abziehbar für Leistungen für das Unternehmen, Voraussetzung eine „nach den §§ 14, 14a ausgestellte
  Rechnung“ (Abs. 1 Satz 1 Nr. 1); nicht soweit für steuerfreie Umsätze verwendet (Abs. 2 Satz 1 Nr. 1); bei gemischter
  Verwendung ist der Teil nicht abziehbar, der den steuerfreien Umsätzen „wirtschaftlich zuzuordnen ist“, durch
  „sachgerechte Schätzung“ (Abs. 4 Sätze 1, 2), Umsatzschlüssel nur ohne präzisere Zuordnung (Satz 3). **Für Grundstücke
  steht der Flächenschlüssel im Gesetz selbst**: „Für Grundstücke ist dabei eine Aufteilung nach dem Verhältnis der
  Nutzflächen vorzunehmen“, es sei denn, eine andere Methode ist präziser (Abs. 4 Satz 4; gelesen 04.12.2026).
- UStAE 15.17: zuerst direkt zuordnen (Abs. 2 Satz 2), „gegenständliche Zuordnung oder nach Kostenzurechnungsgesichtspunkten“
  (Satz 6); für Erhaltung und Gebrauch nach dem Nutzungsbereich (Abs. 5 Satz 4, Abs. 8: Anstrich der vermieteten Räume voll,
  Fassade nach Schlüssel); für Anschaffung und Herstellung nach der Verwendung des ganzen Gebäudes, in der Regel nach dem
  objektbezogenen **Flächenschlüssel** (Abs. 7 Nr. 1, mit Regeln zur Fläche: Innenflächen, ohne Gemeinschaftsflächen, Balkon zur
  Hälfte).
- **Für Mietfuchs (Voreinstellung)**: Vorsteuer einer Position, die nur **eine** Einheit betrifft (direkt zugeordnet,
  Teilnehmer nur diese Einheit), gehört ganz zu ihr; **Gemeinkosten des Hauses nach dem Flächenschlüssel** der Einheiten mit
  steuerpflichtiger Verwendung, je Tag (Abs. 7). Je Tag und nicht je Monat, weil § 15 Abs. 4 nach der Verwendung im Zeitraum
  der Leistung aufteilt (die vorhandene Rechnung `taxUsage` zählt Tage); die Ausgangsseite folgt dagegen den monatlichen
  Teilleistungen ([BMF-2020] Rz. 24). Beide Regeln stehen in shared/vat.ts nebeneinander, mit Grund. Ob stattdessen der mietrechtliche Umlageanteil des Mieters mit Option als
  direkte Zuordnung gelten darf (Kostenzurechnung, Abs. 2 Satz 6), ist **offen**; die Übersicht zeigt den Unterschied beziffert,
  wo die Schlüssel abweichen (Fall C4).
- **Leerstand**: Vorsteuer aus Leistungen während eines Leerstands richtet sich nach der **Verwendungsabsicht** (UStAE 15.12
  Abs. 2 bis 2b); keine Änderung der Verhältnisse, wenn nach steuerpflichtiger Vermietung „auch künftig zum Vorsteuerabzug
  berechtigende Umsätze ausgeführt werden sollen“ (15a.2 Abs. 8 Sätze 1 und 2, mit BFH V R 58/00). Die Absicht „muss objektiv belegt
  und in gutem Glauben erklärt werden“ (15.12 Abs. 2a Satz 1). Deshalb braucht das Modell eine **Angabe an der Einheit** für
  Zeiten ohne Mietverhältnis: „Absicht: wieder mit Umsatzsteuer vermieten“ mit einer Notiz zum Beleg (Inserat, Makler,
  Mietvertragsentwurf) (5.2).
- § 15a nur als Hinweis (zehn Jahre bei Grundstücken; § 44 UStDV).

### 2.7 Einkommensteuer, Anlage V

- Vereinnahmte Umsatzsteuer und Erstattungen des Finanzamts sind Einnahmen im Jahr des Zuflusses, gezahlte Vorsteuer und an das
  Finanzamt gezahlte Steuer Werbungskosten im Jahr des Abflusses ([EStH] H 9b); Umsatzsteuer-Vorauszahlungen sind regelmäßig
  wiederkehrend, Zehn-Tage-Regel mit Fälligkeit und Zahlung in der kurzen Zeit (H 11; BFH X R 44/16); § 9b Abs. 1 EStG.
- Vordruck 2025 ([AnlV25]): Zeilen 13 bis 18 Mieten „ohne Umlagen / ohne Umsatzsteuer“; 20 bis 23 Umlagen; **26** (Kz. 07)
  Garagen, Werbeflächen, Grund und Boden; **27** (Kz. 09) „Vereinnahmte Umsatzsteuer“; **28** (Kz. 10) „Vom Finanzamt erstattete
  und ggf. verrechnete Umsatzsteuer“; **79** (Kz. 58) „Nur bei umsatzsteuerpflichtiger Vermietung: an das Finanzamt gezahlte und
  ggf. verrechnete Umsatzsteuer - durch direkte Zuordnung ermittelt“; **83** Summe der Werbungskosten; **84** (Kz. 59) „in den
  Werbungskosten laut Zeile 83 enthaltene abziehbare Vorsteuerbeträge“ (nachrichtlich; Werbungskosten also brutto).
- **Zeile 26 hängt an der Art der Einheit, nicht an der Umsatzsteuer**: Wer eine Garage ohne Umsatzsteuer vermietet, braucht
  sie trotzdem (Gegenprüfung M2). Wie eine Garage, die als Nebenleistung zur Wohnung desselben Mieters steuerfrei ist, einzutragen
  ist (Zeile 26 oder mit der Wohnung in 15), sagt der Vordruck nicht; Mietfuchs trägt jede Einheit der Art „Stellplatz/Garage“
  in Zeile 26 ein und nennt das im Lexikon (Auslegung nach dem Wortlaut der Zeile).
- **Zeile 79 bei mehreren Objekten eines Unternehmers**: Gezahlt wird je Unternehmer, die Anlage V ist je Objekt; „durch direkte
  Zuordnung ermittelt“. Mietfuchs teilt jede Zahlung an das bzw. Erstattung vom Finanzamt auf die Objekte des Unternehmers im
  Verhältnis ihrer Steuer laut Mietfuchs im Zeitraum, für den gezahlt wird (Auslegung), und zeigt die Teilung.
- Vordruck 2026: bis 29.11.2026 nicht amtlich abrufbar (**nicht belegt**); `anlageVLines(2026)` bleibt `null`, bis er gelesen ist.
- **Offen**: Rückgezahlte Steuer eines Guthabens als negative Zeile 27 im Jahr der Auszahlung (Mietfuchs, Auslegung) oder als
  Werbungskosten.

### 2.8 Voranmeldung

Vierteljahr (§ 18 Abs. 2 Satz 1), Monat bei Vorjahressteuer über 9.000 € (Satz 2), Befreiung durch das Finanzamt möglich
bei nicht mehr als 2.000 € (Satz 3); Voranmeldung „bis zum zehnten Tag nach Ablauf jedes Voranmeldungszeitraums“, die
Vorauszahlung ist am zehnten Tag fällig (Abs. 1 Sätze 1, 4); Fristverlängerung um einen Monat (§ 46 UStDV, in der dritten
Fassung gelesen, erneut am 05.12.2026); dafür bei monatlicher Abgabe die Auflage einer Sondervorauszahlung von „ein Elftel
der Summe der Vorauszahlungen für das vorangegangene Kalenderjahr“ (§ 47 Abs. 1 UStDV; bei Beginn im laufenden Jahr nach den
zu erwartenden Vorauszahlungen, Abs. 3). Sie ist „bis zum gesetzlichen Zeitpunkt der Übermittlung der ersten Voranmeldung zu
berechnen, anzumelden und zu entrichten“ (§ 48 Abs. 2), also bis zum 10.02., und wird „bei der Festsetzung der Vorauszahlung
für den letzten Voranmeldungszeitraum des Besteuerungszeitraums“ berücksichtigt, für den die Fristverlängerung gilt (§ 48
Abs. 4), in der Regel im Dezember (alle gelesen 05.12.2026). Für Mietfuchs ist sie eine Zahlung an das Finanzamt (Zeile 79
im Jahr des Abflusses), eine Frist (16.3) und eine Anrechnung in „Zahlen für Ihre Umsatzsteuer“ (15.4). Wer die Tätigkeit
aufnimmt, gibt im laufenden und im folgenden Jahr monatlich ab (Satz 4: „Nimmt der Unternehmer seine berufliche oder
gewerbliche Tätigkeit auf“, gelesen 05.12.2026); ein Vermieter, der schon steuerfrei vermietet, ist aber bereits Unternehmer,
für ihn ist die erste Option **kein** Beginn der Tätigkeit (Auslegung; Gegenprüfung 17 Nr. 10). **Korrektur zur dritten Fassung**: § 18 Abs. 2 Satz 6 ist keine Regel zur Fristverlängerung oder Befreiung,
sondern eine Ausnahme von Satz 4 für Neugründer, „für die Besteuerungszeiträume 2021 bis 2026“ (gelesen 04.12.2026). Ab
2027 gilt für Neugründer also wieder Satz 4 ohne Ausnahme, solange kein Gesetz sie verlängert; für Mietfuchs heißt das nur:
Die Frage „Wie oft geben Sie Voranmeldungen ab?“ (Abschnitt 4, Frage 8) nennt „monatlich“ nur als Vorschlag, wenn die
Vermietung insgesamt im Jahr oder im Vorjahr beginnt; sonst nach der Steuer des Vorjahres (Sätze 1 bis 3), mit dem Hinweis
auf die mögliche Befreiung bis 2.000 €. Offene Frage 8 der dritten Fassung ist damit erledigt.

### 2.9 Tabelle: Regel, Quelle, Stand, wie sicher

| Regel | Quelle | Stand | Sicherheit |
| --- | --- | --- | --- |
| Wohnung und Gewerberaum steuerfrei, Stellplatz nicht, 19 % | § 4 Nr. 12, § 12 Abs. 1 UStG; UStAE 12.16 Abs. 5 | 29.11.2026 | Gesetz |
| Stellplatz desselben Mieters im Komplex oder in Nähe frei | UStAE 4.12.2 Abs. 3; BFH V R 41/19; EuGH C-173/88 Rn. 15, 16 (nur Gebäudekomplex) | 13.11.2026 | Verwaltung (Original), BFH (Wiedergabe), EuGH (Original); „Nähe“ nur Verwaltung |
| „unmittelbare Nähe“ in Metern | | | offen |
| Option: Unternehmer, vorsteuerunschädlich, 5 %, jährliche Bestätigung | § 9 UStG; UStAE 9.2 Abs. 3, 4 | 13.11.2026 | Gesetz, Verwaltung |
| Teiloption räumlich | UStAE 9.1 Abs. 6 | 13.11.2026 | Verwaltung |
| Altbau ohne § 9 Abs. 2 | § 27 Abs. 2 UStG | 29.11.2026 | Gesetz |
| Kleinunternehmer: keine Option, Grenzen, Wechsel ab dem überschreitenden Umsatz | § 19 UStG; UStAE 19.1 Abs. 2 Satz 4 | 13.11.2026 | Gesetz, Verwaltung |
| Fünfjahresbindung des Verzichts | § 19 Abs. 3 UStG; UStAE 19.3 Abs. 3 | 13.11.2026 | Gesetz |
| Bruchteilsgemeinschaft als Unternehmer | UStAE 2.1 Abs. 2a (BMF 09.04.2026) | 09.04.2026 | Verwaltung |
| Nebenkosten folgen der Miete | UStAE 3.10 Abs. 5, 4.12.1 Abs. 5 | 13.11.2026 | Verwaltung (Rechtsprechung abweichend) |
| Steuer auf alle Umlagen | § 10 Abs. 1 UStG; BGH XII ZR 6/20 Rn. 13, 14 | 30.09.2020 | BGH (Original, 05.12.2026) |
| Grundmiete und Umlage zivilrechtlich eine einheitliche Leistung | BGH XII ZR 6/20 Rn. 15 (mit EuGH C-42/14) | 30.09.2020 | BGH (Original) |
| „zzgl. USt“ auch auf Nebenkosten: vertretbare Auslegung des Tatrichters, keine Regel | BGH XII ZR 6/20 Leitsatz, Rn. 17 bis 21 | 30.09.2020 | BGH (Original) |
| Netto umlegen; ETW brutto | BGH XII ZR 29/24 Rn. 19 (netto), Leitsatz 3, Rn. 22, 31 (ETW) | 15.01.2025 | BGH (Volltext, 04.12.2026) |
| Berichtigung mit Bezug auf die Nummer, E-Rechnung als E-Rechnung | UStAE 14.11 Abs. 1 Sätze 4 bis 9 | 13.11.2026 | Verwaltung |
| Vorwegabzug nur bei ins Gewicht fallender Mehrbelastung der Wohnraummieter | BGH VIII ZR 78/05 Rn. 22, 23 (Zählung lexetius; der BGH zitiert Tz. 30 f.); VIII ZR 45/10 Rn. 21 | 08.03.2006 | VIII ZR 78/05 **nicht im Original**; VIII ZR 45/10 Original |
| Formell genügen die bereinigten Gesamtkosten, Rechenschritte müssen nicht in der Abrechnung stehen; ebenso beim Vorwegabzug | BGH VIII ZR 93/15, Leitsatz (Aufgabe von VIII ZR 1/06 und VIII ZR 22/13), Rn. 19 | 20.01.2016 | BGH (Original, NeuRIS, 05.12.2026); Rest über alle Einheiten Auslegung |
| Unterlassener Vorwegabzug ist nur ein materieller Fehler | BGH VIII ZR 93/15 Rn. 13 (mit VIII ZR 45/10 Leitsatz 2, VIII ZR 118/11 Leitsatz 1) | 20.01.2016 | BGH (Original, 05.12.2026) |
| Darlegungs- und Beweislast für den Vorwegabzug beim Mieter, je Kostenart, Kosten je m² | BGH VIII ZR 45/10 Leitsatz 3, Rn. 22 | 11.08.2010 | BGH (Original) |
| Grundsteuer ohne Vorwegabzug | BGH VIII ZR 79/16 Leitsatz, Rn. 15 | 10.05.2017 | BGH (Original) |
| Steuer nur, wenn vereinbart, sonst herausrechnen | BGH XII ZR 29/24 Rn. 12; UStAE 10.1 Abs. 3 Satz 4 | 2025 | BGH, Verwaltung |
| Satz der Nebenkosten nach dem Monat der Miete | BMF 30.06.2020 Rz. 24 | 2020 | Verwaltung; für Optionswechsel Auslegung |
| Guthaben mindert mit Auszahlung | § 17 UStG; UStAE 17.1 Abs. 2 Satz 3 | 13.11.2026 | Gesetz, Verwaltung (Original) |
| Steuer der Nachzahlung im Zeitraum der tatsächlichen Zahlung bzw. Verrechnung, je Voranmeldung | § 17 Abs. 1 Satz 8, § 18 Abs. 1 Satz 3 UStG; UStAE 17.1 Abs. 2 Satz 4 mit BFH XI R 4/17 Rn. 31 | 13.11.2026 | Gesetz, Verwaltung, BFH (Original); Nachzahlung als nachträgliche Erhöhung Auslegung |
| Abrechnung ist Rechnung | § 14 Abs. 1 Satz 1 UStG; UStAE 14.1 Abs. 1 Sätze 1, 3, 4 | 13.11.2026 | Gesetz, Verwaltung (Original); Einordnung der Nebenkostenabrechnung Subsumtion |
| Nummer: einmalig, Lücken erlaubt, Kreise je Objekt | UStAE 14.5 Abs. 10, 11, 14 | 13.11.2026 | Verwaltung |
| kaufmännisch runden | UStAE 14.5 Abs. 20; BMF 15.10.2026 Rn. 17 | 15.10.2026 | Verwaltung; „je Rechnung“ Auslegung |
| § 14c Abs. 1 bei steuerfreier Vermietung mit Ausweis (Berichtigung nach § 17), Abs. 2 beim Kleinunternehmer | § 14c UStG; UStAE 14c.1 Abs. 1 Sätze 5, 7 Nr. 3 | 05.12.2026 | Gesetz, Verwaltung |
| Rücknahme der Option: Berichtigung nur auf schriftlichen Antrag, nach Beseitigung der Gefährdung und mit Zustimmung des Finanzamts | § 14c Abs. 1 Satz 3 mit Abs. 2 Sätze 3 bis 5 UStG | 05.12.2026 | Gesetz |
| Steuer der Vorauszahlungen in der Endrechnung nur absetzen, wenn über sie Rechnungen bestehen | § 14 Abs. 5 Satz 2 UStG | 05.12.2026 | Gesetz |
| Nicht abgesetzt trotz Rechnungen: Teil auf die Vorauszahlungen zusätzlich nach § 14c Abs. 1 | UStAE 14.8 Abs. 10 | 13.11.2026 | Verwaltung (Original) |
| Restrechnung statt Endrechnung | UStAE 14.8 Abs. 11; BMF 15.10.2024 Rn. 47, 48 | 13.11.2026 | Verwaltung (BMF 2024 als Kopie) |
| Vertrag mit bedingtem Steuerausweis („sofern optiert“) ist keine Rechnung | UStAE 14.1 Abs. 18 Satz 3; BFH XI B 33/12 Rn. 12 | 13.11.2026 | Verwaltung, BFH (Original) |
| Rechnung nicht oder nicht rechtzeitig ausgestellt: Ordnungswidrigkeit | § 26a Abs. 2 Nr. 1, Abs. 3 UStG | 05.12.2026 | Gesetz |
| Rechnungspflicht auch für Kleinunternehmer an Unternehmer und juristische Personen; Angaben nach § 34a UStDV | § 14 Abs. 2 Satz 2 Nr. 1, 2 UStG; § 34a UStDV | 05.12.2026 | Gesetz, Verordnung |
| E-Rechnungspflicht nur bei Ansässigkeit beider im Inland; an juristische Person ohne Unternehmen sonstige Rechnung | § 14 Abs. 2 Satz 2 Nr. 1 Halbsatz 2, Nr. 2 UStG | 05.12.2026 | Gesetz |
| Kleinbetragsgrenze am Gesamtbetrag der Rechnung | § 33 Satz 1 UStDV | 05.12.2026 | Verordnung |
| Sondervorauszahlung ein Elftel, angemeldet bis zur ersten Voranmeldung, angerechnet im letzten Zeitraum | §§ 47, 48 Abs. 2, 4 UStDV | 05.12.2026 | Verordnung |
| Aufbewahrung auch erhaltener Rechnungen acht Jahre; Ablaufhemmung | § 14b Abs. 1 Sätze 1, 3 UStG; § 147 Abs. 3 Satz 5 AO | 05.12.2026 | Gesetz |
| E-Rechnung für Abrechnung 2026, ausgestellt ab 2027 | § 27 Abs. 38 Nr. 1, 2 UStG; BMF 15.10.2024 Rn. 63, 64 | 05.12.2026 | Gesetz (Wortlaut), Verwaltung |
| JStG 2026 ändert §§ 14 (außer Abs. 7 Satz 2), 19, 27 Abs. 38, 18 Abs. 2 nicht | BR-Drs. 693/26 Art. 13 bis 17, 35 | 12.11.2026 | Gesetzesbeschluss (Original), noch nicht verkündet |
| Sonstige statt E-Rechnung: dem Grunde nach kein Abzug, Nachweis bei richtiger Rechnung regelmäßig, Berichtigung rückwirkend | UStAE 15.2a Abs. 1 Sätze 3, 4, Abs. 1a Sätze 12, 13, Abs. 7 | 13.11.2026 | Verwaltung |
| Absicht im Leerstand objektiv belegt | UStAE 15.12 Abs. 2a | 13.11.2026 | Verwaltung |
| Druck als identisches Mehrstück | UStAE 14c.1 Abs. 4, 4a | 15.10.2025 | Verwaltung |
| Endrechnung: BT-113 und BT-22 bis 30.06.2030 | BMF 15.10.2026 Rn. 3, 4 | 15.10.2026 | Verwaltung |
| Dauerrechnung einmalig, neu bei Änderung; ohne E-Rechnung nur, wenn zulässigerweise als sonstige Rechnung erteilt (vor 2027 oder § 27 Abs. 38 Nr. 2); bei E-Rechnungspflicht berichtigende E-Rechnung zum Vertrag | UStAE 14.5 Abs. 17 Sätze 4, 5; 14.1 Abs. 17 Satz 4, Abs. 19 Sätze 1, 3, 4; BMF 15.10.2024 Rn. 45, 46 | 13.11.2026 | Verwaltung (Original; BMF 2024 als Kopie) |
| Ist-Versteuerer: Angabe und Vorsteuer bei Zahlung ab 2028 | § 14 Abs. 4 Nr. 6a, § 15 Abs. 1 n. F. | 01.01.2028 | Gesetz (Wiedergabe) |
| § 13b auch für Vermieter als Empfänger | § 13b Abs. 2 Nr. 1, Abs. 5 UStG | 29.11.2026 | Gesetz |
| Mahngebühren, Verzugszinsen nicht steuerbar | UStAE 1.3 Abs. 1, 6 | 13.11.2026 | Verwaltung |
| Vorsteuer: Einzeleinheit direkt, Gemeinkosten nach Nutzfläche | § 15 Abs. 4 Satz 4 UStG; UStAE 15.17 Abs. 2, 7, 8 | 04.12.2026 | Gesetz, Verwaltung |
| Sonstige Rechnung über Umsatz vor 2027 bis 30.06.2027 geduldet | BMF-FAQ Frage 11 | 30.11.2026 | Verwaltung, nicht im BStBl, gegen den Wortlaut von § 27 Abs. 38; nicht tragend |
| keine Ordnungswidrigkeit bei sonstiger statt E-Rechnung | BMF 15.10.2026 Rn. 28 | 15.10.2026 | Verwaltung |
| Gemeindegebühren ab Leistungen 2027 nach § 2b; vorher nur ohne Widerruf der Erklärung nach § 2 Abs. 3 a. F. | § 27 Abs. 22, 22a UStG | 05.12.2026 | Gesetz |
| Wasser 7 %, Versicherung steuerfrei | § 12 Abs. 2 Nr. 1 mit Anlage 2 lfd. Nr. 34; § 4 Nr. 10 Buchst. a UStG | 04.12.2026 | Gesetz |
| Aufbewahrung ausgestellter Rechnungen acht Jahre ab Ende des Ausstellungsjahres | § 14b Abs. 1 UStG | 04.12.2026 | Gesetz |
| Gewerbe: §§ 556, 556a, 560, 551 BGB nicht anwendbar | § 578 Abs. 1, 2 BGB | 04.12.2026 | Gesetz |
| Gewerbe: Abrechnung in angemessener Frist, regelmäßig zwölf Monate; keine Ausschlussfrist; danach darf der Mieter Vorauszahlungen einbehalten | BGH XII ZR 22/07 Leitsätze 1, 2, Rn. 38, 39 | 27.01.2010 | BGH (Original, 05.12.2026) |
| Gewerbe: Verwalterhonorar umlagefähig, wenn vereinbart | BGH XII ZR 22/07 Rn. 16 | 27.01.2010 | BGH (Original) |
| Umlageanteil als direkte Zuordnung | UStAE 15.17 Abs. 2 Satz 6 | | offen |
| Leerstand nach Verwendungsabsicht | UStAE 15.12 Abs. 2 bis 2b, 15a.2 Abs. 8 | 13.11.2026 | Verwaltung, BFH |
| USt in V+V nach Zu- und Abfluss | H 9b, H 11 EStH; § 9b EStG | 2024 | Verwaltung, Gesetz |
| Anlage V 2025 Zeilen 26 bis 28, 79, 83, 84 | Vordruck 2025AnlV101 | 09/2025 | amtlicher Vordruck |
| Anlage V 2026 | | | nicht belegt |
| Kaution, Nutzungsentschädigung | UStAE 1.3 (allgemein) | | offen |

### 2.10 Offene Rechtsfragen

1. ~~Voranmeldungszeitraum der Steuer auf eine Nachzahlung~~: § 17 Abs. 1 Satz 8, § 18 Abs. 1 Satz 3 UStG mit UStAE 17.1
   Abs. 2 Satz 4 und BFH XI R 4/17 (2.3, Original 05.12.2026): Zeitraum der tatsächlichen Zahlung. Offen bleibt nur, ob die
   Nachzahlung eine nachträgliche Erhöhung oder schon Teil des vereinbarten Entgelts ist; Voreinstellung: Zahlung bzw.
   Verrechnung (bis zur fünften Fassung: Datum der Abrechnung).
2. Umlageanteil als direkte Zuordnung der Vorsteuer.
3. Rückgezahlte Steuer in der Anlage V (Zeile 27 negativ oder Werbungskosten).
4. „Unmittelbare Nähe“ des Stellplatzes (der EuGH kennt nur den Gebäudekomplex, C-173/88 Rn. 16; die Nähe steht nur in
   UStAE 4.12.2 Abs. 3).
5. Wärme, Wasser, Strom als eigenständige Leistungen (EuGH C-42/14 Tenor 2, Rn. 39, 45, 46, Original; BFH XI R 8/21) gegen
   die Verwaltung; zivilrechtlich als Gegenstimme BGH XII ZR 6/20 Rn. 15 (einheitliche Leistung, dort Grundsteuer und
   Versicherung).
6. Kaution (Verrechnung als Entgelt, Einbehalt als Schadensersatz) und Nutzungsentschädigung nach § 546a BGB.
7. Zeile 26 für eine Garage als Nebenleistung zur Wohnung.
8. ~~§ 18 Abs. 2 Satz 6 ab 2027~~ erledigt am 04.12.2026 (2.8: Neugründerregel 2021 bis 2026). ~~JStG 2026~~ gelesen
   05.12.2026 ([JStG26], Beschluss des Bundestags 12.11.2026, Bundesrat bis 18.12.2026): §§ 14 (außer redaktionell Abs. 7
   Satz 2), 19, 27 Abs. 38, 18 Abs. 2 unverändert. Nach der Verkündung, vor dem Merge von Stufe 1, nur prüfen, ob der Text
   gleich blieb.
9. Im Original gelesen am 05.12.2026 (17.3): BGH XII ZR 6/20, XII ZR 22/07, VIII ZR 93/15, 45/10, 118/11, 79/16; EuGH
   C-42/14 und C-173/88; BFH XI B 33/12, XI R 4/17; UStAE 13.1, 13.4, 13.5, 14.1, 14.5 Abs. 17, 14.8, 17.1 (Stand
   13.11.2026); BMF 15.10.2025 und 15.10.2026; JStG 2026. Nur als Kopie (BMF-Adressen 404): BMF 15.10.2024, 30.06.2020,
   04.11.2020. **Weiter nicht belegt**: Anlage V 2026 mit Anleitung, BGH VIII ZR 78/05 und VIII ZR 251/05 im amtlichen Text,
   EuGH C-332/14. Nichts in Stufe 1 hängt an ihnen; die Anlage V ist Stufe 2 (`anlageVLines(2026)` bleibt `null`).

Keiner dieser Punkte hält einen Schritt auf; jeder hat eine Voreinstellung zur sicheren Seite und einen Satz im Lexikon.

### 2.11 Vorwegabzug (#697)

Am 04.12.2026 gelesen: **BGH VIII ZR 78/05** vom 08.03.2006 in der Fassung von lexetius.com, **nicht im Original** (nicht im
amtlichen Portal; Randnummern nach lexetius, der BGH selbst zitiert die Aussage als „Tz. 30 f.“, VIII ZR 45/10 Rn. 21,
Original). Bei preisfreiem Wohnraum ist ein Vorwegabzug,
soweit nichts anderes vereinbart ist, nicht geboten, wenn die Kosten der gewerblichen Nutzung „nicht zu einer ins Gewicht
fallenden Mehrbelastung der Wohnraummieter führen“ (Rn. 22); gleich hohe Anteile sind nicht nötig, es genügt, dass sie sich
„nicht erheblich“ unterscheiden (Rn. 23); ob das so ist, würdigt der Tatrichter (Rn. 24). Ohne gebotenen Vorwegabzug ist die
Abrechnung nicht formell unwirksam; das belegt nicht diese Entscheidung (Rn. 26 betrifft die Fälligkeit, nachgelesen
05.12.2026), sondern VIII ZR 93/15 Rn. 13 (amtliche Zählung): Der Senat hat „die Nichtvornahme eines gebotenen Vorwegabzugs für einzelne
gewerbliche Einheiten allein als materiellen Fehler eingeordnet“ (VIII ZR 45/10 Rn. 11; VIII ZR 118/11 Rn. 18). Die **Darlegungs- und Beweislast** trägt der
Mieter, je Kostenart; maßgeblich sind die Kosten je m², gleich ob Gewerbe überwiegt (VIII ZR 45/10 Leitsatz 3, Rn. 22, dort mit
VIII ZR 251/05, das selbst nicht im Original gelesen ist); kein formeller Fehler (VIII ZR 45/10 Leitsatz 2, VIII ZR 118/11
Leitsatz 1). **Für die Grundsteuer ist kein Vorwegabzug nötig** (VIII ZR 79/16 Leitsatz, Rn. 15). Alle Original (NeuRIS,
05.12.2026). Mietfuchs stellt bei der Kostenart Grundsteuer deshalb keine Frage nach dem Vorwegabzug (Abschnitt 4).

**Korrektur zur dritten Fassung**: Sie verlangte nach VIII ZR 1/06, dass der Vorwegabzug in der Abrechnung erkennbar sein
muss. Diese Rechtsprechung hat der Senat aufgegeben: Für die formelle Ordnungsmäßigkeit genügt als Gesamtkosten die Summe,
die der Vermieter auf die Wohnungsmieter der gewählten Abrechnungseinheit umlegt, auch wenn er sie vorab um nicht
umlagefähige Anteile bereinigt hat; Rechenschritte muss er nicht angeben (**BGH VIII ZR 93/15** vom 20.01.2016, Leitsatz:
Aufgabe von VIII ZR 1/06 Rn. 10 und VIII ZR 22/13 Rn. 14 ff.). „Entsprechendes gilt für einen Vorwegabzug für die gewerbliche
Nutzung einzelner Einheiten“ steht nicht im Leitsatz, sondern in den Gründen (amtlich Rn. 19, NeuRIS; lexetius zählt [21]); dort
(Rn. 13, lexetius [15]) ist ein unterlassener Vorwegabzug „allein“ ein materieller Fehler. Volltext selbst gelesen am 05.12.2026
(lexetius.com/2016,65; Gegenprüfung 17 Nr. 7), im Original nachgelesen am 05.12.2026 (17.3). Mietfuchs zeigt den Vorwegabzug trotzdem in der Abrechnung jedes
Wohnungsmieters (Gesamtkosten, davon vorab Gewerbe, verteilt), weil das die Belegeinsicht erspart und keine Pflicht
verletzt; es begründet das aber nicht mehr mit einer Pflicht.

Zur Rechenweise des Rests sagt keine der gelesenen Entscheidungen etwas; Mietfuchs verteilt ihn nach dem Schlüssel der
Position über **alle** Einheiten (Fall C2, **Auslegung**: Auch das Gewerbe nutzt den nicht mehrbelasteten Teil). Der
Vorwegabzug ist eine **Wahl des Vermieters** je Position, erklärt mit „nur nötig, wenn das Gewerbe deutlich höhere Kosten
verursacht“ (Abschnitt 4). Er ist unabhängig von der Umsatzsteuer und kommt mit Stufe 2.

## 3. Die Fälle mit Zahlen

Rechenweg wie in 6.1 festgelegt: brutto verteilen (Hare), enthaltene Steuer innerhalb der Anteile mitverteilen, Ausgangssteuer
einmal je Abrechnung und Satz, Steuer der Vorauszahlungen je Monat. Zu jedem Fall die **Geldfluss-Invariante** (I2 in 6.2):
*vom Mieter brutto − Kostenanteil brutto − (Ausgangssteuer − dem Mieter zugeordnete Vorsteuer) = 0*. Alle Zahlen sind mit
Bruch-Arithmetik unabhängig von calc.ts nachgerechnet und decken sich mit der Gegenprüfung; jeder Fall wird ein Golden-Test
(`server/test/vat-golden.test.ts`, Bestände in `server/testing/vatCases.ts`).

### Fall A: Stellplatz an Dritte, Vermieter Kleinunternehmer

Einheit „Stellplatz/Garage“, Mieterin ohne Wohnung beim Vermieter, 50,00 €/Monat. Antwort „keine Voranmeldungen“.
- Soll 50,00 €, keine Steuer; Gesamtumsatz für § 19 aus Mietfuchs 2026: 600,00 €.
- Druck (Abrechnung, Dauerrechnung, Zahlungsaufforderung): „Steuerbefreiung für Kleinunternehmer nach § 19 UStG“.
- Anlage V: Zeile 26 600,00 €; Zeile 27 0. E-Rechnung nie nötig (§ 34a letzter Satz UStDV).
- Invariante I2: entfällt; es gibt weder Kostenanteile noch Steuer (die Formel betrifft nur Mietverhältnisse mit Umsatzsteuer).
- **A2, Mieterin ist eine Firma** (Frage 4 „Unternehmen“ oder „Verein, Behörde …“): Die Befreiung nach § 19 ist keine nach § 4
  Nr. 8 bis 29, also ist binnen sechs Monaten eine Rechnung Pflicht (§ 14 Abs. 2 Satz 2 Nr. 1, 2). Mietfuchs stellt sie als
  Dauerrechnung nach § 34a UStDV aus (Stufe 2): Name und Anschrift beider Seiten, Steuernummer des Vermieters, Datum, „Vermietung
  des Stellplatzes {Einheit}, monatlich ab {Monat}“, 50,00 € je Monat mit dem Hinweis auf § 19; sonstige Rechnung, auch an ein
  Unternehmen. An eine Privatperson (A) ist keine Rechnung Pflicht (Nr. 3 verlangt eine steuerpflichtige Leistung).

### Fall B: Stellplatz, Vermieter gibt Voranmeldungen ab (#769)

Vertrag „50,00 € zuzüglich Umsatzsteuer“.
- Soll 59,50 € (netto 50,00, Steuer 9,50); Jahr 600,00 / 114,00 / 714,00.
- Mietkonto März: Eingänge 03.03. 50,00 € und 20.03. 9,50 €; Tilgung brutto wie heute; Steuer im Gezahlten kumulativ (5.4): nach
  50,00 € round(50,00 × 9,50 / 59,50) = 7,98 €, nach 59,50 € genau 9,50 €.
- Kontoauszug: 50,00 € = Netto-Soll → Vorschlag „Miete“ (gelb), 9,50 € = Steuer des Monats → Vorschlag „Miete“ (gelb), 59,50 € =
  Brutto-Soll → grün wie heute (5.4, M11).
- Anlage V 2026: Zeile 26 600,00; Zeile 27 114,00. Zahlen für Ihre Umsatzsteuer: je Quartal 150,00 / 28,50.
- Rechnung: an eine Privatperson sonstige Rechnung (Dauerrechnung) mit Aufbewahrungshinweis; keine E-Rechnung.
- Variante B2 „Umsatzsteuer enthalten“ oder „weiß ich nicht“: 50,00 € brutto, Steuer round(50,00 × 19/119) = 7,98 €, netto 42,02 €;
  Hinweis `vat.not-agreed` mit 95,76 €/Jahr.

### Fall C: Laden mit Option im Mehrfamilienhaus

2026, Kalenderjahr: Laden 100 m² (Gewerbe, Option, zuzüglich Umsatzsteuer, bestätigt), W1 80 m², W2 70 m², ganzjährig.

| Position | brutto | darin USt | Schlüssel |
| --- | ---: | ---: | --- |
| Grundsteuer | 1.250,00 | 0,00 | Fläche |
| Gebäudeversicherung | 1.000,00 | 0,00 | Fläche |
| Hauswart | 2.380,00 | 380,00 | Fläche |
| Wasser | 535,00 | 35,00 (7 %) | Fläche |
| Müll (Gemeinde) | 600,00 | 0,00 | Einheiten |
| Wartung Fettabscheider | 238,00 | 38,00 | direkt Laden |
| **Summe** | **6.003,00** | **453,00** | |

**C1 ohne Vorwegabzug**: Laden 2.504,00 brutto (500,00 / 400,00 / 952,00 / 214,00 / 200,00 / 238,00), darin 204,00 (152,00 +
14,00 + 38,00) → **netto 2.300,00**, Steuer **437,00**, brutto 2.737,00. Vorauszahlungen 12 × (200,00 + 38,00) = 2.400,00 +
456,00. **Guthaben 119,00** = netto 100,00 + Steuer 19,00. W1 1.852,80 (Vorauszahlung 1.800,00 → Nachzahlung 52,80), W2 1.646,20
(1.680,00 → Guthaben 33,80). Summe 6.003,00. Invariante Laden: 2.737,00 − 2.504,00 − (437,00 − 204,00) = 0. C1 setzt voraus, dass über die Vorauszahlungen
Rechnungen bestehen (Antwort „Ja“ in 15.14): Die Rechnung setzt Vorauszahlungen netto 2.400,00 und Steuer 456,00 ab.

**C1b ohne Rechnung über die Vorauszahlungen** (Antwort „Nein“, § 14 Abs. 5 Satz 2): gleiche Zahlen, andere Rechnung. Sie
weist das Entgelt des ganzen Jahres aus, netto 2.300,00, Umsatzsteuer 437,00, brutto 2.737,00, und zieht die Vorauszahlungen
nur als Zahlung ab: „bereits gezahlt 2.856,00 €“ (BT-113), ohne Steuerangabe in BT-22. **Guthaben 119,00** wie in C1; der Mieter
findet die ganze Vorsteuer von 437,00 in dieser einen Rechnung. Für den Vermieter ändert sich nichts an der Steuerschuld: Die
Steuer auf die Vorauszahlungen ist mit ihrer Vereinnahmung entstanden (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4), die Endrechnung
weist sie aus, ohne sie ein zweites Mal entstehen zu lassen (kein Mehrbetrag nach § 14c Abs. 1, weil keine frühere Rechnung
dieselbe Steuer ausweist). Invariante wie C1.

**C2 mit Vorwegabzug** (Rechenweise des Rests als Auslegung, 2.11): Versicherung 300,00 € Gewerbezuschlag vorab an den Laden, Rest 700,00 nach Fläche über **alle**
Einheiten: Laden 280,00, W1 224,00, W2 196,00. Laden 2.684,00 brutto, darin 204,00 → **netto 2.480,00**, Steuer **471,20**, brutto
2.951,20; **Nachzahlung 95,20** (netto 80,00, Steuer 15,20). W1 1.756,80 (**Guthaben 43,20**), W2 1.562,20 (**Guthaben 117,80**).
Summe 2.684,00 + 1.756,80 + 1.562,20 = 6.003,00. Invariante Laden: 2.951,20 − 2.684,00 − (471,20 − 204,00) = 0.

**C3 Restcent**: Allgemeinstrom 333,33 brutto, darin 53,22, nach Fläche: Anteile 133,33 / 106,67 / 93,33; Steuer darin rechnerisch
21,288 / 17,0304 / 14,9016 (der Golden-Test nimmt die Werte, die `distributeWithinShares` aus den ungerundeten Anteilen bildet;
die zweite Gegenprüfung maß dort 21,2879, das gerundete Ergebnis ist dasselbe) → 21,28 / 17,03 / 14,90, Restcent an den Laden → **21,29**; Laden netto 112,04 (Gegenprobe 280,11 ×
40 % = 112,044).

**C5 Position nur für Gewerbe** (15.15): Verwaltungskosten 1.190,00 brutto, darin 190,00, laut Mietvertrag nur vom Laden zu
tragen, Teilnehmer nur der Laden. Laden zusammen mit C1: 3.694,00 brutto, darin 394,00 → **netto 3.300,00**, Steuer **627,00**,
brutto 3.927,00; Vorauszahlungen 2.856,00 → **Nachzahlung 1.071,00** = netto 900,00 + Steuer 171,00. Die 171,00 gehören in
den Voranmeldungszeitraum, in dem der Laden zahlt (2.3; UStAE 17.1 Abs. 2 Satz 4), bei Zahlung am 15.04.2027 also in April
bzw. Q2 2027, nicht in den Monat der Abrechnung; eine Teilzahlung von 500,00 trägt round(171,00 × 500,00 / 1.071,00) = 79,83.
**C5r als Restrechnung** (15.14, nicht in Stufe 1): netto 900,00, Steuer 171,00, brutto 1.071,00, ohne Angabe der
Vorauszahlungen. Die Wohnungen bleiben wie in
C1 (W1 1.852,80, W2 1.646,20); Summe Objekt 6.003,00 + 1.190,00 = 7.193,00. Invariante Laden: 3.927,00 − 3.694,00 − (627,00 −
394,00) = 0. Vorsteuer der Position: 190,00 direkt zugeordnet (eine Einheit, 15.3); die Position erscheint in keiner
Abrechnung eines Wohnungsmieters.

**C6 Zuschlag nicht vereinbart** (wie B2; siebte Fassung, 6.1 Nr. 3a): derselbe Laden mit Option, im Vertrag aber kein
„zuzüglich Umsatzsteuer“ (Frage 3 „Nein, sie ist enthalten“ oder „Weiß ich nicht“, ebenso ein nicht bestätigter Umstieg der
Staffeln, 15.11). Ohne Vereinbarung kommt keine Steuer hinzu ([BGH-29/24] Leitsatz 1); die Steuer steckt im Betrag und wird
herausgerechnet (UStAE 10.1 Abs. 3 Satz 4). Kosten **2.504,00 brutto wie D**, darin Steuer round(2.504,00 × 19/119) =
**399,80**, netto 2.104,20; Vorauszahlungen 2.400,00, darin round(2.400,00 × 19/119) = 383,19, netto 2.016,81; **Nachzahlung
104,00** = netto 87,39 + Steuer 16,61. Die Rechnung weist die Steuer als enthalten aus (netto, Steuer, brutto); Hinweis
`vat.not-agreed` mit 399,80 €. Zugeordnete Vorsteuer 204,00 wie C1. Der Mieter zahlt dasselbe wie ohne Option (D); die Steuer
trägt der Vermieter aus dem vereinbarten Betrag. I2 gilt hier nicht (kein Zuschlag), sondern: brutto = Σ Anteile.

**C4 Schlüssel weicht von der Fläche ab** (für 2.6): Wasser 535,00 (darin 35,00) nach Zählern 50/30/20: Laden 267,50, darin
17,50, netto umgelegt 250,00. Vorsteuer nach Fläche 40 % = 14,00. Abstand 3,50 €: Der Vermieter legt 17,50 € Steuer nicht um,
zieht nach der Voreinstellung aber nur 14,00 € ab; die Übersicht nennt die 3,50 € und dass eine Zuordnung nach Umlageanteil
vertretbar sein kann (offen 2). Invariante I2 mit „Vorsteuer laut Umlage“ geht auf; die Übersicht rechnet beide.

**Mietkonto Laden**: 1.500,00 + 285,00 und 200,00 + 38,00, Soll **2.023,00 €** je Monat.

**Anlage V 2026** (alles im Jahr gezahlt, Guthaben C1 im März 2027 ausgezahlt): Zeile 18 18.000,00; Zeile 20 2.400,00 (Laden)
plus Umlagen der Wohnungen; Zeile 27 **3.876,00**. 2027: Zeile 21 −100,00, Zeile 27 −19,00 (Auslegung, offen 3).

**Zahlen für Ihre Umsatzsteuer 2026** (Soll, Quartal): je Quartal 5.100,00 netto, 969,00 Steuer; Jahr 20.400,00 / 3.876,00.
Vorsteuer (Voreinstellung 2.6): Fettabscheider 38,00 (eine Einheit); Hauswart 380,00 × 40 % = 152,00; Wasser 35,00 × 40 % = 14,00;
eine nicht umlagefähige Dachreparatur 5.950,00 (darin 950,00) × 40 % = 380,00 → **584,00**. Differenz 3.292,00 „laut Mietfuchs“.
Guthaben-Steuer −19,00 im ersten Quartal 2027 (Datum der Auszahlung).

### Fall D: derselbe Laden ohne Option

Laden 2.504,00 brutto, keine Steuer; Vorauszahlung 2.400,00 → **Nachzahlung 104,00**. Keine Vorsteuer. Neu ist nur, was die Art
„Gewerbe“ bringt (Anschreiben ohne § 560 BGB, keine § 35a-Bescheinigung). Invariante: ohne Steuer trivial.

### Fall E: Arztpraxis, Teiloption

**E1**: Arzt (§ 4 Nr. 14), Option unzulässig. Wer „Option“ wählt, wird nach der Nutzung gefragt; „Nein“ oder „weiß nicht“
speichert keine Option. Rechnet wie D.

**E2**: Physiotherapie 120 m², davon 30 m² räumlich getrennter steuerpflichtiger Fitnessbereich mit Option. Kaltmiete 1.200,00:
300,00 + 57,00 Steuer, 900,00 frei (Soll Miete 1.257,00); Vorauszahlung 80,00: 20,00 + 3,80, 60,00 frei (Soll 83,80; Jahr 960,00
netto, 45,60 Steuer). Kosten 1.000,00 brutto, darin 80,00: steuerpflichtig netto round(0,25 × 920,00) = 230,00, Steuer 43,70;
steuerfrei brutto round(0,75 × 1.000,00) = 750,00; dem Mieter zugeordnete Vorsteuer 1.000,00 − 750,00 − 230,00 = 20,00. Kosten
1.023,70; Vorauszahlungen 1.005,60 → **Nachzahlung 18,10** = netto −20,00, Steuer +1,90. Invariante: 1.023,70 − 1.000,00 − (43,70
− 20,00) = 0.

### Fall F: Kleinunternehmergrenze

- F1: Stellplatz 600,00 + Photovoltaik 1.200,00 (eingetragen) = 1.800,00; Wohnungsmieten zählen nicht. Kein Hinweis.
- F2: 40 Garagen zu 60,00 = 28.800,00 im Jahr 2026 → Hinweis: Lag der Gesamtumsatz über 25.000 €, gilt die Regelung 2027 nicht.
- F3: Überschreitet die Summe im laufenden Jahr 100.000 €, nennt Mietfuchs den Monat, in dem das laut Mietfuchs geschah, und
  bietet an, die Angabe ab diesem Tag zu ändern (Staffel nach Tag, 5.2).

### Fall G: Wechsel im Lauf des Jahres

**G1 Option ab 01.07.2026** (Laden aus C1; Vorauszahlung Januar bis Juni 200,00 ohne Steuer, ab Juli 200,00 + 38,00), geteilt
**nach Monaten** (6 von 12): steuerpflichtig netto 2.300,00 × 6/12 = **1.150,00**, Steuer **218,50**; steuerfrei brutto 2.504,00 ×
6/12 = **1.252,00**; zugeordnete Vorsteuer 2.504,00 − 1.252,00 − 1.150,00 = 102,00. Kosten 2.620,50; Vorauszahlungen 2.628,00 →
**Guthaben 7,50** = netto −2,00, Steuer +9,50. Invariante: 2.620,50 − 2.504,00 − (218,50 − 102,00) = 0. Beginnt die Option am 15.
eines Monats, zählt dieser Monat mit dem Anteil seiner Tage ab dem 15. (Auslegung, `monthShare`).

**G2 Gewerbe zu Wohnen**: Option bis 30.06., Umbau, ab 01.09. Wohnung (Art der Einheit als Staffel). Laden-Mietverhältnis
Januar bis Juni wie G1 nur mit dem steuerpflichtigen Teil; Juli und August Leerstand brutto beim Vermieter; Vorsteuer des
Leerstands nach der Angabe zur Absicht an der Einheit (2.6): „wieder mit Umsatzsteuer vermieten“ nein → 0. Hinweis § 15a.

**G3 Satzwechsel** (2020): Nettoanteil 2.300,00, sechs Monate zu 19 % (1.150,00 → 218,50) und sechs zu 16 % (1.150,00 → 184,00),
Steuer **402,50**, je Satz ausgewiesen.

**G4 Rücknahme der Option nach ausgestellter Rechnung** (15.16): Die Abrechnung 2026 des Ladens aus C1 ist am 15.03.2027 als
E-Rechnung ausgestellt. Im Mai 2027 nimmt der Vermieter die Option für 2026 zurück (Grund „Ich nehme die Option zurück“). Die
abgeschlossene Abrechnung bleibt eingefroren, und Mietfuchs **stellt keine Berichtigung aus**: Die Steuer von 437,00 aus der
Abrechnung und die Steuer einer Dauerrechnung bleiben nach § 14c Abs. 1 Satz 3 geschuldet, bis das Finanzamt zugestimmt hat. Der Hinweis `vat.option-withdrawn` nennt beide Beträge und die Schritte (Mieter zahlt die Vorsteuer
zurück oder hat sie nicht abgezogen, schriftlicher Antrag, Zustimmung). Wiederöffnen bleibt möglich (siebte Fassung), etwa um die
Abrechnung von W1 zu korrigieren; ein neuer Abschluss stellt für den Laden aber **keine** Berichtigung aus, die alte Rechnung
bleibt maßgeblich, und sein Statement zeigt `vat.option-withdrawn`. Erst wenn der Vermieter das Datum der Zustimmung einträgt,
entsteht beim nächsten Abschluss die Berichtigung (Art `K`, Rechnung ohne Steuer, Kostenanteil 2.504,00 brutto wie in D);
die Minderung der Steuer gehört in den Zeitraum, in dem die Voraussetzungen eingetreten sind (§ 14c Abs. 2 Satz 5), nicht in den
der Rücknahme. Golden-Test: Rechnung, Rücknahme, Zustand vor und nach der Zustimmung.
**G4b Wegfall beim Mieter**: Bestätigt der Mieter für 2027 nur noch eine Arztpraxis (Antwort „Nein“), ist die Option ab dann
unwirksam (`vat.option-refused`); eine schon ausgewiesene Steuer berichtigt der Vermieter nach § 14c Abs. 1 Satz 2 mit § 17
ohne Zustimmung, Mietfuchs bietet die Berichtigung sofort an.

## 4. Bedienung für Laien

Grundsatz (M12, U2): **Gefragt wird am Vertrag, in der Reihenfolge, in der die Antworten etwas entscheiden; was aus einer
Antwort folgt, wird nicht gefragt.** Fachwörter stehen erst im Lexikon, verlinkt.

### An der Einheit (Stammdaten)

> **Was ist diese Einheit?** Wohnung · Gewerbe (Laden, Praxis, Büro) · Stellplatz oder Garage · Lager oder Keller *(keine
> Voreinstellung, auch nicht bei neuen Einheiten: ohne Wahl gilt die heutige Vermutung; siebte Fassung)*

Bei Gewerbe heißt die Fläche „Nutzfläche“, die Personenzahl entfällt. Die Art ist eine Staffel „ab Tag“ (Umbau, G2). Eine
Einheit, deren Art nie gewählt wurde, bleibt „nicht gewählt“; für sie gilt die heutige Vermutung (5.2, S3), und das Cockpit
schlägt bei einer vermuteten Garage ruhig vor: „Ist {Einheit} ein Stellplatz oder eine Garage? Dann wählen Sie das bitte in den
Stammdaten; die Steuerübersicht trägt sie dann in Zeile 26 ein.“

In Zeiten ohne Mietverhältnis **nach** einer Vermietung mit Umsatzsteuer:

> **Wollen Sie {Einheit} wieder an ein Unternehmen mit Umsatzsteuer vermieten?** Ja · Nein · Noch offen *(Voreinstellung)*
> Bei „Ja“: **Womit können Sie das belegen?** (Notiz, etwa „Inserat seit 01.03. als Gewerbefläche, Makler beauftragt“)

„Noch offen“ zählt keine Vorsteuer des Leerstands und sagt das.

### Stellplatz oder Garage an jemanden ohne Wohnung bei Ihnen (Fall A, B; U1)

Frage 1, am Mietverhältnis:

> **Mietet {Mieter} bei Ihnen auch eine Wohnung, und liegt der Stellplatz im selben Haus, auf demselben Grundstück oder direkt
> daneben (etwa in der Garagenzeile hinter dem Haus)?**
> - Ja *(Voreinstellung, wenn Mietfuchs ein Mietverhältnis mit demselben Namen oder derselben IBAN im selben Objekt findet)*
>   → keine weitere Frage; der Stellplatz gehört zur steuerfreien Wohnungsmiete.
> - Nein, die Person hat keine Wohnung bei mir, oder der Stellplatz liegt woanders
> - Weiß ich nicht *(gerechnet wie „Ja“, Hinweis mit dem Satz aus dem Lexikon)*

Frage 2, nur nach „Nein“ und nur, wenn beim Vermieter noch nichts angegeben ist:

> **Zahlen Sie für Ihre Vermietung Umsatzsteuer an das Finanzamt, mit Umsatzsteuer-Voranmeldungen oder einer eigenen
> Umsatzsteuer-Jahreserklärung?** (Das ist nicht die Einkommensteuererklärung mit der Anlage V.)
> - Ja
> - Nein *(heißt Kleinunternehmer)*
> - Weiß ich nicht *(gerechnet wie „Nein“, solange die in Mietfuchs erfassten steuerpflichtigen Umsätze unter 25.000 € im Jahr
>   liegen; Hinweis: „Zahlen Sie doch Umsatzsteuer, steckt sie in der vereinbarten Miete: {Betrag} € im Monat schulden Sie dann
>   dem Finanzamt. Bitte klären Sie das mit Ihrem Steuerberater.“)*

Frage 3, nur nach „Ja“:

> **Kommt die Umsatzsteuer laut Vertrag zur Miete hinzu (etwa „50 € zuzüglich Umsatzsteuer“)?** Ja · Nein, sie ist enthalten ·
> Weiß ich nicht *(gerechnet wie „enthalten“, Hinweis `vat.not-agreed`)*

Frage 4, nach jeder Antwort auf Frage 2 (fünfte Fassung: auch beim Kleinunternehmer, weil seine Rechnungspflicht an
Unternehmen und juristische Personen bleibt, 15.10, 15.13):

> **Wer mietet den Stellplatz?**
> - Eine Privatperson *(Voreinstellung)*
> - Ein Unternehmen mit Sitz in Deutschland, für sein Unternehmen (etwa eine Firma für ihr Fahrzeug)
> - Ein Verein, eine Behörde oder ein Unternehmen im Ausland

| Antwort | Vermieter gibt Voranmeldungen ab (Frage 2 „Ja“) | Kleinunternehmer (Frage 2 „Nein“) |
| --- | --- | --- |
| Privatperson | sonstige Rechnung mit Hinweis auf die Aufbewahrungspflicht des Mieters (§ 14 Abs. 2 Satz 2 Nr. 3, Abs. 4 Satz 1 Nr. 9) | keine Rechnung nötig |
| Unternehmen im Inland | E-Rechnung (Nr. 1) | Rechnung nach § 34a UStDV, sonstige Rechnung zulässig |
| Verein, Behörde, Ausland | sonstige Rechnung (Nr. 1 ohne Ansässigkeit im Inland, Nr. 2) | Rechnung nach § 34a UStDV, sonstige Rechnung |

Mehr wird für einen Stellplatz nicht gefragt; Steuernummer erst beim ersten Ausstellen einer Rechnung (Abschnitt 8).

### Laden, Praxis, Büro (Fall C bis E; U2)

Reihenfolge, Voreinstellung und was entfällt:

| # | Frage (Wortlaut) | Voreinstellung | entfällt, wenn |
| --- | --- | --- | --- |
| 1 | An der Einheit: „Was ist diese Einheit?“ → Gewerbe | nicht gewählt (heutige Vermutung, Garage und `outsideHeating` unverändert) | |
| 2 | Am Mietverhältnis: „Ist im Mietvertrag Umsatzsteuer auf die Miete vereinbart?“ Nein · Ja, ab {Monat} | Nein; Monat = Beginn | |
| 3 | „Nutzt der Mieter die Räume {Jahr} nur für Geschäfte, bei denen er die Umsatzsteuer vom Finanzamt zurückbekommt? Ärzte, Physiotherapeuten, Banken, Versicherungsvertreter und Kleinunternehmer meist nicht; Handel, Handwerk, Anwalts- und Steuerbüros meist ja.“ Ja, bestätigt am {Datum} · Nur in einem Teil der Räume: {m²} · Nein oder weiß nicht | keine | 2 = Nein; Gebäude nach § 27 Abs. 2 (Frage dann: „Wurde das Gebäude vor 1998 fertig und vor dem 11.11.1993 begonnen?“, nur auf Klick „Mein Haus ist älter“) |
| 4 | „Kommt die Umsatzsteuer zur vereinbarten Miete hinzu?“ Ja · Nein, enthalten · Weiß ich nicht | keine | 2 = Nein |
| 5 | Beim Vermieter: entfällt. Wer Umsatzsteuer vereinbart, zahlt sie an das Finanzamt; Mietfuchs setzt „Ja“ und sagt: „Mit einer Option sind Sie kein Kleinunternehmer (§ 19 Abs. 1 Satz 2 UStG). Haben Sie auf die Kleinunternehmerregelung verzichtet? Sonst fragen Sie bitte Ihren Steuerberater.“ | | immer |
| 6 | Steuernummer oder USt-IdNr. | | gefragt beim ersten Abschluss mit Rechnung |
| 7 | Anschrift und E-Mail des Mieters für die Rechnung | aus dem Mietverhältnis (`correspondenceAddress`, `email`), sonst Anschrift der Einheit | vorhanden |
| 8 | „Wie oft geben Sie Voranmeldungen ab?“ | vierteljährlich; „monatlich“ nur, wenn die Vermietung insgesamt im Jahr oder Vorjahr beginnt (§ 18 Abs. 2 Satz 4; nicht bei der ersten Option eines Vermieters, der schon Wohnungen vermietet, 2.8); sonst nach der Steuer des Vorjahres | gefragt erst auf „Zahlen für Ihre Umsatzsteuer“; bei „monatlich“ die Folgefrage „Hat das Finanzamt Ihnen eine Fristverlängerung gewährt?“ (Sondervorauszahlung, 2.8) |
| 9 | „Führen Sie die Umsatzsteuer erst ab, wenn das Geld eingegangen ist? (Das muss das Finanzamt erlaubt haben.)“ | Nein | gefragt erst dort und bei der ersten Rechnung ab 2028 (Angabe nach § 14 Abs. 4 Nr. 6a) |
| 10 | Am Mietverhältnis, vor der ersten Rechnung (15.14): „Enthält Ihr Mietvertrag (oder ein Nachtrag) die Angaben einer Rechnung: Ihre Steuernummer, eine Nummer, die monatlichen Beträge netto mit Umsatzsteuer?“ Ja · Nein · Weiß ich nicht | keine; ab Stufe 2 „Ja“ ab dem Datum einer Dauerrechnung aus Mietfuchs | 2 = Nein |
| 11 | Am Mietverhältnis, wenn die Umsatzsteuer endet (15.16): „Warum fällt ab {Monat} keine Umsatzsteuer mehr an?“ Der Mieter nutzt die Räume nicht mehr nur für Umsätze mit Vorsteuerabzug · Ich nehme die Option zurück · Das Mietverhältnis endet | keine | erscheint nur beim Ende |

Am Setup selbst bleiben damit **vier** Fragen (1 bis 4), drei davon mit Voreinstellung; Frage 10 kommt erst, wenn Mietfuchs
die erste Rechnung ausstellen will, Frage 11 nur beim Ende der Umsatzsteuer. „Nein oder weiß nicht“ in Frage 3
speichert für das Jahr keine Option, mit dem Satz: „Mietfuchs berechnet für dieses Mietverhältnis keine Umsatzsteuer. Eine Option
ist nur zulässig, wenn der Mieter die Räume für Umsätze nutzt, die den Vorsteuerabzug nicht ausschließen (§ 9 Abs. 2 UStG).
Weist eine Rechnung trotzdem Umsatzsteuer aus, schulden Sie den Betrag dem Finanzamt.“ Fehlt die Bestätigung eines neuen Jahres,
rechnet Mietfuchs mit dem Vorjahr weiter und erinnert im Cockpit (`vat.option-unconfirmed`).

**Wenn die Umsatzsteuer endet** (Frage 11, 15.16). Die Antwort entscheidet, was mit schon ausgestellten Rechnungen geschieht,
deshalb fragt Mietfuchs sie, sobald eine Staffelstufe „keine Umsatzsteuer“ ab einem Monat gesetzt wird oder die Bestätigung eines
Jahres „Nein“ lautet, und nur, wenn für Monate ab diesem Datum schon Rechnungen ausgestellt sind:

- „Der Mieter nutzt die Räume nicht mehr nur für Umsätze mit Vorsteuerabzug“: „Die Option ist ab {Monat} nicht mehr
  zulässig. Für {Anzahl} Rechnungen mit zusammen {Betrag} € Umsatzsteuer für die Zeit danach können Sie die Steuer
  berichtigen (§ 14c Abs. 1 UStG). Mietfuchs bietet die Berichtigung jetzt an.“
- „Ich nehme die Option zurück“: „Die Umsatzsteuer aus {Anzahl} Rechnungen ({Betrag} €) schulden Sie weiter, bis das
  Finanzamt der Berichtigung zugestimmt hat (§ 14c Abs. 1 Satz 3 UStG). Dafür muss {Mieter} die Vorsteuer nicht abgezogen
  oder an das Finanzamt zurückgezahlt haben, und Sie müssen die Berichtigung schriftlich beim Finanzamt beantragen. Tragen
  Sie das Datum der Zustimmung hier ein, sobald Sie es haben; erst dann stellt Mietfuchs die Berichtigung aus.“ Feld „Zustimmung
  des Finanzamts vom {Datum}“, leer bis dahin; Hinweis `vat.option-withdrawn` im Cockpit, bis es gefüllt ist.
- „Das Mietverhältnis endet“: keine Frage nach Rechnungen; die Umsatzsteuer endet mit dem Vertrag.

Ohne ausgestellte Rechnungen für die Zeit danach entfällt die Frage. Beide ersten Antworten zeigen zusätzlich den Hinweis zu
§ 15a (15.7).

### Vorwegabzug an der Kostenposition (#697)

Nur im Objekt mit einer Einheit der Art Gewerbe, aufklappbar unter „Verteilung“, **nicht bei der Kostenart Grundsteuer**
(dort steht nur „Für die Grundsteuer ist nach dem Bundesgerichtshof kein Vorwegabzug nötig.“, VIII ZR 79/16; 2.11):

> **Verursacht ein Gewerbe bei dieser Rechnung deutlich höhere Kosten als eine Wohnung?** (Etwa ein Zuschlag der Versicherung
> für eine Gaststätte oder ein eigener Müllbehälter.) Nur dann ist ein Vorwegabzug nötig.
> Nein *(Voreinstellung)* · Ja: vorab {Betrag} € bzw. {Anteil} % an {Gewerbeeinheiten}; der Rest wird wie gewählt verteilt.

In der Abrechnung jedes Mieters steht die Position mit „davon vorab dem Gewerbe zugeordnet: 300,00 €; verteilt: 700,00 €“ (freiwillig, nach
BGH VIII ZR 93/15 formell nicht nötig, 2.11), im Rechenweg mit beiden Schritten.

### Beim Vermieter (Einstellungen, am Objekt abweichend)

Die Antworten aus Frage 2 bzw. Zeile 5 stehen danach in den Einstellungen und sind dort änderbar, als Staffel ab Tag. Am Objekt:
„Gehört umsatzsteuerlich zu Ihnen (wie in den Einstellungen)“ *(Voreinstellung)* oder „hat eigene Angaben (etwa ein Haus, das Sie
mit anderen Anteilen gemeinsam besitzen)“. Ein Wechsel, der Mietverhältnisse mit Umsatzsteuer berührt, **fragt immer nach** (409
mit Liste), auch beim Wiederherstellen im Verlauf.

### An der Kostenposition

Nur im Objekt mit einem Mietverhältnis mit Umsatzsteuer im Zeitraum der Position:

> **Darin enthaltene Umsatzsteuer**: {Betrag} € · [19 % herausrechnen] [7 % herausrechnen] [keine] · [aus Teilbeträgen] · leer =
> nicht angegeben
> **Rechnungsdatum**: {Datum}

Vorbelegt ohne Rückfrage aus einer E-Rechnung (`vatGroups`) und „keine“ bei Grundsteuer, Versicherung und „laut
Gemeinschaftsabrechnung“ (6.1, 15.1). **Gebühren (Müll, Abwasser, Straßenreinigung) sind nie still vorbelegt**: Die Position
fragt „Weist der Bescheid oder die Rechnung Umsatzsteuer aus?“ (`vat.municipal-ask`), mit dem Vorschlag „keine“ nur beim
Bescheid einer Gemeinde über Leistungen bis 2026; entscheidend ist der Aussteller, nicht die Kostenart (6.1). Die KI schlägt
vor, nie vorausgewählt (#676). „Aus Teilbeträgen“ nimmt Netto je Satz und rechnet
die Summe der Steuer (gemischte Sätze ohne eigene Buchung). Fehlt die Angabe, sperrt das den Abschluss des Zeitraums mit einem Satz
an der Position (6.3).

### Was wo steht

Die Abrechnung an einen Mieter mit Umsatzsteuer ist eine **Rechnung auf einer Seite**: Kopf mit Nummer, Datum, Steuernummer,
Leistungszeitraum, Anschriften; Tabelle mit Anteil brutto, darin Steuer, Anteil netto je Position; „Summe netto“, „Umsatzsteuer 19 %
auf …“, bei Teiloption oder Wechsel „steuerfrei nach § 4 Nr. 12 UStG …“ als eigene Zeile, „Summe brutto“; Vorauszahlungen netto,
Steuer, brutto, **wenn über sie Rechnungen bestehen** (Frage 10, § 14 Abs. 5 Satz 2), sonst nur „bereits gezahlt {brutto} €“
ohne Steuer (C1b); Ergebnis netto, Steuer, brutto bzw. nur brutto. Unten: „Diese Abrechnung ist eine Rechnung. Die maßgebliche Fassung ist die
E-Rechnung Nr. {Nummer}.“ (wo eine geschuldet ist), sonst „Diese Abrechnung ist eine Rechnung im Sinne des § 14 UStG.“ Eine offene
Abrechnung druckt für diesen Mieter „Entwurf, keine Rechnung“, denn die Nummer entsteht erst beim Abschluss. Die Wohnungsmieter
drucken wie heute. Steuerberatung: ein Satz an Frage 2 und an „Zahlen für Ihre Umsatzsteuer“: „Mietfuchs rechnet mit Ihren
Angaben und ersetzt keine Steuerberatung. Ob Ihre Vermietung umsatzsteuerpflichtig und ob eine Option wirksam ist, klären Sie bitte
mit Ihrem Steuerberater.“ Die Kontroll-Liste der Umsatzsteuer steht in der Kontrollansicht (Stelle 25).

## 5. Datenmodell

Geld in Cent als ganze Zahl. Jede Angabe fehlt im Bestand und ergibt das heutige Verhalten; **kein Datenschritt setzt einen
Fachwert** außer der Bereinigung in Schritt 0, die nur umformt.

### 5.1 Schritt 0: Nutzung bereinigen

Heute stehen die Booleans `Unit.participates`/`selfUsed` als erste Stufe und daneben `usageChanges` (#259). Schritt 0 macht
daraus **eine** Staffel `usage: { from: string | null, usage: UnitUsage }[]` (erste Stufe `from: null`), mit Datenschritt, der
nur umformt (Test: jeder Bestand rechnet vorher und nachher byte-gleich; Backup alter Form wird beim Einlesen umgeformt). Die
Booleans bleiben im Lesemodell abgeleitet, bis alle Leser auf shared/unitUsage.ts gehen. Grund: Die Art der Einheit (5.2) ist
eine zweite Staffel derselben Gestalt; zwei verschiedene Darstellungen nebeneinander wären die Quelle des nächsten Fehlers.

### 5.2 Neue Angaben

| Angabe | Typ | Voreinstellung | Ort | Zeitbezug | Migration |
| --- | --- | --- | --- | --- | --- |
| `Unit.kind` | `'wohnung' \| 'gewerbe' \| 'stellplatz' \| 'lager' \| null` | `null` = nicht gewählt (wirkt wie heute) | Einheit | Staffel ab Tag (`unit_kind_changes`) | Spalte + Tabelle; `isGarageLike` bleibt Vermutung für `null` |
| `Unit.vatIntent` | Staffel `{ from, intent: 'taxable' \| 'exempt' \| 'open', evidence: string }` | fehlt = `open` | Einheit | ab Tag | Tabelle |
| Kurzzeichen | `Property.code`, `Tenancy.code` (4 Zeichen, A-Z und 2-9) | beim ersten Bedarf vergeben, danach fest | Objekt, Mietverhältnis | ohne | Spalten |
| Ausgestellte Rechnungen | Archiv `{ number, kind: 'B' \| 'H' \| 'D' \| 'K', tenancyId, period, issuedAt, corrects: number \| null, fingerprint, file }` | leer | Objekt | Zeitpunkt | `issued_invoices`, **nur anfügen**, vom Rücksprung im Verlauf und von „Vorversion wiederherstellen“ ausgenommen (6.3) |
| Vermieter-Status | Staffel `{ from: 'JJJJ-MM-TT', status: 'none' \| 'smallBusiness' \| 'regular', cash: boolean, period: 'quarter' \| 'month' \| 'year' }` | fehlt = `none` | Einstellungen; Objekt mit eigener Staffel = eigener Unternehmer | ab Tag | `vat_status` (Spalte `property_id` nullable) |
| `taxNumber`, `vatId` | Text | fehlt | Einstellungen / Objekt | | Spalten |
| weitere Umsätze | je Jahr Cent | fehlt | Unternehmer | Jahr | `vat_other_turnover` |
| `Tenancy.vat` | Staffel `{ from: 'JJJJ-MM', treatment: 'exempt' \| 'parking' \| 'opted', onTop: 'yes' \| 'no' \| 'unknown', optedAreaM2: number \| null }` | leer = `exempt` | Mietverhältnis | ab Monat | `tenancy_vat` |
| Bestätigungen | Liste `{ year, answer: 'yes' \| 'partial' \| 'no', areaM2, confirmedOn }` | leer | Mietverhältnis | Jahr | `tenancy_vat_confirmations` |
| Rechnung über die Vorauszahlungen (15.14) | Staffel `{ from: 'JJJJ-MM', answer: 'yes' \| 'no' \| 'unknown' }` | leer = nicht gefragt (sperrt nur die Rechnung, 6.3 Nr. 2) | Mietverhältnis | ab Monat | `tenancy_prepayment_invoiced` |
| Ende der Umsatzsteuer (15.16) | an der Stufe von `Tenancy.vat` mit `treatment: 'exempt'` nach einer steuerpflichtigen: `endReason: 'usageLeft' \| 'withdrawn' \| 'contractEnd' \| null`, `consentOn: 'JJJJ-MM-TT' \| null` | `null` | Mietverhältnis | ab Monat | Spalten an `tenancy_vat` |
| `CostItem.inputVatCents` | `number \| null` | fehlt = nicht angegeben | Kostenposition | | Spalte |
| `CostItem.inputVatByRate` | `{ rate, netCents, vatCents }[] \| null` | fehlt | Kostenposition | | Spalte (JSON), nur Anzeige und E-Rechnung |
| `CostItem.invoiceDate` | `'JJJJ-MM-TT' \| null` | fehlt | Kostenposition | | Spalte |
| Dauerrechnung | Liste `{ issuedOn, number, kind: 'other' \| 'eInvoice', fingerprint }` | leer | Mietverhältnis | Datum | `tenancy_invoices` |
| Zahlungen an das / vom Finanzamt | `{ date, cents, kind: 'paid' \| 'refunded', forPeriod }` | leer | Unternehmer | Datum | `vat_payments` |

- **Übergang von `isGarageLike`** (S3): Der Datenschritt setzt keine Art; `kind = null` heißt „nicht gewählt“, und für solche
  Einheiten gilt die heutige Vermutung `isGarageLike` (calc.ts:4071) unverändert, samt `garageLikeUnitIds` im Cockpit und
  client/src/unitForm.ts:184. Mit einer gewählten Art entscheidet nur noch die Art (Stellplatz und Lager wie heute „garagenähnlich“,
  Wohnung und Gewerbe nicht). Zeile 26 kommt nur aus einer gewählten Art „Stellplatz oder Garage“, nie aus der Vermutung (sonst
  wanderten Beträge in bestehenden Steuerübersichten). Die Vermutung wird erst entfernt, wenn ein Release später alle Bestände eine
  gewählte Art haben könnten; bis dahin ist sie die eine Stelle für `null`.
- **`Unit.kind` neben, nicht in `UnitUsage`**: Nutzung sagt, wer trägt (vermietet, selbst, außerhalb); Art sagt, was es ist. Zeile
  26, Texte und Fristen hängen an der Art, die Umsatzsteuer am Mietverhältnis (UStAE 4.12.2 Abs. 3 Beispiel 3, § 9 Abs. 2).
- **Kein Steuersatz als Eingabe**; Satz aus dem Register je Monat (`ustg.standard-rate` ohne `checkOnly`).
- **`treatment: 'parking'`** entsteht aus der Antwort am Stellplatz („Nein“), nicht aus einer eigenen Wahl; `opted` aus der
  Antwort am Gewerbe. Gespeichert wird die Behandlung, weil sie sich mit Datum ändert.
- **Prüfungen beim Speichern** (Muster IBAN): `0 ≤ inputVatCents ≤ amountCents` (Gutschrift spiegelbildlich); `optedAreaM2` in
  (0, Nutzfläche); `opted` nur bei Art `gewerbe`; ein Wechsel des Status, der Mietverhältnisse berührt, nur mit Bestätigung.

### 5.3 Die eine Auflösung: `vatTreatmentAt` (shared/vat.ts, neu)

Eine reine Funktion `vatTreatmentAt(tenancy, unit, landlordStatus, month) → { taxable: boolean, rate, share, onTop, reason }`,
die **einzige** Stelle, die aus den Angaben die Behandlung eines Monats macht (Gegenprüfung M4). Feste Rückfälle für Zustände, die
das Modell erlaubt oder ein Backup mitbringt, immer **steuerfrei plus Warnung mit Betrag**:

| Zustand | Ergebnis | Hinweis |
| --- | --- | --- |
| Status `none`, Mietverhältnis `parking`/`opted` | steuerfrei | `vat.status-missing` (Betrag der nicht berechneten Steuer) |
| Status `smallBusiness`, `parking` | steuerfrei, zählt für § 19 | keiner |
| Status `smallBusiness`, `opted` (Staffel, Backup) | steuerfrei | `vat.option-small-business` (§ 19 Abs. 1 Satz 2; bei Ausweis § 14c Abs. 2) |
| `opted` an Art ≠ `gewerbe` | steuerfrei | `vat.option-on-home` |
| `opted`, Bestätigung des Jahres `no` | steuerfrei | `vat.option-refused` |
| Objekt mit eigenem Status | dessen Status | keiner |

Der **Schnappschuss** (snapshot.ts) löst die Staffeln einmal auf und reicht je Mietverhältnis die Monatsliste der Behandlung
herein; shared/monthRate.ts liest keine Einstellungen (Gegenprüfung M3).

### 5.4 Soll, Tilgung und Steuer im Gezahlten

- `monthSoll` (shared/monthRate.ts:106) liefert die Bestandteile **brutto** und je Bestandteil die Steuer darin; `claimOf` in
  rentAllocation.ts summiert wie heute brutto, die Tilgung (`allocateRentPayments`, :195) bleibt unverändert.
  `computePrepaymentCents` (calc.ts:1200) rechnet im selben Schritt brutto, damit „Abrechnung und Mietkonto zeigen dieselbe
  Vorauszahlung“ (calc.test.ts) hält.
- Steuer je Monat und Bestandteil: bei `onTop: 'yes'` round(Rate × Satz), sonst round(Rate × Satz/(100 + Satz)); im angebrochenen
  Monat zuerst die Rate nach `rateInMonth`, bei Teiloption zuerst der steuerpflichtige Teil round(Rate × Fläche/Nutzfläche).
- **Eine Funktion `vatInPaid(slices, soll)`** (shared/vat.ts): Steuer im Gezahlten je Monat und Bestandteil kumulativ gerundet;
  Mietkonto, Steuer, Kontoauszug und Übersicht lesen nur sie.

### 5.5 Am Statement: ein Feld für das, was der Mieter trägt

`Statement.charge` (neu, immer gesetzt, auch ohne Umsatzsteuer): `{ costsCents, netCents, exemptCents, outputVatCents, byRate:
{ rate, netCents, vatCents }[], prepayment: { grossCents, netCents, vatCents, invoiced }, balance: { grossCents, netCents, vatCents } }`.
`prepayment.invoiced` sagt, ob die Rechnung Teilentgelte und Steuer der Vorauszahlungen absetzt (§ 14 Abs. 5 Satz 2, Antwort
aus 15.14) oder sie nur als Zahlung abzieht; netto und Steuer der Vorauszahlungen werden in beiden Fällen gerechnet (Steuer und
Mietkonto brauchen sie), nur die Rechnung zeigt sie verschieden. Der Saldo ist in beiden Fällen derselbe (C1, C1b).
Ohne Umsatzsteuer gilt `costsCents = totalShareCents`, alle Steuerfelder 0, `balance.grossCents = balanceCents`. **Alle Leser
nehmen nur dieses Feld** (shared/letter.ts, client/src/letterView.ts, controlView.ts, settlementOverview.ts, Abrechnung.tsx,
settlementExport.ts, shared/tenantOverview.ts, shared/settlementTotals.ts), statt an sechs Stellen selbst herzuleiten (M12).
Die Saldoformel steht **einmal**: `balanceCents = prepaymentCents − charge.costsCents`, mit `charge.costsCents = netCents +
exemptCents + outputVatCents` bei Umsatzsteuer, sonst `totalShareCents` (M5). `totalShareCents` und `rows[].shareCents` bleiben
der Anteil am Rechnungsbetrag brutto.

### 5.6 Rechnungsnummer (B1, B2)

Nicht aus einer Zähltabelle, sondern abgeleitet und mit dem Archiv `issued_invoices` gegen Wiederholung gesichert:
`{Objekt.code}-{Art}-{Zeitraum}-{Mietverhältnis.code}-{JJJJMMTThhmmss des Ausstellens}`, Art `B` Betriebskosten, `H` getrennte
Heizkostenabrechnung, `D` Dauerrechnung, `K` Berichtigung; etwa `HS4K-B-2026-M7K3-20270115093012`. Das genügt UStAE 14.5 Abs. 10
und 11 (Buchstaben und Ziffern, Lücken erlaubt, eigener Kreis je Bestandsobjekt, eindeutig zuzuordnen). Das Kurzzeichen ist eine
neue feste Angabe (5.2), weil das Modell keins hat und Kennungen zu lang sind; es wird beim ersten Bedarf vergeben und nie
geändert. Vor dem Vergeben prüft Mietfuchs das Archiv; ist eine Nummer schon vergeben (Uhr zurückgestellt), nimmt es die nächste
Sekunde. Kleinbetrags- und Kleinunternehmerrechnungen brauchen keine Nummer (Abs. 14), Mietfuchs vergibt trotzdem eine.

**Berichtigung** (UStAE 14.11 Abs. 1): Wird eine Abrechnung mit ausgestellter Rechnung wieder geöffnet und erneut abgeschlossen,
ist die neue Fassung eine **Berichtigung**: Art `K`, eigene Nummer (erlaubt, nicht nötig, Satz 5), Bezug auf Nummer und Datum der
ersten im Kopf („Berichtigung der Rechnung Nr. … vom …“), in der E-Rechnung Rechnungsart 384 mit BT-25/BT-26 (vorige Rechnung).
Mietfuchs erkennt das am Archiv, **nicht** am Verlauf: Ein Rücksprung im Verlauf oder eine wiederhergestellte Vorversion kann den
Abschluss entfernen, das Archiv nicht; der nächste Abschluss desselben Mieters und Zeitraums ist dann ebenfalls eine Berichtigung.
Nach dem Wiederherstellen eines älteren **Backups** fehlt das Archiv der späteren Zeit; das ist eine bekannte Grenze, und die
Vorschau des Wiederherstellens nennt sie, wenn das Backup weniger ausgestellte Rechnungen enthält als der Bestand. Ein Guthaben
oder eine Minderung nach dem Abschluss ist keine Berichtigung (14.11 Abs. 4), sondern eine Zahlung.

**Berichtigung nach dem Ende der Umsatzsteuer** (15.16): Eine Berichtigung, die Steuer für Monate nach einem Ende mit
`endReason: 'withdrawn'` herausnimmt, stellt Mietfuchs erst aus, wenn `consentOn` gesetzt ist (§ 14c Abs. 1 Satz 3 mit Abs. 2
Satz 5 UStG); bis dahin bleibt die Rechnung, wie sie ist; ein Wiederöffnen und neuer Abschluss des Zeitraums ist erlaubt, stellt für diesen
Mieter aber keine Berichtigung aus und zeigt `vat.option-withdrawn` (siebte Fassung, G4). Bei
`usageLeft` (unwirksame Option) gilt § 14c Abs. 1 Satz 2 mit § 17: Berichtigung sofort möglich. Eine Berichtigung der Art `K`
trägt den Grund, damit Steuer und Lexikon ihn nennen.

### 5.7 Eingefrorener Abschluss (server/src/frozenStand.ts)

- Additiv: `statements[].charge`, `statements[].rows[].inputVatCents`, `statements[].invoice` (`number`, `kind`, `issuedAt`,
  `corrects`, `eInvoiceFile`), `letters.*.adjustment.basis: 'net' | 'gross'`.
- In `FrozenExtract`, weil spätere Jahre damit rechnen: `statements[].charge.balance.netCents`, `.balance.vatCents`,
  `statements[].charge.prepayment.vatCents`, `statements[].invoice.number`, `letters.*.adjustment.basis`,
  `heating[].fuel.carries[].inputVatCents`, die Steuer der Schichten in `heating[].stock.*.layers[]`.
- **Format 2 mit `firstStep`** (B4, Entscheidung am Code): `FROZEN_FORMATS` ist genau dafür gebaut, und frozen-format.test.ts
  verlangt für jedes Format nach 1 einen Migrationsschritt (`firstStep`, `since`). Bei Format 1 bände nichts im Code `charge` an
  einen Schritt; dass ältere Versionen die Datenbank an den neuen Tabellen nicht öffnen, wäre Zufall des Release, nicht Regel. Mit
  Format 2 gilt: `{ format: 2, firstStep: <erster Schritt des Release>, since: <Version>, what: 'Umsatzsteuer: charge, invoice,
  Steuer im Vorrat' }`; `openFrozen` liest 0, 1 und 2; ein Stand ohne `charge` wird über `chargeOf` aus den alten Feldern gelesen.
  Die erste Fassung hatte Format 1 empfohlen; das ist verworfen.

### 5.8 Gebundene Exporte (vierte Fassung: Formatwechsel in Stufe 1)

Regeln aus docs/daten-backup.md, „Exporte und ihre Form“: Beim Abrechnungs-JSON dürfen Felder dazukommen, ohne dass
`version` steigt; fällt ein Feld weg, heißt es anders „oder bedeutet es etwas anderes, steigt `version`“. Bei „Ergebnis je
Mieter“ kommen „neue Spalten nur am Ende dazu“, vorhandene behalten Name, Bedeutung und feste Werte. **Eine Regel für beide
Exporte** (fünfte Fassung, Gegenprüfung 17 Nr. 14): Zur Bedeutung eines vorhandenen Felds gehört auch jede Rechenbeziehung zu
anderen vorhandenen Feldern, auf die ein Leser bauen kann. Bleibt jede dokumentierte Bedeutung und jede solche Beziehung für
alle Zeilen wahr, ist die Änderung additiv (neue Felder, Changelog unter „Hinzugefügt“); bricht eine, ist es eine Änderung der
Bedeutung (JSON: `version` steigt; Changelog unter „Geändert“). Vor Stufe 1 gibt es keinen Mieter mit Umsatzsteuer, also
ändert sich in keinem Export ein bestehender Wert; die Regel entscheidet nur, was für den neuen Fall gilt. Daraus:

1. **Abrechnungs-JSON: `version` 2 mit Stufe 1.** Im JSON gelten zwei Beziehungen: `totalShareCents = Σ rows[].shareCents`
   (der Anteil am Rechnungsbetrag brutto, den auch der Wohnungsmieter hat) und `balanceCents = prepaymentCents −
   totalShareCents`. Für einen Mieter mit Umsatzsteuer können nicht beide wahr bleiben: Was er trägt, ist `charge.costsCents`
   (netto + steuerfrei + Umsatzsteuer, 5.5), nicht die Summe seiner Bruttoanteile. Mietfuchs hält die erste fest (sonst
   stimmten die Zeilen nicht mehr mit ihrer Summe) und gibt die zweite auf: `balanceCents = prepaymentCents −
   charge.costsCents`. Damit bricht eine Beziehung, also `version` 2, Changelog unter „Geändert“ mit dem Satz, wer betroffen
   ist (nur Objekte mit Mieter mit Umsatzsteuer). `shareCents`/`totalShareCents` bleiben der **Anteil am Rechnungsbetrag
   brutto**; was der Mieter trägt, steht in `charge` (M10). Die Nachdruck-Fixture eines Stands der Fassung 1 bleibt
   unverändert und druckt über `chargeOf`. Die Fixture der Fassung 2 kommt dazu (export-zusage.test.ts prüft beide).
2. **Abrechnungs-CSV**: Die Spalte `Zeile` bekommt neue feste Werte (`Summe netto`, `Umsatzsteuer {Satz} %`, `steuerfrei
   nach § 4 Nr. 12 UStG`, `Summe brutto`, `Vorauszahlungen netto`, `Umsatzsteuer auf Vorauszahlungen`); daten-backup.md
   nennt sie als neue Werte, nur in Abrechnungen mit Umsatzsteuer.
3. `suggestedMonthlyCents` und `adjustment.newCents` stehen **in der Art der Staffel** (netto bei „zuzüglich
   Umsatzsteuer“), dazu `adjustment.basis: 'net' | 'gross'` (neu, additiv).
4. **Ergebnis je Mieter (#773, seit 0.20.0 veröffentlicht)**: additiv nach derselben Regel. Die CSV hat nur eine Beziehung,
   `Ergebnis = Vorauszahlungen − Kosten`, und `Kosten (EUR)` ist laut daten-backup.md „der Anteil des Mieters an den Kosten,
   brutto, wie die Abrechnung ihn nennt“. Für einen Mieter mit Umsatzsteuer nennt die Abrechnung als Kosten brutto die
   „Summe brutto“ = netto + steuerfrei + Umsatzsteuer, also `charge.costsCents`; mit diesem Wert bleiben Beschreibung und
   Beziehung wahr (für alle anderen Mieter ist `charge.costsCents = totalShareCents`). Anders als im JSON gibt es hier keine
   Spalte der Bruttoanteile, deren Beziehung brechen könnte; deshalb kein Versionswechsel und kein Eintrag unter „Geändert“.
   daten-backup.md bekommt in der Zeile `Kosten (EUR)` den klarstellenden Halbsatz „bei Umsatzsteuer: netto + steuerfrei +
   Umsatzsteuer“. **Am Ende** kommen dazu: `Kosten netto (EUR)`, `steuerfrei (EUR)`, `Umsatzsteuer auf Kosten (EUR)`,
   `Vorauszahlungen netto (EUR)`, `Umsatzsteuer auf Vorauszahlungen (EUR)`, `Ergebnis netto (EUR)`, `Umsatzsteuer im Ergebnis
   (EUR)`, `Rechnungsnummer`, `E-Rechnung` (feste Werte `ja`, `nein`, leer). Ohne Umsatzsteuer sind sie leer. Changelog unter
   „Hinzugefügt“.
5. Die beiden Steuer-CSV und `Umsatzsteuer.csv` (Stufe 2) dürfen sich mit Ankündigung ändern (schon so dokumentiert).
6. Kommt Stufe 1 nach 1.0.0, gilt dieselbe Entscheidung: Nr. 1 ist dann eine angekündigte Änderung mit `version` 2, wie die
   Zusage sie erlaubt; Nr. 4 ist ohnehin additiv. Besser ist, Stufe 1 vor 1.0.0 zu veröffentlichen (Entscheidung des
   Nutzers, offen).

## 6. Berechnung

### 6.1 Rechenweg (festgeschrieben)

1. Jede Position wird wie heute einmal brutto nach Hare über alle Empfänger verteilt (`distributeCents`, calc.ts:7433).
2. Die enthaltene Steuer wird **innerhalb der Anteile** nach demselben Restcent-Verfahren mitverteilt (`distributeWithinShares`,
   Verallgemeinerung von `distributeLaborCents`, calc.ts:3521/7523).
3. Für einen Mieter mit Umsatzsteuer gilt je Zeile: netto = Anteil − Steuer darin. Gibt es steuerfreie Monate oder Flächen, mit
   dem Faktor f (Monate nach 2.3, Fläche nach 9.1 Abs. 6) **je Abrechnung** (siebte Fassung, damit kein Betrag negativ wird):
   steuerpflichtig brutto = round(f × Σ Anteile), steuerfrei = Σ Anteile − steuerpflichtig brutto, zugeordnete Vorsteuer =
   min(round(f × Σ Steuer darin), steuerpflichtig brutto), steuerpflichtig netto = steuerpflichtig brutto − zugeordnete
   Vorsteuer; bei mehreren Sätzen wird das Netto nach den Gewichten der Monate je Satz mit dem Restcent-Verfahren
   (`largestRemainder`) geteilt. G1 bleibt 1.252,00 / 102,00 / 1.150,00. (Vorher netto und steuerfrei je für sich gerundet: bei
   101 Cent ohne Steuer und f = 1/2 ergab das 51 + 51 und eine Vorsteuer von −1 Cent.)
3a. **Zuschlag nicht vereinbart** (`onTop` `no` oder `unknown`, auch ein nicht bestätigter Umstieg der Staffeln, 15.11): Es kommt
   keine Steuer hinzu ([BGH-29/24] Leitsatz 1). Der Mieter trägt sein Kostenbrutto wie bisher; die Steuer wird je Satz
   herausgerechnet, Steuer = round(x × r / (100 + r)) mit x = steuerpflichtiger Bruttobetrag des Satzes (UStAE 10.1 Abs. 3
   Satz 4); die Rechnung weist sie als enthalten aus; Hinweis `vat.not-agreed` beziffert (Fall C6).
4. Ausgangssteuer einmal je Abrechnung und Satz, kaufmännisch; bei Satzwechsel je Satz mit den Monaten des Satzes.
5. Vorauszahlungen netto und Steuer je Monat (5.4). Abgesetzt werden sie in der Rechnung nur, soweit sie **vereinnahmt** sind
   (§ 14 Abs. 5 Satz 2: „die vor der Ausführung der Leistung vereinnahmten Entgelte oder Teilentgelte“; siebte Fassung), mit der
   Steuer im Gezahlten (`vatInPaid`); eine offene Soll-Vorauszahlung wird nicht abgesetzt, sondern bleibt Forderung, Hinweis
   `vat.prepayment-unpaid` mit Betrag. Und nur, wenn über sie Rechnungen
   bestehen (`charge.prepayment.invoiced`, § 14 Abs. 5 Satz 2, 15.14); sonst weist die Rechnung Entgelt und Steuer des ganzen
   Zeitraums aus und zieht die Vorauszahlungen brutto als Zahlung ab (C1b). Die Zahlen von Saldo, Mietkonto und Steuer sind
   in beiden Fällen gleich.

**Warum so und nicht wörtlich netto verteilen**: Netto und Steuer getrennt zu verteilen hieße zwei Rundungen auch für die
Wohnungsmieter; deren Bruttoanteile wichen dann um bis zu einen Cent je Zeile von heute ab, die Golden-Tests bräuchen, und die
Summeninvariante hinge an zwei Verteilungen. Der gewählte Weg lässt jede bestehende Zahl, wie sie ist. Die Gegenprüfung hat
20.000 Zufallsbestände gegen wörtliche Netto-Verteilung gerechnet: Abweichung je Mieter höchstens 5 Cent, jede Zeile für sich
innerhalb des Restcent-Verfahrens. **Auf der Rechnung** stehen je Zeile Anteil brutto, darin Steuer, netto, und die Summe netto ist
genau die Summe der Zeilen; der Rechenweg nennt den Restcent wie beim Lohnanteil. Beides ist eine Verteilung „nach dem Schlüssel“;
gewählt ist die, die nichts Bestehendes verschiebt.

**Ohne Angabe zur enthaltenen Steuer** (M7, vierte Fassung): Grundsteuer (keine Leistung gegen Entgelt) und
Gebäudeversicherung (§ 4 Nr. 10 Buchst. a UStG) gelten als „keine Umsatzsteuer“. Kommunale Gebühren (Müll,
Straßenreinigung, Entwässerung) entscheidet **nicht die Kostenart, sondern der Aussteller** (Gegenprüfung 17 Nr. 6): Ein
privatrechtlicher Betrieb (Stadtwerke GmbH, Entsorgungsgesellschaft) rechnet mit Steuer; eine Gemeinde konnte § 2 Abs. 3 a.
F. nur bis Leistungen 2026 und nur ohne Widerruf weiter anwenden (§ 27 Abs. 22a UStG), ab 2027 gilt § 2b, und ein Bescheid
kann Rechnung sein ([BMF-E26] Rn. 26), bis 30.06.2030 auch als sonstige Rechnung (Rn. 27), also ohne `vatGroups`. Deshalb gibt
es für Gebühren **keine stille Voreinstellung**: Die Position fragt einmal je Jahr „Weist der Bescheid oder die Rechnung
Umsatzsteuer aus?“ (`vat.municipal-ask`, Antworten keine/Betrag), mit dem Vorschlag „keine“ für einen Bescheid einer Gemeinde
über Leistungen bis 2026. „Laut Gemeinschaftsabrechnung“ gilt als „keine“ ([BGH-29/24] Leitsatz 3), mit einer Frage am
Objekt „Rechnet Ihre Gemeinschaft mit Umsatzsteuer ab?“ für den seltenen Fall eines Verzichts nach § 9 auf § 4 Nr. 13. Jede
andere Position ohne Angabe ist **unbekannt** und ergibt den Fehler an der Abrechnung (6.3: sperrt den Abschluss des
Zeitraums). Der Weg „brutto umlegen und Steuer daraufrechnen“ ist nie ein Rückfall.

### 6.2 Invarianten (Zufallsbestände mit festem Startwert)

- I1 Summeninvariante wie heute: Σ Mieteranteile + Vermieteranteil = Gesamtkosten (unverändert, weil brutto verteilt).
- I2 **Geldfluss beim Vermieter**: je Mieter mit Umsatzsteuer `charge.costsCents − Σ shareCents − (outputVatCents −
  zugeordnete Vorsteuer) = 0`; über das Objekt: vom Mieter brutto − Kosten brutto − Zahllast laut Umlage = 0.
- I3 Σ Steuer in den Anteilen einer Position = `inputVatCents`; je Zeile 0 ≤ Steuer ≤ Anteil.
- I4 `balanceCents = prepaymentCents − charge.costsCents`; netto + Steuer der Teile = Saldo.
- I5 **Was „gleich“ heißt** (S4): Ohne Umsatzsteuer und ohne gewählte Art sind in Abrechnung, Mietkonto, Steuer, Exporten,
  Übersichten und eingefrorenem Stand **alle Felder, die es auf `main` gibt, wert- und centgleich**; neu dazu kommen nur additive
  Felder (`charge`, `invoice`, `kind`), wie die Kompatibilitätszusage es erlaubt. Wächter: Die Golden-Tests vergleichen weiter die
  bisherigen Felder (ihre Prüfsummen werden nicht neu erzeugt); ein neuer Test `vat-neutral.test.ts` rechnet jeden Golden-Bestand
  und den Praxislauf mit dem Zweig und mit `main` und vergleicht die Ergebnisse nach Entfernen der neuen Pfade auf Gleichheit;
  derselbe Test prüft `charge` gegen die alten Felder (`costsCents = totalShareCents`, `balance.grossCents = balanceCents`, alle
  Steuerfelder 0). Export-JSON (export-zusage.test.ts) erlaubt neue Felder schon; die Nachdruck-Fixture eines alten Stands bleibt
  ohne `charge` und muss unverändert drucken (Leser über `chargeOf(statement)`, das aus den alten Feldern bildet).
- I6 Mietkonto: Σ `vatInPaid` eines voll bezahlten Monats = Steuer des Monats-Solls; über drei Jahre mit Teilzahlungen.
- I7 Steuer: Zeile 27 + Nettozeilen = `received.totalCents`.
- I8 Wechsel des Abrechnungsrhythmus hin und zurück (periodChange.ts): `inputVatCents` der Teile ergibt die Steuer der Rechnung.
- I9 Vorsteuer: abziehbar + nicht abziehbar = Σ `inputVatCents` der Positionen des Jahres.

### 6.3 Was den Abschluss sperrt und was nur die Rechnung (S1, S2)

Der Abschluss gilt je Objekt und Zeitraum (`POST /api/settlement/:period/close`, ebenso `POST
/api/heating-settlement/:plant/:period/close`); an ihm hängen für alle Mieter Versanddatum, Vorschläge im Kontoauszug (#308) und
Übernahme in die Staffel. Ein „Fehler nur je Mieter“ für den Abschluss gibt es deshalb nicht. Entschieden:

1. **Sperrt den Abschluss des Zeitraums** (für alle Mieter, ohne „trotzdem abschließen“, `despiteErrors` gilt nicht): nur, was die
   **Zahlen** eines Mieters mit Umsatzsteuer falsch einfröre: `vat.input-unknown` (eine auf ihn verteilte Position ohne Angabe zur
   enthaltenen Steuer, auch eine Brennstofflieferung oder Schicht des Vorrats) und ein Rückfall aus 5.3, der Steuer verschiebt
   (`vat.status-missing` bei steuerpflichtiger Antwort). Behoben wird es mit einer Angabe; die 409 nennt Position und Mieter.
   Begründung: Ein eingefrorener Stand mit falscher Netto-Bemessung wäre ein Archivstück mit falscher Steuer (M1), und eine
   Kürzung heilt das nicht.
2. **Sperrt nur Rechnung und E-Rechnung dieses Mieters**, nie den Abschluss: fehlende Steuernummer, fehlende Anschrift des Mieters,
   fehlende Angaben, die das Format verlangt (`vat.invoice-data-missing`), keine oder die Antwort „Weiß ich nicht“ auf die
   Frage nach einer Rechnung über die Vorauszahlungen (`vat.prepayment-invoice-unknown`, 15.14), eine Berichtigung nach
   Rücknahme der Option ohne Datum der Zustimmung (`vat.option-withdrawn`, 15.16). Der Abschluss läuft; das Statement dieses Mieters zeigt
   „Rechnung noch nicht ausgestellt: {fehlende Angabe}“ und druckt bis dahin „Entwurf, keine Rechnung“. Die Wohnungsmieter sind
   unberührt.
3. **Die Rechnung entsteht beim Abschluss oder danach**, nie davor (S1): Mit dem Abschluss vergibt Mietfuchs die Nummer (5.6) und
   erzeugt Druck und, wo geschuldet, E-Rechnung; fehlen Angaben nach Nr. 2, geschieht das, sobald sie da sind (Knopf „Rechnung
   ausstellen“), mit dem Datum dieses Tages als Ausstellungsdatum. Die E-Rechnung ist nie Voraussetzung des Abschlusses.
4. Offene Abrechnung: Der Mieter mit Umsatzsteuer druckt „Entwurf, keine Rechnung“, die anderen wie heute. Der Hinweis einer
   Sperre nach Nr. 1 erscheint in der Zone „Zu prüfen“ und im Cockpit wie jeder `error`.

### 6.4 Einhängepunkte (Datei und Funktion auf `main` f7831107)

Die dritte Fassung nannte Zeilen auf 172d69da; seither ist calc.ts umgebaut (etwa `distributeCents` von Zeile 7433 nach
3489). Diese Fassung nennt Funktionen, die beim Bau mit `grep` gefunden werden.

- Register: shared/law/ustg.ts (`ustgStandardRate`, heute `checkOnly` für die KI-Plausibilität; der ermäßigte Satz kommt dazu).
- Auflösung: shared/vat.ts (neu): `vatTreatmentAt`, `vatInPaid`, `chargeOf`; Schnappschuss server/src/snapshot.ts.
- Soll: shared/monthRate.ts `monthSoll`; Vorauszahlung server/src/calc.ts `computePrepaymentCents`; Tilgung
  server/src/rentAllocation.ts `allocateRentPayments` (unverändert); Mietkonto calc.ts `rentLedger`, server/src/ledgerStatements.ts;
  Monate als bezahlt server/src/markPaid.ts `planMarkPaid`.
- Abrechnung: calc.ts `computeSettlement`, `distributeCents`, `distributeLaborCents` (wird `distributeWithinShares`),
  Überschreibung der Vorauszahlung (`prepaymentOverridden`); Steuer calc.ts `taxReport`, `receivedIncome`, `splitForTax`,
  `taxUsage`, server/src/taxOverview.ts, server/src/taxReceipts.ts.
- Offene Posten und Erinnerung: server/src/settlementClaims.ts (`balancesIn`, `closedBalancesOf`, `settlementLedgerOf`),
  client/src/settlementReminder.ts; zwei Stände: server/src/settlementDiff.ts (`deviation`), client/src/closedStand.ts.
- Kontoauszug: server/src/bank/match.ts (`lookupTenancy`, `suggest`, `suggestWithSettlement`), bank/importSuggest.ts,
  bank/linkPlan.ts, bank/settlementMatch.ts.
- Belege: server/src/bookingPlan.ts, db/booking.ts; Aufteilen und Rhythmus db/periodChange.ts, server/src/serviceSplit.ts;
  KI server/src/invoiceAmounts.ts (`vatRatePercent`, `vatExplainsGap`) und Schema in server/src/ai/; E-Rechnung lesen
  server/src/eInvoice/ (`readEInvoice`, `readModel`, `toRawExtraction`, `vatGroups` im Modell), lesbare PDF
  client/src/eInvoicePdf.ts mit client/src/eInvoiceView.ts.
- Heizung: server/src/fuel.ts, fuelStock.ts, db/fuel.ts, db/fuelStock.ts, db/separateSettlement.ts, db/heatingSettlements.ts.
- Exporte: server/src/settlementExport.ts, server/src/tenantOverview.ts (`OVERVIEW_CSV_HEADER`), taxReceipts.ts;
  eingefrorener Stand server/src/frozenStand.ts (`FROZEN_FORMATS`); Kennzahlen shared/settlementTotals.ts.
- Anschreiben: shared/letter.ts, client/src/letterView.ts; Fristen server/src/upcomingDeadlines.ts, shared/deadlines.ts;
  Mieterhöhung server/src/rentIncrease.ts; Kaution shared/deposit.ts, client/src/depositLetter.ts.

### 6.5 Heizung, Brennstoff, Vorrat

- **Brennstofflieferung** (Heizöl, Pellets, Gas) hat einen eigenen Betrag; `inputVatCents` kommt an die Lieferung bzw. ihre
  Rechnung. **Vorratsschichten frieren Kosten ein**: jede Schicht bekommt `vatCents` (Steuer im eingefrorenen Wert), Übertrag aus
  dem Vorrat trägt die Steuer seiner Schichten; `FrozenExtract` nimmt sie auf (5.7). Ohne Angabe gilt die Lieferung als
  unbekannt (6.3), aber nur, wenn ein Mieter mit Umsatzsteuer aus dieser Anlage Kosten trägt.
- **Contracting und Wärmelieferung**: Die Rechnung des Wärmelieferanten trägt Steuer wie jede Position (`inputVatCents`); beim
  Mieter mit Option wird sie netto umgelegt. Liefert der Vermieter selbst Wärme als eigene Lieferung, ist das außerhalb (Abschnitt 1).
- **Messdienst** (`amounts`): Weist die Abrechnung des Messdienstes je Nutzer netto und Steuer aus, trägt der Vermieter für den
  Mieter mit Umsatzsteuer dessen Betrag netto und die Steuer ein (neu: `tenancyAmountsVat` je Mietverhältnis); sonst gilt
  `inputVatCents` der Position, verteilt im Verhältnis der Beträge. Kein fester Satz für alle Positionen (was andere Programme
  so lösen, führt laut deren Hilfe zu Abweichungen; Abschnitt 10).
- **Betriebsstrom-Abzug**: Ausschnitt der Stromrechnung; seine Steuer im Verhältnis des Abzugs zur Rechnung.
- **CO₂-Aufteilung, § 5a, Erstattung an Selbstversorger**: abgeleitete Zeilen tragen Steuer im Verhältnis ihrer Quellen; die
  Stufen für Nichtwohngebäude (§ 8 CO2KostAufG) gehören zum Gewerbe-Teil (Schritt 1, Belegpflicht dort).
- **Getrennte Heizkostenabrechnung** (Weg d): Für einen Mieter mit Umsatzsteuer ist sie eine eigene Rechnung mit eigener
  Nummer und eigener E-Rechnung; die Heizvorauszahlung trägt ihre Steuer.

### 6.6 Neue Hinweise

| Code | Stufe | Wann |
| --- | --- | --- |
| `vat.input-unknown` | error, sperrt den Abschluss (6.3 Nr. 1) | Position ohne Angabe auf Mieter mit Umsatzsteuer |
| `vat.invoice-data-missing` | hint am Statement, sperrt nur die Rechnung (6.3 Nr. 2) | Steuernummer/USt-IdNr., Anschrift oder Formatangabe fehlt |
| `vat.invoice-due` | hint (Cockpit, Demnächst fällig), ab einem Monat vor Ablauf warning | Rechnung binnen sechs Monaten nach Ende des Leistungszeitraums noch nicht ausgestellt (§ 14 Abs. 2 Satz 2); der Text nennt, dass eine verspätete Rechnung eine Ordnungswidrigkeit ist (§ 26a Abs. 2 Nr. 1), beim Gewerbe die einzige gesetzliche Frist der Abrechnung (§ 578 BGB) |
| `vat.not-agreed` | hint | `onTop` `no`/`unknown` oder Umstieg nicht bestätigt, beziffert mit der herausgerechneten Steuer (6.1 Nr. 3a, C6) |
| `vat.prepayment-unpaid` | hint am Statement | Rechnung über die Vorauszahlungen besteht, ein Teil des Solls ist nicht vereinnahmt und wird nicht abgesetzt (6.1 Nr. 5, § 14 Abs. 5 Satz 2), beziffert |
| `vat.option-unconfirmed` | hint | keine Bestätigung des Jahres; entfällt bei Altbau § 27 Abs. 2 |
| `vat.option-refused`, `vat.option-on-home`, `vat.option-small-business`, `vat.status-missing` | warning | Rückfälle 5.3, beziffert; `vat.option-refused` bietet bei ausgestellten Rechnungen die Berichtigung nach § 14c Abs. 1 Satz 2 an (15.16) |
| `vat.option-withdrawn` | warning (Cockpit und Statement), sperrt nur die Berichtigung, nicht das Wiederöffnen (siebte Fassung) | Option zurückgenommen, Rechnungen mit Steuer für die Zeit danach ausgestellt, Datum der Zustimmung des Finanzamts fehlt (§ 14c Abs. 1 Satz 3; 15.16), beziffert |
| `vat.prepayment-invoice-unknown` | hint am Statement, sperrt nur die Rechnung (6.3 Nr. 2) | Frage 10 (15.14) unbeantwortet oder „Weiß ich nicht“ |
| `vat.special-prepayment` | hint (Demnächst fällig) | monatliche Abgabe mit Fristverlängerung: Sondervorauszahlung bis 10.02. (§§ 47, 48 Abs. 2 UStDV) |
| `vat.parking-with-home` | hint | Stellplatz „Nein“, aber dieselbe Person mit Wohnung im Objekt |
| `vat.treatment-changed` | hint | Behandlung oder Satz wechselt im Zeitraum (Monate, Rz. 24) |
| `vat.usage-left-option` | hint | Option endet, Art wechselt; § 15a |
| `vat.reverse-charge` | hint | Position mit Steuerschuld des Empfängers (§ 13b) |
| `vat.small-business-limit` | hint | Übersicht, Grenzen § 19 |
| `vat.invoice-renew` | hint (Cockpit) | Miete oder Vorauszahlung eines Mieters mit Umsatzsteuer ändert sich: neue Dauerrechnung; an ein Unternehmen auf Papier nur unter § 27 Abs. 38 Nr. 2 für Umsätze 2027, ab 2028 als E-Rechnung (15.9) |
| `vat.input-key-differs` | hint (Übersicht) | Vorsteuer nach Fläche ≠ nach Umlage (C4) |
| `vat.not-yet` | warning, beziffert | Stelle, die eine spätere Stufe trennt, mit Mieter mit Umsatzsteuer (0.3), etwa Steuerseite in Stufe 1 |
| `vat.municipal-ask` | hint an der Position | Gebühr (Müll, Abwasser, Straßenreinigung) ohne Angabe zur enthaltenen Steuer, in jedem Jahr; Vorschlag „keine“ nur beim Bescheid einer Gemeinde über Leistungen bis 2026 (6.1, § 27 Abs. 22a, § 2b UStG) |
| `vat.staffel-convert` | hint am Mietverhältnis | „zuzüglich Umsatzsteuer“ gesetzt, Staffelbeträge ab dem Monat noch nicht bestätigt (15.11) |
| `vat.parking-business` | hint | Stellplatz an ein Unternehmen oder eine juristische Person: Rechnung Pflicht, als E-Rechnung nur mit Umsatzsteuer an ein Unternehmen im Inland, sonst sonstige Rechnung bzw. nach § 34a UStDV (15.13) |

## 7. Vollständigkeit

Jede Stelle mit Geld, aus client/src/nav.ts, den Routen in server/src/index.ts und shared/types.ts. Spalte „Ohne USt“: was ein
Vermieter ohne Umsatzsteuer dort nach dem Release sieht. Schritt = Arbeitsschritt aus Abschnitt 9 („6“ heißt 6a bis 6d). „Gleich“ heißt wie in I5: alle bisherigen Felder
wert- und centgleich, neue Felder nur additiv.

| # | Stelle | Mit Umsatzsteuer | Ohne USt | Schritt | Prüfung |
| --- | --- | --- | --- | --- | --- |
| 1 | Stammdaten: Einheit | Art (Staffel), Absicht im Leerstand | Frage „Art“, vorbelegt Wohnung | 0, 1 | Golden (bisherige Felder gleich), Browser |
| 2 | Stammdaten: Mietverhältnis, Staffeln Kaltmiete/Vorauszahlung/Pauschale/Heizstaffel | Fragen 4, Bestätigungen je Jahr, Staffeln in Vertragsart (netto oder brutto), Frage 10 (Rechnung über die Vorauszahlungen, 15.14), Frage 11 mit Datum der Zustimmung beim Ende der Umsatzsteuer (15.16) | nichts; Stellplatz: eine Frage | 4 | api-stammdaten, Formular-Tests (Select zeigt Gespeichertes) |
| 3 | Einstellungen / Objekt bearbeiten | Status, Steuernummer, Zeitraum, Ist, eigener Unternehmer | erscheint erst nach steuerpflichtiger Antwort | 4 | Rückfrage beim Wechsel |
| 4 | Mietkonto (Soll, Tilgung § 366, Übertrag, Rückstand) | Soll brutto, Spalte „davon USt“, Tilgung unverändert, `vatInPaid` | unverändert | 5 | I6, invariant-mietkonto |
| 5 | Monate als bezahlt erfassen | plant brutto (Soll − gezahlt) | unverändert | 5 | Plan-Test mit Steuer |
| 6 | Mahnung/Rückstand, Fälligkeit, Zehn-Tage-Regel | Rückstand brutto; keine Steuer auf Zinsen (UStAE 1.3 Abs. 6) | unverändert | 5 | dueOracle |
| 7 | Kontoauszug: Vorschlag, IBAN bei mehreren Mietverhältnissen, Sammelüberweisung, Monat laut Zweck | Beträge Netto-Soll, Steuer, Brutto-Soll je Mietverhältnis in `lookupTenancy` und Aufteilung | unverändert | 5 | api-kontoauszug (#769 nachgestellt), invariant-kontoauszug-monat |
| 8 | Kontoauszug: Nachzahlung/Guthaben am Betrag (#308) | brutto aus `charge.balance` | unverändert | 6 | settlementMatch-Test |
| 9 | Zahlungen erfassen (Seite Mietkonto, Belege) | keine neue Angabe; „davon USt“ angezeigt | unverändert | 5 | |
| 10 | Zahlungs-QR-Code | Betrag brutto, Zweck mit Rechnungsnummer | unverändert | 6 | epcQr-Test |
| 11 | Kaution samt Verrechnung | keine Steuer auf Kaution; Verrechnung mit Miete/Spitze trägt deren Steuer (Auslegung) | unverändert | 5 | Kautions-Integration |
| 12 | Mieterhöhung (#191, seit #803 mit Zustand „Angaben fehlen“) | §§ 558 ff. gelten nur für Wohnraum (§ 578 BGB verweist nicht darauf): bei Gewerbe, Stellplatz und Lager (gewählte Art) ein eigener Zustand „gilt nicht für diese Einheit“ (nicht „Angaben fehlen“), statt der Rechnung der Satz „Für diese Einheit gilt das Mietrecht für Wohnraum nicht; eine Erhöhung richtet sich nach Ihrem Vertrag. Tragen Sie die neue Miete als Stufe der Kaltmiete ein.“ | unverändert | 1 | rentIncrease-Tests mit jeder Art |
| 13 | Vorauszahlung: Vorschlag § 560, Anpassung, Übernahme in die Staffel | netto in Staffelart; bei Gewerbe ohne § 560-Wortlaut; `adjustment.basis` | unverändert | 1, 6 | prepayment-steps-Tests |
| 14 | Kostenposition (Formular, Schnellerfassung) | enthaltene USt, Rechnungsdatum | nichts (Feld nur im Objekt mit USt) | 4 | costForm-Tests |
| 15 | Belegbuchung, Posteingang, KI-Auswertung | Steuer und Satz vorgeschlagen, nie vorausgewählt; KI-Prüflauf | unverändert | 4 | bookingPlan-Tests, ai-eval |
| 16 | E-Rechnung lesen | `vatGroups` je Satz übernommen, auch je Teil | unverändert | 4 | eInvoice-Tests |
| 17 | Aufteilen einer Rechnung, Rhythmuswechsel | Steuer mitgeteilt (Restcent) | unverändert | 4 | I8 |
| 18 | Doppelte Positionen, Vorjahr übernehmen | Steuer nicht übernommen | unverändert | 4 | carryOver-Test |
| 19 | Heizkosten: Lieferungen, Vorrat, Überträge | Steuer je Lieferung und Schicht | unverändert | 6 | fuel-stock-invariant, heating-golden |
| 20 | Betriebsstrom-Abzug | anteilige Steuer | unverändert | 6 | operating-power-Tests |
| 21 | CO₂-Aufteilung und -Erstattung, § 5a | abgeleitete Zeilen netto | unverändert | 6 | co2-Tests |
| 22 | Messdienstbeträge | je Mieter netto+Steuer oder anteilig | unverändert | 6 | calc-verteilbasis |
| 23 | Getrennte Heizkostenabrechnung | eigene Rechnung, Nummer, E-Rechnung | unverändert | 6, 7 | api-heizung |
| 24 | Betriebskostenabrechnung (Berechnung) | 6.1 bis 6.3 | bisherige Felder gleich | 6a | I1 bis I5, Golden A bis G |
| 25 | Kontrollansicht | Abschnitt „Umsatzsteuer“ je Mieter und Position | unverändert | 6 | ControlView-Tests |
| 26 | Kacheln, shared/settlementTotals.ts | „auf Mieter umgelegt“ bleibt Kosten brutto; zusätzlich „Umsatzsteuer berechnet“ nur mit USt | unverändert | 6 | settlementTotals-Test |
| 27 | Anschreiben und Druck | Rechnungskopf, Fußnote, Ergebnis netto/Steuer/brutto, Gewerbe ohne Wohnraumnormen | unverändert (Wohnung) | 1, 6 | Nachdruck-Fixture, Safari-Druck |
| 28 | Rechenweg | „darin Umsatzsteuer“ mit Restcent | unverändert | 6 | CalcSteps |
| 29 | Abschließen, Wiederöffnen, Verlauf früherer Abschlüsse, getrennte Heizkostenabrechnung abschließen | Regel 6.3 an beiden Routen; Berichtigung nach Wiederöffnen (5.6) | unverändert | 6a | closeQuestion-Tests, api-heizung |
| 30 | Rechnung (Abrechnung) und E-Rechnung erzeugen | Abschnitt 8; beim oder nach dem Abschluss; Vorauszahlungen mit oder ohne Absetzung der Steuer (6.1 Nr. 5); Berichtigung nach Rücknahme erst mit Zustimmung (5.6) | nichts | 7 | Gegenprobe mit eigenem Leser, Validator (12) |
| 31 | Dauerrechnung | Druck und E-Rechnung, Hinweis bei Änderung | nichts | 7 | |
| 32 | Kostenvergleich (Seite Übersicht) | Kosten brutto wie heute; Vorjahresvergleich unverändert | unverändert | 6 | settlementOverview-Test |
| 33 | Ergebnis je Mieter (#773, veröffentlicht) mit CSV | `Kosten (EUR)` = `charge.costsCents`, neue Spalten am Ende (5.8 Nr. 4) | neue Spalten leer, alte gleich | 6 | export-zusage, Kopfzeile alt als Präfix der neuen |
| 34 | Cockpit (Ampeln, nächster Schritt, Demnächst fällig) | Bestätigung des Jahres, Dauerrechnung erneuern, Sperre des Abschlusses, Rechnung binnen sechs Monaten (§ 14 Abs. 2), Vorschlag zur Art einer vermuteten Garage | unverändert außer dem ruhigen Vorschlag zur Art | 6, 8 | cockpit-Tests, upcomingDeadlines |
| 35 | Fristen (Abrechnungsfrist § 556 Abs. 3), Wortlaut § 560, Kautionsgrenze § 551 (`depositLimit`) | gelten nur für Wohnraum: bei Gewerbe, Stellplatz, Lager keine Ausschlussfrist, sondern „Abrechnung in angemessener Frist, in der Regel bis zwölf Monate nach Ende des Zeitraums, sofern Ihr Vertrag nichts anderes sagt; danach kann der Mieter die Vorauszahlungen einbehalten, Nachforderungen bleiben möglich“ (BGH XII ZR 22/07 Rn. 38, 39, Original), im Cockpit als Hinweis, nicht als Sperre; Anschreiben ohne § 560 („nach Ihrem Vertrag“); keine Kautionsgrenze | unverändert | 1 | deadlines-, deposit-, letter-Tests |
| 36 | Steuerübersicht Anlage V | Zeilen 26 (Art), 27, 28, 79, 83, 84 | Zeile 26 für Garagen (neu, an der Art) | 1, 8 | tax-golden, tax-received-golden |
| 37 | Zahlen für Ihre Umsatzsteuer | neu | nichts | 8 | Golden C, F |
| 38 | Gesamtsicht aller Objekte | Summen mit USt-Zeilen | unverändert | 8 | invariant-steuer-gesamt |
| 39 | Belege-ZIP: Übersicht.csv, Einnahmen.csv, Umsatzsteuer.csv | Spalten nur mit Angabe | unverändert | 8 | export-zusage |
| 40 | Abrechnung als JSON und CSV | `charge`, `inputVatCents`, neue Zeilenwerte | unverändert | 6 | export-zusage, Fixture v1 |
| 41 | Verlauf und Rücksprung (#318) | neue Tabellen im Journal | unverändert | 4 | journal-Tests |
| 42 | Backup, Wiederherstellen, Vorversionen, Umstieg | neue Tabellen, ältere Backups ohne sie | unverändert | 0, 4 | db-golden, Praxislauf |
| 43 | Eingefrorener Abschluss, `FrozenExtract` | 5.7 | unverändert | 6 | frozen-pfade, frozen-leser, frozen-format |
| 44 | Validator, eingefrorener Eingang | neue Felder bekannt | unverändert | 4 | Validator-Tests |
| 45 | Rechtsregister | neue Parameter mit Fundstelle | unverändert | 3 | law-history, law-literals, law-release |
| 46 | Lexikon | neue Begriffe, `garageVat` ersetzt | neue Einträge sichtbar | 9 | anrede-, geviertstrich-Wächter |
| 47 | Anleitungen (Garage, gemischt genutztes Haus) | neu bzw. ersetzt | sichtbar, ohne Frage | 9 | |
| 48 | Hilfe, docs/funktionsweise.md, daten-backup.md, README-Funktionsliste | Abschnitte | sichtbar | 9 | |
| 49 | Hinweise und Kontoauszug-Rückfragen beim Einlesen | Sammelüberweisung Miete + Steuer | unverändert | 5 | importSuggest-Test |
| 50 | Nutzungswechsel, Zimmer einer Wohnung, Eigennutzung, Leerstand | Art je Zimmer erbt die Wohnung; Leerstand brutto, Vorsteuer nach Absicht | unverändert | 1, 8 | invariant-0-13-zusammenspiel |
| 51 | Verbilligte Vermietung (§ 21 Abs. 2 EStG) | nur Wohnungen; Gewerbe ausgenommen (Art) | unverändert | 1 | invariant-steuer-verbilligt |
| 52 | § 35a-Bescheinigung | nicht für Gewerbe | unverändert | 1 | |
| 53 | Update-Hinweis, Anmeldung, Programmfenster | ohne Geld | unverändert | | |
| 54 | Von Hand überschriebene Vorauszahlung (`prepaymentOverridden`, calc.ts:4532, eine Bruttozahl) | gilt als gezahlt brutto; Steuer darin im Verhältnis von Steuer zu Brutto des Solls der Monate (Auslegung), im Rechenweg genannt | unverändert | 6a | Golden mit Überschreibung |
| 55 | CO₂-Erstattung an Selbstversorger (`/api/co2-refunds`) | mindert das Entgelt samt Steuer (§ 17), Steuer aus dem Erstattungsbetrag herausgerechnet (Auslegung, offen); der Mieter mit Option gibt seine CO₂-Kosten netto an (Hinweis am Feld) | unverändert | 6d | co2Refund-Tests |
| 56 | Vergleich eingefroren gegen heute (`deviation`, server/src/settlementDiff.ts) und zwei Stände nebeneinander (#786, client/src/closedStand.ts) | vergleicht zusätzlich `charge.balance.netCents`/`vatCents` und die Rechnungsnummer; weicht die heutige Rechnung bei einem Mieter mit ausgestellter Rechnung ab, sagt die Seite „Eine Änderung braucht eine Berichtigung der Rechnung Nr. …“ (5.6) | unverändert | 6c | settlementDiff-, closedStand-Tests |
| 57 | Aufstellung zur Kaution (shared/depositLetter.ts, `/api/deposit-entries/statements`) | Salden brutto aus `charge`; Verrechnung mit „davon Umsatzsteuer“; keine Steuer auf die Kaution | unverändert | 5 | depositLetter-Tests |
| 58 | Mieterwechsel (`POST /api/tenancies/:id/change`) | Behandlung, Bestätigung und Dauerrechnung werden für den Nachmieter **nicht** übernommen, sondern gefragt; Absicht an der Einheit bleibt | unverändert | 4 | api-tenancy-change |
| 59 | Abrechnungszeitraum über den Jahreswechsel (#208, etwa 07/2026 bis 06/2027) und Wechsel von Zeitraum oder Heizperiode | § 27 Abs. 38 entscheidet je Umsatz; enthält eine Rechnung Monate, für die eine E-Rechnung geschuldet ist, wird die ganze Rechnung E-Rechnung; Nummer mit dem Schlüssel des Zeitraums; Anlage V wie heute je Kalenderjahr; Neuteilen samt Steuer (I8) | unverändert | 4, 7 | period-golden, I8 |
| 60 | KI-Routen `service-statement` (Messdienst) und `fuel-invoice` (Lieferung) | Steuer je Nutzer bzw. je Lieferung vorgeschlagen, nie vorausgewählt; KI-Prüflauf | unverändert | 4, 6d | ai-eval |
| 61 | Eintrag zu Rechtswerten (`/api/law-overrides`) | Steuersatz **nicht** überschreibbar: Er steht im Gesetz (BGBl.); überschreibbar sind nur später veröffentlichte Werte (server/src/CLAUDE.md, Rechtsregister) | unverändert | 3 | law-Tests |
| 62 | Anschreiben-Bausteine (`LetterField`, `LetterBlock` in shared/types.ts und shared/letter.ts, Liste samt CHECK in server/src/db/schema.ts) | neue Platzhalter `{Rechnungsnummer}`, `{SteuernummerVermieter}`, `{ErgebnisNetto}`, `{ErgebnisUmsatzsteuer}`; Steuernummer im Kopf; CHECK-Liste per Migration erweitert | Platzhalter in der Liste sichtbar, nur mit USt gefüllt | 6b | letter-Tests, Schema-Wächter |
| 63 | Offene Posten aus der Abrechnung (#784, server/src/settlementClaims.ts) | offener Rest brutto aus `charge.balance.grossCents`; Anzeige „davon Umsatzsteuer“; eine Teilzahlung trägt anteilig Steuer (`vatInPaid` auf den Saldo) | unverändert | Stufe 1 | settlementClaims-Tests |
| 64 | Zahlungserinnerung (#784, client/src/settlementReminder.ts) | Betrag brutto, „darin Umsatzsteuer {Betrag} € aus Rechnung Nr. …“; keine Steuer auf Zinsen oder Gebühren (UStAE 1.3) | unverändert | Stufe 1 | settlementReminder-Tests |
| 65 | Abschließen mit Blick auf Warnungen, vorläufiger Stand (#786, #787, client/src/despiteErrors.ts) | „trotz Warnungen abschließen“ hebt die Sperre aus 6.3 Nr. 1 **nicht** auf; ein vorläufiger Stand eines Mieters mit Umsatzsteuer druckt „Entwurf, keine Rechnung“ | unverändert | Stufe 1 | despiteErrors-, closeQuestion-Tests |
| 66 | Kontoauszug: Zahlungen an und vom Finanzamt (15.5) | neue Zuordnung „Umsatzsteuer an das Finanzamt“/„Erstattung“, Vorschlag gelb | unverändert (kein Vorschlag ohne Steuernummer und Status) | Stufe 2 | api-kontoauszug |
| 67 | Dokumentenablage: ausgestellte Rechnungen, E-Rechnung, Mietvertrag (16.1); Belege erhaltener Rechnungen mit abgezogener Vorsteuer | Ablage mit Sperre gegen Löschen bis zum Ende der Aufbewahrung; Belege mit derselben Sperre | Ablage aus 0.22 unverändert, Belege ohne Sperre | Stufe 1 (ausgestellte), 2 (erhaltene), 3 (Mietvertrag als Anhang) | Backup-, Vorversion-, Rücksprung-Tests |
| 68 | Sammelerfassung „Umsatzsteuer der Positionen nachtragen“ (15.11) | Tabelle der Positionen eines Zeitraums mit 19 %/7 %/keine/Betrag | nicht sichtbar | Stufe 1 | costForm-, api-Tests |
| 69 | Umstieg der Staffeln bei „zuzüglich Umsatzsteuer“ (15.11) | Vorschau netto, Rundungsprüfung, abgeschlossene Zeiträume unberührt | nicht sichtbar | Stufe 1 | prepayment-steps-Tests |
| 70 | Steuerseite zwischen Stufe 1 und 2 (0.3) | Banner `vat.not-yet` mit vereinnahmter Steuer | unverändert | Stufe 1 | taxView-Test |
| 71 | iCal-Export (0.22, 16.3) | Fristen der Umsatzsteuer aus `upcomingDeadlines` | Fristen wie 0.22 | Stufe 2 und 3 | upcoming-, iCal-Tests |
| 72 | Schlüssel „nach Anzahl der Geräte“ (0.22, 16.2) | brutto verteilen, Steuer innerhalb wie jeder Schlüssel; Vorwegabzug davor | wie 0.22 | Stufe 2 | Golden mit Geräteschlüssel |

72 Stellen (vierte Fassung: 63 bis 72 neu und mit der Stufe statt des Schritts; sonst verweist die Spalte „Schritt“ auf Abschnitt 9, die Stufe steht in 0.2), davon **70 mit Änderung**; ohne Änderung bleiben der Kostenvergleich (32, er zeigt Kosten brutto wie heute) und 53;
für Vermieter ohne Umsatzsteuer sichtbar neu nur 1 (Art), 2 (Frage am Stellplatz), 36 (Zeile 26 für Garagen) und 46 bis 48
(Texte), und Zeile 26 auch nur, wenn er eine Einheit selbst auf „Stellplatz oder Garage“ stellt (der Bestand bleibt „Wohnung“, die Golden-Tests rechnen unverändert). Jede Stelle wird im Integrationslauf (Abschnitt 12) einmal mit und einmal ohne Umsatzsteuer aufgerufen.

## 8. E-Rechnung erzeugen (im selben Vorhaben)

- **Wann**: Abrechnung und getrennte Heizkostenabrechnung an einen Mieter mit Option (Unternehmer im Inland), deren
  **Gesamtbetrag** (BT-112, Summe brutto vor Abzug der Vorauszahlungen; § 33 Satz 1 UStDV) 250 € übersteigt, wenn § 27 Abs. 38 für einen
  ihrer Umsätze keine sonstige Rechnung mehr erlaubt (Abrechnung 2026 ab 01.01.2027 immer); Dauerrechnung bei neuem Vertrag oder
  geänderten Angaben für Umsätze ab 2028 (ab 2027 bei Vorjahresumsatz über 800.000 €; Mietfuchs bietet sie immer an und nennt die
  Pflicht nach Zeitraum); Berichtigung einer E-Rechnung als E-Rechnung (UStAE 14.11 Abs. 1 Satz 7). Nie für Stellplätze an
  Privatpersonen, Vereine und Behörden ohne Unternehmen, im Ausland ansässige Mieter (§ 14 Abs. 2 Satz 2 Nr. 1 Halbsatz 2, Nr. 2),
  Kleinunternehmer (§ 34a UStDV), steuerfreie Vermietung, Kleinbetragsrechnungen. Ein Guthaben macht eine Rechnung nicht zur
  Kleinbetragsrechnung (2.3).
- **Zeitpunkt** (S1): beim Abschluss oder danach (6.3 Nr. 3), nie als Voraussetzung.

**Format, entschieden nach Quelle (U3)**

- Zulässig ist jedes Format nach EN 16931; „Die Verwendung von Rechnungsformaten, die der Normenreihe EN 16931 … entsprechen, ist
  immer zulässig“ (UStAE 14.1 Abs. 11 Satz 3); welches, entscheiden die Parteien (Abs. 12 Satz 5). XRechnung ist eine nationale
  Ausprägung mit eigenen Geschäftsregeln; die Verwaltung nennt als Beispiel eines Geschäftsregelfehlers die fehlende „BT-10 Buyer
  reference“ in einer XRechnung (Abs. 11 Satz 9). Nach der Spezifikation (nur in einer Zusammenfassung der Fassung 2.2.0 und
  Hinweisen zu 3.0.1 gelesen, **nicht im Original der aktuellen Fassung**) verlangt XRechnung zudem Kontakt des Verkäufers mit
  Telefon und E-Mail (BR-DE-2, -5, -6, -7) und elektronische Adressen beider Seiten (BT-34, BT-49). Für einen Mieter, der kein
  öffentlicher Auftraggeber ist, braucht es das nicht.
- **Entscheidung**: Mietfuchs erzeugt eine **E-Rechnung im Kernformat der EN 16931 in der Syntax CII** (Spezifikationskennung
  `urn:cen.eu:en16931:2017`, Inhalt wie das ZUGFeRD-Profil EN 16931), **keine XRechnung**. Gründe: immer zulässig (14.1 Abs. 11
  Satz 3), keine Pflichtfelder, die ein privater Vermieter nicht hat (Käuferreferenz, elektronische Adressen), der eigene Leser
  (client/src/eInvoiceXml.ts) liest CII und dient als Gegenprobe. Verlangt ein Mieter ausdrücklich XRechnung, ist das eine spätere
  Erweiterung (dieselben Daten, zusätzliche Felder).
- **XML und lesbare PDF getrennt, kein hybrides PDF (vierte Fassung, entschieden).** Die dritte Fassung legte XML und PDF
  in ein ZIP, sagte aber zugleich, Mietfuchs erzeuge kein PDF selbst und das PDF komme aus dem Druck des Browsers; wie es
  dann in das ZIP käme, blieb offen. Am Code geprüft (0.4): Mietfuchs **erzeugt** PDF ohne Browser, mit pdf-lib im Client
  (client/src/eInvoicePdf.ts setzt eine gelesene E-Rechnung als A4-PDF mit der Fußzeile „Maßgeblich ist die XML-Datei“;
  client/src/tenantFolder.ts setzt die Belegmappe). Abgewogen:
  - **Hybrides PDF (ZUGFeRD, XML in PDF/A-3)**: Vorteil eine Datei, die auch ein Mensch öffnet. Dagegen: PDF/A-3 verlangt
    eingebettete Schriften, ein Farbprofil und XMP-Metadaten mit Kennung; Mietfuchs hat nur pdf-lib mit den
    Standardschriften (WinAnsi, nicht einbettbar; kein fontkit im Bestand), und die Konformität ließe sich nur mit einem
    externen Prüfprogramm belegen, das in CI nicht läuft. Weicht das Bild von den Daten ab, gelten ohnehin die XML-Daten
    ([BMF-FAQ] Frage 12a); umsatzsteuerlich trägt nur der strukturierte Teil (UStAE 14c.1 Abs. 4a). Ein hybrides PDF
    brächte also Aufwand und ein Formatrisiko ohne steuerlichen Gewinn.
  - **Browserdruck ins ZIP**: geht nicht ohne Zutun des Nutzers (der Browser speichert, Mietfuchs bekommt die Datei nicht).
  - **Gewählt**: (1) die **E-Rechnung als XML** (EN 16931, CII; sie ist die Rechnung), (2) eine **lesbare PDF**, die
    Mietfuchs mit pdf-lib aus **demselben Modell** setzt, aus dem das XML entsteht: Das XML wird geschrieben, mit dem
    eigenen Leser (`readModel`) zurückgelesen, und genau dieses gelesene Modell zeichnet der vorhandene Weg
    `eInvoiceView`/`eInvoicePdf` als PDF. So kann die PDF inhaltlich nicht vom XML abweichen (identisches Mehrstück, UStAE
    14c.1 Abs. 4, 4a), und die Gegenprobe ist zugleich der Druckweg. Fußzeile: „Lesbare Darstellung der E-Rechnung Nr. …;
    maßgeblich ist die XML-Datei.“ Beides liegt in `Rechnung-{Nummer}.zip`. Die Abrechnung im gewohnten Druck (Browser)
    bleibt das Schreiben an den Mieter mit Rechenweg; sie trägt Nummer und den Satz „Die maßgebliche Fassung ist die
    E-Rechnung Nr. …“ (Abschnitt 4).
  - **Wieder prüfen**, wenn ein Nutzer ein hybrides PDF verlangt oder Mietfuchs Schriften einbetten kann (Stufe 3).
- **Versand und Ablage**: Der Vermieter schickt das ZIP selbst, E-Mail genügt (2.4); Mietfuchs versendet nichts. Das
  Versanddatum am Statement (`sentAt`, #699) ist zugleich das Datum der Übermittlung. XML, PDF und Fingerabdruck liegen in
  der **gemeinsamen Dokumentenablage** (16.1) als ausgestellte Rechnung am Mietverhältnis, gesperrt gegen Löschen bis zum
  Ende der Aufbewahrung (acht Jahre ab Ende des Ausstellungsjahres, § 14b Abs. 1 UStG), im Backup, vom Rücksprung im
  Verlauf ausgenommen (5.6).

**Pflichtfelder** (EN 16931, Zuordnung zu § 14 Abs. 4): BT-1 Nummer (5.6), BT-2 Datum, BT-3 Art 380 bzw. 384 (Berichtigung mit
BT-25/BT-26), BT-5 EUR, BT-24 `urn:cen.eu:en16931:2017`, BT-27/BG-5 Vermieter mit Anschrift, BT-31 USt-IdNr. oder BT-32
Steuernummer im strukturierten Teil (14.5 Abs. 9 Satz 6), BT-44/BG-8 Mieter mit Anschrift, BG-14 Leistungszeitraum, BG-25 eine
Position je Kostenposition mit Nettoanteil (oder bei Teiloption und Wechsel getrennt nach Kategorie), BG-23 je Kategorie: S mit dem
Satz (bei G3 zweimal), E mit Befreiungsgrund „§ 4 Nr. 12 UStG“ für den steuerfreien Teil, BG-22 Summen, **BT-113 Vorauszahlungen
brutto**, und **nur wenn über die Vorauszahlungen Rechnungen bestehen** (`charge.prepayment.invoiced`, § 14 Abs. 5 Satz 2)
**BT-22 mit netto und Steuer der abgesetzten Teilentgelte** ([BMF-E26] Rn. 3); ohne solche Rechnungen steht in BT-113 nur der
gezahlte Betrag und BT-22 nennt keine Steuer der Vorauszahlungen (C1b); BG-23 trägt in beiden Fällen die Steuer des ganzen
Zeitraums, der Unterschied liegt nur in der Absetzung; BT-115 Zahlbetrag; bei Guthaben ist er negativ: ob
die Geschäftsregeln (BR-CO-16) das zulassen, prüft Schritt 7 am Prüfwerkzeug, sonst Rechnungsart 381 (Gutschrift des Saldos); BG-16
IBAN; ab 2028 bei Ist-Versteuerung die Angabe nach § 14 Abs. 4 Nr. 6a in BT-22.

**Dauerrechnung** (Stufe 3; als Druck Stufe 2, 15.9): Art 380, Leistungszeitraum ab Beginn, Positionen Kaltmiete und Vorauszahlung je Monat netto und Steuer,
Kennzeichnung „Dauerrechnung“ (14.5 Abs. 17 Satz 4), Mietvertrag als eingebetteter Anhang (BG-24) aus der Dokumentenablage (16.1), sonst die
Kennzeichnung allein (14.5 Abs. 17 Satz 4 lässt beides zu).

**Gegenprobe**: neuer Schreiber `server/src/eInvoice/write.ts` (CII, Stufe 0 als reine Funktion); Test: erzeugen, mit dem eigenen Leser
(`server/src/eInvoice/read.ts`, `readModel`) lesen, alle Felder vergleichen, `checkEInvoice` ohne Ablehnung; Geschäftsregeln BR-CO-10 bis BR-CO-16 und BR-S/BR-E als eigener Test; einmal je Fall die Prüfung mit dem öffentlichen
Prüfwerkzeug im Review (nicht in CI, kein Netz in Tests).

## 9. Arbeitsplan und Auslieferung

**Auslieferung** (seit der vierten Fassung, in der fünften an allen Stellen gleich): in Stufen (0.2), die Schritte unten sind
die Bausteine, ihre Zuordnung zu den Stufen steht in 0.2. Stufe 0 geht als einzelne, verhaltensneutrale PRs ohne Migration
direkt gegen `main` (Golden in allen Feldern gleich), etwa `distributeWithinShares`. Jede weitere Stufe hat ihren Sammelzweig
(`feat/umsatzsteuer-1`, `feat/umsatzsteuer-2`, `feat/umsatzsteuer-3`; Muster `feat/heizung`), je Schritt ein PR gegen ihn, mit
Durchsicht und vorher rotem Test, `Refs #316` bzw. `Refs #697`. Nach `main` kommt ein Sammelzweig, wenn alle Schritte der
Stufe samt Integrationsdurchsicht fertig sind: der Reihe nach umstellen, mit grüner CI mergen, direkt gefolgt vom Release der
Stufe (Stufe 1 gemergt bis 28.02.2027, Release bis 15.03.2027; Stufe 2 Release bis 30.06.2027; Stufe 3 bis 30.11.2027). Die
Regel der dritten Fassung „nach `main` erst, wenn das nächste Release getaggt ist“ ist damit ersetzt.

**Migrationen auf dem Sammelzweig** (B4, bewertet): Jeder PR braucht eine laufende Kette, sonst lassen sich seine Integrationstests
nicht fahren; deshalb erzeugt jeder PR seine Schritte. **Vor dem Merge nach `main` werden die Schema-Schritte des Zweigs einmal neu
erzeugt** (`db:generate` gegen den letzten Stand von `main`), die handgeschriebenen Datenschritte (Schritt 0) bleiben einzeln und
behalten ihre Tests; ein Test „Kette gleich schema.ts“ (Datenbank aus der Kette gegen das Schema verglichen) und der
Marken-Wächter für veröffentlichte Schritte sichern das. Beim Neuaufsetzen auf `main` zwischendurch werden nur Konflikte in den
Nummern gelöst. Das ist billiger und sicherer als jedes Neuaufsetzen neu zu erzeugen, und es ist nur möglich, weil kein Schritt des
Zweigs veröffentlicht ist.

| Schritt | Inhalt | Aufwand |
| --- | --- | --- |
| 0 | Nutzung als eine Staffel (5.1), Datenschritt, alle Felder gleich | M |
| 1 | Art der Einheit (`null` mit Vermutung, 5.2), Gewerbe und Nicht-Wohnraum: Anschreiben ohne § 560, Fristen ohne § 556 Abs. 3, keine Mieterhöhung, keine Kautionsgrenze, keine § 35a-Bescheinigung, keine verbilligte Vermietung, Zeile 26 an der Art, CO₂ für Nichtwohngebäude belegt (#697 Teil 1) | M |
| 2 | Vorwegabzug als Wahl je Position, Darstellung freiwillig (2.11: VIII ZR 93/15), Urteile im Original (#697 Teil 2) | M |
| 3 | Regeln in shared/: Register, `vatTreatmentAt`, `monthSoll` brutto mit Steuer, `vatInPaid`, `distributeWithinShares`, `Statement.charge` mit `chargeOf`, Rechnungsnummer und Kurzzeichen | M |
| 4 | Datenmodell und Formulare: Status, Mietverhältnis, Bestätigungen, Absicht, Kostenposition (Steuer, Rechnungsdatum) samt Aufteilen, Rhythmus, Belegbuchung, KI (Feld, Prüflauf), E-Rechnung lesen, Mieterwechsel; Tabellen `vat_status`, `tenancy_vat`, `tenancy_vat_confirmations`, `vat_payments`, `vat_other_turnover`, `tenancy_invoices`, `issued_invoices`; Verlauf (Archiv ausgenommen), Backup, Validator | L |
| 5 | Mietkonto, Monate als bezahlt, Kontoauszug (mehrere Mietverhältnisse je IBAN, Sammelüberweisung, Netto/Steuer/Brutto), Kaution samt Aufstellung, Rückstand | M |
| 6a | Abrechnungs-Engine: 6.1, 6.2, `charge`, Sperre des Abschlusses an beiden Routen (6.3), Überschreibung der Vorauszahlung, Vorschlag und Übernahme in die Staffel | L |
| 6b | Druck und Leser: Anschreiben (Platzhalter, CHECK-Migration), Rechnung auf einer Seite, Rechenweg, Kontrollansicht mit Liste der Umsatzsteuer, Kacheln, Kostenvergleich, Ergebnis je Mieter | M |
| 6c | Exporte (JSON, CSV, Ergebnis je Mieter), `FrozenExtract` mit Format 2, Vergleich eingefroren gegen heute, Doku der Exporte | M |
| 6d | Heizung: Lieferungen, Vorrat mit Steuer je Schicht, Betriebsstrom, CO₂ samt Erstattung, Messdienst je Nutzer, Contracting, getrennte Heizkostenabrechnung | M |
| 7 | Rechnung und E-Rechnung: Pflichtangaben, Berichtigung, Dauerrechnung, CII-Schreiber, ZIP mit PDF, Gegenprobe, Prüfwerkzeug im Review | L |
| 8 | Steuer: Anlage V 26 bis 28, 79, 83, 84, Einnahmen.csv, Übersicht.csv, Umsatzsteuer.csv, Zahlen für Ihre Umsatzsteuer, Kleinunternehmergrenze, Zahlungen an das Finanzamt mit Teilung je Objekt, Vorsteuer nach Fläche und Absicht, Frist § 14 Abs. 2 im Cockpit | M |
| 9 | Texte: Lexikon, Anleitungen, Hilfe, docs/, CHANGELOG, README | S |
| 10 | Integrationsdurchsicht (Geld, Daten, Recht), Kette neu erzeugen, Praxislauf, Browserlauf, Bedienläufe, Merge-Reihe | M |

## 10. Was andere lösen und was wir daraus übernehmen

Gefunden wurde keine quelloffene Software, die Gewerbe, Umsatzsteuer und Betriebskostenabrechnung zusammen löst; ein
quelloffenes Programm für private Vermieter schließt die Umsatzsteuerpflicht des Vermieters ausdrücklich aus. Lesbar waren die
Hilfeseiten zweier proprietärer Programme. Übernommen:

1. **Pflichtangabe der enthaltenen Steuer je Position, 0 € ausdrücklich gültig**, und ein Stopp nur dort, wo ein Mieter mit
   Option betroffen ist (6.1, 6.3).
2. **Abrechnung als Rechnung auf einer Seite** (netto, Steuer, brutto, Nummer, Zeitraum, Steuernummer) und **E-Rechnung zusätzlich
   zum Druck** (Abschnitt 8; Format nach § 27 Abs. 38 und UStAE, nicht nach der Hilfeseite).
3. **Art der Einheit getrennt von der Steuer**, Steuer am Mietverhältnis mit Datum (5.2).
4. **Nicht nachgeahmt**: ein fester Satz für alle Positionen eines Gewerbes (führt dort laut eigener Hilfe zu Abweichungen bei
   der Heizkostenabrechnung eines Messdienstes; Mietfuchs nimmt Beträge, 6.5) und Vorauszahlungen nur brutto ohne Steueranteil
   (Mietfuchs führt netto und Steuer, 5.4).
5. **Grenzen offen nennen** (keine Voranmeldung, keine Buchführung); keine neue Frage für Vermieter ohne Umsatzsteuer.
6. **Option im Leerstand**: Ein Programm bindet die Option an die Einheit und lässt sie im Leerstand bestehen. Mietfuchs belegt
   es anders herum: Die Option ist ein Verzicht je Umsatz am Mietverhältnis; im Leerstand zählt für die Vorsteuer die
   Verwendungsabsicht (UStAE 15.12 Abs. 2 bis 2b, 15a.2 Abs. 8), deshalb die Angabe „Absicht“ an der Einheit (5.2); Zeile 84
   enthält die Vorsteuer des Leerstands nur bei Absicht „mit Umsatzsteuer“, Zeile 79 ist davon unberührt.
7. **Split bei gemischten Sätzen** ohne eigene Buchung: „aus Teilbeträgen“ am Feld (Abschnitt 4); **Kontroll-Liste der
   Umsatzsteuer** als Abschnitt der Kontrollansicht (Stelle 25).

Wo die Hilfeseiten der Rechtsprüfung widersprachen (E-Rechnung „erst ab 2028“, Teilung „nach Tagen“), gilt die Rechtsprüfung.

## 11. Entscheidungen

Entschieden aus den Quellen: Nebenkosten folgen der Miete (UStAE); netto umlegen (BGH XII ZR 29/24 Rn. 19); ETW brutto (XII ZR 29/24 Leitsatz 3, Rn. 22, 31);
brutto verteilen und Steuer innerhalb (6.1, Golden unverändert); Mietkonto brutto, Steuer abgeleitet; Rundung je Rechnung und
Satz; Wechsel nach Monaten (Rz. 24, Auslegung gekennzeichnet); Teiloption nach Fläche (9.1 Abs. 6); „zuzüglich?“ mit „weiß ich
nicht“; § 14c Abs. 1 bzw. Abs. 2; E-Rechnung im Kern (§ 27 Abs. 38 Nr. 1); Vorsteuer Gemeinkosten nach Fläche (15.17 Abs. 7);
Leerstand nach Absicht; Bruchteilsgemeinschaft über „eigener Unternehmer“ am Objekt (2.1 Abs. 2a); Format 2 des eingefrorenen Stands mit `firstStep`; Rechnungsnummer abgeleitet (14.5 Abs. 10, 11); Vorwegabzug gehört zum Release, als Wahl des Vermieters; Abschluss sperrt nur bei falscher Steuer in den Zahlen, fehlende
Rechnungsangaben sperren nur die Rechnung (6.3); E-Rechnung im Kernformat EN 16931 (CII) plus PDF, keine XRechnung, kein
Hybrid-PDF (8); Berichtigung über das Archiv ausgestellter Rechnungen (5.6).

**Entschieden in der vierten Fassung** (Abschnitt 17): Stufen mit Termin (0.1, 0.2) und Stufenregel (0.3); E-Rechnung als
XML plus lesbare PDF aus demselben Modell, kein hybrides PDF (8); Abrechnungs-JSON `version` 2, „Ergebnis je Mieter“ nur
mit Spalten am Ende, `Kosten (EUR)` = `charge.costsCents` (5.8); eine gemeinsame Dokumentenablage mit 0.22 (16.1);
Gemeindegebühren ab 2027 gefragt (6.1); Stellplatz an Unternehmer als E-Rechnung (15.13); Vorwegabzug ohne formelle Pflicht
zur Darstellung (2.11); Vorsteuer nach Nutzflächen aus § 15 Abs. 4 Satz 4 UStG; ETW brutto mit Leitsatz 3 und Rn. 22, 31.

**Entschieden in der fünften Fassung** (Abschnitt 17.2): Rücknahme der Option und unwirksame Option getrennt, Berichtigung
nach Rücknahme erst mit Datum der Zustimmung (15.16); Vorauszahlungen nur mit Rechnung abgesetzt, Frage 10 in Stufe 1 (15.14);
Stellplatz Frage 4 mit drei Antworten, auch beim Kleinunternehmer; Gebühren ohne stille Voreinstellung auch in der Bedienung;
eine Regel für JSON und CSV (5.8); Sondervorauszahlung und Löschsperre erhaltener Rechnungen in Stufe 2.

Wirklich offen (2.10): Zeitpunkt der Änderung bei einer Nachzahlung (die Regel steht in § 17 Abs. 1 Satz 8), Umlageanteil als Vorsteuerzuordnung, Zeile 27 bei Rückzahlung, „unmittelbare
Nähe“, negativer Zahlbetrag in BT-115, Kleinbetragsgrenze bei einer Dauerrechnung über eine Monatsmiete unter 250 € (15.13), Wärme/Wasser/Strom gegen die Verwaltung, Kaution und § 546a, Zeile 26 für Garage als Nebenleistung,
Anlage V 2026. Keiner hält einen Schritt auf.

## 12. Prüfung der fertigen Funktion

- **Bedienläufe als Laie** je Fall A bis G im Browser, dann der Lauf „nur Wohnungen“ (sichtbar neu nur die Stellen aus 7).
- **Unabhängige Durchsicht Recht/Steuer** an den Originalen (2.10 Nr. 9) vor Schritt 3 und vor dem Merge.
- **Durchsicht Geld/Daten** je PR, Integrationsdurchsicht des Endstands je Stufe (`main..feat/umsatzsteuer-1` usw.) unter Geld (I1 bis
  I9) und Daten (Migrationskette, Umstieg, Backup, Vorversion, Rücksprung, eingefrorener Stand mit und ohne `charge`, Exporte),
  Praxislauf, `full-check`.
- **Zweite, unabhängige Rechnung** aller Fälle aus Abschnitt 3 mit Bruch-Arithmetik (wie hier und in der Gegenprüfung
  geschehen); Golden-Tests erst bei Übereinstimmung auf den Cent.
- **E-Rechnung**: je Fall erzeugt, mit dem eigenen Leser zurückgelesen, einmal mit dem öffentlichen Prüfwerkzeug geprüft.
- **Rechtsregister**: neue Parameter mit `retrieved`/`checked`; Release-Sperre bei `unchecked`.

## 13. Änderungen nach der Gegenprüfung

| Befund | Umgang |
| --- | --- |
| Vorgabe „vollständig an allen Stellen“ | übernommen: Abschnitt 7 (53 Stellen), keine Teilstufe für Nutzer; seit der vierten Fassung ersetzt durch die Stufenregel (0.3) |
| Vorgabe eigenes Release, Zweig statt Schalter | übernommen: Abschnitt 9; seit der vierten Fassung ein Sammelzweig je Stufe, Merge direkt vor dem Release der Stufe (0.2) |
| Vorgabe E-Rechnung im selben Vorhaben | übernommen: Abschnitt 8, Schritt 7 |
| R1 § 27 Abs. 38 doppelter Schlüssel | übernommen, Wortlaut selbst gelesen; 2.4, 8 |
| R2 C2 Rest über alle Einheiten | übernommen, selbst nachgerechnet, Zahlen gleich; Belegpflicht in Schritt 2 |
| R3 Guthaben ab Auszahlung, Nachzahlung ohne Zeitraum | übernommen; 2.3, Fall C |
| R4 Status nach Tag | übernommen; 5.2, Fall F3 |
| R5 nach Monaten | übernommen, als Auslegung von Rz. 24 gekennzeichnet; G1 = 7,50, G3 = 402,50 nachgerechnet |
| R6 Vorsteuer nach Fläche, Umlageanteil offen | übernommen; 2.6, C4 |
| R7 § 14c Abs. 1 bei unwirksamer Option | übernommen |
| R8 Wortlaut Kleinunternehmer | übernommen |
| R9 Randnummern und Stellen | übernommen (Rn. 31, Rn. 12 „er“ = Vermieter, 2.1 Abs. 2a, 19.3 Abs. 3, 14.5 Abs. 12, 17, 23, BMF-E26 Rn. 3, C-42/14 Rn. 45, V R 37/14, V R 7/23 als Beschluss, 14.2 Abs. 1) |
| R10 Stellplatz in Nähe | übernommen; Frage nennt Reihenhauszeile, Text genau |
| R11 § 13b, Mahngebühren, Minderung, Wegfall der Option, § 546a, Zeile 79 je Objekt | übernommen; § 13b-Wortlaut gelesen; XI B 33/12 nur in Wiedergabe (betrifft Mietvertrag, nicht Abrechnung); Folge sonstiger statt E-Rechnung gelesen (15.2a Abs. 1) |
| M1 keine Sperre je Abrechnung | übernommen, anders gelöst: Sperre je Statement ohne „trotzdem abschließen“ (6.3) |
| M2 Art der Einheit, Nutzung bereinigen, Vorwegabzug | übernommen; Schritt 0 und 1; Vorwegabzug gehört dazu (Begründung 1) |
| M3 Soll brutto, Prepayment im selben Schritt, Schnappschuss löst auf | übernommen; 5.3, 5.4 |
| M4 `vatTreatmentAt` mit Rückfällen, Rückfrage beim Wechsel | übernommen; 5.3 |
| M5 eine Saldoformel, Druck bei Teiloption und Wechsel | übernommen; 5.5, Abschnitt 4 |
| M6 „Weiß ich nicht“ | übernommen |
| M7 ohne Angabe nie brutto plus Steuer | übernommen; 6.1 |
| M8 fehlende Flächen | übernommen; 6.5 und 7 (Stellen 15 bis 23); Rechnungsdatum neu |
| M9 `FrozenExtract`, Format an Schritt gebunden, Nummer abgeleitet | übernommen; 5.6, 5.7 (gegen 14.5 Abs. 10, 11 geprüft) |
| M10 Exporte vor 1.0, CSV je Mieter | übernommen; 5.8 (Punkt c der ersten Fassung entfällt) |
| M11 Kontoauszug Netto/Steuer/Brutto | übernommen; Stelle 7 |
| M12 Fragen am Vertrag zuerst, ein Feld am Statement, Bestätigungen als Liste | übernommen; Abschnitt 4, 5.5 |
| M13 Rechenweg und Geldfluss-Invariante | übernommen; 6.1, I2 in jedem Fall |
| M14 Reihenfolge erst shared/ | übernommen; Abschnitt 9 |
| Recherche anderer Software | übernommen als Abschnitt 10; Punkt 6 mit Quelle anders gelöst (Absicht an der Einheit statt Option an der Einheit) |

Widersprüche: Die Recherche zu anderer Software nannte die E-Rechnung „erst ab 2028“ und die Teilung „nach Tagen“; entschieden nach
§ 27 Abs. 38 und BMF 30.06.2020 Rz. 24. Zwischen den beiden Gegenprüfungen blieb kein Widerspruch.

## 14. Änderungen nach der zweiten Gegenprüfung

| Punkt | Umgang |
| --- | --- |
| Fall A, Invariante 600,00 statt 0 | übernommen: I2 entfällt dort (keine Kostenanteile, keine Steuer) |
| S1 Kreislauf E-Rechnung, Sperre, Nummer | übernommen: Rechnung und E-Rechnung entstehen beim oder nach dem Abschluss, nie als Voraussetzung (6.3 Nr. 3, 8) |
| S2 Sperre je Mieter stimmt nicht gegen den Code | übernommen und offen entschieden: Abschluss je Zeitraum sperrt nur `vat.input-unknown` und Rückfälle, die Steuer verschieben; fehlende Rechnungsangaben sperren nur Rechnung und E-Rechnung dieses Mieters; gleiche Regel an der Route der getrennten Heizkostenabrechnung (6.3) |
| S3 `isGarageLike` | übernommen: `kind = null` mit Vermutung wie heute, Zeile 26 nur aus gewählter Art, ruhiger Vorschlag im Cockpit (5.2, 4) |
| S4 „byte-gleich“ gegen `charge` | übernommen: „gleich“ = alle bisherigen Felder wert- und centgleich, neue Felder additiv; Wächter `vat-neutral.test.ts`, Golden-Prüfsummen nicht neu erzeugt, `chargeOf` für alte Stände (I5) |
| Tabelle: Überschreibung der Vorauszahlung, CO₂-Erstattung, Vergleich, Kaution, Mieterwechsel, Zeitraum über den Jahreswechsel, KI-Routen, Contracting, Rechtswerte, Anschreiben, Nicht-Wohnraum, Frist § 14 Abs. 2 | übernommen: Stellen 54 bis 62, Zeilen 12, 34, 35 neu gefasst, Contracting in 6.5, Hinweis `vat.invoice-due`; jetzt 62 Stellen, 60 mit Änderung |
| B1 Kurzzeichen, Art-Kennung, Sekunden | übernommen: `Property.code`, `Tenancy.code`, Arten B/H/D/K, Zeit mit Sekunden, Prüfung gegen das Archiv (5.6) |
| B2 Wiederöffnen nach Versand | übernommen nach UStAE 14.11 Abs. 1 (im Original gelesen): Berichtigung mit Bezug, Rechnungsart 384, Archiv `issued_invoices` vom Rücksprung ausgenommen; Grenze beim alten Backup benannt |
| B3 Schritt 6 teilen, Schritt 4 ergänzen | übernommen: 6a bis 6d; Tabellen in Schritt 4 |
| B4 Formatkennung | übernommen: Format 2 mit `firstStep` (Entscheidung am Code, 5.7) |
| B4 Migrationen einmal am Ende | anders gelöst: jeder PR braucht eine laufende Kette; vor dem Merge einmal neu erzeugt, Datenschritte einzeln, Test „Kette gleich schema.ts“ (9) |
| U1 „Weiß ich nicht“, Wortlaut, Nähe in Laienworten | übernommen (4, Stellplatz Fragen 1 bis 3) |
| U2 Fragen beim Laden, Fachwort, Vorwegabzug | übernommen: Tabelle mit Reihenfolge, Voreinstellung, Wegfall; vier Fragen am Setup; Ist-Versteuerung ohne Fachwort; Bedienung des Vorwegabzugs (4) |
| U3 E-Rechnung praktisch | anders gelöst als vorgeschlagen: kein XRechnung, sondern EN-16931-CII (UStAE 14.1 Abs. 11 Satz 3, Abs. 12 Satz 5); Hybrid verworfen; die Begründung der dritten Fassung („Mietfuchs erzeugt kein PDF selbst“) ist seit der vierten durch die am Code geprüfte Begründung in 8 ersetzt (PDF/A-3 nicht belegbar, lesbare PDF aus demselben Modell mit pdf-lib); ZIP mit XML und PDF, Versand durch den Vermieter (8). XRechnung-Regeln nur in Zusammenfassungen gelesen, nicht in der aktuellen Spezifikation |
| L1 Vorwegabzug | übernommen: 2.11, Wahl des Vermieters, C2 als Auslegung; die Darstellung folgt seit der vierten Fassung VIII ZR 93/15 (freiwillig, formell nicht nötig), nicht mehr VIII ZR 1/06; VIII ZR 78/05 und 93/15 im Volltext gelesen |
| L2 UStAE 15.2a, 15.12 Abs. 2a | übernommen und am Original gelesen: Abs. 1a Sätze 12, 13 und Abs. 7 in 2.4; Beleg der Absicht als Notiz (2.6, 4) |
| L3 BGH XII ZR 29/24 Rn. 22 oder 31 | nicht entscheidbar: Volltext nicht erhalten (nur Wiedergaben, die zu Rn. 31 einen anderen Inhalt nennen); in der dritten Fassung ohne Randnummer zitiert; seit der vierten Fassung am Volltext entschieden: Rn. 22 und 31 (2.3, 2.9, 6.1, 11) |
| KANN Abschnitt 1 gegen 4 | übernommen |
| KANN Vorsteuer je Tag gegen Ausgangssteuer nach Monaten | übernommen: begründet (§ 15 Abs. 4 nach Verwendung im Leistungszeitraum gegen Teilleistungen nach Rz. 24), beides in shared/vat.ts (2.6) |
| KANN C3 21,288 gegen 21,2879 | übernommen: Golden nimmt den Wert der Funktion, Ergebnis gleich (3) |

## 15. Praxisfälle, die die dritte Fassung offen ließ (vierte Fassung)

### 15.1 Steuersatz je Kostenposition

Mietfuchs setzt **keinen Satz je Kostenart fest**; es schlägt vor, und die Angabe an der Position entscheidet (6.1). Gemischte
Sätze in einer Rechnung („aus Teilbeträgen“, Abschnitt 4) sind der Normalfall bei Stadtwerken (Wasser 7 %, Abwasser oder
Strom 19 %).

| Kosten | Was gilt | Quelle | Mietfuchs (Voreinstellung) |
| --- | --- | --- | --- |
| Grundsteuer | keine Umsatzsteuer: eine Steuer, kein Entgelt für eine Leistung | § 1 Abs. 1 Nr. 1 UStG (Auslegung) | „keine“, ohne Frage |
| Gebäude-, Haftpflichtversicherung | steuerfrei: „Leistungen auf Grund eines Versicherungsverhältnisses im Sinne des Versicherungsteuergesetzes“ | § 4 Nr. 10 Buchst. a UStG | „keine“, ohne Frage |
| Wasser (Lieferung) | ermäßigt 7 % | § 12 Abs. 2 Nr. 1 mit Anlage 2 lfd. Nr. 34 („Wasser, ausgenommen …“) UStG | Knopf „7 % herausrechnen“ zuerst angeboten, nicht vorausgewählt |
| Abwasser, Müll, Straßenreinigung | entscheidet der Aussteller: Gemeinde bis Leistungen 2026 nach § 2 Abs. 3 a. F., wenn sie nicht widerrufen hat, regelmäßig ohne Steuer, ab 2027 nach § 2b; Bescheid kann Rechnung sein, bis 30.06.2030 als sonstige; privatrechtlicher Betrieb mit Steuer | § 27 Abs. 22a UStG; [BMF-E26] Rn. 26, 27 | keine stille Voreinstellung: Frage `vat.municipal-ask` je Jahr, Vorschlag „keine“ nur beim Bescheid einer Gemeinde bis 2026 (6.1) |
| Abwasser, Müll eines privaten Entsorgers | Regelsatz (Abwasser steht nicht in Anlage 2) | § 12 Abs. 1, Anlage 2 UStG | Satz laut Beleg |
| Hauswart, Reinigung, Garten, Wartung, Schornsteinfeger, Allgemeinstrom, Gas, Fernwärme, Heizöl, Messdienst | Regelsatz, soweit der Beleg nichts anderes sagt | § 12 Abs. 1 UStG | Satz laut Beleg; E-Rechnung und KI schlagen vor |
| Kosten aus der Jahresabrechnung der Gemeinschaft (ETW) | brutto einstellen, wenn die Gemeinschaft nicht nach § 9 auf § 4 Nr. 13 verzichtet hat | [BGH-29/24] Leitsatz 3, Rn. 22, 31 | „keine“, Frage am Objekt für den Ausnahmefall |
| Rechnung eines Kleinunternehmers (Handwerker) | keine Steuer ausgewiesen | § 19 UStG, § 34a UStDV | „keine“ aus dem Beleg |
| Leistung eines im Ausland ansässigen Handwerkers | der Vermieter schuldet die Steuer selbst | § 13b Abs. 2 Nr. 1, Abs. 5 UStG | Hinweis `vat.reverse-charge`, keine Rechnung (Abschnitt 1) |

### 15.2 Option je Einheit und Mietverhältnis mit „gilt ab“

Steht in 5.2 und Abschnitt 4: Die Option ist eine Staffel am **Mietverhältnis** ab Monat (`Tenancy.vat`), die Art eine
Staffel an der **Einheit** ab Tag, die Absicht im Leerstand eine Staffel an der Einheit. Neu: Beim Mieterwechsel (Stelle 58)
und beim Kopieren eines Mietverhältnisses wird die Behandlung nie übernommen, sondern gefragt, weil sie am Mieter hängt (§ 9
Abs. 1, 2 UStG: Unternehmer, Verwendung). Die Bestätigung je Jahr (UStAE 9.2 Abs. 4) erinnert das Cockpit im Januar.

### 15.3 Gemischt genutztes Objekt: Vorsteueraufteilung

§ 15 Abs. 4 Satz 4 UStG schreibt für Grundstücke die **Nutzflächen** vor, wenn keine präzisere Methode besteht. Mietfuchs
(Stufe 2): Vorsteuer einer Position, die nur Einheiten mit steuerpflichtiger Verwendung trifft, ganz abziehbar; die nur
steuerfreie Einheiten trifft, nicht; Gemeinkosten nach Nutzfläche der Einheiten je Tag (2.6). Die Fläche ist die an der
Einheit erfasste (Wohn- oder Nutzfläche); die Regeln von UStAE 15.17 Abs. 7 (Balkon zur Hälfte, ohne Gemeinschaftsflächen)
bildet Mietfuchs nicht nach und sagt das im Lexikon. Nicht umlagefähige Kosten (Reparatur, Verwaltung) gehören dazu
(Fall C: Dachreparatur). Selbst genutzte Einheiten zählen als nicht steuerpflichtig verwendet. Der Unterschied zur Zuordnung
nach dem Umlageanteil bleibt offen und beziffert (C4).

### 15.4 Voranmeldung und Jahreserklärung: nur Zahlen zum Übertragen

Seite „Zahlen für Ihre Umsatzsteuer“ (Stufe 2) je Unternehmer (Einstellungen oder Objekt mit eigener Angabe) und Zeitraum
(Monat, Vierteljahr, Jahr nach der Angabe aus Frage 8; Vorschlag nach § 18 Abs. 2 Sätze 1 bis 3 UStG, „monatlich“ nach Satz 4
nur, wenn die Vermietung insgesamt im Jahr oder Vorjahr beginnt, 2.8):

- steuerpflichtige Umsätze je Satz netto und die Steuer darauf (Soll: Monat der Teilleistung, 2.3; Ist: Monat des Eingangs,
  `vatInPaid`), Änderungen nach § 17 (Guthaben mit dem Datum der Auszahlung, Nachzahlung mit dem Datum der Zahlung);
- steuerfreie Umsätze nach § 4 Nr. 12 UStG (für die Aufteilung der Vorsteuer und die Erklärung);
- abziehbare Vorsteuer (15.3), mit Liste der Positionen und dem Hinweis, dass Vorsteuer aus Belegen außerhalb von
  Mietfuchs fehlt;
- Saldo „laut Mietfuchs“ und, mit den erfassten Zahlungen an das Finanzamt (15.5), was gezahlt ist; bei monatlicher Abgabe
  mit Fristverlängerung die Sondervorauszahlung (§ 47 Abs. 1 UStDV, ein Elftel der Vorauszahlungen des Vorjahres, angemeldet
  und gezahlt bis zur ersten Voranmeldung, § 48 Abs. 2) als eigene Zahlung, angerechnet im letzten Zeitraum, für den die
  Fristverlängerung gilt, in der Regel Dezember (§ 48 Abs. 4; 2.8); Mietfuchs schlägt den Betrag aus den erfassten
  Vorauszahlungen des Vorjahres vor und nennt, dass das Finanzamt ihn festsetzen kann (§ 48 Abs. 3);
- die Steuer der Nachzahlung einer Abrechnung im Zeitraum ihrer Zahlung bzw. Verrechnung, für Soll- und Ist-Versteuerer
  gleich (§ 17 Abs. 1 Satz 8, § 18 Abs. 1 Satz 3; UStAE 17.1 Abs. 2 Satz 4 mit BFH XI R 4/17; 2.3); eine noch offene
  Nachzahlung steht als „noch nicht gezahlt, Steuer erst mit der Zahlung anzumelden“ daneben.

Die **Kennzahlen des Vordrucks** stehen erst im Rechtsregister, wenn der amtliche Vordruck des Jahres gelesen ist (wie
`anlageVLines`); bis dahin nennt Mietfuchs die Begriffe des Gesetzes, keine Kennzahl aus dem Gedächtnis. Keine Übermittlung an
ELSTER, keine Buchführung (Abschnitt 1). Fälligkeit der Voranmeldung am zehnten Tag nach dem Zeitraum (§ 18 Abs. 1 Sätze 1,
4) erscheint in „Demnächst fällig“ und im iCal-Export (16.3).

### 15.5 Zahlungen an und vom Finanzamt, Zuordnung aus dem Kontoauszug

Heute nur von Hand geplant (`vat_payments`). Neu (Stufe 2): Im Kontoauszug kann ein Umsatz der Art „Umsatzsteuer an das
Finanzamt“ oder „Erstattung vom Finanzamt“ zugeordnet werden, mit Zeitraum (`forPeriod`). Vorschlag (gelb, nie grün und nie
vorausgewählt), wenn der Verwendungszweck die Steuernummer des Unternehmers aus den Einstellungen und „USt“ oder
„Umsatzsteuer“ enthält; Einkommensteuer und andere Steuern auf derselben Steuernummer werden so nicht erfasst, und ohne das
Wort gibt es keinen Vorschlag. Der Zeitraum wird aus dem Zweck nur vorgeschlagen, sonst gefragt. Die Zuordnung **ist** die
Zahlung (keine zweite Wahrheit, #292): `vat_payments` verweist auf den Bankumsatz; von Hand erfasste Zahlungen ohne Umsatz
bleiben möglich. Anlage V: Zeile 79 im Jahr des Abflusses, Zeile 28 im Jahr des Zuflusses, für Vorauszahlungen mit der
Zehn-Tage-Regel (H 11 EStH, Fälligkeit nach § 18 Abs. 1 Satz 4 UStG); Teilung auf die Objekte wie in 2.7.

### 15.6 Vorsteuer aus Belegen: E-Rechnung und KI

- **E-Rechnung** (Stufe 1): `vatGroups` des gelesenen Modells (server/src/eInvoice/) belegen die enthaltene Steuer je Satz
  vor, auch je Teil einer aufgeteilten Rechnung; das ist eine Angabe aus dem Beleg, kein Vorschlag einer KI.
- **KI** (Stufe 2): Das Schema bekommt je Satz Netto und Steuer (Gestalt wie `vatGroups`), `vatRatePercent` wird nicht mehr
  verworfen (server/src/invoiceAmounts.ts); Plausibilität netto + Steuer = Rechnungsbetrag; Vorschlag nie vorausgewählt
  (#676). Prüflauf (ai-eval) mit Belegen zu 19 %, 7 %, gemischt, ohne Ausweis (Versicherung, Grundsteuerbescheid),
  Kleinbetragsrechnung mit Satz statt Betrag (§ 33 UStDV), Kleinunternehmer, § 13b-Vermerk.

### 15.7 Korrektur nach § 15a UStG

Nur Hinweis (`vat.usage-left-option`), wenn eine Option endet, die Art einer Einheit wechselt oder die Absicht im Leerstand
von „mit Umsatzsteuer“ auf „ohne“ geht: „Haben Sie für dieses Gebäude Vorsteuer aus Bau, Kauf oder größeren Arbeiten
abgezogen, kann sie für zehn Jahre zu berichtigen sein (§ 15a UStG). Mietfuchs rechnet das nicht; bitte klären Sie es mit
Ihrem Steuerberater.“ Mietfuchs kennt diese Vorsteuer nicht (Abschnitt 1) und rechnet deshalb nichts.

### 15.8 Steuerübersicht und Anlage V: netto oder brutto

Nach H 9b EStH und dem Vordruck 2025 (2.7): Einnahmen in Zeilen 13 bis 18 und 20 bis 23 **ohne** Umsatzsteuer, die
vereinnahmte Steuer in Zeile 27 (Zufluss, `vatInPaid`), Erstattungen in Zeile 28; Werbungskosten **brutto** im Jahr des
Abflusses, die darin enthaltene abziehbare Vorsteuer nachrichtlich in Zeile 84, gezahlte Umsatzsteuer in Zeile 79. Der
Kleinunternehmer rechnet alles brutto und hat keine Zeilen 27, 28, 79, 84. Die Steuerübersicht zeigt je Zeile, woraus sie
kommt (Rechenweg), und das Belege-ZIP enthält `Umsatzsteuer.csv` mit je Position netto, Steuer, Satz, abziehbar,
Rechnungsdatum.

### 15.9 Dauerrechnung: der Mietvertrag als Rechnung

Ein Mietvertrag ist Rechnung, wenn er die Angaben des § 14 Abs. 4 UStG enthält; der Zeitraum ergibt sich aus den
Zahlungsbelegen (UStAE 14.1 Abs. 17, 18; 2.3). Mietfuchs kennt den Text des Vertrags nicht und prüft ihn nicht. Es stellt
deshalb ein eigenes Dokument „Dauerrechnung zum Mietvertrag vom {Datum}“ aus (Stufe 2 als Druck und PDF, Stufe 3 als
E-Rechnung), das alle Angaben selbst trägt: Name und Anschrift beider Seiten (Nr. 1), Steuernummer oder USt-IdNr. (Nr. 2),
Ausstellungsdatum (Nr. 3), Nummer der Art `D` (Nr. 4; UStAE 14.5 Abs. 12 lässt eine Nummer aus dem Vertrag genügen), Leistung
„Vermietung von {Einheit}, {Anschrift}, steuerpflichtig nach Verzicht gemäß § 9 UStG“ (Nr. 5), „monatlich ab {Monat}“ (Nr. 6),
je Bestandteil netto, Satz, Steuer und brutto (Nr. 7, 8), bei Stellplatz an Nichtunternehmer der Aufbewahrungshinweis (Nr. 9).
Den Vertrag selbst holt es aus der Dokumentenablage (16.1) als Anlage. Ändert sich Miete oder Vorauszahlung (Staffelstufe,
Übernahme aus dem Anschreiben, Mieterhöhung #803), erscheint `vat.invoice-renew` mit dem Monat, ab dem die neue Dauerrechnung
gilt; welche Form sie braucht, sagt der Termin (0.1).

**Sechste Fassung** (UStAE 14.1 Abs. 17 Satz 4, Abs. 19 Satz 4, Original, Stand 13.11.2026; [BMF-E24] Rn. 46): Ohne
E-Rechnung bleibt eine Dauerrechnung nur wirksam, wenn sie zulässigerweise als sonstige Rechnung erteilt wurde, also vor dem
01.01.2027 oder für Umsätze 2027 unter § 27 Abs. 38 Nr. 2 (Gesamtumsatz des Vorjahres höchstens 800.000 €). Ist der
Vertrag selbst eine sonstige Rechnung und besteht E-Rechnungspflicht, ist zusätzlich eine berichtigende E-Rechnung
auszustellen (14.1 Abs. 17 Satz 4). Folgen:

- **Stufe 1** stellt keine Dauerrechnung aus. Die Antwort „Ja“ in 15.14 bleibt die Angabe des Vermieters über seinen
  Vertrag für 2026; der Hilfetext der Frage nennt, dass ein Vertrag ab 2027 bei E-Rechnungspflicht nur unter § 27 Abs. 38
  Nr. 2 als Rechnung über die Vorauszahlungen genügt. Die Abrechnung 2026 berührt das nicht (Vorauszahlungen 2026, vor der
  Pflicht; [BMF-E26] Rn. 2).
- **Stufe 2** stellt die Dauerrechnung als Druck und PDF an einen Unternehmer nur aus, wenn der Vermieter am Vermieterstatus
  bestätigt, dass sein Gesamtumsatz des Vorjahres höchstens 800.000 € betrug, und nur für Umsätze 2027; ohne Bestätigung
  wartet sie auf Stufe 3 (E-Rechnung) und `vat.invoice-renew` sagt das. An Nichtunternehmer (Stellplatz an Privat) bleibt sie
  ohne diese Bedingung eine sonstige Rechnung.
- **Stufe 3** ersetzt jede Dauerrechnung auf Papier an einen Unternehmer für Umsätze ab 2028 durch eine E-Rechnung;
  `vat.invoice-renew` erscheint dafür im Dezember 2027 für jede solche Dauerrechnung. Die Abrechnung 2027 (ausgestellt 2028)
  darf die Steuer der Vorauszahlungen 2027 nur absetzen, wenn über sie eine Rechnung besteht, die nach diesen Regeln
  zulässig war (15.14).

### 15.10 Kleinunternehmer

Grenzen 25.000 € (Vorjahr) und 100.000 € (laufendes Jahr), Gesamtumsatz ohne die nach § 4 Nr. 12 steuerfreien Mieten (§ 19
Abs. 1, 2 UStG); keine Option (Abs. 1 Satz 2); Verzicht bis Ende Februar des zweiten Folgejahres, fünf Jahre Bindung (Abs.
3, 2.5). Rechnung nach § 34a UStDV (gelesen 05.12.2026): neben dem Hinweis auf die Befreiung auch Name und Anschrift des
Empfängers (Nr. 1) und die Steuernummer, USt-IdNr. oder Kleinunternehmer-Identifikationsnummer des Vermieters (Nr. 2); keine
Pflicht zur E-Rechnung ([BMF-FAQ] Frage 4), aber Empfang muss möglich sein (Frage 12). **Die Rechnungspflicht selbst bleibt**:
Die Befreiung nach § 19 ist keine nach § 4 Nr. 8 bis 29, also muss auch der Kleinunternehmer an ein Unternehmen oder eine
juristische Person binnen sechs Monaten eine Rechnung ausstellen (§ 14 Abs. 2 Satz 2 Nr. 1, 2), etwa für einen Stellplatz
an eine Firma (Fall A2: Dauerrechnung nach § 34a UStDV, Stufe 2). Bedienung: Frage 4 am Stellplatz auch nach „Nein“ in
Frage 2 (Abschnitt 4). Mietfuchs: Status als Staffel ab Tag; Kleinunternehmer mit gespeicherter Option rechnet
steuerfrei mit Warnung (5.3); Fall F. Wer als Kleinunternehmer Steuer ausweist, schuldet sie (§ 14c Abs. 2; 2.3).

### 15.11 Umstieg des Bestands

Wer heute einen Mieter mit Option hat, hat Miete und Vorauszahlung **brutto** erfasst (238,00 € statt 200,00 € zuzüglich
Steuer), weil Mietfuchs keine Steuer kennt. Beim Setzen von „Umsatzsteuer kommt hinzu“ ab einem Monat zeigt Mietfuchs alle
Staffelstufen ab diesem Monat und fragt: „Enthalten diese Beträge schon die Umsatzsteuer?“ Bei „Ja“ rechnet es netto =
round(brutto × 100 / (100 + Satz)) vor, prüft, ob netto plus Steuer wieder den alten Betrag ergibt, und nennt eine
Abweichung in Cent (dann ist der Vertragsbetrag zu prüfen); gespeichert wird erst nach Bestätigung (Hinweis
`vat.staffel-convert` bis dahin). Abgeschlossene Abrechnungen bleiben eingefroren; Zahlungen bleiben, wie sie sind, das
Soll bleibt brutto gleich (Invariante im Test: Mietkonto vor und nach dem Umstieg hat dieselben Salden). Für die Kosten des
laufenden Zeitraums gibt es die **Sammelerfassung** „Umsatzsteuer der Positionen nachtragen“ (Stelle 68): alle Positionen
des Zeitraums, die einen Mieter mit Umsatzsteuer treffen, in einer Tabelle mit „19 % herausrechnen“, „7 %“, „keine“, Betrag
und Beleg-Vorschau; das ist der Weg, auf dem ein Vermieter seine Abrechnung 2026 in einem Sitz fertig bekommt.

### 15.12 Rechnung an den Mieter: Anschrift, Versand, Nachweis

Anschrift und E-Mail aus dem Mietverhältnis, sonst die Anschrift der Einheit (Abschnitt 4, Frage 7); fehlt sie, sperrt das nur
die Rechnung (6.3 Nr. 2). Mietfuchs versendet nicht; das ZIP geht per E-Mail des Vermieters (2.4). Das Versanddatum
(`sentAt`, #699) ist der Nachweis in Mietfuchs; eine Lesebestätigung gibt es nicht.

### 15.13 Stellplatz an ein Unternehmen, Kleinbetrag

Ein gesondert vermieteter Stellplatz ist nicht befreit (§ 4 Nr. 12 Satz 2 UStG), also fällt § 14 Abs. 2 Satz 2 Nr. 1 nicht
unter die Ausnahme für § 4 Nr. 8 bis 29: Mietet ein Unternehmen für sein Unternehmen, ist die Rechnung eine **E-Rechnung**
(dritte Fassung: nur „an eine Privatperson sonstige Rechnung“, der Fall Unternehmen fehlte). Frage 4 am Stellplatz
(Abschnitt 4). **Offen**: Ob eine Dauerrechnung über eine Monatsmiete bis 250 € brutto eine Kleinbetragsrechnung nach § 33
UStDV ist (Gesamtbetrag der Rechnung oder des Monats?), sagt keine gelesene Quelle; Mietfuchs stellt sie zur sicheren Seite als
E-Rechnung aus, wenn der Mieter Unternehmer ist. Weiter gilt (Gegenprüfung 17 Nr. 15): Die Pflicht zur E-Rechnung setzt
voraus, dass beide im Inland ansässig sind (§ 14 Abs. 2 Satz 2 Nr. 1 Halbsatz 2); an eine juristische Person, die nicht
Unternehmer ist (Verein, Gemeinde), ist eine Rechnung Pflicht, aber als sonstige Rechnung (Nr. 2). Frage 4 bekommt deshalb
drei Antworten: Privatperson · Unternehmen im Inland · Verein, Behörde oder Unternehmen im Ausland (dann sonstige Rechnung).

### 15.14 Rechnung über die Vorauszahlungen (Gegenprüfung 17 Nr. 2)

Frage am Mietverhältnis mit Option, Stufe 1, vor der ersten Rechnung: **„Enthält Ihr Mietvertrag (oder ein Nachtrag) die
Angaben einer Rechnung: Ihre Steuernummer, eine Nummer, die monatlichen Beträge netto mit Umsatzsteuer?“** Ja · Nein · Weiß
ich nicht (mit Link auf eine Liste der Angaben des § 14 Abs. 4 UStG). Hilfetext (sechste Fassung): „Ja nur, wenn der Vertrag
die Umsatzsteuer als festen Betrag ausweist. Eine Klausel ‚zuzüglich Umsatzsteuer, sofern der Vermieter optiert‘ ist kein
Ausweis.“ (UStAE 14.1 Abs. 18 Satz 3: nicht „eindeutig, klar und unbedingt“, wenn der Vertrag offen lässt, ob versteuert
wird; BFH XI B 33/12 Rn. 12.) Bei „Ja“ setzt die Abrechnung Teilentgelte und Steuer
der Vorauszahlungen ab (§ 14 Abs. 5 Satz 2), bei „Nein“ weist sie das Entgelt des ganzen Zeitraums mit Steuer aus und zieht
die Vorauszahlungen nur als Zahlung ab (2.3). „Weiß ich nicht“ ist keine Antwort, mit der Mietfuchs eine Rechnung ausstellt:
Beide Wege können falsch sein (fehlende Rechnung für die Vorsteuer oder doppelter Ausweis nach § 14c Abs. 1); die
Rechnung wartet (6.3 Nr. 2) mit dem Satz „Bitte sehen Sie im Mietvertrag nach oder fragen Sie Ihren Steuerberater.“ Ab
Stufe 2 gibt es die Dauerrechnung aus Mietfuchs (15.9); mit ihr ist die Antwort ab ihrem Datum „Ja“, soweit sie nach 15.9
zulässig ist.

**Dritter Weg bei „Ja“: Restrechnung** (sechste Fassung; UStAE 14.8 Abs. 11; [BMF-E24] Rn. 48). Statt der Endrechnung mit
Absetzung darf die Rechnung nur das restliche Entgelt und die Steuer darauf ausweisen, ohne Angabe der Vorauszahlungen
(C5r). Die Betriebskostenabrechnung muss die Vorauszahlungen aber zivilrechtlich nennen, und ein Druck neben der E-Rechnung
ist nur als inhaltlich identisches Mehrstück unschädlich (UStAE 14c.1 Abs. 4a; 2.4). Eine Restrechnung ist deshalb ein
**eigenes** Dokument neben der Abrechnung, und bei einem Guthaben gibt es kein restliches Entgelt, über das sie gehen
könnte (Auslegung). **Stufe 1 bietet sie nicht an**: Die Endrechnung mit BT-113 und BT-22 ist bis 30.06.2030 geduldet
([BMF-E26] Rn. 3) und deckt Guthaben und Nachzahlung gleich ab. Die Restrechnung kommt mit Stufe 3 als Wahl am
Mietverhältnis, nur bei Nachzahlung. Falsch herum (Endrechnung ohne Absetzung trotz Rechnungen) entsteht ein Mehrbetrag nach
§ 14c Abs. 1, heilbar durch eine berichtigte Endrechnung (UStAE 14.8 Abs. 10); deshalb bleibt „Weiß ich nicht“ ohne
Rechnung. Golden C bekommt beide
Varianten (C1 wie bisher mit Absetzung; C1b ohne: Rechnung über 2.300,00 netto + 437,00 Steuer, bezahlt 2.856,00 brutto,
Guthaben 119,00 brutto; derselbe Saldo, andere Steuerangaben).

### 15.15 Positionen nur für Gewerbe (Gegenprüfung 17 Nr. 8)

Beim Gewerbe binden weder § 556 Abs. 1 BGB noch die Betriebskostenverordnung (§ 578 BGB); umlegbar ist, was vereinbart ist,
auch Verwaltung oder Instandhaltung, und ohne § 556a gibt es keinen gesetzlichen Flächenschlüssel. Mietfuchs braucht dafür
keinen neuen Schlüssel: Eine Position mit Teilnehmern nur Gewerbeeinheiten (heute schon möglich) und der Kostenart
„Sonstige, nur Gewerbe laut Vertrag“ (neu, Stufe 1) wird nur auf sie umgelegt; ihre Vorsteuer ist direkt zugeordnet (15.3);
sie steht in der Rechnung des Gewerbemieters wie jede Position und nie in der Abrechnung eines Wohnungsmieters. Die Hinweise
zur Umlagefähigkeit nach BetrKV (#258) entfallen für Gewerbeeinheiten und sagen stattdessen „nach Ihrem Vertrag“. Fall C
bekommt eine solche Position (C5: Verwaltungskosten 1.190,00, darin 190,00, nur Laden; Laden netto + 1.000,00, Steuer + 190,00).
Dass das Verwalterhonorar bei der Geschäftsraummiete umlagefähig ist, wenn vereinbart, belegt BGH XII ZR 22/07 Rn. 16
(Original, 05.12.2026).

### 15.16 Ende der Umsatzsteuer: Rücknahme oder Wegfall (Gegenprüfung 17 Nr. 1, fünfte Fassung)

Endet die Umsatzsteuer eines Mietverhältnisses, während für die Zeit danach schon Rechnungen mit Steuer bestehen (Abrechnung,
Dauerrechnung, getrennte Heizkostenabrechnung), hängt die Berichtigung am Grund (§ 14c Abs. 1 UStG, gelesen 05.12.2026; 2.3):

| Grund (Frage 11) | Recht | Mietfuchs | Stufe |
| --- | --- | --- | --- |
| Voraussetzungen beim Mieter fallen weg (Arztpraxis, Kleinunternehmer, vorsteuerschädliche Nutzung über 5 %) | Option ab dann unwirksam, ausgewiesene Steuer ist unrichtig (Abs. 1 Satz 1), Berichtigung nach § 17 ohne Zustimmung (Satz 2) | `endReason: 'usageLeft'`; `vat.option-refused`; Berichtigung (Art `K`) sofort angeboten, Minderung im Zeitraum der Berichtigung | 1 |
| Vermieter nimmt die Option zurück | Abs. 1 Satz 3 mit Abs. 2 Sätze 3 bis 5: Gefährdung beseitigt (Mieter hat keine Vorsteuer abgezogen oder sie zurückgezahlt), schriftlicher Antrag, Zustimmung; Berichtigung im Zeitraum, in dem die Voraussetzungen eingetreten sind | `endReason: 'withdrawn'`; `vat.option-withdrawn` mit Betrag und den drei Schritten; Berichtigung gesperrt bis `consentOn`; Mietfuchs stellt keinen Antrag und schreibt keinen Brief an das Finanzamt | 1 |
| Mietverhältnis endet | keine Berichtigung; Steuer bis zum Ende richtig | `endReason: 'contractEnd'` | 1 |

Ohne Rechnungen für die Zeit nach dem Ende wird nichts gefragt (die Steuer ist nie ausgewiesen worden). Die Steuerseite (Stufe
2) rechnet die Minderung erst im Zeitraum der Berichtigung bzw. der Zustimmung, nie im Monat des Endes. Golden G4 und G4b
(Abschnitt 3). Abgrenzung: Der Kleinunternehmer, der Steuer ausweist, ist der Fall des § 14c Abs. 2 (unberechtigter Ausweis,
ebenfalls nur mit Zustimmung); Mietfuchs lässt ihn nicht entstehen (5.3), nennt ihn aber im selben Lexikoneintrag.

## 16. Schnittstellen zu 0.22 „Wartung in voller Ausprägung“ (#801, #802, #192)

### 16.1 Dokumentenablage: eine Ablage für Verträge und ausgestellte Rechnungen

Zusage in #802: Dokumente an Mietverhältnis, Wohnung oder Objekt, mit Art und Datum, im Steuer-ZIP. Der Plan braucht dieselbe
Ablage für den Mietvertrag (Anlage der Dauerrechnung, 15.9) und für ausgestellte Rechnungen samt E-Rechnung (8). **Eine
Tabelle, nicht zwei**. Wer zuerst baut (0.22 oder Stufe 1), legt sie mit allen Spalten an; der andere ergänzt nur Arten:

| Spalte | Inhalt |
| --- | --- |
| `id`, `property_id`, `unit_id` (nullable), `tenancy_id` (nullable) | Bezug, mindestens das Objekt |
| `kind` | feste Werte mit CHECK: `mietvertrag`, `nachtrag`, `kuendigung`, `stellplatzvertrag`, `uebergabeprotokoll`, `schreiben`, `sonstiges` (0.22); `rechnung`, `e-rechnung`, `dauerrechnung` (USt) |
| `date`, `title`, `file`, `mime_type`, `sha256` | Datei liegt wie Belege unter `uploads/`, Fingerabdruck für das Archiv |
| `issued_invoice_number` (nullable) | Verbindung zu `issued_invoices` (5.6); das Archiv behält „nur anfügen“ |
| `locked_until` (nullable) | bei ausgestellten Rechnungen Ende des achten Jahres nach dem Ausstellungsjahr (§ 14b Abs. 1 UStG); bis dahin nicht löschbar und nicht änderbar |

Folgen: Backup und Wiederherstellen nehmen die Dateien mit (wie Belege, server/src/db/CLAUDE.md); Rücksprung im Verlauf und
„Vorversion wiederherstellen“ entfernen gesperrte Einträge nie (wie das Archiv, 6.3); das Steuer-ZIP bekommt die Ordner
„Verträge“ (#802) und „Ausgestellte Rechnungen“; die Mieter-Akte (#192) zeigt beides am Mietverhältnis. Acht Jahre gelten
auch für **erhaltene** Rechnungen (§ 14b Abs. 1 Satz 1: „sowie alle Rechnungen, die er erhalten … hat, acht Jahre
aufzubewahren“, gelesen 05.12.2026; Gegenprüfung 17 Nr. 16): Ein Beleg an einer Position, aus der Vorsteuer abgezogen wurde,
bekommt ab Stufe 2 dieselbe Löschsperre (`locked_until`), mit dem Satz beim Löschen; wer sie nicht aufbewahrt, handelt nach
§ 26a Abs. 2 Nr. 2 UStG ordnungswidrig. Die Frist läuft nicht ab, „soweit und solange die Unterlagen für Steuern von Bedeutung
sind, für welche die Festsetzungsfrist noch nicht abgelaufen ist“ (§ 147 Abs. 3 Satz 5 AO, über § 14b Abs. 1 Satz 3); diese
Ablaufhemmung kann Mietfuchs nicht berechnen, das Lexikon nennt sie. Kommt 0.22 zuerst,
speichert Stufe 1 ihre Rechnungen dort; kommt Stufe 1 zuerst, liefert sie die Tabelle mit den Arten aus 0.22 schon in der
CHECK-Liste, damit 0.22 keine Migration der Liste braucht.

### 16.2 Schlüssel „nach Anzahl der Geräte“ und Vorwegabzug

- Der neue Schlüssel ist ein Verteilschlüssel wie jeder andere: Die Position wird brutto nach Gerätezahl verteilt, die
  enthaltene Steuer innerhalb der Anteile (`distributeWithinShares`, 6.1); kein Sonderweg für die Umsatzsteuer.
- Mit Vorwegabzug (Stufe 2) gilt die Reihenfolge: erst der vorab zugeordnete Betrag an das Gewerbe, dann der Rest nach dem
  Schlüssel der Position über alle Einheiten (2.11), auch nach Gerätezahl; Geräte im Laden zählen mit, wenn sie
  eingetragen sind.
- Die **Vorsteuer** einer Wartung folgt nicht der Gerätezahl, sondern 15.3 (eine Einheit direkt, sonst Nutzfläche); ob der
  Umlageanteil genügt, bleibt offen (2.10 Nr. 2).
- Erledigte Arbeiten (0.22 A4) verweisen auf die Kostenposition; das Rechnungsdatum steht an der Position (`invoiceDate`), das
  Datum der Arbeit an der Arbeit; nichts doppelt. Eine Arbeit eines im Ausland ansässigen Handwerkers trägt den Hinweis
  `vat.reverse-charge` (15.1).

### 16.3 Fristen und iCal

Der iCal-Export aus 0.22 liest nur „Demnächst fällig“ (server/src/upcomingDeadlines.ts), keine zweite Regel. Die
Umsatzsteuer liefert dort: `vat.invoice-due` (Rechnung binnen sechs Monaten, § 14 Abs. 2 Satz 2), `vat.option-unconfirmed`
(Bestätigung des Jahres), `vat.invoice-renew` (neue Dauerrechnung), Voranmeldung je Zeitraum am zehnten Tag (§ 18 Abs. 1;
mit Fristverlängerung einen Monat später), Sondervorauszahlung bis 10.02. (`vat.special-prepayment`, §§ 47, 48 Abs. 2 UStDV), Erklärungen bis 31.07. des Folgejahres bzw. mit Berater bis Ende Februar des
zweiten Folgejahres (§ 149 Abs. 2, 3 AO, nur als Erinnerung mit der Wahl „mit Berater“). Jede Frist hat eine feste Kennung aus
Art, Bezug und Datum, damit ein abonnierter Kalender keine Doppel bekommt.

### 16.4 Einheit: Art und Ausstattung

`Unit.kind` (Stufe 1, Tabelle `unit_kind_changes`) und die Ausstattung je Einheit (0.22) sind getrennte Tabellen; Konflikte
gibt es nur in Migrationsnummern. Die Art hilft 0.22: Prüfpflichten für Wohnungen (etwa Rauchwarnmelder nach
Landesbauordnung) hängen an der Art „Wohnung“; ohne gewählte Art gilt die heutige Vermutung (5.2).

## 17. Vierte Fassung: Änderungen und Gegenprüfung

| Punkt | Umgang |
| --- | --- |
| Termin der E-Rechnung | 0.1: Wortlaut § 27 Abs. 38 tragend, Duldung bis 30.06.2027 nur Ausweg im Lexikon |
| Stufen | 0.2, 0.3; Vorgabe „keine Teilstufe“ ersetzt durch die Stufenregel |
| Abgleich mit `main` | 0.4, 6.4 mit Funktionen, Stellen 12, 33, 56, 63 bis 72 |
| Widerspruch Abschnitt 8 (ZIP mit PDF ohne PDF-Erzeugung) | aufgelöst: XML plus lesbare PDF aus demselben Modell mit pdf-lib, kein hybrides PDF (8) |
| #773 veröffentlicht | 5.8: Spalten am Ende, `Kosten (EUR)` behält die Bedeutung; JSON `version` 2 wegen der Saldoformel |
| BGH XII ZR 29/24 | Volltext gelesen: Rn. 19, Leitsätze 1 bis 3, Rn. 22, 31; offene Frage 11 erledigt |
| Vorwegabzug | VIII ZR 78/05 in der Fassung von lexetius (nicht im Original, 17.3); VIII ZR 1/06 durch VIII ZR 93/15 aufgegeben (2.11) |
| § 18 Abs. 2 Satz 6 | richtiggestellt (2.8), offene Frage 8 erledigt |
| § 15 Abs. 4 Satz 4 | Nutzflächen aus dem Gesetz (2.6, 15.3) |
| Gemeindegebühren ab 2027 | § 27 Abs. 22a, § 2b: Frage statt stiller Voreinstellung (6.1, 15.1) |
| Stellplatz an Unternehmen | E-Rechnung, Frage 4 (15.13) |
| Praxisfälle | 15.1 bis 15.13 |
| Schnittstellen 0.22 | 16 |
| Widersprüche zwischen alten und neuen Abschnitten | in der vierten Fassung nur über eine Rangfolge geregelt; in der fünften an jeder Stelle aufgelöst (17.2 Nr. 13), keine Rangfolge mehr nötig |

### 17.1 Unabhängige Gegenprüfung der vierten Fassung (04.12.2026)

Ein Prüfer mit frischem Kontext bekam nur den Plan und die Quellen und las selbst: UStG §§ 4, 9, 13, 14, 14a, 14b, 14c, 15,
17, 18, 19, 26a, 27, Anlage 2; UStDV §§ 33, 34a, 46, 47; AO § 149; BGB §§ 556, 578; [BMF-E26]; [BMF-FAQ]; BGH XII ZR 29/24,
VIII ZR 78/05, VIII ZR 93/15 im Volltext; den UStAE nicht. Bestätigt: Lesart von § 27 Abs. 38 Nr. 1, 2 (Termin), § 33
Satz 4 und § 34a UStDV, § 19 Abs. 1 bis 3, § 18 Abs. 2, § 15 Abs. 4 Satz 4, § 14b, § 149 AO, [BMF-E26] Rn. 2, 3, 19 bis 28,
BGH XII ZR 29/24 Leitsätze und Rn., § 578 BGB, Zahlen von Fall C1. Befunde und Umgang:

| Nr. | Stufe | Befund | Umgang |
| --- | --- | --- | --- |
| 1 | MUSS | Rücknahme der Option: § 14c Abs. 1 Satz 3 verweist auf Abs. 2 Sätze 3 bis 5 (Antrag, Zustimmung), nicht „nach § 17 ohne Zustimmung“ | übernommen, 2.3 |
| 2 | MUSS | Vorauszahlungen mit Steuer nur absetzen, wenn über sie Rechnungen bestehen (§ 14 Abs. 5 Satz 2); Dauerrechnung erst Stufe 2 | übernommen: Frage 15.14 in Stufe 1, zwei Rechenwege, Golden C1b |
| 3 | SOLL | Zeitraum der Nachzahlung steht in § 17 Abs. 1 Satz 8, § 18 Abs. 1 Satz 3 | übernommen, 2.3, 2.10 Nr. 1, 15.4 |
| 4 | SOLL | FAQ-Duldung bindet die Verwaltung gegenüber beiden Seiten | übernommen, 0.1 (Termin unverändert) |
| 5 | SOLL | verspätete Rechnung ist Ordnungswidrigkeit (§ 26a Abs. 2 Nr. 1) | übernommen, 0.1, `vat.invoice-due` |
| 6 | SOLL | Gebühren: Aussteller entscheidet, nicht Kostenart; Widerruf; Bescheid bis 2030 sonstige Rechnung | übernommen, 6.1, 15.1 |
| 7 | SOLL | „Entsprechendes gilt für einen Vorwegabzug“ steht in den Gründen von VIII ZR 93/15, nicht im Leitsatz; dort materieller Fehler | übernommen, 2.11 |
| 8 | SOLL | Gewerbe: Positionen nur für Gewerbe (Verwaltung, Instandhaltung) fehlen | übernommen, 15.15, Fall C5 |
| 9 | SOLL | Sondervorauszahlung § 47 UStDV fehlt | übernommen, 2.8, 15.4, 16.3 (Wortlaut § 47 in der vierten Fassung nur über den Prüfer; in der fünften selbst gelesen, 17.2) |
| 10 | SOLL | § 18 Abs. 2 Satz 4: erste Option eines Vermieters ist kein Beginn der Tätigkeit | übernommen, 2.8 |
| 11 | SOLL | § 34a UStDV verlangt mehr als den Hinweis; Rechnungspflicht gilt auch für Kleinunternehmer | übernommen, 15.10 |
| 12 | SOLL | Kleinbetragsgrenze am Gesamtbetrag, nicht am Saldo | übernommen, 2.3 |
| 13 | SOLL | Widersprüche zwischen alten und neuen Abschnitten | vierte Fassung: Rangfolge, Stellen in 1, 11, 14 berichtigt; fünfte Fassung: an jeder Stelle aufgelöst (17.2) |
| 14 | KANN | 5.8: JSON und CSV ungleich begründet | übernommen: beide als angekündigte Erweiterung der Bedeutung, JSON mit `version` 2, CSV mit Doku und Changelog |
| 15 | KANN | Stellplatz an juristische Person ohne Unternehmen (Nr. 2), Inlandsbedingung | übernommen, 15.13, Frage 4 mit drei Antworten |
| 16 | KANN | acht Jahre auch für erhaltene Rechnungen | übernommen, 16.1 |
| 17 | KANN | Voranmeldungen 2027 und Statuswechsel § 19 vor Stufe 2 | übernommen, Lexikon in Stufe 0 (0.1) |

Nicht gelesen vom Prüfer und von dieser Fassung: der UStAE in der Fassung vom 13.11.2026 (Fundstellen 14.1, 14.5, 14.8,
15.2a, 17.1 stammen aus der dritten Fassung), BGH XII ZR 6/20 im Volltext, die Spezifikation EN 16931/XRechnung (BR-CO-16).
Vor Stufe 1 zu lesen. Nachtrag sechste Fassung: UStAE im Original, Stand 13.11.2026, und BGH XII ZR 6/20 im Original
gelesen am 05.12.2026 (17.3); offen bleibt EN 16931/XRechnung (BR-CO-16).

### 17.2 Fünfte Fassung (05.12.2026): Befunde der Rechtsprüfung nachgelesen und durchgezogen

Die Rechtsprüfung vom 04.12.2026 hat einen Stand der vierten Fassung gelesen, bevor 17.1 dazukam; die vierte Fassung hatte
alle 17 Befunde schon übernommen, vielfach aber nur im Rechtsteil und gestützt auf das Zitat des Prüfers. Die fünfte Fassung
hat jede Rechtsaussage selbst an der Quelle gelesen (05.12.2026) und die Folgen in Bedienung, Datenmodell, Hinweise, Fälle und
Stufen gezogen.

Selbst gelesen: UStG § 14 Abs. 1, 2, 5, § 14b Abs. 1, § 14c Abs. 1, 2, § 17 Abs. 1, § 18 Abs. 1, 2, 2a, § 19 Abs. 1, § 26a,
§ 27 Abs. 22, 22a (gesetze-im-internet.de); UStDV §§ 33, 34a, 46, 47, 48; AO § 147 Abs. 3; BGB § 578; BGH VIII ZR 93/15 im
Volltext (lexetius.com/2016,65) und VIII ZR 78/05 Rn. 22, 26 (lexetius.com/2006,325; nicht im Original, 17.3); [BMF-FAQ] Fragen 2, 11, 12b (Stand
30.11.2026; die Seite antwortete direkt mit 503, gelesen über einen Abruf mit Wiedergabe der Stellen); [BMF-E25] im Volltext
der PDF des BMF (UStAE 14.1 Abs. 11, 12, 14 in dieser Fassung). Nicht gelesen: UStAE in der Fassung vom 13.11.2026, BGH XII ZR
6/20, EN 16931/XRechnung (BR-CO-16); weiter vor Stufe 1. Nachtrag sechste Fassung: UStAE Original, Stand
13.11.2026, und XII ZR 6/20 Original, gelesen 05.12.2026 (17.3); EN 16931 bleibt vor Stufe 1 zu lesen.

| Nr. | Befund | Quelle sagt | Umgang in der fünften Fassung |
| --- | --- | --- | --- |
| 1 | MUSS: Rücknahme der Option braucht Antrag und Zustimmung | bestätigt (§ 14c Abs. 1 Satz 3, Abs. 2 Sätze 3 bis 5) | 2.2, 2.3 mit Wortlaut; neu 15.16 (Tabelle der drei Gründe), Frage 11 und Dialog in Abschnitt 4, `endReason`/`consentOn` in 5.2, Sperre der Berichtigung in 5.6 und 6.3 Nr. 2, Hinweis `vat.option-withdrawn` (6.6), Fälle G4 und G4b, Stufe 0 (Lexikon) und Stufe 1 (0.2 Nr. 2, 8, 10) |
| 2 | MUSS: Steuer der Vorauszahlungen nur absetzen, wenn Rechnungen über sie bestehen | bestätigt (§ 14 Abs. 5 Satz 2) | Frage 10 in Abschnitt 4 (vorher nur in 15.14), Staffel `tenancy_prepayment_invoiced` (5.2), `charge.prepayment.invoiced` (5.5), 6.1 Nr. 5, 6.3 Nr. 2 mit `vat.prepayment-invoice-unknown`, Druck („Was wo steht“), Pflichtfelder in 8 (BT-22 nur mit Rechnungen), Fall C1b in Abschnitt 3 (vorher nur in 15.14), Stufe 1 Nr. 2 |
| 3 | SOLL: Zeitraum der Nachzahlung steht im Gesetz | bestätigt (§ 17 Abs. 1 Satz 8, § 18 Abs. 1 Satz 3) | war in 2.3, 2.10, 15.4; Tabelle 2.9 und Abschnitt 11 nachgezogen (dort stand noch „offen“) |
| 4 | SOLL: Duldung bindet die Verwaltung gegenüber beiden Seiten | bestätigt, mit Abweichung: der Satz „Solange eine sonstige Rechnung …“ steht in Frage 2, nicht in Frage 11 | 0.1 mit richtiger Frage und Wortlaut von Frage 11 |
| 5 | SOLL: verspätete Rechnung ist Ordnungswidrigkeit | bestätigt (§ 26a Abs. 2 Nr. 1, „vorsätzlich oder leichtfertig“, bis 5.000 €) | war in 0.1; jetzt auch im Text von `vat.invoice-due` (6.6), im Lexikon der Stufe 0 und in Tabelle 2.9 |
| 6 | SOLL: Gebühren hängen am Aussteller | bestätigt (§ 27 Abs. 22a: „nicht widerrufen“) | war in 6.1 und 15.1; Widerspruch in Abschnitt 4 („keine“ bei Gemeindegebühren bis 2026 vorbelegt) und in 6.6 (`vat.municipal-ask` nur ab 2027) aufgelöst |
| 7 | SOLL: „Entsprechendes gilt …“ in den Gründen, Abs. [15] besserer Beleg | bestätigt; VIII ZR 78/05 Rn. 26 betrifft die Fälligkeit | 2.11 belegt „nur materieller Fehler“ mit 93/15 Abs. [15] statt 78/05 Rn. 26; Tabelle 2.9 und Quellenliste auf Volltext |
| 8 | SOLL: Positionen nur für Gewerbe fehlen | bestätigt (§ 578 BGB ohne §§ 556, 556a) | 15.15 war da; Fall C5 mit Zahlen jetzt in Abschnitt 3 (vorher nur angekündigt), nachgerechnet: Laden 3.927,00 brutto, Nachzahlung 1.071,00 |
| 9 | SOLL: Sondervorauszahlung fehlt | bestätigt (§ 47 Abs. 1 UStDV), ergänzt um § 48 Abs. 2, 3, 4 (Zahlung bis zur ersten Voranmeldung, Festsetzung, Anrechnung im letzten Zeitraum) | 2.8, 15.4, 16.3 am eigenen Lesen; Folgefrage zu Frage 8; `vat.special-prepayment`; Stufe 2 |
| 10 | SOLL: erste Option ist kein Beginn der Tätigkeit | Wortlaut bestätigt (§ 18 Abs. 2 Satz 4); Anwendung auf den Vermieter ist Auslegung und so gekennzeichnet | 2.8; jetzt auch Frage 8 in Abschnitt 4 und 15.4 (dort stand Satz 4 noch ohne Bedingung) |
| 11 | SOLL: § 34a UStDV, Rechnungspflicht des Kleinunternehmers | bestätigt (§ 34a Nr. 1 bis 5; § 14 Abs. 2 Satz 2 nimmt nur § 4 Nr. 8 bis 29 aus) | 2.3 mit allen Angaben; Fall A2 in Abschnitt 3; Frage 4 am Stellplatz auch beim Kleinunternehmer; 15.10; Stufe 2 |
| 12 | SOLL: Kleinbetragsgrenze am Gesamtbetrag | bestätigt (§ 33 Satz 1) | war in 2.3; jetzt auch in 8 („Wann“: Gesamtbetrag BT-112) |
| 13 | SOLL: Widersprüche zwischen Abschnitten | Formatzitate: **beide richtig**, sie belegen verschiedene Sätze (14.1 Abs. 11 Satz 3 „EN 16931 immer zulässig“, Abs. 14 Satz 4 ZUGFeRD; auch Abs. 11 Satz 9 und Abs. 12 Satz 5 in 8 stimmen) | aufgelöst: Sammelzweige in 0.2, 9, 12 einheitlich `feat/umsatzsteuer-1` usw.; Merge-Regel in 9 durch die der Stufen ersetzt; Anlage V in 1 mit Zeile 83; 1 und 11 waren schon richtig; 13 und 14 (Sammelzweig, L1, L3, U3) mit dem späteren Stand; 2.4 mit genauer Fundstelle je Format; Rangfolge in 17 entfällt |
| 14 | KANN: JSON und CSV ungleich begründet | (Doku-Regel in docs/daten-backup.md gelesen) | 5.8 mit einer Regel für beide: Bedeutung schließt Rechenbeziehungen ein; JSON bricht `balance = prepayment − totalShare`, also `version` 2; CSV behält `Ergebnis = Vorauszahlungen − Kosten`, also additiv (vierte Fassung nannte beides „Erweiterung der Bedeutung“ und widersprach sich in Nr. 1 und Nr. 4) |
| 15 | KANN: juristische Person, Inlandsbedingung | bestätigt (§ 14 Abs. 2 Satz 2 Nr. 1 Halbsatz 2, Nr. 2) | 15.13 war da; Frage 4 in Abschnitt 4 jetzt tatsächlich mit drei Antworten und Tabelle; 8 („Wann“), `vat.parking-business` |
| 16 | KANN: acht Jahre auch für erhaltene Rechnungen | bestätigt (§ 14b Abs. 1 Sätze 1, 3; § 147 Abs. 3 Satz 5 AO; Verstoß nach § 26a Abs. 2 Nr. 2) | 16.1 mit Wortlaut; Stelle 67; Stufe 2 (Vorsteuer wird erst dort abgezogen) |
| 17 | KANN: Voranmeldung 2027 und § 19-Wechsel vor Stufe 2 | bestätigt (§ 18 Abs. 1 Satz 1, § 19 Abs. 1 Satz 1) | war in 0.1; jetzt auch in der Liste der Stufe 0 (0.2) |


### 17.3 Sechste Fassung (06.12.2026): Quellen im Original

Am 05.12.2026 im Original gelesen (amtliches Rechtsprechungsportal des Bundes NeuRIS, EUR-Lex, BMF-PDF,
gesetze-im-internet.de, Bundesrat): BGH XII ZR 6/20, XII ZR 22/07, VIII ZR 93/15 (amtliche Rn.), VIII ZR 45/10, VIII ZR 118/11,
VIII ZR 79/16; BFH XI B 33/12, XI R 4/17; EuGH C-42/14, C-173/88; UStAE 13.1, 13.4, 13.5, 14.1, 14.5 Abs. 17, 14.8, 17.1 Abs. 1
bis 4 (Stand 13.11.2026); [BMF-E25], [BMF-E26]; JStG 2026 (BR-Drs. 693/26, Art. 13 bis 17, 35); UStG §§ 14, 17, 19, 26a, 27
Abs. 38. Nur als textgleiche Kopie (BMF-Adressen lieferten 404): [BMF-E24], [BMF-2020], [BMF-2020b]. Weiter **nicht belegt**
und von nichts in Stufe 1 vorausgesetzt: Anlage V 2026 mit Anleitung (Stufe 2; `anlageVLines(2026)` bleibt `null`), BGH
VIII ZR 78/05 und VIII ZR 251/05 im amtlichen Text, EuGH C-332/14.

| Nr. | Quelle sagt | Geändert |
| --- | --- | --- |
| 1 | **Nachzahlung**: UStAE 17.1 Abs. 2 Satz 4 „Dies gilt entsprechend für den Fall der nachträglichen Erhöhung des Entgelts (vgl. … XI R 4/17)“, also Zeitraum der tatsächlichen Zahlung wie beim Guthaben (Satz 3); XI R 4/17 Rn. 31. Der Satz „Eine Nachzahlung ist eine nachträgliche Erhöhung“ der fünften Fassung steht dort nicht | Voreinstellung jetzt Zahlung bzw. Verrechnung statt Datum der Abrechnung, Soll und Ist gleich, Raten anteilig: 2.3, 2.9, 2.10 Nr. 1, 15.4, Fall C5 (April 2027, Teilzahlung 79,83) |
| 2 | **Dauerrechnung**: ohne E-Rechnung nur „zulässigerweise als sonstige Rechnung erteilte“ (UStAE 14.1 Abs. 19 Satz 4), also vor 2027 ([BMF-E24] Rn. 46) oder 2027 nach § 27 Abs. 38 Nr. 2; bei E-Rechnungspflicht zum Vertrag eine berichtigende E-Rechnung (14.1 Abs. 17 Satz 4) | 0.1 (neue Zeile ab 01.01.2027), 2.3, 2.4, 2.9, 15.9 mit Folgen je Stufe, `vat.invoice-renew` (6.6). Stufe 1: keine Dauerrechnung, Hilfetext der Frage 15.14; Stufe 2: Papier an Unternehmer nur mit Bestätigung ≤ 800.000 € und nur für 2027; Stufe 3: Ersatz für Umsätze ab 2028 |
| 3 | **Ausweis im Vertrag** nur unbedingt (UStAE 14.1 Abs. 18 Satz 3; XI B 33/12 Rn. 12); **Restrechnung** als dritter Weg (14.8 Abs. 11; [BMF-E24] Rn. 48); falsche Endrechnung: 14.8 Abs. 10 | 2.3, 2.9, 15.14 (Hilfetext, Restrechnung erst Stufe 3, nur bei Nachzahlung; Fall C5r) |
| 4 | **XII ZR 6/20**: Rn. 9 ist die Auslegung des Landgerichts, der BGH hält sie nur für „revisionsrechtlich nicht zu beanstanden“ (Leitsatz, Rn. 17 bis 21); Rn. 15: einheitliche Leistung, auch unter C-42/14 | 2.2 (Rn. 15 ergänzt), 2.3 (keine Regel, Mietfuchs fragt weiter), 2.9, 2.10 Nr. 5 |
| 5 | **Gewerbe, XII ZR 22/07**: angemessene Frist, regelmäßig zwölf Monate; keine Ausschlussfrist; danach Zurückbehalt der Vorauszahlungen, Nachforderung bleibt (Leitsätze 1, 2, Rn. 38, 39); Verwalterhonorar umlagefähig (Rn. 16) | 0.1, 0.2 Nr. 1, 2.9, Stelle 35 (Text des Hinweises, keine Sperre), 15.15 |
| 6 | **Vorwegabzug**: VIII ZR 93/15 amtlich Rn. 13 und 19 (lexetius [15], [21]); VIII ZR 45/10 Leitsatz 3, Rn. 22: Darlegungslast beim Mieter; VIII ZR 79/16: kein Vorwegabzug bei der Grundsteuer; VIII ZR 78/05 nicht im Portal | 0 (Quellen), 2.9, 2.11, Abschnitt 4 (keine Frage bei Grundsteuer), 17; VIII ZR 78/05 überall „nicht im Original“ |
| 7 | **C-173/88**: nur derselbe Gebäudekomplex, Vermieter und Mieter (Rn. 16); „unmittelbare Nähe“ nur UStAE 4.12.2 Abs. 3; C-42/14 Rn. 45 bestätigt | 2.1, 2.2, 2.9, 2.10 Nr. 4, 5 |
| 8 | **JStG 2026**: vom Bundestag beschlossen, Bundesrat bis 18.12.2026; keine Änderung an §§ 14, 19, 27 Abs. 38, 18 Abs. 2 | Quelle [JStG26], 2.9, 2.10 Nr. 8: nach der Verkündung, vor dem Merge von Stufe 1, prüfen |
| 9 | **Quellenvermerke** | Abschnitt 2 (UStAE, BMF-E26, BGH, BFH, EuGH), 2.9, 17, 17.1, 17.2 auf „Original“ mit Datum bzw. „nicht im Original“ |

### 17.4 Siebte Fassung (06.12.2026): Durchsicht des Umsetzungsplans

Eine unabhängige Durchsicht des Umsetzungsplans (docs/superpowers/plans/2026-12-06-umsatzsteuer-stufe-0-1.md) fand Stellen,
an denen die Spezifikation selbst nachgezogen werden musste. Was nur den Plan betrifft (Tabellen, Tests, PR-Schnitt), steht dort.

| Nr. | Befund | Umgang in der Spezifikation |
| --- | --- | --- |
| 1 | Rundung in 6.1 Nr. 3 kann eine negative zugeordnete Vorsteuer ergeben (101 Cent, f = 1/2: 51 + 51) | 6.1 Nr. 3 neu: steuerpflichtig brutto gerundet, steuerfrei als Rest, Vorsteuer begrenzt, Netto als Rest, je Satz mit Restcent-Verfahren; G1 unverändert |
| 2 | `onTop` `no`/`unknown` und nicht bestätigter Umstieg hatten keinen Rechenweg in der Abrechnung | 6.1 Nr. 3a (herausrechnen, [BGH-29/24] Leitsatz 1, UStAE 10.1 Abs. 3 Satz 4), Fall C6 mit Zahlen, 6.6 `vat.not-agreed` |
| 3 | Absetzung der Vorauszahlungen auch für nicht gezahlte Monate | 6.1 Nr. 5: nur vereinnahmte (§ 14 Abs. 5 Satz 2), Hinweis `vat.prepayment-unpaid` (6.6) |
| 4 | Wiederöffnen nach Rücknahme der Option gesperrt, obwohl 6.3 Nr. 2 nur die Berichtigung sperrt | G4, 5.6 und 6.6: Wiederöffnen erlaubt, keine Berichtigung `K` für diesen Mieter bis zur Zustimmung, alte Rechnung bleibt maßgeblich |
| 5 | Art der Einheit „Wohnung“ als Voreinstellung bei neuen Einheiten verschiebt die Vermutung (Garage, außerhalb der Heizung) | Abschnitt 4 und Tabelle der Fragen: keine Voreinstellung |
