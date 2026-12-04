// Seitenfenster „Zählerstände einlesen“ (#695), nach dem Vorbild des Kontoauszugs (BankImportDrawer.tsx): Datei
// wählen, Vorschau des Servers je Zeile, Rückfragen beantworten, „Einlesen“ schickt Datei, Antworten und Marke. Jede
// Antwort plant neu; antwortet der Server 409, steht die neue Vorschau da. Gespeichert wird nichts vor „Einlesen“,
// und die Datei lebt nur im Zustand dieses Fensters. Das Objekt ist das gewählte (`?property=`), nie eine Spalte.
import { useEffect, useRef, useState } from 'react'
import { api, ApiError, errorText } from '../api'
import { withProperty } from '../property'
import { linesText, numberOptions, numberQuestionHint, readingDecisionsOf, readingDoneText, readingOpenText, readingPreviewText, shownRows, SKIP_METER, standText, STATUS_BADGE, type NumberChoice } from '../readingImportView'
import type { ReadingImportChoice, ReadingImportPreview } from '../types'
import Drawer from './Drawer'
import Field from './Field'
import { NoticeBox } from './Notice'
import Table from './Table'

function form(file: File, fields: Record<string, string>): FormData {
  const fd = new FormData()
  fd.append('table', file, file.name)
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  return fd
}

export default function ReadingImportDrawer({ propertyId, onClose, onDone }: {
  propertyId: string | null | undefined
  onClose: () => void
  // Die Mitteilung nach dem Einlesen (`readingDoneText`): Zahl der Stände und der Rückweg über den Verlauf.
  onDone: (message: string) => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [confirmed, setConfirmed] = useState<number[]>([])
  // Die Schreibweise mehrdeutiger Stände („123.456“), solange die Datei sie nicht selbst entscheidet.
  const [numbers, setNumbers] = useState<NumberChoice>('')
  const [preview, setPreview] = useState<ReadingImportPreview | null>(null)
  const [planning, setPlanning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stale, setStale] = useState<string | null>(null)
  const seq = useRef(0)
  // Die Zähler der ersten Vorschau bleiben als Felder stehen, auch wenn die Antwort sie erledigt.
  const [choices, setChoices] = useState<ReadingImportChoice[]>([])
  const planUrl = withProperty('/api/import/readings/plan', propertyId)

  useEffect(() => {
    if (!file) return
    const mine = ++seq.current
    setPlanning(true)
    const decisions = readingDecisionsOf(choices, preview?.rows ?? [], answers, confirmed, numbers)
    api<ReadingImportPreview>(planUrl, { method: 'POST', body: form(file, { decisions: JSON.stringify(decisions) }) })
      .then((p) => {
        if (mine !== seq.current) return
        setPreview(p)
        setChoices(p.choices)
        setError(null)
      })
      .catch((e: unknown) => {
        if (mine !== seq.current) return
        setPreview(null)
        setError(errorText(e))
      })
      .finally(() => {
        if (mine === seq.current) setPlanning(false)
      })
  }, [file, answers, confirmed, numbers, planUrl]) // eslint-disable-line react-hooks/exhaustive-deps -- `choices` und `preview` kommen aus der Antwort

  const choose = (chosen: File | null) => {
    seq.current++
    setFile(chosen)
    setAnswers({})
    setConfirmed([])
    setNumbers('')
    setChoices([])
    setPreview(null)
    setError(null)
    setStale(null)
    setPlanning(chosen !== null)
  }
  const ready = file !== null && !planning && preview !== null && preview.ready

  const submit = async () => {
    if (!file || !preview || !ready || busy) return
    setBusy(true)
    try {
      const decisions = readingDecisionsOf(choices, preview.rows, answers, confirmed, numbers)
      const res = await api<{ ok: true; written: number }>(withProperty('/api/import/readings', propertyId), { method: 'POST', body: form(file, { decisions: JSON.stringify(decisions), token: preview.token }) })
      onDone(readingDoneText(res.written))
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.data.preview) {
        const fresh = e.data.preview as ReadingImportPreview
        setPreview(fresh)
        setChoices(fresh.choices)
        setStale(e.message)
      } else setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const shown = preview ? shownRows(preview.rows) : null
  const open = preview ? readingOpenText(preview.summary) : []
  const labelOf = (id: string): string => preview?.meters.find((m) => m.id === id)?.label ?? id
  const unitOf = (id: string | undefined): string | undefined => preview?.meters.find((m) => m.id === id)?.unit
  const numberQuestion = preview?.numberQuestion

  return (
    <Drawer open title="Zählerstände einlesen" onClose={onClose} value={{ file: file?.name ?? '', answers, confirmed, numbers }} busy={busy} width={720} onSubmit={() => void submit()}
      actions={<button type="button" className="btn" disabled={!ready || busy} aria-describedby={!ready && preview ? 'reading-import-why' : undefined} onClick={() => void submit()}>Einlesen</button>}>
      <p>
        Lesen Sie Zählerstände aus einer CSV-Datei ein, etwa aus Ihrer bisherigen Tabelle. Jede Zeile nennt den Zähler
        (die Zählernummer, sonst Name und Wohnung), das Datum und den Stand. Sie sehen zuerst, was mit jeder Zeile geschieht.
      </p>
      <p>
        <a href="/api/import/readings/template" download>Vorlage herunterladen (CSV)</a>
        <span className="muted"> · Ihre eigene Tabelle speichern Sie im Tabellenprogramm über „Speichern unter“ als CSV.</span>
      </p>
      <Field label="CSV-Datei mit Zählerständen" width="full">
        <input type="file" aria-label="CSV-Datei mit Zählerständen" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
      </Field>
      {error && <NoticeBox level="error" action={error} />}
      {stale && <NoticeBox level="warning" action={stale} />}
      {planning && !preview && <p className="muted">Die Datei wird gelesen …</p>}
      {preview && shown && (
        <>
          <p role="status">{readingPreviewText(preview.summary)}</p>
          {numberQuestion && (
            <fieldset className="field-group">
              <legend className="sr-only">Schreibweise der Zahlen</legend>
              <Field label={`Wie schreibt die Datei Zahlen? „${numberQuestion.example}“ bedeutet:`} hint={numberQuestionHint(numberQuestion)} required>
                <select value={numbers} onChange={(e) => { setStale(null); setNumbers(e.target.value === 'german' || e.target.value === 'technical' ? e.target.value : '') }}>
                  <option value="">Bitte wählen</option>
                  {numberOptions(numberQuestion).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            </fieldset>
          )}
          {choices.map((c) => (
            <fieldset key={c.key} className="field-group">
              <legend className="sr-only">Zähler der Tabelle</legend>
              <Field label={`Welcher Zähler ist „${c.text}“?`} hint={`${c.reason} Betrifft ${linesText(c.lines)}.`} required>
                <select value={answers[c.key] ?? ''} onChange={(e) => { setStale(null); setAnswers((a) => ({ ...a, [c.key]: e.target.value })) }}>
                  <option value="">Bitte wählen</option>
                  {c.candidates.map((id) => <option key={id} value={id}>{labelOf(id)}</option>)}
                  <option value={SKIP_METER}>Nicht einlesen</option>
                </select>
              </Field>
            </fieldset>
          ))}
          <Table className="stacked" aria-label="Vorschau der Zählerstände">
            <thead><tr><th>Zeile</th><th>Zähler</th><th>Datum</th><th className="num">Stand</th><th>Ergebnis</th></tr></thead>
            <tbody>
              {shown.rows.map((r) => (
                <tr key={r.line} data-line={r.line}>
                  <td data-label="Zeile">{r.line}</td>
                  {/* Immer auch, was die Datei nannte: Ein über die Nummer gefundener Zähler kann anders heißen. */}
                  <td data-label="Zähler">{r.meterId ? <>{labelOf(r.meterId)}{r.meterText && <><br /><span className="muted">{`Datei: ${r.meterText}`}</span></>}</> : r.meterText || '-'}</td>
                  <td data-label="Datum">{r.dateText || '-'}</td>
                  <td data-label="Stand" className="num">{standText(r, unitOf(r.meterId))}</td>
                  <td data-label="Ergebnis">
                    <span className={STATUS_BADGE[r.status].className}>{STATUS_BADGE[r.status].text}</span>
                    {r.message && <><br /><span className="muted">{r.message}</span></>}
                    {r.status === 'question' && (
                      <><br /><label><input type="checkbox" checked={confirmed.includes(r.line)} onChange={(e) => {
                        setStale(null)
                        setConfirmed((c) => (e.target.checked ? [...c.filter((l) => l !== r.line), r.line] : c.filter((l) => l !== r.line)))
                      }} /> Trotzdem einlesen<span className="sr-only">{`, Zeile ${r.line}`}</span></label></>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
          {shown.hidden > 0 && <p className="muted">{`Weitere ${shown.hidden.toLocaleString('de-DE')} Zeilen ohne Befund werden ebenso eingelesen.`}</p>}
          {open.length > 0 && <p id="reading-import-why" className="muted">{open.join(' ')}</p>}
        </>
      )}
    </Drawer>
  )
}
