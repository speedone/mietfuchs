// Das Zeitmaß (#1342): wie viel Zeit eine Folge von Spannen ist, nach Tagen, nach Monaten oder nach Gradtagen. Wer
// einen Anteil an der Zeit bildet, nennt sein Maß und misst beide Seiten damit (`share`); welches Maß wofür gilt,
// steht in `TIME_RULES`.

import type { DegreeDayTable } from '../law/heizkostenv.ts'
import { canonical, dayNumber, monthBounds, monthIndex, monthLength } from './calendar.ts'
import type { Day } from './day.ts'
import type { Month } from './month.ts'
import { listOf, type OpenSpan, type Span, type Time } from './span.ts'

// - `days`: Kalendertage, beide Grenzen zählen.
// - `monthShares`: Monate, ein angebrochener nach seinen Kalendertagen (15 von 30 Tagen sind 0,5), ein voller genau 1.
// - `degreeDays`: Promille der Gradtage eines Jahres nach der Tabelle (zwölf Monate ergeben 1.000). Innerhalb eines
//   Monats zählt jeder Tag gleich, die Sommermonate teilen sich den Sommerwert (shared/degreeDays.ts).
export type TimeMeasure = 'days' | 'monthShares' | 'degreeDays'

// **Welches Maß wo gilt.** Jede Stelle, die Zeit misst, nennt ihren Eintrag, statt das Maß selbst zu wählen.
export const TIME_RULES = {
  // Kosten einer Position über die Zeit: Die Leistung fällt gleichmäßig an (Auslegung, Hinweis `usage.changed`).
  cost: 'days',
  // Heizkosten beim Nutzerwechsel, wenn die Anlage es vorsieht (§ 9b Abs. 2 HeizkostenV).
  heatChange: 'degreeDays',
  // Miete, Vorauszahlung, Pauschale, Stellplatzmiete: die Monatsregel (shared/monthRate.ts).
  rent: 'monthShares',
  // Entgelt und Umlagen in der Quote der verbilligten Vermietung, beide Seiten (#1330).
  cheapRentQuota: 'monthShares',
  // Leerstand in Tagen, die entgangene Miete je Monat.
  vacancyDays: 'days',
  vacancyRent: 'monthShares',
} as const satisfies Record<string, TimeMeasure>

// Tage eines gespeicherten Zeitraums in einem Kalendermonat, 0 ohne gemeinsamen Tag: der Zähler der Monatsregel
// (shared/monthRate.ts), der Nenner ist `daysInMonth`. Wie `daysIn` mit dem Monat als Rahmen, aber ohne dessen
// Grenzen als Text zu bauen: Mietkonto, Tilgung und Steuer fragen das je Mietverhältnis und Monat.
export function daysInMonthOf(o: OpenSpan, m: Month): number {
  const { first, last } = monthBounds(m)
  const oFrom = dayNumber(o.from)
  const oTo = o.to === null ? last : dayNumber(o.to)
  const n = (oTo <= last ? oTo : last) - (oFrom >= first ? oFrom : first) + 1
  return n > 0 ? n : 0
}

// Zähler und Nenner der Monatsregel in einem Zug: Tage von `start` bis `end` (`null`: offen) im Monat und Tage des Monats.
// Dieselben Zahlen wie `daysInMonthOf` und `daysInMonth`; eigens, weil Mietkonto, Tilgung und Steuer das je
// Mietverhältnis und Monat zehntausendfach fragen und der Monat so nur einmal nachgesehen wird.
export function monthPart(start: Day, end: Day | null, m: Month): { days: number; of: number } {
  const { first, last } = monthBounds(m)
  const from = dayNumber(start)
  const to = end === null ? last : dayNumber(end)
  const n = (to <= last ? to : last) - (from >= first ? from : first) + 1
  return { days: n > 0 ? n : 0, of: last - first + 1 }
}

// Die Monate, die eine Spanne berührt, der Reihe nach: je Monat Jahr, Monat, Tage des Monats und wie viele davon
// in der Spanne liegen.
function eachMonth(s: Span, visit: (year: number, month: number, length: number, inside: number) => void): void {
  const first = dayNumber(s.from)
  const last = dayNumber(s.to)
  if (last < first) return
  const text = canonical(s.from, first)
  const index = monthIndex(text.slice(0, 7))
  let year = (index / 12) | 0
  let month = index - year * 12 + 1
  // Nummer des Monatsersten
  let start = first - Number(text.slice(8, 10)) + 1
  while (start <= last) {
    const length = monthLength(year, month)
    const end = start + length - 1
    visit(year, month, length, (end < last ? end : last) - (start > first ? start : first) + 1)
    start = end + 1
    if (month === 12) { year += 1; month = 1 } else month += 1
  }
}

function degreeDays(spans: readonly Span[], table: DegreeDayTable): number {
  let sum = 0
  for (const s of spans) {
    eachMonth(s, (year, month, length, inside) => {
      const key = month < 10 ? `0${month}` : String(month)
      let perDay: number
      if (table.summerMonths.includes(key)) {
        perDay = table.summer / table.summerMonths.reduce((a, m) => a + monthLength(year, Number(m)), 0)
      } else {
        const monthly = table.months[key]
        if (monthly === undefined) throw new Error(`Die Gradtagstabelle hat keinen Wert für den Monat ${key}.`)
        perDay = monthly / length
      }
      // Tag für Tag addiert und nicht `inside * perDay`: So ist die Summe auf das letzte Bit dieselbe wie bisher.
      for (let i = 0; i < inside; i++) sum += perDay
    })
  }
  return sum
}

// Wie viel Zeit das ist, im genannten Maß: nichts (`null`), eine Spanne oder eine geordnete Liste (`Spans`, aus
// `union` und Verwandten; ein Array von Hand nimmt die Typprüfung nicht an, weil überlappende Spannen doppelt zählten).
// Über getrennte Spannen additiv. Gradtage brauchen die Tabelle (aus dem Rechtsregister, damit sie mit der Abrechnung
// einfriert).
export function measure(m: 'days' | 'monthShares', time: Time, table?: DegreeDayTable): number
export function measure(m: TimeMeasure, time: Time, table: DegreeDayTable): number
export function measure(m: TimeMeasure, time: Time, table?: DegreeDayTable): number {
  const spans = listOf(time)
  if (m === 'degreeDays') {
    if (table === undefined) throw new Error('Gradtage lassen sich nur mit der Gradtagstabelle messen.')
    return degreeDays(spans, table)
  }
  let sum = 0
  if (m === 'days') {
    for (const s of spans) sum += dayNumber(s.to) - dayNumber(s.from) + 1
  } else {
    for (const s of spans) eachMonth(s, (_year, _month, length, inside) => { sum += inside / length })
  }
  return sum
}

// Der Anteil eines Teils an einem Ganzen, **beide im selben Maß gemessen**; 0, wenn das Ganze nichts misst. Die eine
// Stelle, an der aus zwei Zeiten ein Verhältnis wird: Tage gegen Monate zu teilen (#1330), geht hier nicht.
export function share(m: 'days' | 'monthShares', part: Time, whole: Time, table?: DegreeDayTable): number
export function share(m: TimeMeasure, part: Time, whole: Time, table: DegreeDayTable): number
export function share(m: TimeMeasure, part: Time, whole: Time, table?: DegreeDayTable): number {
  const all = measure(m, whole, table as DegreeDayTable)
  return all === 0 ? 0 : measure(m, part, table as DegreeDayTable) / all
}
