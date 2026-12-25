// Ein Mietverhältnis ohne lesbaren Einzug (#1374, #1343): **Jeder Weg zu einem Schnappschuss** sagt denselben Satz mit
// Mietverhältnis und Wohnung, bevor irgendetwas mit dem Einzug rechnet. Vorher sagte ihn die Abrechnung des Objekts; die
// der Heizanlage scheiterte seit der Umstellung auf shared/time mitten im Rechnen mit der rohen Meldung der Zeitlogik
// („Kein Datum der Form JJJJ-MM-TT“), bei fehlendem Feld mit einem TypeError.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { heatingSnapshotFor, snapshotFor, snapshotOf, TenancyStartMissing } from '../src/snapshot.ts'
import { calendarYearPeriod, periodContaining, periodsBetween, rulesOf } from '../../shared/period.ts'
import { baseCompareStock } from '../testing/kernelStocks.ts'
import { plantRules } from '../../shared/heatingPeriod.ts'

type Source = Parameters<typeof snapshotFor>[0]
const SENTENCE = /^Beim Mietverhältnis „Muster“ \(Wohnung „EG“\) fehlt der Einzug oder er ist kein Datum\. Tragen Sie ihn in den Stammdaten ein/

const source = (start: unknown): Source => ({
  properties: [{ id: 'h', name: 'Haus', kind: 'mfh', cableBuiltBeforeDec2021: null }, { id: 'x', name: 'Anderes', kind: 'mfh', cableBuiltBeforeDec2021: null }],
  units: [{ id: 'u1', propertyId: 'h', name: 'EG', areaM2: 60, participates: true }, { id: 'u2', propertyId: 'h', name: 'OG', areaM2: 60, participates: true }, { id: 'ux', propertyId: 'x', name: 'Laden', areaM2: 40, participates: true }],
  tenancies: [
    { id: 't1', unitId: 'u1', tenantName: 'Muster', persons: 2, personHistory: [], ...(start === undefined ? {} : { start }), end: null, prepayments: [{ from: '2020-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 8000 }] },
    { id: 't2', unitId: 'u2', tenantName: 'Becker', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] },
  ],
  meters: [], readings: [], payments: [], closedSettlements: [], closedHeatingSettlements: [],
  costItems: [{ id: 'c1', propertyId: 'h', period: '2023-05', category: 'Heizkosten', description: 'Gas', amountCents: 240000, key: 'area', heatingPlantId: 'hp1' }],
  heatingPlants: [{ id: 'hp1', propertyId: 'h', name: 'Kessel', periodStartMonth: 5, periodChanges: [], separateSpans: [{ from: '2020-05' }] }],
} as unknown as Source)
const plant = { periodStartMonth: 5, periodChanges: [], separateSpans: [{ from: '2020-05' }] }
const h = periodContaining(plantRules(plant as never, { startMonth: 1, changes: [] }), '2023-06-01')

for (const [label, start] of [['leer', ''], ['nur ein Monat', '2020-01'], ['Monat 13', '2020-13-01'], ['Text', 'im Sommer'], ['fehlt', undefined], ['null', null]] as const) {
  test(`Einzug ${label}: Objekt, Heizanlage und Kalenderjahr sagen denselben Satz`, () => {
    const ways: [string, () => unknown][] = [
      ['Objekt', () => snapshotFor(source(start), 'h', calendarYearPeriod(2023))],
      ['Heizanlage', () => heatingSnapshotFor(source(start), 'h', 'hp1', h)],
    ]
    for (const [way, run] of ways) {
      assert.throws(run, (e: unknown) => e instanceof TenancyStartMissing && SENTENCE.test(e.message), way)
    }
    // Das andere Objekt rechnet weiter: Der Satz gilt dem Objekt mit dem Mietverhältnis.
    assert.doesNotThrow(() => snapshotFor(source(start), 'x', calendarYearPeriod(2023)))
  })
}

test('Einzug unlesbar: der Bestand eines Hauses als Ganzes (Kalenderjahr) sagt den Satz', () => {
  const one = source('2020-01')
  assert.throws(() => snapshotOf({ ...one, properties: undefined, units: one.units.filter((u) => u.propertyId === 'h') } as never, 2023), (e: unknown) => e instanceof TenancyStartMissing && SENTENCE.test(e.message))
})

test('Lesbar-krummer Einzug: gerechnet wird mit dem gelesenen Tag, auf beiden Wegen', () => {
  assert.equal(snapshotFor(source('2020-1-1'), 'h', calendarYearPeriod(2023)).tenancies.find((t) => t.id === 't1')?.start, '2020-01-01')
  assert.equal(heatingSnapshotFor(source('01.01.2020'), 'h', 'hp1', h)?.tenancies.find((t) => t.id === 't1')?.start, '2020-01-01')
})

// Über die Bestände des Vergleichs (Heizanlagen mit eigener Heizperiode, übernommene Vorauszahlungen, Umsatzsteuer,
// Raten): In jedem Zeitraum jedes Objekts und jeder Anlage kommt der Satz, nie die Meldung der Zeitlogik.
test('Einzug unlesbar in den Beständen des Vergleichs: jeder Zeitraum jedes Objekts und jeder Heizanlage sagt den Satz', () => {
  let asked = 0
  for (let seed = 1; seed <= 12; seed++) {
    for (const bad of ['', '2020-01', undefined]) {
      const stock = structuredClone(baseCompareStock(seed)) as unknown as Omit<Source, 'tenancies'> & { tenancies: { unitId: string; start?: string }[]; heatingPlants?: { id: string; propertyId: string }[] }
      for (const property of stock.properties ?? []) {
        const units = new Set(stock.units.filter((u) => u.propertyId === property.id).map((u) => u.id))
        const t = stock.tenancies.find((x) => units.has(x.unitId))
        if (!t) continue
        const keep = t.start
        if (bad === undefined) delete t.start
        else t.start = bad
        const said = (e: unknown): boolean => e instanceof TenancyStartMissing && /fehlt der Einzug oder er ist kein Datum/.test(e.message)
        for (const p of periodsBetween(rulesOf(property), '2023-01-01', '2026-12-31')) { assert.throws(() => snapshotFor(stock as unknown as Source, property.id, p), said, `Bestand ${seed}, Objekt, ${p.key}`); asked++ }
        for (const plant of (stock.heatingPlants ?? []).filter((x) => x.propertyId === property.id)) {
          for (const hp of periodsBetween(plantRules(plant as never, rulesOf(property)), '2023-01-01', '2026-12-31')) { assert.throws(() => heatingSnapshotFor(stock as unknown as Source, property.id, plant.id, hp), said, `Bestand ${seed}, Anlage ${plant.id}, ${hp.key}, Einzug ${JSON.stringify(bad)}`); asked++ }
        }
        if (keep === undefined) delete t.start
        else t.start = keep
      }
    }
  }
  assert.ok(asked > 200, `${asked} Zeiträume gefragt`)
})
