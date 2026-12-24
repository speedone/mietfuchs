// Der Abschnitt „Spalten“ beim Einlesen einer Tabelle (#1277, #1024): Kopfzeile ja oder nein, was der Server zu den Spalten sagt,
// und je Spalte ihr Ziel. Leere Spalten sagen nichts und fehlen; was ohne Ziel bleibt, steht eingeklappt, denn ein Adressbuch hat Dutzende.
import Field from './Field'
import { NoticeBox } from './Notice'

type Props<T extends string> = {
  id: string
  preview: { header: boolean; headerLine: number | null; notices: { level: 'hint' | 'warning'; text: string }[]; columns: { name: string; sample: string | null; target: T | null }[] }
  targets: readonly { id: T; label: string }[]
  onHeader: (header: boolean) => void
  onColumn: (index: number, target: T | null) => void
}
export default function ImportColumns<T extends string>({ id, preview, targets, onHeader, onColumn }: Props<T>) {
  const columns = preview.columns.flatMap((c, index) => (c.sample === null && c.target === null ? [] : [{ ...c, index }]))
  const columnField = (c: (typeof columns)[number]) => (
    <Field key={c.index} label={c.name} hint={c.sample ? `z. B. ${c.sample}` : undefined}>
      <select value={c.target ?? ''} onChange={(e) => onColumn(c.index, (e.target.value || null) as T | null)}>
        <option value="">Nicht einlesen</option>
        {targets.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </Field>
  )
  const used = columns.filter((c) => c.target !== null)
  const unused = columns.filter((c) => c.target === null)
  return (
    <section aria-labelledby={id} className="stack">
      <h3 id={id} className="m-0">Spalten</h3>
      <p className="muted m-0">Mietfuchs schlägt vor, was in welcher Spalte steht. Bitte prüfen Sie es.</p>
      <label className="flex gap-2 items-center"><input type="checkbox" className="shrink-0" checked={preview.header} onChange={(e) => onHeader(e.target.checked)} /> {preview.headerLine === null ? 'Die erste Zeile' : `Zeile ${preview.headerLine.toLocaleString('de-DE')}`} enthält die Spaltennamen und wird nicht eingelesen</label>
      {preview.notices.map((n) => <NoticeBox key={n.text} level={n.level} action={n.text} />)}
      <div className="field-grid">{used.map(columnField)}</div>
      {unused.length > 0 && (
        <details className="extra-details" open={used.length === 0 || undefined}>
          <summary>{`Nicht zugeordnet (${unused.length.toLocaleString('de-DE')})`}</summary>
          <div className="field-grid">{unused.map(columnField)}</div>
        </details>
      )}
    </section>
  )
}
