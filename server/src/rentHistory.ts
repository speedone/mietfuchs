// Miete im Verlauf (#1107, Seite „Auswertungen“, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md): je
// Wohnung eines Objekts die Kaltmiete am 1. Januar jedes Jahres und heute, je m², die letzte Änderung und der Abstand der
// Wohnungen untereinander. Rein und ohne Datenbank.
//
// **Keine zweite Rechnung.** Die Kaltmiete ist die Stufe der Staffel des Monats über `rateAtMonth` (shared/monthRate.ts),
// dieselbe Stelle, aus der `monthSoll` das Soll der Kaltmiete im Mietkonto für einen vollen Monat nimmt. Ohne Stufe im
// Monat steht keine Miete da (das Mietkonto fordert dann 0). Die Fläche ist `Unit.areaM2` wie in der Übersicht der
// Mieterhöhungen, je m² abgerundet wie bei den Vergleichswohnungen (rentComparables.ts). Wohnraum wie dort: Gewerbe,
// Stellplatz und Lager (`isNonResidential` am heutigen Tag) fehlen. Gleichheit mit dem Mietkonto: api-miete-verlauf.test.ts.
import type { Tenancy, Unit } from '../../shared/types.ts'
import { rateAtMonth } from '../../shared/monthRate.ts'
import { isNonResidential, kindAt } from '../../shared/unitKind.ts'
import {
  RENT_CHANGE_LABELS, RENT_HISTORY_CSV_HEADER,
  type RentHistoryCell, type RentHistoryChangeKind, type RentHistoryColumn, type RentHistoryReport, type RentHistorySpread, type RentHistorySpreadCell, type RentHistoryUnit,
} from '../../shared/rentHistory.ts'
import { compareText } from './apportion.ts'
import { csvField, euro, textField } from './taxReceipts.ts'

export type RentHistoryUnitInput = Pick<Unit, 'id' | 'propertyId' | 'name' | 'areaM2'> & Partial<Pick<Unit, 'parentUnitId' | 'kind' | 'kindChanges'>>
export type RentHistoryTenancy = Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end' | 'baseRents'> & Partial<Pick<Tenancy, 'costModel' | 'heatingModel'>>
export type RentHistoryInput = {
  property: { id: string; name: string }
  units: readonly RentHistoryUnitInput[]
  tenancies: readonly RentHistoryTenancy[]
  today: string
}

const hundredths = (areaM2: number): number => Math.round(areaM2 * 100)
// Wie die Vergleichswohnungen der Mieterhöhung (rentComparables.ts): auf den Cent abgerundet
export const perM2Of = (rentCents: number, areaM2: number): number | null =>
  hundredths(areaM2) > 0 ? Math.floor((rentCents * 100) / hundredths(areaM2)) : null

// Das Mietverhältnis am Tag; laufen zwei zugleich (überlappend erfasst), das jüngste wie in der Belegung.
function tenancyOn(own: readonly RentHistoryTenancy[], day: string): RentHistoryTenancy | null {
  let found: RentHistoryTenancy | null = null
  for (const t of own) {
    if (compareText(t.start, day) > 0 || (t.end !== null && compareText(t.end, day) < 0)) continue
    if (found === null || compareText(t.start, found.start) > 0) found = t
  }
  return found
}

const inclusiveOf = (t: RentHistoryTenancy): boolean => t.costModel === 'inclusive' || t.heatingModel === 'inclusive'

function cellOn(own: readonly RentHistoryTenancy[], day: string, areaM2: number): RentHistoryCell | null {
  const t = tenancyOn(own, day)
  if (!t) return null
  const month = day.slice(0, 7)
  const rentCents = t.baseRents.some((r) => compareText(r.from, month) <= 0) ? rateAtMonth(t.baseRents, month) : null
  return { tenancyId: t.id, tenantName: t.tenantName, rentCents, perM2Cents: rentCents === null ? null : perM2Of(rentCents, areaM2), inclusive: inclusiveOf(t) }
}

// Die letzte Stufe bis zum laufenden Monat; die erste des Mietverhältnisses ist die Neuvermietung (Tag des Beginns).
function lastChangeOf(t: RentHistoryTenancy | null, today: string): RentHistoryUnit['lastChange'] {
  if (!t) return null
  const month = today.slice(0, 7)
  const sorted = [...t.baseRents].sort((a, b) => compareText(a.from, b.from))
  const upTo = sorted.filter((r) => compareText(r.from, month) <= 0)
  const last = upTo.at(-1)
  if (!last) return null
  if (upTo.length === 1) return { on: t.start, kind: 'newTenancy' }
  const kind: RentHistoryChangeKind = last.reason ?? 'agreement'
  return { on: `${last.from}-01`, kind }
}

function spreadOf(units: readonly RentHistoryUnit[], room: boolean, columns: number): RentHistorySpread {
  const cells: (RentHistorySpreadCell | null)[] = []
  for (let i = 0; i < columns; i++) {
    const values = units.filter((u) => u.room === room).flatMap((u) => {
      const c = u.cells[i]
      return c && !c.inclusive && c.perM2Cents !== null ? [c.perM2Cents] : []
    })
    if (values.length < 2) {
      cells.push(null)
      continue
    }
    const minCents = Math.min(...values)
    const maxCents = Math.max(...values)
    cells.push({ minCents, maxCents, spreadCents: maxCents - minCents, count: values.length })
  }
  return { group: room ? 'rooms' : 'flats', cells }
}

export function rentHistoryReport(input: RentHistoryInput): RentHistoryReport {
  const { property, today } = input
  const own = input.units.filter((u) => u.propertyId === property.id)
  const byId = new Map(own.map((u) => [u.id, u]))
  let notResidential = 0
  const units = own.filter((u) => {
    const parent = u.parentUnitId ? byId.get(u.parentUnitId) : undefined
    const residential = !isNonResidential(kindAt(u, today, parent))
    if (!residential) notResidential++
    return residential
  })
  const tenanciesOf = new Map<string, RentHistoryTenancy[]>()
  for (const t of input.tenancies) {
    if (!byId.has(t.unitId)) continue
    tenanciesOf.set(t.unitId, [...(tenanciesOf.get(t.unitId) ?? []), t])
  }
  // Stichtage: der 1. Januar ab dem Jahr des frühesten Beginns bis zum laufenden Jahr, dazu heute
  const thisYear = Number(today.slice(0, 4))
  const starts = units.flatMap((u) => (tenanciesOf.get(u.id) ?? []).map((t) => Number(t.start.slice(0, 4))))
  const firstYear = starts.length > 0 ? Math.min(...starts) : thisYear
  const allColumns: RentHistoryColumn[] = []
  for (let y = firstYear; y <= thisYear; y++) allColumns.push({ day: `${y}-01-01`, today: false })
  allColumns.push({ day: today, today: true })
  const rowsAll = units.map((u) => ({ u, cells: allColumns.map((c) => cellOn(tenanciesOf.get(u.id) ?? [], c.day, u.areaM2)) }))
  // Führende Stichtage ohne irgendeine Miete fallen weg; ohne jede Miete gibt es keinen
  const firstWith = allColumns.findIndex((_, i) => rowsAll.some((r) => r.cells[i] != null))
  const from = firstWith === -1 ? allColumns.length : firstWith
  const columns = allColumns.slice(from)
  const result: RentHistoryUnit[] = rowsAll.map(({ u, cells }) => ({
    unitId: u.id,
    unitName: u.name,
    room: Boolean(u.parentUnitId),
    areaM2: u.areaM2,
    cells: cells.slice(from),
    lastChange: lastChangeOf(tenancyOn(tenanciesOf.get(u.id) ?? [], today), today),
  }))
  const spreads = [spreadOf(result, false, columns.length)]
  if (result.some((u) => u.room)) spreads.push(spreadOf(result, true, columns.length))
  return { propertyId: property.id, propertyName: property.name, today, columns, units: result, spreads, notResidential }
}

const dayText = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const AREA = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2, useGrouping: false })

// Die Datei für eine Tabellenkalkulation wie die übrigen CSV-Dateien (taxReceipts.ts): BOM, Semikolon, CRLF, Textfelder
// gegen Formeln entschärft. Je Einheit und Stichtag mit Mietverhältnis eine Zeile (Leerstand fehlt, eine Lücke wie in der
// Tabelle), die letzte Änderung nur in der Zeile von heute. Feste Kopfzeile, damit die Datei lesbar bleibt, wenn ein Jahr
// dazukommt.
export function rentHistoryCsv(r: RentHistoryReport): string {
  const lines = [RENT_HISTORY_CSV_HEADER]
  for (const u of r.units) {
    u.cells.forEach((c, i) => {
      const column = r.columns[i]
      if (!c || !column) return
      const change = column.today && u.lastChange ? [dayText(u.lastChange.on), csvField(RENT_CHANGE_LABELS[u.lastChange.kind])] : ['', '']
      lines.push([
        textField(u.unitName), u.room ? 'ja' : 'nein', AREA.format(u.areaM2), dayText(column.day), textField(c.tenantName),
        c.rentCents === null ? '' : euro(c.rentCents), c.perM2Cents === null ? '' : euro(c.perM2Cents), c.inclusive ? 'ja' : 'nein', ...change,
      ].join(';'))
    })
  }
  return `\ufeff${lines.join('\r\n')}\r\n`
}
