// „Offene Monate als bezahlt erfassen“ (#608, server/src/markPaid.ts): der Plan je Mietverhältnis und Monat aus dem
// Mietkonto, die Nachprüfung auf dem Schnappschuss mit den neuen Zahlungen und die Mietverhältnisse, bei denen rückwirkende
// Zahlungen Monate neu zählen lassen (Beginn der Erfassung im Objekt, rentAllocation.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rentLedger } from '../src/calc.ts'
import { snapshotOf, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import type { Snapshot } from '../src/snapshot.ts'
import { markPaidRequestOf, markPaidToken, markPaidWrites, planMarkPaid } from '../src/markPaid.ts'
import { rentDueOn, rentPaidOn } from '../../shared/rentDue.ts'
import type { FederalState, MarkPaidPayment, RentLedger } from '../../shared/types.ts'

// 800 € im Monat: 600 € Kaltmiete, 200 € Vorauszahlung.
const tenancy = (id: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId: `u-${id}`, tenantName: `Mieter ${id}`, persons: 1, personHistory: [], start: '2025-01-01', end: null,
  prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {},
  baseRents: [{ from: '2025-01', monthlyCents: 60000 }], ...over,
})
let seq = 0
const pay = (tenancyId: string, date: string, amountCents: number, over: Partial<SnapshotPayment> = {}): SnapshotPayment =>
  ({ id: `p${String(++seq).padStart(4, '0')}`, tenancyId, date, amountCents, kind: 'rent', ...over })

const snapshot = (tenancies: SnapshotTenancy[], payments: SnapshotPayment[], year = 2025, state: FederalState | null = 'NW'): Snapshot => {
  const source: SnapshotSource = {
    units: tenancies.map((t) => ({ id: t.unitId, name: `Wohnung ${t.id}`, areaM2: 50, participates: true })),
    tenancies, costItems: [], meters: [], readings: [], payments, closedSettlements: [],
  }
  return { ...snapshotOf(source, year), property: { kind: 'mfh', cableBuiltBeforeDec2021: false, state } }
}
const plan = (s: Snapshot, asOf: string, tenancyIds: string[], through: string) => planMarkPaid(s, { asOf }, { tenancyIds, through })
const months = (payments: readonly MarkPaidPayment[]) => payments.map((p) => [p.tenancyId, p.month, p.date, p.amountCents])
const withPlan = (s: Snapshot, payments: readonly MarkPaidPayment[]): Snapshot => ({
  ...s,
  payments: [...s.payments, ...payments.map((p, i) => ({ id: `neu${i}`, tenancyId: p.tenancyId, date: p.date, amountCents: p.amountCents, kind: 'rent' as const, designatedMonth: p.month }))],
})

test('Plan: alle offenen Monate bis „Bis Monat“, Betrag = Soll, Datum = Fälligkeitstag in NRW', () => {
  const s = snapshot([tenancy('a')], [])
  const p = plan(s, '2025-06-20', ['a'], '2025-04')
  assert.deepEqual(months(p.payments), [
    ['a', '2025-01', '2025-01-06', 80000],
    ['a', '2025-02', '2025-02-05', 80000],
    ['a', '2025-03', '2025-03-05', 80000],
    ['a', '2025-04', '2025-04-03', 80000],
  ])
  assert.equal(p.totalCents, 320000)
  assert.deepEqual(p.unresolved, [])
  assert.deepEqual(p.othersAffected, [])
  assert.equal(p.payments[0]?.tenantName, 'Mieter a')
  assert.equal(p.payments[0]?.unitName, 'Wohnung a')
})

test('Plan: ein teilweise bezahlter Monat bekommt den Rest, ein bezahlter und ein später bezahlter keinen', () => {
  // Januar voll, Februar 300 € für Februar, März erst im Folgejahr für März bezahlt.
  const payments = [pay('a', '2025-01-03', 80000), pay('a', '2025-02-04', 30000, { designatedMonth: '2025-02' }), pay('a', '2026-01-10', 80000, { designatedMonth: '2025-03' })]
  const p = plan(snapshot([tenancy('a')], payments), '2026-02-01', ['a'], '2025-04')
  assert.deepEqual(months(p.payments), [
    ['a', '2025-02', '2025-02-05', 50000],
    ['a', '2025-04', '2025-04-03', 80000],
  ])
})

test('Plan: im Einzugsmonat anteilig und ab dem dritten Werktag nach Einzug, nach dem Auszug nichts', () => {
  const t = tenancy('a', { start: '2025-03-15', end: '2025-05-20', prepayments: [{ from: '2025-03', monthlyCents: 20000 }], baseRents: [{ from: '2025-03', monthlyCents: 60000 }] })
  const s = snapshot([t], [])
  const p = plan(s, '2025-07-01', ['a'], '2025-06')
  const row = rentLedger(s, { asOf: '2025-07-01' }).rows[0] ?? assert.fail('keine Zeile')
  assert.deepEqual(months(p.payments), [
    ['a', '2025-03', '2025-03-19', row.months[2]?.sollCents],
    ['a', '2025-04', '2025-04-03', 80000],
    ['a', '2025-05', '2025-05-06', row.months[4]?.sollCents],
  ])
  assert.ok((row.months[2]?.sollCents ?? 0) < 80000, 'März anteilig')
})

test('Plan: Datum nie nach heute, „nach Ablauf“ höchstens der Monatsletzte, ohne Land der späteste Tag aller Länder', () => {
  const old = tenancy('a', { start: '2025-01-01', rentDue: 'inArrears' })
  // Nach Ablauf zählt ein Monat ohne geprüfte Feiertage ab dem Ersten des übernächsten als Rückstand (sichere Grenze).
  const p = plan(snapshot([old], []), '2025-04-15', ['a'], '2025-02')
  assert.deepEqual(p.payments.map((x) => x.date), ['2025-01-31', '2025-02-28'])
  const noState = snapshot([tenancy('b')], [], 2025, null)
  const q = plan(noState, '2025-02-20', ['b'], '2025-01')
  assert.equal(q.payments[0]?.date, rentDueOn(tenancy('b'), '2025-01', null), 'Heilige Drei Könige in Bayern: 07.01.')
  assert.equal(q.payments[0]?.date, '2025-01-07')
})

test('rentPaidOn: Fälligkeitstag, höchstens Monatsletzter und heute', () => {
  assert.equal(rentPaidOn('2025-03', '2025-03-05', '2025-06-01'), '2025-03-05')
  assert.equal(rentPaidOn('2025-12', '2026-01-02', '2026-02-01'), '2025-12-31')
  assert.equal(rentPaidOn('2025-03', '2025-03-05', '2025-03-02'), '2025-03-02')
})

test('Plan: nur die gewählten Mietverhältnisse, leerer Plan ist kein Fehler', () => {
  const s = snapshot([tenancy('a'), tenancy('b')], [pay('a', '2025-01-03', 80000), pay('b', '2025-01-03', 80000)])
  assert.deepEqual(plan(s, '2025-03-01', ['b'], '2025-02').payments.map((x) => x.tenancyId), ['b'])
  const empty = plan(s, '2025-03-01', ['a'], '2025-01')
  assert.deepEqual(empty.payments, [])
  assert.equal(empty.totalCents, 0)
})

// 2024 seit Januar, Dezember 2024 offen (Übertrag).
const since2024 = tenancy('a', { start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 20000 }], baseRents: [{ from: '2024-01', monthlyCents: 60000 }] })
const year2024 = (): SnapshotPayment[] => Array.from({ length: 11 }, (_, i) => pay('a', `2024-${String(i + 1).padStart(2, '0')}-03`, 80000))
// Am 05.06. ist der Juni noch kein Rückstand.
const JUNE_5 = '2025-06-05'

test('Nachprüfung: danach ist jeder geplante Monat bezahlt, mit Übertrag aus dem Vorjahr und einer Zahlung ohne Monat vor dem Fälligkeitstag', () => {
  // Am 02.01. 800 € ohne Monat: zuerst die Vorauszahlungen Dezember und Januar, dann 400 € Kaltmiete Dezember.
  const s = snapshot([since2024], [...year2024(), pay('a', '2025-01-02', 80000)])
  const p = plan(s, JUNE_5, ['a'], '2025-05')
  assert.deepEqual(p.payments.map((x) => [x.month, x.amountCents]), [['2025-01', 60000], ['2025-02', 80000], ['2025-03', 80000], ['2025-04', 80000], ['2025-05', 80000]])
  assert.deepEqual(p.unresolved, [])
  const after = rentLedger(withPlan(s, p.payments), { asOf: JUNE_5 }).rows[0] ?? assert.fail('keine Zeile')
  assert.deepEqual(after.months.slice(0, 5).map((m) => m.status), ['paid', 'paid', 'paid', 'paid', 'paid'])
  assert.equal(after.arrearsCents, 20000, 'offen bleibt der Rest der Kaltmiete Dezember 2024')
})

test('Nachprüfung: Hat eine Zahlung ohne Monat nach dem Fälligkeitstag einen Teil getilgt, wandert der Rest; die Monate stehen in unresolved', () => {
  // Am 10.03. 800 € ohne Monat: die Vorauszahlungen Dezember bis März, die älteste zuerst. Die neuen Zahlungen liegen
  // davor und tilgen deshalb zuerst die Vorauszahlung ihres Monats; die Zahlung vom 10.03. geht danach an den Dezember.
  const s = snapshot([since2024], [...year2024(), pay('a', '2025-03-10', 80000)])
  const before = rentLedger(s, { asOf: JUNE_5 }).rows[0] ?? assert.fail('keine Zeile')
  assert.deepEqual(before.months.slice(0, 3).map((m) => m.status), ['partial', 'partial', 'partial'])
  const p = plan(s, JUNE_5, ['a'], '2025-05')
  assert.deepEqual(p.payments.map((x) => [x.month, x.amountCents]), [['2025-01', 60000], ['2025-02', 60000], ['2025-03', 60000], ['2025-04', 80000], ['2025-05', 80000]])
  assert.deepEqual(p.unresolved.map((u) => [u.month, u.status, u.openCents]), [['2025-01', 'partial', 20000], ['2025-02', 'partial', 20000], ['2025-03', 'partial', 20000]])
  // Kein Cent verloren: Rückstand vorher − geplant = Rückstand nachher.
  const after = rentLedger(withPlan(s, p.payments), { asOf: JUNE_5 }).rows[0] ?? assert.fail('keine Zeile')
  assert.equal(after.arrearsCents, before.arrearsCents - p.totalCents)
  assert.equal(after.arrearsCents, 60000)
})

test('Nachprüfung: eine Staffel unter 0 ist keine Forderung; der Rest Soll − gezahlt deckt den Monat nicht, er steht in unresolved', () => {
  // Kaltmiete 600 €, Vorauszahlung −50 €: Soll 550 €, gefordert sind 600 € (rentAllocation.ts, `claimOf`).
  const t = tenancy('a', { prepayments: [{ from: '2025-01', monthlyCents: -5000 }] })
  const p = plan(snapshot([t], []), '2025-05-20', ['a'], '2025-02')
  assert.deepEqual(p.payments.map((x) => [x.month, x.amountCents]), [['2025-01', 55000], ['2025-02', 55000]])
  assert.deepEqual(p.unresolved.map((u) => [u.month, u.status, u.openCents]), [['2025-01', 'partial', 5000], ['2025-02', 'partial', 5000]])
})

test('othersAffected: Zahlungen im Objekt erst ab Juni, ein Mietverhältnis rückwirkend ab Januar, beim anderen zählen Januar bis Mai neu', () => {
  const payments = ['06', '07'].flatMap((m) => [pay('a', `2025-${m}-03`, 80000), pay('b', `2025-${m}-03`, 80000)])
  const s = snapshot([tenancy('a'), tenancy('b')], payments)
  // Am 02.07. ist der Juli noch nicht fällig.
  const asOf = '2025-07-02'
  const before = rentLedger(s, { asOf }).rows.find((r) => r.tenancyId === 'b') ?? assert.fail('keine Zeile b')
  assert.equal(before.months[0]?.status, 'notRecorded')
  assert.equal(before.arrearsCents, 0)
  const p = plan(s, asOf, ['a'], '2025-05')
  assert.deepEqual(p.payments.map((x) => x.month), ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05'], 'nicht erfasst zählt mit dem ganzen Soll')
  assert.deepEqual(p.unresolved, [])
  assert.deepEqual(p.othersAffected, [{ tenancyId: 'b', tenantName: 'Mieter b', unitName: 'Wohnung b', year: 2025, reason: 'recordingStart', beforeCents: 0, afterCents: 340000 }])
  // Die Juni- und Julizahlung von b tilgen danach zuerst die Vorauszahlungen Januar bis Juli, dann 400 € Kaltmiete Januar;
  // Rückstand sind Januar bis Juni: 4.800 € Soll − 1.400 € (der Juli ist noch nicht fällig).
  // Für beide zusammen: niemand verliert.
  assert.deepEqual(plan(s, asOf, ['a', 'b'], '2025-05').othersAffected, [])
})

test('othersAffected: auch ein gewähltes Mietverhältnis, dessen Monate nach „Bis Monat“ neu zählen', () => {
  const payments = [pay('a', '2025-06-03', 80000)]
  const s = snapshot([tenancy('a')], payments)
  // Die Junizahlung tilgt danach den April; Mai und Juni sind Rückstand.
  const p = plan(s, '2025-07-02', ['a'], '2025-03')
  assert.deepEqual(p.othersAffected, [{ tenancyId: 'a', tenantName: 'Mieter a', unitName: 'Wohnung a', year: 2025, reason: 'recordingStart', beforeCents: 0, afterCents: 160000 }])
})

test('Marke: über Anfrage und Plan; ändert sich der Bestand, ändert sie sich', () => {
  const s = snapshot([tenancy('a')], [])
  const request = { tenancyIds: ['a'], through: '2025-03' }
  const p = planMarkPaid(s, { asOf: '2025-06-01' }, request)
  assert.equal(markPaidToken(request, p), markPaidToken(request, planMarkPaid(s, { asOf: '2025-06-01' }, request)))
  assert.notEqual(markPaidToken(request, p), markPaidToken({ ...request, through: '2025-02' }, p))
  const changed = planMarkPaid(snapshot([tenancy('a')], [pay('a', '2025-02-03', 80000)]), { asOf: '2025-06-01' }, request)
  assert.notEqual(markPaidToken(request, p), markPaidToken(request, changed))
})

test('Schreibliste: Miete für den Monat laut Verwendungszweck, mit Notiz', () => {
  const p = plan(snapshot([tenancy('a')], []), '2025-02-20', ['a'], '2025-01')
  assert.deepEqual(markPaidWrites(p.payments), [{ tenancyId: 'a', date: '2025-01-06', amountCents: 80000, kind: 'rent', designatedMonth: '2025-01', note: 'als bezahlt erfasst' }])
})

test('Anfrage: Bis Monat im Jahr und nicht nach dem laufenden Monat, Mietverhältnisse nicht leer und des Objekts', () => {
  const known = new Set(['a', 'b'])
  const ok = markPaidRequestOf(2025, { tenancyIds: ['a'], through: '2025-03' }, '2025-06-01', known)
  assert.deepEqual(ok, { request: { tenancyIds: ['a'], through: '2025-03' } })
  const error = (body: unknown, today = '2025-06-01') => {
    const r = markPaidRequestOf(2025, body, today, known)
    return 'error' in r ? r.error : assert.fail('keine Ablehnung')
  }
  assert.match(error({ tenancyIds: ['a'], through: '2024-12' }), /im Jahr 2025/)
  assert.match(error({ tenancyIds: ['a'], through: 'März' }), /JJJJ-MM/)
  assert.match(error({ tenancyIds: ['a'], through: '2025-07' }), /nach dem laufenden Monat/)
  assert.match(error({ tenancyIds: [], through: '2025-03' }), /Wählen Sie/)
  assert.match(error({ through: '2025-03' }), /Wählen Sie/)
  assert.match(error({ tenancyIds: ['x'], through: '2025-03' }), /gehört nicht zu diesem Objekt/)
})

// Durchsicht M1: Rückwirkende Zahlungen für ein früheres Jahr verlegen den Beginn der Erfassung auch für spätere Jahre.
test('othersAffected: auch in späteren Jahren bis heute, für gewählte und andere Mietverhältnisse', () => {
  const since2020 = tenancy('a', { start: '2020-01-01', prepayments: [{ from: '2020-01', monthlyCents: 20000 }], baseRents: [{ from: '2020-01', monthlyCents: 60000 }] })
  const b = tenancy('b', { start: '2026-01-01', prepayments: [{ from: '2026-01', monthlyCents: 20000 }], baseRents: [{ from: '2026-01', monthlyCents: 60000 }] })
  const payments = ['06', '07', '08', '09', '10'].flatMap((m) => [pay('a', `2026-${m}-03`, 80000), pay('b', `2026-${m}-03`, 80000)])
  const asOf = '2026-11-08'
  const s25 = snapshot([since2020, b], payments, 2025)
  const p = plan(s25, asOf, ['a'], '2025-12')
  assert.equal(p.payments.length, 12)
  const s26 = snapshot([since2020, b], payments, 2026)
  const before = rentLedger(s26, { asOf })
  const after = rentLedger(withPlan(s26, p.payments), { asOf })
  const arrears = (l: RentLedger, id: string) => l.rows.find((r) => r.tenancyId === id)?.arrearsCents ?? assert.fail(`keine Zeile ${id}`)
  assert.ok(arrears(after, 'a') > arrears(before, 'a') && arrears(after, 'b') > arrears(before, 'b'), 'im Mietkonto 2026 steigt der Rückstand')
  assert.deepEqual(p.othersAffected, [
    { tenancyId: 'a', tenantName: 'Mieter a', unitName: 'Wohnung a', year: 2026, reason: 'recordingStart', beforeCents: arrears(before, 'a'), afterCents: arrears(after, 'a') },
    { tenancyId: 'b', tenantName: 'Mieter b', unitName: 'Wohnung b', year: 2026, reason: 'recordingStart', beforeCents: arrears(before, 'b'), afterCents: arrears(after, 'b') },
  ])
})

// Durchsicht S1: Eine Zahlung „für März“ vor dem Beginn der Erfassung (designatedOutside) zählt für den März.
test('Plan: ein nicht erfasster Monat mit einer Zahlung laut Verwendungszweck wird nicht noch einmal geplant', () => {
  const since2020 = tenancy('a', { start: '2020-01-01', prepayments: [{ from: '2020-01', monthlyCents: 20000 }], baseRents: [{ from: '2020-01', monthlyCents: 60000 }] })
  const payments = [pay('a', '2025-06-03', 80000), pay('a', '2025-06-10', 80000, { designatedMonth: '2025-03' })]
  const s = snapshot([since2020], payments)
  const p = plan(s, '2025-07-02', ['a'], '2025-05')
  assert.deepEqual(p.payments.map((x) => [x.month, x.amountCents]), [['2025-01', 80000], ['2025-02', 80000], ['2025-04', 80000], ['2025-05', 80000]])
  assert.deepEqual(p.unresolved, [])
  assert.deepEqual(p.othersAffected, [])
  const after = rentLedger(withPlan(s, p.payments), { asOf: '2025-07-02' }).rows[0] ?? assert.fail('keine Zeile')
  assert.deepEqual(after.months.slice(0, 6).map((m) => m.status), ['paid', 'paid', 'paid', 'paid', 'paid', 'paid'])
})

// Durchsicht S2: Ein noch nicht fälliger Monat ist nicht eingegangen, nur weil er zum Monat gehört.
test('Plan: ein noch nicht fälliger Monat wird nicht geplant', () => {
  const p = plan(snapshot([tenancy('a')], []), '2025-03-02', ['a'], '2025-03')
  assert.deepEqual(p.payments.map((x) => x.month), ['2025-01', '2025-02'], 'März ist erst am 05.03. fällig')
})

// Durchsicht S1, zweiter Teil: Steht ein Monat außerhalb des Plans danach besser da, wandert eine vorhandene Zahlung.
test('othersAffected: eine vorhandene Zahlung tilgt danach einen späteren Monat; Grund „shifted“', () => {
  // Erfasst seit November 2024 (400 € am 03.11.); am 20.02. 400 € ohne Monat: die Vorauszahlungen Dezember und Januar.
  // Die neue Januarzahlung (600 €, am 06.01.) tilgt zuerst die Vorauszahlung Januar; die Februarzahlung geht danach an
  // Dezember und Februar.
  const payments = [pay('a', '2024-11-03', 40000), pay('a', '2025-02-20', 40000)]
  const s = snapshot([since2024], payments)
  const asOf = '2025-05-20'
  const p = plan(s, asOf, ['a'], '2025-01')
  assert.deepEqual(p.payments.map((x) => [x.month, x.amountCents]), [['2025-01', 60000]])
  assert.deepEqual(p.unresolved.map((u) => [u.month, u.openCents]), [['2025-01', 20000]])
  const before = rentLedger(s, { asOf }).rows[0] ?? assert.fail('keine Zeile')
  const after = rentLedger(withPlan(s, p.payments), { asOf }).rows[0] ?? assert.fail('keine Zeile')
  assert.equal(before.months[1]?.paidCents, 0)
  assert.equal(after.months[1]?.paidCents, 20000, 'der Februar trägt danach 200 € der Zahlung vom 20.02.')
  assert.deepEqual(p.othersAffected, [{ tenancyId: 'a', tenantName: 'Mieter a', unitName: 'Wohnung a', year: 2025, reason: 'shifted', beforeCents: before.arrearsCents, afterCents: after.arrearsCents }])
})

// #888: Mieter seit Januar 2024, Überweisungen ohne Monat erst ab Juli 2024; ein anderer Mieter im Objekt zahlt seit
// Januar, das Konto des Objekts ist also seit Januar geführt. Die Überweisungen tilgen nach § 366 Abs. 2 BGB zuerst die
// ältesten Monate: Januar bis Juni 2024 stehen als (später) bezahlt da, und jeder Monat danach ist sechs Monate im Verzug.
const ISSUE_888_TODAY = '2026-12-12'
const issue888 = (year: number): Snapshot => {
  const since = (id: string) => tenancy(id, { start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 20000 }], baseRents: [{ from: '2024-01', monthlyCents: 60000 }] })
  const payments = [2024, 2025, 2026].flatMap((y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`))
    .flatMap((m) => [pay('b', `${m}-03`, 80000, { id: `b-${m}` }), ...(m >= '2024-07' ? [pay('a', `${m}-03`, 80000, { id: `a-${m}` })] : [])])
  return snapshot([since('a'), since('b')], payments, year)
}
const issueView = (y: number) => ({ snapshot: issue888(y), options: { asOf: ISSUE_888_TODAY } })
const rowA = (l: RentLedger) => l.rows.find((r) => r.tenancyId === 'a') ?? assert.fail('keine Zeile a')
const JAN_JUN_2024 = ['2024-01', '2024-02', '2024-03', '2024-04', '2024-05', '2024-06']

test('#888: ohne Wahl lässt der Plan Monate aus, die erst eine spätere Zahlung getilgt hat, und nennt sie', () => {
  const p = planMarkPaid(issue888(2024), { asOf: ISSUE_888_TODAY }, { tenancyIds: ['a'], through: '2024-06' }, issueView)
  assert.deepEqual(p.payments, [])
  assert.deepEqual(p.paidLater, JAN_JUN_2024.map((month) => ({ tenancyId: 'a', month })))
  // Ein pünktlich bezahlter Monat ist kein solcher Monat.
  assert.deepEqual(planMarkPaid(issue888(2024), { asOf: ISSUE_888_TODAY }, { tenancyIds: ['b'], through: '2024-06' }, issueView).paidLater, [])
})

test('#888: mit includePaidLater geplant wie ein nicht erfasster Monat; danach ist 2024 bis 2026 jeder Monat einmal bezahlt', () => {
  const request = { tenancyIds: ['a'], through: '2024-06', includePaidLater: true as const }
  const p = planMarkPaid(issue888(2024), { asOf: ISSUE_888_TODAY }, request, issueView)
  assert.deepEqual(p.payments.map((x) => [x.month, x.date, x.amountCents]), JAN_JUN_2024.map((m) => [m, rentPaidOn(m, rentDueOn(tenancy('a', { start: '2024-01-01' }), m, 'NW'), ISSUE_888_TODAY), 80000]))
  assert.equal(p.totalCents, 480000)
  assert.deepEqual(p.unresolved, [])
  // Die Nachprüfung sagt, dass die vorhandenen Überweisungen danach den späteren Monaten gelten, in jedem Jahr bis heute.
  assert.deepEqual(p.othersAffected.map((a) => [a.tenancyId, a.year, a.reason, a.beforeCents, a.afterCents]), [
    ['a', 2024, 'shifted', 480000, 0], ['a', 2025, 'shifted', 480000, 0], ['a', 2026, 'shifted', 480000, 0],
  ])
  let paidBefore = 0
  let paidAfter = 0
  for (const y of [2024, 2025, 2026]) {
    const before = rowA(rentLedger(issue888(y), { asOf: ISSUE_888_TODAY }))
    const after = rowA(rentLedger(withPlan(issue888(y), p.payments), { asOf: ISSUE_888_TODAY }))
    assert.deepEqual(after.months.map((m) => m.status), Array(12).fill('paid'), `${y}: jeder Monat bezahlt`)
    assert.deepEqual(after.months.map((m) => m.paidCents), after.months.map((m) => m.sollCents), `${y}: kein Monat doppelt`)
    assert.equal(after.arrearsCents, 0)
    paidBefore += before.paidYearCents
    paidAfter += after.paidYearCents
  }
  assert.equal(paidAfter, paidBefore + p.totalCents, 'gezahlt: unverändert plus die neuen Zahlungen')
})

test('#888: Anfrage und Marke umfassen die Wahl', () => {
  const known = new Set(['a'])
  assert.deepEqual(markPaidRequestOf(2024, { tenancyIds: ['a'], through: '2024-06', includePaidLater: true }, ISSUE_888_TODAY, known), { request: { tenancyIds: ['a'], through: '2024-06', includePaidLater: true } })
  assert.deepEqual(markPaidRequestOf(2024, { tenancyIds: ['a'], through: '2024-06', includePaidLater: 'ja' }, ISSUE_888_TODAY, known), { request: { tenancyIds: ['a'], through: '2024-06' } })
  const request = { tenancyIds: ['a'], through: '2024-06' }
  const p = planMarkPaid(issue888(2024), { asOf: ISSUE_888_TODAY }, request, issueView)
  assert.notEqual(markPaidToken(request, p), markPaidToken({ ...request, includePaidLater: true as const }, p))
})

// Durchsicht zu #888: „damals bezahlt, nicht erfasst“ sind nur Monate vor der ersten erfassten Mietzahlung des
// Mietverhältnisses; eine verspätete Zahlung eines pünktlichen Mieters und der Verzug danach gehören nicht dazu.
test('#888: Voreinstellung bis Dezember mit Häkchen plant nur die Monate vor der ersten erfassten Zahlung; danach kein Guthaben', () => {
  const p = planMarkPaid(issue888(2024), { asOf: ISSUE_888_TODAY }, { tenancyIds: ['a', 'b'], through: '2024-12', includePaidLater: true }, issueView)
  assert.deepEqual(p.payments.map((x) => [x.tenancyId, x.month]), JAN_JUN_2024.map((m) => ['a', m]))
  assert.deepEqual(p.paidLater, JAN_JUN_2024.map((month) => ({ tenancyId: 'a', month })))
  const after = rowA(rentLedger(withPlan(issue888(2026), p.payments), { asOf: ISSUE_888_TODAY }))
  assert.equal(after.closingBalanceCents, 0)
})

test('#888: im Jahr 2026 gibt es keine Monate vor der ersten erfassten Zahlung, auch nicht mit Häkchen', () => {
  const p = planMarkPaid(issue888(2026), { asOf: ISSUE_888_TODAY }, { tenancyIds: ['a', 'b'], through: '2026-12', includePaidLater: true }, issueView)
  assert.deepEqual(p.paidLater, [])
  assert.ok(!p.payments.some((x) => x.month <= '2026-04'), 'keine Zahlung für Januar bis April 2026')
})

test('#888: eine verspätete Zahlung eines pünktlichen Mieters wird mit Häkchen nicht noch einmal geplant', () => {
  const months12 = Array.from({ length: 11 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`)
  const payments = months12.map((m) => (m === '2025-03' ? pay('b', '2025-04-01', 80000) : pay('b', `${m}-03`, 80000)))
  const p = plan(snapshot([tenancy('b')], payments), '2025-11-20', ['b'], '2025-11')
  const q = planMarkPaid(snapshot([tenancy('b')], payments), { asOf: '2025-11-20' }, { tenancyIds: ['b'], through: '2025-11', includePaidLater: true })
  assert.deepEqual(p.payments, [])
  assert.deepEqual(q.payments, [])
  assert.deepEqual(q.paidLater, [])
})

test('#888: pünktliche Teilzahlung und Rest später: mit Häkchen kein Plan', () => {
  const t = tenancy('a', { start: '2025-03-01', prepayments: [{ from: '2025-03', monthlyCents: 20000 }], baseRents: [{ from: '2025-03', monthlyCents: 60000 }] })
  const s = snapshot([t], [pay('a', '2025-03-03', 50000), pay('a', '2025-04-20', 30000)])
  const p = planMarkPaid(s, { asOf: '2025-05-01' }, { tenancyIds: ['a'], through: '2025-03', includePaidLater: true })
  // Die 300 € vom 20.04. tilgen zuerst die Vorauszahlung April; vom März bleiben 200 € offen, mit und ohne Häkchen gleich,
  // nie das volle Soll.
  assert.deepEqual(p.paidLater, [])
  assert.deepEqual(p.payments, plan(s, '2025-05-01', ['a'], '2025-03').payments)
  assert.deepEqual(p.payments.map((x) => [x.month, x.amountCents]), [['2025-03', 20000]])
})

// #911: Die erste erfasste Mietzahlung (10.02.) nennt im Verwendungszweck den Januar, der Februar fehlt. Ein ausdrücklich
// genannter Monat fällt nicht still aus der Erfassung: Das Konto des Mietverhältnisses beginnt mit ihm, solange er im
// Mietverhältnis liegt und unmittelbar an den Beginn der Erfassung grenzt.
const ISSUE_911_TODAY = '2026-01-20'
const MAR_DEC_2025 = Array.from({ length: 10 }, (_, i) => `2025-${String(i + 3).padStart(2, '0')}`)
const issue911 = (extra: SnapshotPayment[] = [], year = 2025): Snapshot => snapshot([tenancy('a')], [
  pay('a', '2025-02-10', 80000, { designatedMonth: '2025-01' }),
  ...MAR_DEC_2025.map((m) => pay('a', `${m}-03`, 80000, { designatedMonth: m })),
  ...extra,
], year)
const rowOf = (l: RentLedger, id = 'a') => l.rows.find((r) => r.tenancyId === id) ?? assert.fail(`keine Zeile ${id}`)
// Saldo des Jahres und des Folgejahres (Januar 2026 unbezahlt, also ohne Guthaben nicht gedeckt).
const assertBalanced = (with2025: Snapshot, with2026: Snapshot): void => {
  const y2025 = rowOf(rentLedger(with2025, { asOf: ISSUE_911_TODAY }))
  assert.deepEqual(y2025.months.map((m) => m.status), Array(12).fill('paid'))
  assert.equal(y2025.closingBalanceCents, 0, 'kein Guthaben im Jahr der Lücke')
  assert.equal(y2025.arrearsCents, 0)
  assert.equal(y2025.designatedOutside, undefined, 'die Zahlung für Januar zählt für den Januar')
  const y2026 = rowOf(rentLedger(with2026, { asOf: ISSUE_911_TODAY }))
  assert.equal(y2026.openingBalanceCents, 0, 'kein Guthaben im Folgejahr')
  assert.equal(y2026.months[0]?.paidCents, 0, 'der Januar 2026 ist nicht aus einem Guthaben bezahlt')
}

test('#911: Februar über „Monate als bezahlt erfassen“ nachgetragen, danach ist das Mietkonto ausgeglichen, auch im Folgejahr', () => {
  const p = plan(issue911(), ISSUE_911_TODAY, ['a'], '2025-12')
  assert.deepEqual(months(p.payments), [['a', '2025-02', '2025-02-05', 80000]])
  assert.deepEqual(p.unresolved, [])
  assert.deepEqual(p.othersAffected, [])
  assertBalanced(withPlan(issue911(), p.payments), withPlan(issue911([], 2026), p.payments))
})

test('#911: Februar von Hand angelegt, mit und ohne Monat laut Verwendungszweck: ausgeglichen', () => {
  for (const over of [{ designatedMonth: '2025-02' }, {}]) {
    const feb = pay('a', '2025-02-03', 80000, over)
    assertBalanced(issue911([feb]), issue911([feb], 2026))
  }
})

test('#911: ohne den nachgetragenen Februar zählt die Zahlung für Januar, der Februar ist offen und wird angeboten', () => {
  const row = rowOf(rentLedger(issue911(), { asOf: ISSUE_911_TODAY }))
  assert.deepEqual(row.months.slice(0, 2).map((m) => [m.status, m.paidCents]), [['paid', 80000], ['open', 0]])
  assert.equal(row.ledgerStart, undefined, 'das Konto beginnt mit dem Mietverhältnis im Januar')
  assert.equal(row.closingBalanceCents, -80000)
})

test('#911: ein anderes Mietverhältnis im Objekt beginnt die Erfassung nicht mit dem genannten Monat', () => {
  const b = tenancy('b')
  const bPayments = ['02', ...MAR_DEC_2025.map((m) => m.slice(5))].map((m) => pay('b', `2025-${m}-03`, 80000))
  const s = issue911()
  const both = rentLedger({ ...snapshot([tenancy('a'), b], [...s.payments, ...bPayments]) }, { asOf: ISSUE_911_TODAY })
  const alone = rentLedger(snapshot([b], bPayments), { asOf: ISSUE_911_TODAY })
  assert.deepEqual(rowOf(both, 'b'), rowOf(alone, 'b'))
  assert.equal(rowOf(both, 'b').months[0]?.status, 'notRecorded')
  assert.equal(rowOf(both, 'a').months[0]?.status, 'paid')
})

test('#911: ein genannter Monat vor dem Beginn des Mietverhältnisses oder mit Lücke zum Beginn der Erfassung bleibt wie bisher', () => {
  // Vor dem Beginn (krumm, nicht kaputt): wirkt wie keine Bestimmung und steht in designatedOutside.
  const late = tenancy('a', { start: '2025-02-01', prepayments: [{ from: '2025-02', monthlyCents: 20000 }], baseRents: [{ from: '2025-02', monthlyCents: 60000 }] })
  const before = pay('a', '2025-03-10', 80000, { designatedMonth: '2025-01' })
  const r1 = rowOf(rentLedger(snapshot([late], [before]), { asOf: '2025-03-20' }))
  assert.equal(r1.ledgerStart, '2025-03-01')
  assert.deepEqual(r1.designatedOutside, [before.id])
  assert.deepEqual(r1.months.slice(1, 3).map((m) => m.status), ['notRecorded', 'paid'])
  // Mit Lücke: Der Februar ist nicht erfasst und nicht genannt; offen wird er nicht.
  const gap = pay('a', '2025-03-10', 80000, { designatedMonth: '2025-01' })
  const r2 = rowOf(rentLedger(snapshot([tenancy('a')], [gap]), { asOf: '2025-03-20' }))
  assert.equal(r2.ledgerStart, '2025-03-01')
  assert.deepEqual(r2.designatedOutside, [gap.id])
  assert.deepEqual(r2.months.slice(0, 3).map((m) => m.status), ['notRecorded', 'notRecorded', 'paid'])
})

// #913: Die erste erfasste Mietzahlung (28.01.) nennt den Februar. Das Konto beginnt mit dem Februar; der Januar ist nicht
// erfasst. „Monate als bezahlt erfassen“ plant ihn deshalb nicht als offenen Rest, sondern nur wie jeden nicht erfassten
// Monat rückwirkend (§ 366 Abs. 1 BGB, laut Verwendungszweck), und danach ist das Konto ausgeglichen.
const since2020a = tenancy('a', { start: '2020-01-01', prepayments: [{ from: '2020-01', monthlyCents: 20000 }], baseRents: [{ from: '2020-01', monthlyCents: 60000 }] })
const AHEAD_913 = Array.from({ length: 11 }, (_, i) => [`2025-${String(i + 1).padStart(2, '0')}`, `2025-${String(i + 2).padStart(2, '0')}`] as const)
const issue913 = (): Snapshot => snapshot([since2020a], AHEAD_913.map(([m, next]) => pay('a', `${m}-${m === '2025-02' ? 27 : 28}`, 80000, { designatedMonth: next })))

test('#913: der Januar vor dem genannten Folgemonat ist nicht erfasst, kein Rückstand und nicht als offen geplant', () => {
  const s = issue913()
  const before = rowOf(rentLedger(s, { asOf: '2025-12-20' }))
  assert.equal(before.months[0]?.status, 'notRecorded')
  assert.equal(before.arrearsCents, 0)
  assert.equal(before.ledgerStartNamed, true)
  const p = plan(s, '2025-12-20', ['a'], '2025-12')
  assert.deepEqual(p.payments.map((x) => [x.month, x.amountCents]), [['2025-01', 80000]], 'nur rückwirkend, Februar bis Dezember sind bezahlt')
  assert.deepEqual(p.unresolved, [])
  assert.deepEqual(p.othersAffected, [])
  const after = rowOf(rentLedger(withPlan(s, p.payments), { asOf: '2025-12-20' }))
  assert.ok(after.months.every((m) => m.status === 'paid'))
  assert.equal(after.closingBalanceCents, 0)
})

// #918: Eine Rückzahlung vor dem Beginn des Kontos zählt im Saldo, nicht im Rückstand. Tragen Monate davor als bezahlt
// nach, rückt sie ins Konto, ein späterer Monat ist weniger getilgt (Status bleibt „teilweise“), und der Rückstand steigt
// um die Rückzahlung. Der Plan muss das nennen.
test('#918: Rückzahlung rückt ins Konto: der Plan nennt das Mietverhältnis mit dem Rückstand vorher und nachher', () => {
  const payments = [pay('a', '2025-02-05', -30000), ...['02', '03', '04', '05'].map((m) => pay('a', `2025-${m}-27`, 70000))]
  const s = snapshot([tenancy('a')], payments)
  const before = rentLedger(s, { asOf: '2025-06-15' }).rows[0] ?? assert.fail('keine Zeile')
  assert.equal(before.ledgerStart, '2025-03-01', 'Dauerauftrag zum Monatsende: Konto ab März')
  const p = plan(s, '2025-06-15', ['a'], '2025-02')
  assert.deepEqual(p.payments.map((x) => x.month), ['2025-01', '2025-02'])
  const after = rentLedger(withPlan(s, p.payments), { asOf: '2025-06-15' }).rows[0] ?? assert.fail('keine Zeile')
  assert.equal(after.arrearsCents, before.arrearsCents + 30000, 'die Rückzahlung steht jetzt im Rückstand')
  assert.deepEqual(p.othersAffected.map((a) => [a.tenancyId, a.reason, a.beforeCents, a.afterCents]), [['a', 'earlierBookings', before.arrearsCents, after.arrearsCents]])
})

// #922: Die Verrechnung der Vergütung für Hauswarttätigkeiten entsteht aus den erfassten Zahlungen. Lässt der Plan Monate
// mitzählen, die bisher nicht erfasst waren, bekommen sie ihre Verrechnung; der Plan legt nur an, was danach fehlt.
test('#922: Monate als bezahlt erfassen zieht die Verrechnung der Hauswartvergütung ab', () => {
  const fees = [{ from: '2025-01', monthlyCents: 50000 }, { from: '2025-04', monthlyCents: 40000 }]
  const a = tenancy('a', { prepayments: [], baseRents: [{ from: '2025-01', monthlyCents: 50000 }], caretakerFees: fees })
  const transfers = ['06', '07', '08', '09', '10', '11', '12'].map((m) => pay('a', `2025-${m}-03`, 10000))
  const s = snapshot([a], transfers)
  const before = rentLedger(s, { asOf: '2025-12-20' }).rows[0] ?? assert.fail('keine Zeile')
  assert.equal(before.ledgerStart, '2025-06-01', 'April und Mai nur teilweise verrechnet: Konto ab Juni')
  const p = plan(s, '2025-12-20', ['a'], '2025-05')
  assert.deepEqual(p.payments.map((x) => [x.month, x.amountCents]), [['2025-04', 10000], ['2025-05', 10000]])
  assert.deepEqual(p.unresolved, [])
  const after = rentLedger(snapshot([a], [...transfers, ...p.payments.map((x) => pay('a', x.date, x.amountCents, { designatedMonth: x.month }))]), { asOf: '2025-12-20' }).rows[0] ?? assert.fail('keine Zeile')
  assert.equal(after.ledgerStart, undefined)
  assert.ok(after.months.every((m) => m.status === 'paid'), JSON.stringify(after.months.map((m) => m.status)))
  assert.equal(after.closingBalanceCents, 0)
})

// #923: Dieselbe Ursache bei einem anderen Mietverhältnis. Mieter a hat Januar bis März ganz verrechnet, April und Mai
// nichts, und überweist ab Juni; „bezahlt“ für b bis Mai rückt den Beginn der Erfassung im Objekt auf Januar. Die Vorschau
// nennt den Rückstand von a, den das Mietkonto danach zeigt.
test('#923: die Vorschau nennt bei anderen Mietverhältnissen mit Hauswartvergütung den Rückstand des Mietkontos', () => {
  const rent = { prepayments: [], baseRents: [{ from: '2025-01', monthlyCents: 50000 }] }
  const a = tenancy('a', { ...rent, caretakerFees: [{ from: '2025-01', monthlyCents: 50000 }, { from: '2025-04', monthlyCents: 0 }] })
  const b = tenancy('b', rent)
  const transfers = ['a', 'b'].flatMap((id) => ['06', '07', '08', '09', '10', '11', '12'].map((m) => pay(id, `2025-${m}-03`, 50000)))
  const p = plan(snapshot([a, b], transfers), '2025-12-20', ['b'], '2025-05')
  const after = rentLedger(snapshot([a, b], [...transfers, ...p.payments.map((x) => pay(x.tenancyId, x.date, x.amountCents, { designatedMonth: x.month }))]), { asOf: '2025-12-20' })
  const rowA = after.rows.find((r) => r.tenancyId === 'a') ?? assert.fail('keine Zeile a')
  assert.equal(rowA.arrearsCents, 100000, 'April und Mai offen')
  assert.deepEqual(p.othersAffected.filter((x) => x.tenancyId === 'a').map((x) => [x.beforeCents, x.afterCents]), [[0, rowA.arrearsCents]])
})

// Durchsicht #922, Muss 1: Ohne erfasste Mietzahlung im Objekt stehen nur teilweise verrechnete Monate als „offen“, nicht
// als „nicht erfasst“, und ohne ihre Verrechnung (caretaker.ts bildet ohne Erfassung nur ganz verrechnete Monate). Mit dem
// Plan beginnt die Erfassung, jeder Monat bekommt seine Verrechnung; der Plan legt deshalb auch hier nur an, was fehlt.
test('#922 Durchsicht: ohne erfasste Mietzahlung im Objekt zieht der Plan die Verrechnung ebenfalls ab', () => {
  const fees = [{ from: '2025-01', monthlyCents: 50000 }, { from: '2025-04', monthlyCents: 40000 }]
  const a = tenancy('a', { prepayments: [], baseRents: [{ from: '2025-01', monthlyCents: 50000 }], caretakerFees: fees })
  const p = plan(snapshot([a], []), '2025-12-20', ['a'], '2025-05')
  assert.deepEqual(p.payments.map((x) => [x.month, x.amountCents]), [['2025-04', 10000], ['2025-05', 10000]])
  const after = rentLedger(snapshot([a], p.payments.map((x) => pay('a', x.date, x.amountCents, { designatedMonth: x.month }))), { asOf: '2025-12-20' }).rows[0] ?? assert.fail('keine Zeile')
  assert.deepEqual(after.months.slice(0, 5).map((m) => m.status), ['paid', 'paid', 'paid', 'paid', 'paid'])
  assert.ok(after.closingBalanceCents <= 0, `kein Guthaben aus dem Plan: ${after.closingBalanceCents}`)
})
