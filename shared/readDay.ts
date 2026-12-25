// Einen gespeicherten Tag oder Monat lesen, in jeder Schreibweise nach derselben Regel (#1363, #1374). Der Server liest
// damit den Bestand, bevor er rechnet (server/src/readableDays.ts); die Oberfläche liest damit, wo sie wie der Server
// rechnen will, bevor der krumme Wert berichtigt ist (Vorschau der Kleinreparatur).
import { isCalendarDay, isCalendarMonth } from './calendarDay.ts'
import { dayNumber, dayOf, readableOr } from './time/day.ts'

export function readDay(stored: unknown): string | null {
  if (typeof stored !== 'string') return null
  if (isCalendarDay(stored)) return stored
  const text: string = String(stored).trim()
  // Beide Schreibweisen nach derselben Regel (#1374): 2026-02-30 und 30.02.2026 sind derselbe Tag, der 02.03.2026, auch
  // ohne führende Null und mit Uhrzeit dahinter. Vorher lief nur die erste über, die zweite fiel als unlesbar weg, und
  // das Mietverhältnis zählte dann als laufend.
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]\d.*)?$/.exec(text)
  const german = iso ? null : /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[T ]\d.*)?$/.exec(text)
  const [year, month, date] = iso ? [iso[1], iso[2], iso[3]] : german ? [german[3], german[2], german[1]] : []
  if (year === undefined || month === undefined || date === undefined) return null
  // Überlauf nur, wo Tag und Monat für sich möglich sind (30.02., 31.04.). Ein Monat 13 oder ein Tag 99 ist kein
  // verrutschtes Datum, sondern ein unlesbares: „99.99.2025“ ergäbe sonst still den 07.06.2033. Unlesbares steht als
  // Fehler an der Abrechnung; eine geratene Zahl mit Warnung wäre schlechter. Dieselbe Regel hat `dayNumber`, das hier
  // zählt; ein Überlauf über das Jahr 9999 hinaus ist kein Tag.
  return readableOr(() => dayOf(dayNumber(`${year}-${month.padStart(2, '0')}-${date.padStart(2, '0')}`)), null)
}

// Der Monat zu einem gespeicherten Text, in jeder Schreibweise nach derselben Regel; einen Monat 13 oder 0 gibt es nicht
// (2025-13, 13.2025 und 13/2025 sind unlesbar)
export function readMonth(stored: unknown): string | null {
  if (isCalendarMonth(stored)) return stored
  if (typeof stored !== 'string') return null
  const text: string = String(stored).trim()
  const german = /^(\d{1,2})[./](\d{4})$/.exec(text)
  if (german) return readDay(`${german[2]}-${german[1]}-1`)?.slice(0, 7) ?? null
  return readDay(/^\d{4}-\d{1,2}$/.test(text) ? `${text}-1` : text)?.slice(0, 7) ?? null
}
