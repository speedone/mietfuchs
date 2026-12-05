// Summe zur 15-%-Grenze, rein (#801, PR 7, server/src/taxAcquisition.ts): Erstattungen nach dem Fristende (Durchsicht S5,
// BMF-Schreiben vom 26.01.2026, Rn. 67 und 68). Eine Gutschrift, die mit der Arbeit verknüpft ist, gehört zu deren
// Maßnahme und zählt mit deren Tag; ohne Verknüpfung nach ihrem eigenen Datum.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { acquisitionRelatedSum, type AcquisitionInput } from '../src/taxAcquisition.ts'

const property: AcquisitionInput['property'] = {
  ownershipTransferOn: '2023-07-01', purchaseContractOn: null, buildingAcquisitionCostCents: 20_000_000, acquisitionWarnPercent: null,
  periodRules: { startMonth: 1, changes: [] },
}
type Item = AcquisitionInput['costItems'][number]
const item = (id: string, amountCents: number, over: Partial<Item> = {}): Item => ({
  id, category: 'Nicht umlagefähig', amountCents, period: '2026-01' as Item['period'], ...over,
})

test('Gutschrift nach dem Fristende: mit der Arbeit verknüpft zählt sie mit deren Tag, sonst nach ihrem Datum (Rn. 67, 68)', () => {
  const repair = item('a', 3_100_000, { serviceFrom: '2026-03-01' })
  const refund = item('b', -200_000, { period: '2027-01' as Item['period'], paidOn: '2027-02-01' })
  const linked = acquisitionRelatedSum({
    year: 2027, property, costItems: [repair, refund], damages: [],
    works: [{ kind: 'repair', doneOn: '2026-03-01', damageId: null, costItemIds: ['a', 'b'] }],
  })
  if (!linked) return assert.fail('keine Summe')
  assert.equal(linked.until, '2026-07-01')
  assert.equal(linked.totalCents, 2_900_000, 'die Erstattung mindert die Summe der Maßnahme')
  assert.equal(linked.items, 2)
  assert.equal(linked.level, 'warn', '29.000 € unter der Grenze von 30.000 €, über 80 %')

  const unlinked = acquisitionRelatedSum({ year: 2027, property, costItems: [repair, refund], damages: [], works: [] })
  if (!unlinked) return assert.fail('keine Summe')
  assert.equal(unlinked.totalCents, 3_100_000, 'ohne Verknüpfung liegt sie nach dem Fristende')
  assert.equal(unlinked.level, 'over')
})
