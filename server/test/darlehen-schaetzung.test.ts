// Schätzung von Zinsen, Tilgung und Restschuld (#1148, Schritt 5, shared/loanEstimate.ts): nachgerechnete Beispiele und
// Invarianten über zufällige Darlehen. Startwerte über INV_FROM/INV_TO, Vorgabe 1 bis 400.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { estimateLoanBalance, estimateLoanYears, estimateReasonText, paymentFromInitialRepayment } from '../../shared/loanEstimate.ts'
import type { LoanEstimateInput, LoanEstimateYear } from '../../shared/loanEstimate.ts'
import type { LoanTerm, LoanYear } from '../../shared/types.ts'
import { makeRng } from '../../shared/testing/random.ts'

const term = (over: Partial<LoanTerm>): LoanTerm => ({ validFrom: null, rateMilli: 3800, paymentCents: 145_000, repaymentKind: 'annuity', fixedUntil: null, ...over })
const loan = (over: Partial<LoanEstimateInput>): LoanEstimateInput => ({
  amountCents: 30_000_000, paidOutOn: '2024-12-31', firstPaymentOn: null, endsOn: null, terms: [term({})], years: [], repayments: [], ...over,
})
const bank = (year: number, interestCents: number | null, principalCents: number | null, balanceCents: number | null): LoanYear => ({ year, interestCents, principalCents, balanceCents })
type Repayment = LoanEstimateInput['repayments'][number]
const extra = (date: string, amountCents: number, kind: Repayment['kind'] = 'extra'): Repayment => ({ id: date + kind, kind, date, amountCents })

type Estimate = Extract<LoanEstimateYear, { source: 'estimate' }>
const yearOf = (l: LoanEstimateInput, year: number, until = `${year}-12-31`): LoanEstimateYear => {
  const y = estimateLoanYears(l, year, until).years[0]
  if (!y) assert.fail(`kein Eintrag für ${year}`)
  return y
}
const est = (l: LoanEstimateInput, year: number, until?: string): Estimate => {
  const y = yearOf(l, year, until)
  if (y.source !== 'estimate') assert.fail(`${year} ist keine Schätzung: ${JSON.stringify(y)}`)
  return y
}
const reasonOf = (l: LoanEstimateInput, year: number, until?: string): string => {
  const y = yearOf(l, year, until)
  return y.source === 'none' ? y.reason : y.source
}
// Zinsen, Tilgung, Restschuld
const three = (e: Estimate) => [e.interestCents, e.principalCents, e.balanceCents]

test('Beispiel 1 aus dem Issue: 600.000 €, 3,6 %, Rate 2.800 €', () => {
  const l = loan({ amountCents: 60_000_000, terms: [term({ rateMilli: 3600, paymentCents: 280_000 })] })
  assert.deepEqual(three(est(l, 2025)), [2_140_000, 1_220_000, 58_780_000])
  assert.deepEqual(three(est(l, 2026)), [2_095_347, 1_264_653, 57_515_347])
})

test('Beispiel 2 aus dem Issue: Bankdarlehen und Darlehen mit zwei tilgungsfreien Jahren und Tilgungszuschuss', () => {
  const a = loan({ paidOutOn: '2024-06-30' })
  assert.deepEqual(three(est(a, 2024)), [567_615, 302_385, 29_697_615])
  assert.deepEqual(three(est(a, 2026)), [1_093_684, 646_316, 28_429_045])
  const b = loan({
    amountCents: 10_000_000, paidOutOn: '2024-06-30', repayments: [extra('2026-06-30', 500_000, 'grant')],
    terms: [term({ rateMilli: 2200, paymentCents: null, repaymentKind: 'bullet' }), term({ validFrom: '2026-07-01', rateMilli: 2200, paymentCents: 56_108 })],
  })
  assert.deepEqual(three(est(b, 2025)), [219_996, 0, 10_000_000])
  const y = est(b, 2026)
  assert.deepEqual([...three(y), y.grantCents, y.extraCents], [213_432, 233_214, 9_266_786, 500_000, 0])
  // letzte, kleinere Rate im Mai 2043, danach nichts mehr
  assert.ok(est(b, 2043, '2043-04-30').balanceCents > 0)
  const end = est(b, 2043, '2043-05-31')
  const before = est(b, 2043, '2043-04-30')
  assert.equal(end.balanceCents, 0)
  assert.ok(end.interestCents + end.principalCents - before.interestCents - before.principalCents < 56_108)
  assert.deepEqual(three(est(b, 2044)), [0, 0, 0])
})

test('Auszahlung am 17.01., erste Rate am 15.02.: elf Raten, der erste Zins für 28 Tage', () => {
  const l = loan({ paidOutOn: '2025-01-17', firstPaymentOn: '2025-02-15' })
  assert.equal(est(l, 2025).interestCents, 1_029_672)
  // 300.000 € * 3,8 % * 28 / 360 = 886,67 €
  assert.deepEqual(three(est(l, 2025, '2025-02-15')), [88_667, 56_333, 29_943_667])
  assert.deepEqual(three(est(l, 2025, '2025-02-14')), [0, 0, 30_000_000])
  assert.equal(estimateLoanYears(l, 2025, '2025-12-31').monthEndAssumed, false)
})

test('ohne Tag der ersten Rate: Raten am Monatsende, bis zum ersten vollen Monat nur Zinsen, und die Annahme steht dabei', () => {
  const l = loan({ paidOutOn: '2025-01-17' })
  assert.equal(estimateLoanYears(l, 2025, '2025-12-31').monthEndAssumed, true)
  // 13 Tage: 411,67 €, ohne Tilgung
  assert.deepEqual(three(est(l, 2025, '2025-01-31')), [41_167, 0, 30_000_000])
  assert.deepEqual(three(est(l, 2025, '2025-02-28')), [41_167 + 95_000, 50_000, 29_950_000])
  // Am 30. eines Monats mit 31 Tagen ist die Rate noch nicht fällig
  assert.deepEqual(three(est(l, 2025, '2025-01-30')), [0, 0, 30_000_000])
  // Auszahlung am Ersten: Der Monat ist schon ein voller
  assert.equal(est(loan({ paidOutOn: '2025-01-01' }), 2025, '2025-01-31').principalCents, 145_000 - 91_833)
})

test('der Februar zählt 30 Tage, auch bei Raten am 28., 29. und 30.', () => {
  for (const day of ['28', '29', '30']) {
    const l = loan({ paidOutOn: `2024-12-${day}`, firstPaymentOn: `2025-01-${day}`, terms: [term({ paymentCents: null, repaymentKind: 'bullet' })] })
    assert.equal(est(l, 2025, '2025-02-28').interestCents, 2 * 95_000, day)
    assert.equal(est(l, 2025, '2025-03-31').interestCents, 3 * 95_000, day)
  }
})

test('liegt die erste Rate später, sind bis dahin monatlich nur Zinsen fällig', () => {
  const l = loan({ firstPaymentOn: '2025-04-30' })
  assert.deepEqual(three(est(l, 2025, '2025-03-31')), [3 * 95_000, 0, 30_000_000])
  assert.deepEqual(three(est(l, 2025, '2025-04-30')), [4 * 95_000, 50_000, 29_950_000])
})

test('feste Tilgung: Die Zinsen kommen zur Tilgung hinzu', () => {
  const l = loan({ amountCents: 1_200_000, terms: [term({ rateMilli: 6000, paymentCents: 100_000, repaymentKind: 'linear' })] })
  // Zinsen 60, 55, ... 5 €: zusammen 390 €
  assert.deepEqual(three(est(l, 2025)), [39_000, 1_200_000, 0])
})

test('endfällig: nur Zinsen, am Ende das ganze Darlehen in einer Summe', () => {
  const l = loan({ endsOn: '2026-06-30', terms: [term({ paymentCents: null, repaymentKind: 'bullet' })] })
  assert.deepEqual(three(est(l, 2025)), [1_140_000, 0, 30_000_000])
  const y = est(l, 2026)
  assert.deepEqual([...three(y), y.finalCents], [570_000, 30_000_000, 0, 30_000_000])
  assert.deepEqual(three(est(l, 2027)), [0, 0, 0])
  // Ohne Ende läuft es weiter
  assert.equal(est({ ...l, endsOn: null }, 2030).balanceCents, 30_000_000)
})

test('Ende mitten im Monat: Zinsen bis zu diesem Tag, der Rest als Schlusszahlung', () => {
  const y = est(loan({ endsOn: '2025-02-10' }), 2025)
  // Januar 950 € Zinsen und 500 € Tilgung, dann 10 Tage auf 299.500 €: 316,14 €
  assert.deepEqual([...three(y), y.finalCents], [95_000 + 31_614, 30_000_000, 0, 29_950_000])
})

test('Sondertilgung senkt die Zinsen vom selben Tag an, die Rate bleibt', () => {
  const plain = est(loan({}), 2025)
  const y = est(loan({ repayments: [extra('2025-06-30', 1_000_000)] }), 2025)
  assert.deepEqual(three(plain), [1_129_438, 610_562, 29_389_438])
  assert.equal(y.interestCents - plain.interestCents, -19_151)
  assert.equal(y.extraCents, 1_000_000)
  assert.equal(y.interestCents + y.principalCents, 12 * 145_000)
})

test('eine Sondertilgung über der Restschuld zählt nur bis null, die aufgelaufenen Zinsen kommen mit der nächsten Rate', () => {
  const y = est(loan({ amountCents: 100_000, repayments: [extra('2025-01-15', 500_000)] }), 2025)
  // 1.000 € * 3,8 % * 15 / 360 = 1,58 €
  assert.deepEqual([...three(y), y.extraCents], [158, 0, 0, 100_000])
})

test('ausdrücklich 0 %: Die ganze Rate tilgt, die letzte ist kleiner', () => {
  const l = loan({ amountCents: 1_000_000, terms: [term({ rateMilli: 0, paymentCents: 90_000 })] })
  assert.deepEqual(three(est(l, 2025, '2025-11-30')), [0, 990_000, 10_000])
  assert.deepEqual(three(est(l, 2025)), [0, 1_000_000, 0])
  assert.equal(paymentFromInitialRepayment(1_200_000, 0, 10_000), 10_000)
})

// Ablösung: eingetragener Betrag, Differenz, Kennzeichen, Restschuld
const payoffOf = (e: Estimate) => [e.payoffCents, e.payoffDifferenceCents, e.payoffResult, e.balanceCents]
test('Ablösung durch ein neues Darlehen: bis 2 % neben der Schätzung ist das Darlehen abgelöst, die Differenz steht dabei', () => {
  const june = est(loan({}), 2025, '2025-06-30')
  const debt = june.balanceCents
  const near = Math.floor(debt / 50)
  for (const difference of [0, 12_345, -12_345, near, -near]) {
    const l = loan({ repayments: [extra('2025-06-30', debt + difference, 'payoff')] })
    const y = est(l, 2025)
    assert.deepEqual(payoffOf(y), [debt + difference, difference, 'settled', 0])
    // weder Tilgung noch Schlusszahlung, und danach fließt nichts mehr
    assert.deepEqual([y.interestCents, y.principalCents, y.finalCents, y.extraCents], [june.interestCents, june.principalCents, 0, 0])
    assert.deepEqual([...three(est(l, 2026)), est(l, 2026).payoffResult], [0, 0, 0, null])
    // auch mit eingetragenem Ende am selben Tag
    assert.deepEqual(est({ ...l, endsOn: '2025-06-30' }, 2025), y)
  }
  const less = est(loan({ repayments: [extra('2025-06-30', debt - near - 1, 'payoff')] }), 2025, '2025-06-30')
  assert.deepEqual(payoffOf(less), [debt - near - 1, 0, 'partial', near + 1])
  const more = est(loan({ repayments: [extra('2025-06-30', debt + near + 1, 'payoff')] }), 2025)
  assert.deepEqual(payoffOf(more), [debt + near + 1, near + 1, 'excess', 0])
})

test('Ablösung zwischen zwei Raten: Die Zinsen bis dahin sind am selben Tag fällig, auch am Jahresende', () => {
  const l = loan({ paidOutOn: '2024-12-15', firstPaymentOn: '2025-01-15', repayments: [extra('2025-12-31', 29_400_000, 'payoff')] })
  const y = est(l, 2025)
  assert.equal(y.payoffResult, 'settled')
  assert.ok(y.interestCents > est(l, 2025, '2025-12-30').interestCents)
  assert.deepEqual(three(est(l, 2026)), [0, 0, 0])
})

test('Tilgung laut Bank im Jahr der Ablösung: Die Differenz bleibt nicht als Restschuld stehen', () => {
  const l = loan({ repayments: [extra('2025-06-30', 29_690_000, 'payoff')], years: [bank(2025, null, 302_385, null)] })
  assert.deepEqual(three(est(l, 2026)), [0, 0, 0])
  assert.equal(est({ ...l, repayments: [extra('2025-06-30', 20_000_000, 'payoff')] }, 2026).basisYear, 2025)
  // Teilablösung knapp über 2 %: Die Raten danach machen aus ihr keine volle Ablösung
  const part = loan({ repayments: [extra('2025-06-30', 28_500_000, 'payoff')] })
  const whole = est(part, 2025)
  assert.equal(whole.payoffResult, 'partial')
  assert.ok(whole.balanceCents > 0 && whole.balanceCents * 50 < 28_500_000)
  assert.deepEqual(three(est({ ...part, years: [bank(2025, null, whole.principalCents, null)] }, 2026)), three(est(part, 2026)))
})

test('Ende am Tag einer Rate: erst die Rate, dann die Schlusszahlung', () => {
  const y = est(loan({ endsOn: '2025-01-31' }), 2025)
  assert.deepEqual([...three(y), y.finalCents], [95_000, 30_000_000, 0, 29_950_000])
})

test('neuer Zins mitten im Monat: taggenau geteilt, einmal gerundet; die neue Rate gilt ab ihrem Tag', () => {
  const l = loan({ terms: [term({ fixedUntil: '2025-01-15' }), term({ validFrom: '2025-01-16', rateMilli: 7600, paymentCents: 250_000 })] })
  // 15 Tage zu 3,8 % (475 €) und 15 Tage zu 7,6 % (950 €)
  assert.deepEqual(three(est(l, 2025, '2025-01-31')), [142_500, 107_500, 29_892_500])
})

test('übersteigt der alte Zins einmal die neue Rate, rechnet die Schätzung trotzdem weiter', () => {
  const l = loan({ terms: [term({ rateMilli: 9000, paymentCents: null, repaymentKind: 'bullet' }), term({ validFrom: '2025-01-16', rateMilli: 2000, paymentCents: 60_000 })] })
  // 15 Tage zu 9 % (1.125 €) und 15 Tage zu 2 % (250 €), danach 600 € Rate bei 500 € Zinsen
  assert.deepEqual(three(est(l, 2025, '2025-01-31')), [137_500, 0, 30_000_000])
  assert.deepEqual(three(est(l, 2025, '2025-02-28')), [187_500, 10_000, 29_990_000])
})

test('nach der Zinsbindung ohne neue Konditionen gibt es keine Zahl; die Restschuld am letzten Tag schon', () => {
  const l = loan({ terms: [term({ fixedUntil: '2026-06-30' })] })
  assert.equal(reasonOf(l, 2025), 'estimate')
  assert.equal(reasonOf(l, 2026), 'fixedRateEnded')
  assert.equal(reasonOf(l, 2027), 'fixedRateEnded')
  assert.equal(reasonOf({ ...l, terms: [term({ fixedUntil: '2026-12-31' })] }, 2026), 'estimate')
  const at = estimateLoanBalance(l, '2026-06-30')
  assert.ok('balanceCents' in at)
  assert.equal(at.balanceCents, est(loan({}), 2026, '2026-06-30').balanceCents)
  // ist das Darlehen vorher getilgt, fehlt nichts
  assert.equal(reasonOf({ ...l, amountCents: 1_000_000 }, 2027), 'estimate')
})

test('unplausible und fehlende Angaben nennen einen Grund statt einer Zahl', () => {
  const cases: [string, Partial<LoanEstimateInput>][] = [
    ['missingAmount', { amountCents: null }],
    ['missingPaidOutOn', { paidOutOn: null }],
    ['missingRate', { terms: [] }],
    ['missingRate', { terms: [term({ rateMilli: null })] }],
    ['missingPayment', { terms: [term({ rateMilli: 0, paymentCents: null })] }],
    ['missingPayment', { terms: [term({ paymentCents: null })] }],
    ['missingPayment', { terms: [term({ paymentCents: 0, repaymentKind: 'linear' })] }],
    ['missingKind', { terms: [term({ repaymentKind: null })] }],
    ['paymentBelowInterest', { terms: [term({ paymentCents: 94_999 })] }],
    ['neverRepaid', { terms: [term({ paymentCents: 95_000 })] }],
  ]
  for (const [reason, over] of cases) {
    assert.equal(reasonOf(loan(over), 2025), reason)
    assert.equal(reasonOf(loan(over), 2027), reason)
  }
  assert.equal(reasonOf(loan({}), 2023), 'beforePayout')
  assert.equal(reasonOf(loan({ paidOutOn: '2025-08-01' }), 2025, '2025-07-31'), 'beforePayout')
  // Nach dem eingetragenen Ende ist auch ohne Konditionen klar, dass nichts mehr fließt
  assert.deepEqual(three(est(loan({ terms: [], endsOn: '2025-05-31' }), 2026)), [0, 0, 0])
})

test('ein Bankwert ersetzt die Schätzung ganz, Lücken bleiben Lücken, und danach wird von ihm aus gerechnet', () => {
  const l = loan({ years: [bank(2025, 1_130_000, null, 29_400_000)] })
  assert.deepEqual(yearOf(l, 2025), { year: 2025, source: 'bank', interestCents: 1_130_000, principalCents: null, extraCents: 0, grantCents: 0, payoffCents: 0, balanceCents: 29_400_000 })
  const next = est(l, 2026)
  assert.equal(next.basisYear, 2025)
  assert.deepEqual(three(next), three(est(loan({ amountCents: 29_400_000, paidOutOn: '2025-12-31' }), 2026)))
  assert.equal(est(loan({}), 2026).basisYear, null)
  // Ein Eintrag ohne jeden Wert ist kein Bankwert
  assert.equal(reasonOf(loan({ years: [bank(2025, null, null, null)] }), 2025), 'estimate')
  // Nur Zinsen: Das Jahr bleibt Bank, die Restschuld wird weiter geschätzt
  const onlyInterest = loan({ years: [bank(2025, 1_130_000, null, null)] })
  assert.equal(reasonOf(onlyInterest, 2025), 'bank')
  assert.deepEqual(three(est(onlyInterest, 2026)), three(est(loan({}), 2026)))
  // Nur Tilgung: Die Restschuld folgt aus ihr
  const onlyPrincipal = est(loan({ years: [bank(2025, null, 600_000, null)] }), 2026)
  assert.deepEqual([three(onlyPrincipal), onlyPrincipal.basisYear], [three(next), 2025])
})

test('die Restschuld der Bank genügt ohne Betrag und Auszahlung und hebt einen früheren Abbruch auf', () => {
  const l = loan({ amountCents: null, paidOutOn: null, years: [bank(2025, null, null, 29_400_000)] })
  assert.equal(est(l, 2026).basisYear, 2025)
  assert.equal(reasonOf(l, 2024), 'missingAmount')
  const later = loan({ terms: [term({ fixedUntil: '2025-06-30' }), term({ validFrom: '2026-01-01' })], years: [bank(2025, null, null, 29_400_000)] })
  assert.equal(reasonOf(later, 2026), 'estimate')
  assert.deepEqual(three(est(loan({ years: [bank(2025, 5, 5, 0)] }), 2026)), [0, 0, 0])
})

test('Angaben der Bank, die sich widersprechen, nennen einen Grund', () => {
  assert.equal(reasonOf(loan({ years: [bank(2025, null, 40_000_000, null)] }), 2026), 'bankMismatch')
  assert.equal(reasonOf(loan({ endsOn: '2025-06-30', years: [bank(2025, null, null, 1_000_000)] }), 2026), 'balanceAfterEnd')
  // Bis zu einer Rate gilt als mit der letzten Rate beglichen, sie wird oft erst im Januar gebucht
  assert.deepEqual(three(est(loan({ endsOn: '2025-12-31', years: [bank(2025, null, null, 145_000)] }), 2026)), [0, 0, 0])
})

test('Restschuld an einem Tag: der Bankwert desselben Jahres gilt erst am 31.12.', () => {
  const l = loan({ years: [bank(2025, null, null, 29_400_000)] })
  const at = (d: string) => estimateLoanBalance(l, d)
  assert.deepEqual(at('2025-12-31'), { balanceCents: 29_400_000 })
  assert.deepEqual(at('2025-01-31'), { balanceCents: 29_950_000 })
  assert.deepEqual(at('2020-01-31'), { reason: 'beforePayout' })
})

test('Monatsrate aus der Anfangstilgung', () => {
  // 300.000 € * (3,8 % + 2 %) / 12 = 1.450 €
  assert.equal(paymentFromInitialRepayment(30_000_000, 3800, 2000), 145_000)
  // 100.000 € * 3,555 % / 12 = 296,25 €; 100.001 € * 3,555 % / 12 = 296,253 €
  assert.equal(paymentFromInitialRepayment(10_000_100, 2555, 1000), 29_625)
  assert.equal(paymentFromInitialRepayment(100_000_000_000, 100_000, 100_000), 16_666_666_667)
})

// Befunde der Durchsicht
test('Zinsbindung bis zum letzten Februartag und neue Stufe ab 1. März: lückenlos, auch bei Raten am 28. und 29.', () => {
  for (const [first, end] of [['2025-01-28', '2026-02-28'], ['2025-01-29', '2026-02-28'], ['2025-01-29', '2028-02-29'], ['2025-01-31', '2026-02-28']] as const) {
    const year = Number(end.slice(0, 4))
    const l = loan({ firstPaymentOn: first, terms: [term({ fixedUntil: end }), term({ validFrom: `${year}-03-01`, rateMilli: 4000 })] })
    assert.equal(reasonOf(l, year), 'estimate', `${first}, ${end}`)
  }
})

test('neue Stufe am 31.: Die Rate vom 30. ist noch die alte, eine Rate am Monatsende schon die neue', () => {
  const terms = [term({}), term({ validFrom: '2025-01-31', paymentCents: 500_000 })]
  const paid = (l: LoanEstimateInput) => { const y = est(l, 2025, '2025-01-31'); return y.interestCents + y.principalCents }
  assert.equal(paid(loan({ firstPaymentOn: '2025-01-30', terms })), 145_000)
  assert.equal(paid(loan({ firstPaymentOn: '2025-01-31', terms })), 500_000)
})

test('Ablösung bis 31 Tage nach dem Ende ersetzt die Schlusszahlung', () => {
  const debt = est(loan({}), 2025, '2025-06-30').balanceCents
  for (const date of ['2025-07-01', '2025-07-31']) {
    const y = est(loan({ endsOn: '2025-06-30', repayments: [extra(date, debt, 'payoff')] }), 2025)
    assert.deepEqual([y.finalCents, y.payoffResult, y.balanceCents], [0, 'settled', 0], date)
  }
  // Das passende Ende sagt, dass es damit abgelöst war: Was die Schätzung mehr sieht, ist ihre Abweichung und keine Zahlung
  const part = est(loan({ endsOn: '2025-06-30', repayments: [extra('2025-07-10', 20_000_000, 'payoff')] }), 2025)
  assert.deepEqual([part.finalCents, part.payoffResult, part.balanceCents], [0, 'settled', 0])
  assert.equal(part.payoffDifferenceCents, 20_000_000 - debt)
})

test('Ablösung mehr als 31 Tage nach dem Ende: ein Grund vom Ende bis zur Ablösung, keine Schlusszahlung', () => {
  const l = (date: string, over: Partial<LoanEstimateInput> = {}) => loan({ endsOn: '2025-06-30', repayments: [extra(date, 29_700_000, 'payoff')], ...over })
  const gap = (year: number, paidOffOn: string) => ({ year, source: 'none', reason: 'paidOffLate', paidOffOn })
  assert.deepEqual(yearOf(l('2025-08-01'), 2025), gap(2025, '2025-08-01'))
  assert.deepEqual(three(est(l('2025-08-01'), 2026)), [0, 0, 0])
  assert.equal(est(l('2025-08-01'), 2025, '2025-05-31').finalCents, 0, 'bis zum Ende wird gerechnet')
  const next = l('2027-02-01')
  for (const y of [2025, 2026, 2027]) assert.deepEqual(yearOf(next, y), gap(y, '2027-02-01'))
  assert.deepEqual(three(est(next, 2028)), [0, 0, 0])
  // Eine Restschuld laut Bank am Jahresende gibt es dann zu Recht; die Zinsen danach bleiben unbekannt
  assert.deepEqual(yearOf({ ...next, years: [bank(2025, null, null, 29_700_000)] }, 2026), gap(2026, '2027-02-01'))
  // Auch wenn schon der Sollzins fehlt, erklärt sie die Jahre nach dem Ende
  assert.deepEqual(yearOf({ ...next, terms: [] }, 2026), gap(2026, '2027-02-01'))
  // Vorher schon getilgt: nichts offen, also kein Grund
  assert.equal(est(l('2025-08-01', { amountCents: 100_000 }), 2025).principalCents, 100_000)
})

test('nur spätere Konditionen: Der Grund nennt ihren ersten Tag', () => {
  assert.deepEqual(yearOf(loan({ terms: [term({ validFrom: '2026-01-01' })] }), 2025), { year: 2025, source: 'none', reason: 'missingRate', termsFrom: '2026-01-01' })
})

test('Ablösung im Januar nach dem Ende zum 31.12.: Das alte Jahr behält die Restschuld, das neue zeigt die Ablösung', () => {
  const plain = est(loan({}), 2025)
  for (const firstPaymentOn of [null, '2025-01-15']) {
    const l = loan({ firstPaymentOn, endsOn: '2025-12-31', terms: [term({ fixedUntil: '2025-12-31' })], repayments: [extra('2026-01-02', plain.balanceCents, 'payoff')] })
    const y = est(l, 2025)
    assert.equal(y.finalCents, 0)
    assert.ok(y.balanceCents > 0)
    const next = est(l, 2026)
    assert.deepEqual([next.interestCents, next.principalCents, next.payoffResult, next.balanceCents], [0, 0, 'settled', 0])
    // Ebenso ab der Restschuld der Bank
    assert.deepEqual({ ...est({ ...l, years: [bank(2025, null, null, y.balanceCents)] }, 2026), basisYear: null }, next)
    assert.deepEqual(three(est(l, 2027)), [0, 0, 0])
  }
})

test('mehrere Ablösungen am selben Tag zählen zusammen', () => {
  const y = est(loan({ repayments: [extra('2025-06-30', 29_400_000, 'payoff'), { ...extra('2025-06-30', 297_615, 'payoff'), id: 'b' }] }), 2025)
  assert.deepEqual(payoffOf(y), [29_697_615, 0, 'settled', 0])
})

test('Restschuld am 31.12. ist der Stand, von dem das Folgejahr rechnet, auch wenn die Bank nur die Tilgung nennt', () => {
  const l = loan({ years: [bank(2025, null, 600_000, null)] })
  assert.deepEqual(estimateLoanBalance(l, '2025-12-31'), { balanceCents: 29_400_000 })
})

test('das erste angefragte Jahr wählt nur aus', () => {
  const l = loan({ paidOutOn: null, endsOn: '2020-05-31' })
  assert.deepEqual(yearOf(l, 2025), estimateLoanYears(l, 2019, '2025-12-31').years.at(-1))
  assert.deepEqual(three(est(l, 2025)), [0, 0, 0])
})

test('Vorgänge und Bankwerte vor der Auszahlung nennen einen Grund, bis eine Restschuld der Bank sie überholt', () => {
  const early: Partial<LoanEstimateInput>[] = [{ repayments: [extra('2024-12-30', 100)] }, { years: [bank(2023, null, null, 30_000_000)] }]
  for (const over of early) {
    assert.equal(reasonOf(loan(over), 2025), 'entryBeforePayout')
    assert.equal(reasonOf(loan(over), 2022), 'beforePayout')
    assert.equal(reasonOf(loan({ ...over, years: [...(over.years ?? []), bank(2025, null, null, 29_400_000)] }), 2026), 'estimate')
  }
  assert.equal(reasonOf(loan({ years: [bank(2023, null, null, null)] }), 2025), 'estimate')
})

test('auch ein Bankjahr nennt Sondertilgung, Zuschuss und Ablösung aus den eingetragenen Vorgängen', () => {
  const l = loan({ years: [bank(2025, 1, 2, 3)], repayments: [extra('2025-03-01', 10), extra('2025-04-01', 20, 'grant'), extra('2025-05-01', 40, 'payoff'), extra('2025-06-01', 80), extra('2026-01-01', 160)] })
  assert.deepEqual(yearOf(l, 2025), { year: 2025, source: 'bank', interestCents: 1, principalCents: 2, extraCents: 90, grantCents: 20, payoffCents: 40, balanceCents: 3 })
  const until = yearOf(l, 2025, '2025-04-30')
  assert.ok(until.source === 'bank')
  assert.deepEqual([until.extraCents, until.grantCents, until.payoffCents], [10, 20, 0])
})

test('deckt die Rate genau die Zinsen und ist ein Ende eingetragen, rechnet die Schätzung wie endfällig', () => {
  const l = loan({ endsOn: '2026-06-30', terms: [term({ paymentCents: 95_000 })] })
  assert.deepEqual(estimateLoanYears(l, 2025, '2026-12-31').years, estimateLoanYears({ ...l, terms: [term({ paymentCents: null, repaymentKind: 'bullet' })] }, 2025, '2026-12-31').years)
})

test('erste Rate am letzten Februartag: Raten am Monatsende sind eine Annahme und stehen als solche dabei', () => {
  const assumed = (firstPaymentOn: string) => estimateLoanYears(loan({ firstPaymentOn }), 2025, '2025-12-31').monthEndAssumed
  assert.deepEqual(['2025-02-28', '2028-02-29', '2028-02-28', '2025-01-31'].map(assumed), [true, true, false, false])
})

// Zufällige Darlehen mit Ratentag, Stufen, Sondertilgungen und Zuschüssen
const pad = (n: number): string => String(n).padStart(2, '0')
const lastDay = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate()
function randomLoan(seed: number): LoanEstimateInput {
  const rnd = makeRng(seed * 7919 + 13)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const date = (y0: number, y1: number): string => { const y = int(y0, y1); const m = int(1, 12); return `${y}-${pad(m)}-${pad(rnd() < 0.2 ? lastDay(y, m) : int(1, lastDay(y, m)))}` }
  const amountCents = int(500_000, 60_000_000)
  const paidOutOn = date(2015, 2016)
  const kinds = ['annuity', 'annuity', 'linear', 'bullet'] as const
  const terms = [null, ...(rnd() < 0.5 ? [date(2017, 2019)] : []), ...(rnd() < 0.3 ? [date(2020, 2024)] : [])].map((validFrom): LoanTerm => {
    const rateMilli = rnd() < 0.1 ? 0 : int(1, 9000)
    const repaymentKind = kinds[int(0, 3)] ?? 'annuity'
    const paymentCents = repaymentKind === 'bullet' ? null : repaymentKind === 'linear' ? int(1000, 500_000) : paymentFromInitialRepayment(amountCents, rateMilli, int(1000, 25_000))
    return { validFrom, rateMilli, repaymentKind, paymentCents, fixedUntil: null }
  })
  const repayments = Array.from({ length: int(0, 5) }, (_, i): Repayment => ({ id: `r${i}`, kind: (['extra', 'extra', 'grant', 'payoff'] as const)[int(0, 3)] ?? 'extra', date: date(2016, 2026), amountCents: int(1, Math.floor(amountCents / 6)) }))
  const firstPaymentOn = rnd() < 0.6 ? [paidOutOn, date(2016, 2017)].sort().at(-1) ?? null : null
  const endsOn = rnd() < 0.3 ? date(2020, 2030) : null
  // Eine späte Ablösung ergibt einen Grund statt einer Zahl, sie hat eigene Prüfungen (`withClose`)
  const late = (r: Repayment): boolean => r.kind === 'payoff' && endsOn !== null && Date.parse(r.date) - Date.parse(endsOn) > 31 * 86_400_000
  return {
    amountCents, paidOutOn, terms, years: [], firstPaymentOn, endsOn,
    repayments: repayments.filter((r) => r.date >= paidOutOn && !late(r)),
  }
}
// Dazu in jedem dritten Fall eine Ablösung nahe der geschätzten Restschuld
function randomStock(seed: number): LoanEstimateInput {
  const l = randomLoan(seed)
  if (seed % 3 !== 0) return l
  const date = `${2018 + (seed % 7)}-${pad(1 + (seed % 12))}-${pad(1 + (seed % 28))}`
  const at = estimateLoanBalance(l, date)
  if (!('balanceCents' in at) || at.balanceCents === 0) return l
  return { ...l, repayments: [...l.repayments, extra(date, Math.max(1, Math.round(at.balanceCents * (0.97 + (seed % 61) / 1000))), 'payoff')] }
}
const FIRST = 2015
const LAST = 2032
const estimates = (l: LoanEstimateInput): Estimate[] => estimateLoanYears(l, Number(l.paidOutOn?.slice(0, 4) ?? FIRST), `${LAST}-12-31`).years.map((y) => {
  if (y.source !== 'estimate') assert.fail(JSON.stringify({ y, l }))
  return y
})
const from = Number(process.env.INV_FROM ?? 1)
const to = Number(process.env.INV_TO ?? 400)

test('Invariante: Auszahlung = Tilgungen + Sondertilgungen + Zuschüsse + Ablösung - Differenz + Restschuld, nie negativ', () => {
  for (let seed = from; seed <= to; seed++) {
    const l = randomStock(seed)
    let paid = 0
    let previous = l.amountCents ?? 0
    for (const y of estimates(l)) {
      paid += y.principalCents + y.extraCents + y.grantCents + y.payoffCents - y.payoffDifferenceCents
      assert.equal(paid + y.balanceCents, l.amountCents, `Startwert ${seed}, ${y.year}`)
      for (const v of [...three(y), y.finalCents, y.extraCents, y.grantCents, y.payoffCents]) assert.ok(Number.isSafeInteger(v) && v >= 0, `Startwert ${seed}, ${y.year}`)
      assert.ok(y.balanceCents <= previous && y.finalCents <= y.principalCents, `Startwert ${seed}, ${y.year}`)
      previous = y.balanceCents
    }
  }
})

test('Invariante: Jede Rate ist Zins plus Tilgung, nur die letzte ist kleiner', () => {
  for (let seed = from; seed <= Math.min(to, from + 79); seed++) {
    const base = randomLoan(seed)
    const t = base.terms[0]
    assert.ok(t && base.amountCents !== null)
    const payment = paymentFromInitialRepayment(base.amountCents, t.rateMilli ?? 0, 4000)
    const l = { ...base, endsOn: null, terms: [{ ...t, repaymentKind: 'annuity' as const, paymentCents: payment }] }
    let before = 0
    for (let y = 2017; y <= 2024; y++) {
      before = 0
      for (let m = 1; m <= 12; m++) {
        const e = est(l, y, `${y}-${pad(m)}-${lastDay(y, m)}`)
        const paid = e.interestCents + e.principalCents - before
        const started = `${y}-${pad(m)}` >= (l.firstPaymentOn ?? '').slice(0, 7)
        const label = `Startwert ${seed}, ${y}-${m}`
        if (!started) assert.equal(e.principalCents, 0, label)
        else if (e.balanceCents > 0) assert.equal(paid, payment, label)
        else assert.ok(paid <= payment, label)
        before = e.interestCents + e.principalCents
      }
    }
  }
})

test('Invariante: Ab einem Bankwert, der dem gerechneten gleicht, ergibt sich dasselbe wie am Stück', () => {
  let compared = 0
  for (let seed = from; seed <= to; seed++) {
    const l = randomStock(seed)
    const whole = estimates(l)
    for (const y of whole) {
      const raw = l.repayments.filter((r) => r.date.startsWith(String(y.year))).reduce((a, r) => a + r.amountCents, 0)
      // Mehr eingetragen als geschuldet ist eine falsche Eingabe, aus ihr lässt sich nichts zurückrechnen
      if (raw !== y.extraCents + y.grantCents + y.payoffCents || y.payoffResult === 'excess') continue
      for (const value of [bank(y.year, null, null, y.balanceCents), bank(y.year, y.interestCents, y.principalCents, null)]) {
        const rest = estimateLoanYears({ ...l, years: [value] }, y.year + 1, `${LAST}-12-31`).years
        assert.deepEqual(rest.map((r) => ({ ...r, basisYear: null })), whole.filter((w) => w.year > y.year), `Startwert ${seed}, ${y.year}`)
        compared += rest.length
      }
    }
  }
  assert.ok(to - from < 100 || compared > 1000)
})

// Zufällige Bankwerte nahe der Schätzung, mit Lücken; dazu Ende und Ablösung dicht beieinander, auch über den Jahreswechsel
function withBank(seed: number, l: LoanEstimateInput): LoanEstimateInput {
  const rnd = makeRng(seed * 15_485_863 + 5)
  const near = (cents: number): number | null => (rnd() < 0.4 ? null : Math.max(0, Math.round(cents * (0.99 + rnd() / 50))))
  const years = estimateLoanYears(l, FIRST, `${LAST}-12-31`).years.flatMap((y) => (y.source === 'estimate' && rnd() < 0.3 ? [bank(y.year, near(y.interestCents), near(y.principalCents), near(y.balanceCents))] : []))
  return { ...l, years }
}
const DAY = 86_400_000
function withClose(seed: number): { l: LoanEstimateInput; days: number } {
  const base = { ...randomLoan(seed), repayments: [] }
  const endsOn = seed % 2 ? `${2018 + (seed % 5)}-12-${pad(20 + (seed % 12))}` : `${2018 + (seed % 5)}-${pad(1 + (seed % 12))}-${pad(1 + (seed % 28))}`
  const days = (seed * 7) % 80 - 40
  const date = new Date(Date.parse(`${endsOn}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10)
  const at = estimateLoanBalance({ ...base, endsOn: null }, days < 0 ? date : endsOn)
  assert.ok('balanceCents' in at)
  return { l: { ...base, endsOn, repayments: at.balanceCents === 0 ? [] : [extra(date, Math.max(1, Math.round(at.balanceCents * (seed % 5 === 0 ? 0.9 : 1.005))), 'payoff')] }, days }
}

test('Invariante: Eine Ablösung dicht am Ende steht nie doppelt da, und die Schuld geht auf', () => {
  for (let seed = from; seed <= to; seed++) {
    const { l, days } = withClose(seed)
    if (l.repayments.length > 0 && days > 31) {
      const all = estimateLoanYears(l, FIRST, `${LAST}-12-31`).years
      const [end, paid] = [l.endsOn, l.repayments[0]?.date].map((d) => Number(d?.slice(0, 4)))
      // Deckt sie nur 90 %, ist das Darlehen damit nicht zu Ende
      const short = seed % 5 === 0
      for (const y of all) assert.equal(y.source === 'none' && y.reason === (short ? 'payoffShort' : 'paidOffLate'), y.year >= (end ?? 0) && (short || y.year <= (paid ?? 0)), `Startwert ${seed}, ${y.year}`)
      continue
    }
    const years = estimates(l)
    const total = (pick: (y: Estimate) => number) => years.reduce((a, y) => a + pick(y), 0)
    assert.equal(total((y) => y.principalCents + y.payoffCents - y.payoffDifferenceCents), l.amountCents, `Startwert ${seed}`)
    assert.equal(years.at(-1)?.balanceCents, 0, `Startwert ${seed}`)
    if (l.repayments.length === 0) continue
    // Nach einer Teilablösung vor dem Ende können die Raten den Rest noch tilgen
    if (days >= -31 || years.some((y) => y.payoffResult === 'settled' || y.payoffResult === 'excess')) assert.equal(total((y) => y.finalCents), 0, `Startwert ${seed}, ${days} Tage`)
  }
})

test('Invariante: Das erste angefragte Jahr ändert nichts, und estimateLoanBalance nennt dieselbe Restschuld', () => {
  for (let seed = from; seed <= to; seed++) {
    for (const l of [withBank(seed, randomStock(seed)), withBank(seed + 1, withClose(seed).l)]) {
      const all = estimateLoanYears(l, 2010, `${LAST}-12-31`).years
      for (const first of [2015, 2018, 2024, LAST]) {
        assert.deepEqual(estimateLoanYears(l, first, `${LAST}-12-31`).years, all.filter((y) => y.year >= first), `Startwert ${seed}, ab ${first}`)
      }
      for (const [i, y] of all.entries()) {
        const at = estimateLoanBalance(l, `${y.year}-12-31`)
        const label = `Startwert ${seed}, ${y.year}`
        if (y.source === 'estimate') assert.deepEqual(at, { balanceCents: y.balanceCents }, label)
        const next = all[i + 1]
        if (next?.source !== 'estimate' || y.source === 'none') continue
        const opening = next.balanceCents + next.principalCents + next.extraCents + next.grantCents + next.payoffCents - next.payoffDifferenceCents
        assert.deepEqual(at, { balanceCents: opening }, label)
      }
    }
  }
})

// #1394: Ein Tag, den es nicht gibt („2025-13-01“), war ein Absturz („Invalid time value“) oder eine geratene Zahl. Jetzt steht
// an jedem Jahr, das geschätzt würde, der Grund mit dem gespeicherten Wert; Werte der Bank bleiben.
test('Kondition ab einem Tag, den es nicht gibt: Hinweis in jedem geschätzten Jahr, nie die übrigen Konditionen allein', () => {
  const l = loan({ terms: [term({}), term({ validFrom: '2025-13-01', rateMilli: 5000 })], years: [bank(2025, 1_100_000, 600_000, 29_400_000)] })
  assert.deepEqual(estimateLoanYears(l, 2025, '2027-06-30').years.map((y) => [y.year, y.source === 'none' ? y.reason : y.source]), [[2025, 'bank'], [2026, 'unreadableDay'], [2027, 'unreadableDay']])
  const y = yearOf(l, 2026)
  assert.ok(y.source === 'none')
  assert.equal(estimateReasonText(y), 'Beim Darlehen steht unter „Gilt ab“ (Konditionen) „2025-13-01“, und diesen Tag gibt es nicht. Deshalb schätzt Mietfuchs nichts. Tragen Sie den Tag über „✎ Bearbeiten“ neu ein.')
  assert.deepEqual(estimateLoanBalance(l, '2028-06-30'), { reason: 'unreadableDay', unreadable: { field: 'validFrom', value: '2025-13-01' } })
})

test('jeder Tag eines Darlehens, den es nicht gibt, ergibt den Grund und keine Zahl; ein überlaufender zählt weiter', () => {
  const cases: [Partial<LoanEstimateInput>, string][] = [
    [{ terms: [term({ fixedUntil: '2030-00-10' })] }, 'fixedUntil'], [{ paidOutOn: '2023-13-01' }, 'paidOutOn'], [{ firstPaymentOn: '2025-01-32' }, 'firstPaymentOn'],
    [{ endsOn: '2030-13-01' }, 'endsOn'], [{ repayments: [extra('2025-13-01', 100_000)] }, 'repayment'],
  ]
  for (const [over, field] of cases) {
    const y = yearOf(loan(over), 2026)
    assert.ok(y.source === 'none' && y.reason === 'unreadableDay', `${field}: ${JSON.stringify(y)}`)
    assert.equal(y.unreadable?.field, field)
    assert.match(estimateReasonText(y), /diesen Tag gibt es nicht/)
  }
  // Der 31. April ist der 1. Mai (Regel 2 in shared/time/day.ts)
  assert.equal(yearOf(loan({ terms: [term({}), term({ validFrom: '2025-04-31', rateMilli: 5000 })] }), 2026).source, 'estimate')
})
