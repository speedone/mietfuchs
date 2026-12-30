// Seitenfenster „Mietverhältnisse einlesen“ (#695, zweite Stufe), nach dem Vorbild von „Zählerstände einlesen“
// (ReadingImportDrawer.tsx): Datei wählen, Vorschau des Servers je Mietverhältnis, Rückfragen beantworten, „Einlesen“
// schickt Datei, Antworten und Marke. Jede Antwort plant neu; antwortet der Server 409, steht die neue Vorschau da.
// Gespeichert wird nichts vor „Einlesen“. Das Objekt ist das gewählte (`?property=`), nie eine Spalte.
import { useEffect, useRef, useState } from 'react'
import { api, ApiError, errorText } from '../api'
import { withProperty } from '../property'
import { linesText, shownRows } from '../readingImportView'
import { entryDetails, SKIP_UNIT, tenancyDecisionsOf, tenancyDoneText, tenancyOpenText, tenancyPreviewText, TENANCY_STATUS_BADGE } from '../tenancyImportView'
import type { TableImportChoice, TenancyImportPreview } from '../types'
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

export default function TenancyImportDrawer({ propertyId, onClose, onDone }: {
  propertyId: string | null | undefined
  onClose: () => void
  // Die Mitteilung nach dem Einlesen (`tenancyDoneText`): Zahl der Mietverhältnisse und der Rückweg über den Verlauf.
  onDone: (message: string) => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [confirmed, setConfirmed] = useState<number[]>([])
  const [preview, setPreview] = useState<TenancyImportPreview | null>(null)
  const [planning, setPlanning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stale, setStale] = useState<string | null>(null)
  const seq = useRef(0)
  // Die Wohnungen der ersten Vorschau bleiben als Felder stehen, auch wenn die Antwort sie erledigt.
  const [choices, setChoices] = useState<TableImportChoice[]>([])
  const planUrl = withProperty('/api/import/tenancies/plan', propertyId)

  useEffect(() => {
    if (!file) return
    const mine = ++seq.current
    setPlanning(true)
    const decisions = tenancyDecisionsOf(choices, preview?.entries ?? [], answers, confirmed)
    api<TenancyImportPreview>(planUrl, { method: 'POST', body: form(file, { decisions: JSON.stringify(decisions) }) })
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
  }, [file, answers, confirmed, planUrl]) // eslint-disable-line react-hooks/exhaustive-deps -- `choices` und `preview` kommen aus der Antwort

  const choose = (chosen: File | null) => {
    seq.current++
    setFile(chosen)
    setAnswers({})
    setConfirmed([])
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
      const decisions = tenancyDecisionsOf(choices, preview.entries, answers, confirmed)
      const res = await api<{ ok: true; written: number }>(withProperty('/api/import/tenancies', propertyId), { method: 'POST', body: form(file, { decisions: JSON.stringify(decisions), token: preview.token }) })
      onDone(tenancyDoneText(res.written))
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.data.preview) {
        const fresh = e.data.preview as TenancyImportPreview
        setPreview(fresh)
        setChoices(fresh.choices)
        setStale(e.message)
      } else setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const shown = preview ? shownRows(preview.entries) : null
  const open = preview ? tenancyOpenText(preview.summary) : []
  const labelOf = (id: string): string => preview?.units.find((u) => u.id === id)?.label ?? id

  return (
    <Drawer open title="Mietverhältnisse einlesen" onClose={onClose} value={{ file: file?.name ?? '', answers, confirmed }} busy={busy} width={760} onSubmit={() => void submit()} hint="Strg+S liest ein · Esc schließt"
      actions={<button type="button" className="btn" disabled={!ready || busy} aria-describedby={!ready && preview ? 'tenancy-import-why' : undefined} onClick={() => void submit()}>Einlesen</button>}>
      <p>
        Lesen Sie Mietverhältnisse aus einer CSV-Datei ein, etwa aus Ihrer bisherigen Mieterliste. Jede Zeile nennt Wohnung,
        Mieter und Einzug, dazu Auszug, Personen, Kaltmiete und Vorauszahlung. Ändert sich ein Betrag oder die Personenzahl,
        steht dasselbe Mietverhältnis in einer weiteren Zeile, deren Spalte „Gilt ab“ den Tag nennt. Sie sehen zuerst, was angelegt wird.
      </p>
      <p>
        <a href="/api/import/tenancies/template" download>Vorlage herunterladen (CSV)</a>
        <span className="muted"> · Ihre eigene Tabelle speichern Sie im Tabellenprogramm über „Speichern unter“ als CSV.</span>
      </p>
      <Field label="CSV-Datei mit Mietverhältnissen" width="full">
        <input type="file" aria-label="CSV-Datei mit Mietverhältnissen" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
      </Field>
      {error && <NoticeBox level="error" action={error} />}
      {stale && <NoticeBox level="warning" action={stale} />}
      {planning && !preview && <p className="muted">Die Datei wird gelesen …</p>}
      {preview && shown && (
        <>
          <p role="status">{tenancyPreviewText(preview.summary)}</p>
          {choices.map((c) => (
            <fieldset key={c.key} className="field-group">
              <legend className="sr-only">Wohnung der Tabelle</legend>
              <Field label={`Welche Wohnung ist „${c.text}“?`} hint={`${c.reason} Betrifft ${linesText(c.lines)}.`} required>
                <select value={answers[c.key] ?? ''} onChange={(e) => { setStale(null); setAnswers((a) => ({ ...a, [c.key]: e.target.value })) }}>
                  <option value="">Bitte wählen</option>
                  {c.candidates.map((id) => <option key={id} value={id}>{labelOf(id)}</option>)}
                  <option value={SKIP_UNIT}>Nicht einlesen</option>
                </select>
              </Field>
            </fieldset>
          ))}
          <Table className="stacked" aria-label="Vorschau der Mietverhältnisse">
            <thead><tr><th>Zeilen</th><th>Wohnung</th><th>Mieter</th><th>Angaben</th><th>Ergebnis</th></tr></thead>
            <tbody>
              {shown.rows.map((e) => {
                const first = e.lines[0] ?? 0
                return (
                  <tr key={first} data-line={first}>
                    <td data-label="Zeilen">{e.lines.join(', ')}</td>
                    <td data-label="Wohnung">{e.unitId ? <>{labelOf(e.unitId)}{labelOf(e.unitId) !== e.unitText && <><br /><span className="muted">{`Datei: ${e.unitText}`}</span></>}</> : e.unitText || '-'}</td>
                    <td data-label="Mieter">{e.tenantName || '-'}</td>
                    <td data-label="Angaben">{entryDetails(e).map((d) => <span key={d} className="block">{d}</span>)}</td>
                    <td data-label="Ergebnis">
                      <span className={TENANCY_STATUS_BADGE[e.status].className}>{TENANCY_STATUS_BADGE[e.status].text}</span>
                      {e.message && <><br /><span className="muted">{e.message}</span></>}
                      {e.note && <><br /><span className="muted">{e.note}</span></>}
                      {e.status === 'question' && (
                        <><br /><label><input type="checkbox" checked={confirmed.includes(first)} onChange={(ev) => {
                          setStale(null)
                          setConfirmed((c) => (ev.target.checked ? [...c.filter((l) => l !== first), first] : c.filter((l) => l !== first)))
                        }} /> Trotzdem anlegen<span className="sr-only">{`, ${e.tenantName}`}</span></label></>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
          {shown.hidden > 0 && <p className="muted">{`Weitere ${shown.hidden.toLocaleString('de-DE')} Mietverhältnisse ohne Befund werden ebenso angelegt.`}</p>}
          {open.length > 0 && <p id="tenancy-import-why" className="muted">{open.join(' ')}</p>}
        </>
      )}
    </Drawer>
  )
}
