// „Nachzahlungen und Guthaben je Jahr“ (#1146: vorher „aus Abrechnungen“) über mehrere Objekte (#1145), als reine Regel. Welche Posten ein Jahr zeigt, was an
// ihnen offen ist und wie sie heißen, sagen dieselben Funktionen wie auf der Karte des Mietkontos (settlementClaimsView.ts,
// ledgerTable.ts); hier werden nur Zeilen weggelassen und Cent addiert.
import { fmtDate, fmtEuro } from './api'
import { overallLabel } from './costsByUnitView'
import { loosePaymentsText, settlementClaimTableSpec } from './ledgerTable'
import { listCsv } from './listExport'
import { ownershipNotes, ownershipSummary } from './ownershipNote'
import type { PrintList } from './printList'
import { settlementTest, stateTest, unitTest, type GroupingId, type ReportFilter, type UnitFacts } from './reportFilter'
import { NO_AMOUNT, printTable, reportTable, tenantIn, type ReportCell, type ReportColumn, type ReportTable } from './reportList'
import { claimsForYear, claimView, issuedOn, offsetHints, payoutCents, unassignedForYear, unassignedText } from './settlementClaimsView'
import { applyTable, EMPTY_TABLE_STATE, type TableSpec } from './tableView'
import { namesText } from './tenantResultsView'
import type { SettlementClaim, SettlementClaims, UnassignedSettlementPayment } from './types'

export const CLAIMS_TITLE = 'Nachzahlungen und Guthaben je Jahr'
export const CLAIMS_NOTE = 'Ergebnis jeder abgeschlossenen Abrechnung. Offen ist, was Zahlungen der Art „Abrechnung“ noch nicht ausgeglichen haben. Abrechnungen im Entwurf stehen nicht hier. Was heute insgesamt offen ist, auch Miete, steht im Bericht „Offene Posten“.'

export type ClaimsPart = {
  id: string; name: string; claims: SettlementClaims
  // Nutzungsart und Fläche je Mietverhältnis
  units: ReadonlyMap<string, UnitFacts>
  archivedOn: string | null; ownedFrom: string | null
  // Die Mieten führt ein anderes Programm (#1119): Zahlungen, die nur dort stehen, fehlen hier
  rentElsewhere: boolean
}
export type ClaimRow = SettlementClaim & { propertyId: string; propertyName: string }
export type ClaimState = 'open' | 'owed' | 'settled'
const STATES: readonly { id: ClaimState; label: string }[] = [{ id: 'open', label: 'Nachzahlung offen' }, { id: 'owed', label: 'Zu erstatten' }, { id: 'settled', label: 'Ausgeglichen' }]
export const claimState = (c: SettlementClaim): ClaimState => (c.openCents > 0 ? 'open' : payoutCents(c) < 0 ? 'owed' : 'settled')
export const claimResult = (c: SettlementClaim): 'backPayment' | 'credit' | null => (c.dueCents > 0 ? 'backPayment' : c.dueCents < 0 ? 'credit' : null)

type Sums = { openCents: number; owedCents: number }
const sumsOf = (rows: readonly SettlementClaim[]): Sums => ({
  openCents: rows.reduce((a, c) => a + Math.max(c.openCents, 0), 0), owedCents: rows.reduce((a, c) => a + Math.max(-payoutCents(c), 0), 0),
})
const sumsLine = (s: Sums): string => `Nachzahlungen offen ${fmtEuro(s.openCents)}, Guthaben zu erstatten ${fmtEuro(s.owedCents)}`
const footOf = (rows: readonly SettlementClaim[]): string => sumsLine(sumsOf(rows))

export type ClaimsBlock = { key: string; title: string | null; table: ReportTable; sum: string; notes: string[] }
export type ClaimsView = {
  several: boolean
  rows: ClaimRow[]
  blocks: ClaimsBlock[]
  // Ab zwei Objekten: je Objekt die Summen
  perProperty: ReportTable | null
  total: string
  hidden: string | null
  notes: string[]
  empty: boolean
}

const columnsFor = (withProperty: boolean): ReportColumn<ClaimRow>[] => [
  ...(withProperty ? [{ label: 'Objekt', lines: (c: ClaimRow) => [c.propertyName] }] : []),
  { label: 'Mieter', lines: (c) => [c.tenantName, c.unitName], tenants: tenantIn(0) },
  { label: 'Abrechnung', lines: (c) => { const v = claimView(c); return [v.meta, v.later ?? '', v.paid ?? '', v.offset ?? '', v.installment ?? ''] } },
  { label: 'Ergebnis', num: true, lines: (c) => [claimView(c).result] },
  { label: 'Stand heute', lines: (c) => [claimView(c).badge.text] },
]
const UNASSIGNED = 'der Art „Abrechnung“ ohne passende Abrechnung'

export function settlementClaimsView(parts: readonly ClaimsPart[], filter: ReportFilter, grouping: GroupingId, several: boolean, year: number, thisYear: number): ClaimsView {
  const byUnit = unitTest(filter)
  const byResult = settlementTest(filter)
  const byState = stateTest(filter, 'claim')
  const unitKept = (p: ClaimsPart, tenancyId: string): boolean => { const facts = p.units.get(tenancyId); return !byUnit || (facts !== undefined && byUnit(facts)) }
  const list = parts.map((p) => {
    const all = claimsForYear(p.claims.claims, year, thisYear).map((c): ClaimRow => ({ ...c, propertyId: p.id, propertyName: p.name }))
    const kept = (c: SettlementClaim): boolean => unitKept(p, c.tenancyId) && (!byResult || byResult({ result: claimResult(c), stage: 'closed' })) && (!byState || byState(claimState(c)))
    // Nicht im gewählten Jahr, weil erst danach versandt oder abgeschlossen (`claimsForYear`), aber heute offen
    const later = p.claims.claims.filter((c) => claimState(c) !== 'settled' && Number(issuedOn(c).slice(0, 4)) > year && !all.some((a) => a.key === c.key) && kept(c))
    return { p, all, later, rows: all.filter(kept), loose: unassignedForYear(p.claims.unassigned, year).filter((u) => unitKept(p, u.tenancyId)) }
  })
  const rows = list.flatMap((x) => x.rows)
  const kept = new Set(rows)
  const left = list.flatMap((x) => x.all.filter((c) => !kept.has(c)))
  const grouped = several && grouping === 'property'
  const table = (label: string, own: readonly ClaimRow[], withProperty: boolean): ReportTable => {
    const columns = columnsFor(withProperty)
    return reportTable(label, columns, own, (c) => `${c.propertyId}:${c.key}`)
  }
  const details = (loose: readonly UnassignedSettlementPayment[], own: readonly ClaimRow[]): string[] => [...loose.map(unassignedText), ...offsetHints(own)]
  // Ein Posten über den Zeitraum vor dem Übergang gehörte zum vorigen Eigentümer
  const spans = (own: readonly ClaimRow[]) => own.map((c) => ({ label: c.label, from: c.periodTo, to: c.periodTo }))
  const block = (key: string, title: string | null, own: readonly ClaimRow[], notes: string[], withProperty: boolean): ClaimsBlock => ({
    key, title, sum: footOf(own), notes, table: table(`${CLAIMS_TITLE}${title === null ? '' : `: ${title}`}`, own, withProperty),
  })
  const blocks = grouped
    ? list.filter((x) => x.rows.length + x.loose.length > 0).map((x) => block(x.p.id, x.p.name, x.rows, [...details(x.loose, x.rows), ...ownershipNotes('Ergebnisse', x.p.ownedFrom, spans(x.rows))], false))
    : grouping === 'status'
      ? STATES.flatMap((s) => { const own = rows.filter((c) => claimState(c) === s.id); return own.length > 0 ? [block(s.id, s.label, own, [], several)] : [] })
      : rows.length > 0 ? [block('alle', null, rows, [], several)] : []
  const loose = list.flatMap((x) => x.loose)
  const later = list.flatMap((x) => x.later)
  const both = list.flatMap((x) => (offsetHints(x.rows).length > 0 ? [x.p.name] : []))
  const elsewhere = list.filter((x) => x.p.rentElsewhere && x.all.length > 0).map((x) => x.p.name)
  const archived = parts.filter((p) => p.archivedOn !== null)
  const looseText = loosePaymentsText(loose, UNASSIGNED)
  const notes = [
    ...(later.length > 0 ? [`Weitere offene Posten, erst nach ${year} versandt oder abgeschlossen: ${footOf(later)}${several ? ` (${namesText(list.filter((x) => x.later.length > 0).map((x) => x.p.name))})` : ''}, siehe Kalenderjahr ${thisYear}.`] : []),
    ...(several
      ? [
        ...(looseText !== null ? [`${looseText}, in keiner Summe enthalten: ${namesText(list.filter((x) => x.loose.length > 0).map((x) => x.p.name))}.`] : []),
        ...(both.length > 0 ? [`Nachzahlung und Guthaben desselben Mieters zugleich offen: ${namesText(both)}. Wie Sie die Differenz erfassen, steht im Mietkonto des Objekts.`] : []),
        ...ownershipSummary('Ergebnisse', list.map((x) => ({ name: x.p.name, ownedFrom: x.p.ownedFrom, spans: spans(x.rows) })), grouped),
      ]
      : [...details(loose, rows), ...list.flatMap((x) => ownershipNotes('Ergebnisse', x.p.ownedFrom, spans(x.rows)))]),
    ...(elsewhere.length > 0 ? [`Die Mieten${several ? ` von ${namesText(elsewhere)}` : ''} ziehen Sie in einem anderen Programm ein. Eine Nachzahlung oder Erstattung, die nur dort erfasst ist, steht hier weiter als offen.`] : []),
    ...(archived.length > 0 ? [`Archiviert${several ? `: ${namesText(archived.map((p) => `${p.name} (${fmtDate(p.archivedOn ?? '')})`))}` : ` seit ${fmtDate(archived[0]?.archivedOn ?? '')}`}. Was dort noch offen ist, zählt im laufenden Kalenderjahr weiter mit.`] : []),
  ]
  const cells = (own: readonly SettlementClaim[]): ReportCell[] => { const s = sumsOf(own); return [[String(own.length)], [fmtEuro(s.openCents)], [fmtEuro(s.owedCents)]] }
  return {
    several, rows, blocks, notes, total: footOf(rows), empty: rows.length + loose.length === 0,
    hidden: left.length > 0 ? `Nicht enthalten: ${left.length} Posten (${footOf(left)}).` : null,
    perProperty: !several ? null : reportTable('Summe je Objekt', [
      { label: 'Objekt', lines: (x) => [x.p.name, x.p.archivedOn !== null ? 'archiviert' : ''] },
      ...['Posten', 'Nachzahlungen offen', 'Guthaben zu erstatten'].map((label, i) => ({ label, num: true as const, lines: (x: (typeof list)[number]) => (x.rows.length > 0 ? cells(x.rows)[i] ?? [] : [i === 0 ? '0' : NO_AMOUNT]) })),
    ], list, (x) => x.p.id, [[overallLabel(parts.length)], ...(rows.length > 0 ? cells(rows) : [['0'], [NO_AMOUNT], [NO_AMOUNT]])]),
  }
}

// Dieselbe Datei wie „Als CSV“ an der Karte im Mietkonto, bei mehreren Objekten mit der Spalte „Objekt“ davor. Gruppen ändern sie nicht.
export function settlementClaimsCsv(v: Pick<ClaimsView, 'rows' | 'several'>): string {
  const base = settlementClaimTableSpec as unknown as TableSpec<ClaimRow>
  const spec: TableSpec<ClaimRow> = {
    ...base, key: (c) => `${c.propertyId}:${c.key}`,
    columns: [...(v.several ? [{ id: 'property', label: 'Objekt', value: (c: ClaimRow) => c.propertyName }] : []), ...base.columns],
  }
  return listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(v.rows, spec, EMPTY_TABLE_STATE) })
}

export function settlementClaimsPrint(v: ClaimsView, year: number, facts: PrintList['facts']): PrintList {
  return {
    title: `${CLAIMS_TITLE} ${year}`, facts, columns: [], rows: [],
    sections: [...(v.perProperty ? [printTable(v.perProperty, 'Summe je Objekt')] : []), ...v.blocks.map((b) => printTable(b.table, b.title, b.title === null ? b.notes : [`${b.sum}.`, ...b.notes]))],
    total: v.total, notes: [...(v.hidden !== null ? [v.hidden] : []), ...v.notes, CLAIMS_NOTE],
  }
}
