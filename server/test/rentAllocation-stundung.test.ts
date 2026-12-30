// Ratenvereinbarung über einen Mietrückstand (#988): Die Stundung in der Tilgung (`deferredRent`, rentAllocation.ts).
// Beispielfälle; der Vergleich gegen die Tilgung ohne Vereinbarung über Zufallsbestände steht in
// invariant-ratenzahlung.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allocateRentPayments, type AllocationSlice, type DeferredRent } from '../src/rentAllocation.ts'
import { rentPayment, rentTenancy } from '../testing/rentStock.ts'

// 600 € Kaltmiete und 200 € Vorauszahlung ab November 2025. November offen; am 20.12. vereinbart: November in zwei
// Raten zu je 400 € am 15.01. und 15.02.2026.
const deferral: DeferredRent = { from: '2025-12-20', parts: [{ month: '2025-11', cents: 40000, dueOn: '2026-01-15' }, { month: '2025-11', cents: 40000, dueOn: '2026-02-15' }] }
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

// Durchsicht M1: Eine Rate ist erst an ihrem Tag fällig, nicht ab dem Ersten ihres Monats.
test('Stundung: am 08.01. ohne Bestimmung gezahlte 800 € tilgen ganz den Januar; die Rate vom 15.01. ist noch nicht fällig (§ 366 Abs. 2 BGB)', () => {
  const slices = allocateRentPayments(tenancy(), [rentPayment('dez', '2025-12-22', 80000), rentPayment('jan', '2026-01-08', 80000)])
  assert.deepEqual(byMonth(slices, 'jan'), { '2026-01': 80000 })
})

test('Stundung: am Fälligkeitstag der Rate geht die Zahlung zuerst an sie (älter), danach an den Januar', () => {
  const slices = allocateRentPayments(tenancy(), [rentPayment('dez', '2025-12-22', 80000), rentPayment('jan', '2026-01-15', 80000)])
  assert.deepEqual(byMonth(slices, 'jan'), { '2025-11': 40000, '2026-01': 40000 })
})

test('Stundung: was am 08.01. über den Januar hinausgeht, tilgt die Rate vom 15.01., danach im Februar die Rate (älter) vor der Februarmiete', () => {
  const slices = allocateRentPayments(tenancy(), [rentPayment('dez', '2025-12-22', 80000), rentPayment('jan', '2026-01-08', 130000)])
  assert.deepEqual(byMonth(slices, 'jan'), { '2026-01': 80000, '2025-11': 50000 })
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

// Durchsicht S7: zwei Vereinbarungen mit Raten an denselben Tagen (November und Dezember je in zwei Raten zu 400 € am
// 15.01. und 15.02.). Jede Rate ist an ihrem Tag fällig; unter fälligen geht der ältere Monat vor.
const december: DeferredRent = { from: '2026-01-02', parts: [{ month: '2025-12', cents: 40000, dueOn: '2026-01-15' }, { month: '2025-12', cents: 40000, dueOn: '2026-02-15' }] }
test('Stundung, zwei Vereinbarungen: am 20.01. erst die fälligen Raten, älterer Monat zuerst, dann der Januar', () => {
  const slices = allocateRentPayments(tenancy({ deferredRent: [deferral, december] }), [rentPayment('jan', '2026-01-20', 160000)])
  assert.deepEqual(byMonth(slices, 'jan'), { '2025-11': 40000, '2025-12': 40000, '2026-01': 80000 })
})

test('Stundung, zwei Vereinbarungen: am 08.01. erst der Januar, dann beide Raten vom 15.01.; die vom 15.02. bleiben gestundet', () => {
  const slices = allocateRentPayments(tenancy({ deferredRent: [deferral, december] }), [rentPayment('jan', '2026-01-08', 160000), rentPayment('feb', '2026-02-03', 80000)])
  assert.deepEqual(byMonth(slices, 'jan'), { '2026-01': 80000, '2025-11': 40000, '2025-12': 40000 })
  assert.deepEqual(byMonth(slices, 'feb'), { '2026-02': 80000 })
})

test('Stundung: eine Zahlung am Tag des Anlegens gilt als vor der Vereinbarung, sie steckt im vereinbarten Betrag (Gegenprüfung)', () => {
  const slices = allocateRentPayments(tenancy(), [rentPayment('dez', '2025-12-20', 80000)])
  assert.deepEqual(byMonth(slices, 'dez'), { '2025-11': 60000, '2025-12': 20000 })
})

// #1532 (aus der Durchsicht von #1552): Eine Rückgabe, die den gestundeten Monat nennt, nimmt dessen Zahlung zurück und nicht
// die jüngste Miete. Von Hand: 800 € Miete ab März 2026, im April nur 500 €; am 02.05. die übrigen 300 € in Raten zu 50 €,
// 100 € und 150 € vereinbart (15.06., 15.07., 17.08.). Mieten Mai bis August pünktlich, die Raten vom 15.06. und 15.07. gezahlt;
// die 500 € für April gehen am 20.06. zurück und kommen am 02.07. neu. Im April liegen dann 500 + 50 + 100 = 650 €, offen
// sind nur die gestundeten 150 €; jeder andere Monat ist bezahlt. Vorher nahm die Rückgabe die Junimiete zurück.
test('#1532, Stundung: die Rückgabe der Aprilzahlung trifft den April, nicht die Junimiete; offen bleibt nur das Gestundete', () => {
  const t = rentTenancy({
    start: '2026-03-01', baseRents: [{ from: '2026-03', monthlyCents: 80000 }], prepayments: [],
    deferredRent: [{ from: '2026-05-02', parts: [{ month: '2026-04', cents: 5000, dueOn: '2026-06-15' }, { month: '2026-04', cents: 10000, dueOn: '2026-07-15' }, { month: '2026-04', cents: 15000, dueOn: '2026-08-17' }] }],
  })
  const payments = [
    rentPayment('m03', '2026-03-03', 80000, { designatedMonth: '2026-03' }), rentPayment('m04', '2026-04-03', 50000, { designatedMonth: '2026-04' }),
    rentPayment('m05', '2026-05-04', 80000, { designatedMonth: '2026-05' }), rentPayment('m06', '2026-06-03', 80000, { designatedMonth: '2026-06' }), rentPayment('r1', '2026-06-15', 5000),
    rentPayment('rl', '2026-06-20', -50000, { designatedMonth: '2026-04' }), rentPayment('neu', '2026-07-02', 50000, { designatedMonth: '2026-04' }),
    rentPayment('m07', '2026-07-03', 80000), rentPayment('r2', '2026-07-15', 10000), rentPayment('m08', '2026-08-03', 80000),
  ]
  const slices = allocateRentPayments(t, payments)
  assert.deepEqual(byMonth(slices, 'rl'), { '2026-04': -50000 })
  const paid = (month: string): number => slices.filter((s) => s.month === month).reduce((a, s) => a + s.cents, 0)
  assert.deepEqual(['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'].map(paid), [80000, 65000, 80000, 80000, 80000, 80000])
  // Ohne Monat an der Rückgabe wie bisher: Sie nimmt die jüngsten Zuordnungen, die Rate und die Junimiete
  const unnamed = allocateRentPayments(t, payments.map((p) => (p.id === 'rl' ? rentPayment('rl', p.date, p.amountCents) : p)))
  assert.deepEqual(byMonth(unnamed, 'rl'), { '2026-04': -5000, '2026-06': -45000 })
})
