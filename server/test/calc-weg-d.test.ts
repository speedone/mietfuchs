// Die Heizkostenabrechnung nach Weg d (Heizung PR 5, Entwurf 3.1, 6.1 Nr. 7, Testfälle R3, B3, A3,
// C2/D2, C3, D1 aus 12.2).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, heatingPrepaymentCents, type ComputedSettlement } from '../src/calc.ts'
import { heatingSnapshotFor, snapshotFor, type SnapshotTenancy } from '../src/snapshot.ts'
import { CALENDAR_RULES, periodKey, periodOfKey } from '../../shared/period.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import type { BillingPeriod, HeatingPrepaymentOverride, PeriodRules, SeparateSpan } from '../../shared/types.ts'

type Source = Parameters<typeof snapshotFor>[0]
const MAI: PeriodRules = { startMonth: 5, changes: [] }
const of = (rules: PeriodRules, key: string): BillingPeriod => periodOfKey(rules, periodKey(key)) ?? assert.fail(`kein Zeitraum ${key}`)

const anlage = (separateSpans: SeparateSpan[], units: { unitId: string; heatedAreaM2: null }[] | null = null) => ({
  id: 'hp1', propertyId: 'objekt-1', name: '', method: 'service' as const, source: 'building' as const,
  energy: 'gas' as const, devicesRemote: 'unknown' as const, devicesInstalledAfter2021: 'unknown' as const, newDevicesInstall: null, units,
  periodStartMonth: 5, periodChanges: [], separateSpans, separateSettlement: true,
})
const offen: SeparateSpan[] = [{ from: '2025-05', until: null }]
// Weg d ab X = 01/2026 (C2, C3): Die Heizperiode 2025/2026 ist getrennt, ihre Monate vor X gehören P.
const ab2026: SeparateSpan[] = [{ from: '2026-01', until: null }]
const mieter = (id: string, unitId: string, heating: { from: string; monthlyCents: number }[], overrides: HeatingPrepaymentOverride[] = []) => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [{ from: '2024-01-01', persons: 1 }], start: '2024-01-01', end: null,
  prepayments: [{ from: '2024-01', monthlyCents: 30000 }, { from: heating[0]?.from ?? '2024-01', monthlyCents: 17700 }],
  prepaymentOverrides: {}, baseRents: [], heatingPrepayments: heating, heatingPrepaymentOverrides: overrides,
})
const heizung = (id: string, key: string, amountCents: number, over: Record<string, unknown> = {}) => ({
  id, propertyId: 'objekt-1', period: periodKey(key), category: HEATING_CATEGORY, description: id, amountCents, key: 'area' as const, heatingPlantId: 'hp1', ...over,
})
const haus = (over: Partial<Source>): Source => ({
  properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
  units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
  tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: [anlage(offen)],
  ...over,
} as Source)
const heizkosten = (src: Source, key: string): ComputedSettlement =>
  computeSettlement(heatingSnapshotFor(src, 'objekt-1', 'hp1', of(MAI, key)) ?? assert.fail('keine Anlage'))
const st = (s: ComputedSettlement, id: string) => s.statements.find((x) => x.tenancyId === id) ?? assert.fail(`${id} fehlt`)
const korrektur = (period: string, cents: number, monate?: [string, string]): HeatingPrepaymentOverride => ({
  plantId: 'hp1', period: periodKey(period), cents, provisional: monate !== undefined, fromMonth: monate?.[0] ?? null, toMonth: monate?.[1] ?? null,
})

test('R3/B3/A3: eigene Heizkostenabrechnung je Heizperiode, Frist 30.04.2027, Vorschlag für die Heizvorauszahlung', () => {
  const src = haus({
    tenancies: [mieter('A', 'u1', [{ from: '2025-05', monthlyCents: 12300 }])],
    costItems: [heizung('Messdienst', '2025-05', 150000, { taxYear: 2026 }), { ...heizung('Grundsteuer', '2026-01', 50000), category: 'Grundsteuer', heatingPlantId: undefined }],
  })
  const h = heizkosten(src, '2025-05')
  assert.deepEqual([h.period.label, h.deadline, h.scope], ['2025/2026', '2027-04-30', { kind: 'heating', plantId: 'hp1', plantName: '' }])
  const a = st(h, 'A')
  assert.deepEqual(
    [a.scope, a.rows.map((r) => [r.costItemId, r.shareCents]), a.prepaymentCents, a.heatingPrepaymentCents, a.balanceCents, a.suggestedMonthlyCents],
    ['heating', [['Messdienst', 150000]], 147600, 147600, -2400, 12500],
  )
  assert.equal(a.prepaymentNote, undefined)
  const p = computeSettlement(snapshotFor(src, 'objekt-1', of(CALENDAR_RULES, '2026-01')))
  assert.deepEqual(st(p, 'A').rows.map((r) => r.costItemId), ['Grundsteuer'], 'die Gesamtabrechnung 2026 enthält die Heizkosten nicht')
  assert.deepEqual(p.separateHeating?.map((x) => [x.period.key, x.deadline]), [['2025-05', '2027-04-30']])
})

// Sichtprüfung E42: In der Betriebskostenabrechnung 2025 stand „davon Heizvorauszahlung 0,00 €“ ohne
// Erklärung. Die Heizvorauszahlung ab Mai 2025 gehört der Heizkostenabrechnung 2025/2026; das sagt die
// Abrechnung jetzt in einem Satz. Vor der getrennten Heizvorauszahlung (2024) gibt es nichts zu sagen.
test('E42: die Betriebskostenabrechnung nennt, wo die Heizvorauszahlungen ihrer Monate abgerechnet werden', () => {
  const src = haus({ tenancies: [mieter('A', 'u1', [{ from: '2025-05', monthlyCents: 12300 }])] })
  const p25 = st(computeSettlement(snapshotFor(src, 'objekt-1', of(CALENDAR_RULES, '2025-01'))), 'A')
  assert.equal(p25.heatingPrepaymentCents, 0)
  assert.equal(p25.prepaymentNote, 'Ihre Heizkostenvorauszahlungen Mai bis Dezember 2025 sind hier nicht angerechnet; sie werden in der Heizkostenabrechnung 2025/2026 abgerechnet.')
  const p24 = st(computeSettlement(snapshotFor(src, 'objekt-1', of(CALENDAR_RULES, '2024-01'))), 'A')
  assert.equal(p24.prepaymentNote, undefined)
})

// Durchsicht N1: Der Satz nennt die Monate, die die Heizkostenabrechnung anrechnet, aus derselben
// Quelle wie die Anrechnung: auch Monate mit Staffel 0, die eine Heizkorrektur abdeckt.
test('N1: der Satz zur Heizvorauszahlung folgt der Anrechnung, auch bei einer Korrektur ohne Staffel', () => {
  const src = haus({ tenancies: [mieter('A', 'u1', [{ from: '2025-05', monthlyCents: 0 }], [korrektur('2025-05', 50000)])] })
  const p25 = st(computeSettlement(snapshotFor(src, 'objekt-1', of(CALENDAR_RULES, '2025-01'))), 'A')
  assert.equal(p25.prepaymentNote, 'Ihre Heizkostenvorauszahlungen Mai bis Dezember 2025 sind hier nicht angerechnet; sie werden in der Heizkostenabrechnung 2025/2026 abgerechnet.')
  assert.equal(st(heizkosten(src, '2025-05'), 'A').prepaymentCents, 50000)
  // Ohne Staffel und ohne Korrektur gibt es nichts zu sagen.
  const leer = haus({ tenancies: [mieter('A', 'u1', [{ from: '2025-05', monthlyCents: 0 }])] })
  assert.equal(st(computeSettlement(snapshotFor(leer, 'objekt-1', of(CALENDAR_RULES, '2025-01'))), 'A').prepaymentNote, undefined)
})

test('C2/D2: vorläufige Heizkorrektur 876 € für Mai–Dezember 2026, Staffel Januar–April 2027: 1.368 € angerechnet', () => {
  const src = haus({
    heatingPlants: [anlage(ab2026)],
    tenancies: [mieter('A', 'u1', [{ from: '2026-01', monthlyCents: 12300 }], [korrektur('2025-05', 30000), korrektur('2026-05', 87600, ['2026-05', '2026-12'])])],
    costItems: [heizung('H25', '2025-05', 150000, { taxYear: 2026 }), heizung('H26', '2026-05', 150000, { taxYear: 2027 })],
  })
  const h26 = st(heizkosten(src, '2026-05'), 'A')
  assert.equal(h26.prepaymentCents, 87600 + 4 * 12300)
  assert.notEqual(h26.prepaymentCents, 8 * 12300 + 4 * 12300, 'Fehlbild: Restbetrag nicht gespeichert, die Staffel für Mai–Dezember')
  const pending = heizkosten(src, '2026-05').notices?.find((n) => n.code === 'prepayment.heating-override-pending') ?? assert.fail('keine Warnung')
  assert.equal(pending.level, 'warning')
  assert.match(pending.text, /Für Mai bis Dezember 2026 gilt vorläufig 876,00 €, der Rest der Korrektur der Abrechnung 2026\./)
  const h25 = st(heizkosten(src, '2025-05'), 'A')
  assert.deepEqual([h25.prepaymentCents, h25.prepaymentOverridden], [30000, true])
  assert.equal(h25.prepaymentNote, 'Die Vorauszahlungen Mai bis Dezember 2025 sind in der Abrechnung 2025 angerechnet.')
  assert.equal(heizkosten(src, '2025-05').notices?.some((n) => n.code === 'prepayment.heating-override-pending'), false)
})

test('C3: Weg d nach dem Abschluss von 2025 eingerichtet, X = 01/2026: 2025/2026 rechnet vier Monate an und nennt die übrigen', () => {
  const src = haus({
    heatingPlants: [anlage(ab2026)],
    tenancies: [mieter('A', 'u1', [{ from: '2026-01', monthlyCents: 12300 }])],
    costItems: [heizung('H25', '2025-05', 150000, { taxYear: 2026 })],
  })
  const a = st(heizkosten(src, '2025-05'), 'A')
  assert.equal(a.prepaymentCents, 4 * 12300)
  assert.equal(a.prepaymentNote, 'Die Vorauszahlungen Mai bis Dezember 2025 sind in der Abrechnung 2025 angerechnet.')
})

test('D1 Fall 1: Die Heizperiode vor W rechnet alle zwölf Monate an (1.476 €), keine geht verloren', () => {
  const src = haus({
    heatingPlants: [anlage([{ from: '2025-05', until: periodKey('2026-05') }])],
    tenancies: [mieter('A', 'u1', [{ from: '2025-05', monthlyCents: 12300 }])],
    costItems: [heizung('H25', '2025-05', 150000, { taxYear: 2026 })],
  })
  assert.equal(st(heizkosten(src, '2025-05'), 'A').prepaymentCents, 12 * 12300)
  const p2026 = computeSettlement(snapshotFor(src, 'objekt-1', of(CALENDAR_RULES, '2026-01')))
  assert.equal(st(p2026, 'A').heatingPrepaymentCents, 8 * 12300, 'P 2026 rechnet die Heizstaffel ab 05/2026 an')
})

test('Heizvorauszahlung einer Heizperiode: endgültig, vorläufig, Monate, die P anrechnet', () => {
  const t = mieter('A', 'u1', [{ from: '2026-01', monthlyCents: 12300 }], [korrektur('2026-05', 87600, ['2026-05', '2026-12'])])
  assert.deepEqual(heatingPrepaymentCents(t, 'hp1', of(MAI, '2026-05')), {
    cents: 87600 + 4 * 12300, overridden: true, provisional: korrektur('2026-05', 87600, ['2026-05', '2026-12']), elsewhere: [],
  })
  const abX = (m: string) => m >= '2026-01'
  assert.deepEqual(heatingPrepaymentCents(t, 'hp1', of(MAI, '2025-05'), abX), {
    cents: 4 * 12300, overridden: false, provisional: null,
    elsewhere: ['2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12'],
  })
})

test('Wohnungen ohne Heizposition fehlen in der Heizkostenabrechnung', () => {
  const src = haus({
    heatingPlants: [anlage(offen, [{ unitId: 'u1', heatedAreaM2: null }])],
    units: [
      { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true },
      { id: 'g1', propertyId: 'objekt-1', name: 'Garage', areaM2: 0, participates: true, noConnection: ['waerme'] },
    ],
    tenancies: [mieter('A', 'u1', [{ from: '2025-05', monthlyCents: 12300 }]), { ...mieter('B', 'g1', []), heatingPrepayments: [] }],
    costItems: [heizung('H25', '2025-05', 150000, { taxYear: 2026, participantUnitIds: ['u1'] })],
  })
  assert.deepEqual(heizkosten(src, '2025-05').statements.map((s) => s.tenancyId), ['A'])
})

test('Eine Wohnung, die die Anlage nicht versorgt, rechnet ihre Heizstaffel nur in P an (Durchsicht von #231, Critical 1)', () => {
  // Weg d ab 01/2026; die Anlage versorgt nur u1. B wohnt in u2 und hat trotzdem eine Heizstaffel.
  const eg = { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }
  const og = { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 40, participates: true }
  for (const plantUnits of [[{ unitId: 'u1', heatedAreaM2: null }], null]) {
    const src = haus({
      heatingPlants: [anlage(ab2026, plantUnits)],
      units: plantUnits === null ? [eg, { ...og, noConnection: ['waerme'] }] : [eg, og],
      tenancies: [mieter('A', 'u1', [{ from: '2026-01', monthlyCents: 10000 }]), mieter('B', 'u2', [{ from: '2026-01', monthlyCents: 10000 }])],
      costItems: [heizung('H25', '2025-05', 150000, { taxYear: 2026, participantUnitIds: ['u1'] }), heizung('H26', '2026-05', 150000, { taxYear: 2027, participantUnitIds: ['u1'] })],
    } as Partial<Source>)
    const h25 = heizkosten(src, '2025-05').statements.find((s) => s.tenancyId === 'B')
    const h26 = heizkosten(src, '2026-05').statements.find((s) => s.tenancyId === 'B')
    assert.equal((h25?.prepaymentCents ?? 0) + (h26?.prepaymentCents ?? 0), 0, `B ist nicht an der Anlage (${plantUnits === null ? 'kein Anschluss' : 'Liste'})`)
    const p = computeSettlement(snapshotFor(src, 'objekt-1', of(CALENDAR_RULES, '2026-01')))
    assert.equal(st(p, 'B').heatingPrepaymentCents, 12 * 10000, 'P rechnet die ganze Heizstaffel von B an')
  }
})

// Durchsicht von PR #426, K-2: Ein Mietverhältnis ganz in einer Zeit, in der die Einheit nicht vermietet ist (#259),
// steht auch in der Heizkostenabrechnung nach Weg d unter „Ohne Abrechnung“, mit den Heizvorauszahlungen, die sie nicht
// anrechnet.
test('K-2: ein Mietverhältnis ganz in einer Zeit ohne Vermietung steht auch bei Weg d ohne Abrechnung', () => {
  const src = haus({
    units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true, usageChanges: [{ from: '2025-06-01', usage: 'eigen' }] }],
    tenancies: [{ ...mieter('A', 'u1', [{ from: '2025-05', monthlyCents: 12300 }]), start: '2025-06-01', personHistory: [{ from: '2025-06-01', persons: 1 }] }],
    costItems: [heizung('Messdienst', '2025-05', 150000, { taxYear: 2026 })],
  })
  const h = heizkosten(src, '2025-05')
  assert.equal(h.statements.some((x) => x.tenancyId === 'A'), false)
  const ns = h.notSettled.find((n) => n.tenancyId === 'A') ?? assert.fail('A fehlt unter „Ohne Abrechnung“')
  // Juni 2025 bis April 2026: 11 × 123,00 €.
  assert.deepEqual(ns.usageConflict, { prepaymentCents: 11 * 12300 })
  assert.match(h.notices.find((n) => n.code === 'usage.tenancy-conflict')?.text ?? '', /1\.353,00 €/)
})

test('#1287: Weg d meldet ein Mietverhältnis in einer selbstgenutzten Wohnung nur, wenn dort Heizkosten abgerechnet würden', () => {
  const codesOf = (over: Partial<SnapshotTenancy>): string[] => heizkosten(haus({
    units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: false, selfUsed: true }],
    tenancies: [{ ...mieter('A', 'u1', []), ...over }],
    costItems: [heizung('Messdienst', '2025-05', 150000, { taxYear: 2026 })],
  }), '2025-05').notices.map((n) => n.code).filter((c) => c.startsWith('usage.'))
  assert.deepEqual(codesOf({}), ['usage.tenancy-self-use'])
  assert.deepEqual(codesOf({ heatingPrepayments: [{ from: '2025-05', monthlyCents: 5000 }] }), ['usage.tenancy-conflict'])
  assert.deepEqual(codesOf({ heatingModel: 'flatRate' }), [])
})

// Prüfstein ist dieselbe Wohnung vermietet: Bekäme das Mietverhältnis dort eine Heizkostenabrechnung, wird es gemeldet.
test('#1287: Weg d meldet auch eine Wohnung, die die Anlage nicht versorgt, wenn eine Heizposition sie trifft', () => {
  const run = (rented: boolean, noConnection: boolean, item: Record<string, unknown>, over: Partial<SnapshotTenancy>): ComputedSettlement => heizkosten(haus({
    heatingPlants: [anlage(offen, noConnection ? null : [{ unitId: 'u1', heatedAreaM2: null }])],
    units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true },
      { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 40, participates: rented, selfUsed: !rented, ...(noConnection ? { noConnection: ['waerme'] } : {}) }],
    tenancies: [mieter('A', 'u1', []), { ...mieter('B', 'u2', []), ...over }],
    costItems: [heizung('Messdienst', '2025-05', 150000, { taxYear: 2026, ...item })],
  }), '2025-05')
  const seen = new Set<boolean>()
  for (const noConnection of [false, true]) {
    for (const item of [{}, { key: 'units' }, { participantUnitIds: ['u1'] }, { key: 'direct', directUnitId: 'u2' }, { key: 'direct', directUnitId: 'u1' }]) {
      for (const heatingModel of ['settlement', 'selfSupply', 'flatRate'] as const) {
        const billed = run(true, noConnection, item, { heatingModel }).statements.some((x) => x.tenancyId === 'B')
        const told = run(false, noConnection, item, { heatingModel }).notices.some((n) => n.code === 'usage.tenancy-self-use' && n.text.startsWith('B '))
        assert.equal(told, billed, JSON.stringify({ noConnection, item, heatingModel, billed }))
        seen.add(billed)
      }
    }
  }
  assert.equal(seen.size, 2)
})

test('#1287: Weg d, eine auf 0 € berichtigte Heizvorauszahlung bleibt ein Fehler', () => {
  const s = heizkosten(haus({
    units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: false, selfUsed: true }],
    tenancies: [mieter('A', 'u1', [{ from: '2025-05', monthlyCents: 5000 }], [korrektur('2025-05', 0)])],
  }), '2025-05')
  assert.deepEqual(s.notices.map((n) => n.code).filter((c) => c.startsWith('usage.')), ['usage.tenancy-conflict'])
})

test('Nach Anzahl der Geräte: getrennt abgerechnet dieselben Anteile wie in der Abrechnung des Hauses, auch mit Ausbau und Umbau (#1607)', () => {
  const device = (id: string, unitId: string, over: Record<string, unknown> = {}) => ({ id, propertyId: 'objekt-1', unitId, kind: 'gasBoiler', label: 'Therme', quantity: 1, installedOn: null, removedOn: null, ...over })
  // 1.200 € für Mai 2025 bis April 2026, EG und OG mit je einer Therme. `eg`, `og`: was sich an Gerät oder Wohnung ändert.
  const shares = (way: 'getrennt' | 'im Haus ab Januar' | 'Haus ab Mai', devices: ReturnType<typeof device>[], og: Record<string, unknown> = {}): [number, number] => {
    const src = haus({
      properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: way === 'Haus ab Mai' ? MAI : CALENDAR_RULES }],
      units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 90, participates: true, ...og }],
      tenancies: [mieter('A', 'u1', []), mieter('B', 'u2', [])], costItems: [heizung('gas', '2025-05', 120000, { key: 'devices', deviceKind: 'gasBoiler', taxYear: 2026 })], equipment: devices,
      heatingPlants: [{ ...anlage(way === 'getrennt' ? offen : []), method: 'manual', separateSettlement: way === 'getrennt' }],
    } as unknown as Partial<Source>)
    const s = way === 'getrennt' ? heizkosten(src, '2025-05') : computeSettlement(snapshotFor(src, 'objekt-1', way === 'Haus ab Mai' ? of(MAI, '2025-05') : of(CALENDAR_RULES, '2026-01')))
    const share = (id: string): number => s.statements.find((x) => x.tenancyId === id)?.rows.find((r) => r.costItemId === 'gas')?.shareCents ?? 0
    return [share('A'), share('B')]
  }
  const both = [device('d1', 'u1'), device('d2', 'u2')]
  for (const way of ['getrennt', 'im Haus ab Januar', 'Haus ab Mai'] as const) {
    assert.deepEqual(shares(way, both), [60000, 60000], way)
    assert.deepEqual(shares(way, [device('d1', 'u1', { quantity: 2 }), device('d2', 'u2')]), [80000, 40000], `${way}, zwei Geräte`)
  }
  // Ein Gerät, das im Zeitraum aus- oder eingebaut wird, und eine Wohnung, die ab November selbst genutzt ist: auf allen Wegen gleich.
  for (const [what, devices, og] of [
    ['Ausbau', [device('d1', 'u1'), device('d2', 'u2', { removedOn: '2025-10-31' })], {}],
    ['Einbau', [device('d1', 'u1'), device('d2', 'u2', { installedOn: '2025-11-01' })], {}],
    ['Eigennutzung', both, { selfPersons: 1, usageChanges: [{ from: '2000-01-01', usage: 'vermietet' }, { from: '2025-11-01', usage: 'eigen' }] }],
  ] as const) {
    const house = shares('Haus ab Mai', [...devices], og)
    assert.ok(house[0] > 0 && house[1] > 0 && house[0] !== house[1], `${what}: ${house}`)
    for (const way of ['getrennt', 'im Haus ab Januar'] as const) assert.deepEqual(shares(way, [...devices], og), house, `${what}, ${way}`)
  }
})
