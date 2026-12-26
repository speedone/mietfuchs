// Ab wann ein offener Betrag aus einer Abrechnung oder Forderung fällig ist: eine Regel für den Bericht „Offene Posten“
// (client/src/openItemsView.ts) und die Schnittstelle (server/src/api/ledger.ts, #1244).
import { payDateOf } from './letterDates.ts'
import { rateOpenCents } from './installments.ts'
import { readDay } from './readDay.ts'
import { lastPaymentDay } from './rentDue.ts'
import type { InstallmentPlanView, RentStatementOpenMonth } from './types.ts'

export type ClaimDue = { dueOn: string | null; due: boolean }
// Ohne Versand ist noch nichts verlangt. Danach läuft die Zahlungsfrist; am letzten Tag gezahlt ist pünktlich (§ 193 BGB).
export function settlementDue(sentAt: string | null, deadlineDays: number | null, today: string): ClaimDue {
  if (sentAt === null) return { dueOn: null, due: false }
  const dueOn = payDateOf(sentAt, deadlineDays)
  return { dueOn, due: today > lastPaymentDay(dueOn) }
}
// Jede andere Forderung ab dem Tag, an dem sie entstand. Steht dort kein Tag des Kalenders (#1395), ist sie geschuldet, seit
// wann, ist nicht bekannt.
export const tenantClaimDue = (date: string, today: string): ClaimDue => (readDay(date) === null ? { dueOn: null, due: true } : { dueOn: date, due: date <= today })
// Der fällige Teil. In Raten vereinbart zählt nur, was der Server davon als überfällig nennt (`overdueInRates`, sonst `null`).
export const claimDueCents = (openCents: number, due: boolean, overdueInRates: number | null): number =>
  (openCents <= 0 ? 0 : overdueInRates !== null ? Math.min(openCents, overdueInRates) : due ? openCents : 0)

// Die offenen Monate ohne den Teil, den überfällige Raten verlangen: der steht mit dem Tag der Rate da. `planned`: dieser Teil je
// Vereinbarung. Fehlen die Monate, gilt der überfällige Betrag der Vereinbarung.
export function withoutRates(open: readonly RentStatementOpenMonth[], plans: readonly InstallmentPlanView[], arrears: number): { months: RentStatementOpenMonth[]; planned: Map<string, number> } {
  const planned = new Map<string, number>()
  if (open.length === 0) {
    let left = arrears
    for (const p of plans) { const cents = Math.min(left, p.overdueCents); planned.set(p.id, cents); left -= cents }
    return { months: [], planned }
  }
  const months = open.flatMap((o) => {
    const plan = plans.find((p) => p.months?.some((m) => m.month === o.month))
    if (!plan) return [o]
    const taken = planned.get(plan.id) ?? 0
    const inPlan = plan.openMonths?.find((m) => m.month === o.month)?.cents ?? o.openCents
    const cents = Math.max(0, Math.min(o.openCents, inPlan, plan.overdueCents - taken))
    planned.set(plan.id, taken + cents)
    return o.openCents > cents ? [{ ...o, openCents: o.openCents - cents }] : []
  })
  return { months, planned }
}
// Der Tag des ältesten Mietrückstands: ein offener Monat oder, wo eine Vereinbarung gilt, ihre älteste überfällige Rate
export function arrearsSince(open: readonly RentStatementOpenMonth[], plans: readonly InstallmentPlanView[], arrears: number): string | null {
  const { months, planned } = withoutRates(open, plans, arrears)
  const days = [
    ...months.map((m) => m.dueOn),
    ...plans.flatMap((p) => ((planned.get(p.id) ?? 0) > 0 ? [p.rates.find((r) => r.state === 'overdue' && rateOpenCents(r) > 0)?.dueOn ?? (p.agreedOnUnreadable ? undefined : p.agreedOn)] : [])),
  ].filter((d) => d !== undefined)
  return days.sort()[0] ?? null
}
