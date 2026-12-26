// @vitest-environment jsdom
// Darlehen mit einem gespeicherten Tag, den es nicht gibt (#1398): Karte, Anteile und „Demnächst fällig“ nennen den Wert wörtlich,
// keine Ansicht macht daraus „01.13.2026“ oder „NaN €“. Der Tag zählt, als wäre er nicht angegeben.
import { afterEach, expect, test } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { loanEnd, openFixedRateEnd, unreadableFixedRateEnd } from '../../shared/loanLife.ts'
import { loanYearShares } from '../../shared/loanShares.ts'
import { LoanItem } from './components/LoansCard'
import { loanSummary, unreadableLoanText } from './loanForm'
import type { Loan } from './types'
import { upcomingRows } from './upcomingView'

afterEach(cleanup)
const BAD = '2026-13-01'
const GARBLED = /01\.13\.2026/
const TODAY = '2026-02-20'

const loan = (over: Partial<Loan> = {}): Loan => ({
  id: 'd1', label: 'Hausbank', lender: null, iban: null, amountCents: 10_000_000, paidOutOn: '2016-01-01', firstPaymentOn: null, endsOn: null, note: null,
  splits: [{ validFrom: null, parts: [{ propertyId: 'p', unitId: null, amountCents: 5_000_000 }, { propertyId: 'q', unitId: null, amountCents: 5_000_000 }] }],
  terms: [{ validFrom: null, rateMilli: 2000, paymentCents: 50_000, repaymentKind: 'annuity', fixedUntil: '2026-12-31' }],
  years: [{ year: 2025, interestCents: 200_000, principalCents: 100_000, balanceCents: 9_900_000 }], repayments: [], files: [], ...over,
})

test('Darlehen: kein erfundenes Datum, kein NaN; die Karte nennt den gespeicherten Wert und den Weg', () => {
  const [term] = loan().terms
  const fixed = loan({ terms: [{ ...term!, fixedUntil: BAD }] })
  expect(openFixedRateEnd(fixed)).toBeNull()
  expect(unreadableFixedRateEnd(fixed, TODAY)).toBe(BAD)
  expect(unreadableFixedRateEnd({ ...fixed, endsOn: '2025-12-31', years: [] }, TODAY)).toBeNull()
  expect(loanSummary(fixed, 'p', TODAY).fixedUntil).toBe('„2026-13-01“')
  expect(unreadableLoanText(fixed)).toMatch(/„Zinsbindung bis“ „2026-13-01“.*„✎ Bearbeiten“/)
  expect(unreadableLoanText(loan())).toBeNull()
  for (const over of [{ paidOutOn: '2025-10-99' }, { endsOn: '2025-12-99' }]) {
    expect(loanYearShares(loan(over), 2025)).toEqual(loanYearShares(loan({ paidOutOn: null }), 2025))
    expect(loanEnd(loan(over))).toBeNull()
    expect(loanSummary(loan(over), 'p', TODAY).ended).toBeNull()
  }
  // Eine Aufteilung ohne lesbaren Tag gilt nicht, und die Karte sagt es
  const split = loan({ splits: [...loan().splits, { validFrom: '2025-07-99', parts: [{ propertyId: 'p', unitId: null, amountCents: null }] }] })
  expect(loanYearShares(split, 2025)).toEqual(loanYearShares(loan(), 2025))
  expect(unreadableLoanText(split)).toMatch(/„2025-07-99“/)
  render(<LoanItem loan={fixed} propertyId="p" today={TODAY} onEdit={() => {}} onYears={() => {}} />)
  expect(document.body.textContent).toMatch(/Datum nicht lesbar/)
  expect(document.body.textContent).not.toMatch(GARBLED)
})

test('„Demnächst fällig“: die Zinsbindung ohne lesbaren Tag mit Sprung zum Darlehen, nie abgelaufen', () => {
  const [row] = upcomingRows({ today: TODAY, until: '2026-05-21', items: [{ kind: 'unreadableDay', about: 'loan', id: 'unreadableDay:loan:d1', date: TODAY, stored: BAD, loanId: 'd1', label: 'Hausbank', propertyIds: ['p'] }] })
  expect([row?.title, row?.when, row?.action.focus]).toEqual(['Zinsbindung, Hausbank: Datum nicht lesbar', 'gespeichert ist „2026-13-01“, diesen Tag gibt es nicht', { kind: 'loan', id: 'd1' }])
})
