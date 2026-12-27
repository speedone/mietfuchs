// „Zahlung erfassen“ an einer Rate der Ratenvereinbarung (#1094). Keine neue Buchungsregel: Der Knopf öffnet das
// gewohnte Formular „Zahlung anlegen“ des Mietkontos, vorbelegt so, wie die Vereinbarung eine Zahlung heute erkennt:
// - Nachzahlung (`settlement`): Art „Abrechnung“ mit Bestimmung auf die Abrechnung (`designatedSettlement` gleich
//   `designation` der Vereinbarung), wie „Zahlung anlegen“ in der Zeile der Abrechnung (`claimPaymentForm`).
// - Forderung (`claim`, #1036): Art „Forderung“ mit Bestimmung auf die Forderung (`designatedClaim`).
// - Rückstand (`arrears`): Was eine Mietzahlung tilgt, entscheidet die Tilgung (rentAllocation.ts), und sie kennt mehr
//   als die Monate der Vereinbarung (Vorauszahlungen im Saldo einer Abrechnung, offene Monate außerhalb). Deshalb rechnet
//   hier nichts nach: Der Server schlägt je fälliger Rate die Zahlungen vor und prüft sie mit derselben Tilgung
//   (`rateProposalOf`, server/src/installments.ts, Durchsicht M1), erst auf Klick (`fetchRatePayment`, Durchsicht
//   Leistung: jede Probe rechnet das Mietkonto neu) und mit dem Tag dieses Rechners; lehnt der Server ab, zeigt der
//   Aufrufer seinen Satz. Die erste steht im Formular, jede
//   weitere im Satz darüber; nach dem Speichern bietet das Mietkonto „Nächste Zahlung dieser Rate erfassen“ an und fragt
//   neu. Ohne sicheren Vorschlag öffnet ein leeres Formular mit dem Satz, die Rate von Hand zuzuordnen.
// Datum heute. Gebucht wird erst beim Speichern im Fenster.
import type { InstallmentPlanView, RatePaymentProposal } from './types'
import { centsText, type PaymentForm } from './paymentForm'
import { compareText } from '../../shared/apportion.ts'
import { rateOpenCents } from '../../shared/installments.ts'
import { api, fmtDate, fmtEuro } from './api'
import { withProperty } from './property'
import { monthLabel } from './monthText'

const payableCents = (plan: InstallmentPlanView, k: number): number => {
  const r = plan.rates[k]
  if (!r) return 0
  return Math.max(0, Math.min(rateOpenCents(r), plan.openCents))
}

// Fällig (am Tag der Fälligkeit oder danach) und noch nicht gedeckt.
export function payableRate(plan: InstallmentPlanView, k: number, today: string): boolean {
  const r = plan.rates[k]
  return r !== undefined && r.state !== 'paid' && r.state !== 'undetermined' && r.state !== 'superseded' && !r.dueOnUnreadable && compareText(r.dueOn, today) <= 0 && payableCents(plan, k) > 0
}

export const MANUAL_RATE_TEXT = 'Für diese Rate kann Mietfuchs keine Zahlung vorschlagen, die sicher ganz auf die Vereinbarung geht '
  + '(etwa weil eine Zahlung für den Monat zuerst eine Vorauszahlung aus einer Abrechnung tilgt). Bitte tragen Sie Betrag und Monat selbst ein.'

type Proposed = RatePaymentProposal['payments'][number]
const paymentText = (p: Proposed): string => `${fmtEuro(p.cents)} ${p.designatedMonth ? `für ${monthLabel(p.designatedMonth)}` : 'ohne Monat'}`

// Woher die Zahlung kommt, damit das Mietkonto nach dem Speichern die nächste derselben Rate anbieten kann.
export type RateOrigin = { planId: string; index: number }
export type RatePaymentStart = { form: PaymentForm; notice?: string; rate?: RateOrigin }

// `payments`: der Vorschlag des Servers für einen Mietrückstand (ohne ihn: von Hand). Bei einer Nachzahlung ungenutzt.
export function ratePayment(plan: InstallmentPlanView, k: number, today: string, payments: readonly Proposed[] = []): RatePaymentStart | null {
  const r = plan.rates[k]
  if (!r || !payableRate(plan, k, today)) return null
  const base = { tenancyId: plan.tenancyId, date: today, note: `Rate vom ${fmtDate(r.dueOn)}: ${plan.label}` }
  if (plan.subject === 'settlement') {
    return { form: { ...base, amount: centsText(payableCents(plan, k)), kind: 'settlement', designatedMonth: '', designatedSettlement: plan.designation ?? '' } }
  }
  // #1036: Forderung: Art „Forderung“ mit ihrer Bestimmung, wie „Zahlung anlegen“ an der Forderung im Mietkonto.
  if (plan.subject === 'claim') {
    return { form: { ...base, amount: centsText(payableCents(plan, k)), kind: 'tenantClaim', designatedMonth: '', designatedClaim: plan.designation ?? '' } }
  }
  const rate = { planId: plan.id, index: k }
  const [first, ...more] = payments
  if (!first) return { form: { ...base, amount: '', kind: 'rent', designatedMonth: '' }, notice: MANUAL_RATE_TEXT, rate }
  const form: PaymentForm = { ...base, amount: centsText(first.cents), kind: 'rent', designatedMonth: first.designatedMonth ?? '' }
  if (more.length === 0) return { form, rate }
  return {
    form,
    rate,
    notice: `Diese Rate geht nur mit ${payments.length} Zahlungen ganz auf die Vereinbarung. Dieses Formular ist die erste `
      + `(${paymentText(first)}); erfassen Sie danach noch: ${more.map(paymentText).join(', ')}.`,
  }
}

// Fragt beim Mietrückstand den Vorschlag des Servers. Ein Fehler (Ablehnung mit Satz, keine Verbindung) geht an den
// Aufrufer, der ihn zeigt, und öffnet kein Formular (Integrationsdurchsicht S1); von Hand nur, wenn der Server keinen
// sicheren Vorschlag kennt (leere Liste).
export async function fetchRatePayment(plan: InstallmentPlanView, k: number, today: string, propertyId: string | null | undefined): Promise<RatePaymentStart | null> {
  if (plan.subject !== 'arrears') return ratePayment(plan, k, today)
  if (!payableRate(plan, k, today)) return null
  const proposal = await api<RatePaymentProposal>(withProperty(`/api/installment-plans/${encodeURIComponent(plan.id)}/rates/${k}/proposal?today=${today}`, propertyId))
  return ratePayment(plan, k, today, proposal.payments)
}
