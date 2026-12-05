// Die Spalte „Grund“ beim Vermieteranteil (#142). Die Berechnung liefert je Zeile, woraus der
// Betrag besteht (`landlordParts`); hier steht nur, wie das heißt. Ein Grund allein steht ohne
// Betrag da, denn der steht schon in der Zeile; bei mehreren nennt jeder seinen.

import { fmtEuro } from './api'
import { isNotAllocable, type LandlordReason, type SettlementRow } from './types'

const LABELS: Record<LandlordReason, string> = {
  notAllocable: 'nicht umlagefähig',
  noBasis: 'keine Verteilbasis (siehe Hinweise)',
  selfUse: 'Eigennutzung',
  vacancy: 'Leerstand',
  flatRate: 'Betriebskostenpauschale',
  inclusive: 'Inklusivmiete',
  outsideUnit: 'Wohnung außerhalb der Abrechnungseinheit',
  amountsRest: 'Rest nach Einzelbeträgen',
  customRest: 'Rest unter 100 % der vereinbarten Anteile',
  mainMeterRest: 'Rest des Hauptzählers',
  co2Share: 'CO₂-Anteil des Vermieters',
  fuelCarry: 'Brennstoff einer anderen Heizperiode (Abgrenzung)',
  fuelClosedPeriod: 'Brennstoff einer abgeschlossenen Heizperiode',
  fuelEstimateDiff: 'Abweichung von der Schätzung',
  stockRemaining: 'Restbestand im Vorrat nach einem Kesseltausch (gehört Ihnen)',
  gmodgShare: 'Netzentgelte und Biobrennstoff (§ 5a CO2KostAufG)',
  // Heizung PR 19: die Gegenzeile zur Gutschrift beim Mieter, der selbst heizt.
  co2Refund: 'CO₂-Erstattung an den Mieter (§ 6 Abs. 2 CO2KostAufG)',
  // #258: Der Mietvertrag legt die Position nicht auf dieses Mietverhältnis um.
  notAgreed: 'nicht vereinbart (Mietvertrag)',
  // #316: Tage ohne Gewerbe bei einer Position „nur Gewerbe laut Vertrag“.
  notCommercial: 'Tage ohne Gewerbe (nur Gewerbe laut Vertrag)',
  rounding: 'Rundungsrest',
  // #690: Keine versorgte Wohnung hat einen Anschluss an das Warmwasser.
  noWaterConnection: 'Warmwasser ohne angeschlossene Wohnung',
  // #801: Schlüssel nach Geräten, ein Abschnitt der Basis ohne Geräte (Hinweis `devices.gap`).
  noDevices: 'keine Geräte in diesem Zeitraum',
}

// Die Beschriftung eines einzelnen Grundes; ein unbekannter (aus einer späteren Fassung) steht als Code da.
export function landlordReasonLabel(reason: LandlordReason): string {
  return Object.hasOwn(LABELS, reason) ? LABELS[reason] : reason
}

export function landlordReasonText(row: SettlementRow): string {
  const parts = row.landlordParts
  // Eine vorher abgeschlossene Abrechnung kennt die Zerlegung nicht; dann bleibt der bisherige Text.
  if (!parts || parts.length === 0) {
    return isNotAllocable(row.category) ? 'nicht umlagefähig' : 'Eigennutzung / Leerstand / Rundung / keine Verteilbasis'
  }
  // Unbekannte Gründe (aus einer späteren Fassung) stehen als Code da, statt die Seite umzuwerfen.
  const label = (reason: LandlordReason) => (Object.hasOwn(LABELS, reason) ? LABELS[reason] : reason)
  const [only] = parts
  if (parts.length === 1 && only) return label(only.reason)
  return parts.map((p) => `${label(p.reason)} ${fmtEuro(p.cents)}`).join(' · ')
}
