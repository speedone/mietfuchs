// Welche Tage der Ablesungen eines Objekts ein Abschluss sperrt, für alles, was nicht aus dem Fenster der Ablesung kommt: das
// Einlesen aus einer Tabelle (#695) und die Schnittstelle (#1247). Rein, ohne Datenbank.
import { periodContaining, periodLabel, rulesOf } from '../../../shared/period.ts'
import type { PeriodRules } from '../../../shared/types.ts'
import { narrowToProperty } from '../snapshot.ts'
import type { Stock } from '../db/read.ts'
import { closedHeatingPeriods, heatingClosedForReading } from './heatingClosed.ts'

// Die Anlagen des Objekts und ihre abgeschlossenen getrennten Heizkostenabrechnungen (Weg d) für beide Einlesen.
export function closedHeatingOf(stock: Stock, propertyId: string, rules: PeriodRules) {
  const plants = stock.heatingPlants.filter((p) => p.propertyId === propertyId)
  const ids = new Set(plants.map((p) => p.id))
  return { plants, periods: closedHeatingPeriods(plants, stock.closedHeatingSettlements.filter((c) => ids.has(c.plantId)), rules) }
}

// Je Tag die Bezeichnung des abgeschlossenen Zeitraums, sonst `null`
export function closedForReadings(stock: Stock, propertyId: string): { closedAt: (day: string) => string | null, heatingClosedAt: (meterId: string, day: string) => string | null } {
  const scoped = narrowToProperty(stock, propertyId)
  const rules = rulesOf(stock.properties.find((p) => p.id === propertyId))
  const closed = new Set(scoped.closedSettlements.map((c) => c.period))
  const heating = closedHeatingOf(stock, propertyId, rules)
  const meterById = new Map(scoped.meters.map((m) => [m.id, m]))
  return {
    closedAt: (day) => {
      const period = periodContaining(rules, day)
      return closed.has(period.key) ? periodLabel(period) : null
    },
    heatingClosedAt: (meterId, day) => {
      const meter = meterById.get(meterId)
      return meter ? heatingClosedForReading(meter, day, heating.periods, heating.plants, scoped.units) : null
    },
  }
}
