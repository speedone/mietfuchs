// Was die Darlehen eines Objekts in einem Kalenderjahr kosten (#1148, Schritt 4), für den Bericht „Rendite und Geldfluss“: der
// Anteil des Objekts an Zinsen und Tilgung laut Bank (shared/loanShares.ts) und die Sondertilgungen nach dem Tag der Buchung.
//
// - **Fehlend ist nicht null**: Gab es das Darlehen in dem Jahr (`loanExistedIn`), steht es auch ohne Jahreswert da, mit `null`.
//   Außerhalb seiner Laufzeit steht es nur mit einer Zahlung da, etwa der Ablösung kurz nach dem Ende. Dann sind es 0 €: Nach einem
//   Jahreswert fragt niemand.
// - Nur eine Sondertilgung ist Geldfluss. Tilgungszuschuss und Ablösung stehen als `events` da und zählen nicht.
// - Der Rest eines geteilten Darlehens gehört zum ganzen Darlehen, nicht zum Objekt: Wer mehrere Objekte zusammenzählt, nimmt
//   ihn je Darlehen einmal (`once` in shared/cashFlow.ts).
// - **Je Darlehen und Jahr ganz Bank oder ganz Schätzung** (Schritt 5): Nur ein Jahr ohne jeden Bankwert bekommt `estimate`, die
//   Schätzung oder ihren Grund. Ob sie zählt, wählt der Bericht (`cashRows`). Sondertilgungen kommen immer aus den Vorgängen.
import { hasAmounts, type CashFlowYear, type LoanFlow, type LoanFixedEndShare } from '../../shared/cashFlow.ts'
import { estimatedYearShares, estimateLoanYears, finalPaymentShares, type LoanEstimateYear } from '../../shared/loanEstimate.ts'
import { loanExistedIn, nextFixedEnd, openPayoff } from '../../shared/loanLife.ts'
import { loanPropertiesOfYear, loanYearShares, propertyCents, sharesOnDay, splitAt, type LoanDayShares } from '../../shared/loanShares.ts'
import type { Loan } from '../../shared/types.ts'

// Die Jahre bis `until`, in denen ein Darlehen das Objekt etwas gekostet hat
export function loanYearsWithAmounts(loans: readonly Loan[], propertyId: string, until: number): number[] {
  const years = new Set(loans.flatMap((l) => [...l.years.map((y) => y.year), ...l.repayments.map((r) => Number(r.date.slice(0, 4)))]))
  return [...years].filter((y) => y <= until && loanFlowsOf(loans, propertyId, y).some(hasAmounts))
}

// Die Schätzung je Darlehen einmal für alle Jahre des Berichts
export type LoanEstimates = ReadonlyMap<string, readonly LoanEstimateYear[]>
export const loanEstimatesOf = (loans: readonly Loan[], fromYear: number, today: string): LoanEstimates => new Map(loans.map((l) => [l.id, estimateLoanYears(l, fromYear, today).years]))

function estimateOf(loan: Loan, propertyId: string, y: LoanEstimateYear | undefined, restExtraCents: number): LoanFlow['estimate'] {
  if (y === undefined || y.source === 'bank') return undefined
  if (y.source === 'none') { const { year: _year, source: _source, ...gap } = y; return gap }
  const { parts, approximate } = estimatedYearShares(loan, y)
  const of = (key: 'interestCents' | 'principalCents', id: string | null): number => parts.reduce((a, p) => a + (p.propertyId === id ? p[key] ?? 0 : 0), 0)
  return {
    until: y.until, interestCents: of('interestCents', propertyId), principalCents: of('principalCents', propertyId),
    restCents: of('interestCents', null) + of('principalCents', null) + restExtraCents,
    ...(y.finalCents > 0 ? { finalCents: propertyCents(finalPaymentShares(loan, y), propertyId) } : {}),
    ...(approximate ? { approximate: true as const } : {}), ...(y.payoffResult === 'excess' ? { payoff: y.payoffResult } : {}),
  }
}

export function loanFlowsOf(loans: readonly Loan[], propertyId: string, year: number, estimates: LoanEstimates = new Map()): LoanFlow[] {
  return loans.flatMap((loan): LoanFlow[] => {
    const values = loanYearShares(loan, year)
    const payments = loan.repayments.filter((r) => r.date.startsWith(`${year}-`)).map((r) => ({ ...r, shares: sharesOnDay(loan, r.date, r.amountCents) }))
    const hasRate = values !== null && loan.years.some((y) => y.year === year && (y.interestCents !== null || y.principalCents !== null))
    const existed = loanExistedIn(loan, year)
    if (!hasRate && payments.length === 0 && !existed) return []
    if (!loanPropertiesOfYear(loan, year).has(propertyId) && !payments.some((p) => propertyCents(p.shares, propertyId) !== 0)) return []
    const parts = values?.parts ?? []
    const known = loan.years.find((y) => y.year === year)
    const sum = (key: 'interestCents' | 'principalCents', of: string | null): number | null =>
      (known?.[key] == null ? (existed || hasRate ? null : 0) : parts.reduce((a, p) => a + (p.propertyId === of ? p[key] ?? 0 : 0), 0))
    const rest = (shares: LoanDayShares): number => shares.reduce((a, s) => a + (s.propertyId === null ? s.cents : 0), 0)
    const extra = payments.filter((p) => p.kind === 'extra')
    const restExtraCents = extra.reduce((a, p) => a + rest(p.shares), 0)
    const estimate = existed ? estimateOf(loan, propertyId, estimates.get(loan.id)?.find((y) => y.year === year), restExtraCents) : undefined
    const [restInterest, restPrincipal] = [sum('interestCents', null), sum('principalCents', null)]
    const events = payments.flatMap((p) => (p.kind === 'extra' ? [] : [{
      id: p.id, kind: p.kind, date: p.date, cents: propertyCents(p.shares, propertyId), newLabel: p.newLoanId === null ? null : loans.find((l) => l.id === p.newLoanId)?.label ?? null,
    }]))
    return [{
      loanId: loan.id, label: loan.label, source: 'bank',
      interestCents: sum('interestCents', propertyId), principalCents: sum('principalCents', propertyId),
      extraCents: extra.reduce((a, p) => a + propertyCents(p.shares, propertyId), 0),
      restCents: restInterest === null || restPrincipal === null ? null : restInterest + restPrincipal + restExtraCents,
      ...(values?.approximate ? { approximate: true as const } : {}), ...(events.length > 0 ? { events } : {}), ...(estimate ? { estimate } : {}),
    }]
  })
}

// Die Ablösungen, zu denen in diesem Jahr noch etwas offen ist (`openPayoff`)
export const openPayoffsOf = (loans: readonly Loan[], propertyId: string, year: number): NonNullable<Extract<CashFlowYear, { ok: true }>['openPayoffs']> => loans.flatMap((loan) => {
  const open = openPayoff(loan, year)
  return open !== null && loanPropertiesOfYear(loan, year).has(propertyId) ? [{ ...open, loanId: loan.id, label: loan.label }] : []
})

// Die geschätzte Restschuld am nächsten Ende der Zinsbindung je Darlehen, an dem das Objekt dann beteiligt ist
export const loanFixedEndsOf = (loans: readonly Loan[], propertyId: string, today: string): LoanFixedEndShare[] => loans.flatMap((loan) => {
  const end = nextFixedEnd(loan, today)
  if (end === null || !splitAt(loan.splits, end.date)?.parts.some((p) => p.propertyId === propertyId)) return []
  const head = { loanId: loan.id, label: loan.label }
  return ['reason' in end ? { ...head, ...end } : { ...head, ...end, ownCents: propertyCents(sharesOnDay(loan, end.date, end.balanceCents), propertyId) }]
})
