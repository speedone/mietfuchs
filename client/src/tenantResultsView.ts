// „Ergebnis je Mieter“ über mehrere Objekte, gefiltert und gruppiert (#1144), als reine Regel. Jede Zahl stammt aus der
// Übersicht des Servers (abgeschlossen: der eingefrorene Stand); hier werden nur Zeilen weggelassen und Cent addiert. Was keine
// Abrechnung oder kein Ergebnis hat, steht mit seinem Grund da und nie als 0. Texte der Zeilen in tenantOverviewView.ts.
import { addSplit, emptySums, hasResult, overviewCsv, sumsOf } from '../../shared/tenantOverviewCsv.ts'
import type { OverviewPart, OverviewRow, OverviewSplitSums, OverviewSums } from '../../shared/tenantOverview.ts'
import { fmtDate, fmtEuro } from './api'
import { overallLabel } from './costsByUnitView'
import { resultText } from './settlementOverview'
import { NO_VALUE, rowView, standShort, standText, type RowView } from './tenantOverviewView'
import { settlementTest, unitTest, type GroupingId, type ReportFilter, type SettlementFacts, type UnitFacts } from './reportFilter'
import type { PrintColumn, PrintList, PrintSection } from './printList'

// `parts`: je Abrechnungszeitraum, der im Jahr beginnt, einer (nach einer Umstellung zwei); `tenancies`: Nutzungsart und Fläche
// der Einheit von heute je Mietverhältnis
export type ResultsPart = { id: string; name: string; parts: readonly OverviewPart[]; tenancies: ReadonlyMap<string, UnitFacts> }
// `tenancyId` und `propertyId`: die Akte des Mieters, die sein Name öffnet
export type ResultsRow = RowView & { tenancyId: string; propertyId: string }
export type ResultsBlock = {
  key: string
  title: string | null
  // Zeitraum und Stand der Abrechnung
  about: string | null
  // Nicht lesbar, Abweichung vom Abschluss
  remarks: string[]
  // Der Satz statt der Tabelle
  empty: string | null
  rows: ResultsRow[]
  sums: OverviewSplitSums
}
// Eine Übersicht vor den Gruppen: Beschriftung und sechs Zahlen je Zeile (`RESULT_SUM_COLUMNS`)
export type ResultsSummary = { kind: 'property' | 'status' | 'kinds'; title: string; first: string; rows: { key: string; cells: string[] }[]; foot: string[] }
export type ResultsView = {
  // Für die Datei: was gezeigt wird, je Objekt und Zeitraum
  parts: OverviewPart[]
  several: boolean
  grouping: GroupingId
  year: number
  blocks: ResultsBlock[]
  perProperty: { id: string; name: string; sums: OverviewSplitSums }[]
  summaries: ResultsSummary[]
  total: OverviewSplitSums
  hidden: { sums: OverviewSplitSums; withoutResult: number }
  // Was über mehrere Objekte sonst niemand sähe: verschiedene Zeiträume, Objekte ohne Abrechnung oder ohne Ergebnis
  gaps: string[]
  // Objekte ohne eine Zeile in der Datei (die nur Abrechnungen und Lesefehler nennt)
  notInFile: string[]
  empty: boolean
}

export function settlementFacts(r: OverviewRow, part: Pick<OverviewPart, 'state'>): SettlementFacts {
  return { stage: (r.settled ? r.state : part.state).kind, result: !hasResult(r) || r.balanceCents === 0 ? null : r.balanceCents > 0 ? 'credit' : 'backPayment' }
}

const zero = (): OverviewSplitSums => ({ operating: emptySums(), heating: emptySums(), total: emptySums() })
const addAll = (list: readonly { sums: OverviewSplitSums }[]): OverviewSplitSums => list.reduce((s, x) => addSplit(s, x.sums), zero())

const STAGES = ['draft', 'closed', 'sent'] as const
const STAGE_TITLES = { draft: 'Entwurf', closed: 'Abgeschlossen', sent: 'Versendet' } as const

export const countText = (n: number): string => `${n} ${n === 1 ? 'Abrechnung' : 'Abrechnungen'}`
const NAMES_UP_TO = 8
export const namesText = (names: readonly string[]): string => {
  const unique = [...new Set(names)]
  return unique.length <= NAMES_UP_TO ? unique.join(', ') : `${unique.slice(0, NAMES_UP_TO).join(', ')} und ${unique.length - NAMES_UP_TO} weitere`
}

type Named = { name: string; part: OverviewPart }
// Was über ein Objekt gilt, aus allen; was über einzelne Zeilen, nur aus den gezeigten (die übrigen nennt „Nicht enthalten“)
function gapsOf(all: readonly Named[], shown: readonly Named[], year: number): string[] {
  const names = (test: (p: OverviewPart) => boolean, list = all): string[] => list.filter((x) => test(x.part)).map((x) => x.name)
  const line = (text: string, list: readonly string[]): string[] => (list.length > 0 ? [`${text}: ${namesText(list)}.`] : [])
  const periods = [...new Set(all.flatMap((x) => (x.part.period && x.part.rows.length > 0 ? [x.part.period.label] : [])))]
  const open = shown.map((x) => ({ name: x.name, n: x.part.rows.filter((r) => r.settled && !hasResult(r)).length })).filter((x) => x.n > 0)
  return [
    ...(periods.length > 1 ? [`Die Abrechnungszeiträume sind verschieden: ${periods.map((l) => `${l} (${namesText(names((p) => p.rows.length > 0 && p.period?.label === l))})`).join(', ')}.`] : []),
    ...line(`Im Jahr ${year} beginnt kein Abrechnungszeitraum, deshalb keine Abrechnung`, names((p) => p.period === null)),
    ...line('Keine Mietverhältnisse, deshalb keine Abrechnung', names((p) => p.period !== null && p.rows.length === 0 && p.problems.length === 0)),
    ...(open.length > 0 ? [`Noch ohne Ergebnis und in keiner Summe: ${countText(open.reduce((s, x) => s + x.n, 0))} (${namesText(open.map((x) => x.name))}).`] : []),
    ...line('Vorläufig, weil die Heizkostenabrechnung noch Fehler hat', names((p) => p.rows.some((r) => r.settled && r.caveat === 'errors'), shown)),
    ...line('Nicht vollständig lesbar, in den Summen fehlt etwas', names((p) => p.problems.length > 0)),
  ]
}

const sumCells = (s: OverviewSums): string[] =>
  s.count === 0 ? Array<string>(6).fill(NO_VALUE) : [String(s.count), fmtEuro(s.costsCents), fmtEuro(s.prepaymentCents), fmtEuro(s.creditCents), fmtEuro(s.backPaymentCents), resultText(s.balanceCents)]
export const RESULT_SUM_COLUMNS = ['Abrechnungen', 'Kosten', 'Vorauszahlungen', 'Guthaben', 'Nachzahlungen', 'Saldo'] as const

// `several`: mehrere Objekte gewählt, auch wenn sich nur eines laden ließ
export function resultsView(given: readonly ResultsPart[], filter: ReportFilter, grouping: GroupingId, year: number, several = given.length > 1): ResultsView {
  const unit = unitTest(filter)
  const settlement = settlementTest(filter)
  const narrowed = unit !== null || settlement !== null
  const all = given.flatMap((p) => p.parts.map((part) => ({ ...p, part, labelled: p.parts.length > 1 })))
  const shown = all.map((x) => {
    if (!narrowed) return x
    const rows = x.part.rows.filter((r) => {
      const facts = x.tenancies.get(r.tenancyId)
      return (unit === null || (facts !== undefined && unit(facts))) && (settlement === null || settlement(settlementFacts(r, x.part)))
    })
    return { ...x, part: { ...x.part, rows, sums: sumsOf(rows) } }
  })
  type Shown = (typeof shown)[number]

  const remarksOf = (p: OverviewPart): string[] => [...(p.deviation !== null ? [p.deviation] : []), ...p.problems.map((t) => `Nicht lesbar: ${t}`)]
  // Zeilen mehrerer Abrechnungen in einer Tabelle nennen Objekt und Stand selbst
  const fileOf = (x: Shown, r: OverviewRow) => ({ tenancyId: r.tenancyId, propertyId: x.id })
  const mixedRow = (x: Shown, r: OverviewRow, i: number): ResultsRow => {
    const v = rowView(r, `${x.id}|${x.part.period?.key ?? ''}|${r.tenancyId}|${i}`)
    const place = { ...fileOf(x, r), ...(several ? { unit: `${x.name} · ${v.unit}` } : {}) }
    return v.settled && r.settled && v.periodNote === null ? { ...v, ...place, periodNote: standShort(r.state) } : { ...v, ...place }
  }
  const mixed = (key: string, title: string | null, keep: (r: OverviewRow, x: Shown) => boolean): ResultsBlock => {
    const kept = shown.map((x) => ({ x, rows: x.part.rows.filter((r) => keep(r, x)) }))
    return {
      key, title, about: null, remarks: [], empty: null, sums: sumsOf(kept.flatMap((k) => k.rows)),
      rows: kept.flatMap(({ x, rows }) => rows.map((r, i) => mixedRow(x, r, i))),
    }
  }
  const single = (x: Shown): ResultsBlock => {
    const p = x.part
    return {
      key: `${x.id}|${p.period?.key ?? ''}`, title: x.labelled && p.period ? `${x.name}, ${p.period.label}` : x.name,
      about: p.period ? `Zeitraum ${fmtDate(p.period.from)} – ${fmtDate(p.period.to)} · ${standText(p.state)}` : null,
      remarks: remarksOf(p),
      empty: p.period === null ? `Für „${x.name}“ beginnt im Jahr ${year} kein Abrechnungszeitraum, deshalb gibt es hier keine Abrechnung.`
        : p.rows.length > 0 || p.problems.length > 0 ? null
          : narrowed ? 'Zu dieser Auswahl gibt es keine Abrechnung.' : `Für „${x.name}“ gibt es im Zeitraum ${p.period.label} keine Mietverhältnisse und damit keine Abrechnung.`,
      rows: p.rows.map((r, i) => ({ ...rowView(r, `${r.tenancyId}|${i}`), ...fileOf(x, r) })), sums: p.sums,
    }
  }
  const perPart = grouping === 'property' || (grouping === 'none' && !several)
  const blocks = grouping === 'status'
    ? STAGES.map((s) => mixed(s, STAGE_TITLES[s], (r, x) => settlementFacts(r, x.part).stage === s)).filter((b) => b.rows.length > 0)
    : perPart
      ? shown.filter((x) => !narrowed || !several || x.part.rows.length > 0).map(single)
      : [mixed('alle', null, () => true)]
  const total = addAll(shown.map((x) => x.part))
  const perProperty = given.map((p) => ({ id: p.id, name: p.name, sums: addAll(shown.filter((x) => x.id === p.id).map((x) => x.part)) }))
  const footLabel = several ? overallLabel(given.length) : 'Summe'
  const foot = [footLabel, ...sumCells(total.total)]
  const summaries: ResultsSummary[] = [
    ...(grouping === 'status' ? [{ kind: 'status' as const, title: 'Summe je Stand', first: 'Stand', foot, rows: blocks.map((b) => ({ key: b.key, cells: [b.title ?? '', ...sumCells(b.sums.total)] })) }] : []),
    ...(several ? [{ kind: 'property' as const, title: 'Summe je Objekt', first: 'Objekt', foot, rows: perProperty.map((p) => ({ key: p.id, cells: [p.name, ...sumCells(p.sums.total)] })) }] : []),
    // Betriebs- und Heizkosten getrennt nur, wo es Heizkostenabrechnungen gibt
    ...(total.heating.count > 0
      ? [{ kind: 'kinds' as const, title: 'Summe je Abrechnung', first: 'Abrechnung', foot, rows: [{ key: 'operating', cells: ['Betriebskosten', ...sumCells(total.operating)] }, { key: 'heating', cells: ['Heizkosten', ...sumCells(total.heating)] }] }]
      : several || grouping === 'status' ? [] : [{ kind: 'kinds' as const, title: 'Summe', first: '', foot, rows: [] }]),
  ]
  const dropped = all.flatMap((x, i) => { const kept = new Set(shown[i]?.part.rows); return x.part.rows.filter((r) => !kept.has(r)) })
  return {
    // Über mehrere Objekte der Name wie auf der Seite („Ohne Namen“); die Datei eines Objekts bleibt, wie sie war
    parts: shown.map((x) => (several && x.part.propertyName !== x.name ? { ...x.part, propertyName: x.name } : x.part)),
    several, grouping, year, blocks, perProperty, summaries, total,
    hidden: { sums: sumsOf(dropped), withoutResult: dropped.filter((r) => !hasResult(r)).length },
    gaps: [...(several ? gapsOf(all, shown, year) : []), ...(perPart ? [] : all.flatMap((x) => remarksOf(x.part).map((t) => (several ? `${x.name}: ${t}` : t))))],
    notInFile: given.filter((p) => p.parts.every((x) => x.rows.length === 0 && x.problems.length === 0)).map((p) => p.name),
    empty: shown.every((x) => x.part.rows.length === 0),
  }
}

export function hiddenResultsText({ hidden }: Pick<ResultsView, 'hidden'>): string | null {
  const t = hidden.sums.total
  const n = hidden.withoutResult
  const parts = [
    ...(t.count > 0 ? [`${countText(t.count)} (Guthaben ${fmtEuro(t.creditCents)}, Nachzahlungen ${fmtEuro(t.backPaymentCents)})`] : []),
    ...(n > 0 ? [`${n} ${n === 1 ? 'Mietverhältnis' : 'Mietverhältnisse'} ohne Ergebnis`] : []),
  ]
  return parts.length > 0 ? `Nicht enthalten: ${parts.join(' und ')}.` : null
}
export const blockFootLabel = (v: Pick<ResultsView, 'several' | 'grouping'>, b: Pick<ResultsBlock, 'title' | 'sums'>): string =>
  `Summe${b.title !== null && (v.several || v.grouping === 'status') ? ` ${b.title}` : ''} (${countText(b.sums.total.count)})`

// Kosten, Vorauszahlungen und Ergebnis unter einer Tabelle; ohne eine Abrechnung mit Ergebnis gibt es nichts zu summieren
export function blockFoot({ sums: { total: s } }: Pick<ResultsBlock, 'sums'>): [string, string, string] {
  return s.count === 0 ? [NO_VALUE, NO_VALUE, NO_VALUE] : [fmtEuro(s.costsCents), fmtEuro(s.prepaymentCents), resultText(s.balanceCents)]
}

// ---------- Datei und Blatt ----------

export const resultsCsv = (v: ResultsView, tenantNumbers: ReadonlyMap<string, string>): string =>
  overviewCsv({ scope: v.several ? 'all' : 'property', year: v.year, parts: v.parts, sums: v.total }, tenantNumbers)

export const RESULTS_NOTE = 'Die Zahlen sind die der Abrechnungen; bei abgeschlossenen Abrechnungen der eingefrorene Stand. Die neue Vorauszahlung steht, wie der Brief sie nennt.'
// „neu 65,00 € ab Mai 2026“: die Zeilen der Spalte „Vorauszahlung je Monat“, Tabelle und Blatt gleich
export const prepaymentLines = (r: Extract<RowView, { settled: true }>): string[] => [
  ...(r.before !== NO_VALUE ? [`bisher ${r.before}`] : []),
  ...(r.next !== NO_VALUE ? [`neu ${r.next}${r.from !== NO_VALUE ? ` ab ${r.from}` : ''}`] : []),
  ...(r.change !== NO_VALUE ? [r.change] : []),
]
const ROW_COLUMNS: PrintColumn[] = [{ label: 'Mieter und Wohnung' }, { label: 'Zeitraum' }, { label: 'Kosten', num: true }, { label: 'Vorauszahlungen', num: true }, { label: 'Ergebnis', num: true, wraps: true }, { label: 'Vorauszahlung je Monat' }]
const lines = (...l: (string | null)[]): string => l.filter((x) => x !== null).join('\n')
const printRow = (r: RowView): string[] => r.settled
  ? [lines(r.tenant, r.unit, r.source), lines(r.period, r.periodNote), r.costs, lines(r.prepayments, r.prepaymentNote), r.result, [...prepaymentLines(r), ...r.notes].join('\n')]
  : [lines(r.tenant, r.unit), r.reason, '', '', '', '']

export function resultsPrint(v: ResultsView, facts: PrintList['facts']): PrintList {
  const hidden = hiddenResultsText(v)
  const sections: PrintSection[] = [
    ...v.summaries.map((s): PrintSection => ({ title: s.title, columns: [{ label: s.first }, ...RESULT_SUM_COLUMNS.map((label) => ({ label, num: true as const }))], groups: [{ head: null, rows: s.rows.map((r) => r.cells), foot: s.foot }] })),
    ...v.blocks.filter((b) => b.rows.length > 0).map((b): PrintSection => ({
      title: [b.title, b.about].filter((t) => t !== null).join(' · ') || null, notes: b.remarks,
      groups: [{ head: null, rows: b.rows.map(printRow), foot: [blockFootLabel(v, b), '', ...blockFoot(b), ''] }],
    })),
  ]
  return {
    title: `Ergebnis je Mieter ${v.year}`, facts, columns: ROW_COLUMNS, rows: [],
    // Was fehlt, steht direkt unter der ersten Gesamtsumme
    sections: sections.map((s, i) => (i === 0 && hidden !== null ? { ...s, notes: [hidden, ...(s.notes ?? [])] } : s)),
    notes: [...v.gaps, ...v.blocks.filter((b) => b.rows.length === 0).flatMap((b) => b.remarks.map((t) => (b.title !== null ? `${b.title}: ${t}` : t))), RESULTS_NOTE],
  }
}
