import { useEffect, useState } from 'react'
import { api } from './api'
import { useProperty, withProperty } from './property'
import { canChooseProperties } from './reportFilter'
import type { ReportStock } from './reports'
import type { Meter, Tenancy, Unit } from './types'

type Stock = Omit<ReportStock, 'properties' | 'meters'>

// Der Bestand für die Kacheln. Ist das gewählte Objekt leer, zählen auch die übrigen: Jeder Bericht mit Voraussetzung hat die Wahl
// „Objekte“ (Durchsicht #1145, S4). Gefragt wird nur dann, der Reihe nach bis zum ersten Treffer; bis zur Antwort gilt er als vorhanden.
export function useReportStock(units: number, tenancies: number): Stock {
  const { properties, property } = useProperty()
  const others = canChooseProperties(properties) && (units === 0 || tenancies === 0) ? properties.filter((p) => p.id !== property?.id).map((p) => p.id).join(' ') : ''
  const [found, setFound] = useState<{ key: string; stock: Stock } | null>(null)
  useEffect(() => {
    if (others === '') return
    const ctl = new AbortController()
    void (async () => {
      const sum = { units: 0, tenancies: 0 }
      for (const id of others.split(' ')) {
        try {
          const [u, t] = await Promise.all([api<Unit[]>(withProperty('/api/units', id), { signal: ctl.signal }), api<Tenancy[]>(withProperty('/api/tenancies', id), { signal: ctl.signal })])
          sum.units += u.length
          sum.tenancies += t.length
        } catch {
          // Nicht zu laden heißt nicht leer; der Bericht nennt den Fehler
          if (ctl.signal.aborted) return
          sum.units++
          sum.tenancies++
        }
        if (sum.units > 0 && sum.tenancies > 0) break
      }
      if (!ctl.signal.aborted) setFound({ key: others, stock: sum })
    })()
    return () => ctl.abort()
  }, [others])
  if (others === '') return { units, tenancies }
  const rest = found?.key === others ? found.stock : { units: 1, tenancies: 1 }
  return { units: units + rest.units, tenancies: tenancies + rest.tenancies }
}

// Zähler für „Verbrauch je Wohnung“ (#1147): Anders als Wohnungen und Mietverhältnisse hat die Seite sie nicht. Der Reihe nach bis zum
// ersten Objekt mit einem; bis zur Antwort und nach einem Fehler gilt einer als vorhanden.
export function useMeterStock(): number {
  const { properties, property } = useProperty()
  const ids = [...(property ? [property.id] : []), ...(canChooseProperties(properties) ? properties.filter((p) => p.id !== property?.id).map((p) => p.id) : [])].join(' ')
  const [found, setFound] = useState<{ ids: string; meters: number } | null>(null)
  useEffect(() => {
    if (ids === '') return
    const ctl = new AbortController()
    void (async () => {
      let meters = 0
      for (const id of ids.split(' ')) {
        try {
          meters = (await api<Meter[]>(withProperty('/api/meters', id), { signal: ctl.signal })).length
        } catch {
          meters = 1
        }
        if (ctl.signal.aborted) return
        if (meters > 0) break
      }
      setFound({ ids, meters })
    })()
    return () => ctl.abort()
  }, [ids])
  return ids === '' ? 0 : found?.ids === ids ? found.meters : 1
}
