// Die Müllmeldung (#964): je Objekt und Kalenderjahr die Personen je Einheit und Monat, mit Summe je Eingang und gesamt.
// Nur Typen, die Rechnung steht in server/src/wasteReport.ts, die Ansicht in client/src/wasteReportView.ts. Hier, weil die
// Antwort der Route über die Leitung geht und beide Seiten dieselbe Gestalt lesen.

// Was eine Zelle zeigt: bewohnt laut Mietverhältnis, frei, selbst genutzt (gezählt oder abgeschaltet) oder am Zähltag
// keine Wohnung (Gewerbe, Stellplatz, Lager). Nur `occupied` und `self` zählen in die Summe.
export type WasteCellStatus = 'occupied' | 'vacant' | 'self' | 'selfExcluded' | 'notDwelling'

export type WasteCell = { persons: number; status: WasteCellStatus }

export type WasteRow = {
  unitId: string
  unitName: string
  // zwölf Zellen, Januar bis Dezember
  cells: WasteCell[]
  // Summe der zwölf Monate (Personenmonate)
  personMonths: number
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

export type WasteReport = {
  propertyId: string
  propertyName: string
  year: number
  // Tag im Monat, an dem gezählt wird (1 bis 31; in kürzeren Monaten gilt der letzte Tag)
  countDay: number
  includeSelf: boolean
  // die zwölf Zähltage als 'JJJJ-MM-TT'
  days: string[]
  groups: WasteGroup[]
  sums: number[]
  personMonths: number
}
