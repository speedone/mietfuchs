// Zählerstände aus einer Tabelle einlesen (#695): was das Seitenfenster aus der Vorschau des Servers macht, ohne
// DOM prüfbar. Welche Zeile eingelesen, übersprungen oder abgelehnt wird, entscheidet der Server
// (server/src/tableImport/readingImport.ts); hier stehen nur Antworten, Beschriftungen und Sätze.
import { tariffNumbers } from '../../shared/tariffs.ts'
import type { ReadingImportChoice, ReadingImportDecisions, ReadingImportNumberQuestion, ReadingImportRow, ReadingImportStatus, ReadingImportSummary } from './types'

// Die Wahl „Nicht einlesen“ im Auswahlfeld eines Zählers; der Server bekommt dafür die leere Kennung.
export const SKIP_METER = '__skip'

// Die Schreibweise mehrdeutiger Stände („123.456“): deutsch oder technisch, leer ohne Antwort.
export type NumberChoice = '' | 'german' | 'technical'

// Die Antworten für den Server: je Zähler der Tabelle die Wahl (ohne Wahl kein Eintrag), dazu die bestätigten Zeilen
// und, wenn gewählt, die Schreibweise der Zahlen.
// Antworten zu Zählern und Zeilen, die die Vorschau nicht (mehr) nennt, gehen nicht mit.
export function readingDecisionsOf(
  choices: readonly Pick<ReadingImportChoice, 'key'>[], rows: readonly Pick<ReadingImportRow, 'line'>[],
  answers: Readonly<Record<string, string>>, confirmed: readonly number[], numbers: NumberChoice = '',
): ReadingImportDecisions {
  const meters: Record<string, string> = {}
  for (const c of choices) {
    const a = answers[c.key]
    if (a !== undefined && a !== '') meters[c.key] = a === SKIP_METER ? '' : a
  }
  const lines = new Set(rows.map((r) => r.line))
  return { meters, confirmed: confirmed.filter((l) => lines.has(l)).sort((a, b) => a - b), ...(numbers === '' ? {} : { numbers }) }
}

// Das Kennzeichen einer Zeile: Farbe und Wort, nie die Farbe allein.
export const STATUS_BADGE: Record<ReadingImportStatus, { className: string; text: string }> = {
  new: { className: 'badge green', text: 'wird eingelesen' },
  question: { className: 'badge amber', text: 'Rückfrage' },
  choose: { className: 'badge amber', text: 'Zähler wählen' },
  ambiguous: { className: 'badge amber', text: 'Schreibweise wählen' },
  skipped: { className: 'badge gray', text: 'nicht einlesen' },
  duplicate: { className: 'badge gray', text: 'schon erfasst' },
  rejected: { className: 'badge red', text: 'abgelehnt' },
}

const rowsText = (n: number): string => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Zeile' : 'Zeilen'}`
const readingsText = (n: number): string => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Zählerstand' : 'Zählerstände'}`

// Der Satz über der Vorschau: was „Einlesen“ täte, und was mit den übrigen Zeilen ist.
export function readingPreviewText(s: ReadingImportSummary): string {
  const rest = [
    s.duplicates > 0 ? `${rowsText(s.duplicates)} ${s.duplicates === 1 ? 'ist' : 'sind'} schon erfasst und ${s.duplicates === 1 ? 'wird' : 'werden'} übersprungen` : '',
    s.rejected > 0 ? `${rowsText(s.rejected)} ${s.rejected === 1 ? 'wird' : 'werden'} abgelehnt` : '',
    s.skipped > 0 ? `${rowsText(s.skipped)} ${s.skipped === 1 ? 'lassen' : 'lassen'} Sie aus` : '',
  ].filter((p) => p !== '')
  const head = s.write > 0
    ? `${readingsText(s.write)} ${s.write === 1 ? 'wird' : 'werden'} eingelesen (von ${rowsText(s.total)})`
    : `Von ${rowsText(s.total)} wird nichts eingelesen`
  return `${head}${rest.length > 0 ? `; ${rest.join(', ')}` : ''}. Gespeichert wird erst mit „Einlesen“.`
}

// Was noch fehlt oder liegen bleibt, als Sätze unter der Vorschau.
export function readingOpenText(s: ReadingImportSummary): string[] {
  return [
    s.ambiguous > 0 ? `Bitte wählen Sie zuerst oben, wie die Datei Zahlen schreibt; ${rowsText(s.ambiguous)} ${s.ambiguous === 1 ? 'lässt' : 'lassen'} sich sonst auf zwei Arten lesen.` : '',
    s.open > 0 ? `Bitte wählen Sie zuerst oben den Zähler für ${rowsText(s.open)}.` : '',
    s.unconfirmed > 0 ? `${rowsText(s.unconfirmed)} mit Rückfrage ${s.unconfirmed === 1 ? 'wird' : 'werden'} nur eingelesen, wenn Sie „Trotzdem einlesen“ anhaken.` : '',
    s.open === 0 && s.ambiguous === 0 && s.write === 0 && s.unconfirmed === 0 ? 'In dieser Tabelle ist nichts einzulesen.' : '',
  ].filter((p) => p !== '')
}

// Die Mitteilung nach dem Einlesen, mit dem Rückweg.
export const readingDoneText = (written: number): string =>
  `${readingsText(written)} eingelesen. Im Verlauf (Einstellungen, Reiter „Verlauf“) nehmen Sie das Einlesen mit „Rückgängig …“ in einem Schritt zurück.`

// Welche Zeilen die Vorschau zeigt: jede mit Befund, von den glatten die ersten `cap`. Der Rest wird gezählt.
export function shownRows<R extends Pick<ReadingImportRow, 'status'>>(rows: readonly R[], cap = 200): { rows: R[]; hidden: number } {
  let plain = 0
  const shown = rows.filter((r) => r.status !== 'new' || ++plain <= cap)
  return { rows: shown, hidden: rows.length - shown.length }
}

export const linesText = (lines: readonly number[]): string =>
  lines.length === 1 ? `Zeile ${lines[0]}` : `Zeilen ${lines.slice(0, 8).join(', ')}${lines.length > 8 ? ` und ${lines.length - 8} weitere` : ''}`

// Eine Zahl in deutscher Schreibweise ohne Tausenderpunkt: „123456“ neben „123,456“ liest sich nicht wie dieselbe Zahl.
const plainNumber = (n: number): string => n.toLocaleString('de-DE', { useGrouping: false, maximumFractionDigits: 20 })

// Der Stand einer Zeile, wie Mietfuchs ihn gelesen hat: deutsch geschrieben und mit der Einheit des Zählers. Weicht
// das vom Text der Datei ab, steht beides da („123,456 m³ (Datei: 123.456)“), damit ein falsch gelesener Stand in der
// Vorschau auffällt. Ohne gelesenen Wert der Text der Datei. Eine Zeile, die die KI auf einem Bild gelesen hat
// (`sourceRead`, #896), hat keinen Text der Datei; dann heißt es „von der KI gelesen“.
export function standText(row: Pick<ReadingImportRow, 'value' | 'valueText' | 'sourceRead'>, unit: string | undefined): string {
  const raw = row.valueText.trim()
  if (row.value === undefined) return raw || '-'
  const read = plainNumber(row.value)
  return `${read}${unit ? ` ${unit}` : ''}${read === raw ? '' : ` (${row.sourceRead ? 'von der KI gelesen' : 'Datei'}: ${raw})`}`
}

// Dieselbe Zelle in Zeilen. Bei zwei Tarifen (#1023): die Summe, beide Stände und, wenn er anders aussieht, der Text der
// Datei; in einer Zeile wäre die Spalte zu breit für das Fenster.
export function standLines(row: Pick<ReadingImportRow, 'value' | 'valueText' | 'sourceRead' | 'lowValue' | 'lowText'>, unit: string | undefined): string[] {
  if (row.lowText === undefined) return [standText(row, unit)]
  const raw = `HT ${row.valueText.trim() || '-'}, NT ${row.lowText.trim()}`
  const both = row.value === undefined ? null : tariffNumbers({ value: row.value, lowValue: row.lowValue })
  if (row.value === undefined || both === null) return [raw]
  const read = `HT ${plainNumber(both.high)}, NT ${plainNumber(both.low)}`
  return [`${plainNumber(row.value)}${unit ? ` ${unit}` : ''}`, read, ...(read === raw ? [] : [`${row.sourceRead ? 'von der KI gelesen' : 'Datei'}: ${raw}`])]
}

// Die Spalte mit der Zeile einer per KI gelesenen Liste (#896) heißt nach ihrer Herkunft: Text der Datei (Seite mit
// Text) oder die Zeile, wie die KI sie auf einem Bild gelesen hat.
export function sourceColumnLabel(rows: readonly Pick<ReadingImportRow, 'sourceText' | 'sourceRead'>[]): string {
  const read = rows.some((r) => r.sourceText !== undefined && r.sourceRead)
  const text = rows.some((r) => r.sourceText !== undefined && !r.sourceRead)
  return read && text ? 'Text aus der Datei oder von der KI gelesene Zeile' : read ? 'Von der KI gelesene Zeile' : 'Text aus der Datei'
}
export const DATE_NOT_IN_LINE = 'steht nicht in der Zeile, wohl aus dem Kopf der Liste'
// Das Datum steht nicht in der gelesenen Zeile: Die KI hat es aus der Kopfzeile der Liste übernommen (so verlangt es
// der Prompt). Das ist oft richtig, aber nicht geprüft; die Vorschau sagt es deshalb.
export const dateNotInLine = (row: Pick<ReadingImportRow, 'dateText' | 'sourceText'>): boolean =>
  row.sourceText !== undefined && row.dateText.trim() !== '' && !row.sourceText.includes(row.dateText.trim())

// Die beiden Lesarten eines mehrdeutigen Stands als Einträge des Auswahlfelds, die mit Nachkommastellen zuerst.
export function numberOptions(q: Pick<ReadingImportNumberQuestion, 'example' | 'german' | 'technical'>): { value: 'german' | 'technical'; label: string }[] {
  const mark = q.example.includes('.') ? 'Punkt' : 'Komma'
  const decimal: 'german' | 'technical' = q.example.includes('.') ? 'technical' : 'german'
  const thousands: 'german' | 'technical' = decimal === 'german' ? 'technical' : 'german'
  return [
    { value: decimal, label: `${plainNumber(q[decimal])} (${mark} vor den Nachkommastellen)` },
    { value: thousands, label: `${plainNumber(q[thousands])} (${mark} trennt Tausender)` },
  ]
}

export const numberQuestionHint = (q: Pick<ReadingImportNumberQuestion, 'lines' | 'conflict'>): string =>
  `${q.conflict ? 'Die Spalte enthält Stände in beiden Schreibweisen.' : 'Kein anderer Stand der Spalte entscheidet es.'} Betrifft ${linesText(q.lines)}; die Wahl gilt für alle Stände dieser Art in der Datei.`
