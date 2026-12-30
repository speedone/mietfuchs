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
  let reopened = 0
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
    const lastRate = plan.rates.at(-1)?.dueOn ?? createdOn
    for (const today of [createdOn, plan.rates[0]?.dueOn ?? createdOn, monthAfter(plan.rates[0]?.dueOn ?? createdOn, 0).slice(0, 8) + '28', monthAfter(lastRate, 1)]) {
      if (compareText(today, createdOn) < 0) continue
      const s = snap(t, payments, today)
      const open = rentOpenByMonth(s, t.id, { asOf: today })
      const [view] = planViews([plan], { today, claims: [], slicesOf: () => rentSlicesOf(s, t.id), openOf: () => open, names: () => ({ tenantName: 'M', unitName: 'EG' }) })
      if (!view) continue
      const statement = rentStatement(s, t.id, { asOf: today })
      const arrears = (statement?.open ?? []).filter((m) => months.some((x) => x.month === m.month)).reduce((a, m) => a + m.openCents, 0)
      const at = `Startwert ${seed}, angelegt ${createdOn}, heute ${today}`
      // #1552: Was in den Monaten neben der Vereinbarung offen ist (eine Rückgabe nach dem Anlegen nimmt eine frühere Zahlung zurück),
      // ist Rückstand, aber keine Rate. Das Fenster nennt es daneben.
      const outside = view.outsideCents ?? 0
      if (outside > 0) reopened++
      assert.equal(view.paidCents + view.openCents, totalCents, at)
      assert.equal(view.overdueCents + outside, arrears, `${at}: Fenster ${view.overdueCents} überfällig und ${outside} daneben, Mietkonto ${arrears} Rückstand`)
      if (view.openCents === 0) assert.equal(view.lapsedOn, undefined, at)
      compared++
      if (arrears > 0) withOverdue++
    }
  }
  assert.ok(compared > 100 && withOverdue > 10 && reopened > 5, `zu wenige Fälle: ${compared} verglichen, ${withOverdue} mit Rückstand, ${reopened} mit Offenem neben der Vereinbarung`)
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
      const outside = view.outsideCents ?? 0
      assert.equal(view.overdueCents + outside, arrears, `${at}: Fenster ${view.overdueCents} überfällig und ${outside} daneben, Mietkonto ${arrears} Rückstand`)
      if (gone > 0) cut++
      if (gone > 0 && arrears > 0) withOverdue++
    }
  }
  assert.ok(cut > 100 && withOverdue > 10, `zu wenige Fälle: ${cut} gekürzt, ${withOverdue} davon mit Rückstand`)
})

// #1552, #1532: Folgen von Raten, Mieten und Rückgaben mit genanntem Monat gegen eine eigene Rechnung, die keine Tilgung kennt. 800 €
// Miete ab März 2026; für den April ist ein Teil gezahlt, über den Rest (oder die Hälfte davon) sind am 02.05. Raten vereinbart. Die
// Teilzahlung kommt auch erst nach einer späteren Miete oder Rate zurück und manchmal noch einmal an, einzelne Raten kommen zurück.
test('Ratenvereinbarung: Folgen mit Rückgaben, auch nach einer späteren Miete, wie von Hand gezählt', () => {
  const DUE = ['2026-06-15', '2026-07-15', '2026-08-17', '2026-09-15']
  const addDays = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const seen = { later: 0, again: 0, rateBack: 0, overdue: 0 }
  for (const seed of seeds()) {
    const rnd = makeRng(seed)
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T
    // Mitte des Monats oder später: Die Miete des Monats ist dann nach jeder Zählung Rückstand
    const today = pick(['2026-07-14', '2026-08-14', '2026-08-20', '2026-10-20'])
    const partial = pick([0, 20000, 30000, 45000, 50000])
    const rest = 80000 - partial
    const totalCents = rnd() < 0.8 ? rest : rest / 2
    const weights = pick([[1, 1], [1, 2], [1, 1, 1], [1, 2, 3], [1, 2, 2, 1]])
    const parts = weights.map((w) => Math.floor((totalCents * w) / weights.reduce((a, b) => a + b, 0)))
    parts[0] = (parts[0] ?? 0) + totalCents - parts.reduce((a, b) => a + b, 0)
    const rates = parts.map((cents, k) => ({ dueOn: DUE[k] as string, cents }))
    const payments: { id: string; date: string; amountCents: number; designatedMonth: string }[] = []
    const pay = (date: string, amountCents: number, designatedMonth: string): boolean => {
      if (compareText(date, today) > 0) return false
      payments.push({ id: `p${String(payments.length).padStart(3, '0')}`, date, amountCents, designatedMonth })
      return true
    }
    pay('2026-03-03', 80000, '2026-03')
    if (partial > 0) pay('2026-04-03', partial, '2026-04')
    let [paid, beside, rentOpen] = [0, rest - totalCents, 0]
    for (const m of ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']) {
      if (compareText(`${m}-06`, today) > 0) continue
      const cents = pick([80000, 80000, 80000, 50000, 0])
      rentOpen += 80000 - cents
      if (cents > 0) pay(`${m}-06`, cents, m)
    }
    for (const r of rates) {
      const date = pick([r.dueOn, r.dueOn, addDays(r.dueOn, -5), addDays(r.dueOn, 9), null])
      if (date === null || !pay(date, r.cents, '2026-04')) continue
      paid += r.cents
      // Gleicht eine Rate der Teilzahlung, sagt der Betrag nicht, welche von beiden zurückkommt
      if (r.cents !== partial && rnd() < 0.2 && pay(addDays(date, 3), -r.cents, '2026-04')) { paid -= r.cents; seen.rateBack++ }
    }
    if (partial > 0 && rnd() < 0.7 && !rates.some((r) => r.cents === partial)) {
      const date = pick(['2026-05-04', '2026-06-20', '2026-07-20', '2026-08-01'])
      if (pay(date, -partial, '2026-04')) {
        beside += partial
        if (date > '2026-05-06') seen.later++
        if (rnd() < 0.4 && pay(addDays(date, 12), partial, '2026-04')) { beside -= partial; seen.again++ }
      }
    }
    const plan: InstallmentPlan = { id: 'p', tenancyId: 't', subject: 'arrears', agreedOn: '2026-05-02', createdOn: '2026-05-02', totalCents, rates, months: [{ month: '2026-04', cents: totalCents }], acceleration: true }
    const t: SnapshotTenancy = { id: 't', unitId: 'a', tenantName: 'M', persons: 1, personHistory: [], start: '2026-03-01', end: null, prepaymentOverrides: {}, ...rentOf(SPLITS[seed % SPLITS.length] ?? SPLITS[0]), deferredRent: deferredRentOf([plan], 't') }
    const s = snapshotOf({ units: [unitOf(t)], tenancies: [t], costItems: [], meters: [], readings: [], payments: payments.map((p) => ({ ...p, tenancyId: 't' })), closedSettlements: [] }, 2026)
    const [view] = planViews([plan], { today, claims: [], slicesOf: () => rentSlicesOf(s, 't'), openOf: () => rentOpenByMonth(s, 't', { asOf: today }), names: () => ({ tenantName: 'M', unitName: 'EG' }) })
    const overdue = Math.max(0, rates.filter((r) => compareText(r.dueOn, today) < 0).reduce((a, r) => a + r.cents, 0) - paid)
    const at = `Startwert ${seed}, heute ${today}: ${payments.map((p) => `${p.date} ${p.amountCents / 100}`).join(', ')}`
    assert.deepEqual({ paid: view?.paidCents, open: view?.openCents, overdue: view?.overdueCents, outside: view?.outsideCents ?? 0, lapsed: view?.lapsedOn !== undefined },
      { paid, open: totalCents - paid, overdue, outside: beside, lapsed: overdue > 0 }, at)
    assert.equal(rentStatement(s, 't', { asOf: today })?.openTotalCents, rentOpen + beside + overdue, `${at}: Mietkonto und Mahnung`)
    if (overdue > 0) seen.overdue++
  }
  assert.ok(Object.values(seen).every((n) => n > 10), JSON.stringify(seen))
})

// #1552, #1532: Eine Zahlung und ihre Rückgabe mit genanntem Monat hinterlassen, was ohne beide dastünde: offene Raten, Verzug, Offenes
// daneben und Rückstand. Und immer: offene Raten und daneben Offenes ergeben, was in den vereinbarten Monaten offen ist. Vereinbart
// sind der April oder März und April; die Zahlungen nennen manchmal einen Monat, treffen eine Rate, einen Teil oder mehr als eine.
// Manchmal kommt auch die frühere Teilzahlung zurück, und manchmal geht die zurückgegebene Zahlung noch einmal ein; dann gilt der
// Vergleich mit nur dieser zweiten, wenn die erste eine Rate deckte (sonst gilt sie nach ihrem Betrag als daneben gezahlt).
// Kaltmiete, Vorauszahlung, Heizkostenvorauszahlung und Pauschale, zusammen 800 €: Eine Rückgabe verschiebt zwischen ihnen, was andere Zahlungen tilgten
const SPLITS = [{ base: 80000 }, { base: 65000, prepayment: 15000 }, { base: 60000, prepayment: 12000, heating: 8000 }, { base: 70000, flat: 10000 }, { base: 55000, prepayment: 9000, heating: 7000, flat: 9000 }] as const
const rentOf = (split: { base: number; prepayment?: number; heating?: number; flat?: number }): Pick<SnapshotTenancy, 'prepayments' | 'heatingPrepayments' | 'flatRates' | 'baseRents'> => {
  const from = (monthlyCents: number | undefined) => (monthlyCents ? [{ from: '2026-03', monthlyCents }] : [])
  return { baseRents: from(split.base), prepayments: from(split.prepayment), ...(split.heating ? { heatingPrepayments: from(split.heating) } : {}), ...(split.flat ? { flatRates: from(split.flat) } : {}) }
}

test('Ratenvereinbarung: Zahlung und Rückgabe mit Monat heben sich auf, die Summe ist das Offene im Mietkonto', () => {
  const addDays = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const today = '2026-10-04'
  let ahead = 0
  const seen = { compared: 0, same: 0, before: 0, rate: 0, twoMonths: 0, beside: 0, other: 0, again: 0, equal: 0 }
  for (const seed of seeds()) {
    const rnd = makeRng(seed)
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T
    const partial = pick([0, 20000, 30000, 50000])
    const march = pick([80000, 80000, 60000])
    const aprilCents = (80000 - partial) / pick([1, 1, 1, 2])
    const months = [...(march < 80000 ? [{ month: '2026-03', cents: 80000 - march }] : []), { month: '2026-04', cents: aprilCents }]
    const totalCents = months.reduce((a, m) => a + m.cents, 0)
    const rates = equalRates(totalCents, pick([1, 1, 2, 3, 4]), '2026-06-15')
    const plan: InstallmentPlan = { id: 'p', tenancyId: 't', subject: 'arrears', agreedOn: '2026-05-02', createdOn: '2026-05-02', totalCents, rates, months, acceleration: true }
    const list: { date: string; amountCents: number; designatedMonth?: string }[] = [{ date: '2026-03-03', amountCents: march, designatedMonth: '2026-03' }]
    if (partial > 0) list.push({ date: '2026-04-03', amountCents: partial, designatedMonth: '2026-04' })
    for (const m of ['2026-05', '2026-06', '2026-07', '2026-08']) if (rnd() < 0.85) list.push({ date: `${m}-06`, amountCents: 80000, designatedMonth: m })
    for (const r of rates) if (rnd() < 0.8) list.push({ date: addDays(r.dueOn, pick([-3, 0, 5])), amountCents: pick([r.cents, r.cents, 7000, r.cents + 4100, r.cents + 9000, partial || r.cents]), ...(rnd() < 0.6 ? { designatedMonth: '2026-04' } : {}) })
    if (partial > 0 && rnd() < 0.4) list.push({ date: pick(['2026-05-04', '2026-06-22', '2026-07-08']), amountCents: -partial, designatedMonth: '2026-04' })
    const payments = list.sort((a, b) => compareText(a.date, b.date)).map((p, k) => ({ ...p, id: `p${String(k).padStart(3, '0')}` }))
    const t: SnapshotTenancy = { id: 't', unitId: 'a', tenantName: 'M', persons: 1, personHistory: [], start: '2026-03-01', end: null, prepaymentOverrides: {}, ...rentOf(SPLITS[seed % SPLITS.length] ?? SPLITS[0]), deferredRent: deferredRentOf([plan], 't') }
    const standOf = (own: typeof payments) => {
      const s = snapshotOf({ units: [unitOf(t)], tenancies: [t], costItems: [], meters: [], readings: [], payments: own.map((p) => ({ ...p, tenancyId: 't' })), closedSettlements: [] }, 2026)
      const open = rentOpenByMonth(s, 't', { asOf: today })
      const slices = rentSlicesOf(s, 't')
      const [view] = planViews([plan], { today, claims: [], slicesOf: () => slices, openOf: () => open, names: () => ({ tenantName: 'M', unitName: 'EG' }) })
      const inMonths = months.reduce((a, m) => a + (open.get(m.month) ?? 0), 0)
      const arrears = (rentStatement(s, 't', { asOf: today })?.open ?? []).filter((m) => months.some((x) => x.month === m.month)).reduce((a, m) => a + m.openCents, 0)
      const at = `Startwert ${seed}: ${own.map((p) => `${p.date} ${p.amountCents / 100}${p.designatedMonth ? ` für ${p.designatedMonth}` : ''}`).join(', ')}`
      const outside = view?.outsideCents ?? 0
      assert.equal((view?.openCents ?? 0) + outside, inMonths, `${at}: offene Raten und daneben Offenes gleich Offenes im Mietkonto`)
      assert.equal((view?.overdueCents ?? 0) + outside, arrears, `${at}: überfällig und daneben gleich Rückstand`)
      return { at, slices, stand: { paid: view?.paidCents, open: view?.openCents, overdue: view?.overdueCents, outside, lapsed: view?.lapsedOn !== undefined, arrears } }
    }
    const p = pick(payments.slice(1).filter((x) => x.amountCents > 0 && !payments.some((y) => y.amountCents === -x.amountCents)))
    const back = { id: 'zz', date: addDays(p.date, pick([2, 10, 40])), amountCents: -p.amountCents, designatedMonth: p.designatedMonth ?? '2026-04' }
    // Dieselbe Zahlung wie im Mietkonto (#1532): von mehreren gleichen eine, die den Monat nennt, sonst eine, die ihn tilgte, je die jüngste
    const equal = payments.filter((x) => x.amountCents === p.amountCents && x.date <= back.date)
    const covering = new Set(standOf(payments.filter((x) => x.date <= back.date)).slices.filter((x) => x.month === back.designatedMonth && x.cents > 0).map((x) => x.paymentId))
    const taken = equal.findLast((x) => x.designatedMonth === back.designatedMonth) ?? equal.findLast((x) => covering.has(x.id))
    if (!taken) { seen.other++; continue }
    const without = payments.filter((x) => x !== taken)
    const wasRate = taken.date > plan.createdOn && (taken.designatedMonth ?? '2026-04') === '2026-04' && standOf(payments).stand.paid !== standOf(without).stand.paid
    // War sie keine, gilt eine spätere über denselben Betrag als dieselbe noch einmal, also als daneben gezahlt
    if (!wasRate && payments.some((x) => x.amountCents === p.amountCents && x.date > back.date)) { seen.other++; continue }
    const again = rnd() < 0.5 && wasRate ? [{ ...taken, id: 'zzz', date: addDays(back.date, 3) }] : []
    const [a, b] = [standOf([...payments, back, ...again]), standOf([...without, ...again])]
    // Grenze: Rückten andere Zahlungen ganz nach, nennt kein Teil der Tilgung mehr die zurückgegebene. Dann ist nur der Rückstand sicher gleich
    const replaced = !a.slices.some((x) => x.paymentId === back.id && x.reversesPaidOn === taken.date)
    assert.equal(a.stand.arrears, b.stand.arrears, a.at)
    // War sie eine Rate, gilt danach dasselbe wie ohne sie. Nur was eine andere Zahlung schon im Voraus auf Raten deckte, bleibt gezahlt.
    // War sie keine, hängt die Aufteilung davon ab, was der Mieter bis zur Rückgabe schuldete.
    if (wasRate && !replaced) {
      assert.ok((a.stand.paid ?? 0) >= (b.stand.paid ?? 0), `${a.at}: ${JSON.stringify([a.stand, b.stand])}`)
      if (a.stand.paid === b.stand.paid) { assert.deepEqual(a.stand, b.stand, a.at); seen.same++ } else ahead++
    }
    seen.compared++
    if (again.length > 0 && !rates.some((r) => r.cents === p.amountCents)) seen.again++
    if (taken.date < plan.createdOn) seen.before++
    if (equal.length > 1) seen.equal++
    if (rates.some((r) => r.cents === p.amountCents)) seen.rate++
    if (months.length > 1) seen.twoMonths++
    if (a.stand.outside > 0) seen.beside++
  }
  assert.ok(Object.values(seen).every((n) => n > 10), JSON.stringify(seen))
  assert.ok(ahead * 50 < seen.same, `${ahead} im Voraus gezahlt, ${seen.same} gleich`)
})
