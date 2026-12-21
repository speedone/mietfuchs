// Die Ansicht des Cockpits ab dem zweiten Objekt (#700): das Cockpit des gewählten Objekts (`own`) oder die Übersicht
// über alle Objekte (`all`). Wer ein Objekt hat, hat keine Wahl und sieht keinen Umschalter.
//
// Die Wahl am Umschalter gilt als Vorliebe und wird je Browser gemerkt, eine Annehmlichkeit: Wer mehrere Häuser hat und
// „Alle Objekte“ wählt, beginnt beim nächsten Öffnen dort. Ohne Speicher (privates Fenster) und ohne gemerkte Wahl
// beginnt Mietfuchs wie bisher im Cockpit des gewählten Objekts. Ein Wechsel des Objekts, ob aus einer Zeile der
// Übersicht oder über die Seitenleiste, zeigt dessen Cockpit, ohne die Vorliebe zu ändern: Gewählt wurde ein Objekt.
import { useCallback, useEffect, useRef, useState } from 'react'

export type CockpitView = 'own' | 'all'

const STORAGE_KEY = 'mietfuchs.cockpit.view'

export function readCockpitView(): CockpitView {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'all' ? 'all' : 'own'
  } catch {
    return 'own'
  }
}
function writeCockpitView(view: CockpitView): void {
  try {
    localStorage.setItem(STORAGE_KEY, view)
  } catch {
    // Ohne Speicher gilt die Wahl, bis die Seite neu geladen wird.
  }
}

export type CockpitViewChoice = {
  view: CockpitView
  // Die Wahl am Umschalter, gemerkt
  choose: (view: CockpitView) => void
  // Das Cockpit des Objekts zeigen, ohne die gemerkte Wahl zu ändern (Sprung aus einer Zeile)
  showOwn: () => void
  // Die Übersicht zeigen, ohne die gemerkte Wahl zu ändern (Sprung aus der Seite „Auswertungen“, #1099)
  showAll: () => void
}

// Für App.tsx, oberhalb der Stelle, an der die Seiten je Objekt neu aufgestellt werden.
export function useCockpitView(propertyId: string | undefined): CockpitViewChoice {
  const [view, setView] = useState<CockpitView>(readCockpitView)
  const choose = useCallback((v: CockpitView) => { writeCockpitView(v); setView(v) }, [])
  const showOwn = useCallback(() => setView('own'), [])
  const showAll = useCallback(() => setView('all'), [])
  const before = useRef(propertyId)
  useEffect(() => {
    if (before.current !== undefined && propertyId !== undefined && before.current !== propertyId) setView('own')
    before.current = propertyId
  }, [propertyId])
  return { view, choose, showOwn, showAll }
}
