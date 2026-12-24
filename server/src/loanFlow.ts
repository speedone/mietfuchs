// Was die Darlehen eines Objekts in einem Kalenderjahr kosten (#1148, Schritt 4), für den Bericht „Rendite und Geldfluss“: der
// Anteil des Objekts an Zinsen und Tilgung laut Bank (shared/loanShares.ts) und die Sondertilgungen nach dem Tag der Buchung.
//
// - **Fehlend ist nicht null**: Gab es das Darlehen in dem Jahr (`loanExistedIn`), steht es auch ohne Jahreswert da, mit `null`.
// - Nur eine Sondertilgung ist Geldfluss. Tilgungszuschuss und Ablösung stehen als `events` da und zählen nicht.
// - Der Rest eines geteilten Darlehens gehört zum ganzen Darlehen, nicht zum Objekt: Wer mehrere Objekte zusammenzählt, nimmt
//   ihn je Darlehen einmal (`once` in shared/cashFlow.ts).
import { hasAmounts, type LoanFlow } from '../../shared/cashFlow.ts'
import { loanExistedIn } from '../../shared/loans.ts'
import { loanPropertiesOfYear, loanYearShares, propertyCents, sharesOnDay, type LoanDayShares } from '../../shared/loanShares.ts'
import type { Loan } from '../../shared/types.ts'

// Die Jahre bis `until`, in denen ein Darlehen das Objekt etwas gekostet hat
export function loanYearsWithAmounts(loans: readonly Loan[], propertyId: string, until: number): number[] {
  const years = new Set(loans.flatMap((l) => [...l.years.map((y) => y.year), ...l.repayments.map((r) => Number(r.date.slice(0, 4)))]))
  return [...years].filter((y) => y <= until && loanFlowsOf(loans, propertyId, y).some(hasAmounts))
}

export function loanFlowsOf(loans: readonly Loan[], propertyId: string, year: number): LoanFlow[] {
  return loans.flatMap((loan): LoanFlow[] => {
    const values = loanYearShares(loan, year)
    const payments = loan.repayments.filter((r) => r.date.startsWith(`${year}-`)).map((r) => ({ ...r, shares: sharesOnDay(loan, r.date, r.amountCents) }))
    const hasRate = values !== null && loan.years.some((y) => y.year === year && (y.interestCents !== null || y.principalCents !== null))
    if (!hasRate && payments.length === 0 && !loanExistedIn(loan, year)) return []
    if (!loanPropertiesOfYear(loan, year).has(propertyId) && !payments.some((p) => propertyCents(p.shares, propertyId) !== 0)) return []
    const parts = values?.parts ?? []
    const known = loan.years.find((y) => y.year === year)
    const sum = (key: 'interestCents' | 'principalCents', of: string | null): number | null =>
      (known?.[key] == null ? null : parts.reduce((a, p) => a + (p.propertyId === of ? p[key] ?? 0 : 0), 0))
    const rest = (shares: LoanDayShares): number => shares.reduce((a, s) => a + (s.propertyId === null ? s.cents : 0), 0)
    const extra = payments.filter((p) => p.kind === 'extra')
    const [restInterest, restPrincipal] = [sum('interestCents', null), sum('principalCents', null)]
    const events = payments.flatMap((p) => (p.kind === 'extra' ? [] : [{
      id: p.id, kind: p.kind, date: p.date, cents: propertyCents(p.shares, propertyId), newLabel: p.newLoanId === null ? null : loans.find((l) => l.id === p.newLoanId)?.label ?? null,
    }]))
    return [{
      loanId: loan.id, label: loan.label, source: 'bank',
      interestCents: sum('interestCents', propertyId), principalCents: sum('principalCents', propertyId),
      extraCents: extra.reduce((a, p) => a + propertyCents(p.shares, propertyId), 0),
      restCents: restInterest === null || restPrincipal === null ? null : restInterest + restPrincipal + extra.reduce((a, p) => a + rest(p.shares), 0),
      ...(values?.approximate ? { approximate: true as const } : {}), ...(events.length > 0 ? { events } : {}),
    }]
  })
}
