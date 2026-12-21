// Auswertung „Instandhaltung je Objekt“ (#1110): was das Seitenfenster aus der Antwort von `GET /api/maintenance-history`
// macht, ohne DOM (maintenanceHistoryView.test.ts). Gerechnet hat der Server (server/src/maintenanceHistory.ts); hier
// entstehen nur Texte, Zeilen und das Diagramm. Ein Jahr, das sich nicht rechnen ließ, bleibt leer, nie 0.
import { fmtEuro } from './api'
import { withProperty } from './property'
import type { ChartSeries } from './components/Chart'
import { taxNote, UNPRICED_LABELS, workLabel, type MaintenanceHistory, type MaintenanceYear } from '../../shared/maintenanceHistory.ts'

export const MAINTENANCE_TITLE = 'Instandhaltung je Objekt'
export const EMPTY_TEXT = 'In diesem Objekt ist noch keine Erhaltung bezahlt und keine Reparatur, Erneuerung oder Wartung eingetragen.'

type Computed = Extract<MaintenanceYear, { ok: true }>
const computed = (h: MaintenanceHistory): Computed[] => h.years.filter((y): y is Computed => y.ok)

export function maintenancePath(propertyId: string | null | undefined, format?: 'csv'): string {
  return withProperty(`/api/maintenance-history${format ? `?format=${format}` : ''}`, propertyId)
}

const AREA_FORMAT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
const perM2Text = (cents: number | null): string => (cents === null ? '' : `${fmtEuro(cents)}/m²`)
const perM2 = (cents: number, area: number): number | null => (area > 0 ? Math.round(cents / area) : null)
const houseIndex = (h: MaintenanceHistory): number => h.rows.findIndex((r) => r.unitId === null)

// Je gerechnetem Jahr zwei gestapelte Reihen: was einer Wohnung zugeordnet ist und das ganze Haus
export function maintenanceChart(h: MaintenanceHistory): { categories: string[]; series: ChartSeries[] } {
  const years = computed(h)
  const house = houseIndex(h)
  return {
    categories: years.map((y) => String(y.year)),
    series: [
      { key: 'units', label: 'Einer Wohnung zugeordnet', values: years.map((y) => y.totalCents - (y.cells[house] ?? 0)) },
      { key: 'house', label: 'Ganzes Haus', values: years.map((y) => y.cells[house] ?? 0) },
    ],
  }
}

export type MaintenanceYearLine = { key: string; year: number; total: string; perM2: string; fromWorks: string; tax: string; note: string }

export function yearLines(h: MaintenanceHistory): MaintenanceYearLine[] {
  return h.years.map((y) => y.ok
    ? {
      key: String(y.year), year: y.year, total: fmtEuro(y.totalCents), perM2: perM2Text(perM2(y.totalCents, h.areaM2)), fromWorks: fmtEuro(y.fromWorksCents),
      tax: fmtEuro(y.tax.deductibleCents), note: taxNote(y.tax, fmtEuro),
    }
    : { key: String(y.year), year: y.year, total: '', perM2: '', fromWorks: '', tax: '', note: `Nicht berechnet: ${y.error}` })
}

export type MaintenanceUnitLine = { key: string; name: string; area: string; cells: string[]; avg: string; perM2: string }
// Die Tabelle je Einheit über alle gezeigten Jahre, darunter die Summe; daneben das Mittel und je m²
// `last`: nur die letzten Jahre (Druck, A4 quer)
export function unitTable(h: MaintenanceHistory, last?: number): { years: number[]; lines: MaintenanceUnitLine[] } {
  const shown = last === undefined ? h.years : h.years.slice(-last)
  const cell = (y: MaintenanceYear, value: (y: Computed) => number) => (y.ok ? fmtEuro(value(y)) : '')
  const lines: MaintenanceUnitLine[] = h.rows.map((row, i) => {
    const avg = h.average?.cells[i]
    return {
      key: row.unitId ?? 'ganzes-haus', name: row.name, area: row.areaM2 > 0 ? `${AREA_FORMAT.format(row.areaM2)} m²` : '',
      cells: shown.map((y) => cell(y, (c) => c.cells[i] ?? 0)), avg: avg ? fmtEuro(avg.avgCents) : '', perM2: perM2Text(avg?.perM2Cents ?? null),
    }
  })
  lines.push({
    key: 'summe', name: 'Summe', area: h.areaM2 > 0 ? `${AREA_FORMAT.format(h.areaM2)} m²` : '', cells: shown.map((y) => cell(y, (c) => c.totalCents)),
    avg: h.average ? fmtEuro(h.average.total.avgCents) : '', perM2: perM2Text(h.average?.total.perM2Cents ?? null),
  })
  return { years: shown.map((y) => y.year), lines }
}

// Im Druck stehen je Einheit höchstens so viele Jahre; der Satz nennt, ab wann
export const PRINTED_YEARS = 8
export function printedUnitNote(h: MaintenanceHistory, last = PRINTED_YEARS): string {
  const first = h.years.slice(-last)[0]
  return h.years.length <= last || !first ? '' : `Je Einheit im Druck die Jahre ab ${first.year}; alle Jahre stehen in der Tabelle je Jahr und in der CSV.`
}

export type BreakdownLine = { key: string; unit: string; works: string; items: string; amount: string }
// Je Jahr (neueste zuerst) die Positionen nach Arbeiten, danach die Arbeiten ohne Betrag mit Grund
export function breakdownLines(h: MaintenanceHistory): { year: number; lines: BreakdownLine[] }[] {
  const nameOf = (unitId: string | null) => h.rows.find((r) => r.unitId === unitId)?.name ?? h.rows.find((r) => r.unitId === null)?.name ?? ''
  return [...h.years].reverse().map((y) => ({
    year: y.year,
    lines: [
      ...(y.ok ? y.groups : []).map((g, i) => ({
        key: `g${i}`, unit: nameOf(g.unitId), works: g.works.length > 0 ? g.works.map(workLabel).join(', ') : 'ohne eingetragene Arbeit',
        items: g.items.map((it) => (it.vendor ? `${it.description} (${it.vendor})` : it.description)).join(', '), amount: fmtEuro(g.amountCents),
      })),
      ...y.unpriced.map((u) => ({ key: `w${u.work.id}`, unit: nameOf(u.unitId), works: workLabel(u.work), items: '', amount: `ohne Betrag: ${UNPRICED_LABELS[u.reason]}` })),
    ],
  }))
}

export function averageText(h: MaintenanceHistory): string {
  const a = h.average
  if (!a) return 'Ein Mittel gibt es erst mit einem vollen Kalenderjahr.'
  const span = a.fromYear === a.toYear ? String(a.fromYear) : `${a.fromYear} bis ${a.toYear}`
  const skipped = a.skipped.length === 0 ? '' : `; ${a.skipped.join(', ')} ${a.skipped.length === 1 ? 'ließ' : 'ließen'} sich nicht rechnen und ${a.skipped.length === 1 ? 'zählt' : 'zählen'} nicht`
  const ended = a.endedIn === null ? '' : `; bis zur Archivierung ${a.endedIn}`
  const area = a.total.perM2Cents === null ? '' : `, ${fmtEuro(a.total.perM2Cents)} je m² und Jahr bei ${AREA_FORMAT.format(h.areaM2)} m² Fläche (heutige Fläche)`
  return `Mittel ${span} (${a.years} ${a.years === 1 ? 'Jahr' : 'Jahre'}${skipped}${ended}): ${fmtEuro(a.total.avgCents)} je Jahr${area}. Eine Obergrenze, keine Empfehlung für die Höhe einer Rücklage.`
}

export const cappedText = (h: MaintenanceHistory): string => (h.cappedFrom === null ? '' : `Gezeigt ab ${h.cappedFrom}; ältere Jahre fehlen hier.`)
