// Die drei Kennzahlen einer Abrechnung (#760 Punkt 2): „Gesamtkosten“, „auf Mieter umgelegt“, „Vermieteranteil“ auf den
// Seiten Abrechnung, Kostenvergleich und Cockpit; der Server prüft mit derselben Regel die Invariante (vorrat-folgejahr.test.ts,
// fuel-stock-invariant.test.ts).
//
// `totalCostsCents` der Berechnung ist die Summe der Rechnungen des Zeitraums. Mit Vorrat oder Abgrenzung verteilt die
// Abrechnung aber die Kosten des Zeitraums: Überträge „aus dem Vorrat“ und „im Vorrat“ bzw. aus einer anderen Heizperiode
// laufen als Zeilen zu den Mietern, und ihre Gegenbuchung steht beim Vermieter (Grund `fuelCarry`, calc.ts), ebenso der
// Restbestand einer stillgelegten Anlage, der dem Vermieter gehört (`stockRemaining`). Die Kacheln zeigten deshalb die
// Rechnungen, den Anteil der Mieter mit dem Übertrag und als Vermieteranteil den Unterschied, der dann negativ sein konnte
// (Rechnungen 3.420 €, Brief 3.720 €, Vermieteranteil -300 €). Jetzt sind die Gesamtkosten die Kosten des Zeitraums wie im
// Brief (die Rechnungen ohne die Gegenbuchungen), der Vermieteranteil sind seine Teile ohne sie, und die Mieter tragen
// unverändert den Rest. Die Summe der Rechnungen bleibt als `invoicesCents` (abgeflossen ist sie, so zählt die Steuer).
// Gerechnet wird nur aus `landlordParts`; eine Abrechnung ohne sie (vor #142 abgeschlossen) zeigt wie bisher die Rechnungen.
import type { LandlordReason, Settlement } from './types.ts'

const CARRY_REASONS: readonly LandlordReason[] = ['fuelCarry', 'stockRemaining']

export type SettlementTotals = {
  // Kosten des Zeitraums, wie die Abrechnung sie verteilt
  totalCents: number
  tenantsCents: number
  landlordCents: number
  // Summe der Rechnungen des Zeitraums (`totalCostsCents`)
  invoicesCents: number
  // Kosten des Zeitraums minus Rechnungen: Übertrag aus Vorrat und Abgrenzung (positiv, wenn mehr verbraucht als bezahlt)
  carryCents: number
}

export function settlementTotals(s: Pick<Settlement, 'totalCostsCents' | 'landlord'>): SettlementTotals {
  let counter = 0
  for (const r of s.landlord.rows) {
    for (const p of r.landlordParts ?? []) if (CARRY_REASONS.includes(p.reason)) counter += p.cents
  }
  return {
    totalCents: s.totalCostsCents - counter,
    tenantsCents: s.totalCostsCents - s.landlord.totalCents,
    landlordCents: s.landlord.totalCents - counter,
    invoicesCents: s.totalCostsCents,
    carryCents: -counter,
  }
}
