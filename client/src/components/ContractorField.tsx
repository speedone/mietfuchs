// Ein Dienstleister an Arbeit, Schaden und Meldung (#901): freier Text wie bisher, dazu Vorschläge und, wenn der Name im
// Verzeichnis steht, wie man ihn erreicht. Lassen sich die Vorschläge nicht laden, bleibt es ein gewöhnliches Feld.
import { useEffect, useId, useState } from 'react'
import type { ContractorList } from '../../../shared/types.ts'
import { api } from '../api'
import { asContractorList, contactParts, contractorNamed, contractorOptions, EMPTY_CONTRACTOR_LIST } from '../contractorForm'
import ContractorContact from './ContractorContact'
import Field from './Field'

export default function ContractorField({ label, value, onChange, hint, id, error }: {
  label: string
  value: string
  onChange: (value: string) => void
  hint: string
  id?: string
  error?: string
}) {
  const listId = useId()
  const [list, setList] = useState<ContractorList>(EMPTY_CONTRACTOR_LIST)
  useEffect(() => {
    let alive = true
    api<unknown>('/api/contractors').then((x) => { if (alive) setList(asContractorList(x)) }).catch(() => {})
    return () => { alive = false }
  }, [])
  const known = contractorNamed(list.contractors, value)
  return (
    <>
      <Field label={label} hint={hint} {...(id !== undefined ? { id } : {})} {...(error !== undefined ? { error } : {})}>
        <input value={value} list={listId} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      </Field>
      <datalist id={listId}>{contractorOptions(list).map((o) => <option key={o.value} value={o.value} label={o.label} />)}</datalist>
      {known && (known.contactPerson || contactParts(known).length > 0) && <p className="muted m-0">{known.contactPerson}{known.contactPerson && contactParts(known).length > 0 && ' · '}<ContractorContact contractor={known} /></p>}
    </>
  )
}
