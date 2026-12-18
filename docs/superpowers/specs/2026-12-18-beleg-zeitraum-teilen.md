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
- **Die Zeile zeigt auf den Teil im Zielzeitraum** (`bookingPeriod`), sonst auf den ersten. So bleibt die Bindung der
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
