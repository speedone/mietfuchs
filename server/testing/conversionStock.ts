// Zufallsbestände mit Vorwegabzug für Gewerbe, Umbau und Nutzungswechsel (#1422), für vorwegabzug-umbau-tage.test.ts. Zwei bis vier
// Einheiten, je eine Position nach Fläche, Einheiten, Personen und Geräten; was vorkommt, steht im Kopf des Tests.
import assert from 'node:assert/strict'
import type { snapshotFor } from '../src/snapshot.ts'
import { periodsBetween } from '../../shared/period.ts'
import { usageSpans } from '../../shared/unitUsage.ts'
import { addDays } from '../../shared/time/day.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { eachDay } from './dayByDay.ts'

type Source = Parameters<typeof snapshotFor>[0]
export const CONVERSION_PROPERTY = 'h'
const P = CONVERSION_PROPERTY

// Dazu eine Wohnung mit zwei oder drei Zimmern, nach Fläche und nach Einheiten: Zimmer, die nie zur Abrechnung gehören, neben solchen,
// die später kommen, gehen oder immer dabei sind (#1468).
export function roomConversionStock(seed: number): ReturnType<typeof conversionStock> {
  const { source, period } = conversionStock(seed)
  const rnd = makeRng(seed * 7919 + 1468)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const length = eachDay(period.from, period.to).length
  const flat = { id: 'f', propertyId: P, name: 'f', areaM2: int(0, 1) * 60, participates: false }
  const rooms = Array.from({ length: int(2, 3) }, (_, i) => {
    const lot = i === 0 ? 0.5 : rnd()
    const day = addDays(period.from, int(1, length - 1))
    return { id: `z${i}`, propertyId: P, parentUnitId: 'f', name: `z${i}`, areaM2: int(5, 30), participates: lot >= 0.75, usageChanges: lot < 0.4 ? [] : [{ from: day, usage: lot < 0.75 ? 'vermietet' as const : 'ausgenommen' as const }] }
  })
  const tenancies = rooms.map((r) => ({ id: `t-${r.id}`, unitId: r.id, tenantName: r.id, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }))
  return { period, source: { ...source, units: [...source.units, flat, ...rooms], tenancies: [...source.tenancies, ...tenancies], costItems: source.costItems.filter((c) => c.key === 'area' || c.key === 'units') } as Source }
}

export function conversionStock(seed: number): { source: Source, period: ReturnType<typeof periodsBetween>[number] } {
  const rnd = makeRng(seed * 7919 + 1422)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const some = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] as T
  const rules = { startMonth: some([1, 1, 5, 10]), changes: [] }
  const from = `${int(2023, 2028)}-${String(rules.startMonth).padStart(2, '0')}-01`
  const period = periodsBetween(rules, from, from)[0] ?? assert.fail('kein Zeitraum')
  const length = eachDay(period.from, period.to).length
  const day = (): string => addDays(period.from, int(1, length - 1))
  const units: Source['units'] = []
  const tenancies: Source['tenancies'] = []
  for (let i = 0; i < int(2, 4); i++) {
    const usage = some(['vermietet', 'vermietet', 'vermietet', 'eigen', 'ausgenommen'] as const)
    const days = [...new Set([day(), day()])].sort().slice(0, int(0, 2))
    const kind = some(['wohnung', 'gewerbe'] as const)
    const unit = {
      id: `u${i}`, propertyId: P, name: `u${i}`, areaM2: some([0, 30, 50, 80]), participates: usage === 'vermietet', selfUsed: usage === 'eigen',
      ...(rnd() < 0.5 ? { selfPersons: int(0, 2) } : {}), kind,
      ...(rnd() < 0.5 ? { kindChanges: [{ from: some([day(), period.to, addDays(period.from, 1)]), kind: kind === 'wohnung' ? 'gewerbe' as const : 'wohnung' as const }] } : {}),
      usageChanges: days.map((d) => ({ from: d, usage: some(['vermietet', 'eigen', 'ausgenommen', 'ausgenommen'] as const) })),
    } as Source['units'][number]
    units.push(unit)
    const rented = usageSpans(unit, period.from, period.to).filter((s) => s.usage === 'vermietet')
    for (let k = 0; k < int(0, 2); k++) {
      const start = rnd() < 0.5 ? '2020-01-01' : day()
      const end = rnd() < 0.5 ? null : day()
      if (end !== null && end < start) continue
      // Ein Mietverhältnis über zwei vermietete Abschnitte trägt nur den ersten (`usage.tenancy-conflict`); das rechnet der
      // unabhängige Rechner nicht.
      if (rented.filter((s) => s.from <= (end ?? '9999-12-31') && start <= s.to).length > 1) continue
      const persons = int(0, 3)
      tenancies.push({ id: `t${i}-${k}`, unitId: unit.id, tenantName: `t${i}-${k}`, persons, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
    }
  }
  // Geräte mit eigenen Würfeln, damit alles davor bleibt, wie es ist: je Einheit keins oder eins bis drei, zum Teil im Zeitraum ein- oder ausgebaut.
  const own = makeRng(seed * 104729 + 1422)
  const pick = (lo: number, hi: number): number => lo + Math.floor(own() * (hi - lo + 1))
  const equipment = units.flatMap((u) => (own() < 0.35 ? [] : [{
    id: `g-${u.id}`, propertyId: P, unitId: u.id, kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: pick(1, 3), ownership: 'owned', responsible: 'landlord', tenantReimbursed: false,
    installedOn: own() < 0.7 ? '2015-01-01' : addDays(period.from, pick(1, length - 1)), removedOn: own() < 0.7 ? null : addDays(period.from, pick(1, length - 1)),
  }].filter((e) => e.removedOn === null || e.removedOn >= e.installedOn)))
  const costItems = (['area', 'units', 'persons', 'devices'] as const).map((key) => ({
    id: key, propertyId: P, period: period.key, category: 'Müllbeseitigung', description: key, amountCents: some([36500, 120000, -20000]), key, ...(key === 'devices' ? { deviceKind: 'smokeAlarm' as const } : {}),
    commercialShare: { mode: 'percent' as const, basisPoints: some([2500, 4000, 5000]) },
  })) as Source['costItems']
  return { period, source: { properties: [{ id: P, kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }], units, tenancies, costItems, equipment, meters: [], readings: [], payments: [], closedSettlements: [] } as Source }
}
