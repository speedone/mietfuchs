// Kleinreparaturklausel (#982): was der Mieter je Reparatur und Jahr trägt (shared/smallRepair.ts). Grenze je Reparatur
// überschritten heißt nichts, auch nicht bis zur Grenze; die Jahresgrenze begrenzt die Summe, der Rest bis zur Grenze
// wird getragen; ohne Jahresgrenze nichts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, SmallRepairClause, Tenancy } from '../../shared/types.ts'
import { readSmallRepairAssignment, smallRepairClauseNotes, smallRepairIncome, smallRepairShareOf, smallRepairYear, smallRepairYearLimit, smallRepairYearRent } from '../../shared/smallRepair.ts'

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
  const items = [repair('a', 8000, '2026-02-01', { paidOn: '2026-03-01', paidCents: 8000 }), repair('b', 6000, '2026-04-01'), { id: 'x', description: 'fremd', amountCents: 5000 }]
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
  const items = [repair('a', 9000, '2026-02-01', { paidOn: '2026-02-20', paidCents: 9000 }), repair('b', 9000, '2026-05-01', { paidOn: '2026-06-01', paidCents: 6000 }), repair('c', 5000, '2026-06-01')]
  assert.equal(smallRepairIncome([t], items, 2026), 9000 + 6000, 'b nur bis zur Jahresgrenze, c ohne Zahlung')
  assert.equal(smallRepairIncome([t], items, 2025), 0)
})

test('Kleinreparatur (Durchsicht M1): Die Steuer nimmt den gezahlten Betrag, auch wenn sich der Anteil später verschiebt', () => {
  const t = tenancy({ perRepairCents: 10000, yearCents: 10000 })
  const a = repair('a', 8000, '2026-06-01', { paidOn: '2026-06-20', paidCents: 8000 })
  assert.equal(smallRepairIncome([t], [a], 2026), 8000)
  // Eine früher im Jahr erledigte Reparatur kommt nachträglich dazu: Der gerechnete Anteil von a sinkt auf 2.000 €,
  // zugeflossen sind aber 80 €.
  const b = repair('b', 8000, '2026-03-01')
  assert.equal(smallRepairIncome([t], [a, b], 2026), 8000)
  const line = smallRepairYear(t, [a, b], 2026).lines.find((l) => l.costItemId === 'a') ?? assert.fail('Zeile a fehlt')
  assert.equal(line.tenantCents, 2000)
  assert.equal(line.paidCents, 8000)
  assert.equal(line.paidDiffers, true, 'Hinweis: gezahlt weicht vom Anteil ab')
  // Teilzahlung: Nur der gezahlte Betrag ist Einnahme, der Rest ist offen.
  const teil = repair('c', 8000, '2026-03-01', { paidOn: '2026-04-01', paidCents: 3000 })
  const y = smallRepairYear(t, [teil], 2026)
  assert.equal(smallRepairIncome([t], [teil], 2026), 3000)
  assert.equal(y.paidCents, 3000)
  assert.equal(y.openCents, 5000)
  assert.equal(y.lines[0]?.paidDiffers, true)
  assert.equal(smallRepairYear(t, [repair('d', 8000, '2026-03-01', { paidOn: '2026-04-01', paidCents: 8000 })], 2026).lines[0]?.paidDiffers, false)
})

test('Kleinreparatur (Durchsicht M1, KANN): Tag und Betrag der Zahlung nur zusammen, nicht vor der Reparatur', () => {
  const ok = readSmallRepairAssignment({ tenancyId: 't1', repairedOn: '2026-03-01', paidOn: '2026-03-20', paidCents: 5000 })
  assert.deepEqual(ok, { assignment: { tenancyId: 't1', repairedOn: '2026-03-01', paidOn: '2026-03-20', paidCents: 5000 } })
  for (const [body, text] of [
    [{ tenancyId: 't1', repairedOn: '2026-03-01', paidOn: '2026-03-20' }, /gezahlten Betrag/],
    [{ tenancyId: 't1', repairedOn: '2026-03-01', paidCents: 5000 }, /den Tag an, an dem der Mieter gezahlt hat/],
    [{ tenancyId: 't1', repairedOn: '2026-03-01', paidOn: '2026-03-20', paidCents: 0 }, /gezahlten Betrag/],
    [{ tenancyId: 't1', repairedOn: '2026-03-01', paidOn: '2026-02-28', paidCents: 5000 }, /vor dem Tag der Reparatur/],
  ] as const) {
    const r = readSmallRepairAssignment(body)
    assert.ok('problem' in r, JSON.stringify(body))
    assert.match(r.problem, text)
  }
})

test('Kleinreparatur (Durchsicht, KANN): am selben Tag zählt die kleinere Rechnung zuerst, wie in der Vorschau vor dem Speichern', () => {
  // Die Kennung einer neuen Position steht vor dem Speichern nicht fest; der Betrag schon.
  const t = tenancy({ perRepairCents: 10000, yearCents: 10000 })
  const y = smallRepairYear(t, [repair('a', 9000, '2026-03-01'), repair('z', 5000, '2026-03-01')], 2026)
  assert.deepEqual(y.lines.map((l) => [l.costItemId, l.tenantCents]), [['z', 5000], ['a', 5000]])
})
