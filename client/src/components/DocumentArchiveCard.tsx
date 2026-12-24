// Einstellungen: Belege aus Paperless-ngx holen (#1246). Zuerst die Verbindung (Adresse und Schlüssel, geprüft beim
// Verbinden), dann das Schlagwort und auf Wunsch das regelmäßige Holen. Den Schlüssel zeigt die Karte nie wieder.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { DocumentArchiveTag, DocumentArchiveView } from '../../../shared/types.ts'
import { api, errorText } from '../api'
import { ARCHIVE_HELP_URL, lastRunText, runningText, type ConnectedArchive } from '../documentArchiveView'
import type { JumpProps } from '../focus'
import { useOpenForm } from '../property'
import { useDocumentArchive } from '../useDocumentArchive'
import { useDraft } from '../useDraft'
import { useLoad } from '../useLoad'
import ArchiveResult from './ArchiveResult'
import Card from './Card'
import DraftActions from './DraftActions'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import LoadGate from './LoadGate'
import { NoticeBox } from './Notice'

export default function DocumentArchiveCard({ jump }: { jump?: JumpProps }) {
  const archive = useDocumentArchive()
  const { view, setView } = archive
  // Die Felder erst auf Wunsch: Die meisten haben kein Paperless-ngx und sollen hier nichts ausfüllen wollen (S6).
  const [form, setForm] = useState(false)
  // Ein Sprung hierher kommt an, bevor der Inhalt da ist: Dann ist die Seite noch zu kurz, um die Karte nach oben zu holen.
  const mark = useRef<HTMLParagraphElement>(null)
  const jumped = jump?.className !== undefined
  const loaded = view !== null
  useEffect(() => {
    if (jumped && loaded) mark.current?.closest('section')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }, [jumped, loaded])
  return (
    <Card title="Belege aus Paperless-ngx" {...jump}>
      <p ref={mark} className="muted">
        Nur für Sie, wenn Sie Ihre Unterlagen schon mit Paperless-ngx ablegen, einem eigenen Programm zur Dokumentenablage.{' '}
        <a href={ARCHIVE_HELP_URL} target="_blank" rel="noreferrer">Anleitung</a>
      </p>
      <LoadGate state={archive.state} retry={archive.retry} what="die Verbindung zu Paperless-ngx">
        {view && form && (
          <ConnectForm current={view.connected ? view : null} onCancel={() => setForm(false)} onConnected={(next) => { setView(next); setForm(false) }} />
        )}
        {view && !view.connected && !form && (
          <div className="row center">
            <button type="button" className="btn secondary" onClick={() => setForm(true)}>Verbinden …</button>
            <span className="muted">Dann holt Mietfuchs Ihre Rechnungen von dort als Kopie in den Eingang. Ohne Verbindung fehlt Ihnen nichts.</span>
          </div>
        )}
        {view?.connected && !form && <Connected key={view.url} view={view} archive={archive} onChange={() => setForm(true)} />}
      </LoadGate>
    </Card>
  )
}

function ConnectForm({ current, onCancel, onConnected }: { current: ConnectedArchive | null; onCancel: () => void; onConnected: (view: DocumentArchiveView) => void }) {
  const toast = useToast()
  const [url, setUrl] = useState(current?.url ?? '')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useOpenForm(url !== (current?.url ?? '') || token !== '')
  async function connect() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const next = await api<DocumentArchiveView>('/api/document-archive/connection', { method: 'PUT', body: JSON.stringify({ url, token }) })
      toast('Verbunden mit Paperless-ngx.')
      onConnected(next)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void connect() }}>
      <div className="row">
        <Field label="Adresse von Paperless-ngx" hint="So, wie sie im Browser steht, etwa http://192.168.1.20:8000">
          <input value={url} autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} inputMode="url" onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <Field label="Schlüssel" hint={current ? 'Leer lassen, wenn er gleich bleibt. Eine andere Adresse braucht ihn neu.' : 'In Paperless-ngx unter „Mein Profil“, Feld „API-Authentifizierungstoken“'}>
          <input type="password" value={token} autoComplete="off" onChange={(e) => setToken(e.target.value)} />
        </Field>
      </div>
      <p className="muted">
        Den Schlüssel finden Sie in Paperless-ngx oben rechts am Benutzernamen unter „Mein Profil“. Steht dort noch keiner, erzeugt ihn der Knopf mit dem Kreispfeil daneben, sobald Sie die Rückfrage mit „Ja“ bestätigen.
        Er bleibt auf dem Rechner, auf dem Mietfuchs läuft, und steht in keinem Backup.
      </p>
      {error && <NoticeBox level="error" title="Nicht verbunden" action={error} />}
      <div className="row">
        <button type="submit" className="btn" disabled={busy}>{busy && <span className="spinner" />}Verbinden</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={onCancel}>Abbrechen</button>
      </div>
    </form>
  )
}

type Choice = { tagId: string; doneTagId: string; autoFetch: boolean }

function Connected({ view, archive, onChange }: { view: ConnectedArchive; archive: ReturnType<typeof useDocumentArchive>; onChange: () => void }) {
  const confirm = useConfirm()
  const toast = useToast()
  const [tags, setTags] = useState<DocumentArchiveTag[]>([])
  const load = useLoad(useCallback(async (signal: AbortSignal) => {
    const list = await api<DocumentArchiveTag[]>('/api/document-archive/tags', { signal })
    if (!signal.aborted) setTags(list)
  }, []))
  const draft = useDraft<Choice>({ tagId: view.tagId === null ? '' : String(view.tagId), doneTagId: view.doneTagId === null ? '' : String(view.doneTagId), autoFetch: view.autoFetch })
  const choice = draft.value
  const set = (change: Partial<Choice>) => draft.set({ ...choice, ...change })
  // Der gespeicherte Wert steht immer zur Wahl, auch wenn es das Schlagwort dort nicht mehr gibt
  const options = (id: number | null, name: string, without: string) =>
    [...(id !== null && !tags.some((t) => t.id === id) ? [{ id, name: load.state.phase === 'ready' ? `${name} (nicht mehr zu sehen)` : name }] : []), ...tags].filter((t) => String(t.id) !== without)
      .map((t) => <option key={t.id} value={t.id}>{t.name}</option>)
  const save = async (value: Choice) => {
    if (value.tagId === '') throw new Error('Bitte wählen Sie das Schlagwort, dessen Dokumente Mietfuchs holen soll.')
    archive.setView(await api<DocumentArchiveView>('/api/document-archive', {
      method: 'PUT', body: JSON.stringify({ tagId: Number(value.tagId), doneTagId: value.doneTagId === '' ? null : Number(value.doneTagId), autoFetch: value.autoFetch }),
    }))
    toast('Gespeichert.')
  }
  async function disconnect() {
    const ok = await confirm({
      title: 'Verbindung trennen?',
      message: 'Mietfuchs vergisst Adresse und Schlüssel und holt nichts mehr. Schon geholte Belege bleiben, und in Paperless-ngx ändert sich nichts.',
      confirmLabel: 'Trennen',
      danger: true,
    })
    if (!ok) return
    try {
      archive.setView(await api<DocumentArchiveView>('/api/document-archive/connection', { method: 'DELETE' }))
      toast('Die Verbindung ist getrennt.')
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  async function again() {
    const ok = await confirm({
      title: 'Gelöschte Belege wieder holen?',
      message: 'Mietfuchs holt auch die Dokumente noch einmal, deren Beleg Sie hier gelöscht haben, sofern sie in Paperless-ngx noch das Schlagwort tragen.',
      confirmLabel: 'Wieder holen',
    })
    if (ok) await archive.fetchNow(true)
  }
  const blocked = view.running ? '' : view.tagId === null ? 'Wählen Sie zuerst ein Schlagwort und speichern Sie es.' : draft.dirty ? 'Erst speichern oder verwerfen.' : ''
  return (
    <>
      <div className="row center">
        <p className="m-0 min-w-0 break-words">Verbunden mit <a href={view.url} target="_blank" rel="noreferrer">{view.url}</a>{view.keyHint && <span className="muted"> · Schlüssel {view.keyHint}</span>}</p>
        <button type="button" className="btn small secondary" onClick={onChange}>Verbindung ändern …</button>
        <button type="button" className="btn small ghost danger-ghost" onClick={() => void disconnect()}>Verbindung trennen …</button>
      </div>
      {view.unencrypted && <NoticeBox level="warning" title="Unverschlüsselt" action="Diese Adresse liegt außerhalb Ihres Heimnetzes und beginnt mit http://. Schlüssel und Belege gehen dabei lesbar durchs Internet. Nehmen Sie die Adresse mit https://." />}
      <LoadGate state={load.state} retry={load.retry} what="die Schlagworte aus Paperless-ngx">
        <div className="row mt-4">
          <Field label="Dokumente mit diesem Schlagwort holen" hint="Legen Sie es in Paperless-ngx unter „Tags“ an, etwa „Mietfuchs“">
            <select value={choice.tagId} onChange={(e) => set({ tagId: e.target.value })}>
              {view.tagId === null && <option value="">Bitte wählen</option>}
              {options(view.tagId, view.tagName, choice.doneTagId)}
            </select>
          </Field>
          <Field label="Geholtes dort markieren mit" hint="Freiwillig; die anderen Schlagworte bleiben">
            <select value={choice.doneTagId} onChange={(e) => set({ doneTagId: e.target.value })}>
              <option value="">Nicht markieren</option>
              {options(view.doneTagId, view.doneTagName, choice.tagId)}
            </select>
          </Field>
        </div>
        {tags.length === 0 && <p className="muted">Mietfuchs sieht in Paperless-ngx kein Schlagwort. Legen Sie dort unter „Tags“ eines an und laden Sie diese Seite neu. Gibt es schon eines, gehört es einem anderen Benutzer als der Schlüssel: Geben Sie es dort für ihn frei.</p>}
      </LoadGate>
      {/* Außerhalb: Abschalten geht auch, wenn Paperless-ngx gerade nicht antwortet */}
      <label className="checkline mt-4">
        <input type="checkbox" checked={choice.autoFetch} onChange={(e) => set({ autoFetch: e.target.checked })} />
        Regelmäßig holen, solange Mietfuchs läuft (nach dem Start und dann jede Stunde)
      </label>
      <DraftActions draft={draft} onSave={save} what="Paperless-ngx" layout="card" />
      <div className="row center mt-4">
        {view.running
          ? <><span role="status"><span className="spinner" />{runningText(view.running)}</span><button type="button" className="btn small secondary" onClick={() => void archive.cancel()}>Abbrechen</button></>
          : <button type="button" className="btn secondary" disabled={archive.asking || blocked !== ''} aria-describedby={blocked ? 'paperless-gesperrt' : undefined} onClick={() => void archive.fetchNow()}>{archive.asking && <span className="spinner" />}Jetzt holen</button>}
        {blocked && <span id="paperless-gesperrt" className="muted">{blocked}</span>}
        {!view.running && !blocked && view.removed > 0 && (
          <button type="button" className="btn ghost" disabled={archive.asking} onClick={() => void again()}>Gelöschte wieder holen ({view.removed}) …</button>
        )}
      </div>
      {archive.error && <NoticeBox level="error" title="Nicht abgefragt" action={archive.error} />}
      {!view.running && view.last && <p className="muted" role="status">{lastRunText(view.last)}</p>}
      {/* Abgelehntes steht hier, solange es dort das Schlagwort trägt, nicht nur bis zum nächsten Lauf */}
      {!view.running && <ArchiveResult result={{ error: null, notes: [], ...view.last, refused: view.refused }} />}
    </>
  )
}
