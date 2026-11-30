// Das eine Muster fürs Laden einer Seite (#758): Eine Seite hat vier Zustände, und jeder muss etwas Eindeutiges zeigen:
// Daten lädt noch, Daten da (auch leer), Laden gescheitert. Vor dem Laden darf nie ein Leerzustand („Noch keine …“) stehen,
// nach einem Fehler nie ein leerer Bereich. `useLoad` führt den Abruf aus und sagt, in welchem Zustand die Seite ist;
// `LoadGate` (components/LoadGate.tsx) zeigt dazu „Lade …“ bzw. den Fehler mit „Erneut versuchen“ oder den Inhalt.
// Der Abruf selbst bleibt Sache der Seite: Er setzt ihren Zustand und wirft bei einem Fehler. Objekt und Zeitraum hängen die
// Schale neu auf (App.tsx, Schlüssel), dann beginnt eine Seite wieder mit „lädt“. Wechselt `load` innerhalb der Seite (der
// Reiter der Abrechnung, das Kalenderjahr), bleibt der bisherige Stand stehen, bis der neue da ist, samt den Bedienelementen
// der Seite; scheitert der neue Abruf, steht der Fehler da.
import { useCallback, useEffect, useState } from 'react'
import { loadErrorText } from './api'

export type LoadState =
  | { phase: 'loading' }
  | { phase: 'ready' }
  | { phase: 'failed', message: string }

type Settled = { load: () => Promise<unknown>, attempt: number, message: string | null }

export function useLoad(load: () => Promise<unknown>): { state: LoadState, retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<Settled | null>(null)
  useEffect(() => {
    // Eine verspätete Antwort einer früheren Anfrage zählt nicht (anderes Objekt, schon neu versucht)
    let current = true
    load().then(
      () => { if (current) setSettled({ load, attempt, message: null }) },
      (e: unknown) => { if (current) setSettled({ load, attempt, message: loadErrorText(e) }) },
    )
    return () => { current = false }
  }, [load, attempt])
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const current = settled !== null && settled.load === load && settled.attempt === attempt
  // Ein neuer Abruf auf einer Seite, die schon geladen war, lässt den bisherigen Stand stehen (kein Blinken der Bedienelemente);
  // nach einem Fehler und bei „Erneut versuchen“ steht dagegen „Lade …“.
  const refreshing = settled !== null && !current && settled.message === null && settled.attempt === attempt
  const state: LoadState = current && settled !== null
    ? (settled.message === null ? { phase: 'ready' } : { phase: 'failed', message: settled.message })
    : refreshing ? { phase: 'ready' } : { phase: 'loading' }
  return { state, retry }
}

// Mehrere Abrufe einer Seite als ein Zustand: gescheitert, sobald einer scheitert, sonst ladend, solange einer lädt.
export function combineLoads(...states: LoadState[]): LoadState {
  return states.find((s) => s.phase === 'failed') ?? states.find((s) => s.phase === 'loading') ?? { phase: 'ready' }
}
