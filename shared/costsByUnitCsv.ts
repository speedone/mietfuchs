// Die Datei „Kosten je Wohnung“: BOM, Semikolon, deutsche Euro, Formelschutz wie `Übersicht.csv`. Eine Zeile je Wohnung und
// „Ganzes Haus“, dann die Summe. Die Kopfzeile fällt ab 1.0 unter die Zusage (#447). In shared/, weil seit #1144 auch die
// Seite „Berichte“ sie schreibt, für mehrere Objekte und gefiltert; die Route mit `format=csv` ruft dieselbe Funktion.
import { euro, textField } from './csv.ts'
import { compareName } from './compareName.ts'
import type { CostsByUnit, CostsByUnitItem, CostsByUnitRow } from './types.ts'

export const COSTS_BY_UNIT_HEADER = 'Einheit;Betriebskosten (EUR);Erhaltung und Reparatur (EUR);davon aus Arbeiten (EUR);Summe (EUR)'

export type CostSums = Pick<CostsByUnitRow, 'runningCents' | 'maintenanceCents' | 'fromWorksCents' | 'totalCents'>

export function sumsOf(rows: readonly { items: readonly CostsByUnitItem[] }[]): CostSums {
  const sums: CostSums = { runningCents: 0, maintenanceCents: 0, fromWorksCents: 0, totalCents: 0 }
  for (const { items } of rows) for (const i of items) {
    if (i.maintenance) sums.maintenanceCents += i.amountCents
    else sums.runningCents += i.amountCents
    if (i.works.length > 0) sums.fromWorksCents += i.amountCents
    sums.totalCents += i.amountCents
  }
  return sums
}

// `several`: Die Spalte `Objekt` steht nur bei mehreren gewählten Objekten und dann am Ende, damit die Datei eines Objekts
// bleibt, wie sie war. `byCategory` (Bericht nach Kostenart gruppiert): je Einheit und Kostenart eine Zeile, `Kostenart` als
// letzte Spalte. Summenzeilen je Objekt, keine über alle: Wer die Spalte summiert, zählte sonst doppelt.
export function costsByUnitCsv(parts: readonly { property: string; report: CostsByUnit }[], several = parts.length > 1, byCategory = false): string {
  const line = (name: string, r: CostSums, property: string, category = '') =>
    [textField(name), euro(r.runningCents), euro(r.maintenanceCents), euro(r.fromWorksCents), euro(r.totalCents), ...(several ? [textField(property)] : []), ...(byCategory ? [textField(category)] : [])].join(';')
  const lines = parts.flatMap(({ property, report }) => {
    const rows = byCategory
      ? report.rows.flatMap((r) => [...new Set(r.items.map((i) => i.category))].sort(compareName).map((c) => line(r.name, sumsOf([{ items: r.items.filter((i) => i.category === c) }]), property, c)))
      : report.rows.map((r) => line(r.name, r, property))
    return [...rows, line(`Summe ${report.year}`, sumsOf(report.rows), property)]
  })
  return `\ufeff${[[COSTS_BY_UNIT_HEADER, ...(several ? ['Objekt'] : []), ...(byCategory ? ['Kostenart'] : [])].join(';'), ...lines].join('\r\n')}\r\n`
}
