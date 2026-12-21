// „Zahlung erfassen“ an einer Rate der Ratenvereinbarung (#1094). Keine neue Buchungsregel: Der Knopf öffnet das
// gewohnte Formular „Zahlung anlegen“ des Mietkontos, vorbelegt so, wie die Vereinbarung eine Zahlung heute erkennt:
// - Nachzahlung (`settlement`): Art „Abrechnung“ mit Bestimmung auf die Abrechnung (`designatedSettlement` gleich
//   `designation` der Vereinbarung), wie „Zahlung anlegen“ in der Zeile der Abrechnung (`claimPaymentForm`).
// - Rückstand (`arrears`): Was eine Mietzahlung tilgt, entscheidet die Tilgung (rentAllocation.ts), und sie kennt mehr
//   als die Monate der Vereinbarung (Vorauszahlungen im Saldo einer Abrechnung, offene Monate außerhalb). Deshalb rechnet
//   hier nichts nach: Der Server schlägt je fälliger Rate die Zahlungen vor und prüft sie mit derselben Tilgung
//   (`rateProposals`, server/src/installments.ts, Durchsicht M1). Die erste steht im Formular, jede weitere im Satz
//   darüber. Ohne sicheren Vorschlag öffnet ein leeres Formular mit dem Satz, die Rate von Hand zuzuordnen.
// Datum heute. Gebucht wird erst beim Speichern im Fenster.
import type { InstallmentPlanView, RatePaymentProposal } from './types'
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

export const MANUAL_RATE_TEXT = 'Für diese Rate kann Mietfuchs keine Zahlung vorschlagen, die sicher ganz auf die Vereinbarung geht '
  + '(etwa weil eine Zahlung für den Monat zuerst eine Vorauszahlung aus einer Abrechnung tilgt). Bitte tragen Sie Betrag und Monat selbst ein.'

type Proposed = RatePaymentProposal['payments'][number]
const paymentText = (p: Proposed): string => `${fmtEuro(p.cents)} ${p.designatedMonth ? `für ${monthLabel(p.designatedMonth)}` : 'ohne Monat'}`

export function ratePayment(plan: InstallmentPlanView, k: number, today: string): { form: PaymentForm; notice?: string } | null {
  const r = plan.rates[k]
  if (!r || !payableRate(plan, k, today)) return null
  const base = { tenancyId: plan.tenancyId, date: today, note: `Rate vom ${fmtDate(r.dueOn)}: ${plan.label}` }
  if (plan.subject === 'settlement') {
    return { form: { ...base, amount: centsText(rateOpenCents(plan, k)), kind: 'settlement', designatedMonth: '', designatedSettlement: plan.designation ?? '' } }
  }
  const payments = plan.rateProposals?.find((p) => p.rate === k)?.payments ?? []
  const [first, ...more] = payments
  if (!first) return { form: { ...base, amount: '', kind: 'rent', designatedMonth: '' }, notice: MANUAL_RATE_TEXT }
  const form: PaymentForm = { ...base, amount: centsText(first.cents), kind: 'rent', designatedMonth: first.designatedMonth ?? '' }
  if (more.length === 0) return { form }
  return {
    form,
    notice: `Diese Rate geht nur mit ${payments.length} Zahlungen ganz auf die Vereinbarung. Dieses Formular ist die erste `
      + `(${paymentText(first)}); erfassen Sie danach noch: ${more.map(paymentText).join(', ')}.`,
  }
}
