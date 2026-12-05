// Zu- und Abschläge für Merkmale der Wohnung bei der Vergleichsmiete (#831): Ausgangswert je m², Zuschläge und Abschläge in
// Prozent des Ausgangswerts oder in Euro je m², vom Mieter auf eigene Kosten geschaffene Ausstattung bleibt außer Betracht
// (BGH, Urteil vom 07.07.2010, VIII ZR 315/09). Ohne Merkmale rechnet die Mieterhöhung wie bisher.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, RentFeature, RentIncreasePlan, RentIncreaseRequest, Unit } from '../../shared/types.ts'
import { planRentIncrease, rentIncreaseRequestOf, type RentIncreaseInput } from '../src/rentIncrease.ts'

type TenancyPart = RentIncreaseInput['tenancy']
const tenancy: TenancyPart = {
  id: 't1', start: '2020-01-01', end: null, baseRents: [{ from: '2020-01', monthlyCents: 50000, reason: 'agreement' }],
  rentKind: 'free', rentIncreaseExcluded: false, costModel: 'settlement', heatingModel: 'settlement',
}
const unit: Pick<Unit, 'areaM2'> = { areaM2: 60 }
const property: Pick<Property, 'rentCapReduced' | 'state' | 'tightMarket'> = { rentCapReduced: false, state: 'BY', tightMarket: null }
const comparison = (over: Partial<RentIncreaseRequest> = {}): RentIncreaseRequest =>
  ({ kind: 'comparison', allStepsEntered: true, residential: true, noThirdPartyFunds: true, receivedOn: '2026-11-20', comparisonCentsPerM2: 900, ...over })
const plan = (request: RentIncreaseRequest): RentIncreasePlan => planRentIncrease({ today: '2026-11-20', tenancy, unit, property, request })
const feature = (label: string, kind: RentFeature['kind'], amount: number, byTenant = false): RentFeature => ({ label, kind, amount, byTenant })

test('Merkmale: Zuschlag in Prozent und Abschlag je m² ergeben die Vergleichsmiete je m² (9,00 € + 5 % − 0,30 € = 9,15 €)', () => {
  const p = plan(comparison({ features: [feature('Bad 2024 modernisiert', 'percent', 500), feature('Einfachverglasung', 'perM2', -30)] }))
  assert.equal(p.state, 'possible', p.reasons.join(' '))
  const cmp = p.comparison
  if (!cmp) return assert.fail('ohne Herleitung der Vergleichsmiete')
  assert.equal(cmp.baseCentsPerM2, 900)
  assert.equal(cmp.centsPerM2, 915)
  assert.deepEqual(cmp.features?.map((f) => f.centsPerM2), [45, -30])
  assert.equal(cmp.rentCents, 54900, '9,15 € × 60 m²')
  assert.equal(p.maxCents, 54900)
  assert.ok(p.steps.some((s) => s.label === 'Ausgangswert je m²' && /9,00 €/.test(s.value)))
  assert.ok(p.steps.some((s) => /Zuschlag/.test(s.label) && /Bad 2024 modernisiert/.test(s.label) && /5 %/.test(s.value)))
  assert.ok(p.steps.some((s) => /Abschlag/.test(s.label) && /Einfachverglasung/.test(s.label)))
  assert.ok(p.reasons.some((r) => /§ 558 Abs\. 2 Satz 1 BGB/.test(r)), 'nennt die Merkmale des Gesetzes')
})

test('Merkmale: vom Mieter geschaffen bleibt außer Betracht, mit Satz und Registerwert (VIII ZR 315/09)', () => {
  const p = plan(comparison({ features: [feature('Bad vom Mieter eingebaut', 'percent', 1000, true)] }))
  const cmp = p.comparison
  if (!cmp) return assert.fail('ohne Herleitung der Vergleichsmiete')
  assert.equal(cmp.centsPerM2, 900)
  assert.equal(cmp.features?.[0]?.centsPerM2, null)
  assert.equal(cmp.rentCents, 54000)
  assert.ok(p.reasons.some((r) => /VIII ZR 315\/09/.test(r) && /Bad vom Mieter eingebaut/.test(r)))
  assert.ok(p.steps.some((s) => /Bad vom Mieter eingebaut/.test(s.label) && /außer Betracht/.test(s.value)))
  assert.ok(p.legalValues.some((v) => v.id === 'bgb.tenant-fixtures-excluded'))
  // Ausnahme nur noch die Erstattung durch den Vermieter; eine Vereinbarung für künftige Erhöhungen trägt nicht mehr
  // (BGH VIII ZR 52/18, Rn. 21 bis 23, gegen VIII ZR 315/09 Rn. 13).
  const why = p.reasons.find((r) => /VIII ZR 315\/09/.test(r)) ?? assert.fail('ohne Satz')
  assert.doesNotMatch(why, /anderes vereinbart/)
  assert.match(why, /VIII ZR 52\/18/)
  assert.match(why, /erstattet/)
})

test('Merkmale: Prozent zugunsten des Mieters auf den Cent gerundet (Zuschlag ab, Abschlag auf)', () => {
  const up = plan(comparison({ comparisonCentsPerM2: 873, features: [feature('Aufzug', 'percent', 300)] }))
  assert.equal(up.comparison?.features?.[0]?.centsPerM2, 26, '3 % von 8,73 € = 0,2619 €')
  assert.equal(up.comparison?.centsPerM2, 899)
  const down = plan(comparison({ comparisonCentsPerM2: 873, features: [feature('Lärm', 'percent', -300)] }))
  assert.equal(down.comparison?.features?.[0]?.centsPerM2, -27)
  assert.equal(down.comparison?.centsPerM2, 846)
})

test('Merkmale: Ohne Merkmale und mit leerer Liste ist der Plan wie bisher', () => {
  const before = plan(comparison())
  assert.deepEqual(plan(comparison({ features: [] })), before)
  assert.equal(before.comparison?.baseCentsPerM2, undefined)
  assert.equal(before.comparison?.features, undefined)
  assert.ok(!before.legalValues.some((v) => v.id === 'bgb.tenant-fixtures-excluded'))
})

test('Merkmale: Abschläge bis auf 0 € je m² oder darunter sind eine fehlende Angabe, kein Ergebnis', () => {
  const p = plan(comparison({ features: [feature('Abschlag', 'perM2', -900)] }))
  assert.equal(p.state, 'incomplete')
  assert.ok(p.needs.includes('comparisonRent'))
  assert.equal(p.comparison, null)
})

test('Merkmale: vom Mieter geschaffene Merkmale ändern nie das Ergebnis (zufällige Merkmale, fester Startwert)', () => {
  let seed = 831
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  for (let i = 0; i < 300; i++) {
    const base = 400 + rnd(1200)
    const counted: RentFeature[] = []
    const all: RentFeature[] = []
    for (let k = rnd(5); k > 0; k--) {
      const f = feature(`M${k}`, rnd(2) === 0 ? 'percent' : 'perM2', (rnd(2) === 0 ? 1 : -1) * (1 + rnd(150)), rnd(3) === 0)
      all.push(f)
      if (!f.byTenant) counted.push(f)
    }
    const a = plan(comparison({ comparisonCentsPerM2: base, features: all }))
    const b = plan(comparison({ comparisonCentsPerM2: base, features: counted }))
    assert.equal(a.comparison?.centsPerM2, b.comparison?.centsPerM2, `Lauf ${i}`)
    assert.equal(a.maxCents, b.maxCents, `Lauf ${i}`)
    assert.equal(a.state, b.state, `Lauf ${i}`)
    // Die Summe der Teile ergibt die Vergleichsmiete je m².
    const cmp = a.comparison
    if (cmp?.features) assert.equal(cmp.centsPerM2, (cmp.baseCentsPerM2 ?? 0) + cmp.features.reduce((s, f) => s + (f.centsPerM2 ?? 0), 0), `Lauf ${i}`)
  }
})

test('Merkmale: der Rumpf wird geprüft', () => {
  const ok = rentIncreaseRequestOf({ kind: 'comparison', features: [{ label: '  Balkon  ', kind: 'perM2', amount: 20, byTenant: false }] })
  assert.ok(!('error' in ok))
  assert.deepEqual(ok.features, [{ label: 'Balkon', kind: 'perM2', amount: 20, byTenant: false }])
  const empty = rentIncreaseRequestOf({ kind: 'comparison', features: [] })
  assert.ok(!('error' in empty) && !('features' in empty), 'eine leere Liste ist keine Angabe')
  const bad: unknown[] = [
    'Balkon',
    [{ label: '', kind: 'perM2', amount: 20, byTenant: false }],
    [{ label: 'x'.repeat(121), kind: 'perM2', amount: 20, byTenant: false }],
    [{ label: 'Balkon', kind: 'euro', amount: 20, byTenant: false }],
    [{ label: 'Balkon', kind: 'perM2', amount: 0, byTenant: false }],
    [{ label: 'Balkon', kind: 'perM2', amount: 1.5, byTenant: false }],
    [{ label: 'Balkon', kind: 'percent', amount: 10001, byTenant: false }],
    [{ label: 'Balkon', kind: 'perM2', amount: 20, byTenant: 'nein' }],
    Array.from({ length: 21 }, (_, i) => ({ label: `M${i}`, kind: 'perM2', amount: 1, byTenant: false })),
  ]
  for (const features of bad) assert.ok('error' in rentIncreaseRequestOf({ kind: 'comparison', features }), JSON.stringify(features).slice(0, 60))
  assert.ok('error' in rentIncreaseRequestOf({ kind: 'index', features: [{ label: 'Balkon', kind: 'perM2', amount: 20, byTenant: false }] }), 'nur bei der Vergleichsmiete')
})

test('Merkmale: vom Mieter geschaffen braucht keinen Betrag, Steuerzeichen in der Bezeichnung nicht (Durchsicht S3, K4)', () => {
  const own = rentIncreaseRequestOf({ kind: 'comparison', features: [{ label: 'Bad', kind: 'percent', amount: 0, byTenant: true }] })
  assert.ok(!('error' in own), JSON.stringify(own))
  const p = plan(comparison({ features: [feature('Bad', 'percent', 0, true)] }))
  assert.equal(p.comparison?.centsPerM2, 900)
  for (const label of ['Bad\nKüche', 'Bad\u0007', 'Bad\tneu', 'Bad\u2028neu']) {
    assert.ok('error' in rentIncreaseRequestOf({ kind: 'comparison', features: [{ label, kind: 'perM2', amount: 20, byTenant: false }] }), JSON.stringify(label))
  }
})
