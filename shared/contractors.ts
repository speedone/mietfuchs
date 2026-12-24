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

// Möglicher Doppeleintrag (#1277): derselbe Name in anderer Schreibweise, ohne Rücksicht auf Rechtsform, Umlaut, Leer- und
// Satzzeichen. **Nur zum Zeigen, nie zum Zusammenführen**: „Müller GmbH“ und „Fa. Müller“ können zwei Betriebe sein. Der
// übrige Name muss ganz gleich sein; ein gemeinsamer Nachname oder ein gemeinsames Gewerk reicht nicht.
const LEGAL_WORDS = new Set(['gmbh', 'ggmbh', 'mbh', 'ag', 'kg', 'kgaa', 'ohg', 'gbr', 'ug', 'haftungsbeschraenkt', 'ek', 'ekfm', 'ekfr', 'eg', 'ev', 'se', 'co', 'partg', 'partgmbb', 'mbb', 'fa', 'firma', 'und', 'u'])
export function contractorSimilarKey(name: string): string {
  const words = contractorKey(name).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/\p{M}/gu, '')
    // „e. K.“ und „e.K.“ sind ein Wort, „Dr.Dach“ und „Dr. Dach“ derselbe Name
    // „Fa.Müller“ und „Co.KG“: Der Punkt trennt dort zwei Wörter
    .replace(/\be\.?\s?(k|v|g)\b\.?/g, ' e$1 ').replace(/\b(fa|co|gebr)\./g, '$1 ').replace(/\bgebr\b/g, 'gebrueder').replace(/\./g, '')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const core = words.filter((w) => !LEGAL_WORDS.has(w))
  return (core.length > 0 ? core : words).join('')
}
export const similarContractors = <C extends { name: string }>(list: readonly C[], name: string): C[] => {
  const key = contractorSimilarKey(name)
  return key === '' ? [] : list.filter((c) => contractorSimilarKey(c.name) === key && contractorKey(c.name) !== contractorKey(name))
}

// Mehrere auf einmal (#1277, POST /api/contractors/batch): anlegen und an vorhandenen ergänzen, was dort leer ist.
// `despiteSimilar`: Der Vermieter hat den möglichen Doppeleintrag gesehen und will ihn trotzdem.
export type ContractorCreate = Partial<ContractorInput> & { name: string; despiteSimilar?: true }
export type ContractorFill = { id: string; values: Partial<Omit<ContractorInput, 'name'>> }
export type ContractorBatch = { create: ContractorCreate[]; fill: ContractorFill[] }
export type ContractorBatchResult = { created: number; filled: number; sentence: string }
export const CONTRACTOR_BATCH_MAX = 5000
export const contractorBatchTitle = (created: number, filled: number): string => [
  ...(created > 0 ? [`${created === 1 ? 'Ein' : created.toLocaleString('de-DE')} Dienstleister angelegt`] : []),
  ...(filled > 0 ? [`${created > 0 ? 'bei' : 'Bei'} ${filled === 1 ? 'einem' : filled.toLocaleString('de-DE')} Dienstleister${filled === 1 ? '' : 'n'} Angaben ergänzt`] : []),
].join(', ')

// Was an einem Feld nicht stimmt, als Satz; `null`, wenn alles passt.
export function contractorProblem(id: ContractorField, value: string): string | null {
  const f = CONTRACTOR_FIELDS.find((x) => x.id === id)
  if (!f) return null
  const text = value.trim()
  if (id === 'name' && text === '') return 'Bitte geben Sie den Namen an.'
  return text.length > f.max ? `Höchstens ${f.max.toLocaleString('de-DE')} Zeichen.` : null
}
