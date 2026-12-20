// Mieterhöhung für eine Gruppe von Wohnungen (#1044, Entwurf docs/superpowers/specs/2026-12-21-mieterhoehung-gruppe-design.md):
// je Mitglied dieselbe Rechnung wie das Fenster, gemeinsame Vergleichsmiete, eigene Merkmale; eine Wohnung der Gruppe
// dient den anderen Mitgliedern als Vergleichswohnung, nur nicht sich selbst.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, RentComparable, RentIncreaseGroupMember, RentIncreaseGroupShared, Tenancy, Unit } from '../../shared/types.ts'
import { planRentIncrease } from '../src/rentIncrease.ts'
import { AMOUNT_MAX_CENTS } from '../../shared/epcQr.ts'
import { rentComparablesOf } from '../src/rentComparables.ts'
import { frozenGroupRequest, ownComparableProblem, groupMemberLetter, groupMemberRequest, groupShapeProblem, planGroupMember, rentIncreaseGroupBodyOf } from '../src/rentIncreaseGroup.ts'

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

// Rückmeldung zu #1041 (20.12.2026): Die Vergleichswohnungen kommen oft aus derselben Gruppe. § 558a Abs. 2 Nr. 4 BGB
// schließt das nicht aus; genannt wird die laufende Miete (Recherche in der PR). Gesperrt ist nur das Schreiben, dessen
// eigene Wohnung (oder ihr Zimmer bzw. die Wohnung des Zimmers) unter den drei steht.
test('#1044 Eigene Wohnung als Vergleich: sperrt nur dieses Mitglied, auch über Zimmer und Wohnung', () => {
  const units = [unitOf('u1'), unitOf('u2'), unitOf('u3'), unitOf('z1', { parentUnitId: 'u4', name: 'Zimmer 1' }), unitOf('u4'), unitOf('x')]
  const at = (i: number): Unit => units[i] ?? assert.fail(`Einheit ${i} fehlt`)
  const [u1, u2, z1, u4] = [at(0), at(1), at(3), at(4)]
  const properties = [property]
  assert.equal(ownComparableProblem([comparable('x'), comparable('u3'), comparable()], u2, units, properties), null)
  // u1 gehört zur Gruppe und dient u2 als Vergleich: erlaubt
  assert.equal(ownComparableProblem([comparable('u1'), comparable('x'), comparable()], u2, units, properties), null)
  assert.equal(ownComparableProblem([comparable('x'), comparable('u2'), comparable()], u2, units, properties),
    'Die eigene Wohnung ist eine der Vergleichswohnungen (Vergleichswohnung 2: Haus A, W u2). Legen Sie dieses Schreiben einzeln mit anderen Vergleichswohnungen an.')
  assert.equal(ownComparableProblem([comparable('x'), comparable('u2'), comparable()], u1, units, properties), null)
  // Zimmer z1 und seine Wohnung u4, in beide Richtungen
  assert.equal(ownComparableProblem([comparable('u4'), comparable('x'), comparable()], z1, units, properties),
    'Die Vergleichswohnung 1 (Haus A, W u4) hängt mit der eigenen Wohnung zusammen (Zimmer und Wohnung). Legen Sie dieses Schreiben einzeln mit anderen Vergleichswohnungen an.')
  assert.match(ownComparableProblem([comparable('z1'), comparable('x'), comparable()], u4, units, properties) ?? '', /^Die Vergleichswohnung 1 \(Haus A, Zimmer 1\) hängt mit der eigenen Wohnung zusammen/)
  // Von Hand eingegebene Wohnungen kennt Mietfuchs nicht
  assert.equal(ownComparableProblem([comparable(), comparable(), comparable()], u2, units, properties), null)
  // Das Fenster eines Mietverhältnisses behält seinen Satz
  assert.equal(ownComparableProblem([comparable('u2'), comparable(), comparable()], u2, units, properties, 'single'),
    'Die Vergleichswohnung 1 (Haus A, W u2) ist die Wohnung dieses Mietverhältnisses oder hängt mit ihr zusammen. Sie dient nicht als Vergleich für sich selbst; wählen Sie eine andere.')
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

test('#1044 Auswahl „Aus Ihrem Bestand“: Wohnungen der Gruppe sind angeboten und als Mitglied gekennzeichnet', () => {
  const units = [unitOf('u1'), unitOf('u2'), unitOf('u3')]
  const tenancies = [tenancyOf('t1', 'u1'), tenancyOf('t2', 'u2', { baseRents: [{ from: '2020-01', monthlyCents: 60000, reason: 'agreement' }, { from: '2027-02', monthlyCents: 66000, reason: 'agreement' }] }), tenancyOf('t3', 'u3')]
  const offer = rentComparablesOf({ today: TODAY, tenancyId: 't1', units, tenancies, properties: [property], groupUnitIds: new Set(['u1', 'u2']) })
  // Durchsicht S1: auch die Wohnung des ersten Mitglieds (an ihr misst die Auswahl) ist angeboten
  assert.deepEqual(offer?.candidates.map((c) => [c.unitId, c.groupMember === true]), [['u1', true], ['u2', true], ['u3', false]])
  assert.deepEqual(offer?.skipped, [])
  // Genannt wird die laufende Miete, nicht eine spätere Stufe (60000 / 60 m² = 10,00 € je m²)
  assert.equal(offer?.candidates.find((c) => c.unitId === 'u2')?.centsPerM2, 1000)
  // Ohne Gruppe wie bisher, ohne Kennzeichen
  const single = rentComparablesOf({ today: TODAY, tenancyId: 't1', units, tenancies, properties: [property] })
  assert.deepEqual(single?.candidates.map((c) => c.unitId).sort(), ['u2', 'u3'])
  assert.ok(single?.candidates.every((c) => !('groupMember' in c)))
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
