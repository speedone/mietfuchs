// Ergebnisse der Abrechnungen über die Jahre (#1109): was das Seitenfenster aus der Antwort von `GET /api/result-history`
// macht, ohne DOM (resultHistoryView.test.ts). Gerechnet hat der Server (server/src/resultHistory.ts, aus der Übersicht
// „Ergebnis je Mieter“); hier entstehen nur Texte, Zeilen und das Diagramm. Das Ergebnis steht in Worten (`resultText`),
// nie nur als Vorzeichen; ein Zeitraum ohne den Mieter bleibt leer.
import { fmtEuro } from './api'
import { withProperty } from './property'
import { resultText } from './settlementOverview'
import type { ChartSeries } from './components/Chart'
import { UNDISTRIBUTED_NOTE } from '../../shared/tenantOverview.ts'
import { coverageText, noticeText, periodStand, type ResultHistoryCell, type ResultHistoryReport } from '../../shared/resultHistory.ts'

export function resultHistoryPath(propertyId: string | null | undefined, format?: 'csv'): string {
  return withProperty(`/api/result-history${format ? `?format=${format}` : ''}`, propertyId)
}

export const RESULT_HISTORY_NOTE =
  'Je Zeitraum das Ergebnis wie in „Ergebnis je Mieter“: abgeschlossene Abrechnungen wie abgeschlossen, offene vorläufig. ' +
  'Deckung: Anteil der Kosten, den die Vorauszahlungen trugen. Mieter ohne Ergebnis zählen nicht in die Summe.'

export const EMPTY_TEXT = 'Für dieses Objekt gibt es noch keine Abrechnung mit Kosten. Sobald Kosten erfasst sind, steht hier das Ergebnis je Zeitraum.'

export type PeriodLine = { key: string; label: string; stand: string; costs: string; prepayments: string; coverage: string; credit: string; backPayment: string; balance: string; problems: string[] }

export function periodLines(report: ResultHistoryReport): PeriodLine[] {
  return report.periods.map((p) => {
    const t = p.sums.total
    const none = t.count === 0
    return {
      key: p.key, label: p.label, stand: periodStand(p), problems: [...p.problems, ...(p.deviation ? [p.deviation] : [])],
      costs: none ? '' : fmtEuro(t.costsCents), prepayments: none ? '' : fmtEuro(t.prepaymentCents), coverage: coverageText(p.coverageTenths),
      credit: none ? '' : fmtEuro(t.creditCents), backPayment: none ? '' : fmtEuro(t.backPaymentCents), balance: none ? 'noch kein Ergebnis' : resultText(t.balanceCents),
    }
  })
}

export type CellLine = { result: string; parts: string[]; note: string; above: boolean }
export type TenantLine = { key: string; name: string; unit: string; cells: CellLine[] }

const EMPTY_CELL: CellLine = { result: '', parts: [], note: '', above: false }

// Ohne Ergebnis der Grund, wie „Ergebnis je Mieter“ ihn nennt
function withoutResult(c: ResultHistoryCell): string {
  if (c.unsettled) return c.unsettled.reasonCode
  const caveats = c.entries.map((e) => e.caveat)
  if (caveats.includes('running')) return 'läuft noch'
  if (caveats.includes('undistributed')) return UNDISTRIBUTED_NOTE
  if (caveats.includes('noCosts')) return 'noch keine Kosten erfasst'
  return 'kein Ergebnis'
}

function cellLine(c: ResultHistoryCell | null): CellLine {
  if (!c) return EMPTY_CELL
  if (c.balanceCents === null) return { result: withoutResult(c), parts: [], note: '', above: false }
  const parts = c.heatingCents === null ? [] : [
    ...(c.operatingCents === null ? [] : [`Betriebskosten: ${resultText(c.operatingCents)}`]),
    `Heizkosten: ${resultText(c.heatingCents)}`,
  ]
  const notes = [
    c.entries.some((e) => e.caveat === 'errors') ? 'vorläufig, Abrechnung mit Fehlern' : '',
    c.aboveMonthly && c.monthlyPrepaymentCents !== null ? `über einer Monatsvorauszahlung (${fmtEuro(c.monthlyPrepaymentCents)}${c.monthlySource === 'today' ? ' laut heutiger Staffel' : ''})` : '',
  ].filter((t) => t !== '')
  return { result: resultText(c.balanceCents), parts, note: notes.join(', '), above: c.aboveMonthly }
}

export function tenantLines(report: ResultHistoryReport): TenantLine[] {
  return report.tenants.map((t) => ({ key: t.tenancyId, name: t.tenantName, unit: t.unitName, cells: t.cells.map(cellLine) }))
}

export type NoticeLine = { key: string; title: string; text: string }
export function noticeLines(report: ResultHistoryReport): NoticeLine[] {
  return report.tenants.flatMap((t) => (t.notice ? [{ key: t.tenancyId, title: `${t.tenantName} (${t.unitName})`, text: noticeText(t.notice) }] : []))
}

// Je Zeitraum mit Ergebnis die Summe der Nachzahlungen und der Guthaben (Cent, positiv)
export function resultHistoryChart(report: ResultHistoryReport): { categories: string[]; series: ChartSeries[] } | null {
  const shown = report.periods.filter((p) => p.sums.total.count > 0)
  if (shown.length === 0) return null
  return {
    categories: shown.map((p) => p.label),
    series: [
      { key: 'backPayment', label: 'Nachzahlungen', values: shown.map((p) => p.sums.total.backPaymentCents) },
      { key: 'credit', label: 'Guthaben', values: shown.map((p) => p.sums.total.creditCents) },
    ],
  }
}

// Im Druck höchstens die jüngsten `PRINT_PERIODS` Zeiträume: je Zeitraum eine Spalte der Tabelle je Mieter, Beträge brechen
// nicht um (Fall `ergebnisse-ueber-die-jahre` in scripts/print-width-views.mjs). Ansicht und CSV nennen alle.
export const PRINT_PERIODS = 5
export function printedReport(report: ResultHistoryReport, count = PRINT_PERIODS): { report: ResultHistoryReport; omitted: number } {
  const omitted = Math.max(0, report.periods.length - count)
  if (omitted === 0) return { report, omitted: 0 }
  return {
    report: { ...report, periods: report.periods.slice(omitted), tenants: report.tenants.map((t) => ({ ...t, cells: t.cells.slice(omitted) })).filter((t) => t.cells.some((c) => c !== null)) },
    omitted,
  }
}
export const printedNote = (omitted: number): string =>
  omitted === 0 ? '' : 'Im Druck die letzten fünf Zeiträume; die übrigen stehen in der Ansicht und in der CSV.'
