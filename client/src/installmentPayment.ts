// „Zahlung erfassen“ an einer Rate der Ratenvereinbarung (#1094). Keine neue Buchungsregel: Der Knopf öffnet das
// gewohnte Formular „Zahlung anlegen“ des Mietkontos, vorbelegt so, wie die Vereinbarung eine Zahlung heute erkennt
// (server/src/installments.ts, `paidOf`: vereinbart minus noch offen):
// - Nachzahlung (`settlement`): Art „Abrechnung“ mit Bestimmung auf die Abrechnung (`designatedSettlement` gleich
//   `designation` der Vereinbarung), wie „Zahlung anlegen“ in der Zeile der Abrechnung (`claimPaymentForm`).
// - Rückstand (`arrears`): Miete mit einem Monat der Vereinbarung als Bestimmung (§ 366 Abs. 1 BGB). Der Server zählt als
//   gezahlt, was auf den Monaten der Vereinbarung nicht mehr offen ist (`paidOf`/`openLimitOf`), gleich auf welchem
//   Monat; eine Zahlung auf einen Monat ohne Offenes ginge in der Tilgung auf andere Forderungen (rentAllocation.ts).
//   Deshalb der älteste Monat, auf dem laut Server noch etwas offen ist (`openMonths`, Durchsicht M1), und höchstens
//   dessen offener Teil. Liegt der offene Teil der Rate auf mehreren Monaten, nennt das Formular den Rest (`rateRest`):
//   eine zweite Zahlung mit dem nächsten Monat, statt einen Monat zu überzahlen.
// Betrag ist der offene Teil der Rate (höchstens, was auf die Vereinbarung noch offen ist), Datum heute. Gebucht wird
// erst beim Speichern im Fenster.
import type { InstallmentPlanView } from './types'
import { centsText, type PaymentForm } from './paymentForm'
import { compareText } from '../../shared/apportion.ts'
import { fmtDate, fmtEuro } from './api'
import { monthLabel } from './monthText'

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

// Ältester Monat der Vereinbarung mit offenem Betrag; ohne Angabe des Servers keiner.
const firstOpenMonth = (plan: InstallmentPlanView): { month: string; cents: number } | null =>
  [...(plan.openMonths ?? [])].sort((a, b) => compareText(a.month, b.month)).find((m) => m.cents > 0) ?? null

// Was die vorbelegte Zahlung beträgt: der offene Teil der Rate, beim Rückstand höchstens der offene Teil des Monats.
function payCents(plan: InstallmentPlanView, k: number): number {
  const cents = rateOpenCents(plan, k)
  if (plan.subject === 'settlement') return cents
  return Math.min(cents, firstOpenMonth(plan)?.cents ?? 0)
}

export function ratePaymentForm(plan: InstallmentPlanView, k: number, today: string): PaymentForm | null {
  const r = plan.rates[k]
  if (!r || !payableRate(plan, k, today)) return null
  const cents = payCents(plan, k)
  if (cents <= 0) return null
  const base = { tenancyId: plan.tenancyId, date: today, amount: centsText(cents), note: `Rate vom ${fmtDate(r.dueOn)}: ${plan.label}` }
  if (plan.subject === 'settlement') return { ...base, kind: 'settlement', designatedMonth: '', designatedSettlement: plan.designation ?? '' }
  return { ...base, kind: 'rent', designatedMonth: firstOpenMonth(plan)?.month ?? '' }
}

// Der Rest der Rate nach der vorbelegten Zahlung, der Monat, den diese deckt, und der, dem der Rest gilt (der nächste
// offene); sonst null.
export type RateRest = { paidMonth: string; month: string; cents: number }
export function rateRest(plan: InstallmentPlanView, k: number, today: string): RateRest | null {
  const form = ratePaymentForm(plan, k, today)
  if (plan.subject !== 'arrears' || form === null) return null
  const rest = rateOpenCents(plan, k) - payCents(plan, k)
  const next = [...(plan.openMonths ?? [])].sort((a, b) => compareText(a.month, b.month)).find((m) => m.cents > 0 && compareText(m.month, form.designatedMonth) > 0)
  return rest > 0 && next ? { paidMonth: form.designatedMonth, month: next.month, cents: rest } : null
}

export const rateRestText = (r: RateRest): string =>
  `Diese Zahlung deckt nur den ${monthLabel(r.paidMonth)} der Vereinbarung. Der Rest der Rate, ${fmtEuro(r.cents)}, gilt dem ${monthLabel(r.month)}: Erfassen Sie ihn nach dem Anlegen als zweite Zahlung mit diesem Monat.`
