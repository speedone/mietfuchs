// Goldens der Umsatzsteuer (Umsatzsteuer Stufe 1, Plan Task S1-1.3; Spezifikation 17). Bis S1-4 nur ohne Option: Fall D
// (Laden ohne Option) und C5 (Position nur für Gewerbe laut Vertrag). Die Fälle mit Option (C mit `option: true`, G3, G4,
// B) warten auf die Felder der Umsatzsteuer aus S1-4.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { caseC, VAT_CASE_YEAR } from '../testing/vatCases.ts'

const settle = (c5 = false) => computeSettlement(snapshotOf(caseC({ option: false, c5 }), VAT_CASE_YEAR))
const balanceOf = (s: ReturnType<typeof settle>, tenancyId: string): number =>
  s.statements.find((st) => st.tenancyId === tenancyId)?.balanceCents ?? assert.fail(`Statement ${tenancyId} fehlt`)
const shareOf = (s: ReturnType<typeof settle>, tenancyId: string, itemId: string): number =>
  s.statements.find((st) => st.tenancyId === tenancyId)?.rows.filter((r) => r.costItemId === itemId).reduce((a, r) => a + r.shareCents, 0) ?? 0

test('Fall D: Laden ohne Option zahlt 104,00 € nach', () => {
  const s = settle()
  assert.equal(balanceOf(s, 't-laden'), -10400)
  assert.equal(balanceOf(s, 't-w1'), -5280)
  assert.equal(balanceOf(s, 't-w2'), 3380)
  assert.equal(s.statements.reduce((a, st) => a + st.totalShareCents, 0), 600300)
})

test('C5: eine Position „nur Gewerbe laut Vertrag“ landet nur beim Laden', () => {
  const s = settle(true)
  assert.equal(shareOf(s, 't-laden', 'verwaltung'), 119000)
  assert.equal(shareOf(s, 't-w1', 'verwaltung'), 0)
  assert.equal(shareOf(s, 't-w2', 'verwaltung'), 0)
  assert.equal(balanceOf(s, 't-w1'), -5280, 'die Wohnungen merken nichts')
})

test('C5 ohne gewählte Gewerbeeinheit: Vermieter trägt die Position, mit Warnung', () => {
  const source = caseC({ option: false, c5: true })
  const s = computeSettlement(snapshotOf({ ...source, units: source.units.map((u) => ({ ...u, kind: null })) }, VAT_CASE_YEAR))
  for (const t of ['t-laden', 't-w1', 't-w2']) assert.equal(shareOf(s, t, 'verwaltung'), 0, t)
  assert.ok(s.notices?.some((n) => n.code === 'gewerbe.only-no-unit'), 'Warnung fehlt')
})
