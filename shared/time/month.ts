// Der Kalendermonat 'JJJJ-MM' (#1342). Jede Funktion wirft bei einem Text, der kein Monat von 01 bis 12 ist, wie
// die Tage (Regel 1 in day.ts): Aus '2025-13' oder '2025-01-31' wird nie still ein Monat.

import { canonical, dayNumber, dayText, monthBounds, monthIndex, monthLength, monthText } from './calendar.ts'
import type { Day } from './day.ts'
import type { Span } from './span.ts'

export type Month = string

// Jahr × 12 + Monat − 1 des Tages, über seine Nummer (Regel 2 in day.ts: der 30. Februar liegt im März).
const indexOfDay = (d: Day): number => monthIndex(canonical(d, dayNumber(d)).slice(0, 7))

export const monthOf = (d: Day): Month => monthText(indexOfDay(d))
export const firstDay = (m: Month): Day => dayText(monthIndex(m), 1)
// Tage eines Monats: 28 bis 31, im Februar eines Schaltjahres 29.
export function daysInMonth(m: Month): number {
  const { first, last } = monthBounds(m)
  return last - first + 1
}
export const lastDay = (m: Month): Day => dayText(monthIndex(m), daysInMonth(m))
// Tage eines Kalenderjahres: 365, im Schaltjahr 366.
export const daysInYear = (year: number): number => 337 + monthLength(year, 2)

// Der Monat als fortlaufende Zahl (Jahr × 12 + Monat − 1) und zurück, für alles, was Monate zählt, vergleicht oder in
// einer Schleife durchläuft: „zwölf Monate später“ ist + 12. Beide werfen wie `monthOf`.
export const monthNumber = (m: Month): number => monthIndex(m)
export const monthAt = (n: number): Month => monthText(n)

// Der Monat `n` Monate danach (oder davor), auch über den Jahreswechsel.
export const addMonths = (m: Month, n: number): Month => monthText(monthIndex(m) + n)

// Derselbe Tag `n` Monate später (oder früher); fehlt er im Zielmonat, dessen letzter Tag (31.01. + 1 = 28.02.).
// Für Fristen und Jahresgrenzen, bisher `shiftMonths` im Rechtsregister.
export function shiftMonths(d: Day, n: number): Day {
  const day = Number(canonical(d, dayNumber(d)).slice(8, 10))
  const index = indexOfDay(d) + n
  const length = monthLength(Math.floor(index / 12), index - Math.floor(index / 12) * 12 + 1)
  return dayText(index, day < length ? day : length)
}

// Die Monate, die eine Spanne berührt, aufsteigend; keiner bei einer Spanne mit Ende vor dem Beginn.
export function monthsOf(s: Span): Month[] {
  const out: Month[] = []
  if (dayNumber(s.to) < dayNumber(s.from)) return out
  for (let i = indexOfDay(s.from), last = indexOfDay(s.to); i <= last; i++) out.push(monthText(i))
  return out
}
