// Die Datei „Miete im Verlauf“ (#1107). In shared/, weil seit #1144 auch die Seite „Berichte“ sie schreibt, für mehrere Objekte,
// gewählte Jahre und gefiltert; die Route mit `format=csv` ruft dieselbe Funktion.
import { csvField, euro, textField } from './csv.ts'
import { RENT_CHANGE_LABELS, RENT_HISTORY_CSV_HEADER, type RentHistoryReport } from './rentHistory.ts'

const dayText = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const AREA = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2, useGrouping: false })

// Die Datei für eine Tabellenkalkulation wie die übrigen CSV-Dateien (csv.ts): BOM, Semikolon, CRLF, Textfelder
// gegen Formeln entschärft. Je Einheit und Stichtag mit Mietverhältnis eine Zeile (Leerstand fehlt, eine Lücke wie in der
// Tabelle), die letzte Änderung nur in der Zeile von heute. Feste Kopfzeile, damit die Datei lesbar bleibt, wenn ein Jahr
// dazukommt. Mehrere Objekte (#1144): Die Spalte `Objekt` steht nur dann und am Ende.
export function rentHistoriesCsv(parts: readonly { property: string; report: Pick<RentHistoryReport, 'columns' | 'units'> }[], several: boolean): string {
  const lines = parts.flatMap(({ property, report }) => linesOf(report).map((l) => (several ? `${l};${textField(property)}` : l)))
  return `\ufeff${[`${RENT_HISTORY_CSV_HEADER}${several ? ';Objekt' : ''}`, ...lines].join('\r\n')}\r\n`
}
export const rentHistoryCsv = (r: RentHistoryReport): string => rentHistoriesCsv([{ property: r.propertyName, report: r }], false)

const linesOf = (r: Pick<RentHistoryReport, 'columns' | 'units'>): string[] => r.units.flatMap((u) => u.cells.flatMap((c, i) => {
  const column = r.columns[i]
  if (!c || !column) return []
  const change = column.today && u.lastChange ? [dayText(u.lastChange.on), csvField(RENT_CHANGE_LABELS[u.lastChange.kind])] : ['', '']
  return [[
    textField(u.unitName), u.room ? 'ja' : 'nein', AREA.format(u.areaM2), dayText(column.day), textField(c.tenantName),
    c.rentCents === null ? '' : euro(c.rentCents), c.perM2Cents === null ? '' : euro(c.perM2Cents), c.inclusive ? 'ja' : 'nein', ...change,
  ].join(';')]
}))
