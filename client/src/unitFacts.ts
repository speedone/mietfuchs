// Nutzungsart und Wohnfläche je Einheit nach den Angaben von heute, wonach die Berichte filtern (#1144). Ein Zimmer ohne eigene
// Art hat die seiner Wohnung; ohne gewählte Art zählt eine Einheit als Wohnung, ohne Fläche ist sie „nicht erfasst“, nie 0.
import { kindAt } from '../../shared/unitKind.ts'
import type { UnitFacts } from './reportFilter'
import type { Unit } from './types'

export function unitFactsOf(units: readonly Unit[], today: string): Map<string, UnitFacts> {
  const byId = new Map(units.map((u) => [u.id, u]))
  return new Map(units.map((u) => [u.id, { kind: kindAt(u, today, u.parentUnitId ? byId.get(u.parentUnitId) : undefined) ?? 'wohnung', areaM2: u.areaM2 > 0 ? u.areaM2 : null }]))
}
