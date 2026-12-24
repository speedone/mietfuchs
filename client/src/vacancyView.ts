// „Leerstand und Mietausfall“ (#1108): was der Bericht aus der Antwort von `GET /api/vacancy/:year` macht, ohne DOM
// (vacancyView.test.ts). Gerechnet wird nichts; Tage, Schätzung und Rückstand kommen vom Server (server/src/vacancy.ts),
// hier nur Texte für Tabelle, Blatt und Kopf.
import { elsewhereArrearsNote } from '../../shared/rentArrears.ts'
import { fmtEuro } from './api'
import { monthLabel } from './monthText'
import type { TenantRef } from './reportList'
import { dayText, spansText, tenthsText, type VacancyReport } from '../../shared/vacancy.ts'

export type VacancyUnitRow = {
  key: string
  name: string
  room: boolean
  vacant: string
  months: string
  spans: string
  basis: string
  basisTenants: TenantRef[]
  lost: string
  // Freie Tage ohne Grundlage: hierhin führt der Knopf, der die Leerstandsmiete eintragen lässt
  fill: { propertyId: string; unitId: string } | null
  note: string
}

export const NOT_ESTIMATED = 'nicht geschätzt'
const days = (n: number): string => (n === 1 ? '1 Tag' : `${n} Tage`)

// `flats`: alle Einheiten, damit ein Zimmer seine Wohnung nennt, auch wenn ein Filter sie weglässt (#1144)
export function vacancyUnitRows(r: VacancyReport, flats = r.units): VacancyUnitRow[] {
  const nameOf = (id: string | null): string => flats.find((u) => u.unitId === id)?.name ?? ''
  return r.units.map((u) => {
    const notes = [
      u.room ? `Zimmer von ${nameOf(u.parentId)}` : '',
      u.selfDays > 0 ? `${days(u.selfDays)} selbst genutzt` : '',
      u.withoutBasisDays > 0 ? `${days(u.withoutBasisDays)} ohne frühere Miete und ohne Leerstandsmiete, nicht geschätzt` : '',
      u.coveredByFlatDays > 0 ? `${days(u.coveredByFlatDays)} mit der Miete der Wohnung geschätzt` : '',
    ].filter((x) => x !== '')
    return {
      key: u.unitId,
      name: u.name,
      room: u.room,
      vacant: u.vacantDays === 0 ? 'kein Leerstand' : days(u.vacantDays),
      months: u.vacantDays === 0 ? '' : `${tenthsText(u.vacantMonthsTenths)} Monate`,
      spans: spansText(u.spans),
      basis: u.bases.map((b) => `${fmtEuro(b.cents)}${b.inclusive ? ' Inklusivmiete' : ''} (${b.ownFrom !== undefined ? `Leerstandsmiete ab ${monthLabel(b.ownFrom)}` : b.tenantName})`).join(', '),
      // Wessen frühere Miete angesetzt ist
      basisTenants: u.bases.flatMap((b): TenantRef[] => (b.ownFrom === undefined ? [{ tenancyId: b.tenancyId ?? null, propertyId: r.propertyId, name: b.tenantName }] : [])),
      // Kein Tag davon ließ sich schätzen: kein „0,00 €“, sonst liest es sich als kein Ausfall
      lost: u.vacantDays === 0 ? '' : u.withoutBasisDays >= u.vacantDays ? NOT_ESTIMATED : fmtEuro(u.lostRentCents),
      fill: u.withoutBasisDays > 0 ? { propertyId: r.propertyId, unitId: u.unitId } : null,
      note: notes.join('. '),
    }
  })
}

export type VacancyArrearsRow = { key: string; tenancyId: string; propertyId: string; tenant: string; unit: string; amount: string; note: string }

export const vacancyArrearsRows = (r: VacancyReport): VacancyArrearsRow[] => r.arrears.map((a) => ({
  key: a.tenancyId, tenancyId: a.tenancyId, propertyId: r.propertyId, tenant: a.tenantName, unit: a.unitName, amount: fmtEuro(a.cents), note: a.movedOut ? `ausgezogen am ${dayText(a.movedOut)}` : '',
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
