// Konditionen und Schätzung am Darlehen (#1148, Schritt 5) ohne DOM.
import { describe, expect, test } from 'vitest'
import type { Loan, LoanTerm } from '../../shared/types.ts'
import { fmtEuro } from './api'
import { fixedEnd, fixedEndText, loanTable, missingEnd, type LoanTableRow } from './loanEstimateView'
import { loanBody, loanToForm, newLoanForm, type LoanForm } from './loanForm'
import { addTerm, initialPayment, removeTerm, setTerm } from './loanTermsForm'

const TODAY = '2026-12-05'
const term = (over: Partial<LoanTerm> = {}): LoanTerm => ({ validFrom: null, rateMilli: 3800, paymentCents: 145_000, repaymentKind: 'annuity', fixedUntil: null, ...over })
const loanOf = (over: Partial<Loan> = {}): Loan => ({
  id: 'l', label: 'Kauf', lender: null, iban: null, amountCents: 30_000_000, paidOutOn: '2024-06-30', firstPaymentOn: null, endsOn: null, note: null,
  splits: [{ validFrom: null, parts: [{ propertyId: 'a', unitId: null, amountCents: null }] }], terms: [term()], years: [], repayments: [], files: [], ...over,
})
const formOf = (over: Partial<LoanForm> = {}): LoanForm => ({ ...newLoanForm('a'), label: 'Kauf', amount: '300.000', ...over })
const termsOf = (f: LoanForm) => { const r = loanBody(f, null); return 'body' in r ? r.body.terms : r.problems.map((p) => p.field) }

describe('Konditionen', () => {
  test('leer speichert nichts; die Zinsbindung allein bleibt eine Stufe ohne Art', () => {
    expect(termsOf(formOf())).toEqual([])
    expect(termsOf(formOf({ fixedUntil: '2030-06-30' }))).toEqual([term({ rateMilli: null, paymentCents: null, repaymentKind: null, fixedUntil: '2030-06-30' })])
  })
  test('Sollzins und Rate; 0 % ist eine Angabe, kein Leerwert', () => {
    expect(termsOf(setTerm(formOf(), 0, { rate: '3,125', payment: '1.450' }))).toEqual([term({ rateMilli: 3125 })])
    expect(termsOf(setTerm(formOf(), 0, { rate: '0', payment: '1.450' }))).toEqual([term({ rateMilli: 0 })])
    for (const rate of ['3,1255', '-1', '101', 'drei', '3.125']) expect(termsOf(setTerm(formOf(), 0, { rate }))).toEqual(['term-rate-0'])
    expect(termsOf(setTerm(formOf(), 0, { rate: '3', payment: '0' }))).toEqual(['term-payment-0'])
  })
  test('nur Zinsen: Eine stehen gebliebene Rate geht nicht mit', () => {
    expect(termsOf(setTerm(formOf(), 0, { rate: '3,8', payment: '1.450', kind: 'bullet' }))).toEqual([term({ paymentCents: null, repaymentKind: 'bullet' })])
  })
  test('Anfangstilgung wird zur Rate, gespeichert wird die Rate; das eine Feld leert das andere', () => {
    const f = setTerm(setTerm(formOf(), 0, { rate: '3,8', payment: '1' }), 0, { initial: '2' })
    expect(f.terms[0]?.payment).toBe('')
    expect(f.terms[0] && initialPayment(f.amount, f.terms[0])).toBe(145_000)
    expect(termsOf(f)).toEqual([term()])
    expect(setTerm(f, 0, { payment: '9' }).terms[0]?.initial).toBe('')
    expect(termsOf({ ...f, amount: '' })).toEqual(['term-initial-0'])
    expect(termsOf(setTerm(f, 0, { rate: '' }))).toEqual(['term-initial-0'])
    expect(termsOf(setTerm(f, 0, { rate: 'x' }))).toEqual(['term-rate-0'])
  })
  test('weitere Konditionen: vorbelegt, ab dem Tag nach der Zinsbindung, die oben zur neuen Stufe gehört', () => {
    const loan = loanOf({ terms: [term({ fixedUntil: '2026-06-30' })] })
    const f = addTerm(loanToForm(loan))
    expect([f.fixedUntil, f.terms.map((t) => [t.validFrom, t.rate, t.payment, t.fixedUntil])]).toEqual(['', [['', '3,8', '1.450,00', '2026-06-30'], ['2026-07-01', '3,8', '1.450,00', '']]])
    const g = { ...setTerm(f, 1, { rate: '4,2' }), fixedUntil: '2036-06-30' }
    const both = [term({ fixedUntil: '2026-06-30' }), term({ validFrom: '2026-07-01', rateMilli: 4200, fixedUntil: '2036-06-30' })]
    expect(termsOf(g)).toEqual(both)
    expect(loanBody(loanToForm(loanOf({ terms: both })), null)).toMatchObject({ body: { terms: both } })
    expect(termsOf(removeTerm(g, 1))).toEqual(loan.terms)
    expect(termsOf({ ...g, fixedUntil: '2026-01-31' })).toEqual(['fixedUntil'])
    expect(termsOf(addTerm(loanToForm(loanOf())))).toEqual(['term-from-1'])
  })
  test('weitere Konditionen übernehmen eine Rate aus der Anfangstilgung', () => {
    const f = addTerm(setTerm(formOf({ paidOutOn: '2024-12-31', fixedUntil: '2026-06-30' }), 0, { rate: '3,8', initial: '2' }))
    expect(f.terms.map((t) => [t.payment, t.initial])).toEqual([['', '2'], ['1.450,00', '']])
    expect(termsOf(f)).toEqual([term({ fixedUntil: '2026-06-30' }), term({ validFrom: '2026-07-01' })])
  })
  test('nur spätere Konditionen gespeichert: Der erste Abschnitt ist leer und lässt sich nachtragen', () => {
    const later = term({ validFrom: '2026-01-01', fixedUntil: '2030-06-30' })
    const f = loanToForm(loanOf({ terms: [later] }))
    expect([f.fixedUntil, f.terms.map((t) => [t.validFrom, t.rate])]).toEqual(['2030-06-30', [['', ''], ['2026-01-01', '3,8']]])
    expect(termsOf(f)).toEqual([later])
    expect(termsOf(setTerm(f, 0, { rate: '2', payment: '1.450' }))).toEqual([term({ rateMilli: 2000 }), later])
  })
  test('Wechsel zu oder von fester Tilgung leert den Betrag, die fehlende Art nachzutragen nicht', () => {
    const f = setTerm(formOf(), 0, { rate: '3,8', payment: '1.450' })
    const paymentAfter = (...kinds: LoanTerm['repaymentKind'][]) => kinds.reduce((g, kind) => setTerm(g, 0, { kind: kind ?? '' }), f).terms[0]?.payment
    expect([paymentAfter('linear'), paymentAfter('bullet', 'linear'), paymentAfter('bullet', 'annuity'), paymentAfter('annuity')]).toEqual(['', '', '1.450', '1.450'])
    expect(setTerm(loanToForm(loanOf({ terms: [term({ repaymentKind: null })] })), 0, { kind: 'linear' }).terms[0]?.payment).toBe('1.450,00')
  })
  test('eine gespeicherte Stufe ohne Art zeigt die Lücke und bleibt, wie sie ist', () => {
    const loan = loanOf({ terms: [term({ repaymentKind: null })] })
    expect(loanToForm(loan).terms[0]?.kind).toBe('')
    expect(loanBody(loanToForm(loan), loan)).toMatchObject({ body: { terms: loan.terms } })
  })
})

const line = (r: LoanTableRow) => (r.kind === 'none' ? [r.kind, r.from, r.to, r.reason] : [r.kind, r.row.year, r.row.values?.interestCents, r.row.values?.balanceCents])
describe('Jahrestabelle', () => {
  test('ohne Konditionen bleibt es bei den eingetragenen Jahren', () => {
    const years = [{ year: 2024, interestCents: 1, principalCents: 2, balanceCents: 3 }]
    const t = loanTable(loanOf({ terms: [term({ rateMilli: null, paymentCents: null, repaymentKind: null, fixedUntil: '2030-01-01' })], years }), 'a', TODAY)
    expect([t.rows.map(line), t.estimated, t.assumption]).toEqual([[['bank', 2024, 1, 3]], false, null])
  })
  test('Bankwert vor Schätzung, das laufende Jahr nur bis heute, die Annahme steht dabei', () => {
    const t = loanTable(loanOf({ years: [{ year: 2024, interestCents: 567_615, principalCents: null, balanceCents: 29_697_615 }] }), 'a', '2026-12-31')
    expect(t.rows.map(line)).toEqual([['estimate', 2026, 1_093_684, 28_429_045], ['estimate', 2025, 1_117_746, 29_075_361], ['bank', 2024, 567_615, 29_697_615]])
    expect(t.assumption).toMatch(/Monatsende/)
    const now = loanTable(loanOf(), 'a', TODAY).rows[0]
    expect(now?.kind === 'estimate' && now.until).toBe(TODAY)
    expect(loanTable(loanOf({ firstPaymentOn: '2024-07-15' }), 'a', TODAY).assumption).toBeNull()
  })
  test('ein Grund statt einer Zahl, gleiche Jahre in einer Zeile, ein Jahr mit Auszug für sich', () => {
    const t = loanTable(loanOf({ paidOutOn: '2021-01-01', terms: [term({ fixedUntil: '2022-12-31' })], files: [{ file: 'f', year: 2024, originalName: 'f', inUse: false }] }), 'a', TODAY)
    expect(t.rows.map((r) => line(r).slice(0, 3))).toEqual([['none', 2025, 2026], ['none', 2024, 2024], ['none', 2023, 2023], ['estimate', 2022, expect.any(Number)], ['estimate', 2021, expect.any(Number)]])
    expect(t.rows[0]?.kind === 'none' && t.rows[0].reason).toMatch(/Ab dem 01\.01\.2023 fehlen/)
  })
  test('Zinsbindung endet mitten im Jahr: Der Grund nennt den Tag, ab dem Konditionen fehlen, bei zwei Lücken den der ersten', () => {
    const reasonOf = (terms: LoanTerm[]) => { const r = loanTable(loanOf({ terms }), 'a', TODAY).rows[0]; return r?.kind === 'none' ? [r.from, r.to, r.reason] : null }
    const text = 'Die eingetragenen Konditionen reichen bis zum 30.06.2025. Ab dem 01.07.2025 fehlen die neuen Konditionen.'
    expect(reasonOf([term({ fixedUntil: '2025-06-30' })])).toEqual([2025, 2026, text])
    expect(reasonOf([term({ fixedUntil: '2025-06-30' }), term({ validFrom: '2026-01-01', fixedUntil: '2026-03-31' })])).toEqual([2025, 2026, text])
  })
  test('nur spätere Konditionen: Der Grund nennt, für welche Zeit sie fehlen', () => {
    const r = loanTable(loanOf({ terms: [term({ validFrom: '2026-01-01' })] }), 'a', TODAY).rows[0]
    expect(r?.kind === 'none' && r.reason).toBe('Die eingetragenen Konditionen gelten erst ab dem 01.01.2026. Für die Zeit davor fehlen Sollzins und Rate.')
  })
  test('#1394: Ein „Gilt ab“, das es nicht gibt, steht als Grund da, das Formular fragt nach dem Tag, und Bankwerte bleiben', () => {
    const l = loanOf({ terms: [term(), term({ validFrom: '2025-13-01' })], years: [{ year: 2024, interestCents: 1, principalCents: 2, balanceCents: 29_000_000 }] })
    const t = loanTable(l, 'a', TODAY)
    expect(t.rows.map((r) => line(r).slice(0, 3))).toEqual([['none', 2025, 2026], ['bank', 2024, 1]])
    expect(t.rows[0]?.kind === 'none' && t.rows[0].reason).toMatch(/„Gilt ab“ \(Konditionen\) „2025-13-01“, und diesen Tag gibt es nicht/)
    expect(loanToForm(l).terms.map((x) => x.validFrom)).toEqual(['', ''])
    expect(termsOf(loanToForm(l))).toEqual(['term-from-1'])
    // Die Bindung bleibt im Formular stehen und wird beim Speichern abgelehnt, statt still wegzufallen
    expect(termsOf(addTerm(formOf({ fixedUntil: '2025-13-01' })))).toEqual(['term-from-1'])
    expect(fixedEnd(loanOf({ terms: [term({ fixedUntil: '2027-13-01' })] }), 'a', TODAY)).toBeNull()
  })
  test('laufendes Jahr: Der Anteil zählt nur die Tage bis heute, eine künftige Aufteilung gar nicht', () => {
    const own = (validFrom: string) => {
      const l = loanOf({ paidOutOn: '2024-12-31', splits: [{ validFrom: null, parts: [{ propertyId: 'a', unitId: null, amountCents: 30_000_000 }] }, { validFrom, parts: [{ propertyId: 'b', unitId: null, amountCents: 30_000_000 }] }] })
      const r = loanTable(l, 'a', '2025-06-30').rows[0]
      return r?.kind === 'estimate' ? (r.row.own?.interestCents ?? 0) / r.row.values.interestCents : null
    }
    expect(own('2025-06-01')).toBeCloseTo(151 / 181, 5)
    expect(own('2025-10-01')).toBe(1)
  })
  test('nach dem Ende keine Zeilen voller Nullen; Schlusszahlung und Ablösung werden genannt', () => {
    const ended = loanTable(loanOf({ endsOn: '2025-06-30' }), 'a', TODAY)
    expect(ended.rows.map((r) => (r.kind === 'estimate' ? [r.row.year, r.finalCents > 0] : r.kind))).toEqual([[2025, true], [2024, false]])
    const payoff = (amountCents: number) => loanOf({ repayments: [{ id: 'p', kind: 'payoff', date: '2025-06-30', amountCents, newLoanId: null }] })
    expect(loanTable(payoff(29_500_000), 'a', TODAY).payoffNotes[0]).toMatch(/gilt als abgelöst/)
    expect(loanTable(payoff(10_000_000), 'a', TODAY).payoffNotes[0]).toMatch(/nur einen Teil/)
    expect(loanTable(payoff(40_000_000), 'a', TODAY).payoffNotes[0]).toMatch(/über der geschätzten Restschuld/)
    // Eine Teilablösung beendet nichts, also fragt auch niemand nach dem Ende
    expect([missingEnd(payoff(29_500_000)), missingEnd({ ...payoff(29_500_000), endsOn: '2025-06-30' }), missingEnd(loanOf()), missingEnd(payoff(10_000_000))]).toEqual([true, false, false, false])
  })
  test('geteiltes Darlehen: der Anteil des Objekts an der Schätzung', () => {
    const l = loanOf({ splits: [{ validFrom: null, parts: [{ propertyId: 'a', unitId: null, amountCents: 15_000_000 }] }] })
    const r = loanTable(l, 'a', '2025-12-31').rows[0]
    expect(r?.kind === 'estimate' && [r.row.own?.balanceCents, r.row.values.balanceCents]).toEqual([14_537_680, 29_075_361])
  })
})

test('Restschuld am Ende der Zinsbindung: Zahl, Grund oder nichts', () => {
  const l = loanOf({ terms: [term({ fixedUntil: '2026-12-31' })] })
  const end = fixedEnd(l, 'a', TODAY)
  expect(end && fixedEndText(end)).toBe(`Restschuld am Ende der Zinsbindung (31.12.2026): ${fmtEuro(28_429_045)} (Schätzung)`)
  const without = fixedEnd({ ...l, paidOutOn: null }, 'a', TODAY)
  expect(without && fixedEndText(without)).toMatch(/lässt sich nicht schätzen.*Ausgezahlt am/)
  expect(fixedEnd({ ...l, terms: [term({ fixedUntil: '2026-01-31' })] }, 'a', TODAY)).toBeNull()
  expect(fixedEnd({ ...l, endsOn: '2026-06-30' }, 'a', TODAY)).toBeNull()
})
