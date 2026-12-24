// Reiter „Dienstleister“ (#901): Handwerker, Wartungsfirmen, Hausmeister für alle Objekte. Darunter, was an Arbeiten, Schäden und
// Kosten schon als Name steht, zum Übernehmen. Angelegt wird oben rechts („+ Dienstleister anlegen“, Wartung.tsx).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Contractor, ContractorList } from '../../../shared/types.ts'
import { api } from '../api'
import Card from '../components/Card'
import ContractorContact from '../components/ContractorContact'
import ContractorDrawer from '../components/ContractorDrawer'
import ContractorImportDrawer from '../components/ContractorImportDrawer'
import ContractorTakeDrawer from '../components/ContractorTakeDrawer'
import EmptyState from '../components/EmptyState'
import { useToast } from '../components/feedback'
import LoadGate from '../components/LoadGate'
import Table from '../components/Table'
import TableTools, { groupedRows, SortHeader } from '../components/TableTools'
import { asContractorList, contactParts, contractorSearch } from '../contractorForm'
import type { TableSpec } from '../tableView'
import { useLoad } from '../useLoad'
import { usePinned, useTableView } from '../useTableView'

const SPEC: TableSpec<Contractor> = {
  key: (c) => c.id,
  text: contractorSearch,
  columns: [
    { id: 'name', label: 'Name', value: (c) => c.name },
    { id: 'trade', label: 'Gewerk', value: (c) => c.trade },
    { id: 'contactPerson', label: 'Ansprechpartner', value: (c) => c.contactPerson },
    { id: 'contact', label: 'Erreichbar', value: (c) => contactParts(c).filter((p) => p.label !== 'Kundennummer').map((p) => `${p.label} ${p.text}`).join(', ') || null, in: ['print'] },
    { id: 'phone', label: 'Telefon', value: (c) => c.phone, in: ['csv'] },
    { id: 'emergencyPhone', label: 'Notdienst', value: (c) => c.emergencyPhone, in: ['csv'] },
    { id: 'email', label: 'E-Mail', value: (c) => c.email, in: ['csv'] },
    { id: 'address', label: 'Anschrift', value: (c) => c.address, in: ['print', 'csv'] },
    { id: 'customerNumber', label: 'Kundennummer', value: (c) => c.customerNumber, in: ['print', 'csv'] },
    { id: 'note', label: 'Notiz', value: (c) => c.note, in: ['csv'] },
  ],
}

const Names = ({ names, onTake }: { names: readonly string[]; onTake: (name: string) => void }) => (
  <ul className="mt-3 mb-0 pl-0">
    {names.map((name) => (
      <li key={name} className="flex gap-2 items-center flex-wrap mb-2">
        <button type="button" className="btn small secondary" onClick={() => onTake(name)}>Übernehmen<span className="sr-only">{`: ${name}`}</span></button> {name}
      </li>
    ))}
  </ul>
)

export default function WartungDienstleister({ active, newContractor, importing, onImportClosed, jump, onJumped, onChanged, onLetter, onOpenAiSettings }: {
  // Der Reiter bleibt eingehängt: Beim Öffnen lädt er neu, denn an Arbeiten und Schäden kann inzwischen ein Name stehen
  active: boolean
  // Zählt „+ Dienstleister anlegen“ im Seitenkopf
  newContractor: number
  // „Dienstleister einlesen“ im Seitenkopf (#1277)
  importing: boolean
  onImportClosed: () => void
  jump: string | null
  onJumped: () => void
  // Ein neuer Name steht auch an Arbeiten und Schäden
  onChanged: () => void
  // „Brief schreiben“ (#1228)
  onLetter?: (name: string) => void
  onOpenAiSettings?: () => void
}) {
  const [list, setList] = useState<ContractorList | null>(null)
  const [editing, setEditing] = useState<{ contractor: Contractor | null; name?: string } | null>(null)
  const toast = useToast()
  const [taking, setTaking] = useState<'names' | 'addresses' | null>(null)
  const [saved, setSaved] = useState<readonly string[]>([])
  const { state, retry, reload } = useLoad(useCallback(async (signal: AbortSignal) => {
    const next = asContractorList(await api<unknown>('/api/contractors', { signal }))
    if (!signal.aborted) setList(next)
  }, []))
  const wasActive = useRef(active)
  useEffect(() => {
    if (active && !wasActive.current) void reload()
    wasActive.current = active
  }, [active, reload])
  useEffect(() => { if (newContractor > 0) setEditing({ contractor: null }) }, [newContractor])
  const contractors = list?.contractors ?? []
  const take = (name: string) => setEditing({ contractor: null, name })
  const view = useTableView({ id: 'dienstleister', rows: contractors, spec: SPEC })
  usePinned(view, saved)
  useEffect(() => {
    if (jump === null || list === null) return
    const found = list.contractors.find((c) => c.id === jump)
    if (found) { view.show(found.id); setEditing({ contractor: found }) }
    onJumped()
  }, [jump, list, onJumped, view])

  return (
    <>
      <LoadGate state={state} retry={retry} what="die Dienstleister">
        {contractors.length === 0
          ? (
            <EmptyState>
              Noch kein Dienstleister. Legen Sie Handwerker, Wartungsfirma oder Hausmeister oben rechts mit „+ Dienstleister anlegen“ an, dann
              haben Sie Telefon, Notdienst und Kundennummer an jeder Arbeit und jedem Schaden zur Hand. Haben Sie schon eine Liste,
              nehmen Sie „Dienstleister einlesen“. Nötig ist das nicht.
            </EmptyState>
          )
          : (
            <Card title="Dienstleister" aside={contractors.some((c) => c.address === null) && <button type="button" className="btn small secondary" onClick={() => setTaking('addresses')}>Anschriften ergänzen …</button>}>
              <p className="muted">Für alle Objekte.</p>
              <TableTools view={view} noun={{ one: 'Dienstleister', many: 'Dienstleister', of: 'Dienstleistern', none: 'Kein Dienstleister' }} searchIn="Name, Gewerk, Telefon" list={{ title: 'Dienstleister' }} />
              <div hidden={view.noMatch}>
                <Table aria-label="Dienstleister" className="stacked">
                  <thead>
                    <tr>
                      <SortHeader view={view} column="name">Name</SortHeader>
                      <SortHeader view={view} column="trade">Gewerk</SortHeader>
                      <SortHeader view={view} column="contactPerson">Ansprechpartner</SortHeader>
                      <th>Erreichbar</th>
                      <th><span className="sr-only">Aktionen</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupedRows(view, 5, (c) => (
                      <tr key={c.id} {...view.rowProps(c.id)}>
                        <td data-label="Name">{c.name}{c.note && <p className="muted m-0">{c.note}</p>}</td>
                        <td data-label="Gewerk">{c.trade ?? '-'}</td>
                        <td data-label="Ansprechpartner">{c.contactPerson ?? '-'}</td>
                        <td data-label="Erreichbar">{contactParts(c).length > 0 ? <ContractorContact contractor={c} /> : '-'}{c.address && <p className="muted m-0">{c.address}</p>}</td>
                        <td>
                          <button type="button" className="btn small secondary" onClick={() => { view.pin(c.id); setEditing({ contractor: c }) }}>✎ Bearbeiten<span className="sr-only">{`: ${c.name}`}</span></button>{' '}
                          {onLetter && <button type="button" className="btn small secondary" onClick={() => { view.pin(c.id); onLetter(c.name) }}>Brief schreiben …<span className="sr-only">{` an ${c.name}`}</span></button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            </Card>
          )}
        {list && list.suggestions.length + list.vendors.length > 0 && (
          <Card title="Schon erfasst" aside={list.suggestions.length + list.vendors.length > 1 && <button type="button" className="btn small secondary" onClick={() => setTaking('names')}>Mehrere übernehmen …</button>}>
            <p className="muted">Diese Namen stehen an Arbeiten, Schäden oder Kosten. Übernehmen Sie, wen Sie öfter brauchen; der Rest darf so bleiben.</p>
            {list.suggestions.length > 0 && <Names names={list.suggestions} onTake={take} />}
            {list.vendors.length > 0 && (
              <details className="extra-details">
                <summary>{`Nur aus Rechnungen (${list.vendors.length})`}</summary>
                <Names names={list.vendors} onTake={take} />
              </details>
            )}
          </Card>
        )}
      </LoadGate>
      {importing && <ContractorImportDrawer onClose={onImportClosed} onDone={(message) => { onImportClosed(); toast(message); void reload(); onChanged() }} />}
      {taking && list && (
        <ContractorTakeDrawer onOpenAiSettings={onOpenAiSettings} mode={taking} list={list} onSaved={() => { setTaking(null); void reload(); onChanged() }} onClose={() => setTaking(null)} onStale={() => void reload()} />
      )}
      {editing && (
        <ContractorDrawer key={editing.contractor?.id ?? `neu:${editing.name ?? ''}`} contractor={editing.contractor} {...(editing.name !== undefined ? { name: editing.name } : {})} all={contractors}
          onSaved={(id) => { setEditing(null); setSaved(id ? [id] : []); void reload(); onChanged() }} onClose={() => setEditing(null)} onStale={() => void reload()} />
      )}
    </>
  )
}
