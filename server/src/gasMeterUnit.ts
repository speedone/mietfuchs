// #1022: Zählt der Versorgungszähler einer Gasheizung in m³ oder in kWh? Rein, ohne Uhr und Datenbank; calc.ts ruft es je
// Lieferung mit der Menge am Zähler über den Rechnungszeitraum und macht daraus einen Hinweis, der keinen Betrag ändert.
//
// Ein Gaszähler im Haus misst das Volumen im Betriebszustand in m³. Abgerechnet werden kWh: Gasmenge in kWh = Gasmenge
// in m³ × Zustandszahl × Abrechnungsbrennwert (DVGW-Arbeitsblatt G 685, nicht gelesen; wiedergegeben vom Netzbetreiber
// BonnNetz, „Berechnung des Gasverbrauchs“, 01.12.2024, Abschnitt 4,
// https://www.bonn-netz.de/fileadmin/dokumente/Unser_Netz/20241201_UmrechnungGasverbrauchG685_V1.pdf).
// - Zustandszahl: Normtemperatur ÷ Gastemperatur 15 °C × (Luftdruck + 23 mbar Effektivdruck) ÷ 1.013,25 mbar, der
//   Luftdruck 1.014,8 mbar − 0,114 mbar je Meter Höhe (ebenda, Abschnitte 1 und 2): 0,9645 auf 60 m, rund 0,97 auf
//   Meereshöhe, rund 0,86 auf 1.000 m.
// - Abrechnungsbrennwert: Monatsmittel des gemessenen Brennwerts (ebenda, Abschnitt 3). Die Spanne der Gasbeschaffenheit
//   regelt DVGW G 260 (nicht gelesen); die Angabe etwa 8,4 bis 13,1 kWh/m³ (L- und H-Gas) ist eine ungefähre, von
//   Versorgern wiedergegebene, ohne Primärquelle. Abgerechnet werden in der Praxis rund 10 bis 11,5 kWh/m³; die Spanne
//   unten hält zu beiden Enden Abstand, ein Fehler der ungefähren Grenzen kostet höchstens einen Hinweis.
// Das Produkt liegt damit zwischen rund 7,2 und 12,8 kWh je m³ am Zähler. Die Spanne unten ist etwas weiter, weil die
// Menge am Zähler aus Ablesungen nach Tagen hochgerechnet sein kann; ein Zähler, der wirklich in kWh zählt, ergibt
// das 1-Fache und liegt weit außerhalb.
import { unitKey } from '../../shared/meterUnits.ts'

export const KWH_PER_M3_MIN = 7
export const KWH_PER_M3_MAX = 13
// Zählt der Zähler wirklich in kWh, ergibt er fast die Menge der Rechnung; die Spanne lässt Platz für die Hochrechnung
// und für Rechnungen, die eine andere Menge ausweisen (Heizwert statt Brennwert, rund 0,9).
export const SAME_MIN = 0.7
export const SAME_MAX = 1.4

// `m3`: Der Zähler steht in kWh (oder ohne Einheit), seine Menge passt aber als m³ zur Rechnung. `kWh`: Er steht in m³,
// seine Menge ist aber fast die der Rechnung in kWh. Sonst null, auch wenn eine Menge fehlt oder nicht positiv ist.
export type GasUnitSuspicion = 'm3' | 'kWh'
export function gasUnitSuspicion(meterUnit: string | null | undefined, invoiceKwh: number, meterQuantity: number): GasUnitSuspicion | null {
  if (!(invoiceKwh > 0) || !(meterQuantity > 0)) return null
  const ratio = invoiceKwh / meterQuantity
  const unit = unitKey('sonstig', meterUnit)
  if ((unit === 'kWh' || unit === '') && ratio >= KWH_PER_M3_MIN && ratio <= KWH_PER_M3_MAX) return 'm3'
  if (unit === 'm³' && ratio >= SAME_MIN && ratio <= SAME_MAX) return 'kWh'
  return null
}
