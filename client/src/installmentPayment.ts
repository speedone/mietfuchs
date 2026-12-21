// „Zahlung erfassen“ an einer Rate der Ratenvereinbarung (#1094). Keine neue Buchungsregel: Der Knopf öffnet das
// gewohnte Formular „Zahlung anlegen“ des Mietkontos, vorbelegt so, wie die Vereinbarung eine Zahlung heute erkennt
// (server/src/installments.ts, `paidOf`: vereinbart minus noch offen):
// - Nachzahlung (`settlement`): Art „Abrechnung“ mit Bestimmung auf die Abrechnung (`designatedSettlement` gleich
//   `designation` der Vereinbarung), wie „Zahlung anlegen“ in der Zeile der Abrechnung (`claimPaymentForm`).
// - Rückstand (`arrears`): Miete mit dem Monat der Vereinbarung als Bestimmung (§ 366 Abs. 1 BGB). Eine Zahlung mit
//   Bestimmung auf einen vereinbarten Monat zählt als Rate; ohne Bestimmung tilgte sie zuerst ältere Forderungen außerhalb
//   der Vereinbarung. Der Monat ist der, auf den der offene Teil der Rate fällt: Gezahltes und Raten gehen der Reihe nach
//   auf die Monate, älteste zuerst (`deferralParts`, `planStatus`).
// Betrag ist der offene Teil der Rate (höchstens, was auf die Vereinbarung noch offen ist), Datum heute. Gebucht wird
// erst beim Speichern im Fenster.
import type { InstallmentPlanView } from './types'
import type { PaymentForm } from './paymentForm'
import { compareText } from '../../shared/apportion.ts'
import { fmtDate } from './api'

const rateOpenCents = (plan: InstallmentPlanView, k: number): number => {
  const r = plan.rates[k]
  if (!r) return 0
  return Math.max(0, Math.min(r.cents - r.paidCents, plan.openCents))
}

// Fällig (am Tag der Fälligkeit oder danach) und noch nicht gedeckt.
export function payableRate(plan: InstallmentPlanView, k: number, today: string): boolean {
  const r = plan.rates[k]
  return r !== undefined && r.state !== 'paid' && compareText(r.dueOn, today) <= 0 && rateOpenCents(plan, k) > 0
}

// Der Monat der Vereinbarung, auf den der Betrag an der Stelle `position` (in Cent, ab dem ersten Monat) fällt.
function monthAt(plan: InstallmentPlanView, position: number): string {
  const months = [...(plan.months ?? [])].sort((a, b) => compareText(a.month, b.month))
  let sum = 0
  for (const m of months) {
    sum += m.cents
    if (position < sum) return m.month
  }
  return months[months.length - 1]?.month ?? ''
}

export function ratePaymentForm(plan: InstallmentPlanView, k: number, today: string): PaymentForm | null {
  const r = plan.rates[k]
  if (!r || !payableRate(plan, k, today)) return null
  const cents = rateOpenCents(plan, k)
  const base = {
    tenancyId: plan.tenancyId,
    date: today,
    amount: (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    note: `Rate vom ${fmtDate(r.dueOn)}: ${plan.label}`,
  }
  if (plan.subject === 'settlement') return { ...base, kind: 'settlement', designatedMonth: '', designatedSettlement: plan.designation ?? '' }
  // Die Raten vor dieser und der gezahlte Teil dieser Rate liegen vor dem offenen Teil.
  const before = plan.rates.slice(0, k).reduce((a, x) => a + x.cents, 0) + r.paidCents
  return { ...base, kind: 'rent', designatedMonth: monthAt(plan, before) }
}
