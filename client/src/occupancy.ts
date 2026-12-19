// Belegung der Einheiten (#886): je Einheit der Stand heute (vermietet, frei, künftig vermietet, selbst genutzt, über die
// Zimmer) und die Mieter je Einheit mit Zeitraum und Kaltmiete. Rein, „heute“ kommt herein (JJJJ-MM-TT, UTC-Rechnung).
//
// Entscheidungen:
// - Ein Mietverhältnis geht vor der Nutzung der Einheit: Eine Garage, die nicht an der Verteilung teilnimmt, ist trotzdem
//   vermietet, wenn sie ein Mietverhältnis hat. Ohne Mietverhältnis heute sagt die Nutzung (`usageAt`), ob die Einheit
//   selbst genutzt ist; sonst ist sie frei.
// - Die Nutzung „ausgenommen“ (nicht an der Verteilung beteiligt) sagt nichts über die Belegung: Ohne Mietverhältnis ist
//   eine solche Einheit frei wie jede andere; nur „eigen“ ergibt „selbst genutzt“.
// - „Frei seit“ und „selbst genutzt seit“ sind das spätere aus dem Tag nach dem Ende des letzten Mietverhältnisses und dem
//   letzten Nutzungswechsel bis heute (Durchsicht S5); ohne beides nur „frei“ bzw. „selbst genutzt“.
// - Ein künftiges Mietverhältnis ändert nichts daran, dass die Einheit heute frei ist (Filter „Nur freie“ zeigt sie), der
//   Stand sagt „vermietet ab …“. Eine selbst genutzte Einheit bleibt bis dahin selbst genutzt (Zusatz „danach …“, S2).
// - Laufen zwei Mietverhältnisse zugleich (überlappend erfasst), nennt der Stand das jüngste, ein Zusatz die übrigen.
// - Ohne gewählte Art zeigt die Spalte nichts, der Filter nimmt die Einheit als Wohnung (`unitNounOf`, S4).
// - Ein Stellplatz am Mietverhältnis (#829, `parking`) ist Freitext ohne Bezug auf eine Einheit. Er steht deshalb bei der
//   Wohnung des Mietverhältnisses; ein Stellplatz mit eigenem Mietverhältnis ist eine eigene Einheit und steht für sich.
// - Zimmer (#573) stehen unter ihrer Wohnung und haben deren Art; die Wohnung nennt, wie viele Zimmer belegt sind
//   (selbst genutzt zählt als belegt). Ist keines belegt, bleibt der eigene Stand der Wohnung (frei, vermietet ab, selbst
//   genutzt) mit der Zahl dazu; ist eines belegt, heißt sie „über die Zimmer vermietet“, der eigene Stand bleibt als Zusatz.
// - Kaltmiete: die Stufe des Monats wie `rateAtMonth` im Mietkonto. Beginnt die erste Stufe erst im Monat nach dem Einzug
//   (Einzug mitten im Monat), gilt sie davor schon; liegt sie später, ist für den Monat nichts erfasst (S6).
import { fmtDate, fmtEuro } from './api'
import { kindAt, UNIT_KIND_LABELS } from '../../shared/unitKind.ts'
import { usageAt, usageChangesOf } from '../../shared/unitUsage.ts'
import { rateAtMonth, type MonthlySchedule } from '../../shared/monthRate.ts'
import type { Tenancy, Unit, UnitKind } from '../../shared/types.ts'

export type OccupancyStatus = 'rented' | 'upcoming' | 'self' | 'free' | 'rooms'

export type OccupancyTenancy = {
  id: string
  tenantName: string
  period: string
  state: 'current' | 'former' | 'future'
  rentLabel: 'Kaltmiete heute' | 'Kaltmiete am Ende' | 'Kaltmiete zu Beginn'
  // `null`: keine Kaltmiete erfasst
  rentCents: number | null
  parking: string | null
}

export type OccupancyRow = {
  unitId: string
  name: string
  // Zimmer einer Wohnung und deren Kennung
  room: boolean
  parentId: string | null
  hasRooms: boolean
  kind: UnitKind | null
  kindLabel: string | null
  status: OccupancyStatus
  text: string
  // Heute frei (auch, wenn ein künftiges Mietverhältnis feststeht)
  free: boolean
  notes: string[]
  // Neueste zuerst
  tenancies: OccupancyTenancy[]
}

export type OccupancyFilter = { freeOnly: boolean; kind: UnitKind | '' }

export const OCCUPANCY_KIND_OPTIONS: readonly { value: UnitKind | ''; label: string }[] = [
  { value: '', label: 'Alle Arten' },
  ...(Object.keys(UNIT_KIND_LABELS) as UnitKind[]).map((k) => ({ value: k, label: UNIT_KIND_LABELS[k] })),
]

// Der Tag danach, in UTC gerechnet (keine Zeitzone der Laufzeit)
const dayAfter = (iso: string): string => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)

const byStartDesc = (a: Tenancy, b: Tenancy): number => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0)

// Die Kaltmiete eines Monats; liegt die erste Stufe nach dem Monat, gilt sie (erfasst ab dem ersten vollen Monat).
const monthAfter = (month: string): string => {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

// Auch die Sortierung der Mietverhältnisse rechnet so (tenancyTable.ts, #1051 K7).
export function rentIn(schedule: readonly MonthlySchedule[] | undefined, month: string, startMonth: string): number | null {
  const list = schedule ?? []
  if (list.length === 0) return null
  if (list.some((e) => e.from <= month)) return rateAtMonth(list, month)
  const first = list.reduce((a, b) => (b.from < a.from ? b : a))
  return first.from <= monthAfter(startMonth) ? first.monthlyCents : null
}

const parkingName = (t: Tenancy): string => (t.parkingLabel?.trim() ? `Stellplatz „${t.parkingLabel.trim()}“` : 'Stellplatz')

function parkingLine(t: Tenancy, month: string): string | null {
  if (t.parking === 'included') return `${parkingName(t)} in der Miete enthalten`
  if (t.parking === 'separate') {
    const cents = rentIn(t.parkingRents, month, t.start.slice(0, 7))
    return `${parkingName(t)} als eigener Posten${cents !== null ? `: ${fmtEuro(cents)}` : ''}`
  }
  return null
}

function tenancyLine(t: Tenancy, today: string): OccupancyTenancy {
  const state: OccupancyTenancy['state'] = t.start > today ? 'future' : t.end !== null && t.end < today ? 'former' : 'current'
  const month = state === 'future' ? t.start.slice(0, 7) : state === 'former' ? (t.end ?? t.start).slice(0, 7) : today.slice(0, 7)
  const period = t.end !== null ? `${fmtDate(t.start)} bis ${fmtDate(t.end)}` : state === 'future' ? `ab ${fmtDate(t.start)}` : `seit ${fmtDate(t.start)}`
  return {
    id: t.id,
    tenantName: t.tenantName,
    period,
    state,
    rentLabel: state === 'future' ? 'Kaltmiete zu Beginn' : state === 'former' ? 'Kaltmiete am Ende' : 'Kaltmiete heute',
    rentCents: rentIn(t.baseRents, month, t.start.slice(0, 7)),
    parking: parkingLine(t, month),
  }
}

function stateOf(u: Unit, own: Tenancy[], today: string): Pick<OccupancyRow, 'status' | 'text' | 'free' | 'notes'> {
  const running = own.filter((t) => t.start <= today && (t.end === null || t.end >= today)).sort(byStartDesc)
  const current = running[0]
  const future = own.filter((t) => t.start > today).sort((a, b) => -byStartDesc(a, b))[0]
  const after = future ? [`danach vermietet ab ${fmtDate(future.start)} an ${future.tenantName}`] : []
  if (current) {
    const notes: string[] = running.slice(1).map((t) => `zugleich vermietet an ${t.tenantName} seit ${fmtDate(t.start)}`)
    if (current.parking) notes.push(`mit ${parkingName(current)} am Mietverhältnis`)
    return { status: 'rented', text: `vermietet an ${current.tenantName} seit ${fmtDate(current.start)}${current.end !== null ? `, bis ${fmtDate(current.end)}` : ''}`, free: false, notes: [...notes, ...after] }
  }
  const lastEnd = own.filter((t) => t.end !== null && t.end < today).map((t) => t.end as string).sort().at(-1) ?? null
  const change = usageChangesOf(u).filter((c) => c.from <= today).at(-1)?.from ?? null
  const since = [lastEnd !== null ? dayAfter(lastEnd) : null, change].filter((d): d is string => d !== null).sort().at(-1) ?? null
  const seit = since !== null ? ` seit ${fmtDate(since)}` : ''
  if (usageAt(u, today) === 'eigen') return { status: 'self', text: `selbst genutzt${seit}`, free: false, notes: after }
  if (future) {
    return { status: 'upcoming', text: `vermietet ab ${fmtDate(future.start)} an ${future.tenantName}`, free: true, notes: since !== null ? [`bis dahin frei${seit}`] : [] }
  }
  return { status: 'free', text: `frei${seit}`, free: true, notes: [] }
}

const roomsCount = (taken: number, total: number): string => `${taken} von ${total} ${total === 1 ? 'Zimmer' : 'Zimmern'} belegt`

export function occupancyRows(units: readonly Unit[], tenancies: readonly Tenancy[], today: string): OccupancyRow[] {
  const ids = new Set(units.map((u) => u.id))
  const isRoom = (u: Unit): boolean => typeof u.parentUnitId === 'string' && ids.has(u.parentUnitId)
  const flats = new Set(units.filter(isRoom).map((u) => u.parentUnitId as string))
  const byId = new Map(units.map((u) => [u.id, u]))
  const ordered = units.flatMap((u) => (isRoom(u) ? [] : [u, ...units.filter((r) => isRoom(r) && r.parentUnitId === u.id)]))
  const rows = ordered.map((u): OccupancyRow => {
    const own = tenancies.filter((t) => t.unitId === u.id)
    const room = isRoom(u)
    const parent = room ? byId.get(u.parentUnitId as string) : undefined
    const kind = kindAt(u, today, parent)
    return {
      unitId: u.id,
      name: u.name,
      room,
      parentId: room ? (u.parentUnitId as string) : null,
      hasRooms: flats.has(u.id),
      kind,
      kindLabel: kind ? UNIT_KIND_LABELS[kind] : null,
      ...stateOf(u, own, today),
      tenancies: own.slice().sort(byStartDesc).map((t) => tenancyLine(t, today)),
    }
  })
  // Eine Wohnung mit Zimmern ohne eigenes Mietverhältnis heute: belegt über die Zimmer, ihr eigener Stand bleibt sichtbar
  return rows.map((r) => {
    if (!r.hasRooms || r.status === 'rented') return r
    const rooms = rows.filter((x) => x.parentId === r.unitId)
    const taken = rooms.filter((x) => !x.free).length
    const count = roomsCount(taken, rooms.length)
    if (taken === 0) return r.status === 'free' ? { ...r, text: `${r.text}, ${count}` } : { ...r, notes: [...r.notes, count] }
    const own = r.status === 'free' ? r.notes : [r.text, ...r.notes]
    return { ...r, status: 'rooms', text: `über die Zimmer vermietet, ${count}`, free: false, notes: own }
  })
}

// Eine Wohnung mit Zimmern bleibt als Kopf stehen, wenn eines ihrer Zimmer passt.
export function filterOccupancy(rows: readonly OccupancyRow[], f: OccupancyFilter): OccupancyRow[] {
  const passes = (r: OccupancyRow): boolean => (!f.freeOnly || r.free) && (f.kind === '' || (r.kind ?? 'wohnung') === f.kind)
  const keep = new Set(rows.filter(passes).map((r) => r.unitId))
  for (const r of rows) if (r.parentId !== null && keep.has(r.unitId)) keep.add(r.parentId)
  return rows.filter((r) => keep.has(r.unitId))
}
