// Die Akten von Wohnung und Objekt (#1168) als reine Regel, das Gegenstück zu tenancyFile.ts: was offen ist, wer dort wohnt und wohnte,
// Zähler, Ausstattung und Verlauf. Wie dort wird nichts neu gerechnet: Belegung aus occupancy.ts, Offenes je Mietverhältnis nach
// der Regel seiner Akte, und jede Zeile nennt den Ort, an dem man sie bearbeitet.
import { fmtDate } from './api'
import { archivedBanner } from './archiveForm'
import { partialDateLabel } from './equipmentForm'
import { occupancyRows, type OccupancyRow } from './occupancy'
import { damageEvents, fileOpenItems, fileRentNote, newestFirst, openDamages, workEvent, type FileEvent, type FileJump, type FileOpenItem, type TenancyFileInput } from './tenancyFile'
import type { StandingData } from './tenancyStanding'
import { PROPERTY_KIND_LABELS } from './types'
import { connectionSummary } from './unitForm'
import { isRemoved } from '../../shared/equipment.ts'
import { lockKeysText } from '../../shared/lockKeys.ts'
import type { Damage, Equipment, Meter, Property, Reading, RentIncrease, RentStatementView, Tenancy, Unit, WorkEntry } from '../../shared/types.ts'
import { meterTypeLabel } from '../../shared/wording.ts'

export type PlaceData = {
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  damages: readonly Damage[]
  works: readonly WorkEntry[]
  equipment: readonly Equipment[]
  meters: readonly Meter[]
  readings: readonly Reading[]
}
export type PersonRef = { tenancyId: string; name: string }
// Was der Server zu den Mietverhältnissen weiß: je eines sein Auszug, dazu die Posten des Objekts
export type PlaceMoney = Omit<StandingData, 'view'> & { views: readonly RentStatementView[]; increases: readonly RentIncrease[] }
// Eine Zeile mit `person` nennt den Mieter, sein Name führt zu seiner Akte
export type PlaceEvent = FileEvent & { person?: PersonRef }
export type PlaceLine = { key: string; text: string; note: string | null; jump: FileJump }

// Was je Mietverhältnis offen ist, nach derselben Regel wie in seiner Akte (`fileOpenItems`), samt dem Vorbehalt zur Miete.
// Meldungen und Schäden fehlen hier: Sie gehören zum Ort und stehen dort einmal.
export type TenancyOpen = PersonRef & { unitId: string; items: FileOpenItem[]; note: string | null }
export const NO_VIEW = 'Der Stand der Miete fehlt. Bitte öffnen Sie die Akte neu.'
export function tenanciesOpen(tenancies: readonly Tenancy[], money: PlaceMoney, property: TenancyFileInput['property']): TenancyOpen[] {
  const views = new Map(money.views.map((v) => [v.statement.tenancyId, v]))
  return tenancies.map((tenancy) => {
    const ref = { tenancyId: tenancy.id, name: tenancy.tenantName, unitId: tenancy.unitId }
    const view = views.get(tenancy.id)
    // Zwischen zwei Abfragen angelegt: nie als „nichts offen“ zählen
    if (!view) return { ...ref, items: [], note: NO_VIEW }
    const input: TenancyFileInput = { ...money, view, tenancy, property, damages: [], works: [] }
    return { ...ref, items: fileOpenItems(input), note: fileRentNote(input) }
  })
}
// Gleiche Vorbehalte einmal: bei allen ohne Namen, sonst mit bis zu drei Namen davor
export function openNotes(list: readonly TenancyOpen[]): string[] {
  const by = new Map<string, string[]>()
  for (const t of list) if (t.note !== null) by.set(t.note, [...(by.get(t.note) ?? []), t.name])
  return [...by].map(([note, names]) => list.length === 1 ? note : `${names.length === list.length ? 'Alle Mietverhältnisse' : names.length > 3 ? `${names.length} Mietverhältnisse` : names.join(', ')}: ${note.replace(/^Für dieses Mietverhältnis sind /, 'Es sind ')}`)
}
// „Nichts offen“ nur, wenn alles leer ist und kein Vorbehalt gilt
export const nothingOpenText = (list: readonly TenancyOpen[]): string => (list.some((t) => t.note !== null) ? 'Sonst ist nichts offen.' : 'Nichts offen.')

const ofUnit = <X extends { unitId: string | null }>(list: readonly X[], id: string): X[] => list.filter((x) => x.unitId === id)
// Eine Einheit samt ihren Zimmern: Was deren Mieter offen haben, ist auch in der Wohnung offen
const withRooms = (units: readonly Unit[], unitId: string): Set<string> => new Set(units.filter((u) => u.id === unitId || u.parentUnitId === unitId).map((u) => u.id))
export const unitTenancies = (d: Pick<PlaceData, 'units' | 'tenancies'>, unitId: string): Tenancy[] => {
  const ids = withRooms(d.units, unitId)
  return d.tenancies.filter((t) => ids.has(t.unitId))
}
export const unitOpenDamages = (d: PlaceData, unitId: string): FileOpenItem[] => {
  const ids = withRooms(d.units, unitId)
  return openDamages(d.damages.filter((x) => x.unitId !== null && ids.has(x.unitId)))
}

// Die Einheiten mit Stand und laufenden Mietern: die Zimmer einer Wohnung (`parentId`) oder alle des Objekts
export type PlaceUnit = { row: OccupancyRow; running: PersonRef[] }
export function placeUnits(d: PlaceData, today: string, parentId: string | null = null): PlaceUnit[] {
  return occupancyRows(d.units, d.tenancies, today).filter((r) => parentId === null || r.parentId === parentId).map((row) => ({
    row, running: row.tenancies.filter((t) => t.state === 'current').map((t) => ({ tenancyId: t.id, name: t.tenantName })),
  }))
}
export const unitOccupancy = (d: PlaceData, unitId: string, today: string): OccupancyRow | null => occupancyRows(d.units, d.tenancies, today).find((r) => r.unitId === unitId) ?? null

export function unitFacts(u: Unit, row: OccupancyRow): { label: string; value: string }[] {
  const noConnection = connectionSummary(u.noConnection ?? [])
  return [
    { label: 'Stand heute', value: [row.text, ...row.notes].join('; ') },
    ...(row.kindLabel !== null ? [{ label: 'Art', value: row.kindLabel }] : []),
    ...(u.areaM2 > 0 ? [{ label: 'Fläche', value: `${u.areaM2.toLocaleString('de-DE')} m²` }] : []),
    ...(u.rooms != null ? [{ label: 'Zimmer', value: u.rooms.toLocaleString('de-DE') }] : []),
    ...((u.floor ?? '').trim() !== '' ? [{ label: 'Lage', value: u.floor ?? '' }] : []),
    ...((u.address ?? '').trim() !== '' ? [{ label: 'Eingang', value: u.address ?? '' }] : []),
    ...((u.features ?? []).length > 0 ? [{ label: 'Merkmale', value: (u.features ?? []).join(', ') }] : []),
    ...((u.lockKeys ?? []).length > 0 ? [{ label: 'Schlüssel', value: lockKeysText(u.lockKeys) }] : []),
    ...(noConnection ? [{ label: 'Anschlüsse', value: noConnection }] : []),
  ]
}

// Ausstattung und Zähler einer Wohnung, mit `null` die des Hauses
export function placeDevices(d: PlaceData, unitId: string | null, today: string): PlaceLine[] {
  return d.equipment.filter((e) => e.unitId === unitId && !isRemoved(e, today)).map((e) => ({
    key: e.id, text: `${e.label}${e.quantity > 1 ? ` (${e.quantity})` : ''}`,
    note: [e.installedOn ? `seit ${partialDateLabel(e.installedOn)}` : '', e.ownership === 'tenant' ? 'vom Mieter eingebaut' : ''].filter((t) => t !== '').join(', ') || null,
    jump: { label: 'Gerät öffnen', target: 'wartung', focus: { kind: 'equipment', id: e.id } },
  }))
}
export function placeMeters(d: PlaceData, unitId: string | null): PlaceLine[] {
  return d.meters.filter((m) => m.unitId === unitId).map((m) => {
    const last = d.readings.filter((r) => r.meterId === m.id).reduce<Reading | null>((a, r) => (a === null || r.date > a.date ? r : a), null)
    return {
      key: m.id, text: m.name === meterTypeLabel(m.type) ? m.name : `${m.name} (${meterTypeLabel(m.type)})`,
      note: [m.meterNumber ? `Nr. ${m.meterNumber}` : '', last ? `${last.value.toLocaleString('de-DE')} ${m.unit} am ${fmtDate(last.date)}` : 'noch nicht abgelesen'].filter((t) => t !== '').join(', '),
      jump: { label: 'Zähler öffnen', target: 'zaehler', focus: { kind: 'meter', id: m.id } },
    }
  })
}

// Mieterwechsel, Arbeiten, Meldungen und Schäden. Arbeiten am ganzen Haus sind als solche benannt; eine Sammelprüfung über
// mehrere Wohnungen gehört nur dazu, wenn eines ihrer Geräte hier steht.
export const WHOLE_HOUSE = 'Ganzes Haus'
export function unitHistory(d: PlaceData, unitId: string): PlaceEvent[] {
  const here = new Set(ofUnit(d.equipment, unitId).map((e) => e.id))
  const moves = ofUnit(d.tenancies, unitId).flatMap((t): PlaceEvent[] => {
    const person = { tenancyId: t.id, name: t.tenantName }
    return [{ key: `start:${t.id}`, date: t.start, text: 'Mietbeginn', jump: null, person }, ...(t.end !== null ? [{ key: `end:${t.id}`, date: t.end, text: 'Mietende', jump: null, person }] : [])]
  })
  const damages = new Map(d.damages.map((x) => [x.id, x]))
  const works = d.works.flatMap((w): PlaceEvent[] => {
    const event = workEvent(w, w.damageId === null ? undefined : damages.get(w.damageId))
    if (w.unitId === unitId || w.dutyEquipmentIds.some((id) => here.has(id))) return [event]
    return w.unitId === null && w.dutyEquipmentIds.length === 0 ? [{ ...event, text: `${WHOLE_HOUSE}, ${event.text}` }] : []
  })
  return newestFirst([...moves, ...works, ...ofUnit(d.damages, unitId).flatMap(damageEvents)])
}

// Das Objekt: Jede Zeile nennt ihren Ort. Mieterwechsel stehen bei der Wohnung, hier wären sie das meiste.
const placeName = (d: Pick<PlaceData, 'units'>, unitId: string | null): string => (unitId === null ? WHOLE_HOUSE : d.units.find((u) => u.id === unitId)?.name ?? 'Gelöschte Einheit')
function workPlace(d: PlaceData, w: WorkEntry): string {
  if (w.unitId !== null || w.dutyEquipmentIds.length === 0) return placeName(d, w.unitId)
  const at = [...new Set(w.dutyEquipmentIds.flatMap((id) => { const e = d.equipment.find((x) => x.id === id); return e ? [e.unitId] : [] }))]
  if (at.length === 0) return WHOLE_HOUSE
  if (at.length > 3) return `${at.length} Einheiten`
  const names = at.map((id) => placeName(d, id))
  return names.length === 1 ? names.join('') : `${names.slice(0, -1).join(', ')} und ${names.at(-1)}`
}
export function propertyHistory(d: PlaceData): PlaceEvent[] {
  const damages = new Map(d.damages.map((x) => [x.id, x]))
  const at = (place: string) => (e: FileEvent): PlaceEvent => ({ ...e, text: `${place}, ${e.text}` })
  return newestFirst([
    ...d.works.map((w) => at(workPlace(d, w))(workEvent(w, w.damageId === null ? undefined : damages.get(w.damageId)))),
    ...d.damages.flatMap((x) => damageEvents(x).map(at(placeName(d, x.unitId)))),
  ])
}
export const propertyOpenDamages = (d: PlaceData): FileOpenItem[] =>
  d.damages.flatMap((x) => openDamages([x]).map((o) => ({ ...o, title: `${placeName(d, x.unitId)}, ${o.title}` })))
// Wie viele offene Punkte die Akte der Einheit zeigt; `null`, solange der Stand der Mieten fehlt
export function unitOpenCount(d: PlaceData, open: readonly TenancyOpen[] | null, unitId: string): number | null {
  if (open === null) return null
  const ids = withRooms(d.units, unitId)
  return open.filter((t) => ids.has(t.unitId)).reduce((n, t) => n + t.items.length, 0) + unitOpenDamages(d, unitId).length
}
export function propertyFacts(p: Property, units: readonly Unit[]): { label: string; value: string }[] {
  const rooms = units.filter((u) => u.parentUnitId).length
  const archived = archivedBanner(p)
  return [
    ...(archived !== null ? [{ label: 'Stand', value: archived }] : []),
    ...(p.address.trim() !== '' ? [{ label: 'Adresse', value: p.address.trim() }] : []),
    { label: 'Art', value: PROPERTY_KIND_LABELS[p.kind] },
    { label: 'Einheiten', value: `${units.length - rooms}${rooms > 0 ? `, dazu ${rooms} Zimmer` : ''}` },
    ...((p.lockKeys ?? []).length > 0 ? [{ label: 'Schlüssel', value: lockKeysText(p.lockKeys) }] : []),
  ]
}
