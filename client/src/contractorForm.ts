// Dienstleister (#901), ohne DOM: das Formular, die Zeile „So erreichen Sie …“ und die Vorschläge der freien Eingabe.
import { CONTRACTOR_FIELDS, contractorKey, contractorNamed, contractorProblem, type ContractorField, type ContractorInput } from '../../shared/contractors.ts'
import type { Contractor, ContractorList } from '../../shared/types.ts'
import type { Problem } from './formProblems'
import type { StaleFields } from './staleRecord'

export type ContractorForm = Record<ContractorField, string>

export const contractorFormOf = (c: Contractor | null, name = ''): ContractorForm => ({
  name: c?.name ?? name, trade: c?.trade ?? '', contactPerson: c?.contactPerson ?? '', address: c?.address ?? '', phone: c?.phone ?? '',
  emergencyPhone: c?.emergencyPhone ?? '', email: c?.email ?? '', customerNumber: c?.customerNumber ?? '', note: c?.note ?? '',
})

export function contractorBody(form: ContractorForm, others: readonly Contractor[]): { body: ContractorInput } | { problems: Problem<ContractorField>[] } {
  const problems = CONTRACTOR_FIELDS.flatMap(({ id, label }): Problem<ContractorField>[] => {
    const text = contractorProblem(id, form[id])
    return text ? [{ field: id, short: text, text: `${label}: ${text}` }] : []
  })
  const taken = contractorNamed(others, form.name)
  if (taken) problems.push({ field: 'name', short: 'Gibt es schon', text: `Name: Den Dienstleister „${taken.name}“ gibt es schon. Bitte ergänzen Sie dort, was fehlt.` })
  if (problems.length > 0) return { problems }
  const value = (id: ContractorField) => (form[id].trim() === '' ? null : form[id].trim())
  return {
    body: {
      name: form.name.trim(), trade: value('trade'), contactPerson: value('contactPerson'), address: value('address'), phone: value('phone'),
      emergencyPhone: value('emergencyPhone'), email: value('email'), customerNumber: value('customerNumber'), note: value('note'),
    },
  }
}
export const CONTRACTOR_STALE_FIELDS: StaleFields = Object.fromEntries(CONTRACTOR_FIELDS.map((f) => [f.id, f.label]))

// Wie man ihn erreicht, je Angabe ein Link; ohne Angabe leer.
export type ContactPart = { label: string; text: string; href: string | null }
const tel = (n: string): string | null => {
  const digits = n.replace(/\(0\)/g, '').replace(/[^\d+]/g, '')
  return digits.length < 3 ? null : `tel:${digits}`
}
export function contactParts(c: Contractor): ContactPart[] {
  return [
    ...(c.phone ? [{ label: 'Tel.', text: c.phone, href: tel(c.phone) }] : []),
    ...(c.emergencyPhone ? [{ label: 'Notdienst', text: c.emergencyPhone, href: tel(c.emergencyPhone) }] : []),
    ...(c.email ? [{ label: 'E-Mail', text: c.email, href: /^[^\s@?&]+@[^\s@?&]+$/.test(c.email) ? `mailto:${c.email}` : null }] : []),
    ...(c.customerNumber ? [{ label: 'Kundennummer', text: c.customerNumber, href: null }] : []),
  ]
}

export const EMPTY_CONTRACTOR_LIST: ContractorList = { contractors: [], suggestions: [], vendors: [] }
// Die Antwort des Servers, tolerant: Ohne sie fehlen nur Vorschläge und Angaben, die Eingabe bleibt frei.
export function asContractorList(x: unknown): ContractorList {
  if (x === null || typeof x !== 'object' || !('contractors' in x) || !Array.isArray(x.contractors)) return EMPTY_CONTRACTOR_LIST
  const names = (v: unknown): string[] => (Array.isArray(v) ? v as string[] : [])
  return { contractors: x.contractors as Contractor[], suggestions: names('suggestions' in x && x.suggestions), vendors: names('vendors' in x && x.vendors) }
}
// Vorschläge am Feld: erst die Dienstleister (mit Gewerk), dann was sonst schon erfasst ist
export const contractorOptions = (list: ContractorList): { value: string; label?: string }[] => [
  ...list.contractors.map((c) => ({ value: c.name, ...(c.trade ? { label: c.trade } : {}) })),
  ...[...list.suggestions, ...list.vendors].map((value) => ({ value })),
]
export const contractorSearch = (c: Contractor): string => Object.values(c).filter(Boolean).join(' ')
export { contractorKey, contractorNamed }
