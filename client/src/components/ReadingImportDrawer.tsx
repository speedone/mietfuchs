// Seitenfenster „Zählerstände einlesen“ (#695), nach dem Vorbild des Kontoauszugs (BankImportDrawer.tsx): Datei
// wählen, Vorschau des Servers je Zeile, Rückfragen beantworten, „Einlesen“ schickt Datei, Antworten und Marke. Jede
// Antwort plant neu; antwortet der Server 409, steht die neue Vorschau da. Gespeichert wird nichts vor „Einlesen“,
// und die Datei lebt nur im Zustand dieses Fensters. Das Objekt ist das gewählte (`?property=`), nie eine Spalte.
// Zweiter Weg (#896): „Aus PDF oder Bild lesen (KI)“. Die KI liest nur Zeilen (Zählernummer, Datum, Stand, Text); der
// Server gibt sie als CSV-Datei im Format der Vorlage zurück, und das Fenster nimmt sie wie eine gewählte Tabelle.
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, errorText } from '../api'
import { aiRequest, progressText, type AiProgress } from '../aiRequest'
import { failureSentence, offersAiSettings, reasonOf } from '../aiFailure'
import { aiMode } from '../belegeView'
import { withProperty } from '../property'
import { buildListUpload, LIST_ACCEPT, LIST_EDGE } from '../readingListIntake'
import { droppedText, LIST_PRIVACY, LIST_WITHOUT_AI, listCsvFile, listResultText, openChoiceCount, skipOpenChoices } from '../readingListView'
import { DATE_NOT_IN_LINE, dateNotInLine, linesText, numberOptions, numberQuestionHint, readingDecisionsOf, readingDoneText, readingOpenText, readingPreviewText, shownRows, SKIP_METER, sourceColumnLabel, standLines, STATUS_BADGE, type NumberChoice } from '../readingImportView'
import type { AiStatus, ReadingImportChoice, ReadingImportPreview, ReadingListResult, Settings } from '../types'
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

// Was das Lesen per KI ergab: der Satz, die weggelassenen Zeilen und die gelesene Liste zum Herunterladen.
type ListOutcome = { result: ReadingListResult; file: File }
// `more`: der Satz des Dienstes, eingeklappt wie bei einem gespeicherten Beleg (KeptReceipt.tsx)
type ListFailure = { text: string; more?: string; settings: boolean }

export default function ReadingImportDrawer({ propertyId, twoTariffs = false, onClose, onDone, onOpenAiSettings }: {
  propertyId: string | null | undefined
  // Hat das Objekt einen Zähler mit zwei Tarifen (#1023)? Dann nennt das Fenster die Spalte „Stand NT“, wie die Vorlage.
  twoTariffs?: boolean
  onClose: () => void
  // Die Mitteilung nach dem Einlesen (`readingDoneText`): Zahl der Stände und der Rückweg über den Verlauf.
  onDone: (message: string) => void
  // Führt in die KI-Einstellungen (App.tsx `openAiSettings`), wenn die KI fehlt oder ihre Einstellung nicht passt.
  onOpenAiSettings?: () => void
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
  // Zählt jede Wahl einer Datei: Eine Liste, die nach einer anderen Wahl ankommt, verdrängt diese nicht.
  const picks = useRef(0)
  // Die Zähler der ersten Vorschau bleiben als Felder stehen, auch wenn die Antwort sie erledigt.
  const [choices, setChoices] = useState<ReadingImportChoice[]>([])
  const planUrl = withProperty('/api/import/readings/plan', propertyId)

  // Lesen per KI (#896). Ob eine KI erreichbar ist, fragt das Fenster wie der Eingang (`aiMode`): erst mit den
  // Einstellungen, einen Dienst im Internet nie.
  const [settings, setSettings] = useState<Settings | null>(null)
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [checking, setChecking] = useState(false)
  const [reading, setReading] = useState(false)
  const [progress, setProgress] = useState<AiProgress | null>(null)
  const [listOutcome, setListOutcome] = useState<ListOutcome | null>(null)
  const [listFailure, setListFailure] = useState<ListFailure | null>(null)
  const abort = useRef<AbortController | null>(null)
  const external = !!settings?.aiExternal?.text || !!settings?.aiExternal?.images
  useEffect(() => {
    let live = true
    api<Settings>('/api/settings').then((s) => { if (live) setSettings(s) }).catch(() => {})
    return () => { live = false; abort.current?.abort() }
  }, [])
  const checkAi = useCallback(async () => {
    if (settings === null || external) return
    setChecking(true)
    try { setStatus(await api<AiStatus>('/api/ai/status')) } catch { /* ohne Antwort: lesen wie vorher */ } finally { setChecking(false) }
  }, [settings, external])
  useEffect(() => { void checkAi() }, [checkAi])
  const withoutAi = aiMode(status, external, reading) === 'ohne'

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
    picks.current++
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

  const readList = async (source: File) => {
    abort.current?.abort()
    const mine = new AbortController()
    abort.current = mine
    setReading(true)
    setProgress(null)
    setListOutcome(null)
    setListFailure(null)
    // Die Vorschau einer vorher gewählten Datei gilt nicht für die Liste, die jetzt gelesen wird.
    choose(null)
    const pick = picks.current
    try {
      const body = await buildListUpload(source, undefined, settings?.ai?.pageImageEdge ?? LIST_EDGE)
      const result = await aiRequest<ReadingListResult>(withProperty('/api/import/readings/read', propertyId), body, { onProgress: setProgress, signal: mine.signal })
      if (mine.signal.aborted) return
      const csv = listCsvFile(result, source.name)
      setListOutcome({ result, file: csv })
      if (result.rows > 0 && picks.current === pick) choose(csv)
    } catch (e) {
      if (mine.signal.aborted || (e instanceof Error && e.name === 'AbortError')) return
      const reason = reasonOf(e)
      setListFailure(reason
        ? { text: failureSentence(reason), more: errorText(e), settings: offersAiSettings(reason.reason) }
        : { text: errorText(e), settings: false })
    } finally {
      if (abort.current === mine) {
        setReading(false)
        setProgress(null)
      }
    }
  }
  const cancelList = () => {
    abort.current?.abort()
    setReading(false)
    setProgress(null)
  }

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

  // Aus einer gelesenen Liste steht jede Zeile da: Neben dem gelesenen Stand soll der Text der Datei stehen, Zeile für
  // Zeile. Ob es eine ist, sagt der Weg (die gewählte Datei ist die gelesene Liste), nicht ein Text an den Zeilen.
  const fromList = file !== null && listOutcome !== null && file === listOutcome.file
  const sourceLabel = preview ? sourceColumnLabel(preview.rows) : ''
  const shown = preview ? shownRows(preview.rows, fromList ? Infinity : undefined) : null
  const openChoices = openChoiceCount(choices, answers)
  const open = preview ? readingOpenText(preview.summary) : []
  const labelOf = (id: string): string => preview?.meters.find((m) => m.id === id)?.label ?? id
  const unitOf = (id: string | undefined): string | undefined => preview?.meters.find((m) => m.id === id)?.unit
  const numberQuestion = preview?.numberQuestion

  return (
    <Drawer open title="Zählerstände einlesen" onClose={onClose} value={{ file: file?.name ?? '', answers, confirmed, numbers }} busy={busy} width={720} onSubmit={() => void submit()} hint="Strg+S liest ein · Esc schließt"
      actions={<button type="button" className="btn" disabled={!ready || busy} aria-describedby={!ready && preview ? 'reading-import-why' : undefined} onClick={() => void submit()}>Einlesen</button>}>
      <p>
        Lesen Sie Zählerstände aus einer CSV-Datei ein, etwa aus Ihrer bisherigen Tabelle. Jede Zeile nennt den Zähler
        (die Zählernummer, sonst Name und Wohnung), das Datum und den Stand. Sie sehen zuerst, was mit jeder Zeile geschieht.
      </p>
      {twoTariffs && (
        <p>
          Bei einem Zähler mit zwei Tarifen steht der Stand HT in der Spalte „Stand“ und der Stand NT in der Spalte „Stand NT“.
          Beide gehören in dieselbe Zeile.
        </p>
      )}
      <p>
        <a href={withProperty('/api/import/readings/template', propertyId)} download>Vorlage herunterladen (CSV)</a>
        <span className="muted"> · Ihre eigene Tabelle speichern Sie im Tabellenprogramm über „Speichern unter“ als CSV.</span>
      </p>
      <Field label="CSV-Datei mit Zählerständen" width="full">
        <input type="file" aria-label="CSV-Datei mit Zählerständen" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
      </Field>
      <section aria-labelledby="reading-list-title" className="stack">
        <h3 id="reading-list-title" className="m-0">Aus PDF oder Bild lesen (KI)</h3>
        <p>
          Haben Sie die Ableseliste des Messdienstes oder Ihre eigene als PDF oder Foto, liest die KI je Zeile Zählernummer,
          Datum und Stand. Danach geht es weiter wie mit einer Tabelle: Sie sehen jeden gelesenen Stand neben dem Text der
          Datei und entscheiden, was eingelesen wird.
        </p>
        <p className="muted">{LIST_PRIVACY}</p>
        {withoutAi && (
          <div className="row center">
            <span id="reading-list-without-ai" className="muted">{LIST_WITHOUT_AI}</span>
            {onOpenAiSettings && <button type="button" className="btn small ghost" onClick={onOpenAiSettings}>KI-Einstellungen öffnen</button>}
            <button type="button" className="btn small ghost" onClick={() => void checkAi()}>Erneut prüfen</button>
            {checking && <span className="muted" role="status">Mietfuchs fragt die KI …</span>}
          </div>
        )}
        {reading ? (
          <p role="status">
            {progress ? progressText(progress) : 'Die Liste wird vorbereitet …'}{' '}
            <button type="button" className="btn secondary" onClick={cancelList}>Lesen abbrechen</button>
          </p>
        ) : (
          <Field label="PDF oder Foto der Ableseliste" width="full">
            <input type="file" aria-label="PDF oder Foto der Ableseliste" accept={LIST_ACCEPT} disabled={withoutAi}
              aria-describedby={withoutAi ? 'reading-list-without-ai' : undefined}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readList(f) }} />
          </Field>
        )}
        {listFailure && (
          <NoticeBox level="error" action={listFailure.text} more={listFailure.more ? <p className="muted">{listFailure.more}</p> : null}>
            {listFailure.settings && onOpenAiSettings && <button type="button" className="btn small ghost" onClick={onOpenAiSettings}>KI-Einstellungen öffnen</button>}
          </NoticeBox>
        )}
        {listOutcome && (
          <>
            <p role="status">{listResultText(listOutcome.result)}</p>
            {listOutcome.result.dropped.length > 0 && (
              <ul aria-label="Weggelassene Zeilen">
                {listOutcome.result.dropped.map((d, i) => <li key={i}>{droppedText(d, listOutcome.result.pages)}</li>)}
              </ul>
            )}
            <p>
              <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(listOutcome.result.csv)}`} download={listOutcome.file.name}>Gelesene Liste herunterladen (CSV)</a>
              <span className="muted"> · zum Nachsehen oder Berichtigen im Tabellenprogramm; danach oben wieder einlesen.</span>
            </p>
          </>
        )}
      </section>
      {error && <NoticeBox level="error" action={error} />}
      {stale && <NoticeBox level="warning" action={stale} />}
      {planning && !preview && <p className="muted">Die Datei wird gelesen …</p>}
      {preview && shown && (
        <>
          <p role="status">{readingPreviewText(preview.summary)}</p>
          {preview.tariffHints && <NoticeBox level="hint" action={preview.tariffHints[0]}>{preview.tariffHints.slice(1).map((t) => <p key={t}>{t}</p>)}</NoticeBox>}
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
          {openChoices > 1 && (
            <p>
              <button type="button" className="btn small secondary" onClick={() => { setStale(null); setAnswers((a) => skipOpenChoices(choices, a)) }}>
                {`Alle ${openChoices.toLocaleString('de-DE')} offenen Zähler nicht einlesen`}
              </button>
              <span className="muted"> · etwa Zähler anderer Häuser auf der Liste des Messdienstes; eine getroffene Wahl bleibt.</span>
            </p>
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
            <thead><tr><th>Zeile</th><th>Zähler</th><th>Datum</th><th className="num">Stand</th>{fromList && <th>{sourceLabel}</th>}<th>Ergebnis</th></tr></thead>
            <tbody>
              {shown.rows.map((r) => (
                <tr key={r.line} data-line={r.line}>
                  <td data-label="Zeile">{r.line}</td>
                  {/* Immer auch, was die Datei nannte: Ein über die Nummer gefundener Zähler kann anders heißen. */}
                  <td data-label="Zähler">{r.meterId ? <>{labelOf(r.meterId)}{r.meterText && <><br /><span className="muted">{`Datei: ${r.meterText}`}</span></>}</> : r.meterText || '-'}</td>
                  <td data-label="Datum">{r.dateText || '-'}{fromList && dateNotInLine(r) && <><br /><span className="muted">{DATE_NOT_IN_LINE}</span></>}</td>
                  <td data-label="Stand" className="num">{standLines(r, unitOf(r.meterId)).map((l, i) => (i === 0 ? l : <Fragment key={i}><br /><span className="muted">{l}</span></Fragment>))}</td>
                  {fromList && <td data-label={sourceLabel}>{r.sourceText ?? '-'}{r.sourceRead && sourceLabel !== 'Von der KI gelesene Zeile' && <> <span className="muted">(von der KI gelesen)</span></>}</td>}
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
