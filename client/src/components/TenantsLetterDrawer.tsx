// „Brief an mehrere Mieter“ (#1227): Empfänger ankreuzen, „Ganzes Objekt“ wählt die laufenden Mietverhältnisse. Jeder Brief
// entsteht für sich aus den Angaben seines Mietverhältnisses (freeLetter.ts); Druck, Vorlagen und Ablage wie beim einzelnen
// Brief (FreeLetterDrawer.tsx). Mit mehreren Objekten stehen alle zur Wahl, vorgewählt ist das gewählte.
import { useCallback, useId, useState } from 'react'
import { isArchived } from '../../../shared/archive.ts'
import { api } from '../api'
import { localToday } from '../periodForm'
import { useProperty, withProperty } from '../property'
import { groupState, letterGroup, pickedRecipients, rowNote, toggleGroup, wholeKeys, type LetterGroup } from '../tenantLetters'
import type { Settings, Tenancy, Unit } from '../types'
import { useLoad } from '../useLoad'
import FreeLetterDrawer from './FreeLetterDrawer'
import LoadGate from './LoadGate'

function GroupHead({ group, picked, onToggle, id }: { group: LetterGroup; picked: ReadonlySet<string>; onToggle: () => void; id: string }) {
  const state = groupState(group, picked)
  const n = wholeKeys(group).length
  return (
    <label className="checkline">
      <input id={id} type="checkbox" checked={state === 'all'} disabled={n === 0} ref={(el) => { if (el) el.indeterminate = state === 'some' }} onChange={onToggle} />
      <span><strong>Ganzes Objekt: {group.name}</strong> <span className="muted">{n === 0 ? 'kein laufendes Mietverhältnis' : n === 1 ? '1 Mieter' : `${n} Mieter`}</span></span>
    </label>
  )
}

export default function TenantsLetterDrawer({ settings, onManageTemplates, onClose }: { settings: Settings; onManageTemplates?: (() => void) | undefined; onClose: () => void }) {
  const { properties, property } = useProperty()
  const today = localToday()
  const headId = useId()
  const [groups, setGroups] = useState<LetterGroup[] | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [start, setStart] = useState<string>('')
  const currentId = property?.id
  const loader = useCallback(async (signal: AbortSignal) => {
    const list = properties.filter((p) => !isArchived(p) || p.id === currentId).sort((a, b) => Number(b.id === currentId) - Number(a.id === currentId))
    const next = await Promise.all(list.map(async (p) => {
      const [tenancies, units] = await Promise.all([api<Tenancy[]>(withProperty('/api/tenancies', p.id), { signal }), api<Unit[]>(withProperty('/api/units', p.id), { signal })])
      return letterGroup({ property: p, units, tenancies, settings, today })
    }))
    if (signal.aborted) return
    const first = new Set(next[0] ? wholeKeys(next[0]) : [])
    setGroups(next.filter((g) => g.rows.length > 0))
    setPicked(first)
    setStart([...first].sort().join('|'))
  }, [properties, currentId, settings, today])
  const { state, retry } = useLoad(loader)
  const selection = [...picked].sort().join('|')
  const toggle = (key: string) => setPicked((old) => { const next = new Set(old); if (!next.delete(key)) next.add(key); return next })
  const recipients = pickedRecipients(groups ?? [], picked)

  const picker = (
    <LoadGate state={state} retry={retry} what="die Mietverhältnisse">
      {groups && (
        <fieldset className="field-group">
          <legend className="field-legend">An wen?</legend>
          {groups.length === 0 && <p className="muted">Kein laufendes Mietverhältnis.</p>}
          {groups.map((g, i) => (
            <details key={g.propertyId} className="extra-details" open={i === 0}>
              <summary>{g.name}<span className="muted">{` (${g.rows.filter((r) => picked.has(r.recipient.key)).length} von ${g.rows.length} gewählt)`}</span></summary>
              <div role="group" aria-label={`Empfänger in ${g.name}`}>
                <GroupHead group={g} picked={picked} id={`${headId}-${i}`} onToggle={() => setPicked((old) => toggleGroup(g, old))} />
                {g.rows.map((row) => ({ r: row.recipient, note: rowNote(row, picked) })).map(({ r, note }) => (
                  <label key={r.key} className="checkline ml-6">
                    <input type="checkbox" checked={picked.has(r.key)} onChange={() => toggle(r.key)} />
                    <span>{r.name}{r.unitName && `, ${r.unitName}`}{note && <span className="muted">{` · ${note}`}</span>}</span>
                  </label>
                ))}
              </div>
            </details>
          ))}
          <p className="muted mt-3 mb-0">Jedes gewählte Mietverhältnis bekommt einen eigenen Brief mit seiner Anschrift und Anrede, ab einer neuen Seite. Ausgezogenen Mietern schreiben Sie einzeln über „Mehr“ am Mietverhältnis.</p>
        </fieldset>
      )}
    </LoadGate>
  )
  return (
    <FreeLetterDrawer title="Brief an mehrere Mieter" recipients={recipients} propertyName={(id) => properties.find((p) => p.id === id)?.name ?? ''}
      fileLabel="Je Mieter in seinen Unterlagen ablegen." picker={picker} pickerValue={selection === start ? null : selection} onManageTemplates={onManageTemplates} onClose={onClose} />
  )
}
