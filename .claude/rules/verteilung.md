---
paths:
  - "server/src/calc.ts"
  - "server/src/kernel/*.ts"
  - "server/src/meterRest.ts"
  - "server/src/calibration.ts"
  - "server/src/readingEstimate.ts"
  - "server/src/db/rooms.ts"
  - "shared/unitUsage.ts"
  - "shared/rooms.ts"
  - "shared/meter*.ts"
  - "shared/monthRate.ts"
  - "shared/tenancyOverlap.ts"
  - "client/src/meter*.ts"
---
# Verteilung und Zähler

Hintergrund: `docs/entwicklung/verteilung.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

Zusätzlich lesen, wenn du in calc.ts daran arbeitest (`.claude/rules/`):
- `rentLedger`, `rentStatement`, `tenancyAccount`, Hauswart: `mietkonto.md`
- `taxReport`, `splitForTax`, `receivedIncome`: `steuer.md`
- `deferredRent`, `baseRentArrears`: `kaution-raten.md`; `combinedRows`: `kosten-belege.md`
- Heizung, CO₂, Vorrat, Betriebsstrom, `heatingSystem`: `heizung.md`

## Verteilen
- **Eine Rundung je Position**: `distributeCents` verteilt über alle Mieter und die Vermieterzeilen je Grund zugleich. Nie Teile getrennt runden, nie den Vermieter als Differenz bilden. Gleichstand: erst der Vermieter, dann `compareText` der Kennung; exakt 0 bekommt nie einen Cent, Gutschriften spiegelbildlich.
- **§ 35a-Lohn und enthaltene Umsatzsteuer** innerhalb der Kostenanteile verteilen (`distributeWithinShares`), nicht Lohn und Rest für sich: je Zeile nie über dem Kostenanteil, Summe genau.
- **Der Anteil des Vermieters fällt nie auf andere Mieter**: Nicht vereinbart (`notAgreedTenancyIds`), Pauschale, Inklusivmiete und Leerstand bleiben in der Verteilbasis, ihr Teil geht mit Grund an den Vermieter. Eigenanteil (privat) ist nur `selfUse`; alles andere ist abziehbar.
- **Neue Angaben sind ohne Eintrag wirkungslos**: Ohne Teilnehmer ist die Basis dasselbe Objekt (`fullBasis`), ohne Nutzungswechsel jeder Faktor genau 1 oder 0, ohne Zimmer ist `roomView` der Bestand selbst.
- **`external`**: Die Position trägt den eigenen Anteil laut Hausgeldabrechnung, nicht die Summe der Anlage; `externalBasis` dient nur Rechenweg und Plausibilität.
- **`amounts`**: genau der eingetragene Betrag ohne Tagesanteil, der Rest beim Vermieter; eine Summe über dem Rechnungsbetrag wird nicht verteilt.
- **`UnitUsage`**: `selfUsed` zählt in die Basis, beides `false` heißt ganz außen vor. Kein Datenschritt setzt das Kennzeichen von selbst, es änderte abgerechnete Jahre.
- **Nutzung an einem Tag** nur über `shared/unitUsage.ts`. Wechselt eine Einheit nach außerhalb, verteilen Fläche, Einheiten und Gemeinschaft je Abschnitt (`segmented`), gerundet einmal je Position. Kosten trägt ein Mietverhältnis nur im ersten vermieteten Abschnitt (`costTenancies`), Vorauszahlungen zählen am ganzen.
- **Zimmer**: Die Wohnung selbst steht in keiner Basis (Fläche 0), „Einheiten“ zählt sie einmal. Ihr Zähler verteilt auf alle Zimmer; der Teil leerer Zimmer bleibt beim Vermieter. Hat ein Zimmer einen eigenen Zähler derselben Art, wird die Position nicht verteilt.
- **Leerstand bei Personen** zählt `VACANCY_PERSONS` je Tag (Auslegung, nur an dieser Stelle); `isDwelling` nimmt die leere Garage ohne Fläche aus.
- **Überschneidende Mietverhältnisse** rechnet Mietfuchs wie erfasst und meldet `tenancy.overlap` mit Mehrbetrag. Nicht ablehnen, nicht geraderücken.

## Vorauszahlung und Mietmodell
- **Monatsanteil** nur über `monthShare`/`rateInMonth` (shared/monthRate.ts): Abrechnung und Mietkonto müssen dieselbe Zahl haben. Je Staffel gerundet.
- **`prepaymentOverrides`** (tatsächlich gezahlt) geht dem Soll vor. Die Pauschale (`flat_rates`) steht im Soll des Mietkontos, die Abrechnung rechnet sie nie an.
- **`parkingRents`** nur bei `parking: 'separate'` lesen, eine übrig gebliebene Staffel zählte sonst doppelt. Die Verteilung liest den Stellplatz nie.

## Zähler
- **Verbrauchsbasis** sind alle Wohnungszähler. Fehlt einer bewohnten Einheit der Zähler oder ein Teil der Ablesungen (#1471, #1539), wird der Hauptzähler zur Basis und der Vermieter trägt den Rest; mit Teilnehmern nur, wenn alle übrigen ganz gemessen sind. `noConnection` heißt: kein Zähler fehlt.
- **`scope: 'common'`** ist nie ein Hauptzähler. Den Rest rechnet nur `planMeterRest`; der Wert `standard` ergibt Zahl für Zahl dasselbe wie keine Angabe.
- **Ablesungen ordnet nur `orderReadings`/`latestOf`** (shared/readingOrder.ts, #1361): nie selbst nach dem Datum sortieren oder die jüngste per Vergleich suchen. Was 0.29.0 richtig rechnete, ändert sich nie: Am Tag mehrerer Zählerwechsel wird nur dieser Tag umgestellt, und nur, wenn er am Rand zu einem anderen Tag zurückspringt und genau ein Ergebnis ohne Rücksprung bleibt (zaehlerwechsel-029.test.ts). Geordnet wird der ganze Bestand des Zählers, nie ein Ausschnitt; Listen je Tarif übernehmen die Reihenfolge der Summe (`keepOrder`). Wächter: readingOrder-guard.test.ts.
- **Ohne Hauptzähler zahlt Lücken ein anderer Mieter**, weil Zähler und Nenner gemeinsam schrumpfen: Zählerwechsel ohne `oldEndValue`, zwei Ablesungen am selben Tag und negativer Verbrauch brauchen immer eine Warnung. Nach `null` fragen, 0 ist eine Angabe.
- **Negativer Verbrauch eines Empfängers im Schlüssel** (`meter.negative-in-key`): Position nicht verteilen, der Vermieter trägt sichtbar. Gefragt je Empfänger (`recipientSpans`), nicht je Segment, ungerundet gegen `NEGATIVE_NOISE`.
- **Zählerwarnungen** gehören in `consumptionOverview` (Seite Zähler, Cockpit), nie auf das Blatt des Mieters. Nur wer in den Schlüssel einer Position eingeht, bekommt eigene Codes in der Zone „Zu prüfen“ (`no-print`).
- **`periodCovered`**: Das Cockpit darf nie grün sein, wo die Abrechnung `meter.main-partial` meldet; Spielraum am Rand haben nur Wohnungszähler. Nie zum Löschen eines Zählers raten.
- **Einheiten addieren** nur über `unitScale` mit den im Zeitraum beitragenden Zählern: `relative` für Schlüssel (einheitlich heißt Faktor 1), `base` für absolute Vergleiche. Ein bisher richtiger Bestand ändert sich nicht.
- **Schätzung und Eichfrist ändern keine Zahl**: Benutzte Ablesungen bestimmt `readingsUsedFor` für beide.
