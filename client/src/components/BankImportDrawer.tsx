// Seitenfenster „Kontoauszug einlesen“ (#188, Teil 3): Vorschau des Servers mit Befunden, Rückfragen und dem Satz zum
// Ergebnis; jede Antwort plant neu, „Einlesen“ schickt Datei, Antworten und Marke. Antwortet der Server 409, steht die
// neue Vorschau da. Die Datei und die Rückfragen (darin private Umsätze) leben nur im Zustand dieses Fensters, nie im
// Browserspeicher; Schließen verwirft alles.
import { useEffect, useRef, useState } from 'react'
import { api, ApiError, errorText, fmtEuro } from '../api'
import { ACCOUNT_DOUBT_HINT, ACCOUNT_MIXED_HINT, ACCOUNT_RENTAL_HINT, importBlockText, importDecisionsOf, importDoneText, importPreviewText, LATER_ENTRY_HINT, REFUND_ENTRY_HINT, LATER_HINT, LATER_OPTION, lineHintOf, lineQuestionView, NO_TENANCY_YET, prefilledText, questionKey, questionProblems, type QuestionAnswer } from '../bankView'
import { formatIban } from '../../../shared/iban.ts'
import type { BankImportPreview, BankImportQuestion } from '../types'
import { NO_TABLE, rememberColumns, rememberedColumns, tableField } from '../bankTableView'
import type { BankTableDecisions } from '../../../shared/bankTable.ts'
import BankTableReview from './BankTableReview'
import Drawer from './Drawer'
import Field, { FieldMessage, RequiredMark } from './Field'
import { NoticeBox } from './Notice'

// `mayHandOver` (#1169): Objekt verkauft oder übertragen, die Kaution kann an den Erwerber gegangen sein;
// `handOverQuestion`: was die Seite davor fragt
// `problem` (#1374): der Satz zum unlesbaren Einzug dieses Mietverhältnisses; sein Objekt bekommt im Kontoauszug keine Vorschläge
export type TenancyOption = { id: string; label: string; mayHandOver?: true; handOverQuestion?: string; problem?: string }

const germanDay = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

function form(file: File, fields: Record<string, string>): FormData {
  const fd = new FormData()
  fd.append('statement', file, file.name)
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  return fd
}

export default function BankImportDrawer({ file, tenancies, onClose, onDone }: {
  file: File
  tenancies: readonly TenancyOption[]
  onClose: () => void
  // Die Mitteilung nach dem Einlesen (`importDoneText`): eingelesen, noch nichts gebucht, nächster Schritt.
  onDone: (message: string) => void
}) {
  const [answers, setAnswers] = useState<Record<string, QuestionAnswer>>({})
  // #1018: Antworten zu den Spalten einer CSV-Datei; `remembered`, solange die Spalten vom letzten Einlesen gelten
  const [table, setTable] = useState<BankTableDecisions>(NO_TABLE)
  const [remembered, setRemembered] = useState(false)
  const [preview, setPreview] = useState<BankImportPreview | null>(null)
  const [planning, setPlanning] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stale, setStale] = useState<string | null>(null)
  const seq = useRef(0)
  // Die Fragen der ersten Vorschau bleiben stehen, auch wenn eine Antwort sie beantwortet und der Server sie nicht mehr
  // nennt; sonst verschwände das Feld unter der Hand.
  const [questions, setQuestions] = useState<BankImportQuestion[]>([])

  const fields = (more: Record<string, string> = {}): FormData => form(file, { decisions: JSON.stringify(importDecisionsOf(questions, answers)), ...(table === NO_TABLE ? {} : { table: tableField(table) }), ...more })
  // Mit anderen Spalten oder einem anderen Konto sind es andere Umsätze: Die Rückfragen dazu beginnen von vorn
  const changeTable = (next: BankTableDecisions) => {
    setStale(null)
    setQuestions([])
    setAnswers({})
    setTable(next)
  }

  useEffect(() => {
    const mine = ++seq.current
    setPlanning(true)
    api<BankImportPreview>('/api/bank/import/plan', { method: 'POST', body: fields() })
      .then((p) => {
        if (mine !== seq.current) return
        const columns = p.table && table === NO_TABLE ? rememberedColumns(p.table) : null
        if (columns) {
          setRemembered(true)
          setTable({ ...NO_TABLE, columns })
          return
        }
        setPreview(p)
        merge(p)
        setError(null)
      })
      .catch((e: unknown) => {
        if (mine === seq.current) setError(errorText(e))
      })
      .finally(() => {
        if (mine === seq.current) setPlanning(false)
      })
  }, [file, answers, table]) // eslint-disable-line react-hooks/exhaustive-deps -- `questions` wächst nur aus der Antwort

  const answer = (key: string, patch: QuestionAnswer) => {
    setStale(null)
    // Eine geänderte Antwort zum Konto stellt die Fragen zu seinen Eingängen neu (Durchsicht Teil 3, W4): Nach „Nein“
    // fragt der Server nicht mehr nach ihnen, und eine alte Frage sperrte sonst „Einlesen“.
    if (key.startsWith('account:')) {
      setQuestions((qs) => qs.filter((q) => q.type === 'account'))
      setAnswers((a) => ({ ...Object.fromEntries(Object.entries(a).filter(([k]) => k.startsWith('account:'))), [key]: { ...a[key], ...patch } }))
      return
    }
    setAnswers((a) => ({ ...a, [key]: { ...a[key], ...patch } }))
  }
  // Neue Fragen kommen dazu. Trägt eine neue Frage einen Vorschlag des Servers (Mieternummer im Zweck oder Name und
  // Betrag passen zu genau einem Mietverhältnis), steht er als Antwort darin, solange noch keine gegeben ist;
  // „Einlesen“ bestätigt ihn, der Grund steht am Feld.
  const merge = (p: BankImportPreview) => {
    setQuestions((qs) => [...qs, ...p.questions.filter((q) => !qs.some((x) => questionKey(x) === questionKey(q)))])
    const suggested = p.questions.flatMap((q) => (q.type === 'entry' && q.suggestion ? [{ key: questionKey(q), q, s: q.suggestion }] : []))
    if (suggested.length > 0) {
      setAnswers((a) => {
        const fresh = suggested.filter(({ key }) => a[key] === undefined)
        if (fresh.length === 0) return a
        // Ohne „als Zahler merken“ (Durchsicht): Ein Vorschlag aus Name und Betrag darf kein Konto dauerhaft merken; sonst
        // würde jeder spätere Eingang davon auch auf einem Mischkonto einzeln gespeichert, ohne dass jemand es gewählt hat.
        return { ...a, ...Object.fromEntries(fresh.map(({ key, s }) => [key, { as: 'rent' as const, tenancyId: s.tenancyId, rememberPayer: false }])) }
      })
    }
  }
  // Gezeigt und geprüft werden die Fragen, die der Server noch stellt, und die schon beantworteten.
  const shown = questions.filter((q) => answers[questionKey(q)] !== undefined || (preview?.questions ?? []).some((p) => questionKey(p) === questionKey(q)))
  const open = questionProblems(shown, answers)
  const unanswered = shown.filter((q) => q.type === 'entry' && answers[questionKey(q)]?.as === undefined)
  const prefilled = prefilledText(shown, answers)
  // Die Datei selbst ist noch nicht geklärt: Dann hat der Server keinen Plan und keine Marke
  const tableOpen = preview?.table !== undefined && preview.token === ''
  const csv = preview?.table !== undefined
  const ready = !planning && preview !== null && preview.ready && open.length === 0

  const submit = async () => {
    if (!preview || !ready || busy) return
    setBusy(true)
    try {
      await api<{ ok: true; sentence: string }>('/api/bank/import', { method: 'POST', body: fields({ token: preview.token }) })
      if (preview.table && table.columns) rememberColumns(preview.table)
      onDone(importDoneText(preview.summary, csv))
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.data.preview) {
        const fresh = e.data.preview as BankImportPreview
        setPreview(fresh)
        merge(fresh)
        setStale(e.message)
      } else setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer open title="Kontoauszug einlesen" subtitle={file.name} onClose={onClose} width={csv ? 960 : undefined} value={{ answers, table }} busy={busy} onSubmit={() => void submit()} hint="Strg+S liest ein · Esc schließt"
      actions={<button type="button" className="btn" disabled={!ready || busy} aria-describedby={!ready && !planning && preview ? 'bank-import-why' : undefined} onClick={() => void submit()}>Einlesen</button>}>
      {error && <NoticeBox level="error" action={error} />}
      {stale && <NoticeBox level="warning" action={stale} />}
      {planning && !preview && <p className="muted">Die Datei wird gelesen …</p>}
      {preview && (
        <>
          {preview.table && <BankTableReview preview={preview.table} choices={table} remembered={remembered} onChange={(next) => { if (next.columns !== table.columns) setRemembered(false); changeTable(next) }} />}
          {/* Solange Rückfragen offen sind, zählt der Satz nur die Tage ohne Frage („0 Umsätze“, #644); er steht
              erst da, wenn alles beantwortet ist. Was fehlt, sagt der Satz unter den Fragen. Der Satz entsteht aus den Zahlen
              (`importPreviewText`), mit demselben Wort wie die Mitteilung danach; `sentence` des Servers dient nur dem Vergleich darunter. */}
          {!tableOpen && (preview.ready || preview.questions.length === 0) && <p role="status">{importPreviewText(preview.summary, csv)}</p>}
          {/* Was der Satz zum Ergebnis schon sagt ("schon eingelesen"), steht nicht noch einmal als Befund (Klicktest B2). */}
          {preview.findings.filter((f) => f.message !== preview.sentence).map((f, i) => <NoticeBox key={i} level={f.level} context={f.where} action={f.message} />)}
          {/* Nachtrag 13.11.: Hundert private Eingänge sollen nicht hundert Klicks kosten. „privat“ ist die sichere Wahl, davon
              bleibt nur die Tagessumme; gegebene Antworten und Vorschläge bleiben stehen. */}
          {prefilled && <p>{prefilled}</p>}
          {unanswered.length > 0 && tenancies.length > 0 && <p className="muted">{LATER_ENTRY_HINT}</p>}
          {unanswered.length > 0 && <p className="muted">{REFUND_ENTRY_HINT}</p>}
          {unanswered.length > 1 && (
            <div>
              <button type="button" className="btn secondary" onClick={() => {
                setStale(null)
                setAnswers((a) => ({ ...a, ...Object.fromEntries(unanswered.map((q) => [questionKey(q), { as: 'private' as const }])) }))
              }}>{`Alle übrigen als privat (${unanswered.length})`}</button>
            </div>
          )}
          {shown.some((q) => q.type === 'line') && <p className="muted" id="bank-import-line">{lineHintOf(shown)}</p>}
          {shown.map((q) => {
            const key = questionKey(q)
            const a = answers[key] ?? {}
            if (q.type === 'account') {
              return (
                <fieldset key={key} className="field-group">
                  <legend className="field-legend">Konto<RequiredMark /></legend>
                  <p>{`Das Konto ${q.iban ? formatIban(q.iban) : q.otherId ?? ''} wurde noch nie eingelesen. Ist es Ihr Konto für Mieteingänge?`}</p>
                  <p className="muted">Ein Kautionskonto lesen Sie hier bitte nicht ein.</p>
                  <p className="muted">{ACCOUNT_DOUBT_HINT}</p>
                  {/* Untereinander: nebeneinander liefen die beiden Antworten am schmalen Fenster in eine Zeile (Klicktest 13.11.). */}
                  <div className="flex flex-col gap-1">
                    <label><input type="radio" name={key} required aria-describedby={`${key}-mixed`} checked={a.accept === true && !a.rental} onChange={() => answer(key, { accept: true, rental: false })} /> Ja, mein Konto für Mieteingänge</label>
                    <p id={`${key}-mixed`} className="muted m-0">{ACCOUNT_MIXED_HINT}</p>
                    {/* Nachtrag 13.11.: Ein reines Vermieterkonto gleich als solches anlegen; dann gibt es keine Rückfrage je
                        Eingang. Der Satz darunter ist die Bestätigung dazu, wie in der Karte „Konten“. */}
                    <label><input type="radio" name={key} required checked={a.accept === true && a.rental === true} aria-describedby={`${key}-rental`} onChange={() => answer(key, { accept: true, rental: true })} /> Ja, ein Konto nur für die Vermietung</label>
                    <p id={`${key}-rental`} className="muted m-0">{ACCOUNT_RENTAL_HINT}</p>
                    <label><input type="radio" name={key} required checked={a.accept === false} onChange={() => answer(key, { accept: false, rental: false })} /> Nein, nicht einlesen</label>
                  </div>
                </fieldset>
              )
            }
            if (q.type === 'line') {
              const v = lineQuestionView(q)
              return (
                <fieldset key={key} className="field-group" aria-describedby="bank-import-line">
                  <legend className="field-legend">{v.title}</legend>
                  <p className="m-0">{v.text}</p>
                  <ul>{v.places.map((p, i) => <li key={i}>{p}</li>)}</ul>
                  {v.field && (
                    <Field label={v.field} hint={v.hint ?? `Eine Zahl von 0 bis ${q.count}. Bei 0 kommt keiner dazu.`} error={open.find((p) => p.field === key)?.text}>
                      <input value={a.extra ?? ''} inputMode="numeric" onChange={(e) => answer(key, { extra: e.target.value })} />
                    </Field>
                  )}
                  <div className="flex flex-col gap-1">
                    {v.options.map((o) => (
                      <label key={o.label}><input type="radio" name={key} checked={a.separate === o.separate} onChange={() => answer(key, { separate: o.separate })} /> {o.label}</label>
                    ))}
                  </div>
                </fieldset>
              )
            }
            const from = q.counterpartyName ?? q.counterpartyIban ?? 'unbekannter Herkunft'
            return (
              <fieldset key={key} className="field-group">
                <legend className="sr-only">Eingang</legend>
                <Field label={`Was ist der Eingang vom ${germanDay(q.bookingDate)} über ${fmtEuro(q.amountCents)} von ${from}?`} hint={q.purpose || undefined} required>
                  <select value={a.as ?? ''} onChange={(e) => {
                    const as = (e.target.value || undefined) as QuestionAnswer['as']
                    answer(key, { as })
                  }}>
                    <option value="">Bitte wählen</option>
                    <option value="rent">Mieteingang</option>
                    <option value="deposit">Kaution</option>
                    <option value="private">privat</option>
                  </select>
                </Field>
                {/* #769: Das Mietverhältnis ist nur Pflicht, wenn das Konto als Zahler gemerkt wird; sonst „später zuordnen“. */}
                {(a.as === 'rent' || a.as === 'deposit') && tenancies.length === 0 && <p className="muted">{NO_TENANCY_YET}</p>}
                {(a.as === 'rent' || a.as === 'deposit') && tenancies.length > 0 && (
                  <Field label="Mietverhältnis" required={a.rememberPayer === true}
                    hint={q.suggestion && a.as === 'rent' && a.tenancyId === q.suggestion.tenancyId ? `Vorschlag: ${q.suggestion.reason}` : (a.tenancyId ? undefined : LATER_HINT)}>
                    <select value={a.tenancyId ?? ''} onChange={(e) => {
                      const tenancyId = e.target.value || undefined
                      // Ab Werk wird das Konto mit der ersten Wahl eines Mietverhältnisses gemerkt (#644). Dieser Haken geht mit „später
                      // zuordnen“ wieder weg; ein von Hand gesetzter bleibt und meldet wie bisher.
                      if (tenancyId !== undefined && a.rememberPayer === undefined) answer(key, { tenancyId, rememberPayer: q.counterpartyIban !== null, rememberAuto: true })
                      else if (tenancyId === undefined && a.rememberAuto === true) answer(key, { tenancyId, rememberPayer: undefined, rememberAuto: false })
                      else answer(key, { tenancyId })
                    }}>
                      <option value="">{LATER_OPTION}</option>
                      {tenancies.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                  </Field>
                )}
                {/* Auch bei der Kaution (#644): Gemerkt erkennt die Zuordnung danach das Mietverhältnis über die IBAN. */}
                {(a.as === 'rent' || a.as === 'deposit') && q.counterpartyIban !== null && tenancies.length > 0 && (
                  <label><input type="checkbox" checked={a.rememberPayer === true} onChange={(e) => answer(key, { rememberPayer: e.target.checked, rememberAuto: false })} /> Dieses Konto als Zahler merken</label>
                )}
                {a.as !== undefined && open.find((p) => p.field === key) && <FieldMessage error={open.find((p) => p.field === key)?.text ?? ''} />}
              </fieldset>
            )
          })}
          {!ready && !planning && <p id="bank-import-why" className="muted">{importBlockText({ columnsOpen: !!preview.table?.problem, fileOpen: tableOpen, questions: shown, answers })}</p>}
        </>
      )}
    </Drawer>
  )
}
