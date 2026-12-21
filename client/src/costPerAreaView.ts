// Auswertung „Betriebskosten je m² im Verlauf“ (#1101): was das Seitenfenster aus der Antwort von `GET /api/cost-per-area`
// macht, ohne DOM (costPerAreaView.test.ts). Gerechnet hat der Server; hier entstehen nur Zeilen, Texte und das Diagramm.
// Die Regel für die Veränderung steht in shared/costPerArea.ts, damit die CSV dieselbe Zahl nennt.
import { fmtEuro } from './api'
import { withProperty } from './property'
import type { ChartSeries } from './components/Chart'
import {
  AREA_MISSING_TEXT, SEPARATE_HEATING_NOTE, categoryCents, changeOf, comparisonOf, perM2ChangeOf, perM2Cents, percentText,
  type CostPerAreaPeriod, type CostPerAreaReport,
} from '../../shared/costPerArea.ts'

export const COST_PER_AREA_TITLE = 'Betriebskosten je m² im Verlauf'

export function costPerAreaPath(propertyId: string | null | undefined, format?: 'csv'): string {
  return withProperty(`/api/cost-per-area${format ? `?format=${format}` : ''}`, propertyId)
}

const AREA_FORMAT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
export const areaText = (m2: number | null): string => (m2 === null ? '' : `${AREA_FORMAT.format(m2)} m²`)
export const perM2Text = (cents: number | null): string => (cents === null ? '' : `${fmtEuro(cents)}/m²`)

// Eine Zeile der Übersicht je Zeitraum
export type OverviewLine = {
  key: string
  label: string
  state: string
  area: string
  operating: string
  perM2: string
  perM2Change: string
  heating: string
  heatingChange: string
  notAllocable: string
  total: string
  totalChange: string
  // Sätze unter der Zeile: warum ohne €/m², warum ohne Veränderung, getrennte Heizung
  notes: string[]
}

export function overviewLines(report: CostPerAreaReport): OverviewLine[] {
  return report.periods.map((p, i) => {
    const prev = report.periods[i - 1]
    const compare = comparisonOf(prev, p)
    const notes = [
      p.areaMissing ? AREA_MISSING_TEXT[p.areaMissing] : '',
      compare.ok ? '' : compare.reason ?? '',
      p.separateHeating ? SEPARATE_HEATING_NOTE : '',
    ].filter((t) => t !== '')
    return {
      key: p.key,
      label: p.label,
      state: p.closed ? 'abgeschlossen' : 'offen',
      area: areaText(p.areaM2),
      operating: fmtEuro(p.operatingCents),
      perM2: perM2Text(perM2Cents(p.operatingCents, p.areaM2)),
      perM2Change: percentText(perM2ChangeOf(prev, p)),
      heating: p.heatingCents === 0 ? '' : fmtEuro(p.heatingCents),
      heatingChange: p.heatingCents === 0 ? '' : percentText(changeOf(prev, p, (x) => x.heatingCents)),
      notAllocable: p.notAllocableCents === 0 ? '' : fmtEuro(p.notAllocableCents),
      total: fmtEuro(p.totalCents),
      totalChange: percentText(changeOf(prev, p, (x) => x.totalCents)),
      notes,
    }
  })
}

// Je Kostenart der Betriebskosten eine Zeile, je Zeitraum eine Zelle mit Betrag, €/m² und Veränderung des Betrags. Die
// Kostenarten in der Reihenfolge, in der sie zuerst vorkommen (der Server ordnet sie wie das Formular).
export type CategoryCell = { amount: string; perM2: string; change: string }
export type CategoryLine = { category: string; cells: CategoryCell[] }
export function categoryLines(report: CostPerAreaReport): CategoryLine[] {
  const names: string[] = []
  for (const p of report.periods) for (const c of p.categories) if (c.group === 'operating' && !names.includes(c.category)) names.push(c.category)
  return names.map((category) => ({
    category,
    cells: report.periods.map((p, i) => {
      const cents = categoryCents(p, category)
      const present = p.categories.some((c) => c.category === category)
      return present
        ? { amount: fmtEuro(cents), perM2: perM2Text(perM2Cents(cents, p.areaM2)), change: percentText(changeOf(report.periods[i - 1], p, (x) => categoryCents(x, category))) }
        : { amount: '', perM2: '', change: '' }
    }),
  }))
}

// Das Diagramm: Betriebskosten je m² (in Cent) je Zeitraum mit Fläche; Zeiträume ohne Fläche fehlen darin.
export function costPerAreaChart(report: CostPerAreaReport): { categories: string[]; series: ChartSeries[] } | null {
  const withArea = report.periods.filter((p): p is CostPerAreaPeriod & { areaM2: number } => p.areaM2 !== null)
  if (withArea.length === 0) return null
  return {
    categories: withArea.map((p) => p.label),
    series: [{ key: 'operatingPerM2', label: 'Betriebskosten je m²', values: withArea.map((p) => perM2Cents(p.operatingCents, p.areaM2) ?? 0) }],
  }
}

export const hasAnyHeating = (report: CostPerAreaReport): boolean => report.periods.some((p) => p.heatingCents !== 0)
export const hasAnyNotAllocable = (report: CostPerAreaReport): boolean => report.periods.some((p) => p.notAllocableCents !== 0)

export const EMPTY_TEXT = 'Für dieses Objekt gibt es noch keinen Abrechnungszeitraum mit Kosten. Sobald Kostenpositionen erfasst sind, steht hier ihr Verlauf.'
