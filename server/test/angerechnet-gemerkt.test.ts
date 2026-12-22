// Was abgeschlossene Abrechnungen an offenen Vorauszahlungen in ihren Saldo genommen haben (#790), wird je eingefrorenem
// Bestand und Objekt gemerkt (#1084, `rememberedAbsorbed` in snapshot.ts): Die Steuer eines Objekts baut drei bis vier
// Schnappschüsse, und jeder ging vorher erneut über alle Abschlüsse des Objekts. Geprüft: Der eingefrorene Bestand ergibt
// in jedem Zeitraum dieselben Mietverhältnisse wie derselbe Bestand offen, ein anderer Bestand rechnet neu, und ein
// Bestand mit Umsatzsteuer (Monate am Mietverhältnis je Zeitraum) wird nicht gemerkt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { frozenSettlementOf, snapshotFor } from '../src/snapshot.ts'
import { deepFreeze } from '../src/db/stockCache.ts'
import { CALENDAR_RULES, calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'

type Source = Parameters<typeof snapshotFor>[0]
type Tenancy = Source['tenancies'][number]

const mieter = (id: string, unitId: string, monthlyCents: number): Tenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
  prepayments: [{ from: '2020-01', monthlyCents }], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }],
})
const haus = (tenancies: Tenancy[], closedSettlements: Source['closedSettlements'] = []): Source => ({
  properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
  units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 40, participates: true }],
  tenancies,
  costItems: [{ id: 'gs', propertyId: 'objekt-1', period: calendarPeriod(2024), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area' }],
  meters: [], readings: [], payments: [], closedSettlements, heatingPlants: [],
})

// Abgeschlossen mit 100 € Vorauszahlung im Monat; danach steht die Staffel auf 150 €, die Abrechnung hat also je Monat
// 50 € zu wenig angerechnet, und diese Monate trägt jedes Mietverhältnis als `absorbedPrepayments`.
function closedHouse(): Source {
  const before = haus([mieter('t1', 'u1', 10000), mieter('t2', 'u2', 10000)])
  const settlement = computeSettlement(snapshotFor(before, 'objekt-1', calendarYearPeriod(2024)))
  const closed = { propertyId: 'objekt-1', period: calendarPeriod(2024), closedAt: '2025-03-01T10:00:00.000Z', settlement, ...frozenSettlementOf(settlement) }
  return haus([mieter('t1', 'u1', 15000), mieter('t2', 'u2', 15000)], [closed])
}

const absorbedIn = (source: Source, year: number) =>
  snapshotFor(source, 'objekt-1', calendarYearPeriod(year)).tenancies.map((t) => [t.id, t.absorbedPrepayments ?? null])

test('angerechnete Vorauszahlungen: eingefroren wie offen, in jedem Zeitraum', () => {
  const open = closedHouse()
  const frozen = deepFreeze(closedHouse())
  const first = absorbedIn(open, 2024)
  assert.ok(first.every(([, a]) => Array.isArray(a) && a.length === 1), 'beide Mietverhältnisse tragen die Unterdeckung')
  for (const year of [2023, 2024, 2025, 2024]) assert.deepEqual(absorbedIn(frozen, year), absorbedIn(open, year), String(year))
  // Gemerkt: dieselbe Liste in zwei Zeiträumen.
  const a = snapshotFor(frozen, 'objekt-1', calendarYearPeriod(2024)).tenancies[0]?.absorbedPrepayments ?? assert.fail('keine Angabe')
  const b = snapshotFor(frozen, 'objekt-1', calendarYearPeriod(2025)).tenancies[0]?.absorbedPrepayments ?? assert.fail('keine Angabe')
  assert.equal(a, b)
  assert.ok(Object.isFrozen(a) && Object.isFrozen(a[0]) && Object.isFrozen(a[0]?.parts[0]), 'das Gemerkte ist eingefroren')
})

test('angerechnete Vorauszahlungen: ein anderer Bestand rechnet neu', () => {
  const one = deepFreeze(closedHouse())
  const changed = closedHouse()
  const t1 = changed.tenancies[0] ?? assert.fail('kein Mietverhältnis')
  const other = deepFreeze({ ...changed, tenancies: [{ ...t1, prepayments: [{ from: '2020-01', monthlyCents: 20000 }] }, ...changed.tenancies.slice(1)] })
  const sollOf = (source: Source) => snapshotFor(source, 'objekt-1', calendarYearPeriod(2024)).tenancies[0]?.absorbedPrepayments?.[0]?.parts[0]?.sollCents
  assert.equal(sollOf(one), 15000)
  assert.equal(sollOf(other), 20000)
})
