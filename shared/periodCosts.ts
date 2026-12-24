// Die Kosten je Abrechnungszeitraum: eine Summe für Kosten, Berichte, Cockpit und Schnittstelle (#1244).
import { settlementKeyOf } from './heatingPeriod.ts'
import { periodLabel, periodOfKey } from './period.ts'
import type { HeatingPlant, PeriodKey, PeriodRules } from './types.ts'

export type PlantPeriods = Pick<HeatingPlant, 'id' | 'periodStartMonth' | 'periodChanges' | 'separateSpans' | 'replacesPlantId' | 'endsOn'> & Partial<Pick<HeatingPlant, 'name'>>
type Positioned = { period: PeriodKey; heatingPlantId?: string | null }

export type PeriodCosts = {
  key: PeriodKey
  label: string
  totalCents: number
  // Davon in einer eigenen Heizkostenabrechnung (Weg d): Die Betriebskostenabrechnung führt sie nicht.
  separateCents: number
  byCategory: Map<string, number>
}

// Die Kosten je Abrechnungszeitraum für den Kostenvergleich (E48), in zeitlicher Reihenfolge.
export function periodCosts(items: readonly (Positioned & { category: string; amountCents: number })[], objectRules: PeriodRules, plants: readonly PlantPeriods[]): PeriodCosts[] {
  const rows = new Map<PeriodKey, PeriodCosts>()
  for (const c of items) {
    const { key, separate } = settlementKeyOf(c, objectRules, plants)
    let row = rows.get(key)
    if (!row) {
      const p = periodOfKey(objectRules, key)
      row = { key, label: p ? periodLabel(p) : key, totalCents: 0, separateCents: 0, byCategory: new Map() }
      rows.set(key, row)
    }
    row.totalCents += c.amountCents
    if (separate) row.separateCents += c.amountCents
    row.byCategory.set(c.category, (row.byCategory.get(c.category) ?? 0) + c.amountCents)
  }
  return [...rows.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}
