// Kalender (#801, PR 8, Entwurf 2026-12-04-wartung-design.md, 9.3 und 9.4): die Datei zum Herunterladen (Reiter
// „Prüfungen“ der Seite „Ausstattung & Wartung“) und die Abo-Adresse (Einstellungen). Sätze und Adressen in calendarView.ts.
import { useCallback, useState } from 'react'
import { api, errorText } from '../api'
import { useAccess } from '../access'
import { calendarFileHref, feedAddress, feedReachText, FEED_SECRET_TEXT, FILE_SHARE_TEXT, isLoopbackOrigin } from '../calendarView'
import { copyText } from '../copyText'
import { useLoad } from '../useLoad'
import Card from './Card'
import Field from './Field'
import LoadGate from './LoadGate'
import Term from './Term'
import { useConfirm, useToast } from './feedback'

// Die Datei: ab Werk alle Objekte und ohne Namen. Gewählt wird nur für diesen Download, gespeichert wird nichts.
export function CalendarFileCard({ propertyId, multipleProperties }: { propertyId: string | null; multipleProperties: boolean }) {
  const [scope, setScope] = useState<'all' | 'property'>('all')
  const [names, setNames] = useState(false)
  const href = calendarFileHref(scope === 'property' && multipleProperties ? propertyId : null, names)
  return (
    <Card title="Termine im Kalender">
      <p className="muted">
        Alle <Term id="calendarFeed">Termine</Term> aus „Demnächst fällig“ der nächsten zwei Jahre als Datei für Ihr Kalenderprogramm: Fristen, Prüfungen und
        eigene Termine, je als ganztägiger Termin. Die Datei ist ein Stand von heute; laufend aktuell bleibt der Kalender mit dem
        Abo in den Einstellungen.
      </p>
      {multipleProperties && (
        <div className="row">
          <Field label="Welche Objekte?" width="m">
            <select value={scope} onChange={(e) => setScope(e.target.value === 'property' ? 'property' : 'all')}>
              <option value="all">Alle Objekte</option>
              <option value="property">Nur dieses Objekt</option>
            </select>
          </Field>
        </div>
      )}
      <label className="checkline">
        <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} />
        Namen der Mieter und Notizen aufnehmen
      </label>
      <p className="muted">{FILE_SHARE_TEXT}{names ? ' Mit diesem Häkchen stehen Namen und Notizen in der Beschreibung der Termine.' : ''}</p>
      <a className="btn secondary" href={href} download="mietfuchs-termine.ics">Kalenderdatei herunterladen</a>
    </Card>
  )
}

type Feed = { enabled: boolean; path?: string }

// Das Abo: Die Adresse nennt der Server genau einmal beim Erzeugen (gespeichert ist nur ihr Hash); danach steht sie nur im
// Speicher dieser Seite.
export function CalendarFeedCard() {
  const access = useAccess()
  const info = access?.info ?? null
  const confirm = useConfirm()
  const toast = useToast()
  const [enabled, setEnabled] = useState(false)
  const [path, setPath] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async (signal: AbortSignal) => {
    const feed = await api<Feed>('/api/calendar-feed', { signal })
    if (!signal.aborted) setEnabled(feed.enabled)
  }, [])
  const { state, retry } = useLoad(load)
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  const address = path ? feedAddress(origin, path) : null

  async function create(question: boolean) {
    if (busy) return
    if (question) {
      const ok = await confirm({
        title: 'Neue Adresse erzeugen?',
        message: 'Die bisherige Adresse gilt danach nicht mehr. Tragen Sie die neue in jedem Kalenderprogramm ein, das die Termine abonniert hat.',
        confirmLabel: 'Neue Adresse erzeugen',
        danger: true,
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      const feed = await api<Feed>('/api/calendar-feed', { method: 'POST' })
      setEnabled(true)
      setPath(feed.path ?? null)
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function switchOff() {
    if (busy) return
    const ok = await confirm({
      title: 'Abo ausschalten?',
      message: 'Die Adresse gilt danach nicht mehr; Ihr Kalenderprogramm bekommt keine neuen Termine. Einschalten können Sie es jederzeit wieder, mit einer neuen Adresse.',
      confirmLabel: 'Ausschalten',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api('/api/calendar-feed', { method: 'DELETE' })
      setEnabled(false)
      setPath(null)
      toast('Das Abo ist ausgeschaltet.')
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!address) return
    if (await copyText(address)) toast('Adresse kopiert.')
    else toast('Kopieren ging nicht. Bitte markieren Sie die Adresse und kopieren Sie sie von Hand.', 'error')
  }

  const reach = feedReachText({ reachable: info?.reachable ?? 'local', window: info?.window ?? false, loopback: isLoopbackOrigin(origin) })
  return (
    <Card title="Termine im Kalender abonnieren">
      <LoadGate state={state} retry={retry} what="das Kalender-Abo">
        <p className="muted">
          Mit einer <Term id="calendarFeed">Abo-Adresse</Term> holt sich Ihr Kalenderprogramm die Termine aus „Demnächst fällig“ selbst und bleibt aktuell.
        </p>
        <p className="muted">{FEED_SECRET_TEXT}</p>
        <p className="muted">{reach}</p>
        {!enabled && (
          <button type="button" className="btn secondary" disabled={busy} onClick={() => void create(false)}>Abo einschalten</button>
        )}
        {enabled && address && (
          <div data-feed-address>
            <p className="mb-1">Diese Adresse tragen Sie in Ihrem Kalenderprogramm als Abo ein. Mietfuchs zeigt sie nur jetzt:</p>
            <p className="mt-0"><code className="break-all">{address}</code></p>
            <button type="button" className="btn small secondary" onClick={() => void copy()}>Adresse kopieren</button>
          </div>
        )}
        {enabled && !address && (
          <p>
            Das Abo ist eingeschaltet. Die Adresse zeigt Mietfuchs nur einmal beim Erzeugen; haben Sie sie nicht mehr, erzeugen Sie
            eine neue.
          </p>
        )}
        {enabled && (
          <div className="row">
            <button type="button" className="btn secondary" disabled={busy} onClick={() => void create(true)}>Neue Adresse erzeugen …</button>
            <button type="button" className="btn ghost danger-ghost ml-auto" disabled={busy} onClick={() => void switchOff()}>Abo ausschalten …</button>
          </div>
        )}
      </LoadGate>
    </Card>
  )
}
