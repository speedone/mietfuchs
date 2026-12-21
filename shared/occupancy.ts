// Belegung einer Einheit an einem Tag (#886, #1108): **die eine Regel** für die Ansicht „Belegung“ (client/src/occupancy.ts,
// Stand heute) und die Auswertung „Leerstand und Mietausfall“ (server/src/vacancy.ts, je Tag eines Jahres). Beide Seiten
// brauchen sie, deshalb hier. Rein, Tage als JJJJ-MM-TT, verglichen als Text (UTC, inklusive Grenzen).
//
// - Ein Mietverhältnis geht vor der Nutzung: Läuft eines am Tag, ist die Einheit vermietet, auch eine Garage, die nicht an
//   der Verteilung teilnimmt.
// - Ohne Mietverhältnis sagt die Nutzung (`usageAt`), ob die Einheit selbst genutzt ist; „ausgenommen“ sagt nichts über die
//   Belegung, die Einheit ist dann frei wie jede andere. Selbst genutzt ist kein Leerstand.
// - Zimmer (#573) stehen unter ihrer Wohnung. Eine Wohnung mit Zimmern ohne eigenes Mietverhältnis ist über die Zimmer
//   belegt, sobald eines vermietet oder selbst genutzt ist; sonst gilt ihr eigener Stand.
// - Umgekehrt (Durchsicht #1108, M1/S1): Ein Zimmer ohne eigenes Mietverhältnis und ohne eigene Selbstnutzung ist mit der
//   Wohnung belegt, solange die Wohnung als Ganze vermietet (`withFlat`) oder selbst genutzt (`self`) ist; frei ist es nur,
//   wenn auch die Wohnung frei ist. Die Wohnung zählt dafür nur ihren eigenen Stand, die Zimmer für sie nur ihren.
// - Ein künftiges Mietverhältnis ändert nichts daran, dass die Einheit bis zu seinem Beginn frei ist.
import { rateAtMonth, type MonthlySchedule } from './monthRate.ts'
import { usageAt, type UsageUnit } from './unitUsage.ts'
import type { Tenancy, Unit } from './types.ts'

export type DayUse = 'rented' | 'self' | 'free'
export type DayState = DayUse | 'rooms' | 'withFlat'

type Span = Pick<Tenancy, 'start' | 'end'>

// Die Mietverhältnisse, die am Tag laufen
export const runningOn = <T extends Span>(own: readonly T[], day: string): T[] =>
  own.filter((t) => t.start <= day && (t.end === null || t.end >= day))

// Der eigene Stand einer Einheit am Tag, ohne ihre Zimmer
export function ownUseOn(u: UsageUnit, own: readonly Span[], day: string): DayUse {
  if (runningOn(own, day).length > 0) return 'rented'
  return usageAt(u, day) === 'eigen' ? 'self' : 'free'
}

// Eine Wohnung mit Zimmern: ihr eigener Stand, belegt über die Zimmer, sobald eines nicht frei ist.
export function flatStateOn(own: DayUse, rooms: readonly DayUse[]): DayState {
  if (own === 'rented') return own
  return rooms.some((r) => r !== 'free') ? 'rooms' : own
}

// Ein Zimmer: sein eigener Stand, sonst der seiner Wohnung als Ganze (vermietet bzw. selbst genutzt)
export function roomStateOn(own: DayUse, flat: DayUse): DayState {
  if (own !== 'free') return own
  return flat === 'rented' ? 'withFlat' : flat
}

// Die Einheiten in der Reihenfolge der Ansicht: jede Wohnung, darunter ihre Zimmer. Ein Zimmer ist eine Einheit, deren
// Wohnung im selben Bestand steht.
export type UnitTree<U> = { ordered: U[]; parentOf: (u: U) => string | null; hasRooms: (id: string) => boolean }
export function unitTree<U extends Pick<Unit, 'id' | 'parentUnitId'>>(units: readonly U[]): UnitTree<U> {
  const ids = new Set(units.map((u) => u.id))
  const parentOf = (u: U): string | null => (typeof u.parentUnitId === 'string' && ids.has(u.parentUnitId) ? u.parentUnitId : null)
  const flats = new Set(units.flatMap((u) => { const p = parentOf(u); return p === null ? [] : [p] }))
  const ordered = units.flatMap((u) => (parentOf(u) !== null ? [] : [u, ...units.filter((r) => parentOf(r) === u.id)]))
  return { ordered, parentOf, hasRooms: (id) => flats.has(id) }
}

// Die Mietverhältnisse je Einheit, einmal gruppiert (Durchsicht C2: wer je Tag fragt, gruppiert nicht je Tag neu)
export function tenanciesByUnit<T extends Pick<Tenancy, 'unitId'>>(tenancies: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const t of tenancies) {
    const list = out.get(t.unitId)
    if (list) list.push(t)
    else out.set(t.unitId, [t])
  }
  return out
}

type TreeUnit = UsageUnit & Pick<Unit, 'id' | 'parentUnitId'>

// Der Stand jeder Einheit am Tag, Zimmer und Wohnung gegenseitig verrechnet. `tree` und `byUnit` einmal gebildet.
export function statesOnGrouped<U extends TreeUnit>(tree: UnitTree<U>, byUnit: ReadonlyMap<string, readonly Span[]>, day: string): Map<string, DayState> {
  const { ordered, parentOf, hasRooms } = tree
  const own = new Map(ordered.map((u) => [u.id, ownUseOn(u, byUnit.get(u.id) ?? [], day)]))
  const out = new Map<string, DayState>()
  for (const u of ordered) {
    const mine = own.get(u.id) ?? 'free'
    const parent = parentOf(u)
    if (parent !== null) out.set(u.id, roomStateOn(mine, own.get(parent) ?? 'free'))
    else if (!hasRooms(u.id)) out.set(u.id, mine)
    else out.set(u.id, flatStateOn(mine, ordered.filter((r) => parentOf(r) === u.id).map((r) => own.get(r.id) ?? 'free')))
  }
  return out
}

export function statesOn(units: readonly TreeUnit[], tenancies: readonly (Span & Pick<Tenancy, 'unitId'>)[], day: string): Map<string, DayState> {
  return statesOnGrouped(unitTree(units), tenanciesByUnit(tenancies), day)
}

// Der Monat danach ('JJJJ-MM')
export const monthAfter = (month: string): string => {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

// Die Kaltmiete eines Monats wie `rateAtMonth` im Mietkonto. Beginnt die erste Stufe erst im Monat nach dem Einzug (Einzug
// mitten im Monat), gilt sie davor schon; liegt sie später, ist für den Monat nichts erfasst (`null`). Auch die Sortierung
// der Mietverhältnisse (tenancyTable.ts, #1051 K7) und die zuletzt vereinbarte Miete im Leerstand (#1108) rechnen so.
export function rentIn(schedule: readonly MonthlySchedule[] | undefined, month: string, startMonth: string): number | null {
  const list = schedule ?? []
  if (list.length === 0) return null
  if (list.some((e) => e.from <= month)) return rateAtMonth(list, month)
  const first = list.reduce((a, b) => (b.from < a.from ? b : a))
  return first.from <= monthAfter(startMonth) ? first.monthlyCents : null
}
