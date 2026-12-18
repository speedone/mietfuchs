// Invarianten der Ratenvereinbarung (#988) über zufällige Mietverhältnisse mit festem Startwert
// (server/testing/rentStock.ts): Die Raten ergeben den vereinbarten Betrag, kein Cent geht doppelt oder verloren, und
// gewöhnliche Mietzahlungen tilgen wie in `main`, solange keine Vereinbarung sie betrifft. Mehr Startwerte mit
// INV_FROM/INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { equalRates, monthAfter } from '../../shared/installments.ts'
import type { InstallmentPlan } from '../../shared/types.ts'
import { deferralParts, deferredRentOf, planStatus } from '../src/installments.ts'
import { allocateRentPayments, type AllocationSlice } from '../src/rentAllocation.ts'
import { makeRng, monthsBetween, randomRentStock } from '../testing/rentStock.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 300)
const seeds = (): number[] => Array.from({ length: TO - FROM + 1 }, (_, k) => FROM + k)

const sumOf = (slices: readonly AllocationSlice[], paymentId: string): number =>
  slices.filter((s) => s.paymentId === paymentId).reduce((a, s) => a + s.cents, 0)
const ofPayment = (slices: readonly AllocationSlice[], paymentId: string) =>
  slices.filter((s) => s.paymentId === paymentId).map((s) => ({ month: s.month, component: s.component, cents: s.cents }))

// Eine Vereinbarung über ein bis drei Monate des Mietverhältnisses vor dem Tag der Vereinbarung, in ein bis zwölf Raten.
function randomPlan(rnd: () => number, tenancyId: string, start: string, agreedOn: string): InstallmentPlan | null {
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const candidates = monthsBetween(start.slice(0, 7), agreedOn.slice(0, 7))
  if (candidates.length === 0) return null
  const picked = [...new Set(Array.from({ length: int(1, 3) }, () => candidates[int(0, candidates.length - 1)] ?? candidates[0] ?? ''))].sort()
  const months = picked.map((month) => ({ month, cents: int(1, 120000) }))
  const totalCents = months.reduce((a, m) => a + m.cents, 0)
  const count = Math.min(int(1, 12), totalCents)
  const rates = equalRates(totalCents, count, monthAfter(agreedOn, int(0, 2)))
  return { id: 'p', tenancyId, subject: 'arrears', agreedOn, totalCents, rates, months, acceleration: false }
}

test('Ratenvereinbarung: Raten und Teile ergeben den Betrag, je Monat genau den vereinbarten', () => {
  for (const seed of seeds()) {
    const rnd = makeRng(seed)
    const { tenancy, payments } = randomRentStock(rnd)
    const agreedOn = payments[Math.floor(rnd() * payments.length)]?.date ?? tenancy.start
    const plan = randomPlan(rnd, tenancy.id, tenancy.start, agreedOn)
    if (!plan) continue
    assert.equal(plan.rates.reduce((a, r) => a + r.cents, 0), plan.totalCents, `Startwert ${seed}`)
    const parts = deferralParts(plan)
    assert.equal(parts.reduce((a, p) => a + p.cents, 0), plan.totalCents, `Startwert ${seed}`)
    for (const m of plan.months ?? []) assert.equal(parts.filter((p) => p.month === m.month).reduce((a, p) => a + p.cents, 0), m.cents, `Startwert ${seed} ${m.month}`)
    for (const p of parts) assert.ok(p.cents > 0, `Startwert ${seed}`)
    const status = planStatus(plan, Math.floor(rnd() * (plan.totalCents + 2000)), '2030-01-01')
    assert.equal(status.rates.reduce((a, r) => a + r.paidCents, 0), status.paidCents, `Startwert ${seed}`)
    assert.equal(status.paidCents + status.openCents, plan.totalCents, `Startwert ${seed}`)
  }
})

test('Ratenvereinbarung: jede Zahlung wird ganz verteilt, Zahlungen vor dem Tag der Vereinbarung tilgen wie ohne', () => {
  for (const seed of seeds()) {
    const rnd = makeRng(seed)
    const { tenancy, payments } = randomRentStock(rnd)
    const agreedOn = payments[Math.floor(rnd() * payments.length)]?.date ?? tenancy.start
    const plan = randomPlan(rnd, tenancy.id, tenancy.start, agreedOn)
    if (!plan) continue
    const before = allocateRentPayments(tenancy, payments)
    const after = allocateRentPayments({ ...tenancy, deferredRent: deferredRentOf([plan], tenancy.id) }, payments)
    for (const p of payments) {
      assert.equal(sumOf(after, p.id), sumOf(before, p.id), `Startwert ${seed}, Zahlung ${p.id}`)
      if (p.date < agreedOn) assert.deepEqual(ofPayment(after, p.id), ofPayment(before, p.id), `Startwert ${seed}, Zahlung ${p.id} vor der Vereinbarung`)
    }
  }
})

test('Ratenvereinbarung: ohne Vereinbarung oder nach der letzten Zahlung vereinbart tilgt alles wie in main', () => {
  for (const seed of seeds()) {
    const rnd = makeRng(seed)
    const { tenancy, payments } = randomRentStock(rnd)
    const main = allocateRentPayments(tenancy, payments)
    assert.deepEqual(allocateRentPayments({ ...tenancy, deferredRent: [] }, payments), main, `Startwert ${seed}, leere Liste`)
    const last = payments.map((p) => p.date).sort().at(-1)
    if (!last) continue
    const later = monthAfter(last, 1)
    const plan = randomPlan(rnd, tenancy.id, tenancy.start, later)
    if (!plan) continue
    assert.deepEqual(allocateRentPayments({ ...tenancy, deferredRent: deferredRentOf([plan], tenancy.id) }, payments), main, `Startwert ${seed}, nach der letzten Zahlung`)
  }
})
