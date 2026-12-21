// Die Tabelle der Wohnungen (#1051, Entwurf 2026-12-19-tabellen-design.md, Abschnitt 1): je Einheit Lage, Fläche, Mieter,
// Kaltmiete heute und je m², Stand, auf Wunsch über alle Objekte. Stand, Mieter und Kaltmiete kommen aus `occupancyRows`
// (dieselbe Regel wie im Fenster „Belegung“, keine zweite); hier nur, was die Tabelle daraus macht. Rein, „heute“ kommt
// herein.
import { fmtEuro } from './api'
import { occupancyRows, type OccupancyRow, type OccupancyStatus } from './occupancy'
import { UNIT_KIND_LABELS } from '../../shared/unitKind.ts'
import type { Tenancy, Unit, UnitKind } from '../../shared/types.ts'
import { centsSearchText, type TableFilter, type TableSpec } from './tableView'

export type UnitTableRow = {
  // Objekt und Einheit, eindeutig auch über alle Objekte
  key: string
  propertyId: string
  propertyName: string
  unit: Unit
  room: boolean
  // Die Wohnung eines Zimmers (Schlüssel und Name)
  parentKey: string | null
  parentName: string | null
  hasRooms: boolean
  kind: UnitKind | null
  // Laufende Mieter heute; ohne laufendes Mietverhältnis leer
  tenants: string[]
  // Ein künftiges Mietverhältnis, solange keines läuft: „ab 01.02.2027: Name“
  upcoming: string | null
  // Kaltmiete heute; laufen mehrere Mietverhältnisse zugleich (WG ohne Zimmer, Überschneidung #204), ihre Summe, denn
  // die Wohnung trägt beide (Integrationsdurchsicht). `null`: keines oder keine Miete erfasst
  rentCents: number | null
  // Die Mieten einzeln, in der Reihenfolge der Mieter; mehr als eine nur bei mehreren laufenden
  rentParts: number[]
  rentMissing: boolean
  // Inklusiv- oder Warmmiete (`costModel`/`heatingModel` `inclusive`): enthält Nebenkosten, deshalb kein Wert je m² (Durchsicht S4)
  rentInclusive: boolean
  // Kaltmiete je m² in Cent (ungerundet zum Sortieren); `null` ohne Miete oder Fläche
  perM2Cents: number | null
  status: OccupancyStatus
  // Stand ohne Mietername (der steht in der Spalte Mieter)
  statusText: string
  statusNotes: string[]
  free: boolean
}

export type UnitTablePart = { propertyId: string; propertyName: string; units: readonly Unit[]; tenancies: readonly Tenancy[] }

// Reihenfolge des Stands beim Sortieren: belegt zuerst, frei zuletzt
const STATUS_ORDER: Record<OccupancyStatus, number> = { rented: 0, rooms: 1, withFlat: 2, upcoming: 3, self: 4, free: 5 }

function shortStatus(r: OccupancyRow): string {
  if (r.status === 'rented') {
    const current = r.tenancies.find((t) => t.state === 'current')
    return current ? `vermietet ${current.period}` : 'vermietet'
  }
  if (r.status === 'upcoming') {
    const future = r.tenancies.filter((t) => t.state === 'future').at(-1)
    return future ? `vermietet ${future.period}` : 'vermietet ab später'
  }
  return r.text
}

// Die Hinweise des Stands ohne Namen, soweit sie einen nennen, bleiben wie in der Belegung: Sie sagen, wer zugleich oder
// danach einzieht, und das steht nirgends sonst in der Zeile.
export function unitTableRows(parts: readonly UnitTablePart[], today: string): UnitTableRow[] {
  return parts.flatMap((part) => {
    const byId = new Map(part.units.map((u) => [u.id, u]))
    const tenancyById = new Map(part.tenancies.map((t) => [t.id, t]))
    return occupancyRows(part.units, part.tenancies, today).flatMap((r): UnitTableRow[] => {
      const unit = byId.get(r.unitId)
      if (!unit) return []
      const current = r.tenancies.filter((t) => t.state === 'current')
      const future = r.tenancies.filter((t) => t.state === 'future').at(-1)
      const parts = current.flatMap((t) => (t.rentCents !== null ? [t.rentCents] : []))
      const rent = parts.length > 0 ? parts.reduce((a, b) => a + b, 0) : null
      const inclusive = current.some((t) => {
        const contract = tenancyById.get(t.id)
        return contract !== undefined && (contract.costModel === 'inclusive' || contract.heatingModel === 'inclusive')
      })
      const area = unit.areaM2 > 0 ? unit.areaM2 : null
      const parent = r.parentId !== null ? byId.get(r.parentId) : undefined
      return [{
        key: `${part.propertyId}:${unit.id}`,
        propertyId: part.propertyId,
        propertyName: part.propertyName,
        unit,
        room: r.room,
        parentKey: r.parentId !== null ? `${part.propertyId}:${r.parentId}` : null,
        parentName: parent?.name ?? null,
        hasRooms: r.hasRooms,
        kind: r.kind,
        tenants: current.map((t) => t.tenantName),
        upcoming: current.length === 0 && future ? `${future.period}: ${future.tenantName}` : null,
        rentCents: rent,
        rentParts: parts,
        rentMissing: parts.length < current.length,
        rentInclusive: inclusive,
        perM2Cents: rent !== null && area !== null && !inclusive ? rent / area : null,
        status: r.status,
        statusText: shortStatus(r),
        statusNotes: r.notes,
        free: r.free,
      }]
    })
  })
}

export const INCLUSIVE_NOTE = 'inkl. Nebenkosten'
export const perM2Text = (cents: number | null): string => (cents === null ? '' : fmtEuro(Math.round(cents)))

// Größenklassen, wie Mietspiegel sie oft bilden (#1041: Vergleichswohnungen innerhalb einer Größe). Klassiert werden nur
// Wohnungen (Art Wohnung oder ohne Art) mit Fläche und keine Zimmer; Stellplätze und Lager verfälschten sonst
// „unter 40 m²“ (Gegenprüfung M9).
export const SIZE_CLASSES: readonly { id: string; label: string; from: number; to: number }[] = [
  { id: 'size-40', label: 'unter 40 m²', from: 0, to: 40 },
  { id: 'size-60', label: '40 bis unter 60 m²', from: 40, to: 60 },
  { id: 'size-80', label: '60 bis unter 80 m²', from: 60, to: 80 },
  { id: 'size-100', label: '80 bis unter 100 m²', from: 80, to: 100 },
  { id: 'size-more', label: 'ab 100 m²', from: 100, to: Number.POSITIVE_INFINITY },
]
const classified = (r: UnitTableRow): boolean => !r.room && (r.kind === null || r.kind === 'wohnung') && r.unit.areaM2 > 0

const FILTERS: TableFilter<UnitTableRow>[] = [
  { id: 'rented', label: 'Vermietet', group: 'Stand', test: (r) => r.status === 'rented' || r.status === 'rooms' },
  { id: 'free', label: 'Frei', group: 'Stand', test: (r) => r.free },
  { id: 'self', label: 'Selbst genutzt', group: 'Stand', test: (r) => r.status === 'self' },
  ...SIZE_CLASSES.map((c): TableFilter<UnitTableRow> => ({
    id: c.id, label: c.label, group: 'Größe', test: (r) => classified(r) && r.unit.areaM2 >= c.from && r.unit.areaM2 < c.to,
  })),
  ...(Object.keys(UNIT_KIND_LABELS) as UnitKind[]).map((k): TableFilter<UnitTableRow> => ({
    id: `kind-${k}`, label: UNIT_KIND_LABELS[k], group: 'Art', test: (r) => (r.kind ?? 'wohnung') === k,
  })),
]

// Die Spalten zum Sortieren, nur die gezeigten: „Objekt“ über alle Objekte, „Lage“ mit einem Geschoss. MEA (sein Kopf ist
// der Begriff des Lexikons, ein Knopf) und die Kostenverteilung sortieren nicht.
export function unitTableSpec({ all, floor }: { all: boolean; floor: boolean }): TableSpec<UnitTableRow> {
  return {
    key: (r) => r.key,
    parent: (r) => r.parentKey,
    text: (r) => [
      r.propertyName, r.unit.name, r.unit.floor ?? '', r.unit.notes ?? '', r.kind ? UNIT_KIND_LABELS[r.kind] : '',
      ...r.tenants, r.upcoming ?? '', r.statusText, r.rentCents !== null ? centsSearchText(r.rentCents) : '',
      r.rentInclusive ? INCLUSIVE_NOTE : '',
    ].join(' '),
    columns: [
      ...(all ? [{ id: 'property', label: 'Objekt', value: (r: UnitTableRow) => r.propertyName }] : []),
      { id: 'name', label: 'Name', value: (r) => r.unit.name },
      ...(floor ? [{ id: 'floor', label: 'Lage', value: (r: UnitTableRow) => r.unit.floor ?? null }] : []),
      { id: 'area', label: 'Wohnfläche', value: (r) => (r.unit.areaM2 > 0 ? r.unit.areaM2 : null) },
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenants[0] ?? null },
      // Inklusiv- und Warmmieten enthalten Nebenkosten: ans Ende wie bei je m², nicht zwischen die Nettokaltmieten
      { id: 'rent', label: 'Kaltmiete heute', value: (r) => (r.rentInclusive ? null : r.rentCents) },
      { id: 'perM2', label: 'Kaltmiete je m²', value: (r) => r.perM2Cents },
      // Durchsicht K6: innerhalb des Stands nach Namen
      { id: 'status', label: 'Stand', value: (r) => STATUS_ORDER[r.status], then: (r) => r.unit.name },
    ],
    filters: FILTERS,
  }
}
