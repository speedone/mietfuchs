---
paths:
  - "shared/period.ts"
  - "shared/holidays*.ts"
  - "shared/deadlines.ts"
  - "shared/rentDue.ts"
  - "shared/splitPart.ts"
  - "shared/paidOn.ts"
  - "shared/dutyBundle.ts"
  - "shared/calendarTexts.ts"
  - "shared/today.ts"
  - "server/src/testToday.ts"
  - "server/src/db/periodChange.ts"
  - "server/src/db/standText.ts"
  - "server/src/serviceSplit.ts"
  - "server/src/bookingPlan.ts"
  - "server/src/prepaymentSuggestion.ts"
  - "server/src/upcomingDeadlines.ts"
  - "server/src/settlementRecipients.ts"
  - "server/src/calendar.ts"
  - "client/src/period.tsx"
  - "client/src/periodForm.ts"
  - "client/src/cockpitChecklist.ts"
  - "client/src/settlementHistory.ts"
---
# Abrechnungszeitraum, Fristen, Termine

Hintergrund: `docs/entwicklung/zeitraum-fristen.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Zeitraum

- **`PeriodKey` (`JJJJ-MM`) ist kein Jahr.** Zeiträume werden in `shared/period.ts` berechnet, nie gespeichert; aus Text wird ein Schlüssel nur dort. Nie ein festes `JJJJ-01` bilden: Ein verwaister Schlüssel macht jedes spätere Backup unbrauchbar (`orphanPeriodKeys`).
- **Eine nackte Jahreszahl** gilt nur beim reinen Kalenderobjekt, sonst Ablehnung. Sonst bekäme ein alter Tab still einen Rumpf.
- **Mietkonto und Steuer bleiben Kalenderjahr**, die Abrechnung folgt dem Zeitraum.
- **Wohin eine Leistung gehört**, sagt allein `periodOfService`; in welchen Zeitraum ein Beleg bucht, `bookingPeriod`. Ein von Hand geändertes Jahr gewinnt, gebuchte Zeilen binden das Ziel.
- **Wechsel des Rhythmus** nur mit Vorschau und Marke (`token`), nie über einen abgeschlossenen Zeitraum. Vorschau, Probelauf und Schreiben müssen dasselbe Steuerjahr bestimmen und fragen deshalb alle `keptTaxYear`.

## Geteilte Rechnungen

- **Kalte Rechnungen über zwei Zeiträume** werden nach Tagen geteilt (`serviceSplit.ts`), Heizkosten nie (VIII ZR 156/11). Jeder Teil trägt den ganzen Leistungszeitraum.
- **Ob eine Position ein Teil ist**, sagt `isInvoicePart` (Quelle), nicht ihr Zeitraum. Jeder Weg, der teilt, legt eine Quelle an.
- **Formular und Belegbuchung teilen gleich**: beide über `splitByService` mit `SPLIT_TIE`, sonst weichen sie um Cent ab. Hin und zurück muss der Wechsel des Rhythmus den Ausgangsstand ergeben (`invariant-wechsel-steuerjahr.test.ts`).
- **Jahr der Zahlung**: Welches Jahr für die Steuer zählt, sagt allein `outflowShares` in `outflow.ts`.
- **Satz zum Vorschlag nach § 560 BGB** folgt `suggestionScaling` aus der Berechnung, er wird nie aus dem Zeitraum erraten.

## Fristen und Feiertage

- **„Heute“** kommt nur aus `today()` bzw. `serverDay` (Server) und `localToday` (Client), beide nach der Ortszeit (`shared/today.ts`), nie aus `toISOString()`: Das wäre nach Mitternacht der Vortag. Zeitpunkte bleiben in UTC gespeichert; ihren Tag liest nur `dayOfStamp`.
- **Feiertage und Fristregeln** stehen im Rechtsregister, gerechnet wird rein in UTC, ohne Uhr. date-holidays dürfen nur Tests importieren (Lizenz).
- **Gemeindeweise Feiertage** zählen in `holidays.ts` und `deadlines.ts` nie, ohne Land dort nur bundesweite. Für den Rückstand (`rentDue.ts`) zählen sie mit, und ohne Land gilt der späteste Tag aller Länder: Beides darf ihn nur nach hinten schieben.
- **Rückstand nie zu früh**: Ist ein Tag nicht `holidaysCheckedOn`, gilt `safeArrearsFrom`, nie früher als mit Feiertagen.
- **Abrechnungsfrist** ohne § 193 BGB (früher ist sicher). Die Einwendungsfrist heißt „bis etwa“, für die Kaution nennt Mietfuchs keine Zahl von Monaten.
- **Ob ein Mietverhältnis eine Abrechnung bekommt**, fragen Fristen und Kaution über `settlementRecipients.ts`, nie enger als die Berechnung; nach dem Abschluss zählt der eingefrorene Stand.
- **Mieterhöhung**: Ohne `rentKind` keine Erinnerung.

## Kalender

- **Cockpit und Kalenderdatei** kommen aus derselben Funktion (`horizonDays`). Die UID (`calendarUid`) trägt Art, Bezug und Tag; kein `RRULE`, sonst verdoppelt sich ein weitergerückter Termin.
- **Datensparsam**: nie ein Betrag, Mieter nur mit `names`; das Abo immer ohne Namen und nie mit dem Satz eines Fehlers.
- **Abo-Geheimnis** nur als SHA-256 in `secrets.json`, nicht in `zugang.json`. Ungültig heißt 404, nie 401; der Pfad steht in keinem Protokoll.

## Leistung

- **Wer aus eingefrorenen Ständen wenige Werte braucht**, meldet einen Auszug an (`standExtract` in `db/standText.ts`), statt jeden Stand ganz zu entpacken.
- **Gemerkte Listen** nie verändern, nur Kopien; jedes Objekt bleibt über `narrowToProperty` eingegrenzt.
