// Eine Tabelle mit Rückfragen einlesen (#1024), ohne DOM: Antworten, Beschriftungen und Sätze, die Kosten und Zahlungen teilen. Was mit
// einer Zeile geschieht, entscheidet der Server (server/src/tableImport/).
import type { ImportAnswer, ImportDecisions, ImportQuestion, ImportRow, ImportSummary } from '../../shared/tableImport.ts'
import { fmtEuro } from './api'

type Answers = ImportDecisions<string>['answers']
type Question = ImportQuestion<string>
// Wie die Zeilen einer Art heißen: „Rechnung“ und „Gutschrift“ bei den Kosten
// `sum: false`: ohne Betrag, bei den Wohnungen
export type ImportWords = { credit: string; plain: string; heading: string; one: string; many: string; sum?: false }

export const NO_CHOICES: ImportDecisions<never> = { values: {}, answers: {} }
export const importForm = (file: File, choices: ImportDecisions<string>, token?: string): FormData => {
  const fd = new FormData()
  fd.append('table', file, file.name)
  fd.append('decisions', JSON.stringify(choices))
  if (token !== undefined) fd.append('token', token)
  return fd
}
// Mit anderen Spalten ist jede Zeile eine andere; die Antworten je Angabe gelten weiter, sie hängen am Text
export const withColumn = <C extends string>(choices: ImportDecisions<C>, preview: { columns: { target: C | null }[] }, index: number, target: C | null): ImportDecisions<C> =>
  ({ ...choices, answers: {}, columns: preview.columns.map((c, i) => (i === index ? target : c.target)) })
export const withHeader = (header: boolean): ImportDecisions<never> => ({ header, values: {}, answers: {} })
// Eine andere Antwort zur Tabelle macht aus der Zeile eine andere: Was vorher bestätigt war, wird neu gefragt. Auslassen bleibt.
export function withValue<C extends string>(choices: ImportDecisions<C>, id: string, value: string): ImportDecisions<C> {
  const { [id]: _before, ...others } = choices.values
  return { ...choices, values: value === '' ? others : { ...others, [id]: value }, answers: Object.fromEntries(Object.entries(choices.answers).filter(([, a]) => a === 'skip')) }
}

// ---------- Rückfragen zur Tabelle ----------

export function questionHint(q: Question): string {
  const where = q.rows === 1 ? `Zeile ${q.firstLine.toLocaleString('de-DE')}` : `${q.rows.toLocaleString('de-DE')} Zeilen, zuerst Zeile ${q.firstLine.toLocaleString('de-DE')}`
  return [`${where}.`, ...(q.suggestion ? [`Vorschlag: ${q.options.find((o) => o.value === q.suggestion)?.label ?? q.suggestion}.`] : []), ...(q.hint ? [q.hint] : [])].join(' ')
}
const openSuggestions = (questions: readonly Question[]) => questions.filter((q) => q.answer === null && q.suggestion !== null)
export const suggestionCount = (questions: readonly Question[]): number => openSuggestions(questions).length
export const withSuggestions = <C extends string>(choices: ImportDecisions<C>, questions: readonly Question[]): ImportDecisions<C> =>
  openSuggestions(questions).reduce((c, q) => withValue(c, q.id, q.suggestion ?? ''), choices)

// ---------- Je Zeile ----------

export type AnswerOption = { value: ImportAnswer | ''; label: string }
const asks = (r: ImportRow): boolean => r.kind === 'doubt' || r.kind === 'similar' || r.kind === 'repeated'
export function answerOptions(r: ImportRow, words: Pick<ImportWords, 'credit' | 'plain'> = { credit: '', plain: '' }): AnswerOption[] {
  if (r.kind === 'new') return [{ value: 'create', label: 'Einlesen' }, { value: 'skip', label: 'Auslassen' }]
  if (r.kind === 'existing') return [{ value: '', label: 'So lassen' }, { value: 'fill', label: 'Leeres ergänzen' }]
  if (!asks(r)) return []
  const more = r.kind === 'doubt' ? 'einlesen' : 'zusätzlich einlesen'
  return [{ value: '', label: 'Bitte wählen' }, ...(r.credit
    ? [{ value: 'credit' as const, label: `${words.credit} ${more}` }, { value: 'create' as const, label: `${words.plain} ${more}` }]
    : [{ value: 'create' as const, label: r.kind === 'doubt' ? 'Trotzdem einlesen' : 'Zusätzlich einlesen' }]), { value: 'skip', label: 'Auslassen' }]
}
export const answerValue = (r: ImportRow, answers: Answers): ImportAnswer | '' => {
  const given = answers[String(r.line)]
  const options = answerOptions(r)
  return given !== undefined && options.some((o) => o.value === given) ? given : options[0]?.value ?? ''
}
// Was ohnehin gilt, ist keine Antwort: Es wirkte sonst nach, wenn die Zeile später eine Rückfrage ist
export function withAnswer(answers: Answers, r: ImportRow, value: ImportAnswer | ''): Answers {
  const { [String(r.line)]: _before, ...others } = answers
  return value === '' || value === answerOptions(r)[0]?.value ? others : { ...others, [r.line]: value }
}
const waits = (r: ImportRow, answers: Answers): boolean => asks(r) && answerValue(r, answers) === ''
export const waitingRows = (rows: readonly ImportRow[], answers: Answers): number => rows.filter((r) => waits(r, answers)).length
export const skipWaiting = (rows: readonly ImportRow[], answers: Answers): Answers =>
  ({ ...answers, ...Object.fromEntries(rows.filter((r) => waits(r, answers)).map((r) => [r.line, 'skip' as const])) })
// Auch zusätzlich einlesen, aber nur, was vielleicht schon erfasst ist; ein Zweifel braucht jede Zeile einzeln
export const similarWaiting = (rows: readonly ImportRow[], answers: Answers): ImportRow[] => rows.filter((r) => r.kind === 'similar' && !r.credit && waits(r, answers))
export const takeSimilar = (rows: readonly ImportRow[], answers: Answers): Answers => ({ ...answers, ...Object.fromEntries(similarWaiting(rows, answers).map((r) => [r.line, 'create' as const])) })
// Ebenso Zeilen, die nur wegen 0 m² warten (#1615): Bei einer Reihe Stellplätze ohne Art ist die Antwort überall dieselbe
export const noAreaWaiting = (rows: readonly ImportRow[], answers: Answers): ImportRow[] => rows.filter((r) => r.noArea && waits(r, answers))
export const takeNoArea = (rows: readonly ImportRow[], answers: Answers): Answers => ({ ...answers, ...Object.fromEntries(noAreaWaiting(rows, answers).map((r) => [r.line, 'create' as const])) })

export function rowBadge(r: ImportRow, answer: ImportAnswer | '', words: Pick<ImportWords, 'heading'>): { className: string; text: string } {
  if (r.action === 'create') return { className: 'badge green', text: 'wird eingelesen' }
  if (r.action === 'fill') return { className: 'badge green', text: 'wird ergänzt' }
  if (r.kind === 'existing') return { className: 'badge gray', text: 'schon erfasst' }
  if (r.kind === 'rejected') return { className: 'badge red', text: 'abgelehnt' }
  if (r.kind === 'open') return { className: 'badge amber', text: 'Rückfrage oben offen' }
  if (r.kind === 'known') return { className: 'badge gray', text: 'schon erfasst' }
  if (r.kind === 'other') return { className: 'badge gray', text: 'anderes Objekt' }
  if (r.kind === 'heading') return { className: 'badge gray', text: words.heading }
  if (r.kind === 'left' || answer === 'skip') return { className: 'badge gray', text: 'wird ausgelassen' }
  return { className: 'badge amber', text: r.kind === 'similar' ? 'vielleicht schon erfasst' : r.kind === 'repeated' ? 'doppelt in der Datei?' : 'bitte prüfen' }
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`
export function importSummaryText({ total, create, fill, amountCents, undecided, left }: ImportSummary, words: Pick<ImportWords, 'one' | 'many' | 'sum'>): string {
  return [
    `Von ${count(total, 'Zeile', 'Zeilen')}: ${create === 0 ? (fill > 0 ? `keine neue ${words.one}` : 'bisher wird nichts eingelesen') : `${count(create, `${words.one} wird`, `${words.many} werden`)} eingelesen${words.sum === false ? '' : `, zusammen ${fmtEuro(amountCents)}`}`}.`,
    ...(fill > 0 ? [`${count(fill, 'vorhandene wird', 'vorhandene werden')} ergänzt.`] : []),
    ...(undecided > 0 ? [`${count(undecided, 'Zeile wartet', 'Zeilen warten')} auf Ihre Wahl.`] : []),
    ...(left > 0 ? [`${count(left, 'Zeile bleibt', 'Zeilen bleiben')} aus.`] : []),
    'Gespeichert wird erst mit „Einlesen“.',
  ].join(' ')
}
// Jede Zeile mit Befund, von den glatten die ersten `cap`
export function shownImportRows<R extends ImportRow>(rows: readonly R[], cap = 200): { rows: R[]; hidden: number } {
  let plain = 0
  const shown = rows.filter((r) => (r.kind !== 'new' && r.kind !== 'known') || r.notes.length > (r.kind === 'known' ? 1 : 0) || ++plain <= cap)
  return { rows: shown, hidden: rows.length - shown.length }
}
