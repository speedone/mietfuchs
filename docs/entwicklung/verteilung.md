# Berechnungs-Engine: Verteilung und Zähler

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Berechnungs-Engine

[calc.ts](../../server/src/calc.ts), das Herzstück. Heizungsregeln (Betriebsstrom, Contracting, § 5a, Mieter heizt
selbst) stehen in [docs/heizung.md](../heizung.md).

**Bausteine unter `server/src/kernel/` (#1344, Umbau des Rechenkerns).** Was eine Abrechnung über Zeitraum und Bestand
weiß, bevor die erste Position verteilt wird, baut `buildContext` in [context.ts](../../server/src/kernel/context.ts):
Zeitraum, Einheiten mit Nutzung und Anteilen, Zimmer, Mietverhältnisse (alle, für die Kosten beschnitten, für die
Abrechnung), Personentage mit Leerstand, Zähler mit dem Verbrauch je Sparte. `computeSettlement` liest daraus und baut
nichts davon selbst. [readings.ts](../../server/src/kernel/readings.ts) trägt die Rechnung an den Ablesungen eines Zählers
(Segmente, Verbrauch, Tagesabdeckung) und `readingsByMeter`, die eine Gruppierung je Zähler für Abrechnung, Besitzzeit,
Zählerübersicht und Verbrauch je Einheit. [notices.ts](../../server/src/kernel/notices.ts) trägt die Tabelle der
Hinweiscodes. Kein Baustein bindet calc.ts ein (kernel-richtung.test.ts), und calc.ts reicht keinen von ihnen weiter: Routen,
übrige Module und Tests nehmen, was sie brauchen, unmittelbar aus dem Baustein.

- **`persons()` und `meters()` rechnen erst beim Aufruf** (grundlagen-kontext.test.ts), und `computeSettlement` ruft sie an
  der Stelle, an der die Werte früher entstanden. Für `persons()` hängt daran eine Ausgabe: Bei Leerstand fragt die
  Rechnung das Rechtsregister, und jede Frage steht danach in `legalBasis.values` (ohne Leerstand also nicht). Für beide
  hängt daran, welche Stelle bei einem krummen Bestand zuerst ablehnt; das hält kein eigener Test fest, sondern der
  Vergleich der abgewandelten Aufrufe mit dem Stand vor dem Umbau. Wer einen Teil früher baut, prüft dort.
- **Der Kontext ist fest, sobald er gebaut ist.** Hinweise, Zeilen, Brennstoff, Heizpläne und Texte gehören nicht hinein.
  Mietkonto und Steuer bauen keinen Kontext; sie nehmen nur die geteilten Helfer (`readingsByMeter`, `unitsById`,
  `tenancyDaysIn`).
- **Wer eine Einheit an welchem Tag hält, sagt nur [occupancy.ts](../../server/src/kernel/occupancy.ts)** (#1345):
  ein Mietverhältnis in seinen Kostentagen, sonst nach der Nutzung des Tages Leerstand, Eigennutzung oder außerhalb. Der
  Kontext liest die Belegung des Abrechnungszeitraums, die Besitzzeit (ownedWindow.ts) die des Kalenderjahrs; Leerstand in
  Abrechnung und Anlage V kommt so aus derselben Funktion. Wer den Teil eines Halters trägt, steht als Tabelle in
  [reasons.ts](../../server/src/kernel/reasons.ts), mit einem Fall je Halter und Schlüssel in reasons-kern.test.ts.
- **Was bewusst noch doppelt steht** (Hauptzähler, Zimmer und ihre Wohnung, „bewohnt“ in der Zählerübersicht,
  Gradtagstabelle der Besitzzeit), nennt der Kopf von context.ts mit dem Unterschied der Fassungen.

## Nicht vereinbart (#258)

`CostItem.notAgreedTenancyIds` (Mieter, die die Kosten laut Vertrag nicht tragen) und `namedTenancyIds`
(bei „Sonstige“: im Vertrag genannt) liegen in `cost_item_contract`. Der Anteil eines nicht
vereinbarten Mietverhältnisses geht als `LandlordReason` `notAgreed` an den Vermieter; die Einheit
bleibt im Verteilschlüssel, **der Anteil fällt nie auf die anderen Mieter** (Zufallsinvariante in
calc.test.ts). Der Server lehnt beide Listen bei Heizung, Nicht umlagefähig und Rücklage ab.
Hinweise: `allocation.not-agreed` (nur Info), `allocation.other-unanswered` (färbt das Cockpit).

## Kleinreparaturklausel (#982)

Entwurf mit Fundstellen: docs/superpowers/specs/2026-12-18-kleinreparatur-design.md. Am Mietverhältnis `smallRepair`
(`SmallRepairClause`, wie im Vertrag), an einer Position „Nicht umlagefähig“ `smallRepair` (`SmallRepairAssignment`:
Mietverhältnis und Tag der Reparatur; was der Mieter gezahlt hat, steht seit #1035 als Zahlung der Art `tenantClaim` im
Mietkonto, siehe „Sonstige Forderungen“). Die Betriebskostenabrechnung liest beides nicht (Reparaturen
sind keine Betriebskosten, § 1 Abs. 2 Nr. 2 BetrKV); ohne Angabe ändert sich nichts.

- **Rechnung** ([shared/smallRepair.ts](../../shared/smallRepair.ts), `smallRepairYear`): je Mietverhältnis und
  Kalenderjahr des Tags der Reparatur, Reihenfolge Tag, kleinerer Betrag, Kennung (wie die Vorschau vor dem Speichern). Der
  Nettobetrag zählt nur, wenn das zugeordnete Mietverhältnis am Tag der Reparatur steuerpflichtig vermietet ist (Stufe mit
  Option oder Stellplatz mit Umsatzsteuer im Monat, `smallRepairTaxedOn`), sonst brutto, auch wenn die Position ihre Steuer
  nennt (`smallRepairBase`; § 15 Abs. 2 Satz 1 Nr. 1 UStG). Gewerbe am Tag der Reparatur (steuerpflichtig oder Einheit
  Gewerbe, Stellplatz, Lager, `smallRepairCommercialOn`; die Hinweise zur Klausel fragen `smallRepairCommercial` über das
  ganze Mietverhältnis) rechnet nach dem Vertrag, ohne Jahresgrenze der volle Betrag bis zur Grenze je
  Reparatur (Grund `commercial`). Über der Grenze je Reparatur trägt der Mieter nichts
  (BGH VIII ZR 91/88, keine Beteiligung an teureren Reparaturen), sonst bis zur Jahresgrenze; ohne Jahresgrenze nichts
  (unwirksam); Betrag und Anteil zusammen: der kleinere. Die Jahresmiete zählt nur die Monate des Mietverhältnisses
  (`rateInMonth`), bei `gross` samt Vorauszahlungen.
- **Wächter** (`guardSmallRepair` in repository.ts): nur „Nicht umlagefähig“, keine aufgeteilte Rechnung (`sourceId`),
  Mietverhältnis im selben Objekt; eine neue oder geänderte Zuordnung braucht die Klausel und einen Tag innerhalb des
  Mietverhältnisses (eine gespeicherte bleibt, auch wenn die Klausel später fällt, und trägt dann `noClause`). Eine Wohnung
  oder ein Mietverhältnis mit zugeordneter Kleinreparatur wechselt das Objekt nicht (`guardUnit`, `guardTenancyMove`);
  `crossPropertyViolations` prüft es beim Wiederherstellen und Rücksprung.
- **Warnungen** (`smallRepairClauseNotes`): über `practice.small-repair-per-repair` (100 €) bzw.
  `practice.small-repair-year-percent` (über 8 %: keine gesicherte Obergrenze, gehalten bis 8 %) mit gelesenen Fundstellen,
  ohne Jahresgrenze unwirksam, je mit dem Zusatz zum vorformulierten Vertrag; bei Gewerbe nur der Hinweis, dass die Urteile
  Wohnraum betreffen, bei Option zur Umsatzsteuer § 10 Abs. 1 Satz 2 UStG. Mietfuchs rechnet nach dem Vertrag und berät nicht.
- **Doppelzählung** (`smallRepairDoubleCount`, Durchsicht M2): Auch mit dem Ziel „Forderung“ im Kontoabgleich (#1035) kann
  dieselbe Überweisung zusätzlich als Miete erfasst sein; eine
  Mietzahlung desselben Mietverhältnisses in Höhe des gezahlten Betrags (Summe der Zahlungen auf die Reparatur) bis 14 Tage
  um die letzte dieser Zahlungen, in deren Monat
  mehr Miete einging als geschuldet (`monthSoll`), steht als Verdacht an Position und Übersicht (`doubleCount`); der Satz
  rät zu prüfen, nicht zu löschen.
- **Wechsel des Abrechnungszeitraums** (Integrationsdurchsicht S1, db/periodChange.ts): Eine Position mit Zuordnung wird
  nie nach Tagen geteilt und steht in keiner Gruppe; sie geht ganz in den Zeitraum ihres Rechnungsdatums (ohne Datum: Tag
  der Reparatur, außerhalb des bisherigen Zeitraums an dessen Rand), mit Zuordnung und Zahlung, geschrieben wie `regrows`.
  Die Vorschau nennt sie unter `moves` mit `note` (`smallRepairMoveText`), die Oberfläche zeigt den Satz statt des Teilens.
- **Kostenart wechseln**: Mit dem Wechsel fällt die Zuordnung weg; eine unbezahlte nennt `notes` in der Antwort von
  `PUT /api/costItems/:id`. Solange Zahlungen auf die Reparatur zeigen, sind Kostenart wechseln, Zuordnung entfernen,
  anderem Mietverhältnis zuordnen (`guardSmallRepair`) und Löschen (`costItemCollection.remove`, also auch gemeinsames
  Löschen und Zusammenführen) 409 mit Satz (`SmallRepairPaidError`).

- **Route** `GET /api/small-repairs?property=&year=`: je Mietverhältnis mit Klausel oder Reparatur im Jahr die Zeilen,
  angerechnet, verbleibend, bezahlt und offen, mit Warnungen; die Stammdaten zeigen sie je Jahr beim Mietverhältnis.
  `GET /api/tenancies/:id/dependents` zählt die Zuordnungen (`smallRepairs`, `smallRepairsPaid`) für die Löschfrage.
- **Steuer** (`smallRepairIncome`, `taxReportFor`): Die Erstattung ist Einnahme in Höhe der Zahlungen auf die Reparatur
  im Jahr ihres Datums, nie der gerechnete Anteil (§ 8 Abs. 1 Satz 2, § 11 Abs. 1 EStG), `received.smallRepairCents`, in
  `totalCents` (Zeile 32) enthalten (Invariante in invariant-steuer-zufluss.test.ts); die Reparatur bleibt Werbungskosten.
  Gesamtsicht, Einnahmen.csv und Steuerseite zeigen eine eigene Zeile ohne Nummer des Vordrucks.
- **Seit #1035** steht der Anteil als Forderung im Mietkonto (Abschnitt „Sonstige Forderungen“); `paidOn`/`paidCents`
  gibt es nicht mehr (Schritte 0155 bis 0157).

## Verteilen

- **Alle Beträge in Cent (Integer)**, niemals Euro-Floats.
- **Eine Rundungsregel für jede Verteilung** (#202, `distributeCents`): Jede Position wird genau
  einmal nach Hare/largest-remainder verteilt, über alle Empfänger zugleich, also die Mieter **und
  je Grund eine Zeile des Vermieters** (Eigennutzung, Pauschale, Inklusivmiete, nicht vereinbart, außerhalb, Rest der
  Vereinbarung, Rest des Hauptzählers, zuletzt Leerstand bzw. Rest der Einzelbeträge;
  `landlordRecipients`). Jede Zeile ist ihr exakter Wert ab- oder aufgerundet, keine wechselt das
  Vorzeichen, exakt 0 bekommt nie einen Cent. Gleichstand: erst der Vermieter, dann die Kennung per
  `compareText`. Gutschriften spiegelbildlich. Der Eigenanteil ist genau die Zeile `selfUse`.
- **§35a-Lohn wird innerhalb der Kostenanteile verteilt** (`distributeLaborCents`, allgemein `distributeWithinShares`,
  das auch die enthaltene Umsatzsteuer verteilt, #316; Gutschriften spiegelbildlich): je Zeile nie
  über dem Kostenanteil, zusammen genau L. Nicht Lohn und Rest getrennt verteilen (zwei Rundungen
  weichen bis fast 2 Cent ab). Zufallstest über `onAllocation`.
- **Umlageschlüssel** (`item.key`): `area`, `persons` (personentagesgenau), `units`, `meter`
  (Verbrauch nach Zählertyp), `direct`, `custom` (vereinbarte Prozente absolut, was unter 100 %
  fehlt, trägt der Vermieter), `external` (laut Gemeinschaftsabrechnung), `amounts`
  (Einzelbeträge je Mietverhältnis) und `devices` (Anzahl der Geräte einer Art, #801, Abschnitt „Ausstattung“). An einer Position „Heizung und Warmwasser“ mit `amounts` sagt `includesWater`
  (#704), dass der Betrag auch Kaltwasser und Abwasser enthält: keine andere Zahl, nur die Bezeichnung der Zeile
  (`categoryLabelOf`, shared/includesWater.ts) und die Hinweise `amounts.water-twice` und der Zusatz in `co2.sum-check`
  (docs/heizung.md, „CO₂ beim Messdienst“).
- **Nicht vereinbart** (#258): Ein Mietverhältnis in `notAgreedTenancyIds` bleibt in der Verteilbasis, sein Anteil
  geht als `notAgreed` an den Vermieter (`bookable`), bei jedem Schlüssel. Nicht bei Heizung, nicht Umlagefähigem und
  an Übertragszeilen (`contractTenancyIds`; das Wiederherstellen prüft die Kostenart nicht). Hinweise
  `allocation.not-agreed` je Mietverhältnis und `allocation.other-unanswered` bei „Sonstige Betriebskosten“ ohne
  Antwort (`namedTenancyIds`). Invariante in calc.test.ts: Kein übriger Mieter
  zahlt einen Cent mehr oder weniger (#1547, `distributeAsAgreed`: gerundet wird wie ohne den Eintrag, danach wandern die Cent zum Vermieter).
- **Verteilbasis je Position** (#94): `participantUnitIds` grenzt auf Teilnehmer ein; ohne
  Teilnehmer ist sie **dasselbe Objekt** wie zuvor (`fullBasis`), damit keine Zahl wandert. Bei
  `external` **trägt die Position den eigenen Anteil** laut Hausgeldabrechnung, nicht die Summe der
  Anlage; `externalBasis` (Maßstab, Summe, Gesamtkosten) dient Rechenweg und Plausibilität,
  verteilt wird nach `mea`, Fläche oder 1 je Wohnung. Bei `amounts` ist der Anteil genau der Betrag
  ohne Tagesanteil, der Rest beim Vermieter; eine Summe über dem Rechnungsbetrag wird nicht
  verteilt. Tests: calc-verteilbasis.test.ts.
- **Beteiligung je Wohnung** (`UnitUsage`): `participates` = vermietet; `selfUsed` = selbstgenutzt,
  zählt in die Basis von `area`/`units`/`persons` (mit `selfPersons`), Anteil beim Vermieter (als
  `selfUsedShareCents` gesondert, für die Steuer privat); beides `false` = außerhalb, ganz außen
  vor. Ein Datenschritt setzt das Kennzeichen nie automatisch, weil es abgerechnete Jahre änderte.
- **Nutzungswechsel** (#259, Entwurf
  [docs/superpowers/specs/2026-10-23-nutzungswechsel-design.md](../superpowers/specs/2026-10-23-nutzungswechsel-design.md)):
  Die Nutzung ist eine Staffel „ab Tag“. Die erste Stufe ist die Angabe an der Einheit, jede Zeile in
  `unit_usage_changes` (`Unit.usageChanges`) gilt ab ihrem Tag; dasselbe Muster wie `period_start_month` mit
  `period_changes`, deshalb keine Datenanweisung. „Nutzung am Tag t“ steht nur in
  [shared/unitUsage.ts](../../shared/unitUsage.ts), auch die Fragen der Oberfläche (`rentedWithin`, `selfUsedWithin`
  …). computeSettlement zählt je Einheit die Tage je Nutzung (`usageIn`); **ohne Wechsel im Zeitraum ist jeder
  Faktor genau 1 oder 0**, halte das ein, wenn du eine Formel anfasst. Wechselt eine Einheit zwischen drinnen und
  außerhalb, verteilen Fläche, Einheiten und Gemeinschaft **je Abschnitt** (`segmentsOf`, `segmented`; eine Rundung
  je Position); vereinbart, direkt, Verbrauch und Personen brauchen das nicht (Begründung im Entwurf; beim
  Personenschlüssel bleiben nur die Tage ganz ohne Personen beim Vermieter, #1421, siehe unten). Für die
  Kosten zählt ein Mietverhältnis nur in seinem ersten vermieteten Abschnitt (`costTenancies`; Abrechnung und
  Vorauszahlungen am ganzen, `partTenancies`), sonst `usage.tenancy-conflict` (`error`). Liegt ein Mietverhältnis ganz in
  einer Zeit ohne Vermietung, hat es keine Abrechnung; es steht dann in `notSettled` mit `usageConflict` (seine
  Vorauszahlungen, die keine Abrechnung anrechnet), und der Hinweis nennt den Betrag, auch in der
  Heizkostenabrechnung nach Weg d (dort mit deren Anrechnung, `prepaymentOf`). Dasselbe gilt ohne Wechsel in einer
  durchgehend selbstgenutzten Einheit (#1287), ohne vereinbarte Vorauszahlung im Zeitraum nur als Warnung `usage.tenancy-self-use`; der
  Bezug des Hinweises ist das, was sein erster Rat nennt (Einheit oder Mietverhältnis). Durchgehend außerhalb der Abrechnungseinheit kann gewollt sein und gibt nur die
  Auskunft `usage.tenancy-outside`; bei Pauschale und Inklusivmiete schweigen beide. Eine CO₂-Erstattung lässt sich dort nicht
  verrechnen (eigener Satz in db/co2Refunds.ts). Der Vorschlag nach § 560 rechnet
  bei einem Widerspruch auf die Tage mit Kosten hoch (`costDays`), seit #1425 auch die Zeilen der eigenen
  Heizkostenabrechnung; sonst halbierte er sich bei einem Wechsel zur Jahresmitte. Ohne Widerspruch rechnet er unverändert über die Summe.
  Wem der Rest des Hauptzählers gehört, steht unter „Verbrauchsschlüssel“ (`ownRestShare`). „Selbst bewohnt“ (§ 2 HeizkostenV, § 5d) nur an jedem Tag (`dwellerUnits`). In der eigenen
  Heizkostenabrechnung sind die Halter der Belegung die Nutzer (`usersOf`, § 9b, #1425). Bei „nur Heizung“ nach Gradtagen werden
  Eigenanteil und außerhalb nach demselben Maß gewichtet (`itemSelfShare`). Die Steuer rechnet tagesgenau über
  `taxUsage`, und zwar über den **ganzen Zeitraum des Teils**, nicht nur seinen Schnitt mit dem Steuerjahr (Fläche ×
  Tage der Eigennutzung, Kopf der Anlage V, Ausgleich beim Betriebsstrom, verbilligte Vermietung in cheapRent.ts). Hinweis
  `usage.changed` (`hint`) nennt die Abschnitte und dass gleichmäßiger Anfall eine Auslegung ist; beim Schlüssel nach
  Personen mit Zeit außerhalb sagt er, dass dort die Personentage des ganzen Zeitraums zählen (#1510). Eine Invariante über alle Funktionen von 0.13.0 zugleich
  (Nutzungswechsel, verbilligte Vermietung, Betriebsstrom, Kalenderjahr und Mai bis April) steht in
  invariant-0-13-zusammenspiel.test.ts, Bestände in server/testing/integration013.ts.
- **Verbrauchsschlüssel**: Die Basis bilden **alle** Wohnungszähler, unabhängig vom Kennzeichen.
  **Fehlt einer bewohnten Einheit der Verteilbasis ein Zähler, wird der Hauptzähler zur Basis**
  (#116, Vorwegabzug): ihr Verbrauch ist der Rest, und den trägt der Vermieter. **Wem der Rest gehört** (`ownRestShare`, #1448, #1469):
  Im Rest steckt der Verbrauch der Tage, an denen in einer Einheit jemand wohnt und ein Messwert fehlt, weil sie keinen Zähler hat
  oder weil er eine Lücke hat (`gapOf`, #1470: welche Tage, nicht nur wie viele; ein Zähler, der leere Tage misst, ersetzt keinen).
  Liegen diese Tage alle in eigener Zeit, ist der Rest Eigenanteil; wohnt dort nur ein Mieter, bleibt er abziehbar beim Vermieter.
  Trifft beides zu, wird er nach Fläche mal Tagen ohne Messwert geteilt, eine Schätzung, die der Hinweis mit beiden Beträgen und der
  fehlenden Zeit nennt; eine Einheit ohne Fläche zählt mit der durchschnittlichen der übrigen,
  nach fehlenden Tagen gewichtet, auch in der Anlage V, bei fremden (#1605) wie eigenen Einheiten (#1613). Kein Mieterbetrag hängt daran.
  Verworfen: alles oder nichts (ein fehlender Tag kippte den ganzen Rest) und nur Tage, an denen alle Einheiten ohne Zähler
  selbstgenutzt sind (leere Zeit galt dann als fremder Verbrauch). **Eine Lücke auf
  der Seite des Vermieters lädt keinem Mieter etwas auf** (#1471, `landlordMisses`): Haben alle bewohnten Einheiten einen Zähler, fehlen ihm
  aber Tage in eigener Zeit oder außerhalb der Abrechnung, und zeigt der Hauptzähler mehr als die Wohnungszähler, wird er ebenso zur
  Basis. Ohne Toleranz, schon bei einem Tag: Sonst zahlten die Mieter einen Verbrauch mit, dessen Größe niemand kennt.
  **Ebenso die Lücke eines Mieters** (#1539, `tenantMisses`), wenn der Zähler einer anderen Einheit mit Verbrauch mehr als `readingSlackDays` ihrer Tage
  misst: Der Rest ist dann nicht nur seiner, es kann Allgemeinverbrauch dabei sein, und trennen lässt sich das nicht. Deshalb trägt ihn der
  Vermieter, einmal und ganz, wie bei einer Wohnung ohne Zähler. Kein anderer Mieter zahlt so mehr als mit allen Ablesungen; mit
  Allgemeinverbrauch zahlt er bis zum Nachtragen weniger. Verworfen: den Rest dem Mieter mit der Lücke zuzurechnen (er zahlte
  Allgemeinverbrauch, den niemand belegt). Gefragt wird ohne Teilnehmer nach allen Einheiten
  des Objekts (auch außerhalb), nur nach **bewohnten**; ein Zähler ohne Ablesung im Zeitraum zählt
  nicht (`coveredDays`). **Hauptzähler mit fehlenden Tagen** (#1483, `restOverGaps`): Fehlen ihm höchstens so viele Tage wie am Rand
  erlaubt (`readingSlackDays`, 14 und 4 %) und hat er drei Viertel der Tage ohne Messwert gemessen, wird an seinen Tagen verglichen
  und der Rest nach Tagen ohne Messwert hochgerechnet, höchstens um das, was er nach seinem Tagesverbrauch an den fehlenden Tagen mehr
  gezeigt hätte als die übrigen Zähler (Warnung `meter.main-partial`; auch mit gewähltem Empfänger des Rests, außer im Verhältnis der
  Zähler); sonst wird er nicht zur Basis und ergibt nur die Warnung. **Mit Teilnehmern** gilt der Hauptzähler nur, wenn einer teilnehmenden
  Einheit ein Messwert fehlt und allen übrigen bewohnten höchstens `readingSlackDays` Tage fehlen (#1539; deren Verbrauch trägt dann der Vermieter); Bezug ist dann, was nach Abzug ihrer Zähler bleibt. Eine
  Einheit der Liste zählt auch außerhalb der Abrechnung als teilnehmend. **Bleibt eine Lücke des Vermieters
  unbestimmbar** (kein nutzbarer Hauptzähler), wird nach den Zählern verteilt, und `meter.unit-partial` nennt Wohnung, Zähler und Zeit
  (`openGaps`; ebenso eine Lücke bei einem Mieter, #1510, wenn ein anderer Zähler mehr als `readingSlackDays` ihrer Tage misst);
  nicht, wenn dieselben Tage allen Zählern fehlen. `noConnection` je Zählertyp
  (#117, `unit_no_connection`): der Einheit fehlt dann kein Zähler. **Sind alle bewohnten Einheiten gemessen**, geht die
  Differenz zum Hauptzähler ohne Angabe im Verhältnis der Wohnungszähler an die Wohnungen; das sagt `meter.main-rest-shared`
  (hint, mit Mengen, #761; ab 20 % weiter `meter.main-gap`), bis eine Verteilung des Rests gewählt ist; auch „wie bisher“
  lässt sich ausdrücklich wählen (Haken „So gewollt“, gespeichert als `standard` ohne Zwischenzähler, Zahl für Zahl gleich;
  über 20 % meldet dann wie bei jeder gewählten Verteilung `meter.rest-high`). Die Antwort heißt
  „wie bisher: nach den Wohnungszählern“ (vorher „tragen Sie (wie bisher)“, das las sich wie „trägt der Vermieter“).
  Beim Kaltwasser gilt eine Lücke im mitzählenden Warmwasserzähler ebenso (#1474). **Welcher Zähler eine Messstelle ist** (#1471), sagt für
  Wohnungs-, Warmwasser- und Hauptzähler eine einzige Funktion, `meterPlaces` (kernel/readings.ts), je Einheit und Art: Abgelöst ist einer,
  wenn ein später begonnener höchstens 14 Tage neben seiner letzten Ablesung anfängt oder, wenn der alte vor dem Zeitraum endete, irgendwann
  danach (jeder löst nur einen ab, und keinen, der bis zum Ende des Zeitraums abgelesen ist; ein Hauptzähler
  gilt dann als an diesem Tag beendet). Endet der alte im Zeitraum und beginnt der neue mehr als 14 Tage später, sind sie auch eine
  Messstelle, und die Tage dazwischen fehlen. Hängt am Ablösen Geld, sagt es `meter.replaced-assumed`, auch wenn beide im Zeitraum
  eine Weile nebeneinander abgelesen sind (#1510). Sonst fehlt der Stand, wenn der letzte
  weniger als eine Länge des Zeitraums vor dessen Beginn liegt. Ab einer ganzen Länge ist es ein früherer Zähler (nur Hinweis `meter.former`).
  **Zwei Hauptzähler dürfen beliebig lange zugleich laufen** (#1545): Sie gelten als eine Messstelle und decken die Tage ab, die einer von
  beiden misst; ihr Verbrauch zählt zusammen. Sonst verwürfe der neue, dem Tage fehlen, den vollen, und die Mieter trügen alles. Im selben
  Rohr laufen nie zwei gleichzeitig: Was beide zeigen, ist der Verbrauch, auch wenn der Endstand des alten zu spät datiert ist (verworfen:
  gemeinsame Tage nur einmal zu zählen, das ließe dann Verbrauch weg). Ein zu früh datierter Anfangsstand zieht einen kleinen Teil des
  Folgejahres vor; der fehlt dann dort, es verschiebt sich also zwischen zwei Jahren. Zeigen beide an einem gemeinsamen Tag Verbrauch (oder im Zeitraum davor an mehr als `readingSlackDays` Tagen) oder endet der jüngere vor dem älteren, der den Zeitraum
  deckt, fragt `meter.replaced-assumed`, ab mehr als `readingSlackDays` Tagen als Warnung `meter.replaced-late`, bis der Tausch
  auf einen Tag datiert ist oder beide den ganzen Zeitraum decken. Eine Obergrenze gibt es nicht: Auch wo ein zweiter Anschluss im Lauf des
  Jahres dazukommt, liegt die Summe näher am Verbrauch als eine Verteilung ohne Hauptzähler. **Welcher von mehreren abgelöst ist** (#1580):
  einer, der vor dem neuen oder höchstens 14 Tage daneben aufhört, auch schon vor dem Zeitraum. Sonst unter denen, die daneben messen, zuerst der, dem
  am Ende mehr als `readingSlackDays` Tage fehlen, dann ein stillstehender, bei gleichem Rang der mit den meisten fehlenden Tagen, zuletzt der
  jüngste. Wer bis zum Ende misst, braucht keinen Nachfolger. **Maßen beide schon vor dem Zeitraum
  nebeneinander** (`parallelMains`) oder misst der jüngere darin an keinem Tag, sind es zwei Messstellen: Fehlt einem ein Stand, gilt die gewöhnliche Regel (Hochrechnung bis 14 Tage, sonst
  `meter.main-partial`). Eine Überschneidung im Vorjahr allein genügt dafür nicht, die hat auch ein Tausch mit spätem Endstand. Bei
  Wohnungszählern bleibt es bei 14 Tagen, dort sind zwei Zähler (Küche und Bad) der gewöhnliche Fall. Gemeinsame Tage zählen auch dort bei beiden
  (#1554): Bei einem Tausch ist die Summe der Verbrauch wie beim Hauptzähler, und welche Lage es ist, steht nirgends (auch die Marktlokation sagt
  es nicht, HT und NT haben dieselbe).
  Beim Wohnungszähler ist die Grenze ein einziger Tag: Ist der alte am 30.12. zuletzt abgelesen und läuft neben dem neuen seit höchstens 14 Tagen, gilt er als
  abgelöst; mit einem Stand vom 31.12. ist er bis zum Ende abgelesen, beide sind Messstellen, und dem neuen fehlt die Zeit davor. Wer erst am Ende
  des Zeitraums oder danach beginnt, ist keine Messstelle, ebenso wenig einer ohne jede Ablesung (nur Hinweis `meter.unit-not-read`,
  auch bei der eigenen Wohnung hinter dem Hauptzähler, `ownUnread`: Nur mit gewähltem Eigenanteil ändert ein nachgetragener Stand
  keinen Mieterbetrag). Haupt-
  und Bezugszähler fragen dasselbe über `partialIn`, `mainCoverage` und `landlordMisses`.
  **Boiler in der Wohnung** (#1473, `typeUseIn`): Hat eine Einheit (oder die Wohnung ihres Zimmers) mit Kaltwasserzähler laut
  Stammdaten keinen Warmwasseranschluss, sitzt ihr Warmwasserzähler hinter dem Kaltwasserzähler und zählt beim Kaltwasser nicht mit,
  außer an Tagen, für die der Kaltwasserzähler keinen Messwert hat.
- **Bezugszähler und verteilter Rest** (#98, `server/src/meterRest.ts`, `planMeterRest`): `CostItem.meterRest`
  wählt den Bezugszähler (Voreinstellung der Hauptzähler, sonst jeder Zähler), die Zähler dahinter und den
  Restschlüssel: tragen (wie bisher, #116; mit Zwischenzähler gespeichert als `standard`, Abschlussdurchsicht I2: ganz gemessen nach
  den Zählern samt der Zähler außerhalb, sonst Vermieter oder Eigenanteil nach `ownRestShare`, kurzer Hauptzähler nach den
  Zählern; nur am Hauptzähler, ohne Empfänger und ohne Teilnehmer, `standardMisplaced` in shared/meterRest.ts: sonst 400 beim
  Speichern, Meldung im Formular und in der Berechnung `meter.rest-unavailable`), im Verhältnis der Zähler, nach Fläche, Personen oder Einheiten,
  wahlweise nur für bestimmte Einheiten. Zwischenzähler haben als Ziel Vermieter, `selfUse` (Eigenanteil, privat),
  ausgeschlossen, eine Einheit oder eine Gruppe von Einheiten nach Fläche, Personen oder Einheiten. **Ohne Lücke getauscht** (#1554,
  `swappedCoverage`; `wholeSubMeters` für Abrechnung und Anlage V) zählen zwei mit demselben Ziel wie ein durchgehender: Der neue beginnt genau am Tag des letzten Stands des alten. Bei einer Lücke oder
  gemeinsamen Tagen bleibt `meter.sub-incomplete`, denn Zwischenzähler nebeneinander sind gewöhnlich.
  `Meter.scope: 'common'` („Zähler für einen Teil des Hauses“) zählt nie als Hauptzähler; gefragt wird nur bei
  kaltwasser, strom und sonstig ohne Einheit. Hinweise: `meter.rest-mixed`, `meter.rest-unavailable`,
  `meter.sub-incomplete` (Fehler: Position nicht verteilt, der Vermieter trägt sichtbar), `meter.rest-high`
  (Warnung über 20 % des Bezugsverbrauchs bei ganz gemessener Gruppe, Parameter `practice.meter-rest-high`),
  `meter.rest-not-self` (`selfUse` gewählt, Eigenanteil aber nicht erlaubt: absetzbar). Der Eigenanteil über
  `selfUse` folgt den Regeln von #116 (`ownRestShare`); der Rest des Hauptzählers aus #116 läuft jetzt über
  `planMeterRest`, ohne dass sich eine Zahl ändert. **Im Verhältnis der Zähler** nehmen Zähler von Einheiten
  außerhalb der Abrechnung keinen Teil der Differenz mehr auf (nur für neue `meterRest`-Positionen), auch nicht für die Zeit, in
  der eine Einheit oder ein Zimmer nur zeitweise außerhalb ist (#1367): Der gemessene Verbrauch dort ist abgezogen, die Differenz
  gehört den übrigen (vgl. BGH VIII ZR 69/09). Der Zähler einer nach Personen geteilten Wohnung, in der niemand Personen trägt, nimmt
  seinen Teil dagegen auf, und der Vermieter trägt ihn (#1475). Ohne Angabe und bei `standard` nehmen die Zähler außerhalb weiter teil,
  samt dem Teil ausgenommener Zimmer am Zähler ihrer Wohnung; ohne Zwischenzähler rechnen beide auf den Cent gleich (#1371).
  **Auslegung**: Der Rest folgt den Mengen der beteiligten Zähler im ganzen Zeitraum, jeder m³ bekommt denselben Aufschlag. Er wird nicht
  erst auf Tage gelegt und dort nur den gerade Beteiligten gegeben: Das wäre nicht mehr „nach den Zählern“, und wann der Rest entstand, misst niemand.
  **Misst der Bezugszähler nur einen Teil des Hauses**, sind die Teilnehmer („nur bestimmte Wohnungen
  beteiligen“) auf die Einheiten dahinter einzuschränken; Mietfuchs tut das nicht selbst. Heizung bleibt
  ausgenommen (HeizkostenV, docs/heizung.md).
- **Zimmer einer Wohnung** (#573, Entwurf `2026-11-05-wohnung-zimmer-design.md`; Speichern und Prüfungen in [db/rooms.ts](../../server/src/db/CLAUDE.md),
  Sicht der Rechnung in [shared/rooms.ts](../../shared/rooms.ts)): Eine Einheit, auf die andere mit `parentUnitId` verweisen, ist eine
  Wohnung mit Zimmern; **für die Rechnung gilt die Sicht `roomView`**, gesetzt beim Bilden des Schnappschusses, damit jeder Leser von
  Fläche und Name sie bekommt. Die Zimmer tragen ihre **wirksame Fläche** (Fläche der Wohnung × Zimmerfläche / Summe der
  Zimmerflächen, die ganze Wohnung mit Küche, Bad und Flur zählt so genau einmal) und den Namen „<Zimmer> in der Wohnung <Wohnung>“
  (`roomName`); die Wohnung selbst steht in keiner Verteilbasis (Fläche 0, `participates` und `selfUsed` false), nur ihre Kennung bleibt
  für die Zähler. Ohne `parentUnitId` ist die Sicht der Bestand selbst, keine Zahl wandert. **Der Schlüssel „Einheiten“ zählt die Wohnung
  einmal**, nicht je Zimmer; ebenso „laut Gemeinschaftsabrechnung“ nach Wohneinheiten, und ihre MEA gehen nach dem Verhältnis
  der Zimmerflächen auf die Zimmer (`roomShares`, die Wohnung trägt 0). **Der Zähler der Wohnung** (Kaltwasser, Strom, Sonstiges) misst den Verbrauch der Wohnung, nicht des
  Zimmers (§ 556a Abs. 1 Satz 2 BGB): Er geht beim Schlüssel `meter` zuerst auf die Wohnung und innerhalb auf **alle** Zimmer nach
  `CostItem.roomSplit` (`area`, Voreinstellung: wirksame Fläche mal Tage; `persons`: Personentage mit Leerstand nach #177), in Mengen,
  das Geld entsteht danach einmal gerundet (#202). Geteilt wird der Verbrauch des ganzen Zeitraums, nicht je Abschnitt: Eine Zwischenablesung
  beim Mieterwechsel im Zimmer bleibt unbeachtet (Festlegung, #1582). Der Teil leerer Tage, ausgenommener Zimmer und Zimmer außerhalb der Basis steht beim
  Vermieter und geht nie an die übrigen Zimmer, die leeren Tage als Leerstand, das Übrige als außerhalb (#1368). Hat ein Zimmer einen eigenen Zähler **derselben Art**, misst der der Wohnung ihn mit:
  die Position wird nicht verteilt (Fehler, Betrag beim Vermieter). Ein Warmwasserzähler im Zimmer neben dem Kaltwasserzähler der
  Wohnung misst eine eigene Leitung (wie `measures` bei jeder Wohnung): Das Zimmer zahlt seinen Teil der Wohnung und sein Warmwasser,
  in beiden Zweigen (mit und ohne Bezugszähler). Beheizte Fläche und umbauter Raum einer Heizanlage, die nur für die Wohnung
  eingetragen sind, gehen wie die Fläche nach `roomShares` auf die Zimmer; ein eigener Wert des Zimmers geht vor (`unitBasisValue` in
  shared/heatingPeriod.ts, in calc.ts und `guardBasisValues`). Wärme, Warmwasser und Heizkostenverteiler hängen am Zimmer; ein
  Wärmezähler der ganzen Wohnung wäre keine Verbrauchserfassung je Nutzer (§ 12 Abs. 1 HeizkostenV, 15 % Kürzung), Auslegung und
  Festlegungen im Lexikon `roomOfFlat`. Hinweise: `unit.rooms-area` (Wohnung ohne Fläche, es gelten die Zimmerflächen),
  `rooms.outside-basis` (ein Zimmer außerhalb der Basis, sein Teil bleibt beim Vermieter), `rooms.household-cost` (Kosten nur
  der Wohnung, etwa Strom oder Internet der WG, sind keine Betriebskosten: § 556 Abs. 1 und 4 BGB, § 1 BetrKV; Wasser, Entwässerung
  und Heizung ausgenommen), `rooms.zero-area` (Zimmer mit 0 m²: Es zählt **bei jedem Schlüssel** geschätzt mit der durchschnittlichen Fläche der
  übrigen beteiligten, ohne eine einzige Fläche teilen die beteiligten zu gleichen Teilen (#1615, #1627). `withRoomEstimates` in kernel/roomAreas.ts ergänzt
  den Schnappschuss **an einer Stelle**, in `snapshotOfPeriod`; Abrechnung, Heizkosten und Anlage V lesen nur ergänzte Flächen, die eingetragene steht in
  `rooms.enteredArea`. Die Zimmer ergeben weiter die Fläche ihrer Wohnung; hat sie keine, wächst sie um die Schätzung. **Ausnahme CO₂-Einstufung** (`stageAreaOf`): Mehr m² senkten die Stufe zulasten der
  Mieter, deshalb zählt dort nur das Eingetragene (`co2.room-area-missing`). Fehlt auch der Wert für die Grundkosten der Heizung, schätzt ihn `heatBasisOf`.
  Leser neben der Rechnung (Brief, Einrichtung, Monatsinformation) nehmen `unitsAsBilled`. Welche Position den
  Hinweis auslöst, sagt `guessedFlats`, beim Zähler erst die Verteilung), `rooms.zero-area-outside`
  (das ganze Jahr nicht beteiligt und ohne Mietverhältnis, etwa ein Abstellraum: Es bleibt bei 0). Die Oberfläche bietet nur an, was der Server annimmt
  (`parentUnitOptions` in client/src/unitForm.ts,
  `showsRoomSplit` in costForm.ts, `meterTypeChoices` in meterForm.ts); **der Wechsel einer im Ganzen vermieteten Wohnung zur WG
  ist kein Merkmal**, das Lexikon beschreibt den Weg (alte Wohnung ab dem Umbau per Nutzungswechsel herausnehmen, neue Wohnung mit
  Zimmern anlegen).
- **Leerstand beim Personenschlüssel** (#177): Jede vermietbare Wohnung der Basis zählt je Tag ohne
  Mietverhältnis mit `VACANCY_PERSONS` (1) Personen; der Anteil bleibt als `vacancy` beim Vermieter.
  **Das ist eine Auslegung an genau einer Stelle** (höchstrichterlich nicht geklärt; VIII ZR 159/05,
  VIII ZR 180/12), Hinweis `basis.vacancy-persons` und Lexikon sagen das. `item.no-basis` hängt an
  den Personentagen der Bewohner (`occupantPersonDays`). **Wohnung ist, was Fläche hat oder bewohnt
  ist** (`isDwelling`, wie bei § 2 HeizkostenV): eine leere Garage ohne Fläche ist kein Leerstand
  (eine ganz leere meldet `basis.vacancy-no-area`). **Bewohnt** ist sie, wenn an einem Tag des Zeitraums ein
  Mietverhältnis mit Personen dort ist, auch in der Zeit außerhalb der Abrechnung (#1428), oder in der Zeit der Eigennutzung die
  eigene Personenzahl eingetragen ist. Mit und ohne Nutzungswechsel dieselbe Regel (`residenceRules`).
- **Tage, an denen niemand Personen trägt** (#1421): Der Personenschlüssel teilt nach Personentagen über den ganzen
  Zeitraum, ohne Abschnitte. Trägt an einem Tag keine Einheit der Basis der Position Personen, bleibt der Teil des Betrags
  für diesen Tag (nach Tagen, auch bei Heizkosten mit freiem Schlüssel) beim Vermieter unter `vacancy`, mit Warnung
  `persons.gap`; verteilt wird nur der Rest. Dieselbe Regel wie ein Abschnitt ohne Gewicht bei Fläche und Einheiten (#1406).
  Personen trägt: ein Mietverhältnis mit Kostentag und mindestens einer Person, eine leere Wohnung in ihrer vermieteten Zeit
  (nicht die leere Garage ohne Fläche), eine selbstgenutzte Einheit mit eingetragener Personenzahl. Steht an einem Tag ohne
  Personen eine selbstgenutzte Einheit ohne Personenzahl in der Basis, ist der Teil `selfUse` statt `vacancy` (in der Anlage V
  privat); trägt an dem Tag sonst jemand Personen, tragen die Mieter ihren Anteil wie bisher mit (`basis.self-no-persons`).
  Das gilt je Tag auch, wenn im ganzen Zeitraum niemand Personen trägt und die Position deshalb nichts verteilt.
- **Eigene Wohnung ohne Personenzahl** (#1424): Wie viel nach Personen auf den eigenen Haushalt entfiele, weiß dann niemand, und
  für die Tage ihrer Eigennutzung soll die fehlende Angabe nicht zu einem Abzug in der Anlage V führen. An diesen Tagen ist deshalb alles, was
  nach Personen als Leerstand beim Vermieter bliebe, `selfUse`. Findet die Position keine Verteilbasis (Mieter mit 0 Personen),
  bleibt es in der Abrechnung bei `noBasis`; den privaten Teil (Betrag mal Tage der Eigennutzung) trägt die Zeile des
  Vermieters als `selfWithoutBasisCents`, gelesen nur von der Anlage V. Umgebucht wird nach dem Runden und nur zwischen den Zeilen
  des Vermieters, kein Mieterbetrag ändert sich. Verworfen: nach Fläche oder mit einer angenommenen Person teilen, beides weist
  ab zwei eigenen Personen zu viel als abziehbar aus. Eine eingetragene 0 ist eine Angabe; Gewerbe und Garagen ohne Fläche haben
  keinen Haushalt. Mit Einheiten außerhalb der Abrechnung teilt die Anlage V weiter nach der Fläche des Gebäudes.
  Dieselbe Regel gilt innerhalb einer Wohnung, deren Zähler nach Personen auf die Zimmer geteilt wird (#1450, `moveOwnRooms`):
  Fehlt beim selbst genutzten Zimmer die Personenzahl, ist der Leerstand der übrigen Zimmer an diesen Tagen Eigenanteil. Hat kein
  Zimmer Personen (`noBasis`), ist es der Teil dieser Tage an der Menge der Wohnung. `keyUsageOf` zählt für die Besitzzeit gleich.
  **Nur für diese Tage**: Ist die Wohnung einen Teil des Zeitraums nicht selbst genutzt, bleibt der Leerstand der übrigen Zeit abziehbar,
  und der private Teil kann unter dem liegen, der sich mit eingetragener Personenzahl ergäbe (365 €, eigen bis 30.06., danach leer, die
  zweite Wohnung leer: ohne Angabe 120,34 €, mit 2 Personen 145,04 €). Deshalb nennt der Hinweis Zeit, Betrag und Angabe, einmal je Wohnung (#1472).
  **Die Tage stehen an einer Stelle**, `personDaySpans` in
  [kernel/context.ts](../../server/src/kernel/context.ts), für `keyRaws`, den Mehrbetrag einer Überschneidung und die
  Besitzzeit (`keyUsageOf`). Trägt an jedem Tag jemand Personen, ist der Faktor genau 1 und kein Cent ändert sich. Beim
  Vorwegabzug mit Umbau im Zeitraum (`dayKeyRaws`) gilt dasselbe je Seite (#1422, #1447); ein Tag, an dem es wegen des
  Umbaus keine Einheit dieser Seite gibt, trägt nichts, und jeder ihrer übrigen Tage wiegt mehr, auch die des Vermieters (`weighSide`, #1591); nach Geräten zählt er auch im Topf nicht (`deviceSide`). Das gilt für Fläche, Einheiten, Personen und
  Geräte, siehe Entwurf zum Vorwegabzug, 3.1.
- **Überschneidende Mietverhältnisse einer Wohnung** (#204): Die Regel (ein gemeinsamer Tag) steht
  einmal in [shared/tenancyOverlap.ts](../../shared/tenancyOverlap.ts). Gerechnet wird wie erfasst,
  mit `tenancy.overlap` (`error`) und beziffertem Mehrbetrag (`overlapExtra`): je Position, was die
  Wohnung ohne die doppelten Tage **eines** der beiden weniger trüge, beide Lesarten, Kosten und
  Gutschriften getrennt, je Position zur Seite „zu viel“ geklemmt. Beim Personenschlüssel wird neu
  geteilt. Der Server lehnt nicht ab, Validator, Umstieg und Backup rücken nichts gerade; die
  Stammdaten fragen beim Speichern nach. In der eigenen Heizkostenabrechnung gilt dasselbe, und der Verbrauch der Wohnung
  zählt gegenüber den Nachbarn einmal (#1426, docs/heizung.md);
  der Mehrbetrag ist dort, was der Heizplan beiden für die gemeinsamen Tage zurechnet (`sharedWeightsOf`, #1435). Hebt der Überhang den übrigen Anteil des Vermieters genau auf, bleibt dessen Zeile
  über 0 € mit ihren Teilen stehen (#1436), denn die Anlage V liest den Eigenanteil aus ihr. Ein Auszug vor dem Einzug aus einem älteren Bestand ist kein
  Halter und wird mit `tenancy.end-before-start` (`error`) gemeldet.

## Mietmodell und Staffeln

- **Nebenkostenmodell am Mietverhältnis** (#93): `costModel` (kalt) und `heatingModel` (Kostenart
  „Heizung und Warmwasser“, `HEATING_CATEGORY`), je `settlement | flatRate | inclusive`, fehlend
  `settlement`; beim Heizmodell zusätzlich `selfSupply` (wird über `allocationModel` als
  `settlement` gelesen). Pauschale und Inklusivmiete **bleiben in der Verteilbasis**; ihr Anteil
  fällt dem Vermieter zu, **nicht als Eigenanteil** (abziehbar). Bleibt die Abrechnung leer und gibt
  es keine Vorauszahlung, steht das Mietverhältnis in `notSettled`. **Die Pauschale hat eine eigene
  Staffel** (`flat_rates`): das Mietkonto führt sie im Soll, die Abrechnung rechnet sie nie an.
  Warnung nach § 2 HeizkostenV außerhalb des selbstbewohnten Zweifamilienhauses. Die drei Listen
  der Kostenarten (Oberfläche, KI-Schema, Anlage V) hält categories.test.ts zusammen.
- **Staffeln statt Neuanlage**: Personenzahl (`personHistory`, ab Datum; die erste gilt ab Einzug),
  Vorauszahlung (`prepayments`, ab Monat), Kaltmiete (`baseRents`). Die tatsächlich gezahlten
  Vorauszahlungen je Zeitraum (`prepaymentOverrides`) haben Vorrang, denn anzusetzen ist das
  Geleistete (VIII ZR 240/10, Rn. 16); ohne Eintrag rechnet Mietfuchs mit dem Soll, und
  `prepayment.arrears` weist darauf hin.
- **Die Monatsregel steht an einer Stelle** (#311, `monthShare`, `rateInMonth` in shared/monthRate.ts) für Abrechnung und
  Mietkonto: Ein Monat zählt, sobald das Mietverhältnis an einem seiner Tage besteht; im
  angebrochenen Monat `round(Rate × Tage / Tage des Monats)`, bei getrennter Heizstaffel je Staffel
  gerundet. **Das ist eine Auslegung** (Kalendertage wie auf der Kostenseite; 1/30 wäre ebenso
  vertretbar), `prepayment.partial-month` (`hint`) nennt sie. Eine Invariante hält Abrechnung und
  Mietkonto je Mietverhältnis gleich.
- **Stellplatz am Mietverhältnis** (#829): `parking` (`included | separate`, fehlend = keiner), `parkingLabel`,
  `parkingRents` (Staffel, nur bei `separate`) in eigenen Tabellen `tenancy_parking` und `parking_rents` (Migration
  0115). `monthSoll` liest die Staffel nur bei `separate` (eine übrig gebliebene zählte doppelt) als Bestandteil
  `parkingRent`, Klasse B der Tilgung wie Kaltmiete und Pauschale. Mietkonto: `parkingRentCents`/`parkingRentYearCents`
  nur in Zeilen mit Staffel, im Soll und in `openRentCents`. Steuer: zählt zu `rentCents` (Zeile 15/18), dazu
  `parkingCents` und `parkingRentSollCents` (in `baseRentSollCents` enthalten), nur wenn es ihn gibt; Zeile 26 (Garagen)
  trennt Mietfuchs nicht ab. Verbilligte Vermietung: im Entgelt. Die Verteilung der Abrechnung liest keines der Felder (Invariante in
  calc-stellplatz.test.ts); nur der Hinweis `caretaker.fee` nimmt den Stellplatz in die Obergrenze der Verrechnung
  (`caretakerFeeInMonth`) und nennt deshalb mit ihm weniger als getrennt ausgezahlt, Anteile und Beträge bleiben gleich. Mieterhöhung: `countingReferenceDay` zählt jede Änderung der Stellplatzstaffel als Bezugstag,
  `capOf` rechnet die Kappungsgrenze auf Kaltmiete plus Stellplatz am Stichtag und zieht den Stellplatz im Monat vor dem
  Wirksamwerden ab (BGH VIII ZR 249/23 Rn. 42, 44: Grenze über die Nettokaltmiete von Wohnung und Stellplatz zusammen;
  Rn. 43 lässt nur die Methode der Vergleichsmiete offen). Vergleichswohnungen mit `included` werden
  mit Grund weggelassen. Für die Umsatzsteuer (#316) ist die Angabe nur Datengrundlage.
  **Angelegter Stellplatz** (#1313): `parkingUnitId` in `tenancy_parking_units`, eine Einheit der Art `stellplatz` desselben Objekts.
  Belegt ist er je Abschnitt mit einer Miete über 0 (`parkingSpans`), mit 0 € immer frei; ganz ohne Miete wird die Zuordnung abgelehnt (`linkedWithoutRent`).
  Belegung und Leerstand lesen sie über `withParkingUse`; Abrechnung, Mietkonto und Steuer nie (Invariante in parking.test.ts).
  Einen Anteil des Stellplatzes trägt deshalb der Vermieter wie bei Leerstand: Ihn auf den Mieter der Wohnung umzulegen, wäre eine
  Entscheidung über die Vereinbarung im Vertrag. Doppelbelegung, Art und Objekt prüft db/parkingUnits.ts von beiden Seiten.
- **Zeiträume** sind ISO-Strings mit inklusiven Grenzen in UTC; `end: null` = offen.

## Zähler

- Ablesungen → Segmente (`meterSegments`), tagesanteilig interpoliert (`consumptionInPeriod`).
  Zählerwechsel über `replacement: true` + `oldEndValue`. Warnungen bei negativem Verbrauch, bei
  **Wechsel ohne `oldEndValue`** (#83; gefragt wird nach `null`, denn 0 ist eine Angabe; es entsteht
  kein Segment) und bei **zwei Ablesungen am selben Tag** (#69; die Differenz wird nicht verteilt,
  welche stimmt, weiß nur der Vermieter). In allen drei Fällen zahlt die Lücke nicht der Vermieter,
  sondern ein anderer Mieter, weil Zähler und Nenner gemeinsam schrumpfen (nur die Lücke eines Wechsels ohne Endstand trägt neben einem Hauptzähler der Vermieter, #1539);
  sonst ist die Warnung das Einzige, was darauf stößt. Validator und Schema lehnen solche Bestände bewusst nicht ab.
- **Reihenfolge der Ablesungen** (#1361, [shared/readingOrder.ts](../../shared/readingOrder.ts)): nach dem Tag, am selben Tag wie gespeichert.
  Ausnahme sind mehrere Zählerwechsel eines Tages, deren Reihenfolge sich in der Oberfläche nicht ändern lässt. **Oberste Regel: Was
  0.29.0 richtig rechnete, ändert sich nie** (zaehlerwechsel-029.test.ts rechnet Zufallszähler mit dem Kern von 0.29.0 gegen). Umgestellt
  wird deshalb nur der Tag, der selbst **am Rand** zurückspringt (von der Ablesung des Tages davor zur ersten des Tages, von der letzten
  des Tages zur Ablesung des Tages danach; eine gewöhnliche Ablesung desselben Tages ist kein Rand), und nur, wenn genau ein anderes
  Ergebnis ganz ohne Rücksprung bleibt. Ein Nachbartag wird nie mit umgestellt; zwei falsch gespeicherte Tage hintereinander blockieren einander. Zwei Würfe davor scheiterten
  an dieser Regel: Verketten allein nach den Ständen des Tages drehte den richtig gespeicherten Wiedereinbau des alten Geräts um (1.300
  auf 0, dann 0,2 auf 1.300), und ein Auslöser, der auch die Stände zwischen den Wechseln prüfte, drehte einen richtig gespeicherten Tag
  wegen eines Tippfehlers dort um (1.300 auf 5 statt 0). **Unkorrigiert bleibt, wie in 0.29.0**, was am Rand nicht auffällt: ab drei
  Wechseln die in der Mitte vertauschten, und ohne Ablesung davor fast jede Reihenfolge, auch der umgekehrt gespeicherte Wiedereinbau;
  einen eigenen Hinweis gibt es dafür nicht. Zwei Ausnahmen von der obersten Regel sind benannt und im Test gedeckelt, beide nur mit
  Tippfehler: ein Tippfehler genau am Rand eines richtig gespeicherten Tages, und ein falsch gespeicherter Tag mit Tippfehler, an dem 0.29.0
  einen Teil der Zeiträume richtig hatte. **Offen**: Ein Ausschnitt der Liste (`readingsUsedFor`), danach neu geordnet, kann anders stehen als
  die ganze Liste; das betrifft nur Hinweise. `keepOrder` dort hieße, die Ablesungen des Bestands selbst zu markieren, und unterbleibt. Bei zwei Tarifen entscheidet die Summe einmal, HT und NT folgen (`keepOrder`), sonst gingen
  sie nicht in ihr auf. Jede Stelle, die den Stand eines Tages liest (Verbrauch, eigene Heizkostenabrechnung, Versorgungszähler, jüngster
  Stand, Rückfrage, Sperre, Schnittstelle), fragt dieselbe Funktion und ordnet den ganzen Bestand des Zählers, nie einen Ausschnitt.
- **Einen Zählerwechsel zurücknehmen** (#1334, [shared/meterReplacement.ts](../../shared/meterReplacement.ts)): Löschen, Haken entfernen
  und Verschieben über andere Ablesungen hinweg ließen den neuen Stand gegen den alten zählen, oft ohne jede Warnung (das neue Gerät hat
  den alten Stand überholt). Der Server lehnt ab; `sameDevice` ist die ausdrückliche Angabe „nicht getauscht“ und gilt nur, wenn die
  Stände nicht rückwärts liefen. Eine gewöhnliche Ablesung darf über einen Wechsel hinweg, aber nur mit `otherDevice` (der Stand stimmt
  dort), denn eine Datumsberichtigung sieht genauso aus wie ein Fehler. Der Rücksprung im Verlauf ist frei, er kehrt in einen gültigen Stand zurück.
- **Diese Warnungen erscheinen nie auf der Abrechnung**, nur über `consumptionOverview` auf der
  Zähler-Seite und im Cockpit (Ampel „Zählerstände“ rot): Die Abrechnung ist das Dokument für den
  Mieter. **Ausnahme, mit eigenen Codes** (die Stufe hängt am Code), sobald der Zähler in den Verbrauchsschlüssel
  einer Position eingeht (Schlüssel `meter`, mit und ohne Bezugszähler; `negativeInKey`, `futureInKey`):
  `meter.negative-in-key` (`error`), **gefragt je Empfänger, nicht je Segment** (`recipientSpans`): Empfänger eines
  Wohnungszählers sind jedes Mietverhältnis der Einheit über seine Zeit im Zeitraum und jede Spanne dazwischen
  (Leerstand, Eigennutzung, außerhalb; geteilt, wo die Nutzung wechselt), und ein Empfänger mit negativem Verbrauch
  dieses Zählers ist der Fehler; der gemeinsame Abschnitt einer Überschneidung zählt nicht für sich (dort steht
  `tenancy.overlap`). Ein Zwischenzähler geht nur als Summe des Zeitraums ein. Verglichen wird ungerundet gegen
  `NEGATIVE_NOISE` (nur Gleitkommarest): 12,345 auf 12,344 MWh ergibt sonst negative Cent ohne Hinweis. Der Fehler wird
  vor dem Plan des Rests geprüft und kann deshalb `meter.rest-mixed`, `meter.sub-incomplete` und
  `meter.rest-unavailable` derselben Position verdrängen; die Zahlen sind dieselben (nicht verteilt). Ein Rücksprung, der sich
  beim selben Empfänger ausgleicht (Schätzwert mitten im Jahr), ändert keine Abrechnung; die
  Warnung `meter.negative` nennt ihn in Übersicht und Abrechnung mit beiden Ständen (#1510, `dentInKey`). Haupt- und Bezugszähler lösen nie aus: Sie gehen nur als Summe ein, und eine Summe, die nicht
  trägt, behandelt wie bisher der Plan des Rests (`meter.sub-exceeds-main`, `meter.rest-unavailable`). **Die Position
  wird beim Fehler nicht verteilt**, der Vermieter trägt sichtbar (wie `meter.sub-incomplete`, nicht wie
  `tenancy.overlap`): Wie erfasst gerechnet wäre ein Anteil negativ und die übrigen entsprechend zu hoch, das heilt
  keine Kürzung. `meter.reading-future` (`warning`) bei einer benutzten Ablesung (`readingsUsedFor`) mit Datum mehr als
  einen Tag nach dem Stichtag `asOf`; verteilt wird wie erfasst, denn tagesanteilig zwischen zwei Ablesungen zu rechnen
  ist die Regel, und ob das Datum falsch ist, weiß nur der Vermieter. Derselbe Code steht in `consumptionOverview` (dort
  mit `asOf` der Route; ohne Stichtag kein Hinweis). Die eigene Heizkostenabrechnung (`heatingSystem`) hat dafür ihre
  eigene Prüfung: Ein rückwärts laufender Wärmezähler und ein Endstand weit in der Zukunft ergeben dort
  `heating.self-incomplete` (`error`, nicht verteilt; docs/heizung.md). Hinweise der Abrechnung stehen nur in der Zone
  „Zu prüfen“ (`no-print`), nie auf dem Blatt des Mieters.
- **Zeitraum gedeckt** (`ConsumptionOverviewRow.periodCovered`, `periodGap`, `periodSlack`, `lastReadingOn`,
  `longUnread`; `uncoveredSpan`): Die Ampel „Zählerstände“ fragt nicht mehr nach `readingCount` (alle Ablesungen aller
  Jahre, ab dem zweiten Jahr immer mindestens zwei; das Feld bleibt für die Zähler-Seite), sondern ob jeder Tag in einem
  Segment liegt (wie `coveredDays`, die Regel des Hauptzählers und von `meter.unit-partial`). **Beide Enden gleich**:
  Die Spanne ist der Zeitraum. Sie beginnt später nur, wenn der Zähler nachweislich erst im Zeitraum eingebaut ist
  (`installedOn`, oder er ist Nachfolger) oder wenn in der Wohnung vorher niemand wohnte (erstes Mietverhältnis im
  Zeitraum, keine Eigennutzung, kein Nutzungswechsel; wie `neededDays`: neu angelegter Bestand mit Anfangsstand beim
  Einzug). Sie endet früher nur, wenn ein Nachfolger anschließt. Eine späte erste Ablesung allein verschiebt nichts.
  **Nachfolger** ist, wer nach `meterPlaces` ablöst (#1496, dieselbe Regel wie in der Abrechnung), am selben Platz (dieselbe Wohnung; ohne
  Wohnung dieselbe Sparte, derselbe `scope`, dieselbe Anlage, also Hauptzähler durch Hauptzähler). Liegen im Zeitraum Tage zwischen
  der letzten Ablesung des alten und der ersten des neuen, fehlen sie beim alten: Ein Monate später eingebauter zweiter
  Heizkostenverteiler verdeckt keinen fehlenden Endstand. Nur für einen, der erst am Ende des Zeitraums oder danach beginnt (dort keine
  Messstelle), gilt hier weiter: höchstens `READING_EDGE_DAYS`, 14 Tage, nach der letzten des alten.
  **Tausch mit Abstand** (#1496, `lateSwaps`): Endete der alte vor dem Zeitraum und begann der neue mehr als 14 Tage danach, kann der alte auch
  vergessen sein. Gerechnet wird wie beim Tausch, gesagt wird es: `meter.replaced-late` (Warnung) in Übersicht, eigener gelber Cockpit-Zeile
  und, wo der Betrag daran hängt, in der Abrechnung, solange der neue erst im vorigen Zeitraum oder später begann. Misst der neue schon den
  ganzen vorigen Zeitraum, bleibt an beiden Stellen nur der ruhige Hinweis `meter.replaced-assumed`, sonst käme die Warnung jedes Jahr wieder.
  **Überschneiden sich die Ablesungen** (#1510, `overlap`: der alte endet im Zeitraum, aber nach dem ersten Stand des neuen), fragt die
  Übersicht ebenso (`meter.replaced-late`), die Abrechnung mit `meter.replaced-assumed`. Ein Tausch am selben Tag oder binnen 14 Tagen danach
  bleibt still. Jeder Text nennt, was die Frage beendet: den Endstand zum Tag des Einbaus,
  bei einer Überschneidung den berichtigten Tag. Das Cockpit nennt keinen Zähler zweimal
  (`SAID_ELSEWHERE` in cockpitChecklist.ts).
  **Spielraum am Rand** (`readingSlackDays`): Einem Wohnungszähler dürfen am Anfang und Ende zusammen höchstens 14
  Tage und höchstens 4 % der Tage des Zeitraums fehlen (Rumpf von vier Monaten: 4 Tage). Die Abrechnung rechnet solche
  Tage ohne Hinweis nicht mit (hochgerechnet wird nichts); das Cockpit bleibt grün und nennt sie als Zusatz
  (`periodSlack`, `slackDetail`). Der Zähler ohne Wohnung hat an keinem Ende Spielraum: Das Cockpit ist nie grün, wo
  die Abrechnung `meter.main-partial` meldet. Die Zahlen stehen als Konstanten in kernel/readings.ts, nicht im Register: Es sind
  Schwellen und keine Rechtsregel. In der Abrechnung begrenzen sie nur, wie viele Tage dem Hauptzähler fehlen dürfen (#1483). Die rote Zeile nennt die fehlenden Tage (`incompleteDetail` in
  client/src/meterCheck.ts) und bei `longUnread` (letzte Ablesung weiter als der Spielraum vor dem Zeitraum) den Tag
  und den Weg für einen getauschten Zähler. **Zum Löschen rät sie nie**: Mit dem Zähler gingen seine Ablesungen, und
  eine offene Abrechnung früherer Jahre rechnete die Wohnung ohne Zähler. **Einbaudatum bei jedem Zähler**: Das
  Feld „Eingebaut am“ (`installedOn`) steht im Zählerformular für jede Sparte (`meterBody` schickt es immer, der Server
  nahm es schon für jeden Zähler an), und fehlt einem Zähler der Anfang, nennt die Zeile es als Ausweg. Die Regeln der
  Fernablesbarkeit lesen es weiter nur bei Geräten der Heizanlage mit Antwort „nicht fernablesbar“ (remoteReading.ts,
  monthlyInfo.ts); für andere Zähler ändert es dort nichts. Bekannte Grenze: Ein ausgebauter Wohnungszähler ohne
  Nachfolger bleibt in jedem Folgejahr rot (ein Feld „ausgebaut am“ kennt das Modell nicht).
- **Zähler vorhanden, aber nicht abgelesen** (`meter.unit-not-read`, `warning`, Ziel der Zähler): Hat eine Einheit einen
  Zähler der Sparte, dessen Ablesungen den Zeitraum gar nicht decken, rechnet der Schlüssel `meter` (ohne
  Bezugszähler) wie ohne Zähler, sagt es aber mit eigenem Text; `meter.unit-without-meter` nennt nur noch Einheiten
  ohne Zähler, Wortlaut unverändert. Je Zähler einmal (der Zähler einer Wohnung mit Zimmern nennt seine Zimmer, dann
  mit dem Rat zum fehlenden Anschluss). Neben „Kein Verbrauch erfasst“ steht er zusätzlich. Im Zweig mit Bezugszähler
  (`meterRest`) bleibt es beim bisherigen Text.
- **Zwei Tarife** (#1023, [shared/tariffs.ts](../../shared/tariffs.ts)): Verteilt wird die Summe HT + NT (`Reading.value`), HT und NT
  stehen nur in der Übersicht (`ConsumptionOverviewRow.tariffs`, Warnung `meter.tariff-negative`). Ein solcher Zähler verteilt auf den Cent
  wie zwei einzelne Zähler (calc-zwei-tarife.test.ts); beide Wege gelten. **Beide Stände sind an jedem neuen und geänderten Stand Pflicht**, außer vor dem
  Übergang (`tariffStart`: Umstellung oder Wechsel von einem Tarif); dort gibt es genau einen Wert, und Feld oder Meldung sagen, welchen
  (`singleStandHint`). Ein Wert ohne Übergang im Bestand ist deshalb immer eine Summe, und der Übergang ist nicht löschbar, solange
  Stände mit NT an ihm hängen (`tariffRemoval`); mit dem letzten verliert der Zähler den zweiten Tarif. **Umgestellt wird ein Zähler mit Ständen nur mit einem Zählerwechsel** (`newTwoTariffs`), sonst zählte der erste
  Stand des neuen Geräts gegen den letzten des alten; `readingsAreSum` ist die ausdrückliche Ausnahme für dasselbe Gerät. War bisher nur
  HT abgelesen (`lastLowValue`), steht am letzten alten Stand ein Zählerwechsel von HT auf die Summe (`withLowFrom`), sonst wäre der ganze
  Stand NT auf einmal Verbrauch. Ein neues Gerät ist das nicht: `isTariffSwitch` erkennt die Umstellung daran, dass HT dort weiterläuft, wo es
  endete; Eichfrist, Liste und Schnittstelle (`tariffSwitch`) unterscheiden danach. Zählt deshalb im Zeitraum nur HT, warnt `meter.tariffs-mixed`
  an der Abrechnung; NT an der Ablesung davor nachgetragen rückt die Umstellung vor (`moveSwitch`). Eine Stromrechnung über zwei
  Heizperioden mit der Umstellung darin teilt fuel.ts nach HT allein (`comparableQuantities`), nie HT gegen HT und NT. Die Folgen von
  Eingaben prüft invariant-zwei-tarife.test.ts. Stände ohne NT nach einem Wechsel auf zwei Tarife lehnt `singleStandsAfter` ab. Dass die Summe
  § 556a Abs. 1 Satz 2 BGB genügt, ist Auslegung, ein Urteil fand sich nicht (gesucht 25.12.2026). Eigene Preise je Tarif: #1318.
- **Einheiten** (#342, [shared/meterUnits.ts](../../shared/meterUnits.ts)): Text am Zähler, beim Lesen
  normiert (`unitKey`), keine Migration. Wärme kWh/MWh/GJ, Wasser m³/l, Strom kWh/MWh als exakte
  Brüche; Heizkostenverteiler und „Sonstiges“ (auch Gas) ohne Umrechnung. **Leitsatz: Ein Bestand,
  der vorher richtig rechnete, ändert sich nicht.** Wer Verbräuche mehrerer Zähler addiert, fragt
  `unitScale`, **nur mit den Zählern, die im Zeitraum beitragen**. `relative` (Verbrauchsschlüssel,
  eigene Heizkostenabrechnung): einheitlich heißt Faktor 1, auch bei MWh oder unbekannter Einheit;
  nur gemischt bekannte Einheiten werden umgerechnet (dann `heating.estimate-base-unit` bei einer
  Schätzung im Topf). `base` (absolute Vergleiche: α, Volumenvorschlag, monatliche Information, § 6a
  in kWh) rechnet bekannte Einheiten immer um. Ohne Einheit gilt der Zähler wie die übrigen; eine
  für die Sparte unbekannte sperrt nicht (`meter.unit-unknown`, warning); `meter.units-mixed`
  (error) nur bei verschiedenen bekannten Größen ohne Umrechnung. Der Server prüft nur eine neue
  oder geänderte Einheit (`acceptMeterUnit`, Muster der IBAN) und nimmt bei Sparten mit Auswahl keine
  neue leere an.
- **Eichfrist** (#98) ist eine Warnung, keine Sperre: `meters.calibrated_until` (Jahr, mit dessen
  Ende die Frist endet, § 34 Abs. 2 MessEV) ergibt `meter.calibration-overdue` nur in
  `consumptionOverview`, nie auf der Abrechnung (die Regel hat `scope: 'meters'`, `rulesFor` lässt
  sie aus dem Rechtsstand). Geprüft wird die jüngste Ablesung, die der Zeitraum benutzt
  (`readingsUsedFor` in calibration.ts); nach einem Wechsel am letzten Tag kein Hinweis. Cockpit:
  eigene gelbe Zeile, nicht in der Ampel „Zählerstände“. Heizkostenverteiler haben kein Eichjahr
  (gesendet: 400). Fristen im Register (`messev.calibration-years`): ab 2015 Kaltwasser 6,
  Warmwasser und Wärme 5 Jahre, ab 03.11.2021 je 6. Die Änderungsverordnung vom 26.10.2021 enthält
  keine Übergangsregel. Mietfuchs wendet die Frist von 6 Jahren auch auf Fristen an, die am
  03.11.2021 noch liefen; eine schon abgelaufene Frist lebt nicht wieder auf. Das ist eine
  Auslegung. Gerechnet wird sie in `calibrationEnd` (shared/calibration.ts). Keiner Behörde oder keinem Messdienst
  zugeschrieben; Hinweis, Regel und Lexikon zitieren VIII ZR 112/10 nur mit dem Wortlaut von
  Leitsatz c (calibration.test.ts hält beides fest). Gas- und Stromzähler: Feld ohne Vorschlag.
  **Beim Zählerwechsel** nimmt `POST /api/readings` mit `replacement: true` ein `newCalibratedUntil` mit
  (`createReading` in db/repository.ts): das Jahr des neuen Geräts, in einer Transaktion mit der Ablesung an den
  Zähler geschrieben und geprüft wie dort (`guardMeter`); ohne Wechsel 400, `null` wie nicht gesendet, im `PUT` einer
  Ablesung 400. Gefragt wird nur im Fenster der Seite Zähler, nicht im Eingang. Das bisherige Jahr wird ersetzt, nicht
  aufbewahrt: Für einen Zeitraum, in dem das ausgebaute Gerät schon abgelaufen war, entfällt dessen Warnung
  (bekannte Grenze; das Jahr je Gerät hieße eine Spalte an der Ablesung).
- **Geschätzte Ablesung** (#98, [readingEstimate.ts](../../server/src/readingEstimate.ts)): `readings.estimated` (nur `1` oder `NULL`) mit
  `estimate_reason` (Pflicht bei einer Schätzung, sonst `NULL`; Bedingungen in Schritt 0091, Spalten in 0090, getrennt wie
  0085/0086). Das Repository rückt `estimated: false` samt Begründung zu „abgelesen“ gerade und lehnt eine Schätzung ohne
  Begründung mit einem Satz ab (400). **Keine Zahl ändert sich**: gerechnet wird mit dem Stand wie mit einem abgelesenen.
  Benutzt ist eine Ablesung nach `readingsUsedFor` (wie die Eichfrist). Die Zähler-Seite zeigt `meter.reading-estimated`
  (hint, Regel `meter-estimate` mit `scope: 'meters'`, nie im Rechtsstand einer Abrechnung); beim Mieter hängt
  `estimatedSuffix` „; geschätzt: „Zähler“ Stand vom … („Begründung“)“ an den Text seiner Zeile (Verbrauchsschlüssel samt
  Hauptzähler, Bezugszähler, eigene Heizkostenabrechnung ohne Ablesedienst). Ohne Kennzeichnung im Bestand sind alle Texte
  wortgleich. **§ 9a Abs. 2**: Überschreitet die Fläche der Wohnungen mit geschätzter Ablesung (ohne Schätzung nach § 9a)
  zusammen mit den Schätzungen die Grenze, warnt `heating.reading-estimate-over-25` mit Quote und verweist auf die
  Schätzung nach § 9a; umgestellt wird nicht. BGH VIII ZR 112/14 (Leitsatz, Rn. 18): Für die formelle Ordnungsmäßigkeit
  ist eine Schätzung ohne Bedeutung, eine Kennzeichnung verlangt das Urteil nicht; Mietfuchs nennt sie trotzdem.
- **Wasser nicht nach Zählern** (#98, `key.water-not-by-meter`, hint): Wasser/Abwasser nach Personen oder Fläche, obwohl jede
  genutzte Einheit der Position (mit Mietverhältnis **oder selbstgenutzt**: sonst trüge nach Verbrauch ein Mieter den
  Verbrauch des Vermieters) einen Kaltwasserzähler mit Ständen für den Zeitraum hat, auch geschätzten, oder keinen
  Anschluss (§ 556a Abs. 1 Satz 2 BGB). Nicht bei nur einer genutzten Einheit und nicht bei einer Eigentumswohnung
  (`etw`: ohne Vereinbarung gilt der Maßstab der Gemeinschaft, § 556a Abs. 3 BGB). Das Modell kennt keinen vereinbarten
  Schlüssel je Mietverhältnis (#258 nur, ob umgelegt wird), der Hinweis sagt deshalb, dass eine abweichende Vereinbarung
  vorgeht. Ein Zähler der Wohnung zählt nicht für ihre Zimmer.
