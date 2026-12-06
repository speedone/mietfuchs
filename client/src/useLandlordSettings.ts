// Die Angaben zum Vermieter aus den Einstellungen (#761), für das Formular des Objekts: An leeren Feldern steht, was geerbt
// wird, und ein anderer Vermieter am Objekt fragt vor dem Speichern nach. Ohne Antwort (Fehler, Test ohne Einstellungen)
// `null`: Dann steht nur „wie in den Einstellungen“, und es wird nicht gefragt.
import { useEffect, useState } from 'react'
import { api } from './api'
import type { Settings } from './types'

// Dazu, ob die Einstellungen Angaben zur Umsatzsteuer haben (#316): Erst dann erscheint der Abschnitt am Objekt.
export type LandlordSettings = Pick<Settings, 'landlordName' | 'iban' | 'landlordAddress' | 'landlordContact'> & Partial<Pick<Settings, 'vatStatus' | 'taxNumber' | 'vatId'>>
export function useLandlordSettings(active = true): LandlordSettings | null {
  const [settings, setSettings] = useState<LandlordSettings | null>(null)
  // Wie das Muster der Seiten (#758): das Signal an `api`, Zustand nur, solange es nicht abgebrochen ist.
  useEffect(() => {
    if (!active) return
    const ctl = new AbortController()
    const { signal } = ctl
    api<unknown>('/api/settings', { signal }).then((s) => {
      if (signal.aborted) return
      const ok = typeof s === 'object' && s !== null && typeof Reflect.get(s, 'landlordName') === 'string' && typeof Reflect.get(s, 'iban') === 'string'
      setSettings(ok ? (s as LandlordSettings) : null)
    }, () => { if (!signal.aborted) setSettings(null) })
    return () => ctl.abort()
  }, [active])
  return settings
}
