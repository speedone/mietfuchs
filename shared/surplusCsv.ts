// Die Datei „Überschuss je Jahr“ (#1100): BOM, Semikolon, deutsche Euro, Formelschutz wie „Kosten je Wohnung“. Die Kopfzeile fällt
// ab 1.0 unter die Zusage (#447, export-zusage.test.ts). In shared/, weil seit #1144 auch die Seite „Berichte“ sie schreibt; die
// Route mit `format=csv` ruft dieselbe Funktion. `Objekt` stand schon immer in der Datei, also keine weitere Spalte.
import { euro, textField } from './csv.ts'
import { elsewhereText, percentText, type SurplusRow } from './surplusYears.ts'

export const SURPLUS_CSV_HEADER = 'Jahr;Objekt;Einnahmen (EUR);Werbungskosten (EUR);Überschuss (EUR);Veränderung zum Vorjahr (EUR);Veränderung zum Vorjahr (%);Hinweis'

export function surplusCsv(blocks: readonly { name: string; rows: readonly SurplusRow[] }[]): string {
  const lines = blocks.flatMap(({ name, rows }) => rows.map((r) => {
    if (!r.ok) return [String(r.year), textField(name), '', '', '', '', '', textField(`Nicht berechnet: ${r.error}`)].join(';')
    const note = [...(r.failed.length > 0 ? [`Ohne ${r.failed.join(', ')}: nicht berechnet`] : []), ...(r.sums.rentElsewhereCents ? [elsewhereText(r.elsewhere ?? [])] : [])].join('. ')
    return [
      String(r.year), textField(name), euro(r.sums.incomeCents), euro(r.sums.deductibleCents), euro(r.sums.surplusCents),
      r.change ? euro(r.change.cents) : '', r.change ? percentText(r.change.percentTenths).replace(/ %$/, '').replace(/^\+/, '') : '', textField(note),
    ].join(';')
  }))
  return `\ufeff${[SURPLUS_CSV_HEADER, ...lines].join('\r\n')}\r\n`
}
