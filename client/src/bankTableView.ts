// Die CSV-Datei der Bank im Einlesefenster (#1018), ohne DOM: Antworten zur Tabelle, gemerkte Spalten und der Satz zur Summe.
import { BANK_TABLE_COLUMNS, type BankTableColumn, type BankTableDecisions, type BankTablePreview, type BankTableSums } from '../../shared/bankTable.ts'
import { fmtDate, fmtEuro } from './api'

export const NO_TABLE: BankTableDecisions = { values: {} }
// Das Feld `table` der Anfrage; `answers` kennt nur das gemeinsame Format der Tabellen
export const tableField = (d: BankTableDecisions): string => JSON.stringify({ ...d, answers: {} })
export const withBankColumn = (d: BankTableDecisions, preview: Pick<BankTablePreview, 'columns'>, index: number, target: BankTableColumn | null): BankTableDecisions =>
  ({ ...d, columns: preview.columns.map((c, i) => (i === index ? target : c.target)) })
export function withBankValue(d: BankTableDecisions, id: string, value: string): BankTableDecisions {
  const { [id]: _before, ...others } = d.values
  return { ...d, values: value === '' ? others : { ...others, [id]: value } }
}

const count = (n: number, one: string, many: string): string => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`
export const sumsText = (s: BankTableSums): string =>
  `${count(s.count, 'gebuchter Umsatz', 'gebuchte Umsätze')} vom ${fmtDate(s.from)} bis ${fmtDate(s.to)}: ${count(s.credits, 'Eingang', 'Eingänge')} über ${fmtEuro(s.creditCents)}, ${count(s.debits, 'Ausgang', 'Ausgänge')} über ${fmtEuro(s.debitCents)}.`

// ---------- Zuordnung für das nächste Mal ----------

// Je Bank dieselben Spaltennamen, deshalb sind sie der Schlüssel. Gespeichert werden nur Namen und Ziele, nie Inhalt: Kopfzeilen mit
// einer Zahlenfolge (Datum, Kontonummer) bleiben draußen, sie können ein Umsatz sein.
export const BANK_COLUMNS_KEY = 'mietfuchs.kontoauszug.spalten'
const KEEP = 12
type Remembered = { names: string[]; columns: (BankTableColumn | null)[] }
const isTarget = (t: unknown): t is BankTableColumn | null => t === null || BANK_TABLE_COLUMNS.some((c) => c.id === t)
function readAll(): Remembered[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(BANK_COLUMNS_KEY) ?? '[]')
    return (Array.isArray(list) ? list : []).filter((r): r is Remembered =>
      Array.isArray(r?.names) && Array.isArray(r?.columns) && r.names.length === r.columns.length && r.columns.every(isTarget))
  } catch {
    return []
  }
}
const sameNames = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((n, i) => n === b[i])
const namesOf = (p: Pick<BankTablePreview, 'columns'>): string[] => p.columns.map((c) => c.name)

// Nur, wenn sie vom Vorschlag abweicht
export function rememberedColumns(preview: Pick<BankTablePreview, 'header' | 'columns'>): (BankTableColumn | null)[] | null {
  const found = preview.header ? readAll().find((r) => sameNames(r.names, namesOf(preview))) : undefined
  return found && found.columns.some((t, i) => t !== preview.columns[i]?.target) ? found.columns : null
}
export function rememberColumns(preview: Pick<BankTablePreview, 'header' | 'columns'>): void {
  const names = namesOf(preview)
  if (!preview.header || names.some((n) => /\d{3}/.test(n))) return
  try {
    localStorage.setItem(BANK_COLUMNS_KEY, JSON.stringify([{ names, columns: preview.columns.map((c) => c.target) }, ...readAll().filter((r) => !sameNames(r.names, names))].slice(0, KEEP)))
  } catch { /* ohne Browserspeicher wird beim nächsten Mal neu gefragt */ }
}
