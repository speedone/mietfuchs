// „Objektvergleich“ (#1146), als reine Regel: je Objekt eine Zeile mit den Zahlen aus fünf vorhandenen Berichten, für ein Jahr. Hier wird
// nichts gerechnet, was es dort nicht gibt: Jede Zelle ist die Zahl des Berichts hinter ihrer Spalte, dieselbe, die er mit denselben
// Objekten und demselben Jahr zeigt. Die Spalten zählen verschieden (ein Tag, ein Abrechnungszeitraum, ein Kalenderjahr); jede sagt es im
// Kopf, und keine wird mit einer anderen verrechnet.
import { perM2, type MaintenanceHistory } from '../../shared/maintenanceHistory.ts'
import type { RentHistoryReport } from '../../shared/rentHistory.ts'
import { addSurplus, type SurplusProperty } from '../../shared/surplusYears.ts'
import type { VacancyReport } from '../../shared/vacancy.ts'
import { perM2Cents, unitsWithoutAreaNote } from '../../shared/costPerArea.ts'
import { fmtDate, fmtEuro } from './api'
import { propertyTable, startYear, sumYears as sumCosts, type AreaPart } from './costPerAreaView'
import { overallLabel } from './costsByUnitView'
import { listCsv } from './listExport'
import { sumYears as sumMaintenance } from './maintenanceHistoryView'
import { ownershipSummary } from './ownershipNote'
import type { PrintList } from './printList'
import { averageCents, sumAt } from './rentHistoryView'
import { NO_AMOUNT, printTable, reportTable, type ReportColumn, type ReportTable } from './reportList'
import type { ReportViewId } from './reports'
import { applyTable, EMPTY_TABLE_STATE, type TableSpec } from './tableView'
import { lostText, vacantUnits } from './vacancyReportView'
import { NOT_ESTIMATED, windowText } from './vacancyView'

export const COMPARISON_TITLE = 'Objektvergleich'
export const COMPARISON_NOTE = 'Die Zahlen sind dieselben wie in den Berichten zu jeder Spalte. Die Kaltmiete gilt für einen Monat, alles andere für das ganze Jahr. Die Betriebskosten stehen ohne Heizkosten da. Ein Strich heißt, dass es für dieses Jahr keine gibt; der Grund steht darunter. Ein Objekt mit hohen Kosten je m² ist nicht unbedingt teuer: Aufzug oder Hausmeister machen viel aus.'

// `ready` falsch: wird noch geladen. `failed`: Objekte, deren Antwort fehlt
export type Source<T> = { ready: boolean; data: ReadonlyMap<string, T>; failed: ReadonlySet<string> }
export type ComparisonSources = {
  rent: Source<RentHistoryReport>
  costs: Source<AreaPart['report']>
  vacancy: Source<VacancyReport>
  maintenance: Source<MaintenanceHistory>
  surplus: Source<SurplusProperty>
}
export type ComparisonColumnId = keyof ComparisonSources
// In dieser Reihenfolge; `view`: der Bericht hinter der Spalte
export const COMPARISON_COLUMNS: readonly { id: ComparisonColumnId; label: string; view: ReportViewId }[] = [
  { id: 'rent', label: 'Kaltmiete je m² und Monat', view: 'rentHistory' },
  { id: 'costs', label: 'Betriebskosten je m², ohne Heizkosten', view: 'costPerM2' },
  { id: 'vacancy', label: 'Leerstand', view: 'vacancy' },
  { id: 'maintenance', label: 'Instandhaltung', view: 'maintenance' },
  { id: 'surplus', label: 'Überschuss', view: 'surplus' },
]
export type ComparisonProperty = { id: string; name: string; archivedOn: string | null; ownedFrom: string | null }
// `values`: die Zahlen für die Datei; `reason`: warum es keine gibt oder was sie einschränkt
type Cell = { lines: string[]; values: (number | null)[]; reason: string }
const VALUES: Record<ComparisonColumnId, number> = { rent: 1, costs: 2, vacancy: 3, maintenance: 2, surplus: 1 }
export type ComparisonRow = ComparisonProperty & { cells: Record<ComparisonColumnId, Cell> }
export type ComparisonView = { year: number; rentOn: string; rows: ComparisonRow[]; table: ReportTable; notes: string[]; pending: string[]; empty: boolean }

const perM2Text = (cents: number): string => `${fmtEuro(cents)}/m²`
const cell = (values: (number | null)[], lines: string[], reason = ''): Cell => ({ values, lines: [...lines, reason].filter((l) => l !== ''), reason })
const none = (id: ComparisonColumnId, reason: string): Cell => cell(Array.from({ length: VALUES[id] }, () => null), [NO_AMOUNT], reason)

export function comparisonView(properties: readonly ComparisonProperty[], sources: ComparisonSources, year: number, today: string): ComparisonView {
  const thisYear = Number(today.slice(0, 4))
  const running = year === thisYear
  const rentKey = running ? 'today' : String(year)

  const rentCell = (reports: readonly RentHistoryReport[], foot: boolean): Cell => {
    const parts = reports.map((report) => ({ report }))
    // Ein Haus, das nur Zimmer vermietet, zeigt deren Durchschnitt; in der Summe zählen nur Wohnungen
    for (const room of foot ? [false] : [false, true]) {
      const sum = sumAt(parts, rentKey, room)
      const cents = averageCents(sum)
      if (cents !== null) return cell([cents], [perM2Text(cents), room ? `${sum.count} Zimmer` : `${sum.count} ${sum.count === 1 ? 'Wohnung' : 'Wohnungen'}`])
    }
    return none('rent', 'keine vermietete Wohnung mit Miete und Fläche an diesem Tag')
  }
  const areaParts = properties.flatMap((p): AreaPart[] => { const report = sources.costs.data.get(p.id); return report ? [{ id: p.id, name: p.name, report, ownedFrom: p.ownedFrom }] : [] })
  const sums = sumCosts(areaParts)
  const costs = propertyTable(areaParts, sums, false)
  const at = costs.columns.findIndex((c) => c.key === String(year))
  const operating = costs.title.startsWith('Betriebskosten')
  const costCell = (part: AreaPart): Cell => {
    const own = part.report.periods.filter((p) => startYear(p) === year)
    const [only] = own
    if (!only) return none('costs', 'kein Abrechnungszeitraum mit Kosten')
    const lines = [...(costs.rows.find((r) => r.id === part.id)?.cells[at] ?? [])]
    if (!operating) return none('costs', 'keine Betriebskosten')
    if (own.length > 1) return { values: [null, null], lines, reason: 'mehrere Zeiträume in diesem Jahr' }
    if (only.unitsWithoutArea.length > 0) lines.push(`ohne Fläche: ${only.unitsWithoutArea.join(', ')}`)
    const label = only.label === String(year) ? '' : `Zeitraum ${only.label}`
    return { values: only.problem !== undefined ? [null, null] : [perM2Cents(only.operatingCents, only.areaM2), only.operatingCents], lines: [...lines, label].filter((l) => l !== ''), reason: [...lines.slice(only.problem !== undefined ? 1 : 2), label].filter((l) => l !== '').join(', ') }
  }
  const counted = areaParts.flatMap((part) => part.report.periods.filter((p) => startYear(p) === year && p.problem === undefined).map((p) => ({ part, p })))
  const bare = counted.flatMap(({ part, p }) => p.unitsWithoutArea.map((u) => `${part.name} · ${u}`))
  const costFoot = (): Cell => {
    const sum = sums.find((s) => s.key === String(year))
    if (!sum || at < 0 || !operating) return none('costs', '')
    const value = perM2Cents(sum.operatingCents, sum.areaM2)
    return { values: [value, sum.operatingCents], lines: [...(costs.foot[at] ?? []), ...(value === null ? sum.sum?.why ?? [] : []), bare.length > 0 ? `bei ${bare.length} ${bare.length === 1 ? 'Einheit' : 'Einheiten'} fehlt die Fläche` : ''].filter((l) => l !== ''), reason: '' }
  }
  const vacancyCell = (reports: readonly VacancyReport[]): Cell => {
    const counted = reports.filter((r) => r.window !== null)
    const [first] = reports
    if (counted.length === 0) return none('vacancy', first && reports.length === 1 ? windowText(first) : '')
    const units = counted.flatMap((r) => r.units)
    const free = counted.reduce((a, r) => a + vacantUnits(r), 0)
    // Ein Zimmer zählt nicht noch einmal, solange die ganze Wohnung frei war
    const days = units.reduce((a, u) => a + u.vacantDays - u.coveredByFlatDays, 0)
    const lost = units.reduce((a, u) => a + u.lostRentCents, 0)
    if (free === 0) return cell([0, 0, 0], ['kein Leerstand'])
    const text = lostText(units)
    return cell([free, days, text === NOT_ESTIMATED ? null : lost], [`${free} von ${units.length} ${units.length === 1 ? 'Einheit' : 'Einheiten'}`, `zusammen ${days.toLocaleString('de-DE')} ${days === 1 ? 'Tag' : 'Tage'}`, text === NOT_ESTIMATED ? 'entgangene Kaltmiete nicht geschätzt' : `entgangene Kaltmiete (Schätzung) ${text}`])
  }
  const maintenanceCell = (h: MaintenanceHistory): Cell => {
    const y = h.years.find((x) => x.year === year)
    if (!y) return none('maintenance', 'nichts erfasst')
    if (!y.ok) return none('maintenance', `nicht berechnet: ${y.error}`)
    const area = perM2(y.totalCents, h.areaM2)
    return cell([y.totalCents, area], [fmtEuro(y.totalCents), area === null ? '' : perM2Text(area)], area === null ? 'ohne Fläche' : '')
  }
  const maintenanceFoot = (list: readonly { id: string; name: string; history: MaintenanceHistory }[]): Cell => {
    const y = sumMaintenance(list).find((x) => x.year === year)
    return !y || y.totalCents === null ? none('maintenance', '') : cell([y.totalCents, y.perM2Cents], [fmtEuro(y.totalCents), y.perM2Cents === null ? '' : perM2Text(y.perM2Cents)])
  }
  const surplusCell = (list: readonly SurplusProperty[]): Cell => {
    const cells = list.flatMap((p) => p.cells.filter((c) => c.year === year))
    const ok = cells.flatMap((c) => (c.ok ? [c.sums] : []))
    const [failed] = cells.flatMap((c) => (c.ok ? [] : [c.error]))
    if (ok.length === 0) return none('surplus', list.length > 1 ? '' : failed !== undefined ? `nicht berechnet: ${failed}` : 'keine Einnahmen oder Werbungskosten erfasst')
    const total = addSurplus(ok)
    return cell([total.surplusCents], [fmtEuro(total.surplusCents)], total.rentElsewhereCents ? 'ohne Mieten in einem anderen Programm' : '')
  }

  const own = <T,>(source: Source<T>): { p: ComparisonProperty; data: T }[] => properties.flatMap((p) => { const data = source.data.get(p.id); return data === undefined ? [] : [{ p, data }] })
  const pick = <T,>(id: ComparisonColumnId, source: Source<T>, p: ComparisonProperty, of: (data: T) => Cell): Cell => {
    if (!source.ready) return { values: none(id, '').values, lines: ['wird geladen'], reason: '' }
    const data = source.data.get(p.id)
    // Die Steuer nennt ein Objekt ohne ein einziges Jahr nicht
    return data === undefined ? none(id, source.failed.has(p.id) ? 'nicht geladen' : 'keine Angaben') : of(data)
  }
  const rows = properties.map((p): ComparisonRow => ({
    ...p,
    cells: {
      rent: pick('rent', sources.rent, p, (r) => rentCell([r], false)),
      costs: pick('costs', sources.costs, p, () => { const part = areaParts.find((a) => a.id === p.id); return part ? costCell(part) : none('costs', '') }),
      vacancy: pick('vacancy', sources.vacancy, p, (r) => vacancyCell([r])),
      maintenance: pick('maintenance', sources.maintenance, p, maintenanceCell),
      surplus: pick('surplus', sources.surplus, p, (s) => surplusCell([s])),
    },
  }))
  // Zusammen nur, was der Bericht dahinter auch zusammen nennt; fehlt ein Objekt darin, sagt es die Zelle
  const footOf = (id: ComparisonColumnId): Cell => {
    const source: Source<unknown> = sources[id]
    if (!source.ready) return { values: none(id, '').values, lines: ['wird geladen'], reason: '' }
    const c = id === 'rent' ? rentCell(own(sources.rent).map((x) => x.data), true) : id === 'costs' ? costFoot() : id === 'vacancy' ? vacancyCell(own(sources.vacancy).map((x) => x.data))
      : id === 'maintenance' ? maintenanceFoot(own(sources.maintenance).map((x) => ({ id: x.p.id, name: x.p.name, history: x.data }))) : surplusCell(own(sources.surplus).map((x) => x.data))
    // Bei den Betriebskosten zählt auch, wer einen Betrag, aber keinen je m² hat
    const without = rows.filter((r) => (id === 'costs' ? !counted.some((x) => x.part.id === r.id) : r.cells[id].values[0] === null)).length
    if (without === rows.length) return none(id, 'für kein Objekt eine Zahl')
    return without === 0 ? c : { ...c, lines: [...c.lines, `ohne ${without} ${without === 1 ? 'Objekt' : 'Objekte'}`] }
  }
  const calendar = `Kalenderjahr ${year}${running ? ' bis heute' : ''}`
  const rentOn = running ? today : `${year}-01-01`
  const heads: Record<ComparisonColumnId, string> = { rent: running ? 'heute' : fmtDate(rentOn), costs: `Abrechnungsjahr ${year}`, vacancy: calendar, maintenance: calendar, surplus: calendar }
  const columns: ReportColumn<ComparisonRow>[] = [
    { label: 'Objekt', lines: (r) => [r.name, r.archivedOn !== null ? `archiviert ${fmtDate(r.archivedOn)}` : '', r.ownedFrom !== null && r.ownedFrom > `${year}-01-01` ? `Ihr Eigentum ab ${fmtDate(r.ownedFrom)}` : ''] },
    ...COMPARISON_COLUMNS.map((c): ReportColumn<ComparisonRow> => ({ label: `${c.label}, ${heads[c.id]}`, num: true, wraps: true, lines: (r) => r.cells[c.id].lines })),
  ]
  const bought = (what: 'Mieten' | 'Kosten', spans: (p: ComparisonProperty) => { from: string; to: string }[]): string[] =>
    ownershipSummary(what, properties.map((p) => ({ name: p.name, ownedFrom: p.ownedFrom, spans: spans(p).map((s) => ({ ...s, label: '' })) })), true)
  const notes = [
    ...(bare.length > 0 && operating ? [unitsWithoutAreaNote(bare)] : []),
    ...bought('Mieten', (p) => (rows.find((r) => r.id === p.id)?.cells.rent.values[0] == null ? [] : [{ from: rentOn, to: rentOn }])),
    ...bought('Kosten', (p) => (operating ? counted.filter((x) => x.part.id === p.id).map((x) => ({ from: x.p.from, to: x.p.to })) : [])),
  ]
  return {
    year, rentOn, rows, notes, empty: rows.length === 0, pending: COMPARISON_COLUMNS.filter((c) => !sources[c.id].ready).map((c) => c.label),
    table: reportTable(COMPARISON_TITLE, columns, rows, (r) => r.id, rows.length > 1 ? [[overallLabel(rows.length)], ...COMPARISON_COLUMNS.map((c) => footOf(c.id).lines)] : null),
  }
}

export function comparisonCsv(v: Pick<ComparisonView, 'rows' | 'year' | 'rentOn'>): string {
  const value = (id: ComparisonColumnId, i: number) => (r: ComparisonRow): number | null => r.cells[id].values[i] ?? null
  const spec: TableSpec<ComparisonRow> = {
    key: (r) => r.id, text: (r) => r.name,
    columns: [
      { id: 'property', label: 'Objekt', value: (r) => r.name },
      { id: 'year', label: 'Jahr', value: () => String(v.year) },
      { id: 'rentOn', label: 'Kaltmiete am', value: () => v.rentOn, format: 'date' },
      { id: 'rent', label: 'Kaltmiete je m² und Monat', value: value('rent', 0), format: 'cents' },
      { id: 'costsPerM2', label: 'Betriebskosten je m²', value: value('costs', 0), format: 'cents' },
      { id: 'costs', label: 'Betriebskosten', value: value('costs', 1), format: 'cents' },
      { id: 'vacantUnits', label: 'Einheiten mit Leerstand', value: (r) => r.cells.vacancy.values[0]?.toString() ?? null },
      { id: 'vacantDays', label: 'Freie Tage', value: (r) => r.cells.vacancy.values[1]?.toString() ?? null },
      { id: 'lostRent', label: 'Entgangene Kaltmiete (Schätzung)', value: value('vacancy', 2), format: 'cents' },
      { id: 'maintenance', label: 'Instandhaltung', value: value('maintenance', 0), format: 'cents' },
      { id: 'maintenancePerM2', label: 'Instandhaltung je m²', value: value('maintenance', 1), format: 'cents' },
      { id: 'surplus', label: 'Überschuss', value: value('surplus', 0), format: 'cents' },
      { id: 'hint', label: 'Hinweis', value: (r) => COMPARISON_COLUMNS.flatMap((c) => (r.cells[c.id].reason !== '' ? [`${c.label}: ${r.cells[c.id].reason}`] : [])).join('. ') || null },
    ],
  }
  return listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(v.rows, spec, EMPTY_TABLE_STATE) })
}

export const comparisonPrint = (v: ComparisonView, facts: PrintList['facts']): PrintList => ({
  title: `${COMPARISON_TITLE} ${v.year}`, facts, columns: [], rows: [], intro: [COMPARISON_NOTE, ...v.notes], sections: [printTable(v.table, null)], notes: [],
})
