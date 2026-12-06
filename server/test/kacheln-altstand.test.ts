// #760: Die Kacheln „Gesamtkosten“, „auf Mieter umgelegt“ und „Vermieteranteil“ lesen im Client die Zeilen des Vermieters
// samt `landlordParts` aus dem Stand der Abrechnung (shared/settlementTotals.ts), auch aus einem Abschluss einer
// veröffentlichten Version. Gegen die Fixture aus 0.19.0 (#759) festgehalten, mit den Abrechnungen, wie die Route sie liefert.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { settlementTotals } from '../../shared/settlementTotals.ts'
import type { Settlement } from '../../shared/types.ts'

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'releases', '0.19.0+heizung', 'expected.json')

test('Kacheln aus den Abschlüssen von 0.19.0: Kosten des Zeitraums, Mieter, Vermieter (#760)', () => {
  /** Die Fixture ist JSON einer veröffentlichten Version; gelesen wird nur, was die Kachel braucht. */
  const expected: { properties: { name: string; settlement: Pick<Settlement, 'totalCostsCents' | 'landlord'> }[] } = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'))
  const kacheln = expected.properties.map((p) => {
    const k = settlementTotals(p.settlement)
    return [p.name, k.totalCents, k.tenantsCents, k.landlordCents]
  })
  assert.deepEqual(kacheln, [
    ['Ulmenhof 7', 676450, 491315, 185135],
    ['Erlenstraße 9', 58400, 58400, 0],
    ['Birkenweg 3', 276102, 266869, 9233],
  ])
})

// #316, S1-6b: Die Kachel „Umsatzsteuer berechnet“ gibt es nur, wenn ein Mieter Umsatzsteuer trägt; „auf Mieter umgelegt“
// bleibt die Summe der Bruttoanteile (die Steuer kommt zum Anteil hinzu, sie ist keine Last des Zeitraums).
test('USt: Kachel „Umsatzsteuer berechnet“ nur mit Steuer; auf Mieter umgelegt bleibt brutto', async () => {
  const { computeSettlement } = await import('../src/calc.ts')
  const { snapshotOf } = await import('../src/snapshot.ts')
  const { caseC, caseCOption, VAT_CASE_YEAR } = await import('../testing/vatCases.ts')
  const withShop = computeSettlement(snapshotOf(caseCOption(), VAT_CASE_YEAR))
  const without = computeSettlement(snapshotOf(caseC({ option: false }), VAT_CASE_YEAR))
  const k = settlementTotals(withShop)
  assert.equal(k.vatCents, 43700)
  assert.equal(k.tenantsCents, settlementTotals(without).tenantsCents)
  assert.equal(settlementTotals(without).vatCents, undefined)
  const expected: { properties: { settlement: Pick<Settlement, 'totalCostsCents' | 'landlord'> }[] } = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'))
  for (const p of expected.properties) assert.equal(settlementTotals(p.settlement).vatCents, undefined)
})
