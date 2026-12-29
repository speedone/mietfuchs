import { useEffect, useState, type ReactNode } from 'react'
import { api, ApiError, errorText } from '../api'
import { MOBILE_QUERY, useMediaQuery } from './MobileNav'
import { NoticeBox } from './Notice'
import { databaseHint, DISMISS_KEY, UPDATE_DISMISS_KEY, updateHint, type HealthReport } from '../database'
import type { DatabaseState } from '../types'

// Was beim Start mit den Daten geschehen ist, einmal gesagt (#55).
//
// Den Umstieg in die Datenbank macht der Server beim Start; hier steht nur, was der Nutzer
// davon merkt. Gelingt er, ist es ein Satz und ein Knopf. Scheitert er, steht dieselbe Stelle
// für die Erklärung - dann arbeitet Mietfuchs unverändert mit der bisherigen Datei weiter, und
// genau das muss dabeistehen, damit niemand seine Daten für verloren hält.
//
// Gefragt wird einmal beim Öffnen. Der Umstieg läuft beim Start des Servers, danach ändert sich
// daran nichts mehr, solange er läuft. Bleibt die Antwort aus, bleibt der Hinweis aus, wie beim
// Update-Hinweis.
//
// Er steht bewusst im Hauptbereich und nicht in der Seitenleiste: Dort wäre er auf kleinen
// Bildschirmen ausgeblendet (siehe `.sidebar .update-hint` in index.css), und gerade die
// Meldung über einen gescheiterten Umstieg darf nicht davon abhängen, wie breit das Fenster ist.
// Der Speicher des Browsers kann fehlen oder werfen (privates Fenster, gesperrte Website-Daten).
// Dann erscheint ein Hinweis eben beim nächsten Öffnen noch einmal; kaputtgehen darf nichts.
function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* siehe oben */
  }
}

// Ein Backup einspielen, wenn sich die Datenbank nicht öffnen lässt (Durchsicht vor 0.15.0, Daten 6): Ohne Datenbank
// laden die Einstellungen nicht, und die Meldung rät genau dazu. Die Datei, die sich nicht öffnen ließ, legt der Server
// vorher als mietfuchs.sqlite.vor-restore beiseite (restoreDatabase in server/src/index.ts); verloren geht nichts.
function ClosedRestore({ reloadPage }: { reloadPage: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<string[]>([])
  async function restore(file: File) {
    setBusy(true)
    setError('')
    setNotes([])
    try {
      const fd = new FormData()
      fd.append('file', file)
      const answer = await api<{ notes?: string[] }>('/api/restore', { method: 'POST', body: fd })
      const notes = answer?.notes ?? []
      if (notes.length > 0) {
        setNotes(notes)
        setBusy(false)
        return
      }
      reloadPage()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }
  return (
    <>
      <p className="mt-3">
        Haben Sie ein Backup (eine ZIP-Datei)? Dann können Sie es hier einspielen. Die Datei, die sich gerade nicht öffnen
        lässt, bleibt daneben erhalten.
      </p>
      <div className="row mt-2">
        <label className="btn secondary">
          Backup einspielen …
          <input
            type="file"
            accept=".zip,application/zip"
            className="sr-only"
            disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restore(f) }}
          />
        </label>
      </div>
      {error && <NoticeBox className="mt-2" level="error" title="Das Backup ließ sich nicht einspielen" action={error} />}
      {notes.length > 0 && <NoticeBox className="mt-2" level="info" title="Backup eingespielt" action={notes.join(' ')} fix={{ label: 'Mietfuchs neu laden', onClick: reloadPage }} />}
    </>
  )
}

export default function DatabaseNotice({ onClosed, quit, reloadPage = () => window.location.reload() }: {
  // Ob die Datenbank geschlossen ist (Praxistest O): Dann blendet App.tsx die Seite aus, deren Fehlerkasten sonst
  // denselben Grund ein zweites Mal rot zeigte
  onClosed?: (closed: boolean) => void
  // „Mietfuchs beenden“, wo es das gibt (App.tsx, `canQuit`); steht im Hinweis, wenn die Datenbank geschlossen ist
  quit?: ReactNode
  reloadPage?: () => void
} = {}) {
  const [report, setReport] = useState<HealthReport | null>(null)
  // Am Handy steht „Verstanden“ unter dem Text statt daneben (Praxistest N-01-390)
  const mobile = useMediaQuery(MOBILE_QUERY)
  const [dismissed, setDismissed] = useState<string | null>(() => remembered(DISMISS_KEY))
  const [updateDismissed, setUpdateDismissed] = useState<string | null>(() => remembered(UPDATE_DISMISS_KEY))

  useEffect(() => {
    api<HealthReport>('/healthz')
      .then((r) => setReport(r))
      // Ohne Datenbank antwortet der Bericht mit 503 (für Container), trägt aber den Grund; gerade dann wird er gebraucht
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 503) setReport(err.data as HealthReport)
      })
  }, [])

  const database: DatabaseState | null = report?.database ?? null
  const hint = databaseHint(database, dismissed)
  const closed = hint?.kind === 'closed'
  useEffect(() => {
    if (report) onClosed?.(closed)
  }, [report, closed, onClosed])
  // Nach einem Update (#154). Neben einem gelungenen Umstieg steht er nie: Der Umstieg schreibt
  // in eine neue Datei, und der Server nennt dann keine Sicherung.
  const update = updateHint(database, report?.version, updateDismissed)
  // Umgezogen (#517): auf jeder Seite und ohne „Verstanden“, denn jede Änderung wird hier abgelehnt
  const moved = report?.moved ?? null
  if (!hint && !update && !moved) return null

  const hintButton = hint && hint.kind !== 'closed' ? (
    <button className="btn" onClick={() => {
      remember(DISMISS_KEY, hint.message)
      setDismissed(hint.message)
    }}>Verstanden</button>
  ) : null
  const updateButton = update ? (
    <button className="btn" onClick={() => {
      remember(UPDATE_DISMISS_KEY, update.dismissKey)
      setUpdateDismissed(update.dismissKey)
      // Der Server nennt die Sicherung auch nach einem Neustart, bis sie weggeklickt ist
      // (#180). Scheitert das, bleibt der Hinweis in diesem Browser trotzdem zu.
      api('/api/database/migrated/seen', { method: 'POST', body: JSON.stringify({ key: update.dismissKey }) }).catch(() => {})
    }}>Verstanden</button>
  ) : null

  // Beide Hinweise nur am Bildschirm: Gedruckt stand „Sicherung vor dem Update angelegt“ als eigene Seite vor der
  // Abrechnung (Druck, #415).
  return (
    <>
      {moved && (
        <section className="card db-notice db-notice-problem no-print" role="status">
          <span className="db-notice-icon" aria-hidden="true">📦</span>
          <div className="db-notice-body">
            <h2>Nur noch zum Ansehen</h2>
            <p>{moved.message}</p>
          </div>
        </section>
      )}
      {hint && (
        <section className={`card db-notice no-print${hint.kind === 'failed' || hint.kind === 'closed' ? ' db-notice-problem' : ''}`} role="status">
          <span className="db-notice-icon" aria-hidden="true">{hint.kind === 'failed' || hint.kind === 'closed' ? '⚠️' : hint.kind === 'stale' ? 'ℹ️' : '🗄️'}</span>
          <div className="db-notice-body">
            <h2>{hint.kind === 'closed' ? 'Mietfuchs kann Ihre Daten gerade nicht öffnen' : hint.kind === 'done' ? 'Ihre Daten sind umgezogen' : hint.kind === 'stale' ? 'Im Datenordner liegt noch eine alte Datei' : 'Der Umstieg der Daten ist nicht gelungen'}</h2>
            <p>{hint.message}</p>
            {hint.notes.map((note) => <p key={note} className="muted">{note}</p>)}
            {hint.guideUrl && <p className="mt-2"><a href={hint.guideUrl} target="_blank" rel="noreferrer">Zur Anleitung: Zurück zu einer älteren Version</a></p>}
            {closed && <ClosedRestore reloadPage={reloadPage} />}
            {closed && quit && <div className="row mt-3">{quit}</div>}
            {mobile && hintButton && <div className="row mt-3">{hintButton}</div>}
          </div>
          {!mobile && hintButton}
        </section>
      )}
      {update && (
        <section className="card db-notice no-print" role="status">
          <span className="db-notice-icon" aria-hidden="true">🗄️</span>
          <div className="db-notice-body">
            <h2>Sicherung vor dem Update angelegt</h2>
            <p>{update.message}</p>
            <p><a href={update.guideUrl} target="_blank" rel="noreferrer">Zur Anleitung: Zurück zu einer älteren Version</a></p>
            {mobile && <div className="row mt-3">{updateButton}</div>}
          </div>
          {!mobile && updateButton}
        </section>
      )}
    </>
  )
}
