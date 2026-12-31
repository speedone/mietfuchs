# Abrechnungszeitraum, Fristen, Termine

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Abrechnungszeitraum (#208)

Ein Objekt rechnet im Kalenderjahr oder in eigenem Rhythmus ab. **Der Zeitraum ist ein eigener
Schlüssel** `PeriodKey` (`'JJJJ-MM'`, Monat des Beginns, Markentyp), kein Jahr: `cost_items.period`,
`closed_settlements.period`, `closed_settlement_history.period`, `prepayment_overrides.period`,
`assessments.requested_period`. Kalenderjahre bleiben, was Tatsache über einen Beleg ist
(`uploads.year`, `assessments.year`, `detected_year`, `requested_year`).

- **Zeiträume werden berechnet, nie gespeichert** ([shared/period.ts](../../shared/period.ts)): aus
  `period_start_month` und `period_changes` lückenlose Zeiträume bis zwölf Monate
  (`bgb.max-period-months`), vor jedem Wechsel ein Rumpf. Aus Text wird ein Schlüssel nur dort
  (Wächter in period.test.ts). `computeSettlement` rechnet über die Grenzen des Zeitraums; eine
  Wache in calc-zeitraum.test.ts verbietet Kalenderdaten in seinem Rumpf.
- **Mietkonto und Steuer bleiben Kalenderjahr**; Abrechnung und Mietkonto teilen `ledgerRows`.
- **Die nackte Jahreszahl gilt nur beim reinen Kalenderobjekt**, sonst 404 mit Satz, damit ein
  alter Tab nie still einen Rumpf bekommt. Ebenso beim Schreiben (`year` statt `period`,
  vierstellige Jahreskorrektur → `PeriodError`). Schickt ein Tab Jahreszahlen, gilt sein Stand
  vollständig. Ein ungültiger `period` ist 400; ein Schlüssel, den es für das Objekt nicht gibt,
  wird abgelehnt, beim Wiederherstellen ebenso (`orphanPeriodKeys`).
- Die Frist kommt vom Server (`Settlement.deadline`, `settlementDeadline`, `bgb.deadline-months`)
  und friert mit ein.
- **Wechsel des Rhythmus nur mit Vorschau** ([db/periodChange.ts](../../server/src/db/periodChange.ts),
  `POST /api/properties/:id/period/preview`, `PUT …/period`), mit Marke (`token`; stimmt sie nicht
  mehr: 409 mit neuer Vorschau). Ändert sich ein abgeschlossener Zeitraum: 409. Jahreskorrekturen
  werden neu erfasst, wenn ein Mietverhältnis Monate in anders geschnittenen Zeiträumen bekommt
  (eine gezahlte Summe lässt sich nicht verteilen). **Datierte Positionen und solche mit angegebenem Jahr behalten beim
  Zeitraumwechsel ihr Jahr** (`keepsTaxYear`, `keptTaxYear`, #478): Alle drei Stellen, die das Jahr im Ziel bestimmen
  (Vorschau, Probelauf, Schreiben), fragen zuerst `keptTaxYear`; gleich dem Kalenderjahr des Ziels bleibt es trotzdem
  gespeichert. Liegt es danach außerhalb der Kalenderjahre des Ziels, nennt die Vorschau es (`keptTaxYears`, Satz mit
  Spanne, in der Marke). Nur eine Position ohne Datum und ohne Jahr fragt die Vorschau, wenn sie in einen Zeitraum über
  zwei Kalenderjahre gelangt, vorbelegt und geklemmt; wechselt sie das Steuerjahr, nennt es jeder Weg (`taxShifts`,
  `splitNotes`, `moves[].taxShift`). Verschoben wird über dieselbe Schreibprüfung wie beim Speichern (ohne Rückfrage,
  `periodChange`). Invarianten: invariant-wechsel-steuerjahr.test.ts (`runRoundTrip`, hin und zurück).
- **Kalte Rechnungen mit Leistungszeitraum über zwei Zeiträume werden beim Speichern nach Tagen
  aufgeteilt** ([serviceSplit.ts](../../server/src/serviceSplit.ts), Leistungsprinzip); jeder Teil trägt den ganzen
  Leistungszeitraum, und ein Teil wird danach nur berichtigt. Ob eine Position ein Teil ist, sagt die Quelle
  (`isInvoicePart`, shared/splitPart.ts: `sourceId`, für alte Teile ohne Quelle `isSplitPart`), nicht der Zeitraum: Ein Teil kann
  ganz in einem Zeitraum liegen. Auf Teile mit Quelle ändert sich nichts an Kostenart, Einzelbeträgen und Betriebsstrom
  (`requireSourcePartStays`); Objekt wechseln sie nie. Jeder Weg, der so teilt, legt eine
  Quelle an (#455, `cost_sources`). Der Wechsel des Rhythmus teilt nach Quelle (`sourceId`): Teile in Zeiträumen,
  die bleiben oder wachsen, stehen; die übrigen werden als eine Rechnung über ihre Spannen neu geteilt
  (`deriveSourceParts`), und ein Ergebnis kommt zum stehenden Teil seines Zeitraums bei gleichem Zahlungsdatum,
  gleichem wirksamem Jahr der Zahlung (leer und gespeichert gleich dem Startjahr eines Kalenderzeitraums sind dasselbe,
  `storedOutflowYear`) und gleicher Verteilung (`mergeTargetOf`, `sameAllocation`, Vorschau `mergedInto`, bei
  gefragtem Jahr `mergeDependsOnYear`; entsteht es erst mit einem anderen als dem vorbelegten Jahr, `mergeWithYear`, #471). Stehen bewegte Teile im selben Zeitraum, zählen sie nur bei gleichem Jahr der
  Zahlung und Zahlungsdatum zusammen, sonst je Jahr eine Rechnung mit eigener Frage (`sourceSplit`, `poolOf`, seit #478
  auch bei gehaltenen Jahren); je Zeitraum gilt dann die Teilung aller bewegten Teile nach Tagen, je Jahr bleibt die
  Summe (`splitPoolsByDays`: Teile verschiedener Jahre im selben Zeitraum tragen dieselbe Spanne, je Jahr für sich
  geteilt zählten ihre Tage doppelt); liegt
  jeder in einem anderen Zeitraum, bleibt es eine (Golden), außer bewegte Teile mit Datum oder Jahr haben verschiedene
  Jahre (`keptApart`, #478: sonst bekämen alle das Jahr des führenden Teils); führend ist ein Teil mit angegebenem Jahr. Bekommt ein stehender Teil ohne Angabe mit der Antwort das Jahr eines
  anderen Teils derselben Quelle im selben Zeitraum, werden beide eine Zeile (`namer.fold`, Invariante 2). Bleibt ein Teil, entfällt die Quelle; trägt er die ganze Rechnung
  (Leistungszeitraum ganz in seinem Zeitraum, `carriesWholeInvoice`, und alle Teile der Quelle decken ihn, `wholeFamily`),
  entfällt auch der Zusatz „(anteilig …)“, Vorschau `renamedTo`, auch an `mergeWithYear` (#471). Decken die bewegten Teile den Leistungszeitraum nicht (ein Teil wurde gelöscht), behält auch eine
  einzige Zeile den Zusatz (`coversService`). Kommt ein Anteil zu einem stehenden Teil, nennt dessen Zusatz danach seine
  bisherige Spanne samt der des Anteils, bei einer Lücke (gelöschter Teil) beide getrennt („01.01.–30.04. und
  01.09.–31.12.2025“); eine Zeile, die der Wechsel eben erst anlegt, zählt mit ihrer eigenen Spanne (`mergedNamer`, `seed`,
  Vorschau `mergedAs`, auch an `mergeWithYear`; Befund 3 zu #455). Steht dieser Teil in einem
  wachsenden Zeitraum und bilden er und die bewegten Teile zusammen eine unveränderte Teilung nach Tagen (im bisherigen
  Rhythmus aus Summe und Spannen genau so geteilt), wird ihre Summe als eine Rechnung neu geteilt und der Anteil ist, was ihm
  zum neuen Betrag fehlt (`withStandingShare`, Befund 4): So ergibt hin und zurück centgenau den Ausgangsstand, bei jeder
  Wiederholung. Teile in Zeiträumen, die bleiben (auch jeder abgeschlossene), ein einzeln berichtigter Teil und bewegte
  Teile in mehreren Rechnungen je Jahr (`poolOf`) werden nicht neu geteilt; dort kommt wie bisher der Anteil der bewegten
  Teile dazu. Gegen den Golden-Stand von vor #455 (db-wechsel-quelle.test.ts) weicht das in einem von 200 Abläufen um einen
  Cent je Zeitraum ab, die Summe der Rechnung nicht; der Test nennt diese Abweichung ausdrücklich (`GOLDEN_DEVIATIONS`):
  eine nicht mehr eintretende scheitert, ebenso jede andere in einem Ablauf, der durchgehend als Ganzes geteilt wurde
  (`wholeThroughout`); die übrigen Abläufe behalten ihre Toleranz. Ein Teil
  ohne Quelle wird über seinen eigenen Teil des Leistungszeitraums geteilt und bekommt dann eine. Löschen geht je Teil wie
  bisher; der letzte Teil nimmt die Quelle mit. Ein Datenschritt (0077, dataSteps) hat bestehende Teile zusammengeführt: Kandidat
  ist `isSplitPart` oder eine Beschreibung mit dem Zusatz „(anteilig …)“, zusammen nur bei gleichem Familienschlüssel des
  Schritts (der von 0.13.1, ein leerer Beleg wie keiner). Stehen zwei davon im selben Zeitraum, nur wenn alle in jeder
  übrigen Angabe und Unterliste gleich sind, keine zwei im selben Zeitraum in Betrag und Beschreibung übereinstimmen
  (eine zweimal erfasste Rechnung, die 0.13.1 als doppelt meldete) und zwei mit gleicher Beschreibung im selben Zeitraum
  nur bei einem Objekt mit Wechsel des Rhythmus (nur ein Wechsel legt so etwas an). Bekannte Grenze: Mit Wechsel wird eine
  zweimal erfasste aufgeteilte Rechnung, die nur im Betrag abweicht, eine Quelle (Begründung im Kopf des Schrittes).
  Über 0.13.1 hinaus führt der Schritt genau eine Familie mit Beleg und genau eine ohne zusammen, wenn sie bis auf den
  Beleg gleich sind und zusammen eine Rechnung nach denselben Regeln; ist es keine, bekommt keine der beiden eine Quelle,
  außer bei einer zweimal erfassten Rechnung, deren Fassungen beide vollständig sind (dann jede für sich). Im Zweifel keine Quelle, ein alter Teil verhält
  sich dann nach `isSplitPart`. Heizkosten nie
  (VIII ZR 156/11), dort warnt `period.heating-mismatch`.
- **Jahr der Steuer**: `tax_year` ist das Jahr der Zahlung, Pflicht nur bei einem Zeitraum über zwei
  Kalenderjahre, angegeben in beiden Arten erlaubt (auch ein anderes als das Kalenderjahr eines Kalenderzeitraums, #478).
  Dieselbe übliche Spanne wie beim Datum (`paidOnSpan`); außerhalb **Rückfrage statt Ablehnung** (`requireTaxYear`,
  `taxYearQuestions` in shared/paidOn.ts, 409 `question: 'taxYear'`, bestätigt mit `confirmTaxYear`), nur wenn sich das
  Jahr ändert, nicht beim Aufteilen und beim Wechsel des Zeitraums. Das Formular zeigt ein gespeichertes abweichendes Jahr
  (`showsTaxYear`, `taxYearOptions` enthält es auch außerhalb der Spanne). Die Steuerübersicht sucht eine Position mit
  angegebenem Jahr auch in Zeiträumen fern ihres Jahres (`taxPartsFor`, wie beim Datum). Welches Jahr eine Position für die Steuer hat, sagt allein `outflowShares`
  ([outflow.ts](../../server/src/outflow.ts), siehe Steuer). Die Steuerübersicht schöpft aus allen Abrechnungen,
  die das Jahr berühren (`taxPartsFor`), das Steuer-ZIP aus denselben (`taxArchiveItems`).
  Referenz: Prüfsummen in `server/test/fixtures/tax-golden.json` ([outflow.test.ts](../../server/test/outflow.test.ts)).
- **Vorschlag nach § 560 im Rumpf** ([prepaymentSuggestion.ts](../../server/src/prepaymentSuggestion.ts)): Jahresfaktor
  je Position, kalt nach Tagen ihres Leistungszeitraums (ohne einen: Jahresbetrag und
  `prepayment.annual-assumed`), Brennstoff nach Gradtagen (`hkv.degree-days`), fehlt der Faktor,
  kein Vorschlag. Übertragszeilen (Vorrat, Rechnung über die Grenze) gehören zum Brennstoff: Rechnungen und Übertrag zusammen durch die
  Gradtage der Tage, für die sie hier gelten (`Carried`, #1478). Bis 40 ‰, so viel wie Juni bis August, gibt es keinen Vorschlag
  (Festlegung). **Hochgerechnet wird mit dem Kehrwert des Maßes, nach dem die Zeile geteilt ist** (`yearScaleFor`, #1464):
  nach Gradtagen geteilte Heizkosten nach Gradtagen, Verbrauch nach Zähler nach den Gradtagen der Tage zwischen den Ständen, aus
  denen er kommt (`meterScale`: mit Zwischenablesung die des Mieters, ohne sie der Durchschnitt des Zeitraums, also seine Tage),
  alles andere (auch Warmwasser und Heizkosten mit `changeSplit: 'time'`) nach Tagen. **Ein Anteil nach Personen gilt bei Einzug im
  Zeitraum so, als hätte die Personenzahl des letzten Tages in der Wohnung das ganze Jahr gegolten** (`settledFactor`, #1511), gleich ob
  dort vorher Leerstand, ein Vormieter, der Eigentümer oder er selbst mit anderer Personenzahl zählte. Die übrigen Wohnungen zählen wie
  abgerechnet, auch wenn dort jemand neu einzog. Wer den ganzen Zeitraum da war, bekommt ein Zwölftel seiner Kosten (Festlegung). Auch beim Rest des Hauptzählers, beim Zähler der Wohnung auf die Zimmer und beim Vorwegabzug. Nicht beim
  Verbrauch nach Zähler (mehr Verbrauch, mehr Kosten). **Näherung**: Der Betrag eines Messdienstes für
  Heizung und Warmwasser zusammen zählt ganz nach Gradtagen, denn den Teil des Warmwassers kennt Mietfuchs nicht. Gezählt wird
  jeweils nach seinen Kostentagen, bei einer eigenen Heizperiode denen darin (#1456); in der eigenen
  Heizkostenabrechnung je Teil (`yearScaleOf` in heating.ts). Trägt der Mieter weniger als 10 ‰ der Gradtage
  (abgelesen oder Betrag des Messdienstes: 100 ‰), explodierte der Kehrwert, und es gibt keinen Vorschlag (Festlegung). Enden zwei
  Heizperioden einer Anlage im Zeitraum, zählt nur die mit mehr Gradtagen des Mieters, nicht der Mittelwert: Sonst
  ginge eine Wartung nur in einer davon halb ein (#1465). Eine Anlage und ihre Nachfolger sind dabei eine Heizung (`heatingLines`, #1481);
  rechnen sie in verschiedenen Zeiträumen ab, gelten die Kosten nur für die Tage, an denen sie heizen (`partlyActive`, nur in einem vollen Zeitraum). **Im Rumpf gilt nach einem
  Tausch dieselbe Regel wie ohne** (#1571): Ohne Leistungszeitraum zählt das Vorjahr, auch das der alten Anlage, wenn in ihm bis auf sieben Tage (Festlegung) immer eine
  Anlage mit Brennstoff heizte (`wholeYear`), auch in der getrennten Heizkostenabrechnung (#1575). Es ersetzt nur den Brennstoff der Heizung, der der Zeitraum fehlt;
  eine zweite bleibt bei ihrer Hochrechnung (`lineOf`, #1572). Steht im Vorjahr Brennstoff ohne Anlage (abgeschlossene Zeiträume bekommen keine), lässt er sich nicht
  teilen, und die Summe gilt für alle. Eine Anlage, die hier oder im Vorjahr ohne Nachfolger endet, kann jede andere ersetzt haben: Dann zählt aller Brennstoff
  zusammen, auch über eigene Heizperioden (`orphanIn`, `shortGroups`, #1577). Brennstoff ist, was gekennzeichnet oder verknüpft ist (`isFuelMarked`, #1576). **Nach einem
  Tausch gibt es einen Betrag nur, wo ein einziger Schritt aufs Jahr führt**: Die Folge heizt den Zeitraum ganz, oder der Mieter
  trug ihn ganz. Sonst nicht: Der Teil des Mieters und der Teil der Anlage überlagern sich je Schlüssel anders, und beide
  Faktoren nacheinander ergaben das Doppelte. Endet eine Anlage im Zeitraum und fehlen für die Zeit danach Heizkosten (Nachfolger im selben
  Zeitraum ohne Kosten, oder keiner), gibt es auch dann keinen Betrag, statt zu schätzen (`uncoveredFrom`, #1485); ebenso umgekehrt, wenn nur die neue Kosten hat (#1491). Eine Wartung zählt nicht als solche Kosten.
  Die **getrennte Heizkostenabrechnung** enthält nur eine Anlage: Heizte sie nicht die ganze Heizperiode, gibt es dort keinen Betrag (`ownPart`, #1500).
  Zusammengerechnet wird nicht, denn die Kosten der anderen stehen in deren Abrechnung, die offen oder schon abgeschlossen sein kann.
  Eine **Abzugszeile** (CO₂, § 5a) geht mit dem Faktor der Positionen aufs Jahr, nach deren Anteil sie verteilt ist (`reliefBases`, #1499). Im Rumpf zählt bei Etagenheizung und Messdienst nur der
  gekennzeichnete Brennstoff daran, wenn es ihn gibt: Verteilt ist sie dort auch nach Betrieb und Messung, aber die CO₂-Kosten wachsen mit dem Brennstoff (#1630).
  Trägt er im Rumpf an einer Anlage Kosten ohne Angabe und keine Brennstoffrechnung, gibt es keinen Vorschlag (#1504): Eine Direktposition kann auch eine Wartung sein. Steht daneben gekennzeichneter Brennstoff, bleibt der Vorschlag, die Position ohne Angabe geht nach Tagen aufs Jahr, und `prepayment.heating-part-assumed` nennt sie und den Weg (#1551); als Brennstoff geraten wird sie nicht. Ohne Leistungszeitraum zählt eine feste Heizposition mit dem Betrag der letzten vollen Periode oder mit 0 (`undated` in prepaymentSuggestion.ts); derselbe Hinweis sagt es, bei einer gekennzeichneten nur, wenn sie fehlt.
  **Ob der Vorschlag „ohne Heizung“ gilt**, richtet sich nach der Anlage, die danach heizt (`separateLater`, #1506). Endet hier eine getrennte Heizperiode und steht
  daneben Brennstoff derselben Heizung (eine Wartung zählt nicht), enthält er sie; `suggestionIncludesHeating` sagt es dem abgeschlossenen Stand, denn ein früherer mit `suggestionWithoutHeating: false`
  kann trotzdem ohne Heizung sein (#435, `frozenWithoutHeating`). Trug er in keiner Heizperiode Kosten, gibt es keinen
  Vorschlag (#1466), außer er nimmt an der Heizung nicht teil (`sharesHeating`). Ebenso, wenn eine Heizposition nicht
  verteilt ist (auch, wenn die Einrichtung niemanden nennt oder für ihn der Betrag des Messdienstes, der
  Zähler oder ein Stand fehlt, `unread`; fehlen sie einer anderen beteiligten Wohnung, tragen alle deren Verbrauch mit, also keiner, `unreadUnits`, #1491.
  Höchstens 40 ‰ der Heizzeit dürfen am Rand fehlen, beim Warmwasser der Tage, und wo die Position beides enthält, von beidem. Welcher Zähler einen anderen ablöst, sagen für Hochrechnung und Vollständigkeit die Stränge (`kernel/strands.ts`): Der neue beginnt höchstens 14 Tage neben der letzten Ablesung des alten; überlappen sich beide, zählt jeder Tag in der Hochrechnung einmal, bei der Heizung nach Gradtagen, beim Warmwasser nach Tagen. Endeten mehrere Zähler am selben Tag, geht es nach dem Rang im Verbrauch je Gradtag (Warmwasser: je Tag), in gleicher Einheit: der kleinste neue zum kleinsten alten. Nicht mit zählen ein Zähler, dessen erster Stand am Ende des Zeitraums oder danach liegt, einer, der vor dem Zeitraum endete und nach dessen Ende ein anderer begann (gleich wie viele Tage danach, jeder neue ersetzt einen), und einer, dessen letzter Stand eine Zeitraumlänge oder länger zurückliegt. Liefen die übrigen schon neben ihm, ist es eine Lücke, ebenso ein Zähler ohne jeden Stand. **Grenze:** Zwei echte Stränge, von denen einer endet und der andere bis zu 14 Tage daneben beginnt, sehen in den Daten aus wie ein Tausch und gelten als einer; der vergessene Stand fällt dann nicht auf. Ebenso, wenn einer im Vorjahr zuletzt abgelesen wurde und der andere erst danach beginnt, auch Monate später: Das gilt als Tausch im Vorjahr (vergessen seit dem 30.06., der andere ab dem 31.12.: 193 und 112 € statt je 152 €). Beginnen dagegen beide am selben Tag und ist einer nur wenige Tage abgelesen, kann es ein früher Tausch oder ein vergessener Endstand sein; dann gibt es keinen Vorschlag, und der Hinweis nennt den Weg für den Tausch. Ein Stellplatz oder Lager ohne Zähler zählt nicht mit, und ein durchgehend abgelesener Hauptzähler deckt eine ganz ungemessene Wohnung) oder im Zeitraum keine Heizperiode
  endet (#1480). Ein abgelesener Verbrauch von 0 und 0 € vom Messdienst sind eine Angabe: Aus genug Heizzeit belegen sie 0 €
  (`nothingUsed`). **Ob es einen Vorschlag gibt, entscheidet für die Heizung nur `heatVerdict`**, je Mieter mit genau einem Grund (fehlt
  eine Angabe, die der Vermieter nachtragen kann, steht sie vor dem Tausch; reicht die Heizzeit nicht, gilt die Lage des Zeitraums mit der meisten); die
  Tabelle der Lagen steht in calc-vorschlag-heizmass.test.ts. Den Grund nennt `prepayment.no-suggestion`, einmal für alle, die er
  trifft. Sind gar keine Heizkosten erfasst, bleibt der Vorschlag mit `prepayment.without-heating`. **Der Satz im Anschreiben folgt der Rechnung** (#691): calc.ts trägt an der Mieterabrechnung
  `suggestionScaling` ein (`none` nichts hochgerechnet, `days` alles im Maß „ein Jahr durch die Tage des Mieters“,
  `mixed` Positionen in verschiedenem Maß: Rumpf mit und ohne Leistungszeitraum, Heizperiode als Rumpf,
  Nutzungswechsel), aus denselben Faktoren wie der Vorschlag; `suggestionBasis` (shared/letter.ts) wählt danach den
  Satz und rät nie aus dem Zeitraum. Ohne die Angabe (vorher eingefrorener Stand) gilt die frühere Regel nach den
  Tagen. Vom Bestand bis zum Satz samt Invariante geprüft in calc-vorschlag-satz.test.ts.
- **Oberfläche** hält einen **Tag**, keinen Schlüssel ([client/src/period.tsx](../../client/src/period.tsx),
  [periodForm.ts](../../client/src/periodForm.ts)), so passt ein Objektwechsel den Zeitraum von
  selbst an. Beim Kalenderobjekt heißt er „Abrechnungsjahr“ und die Routen bekommen die Jahreszahl;
  bei abweichendem Zeitraum haben Mietkonto und Steuer `CalendarYearSelect`.
- **Belegbuchung** bucht in `bookingPeriod` (shared/assessment.ts): liegt der Leistungszeitraum des Belegs
  (`assessments.service_from`/`service_to`, Schritt 0144, aus `periodStart`/`periodEnd` der Auswertung, nur gültig und
  geordnet) ganz in einem Zeitraum und beginnt im Jahr der Auswertung, diesen (#983, `periodOfService` in
  shared/period.ts, die eine Stelle für „wohin gehört diese Leistung“). Ohne Leistungszeitraum, mit Rechnungsdatum im Jahr
  der Auswertung (`invoiceDayOfAssessment`, #985): den gewählten Zeitraum, wenn das Datum darin liegt, sonst den Zeitraum
  mit dem Datum (`periodContaining`), wie beim Kalenderobjekt das Jahr des Belegs vor dem gewählten gilt. **Liest die
  Auswertung nur einen Leistungsbeginn** (`assessments.service_start`, Schritt 0154, #1028, `serviceOfExtraction` in
  assessment.ts), tritt er an die Stelle des Rechnungsdatums (`dayOfAssessment`): Wie weit die Leistung reicht, ist
  unbekannt, sicher ist nur ihr Beginn, und er sagt über den Zeitraum der Leistung mehr als das Rechnungsdatum; der gelbe
  Satz nennt dann den Leistungsbeginn. Liegt das Rechnungsdatum in einem anderen Zeitraum als der Beginn
  (`startAgainstInvoice`, Durchsicht #1028 S1/S2, nicht beim Kalenderobjekt), ist der Beginn nur eine Untergrenze: Der
  gewählte Zeitraum nimmt den Beleg auch, wenn nur das Rechnungsdatum darin liegt (Jahresrechnung März bis Februar bei
  Mai bis April), und die Ampel ist immer gelb und nennt beide Tage. Sonst wie vorher
  den gewählten Zeitraum, wenn er das Jahr des Belegs berührt, sonst den mit der größten Überschneidung. Ein von Hand
  geändertes Jahr gewinnt (dann zählen weder Leistungszeitraum noch Datum). Gelb wird die Ampel, wenn nicht in den
  gewählten Zeitraum gebucht wird (`otherPeriodReason`, Satz mit dem Rechnungsdatum und dem Jahr der Buchung, das in den
  gewählten führt); folgt bloß der Zeitraum dem Leistungszeitraum (`serviceHomeOfAssessment`), bleibt sie grün. **Der
  gewählte Zeitraum** ist der, der im gewählten Jahr beginnt (`periodStartingIn` in shared/period.ts, #985; das Jahr der
  Seite ist `startYearOf` ihres Zeitraums), oder der mitgeschickte der Seite, wenn er in diesem Jahr beginnt; dieselbe
  Funktion nehmen Eingang und Ordner (`periodKeyOfYear`, Mappe). Ein von Hand gesetztes Jahr behält den bisher gewählten
  Zeitraum, wenn er in diesem Jahr beginnt und das Objekt bleibt (`placeAssessment`, Durchsicht M1: zwei Zeiträume können
  im selben Jahr beginnen); der Weg im gelben Satz wird nur genannt, wenn er nachgerechnet dorthin führt. **Gebuchte Zeilen
  binden das Ziel** (`bookedPeriodOf`, `bookedPeriod` in `bookingPeriod`, Durchsicht S3): Ein später geändertes
  Rechnungsdatum (am Beleg oder durch eine erneute Auswertung) verschiebt die übrigen Zeilen nicht in einen anderen
  Zeitraum. Bucht nur das Rechnungsdatum woandershin, stehen auch Positionen des gewählten Zeitraums zur Wahl
  (`chosenOtherPeriod`, Durchsicht S1, nicht beim Kalenderobjekt); verknüpft eine Entscheidung damit, ist er das Ziel des
  ganzen Plans (`targetWithDecisions` in bookingPlan.ts); die Vorschau nennt ihn dann (`BookingPreview.targetPeriod`, `targetLabel`, `inputVatApplies`), und die Karte nimmt für den Hinweis auf einen abgeschlossenen Zeitraum und die Umsatzsteuer der Zeilen diesen statt den der Ansicht (`bookingTarget` in client/src/assessment.ts). Bei abweichendem Rhythmus trägt jede Position der Vorschau ihren Zeitraum (`PreviewItem.periodLabel`), und eine neue Zeile in einem abgeschlossenen Zeitraum bekommt den Hinweis wie eine geänderte Position. „Von Hand erfassen“ springt in den Zeitraum mit dem Rechnungsdatum (`receiptPeriodKey` in
  client/src/belegeView.ts). Vorher galt die größte Überschneidung, und bei Oktober
  bis September oder nach einem Rumpf war der Vorgänger gewählt. Liste aller Stellen, an denen aus einem Datum ein Jahr
  wird: docs/superpowers/specs/2026-12-18-datum-zu-jahr-durchsicht.md. Gebuchte
  Positionen bekommen den Leistungszeitraum nicht mit (Vorschlag nach § 560 und Heizhinweise blieben sonst nicht gleich),
  außer den Teilen einer geteilten Zeile. **Leistungszeitraum über mehrere Zeiträume** (#1027, Entwurf
  docs/superpowers/specs/2026-12-18-beleg-zeitraum-teilen.md): `serviceSplitOf` (shared/assessment.ts, über
  `periodsOfService`; nicht bei Heizkosten, nicht bei nicht umlagefähigen Kosten, denn eine Kleinreparatur (#982)
  verlangt eine ganze Rechnung, nicht bei von Hand geändertem Jahr) entscheidet, `createSplit` in
  bookingPlan.ts teilt mit `splitByService` und `SPLIT_TIE` wie das Formular (centgenau gleich), eine Quelle
  (`createSource`), jeder Teil mit ganzem Leistungszeitraum, Jahr der Zahlung je Teil (`bookingTaxYear`), Umsatzsteuer
  nach Beträgen und nur mit Mietverhältnis mit Umsatzsteuer im Zeitraum des Teils, Hinweis je abgeschlossenem Teil.
  Alle Teile einer Quelle, an der eine Zeile des Belegs hängt, sind eigene Positionen (`ownItemIds(lines, items)`).
  Beim Verknüpfen mit einer eigenen Position entscheidet das Ziel, nicht die Kostenart der Zeile: ein Teil einer Quelle
  dieses Belegs (`receiptSourceOf`) über die Summenregel der Quelle, die Summe neu nach Tagen geteilt auf die vorhandenen
  Teile (`sumOverSource`), eine ungeteilte wie bisher, aber nie mit einer Zeile, die selbst geteilt würde (Durchsicht N1:
  Ablehnung mit Satz, `ownPart`/`sameReceipt` bieten sie nicht an); eine geteilte Zeile mit einer fremden Position lehnt
  der Plan ab. Wechselt die Zeile dabei zwischen Heizung und kalten Kosten (`heatingSwitchText`, N2), fragt die Vorschau;
  Ampel und Vorwahl stufen deshalb nicht ab, denn die Ansicht schlägt nur das Anlegen vor.
  Ampel gelb (`splitReason` in assessment.ts nennt Teile, abgeschlossene Zeiträume und den Ausweg „Jahr der Buchung
  ändern“), nie vorab angehakt; Kandidaten und Rückfrage über alle Zeiträume der Teile. Die Zeile zeigt auf den Teil im
  Zielzeitraum, liegt er unter keinem, fragt die Vorschau; die Ansicht nennt alle Teile (`itemParts`). Wird der Teil
  gelöscht, wandert die Zeile zum Teil im Zeitraum des gelöschten mit dem größten Betrag, sonst zum zeitlich nächsten
  (`moveBookedLines` in repository.ts, S2b); der gelbe Satz nennt ihn, und die Zeile sagt „übrige Teile gelöscht“
  (`partsDeleted`: einem Zeitraum fehlt ein Teil, den die Teilung der Summe nach Tagen mit Betrag ergäbe). Ein von Hand geändertes Jahr
  teilt nicht, die Vorschau sagt es (`unsplitByYear`). Tests booking-teilen.test.ts.
  **Rückfrage beim Speichern** (`ServicePeriodQuestion` in repository.ts, 409 `question: 'servicePeriod'` mit
  `servicePeriod`, bestätigt mit `confirmServicePeriod`): eine kalte Position, deren Leistungszeitraum ganz in einem
  anderen Zeitraum liegt (erlaubt bleibt sie mit Bestätigung, Abflussprinzip); nicht bei Heizkosten, nicht umlagefähigen
  Kosten und Rücklagen (die Abrechnung verteilt sie nicht), beim Aufteilen, beim Wechsel des Rhythmus, an Teilen einer aufgeteilten
  Rechnung und wenn Leistungszeitraum und Zeitraum unverändert bleiben. Das Formular fragt vorher mit derselben Regel
  (`serviceHomeOf` in client/src/costForm.ts) und bietet „In … speichern“ als Hauptknopf an; mit Einzelbeträgen je
  Mieter oder ohne nötiges Jahr der Zahlung nur den Rat (`advice`), den anderen Zeitraum in der Seitenleiste zu wählen. Vorher meldete nur die Abrechnung
  `period.item-outside`. Hat das Formular nicht gefragt (Bestand inzwischen geändert), wird die 409 zur Rückfrage der
  Seite und geht bestätigt noch einmal hinaus (Kosten.tsx, `sendConfirmed`). Der Zeitraum einer
  Auswertung entsteht nach den Regeln des Objekts (`periodStartingIn`), nie als festes `JJJJ-01`
  (verwaister Schlüssel, und jedes spätere Backup ließe sich nicht wiederherstellen).

## Fristen und Feiertage

[shared/holidays.ts](../../shared/holidays.ts), [shared/deadlines.ts](../../shared/deadlines.ts):
reine Funktionen in UTC, ohne Uhr und Datenzugriff. Maßgeblich ist das Land des Objekts
(`properties.state`, eine der 16 Kennungen oder `null`; ein fremdes Kürzel ist 400).

- **Wohin eine Zeile bucht** (#1033, BT-134/BT-135), sagt allein `placeLine` (shared/assessment.ts): wie der Beleg
  (`receipt`, `a` unverändert), nach dem eigenen Leistungszeitraum der E-Rechnung (`line`), bei Heizkosten einer Anlage mit
  eigener Heizperiode in den Zeitraum, in dem die Heizperiode ihrer Leistung **endet** (`heating`), oder
  nach Zahlung (`payment`, `byPayment`; nie für Heizkosten, dort gilt das Leistungsprinzip, BGH VIII ZR 156/11). Der Tag der
  Zahlung (`paidOn`, sonst das Rechnungsdatum) bestimmt den Zeitraum; bei abweichendem Abrechnungsjahr fragt die Karte ihn
  statt des Jahres, denn ein Jahr berührt dort zwei Zeiträume (`paymentChoice.paidOn`). `receiptBooking` setzt ihn an die
  Stelle des Rechnungsdatums, nur zum Einordnen: Doppelung und Umsatzsteuer nehmen das echte. Jede Stelle,
  die nach Zielzeitraum, Teilen oder Jahr einer Zeile fragt, geht darüber. `line` und `heating` binden die übrigen Zeilen
  nicht (`bookedPeriodOf`). Nennt die Zeile nur Beginn oder Ende, begrenzt der Zeitraum der Rechnung die andere Seite, wenn
  der Tag darin liegt (`serviceOfLine` in toRaw.ts); sonst gilt der des Belegs, und die Ampel ist gelb (`unclearService`).
- **An welche Anlage eine Heizzeile kommt** (Geldprüfung #1033, #1315), sagt allein `plantServing` (shared/heatingPeriod.ts): die, die zur
  Zeit der Leistung läuft, über einen Kesseltausch hinweg die mit den meisten Tagen (gelb, `swapText`); ohne Leistungszeitraum die,
  die in der gewählten Heizperiode zuletzt lief (`lastPlantsIn`, bei einem Tausch darin gelb, `plantChoiceText`). `heatingSeasonOf` nennt dazu die Heizperiode. Der Planer legt Anlage, Heizperiode und Jahr der Zahlung fest
  (`heating` am Schreibauftrag), `defaultHeatingPlant` übernimmt sie; nur bei Anlagen nebeneinander ordnet noch `plantForNewItem` zu;
  haben sie dieselbe Heizperiode, gilt sie auch ohne Anlage (`parallel`, gelb).
  Ein Abschlag ohne Leistungszeitraum zählt an seinem Tag (`instalment`), der Abzug gezahlter Abschläge und jede negative Zeile kommt
  dorthin, wohin die Rechnung oder die Zeilen gehören, von denen er abgeht (`serviceDeductedFrom`), jeder andere Beleg nach dem Ende der Heizperiode ist gelb
  (`lateHeatingText`) und nennt das Jahr der Buchung, das nachweislich in die laufende führt (`lateReceiptOf`). In eine abgeschlossene getrennte Heizkostenabrechnung legt die Buchung nichts an (`closedSeasonOf`,
  `closedHeatingRefusal`): Ohne Anlage würde die Position im offenen Objektzeitraum noch einmal verteilt.
- **Regeln und Feiertage stehen im Rechtsregister**: `bgb.rent-due-workday` (3, § 556b Abs. 1),
  `bgb.rent-due-saturday` (Samstag zählt nicht, VIII ZR 129/09), `bgb.deadline-on-workday`
  (§ 193 BGB), je Feiertag `holiday.*` in [shared/law/feiertagsgesetze.ts](../../shared/law/feiertagsgesetze.ts).
  `checked` nur, wo der Wortlaut amtlich gelesen ist, sonst `adopted` mit Angabe. Die geltenden
  Fassungen werden erst `checked`, wenn die Liste jedes Landes gelesen ist: je Land Fundstelle in
  `STATE_HOLIDAY_LAW` (14 Länder, RP und ST über die Landtagsdrucksachen), **abgeglichene** Länder in
  `STATE_HOLIDAY_LAW_CROSS_CHECKED` (HB, HH: Gesetzestext nicht amtlich abrufbar; gelesen, was lesbar war, der Rest
  gegen die Übersicht der Hamburger Schulbehörde und beide Vergleichslisten; Entscheidung vom 09.11.2026), offene mit
  Grund in `STATE_HOLIDAY_LAW_UNREAD` (leer). Mit abgeglichenen Ländern bleiben die geltenden Fassungen `adopted`,
  zählen aber (`isCrossCheckedStateList`). `holidaysCheckedOn(date)` ([shared/holidaysChecked.ts](../../shared/holidaysChecked.ts)) sagt, ob
  an einem Tag jede geltende Fassung `checked` oder abgeglichen ist (wahr ab 07.02.2019). Wer im Server mit Feiertagen rechnet, steht mit Grund
  in `HOLIDAY_USERS` in holidays.test.ts, und shared/rentDue.ts fragt `holidaysCheckedOn` (#334, Entwurf E6). Gerechnet wird
  mit Osterformel ohne Laufzeitbibliothek (date-holidays: Daten unter CC BY-SA 3.0, mit AGPL nicht
  verträglich).
- **Geprüft gegen zwei unabhängige Quellen**: feste Liste der Python-Bibliothek holidays
  ([fixtures/holidays/](../../server/test/fixtures/holidays/README.md), 1995–2100) und **date-holidays als
  devDependency der Wurzel** (nur Tests dürfen es importieren; Dependabot hebt es, eine
  Gesetzesänderung macht den Test rot und ergibt eine neue Fassung im Register). Vor 1995 wird
  nicht gerechnet.
- **Gemeindeweise Feiertage** zählen in holidays.ts und deadlines.ts nie, nur als Hinweis (`localHolidaysOf`); **ohne
  Land** zählen dort nur bundesweite Feiertage. Für den **Rückstand** (shared/rentDue.ts, #334) zählen sie mit, und ohne
  Land gilt der späteste Tag aller Länder (Entwurf E4, E5): beides schiebt nur nach hinten.
- `isWorkday` verlangt die Angabe, ob der Samstag zählt (keine Voreinstellung). `rentDueDate`:
  dritter Werktag ohne Samstag; `deadlineOnWorkday`: Fristende nach § 193 BGB.
- **Fälligkeit am Mietverhältnis und Rückstand (#334)**, [shared/rentDue.ts](../../shared/rentDue.ts): `effectiveRentDue`
  (`Tenancy.rentDue`, sonst gesetzlich über `bgb.rent-due-at-start`), `rentDueOn` (dritter Werktag, im Einzugsmonat ab
  dem Mietbeginn; fester Tag mit § 193; nach Ablauf der Erste des Folgemonats bzw. der Tag nach dem Mietende, nach § 193 verschoben;
  `firstRentAtStart`), `creditExpectedBy` (vierter Bankgeschäftstag: `bgb.transfer-execution-days` und
  `practice.credit-booking-days`; kein Feiertag in irgendeinem Land oder einer Gemeinde, nicht `practice.bank-closed-days`),
  `monthDue`/`arrearsFrom`: Rückstand ab dem Tag nach dem erwarteten Eingang, wenn jeder Tag vom Abschnittsbeginn bis
  dahin `holidaysCheckedOn` ist, sonst die **sichere Grenze** (`safeArrearsFrom`: voller Monat zu Beginn oder mit festem
  Tag bis zum 14. (`EARLY_DAY_LIMIT`) ab dem Ersten des Folgemonats, jeder andere ab dem Ersten des übernächsten; Invariante: nie früher als mit Feiertagen). Vor 1995 nur
  die sichere Grenze. calc.ts liest es an **einer** Stelle (`monthIsArrears`, siehe Mietkonto); die Fristregeln fragt es mit
  `law()`. Die Auskunft im Mietkonto rechnet der Server (`RentMonth.dueOn` …, `RentLedgerRow.dueRule` für die Einzelheiten),
  nicht mehr der Client. `rentDueDate`/`rentDueRuleText` (deadlines.ts) haben seitdem keinen Aufrufer außer Tests; sie
  bleiben als Bausteine für Fristen ohne Rückstand.
- Bewusst nicht: Land aus der Postleitzahl, Sonntage in Hessen, ob § 193 BGB auf eine Frist
  anzuwenden ist (entscheidet der Aufrufer).

## Versand je Mieter (#699)

Die Abrechnung ist „dem Mieter“ mitzuteilen (§ 556 Abs. 3 Satz 2 BGB), Abrechnungs- und Einwendungsfrist laufen deshalb je
Mieter. Gewahrt ist die Frist nur mit dem Zugang, nicht mit dem Absenden (BGH, Urteil vom 21.01.2009, VIII ZR 107/08); das
Versanddatum bleibt eine Näherung, und die Oberfläche sagt das.

- **`closed.sentAt` bleibt das Datum für alle.** Abweichungen stehen als Zeilen in `settlement_dispatches` (je Abschluss,
  auch früheren und Heizkostenabrechnungen, und je Mietverhältnis eine): `own_date` heißt, `sent_at` dieser Zeile gilt statt
  des gemeinsamen, `null` ist dann „noch nicht versendet“; `delivery` ist freier Text. Ohne Zeile ändert sich nichts, und das
  Feld `dispatches` fehlt in jeder Antwort.
- **Wer für einen Mieter rechnet, fragt `tenantSentAt`** (shared/sentAt.ts), wer über die ganze Abrechnung urteilt,
  `dispatchOverview` (`complete`, `partly`, `missing`, `last`, `groups`), nie `sentAt` allein. Der Server öffnet dafür den
  eingefrorenen Stand nur, wenn es Zeilen gibt (`dispatchOf` in settlementDispatch.ts).
- **Der eingefrorene Stand bleibt unberührt.** Beim Wiederöffnen wandern die Zeilen mit in den früheren Abschluss
  (`moveClosingRows`); der neue beginnt ohne. `tenancy_id` hat bewusst keinen Fremdschlüssel: Mit dem Mietverhältnis
  gelöscht, gälte der Mieter still als versendet.
- **Zurücknehmen im Verlauf** (#61): Das Datum eines Mieters lässt sich zurücknehmen, das gemeinsame nicht. Das eine ist eine
  eigene Zeile neben dem Abschluss, das andere steht in der Zeile des Abschlusses selbst, und die ändert kein Rücksprung
  (`FROZEN_TABLES` in db/revert.ts), damit kein zugestellter Stand still verschwindet. Die Ablehnung sagt das und nennt den Weg:
  auf der Seite Abrechnung wieder den alten Tag eintragen.
- „Noch nicht versendet“ leert „Wie zugestellt“. Fehlt der Versand nur Gewerbe, Stellplatz oder Lager, gilt keine Frist des
  § 556 BGB, auch wenn im Haus Wohnungen abgerechnet werden (`allCommercial`, `nonResidential` in upcomingDeadlines.ts).
- Keine Stelle sagt „Frist gewahrt“: Rechtzeitig versendet ist nicht rechtzeitig zugegangen.
- Eine Aufrechnung bucht am Datum ihres Mieters; `syncLetterOffsets` fasst nur Mieter an, deren Datum sich ändert.
- Oberfläche: Fenster „Versand …“ je Zeile der Abrechnung (`DispatchDrawer`, Logik dispatchView.ts), Sprungziel
  `DISPATCH_TARGET`. Tests: sent-at.test.ts, api-versand.test.ts, dispatchView.test.ts.

## Einwendungen (#1016)

Eine Zeile je Einwendung in `settlement_objections` (Mieter, eingegangen am, `open`/`done`, Notiz), Rechnung in
[objections.ts](../../server/src/objections.ts), Lesen und Schreiben in db/settlementObjections.ts, Karte und Fenster in
client/src/components/ObjectionsCard.tsx.

- **Sie hängt an der Fassung, die der Mieter bekommen hat**, nicht am Zeitraum: `recipientsOf` nennt je Mieter alle, die er
  bekommen hat, `versionFor` nimmt die jüngste, die am Tag des Eingangs schon versendet war (auch neu, wenn der Tag geändert wird), `moveClosingRows` nimmt sie beim Wiederöffnen mit. Die Beanstandung
  einer früheren Abrechnung ersetzt die Einwendung gegen eine spätere nicht (BGH VIII ZR 185/09, Rn. 14 f.). Ohne
  eingetragenen Versand lässt sich keine anlegen.
- Ein anderer Abrechnungsrhythmus nimmt ihr den Zeitraum nicht weg: periodChange.ts und heatingPeriodChange.ts lehnen ihn ab,
  solange es zu einem wegfallenden Zeitraum frühere Abschlüsse gibt.
- **Vermutlich verspätet** heißt: eingegangen nach `objectionLastDay`, dem Ende der Frist (`objectionDeadline` ab dem Versand
  an diesen Mieter) oder, fällt es auf Sonnabend, Sonntag oder Feiertag, dem nächsten Werktag. § 193 BGB nennt nur
  Willenserklärungen und Leistungen; eine Entscheidung zur Einwendung ist nicht gefunden, die Verschiebung geht im Zweifel
  zugunsten des Mieters (Land des Objekts samt Feiertagen einzelner Gemeinden, ohne Land der späteste Tag). Das wird
  gerechnet und nie gespeichert, ein berichtigtes Versanddatum rechnet also neu. Abgelehnt wird nichts: Satz 6 lässt die nicht
  zu vertretende Verspätung zu, und der Zugang kann später liegen als der Versand. Ein unveränderter Tag des Eingangs wird beim
  Ändern nicht neu geprüft, sonst ließe sich nach einem berichtigten Versanddatum nichts mehr erledigen. Bei Gewerbe, Stellplatz und Lager
  (`allNonResidential`) keine Frist, § 556 gilt dort nicht (§ 578 BGB).
- **Offene Einwendungen** stehen als `openObjection` in „Demnächst fällig“ und als Zeile der Checkliste, solange sie offen
  sind, auch die einer wieder geöffneten Abrechnung und die einer getrennten Heizkostenabrechnung. Kein Termin, deshalb nicht
  im Kalender und nicht als „nächste Frist“ der Übersicht. „Kann weg“ hält die Unterlagen des Mieters, solange eine offen ist.
- **Keine Wirkung auf Beträge**, offene Posten, Ausdruck oder Export.

## Vorbehalt und Nachberechnung (#1021)

Der Vorbehalt je Kostenart steht im eingefrorenen Stand (`Settlement.reservations`) und als Absatz im Anschreiben; ohne Wahl
fehlt beides. Die Nachberechnung (`supplementary_settlements`, `SupplementStand`) hängt am Abschluss und ist eingefroren wie er.

- **Keine zweite Verteilregel**: `supplementOf` (server/src/supplement.ts) vergleicht die heutige Berechnung Position für
  Position mit dem, was schon berechnet ist, nur in den gewählten Kostenarten. Abrechnung plus Nachberechnung ergibt den Saldo
  einer von Anfang an vollständigen Abrechnung (supplement-invariant.test.ts). Das gilt bewusst nicht, wenn eine Erhöhung an der
  Frist scheitert, bei geänderter Vorauszahlung oder anderen Kosten und bei Mietern, die seitdem dazukamen oder wegfielen.
- **Frist** (`supplementLimit`): die Abrechnungsfrist; kamen die Unterlagen erst nach ihr, drei Monate ab Eingang
  (`bgb.supplement-months`, BGH VIII ZR 220/05). Bei Eingang noch in der Frist gibt es keine Verlängerung, denn sie setzt ein
  unverschuldetes Versäumen voraus. Danach bleiben Erhöhungen zurück, Guthaben nicht (§ 556 Abs. 3 Satz 3 BGB), gemessen **je
  Position**: „weder in den Einzelpositionen noch insgesamt“ (BGH VIII ZR 190/06, Rn. 13). Eine neue Position misst sich
  nur dann an einer entfallenen derselben Kostenart, wenn der Vermieter bestätigt, dass sie dieselbe Leistung betrifft
  (`replaces`, Schätzung gegen Rechnung); das Urteil sagt dazu nichts. Sonst bleibt sie zurück und zählt in `lateCents`. „Trotzdem fordern“ wählt der Vermieter;
  hielt eine frühere Nachberechnung schon etwas zurück, holt die Wahl es nach, und das Fenster nennt es (`lateEarlier`).
- **Eine Position ist ihre Kennung**, nicht ihre Kostenart: Wechselt sie nach dem Abschluss die Kostenart, zählt nur der
  Unterschied zu dem, was für sie berechnet ist (`billedRows`).
- **Abzugszeilen zählen mit ihren Kosten** (`splitLate`): CO₂-Abzug, Abzug nach § 5a und Endbestand im Vorrat mit dem Brennstoff
  der Anlage, der Teil einer Rechnung für eine andere Heizperiode mit der Rechnung. Für sich gemessen ergäbe teureres Gas mit
  höherem CO₂-Abzug ein Guthaben. Zu welcher Anlage eine Position gehört, sagt der heutige Bestand (`heatingItems`), bei
  einer gelöschten die eingefrorene Zeile (`heatingPlant`, nur bei Abschluss mit Vorbehalt). Fehlt das Feld und gibt es mehrere Anlagen,
  wird das Guthaben nicht still erstattet, sondern im Fenster mit Betrag genannt.
- **Zugang zählt, nicht das Anlegen**: Die Karte warnt, wenn das Versanddatum nach `limit` oder kurz davor liegt oder fehlt
  (`lateShippingText`). Am Betrag ändert das nichts, ob die Verspätung zu vertreten ist, weiß nur der Vermieter.
- **Anderer Umlageschlüssel als in der Abrechnung** (`beforeKeyLabel`): Die Vorschau warnt mit beiden Schlüsseln, das Schreiben
  behauptet dann nicht, es sei derselbe.
- Dass ein Vorbehalt ausdrücklich erklärt sein muss, sagt der BGH nicht (VIII ZR 264/12 lässt ihn zu); er ist der sichere Weg.
- **Offener Posten** je Nachberechnung mit `objekt:<Objekt>|supplement-<Nummer>|<Zeitraum>` als Bestimmung. In der
  Tilgung gilt für ihn dieselbe Regel wie für jede Abrechnung (`repaymentOrder` in settlementClaims.ts, #1336): zuerst, was beim
  Eingang der Zahlung schon abgeschlossen war. Eine frühere Überzahlung deckt so von selbst eine
  spätere Nachberechnung; streng genommen wäre das eine Aufrechnung, die der Vermieter erklären müsste (§ 388 BGB). Löschbar ist nur die
  letzte, und nur ohne zugeordnete Zahlung und Ratenvereinbarung (`supplementKeep`): Die nächste bekommt dieselbe Nummer.
- **„Ergebnis je Mieter“ und die Ergebnisse über die Jahre** zählen Nachberechnungen nicht mit und sagen es (`deviation`, #1310).
- Solange es eine gibt, lässt sich die Abrechnung nicht wieder öffnen.

## Warum ein Abschluss abweicht (#1373)

`compareWithFrozen` findet die Abweichung, `withCause` ([deviationCause.ts](../../server/src/deviationCause.ts)) ihren Grund.
Der eingefrorene Stand enthält nur Ergebnisse, keine Eingaben; die Eingaben von damals kommen aus dem Verlauf.
[closingReplay.ts](../../server/src/db/closingReplay.ts) nimmt in einer Transaktion, die immer zurückgerollt wird, alles seit
dem Abschluss zurück und rechnet mit der heutigen Berechnung. Damals abgeschlossen bis dorthin ist der Anteil von Mietfuchs,
von dort bis heute der Anteil geänderter Angaben.

- **Keine Vermutung**: Fehlt der Abschluss im Verlauf, liegt eine Schranke dazwischen, steht eine Zeile nicht so da, wie der
  Verlauf sie hinterließ, oder wurde ein anderer Abschluss desselben Objekts seitdem wieder geöffnet, ist der Grund `unknown`.
  Die Versionsnummern stehen nur als Tatsache dabei und entscheiden nichts.
- **Obergrenze** `REPLAY_LIMIT`: Je zurückgenommener Zeile gut 1 ms, solange steht der Server; darüber `unknown` mit
  `unknownReason`. Tabellen, die der Bestand nicht liest (`stockTables`, etwa der Kontoauszug), werden übergangen. Auch ein
  gescheiterter Versuch ist für den Tag gemerkt.
- **Mit Nachberechnung** misst sich jede Position an den Angaben von deren Anlegen.
- **Runden** (`rounding`): höchstens ein Cent je Position (auch am Lohnanteil) und insgesamt, bei denselben Vorauszahlungen und Gesamtbeträgen, und keine geänderte
  Angabe als Ursache. An einer Position, die bei einem Mieter nicht vereinbart ist, zählt der Cent nicht zur Summe (`agreedItems`, #1547). Keine Warnung. Eine Nachberechnung lässt solche Cent nur weg, wenn es bei allen Mietern nichts anderes gibt.
- **Recht**: Innerhalb der Frist darf eine Berichtigung zulasten des Mieters ausfallen (BGH VIII ZR 115/04, II 1), danach weder
  in den Einzelpositionen noch insgesamt (ebenda II 2; VIII ZR 190/06, Rn. 13). Zugunsten des Mieters geht sie auch danach;
  verlangen kann er sie in der Regel nur bis zum Ende der Einwendungsfrist (§ 556 Abs. 3 Satz 5 und 6 BGB).

## Demnächst fällig (#190)

[upcomingDeadlines.ts](../../server/src/upcomingDeadlines.ts), Route `GET /api/upcoming?property=` (`UpcomingDeadlines` in shared/types.ts),
Texte und Sprünge in client/src/upcomingView.ts, Karte `UpcomingCard` im Cockpit. Entwurf:
`docs/superpowers/specs/2026-11-12-fristen-design.md`; umgesetzt ist der erste Schritt, nur aus vorhandenen Daten;
Einwendungen kamen mit #1016 (Abschnitt „Einwendungen“), die Verjährung von Forderungen nach § 548 kam mit #1071 (Abschnitt „Sonstige Forderungen“). Rein, `today()` kommt
von der Route (NKA_TEST_TODAY wirkt).

- **Je Objekt** (Objektauswahl der Seitenleiste), nicht über alle; Fenster `UPCOMING_HORIZON_DAYS` (90) ab heute.
- **Abrechnungsfrist**: `settlementDeadline` wie in der Abrechnung, ohne § 193 (früher ist sicher), je beendetem Zeitraum
  mit einem Mietverhältnis, das eine Abrechnung bekommen kann (`getsObjectSettlement` in server/src/settlementRecipients.ts, dieselbe Regel
  wie in `depositStatements`: `getsSettlement` nach den Modellen, im Restfall Pauschale/Inklusivmiete plus „Mieter heizt
  selbst“ nur mit Heizposition oder Vorauszahlung im Zeitraum, #756), solange nicht abgeschlossen **und** mit
  Versanddatum; `closed` kennzeichnet „abgeschlossen ohne Versanddatum“. Abgelaufen nur mit Kosten oder Abschluss im
  Zeitraum und Ende höchstens 36 Monate zurück. Fehlt der Versand nur einzelnen Mietern (#699), nennt `missing` sie. Getrennte
  Heizkostenabrechnungen (Weg d) ebenso, je Anlage und Heizperiode (`unsentHeatingSettlements`, #1233). Nach dem Abschluss zählen
  die Mieter des eingefrorenen Stands (#1239).
- **Kaution und Fristen fragen dieselbe Regel wie die Berechnung** (#756): `getsSettlement` (shared/heatingModel.ts) ist die
  Frage „kann das Mietverhältnis eine Abrechnung bekommen“, `allocationModel` macht aus „Mieter heizt selbst“ eine
  Abrechnung. Die Berechnung lässt eine leere Abrechnung entfallen (`notSettled`); deshalb verlangt `mayGetSettlementIn` im
  Restfall einen Anlass je Zeitraum (`hasHeatingCost`, Vorauszahlung über 0), nie enger als die Berechnung. Wird nur die
  Heizung abgerechnet und das getrennt, gilt dasselbe (`getsObjectSettlement`, #1239). Wer im Zeitraum nicht mehr
  wohnt, zählt mit, wenn hier eine Heizperiode endet, in der er noch wohnte (`heatingOnly`, #1241). Die Aufstellung
  zur Kaution (`depositStatements`) und `upcomingDeadlines` benutzen es; die Matrix steht in calc-mietmodell.test.ts.
- **Einwendungsfrist** (`objectionDeadline` in shared/period.ts): `bgb.objection-months` (§ 556 Abs. 3 Satz 5,
  `checked`) ab dem Versanddatum, Ende am Monatsletzten (`practice.objection-end-of-month`, so LG Frankfurt (Oder) 16 S 47/12, strittig,
  das spätere der beiden Lesarten), ohne § 193; nur solange sie läuft und im Fenster endet. Die Oberfläche sagt „bis etwa“ und dass sich
  das Ende durch späteren Zugang oder ein Wochenende nach hinten schiebt. Bei verschiedenen Versanddaten ein Eintrag je
  Datum mit `tenants` (#699); der des gemeinsamen Datums behält die Kennung `objection:<Zeitraum>`. Ebenso je getrennter
  Heizkostenabrechnung (`heating`, Kennung `objection:heating:<Anlage>:<Heizperiode>`, #1234).
- **Kaution**: `depositsAfterMoveOut`, ohne Fenster und ohne Frist (§ 551 BGB nennt keine; BGH VIII ZR 71/05, Rn. 9 f.:
  angemessene, nicht allgemein bestimmbare Frist, gelesen über die Zitate in VIII ZR 141/17 und VIII ZR 184/23, der
  Volltext war nicht abrufbar). Keine Zahl von Monaten.
- **Eichfrist**: 31.12. von `calibratedUntil`, zwölf Monate vorher (`CALIBRATION_LEAD_MONTHS`, ein Tausch braucht
  Vorlauf); abgelaufen im ersten Jahr danach oder, solange eine Ablesung nach dem Ende liegt. Die gelbe Zeile
  „Eichfrist“ der Checkliste bleibt daneben.
- **Ende der Zinsbindung** (`loanFixedRate`, #1148) mit demselben Vorlauf, `openFixedRateEnd` in shared/loanLife.ts: die jüngste Stufe mit
  Angabe, keine Zeile, wenn das Darlehen bis dahin endet (`loanEnd`) oder ein Anschluss eingetragen ist, und keine nach dem Tag.
  Ein Darlehen gehört keinem Objekt: Der Eintrag steht in der Liste jedes am Tag beteiligten Objekts (`propertyIds`), in Übersicht
  und Kalender einmal (`calendarUid` mit `loan:` statt des Objekts). Stufe „zur Information“, sonst nennte ihn „Stand je Objekt“ bei
  jedem Objekt als nächste Frist. Kein Betrag und nichts über Kündigungsrechte. Die Route liest Darlehen frisch, nicht aus dem Bestand.
- **Karte „Jahresauszüge der Bank“** (#1148, client/src/loanStatements.ts): Januar bis März, Werte des Vorjahrs, nur Darlehen, die es
  in dem Jahr gab (`loanExistedIn`). `settings.loan_statements_later` ist der Tag, ab dem sie wieder fragt (nächster Monatserster).
  Außerhalb dieser Monate lädt sie nichts. `balanceFindings` ist die eine Regel zur Restschuld, auch im Fenster des Darlehens.
- **Mieterhöhung** (#191, PR 4) je Mietverhältnis über `nextRentEvents` (rentIncrease.ts), nach dem Auszug nur noch die Klagefrist, Titel
  mit der Wohnung (`unitName`): `rentStep` Stufe einer Staffelmiete (Art der Miete `staggered`) im
  Fenster, keine Modernisierung und nicht die erste Stufe (`previousCents` null), bei der letzten zählenden Stufe `comparisonFrom` nur bei `rentIncreaseExcluded === false`, Wohnfläche und
  Mietverhältnis bis zum Wirksamwerden. `rentIncrease` frühester Zugang (§ 558 bzw. § 557b) im Fenster oder vorbei,
  `effectiveFrom` bei Zugang ab heute und nach jeder eingetragenen Stufe ab diesem Monat (`monthAfterSteps`, dieselbe
  Regel wie `laterStep`; Vergleichstest gegen `planRentIncrease`), `staggered` für den Hinweis auf § 557a Abs. 2;
  **ohne `rentKind` kein Eintrag** (freiwillige Angabe, wer sie nicht macht, wird
  nicht erinnert), offener Ausschluss nur als `exclusionOpen`; weg bei Ausschluss, ohne Fläche, Auszug vor dem
  Wirksamwerden, Indexmiete nach Modernisierungsstufe, offenem Verlangen (`isOpen`) oder Wirkung nach heute.
  `rentConsent` je Verlangen nach § 558, dem die Zustimmung ganz oder zum Teil fehlt (`consentMissing`, shared/rentConsent.ts),
  ohne Fenster, `stage` aus `consentStage`: `running` (bis `consentEndOnWorkday`), `suit` (bis `suitEnd`), `lapsed`; gerechnet aus
  `receivedOn`, nicht aus `basis`. Ohne Antwort ist `date` in `running` das Ende der Zustimmungsfrist, und `lapsed` bleibt bis
  zur Eingabe. Nach Ablehnung oder Teilzustimmung (`answer`, #1178; § 558b Abs. 2 BGB: „soweit“) ist `date` immer `suitEnd`,
  danach gibt es keinen Eintrag; die Zeile ist zur Information, weil `withdrawn` nach einer Teilzustimmung auch deren Stufe
  herausnähme und es sonst keinen Weg gibt, sie abzuschließen. Kein Eintrag, wenn der Auszug vor `effectiveFrom` liegt (sonst auch
  nach dem Auszug), und keiner nach dem Übergang an einen Erwerber. Klage vor Ende der Zustimmungsfrist: derzeit unbegründet (BGH
  VIII ZR 355/18, Rn. 24, 26), nach endgültiger Ablehnung dort offen; das steht im Lexikon, das Cockpit nennt nur den
  sicheren Weg. Die Route
  liest dazu Wohnungen, `state` des Objekts und `readRentIncreasesOf` (eine Abfrage); nicht gemerkt (`onStock`), denn
  Kautionen und Verlangen liegen außerhalb des Bestands. Tests: fristen-mieterhoehung.test.ts.
- **Prüfungen und eigene Termine** (#801, PR 4): `duty` nur, was zutrifft (nie „Trifft das zu?“), einen Termin hat, nicht
  beim Mieter liegt und keine bloße Information ist; überfällig ohne Fenster nach hinten. Liegt die Pflicht bei der
  Gemeinschaft, erinnert der Eintrag erst `COMMUNITY_PROOF_MONTHS` (3, Praxis) nach dem Termin an den Nachweis. Ohne Tag
  der letzten Prüfung (`lastDoneMissing`) und mit einem Termin vor heute (bei der Gemeinschaft Termin + 3 Monate) kein Eintrag je Gerät (Praxisrunde A: keine rote Wand
  nach dem Anlegen; der Reiter fragt unter „Datum der letzten Prüfung fehlt“ danach); gesetzliche Pflichten (`rank` `due`,
  nicht Gemeinschaft) zählt eine Sammelzeile `dutiesMissingDate` je Objekt (Durchsicht S1, `date` heute, kein Ereignis für
  eine Kalenderdatei), Empfehlungen nicht. Die
  Eichfrist bleibt `calibration` und kommt nicht doppelt (E14). `custom` je nicht erledigtem Termin des Objekts und für
  alle Objekte (`allProperties`), überfällig oder im Fenster. `horizonDays` verlängert das Fenster für die Kalenderdatei
  (eine Funktion, Entwurf 9.1); deren UID ist `calendarUid` (Art, Bezug und Tag, E13: ein weitergerückter Termin ist ein
  neues Ereignis). Mit einem Fenster über 90 Tagen (nur die Kalenderdatei) zusätzlich die Abrechnungsfrist des
  laufenden Zeitraums, Eichfrist und Zinsbindung im ganzen Fenster statt zwölf Monate vorher und die Pflicht der Gemeinschaft schon
  vor ihrem Tag (Termin + 3 Monate); das Cockpit bleibt, wie es war (Durchsicht M2, S1).
- **Kalender** (#801, PR 8, Entwurf 9.3, 9.4; [calendar.ts](../../server/src/calendar.ts), Geheimnis in [secrets.ts](../../server/src/secrets.ts)):
  `calendarText` schreibt die Einträge als iCalendar nach RFC 5545 ohne Bibliothek (CRLF, Faltung nach 75 Oktetten
  zwischen ganzen Zeichen, TEXT maskiert, Steuerzeichen weg, ganztägig mit `DTEND` am Folgetag, `DTSTAMP` in UTC,
  `SEQUENCE` in Minuten seit 2026 nach dem Zeitpunkt der Datei, UID maskiert),
  Fenster `CALENDAR_HORIZON_DAYS` (730). UID `calendarUid(item, propertyId)`: Objekt (bei einem Termin für alle `all`),
  Art, Bezug und Tag (E13), ein Termin für alle steht einmal da. **Gleiche Prüfungen mehrerer Geräte sind ein Ereignis**
  (Praxisrunde A, Entscheidung): Gruppe nach `dutyBundleKey` (shared/dutyBundle.ts, dieselbe Regel wie die Zeile in
  „Demnächst fällig“), Titel mit der Zahl („Rauchwarnmelder: 6 Wohnungen“), die Wohnungen im Text; die UID trägt statt
  des Geräts einen Hash der Gruppe, auch bei einem einzelnen Gerät, und bleibt deshalb, wenn ein Gerät hinzukommt oder
  wegfällt (nur Titel und Text ändern sich, `SEQUENCE` steigt). Die Sammelzeile `dutiesMissingDate` ist nie ein Ereignis
  (die Route bekommt sie nicht, `wordingOf` gibt `null`). **Ohne letzte Prüfung** (`lastDoneMissing`) gilt die Regel des
  Cockpits: Tag vor heute kein Ereignis, Tag ab heute ein Ereignis, denn dann folgt er aus dem Einbau eines neuen Geräts,
  und eine frühere Prüfung, die fehlen könnte, gibt es nicht. Bei der Gemeinschaft ist der Tag der des Nachweises
  (Termin + 3 Monate), in Kalender und Cockpit derselbe; das Cockpit zeigt ihn dann nie (vorher noch nicht, danach ohne
  Datum der letzten Prüfung nicht mehr), der Kalender bis zu diesem Tag. **Kein `RRULE`** (abweichend vom Entwurf 9.3): Mit dem Tag
  in der UID rückt ein erledigter Termin als neues Ereignis weiter, eine Reihe mit der alten UID verdoppelte ihn. Kaution
  nach Auszug bleibt draußen. **Datensparsam**: Titel `<Objekt>: <Art und Wohnung>`, nie ein Betrag, Mieter nur, wo der Nutzer
  ihn selbst in einen Titel oder Namen schreibt (freie Texte gehen unverändert hinein, `CALENDAR_OWN_TEXT`); Mieter und
  Notiz nur mit `names` in `DESCRIPTION`. `GET /api/calendar.ics` (angemeldet; `?property=` eines, sonst alle; `?names=1`)
  als Download. Ein Objekt, das sich nicht rechnen lässt (`upcomingOf` wirft, etwa ohne Einzug), fällt heraus, die übrigen
  bleiben; die Datei nennt es in `X-Mietfuchs-Skipped` (JSON, URI-kodiert), ist nur es gewählt, 409 mit Satz; das Abo
  nennt nie den Satz eines Fehlers (er kann einen Mieter nennen), bei einem Lesefehler 500 mit festem Satz. **Abo**: `GET/POST/DELETE /api/calendar-feed` (angemeldet; POST legt ein neues Geheimnis an, nennt den
  Pfad genau einmal, ein altes gilt nicht mehr), `GET /api/calendar/<64 hex>.ics` frei (Vorschaltung oben), immer ohne
  Namen, alle Objekte, `no-store`; ohne gültiges Geheimnis 404 mit festem Satz, nie 401, der Pfad steht in keiner
  Antwort und keinem Protokoll. Geheimnis: 32 Zufallsbytes als hex, gespeichert nur als SHA-256 unter `calendarFeed` in
  `secrets.json` (nicht im Backup, Journal, in Vorversionen; Rücksprung und Wiederherstellen holen keine ungültige
  Adresse zurück; nicht in `zugang.json`, deren unbekannte Felder beim Zurückschreiben verloren gingen und deren
  Zurücksetzen das Abo nicht abschalten soll; der Umzug nimmt `secrets.json` mit und vergisst danach den gelesenen Stand, `forgetSecretsCache`). Vergleich mit `timingSafeEqual` über
  zwei SHA-256, auch ohne Abo. **Keine Bremse** wie bei der Anmeldung: 256 Bit errät niemand, eine Prüfung kostet einen
  SHA-256, und eine Bremse je Adresse träfe Kalenderprogramme hinter derselben Adresse. Tests: kalender.test.ts,
  api-kalender.test.ts, kalender-texte.test.ts (Sätze in Lexikon, Karten, Doku), access.test.ts („Abo-Adresse“).
- **Über alle Objekte** (#700): Die Übersicht des Cockpits (client/CLAUDE.md, „Cockpit über alle Objekte“) hat keine
  eigene Route; sie fragt je Objekt die Routen seines Cockpits (Abrechnung und Verbrauch nur für seinen Zeitraum,
  Listen, Heizung, offene Posten, diese Route). Damit das bei vielen Objekten trägt, nimmt diese Route Wohnungen,
  Mietverhältnisse, Zähler, Ablesungen, Kostenpositionen und Abschlüsse aus dem gemerkten Bestand (`readStock`) statt
  jede Sammlung einzeln zu lesen; frisch gelesen werden nur Kautionen und Verlangen. Ebenso nimmt
  `GET /api/settlement/:period` den Abschluss und die Sammlungen fürs Anschreiben aus dem Bestand (`findClosedSettlement`
  läse jede eingefrorene Abrechnung der Installation), und die Sammelrouten merken ihre Eingrenzung je Bestand und
  Objekt (`onStock`, Schlüssel `scoped:<Objekt>`). Jedes Objekt bleibt für sich eingegrenzt (`narrowToProperty`).
  Gemessen mit 20 Objekten zu je 10 Wohnungen und vier Jahren (201 Abrufe zugleich): warm rund 0,35 bis 0,45 s statt
  2,2 s, nach einem Schreiben 0,6 bis 1,0 s statt 2,9 bis 3,4 s. Test: api-objekte.test.ts („aus dem gemerkten Bestand“).
  **Bei 50 Objekten** (#1079, perf-stock `xl`): `narrowToProperty` teilt einen eingefrorenen Bestand einmal in einem
  Durchgang nach Objekten (an ihm gemerkt, Kopien zurück; ein offener Bestand wird gefiltert wie bisher, Test in
  stock-memo-objekt.test.ts), die offenen Posten lesen `claimsOfStock` je Bestand und Tag einmal (`claimsLedgerOf`), und
  die Übersicht holt die Belege nur als `?fields=coverage`. Nach dem Speichern einer Position rund 3,4 s statt 8,7 s,
  warm 1,9 s; unter 1 s kommt sie mit zehn Abrufen je Objekt nicht (je Abruf rund 3 bis 4 ms Grundlast).
  **Erste Anfrage nach dem Start** (#1084, perf-stock `xl`, 450 Abschlüsse mit zusammen gut 110 MB JSON): Die Stände
  der Abschlüsse liest der Bestand als Text und entpackt sie erst beim Zugriff (db/CLAUDE.md, „Die Schlange“). Wer aus
  jedem Stand nur wenig braucht, meldet einen Auszug an (`standExtract` in [db/standText.ts](../../server/src/db/standText.ts)): Je
  Abschluss wird der Stand einmal entpackt, alle angemeldeten Auszüge werden zugleich gezogen und nur sie behalten
  (angerechnete Vorauszahlungen `creditedOf`, Endstände der eigenen Heizkostenabrechnung `selfClosedEndsOfEntry`, Salden
  und Rechnungsangaben der offenen Posten `closedFactsOf`, der Übertrag in read.ts). Nach jedem frisch gelesenen Bestand
  zieht der Server sie in Pausen der Ereignisschleife vorab (`warmExtracts`, je Abschnitt höchstens 4 ms, angemeldet in
  index.ts über `onFreshClosed`); ein Fehler wird gemerkt und erst der Anfrage gemeldet, die den Auszug braucht. **Ein
  neuer Leser, der den ganzen Stand nur für wenige Werte entpackt, wird ein Auszug**, sonst entpackt er jeden Stand ein
  zweites Mal. Dazu gemerkt: Zahlungen je Mietverhältnis an der eingefrorenen Liste (`paymentsOfTenancy`, Kopie zurück),
  die Anrechnung je Bestand und Objekt (`rememberedAbsorbed` in snapshot.ts, nicht bei Umsatzsteuer), der Rückstandstag
  je Monat (shared/rentDue.ts), die Rechtswerte je Tag (`replayLawValues`), die Tilgung bis zur Grenze `paidBelow`
  (rentAllocation.ts). Die Steuer liest die Zeilen des Mietkontos (`ledgerRows`) statt `rentLedger`, dessen Konten der
  Ausgezogenen sie nicht braucht. Erste Anfrage auf `xl`: offene Posten, Steuer aller Objekte, Abrechnung und Ergebnisse
  aller Objekte unter 2 s (Zahlen im PR zu #1084). Tests: stock-abschluss-bei-bedarf.test.ts (einmal entpackt, nicht
  behalten), angerechnet-gemerkt.test.ts, zahlungen-je-mietverhaeltnis.test.ts, allocation-golden.test.ts (Prüfsumme der
  Tilgung über 3.000 Startwerte).
- Sortiert nach `date`, Art, Kennung (`compareText`); Kennungen `art:bezug`, stabil. Tests: fristen-cockpit.test.ts
  (Regeln), api-fristen.test.ts (Route), client upcomingView.test.ts und cockpitSprungziele.test.tsx.
