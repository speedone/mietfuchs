---
paths:
  - "server/src/{rentAllocation,ledgerStatements,markPaid,settlementClaims,closeQuestion}.ts"
  - "server/src/{laterPrepayments,absorbedPrepayments,tenantClaims,caretaker,vacancy}.ts"
  - "server/src/db/tenantClaims.ts"
  - "shared/{claims,claimLimitation,caretaker,smallRepair,rentDue,rentArrears}.ts"
  - "client/src/{ledgerView,rentLetter,prepaymentChoice}.ts"
  - "client/src/tenantClaim*.ts"
  - "client/src/pages/Mietkonto*.tsx"
---
# Mietkonto, Forderungen, Hauswart, Kleinreparatur

Hintergrund: `docs/entwicklung/mietkonto.md`, Kleinreparatur in `docs/entwicklung/verteilung.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Tilgung
- **Eine Tilgung** (§ 366 BGB): rentAllocation.ts, gelesen über `monthCoverage` und `openingBalance`. Mietkonto, Steuer, Abrechnung und Kontoauszug bekommen dieselben Teile; keine zweite Regel, kein Import aus calc.ts (Zyklus).
- **Reihenfolge**: genannter Monat, sonst offene Vorauszahlungen vor Kaltmiete und Pauschale, je die ältesten zuerst. Eine Rücklastschrift nimmt die jüngste Zuordnung zurück; mit `designatedMonth` gilt ab ihrem Tag die Verteilung ohne die zurückgegebene Zahlung (und sie kommt am selben Tag nach den Zahlungen statt davor). Die Tilgung fragt nie nach Abrechnungsfrist oder Versand.
- **Fehlende Kaltmiete** (`rentGaps`, `possiblyMoreCents`): nur Warnung aus einer zweiten Rechnung (`knownFrom`), nie in Rückstand, Summe, Brief oder Steuer. Die Verteilung selbst ändert sie nicht, sonst mahnt sie Mieter, die im Vormonat zahlen.
- **Beginn der Erfassung** nur über `recordingStart`/`ledgerStartOf`/`ledgerTenancy`: Er hängt an den Zahlungen des ganzen Objekts, also nie mit eingegrenzten Mietverhältnissen oder Zahlungen rechnen. Monate davor sind `notRecorded`, weder Soll noch Rückstand.
- **Mieten in einem anderen Programm** (`rentElsewhereFrom`): Ein Monat ab dort ist nie offen und zählt nur, soweit eine eigene Zahlung ihn tilgt. Ob ein Monat geführt ist, sagt nur `isTrackedMonth`/`isTracked`, nie „vor dem Beginn“.
- **Verkauftes Objekt** (`rentTransferFrom`): dieselbe Mechanik ab dem Übergang; Vorauszahlungen danach gelten in der Abrechnung als gezahlt (an den Erwerber). Jahreswerte der Zeile enden mit ihm: Wer sie mit etwas vergleicht, kürzt auch die andere Seite (`endedAtTransfer`).
- **Salden**: Endsaldo(Y) = Anfangssaldo(Y+1) ab dem Jahr von `ledgerStart`. `paidYearCents` und `balanceCents` gelten nur dem Jahr, `arrearsCents` ist der mahnfähige Rückstand über alle Jahre.
- **Rückstand** entscheidet nur `monthIsArrears`; `paidAfterExpected` ist Auskunft, nie Verzug.
- **Abrechnungsreife ist nur Anzeige**: Offene Vorauszahlungen eines abgerechneten Zeitraums stehen in `notDemandableCents`, nicht in `arrearsCents`; Kaltmiete und Pauschale nie. Stichtag der Reife ist immer heute, auch in einer alten Jahresansicht.
- **`designated_month`** nur an `rent` und nur im Mietverhältnis; die KI setzt ihn nie, der Kontoauszug nur nach Bestätigung.
- **`payments.kind`**: Zahlungen der Abrechnung verteilt das Mietkonto nie; ein mit der Miete verrechnetes Guthaben ist volle Miete plus negative Abrechnung.
- **`markPaid.ts`** prüft mit `rentLedger` nach; Plan und Schreiben hängen an derselben Marke (409 bei Abweichung).

## Abschluss und offene Posten
- **Wahl beim Abschluss** (`prepaymentChoice`): `paid` schreibt die Jahreskorrektur in derselben Transaktion wie den Abschluss. Mit Umsatzsteuer-Rechnung nur `paid`. Wiederöffnen löscht nur Korrekturen, die noch den gemerkten Betrag tragen, und keine, zu der eine Rechnung im Archiv liegt.
- **Offene Posten** rechnet nur settlementClaims.ts: zuerst bestimmte Zahlungen (immer ganz, in jeder Richtung), dann unbestimmte in ihrer Richtung.
- **Nachgezahltes** (`laterPrepaymentCents`) mindert den Rest, `dueCents` bleibt der zugestellte Saldo. Monate vor der Erfassung sind kein Geld und ergeben kein Guthaben.
- **`AbsorbedPrepayment`** setzen `snapshotFor` und `heatingSnapshotFor` für alle Leser; stichtagsgebend ist `closedAt`, nicht `sentAt`. Ein unlesbarer Tag ist 409, kein stilles Weglassen.
- **Ausgleich mit dem Rückstand** (`withArrearsOffsets`) höchstens bis zum Nachgezahlten; ein gewöhnliches Guthaben nie von selbst (Aufrechnung braucht eine Erklärung, § 388 BGB). Er wird nicht gebucht.

## Sonstige Forderungen
- **Getrennter Bestand**: `Stock.payments` enthält `tenantClaim` nie, `Stock.claimPayments` nur diese. Wer sie mischt, tilgt damit Miete.
- **Der gelesene Bestand lässt Forderungen und Raten mit unlesbarem Tag weg** (server/src/unreadableEntries.ts trägt sie daneben). Wer sie zeigt oder ihren Rest zählt, nimmt `everyClaim` und `plansToShow`, sonst verschwinden sie still.
- **Mietrückstand aus einem anderen Programm** (`arrears`) nur ohne Mietkonto oder, mit `rentElsewhereFrom`, außerhalb der geführten Monate des Mietverhältnisses (`arrearsSuperseded`), sonst `superseded` und überall 0. Ob sie Zahlung, Raten und Verrechnung annimmt, sagt nur `takesPayment`; ihre Verrechnung ist nie eine Mietzahlung. Jede Transaktion, die Mieten, Mietverhältnis oder Objekt der Wohnung ändert, läuft als Ganzes in `keepingArrears`.
- **Verjährung** nennt das früheste denkbare Ende; Hemmung und Neubeginn kennt Mietfuchs nicht, die Sätze müssen es sagen.
- **Leerstand** (vacancy.ts): Entgangene Miete ist eine Schätzung und geht in keine Steuer oder Abrechnung.

## Hauswart
- **Eigene Arbeit des Mieters**: Nur an Positionen mit `doneByCaretaker` und nur für die Tage der Tätigkeit bleibt sein Anteil beim Vermieter, nie bei den übrigen (Auslegung).
- **Vergütung** ist eine gedachte Mietzahlung (`withCaretakerOffsets`), höchstens das Soll des Monats. Sie zählt nie als Beginn der Erfassung (`isRecordedRent`) oder für `ledgerInUse` und wird nicht als Kosten verteilt.
- **Steuer** ergänzt fehlende Monate über `caretakerOffsetsForTax`, das Mietkonto bewusst nicht. Mit `asOf` späte Verrechnungen weglassen, Anfangs- und Endsaldo behalten sie.

## Kleinreparatur
- **`smallRepairYear`**: über der Grenze je Reparatur trägt der Mieter nichts, auch keinen Teil; ohne Jahresgrenze bei Wohnraum nichts (Klausel unwirksam). Gewerbe rechnet nach dem Vertrag.
- **Nie in der Betriebskostenabrechnung**, nur „Nicht umlagefähig“, ohne geteilte Rechnung. Mit Zahlungen darauf bleiben Kostenart, Zuordnung und Position gesperrt (`SmallRepairPaidError`).
- **Steuer**: Einnahme ist die Zahlung im Jahr ihres Datums, nie der gerechnete Anteil.
