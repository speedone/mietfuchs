// Schnittstelle, Thema Mietkonto und Kautionen (#1244): die Rümpfe; beschrieben in ledgerSpecs.ts. Anleitung in actions.ts.
//
// **Gerechnet wird hier nichts Neues.** Rückstand, Posten, Forderungen und Raten kommen aus denselben Funktionen wie die Seite
// (`accounts`, gefüllt in index.ts), der Stand der Kaution aus shared/deposit.ts. Was davon heute **fällig** ist, sagt
// shared/claimDue.ts wie im Bericht „Offene Posten“; openItemsApi.server.test.ts vergleicht beide auf den Cent.
//
// **Eine Nachzahlung steht beim Objekt ihrer Abrechnung**, auch wenn das Mietverhältnis inzwischen in ein anderes umgezogen ist
// (`movedAway`), wie im Bericht. Von dort kommt dann nichts weiter: keine Wohnung, kein Ende, kein Rückstand.
import { everyClaim } from '../../../shared/claims.ts'
import { arrearsSince, claimDueCents, settlementDue, tenantClaimDue, type ClaimDue } from '../../../shared/claimDue.ts'
import { depositMissing, depositsAfterMoveOut, depositState } from '../../../shared/deposit.ts'
import { depositRates } from '../../../shared/depositRates.ts'
import { deferredCents, paidParts, rateOpenCents } from '../../../shared/installments.ts'
import { effectiveLandlord } from '../../../shared/landlord.ts'
import { periodContaining, rulesOf } from '../../../shared/period.ts'
import { ledgerArrears } from '../../../shared/rentArrears.ts'
import { keepsRentOf, rentMissingIn, rentRecorded } from '../../../shared/rentRecorded.ts'
import type { DepositEntry, InstallmentPlanView, InstallmentRateView, Property, RentLedger, RentStatementPayment, RentStatementView, SettlementClaim, SettlementClaims, Tenancy, TenantClaims, TenantClaimView } from '../../../shared/types.ts'
import { kindAt } from '../../../shared/unitKind.ts'
import { action, ApiProblem, byText, propertyFor, tenanciesOf, unitsOf, type Action, type ApiStock, type Source } from './action.ts'
import { getRentAccount, listDeposits, listInstallmentPlans, listOpenItems } from './ledgerSpecs.ts'

// Alles mit demselben Stichtag; `ledger` ist das Mietkonto des laufenden Jahres, nur es zählt jede Zahlung bis heute
export type LedgerAccounts = {
  asOf: string
  ledger: RentLedger
  statementOf: (tenancyId: string) => RentStatementView | null
  settlements: SettlementClaims
  claims: TenantClaims
  plans: InstallmentPlanView[]
}
// Was dieses Thema außer dem Bestand braucht, gefüllt in index.ts (`source.ledger`)
export type LedgerSource = {
  accounts: (propertyId: string, year: number) => Promise<LedgerAccounts>
  deposits: (propertyId: string) => Promise<DepositEntry[]>
}

const NO_TENANCY = 'Dieses Mietverhältnis gibt es in diesem Objekt nicht.'
const LATE_YEAR = 'Das Mietkonto gibt es höchstens für das nächste Kalenderjahr.'

const sum = <T>(list: readonly T[], of: (x: T) => number): number => list.reduce((a, x) => a + of(x), 0)
const earliest = (days: readonly (string | null)[]): string | null => days.reduce<string | null>((a, d) => (d !== null && (a === null || d < a) ? d : a), null)

function tenantsOf(stock: ApiStock, property: Property, claimed: readonly string[] = []) {
  const tenancies = tenanciesOf(stock, property.id)
  const away = new Set(claimed)
  for (const t of tenancies) away.delete(t.id)
  const moved = stock.tenancies.filter((t) => away.has(t.id)).sort((a, b) => byText(a.id, b.id))
  const units = unitsOf(stock, property.id)
  const unitOf = new Map(units.map((u) => [u.id, u]))
  const headOf = (t: Tenancy) => ({ tenancyId: t.id, tenantName: t.tenantName, unitId: t.unitId, unitName: unitOf.get(t.unitId)?.name ?? '' })
  return {
    tenancies, moved, unitOf, byId: new Map(tenancies.map((t) => [t.id, t])), headOf,
    claimHeadOf: (t: Tenancy) => (unitOf.has(t.unitId) ? { ...headOf(t), movedAway: false } : { tenancyId: t.id, tenantName: t.tenantName, unitId: null, unitName: null, movedAway: true }),
  }
}

// Dieselbe Regel wie Bericht und Mietkonto (shared/rentRecorded.ts); `ledger` ist das laufende Jahr, aus dem der Rückstand von heute kommt
const recordingOf = (stock: ApiStock, property: Property, own: ReadonlyMap<string, Tenancy>, ledger: RentLedger) => {
  const fromDeposit = new Set(stock.depositPaymentIds ?? [])
  const payments = stock.payments.filter((p) => own.has(p.tenancyId)).map((p) => ({ ...p, fromDeposit: fromDeposit.has(p.id) }))
  return { rentPaymentsRecorded: rentRecorded(payments), rentPaymentsMissing: rentMissingIn(ledger, payments), rentElsewhereFrom: property.rentElsewhereFrom ?? null }
}

// ---------- Forderungen ----------

const partOf = ({ paymentId, date, cents }: { paymentId: string, date: string, cents: number }) => ({ paymentId, date, receivedCents: cents })
type Frame = { today: string, deadlineDays: number, plans: readonly InstallmentPlanView[], property: Property }
function dueOf(c: Pick<SettlementClaim, 'openCents' | 'installmentPlanId' | 'installmentOverdueCents'>, { dueOn, due }: ClaimDue, plans: Frame['plans']) {
  const plan = plans.find((p) => p.id === c.installmentPlanId)
  const next = plan?.rates.find((r) => rateOpenCents(r) > 0)
  return {
    dueCents: claimDueCents(c.openCents, due, plan ? c.installmentOverdueCents ?? 0 : null),
    dueOn: c.openCents <= 0 ? null : next?.dueOnUnreadable ? null : next?.dueOn ?? dueOn,
  }
}
function settlementClaim(c: SettlementClaim, { today, deadlineDays, plans, property }: Frame) {
  const heating = c.source.kind === 'heating'
  return {
    kind: c.source.kind === 'heating' ? 'heatingSettlement' as const : c.source.supplement !== undefined ? 'supplement' as const : 'settlement' as const, periodKey: heating ? periodContaining(rulesOf(property), c.periodTo).key : c.source.period,
    heatingPeriodKey: heating ? c.source.period : null, heatingPlantId: c.source.kind === 'heating' ? c.source.plantId : null, claimId: null, costItemId: null,
    date: c.periodTo, sentOn: c.sentAt, tenantOwesCents: c.dueCents, laterPrepaymentCents: c.laterPrepaymentCents ?? 0, tenantStillOwesCents: c.openCents,
    ...dueOf(c, settlementDue(c.sentAt, deadlineDays, today), plans),
    installmentPlanId: c.installmentPlanId ?? null, arrearsOffsetCents: c.rentArrearsOffsetCents ?? 0, payments: c.payments.map(partOf), label: c.label,
  }
}
function tenantClaim(c: TenantClaimView, { today, plans }: Frame) {
  return {
    kind: c.kind, periodKey: null, heatingPeriodKey: null, heatingPlantId: null, claimId: c.claimId ?? null, costItemId: c.costItemId ?? null,
    date: c.dateUnreadable ? null : c.date, sentOn: null, tenantOwesCents: c.amountCents, laterPrepaymentCents: 0, tenantStillOwesCents: c.openCents,
    ...dueOf(c, tenantClaimDue(c.date, today), plans),
    installmentPlanId: c.installmentPlanId ?? null, arrearsOffsetCents: 0, payments: c.payments.map(partOf), label: c.label,
  }
}
// Ein Mietrückstand aus einem anderen Programm, den das eigene Mietkonto abgelöst hat, zählt nirgends mehr; ohne lesbaren Tag
// zählt er noch nicht (`uncounted`), auf ihn weisen die Fristen hin
function claimsOf(a: LedgerAccounts, tenancyId: string, frame: Frame) {
  return [
    ...a.settlements.claims.filter((c) => c.tenancyId === tenancyId).map((c) => settlementClaim(c, frame)),
    ...everyClaim(a.claims).filter((c) => c.tenancyId === tenancyId && !c.superseded && !c.uncounted).map((c) => tenantClaim(c, frame)),
  ]
}
const frameOf = (stock: ApiStock, property: Property, a: LedgerAccounts): Frame =>
  ({ today: a.asOf, deadlineDays: effectiveLandlord(property, stock.settings).paymentDeadlineDays, plans: a.plans, property })

// ---------- Mietrückstand ----------

// Ob das Mietkonto über die Mieten etwas sagen kann. Führt es keinen Monat des Jahres (nicht erfasst oder in einem anderen
// Programm), ist „kein Rückstand“ keine Auskunft; ohne Zeile ist, wer früher auszog und nichts schuldet, oder wer erst einzieht.
function rentKnown(a: LedgerAccounts, t: Tenancy, recording: ReturnType<typeof recordingOf>): boolean {
  const row = a.ledger.rows.find((r) => r.tenancyId === t.id)
  if (row) return row.arrearsCents > 0 || row.months.some((m) => m.sollCents > 0 && m.status !== 'notRecorded')
  if (a.ledger.carriedOnly.some((c) => c.tenancyId === t.id)) return true
  return recording.rentPaymentsRecorded && recording.rentElsewhereFrom === null
}
function rentArrearsOf(a: LedgerAccounts, tenancyId: string, view: RentStatementView | null, known: boolean) {
  const plans = a.plans.filter((p) => p.subject === 'arrears' && p.tenancyId === tenancyId)
  const arrearsMonths = (view?.reminder.open ?? []).map((o) => ({ month: o.month, dueOn: o.dueOn ?? null, arrearsCents: o.openCents }))
  return {
    arrearsCents: known ? view?.reminder.totalCents ?? 0 : null,
    arrearsSince: arrearsSince(view?.reminder.open ?? [], plans, view?.reminder.totalCents ?? 0),
    arrearsMonths,
    arrearsOffsetCents: view?.reminder.arrearsOffset?.cents ?? 0,
    deferredCents: sum(plans, deferredCents),
    possiblyMoreDueCents: known ? a.ledger.rentGaps?.find((g) => g.tenancyId === tenancyId)?.possiblyMoreCents ?? 0 : null,
  }
}

// Was nach dem Auszug zu viel gezahlt ist. Wer vor diesem Jahr auszog, hat im Mietkonto keine Zeile; sein Stand steht im Auszug.
// Solange der Vertrag läuft, ist vorausbezahlte Miete kein Guthaben, das jemand zurückverlangt.
function overpaidOf(a: LedgerAccounts, t: Tenancy, known: boolean, arrearsCents: number | null): number | null {
  if (t.end === null || t.end > a.asOf) return null
  if (arrearsCents !== null && arrearsCents > 0) return 0
  const stand = a.ledger.rows.find((r) => r.tenancyId === t.id) ?? a.statementOf(t.id)?.statement.account
  // Ohne durchgehend eingetragene Kaltmiete fehlt die Vereinbarung, nicht die Rückzahlung
  if (stand?.rentUnknown) return null
  const closing = stand?.closingBalanceCents
  return closing === undefined || (closing <= 0 && !known) ? null : Math.max(0, closing)
}

const openItems = action(listOpenItems, async ({ propertyId }, caller, source) => {
  const stock = await source.stock()
  const property = propertyFor(stock, caller, propertyId)
  const a = await source.ledger.accounts(property.id, Number(source.today().slice(0, 4)))
  const { tenancies, moved, byId, claimHeadOf } = tenantsOf(stock, property, a.settlements.claims.map((c) => c.tenancyId))
  const frame = frameOf(stock, property, a)
  const recording = recordingOf(stock, property, byId, a.ledger)
  const late = new Set(ledgerArrears(a.ledger).map((x) => x.tenancyId))
  const accounts = [...tenancies, ...moved].map((t) => {
    const here = byId.has(t.id)
    const known = here && rentKnown(a, t, recording)
    // Der Auszug nur, wo ein Rückstand steht: Ihn für jeden zu rechnen, dauert bei vielen Mietern
    const rent = rentArrearsOf(a, t.id, here && late.has(t.id) ? a.statementOf(t.id) : null, known)
    const claims = claimsOf(a, t.id, frame).filter((c) => c.tenantStillOwesCents !== 0)
      // Der Ausgleich käme aus dem Mietkonto des anderen Objekts
      .map((c) => (here ? c : { ...c, arrearsOffsetCents: null }))
    const overpaidCents = here ? overpaidOf(a, t, known, rent.arrearsCents) : null
    const due = (rent.arrearsCents ?? 0) + sum(claims, (c) => c.dueCents)
    // Ist sonst nichts fällig und die Miete unbekannt, wäre 0 geraten; so steht es auch im Bericht
    const dueCents = due === 0 && rent.arrearsCents === null ? null : due
    return {
      ...claimHeadOf(t), end: here ? t.end : null, dueCents,
      dueSince: earliest([rent.arrearsSince, ...claims.filter((c) => c.dueCents > 0).map((c) => c.dueOn)]),
      notDueCents: rent.deferredCents + sum(claims, (c) => Math.max(0, c.tenantStillOwesCents) - c.dueCents),
      creditCents: (overpaidCents ?? 0) + sum(claims, (c) => Math.max(0, -c.tenantStillOwesCents)),
      rent: { ...rent, overpaidCents }, claims,
    }
  }).filter((x) => (x.dueCents ?? 0) > 0 || x.notDueCents > 0 || x.creditCents > 0 || (x.rent.possiblyMoreDueCents ?? 0) > 0)
  const total = sum(accounts, (x) => x.dueCents ?? 0)
  return {
    asOf: a.asOf, ...recording, dueCents: total === 0 && (!recording.rentPaymentsRecorded || recording.rentElsewhereFrom !== null) ? null : total,
    accounts: accounts.sort((x, y) => (y.dueCents ?? 0) - (x.dueCents ?? 0) || byText(x.tenancyId, y.tenancyId)),
  }
})

// ---------- Mietkonto ----------

const monthPart = (p: RentStatementPayment) => ({
  paymentId: p.paymentId, date: p.date, coveredCents: p.cents, source: p.caretakerOffset ? 'caretaker' as const : p.fromDeposit ? 'deposit' as const : p.fromOffset !== undefined ? 'settlementCredit' as const : 'payment' as const,
})

const rentAccount = action(getRentAccount, async (input, caller, source) => {
  const stock = await source.stock()
  const property = propertyFor(stock, caller, input.propertyId)
  const { byId, headOf } = tenantsOf(stock, property)
  const t = byId.get(input.tenancyId)
  if (!t) throw new ApiProblem(404, NO_TENANCY)
  const year = Number(input.year)
  const thisYear = Number(source.today().slice(0, 4))
  if (year > thisYear + 1) throw new ApiProblem(400, LATE_YEAR)
  const a = await source.ledger.accounts(property.id, year)
  const view = a.statementOf(t.id)
  if (view === null) throw new ApiProblem(404, NO_TENANCY)
  const { row, account, recording, months } = view.statement
  const known = recordingOf(stock, property, byId, a.ledger)
  const rent = rentArrearsOf(a, t.id, view, rentKnown(a, t, known))
  const fromDeposit = new Set(stock.depositPaymentIds ?? [])
  return {
    ...headOf(t), ...known, year, running: year >= thisYear, asOf: a.asOf, recordedFrom: recording.from, ...rent,
    onlyInSettlementCents: account?.notDemandableCents ?? null,
    tenantOwesAtYearStartCents: row === null || year > thisYear || row.rentUnknown ? null : 0 - row.openingBalanceCents, tenantOwesAtYearEndCents: account === null || year >= thisYear || account.rentUnknown ? null : 0 - account.closingBalanceCents,
    rentReceivedCents: row !== null && keepsRentOf(row) ? row.paidYearCents : null,
    months: months.flatMap((mo) => {
      const parts = row?.months.find((m) => m.month === Number(mo.month.slice(5)))
      // Monate, in denen das Mietverhältnis nicht bestand, tragen weder Soll noch Zahlung
      if (parts === undefined || (mo.sollCents === 0 && mo.paidCents === 0 && mo.laterPayments.length === 0)) return []
      return [{
        month: mo.month, expectedCents: mo.sollCents, baseRentCents: parts.baseRentCents, prepaymentCents: parts.prepaymentCents, heatingPrepaymentCents: parts.heatingPrepaymentCents ?? 0,
        flatRateCents: parts.flatRateCents, parkingRentCents: parts.parkingRentCents ?? 0, expectedVatCents: parts.sollVatCents ?? 0, paidCents: mo.paidCents, paidLaterCents: sum(mo.laterPayments, (p) => p.cents), status: mo.status, dueOn: mo.dueOn ?? null,
        arrearsCents: rent.arrearsMonths.find((o) => o.month === mo.month)?.arrearsCents ?? 0, deferredCents: mo.deferredCents ?? 0,
        onlyInSettlementCents: parts.notDemandableCents ?? 0,
        payments: [...mo.payments, ...mo.laterPayments].map(monthPart),
      }]
    }),
    payments: [...stock.payments, ...stock.claimPayments].filter((p) => p.tenancyId === t.id && p.date.startsWith(`${year}-`))
      .sort((x, y) => byText(x.date, y.date) || byText(x.id, y.id))
      .map((p) => ({ id: p.id, date: p.date, receivedCents: p.amountCents, kind: p.kind, designatedMonth: p.designatedMonth ?? null, fromDeposit: fromDeposit.has(p.id) })),
    claims: claimsOf(a, t.id, frameOf(stock, property, a)),
    unassignedPayments: [...a.settlements.unassigned, ...a.claims.stale].filter((p) => p.tenancyId === t.id).map(partOf),
  }
})

// ---------- Raten und Kautionen ----------

const rateOf = (r: InstallmentRateView) => ({ dueOn: r.dueOnUnreadable ? null : r.dueOn, amountCents: r.cents, settledCents: r.paidCents, openCents: r.state === 'undetermined' || r.state === 'superseded' ? 0 : rateOpenCents(r), state: r.state })

const installmentPlans = action(listInstallmentPlans, async ({ propertyId }, caller, source) => {
  const stock = await source.stock()
  const property = propertyFor(stock, caller, propertyId)
  const a = await source.ledger.accounts(property.id, Number(source.today().slice(0, 4)))
  const { tenancies, moved, claimHeadOf } = tenantsOf(stock, property, [...a.settlements.claims, ...a.plans].map((x) => x.tenancyId))
  const byId = new Map([...tenancies, ...moved].map((t) => [t.id, t]))
  return {
    asOf: a.asOf,
    plans: a.plans.flatMap((p) => {
      const t = byId.get(p.tenancyId)
      return t === undefined ? [] : [{
        id: p.id, ...claimHeadOf(t), subject: p.subject, months: (p.months ?? []).map(({ month, cents }) => ({ month, amountCents: cents })), agreedOn: p.agreedOnUnreadable ? null : p.agreedOn,
        totalCents: p.totalCents, settledCents: p.paidCents, paidCents: paidParts(p).paid, openCents: p.openCents, dueCents: p.overdueCents, untrackedCents: sum(p.untracked ?? [], (u) => u.cents),
        accelerationSince: p.lapsedOn ?? null, needsReview: p.capped === true, rates: p.rates.map(rateOf), label: p.label,
      }]
    }),
  }
})

const deposits = action(listDeposits, async ({ propertyId }, caller, source) => {
  const stock = await source.stock()
  const property = propertyFor(stock, caller, propertyId)
  const all = await source.ledger.deposits(property.id)
  const today = source.today()
  const { tenancies, unitOf, headOf } = tenantsOf(stock, property)
  return {
    asOf: today,
    deposits: tenancies.flatMap((t) => {
      const own = all.filter((e) => e.tenancyId === t.id)
      if (t.depositCents === undefined && t.depositForm === undefined && own.length === 0) return []
      const state = depositState(t, own)
      const unit = unitOf.get(t.unitId)
      const rates = depositRates(t, own, unit ? kindAt(unit, t.start, unitOf.get(unit.parentUnitId ?? '')) : null, property.state ?? null, today, property.archivedOn)
      const booked = (cents: number): number | null => (state.derived ? cents : null)
      return [{
        ...headOf(t), end: t.end, agreedCents: t.depositCents ?? null, form: t.depositForm ?? null, status: state.status, fromEntries: state.derived,
        receivedCents: booked(state.receivedCents), interestCents: booked(state.interestCents), appliedCents: booked(state.appliedCents), refundedCents: booked(state.refundedCents),
        handedOverCents: booked(state.handedOverCents), heldCents: booked(state.balanceCents), missingCents: booked(depositMissing(t, state) ?? 0),
        unsettledAfterMoveOut: depositsAfterMoveOut([t], own, today).length > 0,
        rates: (rates?.rates ?? []).map(rateOf), dueCents: rates?.overdueCents ?? null,
        entries: [...own].sort((x, y) => byText(x.date, y.date)).map((e) => ({ id: e.id, date: e.date, kind: e.kind, amountCents: e.amountCents, purpose: e.purpose ?? null })),
      }]
    }),
  }
})

export const LEDGER_ACTIONS: readonly Action[] = [openItems, rentAccount, installmentPlans, deposits]
