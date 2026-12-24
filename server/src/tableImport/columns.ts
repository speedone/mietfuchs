// Gemeinsames für Tabellen, deren Spalten der Vermieter zuordnet (#1277, #1024): die Kopfzeile finden, Zellen lesen und nennen,
// was ohne Ziel bleibt. Rein; welche Spaltennamen es gibt, wissen contractorImport.ts und costImport.ts.
import { andList } from '../../../shared/wording.ts'
import type { CsvTable } from './csv.ts'
import { plain } from './tableText.ts'

export type Line = { line: number; cells: string[] }
export const headerKey = (cell: string): string => plain(cell.replace(/\s*[([][^)\]]*[)\]]\s*$/, ''))
export const filledCells = (cells: readonly string[]): string[] => cells.filter((c) => c !== '')
// Der Apostroph, den die eigene Ausfuhr vor „+49 …“ setzt, und die Schreibweise ="0351…", mit der manche Liste ihre Nullen rettet
export const cellText = (raw: string): string => {
  const text = raw.replace(/^'(?=\s*[=+\-@])/, '').trim()
  return (/^="([^"]*)"$/.exec(text)?.[1] ?? text).trim()
}
const LISTED = 5
export const quotedList = (list: readonly string[]): string =>
  andList([...list.slice(0, LISTED).map((n) => `„${n}“`), ...(list.length > LISTED ? [`${(list.length - LISTED).toLocaleString('de-DE')} weitere`] : [])])

// Sicher ist eine Kopfzeile mit drei erkannten Spalten, auch neben „Umsatz 2025“, oder mit zweien ohne Nummer und „@“. Alles
// andere fragt Mietfuchs, statt eine Zeile zu verschlucken
export type HeaderTests = Record<'hasValue' | 'couldBeHeader' | 'isHeader', (cells: readonly string[]) => boolean> & { knownCount: (cells: readonly string[]) => number }
export function headerTests(isKnownName: (cell: string) => boolean): HeaderTests {
  const knownCount = (cells: readonly string[]) => cells.filter(isKnownName).length
  const hasValue = (cells: readonly string[]) => cells.some((c) => /\d{3}|@/.test(c) && !isKnownName(c))
  const couldBeHeader = (cells: readonly string[]) => knownCount(cells) >= 2
  return { knownCount, hasValue, couldBeHeader, isHeader: (cells) => knownCount(cells) >= 3 || (couldBeHeader(cells) && !hasValue(cells)) }
}

const HEADER_WITHIN = 10
// Wo die Spaltennamen stehen, -1 ohne. Darüber darf nur ein Titel stehen, kein voller Eintrag.
const headerIndex = (all: readonly Line[], test: (cells: readonly string[]) => boolean): number => all.slice(0, HEADER_WITHIN).findIndex(({ cells }, i) =>
  test(cells) && all.slice(0, i).every((r) => filledCells(r.cells).length < Math.min(filledCells(cells).length, 3)))

// Ob die erste Zeile eine Überschrift sein könnte: Ein Wort heißt wie eine Spalte, oder unter einem Text stehen lauter Zahlen
function maybeHeader(all: readonly Line[], { hasValue, knownCount }: HeaderTests, typed: (columns: readonly string[][]) => boolean[]): boolean {
  const [first, ...rest] = all
  const cells = first?.cells ?? []
  // Mit einer Nummer oder „@“ und höchstens einem Spaltennamen ist die Zeile ein Eintrag
  if (rest.length === 0 || hasValue(cells)) return false
  if (knownCount(cells) > 0) return true
  if (filledCells(cells).length < 2) return false
  return typed(cells.map((_, i) => rest.slice(0, 50).map((r) => cellText(r.cells[i] ?? '')))).some((is, i) => is && cells[i] !== '')
}

export type Layout = {
  header: boolean
  // Vielleicht eine Überschrift: Das entscheidet der Vermieter
  asked: boolean
  at: number
  // Die Zeile der Spaltennamen, wenn es nicht die erste ist
  headerLine: number | null
  all: Line[]
  headCells: string[]
  rows: Line[]
  width: number
  indexes: number[]
  // Je Spalte alle Zellen
  contents: string[][]
}
export function layoutOf(table: CsvTable, tests: HeaderTests, typed: (columns: readonly string[][]) => boolean[], chosen: boolean | undefined): Layout {
  const all: Line[] = [{ line: table.headerLine ?? 1, cells: table.header }, ...table.rows]
  const found = headerIndex(all, tests.isHeader)
  const possible = found === -1 ? headerIndex(all, tests.couldBeHeader) : -1
  const header = chosen ?? found !== -1
  const asked = chosen === undefined && !header && (possible !== -1 || maybeHeader(all, tests, typed))
  const at = Math.max(found, possible, 0)
  const headCells = all[at]?.cells ?? []
  const rows = header ? all.slice(at + 1) : all
  const width = header ? headCells.length : Math.max(...rows.map((r) => r.cells.length))
  const indexes = Array.from({ length: width }, (_, i) => i)
  return { header, asked, at, headerLine: at > 0 ? all[at]?.line ?? null : null, all, headCells, rows, width, indexes, contents: indexes.map((i) => rows.map((r) => cellText(r.cells[i] ?? ''))) }
}

export type TableNotice = { level: 'hint' | 'warning'; text: string }
export function aboveNotice(all: readonly Line[], at: number, header: boolean): TableNotice[] {
  const above = header ? all.slice(0, at).flatMap((r) => filledCells(r.cells)) : []
  return above.length > 0 ? [{ level: 'hint', text: `Über den Spaltennamen steht ${andList(above.map((t) => `„${t}“`))}. Das wird nicht eingelesen.` }] : []
}
// Was ohne Ziel bleibt, steht immer da, ab einer Spalte; eine Warnung ist es, solange der Vermieter nichts gewählt hat
export function unreadNotices(open: readonly { name: string; sample: string | null; minor: boolean }[], chosen: boolean): TableNotice[] {
  const unread = (list: typeof open) => andList(list.map((c) => `„${c.name}“ (z. B. „${c.sample?.slice(0, 40)}“)`))
  const [missed, minor] = chosen ? [[], open] : [open.filter((c) => !c.minor), open.filter((c) => c.minor)]
  return [
    ...(missed.length > 0 ? [{ level: 'warning' as const, text: `Noch ohne Ziel: ${unread(missed)}. Das wird nicht eingelesen; ordnen Sie zu, was Sie brauchen.` }] : []),
    ...(minor.length > 0 ? [{ level: 'hint' as const, text: `Nicht eingelesen wird: ${unread(minor)}.` }] : []),
  ]
}
