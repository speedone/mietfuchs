// Ergebnisse der Abrechnungen über die Jahre (#1109, #1144): was der Bericht aus den Antworten von `GET /api/result-history` je
// Objekt macht, ohne DOM (resultHistoryView.test.ts). Gerechnet hat der Server (server/src/resultHistory.ts, aus der Übersicht
// „Ergebnis je Mieter“); hier werden Abrechnungen weggelassen und Cent addiert. Die Deckung entsteht immer aus den addierten
// Beträgen, nie als Mittel. Das Ergebnis steht in Worten (`resultText`), nie nur als Vorzeichen; ohne Wert ein Strich.
import { fmtEuro } from './api'
import { groupedNotes } from './groupedNotes'
import { withProperty } from './property'
import { resultText } from './settlementOverview'
import type { ChartSeries } from './components/Chart'
import type { PrintColumn, PrintList, PrintSection } from './printList'
import { inRange, settlementTest, spanText, unitTest, type ReportFilter, type SettlementFacts, type UnitFacts, type YearRange } from './reportFilter'
import type { TenantRef } from './reportList'
import { countText, namesText } from './tenantResultsView'
import { NO_VALUE } from './tenantOverviewView'
import { ownershipNotes, ownershipSummary, type ShownSpan } from './ownershipNote'
import { addSplit, caveatHasResult, emptySums, resultSums } from '../../shared/tenantOverviewCsv.ts'
import { UNDISTRIBUTED_NOTE, type OverviewSplitSums } from '../../shared/tenantOverview.ts'
import { coverageOf, coverageText, noticeText, periodStand, RESULT_HISTORY_TITLE, type ResultHistoryCell, type ResultHistoryEntry, type ResultHistoryPeriod, type ResultHistoryReport, type ResultHistoryTenant } from '../../shared/resultHistory.ts'

export const resultHistoryPath = (propertyId: string | null | undefined): string => withProperty('/api/result-history', propertyId)

export const RESULT_HISTORY_NOTE =
  'Je Zeitraum das Ergebnis wie in „Ergebnis je Mieter“: abgeschlossene Abrechnungen wie abgeschlossen, offene vorläufig. ' +
  'Deckung: Anteil der Kosten, den die Vorauszahlungen trugen. Mieter ohne Ergebnis zählen nicht in die Summe.'
export const EMPTY_TEXT = 'Für dieses Objekt gibt es noch keine Abrechnung mit Kosten. Sobald Kosten erfasst sind, steht hier das Ergebnis je Zeitraum.'
export const EMPTY_SEVERAL_TEXT = 'Für diese Objekte gibt es noch keine Abrechnung mit Kosten. Sobald Kosten erfasst sind, steht hier das Ergebnis je Zeitraum.'

// `tenancies`: die Einheit je Mietverhältnis, für Nutzungsart und Wohnfläche; `ownedFrom`: Tag des Eigentumsübergangs
export type HistoryPart = { id: string; name: string; report: ResultHistoryReport; ownedFrom: string | null; tenancies: ReadonlyMap<string, UnitFacts> }

// ---------- Filter und Jahre ----------

const zero = (): OverviewSplitSums => ({ operating: emptySums(), heating: emptySums(), total: emptySums() })
export const entryFacts = (e: ResultHistoryEntry): SettlementFacts => ({ stage: e.state.kind, result: !caveatHasResult(e.caveat) || e.balanceCents === 0 ? null : e.balanceCents > 0 ? 'credit' : 'backPayment' })
const unsettledFacts = (p: ResultHistoryPeriod): SettlementFacts => ({ stage: p.state.kind, result: null })
const settledOf = (c: ResultHistoryCell | null | undefined): ResultHistoryEntry[] => (c?.entries ?? []).filter((e) => caveatHasResult(e.caveat))

// Bleibt nur ein Teil der Abrechnungen einer Zelle, gilt auch der Vergleich mit der ganzen Monatsrate nicht mehr
function narrowCell(c: ResultHistoryCell, p: ResultHistoryPeriod, keep: (s: SettlementFacts) => boolean): ResultHistoryCell | null {
  const entries = c.entries.filter((e) => keep(entryFacts(e)))
  const unsettled = c.unsettled && keep(unsettledFacts(p)) ? c.unsettled : null
  if (entries.length === 0 && !unsettled) return null
  if (entries.length === c.entries.length && unsettled === c.unsettled) return c
  const { operating, heating, total } = resultSums(entries.filter((e) => caveatHasResult(e.caveat)))
  return {
    ...c, entries, unsettled, operatingCents: operating.count > 0 ? operating.balanceCents : null, heatingCents: heating.count > 0 ? heating.balanceCents : null,
    balanceCents: total.count > 0 ? total.balanceCents : null, costsCents: total.count > 0 ? total.costsCents : null, prepaymentCents: total.count > 0 ? total.prepaymentCents : null,
    monthlyPrepaymentCents: null, monthlySource: null, aboveMonthly: false,
  }
}
export function narrowResults(report: ResultHistoryReport, tenant: ((tenancyId: string) => boolean) | null, keep: ((s: SettlementFacts) => boolean) | null): ResultHistoryReport {
  if (!tenant && !keep) return report
  const tenants = report.tenants.filter((t) => !tenant || tenant(t.tenancyId)).map((t): ResultHistoryTenant => ({
    ...t, cells: t.cells.map((c, i) => { const p = report.periods[i]; return c && p && keep ? narrowCell(c, p, keep) : c }),
  })).filter((t) => t.cells.some((c) => c !== null))
  const periods = report.periods.map((p, i): ResultHistoryPeriod => {
    const sums = resultSums(tenants.flatMap((t) => settledOf(t.cells[i])))
    return { ...p, sums, coverageTenths: coverageOf(sums.total.prepaymentCents, sums.total.costsCents) }
  })
  return { ...report, periods, tenants }
}

export const startYear = (p: Pick<ResultHistoryPeriod, 'from'>): number => Number(p.from.slice(0, 4))
export const resultYears = (parts: readonly { report: ResultHistoryReport }[]): number[] => [...new Set(parts.flatMap((p) => p.report.periods.map(startYear)))].sort((a, b) => a - b)
function pickPeriods(report: ResultHistoryReport, keep: (p: ResultHistoryPeriod, index: number) => boolean): ResultHistoryReport {
  const kept = report.periods.map(keep)
  return {
    ...report, periods: report.periods.filter((_, i) => kept[i]),
    tenants: report.tenants.map((t) => ({ ...t, cells: t.cells.filter((_, i) => kept[i]) })).filter((t) => t.cells.some((c) => c !== null)),
  }
}
export const cutYears = (report: ResultHistoryReport, range: YearRange | null): ResultHistoryReport => (range === null ? report : pickPeriods(report, (p) => inRange(startYear(p), range)))

// ---------- Zeilen ----------

// Ein Zeitraum oder die Summe eines Abrechnungsjahres über Objekte
type SumLine = { key: string; label: string; stand: string; sums: OverviewSplitSums; problems: string[] }
export type PeriodLine = { key: string; label: string; stand: string; costs: string; prepayments: string; coverage: string; credit: string; backPayment: string; balance: string; problems: string[] }

// Ob im Zeitraum eine Abrechnung bleibt; gefiltert zählt sonst auch sein Stand nicht
const hasCells = (report: ResultHistoryReport, i: number): boolean => report.tenants.some((t) => t.cells[i])
const periodSum = (p: ResultHistoryPeriod, counts = true): SumLine => ({ key: p.key, label: p.label, stand: counts ? periodStand(p) : NO_VALUE, sums: p.sums, problems: [...p.problems, ...(p.deviation ? [p.deviation] : [])] })
function lineOf({ sums: { total: t }, ...line }: SumLine, without: string): PeriodLine {
  const none = t.count === 0
  const money = (cents: number): string => (none ? NO_VALUE : fmtEuro(cents))
  return {
    ...line, costs: money(t.costsCents), prepayments: money(t.prepaymentCents), coverage: coverageText(coverageOf(t.prepaymentCents, t.costsCents)) || NO_VALUE,
    credit: money(t.creditCents), backPayment: money(t.backPaymentCents), balance: none ? without : resultText(t.balanceCents),
  }
}
const NO_RESULT = 'noch kein Ergebnis'
const NO_MATCH = 'keine Abrechnung zu dieser Auswahl'
export const periodLines = (report: ResultHistoryReport, without = NO_RESULT, narrowed = false): PeriodLine[] => report.periods.map((p, i) => lineOf(periodSum(p, !narrowed || hasCells(report, i)), without))

const standOf = (list: readonly string[]): string => {
  const kinds = [...new Set(list)]
  return kinds.length < 2 ? kinds[0] ?? NO_VALUE : kinds.map((k) => `${list.filter((s) => s === k).length} ${k}`).join(', ')
}
type Shown = { id: string; name: string; report: ResultHistoryReport; ownedFrom?: string | null }
export function sumYears(parts: readonly Shown[], narrowed = false): SumLine[] {
  return resultYears(parts).map((year) => {
    const found = parts.flatMap(({ name, report }) => report.periods.map((p, i) => ({ p, counts: !narrowed || hasCells(report, i) })).filter(({ p }) => startYear(p) === year).map(({ p, counts }) => ({ p, counts, name: p.label === String(year) ? name : `${name} (${p.label})` })))
    return {
      key: String(year), label: String(year), stand: standOf(found.filter((f) => f.counts).map(({ p }) => periodStand(p))), sums: found.reduce((s, { p }) => addSplit(s, p.sums), zero()),
      problems: found.flatMap(({ p, name }) => periodSum(p).problems.map((t) => `${name}: ${t}`)),
    }
  })
}

export type CellLine = { result: string; parts: string[]; note: string; above: boolean }
export type TenantLine = { key: string; tenancyId: string; propertyId: string; name: string; unit: string; cells: CellLine[][] }

const EMPTY_CELL: CellLine = { result: NO_VALUE, parts: [], note: '', above: false }

// Ohne Ergebnis der Grund, wie „Ergebnis je Mieter“ ihn nennt
function withoutResult(c: ResultHistoryCell): string {
  if (c.unsettled) return c.unsettled.reasonCode
  const caveats = c.entries.map((e) => e.caveat)
  if (caveats.includes('running')) return 'läuft noch'
  if (caveats.includes('undistributed')) return UNDISTRIBUTED_NOTE
  if (caveats.includes('noCosts')) return 'noch keine Kosten erfasst'
  return 'kein Ergebnis'
}

function cellLine(c: ResultHistoryCell): CellLine {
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

export type TenantTable = { columns: { key: string; label: string }[]; lines: TenantLine[] }
// Ein Objekt: je Zeitraum eine Spalte; `last` nur die jüngsten (Druck)
export function tenantTable(full: ResultHistoryReport, last?: number): TenantTable {
  const report = last === undefined ? full : pickPeriods(full, (_, i) => i >= full.periods.length - last)
  return {
    columns: report.periods.map((p) => ({ key: p.key, label: p.label })),
    lines: report.tenants.map((t) => ({ key: t.tenancyId, tenancyId: t.tenancyId, propertyId: report.propertyId, name: t.tenantName, unit: t.unitName, cells: t.cells.map((c) => [c ? cellLine(c) : EMPTY_CELL]) })),
  }
}
// Mehrere Objekte in einer Tabelle: je Abrechnungsjahr eine Spalte. Heißt der Zeitraum nicht wie das Jahr oder beginnen darin zwei,
// steht seine Bezeichnung in der Zelle.
export function mixedTenantTable(parts: readonly Shown[], last?: number): TenantTable {
  const years = last === undefined ? resultYears(parts) : resultYears(parts).slice(-last)
  const lines = parts.flatMap(({ id, name, report }) => report.tenants.flatMap((t): TenantLine[] => {
    const cells = years.map((year) => report.periods.flatMap((p, i) => {
      const c = t.cells[i]
      if (startYear(p) !== year || !c) return []
      const line = cellLine(c)
      return [p.label === String(year) ? line : { ...line, parts: [p.label, ...line.parts] }]
    }))
    return cells.some((c) => c.length > 0) ? [{ key: `${id}:${t.tenancyId}`, tenancyId: t.tenancyId, propertyId: id, name: t.tenantName, unit: `${name} · ${t.unitName}`, cells: cells.map((c) => (c.length > 0 ? c : [EMPTY_CELL])) }] : []
  }))
  return { columns: years.map((y) => ({ key: String(y), label: String(y) })), lines }
}

export type NoticeLine = { key: string; title: string; tenant: TenantRef; text: string }
// Der Hinweis gilt den Nachzahlungen bis zu seinem jüngsten Zeitraum: Er steht nur, wo der gezeigt ist
export function noticeLines(report: ResultHistoryReport, property: string | null = null): NoticeLine[] {
  return report.tenants.flatMap((t) => {
    const at = report.periods.findIndex((p) => p.key === t.notice?.toKey)
    return t.notice && t.cells[at] ? [{ key: `${report.propertyId}:${t.tenancyId}`, title: `${t.tenantName} (${property === null ? '' : `${property} · `}${t.unitName})`, tenant: { tenancyId: t.tenancyId, propertyId: report.propertyId, name: t.tenantName }, text: noticeText(t.notice) }] : []
  })
}

// Je Zeitraum mit Ergebnis die Summe der Nachzahlungen und der Guthaben (Cent, positiv)
export type ResultChart = { categories: string[]; series: ChartSeries[] }
export function resultHistoryChart(sums: readonly Pick<SumLine, 'label' | 'sums'>[]): ResultChart | null {
  const shown = sums.filter((p) => p.sums.total.count > 0)
  if (shown.length === 0) return null
  return {
    categories: shown.map((p) => p.label),
    series: [
      { key: 'backPayment', label: 'Nachzahlungen', values: shown.map((p) => p.sums.total.backPaymentCents) },
      { key: 'credit', label: 'Guthaben', values: shown.map((p) => p.sums.total.creditCents) },
    ],
  }
}

// ---------- Ansicht ----------

function spanOf(parts: readonly Shown[]): string {
  const years = resultYears(parts)
  const [first, last] = [years[0], years.at(-1)]
  return first !== undefined && last !== undefined ? spanText({ from: first, to: last }) : ''
}

export type PropertySum = { key: string; name: string; note: string; cells: string[] }
// `span`: die Jahre dieses Objekts; `notes`: was zum Objekt zu sagen ist; `hints`: Zahl der Hinweise darin
export type ResultBlock = { hints: number; notes: string[]; id: string; name: string; span: string; periods: PeriodLine[]; table: TenantTable; printTable: TenantTable; notices: NoticeLine[]; sum: string }
export type ResultHistoryView = {
  several: boolean
  parts: Shown[]
  periods: PeriodLine[]
  chart: ResultChart | null
  perProperty: { rows: PropertySum[]; foot: PropertySum } | null
  // Nach Objekt gruppiert; sonst eine Tabelle je Mieter über alle
  blocks: ResultBlock[]
  table: TenantTable
  printTable: TenantTable
  notices: NoticeLine[]
  span: string
  gaps: string[]
  // Was sonst zu sagen ist, nur Bildschirm und Blatt: Der Datei fehlt nichts davon
  remarks: string[]
  empty: boolean
}

// Im Druck höchstens die jüngsten `PRINT_PERIODS` Zeiträume: je Zeitraum eine Spalte der Tabelle je Mieter, Beträge brechen
// nicht um (Fall `ergebnisse-ueber-die-jahre` in scripts/print-width-views.mjs). Ansicht und CSV nennen alle.
export const PRINT_PERIODS = 5
export const printedNote = (count: number): string => (count > PRINT_PERIODS ? `Im Druck die letzten fünf von ${count} Zeiträumen; alle stehen in der Tabelle davor, in der Ansicht und in der CSV-Datei.` : '')

const AMOUNTS = ['Kosten', 'Vorauszahlungen', 'Deckung', 'Nachzahlungen', 'Guthaben', 'Ergebnis'] as const
export const RESULT_COLUMNS = AMOUNTS
export const resultCells = (l: PeriodLine): string[] => [l.costs, l.prepayments, l.coverage, l.backPayment, l.credit, l.balance]

export function resultHistoryView(given: readonly HistoryPart[], filter: ReportFilter, range: YearRange | null, grouped: boolean, several = given.length > 1): ResultHistoryView {
  const unit = unitTest(filter)
  const settlement = settlementTest(filter)
  const narrowed = unit !== null || settlement !== null
  const cut = given.map((p) => ({ id: p.id, name: p.name, ownedFrom: p.ownedFrom, tenancies: p.tenancies, report: cutYears(p.report, range) }))
  const each = cut.map(({ tenancies, ...p }) => ({ ...p, report: narrowResults(p.report, unit && ((id) => { const facts = tenancies.get(id); return facts !== undefined && unit(facts) }), settlement) }))
  const quiet = each.filter((p) => p.report.periods.length === 0)
  // Ein Zeitraum, der sich nicht lesen ließ, bleibt auch gefiltert genannt: Vielleicht gehörte dort etwas dazu
  const silent = (p: Shown): boolean => narrowed && p.report.tenants.length === 0 && p.report.periods.every((q) => q.problems.length === 0)
  const unmatched = each.filter((p) => p.report.periods.length > 0 && silent(p))
  const parts = each.filter((p) => p.report.periods.length > 0 && !unmatched.includes(p))
  const count = (list: readonly Shown[]): number => list.reduce((a, p) => a + p.report.tenants.reduce((n, t) => n + t.cells.reduce((m, c) => m + (c ? c.entries.length + (c.unsettled ? 1 : 0) : 0), 0), 0), 0)
  const left = count(cut) - count(each)
  const without = narrowed ? NO_MATCH : NO_RESULT
  const sums = several ? sumYears(parts, narrowed) : parts.flatMap((p) => p.report.periods.map((q, i) => periodSum(q, !narrowed || hasCells(p.report, i))))
  const spans = (p: Shown): ShownSpan[] => p.report.periods.filter((_, i) => hasCells(p.report, i))
  const bought = (p: Shown): string[] => ownershipNotes('Ergebnisse', p.ownedFrom ?? null, spans(p))
  const total = (list: readonly Shown[]): OverviewSplitSums => list.reduce((s, p) => p.report.periods.reduce((x, q) => addSplit(x, q.sums), s), zero())
  const sumRow = (key: string, name: string, list: readonly Shown[]): PropertySum => {
    const labels = key === 'summe' ? [] : list.flatMap((p) => p.report.periods.filter((q) => q.problems.length > 0).map((q) => q.label))
    return { key, name, note: labels.length > 0 ? `Unvollständig ${labels.join(', ')}, Grund oben.` : '', cells: resultCells(lineOf({ key, label: name, stand: '', problems: [], sums: total(list) }, without)) }
  }
  const offCalendar = parts.filter((p) => p.report.periods.some((q) => !q.from.endsWith('-01-01'))).map((p) => p.name)
  return {
    several, parts, periods: sums.map((s) => lineOf(s, without)), chart: resultHistoryChart(sums),
    perProperty: several ? { rows: parts.map((p) => sumRow(p.id, p.name, [p])), foot: sumRow('summe', `Summe über ${parts.length} ${parts.length === 1 ? 'Objekt' : 'Objekte'}`, parts) } : null,
    blocks: several && grouped ? parts.map((p) => ({
      id: p.id, name: p.name, span: spanOf([p]), periods: periodLines(p.report, without, narrowed), notes: bought(p),
      hints: bought(p).length + noticeLines(p.report).length + new Set(p.report.periods.flatMap((q) => periodSum(q).problems)).size, table: tenantTable(p.report), printTable: tenantTable(p.report, PRINT_PERIODS), notices: noticeLines(p.report),
      sum: sumRow(p.id, p.name, [p]).cells.at(-1) ?? '',
    })) : [],
    table: several ? mixedTenantTable(parts) : tenantTable(parts[0]?.report ?? NOTHING), printTable: several ? mixedTenantTable(parts, PRINT_PERIODS) : tenantTable(parts[0]?.report ?? NOTHING, PRINT_PERIODS),
    notices: parts.flatMap((p) => noticeLines(p.report, several ? p.name : null)),
    span: spanOf(parts),
    empty: parts.length === 0,
    gaps: [
      left > 0 ? `Nicht enthalten: ${countText(left)}, die der Filter weglässt.` : '',
      several && quiet.length > 0 ? `Ohne Abrechnung mit Kosten${range ? ` ${spanText(range)}` : ''}: ${namesText(quiet.map((p) => p.name))}.` : '',
      several && unmatched.length > 0 ? `Ohne Abrechnung zu dieser Auswahl: ${namesText(unmatched.map((p) => p.name))}.` : '',
    ].filter((t) => t !== ''),
    remarks: [
      ...(several ? ownershipSummary('Ergebnisse', parts.map((p) => ({ name: p.name, ownedFrom: p.ownedFrom ?? null, spans: spans(p) })), grouped) : parts.flatMap(bought)),
      several && offCalendar.length > 0 ? `Nicht nach dem Kalenderjahr rechnen ab: ${namesText(offCalendar)}.` : '',
    ].filter((t) => t !== ''),
  }
}
const NOTHING: ResultHistoryReport = { propertyId: '', propertyName: '', today: '', periods: [], tenants: [] }

// ---------- Blatt ----------

const num = (label: string): PrintColumn => ({ label, num: true })
const wide = (label: string): PrintColumn => ({ label, num: true, wraps: true })
export function resultHistoryPrint(v: ResultHistoryView, place: string, facts: PrintList['facts']): PrintList {
  const byPeriod = (name: string, span: string, first: string, periods: readonly PeriodLine[], notes: string[], ownPage: boolean): PrintSection => ({
    title: `${name} · Summe je ${first} · ${span}`, headed: true, ...(ownPage ? { ownPage } : {}), columns: [{ label: first }, { label: 'Stand' }, ...AMOUNTS.slice(0, -1).map(num), wide('Ergebnis')],
    groups: [{ head: null, rows: periods.map((l) => [l.label, l.stand, ...resultCells(l)]) }], notes: [...groupedNotes(periods.map((l) => ({ label: l.label, notes: l.problems }))), ...notes],
  })
  const byTenant = (name: string, table: TenantTable, count: number, notices: readonly NoticeLine[]): PrintSection => ({
    title: `${name} · Ergebnis je Mieter`, headed: true, columns: [{ label: 'Mieter' }, ...table.columns.map((c) => wide(c.label))],
    groups: [{ head: null, rows: table.lines.map((t) => [`${t.name}\n${t.unit}`, ...t.cells.map((lines) => lines.flatMap((c) => [c.result, ...c.parts, ...(c.note === '' ? [] : [c.note])]).join('\n'))]) }],
    notes: [printedNote(count), ...notices.map((n) => `${n.title}: ${n.text}`)].filter((t) => t !== ''),
  })
  const noted = v.perProperty?.rows.some((r) => r.note !== '') ?? false
  const row = (s: PropertySum): string[] => [s.name, ...s.cells, ...(noted ? [s.note] : [])]
  return {
    title: RESULT_HISTORY_TITLE, facts, columns: [], rows: [],
    sections: [
      // Was gezählt ist, gleich auf der ersten Seite
      byPeriod(place, v.span, v.several ? 'Abrechnungsjahr' : 'Zeitraum', v.periods, [...v.gaps, ...v.remarks, RESULT_HISTORY_NOTE], false),
      ...(v.perProperty ? [{ title: `Summe je Objekt · ${v.span}`, headed: true as const, columns: [{ label: 'Objekt' }, ...AMOUNTS.slice(0, -1).map(num), wide('Ergebnis'), ...(noted ? [{ label: 'Hinweis' }] : [])], groups: [{ head: null, rows: v.perProperty.rows.map(row), foot: row(v.perProperty.foot) }] }] : []),
      ...(v.blocks.length > 0
        ? v.blocks.flatMap((b) => [byPeriod(b.name, b.span, 'Zeitraum', b.periods, b.notes, true), byTenant(b.name, b.printTable, b.table.columns.length, b.notices)])
        : [byTenant(place, v.printTable, v.table.columns.length, v.notices)]),
    ],
  }
}
