// Ratenvereinbarung über einen Mietrückstand (#988): Die Stundung in der Tilgung (`deferredRent`, rentAllocation.ts).
// Beispielfälle; der Vergleich gegen die Tilgung ohne Vereinbarung über Zufallsbestände steht in
// invariant-ratenzahlung.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allocateRentPayments, type AllocationSlice, type DeferredRent } from '../src/rentAllocation.ts'
import { rentPayment, rentTenancy } from '../testing/rentStock.ts'

// 600 € Kaltmiete und 200 € Vorauszahlung ab November 2025. November offen; am 20.12. vereinbart: November in zwei
// Raten zu je 400 € am 15.01. und 15.02.2026.
const deferral: DeferredRent = { agreedOn: '2025-12-20', parts: [{ month: '2025-11', cents: 40000, dueOn: '2026-01-15' }, { month: '2025-11', cents: 40000, dueOn: '2026-02-15' }] }
const tenancy = (over: Parameters<typeof rentTenancy>[0] = {}) => rentTenancy({
  start: '2025-11-01',
  baseRents: [{ from: '2025-11', monthlyCents: 60000 }],
  prepayments: [{ from: '2025-11', monthlyCents: 20000 }],
  deferredRent: [deferral],
  ...over,
})
const byMonth = (slices: readonly AllocationSlice[], paymentId: string): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const s of slices) if (s.paymentId === paymentId) out[s.month ?? '-'] = (out[s.month ?? '-'] ?? 0) + s.cents
  return out
}

test('Stundung: die Dezembermiete nach der Vereinbarung tilgt den Dezember, nicht den gestundeten November', () => {
  const slices = allocateRentPayments(tenancy(), [rentPayment('dez', '2025-12-22', 80000)])
  assert.deepEqual(byMonth(slices, 'dez'), { '2025-12': 80000 })
})

test('Stundung: ohne Vereinbarung tilgt dieselbe Zahlung wie bisher (Vorauszahlungen zuerst, dann der älteste Monat)', () => {
  const slices = allocateRentPayments(tenancy({ deferredRent: [] }), [rentPayment('dez', '2025-12-22', 80000)])
  assert.deepEqual(byMonth(slices, 'dez'), { '2025-11': 60000, '2025-12': 20000 })
})

test('Stundung: eine Zahlung vor dem Tag der Vereinbarung tilgt wie bisher', () => {
  const slices = allocateRentPayments(tenancy(), [rentPayment('dez', '2025-12-19', 80000)])
  assert.deepEqual(byMonth(slices, 'dez'), { '2025-11': 60000, '2025-12': 20000 })
})

test('Stundung: Miete und erste Rate zusammen im Januar tilgen Januar und die fällige Hälfte des Novembers', () => {
  const slices = allocateRentPayments(tenancy(), [rentPayment('dez', '2025-12-22', 80000), rentPayment('jan', '2026-01-05', 120000)])
  assert.deepEqual(byMonth(slices, 'jan'), { '2025-11': 40000, '2026-01': 80000 })
})

test('Stundung: nur die Miete im Januar geht zuerst an die fällige Rate (älter), der Januar bleibt halb offen', () => {
  const slices = allocateRentPayments(tenancy(), [rentPayment('dez', '2025-12-22', 80000), rentPayment('jan', '2026-01-05', 80000)])
  assert.deepEqual(byMonth(slices, 'jan'), { '2025-11': 40000, '2026-01': 40000 })
})

test('Stundung: mehr als die Dezembermiete im Dezember geht an die Rate des Januar vor die Januarmiete', () => {
  const slices = allocateRentPayments(tenancy(), [rentPayment('dez', '2025-12-22', 140000)])
  assert.deepEqual(byMonth(slices, 'dez'), { '2025-12': 80000, '2025-11': 40000, '2026-01': 20000 })
})

test('Stundung: eine Zahlung mit Monat November tilgt den November auch während der Stundung (§ 366 Abs. 1 BGB)', () => {
  const slices = allocateRentPayments(tenancy(), [rentPayment('nov', '2025-12-22', 80000, { designatedMonth: '2025-11' })])
  assert.deepEqual(byMonth(slices, 'nov'), { '2025-11': 80000 })
})

test('Stundung: nach dem Auszug tilgt eine Zahlung die gestundeten Raten statt ohne Forderung zu bleiben', () => {
  const slices = allocateRentPayments(tenancy({ end: '2025-12-31' }), [rentPayment('dez', '2025-12-22', 80000), rentPayment('rate', '2026-01-03', 80000)])
  assert.deepEqual(byMonth(slices, 'rate'), { '2025-11': 80000 })
})

test('Stundung: Summe der Teile je Zahlung bleibt ihr Betrag', () => {
  const payments = [rentPayment('a', '2025-12-22', 140000), rentPayment('b', '2026-01-02', 33333), rentPayment('c', '2026-02-20', 99999)]
  const slices = allocateRentPayments(tenancy(), payments)
  for (const p of payments) assert.equal(slices.filter((s) => s.paymentId === p.id).reduce((a, s) => a + s.cents, 0), p.amountCents, p.id)
})
