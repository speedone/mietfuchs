// Zählerstände aus einer Tabelle einlesen (#695): planen gegen den Bestand eines Objekts. Tabelle, Bestand und
// Antworten hinein, je Zeile ein Befund und die Schreibvorgänge heraus; geschrieben wird hier nichts. Die Route plant
// beim Ausführen in der Schreibschlange neu und vergleicht die Prüfmarke, wie beim Kontoauszug (bank/importPlan.ts).
//
// Grundsätze:
// - **Nie raten.** Ein Zähler gilt nur als erkannt, wenn genau einer passt: über die Zählernummer, ohne Nummer über
//   Name und Wohnung. Alles andere ist eine Rückfrage mit Auswahl. Trifft die Nummer, nennt die Datei aber einen
//   anderen Namen oder eine andere Wohnung, braucht die Zeile die Bestätigung.
// - **Kein Stand wird still anders gelesen, als er gemeint ist.** „123.456“ und „1,234“ lassen sich auf zwei Arten
//   lesen; entscheiden die übrigen Werte der Spalte die Schreibweise nicht, fragt die Vorschau. Eine Zeile mit mehr
//   Zellen als die Kopfzeile wird abgelehnt (ein Komma im Stand einer mit Komma getrennten Datei).
// - **Dieselben Prüfungen wie das Fenster der Ablesung**: Zahl und Datum liest derselbe Leser wie die Formulare
//   (shared/numbers.ts), die Rückfrage zu Rücklauf und Zukunft stellt dieselbe Funktion (shared/readingQuestion.ts),
//   und was der Wächter beim Speichern ablehnte, lehnt `refusal` schon in der Vorschau ab.
// - **Eine Zeile mit Rückfrage wird nur mit Bestätigung eingelesen**, eine abgelehnte nie.
// - **Abgeschlossene Zeiträume bleiben unberührt**: Eine Zeile mit Datum in einem abgeschlossenen Zeitraum wird
//   abgelehnt.
// - **Ein Zählerwechsel kommt nicht aus der Tabelle.** Er braucht den Endstand des alten Geräts und gehört ins Fenster
//   der Ablesung; die Rückfrage zum Rücklauf nennt den Weg.

import crypto from 'node:crypto'
import { germanDate } from '../../../shared/law/register.ts'
import { ambiguousNumber, numberStyleEvidence, parseAmbiguousNumber, parseNumberDe, type NumberStyle } from '../../../shared/numbers.ts'
import { readingQuestionLines, type ReadingNeighbor } from '../../../shared/readingQuestion.ts'
import type {
  Meter, Reading, ReadingImportChoice, ReadingImportDecisions, ReadingImportNumberQuestion, ReadingImportPreview, ReadingImportRow,
  ReadingImportSummary,
} from '../../../shared/types.ts'
import type { CsvTable } from './csv.ts'
import { columnsOf as columnsOfNames, loose, parseDay, plain, type ColumnsOf } from './tableText.ts'

export { parseDay }

// Die Spalten der Vorlage. Erkannt wird eine Spalte an ihrem Namen ohne Groß und Klein, Umlaute auch umschrieben,
// eine Einheit in Klammern dahinter zählt nicht („Stand (m³)“); die Reihenfolge ist frei, weitere Spalten werden
// übergangen. Passen zwei Spalten auf dieselbe Angabe, wird die Datei abgelehnt statt eine davon zu wählen.
export const READING_COLUMNS = ['Zählernummer', 'Zähler', 'Wohnung', 'Datum', 'Stand'] as const
export const READING_TEMPLATE: readonly (readonly string[])[] = [
  READING_COLUMNS,
  ['12345678', 'Kaltwasser', 'EG links', '31.12.2025', '1.234,5'],
]
type Column = 'number' | 'name' | 'unit' | 'date' | 'value' | 'source' | 'read' | 'check'
// `source`: die Zeile einer Ableseliste aus dem Text der Datei (#896, extractReadingList.ts), `read`: die Zeile, wie die
// KI sie auf einem Bild gelesen hat. Sie entscheiden nichts; die Vorschau zeigt sie neben dem gelesenen Wert. Nicht in
// der Vorlage. `check`: eine Rückfrage der Gegenprüfung (mehrere Zahlen in der Zeile, die der Stand sein können); sie
// macht eine sonst neue Zeile zur Rückfrage, eingelesen nur mit „Trotzdem einlesen“.
const COLUMN_NAMES: Record<Column, readonly string[]> = {
  number: ['zaehlernummer', 'zaehlernr', 'nummer', 'geraetenummer'],
  name: ['zaehler', 'zaehlername', 'name', 'bezeichnung'],
  unit: ['wohnung', 'einheit'],
  date: ['datum', 'ablesedatum', 'abgelesenam'],
  value: ['stand', 'zaehlerstand', 'wert'],
  source: ['textausderdatei'],
  read: ['vonderkigelesenezeile'],
  check: ['hinweisderpruefung'],
}
const COLUMN_WHAT: Record<Column, string> = {
  number: 'die Zählernummer', name: 'den Zähler', unit: 'die Wohnung', date: 'das Datum', value: 'den Zählerstand',
  source: 'den Text aus der Datei',
  read: 'die von der KI gelesene Zeile',
  check: 'den Hinweis der Prüfung',
}

// Eine Zählernummer: nur Groß und Klein und Leerraum zählen nicht („x1“ trifft „X 1“). Jedes andere Zeichen gehört
// zur Nummer, auch führende Nullen und Bindestriche, sonst träfe „1-23“ den Zähler „12-3“, und der Stand landete am
// falschen Zähler.
const numberKey = (s: string): string => s.toLowerCase().replace(/\s+/g, '')
// Nennt eine der beiden Angaben nur einen Teil der anderen („Kaltwasser“ zu „Kaltwasser EG links“), widersprechen sie
// sich nicht; verglichen werden ganze Wörter.
function sameWords(a: string, b: string): boolean {
  const x = loose(a).split(' ')
  const y = loose(b).split(' ')
  return x.every((w) => y.includes(w)) || y.every((w) => x.includes(w))
}

type Columns = ColumnsOf<Column>
const columnsOf = (header: readonly string[]): Columns => columnsOfNames(header, COLUMN_NAMES)
const enough = (c: Columns['found']): boolean => c.date !== undefined && c.value !== undefined && (c.number !== undefined || c.name !== undefined)

const COLUMN_LIST = READING_COLUMNS.join(', ')
const HEADER_HELP = `Die erste Zeile der Tabelle nennt die Spalten: ${COLUMN_LIST}. Eine Vorlage laden Sie im Fenster „Zählerstände einlesen“ herunter.`

// Was der Tabelle als Ganzes fehlt, als Satz; `null`, wenn die Spalten reichen.
export function readingTableProblem(table: CsvTable): string | null {
  const { found, twice } = columnsOf(table.header)
  const [dup] = twice
  if (dup) return `Die Spalten „${dup.first}“ und „${dup.second}“ nennen beide ${COLUMN_WHAT[dup.column]}. Bitte lassen Sie nur eine davon in der Tabelle, sonst wüsste Mietfuchs nicht, welche gilt.`
  if (!enough(found)) {
    // Steht die Kopfzeile weiter unten (eine Überschrift darüber), sagt es die Meldung, statt eine Spalte zu vermissen.
    const below = table.rows.slice(0, 20).find((r) => enough(columnsOf(r.cells).found))
    if (below) return `Die Spaltennamen stehen in Zeile ${below.line}. Die erste Zeile der Tabelle muss die Spaltennamen tragen; bitte löschen Sie die Zeilen darüber.`
    if (Object.keys(found).length === 0) return `In der ersten Zeile stehen keine Spaltennamen. Die erste Zeile der Tabelle muss die Spaltennamen tragen: ${COLUMN_LIST}. Eine Vorlage laden Sie im Fenster „Zählerstände einlesen“ herunter.`
  }
  if (found.date === undefined) return `Der Tabelle fehlt die Spalte „Datum“. ${HEADER_HELP}`
  if (found.value === undefined) return `Der Tabelle fehlt die Spalte „Stand“. ${HEADER_HELP}`
  if (found.number === undefined && found.name === undefined) return `Der Tabelle fehlt eine Spalte für den Zähler („Zählernummer“ oder „Zähler“). ${HEADER_HELP}`
  if (table.rows.length === 0) return 'Die Tabelle enthält nur die Kopfzeile und keine Zählerstände.'
  return null
}

export type ReadingImportStock = {
  meters: readonly Pick<Meter, 'id' | 'name' | 'unitId' | 'type' | 'meterNumber' | 'unit'>[]
  units: readonly { id: string; name: string }[]
  readings: readonly Pick<Reading, 'meterId' | 'date' | 'value' | 'replacement' | 'oldEndValue'>[]
}
export type ReadingImportChecks = {
  today: string
  // Die Bezeichnung des abgeschlossenen Zeitraums, in den der Tag fällt, sonst `null`.
  closedAt: (day: string) => string | null
  // Die Heizperiode einer abgeschlossenen getrennten Heizkostenabrechnung, in der der Stand dieses Zählers an diesem Tag
  // zählt (tableImport/heatingClosed.ts), sonst `null`.
  heatingClosedAt: (meterId: string, day: string) => string | null
  // Was der Wächter beim Speichern ablehnte (db/repository.ts, `readingRefusal`), als Satz; sonst `null`.
  refusal: (reading: { meterId: string; date: string; value: number }) => Promise<string | null>
}
export type ReadingWrite = { meterId: string; date: string; value: number }
export type ReadingImportPlan = Omit<ReadingImportPreview, 'token'> & { writes: ReadingWrite[] }

const numberText = (n: number): string => n.toLocaleString('de-DE', { maximumFractionDigits: 20 })
// Ohne Tausenderpunkt: „123456“ neben „123,456“ liest sich nicht wie dieselbe Zahl.
const plainNumber = (n: number): string => n.toLocaleString('de-DE', { useGrouping: false, maximumFractionDigits: 20 })
const HOUSE = new Set(['haus', 'hauptzaehler', 'haushauptzaehler', 'objekt'])

export const NO_DECISIONS: ReadingImportDecisions = { meters: {}, confirmed: [] }

export async function planReadingImport(
  table: CsvTable, stock: ReadingImportStock, decisions: ReadingImportDecisions, checks: ReadingImportChecks,
): Promise<ReadingImportPlan> {
  const columns = columnsOf(table.header).found
  const cell = (cells: readonly string[], column: Column): string => {
    const at = columns[column]
    return at === undefined ? '' : cells[at] ?? ''
  }
  const unitName = new Map(stock.units.map((u) => [u.id, u.name]))
  const meterById = new Map(stock.meters.map((m) => [m.id, m]))
  const labelOf = (m: ReadingImportStock['meters'][number]): string =>
    `${m.name} (${m.unitId === null ? 'Haus' : unitName.get(m.unitId) ?? '?'}${m.meterNumber ? `, Nr. ${m.meterNumber}` : ''})`
  const confirmed = new Set(decisions.confirmed)

  // Die Schreibweise der Zahlen: was die eindeutigen Werte der Spalte beweisen. Beweisen sie nichts oder beides,
  // gilt für die mehrdeutigen Werte die Antwort des Vermieters, ohne Antwort bleiben sie offen.
  const evidence = new Set<NumberStyle>()
  for (const { cells } of table.rows) {
    const style = numberStyleEvidence(cell(cells, 'value'))
    if (style) evidence.add(style)
  }
  const proven: NumberStyle | null = evidence.size === 1 ? [...evidence][0] ?? null : null
  const style: NumberStyle | null = proven ?? decisions.numbers ?? null
  let numberQuestion: ReadingImportNumberQuestion | undefined

  // Schritt 1: je Zeile den Zähler finden. Ergebnis: ein Zähler, eine Wahl (mit Kandidaten) oder nichts erkennbar.
  const choices = new Map<string, ReadingImportChoice>()
  type Found = { meterId: string; mismatch?: string } | { choiceKey: string } | { skipped: true } | { problem: string }
  const findMeter = (number: string, name: string, unit: string, line: number): Found => {
    if (number === '' && name === '') return { problem: 'Der Zähler fehlt: Weder Zählernummer noch Name sind angegeben.' }
    const byName = (): typeof stock.meters[number][] => {
      if (name === '') return []
      const named = stock.meters.filter((m) => loose(m.name) === loose(name))
      if (unit === '') return named
      return named.filter((m) => (m.unitId === null ? HOUSE.has(plain(unit)) : loose(unitName.get(m.unitId) ?? '') === loose(unit)))
    }
    let matches: typeof stock.meters[number][]
    let reason: string
    if (number !== '') {
      matches = stock.meters.filter((m) => m.meterNumber !== undefined && numberKey(m.meterNumber) !== '' && numberKey(m.meterNumber) === numberKey(number))
      const [only, ...more] = matches
      if (only && more.length === 0) {
        // Die Nummer entscheidet, aber nicht stumm gegen die übrigen Angaben der Zeile.
        const nameFits = name === '' || sameWords(name, only.name)
        const unitFits = unit === '' || (only.unitId === null ? HOUSE.has(plain(unit)) : sameWords(unit, unitName.get(only.unitId) ?? ''))
        return nameFits && unitFits
          ? { meterId: only.id }
          : { meterId: only.id, mismatch: `Die Zählernummer ${number} gehört zu „${labelOf(only)}“, die Datei nennt „${[name, unit].filter((p) => p !== '').join(' · ')}“.` }
      }
      reason = matches.length > 1 ? `Die Zählernummer ${number} tragen mehrere Zähler.` : `Die Zählernummer ${number} trägt kein Zähler dieses Objekts.`
      // Kennt der Bestand die Nummer nicht, wird nicht über den Namen geraten; die Zähler gleichen Namens stehen zur Wahl.
      if (matches.length === 0) matches = byName()
    } else {
      matches = byName()
      const [only, ...more] = matches
      if (only && more.length === 0) return { meterId: only.id }
      const what = `„${name}“${unit === '' ? '' : ` in „${unit}“`}`
      reason = matches.length > 1 ? `Mehrere Zähler heißen ${what}.` : `Einen Zähler ${what} gibt es in diesem Objekt nicht.`
    }
    const key = [numberKey(number), loose(name), loose(unit)].join('|')
    const text = [number === '' ? '' : `Nr. ${number}`, name, unit].filter((p) => p !== '').join(' · ')
    const known = choices.get(key)
    const candidates = known?.candidates ?? (matches.length > 0 ? matches : stock.meters).map((m) => m.id)
    if (known) known.lines.push(line)
    else choices.set(key, { key, text, reason, candidates, lines: [line] })
    const answer = decisions.meters[key]
    if (answer === '') return { skipped: true }
    // Nur ein Zähler aus der Auswahl (Durchsicht 2, K6): Eine Antwort von außerhalb hat niemand so gesehen.
    if (answer !== undefined && candidates.includes(answer)) return { meterId: answer }
    return { choiceKey: key }
  }

  // Schritt 2: je Zeile lesen und prüfen. Vorhandene Stände je Zähler und Tag, dazu die schon angenommenen Zeilen.
  const stockAt = new Map<string, number[]>()
  for (const r of stock.readings) stockAt.set(`${r.meterId}|${r.date}`, [...(stockAt.get(`${r.meterId}|${r.date}`) ?? []), r.value])
  // Ein Zählerwechsel an einem Tag trägt zwei Stände, den Endstand des alten und den Anfangsstand des neuen Zählers
  // (Durchsicht 2, K5); ein dritter kommt nicht aus der Tabelle.
  const replacementAt = new Map<string, { oldEnd: number | null; start: number }>()
  for (const r of stock.readings) if (r.replacement === true) replacementAt.set(`${r.meterId}|${r.date}`, { oldEnd: r.oldEndValue ?? null, start: r.value })
  const fileAt = new Map<string, { line: number; value: number }>()
  const mismatches = new Map<number, string>()
  const checkHints = new Map<number, string>()
  const rows: ReadingImportRow[] = []
  for (const { line, cells } of table.rows) {
    const number = cell(cells, 'number')
    const name = cell(cells, 'name')
    const unit = cell(cells, 'unit')
    const source = cell(cells, 'source')
    const read = source === '' ? cell(cells, 'read') : ''
    const base: ReadingImportRow = {
      line,
      meterText: [number === '' ? '' : `Nr. ${number}`, name, unit].filter((p) => p !== '').join(' · '),
      dateText: cell(cells, 'date'),
      valueText: cell(cells, 'value'),
      status: 'rejected',
      ...(source !== '' ? { sourceText: source } : read !== '' ? { sourceText: read, sourceRead: true as const } : {}),
    }
    const reject = (reason: string, more: Partial<ReadingImportRow> = {}) => rows.push({ ...base, ...more, status: 'rejected', message: `Zeile ${line}: ${reason}` })
    // Mehr gefüllte Zellen, als die Kopfzeile Spalten hat: Die Zeile ist verrutscht, meist durch ein Komma im Stand
    // einer mit Komma getrennten Datei („1234,5“ wären zwei Zellen, gelesen würde 1234).
    if (cells.slice(table.header.length).some((c) => c !== '')) {
      rows.push({ ...base, status: 'rejected', message: `Zeile ${line} hat mehr Spalten als die Kopfzeile; steht ein Komma im Stand, setzen Sie den Wert in Anführungszeichen oder speichern Sie die Tabelle mit Semikolon.` })
      continue
    }
    const meter = findMeter(number, name, unit, line)
    if ('problem' in meter) { reject(meter.problem); continue }
    const parsed = parseDay(base.dateText)
    if ('problem' in parsed) { reject(parsed.problem); continue }
    const date = parsed.day
    if (base.valueText === '') { reject('Der Zählerstand fehlt.'); continue }
    let value: number | null
    // Ein negativer Stand ist in jeder Schreibweise abgelehnt; nach ihr zu fragen hieße, ihn annehmbar zu machen.
    const negative = /^\s*[-−]/.test(base.valueText)
    if (!negative && ambiguousNumber(base.valueText)) {
      const german = parseAmbiguousNumber(base.valueText, 'german')
      const technical = parseAmbiguousNumber(base.valueText, 'technical')
      if (proven === null) {
        if (numberQuestion) numberQuestion.lines.push(line)
        else numberQuestion = { example: base.valueText, german, technical, lines: [line], conflict: evidence.size > 1 }
      }
      if (style === null) {
        rows.push({
          ...base, date, status: 'ambiguous',
          message: `Zeile ${line}: Der Stand „${base.valueText}“ ist mehrdeutig: ${plainNumber(technical < german ? technical : german)} oder ${plainNumber(technical < german ? german : technical)}? Bitte wählen Sie oben, wie die Datei Zahlen schreibt.`,
        })
        continue
      }
      value = style === 'german' ? german : technical
    } else value = parseNumberDe(base.valueText)
    if (value === null || !Number.isFinite(value) || value < 0) { reject(`„${base.valueText}“ ist kein Zählerstand. Bitte schreiben Sie ihn als Zahl, zum Beispiel 1.234,5.`); continue }
    const closed = checks.closedAt(date)
    if (closed !== null) {
      reject(`Der ${germanDate(date)} liegt im abgeschlossenen Zeitraum ${closed}; daran ändert das Einlesen nichts. Öffnen Sie die Abrechnung wieder, wenn der Stand dorthin gehört.`)
      continue
    }
    if ('skipped' in meter) { rows.push({ ...base, date, value, status: 'skipped' }); continue }
    if ('choiceKey' in meter) { rows.push({ ...base, date, value, status: 'choose', choiceKey: meter.choiceKey }); continue }
    const meterId = meter.meterId
    const heatingClosed = checks.heatingClosedAt(meterId, date)
    if (heatingClosed !== null) {
      reject(`Der ${germanDate(date)} liegt in der abgeschlossenen Heizkostenabrechnung ${heatingClosed}; daran ändert das Einlesen nichts. Öffnen Sie die Heizkostenabrechnung wieder, wenn der Stand dorthin gehört.`)
      continue
    }
    const at = `${meterId}|${date}`
    const stored = stockAt.get(at) ?? []
    const known: Partial<ReadingImportRow> = { meterId, date, value }
    const replacement = replacementAt.get(at)
    if (replacement) {
      if (value === replacement.start || value === replacement.oldEnd) {
        rows.push({ ...base, ...known, status: 'duplicate', message: `Dieser Stand steht schon im Zählerwechsel vom ${germanDate(date)}.` })
        continue
      }
      const old = replacement.oldEnd === null ? '' : `Endstand des alten Zählers ${numberText(replacement.oldEnd)}, `
      reject(`Am ${germanDate(date)} ist für diesen Zähler ein Zählerwechsel erfasst (${old}Anfangsstand des neuen ${numberText(replacement.start)}). Einen weiteren Stand an diesem Tag liest die Tabelle nicht ein; prüfen Sie den Wechsel auf der Seite „Zähler & Stände“.`, known)
      continue
    }
    if (stored.includes(value)) {
      rows.push({ ...base, ...known, status: 'duplicate', message: 'Dieser Stand ist schon erfasst.' })
      continue
    }
    if (stored.length > 0) {
      reject(`Für diesen Zähler ist am ${germanDate(date)} schon ein anderer Stand erfasst (${numberText(stored[0] ?? 0)}). Welcher stimmt, entscheiden Sie auf der Seite „Zähler & Stände“ an der Ablesung.`, known)
      continue
    }
    const earlier = fileAt.get(at)
    if (earlier && earlier.value === value) {
      rows.push({ ...base, ...known, status: 'duplicate', message: `Dieser Stand steht schon in Zeile ${earlier.line}.` })
      continue
    }
    if (earlier) {
      reject(`Für diesen Zähler nennt Zeile ${earlier.line} am ${germanDate(date)} einen anderen Stand (${numberText(earlier.value)}). Bitte berichtigen Sie die Tabelle.`, known)
      continue
    }
    const refused = await checks.refusal({ meterId, date, value })
    if (refused !== null) { reject(refused, known); continue }
    fileAt.set(at, { line, value })
    if (meter.mismatch !== undefined) mismatches.set(line, meter.mismatch)
    const hint = cell(cells, 'check').trim()
    if (hint !== '') checkHints.set(line, hint)
    rows.push({ ...base, ...known, status: 'new' })
  }

  // Schritt 3: die Rückfragen. Zuerst der Widerspruch zwischen Nummer und Name, dann die Rückfrage der Ablesung (#663),
  // gegen den Bestand und die übrigen Zeilen der Tabelle, die eingelesen würden. Ein Vertipper in einer Zeile macht so
  // auch ihre Nachbarzeile gelb; welche stimmt, weiß nur der Vermieter.
  const candidates: (ReadingNeighbor & { line: number })[] = rows.flatMap((r) =>
    (r.status === 'new' && r.meterId !== undefined && r.date !== undefined && r.value !== undefined ? [{ line: r.line, meterId: r.meterId, date: r.date, value: r.value }] : []))
  for (const row of rows) {
    if (row.status !== 'new' || row.meterId === undefined || row.date === undefined || row.value === undefined) continue
    const meter = meterById.get(row.meterId)
    const mismatch = mismatches.get(row.line)
    const hint = checkHints.get(row.line)
    const lines = [
      ...(mismatch === undefined ? [] : [mismatch]),
      ...(hint === undefined ? [] : [hint]),
      ...readingQuestionLines(
        { meterId: row.meterId, date: row.date, value: row.value, replacement: false },
        [...stock.readings, ...candidates.filter((c) => c.line !== row.line)],
        { today: checks.today, tableImport: true, ...(meter?.unit ? { unit: meter.unit } : {}), ...(meter ? { meterType: meter.type } : {}) },
      ),
    ]
    if (lines.length === 0) continue
    row.status = 'question'
    row.message = lines.join(' ')
    row.confirmed = confirmed.has(row.line)
  }

  const writes: ReadingWrite[] = rows.flatMap((r) =>
    ((r.status === 'new' || (r.status === 'question' && r.confirmed === true)) && r.meterId !== undefined && r.date !== undefined && r.value !== undefined
      ? [{ meterId: r.meterId, date: r.date, value: r.value }] : []))
  const count = (s: ReadingImportRow['status']) => rows.filter((r) => r.status === s).length
  const summary: ReadingImportSummary = {
    total: rows.length,
    write: writes.length,
    unconfirmed: rows.filter((r) => r.status === 'question' && r.confirmed !== true).length,
    open: count('choose'),
    ambiguous: count('ambiguous'),
    skipped: count('skipped'),
    duplicates: count('duplicate'),
    rejected: count('rejected'),
  }
  return {
    rows,
    choices: [...choices.values()],
    meters: stock.meters.map((m) => ({ id: m.id, label: labelOf(m), unit: m.unit })),
    ...(numberQuestion ? { numberQuestion } : {}),
    summary,
    // Eingelesen wird erst, wenn jeder Zähler und die Schreibweise der Zahlen beantwortet sind und etwas zu schreiben bleibt.
    ready: summary.open === 0 && summary.ambiguous === 0 && writes.length > 0,
    writes,
  }
}

// Die Prüfmarke eines Plans: SHA-256 über Zeilen, Schreibvorgänge und Antworten. Was die Vorschau gezeigt hat, wird
// geschrieben, oder nichts.
export function readingImportToken(plan: ReadingImportPlan, decisions: ReadingImportDecisions): string {
  const json = JSON.stringify({
    rows: plan.rows, writes: plan.writes,
    meters: Object.entries(decisions.meters).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    confirmed: [...decisions.confirmed].sort((a, b) => a - b),
    numbers: decisions.numbers ?? null,
  })
  return crypto.createHash('sha256').update(json, 'utf8').digest('hex')
}

// Die Antworten des Browsers, als JSON-Text im Feld `decisions` (multipart). Fehlt das Feld, gibt es keine; ist es
// nicht lesbar, `null`.
export function readingDecisionsOf(raw: unknown): ReadingImportDecisions | null {
  if (raw === undefined || raw === '') return NO_DECISIONS
  let value: unknown
  try {
    value = typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch {
    return null
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const meters: unknown = Reflect.get(value, 'meters') ?? {}
  const confirmed: unknown = Reflect.get(value, 'confirmed') ?? []
  const numbers: unknown = Reflect.get(value, 'numbers')
  if (meters === null || typeof meters !== 'object' || Array.isArray(meters) || !Array.isArray(confirmed)) return null
  if (numbers !== undefined && numbers !== null && numbers !== 'german' && numbers !== 'technical') return null
  const entries = Object.entries(meters)
  if (entries.length > 10000 || confirmed.length > 10000) return null
  const out: ReadingImportDecisions = { meters: {}, confirmed: [] }
  for (const [key, id] of entries) {
    if (typeof id !== 'string') return null
    out.meters[key] = id
  }
  for (const line of confirmed as unknown[]) {
    if (typeof line !== 'number' || !Number.isInteger(line)) return null
    out.confirmed.push(line)
  }
  if (numbers === 'german' || numbers === 'technical') out.numbers = numbers
  return out
}

// Der Satz im Verlauf und in der Mitteilung.
export const readingImportTitle = (n: number): string =>
  `${n.toLocaleString('de-DE')} ${n === 1 ? 'Zählerstand' : 'Zählerstände'} aus einer Tabelle eingelesen`
