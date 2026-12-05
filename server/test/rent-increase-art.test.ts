// Mieterhöhung bei gewählter Art der Einheit (Umsatzsteuer Stufe 1, Plan Task S1-1.3, Entscheidung E26): Für Gewerbe,
// Stellplatz und Lager gelten die §§ 557 bis 561 BGB nicht (§ 578 BGB nennt sie nicht); der Plan sagt „gilt nicht für diese
// Einheit“ mit Satz und Fundstelle. Ohne gewählte Art rechnet er wie bisher.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, RentIncreasePlan, RentIncreaseRequest } from '../../shared/types.ts'
import { planRentIncrease, type RentIncreaseInput } from '../src/rentIncrease.ts'

const tenancy: RentIncreaseInput['tenancy'] = {
  id: 't1', start: '2020-01-01', end: null, baseRents: [{ from: '2020-01', monthlyCents: 50000, reason: 'agreement' }],
  rentKind: 'free', rentIncreaseExcluded: false, costModel: 'settlement', heatingModel: 'settlement',
}
const property: Pick<Property, 'rentCapReduced' | 'state' | 'tightMarket'> = { rentCapReduced: false, state: 'BY', tightMarket: null }
const request: RentIncreaseRequest = { kind: 'comparison', allStepsEntered: true, residential: true, noThirdPartyFunds: true, receivedOn: '2026-11-20', comparisonCentsPerM2: 900 }
const plan = (unit: RentIncreaseInput['unit'], parent?: RentIncreaseInput['parent']): RentIncreasePlan =>
  planRentIncrease({ today: '2026-11-20', tenancy, unit, property, request, ...(parent ? { parent } : {}) })

test('Mieterhöhung: Gewerbe gilt nicht für diese Einheit, mit Satz und § 578 BGB', () => {
  const p = plan({ areaM2: 100, kind: 'gewerbe' })
  assert.equal(p.state, 'notApplicable')
  assert.ok(p.reasons.some((r) => /Mietrecht für Wohnraum nicht/.test(r) && /§ 578 BGB/.test(r) && /nach Ihrem Vertrag/.test(r)), p.reasons.join(' '))
  assert.equal(p.newCents, null)
  assert.equal(p.maxCents, null)
})

test('Mieterhöhung: Stellplatz und Lager ebenso, ein Zimmer nach der Art der Wohnung', () => {
  assert.equal(plan({ areaM2: 12, kind: 'stellplatz' }).state, 'notApplicable')
  assert.equal(plan({ areaM2: 12, kind: 'lager' }).state, 'notApplicable')
  assert.equal(plan({ areaM2: 20, parentUnitId: 'w' }, { kind: 'gewerbe' }).state, 'notApplicable')
})

test('Mieterhöhung: Umbau zur Wohnung vor heute rechnet wie Wohnraum', () => {
  assert.equal(plan({ areaM2: 60, kind: 'gewerbe', kindChanges: [{ from: '2026-01-01', kind: 'wohnung' }] }).state, 'possible')
})

test('Mieterhöhung: Art nicht gewählt rechnet wie heute', () => {
  const p = plan({ areaM2: 60 })
  assert.equal(p.state, 'possible', p.reasons.join(' '))
  assert.equal(p.maxCents, plan({ areaM2: 60, kind: 'wohnung' }).maxCents)
})
