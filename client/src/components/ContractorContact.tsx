// Telefon, Notdienst, E-Mail und Kundennummer eines Dienstleisters (#901) in einer Zeile, zum Antippen.
import { Fragment } from 'react'
import type { Contractor } from '../../../shared/types.ts'
import { contactParts } from '../contractorForm'

export default function ContractorContact({ contractor }: { contractor: Contractor }) {
  return contactParts(contractor).map((p, i) => (
    <Fragment key={p.label}>{i > 0 && ' · '}{p.label} {p.href ? <a href={p.href}>{p.text}</a> : p.text}</Fragment>
  ))
}
