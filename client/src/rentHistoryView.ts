// Auswertung „Miete im Verlauf“ (#1107): was das Seitenfenster aus der Antwort von `GET /api/rent-history` macht, ohne DOM
// (rentHistoryView.test.ts). Gerechnet hat der Server (server/src/rentHistory.ts); hier entstehen nur Texte, Zeilen und
// das Diagramm. Eine Lücke (an dem Tag nicht vermietet) bleibt leer, nie 0.
import { fmtDate, fmtEuro } from './api'
import { withProperty } from './property'
import type { ChartSeries } from './components/Chart'
import {
  RENT_CHANGE_LABELS, RENT_HISTORY_NOTE, archivedNote, type RentHistoryColumn, type RentHistoryReport, type RentHistorySpreadCell, type RentHistoryUnit,
} from '../../shared/rentHistory.ts'

export const RENT_HISTORY_TITLE = 'Miete im Verlauf'

export function rentHistoryPath(propertyId: string | null | undefined, format?: 'csv'): string {
  return withProperty(`/api/rent-history${format ? `?format=${format}` : ''}`, propertyId)
}

const AREA_FORMAT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
const perM2Text = (cents: number): string => `${fmtEuro(cents)}/m²`

// Beschriftung einer Zelle (data-label): der Stichtag, heute als „heute“ (der Tag steht im Kopf des Blatts)
export const columnLabel = (c: RentHistoryColumn): string => (c.today && !c.archived ? 'heute' : fmtDate(c.day))
// Kopf der Spalte: das Jahr (Stand am 1. Januar, so sagt es der Satz über der Tabelle), sonst „heute“. Der volle Tag
// brach im Druck mitten in der Jahreszahl um.
// Bei einem archivierten Objekt heißt die letzte Spalte nach dem Tag des Übergangs (Integrationsdurchsicht 0.28, C5).
export const columnHead = (c: RentHistoryColumn): string => (c.archived ? fmtDate(c.day) : c.today ? 'heute' : c.day.slice(0, 4))

// „Staffel ab 01.07.2025“, die Neuvermietung mit dem Tag des Beginns
export function lastChangeText(change: RentHistoryUnit['lastChange']): string {
  if (!change) return ''
  return change.kind === 'newTenancy' ? `${RENT_CHANGE_LABELS.newTenancy} am ${fmtDate(change.on)}` : `${RENT_CHANGE_LABELS[change.kind]} ab ${fmtDate(change.on)}`
}

export type RentHistoryCellLine = { rent: string; perM2: string; tenant: string; note: string }
export type RentHistoryLine = { key: string; name: string; area: string; cells: RentHistoryCellLine[]; lastChange: string }

export function unitLines(report: RentHistoryReport): RentHistoryLine[] {
  return report.units.map((u) => ({
    key: u.unitId,
    name: u.room ? `${u.unitName} (Zimmer)` : u.unitName,
    area: `${AREA_FORMAT.format(u.areaM2)} m²`,
    cells: u.cells.map((c) => {
      if (!c) return { rent: '', perM2: '', tenant: '', note: '' }
      // Was die Zahl einschränkt; „nicht im Abstand“, wenn eine Miete dasteht, die der Abstand nicht zählt
      const note = [
        c.rentCents === null ? 'keine Kaltmiete eingetragen' : '',
        c.inclusive ? 'Inklusivmiete' : '',
        c.withParking ? 'mit Stellplatz' : '',
        c.garageLike ? 'ohne Bewohner' : '',
        c.rentCents !== null && !c.inSpread ? 'nicht im Abstand' : '',
      ].filter((t) => t !== '').join(', ')
      return {
        rent: c.rentCents === null ? '' : fmtEuro(c.rentCents),
        perM2: c.perM2Cents === null ? '' : perM2Text(c.perM2Cents),
        tenant: c.tenantName,
        note,
      }
    }),
    lastChange: lastChangeText(u.lastChange),
  }))
}

// Der Abstand als Betrag, darunter von bis
export type SpreadCellText = { spread: string; range: string }
const spreadText = (c: RentHistorySpreadCell | null): SpreadCellText =>
  c === null ? { spread: '', range: '' } : { spread: perM2Text(c.spreadCents), range: `${fmtEuro(c.minCents).replace(/\s*€$/, '')} bis ${perM2Text(c.maxCents)}` }

export type SpreadLine = { key: string; label: string; cells: SpreadCellText[] }
export function spreadLines(report: RentHistoryReport): SpreadLine[] {
  return report.spreads.map((s) => ({
    key: s.group,
    label: s.group === 'rooms' ? 'Abstand je m² (Zimmer)' : 'Abstand je m² (Wohnungen)',
    cells: s.cells.map(spreadText),
  }))
}

// Das Diagramm: je Wohnung eine Linie der Kaltmiete je m² (Cent) über die Stichtage; Wohnungen ohne einen Wert fehlen.
export function rentHistoryChart(report: RentHistoryReport): { categories: string[]; series: ChartSeries[] } | null {
  const series = report.units
    .map((u) => ({ key: u.unitId, label: u.room ? `${u.unitName} (Zimmer)` : u.unitName, values: u.cells.map((c) => c?.perM2Cents ?? null) }))
    .filter((s) => s.values.some((v) => v !== null))
  if (series.length === 0) return null
  return { categories: report.columns.map(columnHead), series }
}

// Im Druck höchstens die letzten `PRINT_YEARS` Stichtage zum 1. Januar und heute: Je Stichtag eine Spalte, Beträge brechen
// nicht um, und die Prüfung der Druckbreite misst auch ein Blatt quer am Satzspiegel von A4 hoch (186 mm; Fall
// `miete-im-verlauf` in scripts/print-width-views.mjs). Mit zehn Jahren ragte die Tabelle hinaus. Die Ansicht und die CSV
// nennen alle. Der Satz `printedNote` nennt die Zahl als Wort.
export const PRINT_YEARS = 5
export function printedReport(report: RentHistoryReport, years = PRINT_YEARS): { report: RentHistoryReport; omitted: number } {
  const yearColumns = report.columns.filter((c) => !c.today).length
  const omitted = Math.max(0, yearColumns - years)
  if (omitted === 0) return { report, omitted: 0 }
  return {
    report: {
      ...report,
      columns: report.columns.slice(omitted),
      units: report.units.map((u) => ({ ...u, cells: u.cells.slice(omitted) })),
      spreads: report.spreads.map((sp) => ({ ...sp, cells: sp.cells.slice(omitted) })),
    },
    omitted,
  }
}
export const printedNote = (omitted: number): string =>
  omitted === 0 ? '' : 'Im Druck die letzten fünf Jahre; die übrigen stehen in der Ansicht und in der CSV.'

// Die Sätze unter der Tabelle: was gezeigt ist, bei einem archivierten Objekt bis wann, und was fehlt
export function rentHistoryNotes(report: RentHistoryReport): string[] {
  return [RENT_HISTORY_NOTE, report.archivedOn ? archivedNote(report.archivedOn) : '', notResidentialText(report.notResidential)].filter((t) => t !== '')
}

export const notResidentialText = (n: number): string =>
  n === 0 ? '' : n === 1 ? 'Eine Einheit für Gewerbe, Stellplatz oder Lager fehlt hier.' : `${n} Einheiten für Gewerbe, Stellplatz oder Lager fehlen hier.`

export const EMPTY_TEXT = 'Für dieses Objekt ist noch keine Kaltmiete eingetragen. Sobald ein Mietverhältnis eine Miete hat, steht hier ihr Verlauf.'
