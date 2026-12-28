// Die Durchlaufproben P1 und P4 (#1341) aus einem Bestand: was der Server zu jeder Position sagt (Steuerjahr, Einträge der
// Abrechnungen, Zeilen der Steuerübersichten), in der Gestalt, die testing/durchlauf/passThrough.ts prüft.
import { computeSettlement, taxReportFor } from '../../src/calc.ts'
import { outflowShares } from '../../src/outflow.ts'
import { heatingSnapshotFor, snapshotFor } from '../../src/snapshot.ts'
import { plantRules, settledSeparately } from '../../../shared/heatingPeriod.ts'
import { CALENDAR_RULES, periodsBetween, startYearOf } from '../../../shared/period.ts'
import type { CostItem, PeriodRules } from '../../../shared/types.ts'
import type { TaxSource } from '../taxStock.ts'
import type { OutflowPart, TaxLine, TotalsInput } from './passThrough.ts'

export const RESERVE_CATEGORY = 'Zuführung Erhaltungsrücklage'
type Item = CostItem & { propertyId?: string }

export const itemsOf = (source: TaxSource, propertyId: string): Item[] => (source.costItems as readonly Item[]).filter((c) => (c.propertyId ?? propertyId) === propertyId)
// Das Steuerjahr einer Position wie in den Schreibwegen des Servers (`storedOutflowYear`): der Beginn steht im Schlüssel.
export const sharesIn = (source: TaxSource, propertyId: string) => (c: Item): OutflowPart[] =>
  outflowShares(c, { from: `${startYearOf(c.period)}-01-01` }, itemsOf(source, propertyId).filter((x) => x.period === c.period))

export function taxLines(source: TaxSource, propertyId: string, years: readonly number[], asOf: string): { lines: TaxLine[]; beside: Map<number, number> } {
  const lines: TaxLine[] = []
  const beside = new Map<number, number>()
  for (const year of years) {
    const r = taxReportFor(source, propertyId, year, undefined, { asOf })
    for (const i of r.expenses.items) {
      lines.push({
        year, costItemId: i.costItemId, amountCents: i.amountCents, ...(i.spreadFrom ? { of: i.spreadFrom.costItemId } : {}),
        split: { privateCents: i.privateCents, deductibleCents: i.deductibleCents, gratuitousCents: i.gratuitousCents ?? 0, deferredCents: i.deferredCents ?? 0 },
      })
    }
    beside.set(year, r.reserveContributionCents)
  }
  return { lines, beside }
}

// Je Position, was die Abrechnungen des Objekts (und getrennte Heizkostenabrechnungen) an Mieter und Vermieter verteilen. Was ein
// Fehler nicht verteilt, steht beim Vermieter; `undistributed` nennt dieselben Beträge noch einmal und zählt hier nicht.
export function entriesOf(source: TaxSource, propertyId: string, years: { from: number; to: number }, asOf: string): Map<string, number> {
  const rules: PeriodRules = source.properties?.find((p) => p.id === propertyId)?.periodRules ?? CALENDAR_RULES
  const out = new Map<string, number>()
  const add = (id: string, cents: number): void => { out.set(id, (out.get(id) ?? 0) + cents) }
  const run = (snapshot: Parameters<typeof computeSettlement>[0]): void => {
    const s = computeSettlement(snapshot, { asOf })
    for (const r of [...s.statements.flatMap((st) => st.rows), ...s.landlord.rows]) add(r.costItemId, r.shareCents)
  }
  for (const period of periodsBetween(rules, `${years.from}-01-01`, `${years.to}-12-31`)) run(snapshotFor(source, propertyId, period))
  for (const plant of source.heatingPlants ?? []) {
    const way = { periodStartMonth: plant.periodStartMonth ?? null, periodChanges: plant.periodChanges ?? [], separateSpans: plant.separateSpans ?? [] }
    if (plant.propertyId !== propertyId || way.periodStartMonth === null || way.separateSpans.length === 0) continue
    for (const h of periodsBetween(plantRules(way, rules), `${years.from}-01-01`, `${years.to}-12-31`)) {
      if (!settledSeparately(way, rules, h)) continue
      const snapshot = heatingSnapshotFor(source, propertyId, plant.id, h)
      if (snapshot) run(snapshot)
    }
  }
  return out
}

// Alles für die Gesamtprobe P4. Der Beleg einer Position: die aufgeteilte Rechnung (`sourceId`), sonst ihre Datei, sonst sie selbst.
export function totalsInput(source: TaxSource, propertyId: string, asOf: string): TotalsInput & { years: number[] } {
  const share = sharesIn(source, propertyId)
  const positions = itemsOf(source, propertyId).map((c) => {
    const year = share(c)[0]?.year ?? Number.NaN
    return { id: c.id, amountCents: c.amountCents, year, receipt: c.sourceId ?? c.invoiceFile ?? c.id }
  })
  const all = [...positions.map((p) => p.year), ...itemsOf(source, propertyId).map((c) => startYearOf(c.period))].filter((y) => Number.isInteger(y))
  // Nach hinten fünf Jahre Rand: so weit reicht eine Verteilung nach § 82b EStDV
  const [from, to] = [Math.min(...all) - 1, Math.max(...all) + 5]
  const years = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const receipts = new Map<string, { year: number; cents: number }[]>()
  for (const p of positions) receipts.set(p.receipt, [...(receipts.get(p.receipt) ?? []), { year: p.year, cents: p.amountCents }])
  const { lines, beside } = taxLines(source, propertyId, years, asOf)
  return { propertyId, positions, receipts, entries: entriesOf(source, propertyId, { from, to: to - 4 }, asOf), tax: lines, taxBeside: beside, years }
}
