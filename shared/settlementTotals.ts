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
import type { LandlordPart, LandlordReason, Statement } from './types.ts'

// Was beim Vermieter steht, aber keine Last des Zeitraums ist (Durchsicht A1), in drei Gruppen:
//   - Gegenbuchungen der Überträge: `fuelCarry` (Teil einer Rechnung aus oder für eine andere Heizperiode, Bestand „aus
//     dem“ und „im Vorrat“), immer, gleich welches Vorzeichen;
//   - der Restbestand einer stillgelegten Anlage, der dem Vermieter gehört (`stockRemaining`), ein Wert, keine Kosten;
//   - Ausgleich gegen ein abgeschlossenes Jahr, nur wenn er den Vermieter entlastet (negativ): `fuelClosedPeriod` (der
//     eingefrorene Teil war größer als der heutige, etwa nach einer berichtigten Rechnung) und `fuelEstimateDiff` (die
//     Schätzung lag über dem Ist-Teil). Positiv sind beide echte Lasten: Der Vermieter trägt den Teil einer
//     abgeschlossenen Heizperiode bzw. den Unterschied zur Schätzung wirklich.
// Nicht darunter: Leerstand, Eigennutzung, nicht umlagefähig, keine Verteilbasis und die übrigen Gründe sind Lasten des
// Zeitraums; negativ werden sie nur mit einer Gutschrift, und dann ist es die Gutschrift des Vermieters. Der CO₂-Anteil
// (`co2Share`), § 5a (`gmodgShare`) und die Erstattung an einen Selbstversorger (`co2Refund`) sind Lasten des Vermieters.
const CARRY_REASONS: readonly LandlordReason[] = ['fuelCarry', 'stockRemaining']
const RELIEF_REASONS: readonly LandlordReason[] = ['fuelClosedPeriod', 'fuelEstimateDiff']
// Auch für die Auswertung „Betriebskosten je m²“ (#1101, server/src/costPerArea.ts), die dieselben Teile je Kostenart abzieht.
export const isCarry = (p: { reason: LandlordReason; cents: number }): boolean =>
  CARRY_REASONS.includes(p.reason) || (RELIEF_REASONS.includes(p.reason) && p.cents < 0)

export type SettlementTotals = {
  // Kosten des Zeitraums, wie die Abrechnung sie verteilt
  totalCents: number
  tenantsCents: number
  landlordCents: number
  // Summe der Rechnungen des Zeitraums (`totalCostsCents`)
  invoicesCents: number
  // Kosten des Zeitraums minus Rechnungen: Übertrag aus Vorrat und Abgrenzung (positiv, wenn mehr verbraucht als bezahlt)
  carryCents: number
  // Der Teil des Übertrags aus dem Brennstoffvorrat (Zeilen `stock:…`) und der aus Rechnungen anderer Zeiträume
  // (Abgrenzung, Ausgleich gegen ein abgeschlossenes Jahr); zusammen `carryCents`. Die Zeile unter der Kachel nennt sie
  // getrennt (Nachprüfung K-c).
  stockCarryCents: number
  otherCarryCents: number
  // Umsatzsteuer (#316, S1-6b): die Ausgangssteuer aller Mieter mit Umsatzsteuer (`charge.outputVatCents`), für die Kachel
  // „Umsatzsteuer berechnet“. Fehlt, wenn kein Mieter Steuer trägt; „auf Mieter umgelegt“ bleibt die Summe der Bruttoanteile.
  vatCents?: number
}

// Gelesen werden nur die Felder unten; so nimmt die Funktion auch eine Abrechnung, die aus einem Stand gelesen ist (#1101).
export type TotalsSource = {
  totalCostsCents: number
  landlord: { totalCents: number; rows: readonly { costItemId: string; landlordParts?: readonly LandlordPart[] }[] }
  statements?: readonly Pick<Statement, 'charge'>[]
}
export function settlementTotals(s: TotalsSource): SettlementTotals {
  let counter = 0
  let stockCounter = 0
  for (const r of s.landlord.rows) {
    for (const p of r.landlordParts ?? []) {
      if (!isCarry(p)) continue
      counter += p.cents
      if (r.costItemId.startsWith('stock:')) stockCounter += p.cents
    }
  }
  const taxed = (s.statements ?? []).filter((st) => (st.charge?.byRate.length ?? 0) > 0)
  const vatCents = taxed.reduce((a, st) => a + (st.charge?.outputVatCents ?? 0), 0)
  return {
    ...(taxed.length > 0 ? { vatCents } : {}),
    totalCents: s.totalCostsCents - counter,
    tenantsCents: s.totalCostsCents - s.landlord.totalCents,
    landlordCents: s.landlord.totalCents - counter,
    invoicesCents: s.totalCostsCents,
    carryCents: -counter,
    stockCarryCents: -stockCounter,
    otherCarryCents: -(counter - stockCounter),
  }
}
