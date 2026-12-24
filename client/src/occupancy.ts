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
//   Wer nach Stellplätzen filtert, bekommt ihn als eigene Zeile (#1276, occupancyParking.ts).
// - Zimmer (#573) stehen unter ihrer Wohnung und haben deren Art; die Wohnung nennt, wie viele Zimmer belegt sind
//   (selbst genutzt zählt als belegt). Ist keines belegt, bleibt der eigene Stand der Wohnung (frei, vermietet ab, selbst
//   genutzt) mit der Zahl dazu; ist eines belegt, heißt sie „über die Zimmer vermietet“, der eigene Stand bleibt als Zusatz.
// - Kaltmiete: die Stufe des Monats wie `rateAtMonth` im Mietkonto. Beginnt die erste Stufe erst im Monat nach dem Einzug
//   (Einzug mitten im Monat), gilt sie davor schon; liegt sie später, ist für den Monat nichts erfasst (S6).
import { fmtDate, fmtEuro } from './api'
import { kindAt, UNIT_KIND_LABELS } from '../../shared/unitKind.ts'
import { usageChangesOf } from '../../shared/unitUsage.ts'
import { flatStateOn, monthAfter, ownUseOn, rentIn, roomStateOn, runningOn, unitTree, type DayUse } from '../../shared/occupancy.ts'
import { rateAtMonth } from '../../shared/monthRate.ts'
import { vatOfRate } from '../../shared/vat.ts'
import type { MonthVat, Tenancy, Unit, UnitKind } from '../../shared/types.ts'

// `withFlat`: ein Zimmer ohne eigenes Mietverhältnis, dessen Wohnung als Ganze vermietet ist (#1108, Durchsicht M1)
export type OccupancyStatus = 'rented' | 'upcoming' | 'self' | 'free' | 'rooms' | 'withFlat'

export type OccupancyTenancy = {
  id: string
  tenantName: string
  period: string
  state: 'current' | 'former' | 'future'
  rentLabel: 'Kaltmiete heute' | 'Kaltmiete am Ende' | 'Kaltmiete zu Beginn'
  // `null`: keine Kaltmiete erfasst
  rentCents: number | null
  // Was zur Kaltmiete zu sagen ist: samt Nebenkosten, Umsatzsteuer (nur mit `vatOf`)
  rentNote?: string
  parking: string | null
  // Der Stellplatz am Mietverhältnis zum selben Monat: Bezeichnung, enthalten oder mit eigener Miete (`null`: keine oder noch nicht)
  parkingItem?: { label: string; included: boolean; rentCents: number | null; rentNote?: string }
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
  // `null`: keine Wohnfläche eingetragen
  areaM2: number | null
  status: OccupancyStatus
  text: string
  // Heute frei (auch, wenn ein künftiges Mietverhältnis feststeht)
  free: boolean
  notes: string[]
  // Neueste zuerst
  tenancies: OccupancyTenancy[]
}

// Der Tag danach, in UTC gerechnet (keine Zeitzone der Laufzeit)
const dayAfter = (iso: string): string => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)

const byStartDesc = (a: Tenancy, b: Tenancy): number => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0)

// Die Kaltmiete eines Monats (shared/occupancy.ts); auch die Sortierung der Mietverhältnisse rechnet so (tenancyTable.ts).
export { rentIn }

// Die Umsatzsteuer eines Mietverhältnisses im Monat (`conversionContext` in shared/vatConvert.ts); ohne Angabe steht nichts davon da
export type VatOf = (t: Tenancy, month: string) => MonthVat | null
// Die Steuer auf einen Betrag der Staffel, gerechnet wie im Mietkonto (`vatOfRate`)
export function vatNote(t: Tenancy, month: string, cents: number, vatOf?: VatOf): string | null {
  const v = vatOf?.(t, month) ?? null
  const tax = v ? vatOfRate(cents, v).vatCents : 0
  return v && tax !== 0 ? `${v.onTop === 'yes' ? 'zzgl.' : 'inkl.'} ${fmtEuro(tax)} Umsatzsteuer` : null
}
// Inklusiv- und Warmmieten enthalten Nebenkosten
export const INCLUSIVE_NOTE = 'inkl. Nebenkosten'
export const hasInclusiveRent = (t: Pick<Tenancy, 'costModel' | 'heatingModel'>): boolean => t.costModel === 'inclusive' || t.heatingModel === 'inclusive'

export const parkingName = (t: Pick<Tenancy, 'parkingLabel'>): string => (t.parkingLabel?.trim() ? `Stellplatz „${t.parkingLabel.trim()}“` : 'Stellplatz')

// Ab welchem Tag der Stellplatz am Mietverhältnis gilt, **die eine Regel** für seine Zeile und die der Wohnung (#1276): ab dem Einzug,
// oder ab seiner ersten Stufe, wenn sie später beginnt (dazugemietet). Bei einem Einzug mitten im Monat gilt eine Stufe ab dem
// Folgemonat schon ab dem Einzug, wie bei der Kaltmiete (`rentIn`); bei einem Einzug am Ersten nicht, da nennt auch das Mietkonto
// (`monthSoll`) für den ersten Monat keine Miete.
type ParkingTenancy = Pick<Tenancy, 'start' | 'parking' | 'parkingRents'>
export function parkingStart(t: ParkingTenancy): string {
  const first = t.parking === 'separate' ? (t.parkingRents ?? []).map((s) => s.from).sort()[0] : undefined
  const startMonth = t.start.slice(0, 7)
  if (first === undefined || first <= startMonth) return t.start
  return first === monthAfter(startMonth) && !t.start.endsWith('-01') ? t.start : `${first}-01`
}
// Die Miete des eigenen Postens im Monat, wie eingetragen; `null`: keine oder noch nicht begonnen
export function parkingRentIn(t: ParkingTenancy, month: string): number | null {
  const steps = t.parkingRents ?? []
  if (t.parking !== 'separate' || steps.length === 0 || month < parkingStart(t).slice(0, 7)) return null
  return steps.some((s) => s.from <= month) ? rateAtMonth(steps, month) : rentIn(steps, month, t.start.slice(0, 7))
}

function parkingLine(t: Tenancy, month: string): string | null {
  if (t.parking === 'included') return `${parkingName(t)} in der Miete enthalten`
  if (t.parking === 'separate') {
    const cents = parkingRentIn(t, month)
    const start = parkingStart(t)
    return `${parkingName(t)} als eigener Posten${cents !== null ? `: ${fmtEuro(cents)}` : month < start.slice(0, 7) ? ` ab ${fmtDate(start)}` : ''}`
  }
  return null
}

function tenancyLine(t: Tenancy, today: string, vatOf?: VatOf): OccupancyTenancy {
  const state: OccupancyTenancy['state'] = t.start > today ? 'future' : t.end !== null && t.end < today ? 'former' : 'current'
  const month = state === 'future' ? t.start.slice(0, 7) : state === 'former' ? (t.end ?? t.start).slice(0, 7) : today.slice(0, 7)
  const period = t.end !== null ? `${fmtDate(t.start)} bis ${fmtDate(t.end)}` : state === 'future' ? `ab ${fmtDate(t.start)}` : `seit ${fmtDate(t.start)}`
  const rentCents = rentIn(t.baseRents, month, t.start.slice(0, 7))
  const notes = rentCents === null ? [] : [hasInclusiveRent(t) ? INCLUSIVE_NOTE : null, vatNote(t, month, rentCents, vatOf)].filter((n) => n !== null)
  const parkingCents = parkingRentIn(t, month)
  const parkingVat = parkingCents !== null ? vatNote(t, month, parkingCents, vatOf) : null
  return {
    id: t.id,
    tenantName: t.tenantName,
    period,
    state,
    rentLabel: state === 'future' ? 'Kaltmiete zu Beginn' : state === 'former' ? 'Kaltmiete am Ende' : 'Kaltmiete heute',
    rentCents,
    ...(notes.length > 0 ? { rentNote: notes.join(', ') } : {}),
    parking: parkingLine(t, month),
    ...(t.parking ? { parkingItem: { label: t.parkingLabel?.trim() ?? '', included: t.parking === 'included', rentCents: parkingCents, ...(parkingVat !== null ? { rentNote: parkingVat } : {}) } } : {}),
  }
}

function stateOf(u: Unit, own: Tenancy[], today: string): Pick<OccupancyRow, 'status' | 'text' | 'free' | 'notes'> {
  const running = runningOn(own, today).sort(byStartDesc)
  const current = running[0]
  const future = own.filter((t) => t.start > today).sort((a, b) => -byStartDesc(a, b))[0]
  const after = future ? [`danach vermietet ab ${fmtDate(future.start)} an ${future.tenantName}`] : []
  if (current) {
    const notes: string[] = running.slice(1).map((t) => `zugleich vermietet an ${t.tenantName} seit ${fmtDate(t.start)}`)
    if (current.parking) {
      const start = parkingStart(current)
      notes.push(`${start > today ? `ab ${fmtDate(start)} ` : ''}mit ${parkingName(current)} am Mietverhältnis`)
    }
    return { status: 'rented', text: `vermietet an ${current.tenantName} seit ${fmtDate(current.start)}${current.end !== null ? `, bis ${fmtDate(current.end)}` : ''}`, free: false, notes: [...notes, ...after] }
  }
  const lastEnd = own.filter((t) => t.end !== null && t.end < today).map((t) => t.end as string).sort().at(-1) ?? null
  const change = usageChangesOf(u).filter((c) => c.from <= today).at(-1)?.from ?? null
  const since = [lastEnd !== null ? dayAfter(lastEnd) : null, change].filter((d): d is string => d !== null).sort().at(-1) ?? null
  const seit = since !== null ? ` seit ${fmtDate(since)}` : ''
  if (ownUseOn(u, own, today) === 'self') return { status: 'self', text: `selbst genutzt${seit}`, free: false, notes: after }
  if (future) {
    return { status: 'upcoming', text: `vermietet ab ${fmtDate(future.start)} an ${future.tenantName}`, free: true, notes: since !== null ? [`bis dahin frei${seit}`] : [] }
  }
  return { status: 'free', text: `frei${seit}`, free: true, notes: [] }
}

const roomsCount = (taken: number, total: number): string => `${taken} von ${total} ${total === 1 ? 'Zimmer' : 'Zimmern'} belegt`

export function occupancyRows(units: readonly Unit[], tenancies: readonly Tenancy[], today: string, vatOf?: VatOf): OccupancyRow[] {
  // Wohnung, darunter ihre Zimmer (shared/occupancy.ts, dieselbe Ordnung wie der Leerstand, #1108)
  const { ordered, parentOf, hasRooms } = unitTree(units)
  const byId = new Map(units.map((u) => [u.id, u]))
  const rows = ordered.map((u): OccupancyRow => {
    const own = tenancies.filter((t) => t.unitId === u.id)
    const parentId = parentOf(u)
    const room = parentId !== null
    const parent = parentId !== null ? byId.get(parentId) : undefined
    const kind = kindAt(u, today, parent)
    return {
      unitId: u.id,
      name: u.name,
      room,
      parentId,
      hasRooms: hasRooms(u.id),
      kind,
      kindLabel: kind ? UNIT_KIND_LABELS[kind] : null,
      areaM2: u.areaM2 > 0 ? u.areaM2 : null,
      ...stateOf(u, own, today),
      tenancies: own.slice().sort(byStartDesc).map((t) => tenancyLine(t, today, vatOf)),
    }
  })
  // Eine Wohnung mit Zimmern ohne eigenes Mietverhältnis heute: belegt über die Zimmer (`flatStateOn`, dieselbe Regel wie
  // der Leerstand), ihr eigener Stand bleibt sichtbar
  const useOf = (r: OccupancyRow): DayUse => (r.status === 'rented' ? 'rented' : r.status === 'self' ? 'self' : 'free')
  // Ein freies Zimmer, dessen Wohnung als Ganze vermietet oder selbst genutzt ist, ist mit ihr belegt (`roomStateOn`,
  // Durchsicht #1108 M1/S1); ein künftiges eigenes Mietverhältnis bleibt als Zusatz. Gezählt wird der eigene Stand.
  const byUnit = new Map(rows.map((r) => [r.unitId, r]))
  const withFlat = (r: OccupancyRow): OccupancyRow => {
    const flat = r.parentId === null ? undefined : byUnit.get(r.parentId)
    if (!flat || useOf(r) !== 'free') return r
    const state = roomStateOn('free', useOf(flat))
    if (state === 'free') return r
    const notes = r.status === 'upcoming' ? [`danach ${r.text}`] : []
    return state === 'withFlat'
      ? { ...r, status: 'withFlat', text: 'mit der Wohnung vermietet', free: false, notes }
      : { ...r, status: 'self', text: 'mit der Wohnung selbst genutzt', free: false, notes }
  }
  return rows.map((r) => {
    if (r.parentId !== null) return withFlat(r)
    if (!r.hasRooms || r.status === 'rented') return r
    const rooms = rows.filter((x) => x.parentId === r.unitId)
    const taken = rooms.filter((x) => useOf(x) !== 'free').length
    const count = roomsCount(taken, rooms.length)
    if (flatStateOn(useOf(r), rooms.map(useOf)) !== 'rooms') return r.status === 'free' ? { ...r, text: `${r.text}, ${count}` } : { ...r, notes: [...r.notes, count] }
    const own = r.status === 'free' ? r.notes : [r.text, ...r.notes]
    return { ...r, status: 'rooms', text: `über die Zimmer vermietet, ${count}`, free: false, notes: own }
  })
}
