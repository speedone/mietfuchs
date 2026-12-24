// Schnittstelle, Thema Kosten und Heizkostenabrechnung (#1244): die Rümpfe; beschrieben in costsSpecs.ts. Anleitung in actions.ts.
import type { Action } from './action.ts'

// Was dieses Thema außer dem Bestand braucht, gefüllt in index.ts (`source.costs`)
export type CostSource = object

export const COST_ACTIONS: readonly Action[] = []
