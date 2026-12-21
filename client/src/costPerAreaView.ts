// Auswertung „Betriebskosten je m² im Verlauf“ (#1101): was das Seitenfenster aus der Antwort von `GET /api/cost-per-area`
// macht, ohne DOM (costPerAreaView.test.ts). Gerechnet hat der Server; hier entstehen nur Zeilen, Texte und das Diagramm.
// Die Regel für die Veränderung steht in shared/costPerArea.ts, damit die CSV dieselbe Zahl nennt.
import { fmtEuro } from './api'
import { withProperty } from './property'
import type { ChartSeries } from './components/Chart'
import {
  RUNNING_STATE, categoryCents, changeOf, perM2ChangeOf, perM2Cents, percentText, periodNotes,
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
  // Sätze unter der Zeile: warum ohne €/m², Einheiten ohne Fläche, warum ohne Veränderung, getrennte Heizung, Ausgleich zur
  // Abrechnung (`periodNotes`, dieselben wie in der CSV)
  notes: string[]
}

export function overviewLines(report: CostPerAreaReport): OverviewLine[] {
  return report.periods.map((p, i) => {
    const prev = report.periods[i - 1]
    const notes = periodNotes(prev, p)
    // Ohne Rechnung (Integrationsdurchsicht 0.28, S3): keine Beträge, nur der Grund
    if (p.problem !== undefined) {
      return { key: p.key, label: p.label, state: p.closed ? 'abgeschlossen' : p.running ? RUNNING_STATE : 'offen', area: '', operating: '', perM2: '', perM2Change: '', heating: '', heatingChange: '', notAllocable: '', total: '', totalChange: '', notes }
    }
    return {
      key: p.key,
      label: p.label,
      state: p.closed ? 'abgeschlossen' : p.running ? RUNNING_STATE : 'offen',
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
// Kostenarten in der Reihenfolge, in der sie zuerst vorkommen (der Server ordnet sie wie das Formular). Mit `last` nur die
// letzten Zeiträume (Druck, Durchsicht #1101, 6: je Zeitraum eine Spalte, mehr passen nicht auf das Blatt); die Veränderung
// rechnet weiter gegen den Zeitraum davor, auch wenn er nicht gezeigt wird.
export type CategoryCell = { amount: string; perM2: string; change: string }
export type CategoryLine = { category: string; cells: CategoryCell[] }
export function categoryLines(report: CostPerAreaReport, last?: number): CategoryLine[] {
  const from = last === undefined ? 0 : Math.max(0, report.periods.length - last)
  const shown = report.periods.slice(from)
  const names: string[] = []
  for (const p of shown) for (const c of p.categories) if (c.group === 'operating' && !names.includes(c.category)) names.push(c.category)
  return names.map((category) => ({
    category,
    cells: shown.map((p, j) => {
      const i = from + j
      const cents = categoryCents(p, category)
      const present = p.categories.some((c) => c.category === category)
      return present
        ? { amount: fmtEuro(cents), perM2: perM2Text(perM2Cents(cents, p.areaM2)), change: percentText(changeOf(report.periods[i - 1], p, (x) => categoryCents(x, category))) }
        : { amount: '', perM2: '', change: '' }
    }),
  }))
}

// Im Druck: höchstens so viele Zeiträume in der Tabelle der Kostenarten (A4 quer, nachgemessen in print-width-views.mjs)
export const PRINT_CATEGORY_PERIODS = 6
export function printCategoryNote(report: CostPerAreaReport): string {
  return report.periods.length > PRINT_CATEGORY_PERIODS
    ? `Die Tabelle je Kostenart zeigt im Druck die letzten ${PRINT_CATEGORY_PERIODS} Zeiträume; alle ${report.periods.length} enthält die CSV-Datei.`
    : ''
}

// Das Diagramm: Betriebskosten je m² (in Cent) je Zeitraum mit Fläche; Zeiträume ohne Fläche fehlen darin. Rumpf und
// laufender Zeitraum stehen in der Beschriftung, der Wechsel zur getrennten Heizkostenabrechnung als Satz darunter
// (Durchsicht #1101, 4: sonst sähe ein kurzer oder halb erfasster Zeitraum aus wie ein günstiges Jahr).
export const SHORT_MARK = 'Rumpf'
export function costPerAreaChart(report: CostPerAreaReport): { categories: string[]; series: ChartSeries[]; notes: string[] } | null {
  const withArea = report.periods.filter((p): p is CostPerAreaPeriod & { areaM2: number } => p.areaM2 !== null)
  if (withArea.length === 0) return null
  const notes: string[] = []
  if (withArea.some((p) => p.months < 12)) notes.push(`${SHORT_MARK}: kürzer als zwölf Monate, die Kosten sind deshalb niedriger als in einem ganzen Jahr.`)
  if (withArea.some((p) => p.running)) notes.push(`${RUNNING_STATE}: Es fehlen noch Kosten dieses Zeitraums.`)
  withArea.forEach((p, i) => {
    const before = withArea[i - 1]?.separateHeating ?? false
    if (p.separateHeating && !before) notes.push(`Ab ${p.label} rechnet die Heizung getrennt ab; die Heizkosten stehen dann nicht in diesen Zeiträumen.`)
    if (!p.separateHeating && before) notes.push(`Ab ${p.label} rechnet die Heizung wieder mit der Abrechnung ab.`)
  })
  const label = (p: CostPerAreaPeriod) => [p.label, p.months < 12 ? `(${SHORT_MARK})` : '', p.running ? `(${RUNNING_STATE})` : ''].filter((t) => t !== '').join(' ')
  return {
    categories: withArea.map(label),
    series: [{ key: 'operatingPerM2', label: 'Betriebskosten je m²', values: withArea.map((p) => perM2Cents(p.operatingCents, p.areaM2) ?? 0) }],
    notes,
  }
}

export const hasAnyHeating = (report: CostPerAreaReport): boolean => report.periods.some((p) => p.heatingCents !== 0)
export const hasAnyNotAllocable = (report: CostPerAreaReport): boolean => report.periods.some((p) => p.notAllocableCents !== 0)

export const EMPTY_TEXT = 'Für dieses Objekt gibt es noch keinen Abrechnungszeitraum mit Kosten. Sobald Kostenpositionen erfasst sind, steht hier ihr Verlauf.'
