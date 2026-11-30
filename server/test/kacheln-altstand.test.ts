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
