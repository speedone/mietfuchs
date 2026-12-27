// Ratenvereinbarung (#988), die eine Stelle für den Stand je Rate und die Verteilung der Raten auf die Monate eines
// Mietrückstands. Rein: `today` und das auf die Vereinbarung Gezahlte kommen von außen (Route bzw. Tilgung). Entwurf und
// Rechtsgrundlagen: docs/superpowers/specs/2026-12-18-ratenzahlung-design.md.
//
// - Gezahltes geht der Reihe nach auf die Raten, die älteste zuerst (§ 366 Abs. 2 BGB: die zuerst fällige).
// - Überfällig ist eine Rate ab dem Tag nach ihrem Fälligkeitstag; fällt der auf Samstag, Sonntag oder Feiertag, nach dem
//   nächsten Werktag (§ 193 BGB, `lastPaymentDay`, dieselbe Stelle wie der Rückstand im Mietkonto). Vereinbart ist ein Kalendertag (§ 286 Abs. 2 Nr. 1
//   BGB); anders als bei der Miete (#334) rechnet Mietfuchs hier keine Bankgeschäftstage dazu: Der Tag steht im Plan, den
//   der Mieter unterschrieben hat.
// - Verfallklausel: Mietfuchs nennt nur den Tag der ersten überfälligen Rate (`lapsedOn`); ob der Vermieter den Rest
//   verlangt, entscheidet er (Entwurf, Punkt 4).
import type { InstallmentPlan, InstallmentPlanView, InstallmentRateView, InstallmentUntracked, RatePaymentProposal, SettlementClaim, TenantClaimView } from '../../shared/types.ts'
import { isTrackedMonth, type AllocationSlice, type AllocationTenancy, type DeferredRent } from './rentAllocation.ts'
import { paidParts, rateOpenCents } from '../../shared/installments.ts'
import { lastPaymentDay } from '../../shared/rentDue.ts'
import { compareText } from './apportion.ts'

export type PlanStatus = {
  rates: InstallmentRateView[]
  paidCents: number
  openCents: number
  overdueCents: number
  lapsedOn?: string
  capped?: true
  undetermined?: true
  superseded?: true
  explainedCents?: number
}

// `paidCents`: was auf die Vereinbarung gezahlt ist. Es ergibt sich aus dem offenen Betrag, nicht aus einzelnen Zahlungen
// (`paidOf`): vereinbart minus heute noch offen. So zählt keine Zahlung doppelt, auch nicht eine vom Tag des Anlegens, und
// Fenster, Mietkonto und Zahlungserinnerung rechnen mit derselben Zahl. Ohne offenen Betrag gibt es keinen Verfall.
// `explainedCents` (Durchsicht S1): was Zahlungen seit der Vereinbarung erklären. Ist mehr erledigt (Abrechnung wieder
// geöffnet oder kleiner neu abgeschlossen, ältere Zahlung nachgetragen), ist die Vereinbarung zu prüfen (`capped`).
export function planStatus(plan: Pick<InstallmentPlan, 'rates' | 'totalCents' | 'acceleration'>, paidTowardCents: number, today: string, explainedCents?: number, untrackedCents = 0): PlanStatus {
  const paidCents = Math.max(0, Math.min(plan.totalCents - untrackedCents, paidTowardCents))
  let left = paidCents
  // #1185: Was das Mietkonto nicht mehr führt, liegt auf den spätesten Raten, wie seine Monate die spätesten sind.
  let gone = untrackedCents
  const goneOf = plan.rates.map(() => 0)
  for (let k = plan.rates.length - 1; k >= 0 && gone > 0; k--) {
    goneOf[k] = Math.min(gone, plan.rates[k]?.cents ?? 0)
    gone -= goneOf[k] ?? 0
  }
  let overdueCents = 0
  let lapsedOn: string | undefined
  const rates = plan.rates.map((r, k): InstallmentRateView => {
    const away = goneOf[k] ?? 0
    const paid = Math.min(r.cents - away, left)
    const open = r.cents - away - paid
    left -= paid
    const overdue = open > 0 && compareText(today, lastPaymentDay(r.dueOn)) > 0
    if (overdue) {
      overdueCents += open
      lapsedOn ??= r.dueOn
    }
    const state = paid >= r.cents ? 'paid' : open <= 0 ? 'untracked' : overdue ? 'overdue' : paid > 0 ? 'partial' : 'open'
    return { dueOn: r.dueOn, cents: r.cents, paidCents: paid, ...(away > 0 ? { untrackedCents: away } : {}), state }
  })
  return {
    rates, paidCents, openCents: plan.totalCents - untrackedCents - paidCents, overdueCents,
    ...(plan.acceleration && lapsedOn !== undefined ? { lapsedOn } : {}),
    ...(explainedCents !== undefined && paidCents > explainedCents ? { capped: true as const, explainedCents } : {}),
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
    .map((p) => ({ from: p.createdOn, agreedOn: p.agreedOn, parts: deferralParts(p) }))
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

// #1185: Monate der Vereinbarung, die das Konto (`tracked` aus `ledgerTenancy`) nicht mehr führt, weil die Miete dem Erwerber
// gebührt (#1161), in einem anderen Programm läuft (#1119) oder vor dem Beginn der Erfassung liegt (#1188). Dort ist nie etwas offen; ohne diese Angabe gälten sie nach
// `paidOf` als gezahlt. Gezahlt ist auch von ihnen, was seit der Vereinbarung doch hier eingegangen ist. Fenster (`statusOf`)
// und Rückstand (`tenancyAccount` in calc.ts) fragen dieselbe Stelle, sonst nennen sie Verschiedenes überfällig.
export function untrackedArrears(plan: Pick<InstallmentPlan, 'agreedOn' | 'createdOn' | 'months'>, tracked: Pick<AllocationTenancy, 'start' | 'end' | 'elsewhere' | 'rentTransferFrom' | 'contractStart'>, slices: readonly AllocationSlice[], today: string): InstallmentUntracked[] {
  const { elsewhere, rentTransferFrom, contractStart } = tracked
  if (elsewhere === undefined && contractStart === undefined) return []
  const reasonOf = (month: string): InstallmentUntracked['reason'] | null => {
    if (isTrackedMonth(tracked, month)) return null
    if (compareText(month, tracked.start.slice(0, 7)) < 0) return contractStart !== undefined && compareText(month, contractStart.slice(0, 7)) >= 0 ? 'unrecorded' : null
    if (elsewhere === undefined || compareText(month, elsewhere.from) < 0 || (elsewhere.end !== null && compareText(month, elsewhere.end.slice(0, 7)) > 0)) return null
    return rentTransferFrom !== undefined && compareText(month, rentTransferFrom) >= 0 ? 'acquirer' : 'elsewhere'
  }
  const out: InstallmentUntracked[] = []
  for (const m of [...(plan.months ?? [])].sort((a, b) => compareText(a.month, b.month))) {
    // Vor dem Einzug und nach dem Auszug schuldet niemand Miete; das bleibt ein Fall für `capped`.
    const reason = reasonOf(m.month)
    if (reason === null) continue
    const cents = m.cents - explainedArrears({ ...plan, months: [m] }, slices, today)
    if (cents <= 0) continue
    const same = out.find((x) => x.reason === reason)
    if (same) same.cents += cents
    else out.push({ reason, from: m.month, cents })
  }
  return out
}
export const untrackedSum = (list: readonly InstallmentUntracked[]): number => list.reduce((a, u) => a + u.cents, 0)

// Nachzahlung: was die offenen Posten seit der Vereinbarung diesem Posten anrechnen. Forderung (#1036): ebenso die Zahlungen
// der Art „Forderung“ auf sie (`TenantClaimView.payments`, auch eine Verrechnung mit der Kaution).
type PaidPart = { payments: readonly { date: string; cents: number }[] }
export function explainedSettlement(plan: Pick<InstallmentPlan, 'agreedOn' | 'createdOn'>, claim: PaidPart | undefined, today: string): number {
  return Math.max(0, (claim?.payments ?? []).filter((p) => sinceAgreement(plan, p.date, today)).reduce((a, p) => a + p.cents, 0))
}

// Durchsicht S1: was vom Gegenstand tatsächlich offen ist. Nachzahlung: der offene Posten (fehlt er, etwa nach dem
// Wiederöffnen der Abrechnung, ist nichts offen). Forderung (#1036): ihr offener Rest aus tenantClaims.ts (gelöscht:
// nichts offen; abgelöst: `statusOf`). Mietrückstand: je Monat der offene und gestundete Betrag, höchstens der vereinbarte
// (`rentOpenByMonth` in calc.ts).
export function openLimitOf(plan: Pick<InstallmentPlan, 'subject' | 'months'>, claim: Pick<SettlementClaim, 'openCents'> | undefined, openOfMonth: (month: string) => number): number {
  if (plan.subject === 'settlement' || plan.subject === 'claim') return Math.max(0, claim?.openCents ?? 0)
  return (plan.months ?? []).reduce((a, m) => a + Math.max(0, Math.min(m.cents, openOfMonth(m.month))), 0)
}

const monthWord = (month: string): string => `${month.slice(5, 7)}/${month.slice(0, 4)}`
export function planLabel(plan: Pick<InstallmentPlan, 'subject' | 'months'>, claim: Pick<SettlementClaim, 'label'> | undefined): string {
  if (plan.subject === 'settlement') return claim ? `Nachzahlung aus der ${claim.label}` : 'Nachzahlung aus einer Abrechnung, die nicht mehr abgeschlossen ist'
  if (plan.subject === 'claim') return claim ? claim.label : 'Forderung, die es nicht mehr gibt'
  const months = plan.months ?? []
  const first = months[0]
  const last = months.at(-1)
  if (!first || !last) return 'Mietrückstand'
  return first.month === last.month ? `Mietrückstand ${monthWord(first.month)}` : `Mietrückstand ${monthWord(first.month)} bis ${monthWord(last.month)}`
}

// Die Vereinbarungen mit ihrem Stand heute. `slicesOf` liefert die Tilgung des Mietverhältnisses (nur für Mietrückstände
// gefragt), `claims` die offenen Posten des Objekts.
export type PlanViewContext = {
  today: string
  claims: readonly SettlementClaim[]
  // #1036: die sonstigen Forderungen des Objekts (tenantClaims.ts), nur für Vereinbarungen über eine Forderung.
  tenantClaims?: readonly TenantClaimView[]
  slicesOf: (tenancyId: string) => readonly AllocationSlice[]
  // Offen und gestundet je Monat am Tag `today` (Durchsicht S1).
  openOf: (tenancyId: string) => ReadonlyMap<string, number>
  // #1185: das geführte Mietverhältnis (`trackedTenancyOf` in calc.ts); ohne Angabe gilt jeder Monat als geführt.
  trackedOf?: (tenancyId: string) => AllocationTenancy | undefined
  // #1289: je Monat die Vorauszahlung, die sich nicht mehr einzeln verlangen lässt; gefragt nur für `capped`
  viaStatementOf?: (tenancyId: string) => ReadonlyMap<string, number>
  // #1289: Zahlungen des Mietverhältnisses mit ihrer Bestimmung (Abrechnung oder Forderung). Gefragt nur, wenn der Posten fehlt
  // (zurückgenommene Abrechnung, gelöschte Forderung): Gezahlt ist trotzdem, was ihm zugeordnet ist.
  assignedOf?: (tenancyId: string) => readonly { date: string; cents: number; designation: string }[]
  names: (tenancyId: string) => { tenantName: string; unitName: string }
}
type Subject = Pick<SettlementClaim, 'label' | 'openCents'> & PaidPart & { uncounted?: true; superseded?: true }
function statusOf(plan: InstallmentPlan, ctx: Omit<PlanViewContext, 'names'>): { status: PlanStatus; claim: Subject | undefined; openOfMonth: (m: string) => number; untracked: InstallmentUntracked[] } {
  const same = (c: { tenancyId: string; designation: string }): boolean => c.tenancyId === plan.tenancyId && c.designation === plan.designation
  const claim: Subject | undefined = plan.subject === 'settlement' ? ctx.claims.find(same)
    : plan.subject === 'claim' ? (ctx.tenantClaims ?? []).find(same) : undefined
  const openOfMonth = (m: string): number => (plan.subject === 'arrears' ? ctx.openOf(plan.tenancyId).get(m) ?? 0 : 0)
  const open = openLimitOf(plan, claim, openOfMonth)
  const slices = plan.subject === 'arrears' ? ctx.slicesOf(plan.tenancyId) : []
  const explained = plan.subject === 'arrears' ? explainedArrears(plan, slices, ctx.today) : explainedSettlement(plan, claim ?? { payments: (ctx.assignedOf?.(plan.tenancyId) ?? []).filter((p) => p.designation === plan.designation) }, ctx.today)
  const tracked = plan.subject === 'arrears' ? ctx.trackedOf?.(plan.tenancyId) : undefined
  // #1395: Zählt der Rückstand ohne lesbaren Tag nicht, ist er nicht erledigt, sein Stand steht nur nicht fest. #1400: Hat ihn das
  // Mietkonto abgelöst, steht er dort und nicht mehr hier. Beides ist weder bezahlt noch offen.
  const outOfUse = claim?.superseded ? 'superseded' as const : claim?.uncounted ? 'undetermined' as const : null
  if (outOfUse !== null) {
    const rates = plan.rates.map((r): InstallmentRateView => ({ dueOn: r.dueOn, cents: r.cents, paidCents: 0, state: outOfUse }))
    return { status: { rates, paidCents: Math.min(plan.totalCents, explained), openCents: 0, overdueCents: 0, [outOfUse]: true }, claim, openOfMonth, untracked: [] }
  }
  const untracked = tracked === undefined ? [] : untrackedArrears(plan, tracked, slices, ctx.today)
  const gone = untrackedSum(untracked)
  const outside = claim ? outsideCents(plan, claim, ctx.today) : 0
  return { status: planStatus(plan, paidOf(plan, Math.max(0, open - outside) + gone), ctx.today, explained, gone), claim, openOfMonth, untracked }
}
export function planViews(plans: readonly InstallmentPlan[], ctx: PlanViewContext): InstallmentPlanView[] {
  return plans.map((plan) => {
    const { status, claim, openOfMonth, untracked } = statusOf(plan, ctx)
    // #1094 (Durchsicht M1): offen je Monat, wie `openLimitOf` es summiert; ändert keine Summe.
    const openMonths = plan.subject === 'arrears'
      ? [...(plan.months ?? [])].sort((a, b) => compareText(a.month, b.month)).map((m) => ({ month: m.month, cents: Math.max(0, Math.min(m.cents, openOfMonth(m.month))) }))
      : undefined
    const { otherwise } = paidParts(status)
    const via = plan.subject === 'arrears' && otherwise > 0 ? ctx.viaStatementOf?.(plan.tenancyId) : undefined
    const viaStatementCents = Math.min(otherwise, (plan.months ?? []).reduce((a, m) => a + Math.min(m.cents, via?.get(m.month) ?? 0), 0))
    return { ...plan, ...ctx.names(plan.tenancyId), label: planLabel(plan, claim), ...status, ...(untracked.length > 0 ? { untracked } : {}), ...(openMonths ? { openMonths } : {}), ...(viaStatementCents > 0 ? { viaStatementCents } : {}) }
  })
}

// #1094 (Durchsicht Leistung): der Vorschlag für eine Rate, auf Anfrage und nicht in der Liste, denn jede Probe rechnet
// das Mietkonto neu. `null`, wenn es die Rate nicht gibt, sie bezahlt oder noch nicht fällig ist, oder die Vereinbarung
// keinen Mietrückstand betrifft.
export function rateProposalOf(plan: InstallmentPlan, ctx: Omit<PlanViewContext, 'names'>, rate: number, simulate: (extra: readonly ProposedPayment[]) => ReadonlyMap<string, number>): RatePaymentProposal | null {
  if (plan.subject !== 'arrears') return null
  return rateProposals(plan, statusOf(plan, ctx).status, ctx.today, simulate, rate)[0] ?? null
}

// #1094 (Durchsicht M1): Welche Mietzahlungen von heute eine fällige Rate ganz auf die Monate der Vereinbarung bringen.
// Nicht aus den Regeln der Tilgung nachgebaut, sondern nachgerechnet: Ein Vorschlag gilt nur, wenn mit ihm das Gezahlte
// der Vereinbarung (`paidOf` über `openLimitOf`, wie der Stand) um genau seine Summe steigt und kein Monat außerhalb der
// Vereinbarung sich ändert. Versucht wird je Monat der Vereinbarung, älteste zuerst, eine Zahlung mit diesem Monat bis
// zu seinem Offenen (eine Zahlung auf einen Monat tilgt dort auch eine Vorauszahlung im Saldo einer Abrechnung, dann geht
// die Probe nicht auf und der Monat entfällt), danach für den Rest eine Zahlung ohne Monat. Geht der Rest so nicht auf,
// bleibt der Vorschlag leer: lieber von Hand als auf eine andere Forderung.
export type ProposedPayment = { date: string; amountCents: number; designatedMonth?: string }
export function rateProposals(plan: Pick<InstallmentPlan, 'months' | 'totalCents'>, status: PlanStatus, today: string, simulate: (extra: readonly ProposedPayment[]) => ReadonlyMap<string, number>, only?: number): RatePaymentProposal[] {
  const months = [...(plan.months ?? [])].sort((a, b) => compareText(a.month, b.month))
  const inPlan = new Set(months.map((m) => m.month))
  const planPaid = (open: ReadonlyMap<string, number>): number =>
    paidOf(plan, openLimitOf({ subject: 'arrears', months }, undefined, (m) => open.get(m) ?? 0))
  const outside = (open: ReadonlyMap<string, number>): string =>
    [...open].filter(([m, c]) => !inPlan.has(m) && c !== 0).sort(([a], [b]) => compareText(a, b)).map(([m, c]) => `${m}:${c}`).join(',')
  let baseline: ReadonlyMap<string, number> | null = null
  const out: RatePaymentProposal[] = []
  status.rates.forEach((r, k) => {
    if ((only !== undefined && k !== only) || r.state === 'paid' || compareText(r.dueOn, today) > 0) return
    const due = Math.min(rateOpenCents(r), status.openCents)
    if (due <= 0) return
    baseline ??= simulate([])
    const base = baseline
    const basePaid = planPaid(base)
    const baseOutside = outside(base)
    const fits = (trial: readonly ProposedPayment[], open: ReadonlyMap<string, number>): boolean =>
      planPaid(open) - basePaid === trial.reduce((a, p) => a + p.amountCents, 0) && outside(open) === baseOutside
    let accepted: ProposedPayment[] = []
    let current = base
    let left = due
    for (const m of months) {
      if (left <= 0) break
      const open = Math.max(0, Math.min(m.cents, current.get(m.month) ?? 0))
      if (open <= 0) continue
      const trial = [...accepted, { date: today, amountCents: Math.min(left, open), designatedMonth: m.month }]
      const result = simulate(trial)
      if (!fits(trial, result)) continue
      accepted = trial
      current = result
      left -= Math.min(left, open)
    }
    if (left > 0) {
      const trial = [...accepted, { date: today, amountCents: left }]
      if (fits(trial, simulate(trial))) {
        accepted = trial
        left = 0
      }
    }
    out.push({ rate: k, payments: left > 0 ? [] : accepted.map((p) => ({ ...(p.designatedMonth ? { designatedMonth: p.designatedMonth } : {}), cents: p.amountCents })) })
  })
  return out
}

// Was als Nächstes zu zahlen ist: alles bis heute Fällige, sonst der Rest der nächsten Rate; 0, wenn alles bezahlt ist.
const dueCents = (status: PlanStatus, today: string): number =>
  status.rates.filter((r) => compareText(r.dueOn, today) <= 0).reduce((a, r) => a + rateOpenCents(r), 0)
export function suggestedCents(status: PlanStatus, today: string): number {
  const due = dueCents(status, today)
  if (due > 0) return due
  const next = status.rates.find((r) => rateOpenCents(r) > 0)
  return next ? rateOpenCents(next) : 0
}

// #1036: die sonstigen Forderungen mit ihrer Vereinbarung, wie `withInstallments` für die Nachzahlung: einzufordern ist nur
// die überfällige Rate (`installmentOverdueCents`), der Rest gestundet. Eine abgelöste Forderung trägt keine.
//
// Was über den vereinbarten Betrag hinaus offen ist (`outsideCents`: Forderung nachträglich erhöht, ältere Vereinbarung über
// einen Teil), steht in keiner Rate, ist nicht gestundet und wird mit eingefordert. Was nach dem Anlegen gezahlt ist, zählt
// dabei als Rate (Gegenprüfung #1142): Sonst machte eine erhöhte Forderung eine pünktlich gezahlte Rate wieder offen und
// löste die Verfallklausel aus. Zahlungen vom Tag des Anlegens stecken schon im Betrag.
type PlanSubject = Pick<InstallmentPlan, 'totalCents' | 'createdOn'>
function outsideCents(plan: PlanSubject, claim: { openCents: number } & PaidPart, today: string): number {
  const paidSince = claim.payments.filter((p) => compareText(p.date, plan.createdOn) > 0 && compareText(p.date, today) <= 0).reduce((a, p) => a + p.cents, 0)
  return Math.max(0, claim.openCents + paidSince - plan.totalCents)
}
const suggestedOf = (status: PlanStatus, outside: number, today: string): number => {
  return outside > 0 ? outside + dueCents(status, today) : suggestedCents(status, today)
}
export function withClaimInstallments(claims: readonly TenantClaimView[], plans: readonly InstallmentPlan[], today: string): TenantClaimView[] {
  if (!plans.some((p) => p.subject === 'claim')) return [...claims]
  return claims.map((c) => {
    const plan = c.superseded ? undefined : plans.find((p) => p.subject === 'claim' && p.tenancyId === c.tenancyId && p.designation === c.designation)
    if (!plan) return c
    const outside = outsideCents(plan, c, today)
    const status = planStatus(plan, paidOf(plan, Math.max(0, c.openCents - outside)), today)
    return { ...c, installmentPlanId: plan.id, installmentOverdueCents: Math.max(0, Math.min(status.overdueCents + outside, c.openCents)), installmentSuggestedCents: suggestedOf(status, outside, today) }
  })
}

// Die offenen Posten mit ihrer Vereinbarung (#988): Ist eine Nachzahlung in Raten vereinbart, ist nur die überfällige Rate
// anzumahnen (`installmentOverdueCents`); der Rest ist gestundet. Eine Zahlung setzt `installmentSuggestedCents` ein
// (`suggestedCents`). Ohne Vereinbarung unverändert.
export function withInstallments<C extends Pick<SettlementClaim, 'tenancyId' | 'designation' | 'payments' | 'openCents'>>(claims: readonly C[], plans: readonly InstallmentPlan[], today: string): (C & { installmentPlanId?: string; installmentOverdueCents?: number; installmentSuggestedCents?: number })[] {
  if (!plans.some((p) => p.subject === 'settlement')) return [...claims]
  return claims.map((c) => {
    const plan = plans.find((p) => p.subject === 'settlement' && p.tenancyId === c.tenancyId && p.designation === c.designation)
    if (!plan) return c
    const outside = outsideCents(plan, c, today)
    const status = planStatus(plan, paidOf(plan, Math.max(0, c.openCents - outside)), today)
    return { ...c, installmentPlanId: plan.id, installmentOverdueCents: status.overdueCents + outside, installmentSuggestedCents: suggestedOf(status, outside, today) }
  })
}
