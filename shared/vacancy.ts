// Leerstand und Mietausfall je Objekt und Jahr (#1108, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md):
// die Antwort von `GET /api/vacancy/:year` (server/src/vacancy.ts). Beide Seiten brauchen sie (Fenster und Datei).
//
// - Leerstand nach der Regel der Belegung (shared/occupancy.ts), je Tag des Jahres: selbst genutzt ist kein Leerstand,
//   Zimmer stehen unter ihrer Wohnung, ein künftiges Mietverhältnis lässt die Einheit bis zu seinem Beginn frei.
// - Die entgangene Kaltmiete ist eine **Schätzung** zur Leerstandsmiete der Einheit (`Unit.vacancyRents`, #1199), ohne sie zur
//   zuletzt vereinbarten Kaltmiete; sie geht in keine Zahl der Steuer oder Abrechnung ein.
// - Der Mietrückstand ist der mahnfähige des Mietkontos des Jahres (shared/rentArrears.ts), wie im Cockpit, Stand heute.

import { fileNamePart } from './exportNames.ts'

export type VacancySpan = { from: string; to: string }

// Womit geschätzt wurde. `ownFrom` ('YYYY-MM'): die eingetragene Leerstandsmiete ab diesem Monat, `tenantName` ist dann leer.
// Sonst die zuletzt vereinbarte Kaltmiete, mit der geschätzt wurde: die des Mietverhältnisses, das zuletzt vor dem freien Tag
// begann, in seinem letzten Monat. `inclusive`: eine Inklusivmiete (Nebenkosten eingeschlossen), keine Nettokaltmiete. `tenancyId`: dieses
// Mietverhältnis, für den Weg zu seiner Akte (#1168); fehlt mit `ownFrom`.
export type VacancyBasis = { cents: number; tenantName: string; inclusive: boolean; ownFrom?: string; tenancyId?: string }

export type VacancyUnit = {
  unitId: string
  name: string
  room: boolean
  parentId: string | null
  // Tage im gezählten Zeitraum, davon vermietet (auch über die Zimmer), selbst genutzt und frei
  rentedDays: number
  selfDays: number
  vacantDays: number
  // Leerstand in Monaten, in Zehnteln: Tage mal 12 durch die Tage des Kalenderjahres
  vacantMonthsTenths: number
  spans: VacancySpan[]
  // Schätzung in Cent; je Monat Miete mal freie Tage durch Tage des Monats, gerundet
  lostRentCents: number
  bases: VacancyBasis[]
  // Freie Tage ohne Leerstandsmiete und ohne vereinbarte Miete davor (keine Schätzung) und Tage eines Zimmers, an denen die ganze Wohnung frei war
  // und mit ihrer Miete geschätzt ist (zählen beim Zimmer nicht, sonst doppelt)
  withoutBasisDays: number
  coveredByFlatDays: number
}

export type VacancyArrears = { tenancyId: string; tenantName: string; unitName: string; cents: number; movedOut: string | null }

export type VacancyReport = {
  propertyId: string
  propertyName: string
  year: number
  // Der gezählte Zeitraum: das Kalenderjahr, im laufenden bis heute, ab dem Eigentumsübergang und vor dem Übergang beim
  // Archivieren; `null`, wenn kein Tag des Jahres zählt.
  window: VacancySpan | null
  daysInYear: number
  units: VacancyUnit[]
  // Rückstand laut Mietkonto des Jahres; Stichtag des Mietkontos (`asOf`, heute)
  arrears: VacancyArrears[]
  arrearsAsOf: string
  // Das Mietkonto ließ sich nicht rechnen (Einzug ohne Tag): der Grund, die Liste ist dann leer
  arrearsError: string | null
  // #1119: Mieten des Jahres führt ein anderes Programm; ihr Rückstand fehlt.
  rentElsewhere?: true
  totals: { lostRentCents: number; arrearsCents: number }
}

export const VACANCY_NOTE = 'Die entgangene Kaltmiete ist eine Schätzung: mit der Leerstandsmiete, die Sie an der Einheit eintragen (Stammdaten, Reiter „Wohnungen“, „Bearbeiten“, „Leerstandsmiete“), sonst mit der zuletzt vereinbarten Kaltmiete. ' +
  'Sie geht in keine Zahl der Steuer oder Abrechnung ein. Selbst genutzte Tage zählen nicht als Leerstand.'

// „3,0“ aus 30 Zehnteln
export const tenthsText = (tenths: number): string => `${Math.floor(tenths / 10)},${tenths % 10}`

// TT.MM.JJJJ; die freien Zeiträume als „01.07.2025 bis 31.12.2025“, durch Komma getrennt (Fenster, Blatt und Datei)
// Der Name der CSV-Datei (Integrationsdurchsicht 0.28): wie die Müllmeldung `leerstand-und-mietausfall-<Objekt>-<Jahr>.csv`.
// Hier, weil Route und Fenster denselben nennen.
export const vacancyFilename = (r: Pick<VacancyReport, 'propertyName' | 'year'>): string =>
  `leerstand-und-mietausfall-${fileNamePart(r.propertyName, 'objekt')}-${r.year}.csv`

export const dayText = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
export const spansText = (spans: readonly VacancySpan[]): string =>
  spans.map((s) => (s.from === s.to ? dayText(s.from) : `${dayText(s.from)} bis ${dayText(s.to)}`)).join(', ')
