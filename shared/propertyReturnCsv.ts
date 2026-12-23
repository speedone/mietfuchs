// Die Datei „Rendite und Geldfluss“ (#1148), geschrieben von der Seite „Berichte“; die Form wie jede CSV-Datei (csv.ts). Die Kopfzeile
// fällt ab 1.0 unter die Zusage (#447, export-zusage.test.ts), deshalb in shared/: Neue Spalten der weiteren Schritte kommen ans Ende.
import { euro, textField } from './csv.ts'
import { yieldNumber, type ReturnRow } from './propertyReturn.ts'

export const RETURN_CSV_HEADER = 'Jahr;Objekt;Kaltmiete (EUR);Kaufpreis (EUR);Mietrendite vor Kosten (%);Hinweis'

export function propertyReturnCsv(blocks: readonly { name: string; rows: readonly ReturnRow[] }[]): string {
  const lines = blocks.flatMap(({ name, rows }) => rows.map((r) => [
    String(r.year), textField(name), euro(r.rentCents), r.priceCents === null ? '' : euro(r.priceCents), r.yieldHundredths === null ? '' : yieldNumber(r.yieldHundredths), textField(r.notes.join(' ')),
  ].join(';')))
  return `\ufeff${[RETURN_CSV_HEADER, ...lines].join('\r\n')}\r\n`
}
