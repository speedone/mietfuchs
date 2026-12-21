// Ratenvereinbarung (#988), die eine Stelle für den Stand je Rate und die Verteilung der Raten auf die Monate eines
// Mietrückstands. Rein: `today` und das auf die Vereinbarung Gezahlte kommen von außen (Route bzw. Tilgung). Entwurf und
// Rechtsgrundlagen: docs/superpowers/specs/2026-12-18-ratenzahlung-design.md.
//
// - Gezahltes geht der Reihe nach auf die Raten, die älteste zuerst (§ 366 Abs. 2 BGB: die zuerst fällige).
// - Überfällig ist eine Rate ab dem Tag nach ihrem Fälligkeitstag. Vereinbart ist ein Kalendertag (§ 286 Abs. 2 Nr. 1
//   BGB); anders als bei der Miete (#334) rechnet Mietfuchs hier keine Bankgeschäftstage dazu: Der Tag steht im Plan, den
//   der Mieter unterschrieben hat.
// - Verfallklausel: Mietfuchs nennt nur den Tag der ersten überfälligen Rate (`lapsedOn`); ob der Vermieter den Rest
//   verlangt, entscheidet er (Entwurf, Punkt 4).
import type { InstallmentPlan, InstallmentPlanView, InstallmentRateView, SettlementClaim } from '../../shared/types.ts'
import type { AllocationSlice, DeferredRent } from './rentAllocation.ts'
import { compareText } from './apportion.ts'

export type PlanStatus = {
  rates: InstallmentRateView[]
  paidCents: number
  openCents: number
  overdueCents: number
  lapsedOn?: string
  capped?: true
}

// `paidCents`: was auf die Vereinbarung gezahlt ist. Es ergibt sich aus dem offenen Betrag, nicht aus einzelnen Zahlungen
// (`paidOf`): vereinbart minus heute noch offen. So zählt keine Zahlung doppelt, auch nicht eine vom Tag des Anlegens, und
// Fenster, Mietkonto und Zahlungserinnerung rechnen mit derselben Zahl. Ohne offenen Betrag gibt es keinen Verfall.
// `explainedCents` (Durchsicht S1): was Zahlungen seit der Vereinbarung erklären. Ist mehr erledigt (Abrechnung wieder
// geöffnet oder kleiner neu abgeschlossen, ältere Zahlung nachgetragen), ist die Vereinbarung zu prüfen (`capped`).
export function planStatus(plan: Pick<InstallmentPlan, 'rates' | 'totalCents' | 'acceleration'>, paidTowardCents: number, today: string, explainedCents?: number): PlanStatus {
  const paidCents = Math.max(0, Math.min(plan.totalCents, paidTowardCents))
  let left = paidCents
  let overdueCents = 0
  let lapsedOn: string | undefined
  const rates = plan.rates.map((r): InstallmentRateView => {
    const paid = Math.min(r.cents, left)
    left -= paid
    const overdue = paid < r.cents && compareText(today, r.dueOn) > 0
    if (overdue) {
      overdueCents += r.cents - paid
      lapsedOn ??= r.dueOn
    }
    const state = paid >= r.cents ? 'paid' : overdue ? 'overdue' : paid > 0 ? 'partial' : 'open'
    return { dueOn: r.dueOn, cents: r.cents, paidCents: paid, state }
  })
  return {
    rates, paidCents, openCents: plan.totalCents - paidCents, overdueCents,
    ...(plan.acceleration && lapsedOn !== undefined ? { lapsedOn } : {}),
    ...(explainedCents !== undefined && paidCents > explainedCents ? { capped: true as const } : {}),
  }
}

// Gezahlt auf die Vereinbarung: vereinbart minus noch offen, nie unter 0.
export const paidOf = (plan: Pick<InstallmentPlan, 'totalCents'>, openCents: number): number => Math.max(0, plan.totalCents - Math.max(0, openCents))

// Die Raten eines Mietrückstands der Reihe nach auf seine Monate (älteste zuerst): je Teil Monat, Betrag und der
// Fälligkeitstag der Rate, mit der er fällig wird. Summe der Teile = Summe der Monate = Summe der Raten (beim Schreiben
// geprüft); stimmt es nicht, endet die Verteilung beim kürzeren.
export function deferralParts(plan: Pick<InstallmentPlan, 'rates' | 'months'>): { month: string; cents: number; dueOn: string }[] {
  const months = [...(plan.months ?? [])].sort((a, b) => compareText(a.month, b.month)).map((m) => ({ ...m }))
  const out: { month: string; cents: number; dueOn: string }[] = []
  let i = 0
  for (const r of plan.rates) {
    let need = r.cents
    while (need > 0 && i < months.length) {
      const m = months[i]
      if (m === undefined) break
      const take = Math.min(need, m.cents)
      if (take > 0) out.push({ month: m.month, cents: take, dueOn: r.dueOn })
      m.cents -= take
      need -= take
      if (m.cents === 0) i++
    }
  }
  return out
}

// Für die Tilgung (`AllocationTenancy.deferredRent`): je Vereinbarung über einen Mietrückstand der Tag des Anlegens und
// die Teile.
export function deferredRentOf(plans: readonly InstallmentPlan[], tenancyId: string): DeferredRent[] {
  return plans
    .filter((p) => p.tenancyId === tenancyId && p.subject === 'arrears' && (p.months?.length ?? 0) > 0)
    .map((p) => ({ from: p.createdOn, parts: deferralParts(p) }))
}

// Nur für `capped`: was Zahlungen seit der Vereinbarung erklären, also mit Tag ab dem gedruckten (`agreedOn`) oder nach
// dem Anlegen (`createdOn`). Eine Zahlung vom Tag des Anlegens steckt im Betrag; eine Rate, die zwischen dem gedruckten
// Tag und dem Anlegen gezahlt und erst danach eingetragen wurde, ist eine Rate und kein Anlass zur Prüfung.
const sinceAgreement = (plan: Pick<InstallmentPlan, 'agreedOn' | 'createdOn'>, date: string, today: string): boolean =>
  (compareText(date, plan.agreedOn) >= 0 || compareText(date, plan.createdOn) > 0) && compareText(date, today) <= 0

// Mietrückstand: was die Tilgung seit der Vereinbarung auf ihre Monate gebucht hat, je Monat höchstens der vereinbarte Betrag.
export function explainedArrears(plan: Pick<InstallmentPlan, 'agreedOn' | 'createdOn' | 'months'>, slices: readonly AllocationSlice[], today: string): number {
  return (plan.months ?? []).reduce((sum, m) => {
    const got = slices.filter((s) => s.month === m.month && s.component !== 'unallocated' && sinceAgreement(plan, s.paidOn, today))
      .reduce((a, s) => a + s.cents, 0)
    return sum + Math.max(0, Math.min(m.cents, got))
  }, 0)
}

// Nachzahlung: was die offenen Posten seit der Vereinbarung diesem Posten anrechnen.
export function explainedSettlement(plan: Pick<InstallmentPlan, 'agreedOn' | 'createdOn'>, claim: Pick<SettlementClaim, 'payments'> | undefined, today: string): number {
  return (claim?.payments ?? []).filter((p) => sinceAgreement(plan, p.date, today)).reduce((a, p) => a + p.cents, 0)
}

// Durchsicht S1: was vom Gegenstand tatsächlich offen ist. Nachzahlung: der offene Posten (fehlt er, etwa nach dem
// Wiederöffnen der Abrechnung, ist nichts offen). Mietrückstand: je Monat der offene und gestundete Betrag, höchstens
// der vereinbarte (`rentOpenByMonth` in calc.ts).
export function openLimitOf(plan: Pick<InstallmentPlan, 'subject' | 'months'>, claim: Pick<SettlementClaim, 'openCents'> | undefined, openOfMonth: (month: string) => number): number {
  if (plan.subject === 'settlement') return Math.max(0, claim?.openCents ?? 0)
  return (plan.months ?? []).reduce((a, m) => a + Math.max(0, Math.min(m.cents, openOfMonth(m.month))), 0)
}

const monthWord = (month: string): string => `${month.slice(5, 7)}/${month.slice(0, 4)}`
export function planLabel(plan: Pick<InstallmentPlan, 'subject' | 'months'>, claim: Pick<SettlementClaim, 'label'> | undefined): string {
  if (plan.subject === 'settlement') return claim ? `Nachzahlung aus der ${claim.label}` : 'Nachzahlung aus einer Abrechnung, die nicht mehr abgeschlossen ist'
  const months = plan.months ?? []
  const first = months[0]
  const last = months.at(-1)
  if (!first || !last) return 'Mietrückstand'
  return first.month === last.month ? `Mietrückstand ${monthWord(first.month)}` : `Mietrückstand ${monthWord(first.month)} bis ${monthWord(last.month)}`
}

// Die Vereinbarungen mit ihrem Stand heute. `slicesOf` liefert die Tilgung des Mietverhältnisses (nur für Mietrückstände
// gefragt), `claims` die offenen Posten des Objekts.
export function planViews(plans: readonly InstallmentPlan[], ctx: {
  today: string
  claims: readonly SettlementClaim[]
  slicesOf: (tenancyId: string) => readonly AllocationSlice[]
  // Offen und gestundet je Monat am Tag `today` (Durchsicht S1).
  openOf: (tenancyId: string) => ReadonlyMap<string, number>
  names: (tenancyId: string) => { tenantName: string; unitName: string }
}): InstallmentPlanView[] {
  return plans.map((plan) => {
    const claim = plan.subject === 'settlement' ? ctx.claims.find((c) => c.tenancyId === plan.tenancyId && c.designation === plan.designation) : undefined
    const openOfMonth = (m: string): number => (plan.subject === 'arrears' ? ctx.openOf(plan.tenancyId).get(m) ?? 0 : 0)
    const open = openLimitOf(plan, claim, openOfMonth)
    const explained = plan.subject === 'settlement' ? explainedSettlement(plan, claim, ctx.today) : explainedArrears(plan, ctx.slicesOf(plan.tenancyId), ctx.today)
    const status = planStatus(plan, paidOf(plan, open), ctx.today, explained)
    // #1094 (Durchsicht M1): offen je Monat, wie `openLimitOf` es summiert; ändert keine Summe.
    const openMonths = plan.subject === 'arrears'
      ? [...(plan.months ?? [])].sort((a, b) => compareText(a.month, b.month)).map((m) => ({ month: m.month, cents: Math.max(0, Math.min(m.cents, openOfMonth(m.month))) }))
      : undefined
    return { ...plan, ...ctx.names(plan.tenancyId), label: planLabel(plan, claim), ...status, ...(openMonths ? { openMonths } : {}) }
  })
}

// Was als Nächstes zu zahlen ist: alles bis heute Fällige, sonst der Rest der nächsten Rate; 0, wenn alles bezahlt ist.
export function suggestedCents(status: PlanStatus, today: string): number {
  const open = (r: InstallmentRateView): number => r.cents - r.paidCents
  const due = status.rates.filter((r) => compareText(r.dueOn, today) <= 0).reduce((a, r) => a + open(r), 0)
  if (due > 0) return due
  const next = status.rates.find((r) => open(r) > 0)
  return next ? open(next) : 0
}

// Die offenen Posten mit ihrer Vereinbarung (#988): Ist eine Nachzahlung in Raten vereinbart, ist nur die überfällige Rate
// anzumahnen (`installmentOverdueCents`); der Rest ist gestundet. Eine Zahlung setzt `installmentSuggestedCents` ein
// (`suggestedCents`). Ohne Vereinbarung unverändert.
export function withInstallments<C extends Pick<SettlementClaim, 'tenancyId' | 'designation' | 'payments' | 'openCents'>>(claims: readonly C[], plans: readonly InstallmentPlan[], today: string): (C & { installmentPlanId?: string; installmentOverdueCents?: number; installmentSuggestedCents?: number })[] {
  if (!plans.some((p) => p.subject === 'settlement')) return [...claims]
  return claims.map((c) => {
    const plan = plans.find((p) => p.subject === 'settlement' && p.tenancyId === c.tenancyId && p.designation === c.designation)
    if (!plan) return c
    const status = planStatus(plan, paidOf(plan, openLimitOf(plan, c, () => 0)), today)
    return { ...c, installmentPlanId: plan.id, installmentOverdueCents: status.overdueCents, installmentSuggestedCents: suggestedCents(status, today) }
  })
}
