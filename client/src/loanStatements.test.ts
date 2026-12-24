// Jahresauszüge der Bank (#1148, Schritt 6): wann gefragt wird, wofür, und die eine Gegenprobe der Restschuld.
import { describe, expect, test } from 'vitest'
import type { Loan, LoanRepayment, LoanYear } from '../../shared/types.ts'
import { askAgainOn, balanceFindings, loansToAsk, missingYearValues, statementForm, statementYear, statementsBody } from './loanStatements'

const loan = (over: Partial<Loan> = {}): Loan => ({
  id: 'l1', label: 'Kauf', lender: null, iban: null, amountCents: 10_000_000, paidOutOn: null, firstPaymentOn: null, endsOn: null, note: null,
  splits: [{ validFrom: null, parts: [{ propertyId: 'a', unitId: null, amountCents: null }] }], terms: [], years: [], repayments: [], files: [], ...over,
})
const year = (y: number, balanceCents: number | null, principalCents: number | null = null, interestCents: number | null = null): LoanYear => ({ year: y, interestCents, principalCents, balanceCents })
const paid = (kind: LoanRepayment['kind'], date: string, amountCents: number): LoanRepayment => ({ id: date, kind, date, amountCents, newLoanId: null })

describe('Karte', () => {
  test('nur von Januar bis März, nach dem Vorjahr; „Prüfe ich später“ gilt bis zum nächsten Monatsersten', () => {
    expect(['2026-12-31', '2027-01-01', '2027-03-31', '2027-04-01'].map((d) => statementYear(d, undefined))).toEqual([null, 2026, 2026, null])
    expect(askAgainOn('2027-01-31')).toEqual({ day: '2027-02-01', text: 'Mietfuchs fragt ab dem 01.02.2027 wieder.' })
    expect(statementYear('2027-01-31', '2027-02-01')).toBeNull()
    expect(statementYear('2027-02-01', '2027-02-01')).toBe(2026)
    expect(askAgainOn('2027-03-10')).toEqual({ day: '2027-04-01', text: expect.stringMatching(/nächsten Januar/) })
    expect(statementYear('2028-01-01', '2027-04-01')).toBe(2027)
  })
  test('genannt wird, was fehlt; 0 ist eine Angabe; ohne Darlehen und für Jahre ohne das Darlehen nichts', () => {
    expect(loansToAsk([], 2026)).toEqual([])
    expect(missingYearValues(loan(), 2026)).toEqual(['Zinsen', 'Tilgung', 'Restschuld'])
    expect(missingYearValues(loan({ years: [year(2026, 5, null, 0)] }), 2026)).toEqual(['Tilgung'])
    expect(missingYearValues(loan({ years: [year(2026, 5, 0, 0)] }), 2026)).toEqual([])
    const ended = loan({ repayments: [paid('payoff', '2025-05-01', 1)] })
    expect([2024, 2025, 2026].map((y) => missingYearValues(ended, y).length)).toEqual([3, 3, 0])
    expect(missingYearValues(loan({ endsOn: '2025-12-31' }), 2026)).toEqual([])
    expect(missingYearValues(loan({ paidOutOn: '2027-01-05' }), 2026)).toEqual([])
  })
})

test('Fenster: gespeichert wird nur, wo etwas steht; ein Fehler nennt das Darlehen; geleerte Werte werden hier nicht gelöscht', () => {
  const [a, b] = [loan(), loan({ id: 'l2', label: 'Dach', years: [year(2026, 500)] })]
  const entry = (l: Loan, form = {}, hasFile = false) => ({ loan: l, form: { ...statementForm(l, 2026), ...form }, hasFile })
  const today = '2027-01-10'
  expect(statementsBody([entry(a), entry(b)], 2026, today)).toMatchObject({ problems: [{ text: expect.stringMatching(/mindestens einem Darlehen/) }] })
  expect(statementsBody([entry(a, { interest: '1.200' }), entry(b)], 2026, today)).toEqual({ body: [{ loan: a, values: { interestCents: 120_000, principalCents: null, balanceCents: null } }] })
  expect(statementsBody([entry(a, {}, true)], 2026, today)).toEqual({ body: [{ loan: a, values: null }] })
  expect(statementsBody([entry(a, { interest: '1' }), entry(b, { principal: 'x' })], 2026, today)).toMatchObject({ problems: [{ field: 'principal:l2', text: expect.stringMatching(/^Dach: /) }] })
  expect(statementsBody([entry(b, { balance: '' })], 2026, today)).toMatchObject({ problems: [{ field: 'interest:l2', text: expect.stringMatching(/Alle Werte sind leer/) }] })
})

describe('Gegenprobe der Restschuld', () => {
  const find = (over: Partial<Loan>) => balanceFindings(loan(over))
  test('geht auf mit Sondertilgung, Zuschuss und Ablösung; unter einem Euro kein Befund', () => {
    expect(find({ years: [year(2026, 9_000_000, 500_000), year(2025, 10_000_000)], repayments: [paid('extra', '2026-05-01', 300_000), paid('grant', '2026-06-01', 200_000), paid('extra', '2025-06-01', 7)] })).toEqual([])
    expect(find({ years: [year(2026, 0, 500_000), year(2025, 10_000_000)], repayments: [paid('payoff', '2026-05-01', 9_500_000)] })).toEqual([])
    expect(find({ years: [year(2026, 9_500_099, 500_000), year(2025, 10_000_000)] })).toEqual([])
  })
  test('weniger als erwartet fragt nach Sondertilgung, Zuschuss oder Ablösung', () => {
    const [f, ...rest] = find({ years: [year(2026, 9_000_000, 500_000), year(2025, 10_000_000)] })
    expect(rest).toEqual([])
    expect(f?.text).toMatch(/95\.000,00\s€.*90\.000,00\s€, also 5\.000,00\s€ weniger/)
    expect(f?.ask).toMatch(/Sondertilgung, einen Tilgungszuschuss oder eine Ablösung/)
  })
  test('doppelt gezählte Sondertilgung wird als solche gefragt', () => {
    expect(find({ years: [year(2026, 9_000_000, 1_000_000), year(2025, 10_000_000)], repayments: [paid('extra', '2026-05-01', 500_000)] })[0]?.ask).toMatch(/schon in der Tilgung/)
  })
  test('eine steigende Restschuld ergibt einen Befund, nicht zwei; ohne Tilgung oder mit Lücke bleibt nur das Steigen', () => {
    expect(find({ years: [year(2026, 11_000_000, 0), year(2025, 10_000_000)] }).map((f) => f.title)).toEqual(['Restschuld 2026 passt nicht zum Vorjahr'])
    expect(find({ years: [year(2026, 11_000_000), year(2025, 10_000_000)] }).map((f) => f.title)).toEqual(['Restschuld 2026 ist gestiegen'])
    expect(find({ years: [year(2026, 9_000_000), year(2025, 10_000_000)] })).toEqual([])
    expect(find({ years: [year(2026, 9_000_000, 1), year(2024, 10_000_000)] })).toEqual([])
  })
  test('die Auszahlung erklärt den Anstieg von null', () => {
    expect(find({ paidOutOn: '2026-02-01', years: [year(2026, 9_900_000, 100_000), year(2025, 0)] })).toEqual([])
  })
})
