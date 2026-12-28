// Zufallsbestände für die Rückfrage zu einer Ablesung weit neben dem Mieterwechsel („Ablesung verwenden“ oder „Nach § 9b
// Abs. 3“, #1444): drei Wohnungen, in A wechselt alles. Genutzt vom Server (invariant-ablesungsfrage.test.ts) und vom Client
// (readingChoice.server.test.ts), damit Sperre und Knopf an denselben Beständen geprüft werden.
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { periodKey } from '../../shared/period.ts'
import { dayNumber, dayOf } from '../../shared/time/day.ts'
import type { HeatingEstimate, InterimGap, Meter, Reading, Tenancy } from '../../shared/types.ts'
import type { Snapshot } from '../src/snapshot.ts'
import { selfMeter, selfReading, selfSnapshot, selfTenancy, selfUnit } from './selfHeating.ts'

const FROM = dayNumber('2025-01-01')
const TO = dayNumber('2025-12-31')
// Eigene Kopie: revertFlows.ts zöge über die Testhelfer der API Node-Typen in die Prüfung des Clients.
function rngOf(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export type ReadingChoiceStock = { snapshot: Snapshot; label: string }

export function readingChoiceStock(seed: number): ReadingChoiceStock {
  const rnd = rngOf(seed)
  const pick = <T,>(list: readonly T[]): T => {
    const x = list[Math.floor(rnd() * list.length)]
    if (x === undefined) throw new Error('leere Liste')
    return x
  }
  const chance = (p: number): boolean => rnd() < p
  const withWater = chance(0.4)
  // Mieter nacheinander, mit Lücke, sauber oder überschneidend; manchmal ein kurzes Mietverhältnis daneben.
  const tenancies: Tenancy[] = []
  const count = pick([1, 2, 2, 3, 3])
  let start = chance(0.8) ? FROM - 400 : FROM + 30
  for (let i = 0; i < count; i++) {
    const end = i === count - 1 && chance(0.8) ? null : Math.min(TO - 1, Math.max(start, FROM) + 40 + Math.floor(rnd() * 150))
    tenancies.push(selfTenancy(`A${i}`, 'a', dayOf(start), end === null ? null : dayOf(end)))
    if (end === null) break
    start = end + pick([1, 1, 1, 20, -15])
  }
  if (chance(0.2)) tenancies.push(selfTenancy('X', 'a', '2025-06-10', '2025-06-20'))
  const inside = [...new Set(tenancies.flatMap((t) => [dayNumber(t.start) - 1, ...(t.end === null ? [] : [dayNumber(t.end)])]))].filter((n) => n >= FROM && n < TO).sort((a, b) => a - b)
  const meters: Meter[] = [selfMeter('wz-a', 'a', 'Wärme A', 'waerme'), selfMeter('wz-b', 'b', 'Wärme B', 'waerme'), selfMeter('wz-d', 'd', 'Wärme D', 'waerme')]
  if (withWater) meters.push(selfMeter('xw-a', 'a', 'Wasser A', 'warmwasser'), selfMeter('xw-b', 'b', 'Wasser B', 'warmwasser'), selfMeter('xw-d', 'd', 'Wasser D', 'warmwasser'))
  if (chance(0.2)) meters.push(selfMeter('wz-a2', 'a', 'Wärme A 2', 'waerme'))
  const estimates: HeatingEstimate[] = []
  const estimate = (part: 'heat' | 'water', value: number): void => {
    estimates.push({ id: part, plantId: 'hp', period: periodKey('2025-01'), unitId: 'a', part, value, method: 'buildingAverage', reason: 'defekt', confirmed: true, cause: 'deviceFailure', capture: 'heatMeter', valueUnit: part === 'heat' ? 'kWh' : 'm³' } as HeatingEstimate)
  }
  const heatEstimated = chance(0.65)
  const waterEstimated = withWater && chance(0.4)
  if (heatEstimated) estimate('heat', 9000)
  if (waterEstimated) estimate('water', 30)
  const offsets = inside.map(() => pick([0, 5, 35, 45, 60, -40, null]))
  // An einem Teil der Wechsel fehlt nur der Stand des Warmwassers oder nur der der Heizung (#1479); eigener Zufall.
  const second = rngOf(seed + 1_000_003)
  const lost = second() < 0.7 ? 'warmwasser' : 'waerme'
  const lostAt = new Set(withWater ? inside.filter(() => second() < 0.8) : [])
  const readings: Reading[] = []
  for (const m of meters) {
    const inA = m.unitId === 'a'
    const rate = m.type === 'warmwasser' ? 0.1 : m.unitId === 'd' ? 55 : 25
    const estimated = inA && (m.type === 'warmwasser' ? waterEstimated : heatEstimated)
    const at = (n: number): void => {
      if (n >= FROM - 1 && n <= TO && !readings.some((r) => r.meterId === m.id && r.date === dayOf(n))) readings.push(selfReading(m.id, dayOf(n), Math.round(rate * (n - FROM + 1) * 10) / 10))
    }
    if (!estimated || chance(0.7)) at(FROM - 1)
    if (inA) inside.forEach((n, i) => { const o = offsets[i]; if (o !== null && o !== undefined && !(lostAt.has(n) && m.type === lost)) at(n + o) })
    if (!estimated || chance(0.5)) at(TO)
  }
  const snapshot = selfSnapshot({
    plant: { hotWater: withWater ? 'separate' : 'none' }, row: { dhwMethod: null, ...(withWater ? {} : { waterConsumptionPct: null }) }, deliveries: [],
    units: [selfUnit('a', 70), selfUnit('b', 70), selfUnit('d', 200)],
    tenancies: [selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('D', 'd', '2020-01-01', null), ...tenancies], meters, readings, estimates,
    costItems: (withWater ? ['heating', 'water'] as const : ['heating'] as const).map((target) => ({
      id: `k-${target}`, propertyId: 'objekt-1', period: periodKey('2025-01'), category: HEATING_CATEGORY, description: 'Heizkosten', amountCents: target === 'heating' ? 400000 : 100000,
      key: 'heatingSystem' as const, heatingPlantId: 'hp', heatingPart: 'metering' as const, heatingTarget: target,
    })),
  })
  return { snapshot, label: `Bestand ${seed}: ${tenancies.map((t) => `${t.id} ${t.start} bis ${t.end ?? 'offen'}`).join(', ')}` }
}

// Derselbe Bestand mit den Antworten zu den Grenzen der Wohnung A.
export const answered = (snapshot: Snapshot, answers: ReadonlyMap<string, InterimGap['status']>): Snapshot =>
  ({ ...snapshot, interimGaps: [...answers].map(([date, status]) => ({ unitId: 'a', date, status, reason: '' })) })
