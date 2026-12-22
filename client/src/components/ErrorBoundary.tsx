// Fehlergrenzen (#1134). Ohne sie hängt React nach einem Fehler beim Zeichnen den ganzen Baum aus, und es bleibt eine leere
// Seite. Drei Stellen: um die Seite (Seitenleiste und Kopf bleiben bedienbar), um die Fenster der Schale (Suche, „Objekt
// anlegen“) und ganz außen um alles, auch Anmeldung und Provider. Aufräumen (Scroll-Sperre, Druckklassen, offene Formulare)
// tun die Effekte der ausgehängten Teile selbst.
//
// Die äußere steht über `UIProvider`: Die Ansicht nutzt deshalb keine Mitteilungen und keine Rückfragen. Gefangen wird nur,
// was beim Zeichnen und in Effekten wirft; ein gescheiterter Abruf oder Klick meldet sich weiter an seiner Stelle.
import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { copyText } from '../copyText'
import { CHUNK_TEXT, crashKind, crashReport } from '../crashReport'
import { applyTheme, storedTheme } from '../theme'
import Drawer from './Drawer'

type CatchProps = {
  // Ändert er sich, wird wieder gezeichnet (Seite, Objekt, Zeitraum). Kein `key`: Der hängte bei jedem Wechsel alles neu ein
  resetKey?: string
  fallback: (error: unknown, retry: () => void, failedAgain: boolean) => ReactNode
  children: ReactNode
}
type CatchState = { failed: { error: unknown } | null; retried: boolean; resetKey: string | undefined }

class Catch extends Component<CatchProps, CatchState> {
  state: CatchState = { failed: null, retried: false, resetKey: this.props.resetKey }
  static getDerivedStateFromError(error: unknown): Partial<CatchState> {
    return { failed: { error } }
  }
  static getDerivedStateFromProps(props: CatchProps, state: CatchState): Partial<CatchState> | null {
    return props.resetKey === state.resetKey ? null : { failed: null, retried: false, resetKey: props.resetKey }
  }
  retry = () => this.setState({ failed: null, retried: true })
  render() {
    const { failed, retried } = this.state
    return failed ? this.props.fallback(failed.error, this.retry, retried) : this.props.children
  }
}

const reloadWindow = () => window.location.reload()
const SAVED = 'Ihre gespeicherten Daten sind davon nicht betroffen. Was Sie gerade eingegeben und noch nicht gespeichert haben, kann verloren sein.'

// Exportiert für die Musterseite
export function CrashView({ error, title, place, failedAgain = false, onRetry, reloadPage = reloadWindow, inWindow = false }: {
  error: unknown
  title: string
  place?: string
  failedAgain?: boolean
  onRetry?: () => void
  reloadPage?: () => void
  // Im Seitenfenster trägt der Kopf des Fensters den Titel und nimmt es den Fokus
  inWindow?: boolean
}) {
  const kind = crashKind(error)
  const report = crashReport(error, { place })
  const [copied, setCopied] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  // Mit der Seite ist auch das Element mit dem Fokus weg. Wer gerade woanders steht (Seitenleiste), bleibt dort.
  useEffect(() => {
    const active = document.activeElement
    if (!active || active === document.body) heading.current?.focus()
  }, [])
  const copy = async () => {
    setCopied('')
    setCopied(await copyText(report) ? 'Kopiert.' : 'Kopieren ging nicht. Bitte markieren Sie den Text von Hand.')
  }
  return (
    <>
      {!inWindow && <h1 tabIndex={-1} ref={heading}>{kind === 'chunk' ? 'Bitte laden Sie Mietfuchs neu' : title}</h1>}
      <div role="alert">
        <p>
          {failedAgain && 'Auch der erneute Versuch ist gescheitert. '}
          {kind === 'chunk' ? CHUNK_TEXT : 'Mietfuchs ist beim Anzeigen auf einen Fehler gestoßen.'} {SAVED}
        </p>
        {kind === 'foreignDom' && <p>Oft liegt das an der Übersetzung des Browsers oder an einer Erweiterung, die Seiten verändert. Schalten Sie sie für Mietfuchs aus und laden Sie neu.</p>}
      </div>
      <div className="mb-6 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={reloadPage}>Neu laden</button>
        {onRetry && kind !== 'chunk' && <button type="button" className="btn secondary" onClick={onRetry}>Erneut versuchen</button>}
      </div>
      <p className="muted">
        Bleibt der Fehler, hilft diese Meldung bei der Suche danach. Verschickt wird sie nicht. Geben Sie sie weiter, lesen Sie sie vorher durch:
        In Einzelfällen steht ein Stück Ihrer Daten darin, etwa ein Name.
      </p>
      <div className="command-box">
        <pre tabIndex={0} role="group" aria-label="Fehlermeldung" data-testid="crash-report" className="whitespace-pre-wrap wrap-anywhere">{report}</pre>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn secondary small" onClick={() => void copy()}>Fehlermeldung kopieren</button>
        <span role="status">{copied}</span>
      </div>
    </>
  )
}

export function PageErrorBoundary({ resetKey, place, onRetry, reloadPage, children }: {
  resetKey: string
  // Der Name der Seite für den Bericht
  place?: string
  onRetry?: () => void
  reloadPage?: () => void
  children: ReactNode
}) {
  return (
    <Catch resetKey={resetKey} fallback={(error, retry, failedAgain) => (
      <CrashView error={error} title="Diese Seite lässt sich gerade nicht anzeigen" place={place} failedAgain={failedAgain} reloadPage={reloadPage}
        onRetry={() => { retry(); onRetry?.() }} />
    )}>{children}</Catch>
  )
}

// Um ein Fenster, das nicht zu einer Seite gehört: Die Seite dahinter bleibt, und das nächste Öffnen versucht es neu.
export function WindowErrorBoundary({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Catch resetKey={String(open)} fallback={(error) => (
      <Drawer open={open} title="Dieses Fenster lässt sich gerade nicht anzeigen" value={error} onClose={onClose} cancelLabel="Schließen">
        <CrashView error={error} title="" inWindow />
      </Drawer>
    )}>{children}</Catch>
  )
}

function AppCrash({ error }: { error: unknown }) {
  // Das Design setzt sonst erst die Schale (App.tsx); wirft sie vorher, stünde die Ansicht auch im dunklen Design weiß da
  useLayoutEffect(() => {
    if (!document.documentElement.dataset.theme) applyTheme(storedTheme(), window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  }, [])
  return <main><CrashView error={error} title="Mietfuchs lässt sich gerade nicht anzeigen" /></main>
}

export function AppErrorBoundary({ children }: { children: ReactNode }) {
  return <Catch fallback={(error) => <AppCrash error={error} />}>{children}</Catch>
}
