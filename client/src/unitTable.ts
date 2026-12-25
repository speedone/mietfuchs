// Die Tabelle der Wohnungen (#1051, Entwurf 2026-12-19-tabellen-design.md, Abschnitt 1): je Einheit Lage, Fläche, Mieter,
// Kaltmiete heute und je m², Stand, auf Wunsch über alle Objekte. Stand, Mieter und Kaltmiete kommen aus `occupancyRows`
// (dieselbe Regel wie im Fenster „Belegung“, keine zweite); hier nur, was die Tabelle daraus macht. Rein, „heute“ kommt
// herein.
import { fmtEuro } from './api'
import { compareLabel } from './tableView'
import { hasInclusiveRent, INCLUDED_TEXT, INCLUSIVE_NOTE, occupancyRows, type OccupancyRow, type OccupancyStatus } from './occupancy'
import { UNIT_KIND_LABELS } from '../../shared/unitKind.ts'
import { lockKeysText } from '../../shared/lockKeys.ts'
import type { Tenancy, Unit, UnitKind } from '../../shared/types.ts'
import { featureKey, uniqueFeatures } from '../../shared/unitFeatures.ts'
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
  // Dieselben mit Kennung, für den Weg zur Akte (#1168)
  running: { id: string; name: string }[]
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
      // Ein zugeordneter Stellplatz (#1313) hat keine Kaltmiete; seine Miete steht als Hinweis und zählt in keiner Summe mit
      const contracts = current.filter((t) => t.asParking === undefined)
      const parkingNotes = current.flatMap((t) => (t.asParking === undefined ? [] : [t.asParking.included ? `Stellplatzmiete ${INCLUDED_TEXT}` : t.rentCents !== null ? `Stellplatzmiete ${fmtEuro(t.rentCents)}` : 'Stellplatzmiete nicht erfasst']))
      const parts = contracts.flatMap((t) => (t.rentCents !== null ? [t.rentCents] : []))
      const rent = parts.length > 0 ? parts.reduce((a, b) => a + b, 0) : null
      const inclusive = contracts.some((t) => {
        const contract = tenancyById.get(t.id)
        return contract !== undefined && hasInclusiveRent(contract)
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
        running: current.map((t) => ({ id: t.id, name: t.tenantName })),
        upcoming: current.length === 0 && future ? `${future.period}: ${future.tenantName}` : null,
        rentCents: rent,
        rentParts: parts,
        rentMissing: parts.length < contracts.length,
        rentInclusive: inclusive,
        perM2Cents: rent !== null && area !== null && !inclusive ? rent / area : null,
        status: r.status,
        statusText: shortStatus(r),
        statusNotes: [...r.notes, ...parkingNotes],
        free: r.free,
      }]
    })
  })
}

export { INCLUSIVE_NOTE }
export const PER_M2_HINT = `Mieten ${INCLUSIVE_NOTE} haben keinen Wert je m² und fallen heraus.`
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
export function sizeGroup(areaM2: number): { key: string; label: string; order: number } | null {
  const c = SIZE_CLASSES.find((x) => areaM2 >= x.from && areaM2 < x.to)
  return c ? { key: c.id, label: c.label, order: c.from } : null
}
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

// „1 Zimmer“, „2 Zimmer“, „2,5 Zimmer“ (#1139): je Zimmerzahl im Bestand ein Chip, genau wie sie an der Wohnung steht
const roomsLabel = (n: number): string => `${n.toLocaleString('de-DE')} Zimmer`
const STATUS_GROUPS: Record<OccupancyStatus, { label: string; order: number }> = {
  rented: { label: 'Vermietet', order: 0 }, rooms: { label: 'Vermietet', order: 0 }, withFlat: { label: 'Mit der Wohnung vermietet', order: 1 },
  self: { label: 'Selbst genutzt', order: 2 }, upcoming: { label: 'Frei', order: 3 }, free: { label: 'Frei', order: 3 },
}

// Was die Tabelle aus ihren Zeilen anbietet: Zimmerzahlen, Merkmale (#1156) und, über mehrere Objekte, diese. Als Text, damit die Seite die
// Beschreibung nur neu baut, wenn sich daran etwas ändert (sonst rechnete jede Eingabe alles neu).
export type UnitChoices = { rooms: readonly number[]; features: readonly string[]; properties: readonly { id: string; name: string }[]; lockKeys?: true }
export function unitChoices(rows: readonly UnitTableRow[]): UnitChoices {
  const names = new Map(rows.map((r) => [r.propertyId, r.propertyName]))
  return {
    rooms: [...new Set(rows.flatMap((r) => (r.unit.rooms != null && r.unit.rooms > 0 ? [r.unit.rooms] : [])))].sort((a, b) => a - b),
    features: uniqueFeatures(rows.flatMap((r) => r.unit.features ?? [])).sort(compareLabel),
    ...(rows.some((r) => (r.unit.lockKeys ?? []).length > 0) ? { lockKeys: true as const } : {}),
    properties: names.size < 2 ? [] : [...names].map(([id, name]) => ({ id, name })).sort((a, b) => compareLabel(a.name, b.name)),
  }
}

// Ein Zimmer liegt in der Fläche seiner Wohnung: Stehen beide in der Gruppe, zählt nur die Wohnung.
export function areaSum(rows: readonly UnitTableRow[]): number | null {
  const keys = new Set(rows.map((r) => r.key))
  const counted = rows.filter((r) => r.unit.areaM2 > 0 && !(r.parentKey !== null && keys.has(r.parentKey)))
  return counted.length === 0 ? null : counted.reduce((a, r) => a + r.unit.areaM2, 0)
}
// Steht die Wohnung in einer anderen Gruppe (Zimmerzahl, Größe), zählt ihr Zimmer hier und dort: Die Gruppen zusammen ergeben
// dann mehr als das Gesamt, und das sagt der Vermerk.
export function areaNote(rows: readonly UnitTableRow[]): string | null {
  const keys = new Set(rows.map((r) => r.key))
  const n = rows.filter((r) => r.unit.areaM2 > 0 && r.parentKey !== null && !keys.has(r.parentKey)).length
  return n === 0 ? null : `${n} Zimmer, auch in der Fläche ${n === 1 ? 'seiner' : 'ihrer'} Wohnung enthalten`
}
// Die Kaltmieten; was keine ist oder fehlt, sagt der Vermerk, statt still zu fehlen.
export function rentNote(inclusive: number, missing: number): string | null {
  const parts = [
    ...(inclusive > 0 ? [`ohne ${inclusive} ${inclusive === 1 ? 'Miete' : 'Mieten'} ${INCLUSIVE_NOTE}`] : []),
    ...(missing > 0 ? [`${missing} nicht erfasst`] : []),
  ]
  return parts.length > 0 ? parts.join(', ') : null
}
const netRent = (r: UnitTableRow): number | null => (r.rentInclusive ? null : r.rentCents)

// Merkmale einer Einheit als Text, wie sie in Zeile, Druck und Datei stehen (#1156)
export const featureFilterId = (name: string): string => `feature-${featureKey(name)}`
export const featuresText = (r: Pick<UnitTableRow, 'unit'>): string | null => ((r.unit.features ?? []).length > 0 ? (r.unit.features ?? []).join(', ') : null)

// Die Spalten zum Sortieren, nur die gezeigten: „Objekt“ über alle Objekte, „Lage“ mit einem Geschoss. MEA (sein Kopf ist
// der Begriff des Lexikons, ein Knopf) und die Kostenverteilung sortieren nicht.
export function unitTableSpec({ all, floor, mea = false, choices = { rooms: [], features: [], properties: [] } }: { all: boolean; floor: boolean; mea?: boolean; choices?: UnitChoices }): TableSpec<UnitTableRow> {
  return {
    key: (r) => r.key,
    parent: (r) => r.parentKey,
    text: (r) => [
      r.propertyName, r.unit.name, r.unit.floor ?? '', r.unit.notes ?? '', r.kind ? UNIT_KIND_LABELS[r.kind] : '',
      ...r.tenants, r.upcoming ?? '', r.statusText, r.rentCents !== null ? centsSearchText(r.rentCents) : '',
      r.rentInclusive ? INCLUSIVE_NOTE : '', featuresText(r) ?? '', lockKeysText(r.unit.lockKeys),
    ].join(' '),
    columns: [
      ...(all ? [{ id: 'property', label: 'Objekt', value: (r: UnitTableRow) => r.propertyName }] : []),
      { id: 'name', label: 'Name', value: (r) => r.unit.name, show: (r) => (r.room && r.parentName !== null ? `${r.unit.name} (Zimmer in ${r.parentName})` : r.unit.name) },
      ...(floor ? [{ id: 'floor', label: 'Lage', value: (r: UnitTableRow) => r.unit.floor ?? null }] : []),
      { id: 'kind', label: 'Art', value: (r) => UNIT_KIND_LABELS[r.kind ?? 'wohnung'], in: ['csv'] },
      { id: 'rooms', label: 'Zimmer', value: (r) => r.unit.rooms ?? null, format: 'number', in: ['print', 'csv'] },
      { id: 'area', label: 'Wohnfläche', value: (r) => (r.unit.areaM2 > 0 ? r.unit.areaM2 : null), format: 'area' },
      ...(mea ? [{ id: 'mea', label: 'MEA', value: (r: UnitTableRow) => r.unit.mea ?? null, format: 'number', in: ['print', 'csv'] } as const] : []),
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenants[0] ?? null, show: (r) => (r.tenants.length > 0 ? r.tenants.join(', ') : r.upcoming) },
      // Inklusiv- und Warmmieten enthalten Nebenkosten: ans Ende wie bei je m², nicht zwischen die Nettokaltmieten
      { id: 'rent', label: 'Kaltmiete heute', value: netRent, show: (r) => r.rentCents, format: 'cents' },
      { id: 'perM2', label: 'Kaltmiete je m²', value: (r) => r.perM2Cents, format: 'cents' },
      // Durchsicht K6: innerhalb des Stands nach Namen
      { id: 'status', label: 'Stand', value: (r) => STATUS_ORDER[r.status], then: (r) => r.unit.name, show: (r) => r.statusText },
      // Was unter Miete und Stand in der Zeile steht: Ohne den Vermerk gälte eine Inklusivmiete auf dem Papier als Kaltmiete.
      { id: 'hint', label: 'Hinweis', value: (r) => [...(r.rentInclusive && r.rentCents !== null ? [`Miete ${INCLUSIVE_NOTE}`] : []), ...(r.rentMissing ? ['Miete nicht erfasst'] : []), ...r.statusNotes].join('; ') || null, in: ['print', 'csv'] },
      { id: 'notes', label: 'Notiz', value: (r) => r.unit.notes ?? null, in: ['print', 'csv'] },
      // Am Schirm steht es unter dem Namen; hinten, damit die übrigen Spalten der Datei an ihrem Platz bleiben
      ...(choices.features.length > 0 ? [{ id: 'features', label: 'Merkmale', value: featuresText, in: ['print', 'csv'] } as const] : []),
      ...(choices.lockKeys ? [{ id: 'lockKeys', label: 'Schlüssel', value: (r: UnitTableRow) => lockKeysText(r.unit.lockKeys) || null, in: ['print', 'csv'] } as const] : []),
    ],
    filters: [
      ...choices.properties.map((p): TableFilter<UnitTableRow> => ({ id: `property-${p.id}`, label: p.name, group: 'Objekt', test: (r) => r.propertyId === p.id })),
      ...FILTERS.filter((f) => f.group === 'Stand'),
      ...choices.rooms.map((n): TableFilter<UnitTableRow> => ({ id: `rooms-${n}`, label: roomsLabel(n), group: 'Zimmer', test: (r) => r.unit.rooms === n })),
      ...choices.features.map((name): TableFilter<UnitTableRow> => {
        const key = featureKey(name)
        return { id: featureFilterId(name), label: name, group: 'Merkmale', match: 'all', test: (r) => (r.unit.features ?? []).some((x) => featureKey(x) === key) }
      }),
      ...FILTERS.filter((f) => f.group !== 'Stand'),
    ],
    ranges: [
      { id: 'area', label: 'Wohnfläche', unit: 'm²', kind: 'number', value: (r) => (r.unit.areaM2 > 0 ? r.unit.areaM2 : null) },
      { id: 'perM2', label: 'Kaltmiete je m²', unit: '€', kind: 'cents', hint: PER_M2_HINT, value: (r) => r.perM2Cents },
      { id: 'rooms', label: 'Zimmer', unit: 'Zimmer', kind: 'number', value: (r) => r.unit.rooms ?? null },
    ],
    groupings: [
      ...(all ? [{ id: 'property', label: 'Objekt', of: (r: UnitTableRow) => ({ key: r.propertyId, label: r.propertyName }) }] : []),
      { id: 'status', label: 'Stand', of: (r) => { const g = STATUS_GROUPS[r.status]; return { key: g.label, ...g } } },
      ...(choices.rooms.length > 0 ? [{ id: 'rooms', label: 'Zimmerzahl', none: 'Ohne Zimmerzahl', of: (r: UnitTableRow) => (r.unit.rooms != null && r.unit.rooms > 0 ? { key: String(r.unit.rooms), label: roomsLabel(r.unit.rooms), order: r.unit.rooms } : null) }] : []),
      { id: 'size', label: 'Größe', none: 'Ohne Größenklasse (Zimmer, keine Wohnung oder ohne Fläche)', of: (r) => (classified(r) ? sizeGroup(r.unit.areaM2) : null) },
      { id: 'kind', label: 'Art', of: (r) => ({ key: r.kind ?? 'wohnung', label: UNIT_KIND_LABELS[r.kind ?? 'wohnung'] }) },
    ],
    sums: [
      { label: 'Wohnfläche', format: 'area', of: areaSum, note: areaNote },
      {
        label: 'Kaltmiete', format: 'cents', of: (rows) => { const list = rows.map(netRent).filter((c) => c !== null); return list.length === 0 ? null : list.reduce((a, b) => a + b, 0) },
        note: (rows) => rentNote(rows.filter((r) => r.rentInclusive && r.rentCents !== null).length, rows.filter((r) => r.rentMissing).length),
      },
    ],
  }
}
