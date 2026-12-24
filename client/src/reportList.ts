// Tabellen eines Berichts, einmal beschrieben für Bildschirm und Blatt (#1145): dieselben Zellen, damit beide nie verschiedene Zahlen
// nennen. Eine Zelle ist eine Liste von Zeilen, die erste ist der Wert, die übrigen stehen klein darunter. Gezeichnet von
// components/ReportTable.tsx.
import { fmtEuro } from './api'
import type { PrintColumn, PrintSection } from './printList'

export type ReportCell = readonly string[]
export type ReportColumn<R> = PrintColumn & { lines: (row: R) => ReportCell }
export type ReportTable = {
  label: string
  columns: readonly PrintColumn[]
  // `strong`: eine Zwischensumme
  rows: readonly { key: string; cells: readonly ReportCell[]; strong?: true }[]
  foot: readonly ReportCell[] | null
}
export const NO_AMOUNT = '-'
// Hinweise einer Zeile in einer Zelle der Datei: nach einem ganzen Satz kein Komma
export const hintText = (lines: readonly string[]): string => lines.filter((l) => l !== '').reduce((a, l) => (a === '' ? l : a.endsWith('.') ? `${a} ${l}` : `${a}, ${l}`), '')
// Ohne Wert ein Strich, nie 0,00 €
export const amount = (cents: number | null): string => (cents === null ? NO_AMOUNT : fmtEuro(cents))

export function reportTable<R>(label: string, columns: readonly ReportColumn<R>[], rows: readonly R[], keyOf: (row: R) => string, foot: readonly ReportCell[] | null = null): ReportTable {
  return {
    label, foot,
    columns: columns.map(({ lines: _lines, ...c }) => c),
    rows: rows.map((r) => ({ key: keyOf(r), cells: columns.map((c) => { const lines = c.lines(r).filter((l) => l !== ''); return lines.length > 0 ? lines : [c.fill ? '' : NO_AMOUNT] }) })),
  }
}
const joined = (cell: ReportCell): string => cell.join('\n')
// `together`: Die Tabelle steht ganz auf einer Seite, nur für kurze
export const printTable = (t: ReportTable, title: string | null, notes: readonly string[] = [], together = false): PrintSection => ({
  title, columns: t.columns, notes, ...(together ? { keepGroups: true as const } : {}), ...(title !== null ? { headed: true as const } : {}),
  groups: [{ head: null, rows: t.rows.map((r) => r.cells.map(joined)), ...(t.rows.some((r) => r.strong) ? { strong: t.rows.flatMap((r, i) => (r.strong ? [i] : [])) } : {}), ...(t.foot ? { foot: t.foot.map(joined) } : {}) }],
})
