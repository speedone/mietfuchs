// Mieterhöhung für eine Gruppe von Wohnungen (#1044): Zustand des Fensters, die Rümpfe für Plan und Anlegen, das Ergebnis je
// Wohnung vor dem Anlegen.
import { expect, test } from 'vitest'
import { fmtEuro } from './api'
import { emptyFeature } from './rentIncreaseForm'
import { followGroupComparables, groupBodies, groupMemberWarnings, groupPlanBody, groupResults, groupStart, includedCount, type GroupValue } from './rentIncreaseGroupForm'
import type { Property, RentIncreaseGroupPlan, RentIncreaseOverviewRow, RentIncreasePlanView } from '../../shared/types.ts'

const row = (tenancyId: string, propertyId: string, over: Partial<RentIncreaseOverviewRow> = {}): RentIncreaseOverviewRow => ({
  tenancyId, propertyId, propertyName: propertyId === 'pa' ? 'Haus A' : 'Haus B', unitId: `u${tenancyId}`, unitName: `W ${tenancyId}`, areaM2: 60, unitKind: null, room: false,
  tenantName: `Mieter ${tenancyId}`, rentKind: 'free', inclusive: false, rentTodayCents: 50000, currentCents: 50000, currentSince: '2020-01-01',
  receivedOn: '2026-11-20', earliestReceivedOn: '2021-01-02', effectiveFrom: '2027-02', cap: null, comparisonLimitCents: null,
  maxCents: null, increaseCents: null, rentCapUnknown: false, staggeredLastFrom: null, status: 'now', needs: [], reason: null, openIncrease: null, comparableIn: 0,
  ...over,
})
const PROPERTIES = [{ id: 'pa', name: 'Haus A', rentCapReduced: true }, { id: 'pb', name: 'Haus B', rentCapReduced: null }] as Property[]
const filled = (v: GroupValue): GroupValue => followGroupComparables({
  ...v,
  allStepsEntered: true, residential: true, noThirdPartyFunds: true, allTenantsNamed: true,
  comparables: [
    { unitId: 'x', address: 'Weg 1', location: 'EG', area: '61', perM2: '11,50', equipment: '' },
    { unitId: '', address: 'Weg 2', location: '1. OG', area: '58,5', perM2: '11', equipment: 'Balkon' },
    { unitId: 'y', address: 'Weg 3', location: 'DG', area: '63', perM2: '12', equipment: '' },
  ],
  properties: Object.fromEntries(Object.entries(v.properties).map(([id, p]) => [id, { ...p, qualifiedSurvey: 'no' as const, allLandlordsNamed: true }])),
}, v)

test('#1044 Start: Mitglieder aus der Auswahl, Empfänger aus dem Mietverhältnis, je Objekt die Angabe zur Kappungsgrenze', () => {
  const v = groupStart([row('a', 'pa'), row('b', 'pb')], PROPERTIES)
  expect(v.members.map((m) => [m.tenancyId, m.recipientName, m.include])).toEqual([['a', 'Mieter a', null], ['b', 'Mieter b', null]])
  expect(Object.keys(v.properties)).toEqual(['pa', 'pb'])
  expect(v.properties.pa?.rentCap).toBe('yes')
  expect(v.properties.pb?.rentCap).toBe('unknown')
  expect(v.properties.pa?.qualifiedSurvey).toBe('')
  expect(v.comparables).toHaveLength(3)
  expect(v.allStepsEntered).toBe(false)
})

test('#1044 Vergleichsmiete: folgt der niedrigsten der drei Wohnungen, eine eigene Eingabe bleibt', () => {
  const v = filled(groupStart([row('a', 'pa'), row('b', 'pa')], PROPERTIES))
  expect(v.comparison).toBe('11,00')
  const own = { ...v, comparison: '10,50' }
  expect(followGroupComparables({ ...own, comparables: [...own.comparables.slice(0, 2), { ...own.comparables[2]!, perM2: '9' }] }, own).comparison).toBe('10,50')
})

test('#1044 Rümpfe: gemeinsame Angaben einmal, je Objekt Kappungsgrenze und Schreiben, je Mitglied Merkmale und Empfänger', () => {
  const start = groupStart([row('a', 'pa'), row('b', 'pb')], PROPERTIES)
  const v = filled({ ...start, members: start.members.map((m, i) => (i === 0 ? { ...m, features: [{ ...emptyFeature(), label: 'Balkon', amount: '3' }], recipientName: 'Anna und Ben' } : m)) })
  const out = groupBodies(v, () => false)
  if ('problems' in out) throw new Error(JSON.stringify(out.problems))
  expect(out.body.shared).toEqual({ receivedOn: null, allStepsEntered: true, residential: true, noThirdPartyFunds: true, rentCaps: { pa: 'yes', pb: 'unknown' }, comparisonCentsPerM2: 1100 })
  expect(out.body.members[0]).toEqual({ tenancyId: 'a', include: true, recipientName: 'Anna und Ben', features: [{ label: 'Balkon', kind: 'percent', amount: 300, byTenant: false }], rentAtCapDateCents: null, rentAtCapDateOn: null, operatingCostsCents: null, equipmentIds: [] })
  expect(out.body.letter.comparables).toEqual([
    { address: 'Weg 1', location: 'EG', areaM2: 61, centsPerM2: 1150, unitId: 'x' },
    { address: 'Weg 2', location: '1. OG', areaM2: 58.5, centsPerM2: 1100, equipment: 'Balkon' },
    { address: 'Weg 3', location: 'DG', areaM2: 63, centsPerM2: 1200, unitId: 'y' },
  ])
  expect(out.body.letterByProperty.pb).toEqual({ qualifiedSurvey: 'no', qualified: null, severalLandlords: false, allLandlordsNamed: true })
  // Ohne Namen und Briefpapier ist die Bestätigung zum Briefkopf nicht verlangt und geht als nein
  const missing = groupBodies(v, (id) => id === 'pb')
  if ('problems' in missing) throw new Error(JSON.stringify(missing.problems))
  expect(missing.body.letterByProperty.pb?.allLandlordsNamed).toBe(false)
})

test('#1044 Rümpfe: Meldungen am Feld je Mitglied, je Objekt und an den Vergleichswohnungen', () => {
  const start = filled(groupStart([row('a', 'pa'), row('b', 'pb')], PROPERTIES))
  const v: GroupValue = {
    ...start,
    members: start.members.map((m, i) => (i === 1 ? { ...m, recipientName: ' ', features: [{ ...emptyFeature(), label: 'Aufzug', amount: 'viel' }], rentAtCapDate: 'abc' } : m)),
    properties: { ...start.properties, pb: { ...start.properties.pb!, qualifiedSurvey: '' } },
    comparables: [{ ...start.comparables[0]!, area: 'groß' }, ...start.comparables.slice(1)],
  }
  const out = groupBodies(v, () => false)
  expect('problems' in out).toBe(true)
  const fields = 'problems' in out ? out.problems.map((p) => p.field) : []
  expect(fields).toContain('members.1.recipientName')
  expect(fields).toContain('members.1.features.0.amount')
  expect(fields).toContain('members.1.rentAtCapDate')
  expect(fields).toContain('properties.pb.qualifiedSurvey')
  expect(fields).toContain('comparables.0.areaM2')
  expect(fields.filter((f) => f === 'comparables.0.areaM2')).toHaveLength(1)
})

test('#1044 Qualifizierter Mietspiegel: „Ja“ geht nur im Fenster des Mietverhältnisses, mit dem Grund am Feld', () => {
  const start = filled(groupStart([row('a', 'pa'), row('b', 'pb')], PROPERTIES))
  const out = groupBodies({ ...start, properties: { ...start.properties, pa: { ...start.properties.pa!, qualifiedSurvey: 'yes' } } }, () => false)
  const p = 'problems' in out ? out.problems.find((x) => x.field === 'properties.pa.qualifiedSurvey') : undefined
  expect(p?.text).toMatch(/^Haus A: Gibt es für die Gemeinde einen qualifizierten Mietspiegel, gehören seine Angaben für jede Wohnung/)
})

const planOf = (over: Partial<RentIncreasePlanView>): RentIncreasePlanView => ({
  kind: 'comparison', state: 'possible', reasons: [], refusals: [], warnings: [], needs: [], currentCents: 50000, receivedOn: '2026-11-20', capBaseDay: '2023-02-01',
  earliestReceivedOn: '2021-01-02', effectiveFrom: '2027-02', earliestEffectiveFrom: '2021-04', maxCents: 55000, newCents: 55000, token: 't',
  ...over,
} as RentIncreasePlanView)

test('#1044 Ergebnis je Wohnung: möglich mit Betrag, unter dem Mindestbetrag, Zugang erst später, nicht möglich, Angaben fehlen', () => {
  const v = groupStart(['a', 'b', 'c', 'd', 'e'].map((id) => row(id, 'pa')), PROPERTIES)
  const plan: RentIncreaseGroupPlan = { problem: null, senders: {}, members: [
    { tenancyId: 'a', plan: planOf({}), open: false },
    { tenancyId: 'b', plan: planOf({ maxCents: 50500, newCents: 50500 }), open: false },
    { tenancyId: 'c', plan: planOf({ state: 'notYet', earliestReceivedOn: '2027-01-04', refusals: ['Zu früh.'] }), open: false },
    { tenancyId: 'd', plan: planOf({ state: 'blocked', refusals: ['Die Vergleichsmiete liegt nicht über der bisherigen Miete.'], maxCents: 50000, newCents: null }), open: false },
    { tenancyId: 'e', plan: planOf({ state: 'incomplete', needs: ['rentAtCapDate'], maxCents: null, newCents: null }), open: false },
  ] }
  const res = groupResults(v, plan, 1000)
  expect(res.map((r) => [r.tenancyId, r.status, r.include, r.locked])).toEqual([
    ['a', 'possible', true, false],
    ['b', 'below', false, false],
    ['c', 'notYet', true, false],
    ['d', 'blocked', false, true],
    ['e', 'missing', false, true],
  ])
  expect(res[0]?.amount).toBe(`+ ${fmtEuro(5000)} auf ${fmtEuro(55000)}`)
  expect(res[1]?.label).toBe(`Unter ${fmtEuro(1000)} Mehrbetrag`)
  expect(res[2]?.label).toBe('Zugang frühestens am 04.01.2027')
  expect(res[3]?.label).toBe('Nicht möglich')
  expect(res[3]?.note).toBe('Die Vergleichsmiete liegt nicht über der bisherigen Miete.')
  expect(res[4]?.label).toBe('Angaben fehlen: Miete am Stichtag der Kappungsgrenze')
  expect(includedCount(res)).toBe(2)
  // Eigens eingeschaltet zählt auch der kleine Betrag; ein gesperrter bleibt aus
  const chosen = { ...v, members: v.members.map((m) => (m.tenancyId === 'b' || m.tenancyId === 'd' ? { ...m, include: true } : m)) }
  expect(groupResults(chosen, plan, 1000).map((r) => r.include)).toEqual([true, true, true, false, false])
  // Ohne Plan (rechnet noch) ist nichts gewählt
  expect(includedCount(groupResults(v, null, null))).toBe(0)
})

test('#1044 Rumpf der Rechnung: braucht das Schreiben nicht; die Vergleichswohnungen nur mit ihrer Kennung für die Sperre', () => {
  const start = groupStart([row('a', 'pa'), row('b', 'pb')], PROPERTIES)
  const v = { ...start, comparison: '11', comparables: [{ ...start.comparables[0]!, unitId: 'x' }, ...start.comparables.slice(1)] }
  const out = groupPlanBody(v, new Map([['b', false]]))
  if ('problems' in out) throw new Error(JSON.stringify(out.problems))
  expect(out.body.shared.comparisonCentsPerM2).toBe(1100)
  expect(out.body.members.map((m) => m.include)).toEqual([true, false])
  expect(out.body.letter).toEqual({ comparables: [{ unitId: 'x' }, {}, {}] })
  // Eine nicht lesbare Eingabe der Rechnung bleibt eine Meldung am Feld
  expect('problems' in groupPlanBody({ ...v, receivedOn: 'gestern' })).toBe(true)
})

// ---------- Durchsicht ----------

test('#1044 Durchsicht S3: ein offenes Verlangen sperrt die Zeile mit Grund', () => {
  const v = groupStart([row('a', 'pa'), row('b', 'pa')], PROPERTIES)
  const plan: RentIncreaseGroupPlan = { problem: null, senders: {}, members: [{ tenancyId: 'a', plan: planOf({}), open: true }, { tenancyId: 'b', plan: planOf({}), open: false }] }
  const res = groupResults(v, plan, null)
  expect(res.map((r) => [r.status, r.include, r.locked])).toEqual([['open', false, true], ['possible', true, false]])
  expect(res[0]?.label).toBe('Verlangen offen')
  expect(res[0]?.note).toBe('Für dieses Mietverhältnis ist schon ein Verlangen offen. Öffnen Sie es im Fenster „Mieterhöhung“ des Mietverhältnisses.')
})

test('#1044 Durchsicht S7: „Angaben fehlen“ nennt den Grund der Rechnung', () => {
  const v = groupStart([row('a', 'pa'), row('b', 'pa')], PROPERTIES)
  const plan: RentIncreaseGroupPlan = { problem: null, senders: {}, members: [
    { tenancyId: 'a', plan: planOf({ state: 'incomplete', needs: ['rentAtCapDate'], reasons: ['Der Stichtag der Kappungsgrenze ist der 01.02.2024.'], maxCents: null, newCents: null }), open: false },
    { tenancyId: 'b', plan: planOf({}), open: false },
  ] }
  expect(groupResults(v, plan, null)[0]?.note).toBe('Der Stichtag der Kappungsgrenze ist der 01.02.2024.')
})

test('#1044 Durchsicht S8: Was kein Schreiben bekommt, hält das Anlegen nicht auf', () => {
  const start = filled(groupStart([row('a', 'pa'), row('b', 'pa'), row('c', 'pb')], PROPERTIES))
  const v: GroupValue = {
    ...start,
    members: start.members.map((m) => (m.tenancyId === 'b' ? { ...m, recipientName: '', features: [{ ...emptyFeature(), label: 'Aufzug', amount: 'viel' }] } : m)),
    properties: { ...start.properties, pb: { ...start.properties.pb!, qualifiedSurvey: '', allLandlordsNamed: false } },
  }
  const includes = new Map([['a', true], ['b', false], ['c', false]])
  const out = groupBodies(v, () => false, includes)
  if ('problems' in out) throw new Error(JSON.stringify(out.problems))
  expect(out.body.members.map((m) => [m.tenancyId, m.include])).toEqual([['a', true], ['b', false], ['c', false]])
  expect(Object.keys(out.body.letterByProperty)).toEqual(['pa'])
  // Angehakt zählt es wieder
  expect('problems' in groupBodies(v, () => false, new Map([['a', true], ['b', true], ['c', false]]))).toBe(true)
})

test('#1044 Durchsicht S1: die Warnungen des Fensters je Wohnung (über der niedrigsten Vergleichswohnung)', () => {
  const v = filled(groupStart([row('a', 'pa'), row('b', 'pa')], PROPERTIES))
  const over = planOf({ comparison: { areaM2: 60, baseCentsPerM2: 1100, centsPerM2: 1200, features: [], operatingCostsCents: null, limitCents: 72000 } as unknown as RentIncreasePlanView['comparison'], newCents: 72000, maxCents: 72000 })
  const w = groupMemberWarnings(v, 'a', over, '2026-11-20')
  expect(w.some((x) => x.startsWith('Die verlangte Miete liegt über der niedrigsten Miete der Vergleichswohnungen'))).toBe(true)
  expect(groupMemberWarnings(v, 'a', planOf({ comparison: null }), '2026-11-20')).toEqual([])
})

test('#1052 mit #1044: die angehakte Ausstattung je Wohnung geht mit, Voreinstellung keine', () => {
  const start = filled(groupStart([row('a', 'pa'), row('b', 'pa')], PROPERTIES))
  expect(start.members.map((m) => m.equipmentIds)).toEqual([[], []])
  expect(start.members.map((m) => m.unitId)).toEqual(['ua', 'ub'])
  const v = { ...start, members: start.members.map((m) => (m.tenancyId === 'a' ? { ...m, equipmentIds: ['e1', 'e2'] } : m)) }
  const out = groupBodies(v, () => false)
  if ('problems' in out) throw new Error(JSON.stringify(out.problems))
  expect(out.body.members.map((m) => m.equipmentIds)).toEqual([['e1', 'e2'], []])
})
