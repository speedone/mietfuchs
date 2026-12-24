// „Mieterhöhungen im Überblick“ als Bericht (#1145), rein. Termine, Kappungsgrenze und Mehrbetrag rechnet der Server; Stände und Zellen
// sind die des Fensters im Reiter „Mietverhältnisse“ (rentIncreaseOverview.ts). Vergleichsmiete und Mindestbetrag gibt man dort ein,
// hier gelten sie nicht: Ein Bericht hat keine Eingaben, und ein gemerkter Mindestbetrag änderte still den Stand.
import { fmtArea, fmtDate, fmtEuro } from './api'
import { overallLabel } from './costsByUnitView'
import { listCsv } from './listExport'
import type { PrintList } from './printList'
import { stateTest, unitTest, type GroupingId, type ReportFilter } from './reportFilter'
import { amount, printTable, reportTable, tenantIn, type ReportCell, type ReportColumn, type ReportTable } from './reportList'
import { capLines, earliestLines, hasResult, increaseLines, increaseState, INCREASE_LABELS, notResidentialText, overviewSpec, overviewViewRows, shownIncrease, whyText, type IncreaseState, type OverviewViewRow } from './rentIncreaseOverview'
import { applyTable, EMPTY_TABLE_STATE } from './tableView'
import { INCLUSIVE_NOTE, perM2Text } from './unitTable'
import type { RentIncreaseRoundMembers } from '../../shared/types.ts'
import type { RentIncreaseOverview } from './types'

export const INCREASES_TITLE = 'Mieterhöhungen im Überblick'
export const INCREASES_NOTE = 'Je laufendem Mietverhältnis über Wohnraum: ab wann eine Erhöhung bis zur Vergleichsmiete frühestens geht und wie viel die Kappungsgrenze höchstens zulässt. '
  + 'Die Vergleichsmiete ist hier nicht geprüft; sie kann weniger erlauben. Eintragen können Sie sie im Reiter „Mietverhältnisse“ unter „Mieterhöhungen im Überblick“. '
  + 'Angenommen ist, dass alle Änderungen der Kaltmiete eingetragen sind, die Wohnung nicht preisgebunden ist und keine Fördermittel geflossen sind.'

export type IncreasePart = { id: string; name: string; data: RentIncreaseOverview; archivedOn: string | null }
export type IncreaseBlock = { key: string; title: string | null; sum: string; table: ReportTable }
export type IncreaseView = {
  several: boolean
  rows: OverviewViewRow[]
  // #1154: nur für die Spalte der Datei; jede Antwort nennt alle Runden
  rounds: readonly RentIncreaseRoundMembers[]
  blocks: IncreaseBlock[]
  perProperty: ReportTable | null
  total: string
  hidden: string | null
  notes: string[]
  empty: boolean
}
export const increaseRows = (p: Pick<IncreasePart, 'data' | 'name'>): OverviewViewRow[] => overviewViewRows(p.data.rows, null, false).map((r) => ({ ...r, propertyName: p.name }))

const columnsFor = (withProperty: boolean): ReportColumn<OverviewViewRow>[] => [
  // Wer und wo in einer Spalte, je m² unter der Miete: Mit eigenen Spalten rollte die Tabelle bei 1280 px seitlich
  { label: 'Wohnung und Mieter', lines: (r) => [[r.unitName, r.areaM2 > 0 ? fmtArea(r.areaM2).replace(/ /g, '\u00a0') : ''].filter((t) => t !== '').join(', '), r.tenantName, withProperty ? r.propertyName : ''], tenants: tenantIn(1) },
  { label: 'Stand', lines: (r) => [r.statusLabel, ...(hasResult(r) ? r.statusNotes : whyText(r))] },
  { label: 'Kaltmiete', num: true, wraps: true, lines: (r) => [r.rentTodayCents !== null ? fmtEuro(r.rentTodayCents) : 'nicht erfasst', r.perM2Cents !== null ? `${perM2Text(r.perM2Cents)}\u00a0je\u00a0m²` : '', r.inclusive ? INCLUSIVE_NOTE : ''] },
  { label: 'Unverändert seit', lines: (r) => [r.currentSince ? fmtDate(r.currentSince) : ''] },
  { label: 'Frühester Zugang', lines: (r) => (hasResult(r) ? earliestLines(r) : []) },
  { label: 'Kappungsgrenze', num: true, wraps: true, lines: (r) => (hasResult(r) ? capLines(r, false) : []) },
  { label: 'Mehrbetrag', num: true, wraps: true, lines: (r) => (hasResult(r) ? increaseLines(r, false) : []) },
]
const count = (rows: readonly OverviewViewRow[], state: IncreaseState): number => rows.filter((r) => increaseState(r) === state).length
// Ohne eine Zeile mit Betrag keiner, statt 0
const moreCents = (rows: readonly OverviewViewRow[]): number | null => { const list = rows.flatMap((r) => shownIncrease(r) ?? []); return list.length === 0 ? null : list.reduce((a, b) => a + b, 0) }
const tenancies = (n: number): string => `${n} ${n === 1 ? 'Mietverhältnis' : 'Mietverhältnisse'}`
// Jetzt und später je mit eigenem Betrag: zusammen gälte er erst mit dem letzten Termin
const stateText = (rows: readonly OverviewViewRow[], state: IncreaseState, word: string, before: string, after: string): string => {
  const c = moreCents(rows.filter((r) => increaseState(r) === state))
  return `${count(rows, state)} ${word}${c === null ? '' : ` (${before}${fmtEuro(c)}${after})`}`
}
const sumText = (rows: readonly OverviewViewRow[]): string => [
  tenancies(rows.length), stateText(rows, 'now', 'jetzt möglich', 'höchstens ', ' im Monat'),
  count(rows, 'later') > 0 ? count(rows, 'now') > 0 ? stateText(rows, 'later', 'später', '', '') : stateText(rows, 'later', 'später', 'höchstens ', ' im Monat') : '',
].filter((t) => t !== '').join(', ')
// Der Mindestbetrag des Fensters bleibt gemerkt; wer ihn dort gesetzt hat, vermisst ihn hier
export const minimumNote = (cents: number | null): string | null => (cents === null ? null : `Ihr Mindestbetrag von ${fmtEuro(cents)} aus dem Fenster gilt hier nicht.`)

export function rentIncreaseView(parts: readonly IncreasePart[], filter: ReportFilter, grouping: GroupingId, several: boolean): IncreaseView {
  const byUnit = unitTest(filter)
  const byState = stateTest(filter, 'increase')
  const list = parts.map((p) => {
    const all = increaseRows(p)
    // Die Nutzungsart kennt der Bericht nicht (er zeigt nur Wohnraum), gefiltert wird nur nach Fläche
    return { p, all, rows: all.filter((r) => (!byUnit || byUnit({ kind: r.unitKind ?? 'wohnung', areaM2: r.areaM2 > 0 ? r.areaM2 : null })) && (!byState || byState(increaseState(r)))) }
  })
  const rows = list.flatMap((x) => x.rows)
  const left = list.reduce((a, x) => a + x.all.length - x.rows.length, 0)
  const block = (key: string, title: string | null, own: readonly OverviewViewRow[], withProperty: boolean): IncreaseBlock =>
    ({ key, title, sum: sumText(own), table: reportTable(`${INCREASES_TITLE}${title === null ? '' : `: ${title}`}`, columnsFor(withProperty), own, (r) => r.key) })
  const states = Object.keys(INCREASE_LABELS) as IncreaseState[]
  const blocks = several && grouping === 'property'
    ? list.filter((x) => x.rows.length > 0).map((x) => block(x.p.id, x.p.name, x.rows, false))
    : grouping === 'status'
      ? states.flatMap((s) => { const own = rows.filter((r) => increaseState(r) === s); return own.length > 0 ? [block(s, INCREASE_LABELS[s], own, several)] : [] })
      : rows.length > 0 ? [block('alle', null, rows, several)] : []
  const other = notResidentialText(parts.reduce((a, p) => a + p.data.notResidential, 0))
  const cells = (own: readonly OverviewViewRow[]): ReportCell[] => [[String(own.length)], [String(count(own, 'now'))], [String(count(own, 'later'))], [amount(moreCents(own))]]
  return {
    several, rows, rounds: parts[0]?.data.rounds ?? [], blocks, total: rows.length > 0 ? sumText(rows) : '', empty: rows.length === 0,
    hidden: left > 0 ? `Nicht enthalten: ${tenancies(left)}.` : null,
    notes: [
      ...(rows.some((r) => r.cap !== null && r.rentCapUnknown) ? ['Ob eine Verordnung die Kappungsgrenze auf 15 % senkt, steht am Objekt; ohne Angabe ist sicher mit 15 % gerechnet.'] : []),
      ...(other !== null ? [other] : []),
      ...(!several && parts[0]?.archivedOn ? [`Das Objekt ist archiviert seit ${fmtDate(parts[0].archivedOn)}.`] : []),
    ],
    perProperty: !several ? null : reportTable('Summe je Objekt', [
      { label: 'Objekt', lines: (x) => [x.p.name] },
      ...['Mietverhältnisse', 'Jetzt möglich', 'Später möglich', 'Mehrbetrag höchstens im Monat, jetzt und später'].map((label, i) => ({ label, num: true as const, lines: (x: (typeof list)[number]) => cells(x.rows)[i] ?? [] })),
    ], list, (x) => x.p.id, [[overallLabel(parts.length)], ...cells(rows)]),
  }
}

// Dieselbe Datei wie im Fenster des Reiters „Mietverhältnisse“, ohne Vergleichsmiete. Gruppen ändern sie nicht.
export function rentIncreaseCsv(v: Pick<IncreaseView, 'rows' | 'several' | 'rounds'>): string {
  const spec = overviewSpec({ all: v.several, rounds: v.rounds })
  return listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(v.rows, spec, EMPTY_TABLE_STATE) })
}

export function rentIncreasePrint(v: IncreaseView, facts: PrintList['facts']): PrintList {
  return {
    title: INCREASES_TITLE, facts, columns: [], rows: [],
    sections: [...(v.perProperty ? [printTable(v.perProperty, 'Summe je Objekt')] : []), ...v.blocks.map((b) => printTable(b.table, b.title, b.title === null ? [] : [`${b.sum}.`]))],
    total: v.total || null, notes: [...(v.hidden !== null ? [v.hidden] : []), ...v.notes, INCREASES_NOTE],
  }
}
