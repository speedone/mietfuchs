// Was sich über einen Zähler aus Ablesungen und Kostenpositionen sagen lässt: letzter Stand, ausgebaut, wird nach ihm umgelegt.
// In shared/, weil Oberfläche (Bericht „Zähler“, Ableseblatt, Cockpit) und Schnittstelle (server/src/api/meters.ts, #1244)
// dieselbe Antwort geben müssen.
import { isNotAllocable } from './categories.ts'
import type { CostItem, HeatingPlant, Meter, MeterType, Reading } from './types.ts'

/** Der jüngste Stand; bei gleichem Datum gilt der spätere in der Liste, wie die Berechnung ihn liest. */
export function lastReadingOf(meterId: string, readings: readonly Reading[]): Reading | null {
  let last: Reading | null = null
  for (const r of readings) if (r.meterId === meterId && (last === null || r.date >= last.date)) last = r
  return last
}

/**
 * Ein Heizkostenverteiler gilt als ausgebaut, wenn in derselben Wohnung ein Nachfolger abgelesen wird: ein Gerät,
 * dessen Ablesungen alle nicht vor der letzten dieses Geräts liegen und von denen eine danach liegt. Sonst fehlt nur
 * eine Ablesung, das ist eine Lücke und kein Ausbau. Dieselbe Regel wie `inUseAt` in server/src/monthlyInfo.ts; ein
 * sicheres Merkmal „ausgebaut“ gibt es am Zähler nicht, bei anderen Zählern bleibt es deshalb bei der Liste.
 */
function isRemoved(m: Meter, all: readonly Meter[], readings: readonly Reading[]): boolean {
  if (m.type !== 'hkv' || m.unitId === null) return false
  const datesOf = (id: string) => readings.filter((r) => r.meterId === id).map((r) => r.date)
  const own = datesOf(m.id)
  if (own.length === 0) return false
  const last = own.reduce((a, d) => (d > a ? d : a))
  return all.some((x) => {
    if (x.id === m.id || x.unitId !== m.unitId || x.type !== 'hkv') return false
    const dates = datesOf(x.id)
    return dates.length > 0 && dates.every((d) => d >= last) && dates.some((d) => d > last)
  })
}

/** Nicht mehr in Betrieb: das Gerät ausgebaut oder seine Heizanlage stillgelegt (`endsOn` ist ihr letzter Betriebstag). */
export function isRetired(m: Meter, all: readonly Meter[], readings: readonly Reading[], plants: readonly HeatingPlant[], today: string): boolean {
  return plants.some((p) => p.id === m.heatingPlantId && !!p.endsOn && p.endsOn < today) || isRemoved(m, all, readings)
}

// Die Zählertypen, nach denen im Jahr verbrauchsabhängig umgelegt wird.
export function meterTypesInUse(items: readonly Pick<CostItem, 'category' | 'key' | 'meterType'>[]): Set<MeterType | null | undefined> {
  return new Set(items.filter((c) => !isNotAllocable(c.category) && c.key === 'meter').map((c) => c.meterType))
}
