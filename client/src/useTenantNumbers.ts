import { useEffect, useState } from 'react'
import { api } from './api'
import type { TenantNumberEntry } from '../../shared/types.ts'

// Die vergebenen Mieternummern aller Objekte (#902), geladen, solange `active` gilt (Formular des Mietverhältnisses,
// Mieterwechsel); nur für den Hinweis auf dieselbe Nummer. Scheitert das Laden, fehlt nur der Hinweis, gespeichert wird
// trotzdem.
export function useTenantNumbers(active: boolean): TenantNumberEntry[] {
  const [entries, setEntries] = useState<TenantNumberEntry[]>([])
  useEffect(() => {
    if (!active) return
    const ctrl = new AbortController()
    api<TenantNumberEntry[]>('/api/tenant-numbers', { signal: ctrl.signal }).then(setEntries, () => setEntries([]))
    return () => ctrl.abort()
  }, [active])
  return entries
}
