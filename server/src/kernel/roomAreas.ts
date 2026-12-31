// **Zimmer mit 0 m² (#1615, #1627).** Die Fläche eines Zimmers steht für seinen Teil an der Wohnung, bei jedem Schlüssel, der an ihr hängt: Fläche, Wohneinheiten,
// Geräte und Zähler der Wohnung, Miteigentumsanteile, Grundkosten der Heizung, und bei Personen, ob es eine Wohnung ist (`isDwelling`). Fehlt sie bei einem
// Zimmer, das beteiligt ist, zahlten die übrigen seinen Teil mit. Es zählt deshalb mit ihrer durchschnittlichen eingetragenen Fläche.
//
// `withRoomEstimates` ergänzt den Schnappschuss, **an genau einer Stelle** (`snapshotOfPeriod`): Alles danach rechnet wie mit von Hand eingetragenen Flächen, und
// die Zimmer ergeben zusammen weiter die Fläche ihrer Wohnung. Nur wenn die Wohnung selbst keine Fläche hat, wächst sie um die Schätzung; das sagt der Hinweis.
// Fehlt nirgends eine Fläche, ist es derselbe Schnappschuss.
import { clip, type Span } from '../../../shared/time/span.ts'
import { tenancySpan } from '../../../shared/monthRate.ts'
import { effectiveRoomAreas, guessRoomAreas, roomShares, roomView } from '../../../shared/rooms.ts'
import { usageSpans } from '../../../shared/unitUsage.ts'
import { servesUnit, unitBasisOf, unitBasisValue } from '../../../shared/heatingPeriod.ts'
import { personDaysInPeriod } from './context.ts'
import type { Snapshot, SnapshotCostItem, SnapshotHeatingPlant, SnapshotUnit } from '../snapshot.ts'

// `estimated`: beteiligte Zimmer ohne Fläche, `average`: womit sie zählen (eingetragene m²). `average` 0: Kein beteiligtes Zimmer hat eine; sie teilen
// zu gleichen Teilen. `taking`: alle beteiligten. `left`: Zimmer, die mit 0 zählen, weil sie im ganzen Zeitraum nicht beteiligt sind und kein Mietverhältnis haben, etwa ein Abstellraum.
export type RoomEstimate = { taking: SnapshotUnit[]; estimated: SnapshotUnit[]; left: SnapshotUnit[]; average: number }

// Die Fläche, wie sie eingetragen ist, für Hinweise und Rechenweg; `rawArea` trägt die, mit der gerechnet wird.
export const enteredRoomArea = (snapshot: Pick<Snapshot, 'rooms'>, id: string): number => snapshot.rooms?.enteredArea?.get(id) ?? snapshot.rooms?.rawArea.get(id) ?? 0

export function withRoomEstimates<S extends Pick<Snapshot, 'units' | 'tenancies' | 'rooms'>>(snapshot: S, period: Span): S {
  const byFlat = new Map<string, RoomEstimate>()
  const { rooms } = snapshot
  if (!rooms || ![...rooms.rawArea.values()].some((x) => !(x > 0))) return snapshot
  const rawArea = new Map(rooms.rawArea)
  const area = new Map<string, number>()
  const entered = (r: SnapshotUnit): number => Math.max(0, rooms.rawArea.get(r.id) ?? 0)
  const takesPart = (r: SnapshotUnit): boolean => usageSpans(r, period.from, period.to).some((s) => s.usage !== 'ausgenommen')
    || snapshot.tenancies.some((t) => t.unitId === r.id && clip(tenancySpan(t), period) !== null)
  for (const [flatId, list] of rooms.roomsOf) {
    if (list.every((r) => entered(r) > 0)) continue
    const roomOf = new Map(list.map((r) => [r.id, r]))
    const guess = guessRoomAreas(list.map((r) => ({ id: r.id, areaM2: entered(r) })), ({ id }) => { const r = roomOf.get(id); return r !== undefined && takesPart(r) })
    const [taking, estimated, left] = [guess.taking, guess.estimated, guess.left].map((x) => x.flatMap(({ id }) => roomOf.get(id) ?? [])) as [SnapshotUnit[], SnapshotUnit[], SnapshotUnit[]]
    const { average } = guess
    byFlat.set(flatId, { taking, estimated, left, average })
    if (estimated.length === 0 || (average === 0 && left.length === 0)) continue
    for (const [id, m2] of guess.areas) rawArea.set(id, m2)
    const flat = rooms.flatOf.get(list[0]?.id ?? '')
    const filled = list.map((r) => ({ id: r.id, areaM2: rawArea.get(r.id) ?? 0 }))
    // Hat weder die Wohnung noch ein beteiligtes Zimmer eine Fläche, bleibt die wirksame 0; geteilt wird dann nach `rawArea` (`roomSplitShares`).
    const hasFlat = (flat?.areaM2 ?? 0) > 0
    for (const [id, m2] of hasFlat || average > 0 ? effectiveRoomAreas({ areaM2: flat?.areaM2 ?? 0 }, filled) : []) area.set(id, m2)
    if (!hasFlat && average === 0) for (const r of left) area.set(r.id, 0)
  }
  const meaOf = (u: SnapshotUnit): number | undefined => {
    const flat = rooms.flatOf.get(u.id)
    if (flat === undefined || !byFlat.has(flat.id) || !(typeof flat.mea === 'number' && flat.mea > 0)) return undefined
    return flat.mea * (roomShares((rooms.roomsOf.get(flat.id) ?? []).map((r) => ({ id: r.id, areaM2: rawArea.get(r.id) ?? 0 }))).get(u.id) ?? 0)
  }
  const fill = (u: SnapshotUnit): SnapshotUnit => {
    const [m2, mea] = [area.get(u.id), meaOf(u)]
    return m2 === undefined && mea === undefined ? u : { ...u, ...(m2 === undefined ? {} : { areaM2: m2 }), ...(mea === undefined ? {} : { mea }) }
  }
  const units = snapshot.units.map(fill)
  const unitOf = new Map(units.map((u) => [u.id, u]))
  const estimates = new Map([...byFlat].map(([id, x]): [string, RoomEstimate] => [id, { ...x, estimated: x.estimated.map((r) => unitOf.get(r.id) ?? r) }]))
  return { ...snapshot, units, rooms: { ...rooms, rawArea, enteredArea: rooms.rawArea, estimates, roomsOf: new Map([...rooms.roomsOf].map(([id, list]) => [id, list.map((r) => unitOf.get(r.id) ?? fill(r))])) } }
}

// Steckt in der Fläche, mit der eine Einheit zählt, eine Schätzung? Hat die Wohnung eine eigene Fläche, teilt die Schätzung sie auf alle Zimmer auf, sonst trifft
// sie nur das Zimmer ohne Fläche. `names`: die Zimmer, für die geschätzt ist.
export function areaGuess(snapshot: Pick<Snapshot, 'rooms'>, unitId: string): { own: boolean; names: string[] } | null {
  const flat = snapshot.rooms?.flatOf.get(unitId)
  const estimate = snapshot.rooms?.estimates?.get(flat?.id ?? '')
  if (!flat || !estimate || !(estimate.average > 0) || estimate.estimated.length === 0) return null
  const own = estimate.estimated.some((r) => r.id === unitId)
  return own || flat.areaM2 > 0 ? { own, names: estimate.estimated.map((r) => r.name) } : null
}

// Die Einheiten eines Bestands mit den Flächen und Namen der Rechnung eines Zeitraums, für Leser neben ihr: Brief, Einrichtung der Heizung, Monatsinformation.
export function unitsAsBilled<U extends SnapshotUnit>(units: U[], tenancies: Snapshot['tenancies'], period: Span): (U & { areaEstimated?: true })[] {
  const { units: viewed, ...rooms } = roomView(units)
  if (rooms.flatOf.size === 0) return viewed
  const billed = withRoomEstimates({ units: viewed as SnapshotUnit[], tenancies, rooms }, period)
  const areaOf = new Map(billed.units.map((u) => [u.id, u.areaM2]))
  return viewed.map((u) => ({ ...u, areaM2: areaOf.get(u.id) ?? u.areaM2, ...(areaGuess(billed, u.id) !== null ? { areaEstimated: true as const } : {}) }))
}

// Die Wohnfläche einer Einheit für die CO₂-Einstufung (kg je m²). **Eine Schätzung darf das Gebäude nicht vergrößern:** Mehr m² senken die Stufe und damit den
// Anteil des Vermieters. Hat die Wohnung selbst eine Fläche, teilt die Schätzung nur sie auf, und die Summe bleibt. Hat sie keine, zählt nur, was eingetragen ist.
export const stageAreaOf = (snapshot: Pick<Snapshot, 'rooms'>, u: Pick<SnapshotUnit, 'id' | 'areaM2'>): number => {
  const flat = snapshot.rooms?.flatOf.get(u.id)
  return flat && !(flat.areaM2 > 0) ? enteredRoomArea(snapshot, u.id) : u.areaM2
}

// Beheizte Fläche oder umbauter Raum einer Einheit für die Grundkosten der Heizung. Fehlt der Wert einem Zimmer, dessen Fläche geschätzt ist, zählt nach derselben
// Regel der Durchschnitt der übrigen beteiligten Zimmer mit Wert (`guess`); ohne die Schätzung war es ohne Fläche ausgenommen und seine Grundkosten trugen alle
// übrigen. Hat keines einen Wert, bleibt es dabei (`guess: 'none'`), statt dass die ganze Heizung unverteilt bleibt. Fehlt er sonst, bleibt es ein Fehler.
export type HeatBasis = { value: number | null; guess?: 'average' | 'none' }
export function heatBasisOf(snapshot: Snapshot, plant: SnapshotHeatingPlant, unitId: string, field: 'heatedAreaM2' | 'volumeM3'): HeatBasis {
  const value = unitBasisValue(plant, unitId, field, snapshot.rooms)
  const estimate = snapshot.rooms?.estimates?.get(snapshot.rooms.flatOf.get(unitId)?.id ?? '')
  if ((value ?? 0) > 0 || !estimate || !(estimate.average > 0) || !estimate.estimated.some((r) => r.id === unitId)) return { value }
  const known = estimate.taking.flatMap((r) => { const v = unitBasisOf(plant, r.id)?.[field] ?? 0; return v > 0 ? [v] : [] })
  return known.length === 0 ? { value, guess: 'none' } : { value: known.reduce((a, v) => a + v, 0) / known.length, guess: 'average' }
}

// Der Teil jedes Zimmers am Zähler seiner Wohnung: nach der wirksamen Fläche, ohne eine nach der eingetragenen, ganz ohne zu gleichen Teilen.
export function roomSplitShares(snapshot: Snapshot, flatId: string): ReadonlyMap<string, number> {
  const list = snapshot.rooms?.roomsOf.get(flatId) ?? []
  return roomShares(list.some((r) => r.areaM2 > 0) ? list : list.map((r) => ({ id: r.id, areaM2: snapshot.rooms?.rawArea.get(r.id) ?? 0 })))
}

// Nach Personen zählt die Fläche nur bei einem Zimmer ohne Bewohner: Mit einer Fläche ist es eine leere Wohnung (`isDwelling`), ohne eine zählt es nicht. `left`
// zählte am Zähler der Wohnung mit, solange kein Zimmer eine Fläche hatte.
export const countsUnlived = (snapshot: Snapshot, { estimated, left, average }: RoomEstimate): boolean => (average > 0
  ? estimated.some((r) => !((r.selfPersons ?? 0) > 0) && !snapshot.tenancies.some((t) => t.unitId === r.id && personDaysInPeriod(t, snapshot.period.from, snapshot.period.to) > 0))
  : estimated.length > 0 && left.some((r) => !(enteredRoomArea(snapshot, r.id) > 0)))

// Die Wohnungen mit einem Zimmer ohne Fläche, an denen eine Position nach den Zimmerflächen teilt. Beim Schlüssel nach Zähler sagt es erst die Verteilung.
// Beträge je Einheit, Anteile und Direktzuordnung fragen nie nach ihr.
export function guessedFlats(snapshot: Snapshot, item: SnapshotCostItem): string[] {
  const taking = (r: SnapshotUnit): boolean => !item.participantUnitIds || item.participantUnitIds.includes(r.id)
  return [...snapshot.rooms?.estimates ?? []].flatMap(([flatId, estimate]) => {
    const rooms = snapshot.rooms?.roomsOf.get(flatId) ?? []
    const uses = item.key === 'heatingSystem' ? (snapshot.heatingPlants ?? []).some((p) => p.id === item.heatingPlantId && rooms.some((r) => servesUnit(p, r)))
      : !rooms.some(taking) ? false
      : item.commercialShare !== undefined || ['area', 'units', 'external'].includes(item.key) ? true
      : item.key === 'devices' ? (snapshot.equipment ?? []).some((e) => e.unitId === flatId && e.kind === item.deviceKind)
      : item.key === 'persons' && countsUnlived(snapshot, { ...estimate, estimated: estimate.estimated.filter(taking), left: [] })
    return uses ? [flatId] : []
  })
}
