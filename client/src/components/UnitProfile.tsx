// Steckbrief einer Wohnung im Reiter „Geräte“ (#801, Entwurf 2026-12-05 9.4, Logik in unitProfile.ts): Ausstattung, als
// Nächstes, zuletzt (Arbeiten, Schäden, Kosten) und der Sprung in den Ordner der Wohnung in den Unterlagen. Die Pflichten
// lädt er selbst (`GET /api/duties`, neu nach einer Änderung der Ausstattung über `stamp` wie der Reiter „Anstehend“),
// alles Übrige reicht die Seite herein. `UnitProfileView` zeichnet nur, auch auf der
// Musterseite.
import { useCallback, useState } from 'react'
import { api, fmtDate, fmtEuro } from '../api'
import { withProperty } from '../property'
import { useLoad } from '../useLoad'
import { unitProfile, type UnitProfile as Profile, type UnitProfileInput } from '../unitProfile'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import LoadGate from './LoadGate'

export function UnitProfileView({ unitName, profile, onDocuments }: {
  unitName: string
  profile: Profile
  // Ohne Navigation (Musterseite, Seitentests ohne App) fehlt der Knopf.
  onDocuments?: (nodeId: string, path: readonly string[]) => void
}) {
  return (
    <div data-unit-profile="" className="field-grid">
      <div>
        <h3 className="m-0">Ausstattung</h3>
        {profile.equipment.length === 0
          ? <p className="muted m-0">Noch nichts eingetragen.</p>
          : <ul className="m-0">{profile.equipment.map((e) => <li key={e}>{e}</li>)}</ul>}
      </div>
      <div>
        <h3 className="m-0">Als Nächstes</h3>
        {profile.next.length === 0
          ? <p className="muted m-0">Kein Termin.</p>
          : (
            <ul className="m-0">
              {profile.next.map((n) => (
                <li key={`${n.label}|${n.due ?? ''}`}>{[n.due === null ? null : fmtDate(n.due), n.label].filter((x) => x !== null).join(' ') + (n.note ? ` (${n.note})` : '')}</li>
              ))}
            </ul>
          )}
      </div>
      <div>
        <h3 className="m-0">Zuletzt</h3>
        {profile.recent.length === 0
          ? <p className="muted m-0">Noch keine Arbeiten und keine Schäden.</p>
          : (
            <ul className="m-0">
              {profile.recent.map((r) => <li key={`${r.label}|${r.date}`}>{`${fmtDate(r.date)} ${r.label}${r.cents === null ? '' : `, ${fmtEuro(r.cents)}`}`}</li>)}
            </ul>
          )}
      </div>
      <div>
        <h3 className="m-0">Unterlagen</h3>
        {onDocuments
          ? (
            <button type="button" className="btn small secondary" onClick={() => onDocuments(profile.documentsNodeId, profile.documentsPath)}>
              Zum Ordner der Wohnung<span className="sr-only">{`: ${unitName}`}</span>
            </button>
          )
          : <p className="muted m-0">Im Ordner der Wohnung auf der Seite Unterlagen.</p>}
      </div>
    </div>
  )
}

export default function UnitProfile({ unitId, unitName, input, stamp = 0, onDocuments }: {
  unitId: string
  unitName: string
  input: Omit<UnitProfileInput, 'duties'>
  // ändert sich, wenn sich die Ausstattung geändert hat; dann rechnet der Server die Pflichten neu
  stamp?: number
  onDocuments?: (nodeId: string, path: readonly string[]) => void
}) {
  const [duties, setDuties] = useState<DutyListItem[]>([])
  const propertyId = input.property.id
  const load = useCallback(async (signal: AbortSignal) => {
    // `stamp` steht nur in den Abhängigkeiten: nach einer Änderung der Ausstattung neu laden
    const d = await api<{ today: string; items: DutyListItem[] }>(withProperty('/api/duties', propertyId), { signal })
    if (signal.aborted) return
    setDuties(d.items)
  }, [propertyId, stamp])
  const { state, retry } = useLoad(load)
  return (
    <LoadGate state={state} retry={retry} what="den Steckbrief">
      <UnitProfileView unitName={unitName} profile={unitProfile(unitId, { ...input, duties })} onDocuments={onDocuments} />
    </LoadGate>
  )
}
