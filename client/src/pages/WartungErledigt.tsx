// Reiter „Erledigt & Schäden“ der Seite „Ausstattung & Wartung“ (#801, Entwurf 2026-12-05 Abschnitt 9.5): erledigte
// Arbeiten (Prüfung, Wartung, Reparatur, Erneuerung) und Schäden in einer Liste nach Datum, mit den Filtern „Nur
// Schäden“ und „Nur offene“. Zeilen und Kosten wie vorher in den Reitern „Arbeiten“ und „Schäden“ (`workRows`,
// `damageRows`), die Reihenfolge aus `historyRows` (maintenanceView.ts). Laden und Seitenfenster hält Wartung.tsx.
// Die Filter sind Ansicht, keine Daten: Sie speichern nichts und gelten, solange die Seite offen ist.
import { useState } from 'react'
import { fmtEuro } from '../api'
import { ActionMenu } from '../components/ActionMenu'
import Card from '../components/Card'
import EmptyState from '../components/EmptyState'
import ListPrint from '../components/ListPrint'
import { historyList } from '../maintenanceList'
import Table from '../components/Table'
import type { CostItem, Damage, Equipment, Tenancy, Unit, WorkEntry } from '../../../shared/types.ts'
import { damageMenu, damageRows, type DamageAction } from '../damageForm'
import { historyRows } from '../maintenanceView'
import { isRequest } from '../../../shared/damages.ts'
import { workRows } from '../workForm'

export default function WartungErledigt({ works, damages, units, equipment, costItems, tenancies = [], propertyName = '', onNewWork, onNewDamage, onEditWork, onWorkDocument, onEditDamage, onDamageWork, onDamageDone, onDamageDocument, onCosts }: {
  works: readonly WorkEntry[]
  damages: readonly Damage[]
  units: readonly Pick<Unit, 'id' | 'name'>[]
  equipment: readonly Pick<Equipment, 'id' | 'label'>[]
  costItems: readonly Pick<CostItem, 'id' | 'amountCents' | 'vendor'>[]
  // Mieter und Objekt für die gedruckte Liste (#1125)
  tenancies?: readonly Pick<Tenancy, 'id' | 'tenantName'>[]
  propertyName?: string
  onNewWork: () => void
  onNewDamage: () => void
  onEditWork: (work: WorkEntry) => void
  // „Dokument anlegen“ mit der Arbeit als Bezug (Prüfprotokoll, Rechnung, Foto)
  onWorkDocument: (work: WorkEntry) => void
  onEditDamage: (damage: Damage) => void
  onDamageWork: (damage: Damage) => void
  onDamageDone: (damage: Damage) => void
  onDamageDocument: (damage: Damage) => void
  // „Kosten je Wohnung“ ist seit #1128 ein Bericht der Seite „Berichte“; ohne Navigation (Seitentests) fehlt der Knopf.
  onCosts?: () => void
}) {
  const [onlyDamages, setOnlyDamages] = useState(false)
  const [onlyOpen, setOnlyOpen] = useState(false)
  if (works.length === 0 && damages.length === 0) {
    return (
      <EmptyState>
        Noch keine erledigten Arbeiten, keine Schäden und keine Meldungen. Tragen Sie Prüfungen, Wartungen und Reparaturen oben
        rechts mit „+ Arbeit anlegen“ ein, Schäden mit „+ Schaden anlegen“ und Anliegen der Mieter mit „+ Meldung anlegen“; mit der
        Rechnung als Kostenposition verknüpft, erscheinen sie im Bericht „Kosten je Wohnung“ der Seite „Berichte“.
      </EmptyState>
    )
  }
  const rows = historyRows(workRows(works, units, equipment, costItems), damageRows(damages, units, equipment, works, costItems), { onlyDamages, onlyOpen })
  return (
    <Card title="Erledigt & Schäden" aside={onCosts && <button type="button" className="btn small secondary" onClick={onCosts}>Kosten je Wohnung</button>}>
      <div className="flex flex-wrap gap-4">
        <label className="checkline">
          <input type="checkbox" checked={onlyDamages} onChange={(e) => setOnlyDamages(e.target.checked)} />{' '}Nur Schäden und Meldungen
        </label>
        <label className="checkline">
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />{' '}Nur offene
        </label>
        <ListPrint list={historyList(rows, { onlyDamages, onlyOpen }, tenancies, propertyName)} className="ml-auto" />
      </div>
      {rows.length === 0
        ? <p className="muted m-0">Keine Einträge zu dieser Auswahl.</p>
        : (
          <Table aria-label="Erledigt & Schäden" className="stacked">
            <thead>
              <tr><th>Am</th><th>Art</th><th>Was</th><th>Wo</th><th>Stand</th><th className="num">Kosten</th><th><span className="sr-only">Aktionen</span></th></tr>
            </thead>
            <tbody>
              {rows.map((h) => {
                if (h.kind === 'work') {
                  const r = h.row
                  return (
                    <tr key={`w:${r.work.id}`} data-work={r.work.id}>
                      <td data-label="Am">{r.date}</td>
                      <td data-label="Art">{r.kind}</td>
                      <td data-label="Was">{r.what || '-'}{r.work.note && <p className="muted m-0">{r.work.note}</p>}</td>
                      <td data-label="Wo">{r.where}</td>
                      <td data-label="Stand">erledigt</td>
                      <td data-label="Kosten" className="num">{r.costCount === 0 ? '-' : fmtEuro(r.costCents)}</td>
                      <td>
                        <button type="button" className="btn small secondary" onClick={() => onEditWork(r.work)}>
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
                  <tr key={`d:${r.damage.id}`} data-damage={r.damage.id}>
                    <td data-label="Am">{r.date}</td>
                    <td data-label="Art">{r.kindLabel}</td>
                    <td data-label="Was">
                      {r.damage.title}
                      {r.damage.reportedBy && <p className="muted m-0">{`gemeldet von ${r.damage.reportedBy}`}</p>}
                      {!isRequest(r.damage) && <p className="muted m-0">{`Ursache: ${r.cause}`}</p>}
                    </td>
                    <td data-label="Wo">{r.where}</td>
                    <td data-label="Stand">{r.status}</td>
                    <td data-label="Kosten" className="num">{r.costCount === 0 ? '-' : fmtEuro(r.costCents)}</td>
                    <td>
                      <button type="button" className="btn small secondary" onClick={() => onEditDamage(r.damage)}>
                        ✎ Bearbeiten<span className="sr-only">{`: ${r.damage.title}`}</span>
                      </button>
                      {' '}
                      <ActionMenu context={r.damage.title} items={damageMenu(r.damage)}
                        onSelect={(id: DamageAction) => (id === 'work' ? onDamageWork(r.damage) : id === 'done' ? onDamageDone(r.damage) : onDamageDocument(r.damage))} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        )}
    </Card>
  )
}
