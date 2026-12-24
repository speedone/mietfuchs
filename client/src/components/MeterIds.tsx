// Die Kennungen der Zähler für Zugänge, die Ablesungen schreiben (#1247), in der Karte der Zugänge. Eigener Abruf: Scheitert
// er, bleiben die Zugänge und ihr „Widerrufen …“ bedienbar.
import { useCallback, useState } from 'react'
import type { Meter } from '../../../shared/types.ts'
import { METER_IDS_TEXT, METER_IDS_TITLE, meterIdGroups, NO_METERS_TEXT, type MeterProperty } from '../accessKeysView'
import { api } from '../api'
import { withProperty } from '../property'
import { useLoad } from '../useLoad'
import LoadGate from './LoadGate'

export default function MeterIds({ properties, onCopy }: { properties: readonly MeterProperty[]; onCopy: (id: string) => void }) {
  const [meters, setMeters] = useState<Meter[]>([])
  const ids = properties.map((p) => p.id).join(',')
  const loader = useCallback(async (signal: AbortSignal) => {
    const all = await Promise.all(ids.split(',').map((id) => api<Meter[]>(withProperty('/api/meters', id), { signal })))
    if (!signal.aborted) setMeters(all.flat())
  }, [ids])
  const { state, retry } = useLoad(loader)
  const groups = meterIdGroups(properties, meters)
  return (
    <details className="extra-details mt-4">
      <summary>{METER_IDS_TITLE}</summary>
      <LoadGate state={state} retry={retry} what="die Zähler">
        <p className="muted">{groups.length > 0 ? METER_IDS_TEXT : NO_METERS_TEXT}</p>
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
