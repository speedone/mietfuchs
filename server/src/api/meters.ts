// Schnittstelle, Thema Zähler und Ablesungen (#1244): die Rümpfe; beschrieben in metersSpecs.ts. Anleitung in actions.ts.
import type { Action } from './action.ts'

// Was dieses Thema außer dem Bestand braucht, gefüllt in index.ts (`source.meters`)
export type MeterSource = object

export const METER_ACTIONS: readonly Action[] = []
