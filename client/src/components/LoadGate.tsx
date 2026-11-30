// Zeigt zu `useLoad` (useLoad.ts), was der Zustand einer Seite verlangt (#758): beim Laden „Lade …“, nach einem Fehler
// was nicht geladen wurde mit dem Satz des Servers und „Erneut versuchen“, sonst den Inhalt. `what` nennt, was geladen
// wird, in Worten des Vermieters („Zähler und Ablesungen“); es steht in beiden Sätzen.
import type { ReactNode } from 'react'
import type { LoadState } from '../useLoad'
import { NoticeBox } from './Notice'

export default function LoadGate({ state, retry, what, children }: {
  state: LoadState
  retry: () => void
  what: string
  children: ReactNode
}) {
  if (state.phase === 'loading') {
    return <p className="muted" role="status" data-load-state="loading"><span className="spinner" />Lade {what} …</p>
  }
  if (state.phase === 'failed') {
    return (
      <div data-load-state="failed">
        <NoticeBox level="error" title={`Nicht geladen: ${what}`} action={state.message} fix={{ label: 'Erneut versuchen', onClick: retry }} />
      </div>
    )
  }
  return <>{children}</>
}
