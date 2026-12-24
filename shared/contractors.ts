// Dienstleister (#901): Handwerker, Wartungsfirmen, Hausmeister. Ein Verzeichnis für den ganzen Bestand; nur der Name ist
// Pflicht. **Verknüpft wird über den Namen, nicht über eine Kennung**: An Arbeit, Schaden und Meldung steht freier Text, und
// wer nichts anlegt, merkt nichts. Gleich ist ein Name ohne Rücksicht auf Groß und Klein und doppelte Leerzeichen.
import { WORK_CONTRACTOR_MAX } from './works.ts'
import type { Contractor } from './types.ts'

export type ContractorField = Exclude<keyof Contractor, 'id'>
export type ContractorInput = Omit<Contractor, 'id'>

export const CONTRACTOR_FIELDS: readonly { id: ContractorField; label: string; max: number }[] = [
  // So lang wie „Ausgeführt von“ an der Arbeit, sonst passte ein Name dort nicht hinein
  { id: 'name', label: 'Name', max: WORK_CONTRACTOR_MAX },
  { id: 'trade', label: 'Gewerk', max: 120 },
  { id: 'contactPerson', label: 'Ansprechpartner', max: 120 },
  { id: 'address', label: 'Anschrift', max: 300 },
  { id: 'phone', label: 'Telefon', max: 60 },
  { id: 'emergencyPhone', label: 'Notdienst', max: 60 },
  { id: 'email', label: 'E-Mail', max: 200 },
  { id: 'customerNumber', label: 'Ihre Kundennummer', max: 60 },
  { id: 'note', label: 'Notiz', max: 2000 },
]
export const contractorNameText = (name: string): string => name.trim().replace(/\s+/g, ' ')
export const contractorKey = (name: string): string => contractorNameText(name).normalize('NFC').toLocaleLowerCase('de-DE')
export const contractorNamed = <C extends { name: string }>(list: readonly C[], name: string): C | undefined =>
  contractorKey(name) === '' ? undefined : list.find((c) => contractorKey(c.name) === contractorKey(name))

// Was an einem Feld nicht stimmt, als Satz; `null`, wenn alles passt.
export function contractorProblem(id: ContractorField, value: string): string | null {
  const f = CONTRACTOR_FIELDS.find((x) => x.id === id)
  if (!f) return null
  const text = value.trim()
  if (id === 'name' && text === '') return 'Bitte geben Sie den Namen an.'
  return text.length > f.max ? `Höchstens ${f.max.toLocaleString('de-DE')} Zeichen.` : null
}
