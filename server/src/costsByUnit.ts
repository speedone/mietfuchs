// Auswertung „Kosten je Wohnung“ (#801, PR 5, Entwurf 2026-12-04-wartung-design.md, 6.5). Rein, ohne Uhr und
// Datenzugriff: Die Route reicht den Bericht der Steuer (`taxReportOf`), die Kostenpositionen, Wohnungen und Arbeiten.
//
// **Keine eigene Regel**: Welche Position in welchem Steuerjahr mit welchem Betrag steht, sagt allein der Bericht der
// Steuer (`outflowShares`, #255). Diese Datei ordnet nur zu: Direktzuordnung, „Betrifft (für die Steuer)“ oder
// Teilnehmer genau einer Einheit ergeben diese Einheit, alles andere die Zeile „Ganzes Haus“. Keine Verteilung nach
// Fläche, sonst stünde neben Abrechnung und Steuer eine dritte.
//
// Gezählt wird der Betrag vor Eigennutzung und vor der Verteilung nach § 82b EStDV (`amountCents`), ohne Zuführung zur
// Erhaltungsrücklage und ohne die abgeleiteten Zeilen (Betriebsstrom-Ausgleich, CO₂-Erstattung, Raten aus Vorjahren).
// Invariante (Entwurf 14.1): Summe der Zeilen = Summe dieser Positionen im Bericht.
import { RESERVE_CONTRIBUTION_CATEGORY } from '../../shared/categories.ts'
import { isMaintenanceCategory } from '../../shared/works.ts'
import type { CostItem, CostsByUnit, CostsByUnitItem, CostsByUnitRow, TaxExpenseItem, Unit, WorkEntry } from '../../shared/types.ts'
import { compareName } from '../../shared/compareName.ts'
import { euro, textField } from './taxReceipts.ts'

export const WHOLE_HOUSE = 'Ganzes Haus'

type Input = {
  year: number
  items: readonly TaxExpenseItem[]
  costItems: readonly Pick<CostItem, 'id' | 'key' | 'directUnitId' | 'participantUnitIds' | 'vendor' | 'invoiceFile'>[]
  units: readonly Pick<Unit, 'id' | 'name'>[]
  works: readonly Pick<WorkEntry, 'id' | 'doneOn' | 'kind' | 'contractor' | 'costItemIds'>[]
}

// Die Einheit einer Position, oder `null` für das ganze Haus.
export function unitOfCostItem(item: Pick<TaxExpenseItem, 'taxUnits'>, cost: Pick<CostItem, 'key' | 'directUnitId' | 'participantUnitIds'>): string | null {
  if (item.taxUnits && item.taxUnits.length === 1) return item.taxUnits[0].unitId
  if (cost.key === 'direct' && cost.directUnitId) return cost.directUnitId
  if (cost.participantUnitIds && cost.participantUnitIds.length === 1) return cost.participantUnitIds[0]
  return null
}

export function costsByUnit(input: Input): CostsByUnit {
  const costs = new Map(input.costItems.map((c) => [c.id, c]))
  const worksOf = new Map<string, CostsByUnitItem['works']>()
  for (const w of input.works) {
    for (const id of w.costItemIds) worksOf.set(id, [...(worksOf.get(id) ?? []), { id: w.id, doneOn: w.doneOn, kind: w.kind, contractor: w.contractor }])
  }
  const unitNames = new Map(input.units.map((u) => [u.id, u.name]))
  const rows = new Map<string | null, CostsByUnitRow>()
  const rowOf = (unitId: string | null): CostsByUnitRow => {
    const known = unitId !== null && unitNames.has(unitId) ? unitId : null
    let row = rows.get(known)
    if (!row) {
      row = { unitId: known, name: known === null ? WHOLE_HOUSE : unitNames.get(known)?.trim() || 'Ohne Namen', runningCents: 0, maintenanceCents: 0, fromWorksCents: 0, totalCents: 0, items: [] }
      rows.set(known, row)
    }
    return row
  }
  // Jede Wohnung steht da, auch ohne Kosten, damit die Tabelle den ganzen Bestand zeigt.
  for (const u of input.units) rowOf(u.id)
  for (const item of input.items) {
    const cost = costs.get(item.costItemId)
    if (!cost || item.operatingPowerBalance || item.co2RefundPaidOut || item.spreadFrom) continue
    if (item.category === RESERVE_CONTRIBUTION_CATEGORY) continue
    const row = rowOf(unitOfCostItem(item, cost))
    const maintenance = isMaintenanceCategory(item.category)
    const works = (worksOf.get(cost.id) ?? []).slice().sort((a, b) => (a.doneOn < b.doneOn ? -1 : a.doneOn > b.doneOn ? 1 : 0))
    row.items.push({
      costItemId: cost.id,
      category: item.category,
      description: item.description,
      vendor: cost.vendor?.trim() || null,
      invoiceFile: cost.invoiceFile || null,
      amountCents: item.amountCents,
      maintenance,
      works,
    })
    if (maintenance) row.maintenanceCents += item.amountCents
    else row.runningCents += item.amountCents
    if (works.length > 0) row.fromWorksCents += item.amountCents
    row.totalCents += item.amountCents
  }
  const units = [...rows.values()].filter((r) => r.unitId !== null).sort((a, b) => compareName(a.name, b.name))
  const house = rows.get(null)
  const all = house ? [...units, house] : units
  return { year: input.year, rows: all, totalCents: all.reduce((sum, r) => sum + r.totalCents, 0) }
}

// Die Datei zur Tabelle: BOM, Semikolon, deutsche Euro, Formelschutz wie `Übersicht.csv`. Eine Zeile je Wohnung und
// „Ganzes Haus“, dann die Summe. Die Kopfzeile fällt ab 1.0 unter die Zusage (#447).
export const COSTS_BY_UNIT_HEADER = 'Einheit;Betriebskosten (EUR);Erhaltung und Reparatur (EUR);davon aus Arbeiten (EUR);Summe (EUR)'
export function costsByUnitCsv(report: CostsByUnit): string {
  const line = (name: string, r: Pick<CostsByUnitRow, 'runningCents' | 'maintenanceCents' | 'fromWorksCents' | 'totalCents'>) =>
    [textField(name), euro(r.runningCents), euro(r.maintenanceCents), euro(r.fromWorksCents), euro(r.totalCents)].join(';')
  const sum = report.rows.reduce((acc, r) => ({
    runningCents: acc.runningCents + r.runningCents,
    maintenanceCents: acc.maintenanceCents + r.maintenanceCents,
    fromWorksCents: acc.fromWorksCents + r.fromWorksCents,
    totalCents: acc.totalCents + r.totalCents,
  }), { runningCents: 0, maintenanceCents: 0, fromWorksCents: 0, totalCents: 0 })
  return `\ufeff${[COSTS_BY_UNIT_HEADER, ...report.rows.map((r) => line(r.name, r)), line(`Summe ${report.year}`, sum)].join('\r\n')}\r\n`
}
