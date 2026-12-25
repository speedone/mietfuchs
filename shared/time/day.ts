// Der Kalendertag der gemeinsamen Zeitlogik (#1342, Umbau des Rechenkerns Schritt 5). Ein Tag ist der Text
// 'JJJJ-MM-TT', gerechnet wird mit seiner Nummer: den Tagen seit dem 01.01.1970. Alles in shared/time hängt nur am
// Text, an keiner Uhr, keiner Zeitzone und keiner Locale.
//
// **Was mit einem Text geschieht, der kein Tag ist: zwei Regeln, in jeder Funktion von shared/time dieselben.**
//
// 1. **Kein Text der Form 'JJJJ-MM-TT'** ('unbekannt', '2025-1-5', ein Zeitstempel, `null` aus einem alten Bestand):
//    **Jede Funktion wirft** (`RangeError`, der Text steht in der Meldung). Nie 0, nie der volle Zeitraum, auch kein
//    `NaN`. Begründet an dem, was in einer Abrechnung auffällt: Der Kern prüft Mengen fast überall mit `> 0`, und
//    `NaN > 0` ist falsch; ein Mietverhältnis mit unlesbarem Einzug fiele so still aus der Verteilung, und seine
//    Kosten trüge der Leerstand. Ein Fehler mit dem Text fällt auf, ein falscher Betrag nicht. Die bisherigen
//    Fassungen ergaben `NaN` (`toUTC`, `overlapDays`) oder warfen (jeder „Tag davor“). Wer unsichere Texte hat
//    (Formular, Backup, Tabelle), fragt vorher `isDay`.
// 2. **Die Form stimmt, Tag (01 bis 31) und Monat (01 bis 12) sind für sich möglich, den Tag gibt es nicht**
//    ('2025-02-30', '2025-04-31'): **Er zählt als der Tag, auf den er überläuft** (der 30. Februar ist der 2. März), wie
//    bisher in `toUTC` von calc.ts und monthRate.ts. Ein Monat 13 oder ein Tag 0 fällt dagegen unter Regel 1, wie beim
//    Lesen an der Grenze (#1374, readableDays.ts). Altbestände
//    können so einen Wert enthalten, und ihre Beträge dürfen sich nicht ändern. Verglichen und gezählt wird deshalb
//    überall über die Nummer, nie über den Text, und jedes Ergebnis nennt den Tag, wie der Kalender ihn schreibt
//    ('2025-03-02'). `isDay` lehnt ihn ab.

import { dayNumber, dayNumberOf, dayOf, isCountable, isRealDay, UnreadableDate } from './calendar.ts'

export type Day = string

// Die Nummer eines Tages und der Tag zu einer Nummer. `dayOf` wirft bei allem außerhalb der Jahre 0000 bis 9999.
export { dayNumber, dayOf }

export const addDays = (d: Day, n: number): Day => dayOf(dayNumber(d) + n)
export const dayBefore = (d: Day): Day => dayOf(dayNumber(d) - 1)
export const dayAfter = (d: Day): Day => dayOf(dayNumber(d) + 1)
// Der Wochentag: 0 Sonntag bis 6 Samstag (der 01.01.1970, die Nummer 0, war ein Donnerstag). Für Werktage und Feiertage.
export const weekday = (d: Day): number => (((dayNumber(d) + 4) % 7) + 7) % 7
// Der Tag aus Jahr, Monat (1 bis 12) und Tag als Zahlen. Der Tag darf überlaufen, auch ins Negative („Ostersonntag
// plus 39“, „der 0. März“ als letzter Februartag); ein Monat außerhalb von 1 bis 12 wirft.
export function dayAt(year: number, month: number, day: number): Day {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12) throw new UnreadableDate(`Kein Tag: Jahr ${year}, Monat ${month}, Tag ${day}.`)
  return dayOf(dayNumberOf(year, month, day))
}
// Derselbe Tag im Jahr darauf, für „die zwölf Monate ab einem Beginn“ (Heizperiode, Jahresanteil). Den 29. Februar gibt
// es dann nicht: Er läuft auf den 1. März über. Das unterscheidet ihn von `shiftMonths(d, 12)` (Fristen), das auf den
// 28. Februar abschneidet; beide Regeln gibt es im Kern, und sie bleiben verschieden.
export const yearAfter = (d: Day): Day => {
  const real = dayOf(dayNumber(d))
  return dayOf(dayNumber(`${String(Number(real.slice(0, 4)) + 1).padStart(4, '0')}${real.slice(4)}`))
}

// **Für Eingabefelder und Listen der Oberfläche.** Dort stehen Tage, die noch niemand geprüft hat: Beim Tippen meldet der
// Browser „0002-01-01“, ein alter Bestand trägt „2020-1-5“ oder den Monat 13, und das Formular, in dem man es
// berichtigt, muss dabei stehen bleiben. Was die Oberfläche mit solchen Tagen rechnet (ein Satz unter dem Feld, eine
// Vorschau, ob ein Haken erscheint), läuft deshalb hier durch: Wirft die Zeitlogik, weil ein Text kein Tag ist, gilt
// `otherwise` („nichts“). Jeder andere Fehler geht weiter. **Nie im Rechenkern**: Dort käme aus einem unlesbaren Tag
// still eine Zahl.
export { UnreadableDate }
export function readableOr<T>(compute: () => T, otherwise: T): T {
  try {
    return compute()
  } catch (e) {
    if (e instanceof UnreadableDate) return otherwise
    throw e
  }
}

// Ein Text 'JJJJ-MM-TT', den es im Kalender gibt. **Die Prüfung an der Grenze**; wirft nie.
export const isDay: (value: unknown) => value is Day = isRealDay
// Die Nummer eines Tages oder `NaN`, wenn sich mit dem Text nicht zählen lässt. Für die wenigen Stellen außerhalb des
// Kerns, die mit dem gespeicherten Bestand fragen und bei einem unlesbaren Tag „keine Tage“ ergeben sollen (Vergleiche
// mit `NaN` sind falsch): Art einer Einheit über die Zeit, Anteil einer geteilten Rechnung. Im Kern `dayNumber`.
export const looseDayNumber = (value: unknown): number => (isCountable(value) ? dayNumber(value) : NaN)
// Ein Text, mit dem die Zeitlogik rechnet, ohne zu werfen (Regel 2): ein Tag des Kalenders oder einer, der auf einen
// überläuft ('2025-02-30'). Für Stellen, die mit dem gespeicherten Bestand fragen, bevor er gelesen ist; wirft nie.
export const rollsToDay: (value: unknown) => value is string = isCountable
