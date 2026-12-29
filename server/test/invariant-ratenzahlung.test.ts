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
import { deferralParts, deferredRentOf, planStatus, planViews } from '../src/installments.ts'
import { rentOpenByMonth, rentSlicesOf, rentStatement, trackedTenancyOf } from '../src/calc.ts'
import { snapshotOf, type SnapshotTenancy } from '../src/snapshot.ts'
import { allocateRentPayments, monthCoverage, type AllocationPayment, type AllocationSlice, type AllocationTenancy } from '../src/rentAllocation.ts'
import { compareText } from '../src/apportion.ts'
import { allocateRentPayments as allocateOnMain } from '../testing/rentAllocationMain.ts'
import { monthsBetween, randomRentStock } from '../testing/rentStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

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

// Eine Vereinbarung, angelegt am Tag einer Zahlung, über ein bis drei Monate, die an diesem Tag nach seinen Zahlungen offen
// sind (Betrag höchstens das Offene; eine Zahlung vom Tag des Anlegens steckt darin), gedruckt bis 20 Tage früher, in ein
// bis zwölf Raten mit einem Tag mitten im Monat.
function randomPlan(rnd: () => number, tenancy: AllocationTenancy & { id: string }, payments: readonly AllocationPayment[], createdOn: string): InstallmentPlan | null {
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const candidates = monthsBetween(tenancy.start.slice(0, 7), dayBefore(`${createdOn.slice(0, 7)}-01`).slice(0, 7))
  if (candidates.length === 0) return null
  const open = openByMonth(tenancy, allocateOnMain(tenancy, payments), candidates, createdOn)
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

test('Ratenvereinbarung: jede Zahlung wird ganz verteilt, Zahlungen bis zum Tag des Anlegens tilgen wie in main', () => {
  for (const seed of seeds()) {
    const { tenancy, payments, plan } = caseOf(seed)
    if (!plan) continue
    const main = allocateOnMain(tenancy, payments)
    const after = allocateRentPayments({ ...tenancy, deferredRent: deferredRentOf([plan], tenancy.id) }, payments)
    for (const p of payments) {
      assert.equal(sumOf(after, p.id), sumOf(main, p.id), `Startwert ${seed}, Zahlung ${p.id}`)
      if (p.date <= plan.createdOn) assert.deepEqual(ofPayment(after, p.id), ofPayment(main, p.id), `Startwert ${seed}, Zahlung ${p.id} bis zum Tag des Anlegens`)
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
      if (p.amountCents <= 0 || p.designatedMonth || p.date <= plan.createdOn) continue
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

// Gegenprüfung nach der Durchsicht (M2, S1): Gezahlt auf die Vereinbarung ist der vereinbarte Betrag minus dem heute noch
// Offenen, also zählt keine Zahlung doppelt. Fenster und Mietkonto sagen dasselbe: Was das Fenster überfällig nennt, ist
// der Rückstand der Monate der Vereinbarung im Mietkonto. Die Vereinbarung nimmt die Monate, die das Mietkonto am Tag des
// Anlegens nach dessen Zahlungen offen nennt, ganz; dazu manchmal eine Zahlung, die am, vor oder nach diesem Tag liegt,
// aber erst nach dem Anlegen eingetragen ist. Gerechnet mit calc.ts wie die Routen.
const unitOf = (t: SnapshotTenancy) => ({ id: t.unitId, name: 'EG', areaM2: 50, participates: true })
test('Ratenvereinbarung: Fenster gleich Mietkonto für Zahlungen am, vor und nach dem Tag des Anlegens', () => {
  let compared = 0
  let withOverdue = 0
  for (const seed of seeds()) {
    const rnd = makeRng(seed)
    const { tenancy, payments: stockPayments } = randomRentStock(rnd)
    const createdOn = stockPayments[Math.floor(rnd() * stockPayments.length)]?.date
    if (!createdOn) continue
    const payments = [...stockPayments]
    const snap = (t: SnapshotTenancy, list: readonly AllocationPayment[], asOf: string) =>
      snapshotOf({ units: [unitOf(t)], tenancies: [t], costItems: [], meters: [], readings: [], payments: list.map((p) => ({ ...p, tenancyId: t.id })), closedSettlements: [] }, Number(asOf.slice(0, 4)))
    const atCreation = rentOpenByMonth(snap(tenancy, payments, createdOn), tenancy.id, { asOf: createdOn })
    const months = [...atCreation].filter(([m, c]) => c > 0 && compareText(m, createdOn.slice(0, 7)) < 0).sort(([a], [b]) => compareText(a, b)).slice(-3).map(([month, cents]) => ({ month, cents }))
    const totalCents = months.reduce((a, m) => a + m.cents, 0)
    if (totalCents === 0) continue
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    const firstDue = monthAfter(createdOn, int(0, 2)).slice(0, 8) + String(int(2, 27)).padStart(2, '0')
    const rates = equalRates(totalCents, Math.min(int(1, 12), totalCents), compareText(firstDue, createdOn) < 0 ? createdOn : firstDue)
    const plan: InstallmentPlan = { id: 'p', tenancyId: tenancy.id, subject: 'arrears', agreedOn: rnd() < 0.5 ? dayBefore(createdOn) : createdOn, createdOn, totalCents, rates, months, acceleration: false }
    // Nachgetragen: eine Zahlung am, vor oder nach dem Tag des Anlegens, erst nach dem Anlegen erfasst.
    if (rnd() < 0.5) {
      const shift = int(-1, 1)
      const day = shift === 0 ? createdOn : shift < 0 ? dayBefore(createdOn) : monthAfter(createdOn, 0).slice(0, 8) + String(Math.min(28, Number(createdOn.slice(8, 10)) + 1)).padStart(2, '0')
      payments.push({ id: 'nachgetragen', date: day, amountCents: int(1, totalCents) })
    }
    const t: SnapshotTenancy = { ...tenancy, deferredRent: deferredRentOf([plan], tenancy.id) }
    const slices = allocateRentPayments(t, payments)
    const lastRate = plan.rates.at(-1)?.dueOn ?? createdOn
    for (const today of [createdOn, plan.rates[0]?.dueOn ?? createdOn, monthAfter(plan.rates[0]?.dueOn ?? createdOn, 0).slice(0, 8) + '28', monthAfter(lastRate, 1)]) {
      if (compareText(today, createdOn) < 0) continue
      const s = snap(t, payments, today)
      const open = rentOpenByMonth(s, t.id, { asOf: today })
      const [view] = planViews([plan], { today, claims: [], slicesOf: () => slices, openOf: () => open, names: () => ({ tenantName: 'M', unitName: 'EG' }) })
      if (!view) continue
      const statement = rentStatement(s, t.id, { asOf: today })
      const arrears = (statement?.open ?? []).filter((m) => months.some((x) => x.month === m.month)).reduce((a, m) => a + m.openCents, 0)
      const at = `Startwert ${seed}, angelegt ${createdOn}, heute ${today}`
      // Bekannter Fehler (#1552): Nimmt eine Rückgabe nach dem Anlegen eine frühere Zahlung auf einen dieser Monate zurück, ist dort
      // mehr offen als vereinbart. Das Mehr steht nur im Mietkonto, und gezahlte Raten zählen in der Vereinbarung wieder als offen
      // (`openLimitOf`). Geprüft ist dann nur, dass sie nicht mehr überfällig nennt als das Mietkonto.
      const reopened = months.some((m) => (open.get(m.month) ?? 0) > m.cents && slices.some((x) => x.month === m.month && x.cents < 0 && compareText(x.paidOn, createdOn) > 0))
      if (reopened) {
        assert.ok(view.overdueCents <= arrears, `${at}: Fenster ${view.overdueCents} überfällig, Mietkonto nur ${arrears} Rückstand`)
        continue
      }
      assert.equal(view.paidCents + view.openCents, totalCents, at)
      assert.equal(view.overdueCents, arrears, `${at}: Fenster ${view.overdueCents} überfällig, Mietkonto ${arrears} Rückstand`)
      if (view.openCents === 0) assert.equal(view.lapsedOn, undefined, at)
      compared++
      if (arrears > 0) withOverdue++
    }
  }
  assert.ok(compared > 100 && withOverdue > 10, `zu wenige Fälle: ${compared} verglichen, ${withOverdue} mit Rückstand`)
})

// #1185: dieselbe Gleichheit, wenn das Konto mit einem Übergang (#1161) endet: gezahlt + offen + nicht mehr geführt =
// vereinbart, und überfällig im Fenster gleich Rückstand im Mietkonto. Gezahlt ist nie mehr als ohne den Übergang.
test('Ratenvereinbarung nach einem Übergang: nicht mehr geführte Monate sind weder gezahlt noch überfällig', () => {
  let cut = 0
  let withOverdue = 0
  for (const seed of seeds()) {
    const rnd = makeRng(seed)
    const { tenancy, payments } = randomRentStock(rnd)
    const createdOn = payments[Math.floor(rnd() * payments.length)]?.date
    if (!createdOn) continue
    const snap = (t: SnapshotTenancy, asOf: string) =>
      snapshotOf({ units: [unitOf(t)], tenancies: [t], costItems: [], meters: [], readings: [], payments: payments.map((p) => ({ ...p, tenancyId: t.id })), closedSettlements: [] }, Number(asOf.slice(0, 4)))
    const months = [...rentOpenByMonth(snap(tenancy, createdOn), tenancy.id, { asOf: createdOn })].filter(([m, c]) => c > 0 && compareText(m, createdOn.slice(0, 7)) < 0).sort(([a], [b]) => compareText(a, b)).slice(-4).map(([month, cents]) => ({ month, cents }))
    const from = months[Math.floor(rnd() * months.length)]?.month
    const totalCents = months.reduce((a, m) => a + m.cents, 0)
    if (from === undefined || compareText(from, tenancy.start.slice(0, 7)) <= 0) continue
    const plan: InstallmentPlan = { id: 'p', tenancyId: tenancy.id, subject: 'arrears', agreedOn: createdOn, createdOn, totalCents, rates: equalRates(totalCents, Math.min(1 + Math.floor(rnd() * 6), totalCents), monthAfter(createdOn, 1)), months, acceleration: true }
    const kept: SnapshotTenancy = { ...tenancy, deferredRent: deferredRentOf([plan], tenancy.id) }
    const t: SnapshotTenancy = { ...kept, rentTransferFrom: from }
    for (const today of [createdOn, monthAfter(createdOn, 2), monthAfter(createdOn, 8)]) {
      const at = `Startwert ${seed}, angelegt ${createdOn}, Übergang ${from}, heute ${today}`
      const s = snap(t, today)
      const [view] = planViews([plan], {
        today, claims: [], slicesOf: () => rentSlicesOf(s, t.id), openOf: () => rentOpenByMonth(s, t.id, { asOf: today }), trackedOf: () => trackedTenancyOf(s, t.id), names: () => ({ tenantName: 'M', unitName: 'EG' }),
      })
      if (!view) return assert.fail(at)
      const gone = (view.untracked ?? []).reduce((a, u) => a + u.cents, 0)
      assert.equal(view.paidCents + view.openCents + gone, totalCents, at)
      assert.equal(view.rates.reduce((a, r) => a + (r.untrackedCents ?? 0), 0), gone, at)
      const statement = rentStatement(s, t.id, { asOf: today })
      const arrears = (statement?.open ?? []).filter((m) => months.some((x) => x.month === m.month)).reduce((a, m) => a + m.openCents, 0)
      assert.equal(view.overdueCents, arrears, `${at}: Fenster ${view.overdueCents} überfällig, Mietkonto ${arrears} Rückstand`)
      if (gone > 0) cut++
      if (gone > 0 && arrears > 0) withOverdue++
    }
  }
  assert.ok(cut > 100 && withOverdue > 10, `zu wenige Fälle: ${cut} gekürzt, ${withOverdue} davon mit Rückstand`)
})
