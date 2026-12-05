// Reiter „Schäden“ der Seite „Ausstattung & Wartung“ (#801, PR 7, Entwurf 8 und 10.4): offene Schäden zuerst, mit Ort,
// Ursache, Stand und der Summe der Kostenpositionen seiner Arbeiten. Laden und Seitenfenster hält Wartung.tsx; hier steht
// nur die Liste. Je Zeile „Arbeit eintragen“ (Schaden und Ort vorbelegt) und „Dokument ablegen“ (Foto, Meldung).
import { fmtEuro } from '../api'
import { ActionMenu } from '../components/ActionMenu'
import Card from '../components/Card'
import EmptyState from '../components/EmptyState'
import Table from '../components/Table'
import type { CostItem, Damage, Equipment, Unit, WorkEntry } from '../../../shared/types.ts'
import { damageRows } from '../damageForm'

type RowAction = 'work' | 'document'

export default function WartungSchaeden({ damages, units, equipment, works, costItems, onNew, onEdit, onWork, onDocument }: {
  damages: readonly Damage[]
  units: readonly Pick<Unit, 'id' | 'name'>[]
  equipment: readonly Pick<Equipment, 'id' | 'label'>[]
  works: readonly Pick<WorkEntry, 'damageId' | 'costItemIds'>[]
  costItems: readonly Pick<CostItem, 'id' | 'amountCents'>[]
  onNew: () => void
  onEdit: (damage: Damage) => void
  onWork: (damage: Damage) => void
  onDocument: (damage: Damage) => void
}) {
  if (damages.length === 0) {
    return (
      <EmptyState action={{ label: '+ Schaden anlegen', onClick: onNew }}>
        Noch keine Schäden erfasst. Halten Sie fest, was wann gemeldet wurde, und hängen Sie Fotos und die Arbeiten zur
        Beseitigung daran; die Kosten erscheinen dann hier.
      </EmptyState>
    )
  }
  const rows = damageRows(damages, units, equipment, works, costItems)
  return (
    <Card title="Schäden" aside={<button type="button" className="btn small secondary" onClick={onNew}>+ Schaden anlegen</button>}>
      <Table aria-label="Schäden" className="stacked">
        <thead>
          <tr><th>Bemerkt</th><th>Was</th><th>Wo</th><th>Ursache</th><th>Stand</th><th className="num">Kosten</th><th><span className="sr-only">Aktionen</span></th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.damage.id} data-damage={r.damage.id}>
              <td data-label="Bemerkt">{r.date}</td>
              <td data-label="Was">{r.damage.title}{r.damage.reportedBy && <p className="muted m-0">{`gemeldet von ${r.damage.reportedBy}`}</p>}</td>
              <td data-label="Wo">{r.where}</td>
              <td data-label="Ursache">{r.cause}</td>
              <td data-label="Stand">{r.status}</td>
              <td data-label="Kosten" className="num">{r.costCount === 0 ? '-' : fmtEuro(r.costCents)}</td>
              <td>
                <button type="button" className="btn small secondary" onClick={() => onEdit(r.damage)}>
                  ✎ Bearbeiten<span className="sr-only">{`: ${r.damage.title}`}</span>
                </button>
                {' '}
                <ActionMenu context={r.damage.title}
                  items={[{ id: 'work' as const, label: 'Arbeit eintragen', reason: null }, { id: 'document' as const, label: 'Dokument ablegen', reason: null }]}
                  onSelect={(id: RowAction) => (id === 'work' ? onWork(r.damage) : onDocument(r.damage))} />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  )
}
