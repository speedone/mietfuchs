---
paths:
  - "server/src/installments.ts"
  - "server/src/db/deposits.ts"
  - "server/src/db/installments.ts"
  - "shared/deposit.ts"
  - "shared/depositRates.ts"
  - "shared/installments.ts"
  - "client/src/deposit*.ts"
  - "client/src/installment*.ts"
  - "client/src/components/Deposit*.tsx"
  - "client/src/components/Installment*.tsx"
---
# Kaution und Ratenvereinbarung

Hintergrund: `docs/entwicklung/kaution-raten.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Kaution
- **`deposit_entries`, nie `payments`**: Die Kaution ist keine Einnahme. Mietkonto und Steuer lesen die Tabelle nicht.
- **Der Stand wird nie gespeichert**: `depositState` rechnet ihn aus den Buchungen. Ohne Buchung gilt der gespeicherte `depositStatus`; er wird nie überschrieben.
- **Nie negativ**: `depositProblem` prüft nach jeder gedachten Änderung, auch beim Ändern und Löschen einer früheren Buchung. Beträge sind immer größer 0, das Vorzeichen kommt aus der Art.
- **Gebundene Zahlung**: `applied` mit `rent` oder `settlement` und eine Verrechnung mit `designatedClaim` legen in derselben Transaktion eine Zahlung an (`payment_id`). Geändert wird sie nur über die Buchung (`BoundPaymentError`); `replaceBoundPaymentIn` zieht sie nach. Mietkonto und Steuer zählen sie über den Weg der Zahlungen, keine eigene Regel.
- **Übergabe an den Erwerber** (`handedOver`) ist keine Rückzahlung: eigener Betrag, eigene Spalte, Beschriftung über `depositStatusLabel`, nie über den Status `zurückgezahlt`. Ob sie geht, sagt nur `handOverProblem`; nach einem Mietende vor dem Übergang fragt `handOverQuestion`, gesperrt wird nicht.
- **Zweck wechseln**: erst den Verweis leeren, dann die Zahlung löschen, sonst nimmt der Fremdschlüssel die Buchung mit. Bestimmungen, die zur neuen Art nicht passen, dabei leeren.
- **Umbuchen** nur aus einer Mietzahlung über 0, die nicht gebunden ist. calc.ts kennt die Buchungen nicht, deshalb nimmt `withoutBoundDeposits` gebundene Zahlungen in der Route aus `possibleDeposits`.
- **Der Einbehalt ist keine Buchung** (`deposit_hold_cents`, nur mit Grund). Die Aufstellung zieht ihn höchstens bis 0 ab und kennt keine Nachforderung.
- **Aufstellung zum Auszug**: Der offene Rest der Abrechnung kommt aus den offenen Posten mit `withLaterPrepayments`, wie im Mietkonto und Cockpit. Offene Miete ist der Endsaldo zum 31.12. ohne Vorauszahlungen, die eine erteilte Abrechnung schon führt, sonst zählen sie doppelt.
- **IBAN des Mieters** in Schreiben nur mit den letzten vier Stellen, nie ganz.
- **Schreiben zur Kaution** sind fester Text, nichts wird eingefroren; keine Norm, keine Frist. Kein Satz im Anschreiben der Abrechnung, dass die Kaution verrechnet oder einbehalten wird: Das hängt an der Sicherungsabrede.
- **`{Kaution}` schweigt**, wenn die Kaution auf einen Erwerber übergegangen sein kann (`depositMayPassToAcquirer`), bei `pledged` und `guarantee` und ohne übergebene Buchungen. Werte in `values` nur speichern, wo sie vom Druck ohne Angabe abweichen (`storedValues`).
- **Sparbuch und Bürgschaft** (`depositReleaseForm`): Freigabe erst ab dem Mietende, mit Einbehalt nur darüber hinaus.
- **Höchstgrenze** (`depositLimit`) ist ein Hinweis, keine Sperre; ein Stellplatz als eigener Posten zählt zur Monatsmiete.
- **Raten der Kaution** (`depositRates`) folgen nur aus Mietverhältnis und Buchungen, nichts wird gespeichert, keine `installment_plans`. Ohne Buchung nur ein halbes Jahr ab Mietbeginn, sonst stünde jeder alte Bestand als überfällig da.
- **Kein Vorschlag und keine Frist für den Einbehalt**, bewusst: Mietfuchs behauptet dazu keine Rechtslage.

## Ratenvereinbarung
- **Grenzen** in db/installments.ts: Summe der Raten = Betrag; eine Nachzahlung und ein Monat gehören höchstens einer Vereinbarung; beim Anlegen genau der offene Rest (Monate: höchstens). Ein Mietrückstand aus einem anderen Programm (`arrears`) nur, wenn er zahlbar ist (`takesPayment`). `PUT` ändert nie Gegenstand, Betrag oder Monate.
- **Gezahlt** heißt vereinbart minus noch offen (`paidOf`, `openLimitOf`), nicht die Summe von Zahlungen. **Angezeigt** wird als gezahlt nur `paidParts` (shared/installments.ts), der Rest als „anders erledigt“ (#1289). Monate, die das Konto nicht mehr führt (`untrackedArrears`), sind weder gezahlt noch offen; offen je Rate nur über `rateOpenCents`. Raten gelten der Gesamtsumme, keinem Monat.
- **Daneben Offenes** (#1552, `agreedOpenOf`): Was in den vereinbarten Monaten nach dem Anlegen wieder offen wird (Rücklastschrift, gelöschte Zahlung, höhere Miete) oder nie vereinbart war, steht in `outsideCents`: Rückstand, aber keine Rate. Fenster und Mietkonto fragen dieselbe Funktion; das Offene eines Monats nie selbst mit dem vereinbarten Betrag begrenzen.
- **Stundung in der Tilgung** (`deferredRent`, gesetzt in `snapshotFor`): Eine Zahlung ohne Bestimmung tilgt vom vereinbarten Rückstand nur fällige Raten. Ohne Vereinbarung bleibt das Feld ungesetzt und jede Zahlung tilgt wie vorher.
- **Rückstand**: Mit Stichtag zählt nur, was über den noch nicht überfälligen Raten liegt (`deferredCents`), ohne Stichtag (Steuer) unverändert. Zahlungserinnerungen fordern nur Überfälliges (`installmentOverdueCents`).
- **Gestundetes ist nicht aufrechenbar** (§ 387 BGB): `baseRentArrears` nimmt höchstens überfällige Raten, die Aufstellung zum Auszug nur `demandCents`.
- **Wächst eine Forderung nachträglich**, ist der Teil über dem vereinbarten Betrag fällig und zählt in `installmentOverdueCents` mit.
- **Überfällig** erst nach `lastPaymentDay` (§ 193 BGB), in `planStatus`, im Rückstand (calc.ts) und im Cockpit gleich.
- **Verfallklausel** nennt nur `lapsedOn`; Mietfuchs stellt den Rest nie von selbst fällig.
- **Zahlungsvorschlag** (`rateProposalOf`): mit dem ganzen Objekt nachrechnen, nie eingegrenzt, denn der Beginn der Erfassung hängt an allen Mietern. Geht die Summe nicht genau auf oder ändert sich ein fremder Monat, leerer Vorschlag. Nur auf Anfrage rechnen, nicht in der Liste (teuer).
- **`designatedComponent`** ist das Kennzeichen der Aufrechnung in calc.ts, nie für etwas anderes setzen.
- **Steuer**: keine eigene Regel, Zufluss am Tag der Zahlung.
