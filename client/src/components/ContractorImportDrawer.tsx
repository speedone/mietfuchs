// Seitenfenster „Dienstleister einlesen“ (#1277), nach dem Vorbild von „Zählerstände einlesen“ (ReadingImportDrawer.tsx): Datei
// wählen, Spalten prüfen, Vorschau des Servers je Zeile, „Einlesen“ schickt Datei, Antworten und Marke. Jede Antwort plant neu;
// antwortet der Server 409, steht die neue Vorschau da. Gespeichert wird nichts vor „Einlesen“. Logik in contractorImportView.ts.
import { useEffect, useRef, useState } from 'react'
import { CONTRACTOR_IMPORT_COLUMNS, type ContractorImportAnswer, type ContractorImportColumn, type ContractorImportPreview } from '../../../shared/contractorImport.ts'
import type { ContractorBatchResult } from '../../../shared/contractors.ts'
import { api, ApiError, errorText } from '../api'
import { answerAll, answerOptions, answerValue, importForm, importSummaryText, NO_CHOICES, rowBadge, shownImportRows, withAnswer, withColumn, withHeader, type ImportChoices } from '../contractorImportView'
import { UNDO_TEXT } from '../contractorTake'
import Drawer from './Drawer'
import Field from './Field'
import { NoticeBox } from './Notice'
import Table from './Table'

export default function ContractorImportDrawer({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [choices, setChoices] = useState<ImportChoices>(NO_CHOICES)
  const [preview, setPreview] = useState<ContractorImportPreview | null>(null)
  const [planning, setPlanning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stale, setStale] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    if (!file) return
    const mine = ++seq.current
    setPlanning(true)
    api<ContractorImportPreview>('/api/import/contractors/plan', { method: 'POST', body: importForm(file, choices) })
      .then((p) => { if (mine === seq.current) { setPreview(p); setError(null) } })
      .catch((e: unknown) => { if (mine === seq.current) { setPreview(null); setError(errorText(e)) } })
      .finally(() => { if (mine === seq.current) setPlanning(false) })
  }, [file, choices])

  const choose = (chosen: File | null) => {
    seq.current++
    setFile(chosen)
    setChoices(NO_CHOICES)
    setPreview(null)
    setError(null)
    setStale(null)
    setShowAll(false)
    setPlanning(chosen !== null)
  }
  const change = (next: ImportChoices) => { setStale(null); setChoices(next) }
  const ready = file !== null && !planning && preview !== null && preview.ready

  const submit = async () => {
    if (!file || !preview || !ready || busy) return
    setBusy(true)
    try {
      const done = await api<ContractorBatchResult>('/api/import/contractors', { method: 'POST', body: importForm(file, choices, preview.token) })
      onDone(`${done.sentence} ${UNDO_TEXT}`)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.data.preview) {
        setPreview(e.data.preview as ContractorImportPreview)
        setStale(e.message)
      } else setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const shown = preview ? shownImportRows(preview.rows, showAll ? Infinity : undefined) : null
  const rowsOf = (kind: 'new' | 'fill') => preview?.rows.filter((r) => r.kind === kind && !r.differs && !r.asks) ?? []
  const [fresh, fillable] = [rowsOf('new'), rowsOf('fill')]
  const allSkipped = fresh.length > 0 && fresh.every((r) => r.action === null)
  // Leere Spalten sagen nichts; was ohne Ziel bleibt, steht eingeklappt, denn ein Adressbuch hat Dutzende
  const columns = preview?.columns.flatMap((c, index) => (c.sample === null && c.target === null ? [] : [{ ...c, index }])) ?? []
  const columnField = (c: (typeof columns)[number]) => preview && (
    <Field key={c.index} label={c.name} hint={c.sample ? `z. B. ${c.sample}` : undefined}>
      <select value={c.target ?? ''} onChange={(e) => change(withColumn(choices, preview, c.index, (e.target.value || null) as ContractorImportColumn | null))}>
        <option value="">Nicht einlesen</option>
        {CONTRACTOR_IMPORT_COLUMNS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </Field>
  )
  const used = columns.filter((c) => c.target !== null)
  const unused = columns.filter((c) => c.target === null)

  return (
    <Drawer open title="Dienstleister einlesen" width={860} onClose={onClose} value={{ file: file?.name ?? '', choices }} busy={busy} onSubmit={() => void submit()}
      actions={<button type="button" className="btn" disabled={!ready || busy} aria-describedby={!ready ? 'contractor-import-why' : undefined} onClick={() => void submit()}>Einlesen</button>}>
      <p>
        Lesen Sie Ihre Liste mit Handwerkern und Firmen aus einer CSV-Datei ein. Sie sehen zuerst, was mit jeder Zeile geschieht. Was im
        Verzeichnis schon eingetragen ist, bleibt, wie es ist.
      </p>
      <p>
        <a href="/api/import/contractors/template" download>Vorlage herunterladen (CSV)</a>
        <span className="muted"> · Ihre eigene Tabelle speichern Sie im Tabellenprogramm über „Speichern unter“ als CSV.</span>
      </p>
      <Field label="CSV-Datei mit Dienstleistern" width="full">
        <input type="file" aria-label="CSV-Datei mit Dienstleistern" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
      </Field>
      {error && <NoticeBox level="error" action={error} />}
      {stale && <NoticeBox level="warning" action={stale} />}
      {!file && <p id="contractor-import-why" className="muted">Wählen Sie zuerst eine Datei.</p>}
      {planning && !preview && <p id="contractor-import-why" className="muted" role="status">Die Datei wird gelesen …</p>}
      {preview && shown && (
        <>
          <section aria-labelledby="contractor-import-columns" className="stack">
            <h3 id="contractor-import-columns" className="m-0">Spalten</h3>
            <p className="muted m-0">Mietfuchs schlägt vor, was in welcher Spalte steht. Bitte prüfen Sie es.</p>
            <label className="flex gap-2 items-center"><input type="checkbox" className="shrink-0" checked={preview.header} onChange={(e) => change(withHeader(e.target.checked))} /> {preview.headerLine === null ? 'Die erste Zeile' : `Zeile ${preview.headerLine.toLocaleString('de-DE')}`} enthält die Spaltennamen und wird nicht eingelesen</label>
            {preview.notices.map((n) => <NoticeBox key={n.text} level={n.level} action={n.text} />)}
            <div className="field-grid">{used.map(columnField)}</div>
            {unused.length > 0 && (
              <details className="extra-details" open={used.length === 0 || undefined}>
                <summary>{`Nicht zugeordnet (${unused.length.toLocaleString('de-DE')})`}</summary>
                <div className="field-grid">{unused.map(columnField)}</div>
              </details>
            )}
          </section>
          {preview.problem ? <div id="contractor-import-why"><NoticeBox level="warning" action={preview.problem} /></div> : (
            <>
              <p id="contractor-import-why" role="status">{importSummaryText(preview.summary)}</p>
              {(fresh.length > 1 || fillable.length > 1) && (
                <div className="row center">
                  {fresh.length > 1 && <button type="button" className="btn small secondary" onClick={() => change({ ...choices, answers: answerAll(preview.rows, 'new', allSkipped ? 'create' : 'skip', choices.answers) })}>{allSkipped ? 'Alle neuen anlegen' : 'Alle neuen auslassen'}</button>}
                  {fillable.length > 1 && <button type="button" className="btn small secondary" onClick={() => change({ ...choices, answers: answerAll(preview.rows, 'fill', 'fill', choices.answers) })}>Alle fehlenden Angaben ergänzen</button>}
                </div>
              )}
              <Table className="stacked" aria-label="Vorschau der Dienstleister">
                <thead><tr><th>Zeile</th><th>Name</th><th>Angaben</th><th>Ergebnis</th></tr></thead>
                <tbody>
                  {shown.rows.map((r) => {
                    const options = answerOptions(r)
                    const value = answerValue(r, choices.answers)
                    const badge = rowBadge(r, value)
                    return (
                      <tr key={r.line} data-line={r.line}>
                        <td data-label="Zeile">{r.line}</td>
                        <td data-label="Name">{r.name || '-'}</td>
                        <td data-label="Angaben">{r.details.length > 0 ? r.details.map((d) => <p key={d.label} className="m-0"><span className="muted">{d.label}:</span> {d.value}</p>) : '-'}</td>
                        <td data-label="Ergebnis">
                          <span className={badge.className}>{badge.text}</span>
                          {r.notes.map((n) => <p key={n} className="muted m-0">{n}</p>)}
                          {options.length > 0 && (
                            <select className="block mt-1 w-full max-w-sm" aria-label={`Zeile ${r.line}, ${r.name}`} value={value} onChange={(e) => change({ ...choices, answers: withAnswer(choices.answers, r, e.target.value as ContractorImportAnswer | '') })}>
                              {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </Table>
              {shown.hidden > 0 && (
                <p className="row center">
                  <span className="muted">{`Weitere ${shown.hidden.toLocaleString('de-DE')} Zeilen ohne Befund.`}</span>
                  <button type="button" className="btn small ghost" onClick={() => setShowAll(true)}>Alle Zeilen zeigen</button>
                </p>
              )}
            </>
          )}
        </>
      )}
    </Drawer>
  )
}
