import type { ImpossibleDay } from './types.ts'
import { isDay } from './time/day.ts'

// Ein Kalendertag in der Form JJJJ-MM-TT, den es gibt (#1363). **Die eine Prüfung für jeden Eingang**, aus der gemeinsamen
// Zeitlogik (#1374); eine zweite im Code verhindert api-kalendertag.test.ts.
export const isDayForm = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
export const isCalendarDay: (v: unknown) => v is string = isDay
const german = (iso: string): string => iso.split('-').reverse().join('.')
// „Mietverhältnis „Meier“, Einzug: 30.02.2025“; was kein Tag dieser Form ist, wörtlich
export const impossibleDayText = ({ subject, field, day }: ImpossibleDay): string => {
  const blank = day.trim() === ''
  return `${subject}, ${field}: ${blank ? 'leer' : isDayForm(day) ? german(day) : `„${day}“`}`
}
export const impossibleDayProblem = (day: string, field?: string): string =>
  `${field ? `${field}: ` : ''}Der ${german(day)} ist kein Datum, das es im Kalender gibt. Bitte prüfen Sie das Datum. Gespeichert wurde nichts.`
