// Vom Halter zum Träger (Schritt 8 des Umbaus, #1345): **wer den Teil einer Position trägt, den ein Halter der Belegung
// verursacht** (kernel/occupancy.ts sagt, wer hält). Eine Tabelle, je Zeile ein Fall in reasons-kern.test.ts.
//
// | Halter | Träger |
// | --- | --- |
// | Mietverhältnis, bekommt eine Abrechnung, Position vereinbart, Modell Abrechnung | der Mieter |
// | Mietverhältnis ohne Abrechnung: ohne Kostentage, vom Schlüssel trotzdem getroffen (Direktzuordnung an eine Einheit außerhalb, Nutzer im Heizplan) | Vermieter, `outsideUnit` |
// | Mietverhältnis, Position nicht vereinbart (auch: Hauswart erledigt sie selbst) | Vermieter, `notAgreed` |
// | Mietverhältnis mit Pauschale oder Inklusivmiete | Vermieter, `flatRate` oder `inclusive` |
// | Eigennutzung | Vermieter, `selfUse` (privat, nicht abziehbar) |
// | außerhalb der Abrechnungseinheit | Vermieter, `outsideUnit`, soweit der Schlüssel dort etwas misst (Zähler, vereinbarte Anteile, Direktzuordnung); bei Fläche, Einheiten und Personen steht die Einheit in keiner Basis |
// | Leerstand, auch neben einem Mietverhältnis ohne Kostentage | Vermieter, der Rest: `vacancy`, bei Einzelbeträgen `amountsRest` |
// | Überhang aus sich überschneidenden Mietverhältnissen | derselbe Rest, mit umgekehrtem Vorzeichen |
//
// Die Reihenfolge der ersten vier Zeilen ist die Regel: Ohne Abrechnung zählt weder Vereinbarung noch Modell, und „nicht
// vereinbart“ geht dem Modell vor. Die Gründe ohne Halter (`customRest`, `mainMeterRest`, `noDevices`, `noWaterConnection`)
// gehören zur Menge eines Schlüssels und stehen in der Verteilung.
import type { CostKey, CostModel } from '../../../shared/types.ts'

// Wie ein Mietverhältnis zu einer Position steht.
export type TenancyStanding = {
  // Bekommt es in diesem Umfang eine Abrechnung?
  settled: boolean
  // Legt der Mietvertrag die Position um?
  agreed: boolean
  // Das Modell für diese Position (bei Heizkosten das der Heizung).
  model: CostModel
}
export type TenancyCarrier = { by: 'tenant' } | { by: 'landlord', reason: 'outsideUnit' | 'notAgreed' | 'flatRate' | 'inclusive' }

export function carrierOfTenancy(s: TenancyStanding): TenancyCarrier {
  if (!s.settled) return { by: 'landlord', reason: 'outsideUnit' }
  if (!s.agreed) return { by: 'landlord', reason: 'notAgreed' }
  return s.model === 'settlement' ? { by: 'tenant' } : { by: 'landlord', reason: s.model }
}

// Die Tage, die kein Mietverhältnis hält: Eigennutzung und außerhalb haben einen eigenen Grund.
export const USAGE_REASON = { self: 'selfUse', outside: 'outsideUnit' } as const

// Was danach bleibt, steht unter einem Grund: der Leerstand, bei Einzelbeträgen der Rest der Einzelabrechnung.
export const restReason = (key: CostKey): 'amountsRest' | 'vacancy' => (key === 'amounts' ? 'amountsRest' : 'vacancy')
