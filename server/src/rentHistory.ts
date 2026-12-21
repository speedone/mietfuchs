// Miete im Verlauf (#1107, Seite „Auswertungen“, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md): je
// Wohnung eines Objekts die Kaltmiete am 1. Januar jedes Jahres und heute, je m², die letzte Änderung und der Abstand der
// Wohnungen untereinander. Rein und ohne Datenbank.
//
// **Keine zweite Rechnung.** Die Kaltmiete ist die Stufe der Staffel des Monats über `rateAtMonth` (shared/monthRate.ts),
// dieselbe Stelle, aus der `monthSoll` das Soll der Kaltmiete im Mietkonto für einen vollen Monat nimmt. Ohne Stufe im
// Monat steht keine Miete da (das Mietkonto fordert dann 0). Die Fläche ist `Unit.areaM2` wie in der Übersicht der
// Mieterhöhungen, je m² abgerundet wie bei den Vergleichswohnungen (rentComparables.ts). Wohnraum wie dort: Gewerbe,
// Stellplatz und Lager (`isNonResidential`, je Stichtag) fehlen. Gleichheit mit dem Mietkonto: api-miete-verlauf.test.ts.
import type { Tenancy, Unit } from '../../shared/types.ts'
import { rateAtMonth } from '../../shared/monthRate.ts'
import { garageLike, isNonResidential, kindAt } from '../../shared/unitKind.ts'
import { compareName } from '../../shared/compareName.ts'
import {
  RENT_CHANGE_LABELS, RENT_HISTORY_CSV_HEADER,
  type RentHistoryCell, type RentHistoryChangeKind, type RentHistoryColumn, type RentHistoryReport, type RentHistorySpread, type RentHistorySpreadCell, type RentHistoryUnit,
} from '../../shared/rentHistory.ts'
import { compareText } from './apportion.ts'
import { csvField, euro, textField } from './taxReceipts.ts'

export type RentHistoryUnitInput = Pick<Unit, 'id' | 'propertyId' | 'name' | 'areaM2'> & Partial<Pick<Unit, 'parentUnitId' | 'kind' | 'kindChanges'>>
export type RentHistoryTenancy = Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end' | 'baseRents'>
  & Partial<Pick<Tenancy, 'costModel' | 'heatingModel' | 'parking' | 'persons' | 'personHistory'>>
export type RentHistoryInput = {
  property: { id: string; name: string; archivedOn?: string | null }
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
// Personen am Tag laut Staffel, sonst die Angabe am Mietverhältnis; unbekannt `null`
function personsOn(t: RentHistoryTenancy, day: string): number | null {
  let found: number | null = null
  for (const p of [...(t.personHistory ?? [])].sort((a, b) => compareText(a.from, b.from))) if (compareText(p.from, day) <= 0) found = p.persons
  return found ?? (typeof t.persons === 'number' ? t.persons : null)
}

type UnitView = { unit: RentHistoryUnitInput; parent: RentHistoryUnitInput | undefined }
const kindOn = (v: UnitView, day: string) => kindAt(v.unit, day, v.parent)

// Die Zelle am Stichtag; `null` ohne Mietverhältnis oder wenn die Einheit an dem Tag kein Wohnraum ist (Durchsicht C2).
function cellOn(v: UnitView, own: readonly RentHistoryTenancy[], day: string): RentHistoryCell | null {
  const kind = kindOn(v, day)
  if (isNonResidential(kind)) return null
  const t = tenancyOn(own, day)
  if (!t) return null
  const month = day.slice(0, 7)
  const rentCents = t.baseRents.some((r) => compareText(r.from, month) <= 0) ? rateAtMonth(t.baseRents, month) : null
  const perM2Cents = rentCents === null ? null : perM2Of(rentCents, v.unit.areaM2)
  const inclusive = inclusiveOf(t)
  const withParking = t.parking === 'included'
  // Wie `garageLike` (shared/unitKind.ts): ohne Art vermutet, wenn vermietet ohne Bewohner (Durchsicht C6)
  const isGarageLike = garageLike(kind, personsOn(t, day) === 0, v.unit.areaM2)
  // Im Abstand nur Nettokaltmieten über 0 mit Fläche, wie die Vergleichswohnungen (rentComparables.ts)
  const inSpread = perM2Cents !== null && rentCents !== null && rentCents > 0 && !inclusive && !withParking && !isGarageLike
  return { tenancyId: t.id, tenantName: t.tenantName, rentCents, perM2Cents, inclusive, withParking, garageLike: isGarageLike, inSpread }
}

// Die letzte Änderung bis zum laufenden Monat. Stufen bis zum Monat des Einzugs gehören zur Neuvermietung (Tag des
// Beginns), beginnt die erste später, ist sie `firstRecorded`; eine Stufe mit demselben Betrag wie davor ist keine Änderung (Durchsicht C4).
function lastChangeOf(t: RentHistoryTenancy | null, today: string): RentHistoryUnit['lastChange'] {
  if (!t) return null
  const month = today.slice(0, 7)
  const startMonth = t.start.slice(0, 7)
  const upTo = [...t.baseRents].sort((a, b) => compareText(a.from, b.from)).filter((r) => compareText(r.from, month) <= 0)
  if (upTo.length === 0) return null
  let change: RentHistoryUnit['lastChange'] = { on: t.start, kind: 'newTenancy' }
  let rate: number | null = null
  for (const r of upTo) {
    if (compareText(r.from, startMonth) <= 0) {
      rate = r.monthlyCents
      continue
    }
    if (rate !== null && r.monthlyCents === rate) continue
    // Ohne Stufe bis zum Einzugsmonat ist die erste die erste erfasste Miete, keine Neuvermietung
    change = { on: `${r.from}-01`, kind: rate === null ? 'firstRecorded' : (r.reason ?? 'agreement') as RentHistoryChangeKind }
    rate = r.monthlyCents
  }
  return change
}

function spreadOf(units: readonly RentHistoryUnit[], room: boolean, columns: number): RentHistorySpread {
  const cells: (RentHistorySpreadCell | null)[] = []
  for (let i = 0; i < columns; i++) {
    const values = units.filter((u) => u.room === room).flatMap((u) => {
      const c = u.cells[i]
      return c && c.inSpread && c.perM2Cents !== null ? [c.perM2Cents] : []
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

// Wohnungen nach Namen (fest Deutsch), Zimmer unter ihrer Wohnung (Durchsicht C5)
function ordered(units: readonly RentHistoryUnitInput[]): RentHistoryUnitInput[] {
  const byName = (a: RentHistoryUnitInput, b: RentHistoryUnitInput) => compareName(a.name, b.name)
  const ids = new Set(units.map((u) => u.id))
  const top = units.filter((u) => !u.parentUnitId || !ids.has(u.parentUnitId)).sort(byName)
  return top.flatMap((u) => [u, ...units.filter((r) => r.parentUnitId === u.id).sort(byName)])
}

export function rentHistoryReport(input: RentHistoryInput): RentHistoryReport {
  const { property, today: now } = input
  // Archiviert (Integrationsdurchsicht 0.28, C5): Die Auswertung endet am Tag des Übergangs; was danach in der Staffel
  // steht, gehört nicht mehr zum eigenen Bestand. Ein Tag nach heute ändert nichts.
  const archivedOn = property.archivedOn && compareText(property.archivedOn, now) <= 0 ? property.archivedOn : null
  const today = archivedOn ?? now
  const own = ordered(input.units.filter((u) => u.propertyId === property.id))
  const byId = new Map(own.map((u) => [u.id, u]))
  const views: UnitView[] = own.map((unit) => ({ unit, parent: unit.parentUnitId ? byId.get(unit.parentUnitId) : undefined }))
  const tenanciesOf = new Map<string, RentHistoryTenancy[]>()
  for (const t of input.tenancies) {
    if (!byId.has(t.unitId)) continue
    tenanciesOf.set(t.unitId, [...(tenanciesOf.get(t.unitId) ?? []), t])
  }
  // Stichtage: der 1. Januar ab dem Jahr des frühesten Beginns bis zum laufenden Jahr, dazu heute; ist heute der
  // 1. Januar, nur eine Spalte für den Tag (Durchsicht C3). „Heute“ ist bei einem archivierten Objekt der Tag des Übergangs.
  const thisYear = Number(today.slice(0, 4))
  const starts = own.flatMap((u) => (tenanciesOf.get(u.id) ?? []).map((t) => Number(t.start.slice(0, 4))))
  const firstYear = starts.length > 0 ? Math.min(...starts) : thisYear
  const allColumns: RentHistoryColumn[] = []
  for (let y = firstYear; y <= thisYear; y++) if (`${y}-01-01` !== today) allColumns.push({ day: `${y}-01-01`, today: false })
  allColumns.push(archivedOn ? { day: today, today: true, archived: true } : { day: today, today: true })
  // Nur Einheiten, die an einem Stichtag Wohnraum sind (die Art je Stichtag, Durchsicht C2)
  const residential = views.filter((v) => allColumns.some((c) => !isNonResidential(kindOn(v, c.day))))
  const notResidential = views.length - residential.length
  const rowsAll = residential.map((v) => ({ v, cells: allColumns.map((c) => cellOn(v, tenanciesOf.get(v.unit.id) ?? [], c.day)) }))
  // Führende Stichtage ohne eingetragene Miete fallen weg; ohne jede Miete gibt es keinen (Durchsicht S1)
  const firstWith = allColumns.findIndex((_, i) => rowsAll.some((r) => r.cells[i]?.rentCents != null))
  const from = firstWith === -1 ? allColumns.length : firstWith
  const columns = allColumns.slice(from)
  const result: RentHistoryUnit[] = rowsAll.map(({ v, cells }) => ({
    unitId: v.unit.id,
    unitName: v.unit.name,
    room: Boolean(v.unit.parentUnitId),
    areaM2: v.unit.areaM2,
    cells: cells.slice(from),
    lastChange: isNonResidential(kindOn(v, today)) ? null : lastChangeOf(tenancyOn(tenanciesOf.get(v.unit.id) ?? [], today), today),
  }))
  const spreads = [spreadOf(result, false, columns.length)]
  if (result.some((u) => u.room)) spreads.push(spreadOf(result, true, columns.length))
  return { propertyId: property.id, propertyName: property.name, today: now, archivedOn, columns, units: result, spreads, notResidential }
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
