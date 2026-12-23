// Die Müllmeldung (#964): je Objekt und Kalenderjahr die Personen je Einheit und Monat, mit Summe je Eingang und gesamt.
// Nur Typen, die Rechnung steht in server/src/wasteReport.ts, die Ansicht in client/src/wasteReportView.ts. Hier, weil die
// Antwort der Route über die Leitung geht und beide Seiten dieselbe Gestalt lesen.

import type { DaySpan } from './countWindow.ts'

// Was eine Zelle zeigt: bewohnt laut Mietverhältnis, bewohnt ohne eingetragene Personenzahl (`personsMissing`, Durchsicht
// S2), frei, selbst genutzt (gezählt oder abgeschaltet) oder am Zähltag keine Wohnung (Gewerbe, Stellplatz, Lager) oder
// nicht gezählt (`outside`: vor dem Eigentumsübergang oder nach dem Archivieren). Nur
// `occupied` und `self` zählen in die Summe.
export type WasteCellStatus = 'occupied' | 'personsMissing' | 'vacant' | 'self' | 'selfExcluded' | 'notDwelling' | 'outside'

// `overlap`: Am Zähltag laufen zwei Mietverhältnisse der Einheit (`tenancyOverlaps`, Durchsicht S1); gezählt sind beide,
// was meist ein Tippfehler beim Datum ist.
export type WasteCell = { persons: number; status: WasteCellStatus; overlap?: true }

export type WasteRow = {
  unitId: string
  unitName: string
  // zwölf Zellen, Januar bis Dezember
  cells: WasteCell[]
  // Summe der zwölf Monate (Personenmonate)
  personMonths: number
  // Ein Mietverhältnis der Einheit hat kein Einzugsdatum (Durchsicht K4); es zählt dann ab jedem Zähltag.
  missingStart?: true
}

export type WasteGroup = {
  // Die Anschrift des Eingangs: die der Wohnung, ohne sie die des Objekts (`unitAddress` in shared/landlord.ts)
  address: string
  rows: WasteRow[]
  sums: number[]
  // je Monat: Im Eingang wohnt am Zähltag niemand, weder Mieter noch der Vermieter selbst
  empty: boolean[]
  personMonths: number
}

// Je Monat, ob sein Zähltag zählt
export const countedMonths = (r: Pick<WasteReport, 'days' | 'counted'>): boolean[] =>
  Array.from({ length: 12 }, (_, i) => { const w = r.counted; const d = r.days[i] ?? ''; return w === undefined || (w !== null && d >= w.from && d <= w.to) })

export type WasteReport = {
  propertyId: string
  propertyName: string
  year: number
  // Tag im Monat, an dem gezählt wird (1 bis 31; in kürzeren Monaten gilt der letzte Tag)
  countDay: number
  includeSelf: boolean
  // die zwölf Zähltage als 'JJJJ-MM-TT'
  days: string[]
  // Nur, wenn nicht alle zwölf Zähltage zählen: der gezählte Zeitraum, `null` ohne einen (dann auch keine Gruppen)
  counted?: DaySpan | null
  // Einheiten, die nur vermutet keine Wohnung sind (keine Art gewählt, 0 m², nie Bewohner, #1204) und deshalb fehlen: die
  // Namen, damit eine vergessene Wohnung auffällt. Nur, wenn es welche gibt.
  omitted?: string[]
  groups: WasteGroup[]
  sums: number[]
  personMonths: number
}

// Der Name der Datei (Durchsicht K3): `muellmeldung-<Objekt>-<Jahr>.csv`, das Objekt ohne Schrägstriche, Satz- und
// Leerzeichen (wie `exportFilename` im Server), Umlaute bleiben. Hier, weil Route und Seitenfenster denselben nennen.
export function wasteReportFilename(propertyName: string, year: number): string {
  const part = propertyName.normalize('NFC').replace(/[^\w\-äöüÄÖÜß]+/g, '-').replace(/^-+|-+$/g, '')
  return `muellmeldung-${part || 'objekt'}-${year}.csv`
}
