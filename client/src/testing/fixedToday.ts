// Fester Tag für eine ganze Testdatei (#1257): Wer Testdaten mit festen Jahren hat, ruft das einmal oben in der Datei auf. Die
// Seiten beginnen im Vorjahr von heute; ohne festen Tag passen feste Jahre ab dem nächsten 1. Januar nicht mehr dazu. Gefälscht
// ist nur `Date`, und die Uhr läuft weiter, damit `findBy…` und `waitFor` wie sonst arbeiten.
import { afterEach, beforeEach, vi } from 'vitest'

export function fixedToday(day: string): void {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${day}T12:00:00`), shouldAdvanceTime: true }) })
  afterEach(() => { vi.useRealTimers() })
}
