// Ab wann ein offener Betrag aus einer Abrechnung oder Forderung fällig ist: eine Regel für den Bericht „Offene Posten“
// (client/src/openItemsView.ts) und die Schnittstelle (server/src/api/ledger.ts, #1244).
import { payDateOf } from './letterDates.ts'
import { lastPaymentDay } from './rentDue.ts'

export type ClaimDue = { dueOn: string | null; due: boolean }
// Ohne Versand ist noch nichts verlangt. Danach läuft die Zahlungsfrist; am letzten Tag gezahlt ist pünktlich (§ 193 BGB).
export function settlementDue(sentAt: string | null, deadlineDays: number | null, today: string): ClaimDue {
  if (sentAt === null) return { dueOn: null, due: false }
  const dueOn = payDateOf(sentAt, deadlineDays)
  return { dueOn, due: today > lastPaymentDay(dueOn) }
}
// Jede andere Forderung ab dem Tag, an dem sie entstand
export const tenantClaimDue = (date: string, today: string): ClaimDue => ({ dueOn: date, due: date <= today })
// Der fällige Teil. In Raten vereinbart zählt nur, was der Server davon als überfällig nennt (`overdueInRates`, sonst `null`).
export const claimDueCents = (openCents: number, due: boolean, overdueInRates: number | null): number =>
  (openCents <= 0 ? 0 : overdueInRates !== null ? Math.min(openCents, overdueInRates) : due ? openCents : 0)
