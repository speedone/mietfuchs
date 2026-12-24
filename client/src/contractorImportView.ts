// Dienstleister aus einer Tabelle einlesen (#1277), ohne DOM: Antworten, Beschriftungen und Sätze des Fensters. Was mit einer
// Zeile geschieht, entscheidet der Server (server/src/tableImport/contractorImport.ts).
import type { ContractorImportAnswer, ContractorImportColumn, ContractorImportDecisions, ContractorImportPreview, ContractorImportRow } from '../../shared/contractorImport.ts'
import { andList } from '../../shared/wording.ts'

export type ImportChoices = { header?: boolean; columns?: (ContractorImportColumn | null)[]; answers: Record<string, ContractorImportAnswer> }
export const NO_CHOICES: ImportChoices = { answers: {} }
export const importForm = (file: File, choices: ContractorImportDecisions, token?: string): FormData => {
  const fd = new FormData()
  fd.append('table', file, file.name)
  fd.append('decisions', JSON.stringify(choices))
  if (token !== undefined) fd.append('token', token)
  return fd
}
export const withColumn = (choices: ImportChoices, preview: Pick<ContractorImportPreview, 'columns'>, index: number, target: ContractorImportColumn | null): ImportChoices =>
  ({ ...choices, columns: preview.columns.map((c, i) => (i === index ? target : c.target)) })
// Eine andere Kopfzeile verschiebt den Vorschlag; die Wahl von vorher passte nicht mehr dazu
export const withHeader = (header: boolean): ImportChoices => ({ header, answers: {} })

export type AnswerOption = { value: ContractorImportAnswer | ''; label: string }
// Was der Vermieter zu einer Zeile wählen kann; leer: nichts zu wählen
export function answerOptions(r: ContractorImportRow): AnswerOption[] {
  if (r.kind === 'new') return [{ value: 'create', label: 'Anlegen' }, { value: 'skip', label: 'Auslassen' }]
  if (r.kind === 'fill') return [{ value: '', label: 'Bitte wählen' }, ...r.targets.map((t) => ({ value: 'fill' as const, label: `Ergänzen: ${andList(t.fields)}` })), { value: 'skip', label: 'Nichts ändern' }]
  if (r.kind === 'similar') {
    return [{ value: '', label: 'Bitte wählen' }, { value: 'create', label: 'Zusätzlich anlegen' },
      ...r.targets.map((t) => ({ value: `fill:${t.id}` as const, label: `Bei „${t.name}“ ergänzen: ${andList(t.fields)}` })), { value: 'skip', label: 'Auslassen' }]
  }
  return []
}
export const answerValue = (r: ContractorImportRow, answers: ImportChoices['answers']): ContractorImportAnswer | '' => {
  const given = answers[String(r.line)]
  const options = answerOptions(r)
  return given !== undefined && options.some((o) => o.value === given) ? given : options[0]?.value ?? ''
}
export function rowBadge(r: ContractorImportRow, answer: ContractorImportAnswer | ''): { className: string; text: string } {
  if (r.action === 'create') return { className: 'badge green', text: 'wird angelegt' }
  if (r.action === 'fill') return { className: 'badge green', text: 'wird ergänzt' }
  if (r.kind === 'rejected') return { className: 'badge red', text: 'abgelehnt' }
  if (r.kind === 'known') return { className: 'badge gray', text: 'schon im Verzeichnis' }
  if (r.kind === 'repeated') return { className: 'badge gray', text: 'doppelt in der Datei' }
  if (answer !== '') return { className: 'badge gray', text: answer === 'skip' && r.kind === 'fill' ? 'bleibt unverändert' : 'wird ausgelassen' }
  return r.kind === 'similar' ? { className: 'badge amber', text: 'möglicher Doppeleintrag' } : { className: 'badge amber', text: 'Angaben fehlen im Verzeichnis' }
}

// Für viele Zeilen auf einmal. Ein möglicher Doppeleintrag bleibt immer eine einzelne Entscheidung.
export const answerAll = (rows: readonly ContractorImportRow[], kind: 'new' | 'fill', answer: ContractorImportAnswer, answers: ImportChoices['answers']): ImportChoices['answers'] =>
  ({ ...answers, ...Object.fromEntries(rows.filter((r) => r.kind === kind).map((r) => [String(r.line), answer])) })

const count = (n: number, one: string, many: string) => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`
export function importSummaryText({ total, create, fill, undecided, rejected }: ContractorImportPreview['summary']): string {
  const done = [
    ...(create > 0 ? [`${count(create, 'Dienstleister wird', 'Dienstleister werden')} angelegt`] : []),
    ...(fill > 0 ? [`bei ${count(fill, 'Dienstleister', 'Dienstleistern')} werden Angaben ergänzt`] : []),
  ]
  return [
    `Von ${count(total, 'Zeile', 'Zeilen')}: ${done.length > 0 ? done.join(', ') : 'bisher wird nichts eingelesen'}.`,
    ...(undecided > 0 ? [`${count(undecided, 'Zeile wartet', 'Zeilen warten')} auf Ihre Wahl und ${undecided === 1 ? 'bleibt' : 'bleiben'} sonst aus.`] : []),
    ...(rejected > 0 ? [`${count(rejected, 'Zeile lässt', 'Zeilen lassen')} sich nicht einlesen.`] : []),
    'Gespeichert wird erst mit „Einlesen“.',
  ].join(' ')
}
// Jede Zeile mit Befund, von den glatten die ersten `cap`
export function shownImportRows(rows: readonly ContractorImportRow[], cap = 200): { rows: ContractorImportRow[]; hidden: number } {
  let plain = 0
  const shown = rows.filter((r) => r.kind !== 'new' || r.notes.length > 0 || ++plain <= cap)
  return { rows: shown, hidden: rows.length - shown.length }
}
