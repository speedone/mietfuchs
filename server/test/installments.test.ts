// Ratenvereinbarung (#988): Vorschlag gleicher Raten, Stand je Rate und Verteilung der Raten auf die Monate eines
// Mietrückstands. Rein; Routen in api-ratenzahlung.test.ts, Tilgung in rentAllocation-stundung.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { equalRates, monthAfter } from '../../shared/installments.ts'
import { deferralParts, planStatus } from '../src/installments.ts'
import type { InstallmentPlan } from '../../shared/types.ts'

const plan = (over: Partial<InstallmentPlan> = {}): InstallmentPlan => ({
  id: 'r1', tenancyId: 't1', subject: 'settlement', designation: 'objekt:o1|2025', agreedOn: '2026-01-10', totalCents: 90000,
  rates: [{ dueOn: '2026-02-01', cents: 30000 }, { dueOn: '2026-03-01', cents: 30000 }, { dueOn: '2026-04-01', cents: 30000 }],
  acceleration: false, ...over,
})

test('Vorschlag: n gleiche Raten im Monatsabstand, Rest-Cent auf der letzten', () => {
  assert.deepEqual(equalRates(100000, 3, '2026-02-15'), [
    { dueOn: '2026-02-15', cents: 33333 }, { dueOn: '2026-03-15', cents: 33333 }, { dueOn: '2026-04-15', cents: 33334 },
  ])
})

test('Vorschlag: ein Tag am Monatsende rückt im kürzeren Monat auf dessen letzten Tag', () => {
  assert.deepEqual(equalRates(3000, 3, '2026-01-31').map((r) => r.dueOn), ['2026-01-31', '2026-02-28', '2026-03-31'])
  assert.equal(monthAfter('2028-01-31', 1), '2028-02-29')
})

test('Vorschlag: Summe immer gleich dem Betrag, keine Rate unter 1 Cent', () => {
  for (const [total, n] of [[1, 1], [7, 3], [100001, 12], [5, 5]] as const) {
    const rates = equalRates(total, n, '2026-05-01')
    assert.equal(rates.reduce((a, r) => a + r.cents, 0), total)
    assert.ok(rates.every((r) => r.cents >= 1))
  }
  assert.throws(() => equalRates(2, 3, '2026-05-01'))
})

test('Stand: Gezahltes der Reihe nach auf die Raten, überfällig ab dem Tag nach der Fälligkeit', () => {
  const s = planStatus(plan(), 40000, '2026-03-01')
  assert.deepEqual(s.rates.map((r) => [r.paidCents, r.state]), [[30000, 'paid'], [10000, 'partial'], [0, 'open']])
  assert.equal(s.overdueCents, 0)
  const later = planStatus(plan(), 40000, '2026-03-02')
  assert.deepEqual(later.rates.map((r) => r.state), ['paid', 'overdue', 'open'])
  assert.equal(later.overdueCents, 20000)
  assert.equal(later.openCents, 50000)
  assert.equal(later.paidCents, 40000)
})

test('Stand: mit Verfallklausel nennt er die erste überfällige Rate, ohne nicht', () => {
  assert.equal(planStatus(plan(), 0, '2026-02-02').lapsedOn, undefined)
  assert.equal(planStatus(plan({ acceleration: true }), 0, '2026-02-02').lapsedOn, '2026-02-01')
  assert.equal(planStatus(plan({ acceleration: true }), 30000, '2026-02-02').lapsedOn, undefined)
})

test('Stand: mehr gezahlt als vereinbart zählt höchstens den Betrag, weniger als 0 nie', () => {
  assert.equal(planStatus(plan(), 120000, '2026-05-01').paidCents, 90000)
  assert.equal(planStatus(plan(), -500, '2026-05-01').paidCents, 0)
})

test('Monate: Raten verteilen sich der Reihe nach auf die Monate, älteste zuerst', () => {
  const parts = deferralParts(plan({
    subject: 'arrears', totalCents: 120000, months: [{ month: '2025-11', cents: 80000 }, { month: '2025-12', cents: 40000 }],
    rates: [{ dueOn: '2026-02-03', cents: 50000 }, { dueOn: '2026-03-03', cents: 50000 }, { dueOn: '2026-04-03', cents: 20000 }],
  }))
  assert.deepEqual(parts, [
    { month: '2025-11', cents: 50000, dueOn: '2026-02-03' },
    { month: '2025-11', cents: 30000, dueOn: '2026-03-03' },
    { month: '2025-12', cents: 20000, dueOn: '2026-03-03' },
    { month: '2025-12', cents: 20000, dueOn: '2026-04-03' },
  ])
})

test('Offene Posten: vorgeschlagen wird die fällige Rate, sonst die nächste', async () => {
  const { withInstallments } = await import('../src/installments.ts')
  const c = { tenancyId: 't1', designation: 'objekt:o1|2025', payments: [] as { paymentId: string; date: string; cents: number }[] }
  // Erste Rate (01.02.) überfällig, zweite (01.03.) heute fällig: beide zusammen.
  assert.equal(withInstallments([c], [plan()], '2026-03-01')[0]?.installmentSuggestedCents, 60000)
  // Vor der ersten Fälligkeit: die erste Rate.
  assert.equal(withInstallments([c], [plan()], '2026-01-20')[0]?.installmentSuggestedCents, 30000)
  // Erste Rate zur Hälfte bezahlt, vor dem 01.03.: der Rest der ersten.
  const paid = { ...c, payments: [{ paymentId: 'x', date: '2026-01-15', cents: 10000 }] }
  assert.equal(withInstallments([paid], [plan()], '2026-02-10')[0]?.installmentSuggestedCents, 20000)
  // Alles bezahlt: nichts.
  const all = { ...c, payments: [{ paymentId: 'x', date: '2026-01-15', cents: 90000 }] }
  assert.equal(withInstallments([all], [plan()], '2026-02-10')[0]?.installmentSuggestedCents, 0)
})
