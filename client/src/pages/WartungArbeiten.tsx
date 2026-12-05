// Reiter „Arbeiten“ der Seite „Ausstattung & Wartung“ (#801, PR 5, Entwurf 6 und 10.4): erledigte Prüfungen, Wartungen,
// Reparaturen und Erneuerungen, die jüngste zuerst, mit Ort, Ausführendem und der Summe der verknüpften Kosten. Laden
// und Seitenfenster hält Wartung.tsx (die Gerätezeilen öffnen dasselbe Fenster); hier steht nur die Liste.
import { fmtEuro } from '../api'
import { ActionMenu } from '../components/ActionMenu'
import Card from '../components/Card'
import EmptyState from '../components/EmptyState'
import Table from '../components/Table'
import type { CostItem, Equipment, Unit, WorkEntry } from '../../../shared/types.ts'
import { workRows } from '../workForm'

export default function WartungArbeiten({ works, units, equipment, costItems, onNew, onEdit, onDocument }: {
  works: readonly WorkEntry[]
  units: readonly Pick<Unit, 'id' | 'name'>[]
  equipment: readonly Pick<Equipment, 'id' | 'label'>[]
  costItems: readonly Pick<CostItem, 'id' | 'amountCents' | 'vendor'>[]
  onNew: () => void
  onEdit: (work: WorkEntry) => void
  // „Dokument ablegen“ mit der Arbeit als Bezug (Prüfprotokoll, Rechnung, Foto)
  onDocument: (work: WorkEntry) => void
}) {
  const rows = workRows(works, units, equipment, costItems)
  if (works.length === 0) {
    return (
      <EmptyState action={{ label: '+ Arbeit anlegen', onClick: onNew }}>
        Noch keine erledigten Arbeiten. Tragen Sie Prüfungen, Wartungen und Reparaturen ein; mit der Rechnung als
        Kostenposition verknüpft, erscheinen sie in „Kosten je Wohnung“.
      </EmptyState>
    )
  }
  return (
    <Card title="Erledigte Arbeiten" aside={<button type="button" className="btn small secondary" onClick={onNew}>+ Arbeit anlegen</button>}>
      <Table aria-label="Erledigte Arbeiten" className="stacked">
        <thead>
          <tr><th>Am</th><th>Art</th><th>Wo</th><th>Was</th><th className="num">Kosten</th><th><span className="sr-only">Aktionen</span></th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.work.id} data-work={r.work.id}>
              <td data-label="Am">{r.date}</td>
              <td data-label="Art">{r.kind}</td>
              <td data-label="Wo">{r.where}</td>
              <td data-label="Was">{r.what || '-'}{r.work.note && <p className="muted m-0">{r.work.note}</p>}</td>
              <td data-label="Kosten" className="num">{r.costCount === 0 ? '-' : fmtEuro(r.costCents)}</td>
              <td>
                <button type="button" className="btn small secondary" onClick={() => onEdit(r.work)}>
                  ✎ Bearbeiten<span className="sr-only">{`: ${r.kind} am ${r.date}`}</span>
                </button>
                {' '}
                <ActionMenu context={`${r.kind} am ${r.date}`} items={[{ id: 'document', label: 'Dokument ablegen', reason: null }]}
                  onSelect={() => onDocument(r.work)} />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  )
}
