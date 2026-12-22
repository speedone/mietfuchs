// Was der Kopf am Handy unter dem Seitentitel nennt, solange die Ansicht nicht für Objekt und Zeitraum der Seitenleiste gilt
// (Berichte, #1144). Am Rechner sagt es die Kontextzeile (PageHeader), die am Handy fehlt; hier meldet sie ihren Text an App.tsx.
import { createContext, useContext, useLayoutEffect } from 'react'

export const MobileContextSetter = createContext<(line: string | null) => void>(() => {})
// `null`: nichts Eigenes, es gilt die Seitenleiste
export function useMobileContext(line: string | null): void {
  const set = useContext(MobileContextSetter)
  useLayoutEffect(() => {
    if (line === null) return
    set(line)
    return () => set(null)
  }, [line, set])
}
