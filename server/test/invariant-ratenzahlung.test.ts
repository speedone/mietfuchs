// Invarianten der Ratenvereinbarung (#988) über zufällige Mietverhältnisse mit festem Startwert
// (server/testing/rentStock.ts): Die Raten ergeben den vereinbarten Betrag, kein Cent geht doppelt oder verloren, und
// gewöhnliche Mietzahlungen tilgen wie in `main` (fester Vergleichsstand server/testing/rentAllocationMain.ts), solange
// keine Vereinbarung sie betrifft. Durchsicht S6: Die Vereinbarungen nehmen den am Tag des Anlegens wirklich offenen
// Betrag, die Raten werden mitten im Monat fällig, und geprüft wird, was M1 (Stundung nach dem Tag), M2 (gezählt ab dem
// Anlegen) und S1 (Stand gedeckelt) verlangen. Mehr Startwerte mit INV_FROM/INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { equalRates, monthAfter } from '../../shared/installments.ts'
import type { InstallmentPlan } from '../../shared/types.ts'
import { deferralParts, deferredRentOf, paidTowardArrears, planStatus } from '../src/installments.ts'
import { allocateRentPayments, monthCoverage, type AllocationPayment, type AllocationSlice, type AllocationTenancy } from '../src/rentAllocation.ts'
import { compareText } from '../src/apportion.ts'
import { allocateRentPayments as allocateOnMain } from '../testing/rentAllocationMain.ts'
import { makeRng, monthsBetween, randomRentStock } from '../testing/rentStock.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 300)
const seeds = (): number[] => Array.from({ length: TO - FROM + 1 }, (_, k) => FROM + k)

const sumOf = (slices: readonly AllocationSlice[], paymentId: string): number =>
  slices.filter((s) => s.paymentId === paymentId).reduce((a, s) => a + s.cents, 0)
const ofPayment = (slices: readonly AllocationSlice[], paymentId: string) =>
  slices.filter((s) => s.paymentId === paymentId).map((s) => ({ month: s.month, component: s.component, cents: s.cents }))
const total = (x: Record<string, number>): number => Object.values(x).reduce((a, b) => a + b, 0)

// Offen je Monat (alle Bestandteile) nach den Teilen mit `paidOn` vor bzw. bis `until`.
function openByMonth(t: AllocationTenancy, slices: readonly AllocationSlice[], months: readonly string[], until: string): Map<string, number> {
  return new Map(monthCoverage(t, slices, months, until).map((c) => [c.month, Math.max(0, total(c.soll) - total(c.paid))]))
}
const dayBefore = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)

// Eine Vereinbarung, angelegt am Tag einer Zahlung, über ein bis drei Monate, die an diesem Tag offen sind (Betrag höchstens
// das Offene), gedruckt bis 20 Tage früher, in ein bis zwölf Raten mit einem Tag mitten im Monat.
function randomPlan(rnd: () => number, tenancy: AllocationTenancy & { id: string }, payments: readonly AllocationPayment[], createdOn: string): InstallmentPlan | null {
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const candidates = monthsBetween(tenancy.start.slice(0, 7), dayBefore(`${createdOn.slice(0, 7)}-01`).slice(0, 7))
  if (candidates.length === 0) return null
  const open = openByMonth(tenancy, allocateOnMain(tenancy, payments), candidates, dayBefore(createdOn))
  const withOpen = candidates.filter((m) => (open.get(m) ?? 0) > 0)
  if (withOpen.length === 0) return null
  const picked = [...new Set(Array.from({ length: int(1, 3) }, () => withOpen[int(0, withOpen.length - 1)] ?? ''))].filter((m) => m !== '').sort()
  const months = picked.map((month) => ({ month, cents: int(1, open.get(month) ?? 1) }))
  const totalCents = months.reduce((a, m) => a + m.cents, 0)
  const count = Math.min(int(1, 12), totalCents)
  const firstDue = monthAfter(createdOn, int(0, 2)).slice(0, 8) + String(int(2, 27)).padStart(2, '0')
  const rates = equalRates(totalCents, count, compareText(firstDue, createdOn) < 0 ? createdOn : firstDue)
  let agreedOn = createdOn
  if (rnd() < 0.5) for (let k = int(1, 20); k > 0; k--) agreedOn = dayBefore(agreedOn)
  return { id: 'p', tenancyId: tenancy.id, subject: 'arrears', agreedOn, createdOn, totalCents, rates, months, acceleration: rnd() < 0.5 }
}

function caseOf(seed: number) {
  const rnd = makeRng(seed)
  const { tenancy, payments } = randomRentStock(rnd)
  const createdOn = payments[Math.floor(rnd() * payments.length)]?.date ?? tenancy.start
  const plan = randomPlan(rnd, tenancy, payments, createdOn)
  return { rnd, tenancy, payments, plan }
}

test('Ratenvereinbarung: Raten und Teile ergeben den Betrag, je Monat genau den vereinbarten', () => {
  for (const seed of seeds()) {
    const { rnd, plan } = caseOf(seed)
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

test('Ratenvereinbarung: jede Zahlung wird ganz verteilt, Zahlungen vor dem Anlegen tilgen wie in main', () => {
  for (const seed of seeds()) {
    const { tenancy, payments, plan } = caseOf(seed)
    if (!plan) continue
    const main = allocateOnMain(tenancy, payments)
    const after = allocateRentPayments({ ...tenancy, deferredRent: deferredRentOf([plan], tenancy.id) }, payments)
    for (const p of payments) {
      assert.equal(sumOf(after, p.id), sumOf(main, p.id), `Startwert ${seed}, Zahlung ${p.id}`)
      if (p.date < plan.createdOn) assert.deepEqual(ofPayment(after, p.id), ofPayment(main, p.id), `Startwert ${seed}, Zahlung ${p.id} vor dem Anlegen`)
    }
  }
})

test('Ratenvereinbarung: ohne Vereinbarung oder nach der letzten Zahlung angelegt tilgt alles wie in main', () => {
  for (const seed of seeds()) {
    const { rnd, tenancy, payments } = caseOf(seed)
    const main = allocateOnMain(tenancy, payments)
    assert.deepEqual(allocateRentPayments(tenancy, payments), main, `Startwert ${seed}, ohne Liste`)
    assert.deepEqual(allocateRentPayments({ ...tenancy, deferredRent: [] }, payments), main, `Startwert ${seed}, leere Liste`)
    const last = payments.map((p) => p.date).sort().at(-1)
    if (!last) continue
    const plan = randomPlan(rnd, tenancy, payments, monthAfter(last, 1))
    if (!plan) continue
    assert.deepEqual(allocateRentPayments({ ...tenancy, deferredRent: deferredRentOf([plan], tenancy.id) }, payments), main, `Startwert ${seed}, nach der letzten Zahlung`)
  }
})

// M1: Tilgt eine Zahlung ohne Bestimmung von einem Monat der Vereinbarung mehr als das an ihrem Tag Fällige, ist danach
// jede fällige Forderung bis zu ihrem Monat getilgt (§ 366 Abs. 2 BGB: die fällige zuerst). Gerechnet mit dem Teil der
// Zahlungen bis einschließlich dieser (die Tilgung ist der Reihe nach, ein späterer ändert nichts an einem früheren).
test('Ratenvereinbarung: eine Zahlung tilgt Gestundetes erst, wenn am Tag nichts Fälliges mehr offen ist', () => {
  let checked = 0
  for (const seed of seeds()) {
    const { tenancy, payments, plan } = caseOf(seed)
    if (!plan) continue
    const t = { ...tenancy, deferredRent: deferredRentOf([plan], tenancy.id) }
    const parts = deferralParts(plan)
    const ordered = [...payments].sort((a, b) => compareText(a.date, b.date) || Number(b.amountCents < 0) - Number(a.amountCents < 0) || compareText(a.id, b.id))
    for (const [i, p] of ordered.entries()) {
      if (p.amountCents <= 0 || p.designatedMonth || p.date < plan.createdOn) continue
      const upTo = ordered.slice(0, i + 1)
      const slices = allocateRentPayments(t, upTo)
      const months = monthsBetween(tenancy.start.slice(0, 7), p.date.slice(0, 7)).filter((m) => tenancy.end === null || m <= tenancy.end.slice(0, 7))
      const covered = new Map(monthCoverage(t, slices, monthsBetween(tenancy.start.slice(0, 7), plan.rates.at(-1)?.dueOn.slice(0, 7) ?? p.date.slice(0, 7)), '9999-12-31').map((c) => [c.month, c]))
      const heldOn = (m: string): number => parts.filter((x) => x.month === m && compareText(x.dueOn, p.date) > 0).reduce((a, x) => a + x.cents, 0)
      const intoHeld = (plan.months ?? []).some((m) => {
        const c = covered.get(m.month)
        return c !== undefined && sumOf(slices.filter((s) => s.month === m.month), p.id) > 0 && total(c.paid) > total(c.soll) - heldOn(m.month)
      })
      if (!intoHeld) continue
      checked++
      for (const m of months) {
        const c = covered.get(m)
        if (!c) continue
        const open = total(c.soll) - total(c.paid)
        assert.ok(open <= heldOn(m), `Startwert ${seed}, Zahlung ${p.id} am ${p.date}: ${m} hat ${open} offen, gestundet nur ${heldOn(m)}`)
      }
    }
  }
  assert.ok(checked > 0, 'kein Fall, in dem eine Zahlung Gestundetes tilgt')
})

// M2: Auf die Vereinbarung zählt je Monat höchstens, um wie viel der Monat seit dem Anlegen weniger offen ist; was vor dem
// Anlegen gezahlt war, steckt schon im Betrag der Vereinbarung. S1: Der Stand verlangt nie mehr, als offen ist, und ohne
// offenen Betrag gibt es keinen Verfall.
test('Ratenvereinbarung: gezahlt wird nur gezählt, was seit dem Anlegen getilgt ist; offen höchstens das wirklich Offene', () => {
  for (const seed of seeds()) {
    const { rnd, tenancy, payments, plan } = caseOf(seed)
    if (!plan) continue
    const t = { ...tenancy, deferredRent: deferredRentOf([plan], tenancy.id) }
    const slices = allocateRentPayments(t, payments)
    const last = payments.map((p) => p.date).sort().at(-1) ?? plan.createdOn
    const today = compareText(last, plan.createdOn) > 0 && rnd() < 0.7 ? last : monthAfter(plan.createdOn, 3)
    const months = (plan.months ?? []).map((m) => m.month)
    const before = openByMonth(t, slices, months, dayBefore(plan.createdOn))
    const now = openByMonth(t, slices, months, today)
    for (const m of plan.months ?? []) {
      const paid = paidTowardArrears({ createdOn: plan.createdOn, months: [m] }, slices, today)
      assert.ok(paid <= Math.max(0, (before.get(m.month) ?? 0) - (now.get(m.month) ?? 0)), `Startwert ${seed}, ${m.month}: ${paid} gezählt`)
    }
    const limit = (plan.months ?? []).reduce((a, m) => a + Math.min(m.cents, now.get(m.month) ?? 0), 0)
    const status = planStatus(plan, paidTowardArrears(plan, slices, today), today, limit)
    assert.ok(status.openCents <= limit, `Startwert ${seed}: offen ${status.openCents}, wirklich ${limit}`)
    assert.ok(status.overdueCents <= status.openCents, `Startwert ${seed}`)
    if (status.openCents === 0) assert.equal(status.lapsedOn, undefined, `Startwert ${seed}`)
  }
})
