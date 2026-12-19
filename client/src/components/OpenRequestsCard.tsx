// Karte „Offene Meldungen“ im Reiter „Anstehend“ (#893, Entwurf 2026-12-19-meldungen-design.md, E7): Anliegen der Mieter,
// die noch nicht erledigt oder abgelehnt sind, die älteste zuerst. Ohne offene Meldung fehlt die Karte; wer keine
// Meldungen erfasst, sieht den Reiter wie bisher. Laden und Seitenfenster hält Wartung.tsx.
import { useEffect, useRef } from 'react'
import { fmtDate } from '../api'
import { damageMenu, openRequests, type DamageAction } from '../damageForm'
import { DAMAGE_STATUS_LABELS } from '../../../shared/damages.ts'
import type { Damage, Equipment, Tenancy, Unit } from '../../../shared/types.ts'
import { ActionMenu } from './ActionMenu'
import Card from './Card'
import Table from './Table'

export default function OpenRequestsCard({ damages, units, equipment, tenancies, onEdit, onAction, jump = false, onJumped }: {
  damages: readonly Damage[]
  units: readonly Pick<Unit, 'id' | 'name'>[]
  equipment: readonly Pick<Equipment, 'id' | 'label'>[]
  tenancies: readonly Pick<Tenancy, 'id' | 'tenantName'>[]
  onEdit: (damage: Damage) => void
  onAction: (damage: Damage, action: DamageAction) => void
  // Sprung aus dem Cockpit: zur Überschrift der Karte, sobald sie steht (wie der Sprung zu einer Gruppe der Prüfungen)
  jump?: boolean
  onJumped?: () => void
}) {
  const open = openRequests(damages)
  const ref = useRef<HTMLElement>(null)
  const shown = open.length > 0
  useEffect(() => {
    if (!jump || !shown) return
    const heading = ref.current?.querySelector<HTMLElement>('h2, h3')
    if (heading) {
      heading.setAttribute('tabindex', '-1')
      heading.scrollIntoView?.({ block: 'start' })
      heading.focus()
    }
    onJumped?.()
  }, [jump, shown, onJumped])
  if (open.length === 0) return null
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  const eqLabel = new Map(equipment.map((e) => [e.id, e.label]))
  const tenant = new Map(tenancies.map((t) => [t.id, t.tenantName]))
  const whereOf = (d: Damage) => {
    const unit = d.unitId ? `Wohnung ${unitName.get(d.unitId) ?? 'gelöscht'}` : 'Ganzes Haus'
    return d.equipmentId ? `${eqLabel.get(d.equipmentId) ?? 'Gerät'}${d.unitId ? `, ${unit}` : ''}` : unit
  }
  return (
    <Card ref={ref} title={`Offene Meldungen (${open.length})`}>
      <p className="muted m-0">Anliegen der Mieter, die noch nicht erledigt sind, die älteste zuerst.</p>
      <Table aria-label="Offene Meldungen" className="stacked">
        <thead>
          <tr><th>Gemeldet am</th><th>Was</th><th>Wo</th><th>Mieter</th><th>Stand</th><th><span className="sr-only">Aktionen</span></th></tr>
        </thead>
        <tbody>
          {open.map((d) => (
            <tr key={d.id} data-request={d.id}>
              <td data-label="Gemeldet am">{fmtDate(d.noticedOn)}</td>
              <td data-label="Was">{d.title}{d.description && <p className="muted m-0">{d.description}</p>}</td>
              <td data-label="Wo">{whereOf(d)}</td>
              <td data-label="Mieter">{d.tenancyId ? tenant.get(d.tenancyId) ?? '-' : '-'}</td>
              <td data-label="Stand">{DAMAGE_STATUS_LABELS[d.status]}</td>
              <td>
                <button type="button" className="btn small secondary" onClick={() => onEdit(d)}>
                  ✎ Bearbeiten<span className="sr-only">{`: ${d.title}`}</span>
                </button>
                {' '}
                <ActionMenu context={d.title} items={damageMenu(d)} onSelect={(id: DamageAction) => onAction(d, id)} />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  )
}
