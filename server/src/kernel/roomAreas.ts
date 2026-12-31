// **Zimmer mit 0 m² (#1615).** Die Fläche eines Zimmers steht für seinen Teil am Verbrauch, der nach Fläche oder Einheiten geteilt wird. Fehlt sie
// bei einem Zimmer, das beteiligt ist, zahlten die übrigen seinen Teil mit. Es zählt deshalb mit ihrer durchschnittlichen eingetragenen Fläche.
//
// `withRoomEstimates` gibt den Bestand mit den so ergänzten Zimmerflächen: Wer ihn statt des eigenen liest, rechnet genau wie mit von Hand
// eingetragenen Flächen, auch bei der wirksamen Fläche (die Zimmer ergeben zusammen immer die Fläche ihrer Wohnung). Fehlt nirgends eine Fläche, ist
// es derselbe Bestand. Benutzt wird er für Positionen nach Zähler (`estimatesRooms`): der Zähler der Wohnung, der Rest des Hauptzählers und die
// Zwischenzähler, in Abrechnung und Anlage V. Die übrigen Schlüssel rechnen weiter mit 0 (#1627).
import { clip, type Span } from '../../../shared/time/span.ts'
import { tenancySpan } from '../../../shared/monthRate.ts'
import { effectiveRoomAreas, roomShares } from '../../../shared/rooms.ts'
import { usageSpans } from '../../../shared/unitUsage.ts'
import type { Snapshot, SnapshotCostItem, SnapshotUnit } from '../snapshot.ts'

// `estimated`: beteiligte Zimmer ohne Fläche, `average`: womit sie zählen (eingetragene m²). `average` 0: Kein beteiligtes Zimmer hat eine; sie teilen
// zu gleichen Teilen. `left`: Zimmer, die mit 0 zählen, weil sie im ganzen Zeitraum nicht beteiligt sind und kein Mietverhältnis haben, etwa ein Abstellraum.
export type RoomEstimate = { estimated: SnapshotUnit[]; left: SnapshotUnit[]; average: number }
export type RoomEstimates = { snapshot: Snapshot; byFlat: ReadonlyMap<string, RoomEstimate> }

export const estimatesRooms = (item: Pick<SnapshotCostItem, 'key'>): boolean => item.key === 'meter'

export function withRoomEstimates(snapshot: Snapshot, period: Span): RoomEstimates {
  const byFlat = new Map<string, RoomEstimate>()
  const { rooms } = snapshot
  if (!rooms || ![...rooms.rawArea.values()].some((x) => !(x > 0))) return { snapshot, byFlat }
  const rawArea = new Map(rooms.rawArea)
  const area = new Map<string, number>()
  const entered = (r: SnapshotUnit): number => Math.max(0, rooms.rawArea.get(r.id) ?? 0)
  const takesPart = (r: SnapshotUnit): boolean => usageSpans(r, period.from, period.to).some((s) => s.usage !== 'ausgenommen')
    || snapshot.tenancies.some((t) => t.unitId === r.id && clip(tenancySpan(t), period) !== null)
  for (const [flatId, list] of rooms.roomsOf) {
    if (list.every((r) => entered(r) > 0)) continue
    const taking = list.filter(takesPart)
    const known = taking.filter((r) => entered(r) > 0)
    const average = known.length === 0 ? 0 : known.reduce((a, r) => a + entered(r), 0) / known.length
    const estimated = taking.filter((r) => !(entered(r) > 0))
    // Teilen die beteiligten zu gleichen Teilen, sagt auch die Fläche eines unbeteiligten Raums nichts über seinen Teil.
    const left = list.filter((r) => !taking.includes(r) && (!(entered(r) > 0) || (taking.length > 0 && known.length === 0)))
    byFlat.set(flatId, { estimated, left, average })
    if (estimated.length === 0 || (average === 0 && left.length === 0)) continue
    for (const r of estimated) rawArea.set(r.id, average > 0 ? average : 1)
    if (average === 0) for (const r of left) rawArea.set(r.id, 0)
    const flat = rooms.flatOf.get(list[0]?.id ?? '')
    const filled = list.map((r) => ({ id: r.id, areaM2: rawArea.get(r.id) ?? 0 }))
    // Hat weder die Wohnung noch ein beteiligtes Zimmer eine Fläche, bleibt die wirksame 0; geteilt wird dann nach `rawArea` (`roomSplitShares`).
    const hasFlat = (flat?.areaM2 ?? 0) > 0
    for (const [id, m2] of hasFlat || average > 0 ? effectiveRoomAreas({ areaM2: flat?.areaM2 ?? 0 }, filled) : []) area.set(id, m2)
    if (!hasFlat && average === 0) for (const r of left) area.set(r.id, 0)
  }
  if (area.size === 0 && [...rawArea].every(([id, x]) => rooms.rawArea.get(id) === x)) return { snapshot, byFlat }
  const fill = (u: SnapshotUnit): SnapshotUnit => { const m2 = area.get(u.id); return m2 === undefined ? u : { ...u, areaM2: m2 } }
  const units = snapshot.units.map(fill)
  const unitOf = new Map(units.map((u) => [u.id, u]))
  return {
    byFlat,
    snapshot: { ...snapshot, units, rooms: { ...rooms, rawArea, roomsOf: new Map([...rooms.roomsOf].map(([id, list]) => [id, list.map((r) => unitOf.get(r.id) ?? fill(r))])) } },
  }
}

// Der Teil jedes Zimmers am Zähler seiner Wohnung: nach der wirksamen Fläche, ohne eine nach der eingetragenen, ganz ohne zu gleichen Teilen.
export function roomSplitShares(snapshot: Snapshot, flatId: string): ReadonlyMap<string, number> {
  const list = snapshot.rooms?.roomsOf.get(flatId) ?? []
  return roomShares(list.some((r) => r.areaM2 > 0) ? list : list.map((r) => ({ id: r.id, areaM2: snapshot.rooms?.rawArea.get(r.id) ?? 0 })))
}
