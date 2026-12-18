// Kleinreparaturklausel (#982): was der Mieter je Reparatur und Jahr trägt (shared/smallRepair.ts). Grenze je Reparatur
// überschritten heißt nichts, auch nicht bis zur Grenze; die Jahresgrenze begrenzt die Summe, der Rest bis zur Grenze
// wird getragen; ohne Jahresgrenze nichts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, SmallRepairClause, Tenancy } from '../../shared/types.ts'
import { smallRepairClauseNotes, smallRepairIncome, smallRepairShareOf, smallRepairYear, smallRepairYearLimit, smallRepairYearRent } from '../../shared/smallRepair.ts'

const tenancy = (smallRepair: SmallRepairClause | undefined, over: Partial<Tenancy> = {}): Tenancy => ({
  id: 't1', unitId: 'u1', tenantName: 'Becker', persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 60000 }],
  ...(smallRepair ? { smallRepair } : {}), ...over,
})
const repair = (id: string, amountCents: number, repairedOn: string, extra: Partial<CostItem['smallRepair'] & object> = {}): Pick<CostItem, 'id' | 'description' | 'amountCents' | 'smallRepair'> => ({
  id, description: `Reparatur ${id}`, amountCents, smallRepair: { tenancyId: 't1', repairedOn, ...extra },
})

test('Kleinreparatur: unter beiden Grenzen trägt der Mieter die Rechnung', () => {
  const y = smallRepairYear(tenancy({ perRepairCents: 10000, yearCents: 30000 }), [repair('a', 8000, '2026-03-01')], 2026)
  assert.equal(y.lines[0]?.tenantCents, 8000)
  assert.equal(y.lines[0]?.reason, 'full')
  assert.equal(y.chargedCents, 8000)
  assert.equal(y.remainingCents, 22000)
  assert.equal(y.openCents, 8000)
})

test('Kleinreparatur: über der Grenze je Reparatur trägt der Mieter nichts, auch nicht bis zur Grenze', () => {
  const y = smallRepairYear(tenancy({ perRepairCents: 10000, yearCents: 30000 }), [repair('a', 10001, '2026-03-01')], 2026)
  assert.equal(y.lines[0]?.tenantCents, 0)
  assert.equal(y.lines[0]?.reason, 'overPerRepair')
  assert.equal(y.chargedCents, 0)
  assert.equal(y.remainingCents, 30000, 'zählt nicht gegen die Jahresgrenze')
  // Genau auf der Grenze trägt er sie.
  assert.equal(smallRepairYear(tenancy({ perRepairCents: 10000, yearCents: 30000 }), [repair('a', 10000, '2026-03-01')], 2026).lines[0]?.tenantCents, 10000)
})

test('Kleinreparatur: die Jahresgrenze begrenzt in der Reihenfolge der Reparaturen, der Rest bis zur Grenze wird getragen', () => {
  const items = [repair('c', 9000, '2026-09-01'), repair('a', 9000, '2026-02-01'), repair('b', 9000, '2026-05-01'), repair('d', 9000, '2026-11-01')]
  const y = smallRepairYear(tenancy({ perRepairCents: 10000, yearCents: 20000 }), items, 2026)
  assert.deepEqual(y.lines.map((l) => [l.costItemId, l.tenantCents, l.reason]), [
    ['a', 9000, 'full'], ['b', 9000, 'full'], ['c', 2000, 'yearCapPartial'], ['d', 0, 'yearCapReached'],
  ])
  assert.equal(y.chargedCents, 20000)
  assert.equal(y.remainingCents, 0)
})

test('Kleinreparatur: jedes Kalenderjahr hat seine eigene Grenze', () => {
  const items = [repair('a', 9000, '2025-12-31'), repair('b', 9000, '2026-01-01')]
  const t = tenancy({ perRepairCents: 10000, yearCents: 10000 })
  assert.equal(smallRepairYear(t, items, 2025).chargedCents, 9000)
  assert.equal(smallRepairYear(t, items, 2026).chargedCents, 9000)
})

test('Kleinreparatur: ohne Jahresgrenze und ohne Klausel trägt der Mieter nichts; eine Gutschrift nie', () => {
  const noCap = smallRepairYear(tenancy({ perRepairCents: 10000 }), [repair('a', 5000, '2026-03-01')], 2026)
  assert.equal(noCap.lines[0]?.reason, 'noYearCap')
  assert.equal(noCap.lines[0]?.tenantCents, 0)
  assert.equal(noCap.yearLimitCents, null)
  assert.equal(noCap.remainingCents, null)
  assert.equal(smallRepairYear(tenancy(undefined), [repair('a', 5000, '2026-03-01')], 2026).lines[0]?.reason, 'noClause')
  assert.equal(smallRepairYear(tenancy({ perRepairCents: 10000, yearCents: 30000 }), [repair('a', -5000, '2026-03-01')], 2026).lines[0]?.reason, 'credit')
})

test('Kleinreparatur: Anteil der Jahresmiete nach Kaltmiete oder samt Vorauszahlungen, im Jahr des Einzugs nur die Monate mit Mietverhältnis', () => {
  const t = tenancy({ perRepairCents: 10000, yearPercentTenths: 80 })
  assert.equal(smallRepairYearRent(t, 'cold', 2026), 720000)
  assert.equal(smallRepairYearLimit(t, { perRepairCents: 10000, yearPercentTenths: 80 }, 2026).limitCents, 57600, '8 % von 7.200 €')
  assert.equal(smallRepairYearRent(t, 'gross', 2026), 960000)
  assert.equal(smallRepairYearLimit(t, { perRepairCents: 10000, yearPercentTenths: 80, yearBasis: 'gross' }, 2026).limitCents, 76800)
  // Beides im Vertrag: der kleinere Wert gilt.
  assert.equal(smallRepairYearLimit(t, { perRepairCents: 10000, yearPercentTenths: 80, yearCents: 30000 }, 2026).limitCents, 30000)
  // Einzug am 01.07.: sechs Monate Kaltmiete.
  const late = tenancy({ perRepairCents: 10000, yearPercentTenths: 80 }, { start: '2026-07-01' })
  assert.equal(smallRepairYearRent(late, 'cold', 2026), 360000)
})

test('Kleinreparatur: bezahlt und offen, Anteil je Position', () => {
  const t = tenancy({ perRepairCents: 10000, yearCents: 30000 })
  const items = [repair('a', 8000, '2026-02-01', { paidOn: '2026-03-01' }), repair('b', 6000, '2026-04-01'), { id: 'x', description: 'fremd', amountCents: 5000 }]
  const y = smallRepairYear(t, items, 2026)
  assert.equal(y.paidCents, 8000)
  assert.equal(y.openCents, 6000)
  assert.equal(y.lines.length, 2, 'nur zugeordnete Positionen')
  assert.equal(smallRepairShareOf(items[1] as CostItem, [t], items)?.tenantCents, 6000)
  assert.equal(smallRepairShareOf(items[2] as CostItem, [t], items), null)
})

test('Kleinreparatur: Warnungen nennen Fundstellen; ohne Jahresgrenze unwirksam, hohe Grenzen strittig', () => {
  assert.deepEqual(smallRepairClauseNotes({ perRepairCents: 10000, yearCents: 30000 }), [], 'übliche Klausel ohne Warnung')
  assert.deepEqual(smallRepairClauseNotes({ perRepairCents: 7500, yearPercentTenths: 60, yearBasis: 'cold' }), [])
  const [ohne] = smallRepairClauseNotes({ perRepairCents: 10000 })
  assert.match(ohne ?? '', /unwirksam \(BGH VIII ZR 91\/88/)
  const hoch = smallRepairClauseNotes({ perRepairCents: 15000, yearPercentTenths: 80, yearBasis: 'cold' })
  assert.equal(hoch.length, 2)
  assert.match(hoch[0] ?? '', /150,00 €.*AG Bingen 25 C 19\/13/)
  assert.match(hoch[1] ?? '', /8 %.*AG Stuttgart-Bad Cannstatt/)
})

test('Kleinreparatur: Einnahme nur mit Zahlungstag im Jahr und nur der Anteil des Mieters', () => {
  const t = tenancy({ perRepairCents: 10000, yearCents: 15000 })
  const items = [repair('a', 9000, '2026-02-01', { paidOn: '2026-02-20' }), repair('b', 9000, '2026-05-01', { paidOn: '2026-06-01' }), repair('c', 5000, '2026-06-01')]
  assert.equal(smallRepairIncome([t], items, 2026), 9000 + 6000, 'b nur bis zur Jahresgrenze, c ohne Zahlung')
  assert.equal(smallRepairIncome([t], items, 2025), 0)
})
