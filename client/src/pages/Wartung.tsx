// Seite „Ausstattung & Wartung“ (#801, Entwurf 10.2): was in Haus und Wohnungen eingebaut ist, je Bereich eine Karte
// („Ganzes Haus“, dann jede Wohnung), mit „Seit“, Eigentum, Zustand und dem Verlauf erneuerter Geräte. Ausgebaute stehen
// erst auf Wunsch da. Unter jeder Wohnung die Zähler zur Ansicht (sie werden auf der Seite Zähler gepflegt). Prüfungen und
// Termine kommen mit PR 4. Logik in equipmentForm.ts.
import { useCallback, useState } from 'react'
import { api, errorText } from '../api'
import { ActionMenu } from '../components/ActionMenu'
import Card from '../components/Card'
import EmptyState from '../components/EmptyState'
import EquipmentDrawer from '../components/EquipmentDrawer'
import { useConfirm, useToast } from '../components/feedback'
import LoadGate from '../components/LoadGate'
import PageHeader from '../components/PageHeader'
import RenewEquipmentDrawer from '../components/RenewEquipmentDrawer'
import SmokeAlarmsDrawer from '../components/SmokeAlarmsDrawer'
import Table from '../components/Table'
import {
  conditionLabel, equipmentAreas, equipmentDeleteQuestion, ownershipLabel, partialDateLabel, removedCount, smokeAlarmUnits,
} from '../equipmentForm'
import { localToday } from '../periodForm'
import { useOptionalProperty, withProperty } from '../property'
import { isRemoved } from '../../../shared/equipment.ts'
import { kindSpec } from '../../../shared/maintenance/catalog.ts'
import type { Equipment, HeatingPlant, Meter } from '../../../shared/types.ts'
import { METER_TYPE_LABELS, type Tenancy, type Unit } from '../types'
import { useLoad } from '../useLoad'
import { useSaving } from '../useSaving'

type Editing =
  | { kind: 'new'; unitId: string | null }
  | { kind: 'edit'; eq: Equipment; removeOn?: string }
  | { kind: 'renew'; eq: Equipment }
  | { kind: 'smoke' }

type RowAction = 'renew' | 'remove' | 'delete'

export default function Wartung({ units, tenancies, plants }: {
  units: Unit[] | null
  tenancies: Tenancy[] | null
  plants?: readonly HeatingPlant[]
}) {
  const property = useOptionalProperty()?.property ?? null
  const propertyId = property?.id ?? null
  const [all, setAll] = useState<Equipment[]>([])
  const [meters, setMeters] = useState<Meter[]>([])
  const [editing, setEditing] = useState<Editing | null>(null)
  const [withRemoved, setWithRemoved] = useState(false)
  const confirm = useConfirm()
  const toast = useToast()
  const saving = useSaving()
  const today = localToday()

  const fetchAll = useCallback(async (signal: AbortSignal) => {
    const [eqs, ms] = await Promise.all([
      api<Equipment[]>(withProperty('/api/equipment', propertyId), { signal }),
      api<Meter[]>(withProperty('/api/meters', propertyId), { signal }),
    ])
    if (signal.aborted) return
    setAll(eqs)
    setMeters(ms)
  }, [propertyId])
  const { state, retry, reload } = useLoad(fetchAll)

  // Ohne gewähltes Objekt (Seitentests) alle Wohnungen, wie die Route mit genau einem Objekt.
  const ownUnits = (units ?? []).filter((u) => propertyId === null || u.propertyId === propertyId)
  // Nur Wohnungen bekommen Rauchwarnmelder in einem Schritt, keine Zimmer und Stellplätze (Durchsicht K5).
  const dwellings = smokeAlarmUnits(ownUnits, tenancies ?? [])
  const unitIds = new Set(ownUnits.map((u) => u.id))
  const ownTenancies = (tenancies ?? []).filter((t) => unitIds.has(t.unitId))
  const areas = equipmentAreas(all, ownUnits, today, withRemoved)
  const hidden = removedCount(all, today)
  const done = () => { setEditing(null); void reload() }

  async function remove(eq: Equipment) {
    const ok = await confirm({ title: `„${eq.label}“ löschen?`, message: equipmentDeleteQuestion(eq), confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      await api(withProperty(`/api/equipment/${encodeURIComponent(eq.id)}`, propertyId), { method: 'DELETE' })
      toast(`„${eq.label}“ gelöscht.`)
      void reload()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const choose = (eq: Equipment, action: RowAction) => {
    if (action === 'renew') setEditing({ kind: 'renew', eq })
    else if (action === 'remove') setEditing({ kind: 'edit', eq, removeOn: today.split('-').reverse().join('.') })
    else void saving.run(() => remove(eq))
  }

  const menuOf = (eq: Equipment) => {
    const gone = isRemoved(eq, today) || eq.removedOn
    const replaced = all.some((e) => e.replacesId === eq.id)
    const reason = replaced ? 'Schon erneuert; das neue Gerät steht in der Liste.' : gone ? 'Schon ausgebaut.' : null
    return [
      { id: 'renew' as const, label: 'Erneuern', reason },
      { id: 'remove' as const, label: 'Ausbauen', reason },
      { id: 'delete' as const, label: 'Löschen …', reason: null, danger: true },
    ]
  }

  const add = (unitId: string | null) => setEditing({ kind: 'new', unitId })

  return (
    <>
      <PageHeader title="Ausstattung & Wartung" context="property"
        subtitle="Was in Haus und Wohnungen eingebaut ist, seit wann, wem es gehört und wer es erneuert hat."
        actions={(
          <>
            <button className="btn" onClick={() => add(null)}>+ Gerät anlegen</button>
            {dwellings.length > 0 && <button className="btn secondary" onClick={() => setEditing({ kind: 'smoke' })}>+ Rauchwarnmelder für alle Wohnungen anlegen</button>}
          </>
        )} />
      <LoadGate state={state} retry={retry} what="die Ausstattung">
        {all.length === 0 && meters.length === 0
          ? (
            <EmptyState action={{ label: '+ Gerät anlegen', onClick: () => add(null) }}
              secondary={dwellings.length > 0 ? { label: '+ Rauchwarnmelder für alle Wohnungen anlegen', onClick: () => setEditing({ kind: 'smoke' }) } : null}>
              Noch keine Ausstattung in diesem Objekt. Ein Jahr genügt als Angabe, wann etwas eingebaut wurde.
            </EmptyState>
          )
          : (
            <>
              {hidden > 0 && (
                <label className="checkline">
                  <input type="checkbox" checked={withRemoved} onChange={(e) => setWithRemoved(e.target.checked)} />
                  {' '}Ausgebaute zeigen ({hidden})
                </label>
              )}
              {areas.map((area) => {
                const areaMeters = area.unitId === null ? [] : meters.filter((m) => m.unitId === area.unitId)
                return (
                  <Card key={area.key} title={area.title}
                    aside={<button className="btn small secondary" onClick={() => add(area.unitId)}>+ Gerät anlegen<span className="sr-only">{`: ${area.title}`}</span></button>}>
                    {area.rows.length === 0
                      ? <p className="muted m-0">Noch nichts eingetragen.</p>
                      : (
                        <Table aria-label={`Ausstattung: ${area.title}`} className="stacked">
                          <thead>
                            <tr><th>Art</th><th>Bezeichnung</th><th className="num">Anzahl</th><th>Seit</th><th>Eigentum</th><th>Zustand</th><th><span className="sr-only">Aktionen</span></th></tr>
                          </thead>
                          <tbody>
                            {area.rows.map(({ eq, history }) => (
                              <tr key={eq.id}>
                                <td data-label="Art">{kindSpec(eq.kind).label}</td>
                                <td data-label="Bezeichnung">
                                  {eq.label}
                                  {(eq.manufacturer || eq.model) && <span className="muted">{` · ${[eq.manufacturer, eq.model].filter(Boolean).join(' ')}`}</span>}
                                  {history && <p className="muted m-0">{history}</p>}
                                  {eq.removedOn && <p className="muted m-0">{`ausgebaut ${partialDateLabel(eq.removedOn)}`}</p>}
                                </td>
                                <td data-label="Anzahl" className="num">{eq.quantity}</td>
                                <td data-label="Seit">{partialDateLabel(eq.installedOn) || 'unbekannt'}</td>
                                <td data-label="Eigentum">{ownershipLabel(eq.ownership)}</td>
                                <td data-label="Zustand">{conditionLabel(eq.condition)}</td>
                                <td>
                                  <button className="btn small secondary" onClick={() => setEditing({ kind: 'edit', eq })}>✎ Bearbeiten<span className="sr-only">{`: ${eq.label}`}</span></button>{' '}
                                  <ActionMenu context={eq.label} items={menuOf(eq)} onSelect={(id) => choose(eq, id)} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </Table>
                      )}
                    {areaMeters.length > 0 && (
                      <p className="muted m-0">
                        {'Zähler (auf der Seite Zähler gepflegt): '}
                        {areaMeters.map((m) => `${m.name} (${METER_TYPE_LABELS[m.type]}${m.meterNumber ? `, Nr. ${m.meterNumber}` : ''})`).join(' · ')}
                      </p>
                    )}
                  </Card>
                )
              })}
            </>
          )}
      </LoadGate>
      {editing?.kind === 'new' && (
        <EquipmentDrawer propertyId={propertyId} propertyKind={property?.kind ?? null} units={ownUnits} tenancies={ownTenancies} plants={plants ?? []}
          unitId={editing.unitId} onClose={() => setEditing(null)} onSaved={done} />
      )}
      {editing?.kind === 'edit' && (
        <EquipmentDrawer key={editing.eq.id} propertyId={propertyId} propertyKind={property?.kind ?? null} units={ownUnits} tenancies={ownTenancies} plants={plants ?? []}
          eq={editing.eq} removeOn={editing.removeOn} onClose={() => setEditing(null)} onSaved={done} onStale={() => void reload()} />
      )}
      {editing?.kind === 'renew' && (
        <RenewEquipmentDrawer key={editing.eq.id} propertyId={propertyId} eq={editing.eq} today={today} onClose={() => setEditing(null)} onSaved={done} onStale={() => void reload()} />
      )}
      {editing?.kind === 'smoke' && (
        <SmokeAlarmsDrawer propertyId={propertyId} state={property?.state} units={dwellings} today={today} onClose={() => setEditing(null)} onSaved={done} />
      )}
    </>
  )
}
