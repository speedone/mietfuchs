// Kosten je Wohnung (#801, PR 5, Entwurf 6.5 und 14.1): Zuordnung und Invariante über zufällige Bestände mit festem
// Startwert. Die Route prüft api-arbeiten.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, TaxExpenseItem } from '../../shared/types.ts'
import { costsByUnit, unitOfCostItem, WHOLE_HOUSE } from '../src/costsByUnit.ts'

type Cost = Pick<CostItem, 'id' | 'key' | 'directUnitId' | 'participantUnitIds' | 'vendor' | 'invoiceFile'>
const item = (costItemId: string, category: string, amountCents: number, extra: Partial<TaxExpenseItem> = {}): TaxExpenseItem => ({
  costItemId, category, group: '', description: costItemId, amountCents, privateCents: 0, deductibleCents: amountCents, labor35aCents: 0,
  allocation: 'area', deductiblePercent: null, areaPrivateCents: null, settlementPrivateCents: null, steps: [], taxUnits: null, ...extra,
})

test('Kosten je Wohnung: Direktzuordnung, „Betrifft“ oder genau ein Teilnehmer ergeben die Einheit, sonst das ganze Haus', () => {
  const cost = (patch: Partial<Cost>): Cost => ({ id: 'c', key: 'area', ...patch })
  assert.equal(unitOfCostItem(item('c', 'Gartenpflege', 1), cost({ key: 'direct', directUnitId: 'u1' })), 'u1')
  assert.equal(unitOfCostItem(item('c', 'Gartenpflege', 1), cost({ participantUnitIds: ['u2'] })), 'u2')
  assert.equal(unitOfCostItem(item('c', 'Gartenpflege', 1), cost({ participantUnitIds: ['u1', 'u2'] })), null)
  // Vereinbarte Anteile kennen keine Teilnehmer; einer aus einem früheren Schlüssel zählt nicht (#1440)
  assert.equal(unitOfCostItem(item('c', 'Gartenpflege', 1), cost({ key: 'custom', participantUnitIds: ['u2'] })), null)
  assert.equal(unitOfCostItem(item('c', 'Nicht umlagefähig', 1, { taxUnits: [{ unitId: 'u3', unitName: 'DG' }] }), cost({})), 'u3')
  assert.equal(unitOfCostItem(item('c', 'Nicht umlagefähig', 1, { taxUnits: [{ unitId: 'u3', unitName: 'DG' }, { unitId: 'u1', unitName: 'EG' }] }), cost({})), null)
  assert.equal(unitOfCostItem(item('c', 'Grundsteuer', 1), cost({})), null)
})

test('Kosten je Wohnung: abgeleitete Zeilen, Raten aus Vorjahren und die Zuführung zur Rücklage zählen nicht', () => {
  const costs: Cost[] = [{ id: 'a', key: 'area' }, { id: 'r', key: 'area' }]
  const result = costsByUnit({
    year: 2025,
    items: [
      item('a', 'Grundsteuer', 1000),
      item('r', 'Zuführung Erhaltungsrücklage', 500),
      item('operating-power-balance:2025', 'Heizung und Warmwasser', -300, { operatingPowerBalance: true }),
      item('a', 'Nicht umlagefähig', 0, { spreadFrom: { costItemId: 'a', outflowYear: 2024, index: 2, of: 3, baseCents: 900, grossRateCents: 300, restAfterCents: 300 } }),
    ],
    costItems: costs,
    units: [],
    works: [],
  })
  assert.deepEqual(result.rows.map((r) => [r.name, r.totalCents]), [[WHOLE_HOUSE, 1000]])
})

// Ein einfacher, fester Zufallsgenerator (mulberry32), damit ein Fehlschlag nachstellbar ist.
function rng(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('Kosten je Wohnung, Invariante: Summe der Zeilen = Summe der gezählten Positionen, Spalten gehen auf, nichts doppelt', () => {
  const r = rng(801)
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T
  const categories = ['Grundsteuer', 'Gartenpflege', 'Nicht umlagefähig', 'Entnahme Erhaltungsrücklage', 'Zuführung Erhaltungsrücklage', 'Hauswart']
  for (let run = 0; run < 200; run++) {
    const units = Array.from({ length: 1 + Math.floor(r() * 5) }, (_, i) => ({ id: `u${i}`, name: `W${i}` }))
    const costs: Cost[] = []
    const items: TaxExpenseItem[] = []
    for (let i = 0; i < Math.floor(r() * 12); i++) {
      const roll = r()
      const unit = pick(units).id
      costs.push({ id: `c${i}`, key: roll < 0.3 ? 'direct' : 'area', directUnitId: roll < 0.3 ? unit : null, participantUnitIds: roll > 0.8 ? [unit] : roll > 0.6 ? units.map((u) => u.id) : null })
      items.push(item(`c${i}`, pick(categories), Math.floor(r() * 200000) - 20000))
    }
    const works = costs.filter(() => r() < 0.3).map((c, i) => ({ id: `w${i}`, doneOn: '2025-06-01', kind: 'repair' as const, contractor: null, costItemIds: [c.id] }))
    const result = costsByUnit({ year: 2025, items, costItems: costs, units, works })
    const counted = items.filter((i) => i.category !== 'Zuführung Erhaltungsrücklage')
    assert.equal(result.totalCents, counted.reduce((sum, i) => sum + i.amountCents, 0), `Lauf ${run}`)
    assert.equal(result.rows.reduce((n, row) => n + row.items.length, 0), counted.length, `Lauf ${run}: jede Position genau einmal`)
    for (const row of result.rows) {
      assert.equal(row.runningCents + row.maintenanceCents, row.totalCents, `Lauf ${run}, ${row.name}`)
      assert.equal(row.items.reduce((sum, i) => sum + i.amountCents, 0), row.totalCents)
      assert.equal(row.items.filter((i) => i.works.length > 0).reduce((sum, i) => sum + i.amountCents, 0), row.fromWorksCents)
    }
    assert.equal(result.rows.filter((row) => row.unitId !== null).length, units.length, 'jede Wohnung steht da')
  }
})
