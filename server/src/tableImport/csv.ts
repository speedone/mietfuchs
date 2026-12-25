// Eine Tabelle als CSV lesen (#695): rein, Datei hinein, Kopfzeile und Zeilen heraus. Bewusst nur CSV, denn dafür
// braucht es keine weitere Abhängigkeit; jedes Tabellenprogramm speichert es. Gelesen wird, was diese Programme
// wirklich schreiben: Trennzeichen Semikolon (deutsche Einstellung), Komma oder Tabulator, Anführungszeichen um Zellen
// mit Trennzeichen oder Umbruch (verdoppelt als Zeichen), Zeilenenden von Windows, ein Byte-Order-Mark am Anfang.
// Die Kodierung errät derselbe Baustein wie beim Kontoauszug (`decodeText` in bank/text.ts): gültiges UTF-8 gilt,
// sonst Windows-1252, wie es deutsche Tabellenprogramme lange geschrieben haben; dazu UTF-16 mit Marke („Unicode-Text“).

import { decodeText } from '../bank/text.ts'

// Zehn Jahre Monatsstände von 40 Zählern sind 4.800 Zeilen und rund 200 KB.
export const MAX_TABLE_BYTES = 2 * 1024 * 1024
export const MAX_TABLE_ROWS = 5000

// `line`: die Zeile, wie das Tabellenprogramm sie zählt (die Kopfzeile ist 1), damit eine Ablehnung sie nennen kann.
export type CsvRow = { line: number; cells: string[] }
// `headerLine`: wo die erste gefüllte Zeile steht, falls sie keine Kopfzeile ist (contractorImport.ts).
export type CsvTable = { header: string[]; rows: CsvRow[]; headerLine?: number }
export type CsvRead = { table: CsvTable } | { problem: string }

const NOT_CSV = 'Die Datei ist keine CSV-Datei. Speichern Sie die Tabelle in Ihrem Tabellenprogramm über „Speichern unter“ als CSV und wählen Sie diese Datei.'

function textOf(data: Buffer): string | null {
  if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data.subarray(2))
  if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data.subarray(2))
  // Ein Nullbyte steht in keiner Textdatei; so beginnt auch jede Arbeitsmappe (ein ZIP-Archiv).
  if (data.includes(0)) return null
  return decodeText(data).replace(/^﻿/, '')
}

// Das Trennzeichen, das in der Kopfzeile außerhalb von Anführungszeichen am häufigsten steht; bei Gleichstand das
// Semikolon. Ein Komma in „1234,5“ entscheidet so nichts, solange die Kopfzeile Semikolons trägt.
function delimiterOf(text: string): string {
  const counts = new Map<string, number>([[';', 0], [',', 0], ['\t', 0]])
  let quoted = false
  for (const ch of text) {
    if (ch === '"') quoted = !quoted
    else if (!quoted && (ch === '\n' || ch === '\r')) break
    else if (!quoted && counts.has(ch)) counts.set(ch, (counts.get(ch) ?? 0) + 1)
  }
  let best = ';'
  for (const [ch, n] of counts) if (n > (counts.get(best) ?? 0)) best = ch
  return best
}

// Alle Datensätze. Ein Anführungszeichen öffnet eine Zelle nur an ihrem Anfang; mitten im Text ist es ein Zeichen
// (`Zähler 3/4"`), wie die Tabellenprogramme es lesen. Bleibt eine Zelle bis zum Ende offen, wäre der Rest der Datei
// still ihr Inhalt; dann nennt `openAt` den Datensatz, in dem sie beginnt (Durchsicht #695).
function recordsOf(text: string, delimiter: string): { records: string[][] } | { openAt: number } {
  const records: string[][] = []
  let record: string[] = []
  let cell = ''
  let quoted = false
  let wasQuoted = false
  let openedIn = 0
  const endCell = () => {
    record.push(wasQuoted ? cell : cell.trim())
    cell = ''
    wasQuoted = false
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (ch === '"' && cell.trim() === '' && !wasQuoted) {
      cell = ''
      openedIn = records.length
      quoted = true
      wasQuoted = true
    } else if (ch === delimiter) endCell()
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      endCell()
      records.push(record)
      record = []
    } else if (!wasQuoted || ch?.trim() !== '') cell += ch
  }
  if (quoted) return { openAt: openedIn }
  if (cell !== '' || wasQuoted || record.length > 0) {
    endCell()
    records.push(record)
  }
  return { records: records.map((r) => r.map((c) => c.trim())) }
}

// `isHeader`: erkennt eine Kopfzeile; steht darüber eine Titelzeile ohne (oder mit anderem) Trennzeichen, entscheidet die
// Kopfzeile. `split`: wie sich eine zu große Tabelle aufteilen lässt.
// `within`: in wie vielen Zeilen vom Anfang; die Bank stellt mitunter ein Dutzend Zeilen davor (#1018)
export type CsvOptions = { isHeader?: (cells: readonly string[]) => boolean; split?: string; within?: number }
const HEADER_WITHIN = 10
function delimiterByHeader(text: string, isHeader: (cells: readonly string[]) => boolean, within: number): string | null {
  const start = text.split(/\r\n|\r|\n/, within)
  let best: { delimiter: string; cells: number } | null = null
  for (const line of start) {
    for (const delimiter of [';', ',', '\t']) {
      const read = recordsOf(line, delimiter)
      const cells = 'records' in read ? read.records[0] ?? [] : []
      if (cells.length > (best?.cells ?? 1) && isHeader(cells)) best = { delimiter, cells: cells.length }
    }
    if (best) return best.delimiter
  }
  return null
}

export function readCsv(data: Buffer, { isHeader, split = 'zum Beispiel je Jahr', within = HEADER_WITHIN }: CsvOptions = {}): CsvRead {
  if (data.length > MAX_TABLE_BYTES) return { problem: `Die Datei ist zu groß für eine Tabelle; höchstens ${MAX_TABLE_BYTES / 1024 / 1024} MB sind möglich. Bitte teilen Sie die Tabelle auf, ${split}.` }
  const text = textOf(data)
  if (text === null) return { problem: NOT_CSV }
  // Eine Zeile „sep=;“ am Anfang nennt dem Tabellenprogramm das Trennzeichen; es zeigt sie nicht und zählt sie nicht.
  const sep = /^sep=(.)\r?\n?/i.exec(text)
  const body = sep ? text.slice(sep[0].length) : text
  const read = recordsOf(body, sep?.[1] ?? (isHeader ? delimiterByHeader(body, isHeader, within) : null) ?? delimiterOf(body))
  if ('openAt' in read) {
    return { problem: `In Zeile ${read.openAt + 1} öffnet ein Anführungszeichen eine Zelle, die bis zum Ende der Datei nicht geschlossen wird. Bitte schließen Sie es oder entfernen Sie es und laden Sie die Datei erneut.` }
  }
  const records = read.records
  // Leere Zeilen zählen mit (das Tabellenprogramm zählt sie auch), tragen aber nichts.
  const filled = records.map((cells, i) => ({ line: i + 1, cells })).filter((r) => r.cells.some((c) => c !== ''))
  const [head, ...rows] = filled
  if (!head) return { problem: 'Die Datei ist leer.' }
  if (rows.length > MAX_TABLE_ROWS) return { problem: `Die Tabelle hat mehr als ${MAX_TABLE_ROWS.toLocaleString('de-DE')} Zeilen. Bitte teilen Sie sie auf, ${split}.` }
  return { table: { header: head.cells, rows, headerLine: head.line } }
}

// Eine Zelle für die Vorlage: in Anführungszeichen, wenn sie Trennzeichen, Anführungszeichen oder Umbruch trägt.
const csvCell = (v: string): string => (/[";\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)

// Eine Vorlage zum Herunterladen: Semikolon und Byte-Order-Mark, damit ein deutsches Tabellenprogramm sie beim
// Doppelklick in Spalten und mit Umlauten öffnet; Zeilenenden von Windows.
export const csvTemplate = (rows: readonly (readonly string[])[]): string =>
  `﻿${rows.map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`
