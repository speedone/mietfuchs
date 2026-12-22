# Mieteinzug in einem anderen Programm (#1119) - Entwurf

Stand 22.12.2026, nach der Gegenprüfung; PR 1 ist danach gebaut und nach der Durchsicht geändert (Abschnitt 1, Regel 1). Wer die Mieten anderswo einzieht, sah bisher jede Miete als
offen, denn ohne erfasste Mietzahlung beginnt das Konto am 01.01. des gezeigten Jahres (`recordingStart`). Wunsch aus #1091:
Monatsmieten nirgends offen, einzelne Rückstände aber als Forderung, in Raten und gegen die Kaution.

## 1. Lösung

- **Ein Häkchen je Objekt, gespeichert als Monat M** (`properties.rent_elsewhere_from`). Ab M führt Mietfuchs keine Mieten.
  Den Monat setzt immer der Server, es gibt kein Feld dafür; Objekt und Rückfrage nennen ihn.
- **Eine Stelle**: Der Schnappschuss hängt M an jedes Mietverhältnis, `ledgerTenancy` beendet das geführte Konto mit M - 1.
  Monate ab M haben den vorhandenen Status `notRecorded`, ganz hier bezahlte `paid`. Alle Leser fragen `isTrackedMonth`, keiner mehr nur „vor dem Beginn“.
- **Nie eine Miete erfasst**: Dann ist kein Monat geführt (`rentElsewhereOf` liefert `from: null`). Keine eigene Ausprägung in
  den Daten, sondern dieselbe Frage nach erfassten Zahlungen wie bisher.
- Ohne Häkchen fehlt jedes neue Feld, jede Zahl bleibt (Invariante, Golden-Tests).

**Warum ein Monat und nicht nur an/aus?** An/aus nähme bei einer Umstellung im Januar für das offene Vorjahr auch nachweislich nicht
gezahlte Vorauszahlungen als gezahlt an, ein echter Rückstand von vorher verschwände, und alte Zahlungen verlören ihren Monat.

**Ein Monat ab M ist nie offen.** Er zählt nur, soweit eigene Zahlungen des Mieters ihn tilgen (Soll = Getilgtes). So bleibt eine
Vorauszahlung in ihrem Monat und Steuerjahr, und die Zahlung des einen Mieters ändert keinen anderen, außer über M selbst.

**M ist der Monat nach dem spätesten, den eine erfasste Mietzahlung im Objekt tilgt, je Zahlung höchstens der Monat ihres Datums**, und
nach dem letzten Monat einer Ratenvereinbarung über Monatsmieten; ohne geführtes Konto der älteste Mietbeginn, ohne Mietverhältnis der
laufende Monat. Am 28.12. für Januar gezahlt ergibt Januar, ein Jahr im Voraus den Monat nach der Zahlung, am 03.07. für Juni den Juli.
Das Setzen ändert damit keine Zuordnung und keine Summe der Einnahmen. Zahlt ein Mieter noch im November und die übrigen nur bis Juni,
bleibt M der Dezember, denn sie können wirklich schulden: Die Rückfrage nennt je Mieter Betrag und Monate, die offen bleiben, und
„Monate als bezahlt erfassen“. Ohne genannten Monat tilgt eine Zahlung vom 03.07. nach § 366 Abs. 2 BGB auch Teile des Juli; M ist dann August.

## 2. Regeln

1. **Erfasste Zahlungen bleiben.** Mit Datum vor M tilgen sie wie ohne die Angabe. Mit Datum ab M: Nennt die Zahlung einen Monat ab
   M, tilgt sie nur ihn, nie einen älteren (§ 366 Abs. 1 BGB). Ohne Monat tilgt sie zuerst Rückstände vor M, dann den Monat ihres
   Datums, nach dem Auszug den letzten Monat des Mietverhältnisses. Ein Rest bleibt ohne Forderung, zählt nicht im Saldo und heißt nie „vorausbezahlt“ (`rentElsewhere.unclaimedCents`).
2. **Abrechnung**: Monate vor M nach Zahlungen, ab M laut Staffel gezahlt, wie die Monate vor der Erfassung (#929). Rückfrage beim
   Abschluss und `prepayment.arrears` nennen „erfasst“ und „ab M angenommen“ getrennt; `vat.prepayment-assumed` bleibt, auch wenn
   die gezahlte Summe als Korrektur eingetragen ist.
3. **Nach dem Abschluss nachgezahlt** (laterPrepayments.ts): Reicht der Zeitraum über M, zählen höchstens Zahlungen auf erfasste
   Monate mit Datum nach dem Abschluss. Sonst erschiene die Annahme als Guthaben.
4. **Hauswart**: Verrechnungen nur bis M - 1; die Steuer ergänzt sie wie bisher.
5. **Kontoauszug**: ab M kein Vorschlag „Miete“, auch nicht als Teil. Das Soll bleibt für die Eindeutigkeit bekannt. Eine Rücklastschrift
   einer Miete nur, wenn die zurückgegebene Zahlung erfasst ist. Nachzahlung, Forderung und Kaution unverändert.
6. **`arrears`** (Mietrückstand aus einem anderen Programm): Führte das Objekt vor M ein Mietkonto, zählen nur Forderungen mit Datum ab
   M; ältere bleiben abgelöst, soweit das Mietkonto dieses Mietverhältnisses ihren Monat führt, sonst zählte derselbe Rückstand
   doppelt. Das Formular sagt es, der Server lehnt sonst mit 409 ab. Ein Schreiben, das eine schon bebuchte ablöste, lehnt er
   ebenso ab (`keepingArrears`), mit dem Weg.
   Ist eine solche Forderung offen, weist die Abrechnung mit angenommenen Monaten darauf hin (`prepayment.elsewhere-arrears`).
7. **Abschalten** leert M. Die Rückfrage nennt den Rückstand, der danach dasteht. Eine zweite Grenze („wieder ab“) gibt es nicht.
8. **Abgeschlossene Abrechnungen** bleiben eingefroren.
9. **Wohnung verschieben**: Weicht die Angabe am neuen Objekt ab, fragt der Server mit den offenen Beträgen vorher und nachher (409).

Archivieren braucht keine eigene Regel. Wo Mietfuchs „kein Rückstand“ sagt (Cockpit, Alle Objekte, Leerstand samt CSV), steht ein Satz,
dass die Mieten aus dem anderen Programm fehlen.

## 3. Steuer

Mietfuchs setzt nichts aus dem Soll an: Das Soll belegt keinen Zufluss, und eine angenommene Einnahme sähe aus wie eine erfasste.
`TaxReport.rentElsewhere` steht, sobald im Jahr ein Monat ab M ein Soll hat; es hängt an den Monaten, nicht an fehlenden Zahlungen,
sonst schwiege der Hinweis im Übergangsjahr. Der Vermerk steht auf der Seite Steuer, in der Gesamtsicht, im Überschuss je Jahr und in
beiden CSV-Dateien. Ein ganz auswärtiges Mietverhältnis zählt nicht mehr zu „keine einzige Mietzahlung erfasst“.
Die Umsatzsteuer im Soll (`vatNotYet.sollVatCents`) bleibt samt den Monaten ab M: Sie gehört zur Spalte Soll, die diese Monate auch
enthält. Der Hinweis nennt die Umsatzsteuer mit.

| Aussage | Quelle, Wortlaut gelesen am 22.12.2026 |
|---|---|
| „Einnahmen sind innerhalb des Kalenderjahres bezogen, in dem sie dem Steuerpflichtigen zugeflossen sind.“ | § 11 Abs. 1 Satz 1 EStG, <https://www.gesetze-im-internet.de/estg/__11.html> |
| „Die Einbehaltung einer Mieterkaution führt zu einer Einnahme im Rahmen der Einkünfte aus Vermietung und Verpachtung.“ | BFH, 11.07.2000, IX R 48/96, Leitsatz 2, <https://lexetius.com/2000,1746> |
| Bei der Aufrechnung gelten die Forderungen, „soweit sie sich decken“, als erloschen | § 389 BGB, <https://www.gesetze-im-internet.de/bgb/__389.html> |

IX R 48/96 belegt nur, **dass** die Einbehaltung Einnahme ist. Es nennt kein Jahr und betrifft keinen Mietrückstand. Dass eine mit der
Kaution verrechnete Miete im Jahr der Verrechnung zufließt, ist **eigene Auslegung** aus § 11 Abs. 1 EStG und § 389 BGB.

## 4. PR 2: Mietrückstand als Forderung nutzbar

1. **Zahlen**: Zahlungen der Art „Forderung“ auf `arrears`, nur mit der Angabe am Objekt. Die Filter `kind !== 'arrears'` in index.ts
   (Kontoauszug, Ziele), paymentForm.ts und tenantClaimsView.ts fallen dann.
2. **Raten**: `arrears` als Gegenstand `claim`, Weg aus #1036.
3. **Kaution**: Zweck „Mietrückstand“ nimmt eine `arrears` desselben Mietverhältnisses und legt eine Zahlung auf die Forderung an, keine
   Mietzahlung; Ändern und Löschen lassen die Forderung wieder aufleben. Ohne gewählte Forderung höchstens bis zum offenen Rückstand vor M, sonst 400.
4. **Abschalten ist 409**, solange Zahlungen, Verrechnungen oder Raten auf `arrears` bestehen; der Satz nennt den Weg. Ebenso das
   Verschieben der Wohnung in ein Objekt, in dem die Forderung nicht zahlbar wäre, und der Wechsel ihrer Art.
5. **Steuer**: Zahlung auf `arrears` ist Einnahme im Jahr ihres Datums, eigene Zeile „Mietrückstände, als Forderung gezahlt“, mit dem Satz,
   sie nicht auch im anderen Programm zu zählen. Bei Umsatzsteuer ein Hinweis mit dem Betrag, der höchstens
   darin steckt (woraus der Rückstand besteht, weiß nur das andere Programm), keine Rechnung.

Beide PRs gehören in dasselbe Release. Nicht enthalten: Jahresmieten von Hand eintragen.
