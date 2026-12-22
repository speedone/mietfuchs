// Leerstand und Mietausfall je Objekt und Jahr (#1108, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md):
// `GET /api/vacancy/:year`. Antwort und Satz in shared/vacancy.ts.
//
// - **Leerstand** je Tag des gezählten Zeitraums nach der Regel der Belegung (`statesOn` in shared/occupancy.ts, dieselbe
//   wie die Ansicht „Belegung“): vermietet (auch eine Wohnung über ihre Zimmer und ein Zimmer mit seiner Wohnung), selbst
//   genutzt (auch ein Zimmer der selbst genutzten Wohnung) oder frei. Nur „frei“ ist Leerstand.
// - **Entgangene Kaltmiete (Schätzung)**: an jedem freien Tag die zuletzt vereinbarte Kaltmiete der Einheit, also die des
//   Mietverhältnisses, das zuletzt vor dem Tag begann, in seinem letzten Monat (`rentIn`, wie die Belegung „Kaltmiete am
//   Ende“). Je Monat Miete mal freie Tage durch Tage des Monats, gerundet. Ohne Mietverhältnis davor keine Schätzung
//   (`withoutBasisDays`); ein künftiges zählt nicht, es ist nicht „zuletzt vereinbart“. Ist eine Wohnung mit Zimmern als
//   Ganze frei und hat sie eine eigene Miete, schätzt nur sie; ihre Zimmer zählen an dem Tag nicht (`coveredByFlatDays`),
//   sonst stünde dieselbe Fläche doppelt da. Ohne Miete der Wohnung schätzen die Zimmer. Die Schätzung geht in keine
//   Steuerzahl ein; die Route liest dafür nichts aus der Steuer und schreibt nichts.
// - **Rückstand laut Mietkonto des Jahres** (`rentLedgerOfStock` mit dem Tag heute, derselbe Stand wie die Seite
//   Mietkonto), je Mietverhältnis nach `ledgerArrears` (shared/rentArrears.ts, dieselbe Regel wie das Cockpit). Der
//   Stichtag ist der des Mietkontos (`asOf`, heute), nicht genau der 31.12.; die Texte nennen ihn (Durchsicht C1).
import type { Property, RentLedger, Tenancy, Unit } from '../../shared/types.ts'
import { rentIn, statesOnGrouped, tenanciesByUnit, unitTree } from '../../shared/occupancy.ts'
import { elsewhereArrearsNote, ledgerArrears } from '../../shared/rentArrears.ts'
import { dayText, spansText, tenthsText, type VacancyBasis, type VacancyReport, type VacancySpan, type VacancyUnit } from '../../shared/vacancy.ts'
import { csvField, euro, textField } from './taxReceipts.ts'

const MS_DAY = 86400000
const dayNumber = (iso: string): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / MS_DAY)
const isoOf = (n: number): string => new Date(n * MS_DAY).toISOString().slice(0, 10)
const daysInMonth = (month: string): number => {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}
export const daysInYear = (year: number): number => dayNumber(`${year + 1}-01-01`) - dayNumber(`${year}-01-01`)

const validDay = (d: string | null | undefined): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && isoOf(dayNumber(d)) === d

// Der gezählte Zeitraum eines Jahres: im laufenden Jahr bis heute, ab dem Eigentumsübergang (Anlage V, Z. 7), bis vor den
// Übergang beim Archivieren (`archivedOn`, Nutzen und Lasten gehen an diesem Tag über). `null`, wenn kein Tag zählt.
export function countWindow(property: Pick<Property, 'ownershipTransferOn' | 'archivedOn'>, year: number, today: string): VacancySpan | null {
  let from = `${year}-01-01`
  let to = `${year}-12-31`
  if (today < to) to = today
  const owned = property.ownershipTransferOn
  if (validDay(owned) && owned > from) from = owned
  const gone = property.archivedOn
  if (validDay(gone) && gone <= to) to = isoOf(dayNumber(gone) - 1)
  return from <= to ? { from, to } : null
}

type Basis = VacancyBasis & { key: string }

// Die zuletzt vereinbarte Kaltmiete am Tag: das Mietverhältnis, das zuletzt vor dem Tag (oder an ihm) begann, in seinem
// letzten Monat bis zum Tag.
// Ein Mietverhältnis mit Ende vor Beginn (falsch erfasst) läuft nie und ist keine Grundlage (Durchsicht C3). Eine
// Inklusivmiete (`costModel` oder `heatingModel` `inclusive`, dieselbe Kennzeichnung wie die Miete im Verlauf, #1107)
// schätzt mit ihrem Betrag, als solche benannt (Durchsicht C4): Sie enthält Nebenkosten und ist keine Nettokaltmiete.
function basisOn(own: readonly Tenancy[], day: string): Basis | null {
  const before = own.filter((t) => t.start <= day && (t.end === null || t.end >= t.start))
  if (before.length === 0) return null
  const last = before.reduce((a, b) => (b.start > a.start || (b.start === a.start && (b.end ?? '9999') > (a.end ?? '9999')) ? b : a))
  const endMonth = (last.end !== null && last.end < day ? last.end : day).slice(0, 7)
  const cents = rentIn(last.baseRents, endMonth, last.start.slice(0, 7))
  const inclusive = last.costModel === 'inclusive' || last.heatingModel === 'inclusive'
  return cents === null || cents <= 0 ? null : { cents, tenantName: last.tenantName, inclusive, key: last.id }
}

type Acc = {
  rentedDays: number
  selfDays: number
  vacantDays: number
  spans: VacancySpan[]
  // je Monat und Miete die freien Tage
  owed: Map<string, { month: string; cents: number; days: number }>
  bases: Map<string, VacancyBasis>
  withoutBasisDays: number
  coveredByFlatDays: number
}

// `window` null: kein Tag zählt, jede Einheit steht mit 0 Tagen da.
export function vacancyOfUnits(units: readonly Unit[], tenancies: readonly Tenancy[], window: VacancySpan | null, yearDays: number): VacancyUnit[] {
  const tree = unitTree(units)
  const { ordered, parentOf } = tree
  const own = tenanciesByUnit(tenancies)
  const acc = new Map<string, Acc>(ordered.map((u) => [u.id, {
    rentedDays: 0, selfDays: 0, vacantDays: 0, spans: [], owed: new Map(), bases: new Map(), withoutBasisDays: 0, coveredByFlatDays: 0,
  }]))
  const last = window === null ? 0 : dayNumber(window.to)
  for (let n = window === null ? 1 : dayNumber(window.from); n <= last; n++) {
    const day = isoOf(n)
    const states = statesOnGrouped(tree, own, day)
    // Wohnungen, die an diesem Tag als Ganze frei sind und mit eigener Miete schätzen
    const flatBasis = new Map<string, Basis | null>()
    for (const u of ordered) {
      const a = acc.get(u.id)
      if (!a) continue
      const state = states.get(u.id) ?? 'free'
      if (state === 'rented' || state === 'rooms' || state === 'withFlat') { a.rentedDays++; continue }
      if (state === 'self') { a.selfDays++; continue }
      a.vacantDays++
      const span = a.spans.at(-1)
      if (span && dayNumber(span.to) === n - 1) span.to = day
      else a.spans.push({ from: day, to: day })
      const basis = basisOn(own.get(u.id) ?? [], day)
      flatBasis.set(u.id, basis)
      const parent = parentOf(u)
      if (parent !== null && states.get(parent) === 'free' && (flatBasis.get(parent) ?? null) !== null) { a.coveredByFlatDays++; continue }
      if (basis === null) { a.withoutBasisDays++; continue }
      const month = day.slice(0, 7)
      const key = `${month}:${basis.cents}`
      const slot = a.owed.get(key) ?? { month, cents: basis.cents, days: 0 }
      slot.days++
      a.owed.set(key, slot)
      a.bases.set(`${basis.key}:${basis.cents}`, { cents: basis.cents, tenantName: basis.tenantName, inclusive: basis.inclusive })
    }
  }
  return ordered.map((u): VacancyUnit => {
    const a = acc.get(u.id) ?? { rentedDays: 0, selfDays: 0, vacantDays: 0, spans: [], owed: new Map(), bases: new Map(), withoutBasisDays: 0, coveredByFlatDays: 0 }
    const parentId = parentOf(u)
    let lost = 0
    for (const s of a.owed.values()) lost += Math.round((s.cents * s.days) / daysInMonth(s.month))
    return {
      unitId: u.id, name: u.name, room: parentId !== null, parentId,
      rentedDays: a.rentedDays, selfDays: a.selfDays, vacantDays: a.vacantDays,
      vacantMonthsTenths: Math.round((a.vacantDays * 120) / yearDays),
      spans: a.spans, lostRentCents: lost, bases: [...a.bases.values()],
      withoutBasisDays: a.withoutBasisDays, coveredByFlatDays: a.coveredByFlatDays,
    }
  })
}

export type VacancyInput = {
  property: Pick<Property, 'id' | 'name' | 'ownershipTransferOn' | 'archivedOn'>
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  year: number
  today: string
  // Das Mietkonto des Jahres, oder der Grund, warum es sich nicht rechnen ließ
  ledger: RentLedger | { error: string }
}

export function vacancyReport(input: VacancyInput): VacancyReport {
  const { property, year, today } = input
  const units = input.units.filter((u) => u.propertyId === property.id)
  const ids = new Set(units.map((u) => u.id))
  const tenancies = input.tenancies.filter((t) => ids.has(t.unitId))
  const window = countWindow(property, year, today)
  const yearDays = daysInYear(year)
  const rows = vacancyOfUnits(units, tenancies, window, yearDays)
  const ledger = input.ledger
  const arrears = 'error' in ledger ? [] : ledgerArrears(ledger)
  return {
    propertyId: property.id, propertyName: property.name, year, window, daysInYear: yearDays, units: rows,
    arrears, arrearsAsOf: 'error' in ledger ? today : ledger.asOf ?? today,
    arrearsError: 'error' in ledger ? ledger.error : null,
    ...(!('error' in ledger) && ledger.rows.some((r) => r.rentElsewhere) ? { rentElsewhere: true as const } : {}),
    totals: { lostRentCents: rows.reduce((s, r) => s + r.lostRentCents, 0), arrearsCents: arrears.reduce((s, a) => s + a.cents, 0) },
  }
}

// Die Datei zur Tabelle des Fensters: BOM, Semikolon, CRLF, deutsche Euro, Formelschutz wie „Kosten je Wohnung“. Je Einheit
// eine Zeile „Leerstand“, je Mietverhältnis mit Rückstand eine Zeile „Rückstand“, am Ende „Summe“. Die Kopfzeile fällt ab
// 1.0 unter die Zusage (#447, export-zusage.test.ts).
export const VACANCY_CSV_HEADER = 'Jahr;Objekt;Art;Einheit;Mieter;Leerstand (Tage);Leerstand (Monate);Zeiträume;Zuletzt vereinbarte Kaltmiete (EUR);Entgangene Kaltmiete, Schätzung (EUR);Mietrückstand laut Mietkonto (EUR);Hinweis'

export function vacancyCsv(r: VacancyReport): string {
  const head = [String(r.year), textField(r.propertyName)]
  const lines = r.units.map((u) => {
    const notes = [
      u.room ? `Zimmer von ${r.units.find((x) => x.unitId === u.parentId)?.name ?? ''}` : '',
      u.withoutBasisDays > 0 ? `${u.withoutBasisDays} Tage ohne vereinbarte Miete, nicht geschätzt` : '',
      u.coveredByFlatDays > 0 ? `${u.coveredByFlatDays} Tage mit der Wohnung geschätzt` : '',
      u.bases.some((b) => b.inclusive) ? 'Schätzung mit Inklusivmiete (Nebenkosten eingeschlossen)' : '',
    ].filter((x) => x !== '').join('; ')
    return [
      ...head, 'Leerstand', textField(u.name), '', String(u.vacantDays), tenthsText(u.vacantMonthsTenths), csvField(spansText(u.spans)),
      csvField(u.bases.map((b) => euro(b.cents)).join(' / ')), euro(u.lostRentCents), '', textField(notes),
    ].join(';')
  })
  const arrears = r.arrears.map((a) => [
    ...head, 'Rückstand', textField(a.unitName), textField(a.tenantName), '', '', '', '', '', euro(a.cents),
    textField(a.movedOut ? `ausgezogen am ${dayText(a.movedOut)}` : ''),
  ].join(';'))
  const sum = [...head, 'Summe', '', '', '', '', '', '', euro(r.totals.lostRentCents), r.arrearsError ? '' : euro(r.totals.arrearsCents),
    textField(r.arrearsError ? `Mietkonto nicht berechnet: ${r.arrearsError}` : `Rückstand laut Mietkonto ${r.year}, Stand ${dayText(r.arrearsAsOf)}${r.rentElsewhere ? `. ${elsewhereArrearsNote()}` : ''}`)].join(';')
  return `\ufeff${[VACANCY_CSV_HEADER, ...lines, ...arrears, sum].join('\r\n')}\r\n`
}
