// „Kautionen“ über mehrere Objekte (#1145), als reine Regel. Zeilen, Summen und der Satz darunter sind die des Reiters im Mietkonto
// (depositOverview.ts), die Datei entsteht aus seiner `TableSpec`; hier werden nur Zeilen weggelassen und zusammengestellt.
import { fmtEuro } from './api'
import { overallLabel } from './costsByUnitView'
import { DEPOSIT_DEADLINE_TEXT } from './depositForm'
import { DEPOSIT_ATTENTION_LABELS, depositFootnotes, depositTotals, depositTotalsText, hasOpenDeposit, isDepositHeld, type depositOverview } from './depositOverview'
import { depositKey, depositTableRows, depositTableSpec, HANDED_OVER_LABEL, hasHandedOver, type DepositTableRow } from './depositTable'
import { listCsv } from './listExport'
import type { PrintList } from './printList'
import { stateTest, unitTest, type GroupingId, type ReportFilter, type UnitFacts } from './reportFilter'
import { amount, NO_AMOUNT, printTable, reportTable, tenantIn, type ReportCell, type ReportColumn, type ReportTable } from './reportList'
import { archivedLeftNote, archivedNotes } from './reportNotes'
import { applyTable, compareLabel, EMPTY_TABLE_STATE } from './tableView'
import { namesText } from './tenantResultsView'
import type { Tenancy } from './types'

export const DEPOSITS_TITLE = 'Kautionen'
export const DEPOSITS_NOTE = 'Der Stand ist, was laut den Kautionsbuchungen bei Ihnen liegt. Ohne Buchung gilt der Status aus den Stammdaten, und die Kaution zählt in keiner Summe. „Erträge“ sind die Zinsen einer angelegten Kaution, soweit gebucht.'

export type DepositsPart = {
  id: string; name: string
  overview: ReturnType<typeof depositOverview>
  tenancies: readonly Pick<Tenancy, 'id' | 'start' | 'end'>[]
  // Nutzungsart und Fläche je Mietverhältnis
  units: ReadonlyMap<string, UnitFacts>
  archivedOn: string | null; ownedFrom: string | null
}
export type DepositsBlock = { key: string; title: string | null; table: ReportTable; sum: string; notes: string[] }
export type DepositsView = {
  several: boolean
  rows: DepositTableRow[]
  blocks: DepositsBlock[]
  perProperty: ReportTable | null
  total: string
  hidden: string | null
  notes: string[]
  empty: boolean
}
export const depositState = (r: Pick<DepositTableRow, 'attention'>): 'todo' | 'quiet' => (r.attention !== null ? 'todo' : 'quiet')
// Die Merkmale einer Kaution im gemeinsamen Filter, für Auswahl und Anzahl gleich (#1252)
export const DEPOSIT_DIMS = {
  depositHeld: (r: DepositTableRow): string => (isDepositHeld(r) ? 'yes' : 'no'),
  depositStatus: (r: DepositTableRow): string => r.standing,
  depositForm: (r: DepositTableRow): string => r.form ?? 'none',
  deposit: depositState,
} as const

const booked = (rows: readonly DepositTableRow[]): number | null => (rows.some((r) => r.derived) ? depositTotals(rows).balanceCents : null)
const sumLine = (rows: readonly DepositTableRow[]): string => (booked(rows) === null ? 'Ohne Kautionsbuchung' : `Stand laut Buchungen ${amount(booked(rows))}`)
const columnsFor = (withProperty: boolean, handedOver: boolean): ReportColumn<DepositTableRow>[] => [
  { label: 'Mieter', lines: (r) => [r.tenantName, [r.unitName, r.period].filter((t) => t !== '').join(', '), withProperty ? r.partName : ''], tenants: (r, line) => tenantIn(0)({ ...r, propertyId: r.partId }, line) },
  { label: 'Vereinbart', num: true, wraps: true, lines: (r) => [amount(r.agreedCents), r.formLabel ?? ''] },
  { label: 'Eingegangen', num: true, lines: (r) => [amount(r.receivedCents)] },
  { label: 'Erträge', num: true, lines: (r) => [amount(r.interestCents)] },
  { label: 'Verrechnet oder ausgezahlt', num: true, ...(handedOver ? { wraps: true as const } : {}), lines: (r) => [amount(r.outCents)] },
  ...(handedOver ? [{ label: HANDED_OVER_LABEL, num: true as const, wraps: true as const, lines: (r: DepositTableRow) => [amount(r.handedOverCents)] }] : []),
  { label: 'Stand', num: true, lines: (r) => [amount(r.balanceCents)] },
  { label: 'Status', lines: (r) => [r.statusLabel, r.attention !== null ? DEPOSIT_ATTENTION_LABELS[r.attention] : '', ...r.notes, r.derived ? '' : 'keine Kautionsbuchung'] },
]

export function depositsView(parts: readonly DepositsPart[], filter: ReportFilter, grouping: GroupingId, several: boolean): DepositsView {
  const byUnit = unitTest(filter)
  const tests = (Object.keys(DEPOSIT_DIMS) as (keyof typeof DEPOSIT_DIMS)[]).flatMap((dim) => { const test = stateTest(filter, dim); return test ? [(r: DepositTableRow) => test(DEPOSIT_DIMS[dim](r))] : [] })
  // Wie im Reiter: Ein archiviertes Objekt steht da, solange dort Geld liegt oder etwas zu tun ist
  const quiet = (p: DepositsPart): boolean => several && p.archivedOn !== null && !hasOpenDeposit(p.overview.rows)
  // Lag dort je eine? Sonst wäre „keine mehr“ geraten
  const passed = (p: DepositsPart): boolean => p.overview.rows.some((r) => r.liable)
  const had = (p: DepositsPart): boolean => p.overview.rows.some((r) => r.derived || r.statusLabel === 'zurückgezahlt')
  const list = parts.filter((p) => !quiet(p)).map((p) => {
    const kept = (tenancyId: string): boolean => { const facts = p.units.get(tenancyId); return !byUnit || (facts !== undefined && byUnit(facts)) }
    const all = depositTableRows([{ id: p.id, name: p.name, rows: p.overview.rows }])
    return { p, all, rows: all.filter((r) => kept(r.tenancyId) && tests.every((test) => test(r))), without: p.overview.withoutDeposit.filter((t) => kept(t.tenancyId)) }
  })
  const rows = list.flatMap((x) => x.rows)
  // Eine Übergabe an den Erwerber (#1169) bekommt ihre Spalte in jedem Block, sonst hätten die Tabellen verschiedene Köpfe
  const handedOver = hasHandedOver(rows)
  const kept = new Set(rows)
  const left = list.flatMap((x) => x.all.filter((r) => !kept.has(r)))
  const grouped = several && grouping === 'property'
  const block = (key: string, title: string | null, own: readonly DepositTableRow[], withProperty: boolean): DepositsBlock => {
    const t = depositTotals(own)
    const foot: ReportCell[] | null = booked(own) === null ? null : [['Summe laut Buchungen'], [''], [fmtEuro(t.receivedCents)], [fmtEuro(t.interestCents)], [fmtEuro(t.outCents)], ...(handedOver ? [[fmtEuro(t.handedOverCents)]] : []), [fmtEuro(t.balanceCents)], ['']]
    return { key, title, sum: sumLine(own), notes: [], table: reportTable(`${DEPOSITS_TITLE}${title === null ? '' : `: ${title}`}`, columnsFor(withProperty, handedOver), own, depositKey, foot) }
  }
  const labels = [...new Set(rows.map((r) => r.statusLabel))].sort(compareLabel)
  const blocks = grouped ? list.filter((x) => x.rows.length > 0).map((x) => block(x.p.id, x.p.name, x.rows, false))
    : grouping === 'status' ? labels.map((label) => block(label, label, rows.filter((r) => r.statusLabel === label), several))
      // Was zu tun ist, zuerst, auch über mehrere Objekte
      : rows.length > 0 ? [block('alle', null, [...rows.filter((r) => r.unsettled), ...rows.filter((r) => !r.unsettled && r.attention !== null), ...rows.filter((r) => r.attention === null)], several)] : []
  const without = list.flatMap((x) => x.without.map((t) => ({ ...t, property: x.p.name })))
  // Laufende Mietverhältnisse von vor dem Eigentumsübergang, für die keine erhaltene Kaution erfasst ist
  const taken = list.filter(({ p, all }) => p.ownedFrom !== null && p.tenancies.some((t) => {
    if (t.start >= (p.ownedFrom ?? '') || (t.end !== null && t.end < (p.ownedFrom ?? ''))) return false
    const own = all.find((r) => r.tenancyId === t.id)
    return own === undefined || (own.derived ? own.missingCents !== null : !own.storedHeld && own.statusLabel !== 'zurückgezahlt')
  })).map((x) => x.p.name)
  const totals = depositTotals(rows)
  const notes = [
    ...(without.length > 0 ? [`Ohne eingetragene Kaution, laufend oder künftig: ${several ? `${without.length} ${without.length === 1 ? 'Mietverhältnis' : 'Mietverhältnisse'} (${namesText(without.map((t) => t.property))})` : namesText(without.map((t) => `${t.tenantName}${t.unitName ? ` (${t.unitName})` : ''}`))}.`] : []),
    ...(taken.length > 0 ? [`Bei Mietern aus der Zeit vor dem Eigentumsübergang${several ? ` (${namesText(taken)})` : ''} ist nicht überall eine erhaltene Kaution erfasst. Nach einem Kauf zahlen Sie eine an den Verkäufer geleistete Kaution auch dann zurück, wenn er sie Ihnen nicht übergeben hat (§ 566a BGB).`] : []),
    ...(totals.unsettledCount > 0 ? [DEPOSIT_DEADLINE_TEXT] : []),
    ...depositFootnotes(rows),
    ...archivedNotes(list.map((x) => x.p), [], several),
    ...archivedLeftNote(', die Kaution ist dem Erwerber übergeben', parts.filter((p) => quiet(p) && passed(p))),
    ...archivedLeftNote(', laut Mietfuchs liegt dort keine Kaution mehr', parts.filter((p) => quiet(p) && had(p) && !passed(p))),
    ...archivedLeftNote(', keine erhaltene Kaution erfasst', parts.filter((p) => quiet(p) && !had(p))),
  ]
  const cells = (own: readonly DepositTableRow[]): string[] => [String(own.length), amount(booked(own)), own.some((r) => r.unsettled) ? fmtEuro(depositTotals(own).unsettledCents) : NO_AMOUNT]
  return {
    several, rows, blocks, notes, total: depositTotalsText(totals, booked(rows) !== null), empty: rows.length === 0,
    hidden: left.length > 0 ? `Nicht enthalten: ${left.length} ${left.length === 1 ? 'Kaution' : 'Kautionen'} (${sumLine(left)}).` : null,
    perProperty: !several ? null : reportTable('Summe je Objekt', [
      { label: 'Objekt', lines: (x) => [x.p.name, x.p.archivedOn !== null ? 'archiviert' : ''] },
      ...['Kautionen', 'Stand laut Buchungen', 'davon nach Auszug abzurechnen'].map((label, i) => ({ label, num: true as const, lines: (x: (typeof list)[number]) => [cells(x.rows)[i] ?? NO_AMOUNT] })),
    ], list, (x) => x.p.id, [[overallLabel(list.length)], ...cells(rows).map((c) => [c])]),
  }
}

// Dieselbe Datei wie „Als CSV“ im Reiter „Kautionen“
export function depositsCsv(v: Pick<DepositsView, 'rows'>): string {
  const spec = depositTableSpec([...new Map(v.rows.map((r) => [r.partId, r.partName]))].map(([id, name]) => ({ id, name, rows: [] })), hasHandedOver(v.rows))
  return listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(v.rows, spec, EMPTY_TABLE_STATE) })
}

export function depositsPrint(v: DepositsView, facts: PrintList['facts']): PrintList {
  return {
    title: DEPOSITS_TITLE, facts, columns: [], rows: [],
    sections: [...(v.perProperty ? [printTable(v.perProperty, 'Summe je Objekt')] : []), ...v.blocks.map((b) => printTable(b.table, b.title, b.title === null ? b.notes : [`${b.sum}.`, ...b.notes]))],
    total: v.total, notes: [...(v.hidden !== null ? [v.hidden] : []), ...v.notes, DEPOSITS_NOTE],
  }
}
