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
// Mit anderen Spalten ist jede Zeile eine andere: Eine alte Antwort legte sonst einen Doppeleintrag still an
export const withColumn = (choices: ImportChoices, preview: Pick<ContractorImportPreview, 'columns'>, index: number, target: ContractorImportColumn | null): ImportChoices =>
  ({ ...choices, answers: {}, columns: preview.columns.map((c, i) => (i === index ? target : c.target)) })
// Eine andere Kopfzeile verschiebt den Vorschlag; die Wahl von vorher passte nicht mehr dazu
export const withHeader = (header: boolean): ImportChoices => ({ header, answers: {} })

// Was ohnehin gilt, ist keine Antwort: „anlegen“ an einer neuen Zeile wirkte sonst nach, wenn sie später ein möglicher Doppeleintrag ist
export function withAnswer(answers: ImportChoices['answers'], r: ContractorImportRow, value: ContractorImportAnswer | ''): ImportChoices['answers'] {
  const { [String(r.line)]: _before, ...others } = answers
  return value === '' || value === answerOptions(r)[0]?.value ? others : { ...others, [r.line]: value }
}

export type AnswerOption = { value: ContractorImportAnswer | ''; label: string }
// Was der Vermieter zu einer Zeile wählen kann; leer: nichts zu wählen
export function answerOptions(r: ContractorImportRow): AnswerOption[] {
  if (r.kind === 'new') return [...(r.asks ? [{ value: '' as const, label: 'Bitte wählen' }] : []), { value: 'create', label: 'Anlegen' }, { value: 'skip', label: 'Auslassen' }]
  const own = (more = ''): AnswerOption[] => (r.createAs === undefined ? [] : [{ value: 'create', label: r.createAs === r.name ? 'Anlegen' : `Als „${r.createAs}“ ${more}anlegen` }])
  if (r.kind === 'repeated' && r.createAs !== undefined) return [{ value: '', label: 'Bitte wählen' }, ...own(), { value: 'skip', label: 'Auslassen' }]
  if (r.kind === 'known' && r.createAs !== undefined) return [{ value: '', label: 'Bitte wählen' }, ...own('zusätzlich '), { value: 'skip', label: 'Nichts ändern' }]
  if (r.kind === 'fill') return [{ value: '', label: 'Bitte wählen' }, ...r.targets.map((t) => ({ value: r.differs ? `fill:${t.id}` as const : 'fill' as const, label: `Ergänzen: ${andList(t.fields)}` })), ...own('zusätzlich '), { value: 'skip', label: 'Nichts ändern' }]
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
  if (r.kind === 'heading') return { className: 'badge gray', text: 'Spaltennamen' }
  if (r.kind === 'repeated' && r.createAs === undefined) return { className: 'badge gray', text: 'doppelt in der Datei' }
  if (answer !== '') return { className: 'badge gray', text: answer === 'skip' && r.kind === 'fill' ? 'bleibt unverändert' : 'wird ausgelassen' }
  if (r.asks) return { className: 'badge amber', text: 'Überschrift?' }
  if (r.kind === 'repeated') return { className: 'badge amber', text: 'gleicher Name' }
  return r.kind === 'similar' ? { className: 'badge amber', text: 'möglicher Doppeleintrag' } : r.differs ? { className: 'badge amber', text: 'weicht vom Verzeichnis ab' } : { className: 'badge amber', text: 'Angaben fehlen im Verzeichnis' }
}

// Für viele Zeilen auf einmal. Ein möglicher Doppeleintrag und eine abweichende Angabe bleiben immer eine einzelne Entscheidung.
export function answerAll(rows: readonly ContractorImportRow[], kind: 'new' | 'fill', answer: ContractorImportAnswer, answers: ImportChoices['answers']): ImportChoices['answers'] {
  const lines = rows.filter((r) => r.kind === kind && !r.differs && !r.asks).map((r) => String(r.line))
  // Neue Zeilen werden ohnehin angelegt: Dafür genügt es, das Auslassen zurückzunehmen
  if (kind === 'new' && answer === 'create') return Object.fromEntries(Object.entries(answers).filter(([line]) => !lines.includes(line)))
  return { ...answers, ...Object.fromEntries(lines.map((line) => [line, answer])) }
}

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
