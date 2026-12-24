// Dienstleister (#901), ohne DOM.
import { expect, test } from 'vitest'
import type { Contractor } from '../../shared/types.ts'
import { asContractorList, contactParts, contractorBody, contractorFormOf, contractorOptions } from './contractorForm'

const C: Contractor = { id: 'c1', name: 'Sanitär Muster', trade: 'Sanitär', contactPerson: null, address: null, phone: '0 12 34 / 56-78', emergencyPhone: '+49 (0)171 234', email: 'info@example.org', customerNumber: 'K-1', note: null }

test('#901 nur der Name ist Pflicht; ein schon angelegter Name wird gemeldet', () => {
  expect(contractorBody(contractorFormOf(null, 'Maler Bunt'), [C])).toEqual({ body: { name: 'Maler Bunt', trade: null, contactPerson: null, address: null, phone: null, emergencyPhone: null, email: null, customerNumber: null, note: null } })
  const bad = contractorBody({ ...contractorFormOf(null), phone: '1'.repeat(61) }, [])
  expect('problems' in bad && bad.problems.map((p) => p.field)).toEqual(['name', 'phone'])
  const twice = contractorBody(contractorFormOf(null, 'sanitär  MUSTER'), [C])
  expect('problems' in twice && twice.problems[0]?.text).toContain('„Sanitär Muster“ gibt es schon')
})
test('#901 Telefon, Notdienst und E-Mail lassen sich antippen, die Kundennummer steht dabei', () => {
  expect(contactParts(C).map((p) => [p.label, p.href])).toEqual([['Tel.', 'tel:012345678'], ['Notdienst', 'tel:+49171234'], ['E-Mail', 'mailto:info@example.org'], ['Kundennummer', null]])
  expect(contactParts({ ...C, phone: 'siehe Notiz', email: 'keine', emergencyPhone: null, customerNumber: null }).map((p) => p.href)).toEqual([null, null])
})
test('#901 Vorschläge: erst das Verzeichnis, dann schon Erfasstes; eine fremde Antwort ergibt keine', () => {
  expect(contractorOptions({ contractors: [C], suggestions: ['Glaserei Klar'], vendors: ['Stadtwerke'] })).toEqual([{ value: 'Sanitär Muster', label: 'Sanitär' }, { value: 'Glaserei Klar' }, { value: 'Stadtwerke' }])
  expect(asContractorList([])).toEqual({ contractors: [], suggestions: [], vendors: [] })
})
