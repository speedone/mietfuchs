// Ratenvereinbarung über einen Mietrückstand (#988) im Mietkonto: Gestundetes ist kein Rückstand, eine überfällige Rate
// schon; ohne Stichtag (Steuer) wie bisher.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseRentArrears, rentLedger, rentOpenByMonth, rentStatement, taxReport } from '../src/calc.ts'
import { deferredRentOf, planViews, untrackedArrears } from '../src/installments.ts'
import { withEarlierDeferral } from '../src/propertyMemo.ts'
import { allocateRentPayments } from '../src/rentAllocation.ts'
import { snapshotOf, type Snapshot, type SnapshotPayment, type SnapshotTenancy } from '../src/snapshot.ts'
import type { InstallmentPlan, RentLedgerRow, RentMonth } from '../../shared/types.ts'
import type { DeferredRent } from '../src/rentAllocation.ts'

let seq = 0
const pay = (date: string, amountCents: number): SnapshotPayment => ({ id: `p${String(++seq).padStart(4, '0')}`, tenancyId: 't', date, amountCents, kind: 'rent' })
// 600 € Kaltmiete und 200 € Vorauszahlung ab Oktober 2025; Oktober bezahlt, November offen. Am 20.12. vereinbart: November in
// zwei Raten zu je 400 € am 15.01. und 15.02.2026.
const deferral: DeferredRent = { from: '2025-12-20', parts: [{ month: '2025-11', cents: 40000, dueOn: '2026-01-15' }, { month: '2025-11', cents: 40000, dueOn: '2026-02-15' }] }
const tenancy = (deferredRent: DeferredRent[]): SnapshotTenancy => ({
  id: 't', unitId: 'a', tenantName: 'Mieter', persons: 1, personHistory: [], start: '2025-10-01', end: null,
  prepayments: [{ from: '2025-10', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-10', monthlyCents: 60000 }],
  deferredRent,
})
const payments = (): SnapshotPayment[] => [pay('2025-10-02', 80000), pay('2025-12-22', 80000), pay('2026-01-05', 80000)]
const snapshot = (deferredRent: DeferredRent[], year: number, list = payments()): Snapshot => ({
  ...snapshotOf({ units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }], tenancies: [tenancy(deferredRent)], costItems: [], meters: [], readings: [], payments: list, closedSettlements: [] }, year),
  property: { kind: 'mfh', cableBuiltBeforeDec2021: null, state: 'NW' },
})
const rowOf = (s: Snapshot, asOf?: string): RentLedgerRow => rentLedger(s, { ...(asOf ? { asOf } : {}), holidaysChecked: () => true }).rows.find((r) => r.tenancyId === 't') ?? assert.fail('keine Zeile')
const monthOf = (r: RentLedgerRow, month: number): RentMonth => r.months[month - 1] ?? assert.fail(`kein Monat ${month}`)

test('Mietkonto: der gestundete November ist am 31.12. kein Rückstand, sondern noch nicht fällig', () => {
  const r = rowOf(snapshot([deferral], 2025), '2025-12-31')
  assert.equal(monthOf(r, 11).status, 'notDue')
  assert.equal(monthOf(r, 11).deferredCents, 80000)
  assert.equal(monthOf(r, 12).status, 'paid')
  assert.equal(r.arrearsCents, 0)
})

// #1599: Im Folgejahr steht der gestundete November nicht mehr in den Monaten; die Zeile nennt ihn, solange er gestundet ist.
test('Mietkonto: was aus dem Vorjahr gestundet ist, steht im Folgejahr an der Zeile und nimmt mit der überfälligen Rate ab', () => {
  const earlier = (s: Snapshot, asOf: string): number | undefined => {
    const options = { asOf, holidaysChecked: () => true }
    return withEarlierDeferral(rentLedger(s, options), s, options).rows[0]?.deferredEarlierCents
  }
  assert.equal(earlier(snapshot([deferral], 2025), '2025-12-31'), undefined)
  assert.equal(earlier(snapshot([deferral], 2026), '2026-01-10'), 80000)
  assert.equal(earlier(snapshot([deferral], 2026), '2026-01-16'), 40000)
  assert.equal(earlier(snapshot([deferral], 2026), '2026-02-17'), undefined)
  assert.equal(earlier(snapshot([], 2026), '2026-01-10'), undefined)
})

test('Mietkonto: ohne Vereinbarung steht derselbe Bestand mit November im Rückstand', () => {
  const r = rowOf(snapshot([], 2025), '2025-12-31')
  assert.equal(r.arrearsCents, 80000)
  assert.equal(monthOf(r, 11).deferredCents, undefined)
})

test('Mietkonto: die Januarmiete am 05.01. tilgt den Januar; nach dem 15.01. ist die erste Rate überfällig und Rückstand', () => {
  // Durchsicht M1: Am 05.01. ist die erste Rate (15.01.) noch nicht fällig, die 800 € gehen ganz an den Januar.
  const onDue = rowOf(snapshot([deferral], 2026), '2026-01-15')
  const after = rowOf(snapshot([deferral], 2026), '2026-01-16')
  const statement = rentStatement(snapshot([deferral], 2026), 't', { asOf: '2026-01-16', holidaysChecked: () => true })
  assert.ok(statement)
  assert.equal(onDue.arrearsCents, 0)
  // Ab dem 16.01. ist die erste Rate (400 € des Novembers) Rückstand, die zweite weiter gestundet.
  assert.equal(after.arrearsCents, 40000)
  assert.equal(statement.open.find((x) => x.month === '2025-11')?.openCents ?? 0, 40000)
  assert.equal(statement.open.find((x) => x.month === '2026-01')?.openCents ?? 0, 0)
  assert.equal(statement.openTotalCents, 40000)
})

test('Kontoauszug zum 14.01.: 800 € am 08.01. ohne Bestimmung lassen im Januar keinen Rückstand (Durchsicht M1)', () => {
  const list = [pay('2025-10-02', 80000), pay('2025-12-22', 80000), pay('2026-01-08', 80000)]
  const statement = rentStatement(snapshot([deferral], 2026, list), 't', { asOf: '2026-01-14', holidaysChecked: () => true })
  assert.ok(statement)
  assert.equal(statement.open.find((x) => x.month === '2026-01')?.openCents ?? 0, 0)
  assert.equal(statement.openTotalCents, 0)
  assert.equal(statement.months.find((m) => m.month === '2026-01')?.openCents, 0)
})

test('Mietkonto: eine nicht gezahlte erste Rate ist ab dem 16.01. Rückstand, am 15.01. noch nicht', () => {
  const list = [pay('2025-10-02', 80000), pay('2025-12-22', 80000)]
  const january = rowOf(snapshot([], 2026, list), '2026-01-15').arrearsCents - 80000
  assert.equal(rowOf(snapshot([deferral], 2026, list), '2026-01-15').arrearsCents, january)
  assert.equal(rowOf(snapshot([deferral], 2026, list), '2026-01-16').arrearsCents, january + 40000)
  assert.equal(rowOf(snapshot([deferral], 2026, list), '2026-02-17').arrearsCents, rowOf(snapshot([], 2026, list), '2026-02-17').arrearsCents)
})

test('Mietkonto: ohne Stichtag zählt alles wie bisher (Steuer, Regression)', () => {
  assert.equal(rowOf(snapshot([deferral], 2025)).arrearsCents, rowOf(snapshot([], 2025)).arrearsCents)
})

test('Kontoauszug: ein gestundeter Monat trägt den gestundeten Betrag', () => {
  const statement = rentStatement(snapshot([deferral], 2025), 't', { asOf: '2025-12-31', holidaysChecked: () => true })
  assert.ok(statement)
  const november = statement.months.find((m) => m.month === '2025-11')
  assert.equal(november?.deferredCents, 80000)
  assert.equal(statement.months.find((m) => m.month === '2025-12')?.deferredCents, undefined)
})

// Durchsicht S2: Die Stundung verschiebt, welche Monatsmiete eine Zahlung tilgt, und damit auch die Zuordnung zum Jahr
// (Zehn-Tage-Regel, § 11 Abs. 1 Satz 2 EStG): keine eigene Regel, die Steuer folgt der Tilgung.
test('Steuer: 800 € am 28.12.2025 bei gestundetem November tilgen die Rate vom 15.01. und die halbe Januarmiete, 400 € zählen für 2026', () => {
  const list = [pay('2025-10-02', 80000), pay('2025-12-22', 80000), pay('2025-12-28', 80000)]
  const receivedIn = (deferred: DeferredRent[], year: number): number => {
    const r = taxReport(snapshot(deferred, year, list)).income.received ?? assert.fail('received fehlt')
    return r.rentCents + r.allocationsCents
  }
  // Ohne Vereinbarung tilgt die Zahlung den offenen November, alles zählt für 2025.
  assert.equal(receivedIn([], 2025), 240000)
  assert.equal(receivedIn([], 2026), 0)
  // Mit Vereinbarung: 400 € an die Rate vom 15.01. (November, 2025), 400 € an die Januarmiete, die nach der Zehn-Tage-Regel
  // im Jahr ihrer wirtschaftlichen Zugehörigkeit zählt.
  assert.equal(receivedIn([deferral], 2025), 200000)
  assert.equal(receivedIn([deferral], 2026), 40000)
})

// Aufrechnung im Anschreiben (#1013) in einem gestundeten Monat: Die gebundene Buchung trägt die Bestimmung des Monats und
// des Bestandteils (§ 366 Abs. 1 BGB) und tilgt die Grundmiete dieses Monats, auch wenn er gestundet ist; die Stundung
// begrenzt nur die Tilgung ohne Bestimmung. Raten sind Beträge auf die Gesamtsumme, keinem Monat zugeordnet: Die 300 €
// zählen als Zahlung auf die Vereinbarung, das Fenster und das Mietkonto sagen dasselbe.
test('Aufrechnung: eine gebundene Grundmiete im gestundeten November tilgt ihn und zählt als Rate; Fenster gleich Mietkonto', () => {
  const plan: InstallmentPlan = {
    id: 'r1', tenancyId: 't', subject: 'arrears', agreedOn: '2025-12-20', createdOn: '2025-12-20', totalCents: 80000,
    rates: [{ dueOn: '2026-01-15', cents: 40000 }, { dueOn: '2026-02-15', cents: 40000 }],
    months: [{ month: '2025-11', cents: 80000 }], acceleration: false,
  }
  const deferred = deferredRentOf([plan], 't')
  assert.deepEqual(deferred, [{ ...deferral, agreedOn: plan.agreedOn }])
  const offset: SnapshotPayment = { ...pay('2026-01-05', 30000), designatedMonth: '2025-11', designatedComponent: 'baseRent' }
  const list = [pay('2025-10-02', 80000), pay('2025-12-22', 80000), pay('2026-01-05', 80000), offset]
  const s = snapshot(deferred, 2026, list)
  // Die Buchung landet ganz auf der Grundmiete des Novembers, nichts auf dem Januar oder einer Vorauszahlung.
  const slices = allocateRentPayments(tenancy(deferred), list).filter((x) => x.paymentId === offset.id)
  assert.deepEqual(slices.map((x) => [x.month, x.component, x.cents]), [['2025-11', 'baseRent', 30000]])
  const viewAt = (today: string) => {
    const open = rentOpenByMonth(s, 't', { asOf: today, holidaysChecked: () => true })
    const all = allocateRentPayments(tenancy(deferred), list)
    const [view] = planViews([plan], { today, claims: [], slicesOf: () => all, openOf: () => open, names: () => ({ tenantName: 'M', unitName: 'EG' }) })
    return { view: view ?? assert.fail('keine Vereinbarung'), open }
  }
  // Vor der ersten Rate: November offen 500 €, alles gestundet, kein Rückstand; 300 € auf die erste Rate gezahlt.
  const before = viewAt('2026-01-14')
  assert.equal(before.open.get('2025-11'), 50000)
  assert.deepEqual(before.view.rates.map((r) => r.paidCents), [30000, 0])
  assert.equal(before.view.overdueCents, 0)
  assert.equal(before.view.capped, undefined)
  assert.equal(rowOf(s, '2026-01-14').arrearsCents, 0)
  // Nach der ersten Rate: 100 € überfällig, und genau so viel steht im Mietkonto als Rückstand.
  const after = viewAt('2026-01-16')
  assert.equal(after.view.overdueCents, 10000)
  const r = rowOf(s, '2026-01-16')
  assert.equal(r.arrearsCents, 10000)
  assert.equal(monthOf(r, 1).status, 'paid')
  const statement = rentStatement(s, 't', { asOf: '2026-01-16', holidaysChecked: () => true })
  assert.equal(statement?.openTotalCents, 10000)
})

// Gegenrichtung: Die Aufrechnung im Anschreiben (#1013) misst die offene Grundmiete fälliger Monate (`baseRentArrears`).
// Gestundetes ist nicht fällig und taugt nicht zur Aufrechnung (§ 387 BGB: die Forderung des Aufrechnenden muss fällig
// sein); aufgerechnet wird höchstens der überfällige Teil des Monats.
test('Aufrechnung: gestundete Grundmiete ist nicht aufrechenbar, nur der Teil einer überfälligen Rate', () => {
  const open = (deferred: DeferredRent[], day: string) => baseRentArrears(snapshot(deferred, 2026), 't', { asOf: day, holidaysChecked: () => true })
  assert.deepEqual(open([deferral], '2026-01-14'), [])
  // Ab dem 16.01. ist die erste Rate (400 €) überfällig; von der Grundmiete des Novembers (600 €) sind 400 € aufrechenbar.
  assert.deepEqual(open([deferral], '2026-01-16'), [{ month: '2025-11', cents: 40000 }])
  // Nach der zweiten Rate (15.02., ein Sonntag, zahlbar bis Montag) ist nichts mehr gestundet: der November ganz, dazu der unbezahlte Februar.
  assert.deepEqual(open([deferral], '2026-02-17'), [{ month: '2025-11', cents: 60000 }, { month: '2026-02', cents: 60000 }])
})

// #1185, #1188: Ein Monat vor dem Beginn der Erfassung gebührt weder dem Erwerber noch läuft er anderswo; er ist nicht erfasst.
// Vor dem Beginn des Mietverhältnisses schuldet niemand Miete, das bleibt ein Fall für `capped`.
test('Nicht mehr geführte Monate: Übergang, anderes Programm und vor der Erfassung, je mit eigenem Grund', () => {
  const plan = { agreedOn: '2026-06-01', createdOn: '2026-06-01', months: ['2025-12', '2026-01', '2026-04', '2026-05'].map((month) => ({ month, cents: 50000 })) }
  const tracked = { start: '2026-03-01', contractStart: '2026-01-15', end: '2026-04-30', elsewhere: { from: '2026-05', end: null }, rentTransferFrom: '2026-05' }
  const early = { reason: 'unrecorded', from: '2026-01', cents: 50000 }
  assert.deepEqual(untrackedArrears(plan, tracked, [], '2026-06-10'), [early, { reason: 'acquirer', from: '2026-05', cents: 50000 }])
  assert.deepEqual(untrackedArrears(plan, { start: '2026-03-01', contractStart: '2026-01-15', end: null }, [], '2026-06-10'), [early])
  assert.deepEqual(untrackedArrears(plan, { start: '2026-03-01', end: null }, [], '2026-06-10'), [])
})
