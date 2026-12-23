// Karte „Offene Meldungen“ im Reiter „Anstehend“ (#893, Entwurf 2026-12-19-meldungen-design.md, E7): Anliegen der Mieter,
// die noch nicht erledigt oder abgelehnt sind, die älteste zuerst. Ohne offene Meldung fehlt die Karte; wer keine
// Meldungen erfasst, sieht den Reiter wie bisher. Laden und Seitenfenster hält Wartung.tsx.
import { useEffect, useMemo, useRef } from 'react'
import { fmtDate } from '../api'
import { damageMenu, type DamageAction } from '../damageForm'
import { DAMAGE_STATUS_LABELS } from '../../../shared/damages.ts'
import type { Damage, Equipment, Tenancy, Unit } from '../../../shared/types.ts'
import { ActionMenu } from './ActionMenu'
import { PlaceName, TenantName } from '../tenancyFileContext'
import { requestTableRows, requestTableSpec, type RequestTableRow } from '../maintenanceTable'
import { usePinned, useTableView } from '../useTableView'
import Card from './Card'
import Table from './Table'
import TableTools, { groupedRows, SortHeader } from './TableTools'

const NO_PINS: readonly string[] = []

export default function OpenRequestsCard({ damages, units, equipment, tenancies, onEdit, onAction, pins = NO_PINS, jump = false, onJumped }: {
  damages: readonly Damage[]
  units: readonly Pick<Unit, 'id' | 'name'>[]
  equipment: readonly Pick<Equipment, 'id' | 'label'>[]
  tenancies: readonly Pick<Tenancy, 'id' | 'tenantName'>[]
  onEdit: (damage: Damage) => void
  onAction: (damage: Damage, action: DamageAction) => void
  // Eben Gespeichertes bleibt zu sehen
  pins?: readonly string[]
  // Sprung aus dem Cockpit: zur Überschrift der Karte, sobald sie steht (wie der Sprung zu einer Gruppe der Prüfungen)
  jump?: boolean
  onJumped?: () => void
}) {
  const open = useMemo(() => requestTableRows(damages, units, equipment, tenancies), [damages, units, equipment, tenancies])
  const view = useTableView({ id: 'meldungen', rows: open, spec: requestTableSpec })
  usePinned(view, pins)
  const { reveal } = view
  const ref = useRef<HTMLElement>(null)
  const shown = open.length > 0
  useEffect(() => {
    if (!jump || !shown) return
    reveal()
    const heading = ref.current?.querySelector<HTMLElement>('h2, h3')
    if (heading) {
      heading.setAttribute('tabindex', '-1')
      heading.scrollIntoView?.({ block: 'start' })
      heading.focus()
    }
    onJumped?.()
  }, [jump, shown, onJumped, reveal])
  if (open.length === 0) return null
  // Vor jedem Fenster festgehalten (`pin`): Danach passt die Zeile vielleicht nicht mehr zum Filter, und der Fokus kommt hierher zurück.
  const renderRow = ({ damage: d, where, tenant }: RequestTableRow) => (
    <tr key={d.id} data-request={d.id} {...view.rowProps(d.id)}>
      <td data-label="Gemeldet am">{fmtDate(d.noticedOn)}</td>
      <td data-label="Was">{d.title}{d.description && <p className="muted m-0">{d.description}</p>}</td>
      <td data-label="Wo"><PlaceName unitId={d.unitId} propertyId={d.propertyId} text={where} /></td>
      <td data-label="Mieter">{tenant !== null && d.tenancyId !== null ? <TenantName tenancyId={d.tenancyId} name={tenant} propertyId={d.propertyId} /> : '-'}</td>
      <td data-label="Stand">{DAMAGE_STATUS_LABELS[d.status]}</td>
      <td>
        <button type="button" className="btn small secondary" onClick={() => { view.pin(d.id); onEdit(d) }}>
          ✎ Bearbeiten<span className="sr-only">{`: ${d.title}`}</span>
        </button>
        {' '}
        <ActionMenu context={d.title} items={damageMenu(d)} onSelect={(id: DamageAction) => { view.pin(d.id); onAction(d, id) }} />
      </td>
    </tr>
  )
  return (
    <Card ref={ref} title={`Offene Meldungen (${open.length})`}>
      <p className="muted m-0">Anliegen der Mieter, die noch nicht erledigt sind, die älteste zuerst.</p>
      <TableTools view={view} noun={{ one: 'Meldung', many: 'Meldungen', none: 'Keine Meldung' }} searchIn="Meldung, Mieter, Wohnung" list={{ title: 'Offene Meldungen' }} />
      <div hidden={view.noMatch}>
        <Table aria-label="Offene Meldungen" className="stacked">
          <thead>
            <tr>
              <SortHeader view={view} column="on">Gemeldet am</SortHeader>
              <SortHeader view={view} column="what">Was</SortHeader>
              <SortHeader view={view} column="where">Wo</SortHeader>
              <SortHeader view={view} column="tenant">Mieter</SortHeader>
              <SortHeader view={view} column="status">Stand</SortHeader>
              <th><span className="sr-only">Aktionen</span></th>
            </tr>
          </thead>
          <tbody>{groupedRows(view, 6, renderRow)}</tbody>
        </Table>
      </div>
    </Card>
  )
}
