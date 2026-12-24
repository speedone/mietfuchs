// Gemeinsames der Pläne für Kosten und Zahlungen (#1024): Rückfragen je Angabe, Zählung, Prüfmarke und die Antworten aus dem Formularfeld.
import crypto from 'node:crypto'
import type { ImportAnswer, ImportDecisions, ImportPreview, ImportQuestion, ImportRow } from '../../../shared/tableImport.ts'
import { filledCells } from './columns.ts'
import { fold, loose } from './tableText.ts'

// Eine Zeile, deren Wörter nur so heißen, ist eine Summe
export const TOTAL = /^(?:zwischen|gesamt)?summe$|^gesamt$|^total$|^uebertrag$/
type Answers = { answers: Record<string, ImportAnswer>; values: Record<string, string> }
export const answerOf = (d: Answers, line: number): ImportAnswer | undefined => (Object.hasOwn(d.answers, String(line)) ? d.answers[String(line)] : undefined)

type Ask<F extends string> = (field: F, text: string, line: number, options: ImportQuestion<F>['options'], more?: { suggestion?: string | null; hint?: string | null; id?: string }) => string | null
// `ask` ergibt die Antwort; ohne gültige Antwort `null`, die Rückfrage steht dann in der Vorschau
export function askBoard<F extends string>(decisions: Answers): { ask: Ask<F>; questions: () => ImportQuestion<F>[] } {
  const questions = new Map<string, ImportQuestion<F>>()
  const ask: Ask<F> = (field, text, line, options, more = {}) => {
    const id = more.id ?? `${field}:${fold(text).replace(/\s+/g, ' ').trim()}`
    const known = questions.get(id)
    if (known) known.rows++
    const given = Object.hasOwn(decisions.values, id) ? decisions.values[id] : undefined
    const q = known ?? { id, field, text, rows: 1, firstLine: line, options, suggestion: more.suggestion ?? null, hint: more.hint ?? null, answer: options.some((o) => o.value === given) ? given ?? null : null }
    questions.set(id, q)
    return q.answer
  }
  return { ask, questions: () => [...questions.values()] }
}

type Outcome = Pick<ImportPreview<string, string, ImportRow>, 'summary' | 'ready'>
export const noImport = (problem: string, total: number): Outcome & { problem: string; questions: []; rows: [] } =>
  ({ problem, questions: [], rows: [], summary: { total, create: 0, fill: 0, amountCents: 0, undecided: 0, left: 0, rejected: 0 }, ready: false })
// Abgelehnte Zeilen sperren nicht; eine offene Rückfrage oder Zeile schon
export function settled(rows: readonly ImportRow[], decisions: Answers, amountCents: number): Outcome {
  const create = rows.filter((r) => r.action === 'create').length
  const fill = rows.filter((r) => r.action === 'fill').length
  const undecided = rows.filter((r) => r.kind === 'open' || (r.action === null && ['doubt', 'similar', 'repeated'].includes(r.kind) && answerOf(decisions, r.line) !== 'skip')).length
  const rejected = rows.filter((r) => r.kind === 'rejected').length
  return { summary: { total: rows.length, create, fill, amountCents, undecided, rejected, left: rows.length - create - fill - undecided - rejected }, ready: create + fill > 0 && undecided === 0 }
}

export const importToken = (plan: Pick<ImportPreview<string, string, ImportRow>, 'columns' | 'questions' | 'rows'>, writes: unknown): string =>
  crypto.createHash('sha256').update(JSON.stringify([plan.columns.map((c) => c.target), plan.questions, plan.rows, writes])).digest('hex')

// Die Antworten aus dem Formularfeld `decisions` (JSON); `null`, wenn sie nicht lesbar sind.
export function decisionsOf<C extends string>(raw: unknown, known: readonly { id: C }[]): ImportDecisions<C> | null {
  if (raw === undefined || raw === '') return { values: {}, answers: {} }
  let v: unknown
  try { v = typeof raw === 'string' ? JSON.parse(raw) : null } catch { return null }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null
  const { header, columns, values, answers } = v as Record<string, unknown>
  const recordOf = (r: unknown, test: (x: unknown) => boolean): boolean => r !== null && typeof r === 'object' && !Array.isArray(r) && Object.values(r).every(test)
  if (header !== undefined && typeof header !== 'boolean') return null
  if (columns !== undefined && !(Array.isArray(columns) && columns.every((c) => c === null || known.some((x) => x.id === c)))) return null
  if (!recordOf(values, (x) => typeof x === 'string') || !recordOf(answers, (x) => x === 'create' || x === 'credit' || x === 'skip' || x === 'fill')) return null
  return { ...(header === undefined ? {} : { header }), ...(columns === undefined ? {} : { columns: columns as (C | null)[] }), values: values as Record<string, string>, answers: answers as Record<string, ImportAnswer> }
}

// ---------- Abschnitte je Objekt ----------

type NamedProperty = { id: string; name: string }
// Manche Tabelle stellt das Objekt als Überschrift über seine Zeilen („Haus B“, sonst leer). Ein bekannter Name gilt; steht einmal
// einer da, kann jede weitere Überschrift ein Objekt sein, das Mietfuchs nicht kennt: Dann wird gefragt.
export type Section = { property: NamedProperty } | { unknown: string } | null
export function propertySections(properties: readonly NamedProperty[], above: readonly (readonly string[])[], isOther: (title: string) => boolean): { current: () => Section; enter: (cells: readonly string[]) => boolean } {
  let section: Section = null
  const enter = (cells: readonly string[]): boolean => {
    const [title, ...rest] = filledCells(cells)
    if (title === undefined || rest.length > 0 || !/\p{L}/u.test(title)) return false
    const hits = properties.filter((p) => loose(p.name) !== '' && ` ${loose(title)} `.includes(` ${loose(p.name)} `))
    // „Hauptstr. 1“ steckt auch in „Hauptstr. 1 a“: Der längste Name gilt
    const longest = Math.max(...hits.map((p) => loose(p.name).length))
    const [hit, ...more] = hits.filter((p) => loose(p.name).length === longest)
    if (hit) section = more.length === 0 ? { property: hit } : { unknown: title }
    else if (section !== null && !isOther(title)) section = { unknown: title }
    else return false
    return true
  }
  for (const cells of above) enter(cells)
  return { current: () => section, enter }
}
