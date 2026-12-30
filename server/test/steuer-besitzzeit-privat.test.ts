// Privater Teil der Kosten im Jahr eines Kaufs oder Verkaufs (#1434), mit Handrechnung.
//
// Eingetragen sind die Kosten der eigenen Besitzzeit; dann zählt auch die Eigennutzung nur in ihr, mit derselben Regel wie die Kürzung
// bei verbilligter Vermietung (ownedWindow.ts). Die Abrechnung an die Mieter bleibt, wie sie ist.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, taxReport, taxReportFor } from '../src/calc.ts'
import { snapshotFor, snapshotOf, type Snapshot, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import type { TaxExpenseItem, TaxReport } from '../../shared/types.ts'
import { dayByDay, nextDay, supports, usageOn, eachDay } from '../testing/dayByDay.ts'
import { TAX_STOCK_PROPERTY } from '../testing/taxStock.ts'
import { ownershipDistributionStock } from '../testing/branchStocks.ts'

type Ownership = { from?: string; transferMonth?: string }
const BOUGHT: Ownership = { from: '2025-07-01' }
const SOLD: Ownership = { transferMonth: '2025-07' }
const FROM_OCTOBER = '2025-10-01'
const FROM_JULY = '2025-07-01'

// A ist vermietet (1 Person), B steht leer und wird ab `selfFrom` selbst genutzt (2 Personen), je 50 m² und ein Rauchwarnmelder.
const house = (selfFrom: string, items: SnapshotCostItem[]): SnapshotSource & Pick<Snapshot, 'equipment'> => ({
  units: [
    { id: 'a', name: 'A', areaM2: 50, participates: true },
    { id: 'b', name: 'B', areaM2: 50, participates: true, selfPersons: 2, usageChanges: [{ from: selfFrom, usage: 'eigen' }] },
  ] satisfies SnapshotUnit[],
  tenancies: [{ id: 't', unitId: 'a', tenantName: 't', persons: 1, personHistory: [{ from: '2010-01-01', persons: 1 }], start: '2010-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2010-01', monthlyCents: 50000 }] }] satisfies SnapshotTenancy[],
  costItems: items,
  equipment: ['a', 'b'].map((unitId) => ({ id: `rwm-${unitId}`, unitId, kind: 'smokeAlarm' as const, label: 'Rauchwarnmelder', quantity: 1, installedOn: '2015-01-01', removedOn: null, ownership: 'owned' as const, responsible: null })),
  meters: [{ id: 'za', unitId: 'a', type: 'kaltwasser', name: 'A' }, { id: 'zb', unitId: 'b', type: 'kaltwasser', name: 'B' }],
  // A: je Halbjahr 10 m³. B: 8 m³, erst ab der Eigennutzung.
  readings: [
    ...[['2024-12-31', 0], ['2025-06-30', 10], ['2025-12-31', 20]].map(([date, value], i) => ({ id: `a${i}`, meterId: 'za', date: String(date), value: Number(value) })),
    ...[['2024-12-31', 0], [nextDay(selfFrom, -1), 0], ['2025-12-31', 8]].map(([date, value], i) => ({ id: `b${i}`, meterId: 'zb', date: String(date), value: Number(value) })),
  ],
  payments: [], closedSettlements: [],
})
const cost = (id: string, over: Partial<SnapshotCostItem>): SnapshotCostItem => ({ id, period: calendarPeriod(2025), category: 'Müllbeseitigung', description: id, amountCents: 120000, key: 'area', ...over })
const ITEMS: SnapshotCostItem[] = [
  cost('area', {}), cost('units', { key: 'units' }), cost('custom', { key: 'custom', customShares: { a: 50, b: 50 } }),
  cost('devices', { key: 'devices', deviceKind: 'smokeAlarm' }), cost('notAllocable', { category: 'Nicht umlagefähig' }),
  cost('direct', { key: 'direct', directUnitId: 'b' }), cost('directNotAllocable', { category: 'Nicht umlagefähig', key: 'direct', directUnitId: 'b' }),
  cost('persons', { key: 'persons' }), cost('meter', { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser' }),
]
const report = (s: ReturnType<typeof house>, ownership?: Ownership): TaxReport => taxReport({ ...snapshotOf(s, 2025), equipment: s.equipment, ...(ownership ? { ownership } : {}) })
const itemOf = (r: TaxReport, id: string): TaxExpenseItem => r.expenses.items.find((x) => x.costItemId === id) ?? assert.fail(`keine Position ${id}`)
const privateOf = (r: TaxReport): Record<string, number> => Object.fromEntries(ITEMS.map((c) => [c.id, itemOf(r, c.id).privateCents]))

test('Kauf zum 01.07., Eigennutzung ab 01.10.: Der private Teil zählt 92 von 184 Tagen, bei jedem Schlüssel', () => {
  // Fläche, Einheiten, Anteile, Geräte: 1.200 € × 1/2 × 92/184 = 300 €. Direkt: 1.200 € × 92/184 = 600 €.
  // Personentage: B selbst genutzt 2 × 92 = 184, B leer 92, A 184: 1.200 € × 184/460 = 480 €.
  // Verbrauch: laut Abrechnung A 857,14 €, davon 10 von 20 m³ in der Besitzzeit, B 342,86 €: 1.200 € × 342,86/771,43 = 533,34 €.
  assert.deepEqual(privateOf(report(house(FROM_OCTOBER, ITEMS), BOUGHT)), {
    area: 30000, units: 30000, custom: 30000, devices: 30000, notAllocable: 30000, direct: 60000, directNotAllocable: 60000, persons: 48000, meter: 53334,
  })
})

test('Verkauf zum 01.07., Eigennutzung erst danach: Nichts ist privat, denn genutzt hat sie der Käufer', () => {
  const r = report(house(FROM_JULY, ITEMS), SOLD)
  assert.deepEqual(privateOf(r), Object.fromEntries(ITEMS.map((c) => [c.id, 0])))
  assert.equal(r.usageChangedUnits, undefined, 'der Wechsel liegt nach dem Verkauf')
  assert.equal(r.selfOccupiedExists, false)
})

test('Der Kauf ändert die Abrechnung an die Mieter nicht, und ohne Kauf im Jahr bleibt es beim Eigenanteil der Abrechnung', () => {
  const s = house(FROM_OCTOBER, ITEMS)
  const plain = snapshotOf(s, 2025)
  assert.deepEqual(computeSettlement({ ...plain, ownership: BOUGHT }), computeSettlement(plain))
  const before = report(s)
  // 1.200 € × 1/2 × 92/365 = 151,23 €
  assert.equal(itemOf(before, 'area').privateCents, 15123)
  for (const ownership of [{ from: '2025-01-01' }, { from: '2020-05-01' }, { transferMonth: '2026-01' }, { from: '2026-03-01' }]) assert.deepEqual(report(s, ownership), before, JSON.stringify(ownership))
})

test('Einzelbetrag für die eigene Wohnung: Er ist ausdrücklich so eingetragen und bleibt', () => {
  const s = house(FROM_OCTOBER, [cost('amounts', { key: 'amounts', tenancyAmounts: { t: 100000 }, selfAmounts: { b: 20000 } })])
  assert.deepEqual([itemOf(report(s), 'amounts').privateCents, itemOf(report(s, BOUGHT), 'amounts').privateCents], [20000, 20000])
})

test('Kein Verbrauch in der Besitzzeit: Aufgeteilt wird nach Fläche und Tagen', () => {
  const s = house(FROM_OCTOBER, ITEMS)
  s.readings = s.readings.map((r) => ({ ...r, value: r.date < '2025-06-30' ? 0 : r.meterId === 'za' ? 10 : 0 }))
  const item = itemOf(report(s, BOUGHT), 'meter')
  assert.deepEqual([item.allocation, item.privateCents], ['area', 30000])
  assert.ok(item.steps.some((x) => String(x.value).startsWith('In Ihrer Besitzzeit gibt es nichts, wonach')))
})

test('Kosten nach dem Verkauf: Es zählt die Eigennutzung im letzten eigenen Jahr', () => {
  // Verkauf zum 01.07.2025, Eigennutzung ab 01.04.2025: 91 von 181 Tagen, 1.200 € × 1/2 × 91/181 = 301,66 €; direkt B 603,31 €.
  const s = house('2025-04-01', [{ ...cost('spaet', {}), period: calendarPeriod(2026) }, { ...cost('direkt', { key: 'direct', directUnitId: 'b' }), period: calendarPeriod(2026) }])
  const r = taxReport({ ...snapshotOf(s, 2026), ownership: SOLD })
  assert.deepEqual([itemOf(r, 'spaet').privateCents, itemOf(r, 'direkt').privateCents], [30166, 60331])
  assert.ok(itemOf(r, 'spaet').steps.some((x) => x.label === 'Besitzzeit' && String(x.value).includes('01.01.2025 bis 30.06.2025')))
})

test('Verteilung nach § 82b EStDV im Kaufjahr: Die Raten rechnen mit dem Betrag nach dem privaten Teil der Besitzzeit', () => {
  // 1.200 € − 300 € = 900 €, auf drei Jahre 300 € (vorher 1.048,77 € und 349,59 €).
  const s = house(FROM_OCTOBER, [cost('dach', { category: 'Nicht umlagefähig', spreadYears: 3 })])
  const dach = itemOf(report(s, BOUGHT), 'dach')
  assert.deepEqual([dach.privateCents, dach.spread?.baseCents, dach.deductibleCents], [30000, 90000, 30000])
})

test('Invariante: Der private Teil ist die Summe der Tage der Eigennutzung in der Besitzzeit, die Teile ergeben den Betrag', () => {
  const seen = { checked: 0, self: 0, keys: new Set<string>() }
  const failures: string[] = []
  for (let seed = 1; seed <= 400; seed++) {
    const { source, year, bought, sold } = ownershipDistributionStock(seed)
    const period = calendarYearPeriod(year)
    const snapshot = snapshotFor(source, TAX_STOCK_PROPERTY, period)
    const { transferMonth } = snapshot.ownership ?? {}
    const window = { from: bought ?? period.from, to: transferMonth !== undefined && sold !== null ? nextDay(`${transferMonth}-01`, -1) : period.to }
    if (window.to < window.from) continue
    const tax = taxReportFor(source, TAX_STOCK_PROPERTY, year)
    for (const item of snapshot.costItems) {
      const row = tax.expenses.items.find((r) => r.costItemId === item.id)
      if (!row) continue
      assert.equal(row.privateCents + row.deductibleCents + (row.gratuitousCents ?? 0) + (row.deferredCents ?? 0), row.amountCents, `Startwert ${seed}, ${item.id}`)
      if (!['area', 'units', 'persons', 'custom', 'devices', 'external', 'meter'].includes(item.key) || !supports(snapshot, item)) continue
      if (item.operatingPower || item.doneByCaretaker || (item.notAgreedTenancyIds ?? []).length > 0) continue
      const [own, whole] = [dayByDay(snapshot, item, window), dayByDay(snapshot, item)]
      if (own.kind !== 'shares' || whole.kind !== 'shares' || whole.overlap || own.negativeRest || whole.negativeRest || [own, whole].some((x) => (x.exact.get('mainMeterRest') ?? 0) * item.amountCents < 0 || x.selfRest * item.amountCents < 0) || row.allocation !== 'settlement') continue
      if (snapshot.units.some((u) => eachDay(window.from, window.to).some((d) => usageOn(u, d) === 'ausgenommen'))) continue
      // Was vereinbarte Anteile oder lückenlose Zähler offen lassen, gehört nach Fläche und Tagen allen (#1509): derselbe Teil wie bei einer Position nach Fläche.
      const byArea = dayByDay(snapshot, { ...item, key: 'area', participantUnitIds: null }, window)
      const areaPart = byArea.kind === 'shares' ? (byArea.exact.get('selfUse') ?? 0) / item.amountCents : 0
      // Fehlt am Hauptzähler Wohnungen der Messwert, gehört der ganze Rest ihnen, nach Fläche und Tagen: die bewohnten ohne Zähler oder in
      // einer Lücke. Wie viel die Abrechnung davon als Eigenanteil führt (`selfRest`), zählt nicht.
      const days = eachDay(window.from, window.to)
      const lacking = own.gaps === undefined || own.gaps.size === 0 ? [] : snapshot.units.flatMap((u) => {
        const g = own.gaps?.get(u.id)
        const takes = (!item.participantUnitIds || item.participantUnitIds.includes(u.id)) && !(u.noConnection ?? []).some((x) => x === item.meterType) && !snapshot.units.some((x) => x.parentUnitId === u.id)
        const read = g ? g.measured : snapshot.meters.some((m) => (m.unitId === u.id || (u.parentUnitId != null && m.unitId === u.parentUnitId)) && m.type === item.meterType && snapshot.readings.some((r) => r.meterId === m.id))
        if (!takes || (read && !g)) return []
        const mine = days.filter((d) => usageOn(u, d) === 'eigen').length
        return [read && g ? { size: u.areaM2, mine: g.ownerInWindow, others: g.tenantInWindow } : { size: u.areaM2, mine, others: days.filter((d) => usageOn(u, d) !== 'eigen' && snapshot.tenancies.some((t) => t.unitId === u.id && t.start <= d && (!t.end || t.end >= d))).length }]
      })
      const measured = lacking.length > 0
      // Ohne eingetragene Fläche zählt eine Einheit mit der durchschnittlichen der übrigen, je Tag ohne Messwert (#1605, #1613).
      const sum = (of: (x: (typeof lacking)[number]) => number): number => lacking.reduce((a, x) => a + of(x), 0)
      const sizedDays = sum((x) => (x.size > 0 ? x.mine + x.others : 0))
      const average = sizedDays > 0 ? sum((x) => x.size * (x.mine + x.others)) / sizedDays : 1
      const weigh = (of: (x: (typeof lacking)[number]) => number): number => sum((x) => (sizedDays > 0 && x.size > 0 ? x.size : average) * of(x))
      const all = weigh((x) => x.mine + x.others)
      const [kept, ownPart] = [(own.exact.get('mainMeterRest') ?? 0) + own.selfRest, measured && all > 0 ? weigh((x) => x.mine) / all : areaPart]
      const expected = (own.exact.get('selfUse') ?? 0) - own.selfRest + (own.exact.get('customRest') ?? 0) * areaPart + kept * ownPart
      seen.checked++
      if (expected !== 0) { seen.self++; seen.keys.add(item.key) }
      if (Math.abs(row.privateCents - expected) > Math.max(3, Math.abs(item.amountCents) * 0.0001)) failures.push(`Startwert ${seed}, ${item.id} (${item.key}), ${window.from} bis ${window.to}: privat ${row.privateCents} ct, Tag für Tag ${expected.toFixed(1)} ct von ${item.amountCents}`)
    }
  }
  assert.deepEqual(failures.slice(0, 5), [], `${failures.length} Abweichungen`)
  assert.ok(seen.self > 100 && seen.keys.size >= 6, `geprüft ${seen.checked}, mit Eigennutzung ${seen.self}, Schlüssel ${[...seen.keys]}`)
})
