// Die Antworten eines Berichts je Objekt (#1144): dieselbe Route wie bisher, einmal je gewähltem Objekt, höchstens sechs zugleich.
// Gezeigt wird erst, wenn alle da sind; nie steht eine Teilsumme da. Lässt sich ein Objekt nicht laden, steht es mit dem Satz des
// Servers in `failed`, die übrigen gelten; scheitern alle, scheitert der Bericht (LoadGate). Ein Filter lädt nicht nach, ein
// weiteres Objekt nur sich selbst.
import { useCallback, useRef, useState } from 'react'
import { loadErrorText } from './api'
import { propertyName } from './propertyView'
import { isFresh, useLoad, type LoadState } from './useLoad'

export const PARALLEL_LOADS = 6
export type ReportPart<T> = { id: string; name: string; data: T }
export type FailedPart = { id: string; name: string; error: string }
export type ReportParts<T> = {
  parts: ReportPart<T>[]
  failed: FailedPart[]
  state: LoadState
  retry: () => void
  // Passen Auswahl und Gezeigtes zusammen? Erst dann darf gedruckt und gespeichert werden.
  fresh: boolean
  // „12 von 50 Objekten geladen“, solange mehrere laden
  progress: string | null
}

// `key`: wovon die Antwort außer dem Objekt abhängt (Jahr)
export function useReportParts<T>(properties: readonly { id: string; name: string }[], key: string, fetchOne: (propertyId: string, signal: AbortSignal) => Promise<T>): ReportParts<T> {
  const cache = useRef(new Map<string, T>())
  const [loaded, setLoaded] = useState<{ parts: ReportPart<T>[]; failed: FailedPart[] }>({ parts: [], failed: [] })
  const [done, setDone] = useState(0)
  const latest = useRef({ properties, fetchOne })
  latest.current = { properties, fetchOne }
  const ids = JSON.stringify(properties.map((p) => p.id))
  const load = useCallback(async (signal: AbortSignal) => {
    const { properties: wanted, fetchOne: fetchPart } = latest.current
    const known = (id: string): string => `${key}\n${id}`
    const errors = new Map<string, unknown>()
    const queue = wanted.filter((p) => !cache.current.has(known(p.id)))
    let finished = wanted.length - queue.length
    setDone(finished)
    const worker = async (): Promise<void> => {
      for (let p = queue.shift(); p !== undefined && !signal.aborted; p = queue.shift()) {
        try {
          const data = await fetchPart(p.id, signal)
          if (signal.aborted) return
          cache.current.set(known(p.id), data)
        } catch (e) {
          if (signal.aborted) return
          errors.set(p.id, e)
        }
        finished += 1
        setDone(finished)
      }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL_LOADS, queue.length) }, worker))
    if (signal.aborted) return
    if (wanted.length > 0 && errors.size === wanted.length) throw errors.values().next().value
    setLoaded({
      parts: wanted.flatMap((p) => { const data = cache.current.get(known(p.id)); return data === undefined ? [] : [{ id: p.id, name: propertyName(p), data }] }),
      failed: wanted.flatMap((p) => (errors.has(p.id) ? [{ id: p.id, name: propertyName(p), error: loadErrorText(errors.get(p.id)) }] : [])),
    })
  }, [ids, key])
  const { state, retry } = useLoad(load)
  const loading = state.phase === 'loading' || (state.phase === 'ready' && state.loading)
  return { ...loaded, state, retry, fresh: isFresh(state), progress: loading && properties.length > 1 ? `${done} von ${properties.length} Objekten geladen` : null }
}

// Was unter der Leiste steht, gehört immer zu einer fertig geladenen Auswahl: Bis die neue da ist, bleibt das vorige stehen (LoadGate
// macht es unbedienbar). Sonst stünde die Summe eines Objekts kurz als „Summe über alle“ da.
export function useWhenFresh<T>(value: T, fresh: boolean): T {
  const last = useRef(value)
  if (fresh) last.current = value
  return last.current
}
