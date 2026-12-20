// Mieterhöhung für eine Gruppe von Wohnungen (#1044, Entwurf docs/superpowers/specs/2026-12-21-mieterhoehung-gruppe-design.md):
// je Mitglied dieselbe Rechnung wie das Fenster, gemeinsame Vergleichsmiete, eigene Merkmale; keine Wohnung der Gruppe
// als Vergleichswohnung.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, RentComparable, RentIncreaseGroupMember, RentIncreaseGroupShared, Tenancy, Unit } from '../../shared/types.ts'
import { planRentIncrease } from '../src/rentIncrease.ts'
import { AMOUNT_MAX_CENTS } from '../../shared/epcQr.ts'
import { rentComparablesOf } from '../src/rentComparables.ts'
import { frozenGroupRequest, groupComparableProblem, groupMemberLetter, groupTakenUnitIds, includedUnits, groupMemberRequest, groupShapeProblem, planGroupMember, rentIncreaseGroupBodyOf } from '../src/rentIncreaseGroup.ts'

const TODAY = '2026-11-20'
const property: Property = { id: 'p1', name: 'Haus A', kind: 'mfh', address: '', rentCapReduced: false, state: 'BY', tightMarket: null } as Property
const unitOf = (id: string, over: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p1', name: `W ${id}`, areaM2: 60, participates: true, ...over }) as Unit
const tenancyOf = (id: string, unitId: string, over: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, personHistory: [],
  baseRents: [{ from: '2020-01', monthlyCents: 50000, reason: 'agreement' }], rentKind: 'free', rentIncreaseExcluded: false,
  costModel: 'settlement', heatingModel: 'settlement', ...over,
}) as Tenancy
const SHARED: RentIncreaseGroupShared = { receivedOn: null, allStepsEntered: true, residential: true, noThirdPartyFunds: true, rentCaps: { p1: 'no' }, comparisonCentsPerM2: 1000 }
const memberOf = (tenancyId: string, over: Partial<RentIncreaseGroupMember> = {}): RentIncreaseGroupMember => ({ tenancyId, features: [], include: true, recipientName: null, rentAtCapDateCents: null, rentAtCapDateOn: null, operatingCostsCents: null, requestedCents: null, equipmentIds: [], ...over })
const comparable = (unitId?: string): RentComparable => ({ address: 'Weg 1', location: 'EG links', areaM2: 60, centsPerM2: 1000, ...(unitId ? { unitId } : {}) })

test('#1044 Rumpf je Mitglied: wie das Fenster, gemeinsame Angaben, Kappungsgrenze des Objekts, eigene Merkmale', () => {
  const features = [{ label: 'Balkon', kind: 'percent' as const, amount: 500, byTenant: false }]
  assert.deepEqual(groupMemberRequest(SHARED, memberOf('t1', { features }), 'p1'), {
    kind: 'comparison', allStepsEntered: true, residential: true, noThirdPartyFunds: true, rentCap: 'no', comparisonCentsPerM2: 1000, features,
  })
  // Ohne Angabe zum Objekt: die Rechnung nimmt die Angabe am Objekt (kein `rentCap`), ohne Merkmale keine
  const r = groupMemberRequest({ ...SHARED, receivedOn: '2026-12-01', rentCaps: {} }, memberOf('t1'), 'p2')
  assert.equal(r.rentCap, undefined)
  assert.equal(r.features, undefined)
  assert.equal(r.receivedOn, '2026-12-01')
  // Miete am Stichtag und Betriebskostenanteil, wo die Zeile sie nachträgt (Gegenprüfung S5)
  const filled = groupMemberRequest(SHARED, memberOf('t1', { rentAtCapDateCents: 45000, rentAtCapDateOn: '2024-03-01', operatingCostsCents: 9000 }), 'p1')
  assert.equal(filled.rentAtCapDateCents, 45000)
  assert.equal(filled.rentAtCapDateOn, '2024-03-01')
  assert.equal(filled.operatingCostsCents, 9000)
})

test('#1044 Rechnung je Mitglied: gleich dem Fenster mit dem eingefrorenen Rumpf (Zugang ausdrücklich)', () => {
  for (const t of [
    tenancyOf('t1', 'u1'),
    tenancyOf('t2', 'u1', { start: '2025-11-15', baseRents: [{ from: '2025-11', monthlyCents: 50000 }] }), // zu früh heute
    tenancyOf('t3', 'u1', { baseRents: [{ from: '2020-01', monthlyCents: 50000 }, { from: '2027-03', monthlyCents: 52000, reason: 'modernization' }] }),
  ]) {
    const member = memberOf(t.id, { features: [{ label: 'Aufzug', kind: 'perM2' as const, amount: 20, byTenant: false }] })
    const ctx = { tenancy: t, unit: unitOf('u1'), property }
    const plan = planGroupMember(TODAY, ctx, SHARED, member)
    const frozen = frozenGroupRequest(groupMemberRequest(SHARED, member, 'p1'), plan)
    assert.equal(frozen.receivedOn, plan.receivedOn)
    assert.deepEqual(planRentIncrease({ today: TODAY, ...ctx, request: frozen }), plan, t.id)
    assert.ok(plan.state === 'possible' || plan.state === 'notYet', `${t.id}: ${plan.reasons.join(' ')}`)
  }
})

test('#1044 Sperre: keine Wohnung der Gruppe als Vergleichswohnung, auch nicht ein Zimmer oder die Wohnung eines Zimmers', () => {
  const units = [unitOf('u1'), unitOf('u2'), unitOf('u3'), unitOf('z1', { parentUnitId: 'u4', name: 'Zimmer 1' }), unitOf('u4'), unitOf('x')]
  const members = [units[0], units[1]] as Unit[]
  const properties = [property]
  assert.equal(groupComparableProblem([comparable('x'), comparable('u3'), comparable()], members, units, properties), null)
  const self = groupComparableProblem([comparable('x'), comparable('u2'), comparable()], members, units, properties)
  assert.equal(self, 'Die Vergleichswohnung 2 (Haus A, W u2) gehört selbst zu dieser Gruppe. Eine Wohnung, deren Miete in derselben Runde steigt, dient nicht als Vergleich; wählen Sie eine andere.')
  // Zimmer z1 in der Gruppe, seine Wohnung u4 als Vergleich (und umgekehrt)
  const roomGroup = [units[3]] as Unit[]
  assert.match(groupComparableProblem([comparable('u4'), comparable('x'), comparable()], roomGroup, units, properties) ?? '', /Vergleichswohnung 1 \(Haus A, W u4\) gehört selbst/)
  assert.match(groupComparableProblem([comparable('z1'), comparable('x'), comparable()], [units[4]] as Unit[], units, properties) ?? '', /Vergleichswohnung 1 \(Haus A, Zimmer 1\) gehört selbst/)
})

test('#1044 Gruppe: mindestens zwei, jedes Mietverhältnis einmal, nur Vergleichsmiete, Zimmer und Wohnungen nicht gemischt', () => {
  const m = (id: string, over: Partial<Tenancy> = {}, u: Partial<Unit> = {}) => ({ tenancy: tenancyOf(id, `u${id}`, over), unit: unitOf(`u${id}`, u) })
  const T = '2026-11-20'
  assert.equal(groupShapeProblem([m('1'), m('2')], T), null)
  assert.match(groupShapeProblem([m('1')], T) ?? '', /mindestens zwei/)
  assert.match(groupShapeProblem([m('1'), m('1')], T) ?? '', /zweimal/)
  assert.match(groupShapeProblem([m('1'), m('2', { rentKind: 'index' })], T) ?? '', /Mieter 2.*Indexmiete/)
  assert.match(groupShapeProblem([m('1'), m('2', {}, { parentUnitId: 'ux' })], T) ?? '', /Zimmer und Wohnungen/)
  // Integrationsdurchsicht S2: Eine Staffelmiete schließt § 558 nur während der Laufzeit aus (§ 557a Abs. 2 Satz 2 BGB),
  // wie im Fenster: nach der letzten Stufe gehört sie in die Gruppe, während der Laufzeit nicht, mit dem Satz des Fensters
  const steps = (last: string) => [{ from: '2020-01', monthlyCents: 50000, reason: 'staggered' as const }, { from: last, monthlyCents: 52000, reason: 'staggered' as const }]
  assert.equal(groupShapeProblem([m('1'), m('2', { rentKind: 'staggered', baseRents: steps('2025-01') })], T), null)
  assert.equal(groupShapeProblem([m('1'), m('2', { rentKind: 'staggered', baseRents: steps('2027-01') })], T),
    'Mieter 2: Während der Laufzeit der Staffelmiete ist eine Erhöhung bis zur Vergleichsmiete ausgeschlossen (§ 557a Abs. 2 Satz 2 BGB). Die letzte Stufe gilt ab Januar 2027; nehmen Sie das Mietverhältnis heraus.')
})

test('#1044 Rumpf der Anfrage: gemeinsame Angaben und Mitglieder geprüft, falsche Arten als Satz', () => {
  const ok = rentIncreaseGroupBodyOf({ shared: { ...SHARED }, members: [{ tenancyId: 'a', features: [], include: true }, { tenancyId: 'b', token: 'x', include: false, recipientName: ' Anna und Ben Roth ', rentAtCapDateCents: 45000, rentAtCapDateOn: '2024-03-01' }] })
  assert.ok(!('error' in ok))
  assert.deepEqual(ok.members, [
    { ...memberOf('a'), token: null },
    { ...memberOf('b', { include: false, recipientName: 'Anna und Ben Roth', rentAtCapDateCents: 45000, rentAtCapDateOn: '2024-03-01' }), token: 'x' },
  ])
  assert.deepEqual(ok.shared, SHARED)
  for (const bad of [
    {},
    { shared: SHARED, members: 'a' },
    { shared: { ...SHARED, receivedOn: '1.12.2026' }, members: [] },
    { shared: { ...SHARED, rentCaps: { p1: 'vielleicht' } }, members: [] },
    { shared: { ...SHARED, comparisonCentsPerM2: -1 }, members: [] },
    { shared: SHARED, members: [{ tenancyId: '' }] },
    { shared: SHARED, members: [{ tenancyId: 'a', features: [{ label: '', kind: 'percent', amount: 5, byTenant: false }] }] },
    { shared: SHARED, members: [{ tenancyId: 'a', include: 'ja' }] },
    { shared: SHARED, members: [{ tenancyId: 'a', rentAtCapDateCents: 1.5 }] },
    { shared: SHARED, members: [{ tenancyId: 'a', recipientName: 5 }] },
    { shared: SHARED, members: Array.from({ length: 201 }, (_, i) => ({ tenancyId: `t${i}` })) },
  ]) assert.ok('error' in rentIncreaseGroupBodyOf(bad as Record<string, unknown>), JSON.stringify(bad).slice(0, 80))
})

test('#1044 Auswahl „Aus Ihrem Bestand“: Wohnungen der Gruppe stehen unter „nicht angeboten“ mit dem Grund', () => {
  const units = [unitOf('u1'), unitOf('u2'), unitOf('u3')]
  const tenancies = [tenancyOf('t1', 'u1'), tenancyOf('t2', 'u2'), tenancyOf('t3', 'u3')]
  const offer = rentComparablesOf({ today: TODAY, tenancyId: 't1', units, tenancies, properties: [property], groupUnitIds: groupTakenUnitIds([units[0], units[1]] as Unit[], units) })
  assert.deepEqual(offer?.candidates.map((c) => c.unitId), ['u3'])
  assert.deepEqual(offer?.skipped, [{ unitId: 'u2', label: 'Haus A, W u2', reason: 'Gehört zu dieser Gruppe: Ihre Miete steigt in derselben Runde.' }])
  // Ohne Gruppe wie bisher
  assert.deepEqual(rentComparablesOf({ today: TODAY, tenancyId: 't1', units, tenancies, properties: [property] })?.candidates.map((c) => c.unitId).sort(), ['u2', 'u3'])
})

test('#1044 Schreiben je Mitglied: gemeinsame Angaben, die des Objekts und der eigene Empfänger; Begründung fest mit drei Vergleichswohnungen', () => {
  const letter = { comparables: [comparable('x'), comparable(), comparable()], allTenantsNamed: true, extraParagraph: 'Absatz', breakdown: true }
  const byProperty = { qualifiedSurvey: 'no' as const, qualified: null, severalLandlords: true, allLandlordsNamed: true }
  assert.deepEqual(groupMemberLetter(letter, byProperty, 'Anna Roth'), {
    justification: 'comparables', survey: null, expert: null, database: null, comparables: letter.comparables,
    qualifiedSurvey: 'no', qualified: null, recipientName: 'Anna Roth', severalLandlords: true, allLandlordsNamed: true, allTenantsNamed: true,
    extraParagraph: 'Absatz', breakdown: true,
  })
  // Ohne Angaben zum Objekt: unbeantwortet, eine Vermieterin
  const none = groupMemberLetter({ ...letter, breakdown: false }, undefined, 'B')
  assert.equal(none.qualifiedSurvey, null)
  assert.equal(none.severalLandlords, false)
  assert.equal(none.allLandlordsNamed, false)
  assert.equal('breakdown' in none, false)
})

test('#1044 Sperre nur für die Mitglieder mit Schreiben (Gegenprüfung S4)', () => {
  const units = [unitOf('u1'), unitOf('u2'), unitOf('u3')]
  const members = [{ unit: units[0] as Unit, include: true }, { unit: units[1] as Unit, include: false }]
  assert.deepEqual([...includedUnits(members)].map((u) => u.id), ['u1'])
  assert.equal(groupComparableProblem([comparable('u2'), comparable('u3'), comparable()], includedUnits(members), units, [property]), null)
})

// #1075: Je Mitglied eine verlangte Miete unter dem Höchstbetrag, geprüft wie im Fenster (`planComparison`); ohne Angabe
// der Höchstbetrag wie bisher.
test('#1075 Verlangte Miete je Mitglied: im Rumpf, gerechnet und gesperrt wie im Fenster', () => {
  const ctx = { tenancy: tenancyOf('t1', 'u1'), unit: unitOf('u1'), property }
  // Höchstbetrag 60 m² × 10,00 € = 600,00 €, bisher 500,00 €
  const max = planGroupMember(TODAY, ctx, SHARED, memberOf('t1'))
  assert.equal(max.newCents, 60000)
  assert.equal('requestedCents' in groupMemberRequest(SHARED, memberOf('t1'), 'p1'), false, 'ohne Angabe kein Feld, wie bisher')
  const member = memberOf('t1', { requestedCents: 55000 })
  assert.equal(groupMemberRequest(SHARED, member, 'p1').requestedCents, 55000)
  const lower = planGroupMember(TODAY, ctx, SHARED, member)
  assert.equal(lower.newCents, 55000)
  assert.equal(lower.maxCents, 60000)
  // Gleich dem Fenster mit dem eingefrorenen Rumpf
  assert.deepEqual(planRentIncrease({ today: TODAY, ...ctx, request: frozenGroupRequest(groupMemberRequest(SHARED, member, 'p1'), lower) }), lower)
  // Über dem Höchstbetrag und nicht über der bisherigen Miete: gesperrt mit dem Satz des Fensters
  const above = planGroupMember(TODAY, ctx, SHARED, memberOf('t1', { requestedCents: 60001 }))
  const window = planRentIncrease({ today: TODAY, ...ctx, request: { ...groupMemberRequest(SHARED, memberOf('t1'), 'p1'), requestedCents: 60001 } })
  assert.equal(above.state, 'blocked')
  assert.deepEqual(above.refusals, window.refusals)
  assert.match(above.refusals[0] ?? '', /liegt über dem Höchstbetrag/)
  const notAbove = planGroupMember(TODAY, ctx, SHARED, memberOf('t1', { requestedCents: 50000 }))
  assert.equal(notAbove.state, 'blocked')
  assert.match(notAbove.refusals[0] ?? '', /liegt nicht über der bisherigen Miete/)
})

test('#1075 Rumpf der Anfrage: verlangte Miete je Mitglied geprüft wie im Fenster', () => {
  const ok = rentIncreaseGroupBodyOf({ shared: SHARED, members: [{ tenancyId: 'a', requestedCents: 55000 }, { tenancyId: 'b' }] })
  assert.ok(!('error' in ok))
  assert.deepEqual(ok.members.map((m) => m.requestedCents), [55000, null])
  for (const bad of [1.5, -1, '550', AMOUNT_MAX_CENTS + 1]) {
    assert.ok('error' in rentIncreaseGroupBodyOf({ shared: SHARED, members: [{ tenancyId: 'a', requestedCents: bad }] }), String(bad))
  }
})
