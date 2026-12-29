// Kalender (#801, PR 8, Entwurf 2026-12-04-wartung-design.md, 9.3 und 9.4): die Datei zum Herunterladen (Reiter
// „Anstehend“ der Seite „Ausstattung & Wartung“) und die Abo-Adresse (Einstellungen). Sätze und Adressen in calendarView.ts.
import { useCallback, useState } from 'react'
import { api, errorText, readableMessage } from '../api'
import { appFetch, useAccess } from '../access'
import { calendarFileHref, feedAddress, feedReachText, FEED_SECRET_TEXT, FEED_TO_FILE_TEXT, FILE_SHARE_TEXT, FILE_TO_FEED_TEXT, reachOf, skippedText } from '../calendarView'
import { CALENDAR_OVERDUE_TEXT } from '../../../shared/calendarTexts.ts'
import { copyText } from '../copyText'
import { useLoad } from '../useLoad'
import Card from './Card'
import InfoTip from './InfoTip'
import Field from './Field'
import LoadGate from './LoadGate'
import Term from './Term'
import { useConfirm, useToast } from './feedback'

// Die Datei: ab Werk alle Objekte und ohne Namen. Gewählt wird nur für diesen Download, gespeichert wird nichts. Geholt
// über `appFetch` und erst dann gespeichert (Durchsicht M1): Ein Link mit `download` legte eine Ablehnung als .ics ab.
export function CalendarFileCard({ propertyId, propertyName, multipleProperties }: { propertyId: string | null; propertyName: string; multipleProperties: boolean }) {
  const toast = useToast()
  const [scope, setScope] = useState<'all' | 'property'>('all')
  const [names, setNames] = useState(false)
  const [busy, setBusy] = useState(false)
  const [skipped, setSkipped] = useState<string[]>([])
  const href = calendarFileHref(scope === 'property' && multipleProperties ? propertyId : null, names)

  async function download() {
    if (busy) return
    setBusy(true)
    try {
      const res = await appFetch(href)
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(readableMessage(body?.error, res.status))
      }
      const left = skippedOf(res.headers.get('x-mietfuchs-skipped'))
      setSkipped(left)
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = 'mietfuchs-termine.ics'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      if (left.length > 0) toast(skippedText(left), 'error')
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Termine im Kalender">
      <p className="muted">
        Ihre <Term id="calendarFeed">Termine</Term> der nächsten zwei Jahre als Datei für Ihr Kalenderprogramm, Stand von heute.{' '}
        <InfoTip label="Was steht in der Datei?">
          Fristen, Prüfungen und eigene Termine aus „Demnächst fällig“, je als ganztägiger Termin. {CALENDAR_OVERDUE_TEXT}
        </InfoTip>
      </p>
      {multipleProperties && (
        <div className="row">
          <Field label="Welche Objekte?" width="m">
            <select value={scope} onChange={(e) => setScope(e.target.value === 'property' ? 'property' : 'all')}>
              <option value="all">Alle Objekte</option>
              <option value="property">Nur „{propertyName || 'Ohne Namen'}“</option>
            </select>
          </Field>
        </div>
      )}
      <label className="checkline">
        <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} />
        Namen der Mieter und Notizen aufnehmen
      </label>
      <p className="muted">{FILE_TO_FEED_TEXT}</p>
      <p className="muted">{FILE_SHARE_TEXT}{names ? ' Mit diesem Häkchen stehen Namen und Notizen in der Beschreibung der Termine.' : ''}</p>
      {skipped.length > 0 && <p className="muted">{skippedText(skipped)}</p>}
      <button type="button" className="btn secondary" disabled={busy} onClick={() => void download()}>Kalenderdatei herunterladen</button>
    </Card>
  )
}

const skippedOf = (header: string | null): string[] => {
  if (!header) return []
  try {
    const list: unknown = JSON.parse(decodeURIComponent(header))
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

// `createRefusal`: warum es hier keine neue Adresse gibt (falscher Name in der Adresszeile)
type Feed = { enabled: boolean; path?: string; createRefusal?: string }

// Das Abo: Die Adresse nennt der Server genau einmal beim Erzeugen (gespeichert ist nur ihr Hash); danach steht sie nur im
// Speicher dieser Seite.
export function CalendarFeedCard() {
  const access = useAccess()
  const info = access?.info ?? null
  const confirm = useConfirm()
  const toast = useToast()
  const [enabled, setEnabled] = useState(false)
  const [path, setPath] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async (signal: AbortSignal) => {
    const feed = await api<Feed>('/api/calendar-feed', { signal })
    if (signal.aborted) return
    setEnabled(feed.enabled)
    setRefusal(feed.createRefusal ?? null)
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

  const reach = feedReachText(reachOf(info, origin))
  return (
    <Card title="Termine im Kalender abonnieren">
      <LoadGate state={state} retry={retry} what="das Kalender-Abo">
        <p className="muted">
          Mit einer <Term id="calendarFeed">Abo-Adresse</Term> holt sich Ihr Kalenderprogramm die Termine aus „Demnächst fällig“ selbst und bleibt aktuell.
        </p>
        <p className="muted">{FEED_SECRET_TEXT} {CALENDAR_OVERDUE_TEXT}</p>
        <p className="muted">{FEED_TO_FILE_TEXT}</p>
        <p className="muted">{reach}</p>
        {refusal !== null && <p className="muted">{refusal}</p>}
        {!enabled && refusal === null && (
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
            Das Abo ist eingeschaltet. Die Adresse zeigt Mietfuchs nur einmal beim Erzeugen{refusal === null && '; haben Sie sie nicht mehr, erzeugen Sie eine neue'}.
          </p>
        )}
        {enabled && (
          <div className="row">
            {refusal === null && <button type="button" className="btn secondary" disabled={busy} onClick={() => void create(true)}>Neue Adresse erzeugen …</button>}
            <button type="button" className="btn ghost danger-ghost ml-auto" disabled={busy} onClick={() => void switchOff()}>Abo ausschalten …</button>
          </div>
        )}
      </LoadGate>
    </Card>
  )
}
