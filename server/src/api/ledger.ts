// Schnittstelle, Thema Mietkonto und Kautionen (#1244): die Rümpfe; beschrieben in ledgerSpecs.ts. Anleitung in actions.ts.
import type { Action } from './action.ts'

// Was dieses Thema außer dem Bestand braucht, gefüllt in index.ts (`source.ledger`)
export type LedgerSource = object

export const LEDGER_ACTIONS: readonly Action[] = []
