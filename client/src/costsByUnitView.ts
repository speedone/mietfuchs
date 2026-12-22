// „Kosten je Wohnung“ über mehrere Objekte, gefiltert und gruppiert (#1144), als reine Regel. Jeder Betrag stammt aus der Antwort
// von `GET /api/costs-by-unit` je Objekt; hier werden nur Positionen weggelassen und Cent addiert, nie verteilt oder neu
// zugeordnet. Ohne Filter kommt die Antwort selbst zurück.
import type { CostsByUnit, CostsByUnitItem, CostsByUnitRow } from '../../shared/types.ts'
import { fmtEuro } from './api'
import { costTest, unitTest, type GroupingId, type ReportFilter, type UnitFacts } from './reportFilter'
import type { PrintColumn, PrintList } from './printList'
import { compareLabel } from './tableView'

export type CostsPart = { id: string; name: string; report: CostsByUnit; units: readonly (UnitFacts & { id: string })[] }
export type CostSums = Pick<CostsByUnitRow, 'runningCents' | 'maintenanceCents' | 'fromWorksCents' | 'totalCents'>

export function sumsOf(rows: readonly { items: readonly CostsByUnitItem[] }[]): CostSums {
  const sums: CostSums = { runningCents: 0, maintenanceCents: 0, fromWorksCents: 0, totalCents: 0 }
  for (const { items } of rows) for (const i of items) {
    if (i.maintenance) sums.maintenanceCents += i.amountCents
    else sums.runningCents += i.amountCents
    if (i.works.length > 0) sums.fromWorksCents += i.amountCents
    sums.totalCents += i.amountCents
  }
  return sums
}

// `unit`: welche Einheiten bleiben; das ganze Haus gehört zu keiner und fällt dann heraus (`houseCents` nennt den Betrag).
// `cost`: welche Positionen bleiben; eine Zeile ohne Treffer fällt weg.
export type CostsKeep = { unit: ((unitId: string) => boolean) | null; cost: ((i: CostsByUnitItem) => boolean) | null }
export function narrowCosts(r: CostsByUnit, { unit, cost }: CostsKeep): CostsByUnit {
  if (!unit && !cost) return r
  const rows = r.rows.filter((row) => !unit || (row.unitId !== null && unit(row.unitId))).flatMap((row): CostsByUnitRow[] => {
    if (!cost) return [row]
    const items = row.items.filter(cost)
    return items.length === 0 ? [] : [{ ...row, ...sumsOf([{ items }]), items }]
  })
  return { year: r.year, rows, totalCents: rows.reduce((sum, row) => sum + row.totalCents, 0) }
}

export type CostsBlock = { key: string; title: string | null; rows: { key: string; label: string; row: CostsByUnitRow }[]; sums: CostSums }
export type CostsView = {
  parts: { id: string; name: string; report: CostsByUnit }[]
  several: boolean
  grouping: GroupingId
  year: number | null
  blocks: CostsBlock[]
  perProperty: { id: string; name: string; sums: CostSums }[]
  total: CostSums
  // Was mit einem Filter auf Einheiten vom ganzen Haus fehlt; `null` ohne einen solchen
  houseCents: number | null
  // Keine Position übrig
  empty: boolean
}

// `several`: mehrere Objekte gewählt, auch wenn sich nur eines laden ließ
export function costsView(parts: readonly CostsPart[], filter: ReportFilter, grouping: GroupingId, several = parts.length > 1): CostsView {
  const test = unitTest(filter)
  const cost = costTest(filter)
  const narrowed = parts.map((p) => {
    const kept = test ? new Set(p.units.filter(test).map((u) => u.id)) : null
    return { id: p.id, name: p.name, report: narrowCosts(p.report, { unit: kept && ((id) => kept.has(id)), cost }) }
  })
  const block = (key: string, title: string | null, from: readonly CostsView['parts'][number][], withPlace: boolean): CostsBlock => {
    const rows = from.flatMap((p) => p.report.rows.map((row) => ({ key: `${p.id}:${row.unitId ?? 'haus'}`, label: withPlace ? `${p.name} · ${row.name}` : row.name, row })))
    return { key, title, rows, sums: sumsOf(rows.map((r) => r.row)) }
  }
  const items = narrowed.flatMap((p) => p.report.rows.flatMap((r) => r.items))
  const blocks = grouping === 'property'
    ? narrowed.map((p) => block(p.id, p.name, [p], false))
    : grouping === 'category'
      ? [...new Set(items.map((i) => i.category))].sort(compareLabel).map((c) => block(c, c, narrowed.map((p) => ({ ...p, report: narrowCosts(p.report, { unit: null, cost: (i) => i.category === c }) })), several))
      : [block('alle', null, narrowed, several)]
  return {
    parts: narrowed, several, grouping,
    year: parts[0]?.report.year ?? null,
    blocks: blocks.filter((b) => b.rows.length > 0),
    perProperty: narrowed.map((p) => ({ id: p.id, name: p.name, sums: sumsOf(p.report.rows) })),
    total: sumsOf(narrowed.flatMap((p) => p.report.rows)),
    houseCents: test ? sumsOf(parts.flatMap((p) => narrowCosts(p.report, { unit: null, cost }).rows.filter((r) => r.unitId === null))).totalCents : null,
    empty: items.length === 0,
  }
}

export const houseText = (v: Pick<CostsView, 'houseCents'>): string | null => (v.houseCents ? `Ohne die Kosten des ganzen Hauses: ${fmtEuro(v.houseCents)}.` : null)
export const blockSumLabel = (v: Pick<CostsView, 'year' | 'several'>, b: Pick<CostsBlock, 'title'>, properties: number): string =>
  b.title !== null ? `Summe ${b.title}` : v.several ? overallLabel(properties) : `Summe ${v.year ?? ''}`.trim()
export const overallLabel = (properties: number): string => `Summe über ${properties} ${properties === 1 ? 'Objekt' : 'Objekte'}`

// ---------- Blatt ----------

export const COSTS_COLUMNS = ['Betriebskosten', 'Erhaltung und Reparatur', 'davon aus Arbeiten', 'Summe'] as const
export const costCells = (s: CostSums): string[] => [s.runningCents, s.maintenanceCents, s.fromWorksCents, s.totalCents].map(fmtEuro)
const columnsOf = (first: string): PrintColumn[] => [{ label: first }, ...COSTS_COLUMNS.map((label) => ({ label, num: true as const }))]

export function costsPrint(v: CostsView, facts: PrintList['facts'], intro = ''): PrintList {
  const n = v.perProperty.length
  const note = houseText(v)
  return {
    title: `Kosten je Wohnung ${v.year ?? ''}`.trim(), facts, columns: columnsOf('Einheit'), rows: [],
    sections: [
      ...(v.several ? [{ title: 'Summe je Objekt', columns: columnsOf('Objekt'), groups: [{ head: null, rows: v.perProperty.map((p) => [p.name, ...costCells(p.sums)]), foot: [overallLabel(n), ...costCells(v.total)] }] }] : []),
      ...v.blocks.map((b) => ({ title: b.title, groups: [{ head: null, rows: b.rows.map((r) => [r.label, ...costCells(r.row)]), foot: [blockSumLabel(v, b, n), ...costCells(b.sums)] }] })),
    ],
    notes: [note, intro].filter((s): s is string => !!s),
  }
}
