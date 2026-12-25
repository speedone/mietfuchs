// Karten, die ihren Stand selbst laden (Vorlagen, Briefpapier, Rechtswerte), bleiben neben dem Reiter „Verlauf“ geladen
// (#991). Nach einem Rücksprung dort zeigten sie sonst Altes, und wer es bearbeitet, überschriebe die Rücknahme (#1309).
// Die Seite zählt die Rücksprünge, jede Karte lädt danach neu. Was aus `settings` kommt, frischt `reload` der App auf.
import { createContext, useContext, useEffect, useRef } from 'react'

export const RevertCount = createContext(0)

// `editing`: Ein offenes Fenster behält seinen Text und den Stand, mit dem es ihn vergleicht; geladen wird nach dem Schließen.
export function useReloadAfterRevert(load: () => unknown, editing = false): void {
  const count = useContext(RevertCount)
  const seen = useRef(count)
  const run = useRef(load)
  run.current = load
  useEffect(() => {
    if (editing || seen.current === count) return
    seen.current = count
    void run.current()
  }, [count, editing])
}
