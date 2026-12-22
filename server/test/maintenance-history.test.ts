// Instandhaltung je Objekt (#1110), rein: welche Jahre (Obergrenze, führende leere Jahre, Tippfehler vor 1950), ein Jahr
// mit Fehler, der Satz zum Abgleich mit der Steuer und das Mittel ohne volles Jahr. Die Gleichheit mit „Kosten je
// Wohnung“ und der Steuer prüft api-instandhaltung.test.ts über die echten Routen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, TaxExpenseItem, WorkEntry } from '../../shared/types.ts'
import { periodKey } from '../../shared/period.ts'
import { MAINTENANCE_MAX_YEARS, taxNote, type MaintenanceTax } from '../../shared/maintenanceHistory.ts'
import { maintenanceHistory, maintenanceHistoryCsv } from '../src/maintenanceHistory.ts'

const cost = (id: string, year: string, more: Partial<CostItem> = {}): CostItem => ({
  id, propertyId: 'p', period: periodKey(`${year}-01`), category: 'Nicht umlagefähig', description: id, amountCents: 10000, key: 'area', ...more,
})
const item = (c: CostItem, more: Partial<TaxExpenseItem> = {}): TaxExpenseItem => ({
  costItemId: c.id, category: c.category, group: 'Erhaltungsaufwand', description: c.description, amountCents: c.amountCents, privateCents: 0,
  deductibleCents: c.amountCents, labor35aCents: 0, allocation: 'area', deductiblePercent: null, areaPrivateCents: null, settlementPrivateCents: null,
  steps: [], taxUnits: null, ...more,
})
const work = (id: string, doneOn: string, costItemIds: string[], kind: WorkEntry['kind'] = 'repair'): WorkEntry => ({
  id, propertyId: 'p', unitId: null, equipmentId: null, dutyKey: null, kind, doneOn, contractor: null, byCommunity: false, description: null, note: null,
  damageId: null, costItemIds, dutyEquipmentIds: [],
})
const UNITS = [{ id: 'u1', name: 'EG', areaM2: 50 }, { id: 'r1', name: 'Zimmer', areaM2: 12, parentUnitId: 'u1' }]

function history(costItems: CostItem[], works: WorkEntry[], toYear: number, fails: number[] = [], archivedOn: string | null = null, ownershipTransferOn: string | null = null) {
  return maintenanceHistory({
    source: null, property: { id: 'p', name: 'Haus', archivedOn, ownershipTransferOn }, units: UNITS, costItems, works, toYear,
    reportOf: (_s, _p, year) => {
      if (fails.includes(year)) throw new Error('Zahlungsdatum fehlt')
      return { expenses: { items: costItems.filter((c) => c.period.startsWith(String(year))).map((c) => item(c)) } }
    },
  })
}

test('Jahre: ab der ersten Erhaltung oder Arbeit, führende leere Jahre fehlen, Tippfehler vor 1950 zählt nicht', () => {
  const h = history([cost('a', '2024'), cost('tipp', '0024'), cost('lauf', '2019', { category: 'Grundsteuer' })], [work('w', '2022-06-01', [], 'inspection')], 2026)
  // Die Prüfung ohne Kosten wird nicht genannt: 2022 bleibt leer und fällt weg
  assert.deepEqual(h.years.map((y) => y.year), [2024, 2025, 2026])
  assert.equal(h.cappedFrom, null)
  // Die Fläche des Hauses ohne Zimmer (die Wohnung trägt sie schon)
  assert.equal(h.areaM2, 50)
  assert.deepEqual(h.rows.map((r) => r.name), ['EG', 'Zimmer', 'Ganzes Haus'])
  // Je m² der Wohnung ohne die Fläche ihrer Zimmer (deren Kosten stehen in der Zeile des Zimmers): die Zeilen ergeben das Haus
  assert.deepEqual(h.rows.map((r) => r.areaM2), [38, 12, 50])
})

test('Obergrenze: höchstens MAINTENANCE_MAX_YEARS Jahre, das erste gezeigte steht in cappedFrom', () => {
  const h = history([cost('alt', '1960'), cost('grenze', '1997'), cost('neu', '2025')], [], 2026)
  assert.equal(h.years.length, MAINTENANCE_MAX_YEARS)
  assert.equal(h.cappedFrom, 2026 - MAINTENANCE_MAX_YEARS + 1)
})

test('ein Jahr mit Fehler steht mit Satz und zählt nicht im Mittel; eine Arbeit ohne Position steht ohne Betrag', () => {
  const h = history([cost('a', '2023'), cost('b', '2025', { amountCents: 30000 })], [work('w', '2024-02-01', [])], 2026, [2024])
  const y2024 = h.years.find((y) => y.year === 2024)
  assert.equal(y2024?.ok, false)
  assert.deepEqual(y2024?.unpriced.map((u) => u.reason), ['noCostItem'])
  assert.deepEqual([h.average?.fromYear, h.average?.toYear, h.average?.years, h.average?.total.avgCents, h.average?.skipped], [2023, 2025, 2, 20000, [2024]])
  assert.equal(h.average?.total.perM2Cents, 400)
  const csv = maintenanceHistoryCsv(h)
  assert.match(csv, /\r\n2024;Summe;50;;;;;Reparatur am 01\.02\.2024 \(ohne Betrag: ohne Kostenposition\);Nicht berechnet: Zahlungsdatum fehlt\r\n/)
  assert.match(csv, /Reparatur am 01\.02\.2024 \(ohne Betrag: ohne Kostenposition\)/)
  assert.match(csv, /\r\nMittel 2023-2025;Summe;50;200,00;;4,00;;;Obergrenze \(auch Verwaltung\), keine Empfehlung für eine Rücklage, ohne 2024 \(nicht berechnet\)\r\n$/)
})

test('ohne volles Jahr kein Mittel; ohne Erhaltung und Arbeit keine Jahre', () => {
  assert.equal(history([cost('a', '2026')], [], 2026).average, null)
  const empty = history([], [], 2026)
  assert.deepEqual([empty.years, empty.average], [[], null])
})

test('Satz zum Abgleich: leer bei Gleichheit, sonst jeder Grund mit Betrag', () => {
  const fmt = (c: number) => `${c / 100} €`
  const same: MaintenanceTax = { amountCents: 500, privateCents: 0, gratuitousCents: 0, deferredOutCents: 0, carriedInCents: 0, deductibleCents: 500 }
  assert.equal(taxNote(same, fmt), '')
  assert.equal(taxNote({ ...same, privateCents: 100, deferredOutCents: 200, carriedInCents: 50, deductibleCents: 250 }, fmt),
    'Werbungskosten 2.5 €: 1 € selbst genutzt, 2 € nach § 82b EStDV in Folgejahre verteilt, 0.5 € verteilt aus Vorjahren dazu.')
})

test('Mittel: höchstens fünf Kalenderjahre, ein Jahr mit Fehler darin wird übersprungen und genannt, nicht ersetzt', () => {
  const years = ['2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025']
  const h = history(years.map((y) => cost(y, y)), [], 2026, [2024])
  assert.deepEqual([h.average?.fromYear, h.average?.toYear, h.average?.years, h.average?.skipped], [2021, 2025, 4, [2024]])
})

test('Mittel: Jahre nach der Archivierung (Verkauf) zählen nicht als 0, das angebrochene Jahr der Archivierung nicht mit (#1144)', () => {
  const sold = (day: string) => history([cost('a', '2021'), cost('b', '2022')], [], 2026, [], day).average
  const seen = (a: ReturnType<typeof sold>) => [a?.fromYear, a?.toYear, a?.years, a?.total.avgCents, a?.endedIn]
  assert.deepEqual(seen(sold('2023-06-30')), [2021, 2022, 2, 10000, 2023])
  assert.deepEqual(seen(sold('2023-12-31')), [2021, 2023, 3, 6667, 2023], 'am letzten Tag des Jahres ist es ein volles')
  assert.equal(sold('2026-06-30')?.endedIn, null, 'im laufenden Jahr verkürzt sie nichts')
  assert.equal(history([cost('a', '2023')], [], 2026, [], '2023-06-30').average, null, 'nur ein angebrochenes Jahr ist kein Mittel')
})

test('nach dem Jahr der Archivierung fallen leere Jahre weg, eine Rechnung danach bleibt (#1144)', () => {
  const h = history([cost('a', '2021'), cost('spät', '2025')], [], 2026, [], '2023-06-30')
  assert.deepEqual(h.years.map((y) => y.year), [2021, 2022, 2023, 2025])
  // Eine Archivierung im laufenden Jahr oder ohne Angabe ändert nichts
  assert.deepEqual(history([cost('a', '2024')], [], 2026, [], '2026-06-30').years.map((y) => y.year), [2024, 2025, 2026])
})

test('Mittel: nicht vor dem Jahr des Eigentumsübergangs, und nur dann genannt (#1144)', () => {
  const h = history([cost('verkäufer', '2022'), cost('b', '2024', { amountCents: 30000 })], [], 2026, [], null, '2024-01-01')
  assert.deepEqual([h.average?.fromYear, h.average?.years, h.average?.total.avgCents, h.average?.startedIn], [2024, 2, 15000, 2024])
  assert.deepEqual(h.years.map((y) => y.year), [2022, 2023, 2024, 2025, 2026], 'die Beträge davor bleiben stehen')
  assert.match(maintenanceHistoryCsv(h), /ab dem Eigentumsübergang 2024/)
  // Ein Übergang im Dezember: Das Jahr hat einen Monat und zählt nicht als volles
  const late = history([cost('a', '2023', { amountCents: 12000 }), cost('b', '2024', { amountCents: 240000 }), cost('c', '2025', { amountCents: 240000 })], [], 2026, [], null, '2023-12-01')
  assert.deepEqual([late.average?.fromYear, late.average?.years, late.average?.total.avgCents, late.average?.startedIn], [2024, 2, 240000, 2023])
  assert.match(maintenanceHistoryCsv(late), /ohne das angebrochene Jahr des Eigentumsübergangs 2023/)
  assert.equal(history([cost('b', '2024')], [], 2026, [], null, '2010-03-01').average?.startedIn, undefined)
})

test('führende Jahre: ein Jahr nur mit Anteilen verteilter Erhaltung aus Vorjahren bleibt', () => {
  const dach = cost('dach', '2023')
  const carried: TaxExpenseItem = item(dach, {
    costItemId: 'spread:alt:2020', amountCents: 0, deductibleCents: 2500, deferredCents: -2500,
    spreadFrom: { costItemId: 'alt', outflowYear: 2020, index: 2, of: 3, baseCents: 7500, grossRateCents: 2500, restAfterCents: 2500 },
  })
  const h = maintenanceHistory({
    source: null, property: { id: 'p', name: 'Haus' }, units: UNITS, costItems: [cost('x', '2022'), { ...dach, period: periodKey('2024-01') }], works: [], toYear: 2025,
    reportOf: (_s, _p, year) => ({ expenses: { items: year === 2023 ? [carried] : year === 2024 ? [item(dach)] : [] } }),
  })
  assert.deepEqual(h.years.map((y) => y.year), [2023, 2024, 2025])
})
