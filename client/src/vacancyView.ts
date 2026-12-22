// „Leerstand und Mietausfall“ (#1108): was der Bericht aus der Antwort von `GET /api/vacancy/:year` macht, ohne DOM
// (vacancyView.test.ts). Gerechnet wird nichts; Tage, Schätzung und Rückstand kommen vom Server (server/src/vacancy.ts),
// hier nur Texte für Tabelle, Blatt und Kopf.
import { elsewhereArrearsNote } from '../../shared/rentArrears.ts'
import { fmtEuro } from './api'
import { withProperty } from './property'
import { dayText, spansText, tenthsText, vacancyFilename, type VacancyReport } from '../../shared/vacancy.ts'

export const vacancyPath = (propertyId: string | undefined, year: number, format: 'json' | 'csv' = 'json'): string =>
  withProperty(`/api/vacancy/${year}${format === 'csv' ? '?format=csv' : ''}`, propertyId)

// Der Name der Datei steht in shared/vacancy.ts, weil die Route denselben nennt
export { vacancyFilename }

export type VacancyUnitRow = {
  key: string
  name: string
  room: boolean
  vacant: string
  months: string
  spans: string
  basis: string
  lost: string
  note: string
}

const days = (n: number): string => (n === 1 ? '1 Tag' : `${n} Tage`)

export function vacancyUnitRows(r: VacancyReport): VacancyUnitRow[] {
  const nameOf = (id: string | null): string => r.units.find((u) => u.unitId === id)?.name ?? ''
  return r.units.map((u) => {
    const notes = [
      u.room ? `Zimmer von ${nameOf(u.parentId)}` : '',
      u.selfDays > 0 ? `${days(u.selfDays)} selbst genutzt` : '',
      u.withoutBasisDays > 0 ? `${days(u.withoutBasisDays)} ohne vereinbarte Miete, nicht geschätzt` : '',
      u.coveredByFlatDays > 0 ? `${days(u.coveredByFlatDays)} mit der Miete der Wohnung geschätzt` : '',
    ].filter((x) => x !== '')
    return {
      key: u.unitId,
      name: u.name,
      room: u.room,
      vacant: u.vacantDays === 0 ? 'kein Leerstand' : days(u.vacantDays),
      months: u.vacantDays === 0 ? '' : `${tenthsText(u.vacantMonthsTenths)} Monate`,
      spans: spansText(u.spans),
      basis: u.bases.map((b) => `${fmtEuro(b.cents)}${b.inclusive ? ' Inklusivmiete' : ''} (${b.tenantName})`).join(', '),
      lost: u.vacantDays === 0 ? '' : fmtEuro(u.lostRentCents),
      note: notes.join('. '),
    }
  })
}

export type VacancyArrearsRow = { key: string; tenant: string; unit: string; amount: string; note: string }

export const vacancyArrearsRows = (r: VacancyReport): VacancyArrearsRow[] => r.arrears.map((a) => ({
  key: a.tenancyId, tenant: a.tenantName, unit: a.unitName, amount: fmtEuro(a.cents), note: a.movedOut ? `ausgezogen am ${dayText(a.movedOut)}` : '',
}))

// Der Satz über den Rückständen
export function arrearsLine(r: VacancyReport): string {
  if (r.arrearsError) return `Das Mietkonto ${r.year} lässt sich nicht rechnen: ${r.arrearsError}`
  const stand = `laut Mietkonto ${r.year}, Stand ${dayText(r.arrearsAsOf)}`
  const note = r.rentElsewhere ? ` ${elsewhereArrearsNote()}` : ''
  if (r.arrears.length === 0) return `Kein Mieter ist mit der Miete im Rückstand (${stand}).${note}`
  return `Mietrückstand ${stand}: ${fmtEuro(r.totals.arrearsCents)}.${note}`
}

export function windowText(r: VacancyReport): string {
  if (r.window === null) return `Im Jahr ${r.year} zählt kein Tag (vor dem Eigentumsübergang oder nach dem Archivieren).`
  return `${dayText(r.window.from)} bis ${dayText(r.window.to)}`
}

// Der Kopf des Blatts: Objekt, Jahr, gezählter Zeitraum, Stand (Tag des Drucks)
export function vacancyHead(r: VacancyReport, today: string): { label: string; value: string }[] {
  return [
    { label: 'Objekt', value: r.propertyName },
    { label: 'Jahr', value: String(r.year) },
    { label: 'Gezählt', value: windowText(r) },
    { label: 'Stand', value: dayText(today) },
  ]
}

// Die Jahre zur Auswahl: vom gewählten Kalenderjahr, höchstens bis zum laufenden
export const vacancyStartYear = (calendarYear: number | null, today: string): number => {
  const current = Number(today.slice(0, 4))
  return calendarYear === null || calendarYear > current ? current - 1 : calendarYear
}
