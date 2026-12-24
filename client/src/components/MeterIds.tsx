// Die Kennungen der Zähler für Zugänge, die Ablesungen schreiben (#1247), in der Karte der Zugänge. Eigener Abruf: Scheitert
// er, bleiben die Zugänge und ihr „Widerrufen …“ bedienbar.
import { useCallback, useState } from 'react'
import type { Meter, Unit } from '../../../shared/types.ts'
import { METER_IDS_TEXT, METER_IDS_TITLE, meterIdGroups, NO_METERS_TEXT, type MeterProperty } from '../accessKeysView'
import { api } from '../api'
import { withProperty } from '../property'
import { TOOLS_FROM } from '../tableView'
import { useLoad } from '../useLoad'
import Field from './Field'
import LoadGate from './LoadGate'

export default function MeterIds({ properties, onCopy }: { properties: readonly MeterProperty[]; onCopy: (id: string) => void }) {
  const [stock, setStock] = useState<{ meters: Meter[]; units: Unit[] }>({ meters: [], units: [] })
  const [query, setQuery] = useState('')
  const ids = properties.map((p) => p.id).join(',')
  const loader = useCallback(async (signal: AbortSignal) => {
    const all = <T,>(path: string) => Promise.all(ids.split(',').map((id) => api<T[]>(withProperty(path, id), { signal }))).then((parts) => parts.flat())
    const [meters, units] = await Promise.all([all<Meter>('/api/meters'), all<Unit>('/api/units')])
    if (!signal.aborted) setStock({ meters, units })
  }, [ids])
  const { state, retry } = useLoad(loader)
  const groups = meterIdGroups(properties, stock.units, stock.meters, query)
  return (
    <details className="extra-details mt-4">
      <summary>{METER_IDS_TITLE}</summary>
      <LoadGate state={state} retry={retry} what="die Zähler">
        <p className="muted">{stock.meters.length > 0 ? METER_IDS_TEXT : NO_METERS_TEXT}</p>
        {stock.meters.length >= TOOLS_FROM && <Field label="Zähler suchen" width="m"><input type="search" value={query} placeholder="Name, Wohnung, Nummer" onChange={(e) => setQuery(e.target.value)} /></Field>}
        {stock.meters.length > 0 && groups.length === 0 && <p role="status">Kein Zähler passt zu „{query.trim()}“.</p>}
        {groups.map((p) => (
          <div key={p.id} className="mt-4">
            <h3>{p.name}</h3>
            <ul className="stack list-none m-0 p-0">
              {p.meters.map((m) => (
                <li key={m.id} className="row">
                  <span className="min-w-0 grow basis-60 break-words">{m.label}<br /><code className="break-all select-all">{m.id}</code></span>
                  <button type="button" className="btn small ghost ml-auto" onClick={() => onCopy(m.id)}>Kennung kopieren<span className="sr-only">{`: ${m.label}`}</span></button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </LoadGate>
    </details>
  )
}
