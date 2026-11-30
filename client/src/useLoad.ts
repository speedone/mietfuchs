// Das eine Muster fürs Laden einer Seite (#758): Eine Seite hat vier Zustände, und jeder muss etwas Eindeutiges zeigen:
// Daten lädt noch, Daten da (auch leer), Laden gescheitert. Vor dem Laden darf nie ein Leerzustand („Noch keine …“) stehen,
// nach einem Fehler nie ein leerer Bereich. `useLoad` führt den Abruf aus und sagt, in welchem Zustand die Seite ist;
// `LoadGate` (components/LoadGate.tsx) zeigt dazu „Lade …“ bzw. den Fehler mit „Erneut versuchen“ oder den Inhalt.
// Der Abruf bekommt ein Signal (`AbortSignal`) und GIBT NICHTS ZURÜCK, was die Seite ungeprüft setzt: Er setzt den Zustand der
// Seite nur, wenn `signal.aborted` nicht gilt, und reicht das Signal an `api(…, { signal })` weiter. `useLoad` bricht den
// überholten Abruf ab (die letzte ANTWORT zählt, nicht die letzte Anfrage, auch für `reload`), und wirft bei einem Fehler.
// Objekt und Zeitraum hängen die Schale neu auf (App.tsx, Schlüssel), dann beginnt eine Seite wieder mit „lädt“. Wechselt
// `load` innerhalb der Seite (Reiter der Abrechnung, Kalenderjahr), steht der bisherige Inhalt NICHT BEDIENBAR (`inert`) da,
// bis der neue Stand da ist: Auswahl und gezeigte Daten gehören sonst nicht zusammen. `reload` lädt dieselbe Auswahl neu (nach
// dem Speichern) und lässt den Inhalt bedienbar. Scheitert das Auffrischen, bleibt der alte Inhalt (inert) mit dem Fehler stehen.
import { useCallback, useEffect, useRef, useState } from 'react'
import { loadErrorText } from './api'

export type LoadState =
  | { phase: 'loading' }
  | { phase: 'failed', message: string }
  // `inert`: Auswahl und Inhalt passen nicht zusammen (andere Auswahl lädt oder scheiterte); `loading`: ein Abruf läuft;
  // `error`: ein Auffrischen scheiterte
  | { phase: 'ready', inert: boolean, loading: boolean, error: string | null }

export const READY: LoadState = { phase: 'ready', inert: false, loading: false, error: null }
// Ob die Seite frische, zur Auswahl passende Daten hat (für alles, was neben dem Gate steht)
export const isFresh = (s: LoadState): boolean => s.phase === 'ready' && !s.inert

export type Loader = (signal: AbortSignal) => Promise<unknown>
type Settled = { load: Loader, attempt: number, message: string | null, hadData: boolean }

export function useLoad(load: Loader): { state: LoadState, retry: () => void, reload: () => Promise<void> } {
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<Settled | null>(null)
  const hadData = useRef(false)
  const live = useRef<AbortController | null>(null)
  const latest = useRef({ load, attempt })
  latest.current = { load, attempt }
  // Ein Lauf bricht den vorigen ab; nur der letzte darf Zustand setzen (die Seite prüft dasselbe Signal vor jedem `set…`)
  const run = useCallback((ownSelection: boolean): Promise<void> => {
    live.current?.abort()
    const ctl = new AbortController()
    live.current = ctl
    const { load: fn, attempt: at } = latest.current
    return fn(ctl.signal).then(
      () => {
        if (ctl.signal.aborted) return
        hadData.current = true
        setSettled({ load: fn, attempt: at, message: null, hadData: true })
      },
      (e: unknown) => {
        if (ctl.signal.aborted) return
        // Ein Neuladen derselben Auswahl, die schon steht, lässt den Zustand; der Aufrufer zeigt den Fehler selbst
        setSettled((prev) => (ownSelection || prev === null || prev.load !== fn || prev.attempt !== at || prev.message !== null
          ? { load: fn, attempt: at, message: loadErrorText(e), hadData: hadData.current } : prev))
        throw e
      },
    )
  }, [])
  useEffect(() => {
    run(true).catch(() => { /* steht im Zustand */ })
    return () => live.current?.abort()
  }, [load, attempt, run])
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const reload = useCallback(() => run(false), [run])
  const cur = settled !== null && settled.load === load && settled.attempt === attempt ? settled : null
  let state: LoadState
  if (cur && cur.message === null) state = READY
  else if (cur && cur.hadData) state = { phase: 'ready', inert: true, loading: false, error: cur.message }
  else if (cur) state = { phase: 'failed', message: cur.message ?? '' }
  else if (settled !== null && settled.hadData) state = { phase: 'ready', inert: true, loading: true, error: null }
  else state = { phase: 'loading' }
  return { state, retry, reload }
}

// Mehrere Abrufe einer Seite als ein Zustand: gescheitert, sobald einer scheitert, sonst ladend, solange einer lädt.
export function combineLoads(...states: LoadState[]): LoadState {
  const failed = states.find((s) => s.phase === 'failed')
  if (failed) return failed
  if (states.some((s) => s.phase === 'loading')) return { phase: 'loading' }
  const ready = states.flatMap((s) => (s.phase === 'ready' ? [s] : []))
  return { phase: 'ready', inert: ready.some((s) => s.inert), loading: ready.some((s) => s.loading), error: ready.find((s) => s.error !== null)?.error ?? null }
}
