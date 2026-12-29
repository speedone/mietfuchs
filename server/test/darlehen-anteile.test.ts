// Anteile an Darlehen (#1148, Schritt 3, shared/loanShares.ts): die beiden Fälle aus dem Issue und Invarianten über
// zufällige Darlehen. Startwerte über INV_FROM/INV_TO, Vorgabe 1 bis 400.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lastBalance, loanYearShares, propertyCents, sharesOnDay } from '../../shared/loanShares.ts'
import { loanEnd, loanExistedIn, openFixedRateEnd } from '../../shared/loanLife.ts'
import { partKey, splitProblem, wholeSplit } from '../../shared/loans.ts'
import type { Loan, LoanPart } from '../../shared/types.ts'
import { makeRng } from '../../shared/testing/random.ts'

const loan = (over: Partial<Loan>): Loan => ({
  id: 'l1', label: 'Darlehen', lender: null, iban: null, amountCents: null, paidOutOn: null, firstPaymentOn: null, endsOn: null, note: null,
  splits: wholeSplit('A'), terms: [], years: [], repayments: [], files: [], ...over,
})
const part = (propertyId: string, unitId: string | null, amountCents: number | null): LoanPart => ({ propertyId, unitId, amountCents })
const year = (y: number, interestCents: number | null, principalCents: number | null, balanceCents: number | null) => ({ year: y, interestCents, principalCents, balanceCents })

test('ein Darlehen für Haus A ganz und zwei Wohnungen in Haus B, der Rest privat', () => {
  const l = loan({
    amountCents: 40_000_000,
    splits: [{ validFrom: null, parts: [part('A', null, 20_000_000), part('B', 'b1', 8_000_000), part('B', 'b2', 7_000_000)] }],
    years: [year(2025, 1_200_001, 800_000, 36_000_003)],
  })
  const r = loanYearShares(l, 2025)
  assert.ok(r)
  assert.equal(r.approximate, false)
  // Restschuld 4.500.000,375 / 18.000.001,5 / 7.200.000,6 / 6.300.000,525: die zwei Restcent gehen an die Wohnungen
  assert.deepEqual(r.parts.map((p) => [p.propertyId, p.unitId, p.interestCents, p.principalCents, p.balanceCents]), [
    [null, null, 150_000, 100_000, 4_500_000],
    ['A', null, 600_001, 400_000, 18_000_001],
    ['B', 'b1', 240_000, 160_000, 7_200_001],
    ['B', 'b2', 210_000, 140_000, 6_300_001],
  ])
  const last = lastBalance(l)
  assert.equal(propertyCents(last?.shares ?? [], 'B'), 13_500_002)
})

test('zwei Darlehen mit verschiedenen Laufzeiten an einem Haus rechnen unabhängig voneinander', () => {
  const bank = loan({ id: 'l1', amountCents: 30_000_000, paidOutOn: '2020-03-01', endsOn: '2045-02-28', years: [year(2025, 900_000, 700_000, 25_000_000)] })
  const grant = loan({ id: 'l2', paidOutOn: '2022-07-01', endsOn: '2032-06-30', years: [year(2024, 50_000, null, null), year(2025, 40_000, 500_000, null)] })
  assert.deepEqual(loanYearShares(bank, 2025)?.parts, [{ propertyId: 'A', unitId: null, interestCents: 900_000, principalCents: 700_000, balanceCents: 25_000_000 }])
  assert.deepEqual(loanYearShares(grant, 2025)?.parts, [{ propertyId: 'A', unitId: null, interestCents: 40_000, principalCents: 500_000, balanceCents: null }])
  assert.equal(lastBalance(grant), null, 'keine Restschuld eingetragen ist nicht null Euro')
  assert.equal(loanYearShares(grant, 2023), null)
})

test('neue Aufteilung mitten im Jahr: Zinsen nach Tagen und als Näherung, Restschuld nach dem 31.12.', () => {
  const l = loan({
    amountCents: 10_000_000,
    splits: [{ validFrom: null, parts: [part('A', null, null)] }, { validFrom: '2025-07-02', parts: [part('B', null, 10_000_000)] }],
    years: [year(2024, 100, 100, 100), year(2025, 36_500, null, 9_000_000), year(2026, 100, 100, 100)],
  })
  const r = loanYearShares(l, 2025)
  assert.equal(r?.approximate, true)
  // 1.1. bis 1.7. sind 182 Tage, der Rest 183
  assert.deepEqual(r?.parts, [
    { propertyId: 'A', unitId: null, interestCents: 18_200, principalCents: null, balanceCents: 0 },
    { propertyId: 'B', unitId: null, interestCents: 18_300, principalCents: null, balanceCents: 9_000_000 },
  ])
  assert.equal(loanYearShares(l, 2024)?.approximate, false)
  assert.deepEqual(loanYearShares(l, 2026)?.parts.map((p) => p.propertyId), ['B'])
  assert.deepEqual(sharesOnDay(l, '2025-07-01', 500), [{ propertyId: 'A', unitId: null, cents: 500 }])
  assert.deepEqual(sharesOnDay(l, '2025-07-02', 500), [{ propertyId: 'B', unitId: null, cents: 500 }])
})

test('Tage zählen nur zwischen Auszahlung und Ende; eine Stufe mit gleicher Verteilung ist keine Näherung', () => {
  const l = loan({
    amountCents: 10_000_000, paidOutOn: '2025-07-01', endsOn: '2025-07-10',
    splits: [{ validFrom: null, parts: [part('A', null, 10_000_000)] }, { validFrom: '2025-07-04', parts: [part('B', null, 10_000_000)] }],
    years: [year(2025, 1000, null, null)],
  })
  assert.deepEqual(loanYearShares(l, 2025)?.parts.map((p) => p.interestCents), [300, 700])
  const same = loan({ ...l, splits: [{ validFrom: null, parts: [part('A', null, null)] }, { validFrom: '2025-07-04', parts: [part('A', null, 10_000_000)] }] })
  assert.equal(loanYearShares(same, 2025)?.approximate, false)
})

test('nach dem Verkauf ist alles privat oder nicht zugeordnet', () => {
  const l = loan({ splits: [{ validFrom: null, parts: [part('A', null, null)] }, { validFrom: '2025-01-01', parts: [] }], years: [year(2025, 700, 1, 0)] })
  assert.deepEqual(loanYearShares(l, 2025)?.parts, [{ propertyId: null, unitId: null, interestCents: 700, principalCents: 1, balanceCents: 0 }])
})

test('Aufteilung prüfen: Summe, Betrag, doppelte Teile und Stufen', () => {
  assert.equal(splitProblem(null, wholeSplit('A')), null)
  assert.match(splitProblem(null, [{ validFrom: null, parts: [part('A', null, 100)] }]) ?? '', /braucht Mietfuchs den Darlehensbetrag/)
  assert.match(splitProblem(100, [{ validFrom: null, parts: [part('A', null, 60), part('B', null, 41)] }]) ?? '', /1,01 €.*1,00 €.*0,01 €/)
  assert.equal(splitProblem(100, [{ validFrom: null, parts: [part('A', null, 60), part('B', null, 40)] }]), null)
  assert.match(splitProblem(100, [{ validFrom: null, parts: [part('A', 'u', 1), part('A', 'u', 1)] }]) ?? '', /zweimal/)
  assert.match(splitProblem(100, [{ validFrom: null, parts: [part('A', null, null), part('B', null, 1)] }]) ?? '', /bei jedem teil/i)
  assert.match(splitProblem(100, [...wholeSplit('A'), ...wholeSplit('B')]) ?? '', /von Anfang an/)
  assert.match(splitProblem(100, [{ validFrom: '2025-01-01', parts: [part('A', null, 1)] }]) ?? '', /erste Aufteilung/)
  assert.match(splitProblem(100, [{ validFrom: null, parts: [] }]) ?? '', /Zu welchem Objekt/)
})

test('Invariante: Die Teile ergeben samt Rest auf den Cent das Ganze, unabhängig von der Reihenfolge', () => {
  for (let seed = Number(process.env.INV_FROM ?? 1); seed <= Number(process.env.INV_TO ?? 400); seed++) {
    const rnd = makeRng(seed * 7919 + 3)
    const int = (n: number): number => Math.floor(rnd() * n)
    const amount = 1 + int(rnd() < 0.2 ? 100 : 90_000_000)
    const day = (): string => `${2022 + int(4)}-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
    const parts = (): LoanPart[] => {
      if (rnd() < 0.15) return [part('A', null, null)]
      if (rnd() < 0.1) return []
      let left = amount
      const out: LoanPart[] = []
      for (const [p, u] of [['A', null], ['A', 'a1'], ['B', 'b1'], ['B', 'b2'], ['C', null]] as [string, string | null][]) {
        if (left < 1 || rnd() < 0.3) continue
        const cents = rnd() < 0.2 ? left : 1 + int(left)
        out.push(part(p, u, cents))
        left -= cents
      }
      return out
    }
    const days = [...new Set(Array.from({ length: int(4) }, day))].sort()
    const a = day()
    const b = day()
    const l = loan({
      amountCents: amount, splits: [{ validFrom: null, parts: parts() }, ...days.map((d) => ({ validFrom: d, parts: parts() }))],
      paidOutOn: rnd() < 0.5 ? (a < b ? a : b) : null, endsOn: rnd() < 0.5 ? (a < b ? b : a) : null,
      years: [2021, 2022, 2023, 2024, 2025, 2026].map((y) => year(y, rnd() < 0.2 ? null : int(3_000_000), rnd() < 0.2 ? null : int(3_000_000), rnd() < 0.2 ? null : int(amount + 1))),
    })
    const shuffled = { ...l, splits: [...l.splits].reverse().map((s) => ({ ...s, parts: [...s.parts].reverse() })) }
    for (const y of l.years) {
      const r = loanYearShares(l, y.year)
      assert.ok(r)
      assert.deepEqual(loanYearShares(shuffled, y.year), r, `Startwert ${seed}`)
      for (const k of ['interestCents', 'principalCents', 'balanceCents'] as const) {
        const values: (number | null)[] = r.parts.map((p) => p[k])
        if (y[k] === null) assert.ok(values.every((v) => v === null), `Startwert ${seed}: fehlend bleibt fehlend`)
        else {
          assert.equal(values.reduce<number>((s, v) => s + (v ?? NaN), 0), y[k], `Startwert ${seed}, ${y.year}, ${k}`)
          assert.ok(values.every((v) => v !== null && v >= 0))
        }
      }
      assert.equal(new Set(r.parts.map((p) => (p.propertyId === null ? '' : partKey({ propertyId: p.propertyId, unitId: p.unitId })))).size, r.parts.length)
    }
    const d = day()
    const cents = int(5_000_000)
    assert.equal(sharesOnDay(l, d, cents).reduce((s, x) => s + x.cents, 0), cents, `Startwert ${seed}`)
  }
})

// ---------- Laufzeit und Zinsbindung (Schritt 6) ----------

type Span = Parameters<typeof openFixedRateEnd>[0]
const span = (over: Partial<Span> = {}): Span => ({ amountCents: null, paidOutOn: null, firstPaymentOn: null, endsOn: null, years: [], repayments: [], terms: [], ...over })
const balance = (year: number, balanceCents: number | null) => ({ year, interestCents: null, principalCents: null, balanceCents })
const payoff = (date: string) => ({ id: date, kind: 'payoff' as const, date, amountCents: 1, newLoanId: null })
const stage = (validFrom: string | null, fixedUntil: string | null) => ({ validFrom, rateMilli: null, paymentCents: null, repaymentKind: null, fixedUntil })

test('Laufzeit: Ende aus Eintrag, Ablösung oder Restschuld null, was zuerst kommt; gefragt wird nur für Jahre dazwischen', () => {
  assert.equal(loanEnd(span()), null)
  assert.equal(loanEnd(span({ endsOn: '2030-06-30', repayments: [payoff('2025-03-01')] })), '2025-03-01')
  // Steht danach noch eine Restschuld, war die Ablösung nicht ganz
  assert.equal(loanEnd(span({ repayments: [payoff('2025-03-01')], years: [balance(2025, 500)] })), null)
  assert.equal(loanEnd(span({ years: [balance(2024, 500), balance(2025, 0)] })), '2025-12-31')
  assert.equal(loanEnd(span({ years: [balance(2024, 0), balance(2025, 500)] })), null)
  // Bereitstellungszinsen im Jahr vor der Auszahlung
  assert.equal(loanEnd(span({ paidOutOn: '2026-02-01', years: [balance(2025, 0)] })), null)
  // Das eingetragene Ende gilt nicht, solange noch etwas geschuldet war: Restschuld laut Bank oder Ablösung erst nach über 31 Tagen
  assert.equal(loanEnd(span({ endsOn: '2023-06-30', repayments: [payoff('2023-07-31')] })), '2023-06-30')
  assert.equal(loanEnd(span({ endsOn: '2023-06-30', repayments: [payoff('2026-02-15')] })), '2026-02-15')
  assert.equal(loanEnd(span({ endsOn: '2023-06-30', years: [balance(2024, 500)] })), null)
  assert.equal(loanEnd(span({ endsOn: '2023-06-30', years: [balance(2024, 500), balance(2025, 0)] })), '2025-12-31')
  // Am 31.12. ausgezahlt: Für diesen einen Tag fragt niemand nach einem Auszug
  // Unter 1 € ist es ein Rundungsrest; ohne bekannte Rate gilt ein Viertel der Jahresleistung als letzte Rate
  assert.equal(loanEnd(span({ years: [balance(2025, 99)] })), '2025-12-31')
  assert.equal(loanEnd(span({ years: [balance(2025, 100)] })), null)
  const quarterly = (balanceCents: number) => span({ endsOn: '2025-12-31', years: [{ year: 2025, interestCents: 200_000, principalCents: 1_000_000, balanceCents }] })
  assert.deepEqual([loanEnd(quarterly(300_000)), loanEnd(quarterly(300_100))], ['2025-12-31', null])
  const existed = (paidOutOn: string) => [2022, 2023, 2024, 2025, 2026].filter((y) => loanExistedIn(span({ paidOutOn, endsOn: '2025-01-01' }), y))
  assert.deepEqual([existed('2023-12-30'), existed('2023-12-31')], [[2023, 2024, 2025], [2024, 2025]])
})

test('Zinsbindung: die jüngste Angabe; mit Anschluss, nach dem Ende des Darlehens oder ohne Angabe keine', () => {
  assert.equal(openFixedRateEnd(span()), null)
  assert.equal(openFixedRateEnd(span({ terms: [stage(null, '2027-10-31')] })), '2027-10-31')
  // Eine geänderte Rate mitten in der Bindung nimmt sie nicht weg, ein Anschluss danach schon
  assert.equal(openFixedRateEnd(span({ terms: [stage(null, '2027-10-31'), stage('2026-01-01', null)] })), '2027-10-31')
  assert.equal(openFixedRateEnd(span({ terms: [stage(null, '2027-10-31'), stage('2027-11-01', null)] })), null)
  assert.equal(openFixedRateEnd(span({ terms: [stage(null, '2027-10-31'), stage('2027-11-01', '2037-10-31')] })), '2037-10-31')
  assert.equal(openFixedRateEnd(span({ endsOn: '2027-10-31', terms: [stage(null, '2027-10-31')] })), null)
})
