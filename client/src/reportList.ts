// Tabellen eines Berichts, einmal beschrieben für Bildschirm und Blatt (#1145): dieselben Zellen, damit beide nie verschiedene Zahlen
// nennen. Eine Zelle ist eine Liste von Zeilen, die erste ist der Wert, die übrigen stehen klein darunter. Gezeichnet von
// components/ReportTable.tsx.
import { fmtEuro } from './api'
import type { PrintColumn, PrintSection } from './printList'

export type ReportCell = readonly string[]
// Ein Mieter, dessen Name in einer Zeile steht: Am Bildschirm öffnet er seine Akte (#1168), auf dem Blatt und in der Datei bleibt er Text
// `tenancyId: null`: Der Name meint kein einzelnes Mietverhältnis und bleibt Text. Er gehört trotzdem in die Liste, sonst fände ein
// kürzerer Name („Erika“) sich in ihm („Erika Berg“) wieder
export type TenantRef = { tenancyId: string | null; propertyId: string; name: string }
// `tenants`: wessen Name in welcher Zeile von `lines` steht, in der Reihenfolge des Texts
export type ReportColumn<R> = PrintColumn & { lines: (row: R) => ReportCell; tenants?: (row: R, line: number) => readonly TenantRef[] }
/** Der Mieter der Reihe steht in dieser Zeile der Zelle. */
export const tenantIn = (at: number) => (r: { tenancyId: string; propertyId: string; tenantName: string }, line: number): TenantRef[] => (line === at ? [{ tenancyId: r.tenancyId, propertyId: r.propertyId, name: r.tenantName }] : [])
export type ReportTable = {
  label: string
  columns: readonly PrintColumn[]
  // `strong`: eine Zwischensumme; `tenants`: je Zelle und Zeile die Mieter darin
  rows: readonly { key: string; cells: readonly ReportCell[]; strong?: true; tenants?: readonly (readonly (readonly TenantRef[])[])[] }[]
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
    columns: columns.map(({ lines: _lines, tenants: _tenants, ...c }) => c),
    rows: rows.map((r) => {
      const all = columns.map((c) => c.lines(r))
      return {
        key: keyOf(r),
        cells: all.map((own, i) => { const lines = own.filter((l) => l !== ''); return lines.length > 0 ? lines : [columns[i]?.fill ? '' : NO_AMOUNT] }),
        ...(columns.some((c) => c.tenants) ? { tenants: all.map((own, i) => own.flatMap((l, line) => (l === '' ? [] : [columns[i]?.tenants?.(r, line) ?? []]))) } : {}),
      }
    }),
  }
}
const joined = (cell: ReportCell): string => cell.join('\n')
// `together`: Die Tabelle steht ganz auf einer Seite, nur für kurze
export const printTable = (t: ReportTable, title: string | null, notes: readonly string[] = [], together = false): PrintSection => ({
  title, columns: t.columns, notes, ...(together ? { keepGroups: true as const } : {}), ...(title !== null ? { headed: true as const } : {}),
  groups: [{ head: null, rows: t.rows.map((r) => r.cells.map(joined)), ...(t.rows.some((r) => r.strong) ? { strong: t.rows.flatMap((r, i) => (r.strong ? [i] : [])) } : {}), ...(t.foot ? { foot: t.foot.map(joined) } : {}) }],
})
