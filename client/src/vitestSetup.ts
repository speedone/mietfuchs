// Läuft vor jeder Testdatei (`setupFiles` in vite.config.ts). `findBy…` und `waitFor` warten
// voreingestellt nur eine Sekunde; unter Last (voller Testlauf, Server- und Client-Tests parallel)
// scheiterten so Belege, propertyCreate und AiSettings gelegentlich, ohne dass etwas falsch war
// (Durchsicht von #221). Ein Element, das wirklich nie erscheint, fällt auch nach fünf Sekunden auf.
import { configure } from '@testing-library/react'
import { afterAll, beforeEach } from 'vitest'
import { endDialogEvents, installDialogPolyfill } from './testing/dialog'

configure({ asyncUtilTimeout: 5000 })

// `<dialog>` mit `showModal()` (#346): Menüblatt, Rückfrage und Seitenfenster brauchen es, und jsdom
// kennt es nicht. Nur, wo eine Datei jsdom anfordert; die übrigen laufen ohne `window`.
if (typeof window !== 'undefined' && 'HTMLDialogElement' in window) {
  installDialogPolyfill()
  // Kein `close` nach dem Ende der Datei, wenn jsdom schon abgebaut ist (#942).
  afterAll(endDialogEvents)
}

// Jeder Test beginnt wie eine neue Sitzung: Seiten merken ihren Zustand in sessionStorage (etwa die Unterlagen), und ein
// Test sollte den nächsten nicht dort beginnen lassen.
if (typeof window !== 'undefined') {
  beforeEach(() => {
    try { sessionStorage.clear() } catch { /* ohne Speicher nichts zu räumen */ }
    // Die gemerkte Ansicht der Tabellen (#1051) liegt in localStorage; sie soll den nächsten Test nicht sortiert beginnen lassen.
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith('mietfuchs.tabelle.')) localStorage.removeItem(key)
    } catch { /* ohne Speicher nichts zu räumen */ }
  })
}
