// „Brief schreiben“ an einen Dienstleister (#1228), aus dem Verzeichnis oder aus einer Arbeit. Mit einer Arbeit hängt der Brief an
// ihr, sonst am gewählten Objekt. Mietfuchs nennt keine Fristen und keine Rechtsfolgen; den Text schreibt der Vermieter. Welche
// Briefe als Ausgangstext in Frage kommen, entscheidet der Server nach dem festgehaltenen Empfänger (`GET /api/letters`).
import { useCallback, useState } from 'react'
import { contractorProblem } from '../../../shared/contractors.ts'
import { EMPTY_FREE_LETTER, WORK_LETTER } from '../../../shared/freeLetter.ts'
import { effectiveLandlord } from '../../../shared/landlord.ts'
import type { Contractor, FiledLetterRef, WorkEntry } from '../../../shared/types.ts'
import { api } from '../api'
import { asContractorList, contractorNamed } from '../contractorForm'
import { contractorRecipient } from '../freeLetter'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import type { Property, Settings, Unit } from '../types'
import { useLoad } from '../useLoad'
import Drawer from './Drawer'
import Field from './Field'
import FreeLetterDrawer from './FreeLetterDrawer'
import LoadGate from './LoadGate'

type Facts = { contractor: Contractor | null; filed: FiledLetterRef[]; invoiceNumbers: string[] }

export default function ContractorLetterDrawer({ name, work, units, property, settings, onManageTemplates, onClose }: {
  name: string
  work: WorkEntry | null
  units: readonly Unit[]
  property: Property | null
  settings: Settings
  onManageTemplates?: (() => void) | undefined
  onClose: () => void
}) {
  const [facts, setFacts] = useState<Facts | null>(null)
  // Fehlt die Anschrift beim Öffnen, fragt das Fenster danach und behält das Feld, auch wenn sie inzwischen gespeichert ist
  const [asks, setAsks] = useState(false)
  const [address, setAddress] = useState('')
  const [keep, setKeep] = useState(true)
  const propertyId = property?.id
  const workId = work?.id
  const { state, retry } = useLoad(useCallback(async (signal: AbortSignal) => {
    const [list, filed, numbers] = await Promise.all([
      api<unknown>('/api/contractors', { signal }).then(asContractorList),
      // Ohne sie fehlen nur Ausgangstext und Rechnungsnummer
      api<unknown>(`/api/letters?contractor=${encodeURIComponent(name)}`, { signal }).catch(() => []),
      workId === undefined ? [] : api<unknown>(withProperty(`/api/works/${encodeURIComponent(workId)}/invoice-numbers`, propertyId ?? null), { signal }).catch(() => []),
    ])
    if (signal.aborted) return
    const contractor = contractorNamed(list.contractors, name) ?? null
    setAsks(!contractor?.address)
    setFacts({ contractor, filed: Array.isArray(filed) ? filed as FiledLetterRef[] : [], invoiceNumbers: Array.isArray(numbers) ? numbers as string[] : [] })
  }, [name, propertyId, workId]))
  const title = `Brief schreiben: ${name.trim()}`
  if (!facts) {
    return (
      <Drawer open title={title} width={720} cancelLabel="Schließen" onClose={onClose} value={name}>
        <LoadGate state={state} retry={retry} what="den Dienstleister"><div className="stack"></div></LoadGate>
      </Drawer>
    )
  }
  const { contractor } = facts
  const typed = address.trim()
  const unsaved = asks && typed !== (contractor?.address ?? '')
  const problem = contractorProblem('address', address)
  const recipient = contractorRecipient({
    contractor: { ...(contractor ?? { name: name.trim() }), ...(asks ? { address: typed } : {}) }, work, unit: units.find((u) => u.id === work?.unitId) ?? null, units, property,
    landlord: effectiveLandlord(property, settings), invoiceNumbers: facts.invoiceNumbers, today: localToday(),
  })

  async function saveAddress() {
    if (!unsaved) return
    if (problem) throw new Error(problem)
    if (!keep || typed === '') return
    const saved = await api<Contractor>(contractor ? `/api/contractors/${encodeURIComponent(contractor.id)}` : '/api/contractors', {
      method: contractor ? 'PUT' : 'POST', body: JSON.stringify(contractor ? { address: typed } : { name: name.trim(), address: typed }),
    })
    setFacts((f) => (f ? { ...f, contractor: saved } : f))
  }

  return (
    <FreeLetterDrawer audience="contractor" initial={work ? WORK_LETTER : EMPTY_FREE_LETTER} title={title} recipients={[recipient]} propertyName={() => property?.name ?? ''}
      filed={facts.filed} fileLabel={work ? 'In den Unterlagen an dieser Arbeit ablegen.' : `In den Unterlagen von „${property?.name ?? ''}“ ablegen.`} onManageTemplates={onManageTemplates} onClose={onClose}
      beforePrint={saveAddress} pickerValue={unsaved && typed !== '' ? address : null}
      picker={asks && (
        <div className="field-group">
          <Field label="Anschrift des Dienstleisters" width="full" {...(problem ? { error: problem } : {})}>
            <input value={address} placeholder="Straße 1, 12345 Ort" onChange={(e) => setAddress(e.target.value)} />
          </Field>
          <label className="checkline">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
            <span>{contractor ? `Beim Drucken bei „${contractor.name}“ speichern, für den nächsten Brief.` : `Beim Drucken „${name.trim()}“ mit dieser Anschrift als Dienstleister anlegen.`}</span>
          </label>
        </div>
      )} />
  )
}
