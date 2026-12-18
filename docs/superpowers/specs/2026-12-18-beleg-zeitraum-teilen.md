# Beleg aus dem Eingang: Leistungszeitraum über zwei Abrechnungszeiträume nach Tagen teilen (#1027)

Stand 18.12.2026. Behebt „Nicht behoben“ 1 aus [2026-12-18-datum-zu-jahr-durchsicht.md](2026-12-18-datum-zu-jahr-durchsicht.md).

## Ausgangslage

Eine Jahresrechnung 01.01.–31.12.2026 in einem Objekt Juli bis Juni wurde aus dem Eingang als **eine** Position in einen
Zeitraum gebucht. Von Hand erfasst teilt das Speichern sie nach Tagen (serviceSplit.ts, Leistungsprinzip). Dasselbe beim
Kalenderobjekt mit einer Rechnung Dezember bis November.

## Regel

Eine Zeile wird geteilt, wenn `serviceSplitOf` (shared/assessment.ts) mehr als einen Zeitraum ergibt: Leistungszeitraum
der Auswertung gültig, Beginn im Jahr der Auswertung (ein von Hand geändertes Jahr gewinnt wie bisher, dann wird nicht
geteilt), Kostenart nicht Heizung (VIII ZR 156/11, wie im Formular), und der Leistungszeitraum berührt nach
`periodsOfService` (shared/period.ts, dieselbe Quelle wie `periodOfService`) mehr als einen Zeitraum.

Geteilt wird mit **derselben Funktion wie das Formular** (`splitByService`, Rest-Cent-Schlüssel `SPLIT_TIE`, den das
Formular für seine Vorschau nimmt): Formular und Eingang ergeben für dieselbe Rechnung centgenau dieselben Teile
(Test „Formular und Eingang ergeben dieselben Teile“). Alle Teile bekommen eine Quelle (`cost_sources`, ein Schreibschritt
`createSource` im Plan), den ganzen Leistungszeitraum und den Zusatz „(anteilig …)“ wie die Teile des Formulars; so
verhält sich ein Wechsel des Rhythmus mit ihnen wie mit Teilen aus dem Formular (`isInvoicePart`, `deriveSourceParts`).

## Entscheidungen

- **Verknüpfen nur mit den Teilen dieses Belegs.** Eine geteilte Zeile verknüpft nicht mit einer beliebigen Position:
  Deren Betrag gilt einem Zeitraum, die Zeile ist die ganze Rechnung, und eine Zeile zeigt auf genau eine Position.
  Mit den Teilen, die derselbe Beleg schon geteilt angelegt hat (`receiptSourceOf`: gleiche Quelle, gleicher
  Leistungszeitraum, eine Zeile des Belegs hängt daran), geht es: Die Summenregel gilt dann über alle Teile der Quelle,
  die Summe aller Zeilen wird mit derselben Teilung neu nach Tagen geteilt (`sumOverSource` in bookingPlan.ts), die
  Zeile hängt am Teil des Zielzeitraums. So ergibt eine Rechnung mit vielen Zeilen derselben Kostenart (E-Rechnung)
  centgenau, was ein einziges Anlegen mit der Summe ergäbe; Lösen teilt wieder neu. Fehlt ein Teil oder passt der
  Rhythmus nicht mehr, lehnt der Plan mit Satz ab. Gefunden in der Gesamtprüfung: api-e-rechnung.test.ts bucht 14
  Zeilen einer E-Rechnung (Rechnungszeitraum 01.05.2018–31.01.2019) zu einer Position; ohne diesen Weg wären es 28
  Teile geworden. Eine gleichnamige fremde Position (etwa eine Schätzung) nennt die Karte mit dem Rat, sie nach dem
  Buchen zu löschen oder die Zeile zu verwerfen (`LineCandidate.splitLine`, `formOnly`).
- **Ampel gelb, nie vorab angehakt.** Ein Teil landet außerhalb des gewählten Zeitraums; der Satz nennt Leistungszeitraum
  und je Zeitraum den Betrag („… wird nach Tagen geteilt: 2025/2026: 181,00 €, 2026/2027: 184,00 €“). „Alle grünen
  übernehmen“ bucht sie also nicht still.
- **Die Zeile zeigt auf den Teil im Zielzeitraum** (`bookingPeriod`), sonst auf den ersten (nach Rückfrage, siehe unten). So bleibt die Bindung der
  übrigen Zeilen des Belegs (`bookedPeriodOf`) wie bisher. Wird dieser Teil gelöscht, wandert die Zeile zu einem
  übrigen Teil derselben Quelle (`moveBookedLines` in repository.ts); erst mit dem letzten Teil ist sie wieder offen.
- **Abgeschlossener Zeitraum**: Hinweis je Teil in der Vorschau, gebucht wird trotzdem (wie jede neue Zeile im Eingang).
  Das Formular lehnt ab; der Eingang hat immer nur gewarnt, und der eingefrorene Stand bleibt ohnehin.
- **Jahr der Zahlung je Teil** über `bookingTaxYear` (Rechnungsdatum, geklemmt wie bisher), mit Hinweis, wenn der Teil
  über zwei Kalenderjahre reicht; der Wächter des Repositorys fragt für Teile nicht nach (`splitPart`), wie beim Aufteilen.
- **Umsatzsteuer**: nach den Beträgen der Teile geteilt (`splitInputVatParts`, wie überall); ein Teil trägt sie nur, wenn
  sein Zeitraum ein Mietverhältnis mit Umsatzsteuer hat (`vatTenancyIn`).
- **Leistungszeitraum an den Teilen**: Die Regel „gebuchte Positionen bekommen ihn nicht“ bleibt für ungeteilte
  Buchungen. Teile tragen ihn wie die Teile des Formulars; damit gleichen Vorschlag nach § 560 und Wechsel des Rhythmus
  denen einer von Hand aufgeteilten Rechnung. Heizkosten werden nie geteilt, Heizhinweise ändern sich nicht.
- **Keine Migration**: Quelle und Teile nutzen die bestehenden Tabellen.
- **KI-Auswertung**: Der Leistungszeitraum kam schon mit #983 an die Auswertung (`serviceOfExtraction`); nichts geändert.
- **Rücksprung**: Teile, Quelle und gebuchte Zeile entstehen in einer Gruppe des Verlaufs; ein Rücksprung stellt den
  Stand zeilengleich her (api-belegbuchung.test.ts).

## Nach der Durchsicht vor dem PR

Entschieden in der Durchsicht mit frischem Kontext, umgesetzt je mit vorher rotem Test (booking-teilen.test.ts,
„Durchsicht …“; client receipts.test.ts und booking.test.tsx):

- **M1, eigene Positionen**: Alle Teile einer Quelle, an deren Teil eine Zeile des Belegs hängt, sind eigene Positionen,
  in der Ansicht wie im Planer (`ownItemIds(lines, items)`). Vorher stand der andere Teil unter `others`, trug denselben
  Beleg und machte eine weitere Zeile des Bescheids rot („hängt schon an …“).
- **M2, das Ziel entscheidet**: Beim Verknüpfen mit einer eigenen Position dieses Belegs richtet sich die Behandlung
  nach dem Ziel, nicht nach der Kostenart der Zeile. Ein Teil einer Quelle dieses Belegs nimmt jede Zeile über die
  Summenregel der Quelle auf (auch eine Heizkostenzeile, die selbst nie geteilt würde); eine ungeteilte Position
  verknüpft wie vor dem Zweig, auch mit einer Zeile, die selbst geteilt würde (Messentgelt zur Gasrechnung).
- **S1, Betrag im Ordner**: Ein Beleg mit gebuchten Zeilen zählt die übrigen Teile derselben Quelle nicht mit
  (`receiptCards`); vorher 546 € statt 365 €.
- **S2, Lösen nach gelöschtem Teil**: Die Summenregel teilt den Rest auf die vorhandenen Teile, je mit ihrem Anteil
  nach Tagen; der Anteil des gelöschten Zeitraums bleibt weg, die Vorschau sagt es. Liegt ein Teil in keinem Zeitraum
  der Teilung mehr (Rhythmus geändert), lehnt der Plan mit dem Ausweg „die übrigen Teile löschen“ ab.
- **S3, alle Zeiträume**: Rückfrage und Ansicht nennen vorhandene Positionen in jedem Zeitraum eines Teils
  (`confirmCreate` über alle Zeiträume, `scorePosition` mit `splitPeriods`); der Satz der Ansicht rät dann nicht zum
  Verknüpfen, sondern zum Löschen der vorhandenen nach dem Buchen oder zum Verwerfen.
- **S4, angelegte Zeile**: „angelegt als N Teile: …“ mit Zeitraum und Betrag je Teil (`AssessmentLine.itemParts`) und
  „Rückgängig: alle N Teile löschen“.
- **S5, Jahr von Hand**: Die Regel bleibt (Abflussprinzip, BGH VIII ZR 49/07): Ein von Hand geändertes Jahr teilt nicht.
  Der gelbe Satz nennt den Ausweg („Wer nach Zahlung abrechnet, ändert das Jahr der Buchung; dann wird nicht geteilt“),
  die Vorschau nennt den Grund, wenn deshalb nicht geteilt wird (`unsplitByYear`).
- **S6**: Tests für Umsatzsteuer je Teil (1.190 € mit 190 € USt, nur 2026/27 optiert: 590,11 / 599,89 €, 95,78 € nur am
  zweiten Teil), Gutschrift und drei Zeiträume (247,95 / 500,00 / 252,05 €, Jahr der Zahlung geklemmt).
- **Kleineres**: Ohne gelesenen Betrag nennt der gelbe Satz nur die Zeiträume; ein Teil in einem abgeschlossenen
  Zeitraum steht im Satz. Mit berichtigtem Betrag oder anderer Kostenart rechnet erst die Vorschau (sie nimmt die Angaben
  der Karte); die Ansicht kennt nur die gelesene Zeile. Liegt der Zielzeitraum unter keinem Teil, fragt die Vorschau,
  statt die Zeile still an den ersten Teil zu hängen. Die Abweichung zum Vorjahr rechnet mit dem Teil im Zielzeitraum.
  Das Orakel der Zufallsinvariante bildet die Zeiträume selbst aus den Regeln und prüft den Empfänger des Restcents.
  Der CHANGELOG nennt, dass `moveBookedLines` für jede Quelle gilt.

## Nach der zweiten Durchsicht

Entschieden in der zweiten Durchsicht, umgesetzt je mit vorher rotem Test (booking-teilen.test.ts, „Durchsicht N1/N2/S2b“;
client booking.test.tsx):

- **N1, geteilt bleibt geteilt** (ersetzt den zweiten Teil von M2): Verknüpfen ist nur zulässig, wenn die Zeile dieselbe
  Behandlung bekommt wie ohne Verknüpfen. Eine Zeile, die selbst geteilt würde, kommt nicht in eine ungeteilte Position
  desselben Belegs; der Planer lehnt ab („Diese Zeile wird nach Tagen auf mehrere Abrechnungszeiträume geteilt; die
  gewählte Position ist nicht geteilt. Legen Sie sie als neue Position an.“), und `ownPart`/`sameReceipt` bieten solche
  Ziele nicht an, auch nicht über „Alle offenen Zeilen verknüpfen“. Vorher fiel die Teilung still weg.
- **N2, Wechsel zwischen Heizung und kalten Kosten**: Wechselt eine Zeile beim Verknüpfen zwischen „Heizung und
  Warmwasser“ und einer kalten Kostenart (in beide Richtungen, geteilt oder nicht), fragt die Vorschau mit dem Satz aus
  `heatingSwitchText` (shared/assessment.ts), etwa „Die Kostenart der Zeile (Heizung und Warmwasser) wird zu
  Wasser/Abwasser; sie wird dann nicht nach Verbrauch verteilt.“ Ein Wechsel innerhalb der kalten Kosten bleibt wie
  bisher. **Zweite Gegenprüfung**: Ampel und Vorwahl der Ansicht stufen nur ab, wenn die vorgeschlagene Aktion der Zeile
  das Verknüpfen mit einem Ziel der anderen Art ist. Die Ansicht schlägt nur das Anlegen vor, ein solches Ziel unter den
  angebotenen ändert also nichts (sonst fielen Wasser und Abwasser einer Stadtwerke-Rechnung ohne Leistungszeitraum aus
  „Alle grünen übernehmen“, sobald Gas angelegt ist).
- **S2b, Erbe nach dem Löschen**: Wird der Teil gelöscht, an dem die Zeilen hängen, wandern sie zum Teil im Zeitraum des
  gelöschten mit dem größten Betrag, sonst zum zeitlich nächsten (bei Gleichstand dem früheren); vorher zum frühesten.
  Liegt er nicht im gewählten Zeitraum, nennt ihn der gelbe Satz („Zeilen dieses Belegs hängen am Teil in …“).
- **Gelöschte Teile**: Fehlen Teile der Quelle, nennt die gebuchte Zeile „übrige Teile gelöscht“ statt des
  Zeilenbetrags (`AssessmentLine.partsDeleted`), auch wenn nur ein Teil übrig ist. Gelöscht heißt (zweite
  Gegenprüfung): Einem Zeitraum des Leistungszeitraums fehlt ein Teil, den die Teilung der Summe nach Tagen mit Betrag
  ergäbe; nicht die bloße Zahl der Zeiträume. Die Datenbank hält kein Löschen fest, das ist die vorsichtige Lesart; nach
  Wechseln des Rhythmus (auch mit abgeschlossenem Zeitraum) schlägt sie nicht an (Zufallstest).
- **Zusammenspiel mit #982 und #1015** (nach dem Hereinholen von `main`): Zeilen „Nicht umlagefähig“ werden nicht
  geteilt (`serviceSplitOf`, `unsplitByYear`), denn `guardSmallRepair` ordnet eine Kleinreparatur nur einer ganzen
  Rechnung zu, und die Abrechnung verteilt sie nicht. Ein fester Vorwegabzug (`commercialShare`, `whole`) an den Teilen
  einer aus dem Eingang geteilten Position bleibt beim Verknüpfen über die Quelle stehen; jeder Teil zieht seinen
  Tagesanteil ab, zusammen genau den Betrag (Test „Zusammenspiel #1015“).
- **Tests**: Die Zufallsinvariante prüft auch Jahr der Zahlung und Umsatzsteuer je Teil und ein von Hand geändertes Jahr;
  eine zweite Invariante verknüpft und löst Zeilen über die Quelle (auch nach gelöschtem Teil) gegen ein Anlegen mit der
  Summe; ein Clienttest prüft „Alle offenen Zeilen verknüpfen“ in einer geteilten Rechnung.

## Bestehende Buchungen

Eine Buchung ohne Leistungszeitraum über mehrere Zeiträume ändert sich nicht. Bereits gebuchte Belege werden nicht
nachträglich geteilt.

## Tests

server/test/booking-teilen.test.ts: Juli bis Juni (zwei Teile, Summe genau), Kalenderobjekt Dezember bis November,
Formular gegen Eingang mit Rumpf, Verknüpfen mit fremder Position abgelehnt und Heizung ungeteilt, weitere Zeilen zu den
Teilen addiert und wieder gelöst, Ampel, abgeschlossener Zeitraum, Löschen
eines Teils, Invariante über zufällige Rhythmen mit Rumpf (fester Startwert, unabhängiges Orakel nach Tagen).
server/test/api-belegbuchung.test.ts: über die Routen mit der nachgebauten KI samt Rücksprung.
server/test/api-e-rechnung.test.ts: viele Zeilen einer E-Rechnung zu einer Rechnung in zwei Teilen.
client/src/pages/booking.test.tsx: Hinweis an der Karte.
