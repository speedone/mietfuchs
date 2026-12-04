// Einlesen aus einer Tabelle (#695, Durchsicht 2, S4): Was eine abgeschlossene getrennte Heizkostenabrechnung (Weg d)
// sperrt. Das Einlesen ändert nichts in einem abgeschlossenen Zeitraum, weder der Betriebskosten (index.ts, `closedAt`)
// noch der Heizkosten: Ein Stand eines Heizkostenverteilers, Wärme- oder Warmwasserzählers oder eines Zählers der Anlage darin oder ein Mietverhältnis einer
// versorgten Wohnung verschöbe die Verteilung, die der Abschluss eingefroren hat. Strenger als das Formular, das dort
// nur den Versorgungszähler sperrt (`guardSupplyReading`), wie beim Abschluss der Betriebskosten: Eine Tabelle über
// Jahre trifft einen abgeschlossenen Zeitraum leicht, ohne dass es jemand bemerkt. Rein, ohne Datenbank.
import { plantRules, servesUnit } from '../../../shared/heatingPeriod.ts'
import { periodLabel, periodOfKey } from '../../../shared/period.ts'
import type { HeatingPlant, Meter, PeriodKey, PeriodRules, Unit } from '../../../shared/types.ts'

type Plant = Pick<HeatingPlant, 'id' | 'periodStartMonth' | 'periodChanges'> & { units: readonly { unitId: string }[] | null }
type ServedUnit = Pick<Unit, 'id' | 'noConnection'> & { parentUnitId?: string | null }
export type ClosedHeatingPeriod = { plantId: string; from: string; to: string; label: string }

// Die abgeschlossenen Heizperioden der Anlagen, je nach ihrem Rhythmus (eigene Heizperiode oder der des Objekts).
export function closedHeatingPeriods(
  plants: readonly Pick<Plant, 'id' | 'periodStartMonth' | 'periodChanges'>[], closed: readonly { plantId: string; period: PeriodKey }[], objectRules: PeriodRules,
): ClosedHeatingPeriod[] {
  return closed.flatMap((c) => {
    const plant = plants.find((p) => p.id === c.plantId)
    const period = plant ? periodOfKey(plantRules(plant, objectRules), c.period) : null
    return period ? [{ plantId: c.plantId, from: period.from, to: period.to, label: periodLabel(period) }] : []
  })
}

const plantsServing = (unitId: string, plants: readonly Plant[], units: readonly ServedUnit[]): Set<string> => {
  const unit = units.find((u) => u.id === unitId)
  return new Set(unit ? plants.filter((p) => servesUnit(p, unit)).map((p) => p.id) : [])
}

// Ein Stand eines Zählers der Heizkostenabrechnung (einer versorgten Wohnung oder der Anlage selbst) an einem Tag
// einer abgeschlossenen Heizperiode, Ränder eingeschlossen: die Bezeichnung der Heizperiode, sonst `null`.
export function heatingClosedForReading(
  meter: Pick<Meter, 'type' | 'unitId'> & { heatingPlantId?: string | null }, day: string,
  periods: readonly ClosedHeatingPeriod[], plants: readonly Plant[], units: readonly ServedUnit[],
): string | null {
  // In die Heizkostenabrechnung fließen die Zähler je Wohnung, die Wärme oder Warmwasser erfassen (wie `HEAT_CAPTURE`
  // in shared/heating.ts: Heizkostenverteiler, Wärme-, Warmwasserzähler; calc.ts, Töpfe `heating` und `water`), und
  // jeder Zähler der Anlage selbst (Versorgung, Wärme fürs Warmwasser, Wärme gesamt), gleich welcher Art.
  // Die Warmwassermenge der Formel ist eine Angabe der Abrechnung, kein Zähler.
  const ids = meter.type === 'hkv' || meter.type === 'waerme' || meter.type === 'warmwasser'
    ? (meter.unitId === null ? new Set<string>() : plantsServing(meter.unitId, plants, units))
    : new Set<string>()
  if (meter.heatingPlantId) ids.add(meter.heatingPlantId)
  return periods.find((p) => ids.has(p.plantId) && p.from <= day && day <= p.to)?.label ?? null
}

// Ein Mietverhältnis einer versorgten Wohnung, dessen Spanne eine abgeschlossene Heizperiode berührt.
export function heatingClosedForTenancy(
  unitId: string, span: { start: string; end: string | null },
  periods: readonly ClosedHeatingPeriod[], plants: readonly Plant[], units: readonly ServedUnit[],
): string | null {
  const ids = plantsServing(unitId, plants, units)
  return periods.find((p) => ids.has(p.plantId) && span.start <= p.to && (span.end === null || span.end >= p.from))?.label ?? null
}
