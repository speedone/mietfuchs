// Seitenfenster zum Einlesen einer Tabelle mit Rückfragen (#1024), für Kosten und Zahlungen: Datei wählen, Spalten prüfen, Rückfragen
// zur ganzen Tabelle beantworten, Vorschau des Servers je Zeile, „Einlesen“ schickt Datei, Antworten und Marke. Jede Antwort plant
// neu; antwortet der Server 409, steht die neue Vorschau da. Logik in tableImportView.ts.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { rejectedText, type ImportAnswer, type ImportDecisions, type ImportPreview, type ImportQuestion, type ImportResult, type ImportRow } from '../../../shared/tableImport.ts'
import { api, ApiError, errorText } from '../api'
import { answerOptions, answerValue, importForm, importSummaryText, NO_CHOICES, noAreaWaiting, questionHint, rowBadge, shownImportRows, similarWaiting, skipWaiting, suggestionCount, takeNoArea, takeSimilar, waitingRows, withAnswer, withColumn, withHeader, withSuggestions, withValue, type ImportWords } from '../tableImportView'
import { UNDO_TEXT } from '../contractorTake'
import { withProperty } from '../property'
import Drawer from './Drawer'
import Field from './Field'
import ImportColumns from './ImportColumns'
import { NoticeBox } from './Notice'
import Table from './Table'

type Props<C extends string, F extends string, R extends ImportRow> = {
  // Teil der Adresse und der Kennungen: /api/import/<path>
  path: string
  title: string
  // Was in der Datei steht: „CSV-Datei mit Kosten“, „Vorschau der Kosten“
  fileLabel: string
  tableLabel: string
  intro: ReactNode
  words: ImportWords
  propertyId: string | undefined
  targets: (preview: ImportPreview<C, F, R>) => readonly { id: C; label: string }[]
  questionLabel: (q: ImportQuestion<F>) => string
  // Die Spalten zwischen „Zeile“ und „Ergebnis“
  cells: readonly { label: string; numeric?: true; cell: (r: R) => ReactNode }[]
  // Was die ganze Tabelle bewirkt, über der Vorschau
  remark?: (preview: ImportPreview<C, F, R>) => string | null
  onClose: () => void
  onDone: (message: string, rejected: string | null) => void
}
export default function TableImportDrawer<C extends string, F extends string, R extends ImportRow>({ path, title, fileLabel, tableLabel, intro, words, propertyId, targets, questionLabel, cells, remark, onClose, onDone }: Props<C, F, R>) {
  type Preview = ImportPreview<C, F, R>
  type Decisions = ImportDecisions<C>
  const why = `${path}-import-why`
  const [file, setFile] = useState<File | null>(null)
  const [choices, setChoices] = useState<Decisions>(NO_CHOICES)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [planning, setPlanning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stale, setStale] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const seq = useRef(0)
  const summary = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (!file) return
    const mine = ++seq.current
    setPlanning(true)
    api<Preview>(withProperty(`/api/import/${path}/plan`, propertyId), { method: 'POST', body: importForm(file, choices) })
      .then((p) => { if (mine === seq.current) { setPreview(p); setError(null) } })
      .catch((e: unknown) => { if (mine === seq.current) { setPreview(null); setError(errorText(e)) } })
      .finally(() => { if (mine === seq.current) setPlanning(false) })
  }, [file, choices, propertyId, path])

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
  const change = (next: Decisions) => { setStale(null); setChoices(next) }
  // Ein Sammelknopf verschwindet mit seiner Antwort; ohne dies fiele der Fokus auf die Seite
  const answerAll = (answers: Decisions['answers']) => { change({ ...choices, answers }); summary.current?.focus() }
  const ready = file !== null && !planning && preview !== null && preview.ready

  const submit = async () => {
    if (!file || !preview || !ready || busy) return
    setBusy(true)
    try {
      const done = await api<ImportResult>(withProperty(`/api/import/${path}`, propertyId), { method: 'POST', body: importForm(file, choices, preview.token) })
      onDone(`${done.sentence} ${UNDO_TEXT}`, done.rejected)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.data.preview) {
        setPreview(e.data.preview as Preview)
        setStale(e.message)
      } else setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const shown = preview ? shownImportRows(preview.rows, showAll ? Infinity : undefined) : null
  const suggestions = preview ? suggestionCount(preview.questions) : 0
  const rejected = preview ? rejectedText(preview.rows) : null
  const similar = preview ? similarWaiting(preview.rows, choices.answers).length : 0
  const noArea = preview ? noAreaWaiting(preview.rows, choices.answers).length : 0
  const waiting = preview ? waitingRows(preview.rows, choices.answers) : 0

  return (
    <Drawer open title={title} width={960} onClose={onClose} value={{ file: file?.name ?? '', choices }} busy={busy} onSubmit={() => void submit()} hint="Strg+S liest ein · Esc schließt"
      actions={<button type="button" className="btn" disabled={!ready || busy} aria-describedby={!ready ? why : undefined} onClick={() => void submit()}>Einlesen</button>}>
      <p>{intro}</p>
      <p>
        <a href={`/api/import/${path}/template`} download>Vorlage herunterladen (CSV)</a>
        <span className="muted"> · Ihre eigene Tabelle speichern Sie im Tabellenprogramm über „Speichern unter“ als CSV.</span>
      </p>
      <Field label={fileLabel} width="full">
        <input type="file" aria-label={fileLabel} accept=".csv,.txt,text/csv,text/plain" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
      </Field>
      {error && <NoticeBox level="error" action={error} />}
      {stale && <NoticeBox level="warning" action={stale} />}
      {!file && <p id={why} className="muted">Wählen Sie zuerst eine Datei.</p>}
      {planning && !preview && <p id={why} className="muted" role="status">Die Datei wird gelesen …</p>}
      {preview && shown && (
        <>
          <ImportColumns id={`${path}-import-columns`} preview={preview} targets={targets(preview)}
            onHeader={(header) => change(withHeader(header))} onColumn={(index, target) => change(withColumn(choices, preview, index, target))} />
          {preview.problem ? <div id={why}><NoticeBox level="warning" action={preview.problem} /></div> : (
            <>
              {preview.questions.length > 0 && (
                <section aria-labelledby={`${path}-import-questions`} className="stack">
                  <h3 id={`${path}-import-questions`} className="m-0">Rückfragen</h3>
                  <p className="muted m-0">Diese Angaben sind nicht eindeutig. Ihre Antwort gilt für alle Zeilen damit.</p>
                  {suggestions > 1 && (
                    <div className="row center">
                      <button type="button" className="btn small secondary" onClick={() => change(withSuggestions(choices, preview.questions))}>{`Alle ${suggestions.toLocaleString('de-DE')} Vorschläge eintragen`}</button>
                    </div>
                  )}
                  <div className="field-grid">
                    {preview.questions.map((q) => (
                      <Field key={q.id} label={questionLabel(q)} hint={questionHint(q)}>
                        <select value={q.answer ?? ''} onChange={(e) => change(withValue(choices, q.id, e.target.value))}>
                          <option value="">Bitte wählen</option>
                          {q.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </Field>
                    ))}
                  </div>
                </section>
              )}
              <p id={why} ref={summary} tabIndex={-1} role="status">{importSummaryText(preview.summary, words)}</p>
              {rejected && <NoticeBox level="warning" action={rejected} />}
              {remark?.(preview) && <NoticeBox level="hint" action={remark(preview)} />}
              {waiting > 1 && (
                <div className="row center">
                  <button type="button" className="btn small secondary" onClick={() => answerAll(skipWaiting(preview.rows, choices.answers))}>{`Alle ${waiting.toLocaleString('de-DE')} fraglichen Zeilen auslassen`}</button>
                  {similar > 1 && <button type="button" className="btn small secondary" onClick={() => answerAll(takeSimilar(preview.rows, choices.answers))}>{`Alle ${similar.toLocaleString('de-DE')} vielleicht schon erfassten zusätzlich einlesen`}</button>}
                  {noArea > 1 && <button type="button" className="btn small secondary" onClick={() => answerAll(takeNoArea(preview.rows, choices.answers))}>{`Alle ${noArea.toLocaleString('de-DE')} Zeilen mit 0 m² trotzdem einlesen`}</button>}
                </div>
              )}
              <Table className="stacked" aria-label={tableLabel}>
                <thead><tr><th>Zeile</th>{cells.map((c) => <th key={c.label} className={c.numeric && 'num'}>{c.label}</th>)}<th>Ergebnis</th></tr></thead>
                <tbody>
                  {shown.rows.map((r) => {
                    const options = answerOptions(r, words)
                    const value = answerValue(r, choices.answers)
                    const badge = rowBadge(r, value, words)
                    return (
                      <tr key={r.line} data-line={r.line}>
                        <td data-label="Zeile">{r.line}</td>
                        {cells.map((c) => <td key={c.label} data-label={c.label} className={c.numeric && 'num'}>{c.cell(r)}</td>)}
                        <td data-label="Ergebnis">
                          <span className={badge.className}>{badge.text}</span>
                          {r.notes.map((n) => <p key={n} className="muted m-0">{n}</p>)}
                          {options.length > 0 && (
                            <select className="block mt-1 w-full max-w-sm" aria-label={`Zeile ${r.line}, ${r.description}`} value={value} onChange={(e) => change({ ...choices, answers: withAnswer(choices.answers, r, e.target.value as ImportAnswer | '') })}>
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
