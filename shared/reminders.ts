// Eigene Termine (#801, PR 4, Entwurf 2026-12-04-wartung-design.md, 9.2), für Server und Oberfläche: Grenzen und das
// Weiterrücken eines wiederkehrenden Termins. Rein, in UTC, ohne Uhr.
import { monthEnd } from './law/register.ts'
import { shiftMonths } from './time/month.ts'

export const REMINDER_TITLE_MAX = 120
export const REMINDER_NOTE_MAX = 2000
export const REMINDER_REPEAT_MAX = 120

// Der nächste Termin nach „Erledigt“: `repeatMonths` Monate weiter, am Tag `anchorDay` (dem Tag des ersten Termins);
// hat der Zielmonat den Tag nicht, sein Letzter (wie § 188 Abs. 3 BGB). Weil vom Tag des Ankers und nicht vom gekürzten
// Termin aus gerechnet wird, kehrt ein Termin am 31. nach dem Februar zum 31. zurück.
export function nextReminderDue(dueOn: string, anchorDay: number, repeatMonths: number): string {
  const first = shiftMonths(`${dueOn.slice(0, 7)}-01`, repeatMonths)
  const last = Number(monthEnd(first).slice(8, 10))
  return `${first.slice(0, 8)}${String(Math.min(anchorDay, last)).padStart(2, '0')}`
}

// Der Tag eines Termins als Anker (1 bis 31).
export const anchorDayOf = (dueOn: string): number => Number(dueOn.slice(8, 10))
