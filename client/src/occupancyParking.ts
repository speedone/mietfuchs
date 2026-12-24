// Stellplätze am Mietverhältnis (#829) als Zeilen der Belegung (#1276). Ein Posten ist keine Einheit: Er zählt in keiner Zahl der
// Einheiten, ist nie „frei“ (ob ein Platz ohne Mietverhältnis übrig ist, weiß Mietfuchs nur von einer Einheit) und trägt nur, was am
// Mietverhältnis steht. Rein, „heute“ kommt herein.
//
// - Beginn des eigenen Postens ist der Monat seiner ersten Stufe, wenn sie später liegt als der Einzug (dazugemietet); dieselbe
//   Regel wie `rentIn`: Eine Stufe im Monat nach dem Einzug gilt ab dem Einzug.
// - `later`: Mietverhältnis oder Posten beginnt erst nach heute.
// - Einheit und Posten haben keine Verbindung im Bestand. Gleiche Namen im selben Objekt sind nur ein Anlass für einen Hinweis an
//   der Einheit (`withSameNames`), nie für eine andere Zahl oder einen anderen Stand.
import { fmtDate } from './api'
import { parkingName, vatNote, type OccupancyRow, type VatOf } from './occupancy'
import { monthAfter, rentIn } from '../../shared/occupancy.ts'
import type { Tenancy, Unit } from '../../shared/types.ts'

export type ParkingLine = {
  tenancyId: string
  tenantName: string
  // Die Einheit des Mietverhältnisses; bei einem Zimmer dazu seine Wohnung (`flat`), `place` nennt beide
  unitId: string
  unitName: string
  flat: string | null
  place: string
  // Die eingetragene Bezeichnung, sonst leer
  label: string
  title: string
  // Beginn des Postens (JJJJ-MM-TT)
  start: string
  later: boolean
  // In der Kaltmiete der Einheit enthalten; dann gibt es keinen Betrag
  included: boolean
  text: string
  notes: string[]
  // Beim eigenen Posten die Stufe von heute, wie sie eingetragen ist; `null` auch, solange er nicht begonnen hat
  rentCents: number | null
  rentNote?: string
}

export function parkingLines(units: readonly Unit[], tenancies: readonly Tenancy[], today: string, vatOf?: VatOf): ParkingLine[] {
  const byId = new Map(units.map((u) => [u.id, u]))
  const month = today.slice(0, 7)
  return units.flatMap((u) => tenancies.filter((t) => t.unitId === u.id && t.parking !== undefined && t.parking !== null && (t.end === null || t.end >= today))
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
    .map((t): ParkingLine => {
      const parent = u.parentUnitId ? byId.get(u.parentUnitId) : undefined
      const included = t.parking === 'included'
      const startMonth = t.start.slice(0, 7)
      const steps = included ? [] : [...(t.parkingRents ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
      const first = steps[0]
      const start = first && first.from > monthAfter(startMonth) ? `${first.from}-01` : t.start
      const later = start > today
      const rentCents = included || later ? null : rentIn(steps, month, startMonth)
      const step = steps.filter((s) => s.from <= month).at(-1)
      const note = rentCents !== null ? vatNote(t, month, rentCents, vatOf) : null
      return {
        tenancyId: t.id, tenantName: t.tenantName, unitId: u.id, unitName: u.name, flat: parent?.name ?? null, place: parent ? `${parent.name} · ${u.name}` : u.name,
        label: t.parkingLabel?.trim() ?? '', title: parkingName(t), start, later, included, rentCents,
        text: later ? `vermietet ab ${fmtDate(start)} an ${t.tenantName}` : `vermietet an ${t.tenantName} seit ${fmtDate(start)}${t.end !== null ? `, bis ${fmtDate(t.end)}` : ''}`,
        // So endet ein Posten, dessen frühere Miete im Mietkonto stehen bleiben soll; ob der Platz zurück ist, steht nirgends
        notes: rentCents === 0 && step && step.from > startMonth ? [`seit ${fmtDate(`${step.from}-01`)} mit 0 € eingetragen`] : [],
        ...(note !== null ? { rentNote: note } : {}),
      }
    }))
}

const nameKey = (s: string): string => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de')

// Beide aus demselben Objekt
export function withSameNames(rows: readonly OccupancyRow[], lines: readonly ParkingLine[]): OccupancyRow[] {
  return rows.map((r) => {
    const same = lines.filter((l) => l.label !== '' && l.unitId !== r.unitId && nameKey(l.label) === nameKey(r.name))
    if (same.length === 0) return r
    return { ...r, notes: [...r.notes, ...same.map((l) => {
      const then = !r.free ? 'ist er doppelt erfasst' : l.later ? `ist er ab ${fmtDate(l.start)} vergeben` : 'ist er nicht frei'
      return `heißt wie der Stellplatz am Mietverhältnis von ${l.tenantName} (${l.place}): Ist es derselbe, ${then}`
    })] }
  })
}
