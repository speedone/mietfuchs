// Was in der Zeile der Tabelle steht (#1024): Beschreibung und Einzelheiten
import type { ImportRow } from '../../../shared/tableImport.ts'

export default function ImportRowText({ row }: { row: Pick<ImportRow, 'description' | 'details'> }) {
  return (
    <>
      <p className="m-0">{row.description || '-'}</p>
      {row.details.map((d) => <p key={d.label} className="m-0"><span className="muted">{d.label}:</span> {d.value}</p>)}
    </>
  )
}
