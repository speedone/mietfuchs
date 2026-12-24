// Eine Tabelle aus reportList.ts (#1145), schmal als Karten gestapelt. `action`: ein Knopf in der ersten Zelle der Zeile.
// Namen von Mietern öffnen ihre Akte (#1168); wessen Name wo steht, sagt die Spalte (`tenants` in reportList.ts).
import type { ReactNode } from 'react'
import type { ReportCell, ReportTable as TableData } from '../reportList'
import { TenantText } from '../tenancyFileContext'
import Table from './Table'

export default function ReportTable({ table, action }: { table: TableData; action?: (key: string) => ReactNode }) {
  const cells = (list: readonly ReportCell[], strong: boolean, own: ReactNode = null, tenants: TableData['rows'][number]['tenants'] = undefined) => list.map(([first = '', ...rest], i) => {
    const c = table.columns[i]
    const text = (line: string, n: number) => <TenantText text={line} tenants={tenants?.[i]?.[n] ?? []} />
    const content = <>{strong && first !== '' ? <strong>{first}</strong> : text(first, 0)}{rest.map((l, n) => <div key={n} className="muted cell-sub whitespace-normal">{text(l, n + 1)}</div>)}{i === 0 && own}</>
    return i === 0
      ? <th key={i} scope="row" data-label={c?.label} className="whitespace-normal">{content}</th>
      : <td key={i} data-label={c?.label} className={c?.num ? `num${c.wraps ? ' wraps' : ''}` : 'whitespace-normal'}>{content}</td>
  })
  return (
    <Table className="stacked report-rows" aria-label={table.label}>
      <thead><tr>{table.columns.map((c) => <th key={c.label} scope="col" className={c.num ? `num${c.wraps ? ' wraps' : ''}` : undefined}>{c.label}</th>)}</tr></thead>
      <tbody>
        {table.rows.map((r) => <tr key={r.key}>{cells(r.cells, r.strong === true, action?.(r.key), r.tenants)}</tr>)}
        {table.foot && <tr>{cells(table.foot, true)}</tr>}
      </tbody>
    </Table>
  )
}

/** „Bearbeiten“ führt zur Arbeitsseite, dort zum Objekt der Zeile. Für ein Objekt steht der Ort im Knopf. */
export function EditButton({ place, name, onClick }: { place: string; name: string | null; onClick: () => void }) {
  return (
    <div className="no-print">
      <button type="button" className={`btn small ${name === null ? 'secondary' : 'ghost'}`} onClick={onClick}>
        Bearbeiten{name === null ? ` in „${place}“ →` : <span className="sr-only">{`: ${name}, ${place}`}</span>}
      </button>
    </div>
  )
}
