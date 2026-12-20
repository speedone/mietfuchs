// Mieterhöhung für eine Gruppe von Wohnungen (#1044): Zustand des Fensters, die Rümpfe für Plan und Anlegen, das Ergebnis je
// Wohnung vor dem Anlegen.
import { expect, test } from 'vitest'
import { fmtEuro } from './api'
import { emptyFeature } from './rentIncreaseForm'
import { followGroupComparables, groupBodies, groupComparablesNote, groupDesignProblems, groupMemberWarnings, groupPlanBody, groupPrintable, groupPrintDesigns, groupPrintQuestion, groupPrintTitle, groupResults, groupStart, includedCount, GROUP_COMPARABLES_NOTE, MIXED_PAPER_NOTE, requestedProblems, type GroupDesign, type GroupValue } from './rentIncreaseGroupForm'
import type { Property, RentComparableCandidate, RentIncreaseGroupPlan, RentIncreaseOverviewRow, RentIncreasePlanView, RentIncreaseView } from '../../shared/types.ts'
import type { PrintedDesign } from './letterDesignView'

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
  expect(out.body.members[0]).toEqual({ tenancyId: 'a', include: true, recipientName: 'Anna und Ben', features: [{ label: 'Balkon', kind: 'percent', amount: 300, byTenant: false }], rentAtCapDateCents: null, rentAtCapDateOn: null, operatingCostsCents: null, requestedCents: null, equipmentIds: [] })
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
  const plan: RentIncreaseGroupPlan = { senders: {}, members: [
    { tenancyId: 'a', plan: planOf({}), open: false, comparableProblem: null },
    { tenancyId: 'b', plan: planOf({ maxCents: 50500, newCents: 50500 }), open: false, comparableProblem: null },
    { tenancyId: 'c', plan: planOf({ state: 'notYet', earliestReceivedOn: '2027-01-04', refusals: ['Zu früh.'] }), open: false, comparableProblem: null },
    { tenancyId: 'd', plan: planOf({ state: 'blocked', refusals: ['Die Vergleichsmiete liegt nicht über der bisherigen Miete.'], maxCents: 50000, newCents: null }), open: false, comparableProblem: null },
    { tenancyId: 'e', plan: planOf({ state: 'incomplete', needs: ['rentAtCapDate'], maxCents: null, newCents: null }), open: false, comparableProblem: null },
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
  const plan: RentIncreaseGroupPlan = { senders: {}, members: [{ tenancyId: 'a', plan: planOf({}), open: true, comparableProblem: null }, { tenancyId: 'b', plan: planOf({}), open: false, comparableProblem: null }] }
  const res = groupResults(v, plan, null)
  expect(res.map((r) => [r.status, r.include, r.locked])).toEqual([['open', false, true], ['possible', true, false]])
  expect(res[0]?.label).toBe('Verlangen offen')
  expect(res[0]?.note).toBe('Für dieses Mietverhältnis ist schon ein Verlangen offen. Öffnen Sie es im Fenster „Mieterhöhung“ des Mietverhältnisses.')
})

test('#1044 Durchsicht S7: „Angaben fehlen“ nennt den Grund der Rechnung', () => {
  const v = groupStart([row('a', 'pa'), row('b', 'pa')], PROPERTIES)
  const plan: RentIncreaseGroupPlan = { senders: {}, members: [
    { tenancyId: 'a', plan: planOf({ state: 'incomplete', needs: ['rentAtCapDate'], reasons: ['Der Stichtag der Kappungsgrenze ist der 01.02.2024.'], maxCents: null, newCents: null }), open: false, comparableProblem: null },
    { tenancyId: 'b', plan: planOf({}), open: false, comparableProblem: null },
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

// ---------- #1075: verlangte Miete je Mitglied, alle Schreiben auf einmal drucken ----------

test('#1075 Verlangte Miete je Mitglied: gelesen wie im Fenster, leer der Höchstbetrag, Meldung am Feld der Zeile', () => {
  const start = filled(groupStart([row('a', 'pa'), row('b', 'pa')], PROPERTIES))
  expect(start.members.map((m) => m.requested)).toEqual(['', ''])
  const v = { ...start, members: start.members.map((m) => (m.tenancyId === 'a' ? { ...m, requested: '550' } : m)) }
  for (const out of [groupBodies(v, () => false), groupPlanBody(v)]) {
    if ('problems' in out) throw new Error(JSON.stringify(out.problems))
    expect(out.body.members.map((m) => m.requestedCents)).toEqual([55000, null])
  }
  const bad = { ...start, members: start.members.map((m) => (m.tenancyId === 'b' ? { ...m, requested: 'weniger' } : m)) }
  const out = groupPlanBody(bad)
  expect('problems' in out ? out.problems.map((p) => p.field) : []).toEqual(['members.1.requested'])
  // Die Meldung nennt die Zeile: Der gesperrte Knopf zeigt sie fern vom Feld
  expect('problems' in out ? out.problems[0]?.text : '').toBe('Mieter b, Verlangte Miete: Geben Sie einen Betrag in Euro ein, etwa „8,50“.')
  // Was kein Schreiben bekommt, hält mit der Eingabe nichts auf (Durchsicht S8)
  expect('problems' in groupPlanBody(bad, new Map([['a', true], ['b', false]]))).toBe(false)
})

test('#1075 Ergebnis je Wohnung: nennt den Höchstbetrag; eine eingetragene Miete unter dem Mindestbetrag ist angehakt', () => {
  const start = groupStart([row('a', 'pa'), row('b', 'pa')], PROPERTIES)
  const v = { ...start, members: start.members.map((m) => (m.tenancyId === 'b' ? { ...m, requested: '505' } : m)) }
  const plan: RentIncreaseGroupPlan = { senders: {}, members: [
    { tenancyId: 'a', plan: planOf({}), open: false, comparableProblem: null },
    { tenancyId: 'b', plan: planOf({ newCents: 50500 }), open: false, comparableProblem: null },
  ] }
  const res = groupResults(v, plan, 1000)
  expect(res.map((r) => r.maxCents)).toEqual([55000, 55000])
  expect(res.map((r) => [r.status, r.include])).toEqual([['possible', true], ['below', true]])
  expect(res[1]?.amount).toBe(`+ ${fmtEuro(500)} auf ${fmtEuro(50500)}`)
  // Eigens abgehakt bleibt abgehakt
  expect(groupResults({ ...v, members: v.members.map((m) => ({ ...m, include: m.tenancyId === 'b' ? false : m.include })) }, plan, 1000)[1]?.include).toBe(false)
})

const view = (id: string, tenancyId: string, name: string, over: Partial<RentIncreaseView> = {}): RentIncreaseView => ({
  id, tenancyId, kind: 'comparison', createdOn: '2026-11-20', receivedOn: null, effectiveFrom: '2027-02', fromCents: 50000, toCents: 55000, status: 'draft',
  agreedCents: null, decidedOn: null, token: 'x',
  basis: { letter: { recipientName: name }, plan: { state: 'possible', receivedOn: '2026-11-20', earliestReceivedOn: '2026-11-20' } },
  ...over,
} as unknown as RentIncreaseView)

test('#1075 Drucken: nur die Schreiben, die es noch gibt, in der Reihenfolge der Liste und mit ihrem Stand von jetzt', () => {
  const created = [view('r1', 'a', 'Anna'), view('r2', 'b', 'Ben'), view('r3', 'c', 'Cem')]
  const now = new Map([
    ['a', [view('r1', 'a', 'Anna', { status: 'sent' })]],
    ['b', []],
    ['c', [view('alt', 'c', 'Cem'), view('r3', 'c', 'Cem')]],
  ])
  const out = groupPrintable(created, now)
  expect(out.increases.map((x) => [x.id, x.status])).toEqual([['r1', 'sent'], ['r3', 'draft']])
  expect(out.missing).toEqual(['Ben'])
})

test('#1075 Drucken: Rückfrage nur für Entwürfe, die noch nicht zugehen dürfen, je Mieter mit dem frühesten Tag', () => {
  const early = (id: string, name: string) => view(id, id, name, { basis: { letter: { recipientName: name }, plan: { state: 'notYet', receivedOn: '2026-11-20', earliestReceivedOn: '2027-01-04' } } } as unknown as Partial<RentIncreaseView>)
  expect(groupPrintQuestion([view('r1', 'a', 'Anna')])).toBeNull()
  const q = groupPrintQuestion([view('r1', 'a', 'Anna'), early('r2', 'Ben'), early('r3', 'Cem')])
  expect(q?.title).toBe('Schreiben drucken?')
  expect(q?.confirmLabel).toBe('Drucken')
  expect(q?.message).toMatch(/^Ben: Nicht vor dem 04\.01\.2027 zugehen lassen\./)
  expect(q?.message).toContain('Cem: Nicht vor dem 04.01.2027 zugehen lassen.')
  expect(q?.message).not.toContain('Anna')
})

test('#1075 Drucken: Dateiname nach den Objekten', () => {
  expect(groupPrintTitle(['Haus A', 'Haus A'])).toBe('Mieterhöhungen Haus A')
  expect(groupPrintTitle(['Haus A', 'Haus B'])).toBe('Mieterhöhungen Haus A, Haus B')
})

test('#1075 Drucken: Briefpapier nur, wenn alle Objekte dasselbe haben; das Logo bleibt je Objekt', () => {
  const margins = { top: 42, right: 20, bottom: 38, left: 25 }
  const d = (over: Partial<GroupDesign>): GroupDesign => ({ logo: null, logoWithoutPaper: null, paper: null, follow: null, margins: null, ready: true, failed: [], ...over })
  const paper = d({ paper: 'p.png', follow: 'f.png', margins })
  const same = groupPrintDesigns({ pa: { ...paper, logo: 'a.png', logoWithoutPaper: 'a.png' }, pb: paper })
  expect(same.mixedPaper).toBe(false)
  expect(same.paper).toBe(true)
  expect(same.designs.pa).toMatchObject({ logo: 'a.png', paper: 'p.png', follow: 'f.png', margins })
  // Verschieden (eines ohne, andere Ränder): alle ohne Briefpapier, das Logo bleibt
  for (const other of [d({ logo: 'b.png' }), { ...paper, margins: { ...margins, top: 30 } }, { ...paper, paper: 'q.png' }]) {
    const mixed = groupPrintDesigns({ pa: { ...paper, logo: 'a.png', logoWithoutPaper: 'a.png' }, pb: other })
    expect(mixed.mixedPaper).toBe(true)
    expect(mixed.paper).toBe(false)
    expect(mixed.designs.pa).toMatchObject({ logo: 'a.png', paper: null, follow: null, margins: null })
    expect(mixed.designs.pb?.paper).toBeNull()
  }
  // Keines mit Briefpapier: nichts zu sagen
  expect(groupPrintDesigns({ pa: d({}), pb: d({ logo: 'b.png', logoWithoutPaper: 'b.png' }) })).toMatchObject({ mixedPaper: false, paper: false })
  expect(MIXED_PAPER_NOTE).toMatch(/Briefpapier/)
})

// Durchsicht C1 zu #1075: Ein Logo, das auf dem Briefpapier seines Objekts keinen Platz hat, fiel weg. Druckt die Gruppe
// ohne Briefpapier (verschiedenes Papier), ist der Platz da: Es druckt dann wie ohne Briefpapier.
test('#1075 Durchsicht C1: ohne Briefpapier gedruckt kommt das Logo zurück, das auf dem Papier keinen Platz hatte', () => {
  const margins = { top: 45, right: 20, bottom: 38, left: 25 }
  const d = (over: Partial<GroupDesign>): GroupDesign => ({ logo: null, logoWithoutPaper: null, paper: null, follow: null, margins: null, ready: true, failed: [], ...over })
  // pa: Briefpapier mit Rand oben 45 mm, das Logo hat keinen Platz und fiel weg; pb: ohne Briefpapier
  const dropped = d({ paper: 'p.png', follow: 'p.png', margins, logoWithoutPaper: 'a.png' })
  const mixed = groupPrintDesigns({ pa: dropped, pb: d({ logo: 'b.png', logoWithoutPaper: 'b.png' }) })
  expect(mixed.mixedPaper).toBe(true)
  expect(mixed.designs.pa?.logo).toBe('a.png')
  expect(mixed.designs.pb?.logo).toBe('b.png')
  // Mit Briefpapier (alle dasselbe) bleibt es weg
  const same = groupPrintDesigns({ pa: dropped, pb: dropped })
  expect(same.paper).toBe(true)
  expect(same.designs.pa?.logo).toBeNull()
})

// Durchsicht C4: je Objekt mit Namen, ohne Namen „Objekt“ statt eines leeren Anfangs (Könnte 8)
test('#1075 Durchsicht C4: was nicht geladen ist, je Objekt mit Namen', () => {
  const names: Record<string, string> = { pa: 'Haus A' }
  expect(groupDesignProblems({ pa: { failed: ['Logo', 'Logo'] }, pb: { failed: ['Briefpapier'] }, pc: { failed: [] } }, (id) => names[id] ?? ''))
    .toEqual(['Haus A: Logo', 'Objekt: Briefpapier'])
})

// Durchsicht S2: Eine eingetragene Miete, die die Rechnung sperrt (über dem Höchstbetrag, nicht über der bisherigen),
// nimmt die Zeile nicht still heraus, sondern hält das Anlegen auf, mit dem Satz der Rechnung am Feld.
test('#1075 Durchsicht S2: eine gesperrte verlangte Miete ist eine Meldung am Feld, kein stilles Herausnehmen', () => {
  const start = groupStart([row('a', 'pa'), row('b', 'pa'), row('c', 'pa')], PROPERTIES)
  const v = { ...start, members: start.members.map((m) => (m.tenancyId === 'a' ? { ...m, requested: '700' } : m.tenancyId === 'b' ? { ...m, requested: '500' } : m)) }
  const refusal = (t: string) => planOf({ state: 'blocked', refusals: [t], newCents: null })
  const plan: RentIncreaseGroupPlan = { senders: {}, members: [
    { tenancyId: 'a', plan: refusal('Die gewünschte Miete von 700,00 € liegt über dem Höchstbetrag. Verlangen können Sie höchstens 550,00 €.'), open: false, comparableProblem: null },
    { tenancyId: 'b', plan: refusal('Die gewünschte Miete von 500,00 € liegt nicht über der bisherigen Miete von 500,00 €.'), open: false, comparableProblem: null },
    // Ohne eingetragene Miete gesperrt: wie bisher „Nicht möglich“, keine Meldung
    { tenancyId: 'c', plan: refusal('Die Vergleichsmiete liegt nicht über der bisherigen Miete.'), open: false, comparableProblem: null },
  ] }
  expect(requestedProblems(v, plan)).toEqual([
    { field: 'members.0.requested', short: 'Zu hoch', text: 'Mieter a, Verlangte Miete: Die gewünschte Miete von 700,00 € liegt über dem Höchstbetrag. Verlangen können Sie höchstens 550,00 €.' },
    { field: 'members.1.requested', short: 'Zu niedrig', text: 'Mieter b, Verlangte Miete: Die gewünschte Miete von 500,00 € liegt nicht über der bisherigen Miete von 500,00 €.' },
  ])
  // Im Rahmen oder ohne Rechnung: nichts
  const ok = { ...start, members: start.members.map((m) => ({ ...m, requested: '520' })) }
  expect(requestedProblems(ok, { ...plan, members: plan.members.map((m) => ({ ...m, plan: planOf({}) })) })).toEqual([])
  expect(requestedProblems(v, null)).toEqual([])
})

// Durchsicht zu #1044 (C2): Eine gesperrte Zeile („Nur einzeln“, „Verlangen offen“) bekommt kein Schreiben; ihre
// eingetragene Miete hält das Anlegen der anderen nicht auf.
test('#1044 Durchsicht: die verlangte Miete einer gesperrten Zeile hält die Gruppe nicht auf', () => {
  const start = groupStart([row('a', 'pa'), row('b', 'pa'), row('c', 'pa')], PROPERTIES)
  const v = { ...start, members: start.members.map((m) => ({ ...m, requested: '700' })) }
  const refused = planOf({ state: 'blocked', refusals: ['Die gewünschte Miete von 700,00 € liegt über dem Höchstbetrag. Verlangen können Sie höchstens 550,00 €.'], newCents: null })
  const plan: RentIncreaseGroupPlan = { senders: {}, members: [
    { tenancyId: 'a', plan: refused, open: false, comparableProblem: 'Die eigene Wohnung ist eine der Vergleichswohnungen.' },
    { tenancyId: 'b', plan: refused, open: true, comparableProblem: null },
    { tenancyId: 'c', plan: refused, open: false, comparableProblem: null },
  ] }
  expect(requestedProblems(v, plan).map((p) => p.field)).toEqual(['members.2.requested'])
})

// Rückmeldung zu #1041: Eine Wohnung der Gruppe dient den anderen als Vergleich; gesperrt ist nur das Mitglied, dessen
// eigene Wohnung genannt ist (Satz des Servers), sein Schreiben geht einzeln.
test('#1044 Eigene Wohnung als Vergleich: nur diese Zeile gesperrt, mit dem Satz des Servers', () => {
  const v = groupStart([row('a', 'pa'), row('b', 'pa')], PROPERTIES)
  const reason = 'Die eigene Wohnung ist eine der Vergleichswohnungen (Vergleichswohnung 1: A, W b). Legen Sie dieses Schreiben einzeln mit anderen Vergleichswohnungen an.'
  const plan: RentIncreaseGroupPlan = { senders: {}, members: [{ tenancyId: 'a', plan: planOf({}), open: false, comparableProblem: null }, { tenancyId: 'b', plan: planOf({}), open: false, comparableProblem: reason }] }
  const res = groupResults({ ...v, members: v.members.map((m) => ({ ...m, include: true })) }, plan, null)
  expect(res.map((r) => [r.status, r.include, r.locked])).toEqual([['possible', true, false], ['blocked', false, true]])
  expect(res[1]?.label).toBe('Nur einzeln')
  expect(res[1]?.note).toBe(reason)
})

test('#1044 Hinweis, wenn eine Vergleichswohnung zur Gruppe gehört: ihre laufende Miete zählt', () => {
  const c = (unitId: string, groupMember: boolean): RentComparableCandidate => ({ unitId, propertyName: 'A', sameProperty: true, unitName: unitId, address: 'Weg 1', location: 'EG', areaM2: 60, centsPerM2: 1000, rentSince: '2020-01', equipment: '', increaseOpen: false, ...(groupMember ? { groupMember: true } : {}) })
  const v = groupStart([row('a', 'pa'), row('b', 'pa')], PROPERTIES)
  const pick = (ids: string[]) => v.comparables.map((x, i) => ({ ...x, unitId: ids[i] ?? '' }))
  const offer = [c('w1', true), c('w9', false)]
  expect(groupComparablesNote(offer, pick(['w9']))).toBeNull()
  expect(groupComparablesNote(null, pick(['w1']))).toBeNull()
  expect(groupComparablesNote(offer, pick(['w9', 'w1']))).toBe(GROUP_COMPARABLES_NOTE)
  expect(GROUP_COMPARABLES_NOTE).toMatch(/laufende Miete/)
  expect(GROUP_COMPARABLES_NOTE).toMatch(/einzeln/)
})
