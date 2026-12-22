import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import type { Unit, UnitFeatureCount } from '../../shared/types.ts'

const NONE: UnitFeatureCount[] = []

// Die benutzten Merkmale aller Objekte (#1156), neu geladen, sobald die Wohnungen es sind. Scheitert das Laden, fehlen
// Vorschläge und „Merkmale verwalten“, gespeichert wird trotzdem.
export function useUnitFeatures(units: readonly Unit[]): { features: UnitFeatureCount[]; reload: () => void } {
  const [features, setFeatures] = useState<UnitFeatureCount[]>(NONE)
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    api<UnitFeatureCount[]>('/api/unit-features', { signal: ctrl.signal }).then((list) => setFeatures(list.length > 0 ? list : NONE), () => { if (!ctrl.signal.aborted) setFeatures(NONE) })
    return () => ctrl.abort()
  }, [units, turn])
  return { features, reload: useCallback(() => setTurn((n) => n + 1), []) }
}
