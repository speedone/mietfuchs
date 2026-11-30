// Die Angaben zum Vermieter aus den Einstellungen (#761), für das Formular des Objekts: An leeren Feldern steht, was geerbt
// wird, und ein anderer Vermieter am Objekt fragt vor dem Speichern nach. Ohne Antwort (Fehler, Test ohne Einstellungen)
// `null`: Dann steht nur „wie in den Einstellungen“, und es wird nicht gefragt.
import { useEffect, useState } from 'react'
import { api } from './api'
import type { Settings } from './types'

export type LandlordSettings = Pick<Settings, 'landlordName' | 'iban' | 'landlordAddress' | 'landlordContact'>
export function useLandlordSettings(active = true): LandlordSettings | null {
  const [settings, setSettings] = useState<LandlordSettings | null>(null)
  useEffect(() => {
    if (!active) return
    let alive = true
    api<unknown>('/api/settings').then((s) => {
      if (!alive) return
      const ok = typeof s === 'object' && s !== null && typeof Reflect.get(s, 'landlordName') === 'string' && typeof Reflect.get(s, 'iban') === 'string'
      setSettings(ok ? (s as LandlordSettings) : null)
    }, () => { if (alive) setSettings(null) })
    return () => { alive = false }
  }, [active])
  return settings
}
