// „Brief schreiben“ an einen Dienstleister (#1228), aus dem Verzeichnis oder aus einer Arbeit. Mit einer Arbeit hängt der Brief an
// ihr, sonst am gewählten Objekt. Mietfuchs nennt keine Fristen und keine Rechtsfolgen; den Text schreibt der Vermieter.
import { useCallback, useState } from 'react'
import { EMPTY_FREE_LETTER, isFiledLetter, WORK_LETTER } from '../../../shared/freeLetter.ts'
import { effectiveLandlord } from '../../../shared/landlord.ts'
import type { Contractor, StoredDocument, WorkEntry } from '../../../shared/types.ts'
import { api } from '../api'
import { asContractorList, contractorNamed } from '../contractorForm'
import { contractorRecipient } from '../freeLetter'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import type { Property, Settings, Unit } from '../types'
import { useLoad } from '../useLoad'
import Drawer from './Drawer'
import FreeLetterDrawer from './FreeLetterDrawer'
import LoadGate from './LoadGate'

type Facts = { contractor: Pick<Contractor, 'name'> & Partial<Contractor>; filed: StoredDocument[]; invoiceNumbers: string[] }

export default function ContractorLetterDrawer({ name, work, units, property, settings, onClose }: {
  name: string
  work: WorkEntry | null
  units: readonly Unit[]
  property: Property | null
  settings: Settings
  onClose: () => void
}) {
  const [facts, setFacts] = useState<Facts | null>(null)
  const propertyId = property?.id
  const workId = work?.id
  const { state, retry } = useLoad(useCallback(async (signal: AbortSignal) => {
    const [list, documents, numbers] = await Promise.all([
      api<unknown>('/api/contractors', { signal }).then(asContractorList),
      // Ohne sie fehlen nur Ausgangstext und Rechnungsnummer
      propertyId === undefined ? [] : api<unknown>(withProperty('/api/documents', propertyId), { signal }).catch(() => []),
      workId === undefined ? [] : api<unknown>(`/api/works/${encodeURIComponent(workId)}/invoice-numbers`, { signal }).catch(() => []),
    ])
    if (signal.aborted) return
    setFacts({
      contractor: contractorNamed(list.contractors, name) ?? { name: name.trim() },
      // Briefe an Mieter bleiben draußen: Ihr Text nennt sie
      filed: Array.isArray(documents) ? (documents as StoredDocument[]).filter((d) => isFiledLetter(d) && d.tenancyId === null) : [],
      invoiceNumbers: Array.isArray(numbers) ? numbers as string[] : [],
    })
  }, [name, propertyId, workId]))
  const title = `Brief schreiben: ${name.trim()}`
  if (!facts) {
    return (
      <Drawer open title={title} width={720} cancelLabel="Schließen" onClose={onClose} value={name}>
        <LoadGate state={state} retry={retry} what="den Dienstleister"><div className="stack"></div></LoadGate>
      </Drawer>
    )
  }
  const recipient = contractorRecipient({
    contractor: facts.contractor, work, unit: units.find((u) => u.id === work?.unitId) ?? null, units, property, landlord: effectiveLandlord(property, settings),
    invoiceNumbers: facts.invoiceNumbers, today: localToday(),
  })
  return (
    <FreeLetterDrawer audience="contractor" initial={work ? WORK_LETTER : EMPTY_FREE_LETTER} title={title} recipients={[recipient]} propertyName={() => property?.name ?? ''}
      filed={facts.filed} fileLabel={work ? 'In den Unterlagen an dieser Arbeit ablegen.' : `In den Unterlagen von „${property?.name ?? ''}“ ablegen.`} onClose={onClose} />
  )
}
