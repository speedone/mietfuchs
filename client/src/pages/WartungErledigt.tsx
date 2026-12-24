// Reiter „Erledigt & Schäden“ der Seite „Ausstattung & Wartung“ (#801, Entwurf 2026-12-05 Abschnitt 9.5): erledigte
// Arbeiten (Prüfung, Wartung, Reparatur, Erneuerung) und Schäden in einer Liste nach Datum. Zeilen und Kosten wie vorher in den Reitern „Arbeiten“ und „Schäden“ (`workRows`,
// `damageRows`), die Reihenfolge aus `historyRows` (maintenanceView.ts). Laden und Seitenfenster hält Wartung.tsx.
// Suche, Filter (Art, Stand), Gruppen, Druck und CSV stehen in der Werkzeugzeile (#1139, maintenanceTable.ts).
import { useEffect, useMemo } from 'react'
import { fmtEuro } from '../api'
import { ActionMenu } from '../components/ActionMenu'
import Card from '../components/Card'
import EmptyState from '../components/EmptyState'
import Table from '../components/Table'
import TableTools, { groupedRows, SortHeader } from '../components/TableTools'
import { historyKey, historyTableSpec } from '../maintenanceTable'
import { usePinned, useTableView } from '../useTableView'
import type { CostItem, CustomReminder, Damage, Equipment, Tenancy, Unit, WorkEntry } from '../../../shared/types.ts'
import { damageMenu, damageRows, openReminderLines, type DamageAction } from '../damageForm'
import { historyRows, type HistoryRow } from '../maintenanceView'
import { isRequest } from '../../../shared/damages.ts'
import { PlaceName } from '../tenancyFileContext'
import { workRows } from '../workForm'

const NO_PINS: readonly string[] = []
const NO_REMINDERS: readonly CustomReminder[] = []
const NO_TENANCIES: readonly Pick<Tenancy, 'id' | 'tenantName'>[] = []

export default function WartungErledigt({ works, damages, units, equipment, costItems, tenancies = NO_TENANCIES, reminders = NO_REMINDERS, pins = NO_PINS, jump = null, onNewWork, onNewDamage, onEditWork, onWorkDocument, onEditDamage, onDamageWork, onDamageReminder, onDamageDone, onDamageDocument, onOpenReminder, onCosts }: {
  works: readonly WorkEntry[]
  damages: readonly Damage[]
  units: readonly Pick<Unit, 'id' | 'name'>[]
  equipment: readonly Pick<Equipment, 'id' | 'label'>[]
  costItems: readonly Pick<CostItem, 'id' | 'amountCents' | 'vendor'>[]
  // Mieter für Suche, Druck und Datei (#1125)
  tenancies?: readonly Pick<Tenancy, 'id' | 'tenantName'>[]
  // Eigene Termine (#1224): Die offenen stehen an ihrer Meldung oder ihrem Schaden
  reminders?: readonly CustomReminder[]
  onOpenReminder?: (reminderId: string) => void
  // Eben Gespeichertes und das Ziel eines Sprungs bleiben zu sehen
  pins?: readonly string[]
  jump?: { key: string } | null
  onNewWork: () => void
  onNewDamage: () => void
  onEditWork: (work: WorkEntry) => void
  // „Dokument anlegen“ mit der Arbeit als Bezug (Prüfprotokoll, Rechnung, Foto)
  onWorkDocument: (work: WorkEntry) => void
  onEditDamage: (damage: Damage) => void
  onDamageWork: (damage: Damage) => void
  onDamageReminder: (damage: Damage) => void
  onDamageDone: (damage: Damage) => void
  onDamageDocument: (damage: Damage) => void
  // „Kosten je Wohnung“ ist seit #1128 ein Bericht der Seite „Berichte“; ohne Navigation (Seitentests) fehlt der Knopf.
  onCosts?: () => void
}) {
  const rows = useMemo(() => historyRows(workRows(works, units, equipment, costItems), damageRows(damages, units, equipment, works, costItems)), [works, damages, units, equipment, costItems])
  const spec = useMemo(() => historyTableSpec({ works, costs: costItems, tenancies, reminders }), [works, costItems, tenancies, reminders])
  const view = useTableView({ id: 'erledigt', rows, spec })
  usePinned(view, pins)
  const { show } = view
  useEffect(() => { if (jump) show(jump.key) }, [jump, show])
  if (works.length === 0 && damages.length === 0) {
    return (
      <EmptyState>
        Noch keine erledigten Arbeiten, keine Schäden und keine Meldungen. Tragen Sie Prüfungen, Wartungen und Reparaturen oben
        rechts mit „+ Arbeit anlegen“ ein, Schäden mit „+ Schaden anlegen“ und Anliegen der Mieter mit „+ Meldung anlegen“; mit der
        Rechnung als Kostenposition verknüpft, erscheinen sie im Bericht „Kosten je Wohnung“ der Seite „Berichte“.
      </EmptyState>
    )
  }
  // Vor jedem Fenster festgehalten: Danach passt die Zeile vielleicht nicht mehr zum Filter, und der Fokus kommt hierher zurück.
  const renderRow = (h: HistoryRow) => {
    const key = historyKey(h)
    const held = (open: () => void) => () => { view.pin(key); open() }
    if (h.kind === 'work') {
      const r = h.row
      return (
        <tr key={key} data-work={r.work.id} {...view.rowProps(key)}>
          <td data-label="Am">{r.date}</td>
          <td data-label="Art">{r.kind}</td>
          <td data-label="Was">{r.what || '-'}{r.work.note && <p className="muted m-0">{r.work.note}</p>}</td>
          <td data-label="Wo"><PlaceName unitId={r.work.unitId} propertyId={r.work.propertyId} text={r.where} /></td>
          <td data-label="Stand">erledigt</td>
          <td data-label="Kosten" className="num">{r.costCount === 0 ? '-' : fmtEuro(r.costCents)}</td>
          <td>
            <button type="button" className="btn small secondary" onClick={held(() => onEditWork(r.work))}>
              ✎ Bearbeiten<span className="sr-only">{`: ${r.kind} am ${r.date}`}</span>
            </button>
            {' '}
            <ActionMenu context={`${r.kind} am ${r.date}`} items={[{ id: 'document', label: 'Dokument anlegen', reason: null }]}
              onSelect={() => onWorkDocument(r.work)} />
          </td>
        </tr>
      )
    }
    const r = h.row
    return (
      <tr key={key} data-damage={r.damage.id} {...view.rowProps(key)}>
        <td data-label="Am">{r.date}</td>
        <td data-label="Art">{r.kindLabel}</td>
        <td data-label="Was">
          {r.damage.title}
          {r.damage.reportedBy && <p className="muted m-0">{`gemeldet von ${r.damage.reportedBy}`}</p>}
          {r.damage.contractor && <p className="muted m-0">{`beauftragt: ${r.damage.contractor}`}</p>}
          {!isRequest(r.damage) && <p className="muted m-0">{`Ursache: ${r.cause}`}</p>}
          {openReminderLines(r.damage.id, reminders).map((t) => (onOpenReminder
            ? <p key={t.id} className="mt-2 mb-0"><button type="button" className="btn small ghost" onClick={held(() => onOpenReminder(t.id))}>{`Termin: ${t.text}`}</button></p>
            : <p key={t.id} className="muted m-0">{`Termin: ${t.text}`}</p>))}
        </td>
        <td data-label="Wo"><PlaceName unitId={r.damage.unitId} propertyId={r.damage.propertyId} text={r.where} /></td>
        <td data-label="Stand">{r.status}</td>
        <td data-label="Kosten" className="num">{r.costCount === 0 ? '-' : fmtEuro(r.costCents)}</td>
        <td>
          <button type="button" className="btn small secondary" onClick={held(() => onEditDamage(r.damage))}>
            ✎ Bearbeiten<span className="sr-only">{`: ${r.damage.title}`}</span>
          </button>
          {' '}
          <ActionMenu context={r.damage.title} items={damageMenu(r.damage)}
            onSelect={(id: DamageAction) => held(() => (id === 'work' ? onDamageWork(r.damage) : id === 'reminder' ? onDamageReminder(r.damage) : id === 'done' ? onDamageDone(r.damage) : onDamageDocument(r.damage)))()} />
        </td>
      </tr>
    )
  }
  return (
    <Card title="Erledigt & Schäden" aside={onCosts && <button type="button" className="btn small secondary" onClick={onCosts}>Kosten je Wohnung</button>}>
      <TableTools view={view} noun={{ one: 'Eintrag', many: 'Einträge', of: 'Einträgen', none: 'Kein Eintrag' }} searchIn="Arbeit, Schaden, Mieter, Betrag"
        list={{ title: 'Erledigt & Schäden' }} />
      <div hidden={view.noMatch}>
        <Table aria-label="Erledigt & Schäden" className="stacked">
          <thead>
            <tr>
              <SortHeader view={view} column="on">Am</SortHeader>
              <SortHeader view={view} column="kind">Art</SortHeader>
              <SortHeader view={view} column="what">Was</SortHeader>
              <SortHeader view={view} column="where">Wo</SortHeader>
              <SortHeader view={view} column="status">Stand</SortHeader>
              <SortHeader view={view} column="cost" className="num">Kosten</SortHeader>
              <th><span className="sr-only">Aktionen</span></th>
            </tr>
          </thead>
          <tbody>{groupedRows(view, 7, renderRow)}</tbody>
        </Table>
      </div>
    </Card>
  )
}
