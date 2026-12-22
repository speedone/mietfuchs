// Die Datei „Instandhaltung“ (#1110). In shared/, weil seit #1144 auch die Seite „Berichte“ sie schreibt, für mehrere Objekte,
// gewählte Jahre und gefiltert; die Route mit `format=csv` ruft dieselbe Funktion.
import { euro, textField } from './csv.ts'
import { perM2, taxNote, UNPRICED_LABELS, workLabel, type MaintenanceAverage, type MaintenanceHistory } from './maintenanceHistory.ts'

const area = (m2: number): string => String(Math.round(m2 * 100) / 100).replace('.', ',')
const notes = (...texts: string[]): string => texts.filter((t) => t !== '').join('. ')
const cut = (cents: number | null): string => (cents === null ? '' : euro(cents))

// Die Datei zum Fenster: BOM, Semikolon, deutsche Euro, Formelschutz wie „Kosten je Wohnung“. Je Jahr eine Zeile je
// Einheit und „Summe“ (mit den Werbungskosten der Erhaltung und dem Satz zum Abgleich), am Ende das Mittel. Die Kopfzeile
// fällt ab 1.0 unter die Zusage (#447, export-zusage.test.ts).
export const MAINTENANCE_CSV_HEADER = 'Jahr;Einheit;Fläche (m²);Erhaltung (EUR);davon aus Arbeiten (EUR);je m² (EUR);Werbungskosten Erhaltung (EUR);Arbeiten;Hinweis'

const averageNote = (a: MaintenanceAverage): string => [
  'Obergrenze (auch Verwaltung), keine Empfehlung für eine Rücklage',
  a.skipped.length > 0 ? `ohne ${a.skipped.join(', ')} (nicht berechnet)` : '',
  a.startedIn !== undefined ? `ab dem Eigentumsübergang ${a.startedIn}` : '',
  a.endedIn !== null ? `bis zur Archivierung ${a.endedIn}` : '',
].filter((t) => t !== '').join(', ')

// Mehrere Objekte (#1144): Die Spalte `Objekt` steht nur dann und am Ende. Summen je Objekt, keine über alle: Wer die Spalte
// summiert, zählte sonst doppelt. `narrowed`: Der Hinweis der Summenzeilen sagt, dass sie nur Gefiltertes enthalten.
export function maintenanceHistoriesCsv(parts: readonly { property: string; history: MaintenanceHistory }[], several: boolean, narrowed = ''): string {
  const lines = parts.flatMap(({ property, history }) => linesOf(history, narrowed).map((l) => (several ? `${l};${textField(property)}` : l)))
  return `\ufeff${[`${MAINTENANCE_CSV_HEADER}${several ? ';Objekt' : ''}`, ...lines].join('\r\n')}\r\n`
}
export const maintenanceHistoryCsv = (h: MaintenanceHistory): string => maintenanceHistoriesCsv([{ property: h.propertyName, history: h }], false)

function linesOf(h: MaintenanceHistory, narrowed: string): string[] {
  const lines: string[] = []
  for (const y of h.years) {
    const unpriced = (unitId: string | null) => y.unpriced.filter((u) => u.unitId === unitId || (unitId === null && !h.rows.some((r) => r.unitId === u.unitId)))
      .map((u) => `${workLabel(u.work)} (ohne Betrag: ${UNPRICED_LABELS[u.reason]})`)
    if (!y.ok) {
      const named = y.unpriced.map((u) => `${workLabel(u.work)} (ohne Betrag: ${UNPRICED_LABELS[u.reason]})`)
      lines.push([String(y.year), 'Summe', area(h.areaM2), '', '', '', '', textField(named.join(', ')), textField(notes(narrowed, `Nicht berechnet: ${y.error}`))].join(';'))
      continue
    }
    h.rows.forEach((row, i) => {
      const groups = y.groups.filter((g) => g.unitId === row.unitId)
      const fromWorks = groups.filter((g) => g.works.length > 0).reduce((a, g) => a + g.amountCents, 0)
      const cents = y.cells[i] ?? 0
      const named = [...groups.flatMap((g) => g.works.map(workLabel)), ...unpriced(row.unitId)]
      lines.push([String(y.year), textField(row.name), area(row.areaM2), euro(cents), euro(fromWorks), cut(perM2(cents, row.areaM2)), '', textField(named.join(', ')), ''].join(';'))
    })
    lines.push([String(y.year), 'Summe', area(h.areaM2), euro(y.totalCents), euro(y.fromWorksCents), cut(perM2(y.totalCents, h.areaM2)), y.tax ? euro(y.tax.deductibleCents) : '', '',
      textField(notes(narrowed, y.tax ? taxNote(y.tax, (c) => `${euro(c)} EUR`) : ''))].join(';'))
  }
  const avg = h.average
  if (avg) {
    const label = `Mittel ${avg.fromYear}-${avg.toYear}`
    h.rows.forEach((row, i) => {
      const c = avg.cells[i]
      lines.push([label, textField(row.name), area(row.areaM2), c ? euro(c.avgCents) : '', '', cut(c?.perM2Cents ?? null), '', '', ''].join(';'))
    })
    lines.push([label, 'Summe', area(h.areaM2), euro(avg.total.avgCents), '', cut(avg.total.perM2Cents), '', '', textField(notes(narrowed, averageNote(avg)))].join(';'))
  }
  return lines
}
