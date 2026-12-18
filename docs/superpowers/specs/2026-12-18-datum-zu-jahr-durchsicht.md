# Durchsicht: aus einem Datum wird ein Jahr, danach wird ein Zeitraum geraten

Stand 18.12.2026, Zweig `fix/datum-zu-jahr`. Issue: [#985](https://github.com/speedone/mietfuchs/issues/985), Anlass
[#983](https://github.com/speedone/mietfuchs/issues/983) (Fix in 501432c5: Leistungszeitraum an der Auswertung,
`periodOfService`).

## Vorgehen

Gesucht in `server/src`, `shared/` und `client/src` (ohne Tests) nach `.slice(0, 4)` (255 Stellen), `getUTCFullYear`,
`periodForYear`, `periodKeyOfYear`, `periodsBetween(rules, \`${year}-01-01\``, `calendarYearPeriod(`, `periodContaining(`
und `year` an Belegen und Auswertungen. Die meisten Stellen sind Anzeige (`TT.MM.JJJJ`), Monatsrechnung
(`JJJJ * 12 + MM`) oder ein Kalenderjahr, das fachlich ein Kalenderjahr ist (Steuer nach § 11 EStG, Mietkonto, Eichfrist,
Aufbewahrung, Rechtswerte je Jahr). Sie stehen unten nur zusammengefasst. Einzeln aufgeführt ist jede Stelle, an der aus
dem Jahr danach ein Abrechnungszeitraum, eine Heizperiode oder ein Steuerjahr wird.

Prüfszenarien mit abweichendem Rhythmus: Juli bis Juni (`startMonth: 7`), Oktober bis September (`startMonth: 10`, der
Zeitraum, der im Jahr beginnt, hat dort weniger Tage als der davor), August bis Juli mit Rumpf 01.08.–31.12.2026 und
Kalenderjahr ab 2027 (Fall aus #983).

**Zwei Bedeutungen von „Jahr“ an Belegen.** `assessments.requested_year` und das Jahresfeld der Oberfläche meinen das
Jahr, in dem der gewählte Zeitraum beginnt (`usePeriod().year = startYearOf(period.key)`; die Queue schickt es so mit).
`assessments.year`/`detected_year` sind das Kalenderjahr aus dem Beleg (Leistungsbeginn, sonst Rechnungsdatum).
**`uploads.year` wechselt die Bedeutung** (berichtigt nach der Durchsicht, S2): Beim Hochladen ist es das Jahr der Seite,
nach einer Auswertung setzt `rememberAssessment` (server/src/index.ts, `placeUpload(…, { year: record.assessment.year })`)
das Kalenderjahr des Belegs, solange keine Zeile gebucht ist; ein von Hand gesetztes Jahr ersetzt beides. Beim
Kalenderobjekt fallen alle zusammen, bei abweichendem Rhythmus nicht: Juli bis Juni, Seite 2025/2026, Rechnung vom
15.03.2026 steht nach der Auswertung unter 2026.

**Nur ein Leistungsbeginn bekannt** (K1): Ohne Ende speichert die Auswertung keinen Leistungszeitraum
(`serviceOfExtraction` nimmt nur beide), das Jahr der Auswertung kommt aus dem Beginn. Liegt das Rechnungsdatum im
selben Kalenderjahr, entscheidet das Rechnungsdatum über den Zeitraum (`invoiceDayOfAssessment`); sonst gilt die Regel
ohne Tag (gewählter Zeitraum, wenn er das Jahr berührt, sonst die größte Überschneidung).

## Funde

Urteile: **G** Fehler mit Geld- oder Datenfolge, **A** Fehler nur in der Anzeige, **OK** in Ordnung.

### Belegbuchung (Auswertung → Zeitraum)

1. **shared/assessment.ts:205 `bookingPeriod`, Zweig ohne (ganz enthaltenen) Leistungszeitraum.** Entscheidet, in welchen
   Abrechnungszeitraum eine Auswertung bucht: der gewählte, wenn er das Kalenderjahr `a.year` berührt, sonst der mit der
   größten Überschneidung des Jahres (`periodForYear`). Verloren geht der Tag, aus dem das Jahr stammt: das
   Rechnungsdatum steht an der Auswertung (`invoiceDate`), wird aber nur als Jahr gelesen.
   Szenario Oktober bis September: Gewählt ist 2025/2026 (01.10.2025–30.09.2026), Rechnung vom 15.11.2026 ohne
   Leistungszeitraum. Der gewählte Zeitraum berührt 2026, also wird **grün** in 2025/2026 gebucht, obwohl die Rechnung
   nach dessen Ende datiert; beim Kalenderobjekt wäre derselbe Fall (gewählt 2025, Rechnung 2026) gelb und ins Jahr der
   Rechnung gebucht. Zweites Szenario Juli bis Juni: Gewählt 2023/2024, Rechnung vom 15.03.2026 → `periodForYear(2026)`
   ergibt 2026/2027 (184 gegen 181 Tage), die Rechnung liegt aber in 2025/2026. Dieselbe Frage („welcher Zeitraum zu
   diesem Tag?“) beantwortet `periodContaining` überall sonst nach dem Tag.
   **Urteil G.** Behoben (siehe unten).

2. **server/src/db/assessments.ts:28 `requestedPeriodOf` und server/src/index.ts:4911 (`rememberAssessment`).** Bildet
   aus dem gewählten Jahr den gewählten Zeitraum mit `periodForYear` (größte Überschneidung) und verwirft den
   mitgeschickten Zeitraum, sobald der Beleg ein Jahr trägt. Der Eingang speichert jeden Beleg vor der Auswertung
   (`/api/upload` mit dem Jahr der Seite), der Beleg trägt also immer ein Jahr, und der Zeitraum der Seite geht immer
   verloren. Die Oberfläche meint mit dem Jahr aber den Zeitraum, der in ihm beginnt (`periodKeyOfYear`, Mappe des
   Ordners, `startYearOf`). Dieselbe Frage nach zwei Regeln: Für Startmonate August bis Dezember und jeden Rumpf, nach
   dem im selben Jahr ein neuer Zeitraum beginnt, ergeben sie verschiedene Zeiträume.
   Szenario #983 ohne Leistungszeitraum: Gewählt ist der Rumpf 01.08.–31.12.2026, Beleg im Eingang abgelegt (Jahr 2026),
   Rechnung vom 03.12.2026. Gespeichert wird als gewählter Zeitraum 2025/2026 (größte Überschneidung von 2026), und die
   Rechnung wird **grün** in 2025/2026 gebucht. Ebenso Oktober bis September: Seite 2026/2027, gewählt wird 2025/2026.
   **Urteil G.** Behoben (siehe unten).

3. **server/src/db/assessments.ts:155 `placeAssessment`.** Ein von Hand gesetztes „Jahr der Buchung“ wird über
   `requestedPeriodOf` zum gewählten Zeitraum. Die Auswahl der Oberfläche bietet Jahre an, in denen Zeiträume beginnen
   (`yearOptions` aus `startYearOf`). Folgt aus Fund 2 (gleiche Funktion). **Urteil G**, mit Fund 2 behoben.

4. **shared/assessment.ts:196 `serviceHomeOfAssessment`.** Zeitraum aus dem Leistungszeitraum, nur wenn dessen Beginn im
   Jahr der Auswertung liegt (sonst gilt ein von Hand geändertes Jahr). Wissen bleibt erhalten (#983). **OK.**

5. **server/src/assessment.ts:144 `detectedYear`.** Jahr aus Leistungsbeginn, sonst Rechnungsdatum. Das Jahr selbst ist
   eine Tatsache über den Beleg und wird so gespeichert; die Tage bleiben daneben stehen (`service_from`, `invoice_date`).
   Verloren geht nur ein Leistungsbeginn ohne Ende (`serviceOfExtraction` nimmt nur beide). **OK** (bewusste
   Entscheidung in #983); siehe „Nicht behoben“ 2.

6. **server/src/assessment.ts:323 `suggestLine`, Ampel „anderes Jahr“.** Vergleicht gewählten und Zielzeitraum. Wurde
   durch Fund 1 und 2 nie gelb, wenn das Rechnungsdatum außerhalb des gewählten Zeitraums lag, solange dieser das
   Kalenderjahr berührte. **Urteil G** (eine stille Buchung in einen falschen Zeitraum über „Alle grünen übernehmen“),
   mit Fund 1 behoben.

7. **shared/assessment.ts:217 `bookingTaxYear`.** Jahr der Zahlung aus dem Rechnungsdatum (`paymentYear`), nur bei einem
   Zeitraum über zwei Kalenderjahre. Nutzt den Tag. **OK.**

8. **Leistungszeitraum über zwei Abrechnungszeiträume** (`periodOfService` ergibt `null`, danach Fund 1). Siehe
   „Nicht behoben“ 1.

### Belege im Eingang und Ordner (Oberfläche)

9. **client/src/belegeView.ts:120 `periodKeyOfYear`**, benutzt in App.tsx:482 („Von Hand erfassen“), Belege.tsx:111
   (Sprung zu einem Beleg), BelegeEingang.tsx:872 („Belege in anderem Jahr“), OverviewExtraCards.tsx:53. Aus dem Jahr
   des Belegs wird der Zeitraum, der im Jahr beginnt. Für den Filter des Posteingangs (`uploads.year` gegen
   `startYearOf` der Seite) führt der Sprung auf die Seite, die den Beleg zeigt. **Berichtigt nach der Durchsicht (S2):**
   Nach einer Auswertung ist `uploads.year` das Kalenderjahr des Rechnungsdatums (siehe oben). „Von Hand erfassen“
   sprang deshalb bei Juli bis Juni mit einer Rechnung vom 15.03.2026 nach 2026/2027 und füllte dort das Formular vor;
   gespeichert hätte es in diesen Zeitraum (mit der Rückfrage zum Leistungszeitraum nur, wenn einer angegeben ist).
   **Urteil G** für App.tsx:482, behoben: `receiptPeriodKey` (belegeView.ts) springt in den Zeitraum mit dem
   Rechnungsdatum, sonst in den der Seite, wenn er das Jahr des Belegs berührt, sonst in den, der im Jahr beginnt. Die
   übrigen Sprünge führen zum Beleg in Eingang oder Ordner, deren Filter nach `uploads.year` gehen; dort ist der Zeitraum,
   der im Jahr beginnt, die Seite, die ihn zeigt. **OK.**

10. **client/src/pages/BelegeOrdner.tsx:82 `packPeriod`.** Mappe eines Kalenderjahres = Zeitraum, der im Jahr beginnt
    (für ein anderes Objekt als das der Seitenleiste). Gleiche Regel wie Fund 9. **OK**, auf die gemeinsame Funktion
    umgestellt (`periodStartingIn` unmittelbar, ohne den Namen `packPeriod`).

11. **client/src/pages/BelegeEingang.tsx:549 `candidatesFor`.** Kandidaten zum Zuordnen: Positionen mit
    `startYearOf(period) === upload.year`. **Berichtigt nach der Durchsicht (S2):** Nach einer Auswertung ist
    `upload.year` das Kalenderjahr der Rechnung, bei Juli bis Juni und einer Rechnung vom März fehlen dann die Positionen
    des Zeitraums, in dem sie liegt, und die des folgenden stehen da. Zuordnen hängt nur den Beleg an eine Position, kein
    Betrag ändert sich. **Urteil A**, siehe „Nicht behoben“ 4. **Nachtrag: behoben mit #1030** (`attachPeriods` in
    client/src/inboxPeriod.ts).

12. **`uploads.year` statt eines Zeitraums.** Beginnen zwei Zeiträume im selben Kalenderjahr (Rumpf Januar bis Juli,
    neuer Zeitraum ab August), zeigt der Posteingang einen Beleg auf beiden Seiten, und jeder Sprung dorthin führt in den
    ersten. Nach einer Auswertung steht ein Beleg zudem unter dem Kalenderjahr der Rechnung, nicht unter dem Jahr der
    Seite, auf der er abgelegt wurde (berichtigt nach der Durchsicht, S2). **Urteil A.** Siehe „Nicht behoben“ 3.
    **Nachtrag: behoben mit #1029** (Spalte `uploads.period`, Schritt 0149; `inboxPeriodKey` in client/src/inboxPeriod.ts).

### Zeitraum, Steuer und Heizung

13. **shared/period.ts:230 `resolvePeriodParam`.** Eine nackte Jahreszahl bei abweichendem Rhythmus wird abgelehnt
    (404) und nennt die Zeiträume, die im Jahr beginnen. Kein Raten. **OK.**

14. **shared/period.ts:264 `paymentYear`, server/src/db/repository.ts:2093/2112/4135, client/src/pages/Kosten.tsx:407,
    client/src/costForm.ts:1069/1306/1340/1346, client/src/carryOver.ts:129/191, client/src/serviceImport.ts:238,
    server/src/db/periodChange.ts:360/412/830, server/src/db/heatingPeriodChange.ts:75.** Spanne der zulässigen
    Zahlungsjahre aus Beginn und Ende des Zeitraums, Vorbelegung aus dem Rechnungsdatum. Steuer bleibt Kalenderjahr;
    die Spanne wird aus den Grenzen des Zeitraums gebildet, nicht geraten. **OK.**

15. **server/src/outflow.ts:74/79, shared/spread.ts:61/190, shared/paidOn.ts:55, client/src/costForm.ts:1197,
    client/src/archiveForm.ts:68.** Ohne Datum und ohne angegebenes Jahr gilt das Jahr, in dem der Zeitraum beginnt.
    Bei einem Zeitraum über zwei Kalenderjahre verlangt das Repository das Jahr der Zahlung (`requireTaxYear`), der
    Rückfall trifft also nur Zeiträume innerhalb eines Kalenderjahres, wo er exakt ist. **OK.**

16. **server/src/snapshot.ts:1413 und server/src/calc.ts:11832 `year: Number(period.from.slice(0, 4))`.**
    `Snapshot.year` ist das Kalenderjahr des Beginns, in calc.ts nur noch Ergebnis und Kabelzeilen; Steuer und Mietkonto
    prüfen, dass ihr Schnappschuss ein Kalenderjahr trägt (calc.ts:2442). **OK.**

17. **server/src/calc.ts:1619 `ledgerRows`, server/src/laterPrepayments.ts:43, server/src/caretaker.ts:64/99.** Jahr für
    `recordingStart`/`ledgerStartOf`: gilt nur, wenn im Objekt noch keine Mietzahlung erfasst ist (Beginn 01.01. des
    Jahres); bei einem Zeitraum Juli bis Juni liegt er dann vor dem Zeitraum, alle Monate gelten gleichermaßen als
    nicht gezahlt. `withCaretakerOffsets` rechnet bis Dezember des Endjahres, also eher zu weit; die Abrechnung liest nur
    ihre Monate. **OK.**

18. **server/src/calc.ts:2081 `carryShareCents`, calc.ts:3252.** Übertrag aus dem Vorrat ohne Gewichte im Jahr des
    Beginns der Heizperiode. Feste Regel (docs/heizung.md, Vorrat), kein Raten. **OK.**

19. **Heizung: server/src/db/fuel.ts:258/399, server/src/db/repository.ts:1359/1374/1500, server/src/fuel.ts:363/416/448,
    server/src/db/heating.ts:841.** Lieferungen und Heizpositionen bestimmen ihre Heizperiode über
    `periodContaining(heating.rules, Tag)`, nicht über ein Jahr. **OK.**

20. **client/src/workForm.ts:195 `workCostChoices`, client/src/pages/App.tsx:493 `openWorkInvoice`.** Auswahl
    verknüpfbarer Positionen in ±1 Jahr um die Arbeit (nur Liste); der Sprung in die Kosten nimmt den Tag
    (`invoicePeriod`). **OK.**

21. **server/src/index.ts:1044 (Jahreskorrektur als Jahreszahl), server/src/index.ts:1038 (`year` an Positionen).** Nur
    beim reinen Kalenderobjekt für alte Tabs. **OK.**

22. **client/src/components/ClosedStandNote.tsx:61, client/src/periodForm.ts:52.** Alle Zeiträume, die ein Kalenderjahr
    berühren (Steuer, Mietkonto), bzw. Liste der wählbaren Zeiträume. Kein Raten. **OK.**

### Übrige Stellen (zusammengefasst, alle OK)

Anzeige eines Datums oder Monats (`TT.MM.JJJJ`, `MM/JJJJ`, rund 60 Stellen), Monatsrechnung (`JJJJ * 12 + MM`, monthRate,
rentDue, vat, separateSettlement), Kalenderjahr als Fachgröße (Mietkonto und Steuer nach § 11 EStG: index.ts:1290–1951,
markPaid.ts, settlementClaims.ts:193, bank/*; Rechtsregister und Rechtswerte je Jahr: law/register.ts, lawOverrides.ts;
Aufbewahrung retention.ts:47; Eichfrist calibration.ts, meterForm.ts:356; Feiertage holidays.ts; Gradtage
degreeDays.ts, fuelForm.ts:296; Jahresplan der Wartung yearPlan.ts; Unterlagen nach Jahr archiveTree.ts,
documentFilter.ts, unterlagenView.ts; Mieterhöhung rentIncrease.ts, rentIncreaseLetter.ts).

## Zählung

| Urteil | Zahl | Funde |
| --- | --- | --- |
| G | 5 | 1, 2, 3, 6, 9 (App.tsx:482) |
| A | 2 | 11, 12 |
| OK | 15 | 4, 5, 7, 10, 13 bis 22 (8 ist „Nicht behoben“ 1; 9 ohne App.tsx:482) |

## Behebung

- **Eine Funktion für „der Zeitraum, den ein Jahr der Oberfläche meint“**: `periodStartingIn(rules, year)` in
  shared/period.ts (der erste Zeitraum, der im Jahr beginnt; beim Kalenderobjekt das Jahr). Benutzt von
  `requestedPeriodOf` (Server), `periodKeyOfYear` und `packPeriod` (Oberfläche). Ein mitgeschickter Zeitraum gilt, wenn er
  im gewählten Jahr beginnt; so bleibt auch der zweite Zeitraum eines Jahres (nach einem Rumpf) gewählt.
- **Eine Funktion für „der Tag, aus dem das Jahr der Auswertung stammt“**: `invoiceDayOfAssessment` in
  shared/assessment.ts, das Rechnungsdatum, wenn es keinen Leistungszeitraum gibt und sein Jahr das der Auswertung ist
  (ein von Hand geändertes Jahr gewinnt wie in #983). `bookingPeriod` nimmt dann den gewählten Zeitraum, wenn das Datum
  darin liegt, sonst den Zeitraum mit dem Datum (`periodContaining`), wie beim Kalenderobjekt das Jahr des Belegs vor dem
  gewählten gilt. Die Zeile ist dann gelb (`otherPeriodReason`, ersetzt die Prüfung in `suggestLine`) und nennt
  Rechnungsdatum, Zeitraum und den Weg zurück: „sonst das Jahr der Buchung auf <Beginnjahr des gewählten> ändern“
  (`placeAssessment` behält dann den gewählten Zeitraum, weil er in diesem Jahr beginnt, und das Datum zählt nicht mehr),
  oder, wenn das Beginnjahr das Jahr der Rechnung ist, „sonst verwerfen und unter Kosten in … erfassen“. Der Weg wird
  nur genannt, wenn er nachgerechnet zum gewählten Zeitraum führt. Erwogen und verworfen: weiter
  in den gewählten Zeitraum buchen und nur gelb machen. Dann beantworteten Kalender- und andere Objekte dieselbe Frage
  nach verschiedenen Regeln, und „Alle grünen übernehmen“ hinge an einer Zeile, deren Ziel dem Datum widerspricht.
- Szenarien als Tests (booking-zeitraum.test.ts, api-belegbuchung.test.ts): Oktober bis September, gewählt 2025/2026,
  Rechnung 15.11.2026 → 2026/2027, gelb, „Jahr der Buchung auf 2025“ führt zurück; Juli bis Juni, gewählt 2023/2024,
  Rechnung 15.03.2026 → 2025/2026 (vorher 2026/2027 nach größter Überschneidung); Rumpf 01.08.–31.12.2026 aus dem
  Eingang (Beleg mit Jahr 2026, Seite Rumpf), Rechnung 03.12.2026 → gewählt und gebucht der Rumpf, grün (vorher gewählt
  2025/2026, grün dorthin gebucht).
- Angepasst: zwei Tests in review-wechsel-buchung.test.ts (Summenregel nach einem Wechsel des Rhythmus) hatten ein
  Rechnungsdatum 10.08.2025 hinter dem gewählten Rumpf 01.01.–30.06.2025. Nach der neuen Regel bucht der Beleg dann in
  2025/2026, und das Verknüpfen scheiterte schon am Zeitraum statt an der geprüften Regel. Das Datum liegt jetzt im Rumpf
  (10.05.2025); geprüft wird dasselbe wie vorher.
- Beim Kalenderobjekt ergibt jede der Funktionen dasselbe wie vorher (Zeitraum mit dem Tag = Jahr des Tags = Jahr der
  Auswertung; Zeitraum, der im Jahr beginnt = das Jahr). Golden-Tests unverändert.
- Test über zufällige Rhythmen mit Rumpf und festem Startwert (booking-zeitraum.test.ts): verlangt für jede gezogene
  Auswertung den fachlich richtigen Zielzeitraum und die richtige Ampel.

### Nach der Durchsicht (frischer Kontext)

- **M1**: `placeAssessment` wählte zum gesetzten Jahr den ersten Zeitraum, der darin beginnt. Beginnen zwei im selben
  Jahr (Kalenderjahr bis Juni 2025, ab Juli Juli bis Juni; oder Rumpf Januar bis Juli 2026, ab August neuer Rhythmus),
  führte der Weg aus dem gelben Satz grün in den Rumpf. Jetzt bleibt der bisher gewählte Zeitraum, wenn er im neuen Jahr
  beginnt und das Objekt bleibt (auch über PUT /api/uploads/:file und beim erneuten Setzen desselben Objekts).
- **S2**: „Von Hand erfassen“ springt in den Zeitraum mit dem Rechnungsdatum (Fund 9).
- **S3**: Ein geändertes Rechnungsdatum (am Beleg, `followInvoiceDate`, oder durch eine erneute Auswertung) verschob das
  Ziel der offenen Zeilen, auch wenn schon eine Zeile gebucht war; der Beleg stand dann in zwei Zeiträumen. Jetzt bindet
  der Zeitraum der gebuchten Zeilen das Ziel (`bookedPeriodOf` im Server, `bookedPeriod` in `bookingPeriod`), in Ansicht,
  Kandidaten, Vorschau und Buchung. Die Ampel nennt dann „Zeilen dieses Belegs sind schon in … gebucht“, wenn der
  gewählte Zeitraum ein anderer ist.
- **S1**: Ein Nachtrag zu einem Rumpf (gewählt 01.01.–30.06.2025, Rechnung vom 10.08.2025) bucht nach dem Datum gelb
  in 2025/2026, und es gab keinen Weg zurück: Verknüpfen mit der Position im Rumpf lehnte der Planer ab, das Jahr war schon
  das richtige. Jetzt bekommt eine Zeile, die nur wegen des Rechnungsdatums nicht in den gewählten Zeitraum bucht, auch
  dessen Positionen als Kandidaten (hinter denen des Datumszeitraums, nie vorgewählt, gelb bleibt sie;
  `chosenOtherPeriod` in shared/assessment.ts). Verknüpft eine Entscheidung damit, wird der gewählte Zeitraum das Ziel des
  ganzen Plans (`targetWithDecisions` in bookingPlan.ts), danach hält ihn die Bindung aus S3. Ohne Schemaänderung: Das
  Verknüpfen ist die ausdrückliche Wahl. Nicht beim Kalenderobjekt, nicht mit Leistungszeitraum, nicht nach einer
  gebuchten Zeile.
- **K2**: Der Zufallstest zieht auch Belege ohne Rechnungsdatum, von Hand geänderte Jahre, eine schon gebuchte Zeile und
  Wechsel mitten im Jahr der Rechnung (zwei Zeiträume beginnen im selben Jahr), und schickt den Weg aus dem gelben Satz
  durch `bookingPeriod`; dazu, wann der gewählte Zeitraum als zweites Ziel zur Wahl steht (S1).

## Nicht behoben

1. **Leistungszeitraum über zwei Abrechnungszeiträume beim Buchen aus dem Eingang** (Fund 8). Eine Jahresrechnung
   01.01.–31.12.2026 in einem Objekt Juli bis Juni wird als eine Position in einen Zeitraum gebucht; von Hand erfasst teilt
   das Speichern sie nach Tagen (serviceSplit.ts). Richtig wäre die Teilung beim Buchen. Gebuchte Positionen bekommen
   den Leistungszeitraum aber bewusst nicht mit (server/src/CLAUDE.md, Belegbuchung: Vorschlag nach § 560 und Heizhinweise
   blieben sonst nicht gleich), und Teile brauchen eine Quelle (`cost_sources`) samt Planer, Vorschau und Rücksprung. Zu
   groß für diese Durchsicht, eigenes Issue nötig. Betrifft auch das Kalenderobjekt (Rechnung Dezember bis November).
   **Nachtrag: behoben mit #1027** ([2026-12-18-beleg-zeitraum-teilen.md](2026-12-18-beleg-zeitraum-teilen.md)).
2. **Nur Leistungsbeginn, kein Ende** (Fund 5). Der Tag wird nicht gespeichert (`serviceOfExtraction` nimmt nur beide);
   das Jahr kommt aus ihm, der Rückfall in Fund 1 nimmt das Rechnungsdatum nur, wenn es im selben Jahr liegt. Den
   Beginn mitzuführen hieße eine Spalte mehr an `assessments` (Migration), ohne klare fachliche Regel, welcher Zeitraum
   einem offenen Leistungsbeginn gehört.
3. **Posteingang nach Kalenderjahr statt Zeitraum** (Fund 12). Beginnen zwei Zeiträume im selben Jahr, unterscheidet
   `uploads.year` sie nicht. Abhilfe wäre ein Zeitraum am Beleg (Schema und Migration); die Anzeige ist nur doppelt, kein
   Betrag wandert, weil die Buchung den mitgeschickten Zeitraum der Seite nimmt (behoben in Fund 2).
4. **Kandidaten zum Zuordnen im Eingang nach dem Jahr des Belegs** (Fund 11). Nach einer Auswertung fehlen bei
   abweichendem Rhythmus die Positionen des Zeitraums mit dem Rechnungsdatum. Abhilfe: dieselbe Regel wie
   `receiptPeriodKey`; dafür braucht `candidatesFor` das Rechnungsdatum am Beleg und die Regeln je Objekt. Keine Geldfolge.
   **Nachtrag: behoben mit #1030**, siehe unten.

## Nachtrag: Eingang nach Zeitraum (#1029, #1030)

Entschieden für Objekte mit abweichendem Rhythmus; beim Kalenderobjekt bleibt alles beim Jahr („2026“), Filter, Felder
und Rümpfe sind dort unverändert.

- **Zeitraum am Beleg** (`uploads.period`, Schritt 0149, ohne Bedingung, geprüft in den Routen): Hochladen nimmt den
  Zeitraum der Seite mit (`period`), ein ungültiger fällt still weg (der Beleg ist wichtiger als die Einordnung);
  `PUT /api/uploads/:file` lehnt einen ungültigen mit 400 ab. Er gilt nur zusammen mit Objekt und Jahr: Ändert sich eines
  ohne neuen Zeitraum, oder das Rechnungsdatum, wird er geleert, dann zählt wieder das Datum.
- **Welcher Zeitraum ein Beleg ohne Position hat** (`inboxPeriodKey`), in dieser Reihenfolge: ohne Jahr steht er überall;
  das Ziel seiner Auswertung (`assessment.period` aus `bookingPeriod`, vom Server in `GET /api/uploads` gerechnet, nur
  solange keine Zeile gebucht ist), dann der gespeicherte Zeitraum, wenn er im Jahr des Belegs beginnt, dann der Zeitraum
  mit dem Rechnungsdatum, wenn es im Jahr des Belegs liegt (wie `receiptPeriodKey`, ein von Hand geändertes Jahr gewinnt),
  sonst der Zeitraum, der im Jahr beginnt (`periodStartingIn`, wie bisher die Seite). Gilt für Liste, Zahl am Reiter,
  Übersicht aller Objekte, „Ohne Position an anderer Stelle“ (Gruppe je Zeitraum, mit Sprung dorthin) und die Sprünge
  „Im Eingang zeigen“ und „Von Hand erfassen“.
- **Kandidaten zum Zuordnen** (`attachPeriods`): die Zeiträume, in die die Auswertung buchen kann (Ziel, nach #1025 der
  gewählte Zeitraum als zweites Ziel, nach #1032 jeder Zeitraum eines geteilten Leistungszeitraums), sonst der Zeitraum
  des Belegs. Im Entwurf am Beleg zählt der gewählte Zeitraum. Ebenso im Ordner („Aus dem Eingang …“ an einer Position).
- **Feld am Beleg**: bei abweichendem Rhythmus „Zeitraum für …“ mit den Zeiträumen, die in den angebotenen Jahren
  beginnen (Wert der Schlüssel, Bezeichnung wie die Seitenleiste); gesendet werden Jahr (Beginn) und Zeitraum.
- Keine Geldfolge: Gebucht wird weiter nach `bookingPeriod`; der Zeitraum am Beleg ordnet nur die Anzeige.

### Aus der Durchsicht (Stand 2d1e31f1)

- **M1, Sprung zu einem anderen Objekt**: Die Gruppe eines Belegs eines anderen Objekts mit eigenem Rhythmus trägt immer
  den Zeitraum nach dessen Regeln (`inboxPeriodKey` mit den Regeln des Ziels). Vorher bekam sie bei gleichem Jahr keinen
  Zeitraum, und der Sprung führte in den Zeitraum, der im Jahr der Seite beginnt (Rechnung vom 15.03.2026 nach 2026/2027
  statt 2025/2026, null Treffer).
- **S3, eine Zeile je Ziel**: Mit Zeitraum gruppiert „Ohne Position an anderer Stelle“ nur nach Objekt und Zeitraum;
  `year` ist dann dessen Beginn. Zwei Jahre am Beleg mit demselben Zeitraum ergaben vorher zwei gleiche Knöpfe.
- **K3**: Der Knopf nennt einen Rumpf mit „(Rumpf)“ wie Seitenleiste und Feld (`inboxPeriodLabel`).
- **S1, Zeitraum folgt der Auswertung**: Das Buchen bleibt, wie es ist (`bookingPeriod`). Hängt eine Auswertung am Beleg,
  zeigt das Feld ihren Zeitraum (zur Sperre siehe die Nachprüfung unten); mit einem
  anderen Objekt im Entwurf ist es wieder frei (der Server löst die Auswertung dann vom Ziel). `PUT /api/uploads/:file`
  lehnt einen anderen Zeitraum bei gleichem Objekt mit 409 und Satz ab, statt ihn mit 200 still zu übergehen.
- **S2, Beleg ohne Objekt**: Ohne Objekt gibt es keine Regeln. Das Feld heißt „Jahr“ und sendet nur `year`, auch wenn
  die Seite ein Objekt mit eigenem Rhythmus zeigt (vorher galten dessen Regeln, und der Server lehnte den Zeitraum mit
  400 ab). Der Zeitraum folgt, sobald ein Objekt gewählt ist.
- **K1, Kalenderobjekt**: Hochgeladen wird ohne `period`; der Server speichert beim Kalenderobjekt keinen, auch wenn einer
  kommt (`placementPeriod`), und prüft ihn dort nicht.
- **K2, Objekt gelöscht**: `removeProperty` leert `uploads.period` der Belege des Objekts (der Fremdschlüssel setzt nur
  `property_id` auf NULL), und `knownPeriodKey` übergeht einen gespeicherten Zeitraum ohne Objekt.

### Aus der Nachprüfung (Stand 47fc3bac und 72066d8e)

- **S1 enger gefasst**: Die Sperre des ganzen Feldes war zu breit. Bei Juli bis Juni ließ sich das Jahr eines
  ausgewerteten, nicht gebuchten Belegs nicht mehr ändern, auf main zog ein anderes Jahr die Auswertung mit. Die zweite
  Fassung (72066d8e) sperrte jeden anderen Zeitraum im Jahr der Auswertung; auch das war zu streng (Rumpf, Auswertung
  ohne Rechnungsdatum mit Ziel 2026-01: `{2026, '2026-08'}` gab 409, über den Umweg 2025 ging es).
- **Entscheidung**: Es entscheidet allein, wohin die Auswertung nach dem Umziehen bucht (`periodAfterPlacing` in
  shared/assessment.ts: dieselben Schritte wie `placeAssessment`, dann `bookingPeriod`). Weicht das vom gewählten
  Zeitraum ab, antwortet `PUT /api/uploads/:file` mit 409, bevor etwas geschrieben ist, auch beim Wechsel des Objekts.
  Sonst zieht die Auswertung in genau den gewählten Zeitraum (`placeAssessment` mit `period`; ohne landete sie bei Rumpf
  und neuem Rhythmus im ersten Zeitraum des Jahres).
- **Oberfläche**: Im Feld stehen alle Zeiträume; gesperrt (Option deaktiviert) ist einer, für den dieselbe Funktion
  etwas anderes voraussagt, mit dem Satz darunter („Der Zeitraum folgt der Auswertung dieses Belegs; gesperrt sind
  Zeiträume, in die sie nicht wechseln kann.“). Die Angaben dazu liefert `GET /api/uploads` in
  `assessment.placement` (Jahr, gewählte Angaben, Rechnungsdatum, Leistungszeitraum), nur ohne gebuchte Zeile. Der Wert,
  den das Feld von selbst zeigt, bleibt wählbar. Beispiele: Juli bis Juni mit Rechnung vom 01.03.2026 sperrt 2026/2027
  (das Datum führt nach 2025/2026), Rumpf ohne Rechnungsdatum lässt den August zu, Rumpf mit Rechnung vom 01.03.2026
  sperrt ihn.
