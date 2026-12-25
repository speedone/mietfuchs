import type { ImpossibleDay } from './types.ts'

// Ein Kalendertag in der Form JJJJ-MM-TT, den es gibt (#1363). **Die eine Prüfung für jeden Eingang**: `Date` rollt den
// 30.02. still auf den 02.03. weiter, deshalb der Vergleich mit dem Zurückgeschriebenen; ein Monat 13 ergibt kein Datum.
export const isDayForm = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
export function isCalendarDay(v: unknown): v is string {
  if (!isDayForm(v)) return false
  const at = Date.parse(`${v}T00:00:00Z`)
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === v
}

const german = (iso: string): string => iso.split('-').reverse().join('.')
// „Mietverhältnis „Meier“, Einzug: 30.02.2025“; was kein Tag dieser Form ist, wörtlich
export const impossibleDayText = ({ subject, field, day }: ImpossibleDay): string => {
  const blank = day.trim() === ''
  return `${subject}, ${field}: ${blank ? 'leer' : isDayForm(day) ? german(day) : `„${day}“`}`
}
export const impossibleDayProblem = (day: string, field?: string): string =>
  `${field ? `${field}: ` : ''}Der ${german(day)} ist kein Datum, das es im Kalender gibt. Bitte prüfen Sie das Datum. Gespeichert wurde nichts.`
