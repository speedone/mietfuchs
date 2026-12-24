// Zeigt zu `useLoad` (useLoad.ts), was der Zustand einer Seite verlangt (#758): beim ersten Laden „Lade …“, nach einem Fehler
// was nicht geladen wurde mit dem Satz des Servers und „Erneut versuchen“, sonst den Inhalt. `what` nennt, was geladen
// wird, in Worten des Vermieters („Zähler und Ablesungen“); es steht in beiden Sätzen.
// Gehören Auswahl (Jahr, Reiter) und gezeigte Daten nicht zusammen (`inert`), bleibt der Inhalt stehen, aber nicht bedienbar
// (`inert` sofort, `aria-busy`); „Lade …“ und die gedämpfte Darstellung folgen erst nach 200 ms, damit ein schnelles Laden
// nicht blinkt. Scheitert das Auffrischen, steht der Fehler mit „Erneut versuchen“ über dem alten Inhalt.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { LoadState } from '../useLoad'
import { NoticeBox } from './Notice'

export const LOAD_SHOW_DELAY_MS = 200

// Ob ein Zustand schon so lange gilt, dass er gezeigt wird
export function useAfterDelay(active: boolean): boolean {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!active) { setLate(false); return }
    const timer = setTimeout(() => setLate(true), LOAD_SHOW_DELAY_MS)
    return () => clearTimeout(timer)
  }, [active])
  return active && late
}

export default function LoadGate({ state, retry, what, children }: {
  state: LoadState
  retry: () => void
  what: string
  children: ReactNode
}) {
  const first = state.phase === 'loading'
  const refreshing = state.phase === 'ready' && state.loading
  const late = useAfterDelay(first || refreshing)
  // Ob es schon eine Antwort gab, und sei es ein Fehler: Nur davor blendet ein Bericht seine Leiste aus (tables.css, #1273)
  const answered = useRef(false)
  if (!first) answered.current = true
  if (state.phase === 'loading') {
    // Im Baum von Anfang an (Tests, Vorleser), sichtbar erst nach der Verzögerung
    return <p className="muted" role="status" data-load-state="loading" data-load-first={answered.current ? undefined : ''} style={late ? undefined : { visibility: 'hidden' }}><span className="spinner" />Lade {what} …</p>
  }
  if (state.phase === 'failed') {
    return (
      <div data-load-state="failed" role="alert">
        <NoticeBox level="error" title={`Nicht geladen: ${what}`} action={state.message} fix={{ label: 'Erneut versuchen', onClick: retry }} />
      </div>
    )
  }
  return (
    <>
      {state.error !== null && (
        <div data-load-state="stale" role="alert">
          <NoticeBox level="error" title={`Nicht aktualisiert: ${what}`} action={`${state.error} Darunter steht noch der vorige Stand; er lässt sich nicht bedienen.`} fix={{ label: 'Erneut versuchen', onClick: retry }} />
        </div>
      )}
      {refreshing && <p className="muted" role="status" data-load-state="refreshing" style={late ? undefined : { visibility: 'hidden' }}><span className="spinner" />Lade {what} …</p>}
      {/* Immer derselbe Knoten, damit nichts ausgehängt wird: Scrollposition und aufgeklappte Karten bleiben */}
      <div inert={state.inert} aria-busy={refreshing} {...(state.inert ? { 'data-load-inert': '' } : {})} style={late && refreshing ? { opacity: 0.6 } : undefined}>{children}</div>
    </>
  )
}
