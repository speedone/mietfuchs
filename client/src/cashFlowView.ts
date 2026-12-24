// Der Geldfluss im Bericht „Rendite und Geldfluss“ (#1148, Schritt 2), ohne DOM (propertyReturnView.test.ts): die Zeilen aus
// shared/cashFlow.ts mit den Jahren nebeneinander und die Positionen, die er nennt. Gerechnet wird hier nichts.
import { CASH_LABELS, CASH_NOTE, CASH_TITLE, cashRows, COST_LINES, EARLY_NOTE, FINANCING_NOTE, INCOME_LINES, UNDATED_NOTE, type CashFlowYear, type CashItem, type CashLine, type CashRow } from '../../shared/cashFlow.ts'
import type { PrintSection } from './printList'
import { inRange, spanText, type YearRange } from './reportFilter'
import { amount, printTable, reportTable, type ReportCell, type ReportColumn, type ReportTable } from './reportList'

// So viele Jahre passen mit Beträgen im Millionenbereich nebeneinander auf A4 quer
const YEARS_PER_TABLE = 5
export type CashPosition = { key: string; propertyId: string; name: string; year: number; item: CashItem }
// `fileRows`: dieselben Zeilen für die Datei, mit allen Namen in den Hinweisen
export type CashView = { rows: CashRow[]; fileRows: CashRow[]; tables: ReportTable[]; notes: string[]; financing: CashPosition[]; undated: CashPosition[]; early: CashPosition[] }
export type CashPart = { id: string; name: string; ownedFrom?: string; years: readonly CashFlowYear[] }

const TOTAL = 'Geldfluss vor Finanzierung'

function tablesOf(rows: readonly CashRow[], place: string): ReportTable[] {
  // Die beiden Ausgangszeilen immer, jede Abweichung nur, wenn sie in einem der Jahre vorkommt
  const used = (k: CashLine): boolean => k === 'rent' || k === 'taxCosts' || rows.some((r) => (r.lines?.[k] ?? 0) !== 0)
  const line = (k: CashLine, income: boolean) => ({ key: k as string, label: CASH_LABELS[k], of: (r: CashRow) => (income && r.incomeCents === null ? null : r.lines?.[k] ?? null), total: false })
  const lines = [
    ...INCOME_LINES.filter(used).map((k) => line(k, true)), { key: 'income', label: 'Einnahmen', of: (r: CashRow) => r.incomeCents, total: true },
    ...COST_LINES.filter(used).map((k) => line(k, false)), { key: 'costs', label: 'Kosten', of: (r: CashRow) => r.costsCents, total: true },
  ]
  const tables: ReportTable[] = []
  for (let i = 0; i < rows.length; i += YEARS_PER_TABLE) {
    const years = rows.slice(i, i + YEARS_PER_TABLE)
    const columns: ReportColumn<(typeof lines)[number]>[] = [
      { label: 'Geldfluss', lines: (l) => [l.label] },
      ...years.map((r) => ({ label: String(r.year), num: true as const, lines: (l: (typeof lines)[number]): ReportCell => [amount(l.of(r))] })),
    ]
    const span = spanText({ from: years[0]?.year ?? 0, to: years.at(-1)?.year ?? 0 })
    const table = reportTable(`${CASH_TITLE}: ${place}, ${span}`, columns, lines, (l) => l.key, [[TOTAL], ...years.map((r) => [amount(r.flowCents)])])
    tables.push({ ...table, rows: table.rows.map((r, n) => (lines[n]?.total ? { ...r, strong: true as const } : r)) })
  }
  return tables
}

// „2014 bis 2018, 2024“: ab drei Jahren in Folge als Spanne
function yearsText(years: readonly number[]): string {
  const runs: number[][] = []
  for (const y of years) {
    const last = runs.at(-1)
    if (last && last.at(-1) === y - 1) last.push(y)
    else runs.push([y])
  }
  return runs.map((r) => (r.length > 2 ? `${r[0]} bis ${r.at(-1)}` : r.join(', '))).join(', ')
}

export function cashView(parts: readonly CashPart[], range: YearRange | null, place: string): CashView {
  const rows = cashRows(parts).filter((r) => inRange(r.year, range))
  const pick = (kind: 'financing' | 'undated' | 'beforePurchase'): CashPosition[] => parts.flatMap((p) => p.years.flatMap((y) => (y.ok && inRange(y.year, range)
    ? (y[kind] ?? []).map((item) => ({ key: `${p.id}-${y.year}-${item.costItemId}`, propertyId: p.id, name: p.name, year: y.year, item })) : [])))
  // Derselbe Satz in mehreren Jahren steht einmal da, mit den Jahren davor
  const byText = new Map<string, number[]>()
  for (const r of rows) for (const n of r.notes) byText.set(n, [...(byText.get(n) ?? []), r.year])
  return { rows, fileRows: cashRows(parts, true).filter((r) => inRange(r.year, range)), tables: tablesOf(rows, place), notes: [...byText].map(([n, years]) => `${yearsText(years)}: ${n}`), financing: pick('financing'), undated: pick('undated'), early: pick('beforePurchase') }
}

const POSITION_COLUMNS: readonly ReportColumn<CashPosition>[] = [
  { label: 'Position', lines: (p) => [p.item.description] },
  { label: 'Jahr', lines: (p) => [String(p.year)] },
  { label: 'Betrag', num: true, lines: (p) => [amount(p.item.cents)] },
]
const OBJECT_COLUMN: ReportColumn<CashPosition> = { label: 'Objekt', lines: (p) => [p.name] }
export const FINANCING_TITLE = 'Vermutlich Finanzierung'
export const EARLY_TITLE = 'Vor dem Übergang beim Kauf bezahlt'
export const UNDATED_TITLE = 'Kosten ohne Zahlungsdatum'
export const positionTable = (title: string, list: readonly CashPosition[], several: boolean): ReportTable =>
  reportTable(title, several ? [...POSITION_COLUMNS, OBJECT_COLUMN] : POSITION_COLUMNS, list, (p) => p.key)

// So viele Zeilen passen mit Umbrüchen sicher auf eine Seite A4 quer
const KEEP_ROWS = 12
// Eine Tabelle aus wenigen Zeilen bleibt auf dem Blatt zusammen
export const shortTable = (t: ReportTable): boolean => t.rows.length <= KEEP_ROWS
// Das Blatt: der Geldfluss, darunter die herausgenommenen Positionen; die ohne Zahlungsdatum nur mit ihrer Zahl
export function cashPrint(v: CashView, place: string, several: boolean, main: boolean): PrintSection[] {
  const last = v.tables.length - 1
  const positions = (title: string, note: string, list: readonly CashPosition[]): PrintSection[] => {
    const table = positionTable(title, list, several)
    return list.length > 0 ? [printTable(table, `${title}: ${place}`, [note], shortTable(table))] : []
  }
  return [
    ...v.tables.map((t, i): PrintSection => printTable(t, t.label, i === last ? [
      ...v.notes, ...(main && v.undated.length > 0 ? [`${UNDATED_TITLE}: ${v.undated.length}. ${UNDATED_NOTE}`] : []), ...(main ? [CASH_NOTE] : []),
    ] : [], true)),
    ...(main ? [...positions(FINANCING_TITLE, FINANCING_NOTE, v.financing), ...positions(EARLY_TITLE, EARLY_NOTE, v.early)] : []),
  ]
}
