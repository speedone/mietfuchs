// Die Datei zur Tabelle des Fensters: BOM, Semikolon, CRLF, deutsche Euro, Formelschutz wie „Kosten je Wohnung“. Je Einheit
// eine Zeile „Leerstand“, je Mietverhältnis mit Rückstand eine Zeile „Rückstand“, am Ende „Summe“. Die Kopfzeile fällt ab
// 1.0 unter die Zusage (#447, export-zusage.test.ts). In shared/, weil seit #1144 auch die Seite „Berichte“ sie schreibt, für
// mehrere Objekte und gefiltert; Jahr und Objekt stehen in jeder Zeile, jedes Objekt hat seine Summe.
import { csvField, euro, textField } from './csv.ts'
import { NOT_COUNTED_REASON } from './countWindow.ts'
import { elsewhereArrearsNote } from './rentArrears.ts'
import { dayText, spansText, tenthsText, type VacancyBasis, type VacancyReport } from './vacancy.ts'

export const VACANCY_CSV_HEADER = 'Jahr;Objekt;Art;Einheit;Mieter;Leerstand (Tage);Leerstand (Monate);Zeiträume;Zuletzt vereinbarte Kaltmiete (EUR);Entgangene Kaltmiete, Schätzung (EUR);Mietrückstand laut Mietkonto (EUR);Hinweis;Leerstandsmiete (EUR)'

// `filtered`: es sind nur die Einheiten eines Filters. `flats`: alle Einheiten des Objekts, damit ein Zimmer seine Wohnung nennt, auch wenn ein Filter sie weglässt
export type VacancyCsvPart = { report: VacancyReport; flats?: VacancyReport['units']; filtered?: boolean }
// Dieselben Sätze wie im Bericht (vacancyReportView.ts)
export const unbasedText = (n: number): string => `Ohne frühere Miete und ohne Leerstandsmiete nicht oder nur zum Teil geschätzt: ${n} ${n === 1 ? 'Einheit' : 'Einheiten'}`
const amounts = (bases: readonly VacancyBasis[]): string => csvField(bases.map((b) => euro(b.cents)).join(' / '))
function linesOf({ report: r, flats = r.units, filtered = false }: VacancyCsvPart): string[] {
  const head = [String(r.year), textField(r.propertyName)]
  const lines = r.units.map((u) => {
    const notes = [
      u.room ? `Zimmer von ${flats.find((x) => x.unitId === u.parentId)?.name ?? ''}` : '',
      u.withoutBasisDays > 0 ? `${u.withoutBasisDays} Tage ohne frühere Miete und ohne Leerstandsmiete, nicht geschätzt` : '',
      u.coveredByFlatDays > 0 ? `${u.coveredByFlatDays} Tage mit der Wohnung geschätzt` : '',
      u.bases.some((b) => b.inclusive) ? 'Schätzung mit Inklusivmiete (Nebenkosten eingeschlossen)' : '',
    ].filter((x) => x !== '').join('; ')
    return [
      ...head, 'Leerstand', textField(u.name), '', String(u.vacantDays), tenthsText(u.vacantMonthsTenths), csvField(spansText(u.spans)),
      amounts(u.bases.filter((b) => b.ownFrom === undefined)), euro(u.lostRentCents), '', textField(notes), amounts(u.bases.filter((b) => b.ownFrom !== undefined)),
    ].join(';')
  })
  const arrears = r.arrears.map((a) => [
    ...head, 'Rückstand', textField(a.unitName), textField(a.tenantName), '', '', '', '', '', euro(a.cents),
    textField(a.movedOut ? `ausgezogen am ${dayText(a.movedOut)}` : ''), '',
  ].join(';'))
  const unbased = r.units.filter((u) => u.withoutBasisDays > 0).length
  // Was die Beträge der Zeile nicht sagen: warum dort 0,00 steht oder etwas fehlt
  const sumNotes = [
    r.arrearsError ? `Mietkonto nicht berechnet: ${r.arrearsError}` : `Rückstand laut Mietkonto ${r.year}, Stand ${dayText(r.arrearsAsOf)}${r.rentElsewhere ? `. ${elsewhereArrearsNote()}` : ''}`,
    ...(r.window === null ? [`Im Jahr ${r.year} zählt kein Tag (${NOT_COUNTED_REASON})`] : unbased > 0 ? [unbasedText(unbased)] : []),
    ...(filtered ? ['nur die gefilterten Einheiten'] : []),
  ].map((t, i, all) => (i < all.length - 1 ? t.replace(/\.$/, '') : t)).join('; ')
  const sum = [...head, 'Summe', '', '', '', '', '', '', euro(r.totals.lostRentCents), r.arrearsError ? '' : euro(r.totals.arrearsCents),
    textField(sumNotes), ''].join(';')
  return [...lines, ...arrears, sum]
}

export const vacanciesCsv = (parts: readonly VacancyCsvPart[]): string => `\ufeff${[VACANCY_CSV_HEADER, ...parts.flatMap(linesOf)].join('\r\n')}\r\n`
export const vacancyCsv = (r: VacancyReport): string => vacanciesCsv([{ report: r }])
