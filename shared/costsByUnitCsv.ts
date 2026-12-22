// Die Datei „Kosten je Wohnung“: BOM, Semikolon, deutsche Euro, Formelschutz wie `Übersicht.csv`. Eine Zeile je Wohnung und
// „Ganzes Haus“, dann die Summe. Die Kopfzeile fällt ab 1.0 unter die Zusage (#447). In shared/, weil seit #1144 auch die
// Seite „Berichte“ sie schreibt, für mehrere Objekte und gefiltert; die Route mit `format=csv` ruft dieselbe Funktion.
import { euro, textField } from './csv.ts'
import type { CostsByUnit, CostsByUnitRow } from './types.ts'

export const COSTS_BY_UNIT_HEADER = 'Einheit;Betriebskosten (EUR);Erhaltung und Reparatur (EUR);davon aus Arbeiten (EUR);Summe (EUR)'

type Sums = Pick<CostsByUnitRow, 'runningCents' | 'maintenanceCents' | 'fromWorksCents' | 'totalCents'>

// `several`: Die Spalte `Objekt` steht nur bei mehreren gewählten Objekten und dann am Ende, damit die Datei eines Objekts
// bleibt, wie sie war. Summenzeilen je Objekt, keine über alle: Wer die Spalte summiert, zählte sonst doppelt.
export function costsByUnitCsv(parts: readonly { property: string; report: CostsByUnit }[], several = parts.length > 1): string {
  const line = (name: string, r: Sums, property: string) =>
    [textField(name), euro(r.runningCents), euro(r.maintenanceCents), euro(r.fromWorksCents), euro(r.totalCents), ...(several ? [textField(property)] : [])].join(';')
  const lines = parts.flatMap(({ property, report }) => {
    const sum = report.rows.reduce<Sums>((acc, r) => ({
      runningCents: acc.runningCents + r.runningCents,
      maintenanceCents: acc.maintenanceCents + r.maintenanceCents,
      fromWorksCents: acc.fromWorksCents + r.fromWorksCents,
      totalCents: acc.totalCents + r.totalCents,
    }), { runningCents: 0, maintenanceCents: 0, fromWorksCents: 0, totalCents: 0 })
    return [...report.rows.map((r) => line(r.name, r, property)), line(`Summe ${report.year}`, sum, property)]
  })
  return `\ufeff${[several ? `${COSTS_BY_UNIT_HEADER};Objekt` : COSTS_BY_UNIT_HEADER, ...lines].join('\r\n')}\r\n`
}
