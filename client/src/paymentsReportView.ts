// „Zahlungen je Monat“ über mehrere Objekte (#1145), als reine Regel. Je Mieter die Zeile der Liste im Mietkonto (`ledgerTableRows`), je
// Monat, was der Server ihm zuordnet; gerechnet wird nichts außer Summen. `monthFacts` ist die eine Stelle, die einen Monat in Worte
// fasst: Was Mietfuchs nicht führt, hat Worte und keinen Betrag.
import { elsewhereArrearsNote } from '../../shared/rentArrears.ts'
import { fmtDate, fmtEuro } from './api'
import { overallLabel } from './costsByUnitView'
import { arrearsPlanLine } from './installmentForm'
import { ledgerTableRows, ledgerTableSpec, type LedgerTableRow } from './ledgerTable'
import { deferredText, isAfterTransfer, isElsewhereMonth, paidLaterText, rentTransferNote, shareText } from './ledgerView'
import { listCsv } from './listExport'
import { MONTH_NAMES } from './monthText'
import { ownershipNotes, ownershipSummary } from './ownershipNote'
import type { PrintList, PrintSection } from './printList'
import { monthArrears, tenantHints } from './rentArrearsReportView'
import { stateTest, unitTest, type GroupingId, type ReportFilter, type UnitFacts } from './reportFilter'
import { amount, NO_AMOUNT, printTable, reportTable, type ReportColumn, type ReportTable } from './reportList'
import { archivedNotes, neverRecordedNote } from './reportNotes'
import { applyTable, EMPTY_TABLE_STATE, type TableSpec } from './tableView'
import { namesText } from './tenantResultsView'
import type { InstallmentPlanView, RentLedger, RentLedgerRow, RentMonth, SettlementClaim, Tenancy } from './types'

export const PAYMENTS_TITLE = 'Zahlungen je Monat'
export const PAYMENTS_NOTE = 'Vereinbart ist die Miete samt Vorauszahlungen. Zahlungen stehen bei dem Monat, für den sie zählen; „gezahlt“ je Mieter ist dagegen, was im Kalenderjahr einging. Beides kann sich deshalb unterscheiden, etwa wenn die Januarmiete im Dezember kam. Zahlungen aus Abrechnungen stehen nicht hier, sondern im Bericht „Nachzahlungen und Guthaben aus Abrechnungen“.'

export type PaymentsPart = {
  id: string; name: string
  ledger: RentLedger; settlements: readonly SettlementClaim[]; plans: readonly InstallmentPlanView[]
  tenancies: readonly Pick<Tenancy, 'id' | 'start' | 'end'>[]
  // Nutzungsart und Fläche je Mietverhältnis
  units: ReadonlyMap<string, UnitFacts>
  archivedOn: string | null; ownedFrom: string | null; rentElsewhere: boolean
  // Im Objekt ist je eine Mietzahlung erfasst; ohne sie steht das ganze laufende Jahr offen
  rentRecorded: boolean
}

// `null` heißt nicht bekannt oder nicht geführt. `open` ist nur, was Rückstand ist: Die Summe der Monate und der Teil aus früheren
// Jahren ergeben den Rückstand der Zeile.
export type MonthFacts = { agreed: number | null; paid: number | null; open: number | null; lines: string[] }
export function monthFacts(row: Pick<RentLedgerRow, 'rentElsewhere' | 'rentTransfer'>, mo: RentMonth, year: number, asOf: string): MonthFacts {
  const paid = mo.paidCents !== 0 ? mo.paidCents : null
  // Vor allem anderen: Ohne Eingang hat der Monat kein Soll, und das ist keine fehlende Kaltmiete
  if (isAfterTransfer(row, year, mo.month)) return { agreed: mo.sollCents > 0 ? mo.sollCents : null, paid, open: null, lines: [paid !== null ? 'nach dem Übergang, trotzdem hier eingegangen' : 'nach dem Übergang'] }
  if (mo.sollCents <= 0) return { agreed: null, paid, open: null, lines: ['keine Kaltmiete hinterlegt'] }
  if (mo.status === 'notRecorded') {
    if (isElsewhereMonth(row, year, mo.month)) return { agreed: paid, paid, open: null, lines: [paid !== null ? 'in einem anderen Programm, hier ein Teil gezahlt' : 'in einem anderen Programm'] }
    return { agreed: mo.sollCents, paid, open: null, lines: ['nicht erfasst'] }
  }
  const open = monthArrears(mo)
  const via = mo.notDemandableCents ?? 0
  const deferred = deferredText(mo)
  const due = mo.status !== 'notDue' || deferred !== null || mo.dueOn === undefined ? null : mo.dueOn > asOf ? `fällig am ${fmtDate(mo.dueOn)}` : `fällig seit ${fmtDate(mo.dueOn)}, zählt noch nicht als Rückstand`
  const state = mo.status === 'paid' ? 'bezahlt' : open > 0 ? (paid !== null ? 'teilweise bezahlt' : 'offen') : paid !== null ? 'teilweise bezahlt' : mo.status === 'notDue' && deferred === null && due === null ? 'noch nicht fällig' : null
  return {
    agreed: mo.sollCents, paid, open: open > 0 ? open : null,
    lines: [state, due, deferred, via > 0 ? `über die Abrechnung ${fmtEuro(via)}` : null, paidLaterText(mo), shareText(mo)].filter((l): l is string => l !== null),
  }
}

// `olderCents`: der Teil des Rückstands aus früheren Jahren
export type PaymentsRow = LedgerTableRow & { propertyId: string; propertyName: string; olderCents: number; hints: string[]; months: { month: number; facts: MonthFacts }[] }
export type TenantMonths = { key: string; name: string; months: ReportTable; notes: string[] }
export type PaymentsBlock = { key: string; title: string | null; table: ReportTable; tenants: TenantMonths[]; sum: string; notes: string[] }
export type PaymentsView = {
  several: boolean
  year: number
  // Falsch: nur die Summen je Mieter (Kurzfassung), auf Schirm, Blatt und in der Datei
  withMonths: boolean
  rows: PaymentsRow[]
  blocks: PaymentsBlock[]
  perProperty: ReportTable | null
  total: string
  hidden: string | null
  notes: string[]
  empty: boolean
}

type Sums = { agreed: number | null; paid: number | null; arrears: number | null }
const add = (list: readonly (number | null)[]): number | null => { const known = list.filter((c): c is number => c !== null); return known.length > 0 ? known.reduce((a, c) => a + c, 0) : null }
const sumsOf = (rows: readonly LedgerTableRow[]): Sums => ({ agreed: add(rows.map((r) => r.sollCents)), paid: add(rows.map((r) => r.paidCents)), arrears: add(rows.map((r) => r.arrearsCents)) })

const monthColumns: ReportColumn<{ month: number; facts: MonthFacts }>[] = [
  { label: 'Monat', lines: (m) => [MONTH_NAMES[m.month - 1] ?? String(m.month)] },
  { label: 'Vereinbart', num: true, lines: (m) => [amount(m.facts.agreed)] },
  { label: 'Gezahlt', num: true, lines: (m) => [amount(m.facts.paid)] },
  { label: 'Offen', num: true, lines: (m) => [amount(m.facts.open)] },
  { label: 'Stand', lines: (m) => m.facts.lines },
]

export function paymentsView(parts: readonly PaymentsPart[], filter: ReportFilter, grouping: GroupingId, several: boolean, today: string, withMonths = true): PaymentsView {
  const byUnit = unitTest(filter)
  const byState = stateTest(filter, 'rent')
  const currentYear = Number(today.slice(0, 4))
  const year = parts[0]?.ledger.year ?? currentYear
  const past = year < currentYear
  const arrearsWord = past ? `Rückstand zum 31.12.${year}` : 'Rückstand'
  const spec = ledgerTableSpec(year, currentYear)
  const line = (s: Sums): string => `Vereinbart ${amount(s.agreed)}, im Jahr ${year} gezahlt ${amount(s.paid)}, ${arrearsWord} ${amount(s.arrears)}`
  const list = parts.map((p) => {
    const tenancies = new Map(p.tenancies.map((t) => [t.id, t]))
    const inTenancy = (tenancyId: string, month: number): boolean => {
      const t = tenancies.get(tenancyId)
      const m = `${year}-${String(month).padStart(2, '0')}`
      return t === undefined || (t.start.slice(0, 7) <= m && (t.end === null || t.end.slice(0, 7) >= m))
    }
    const account = ledgerTableRows(p.ledger, {
      claims: p.settlements, currentYear, plans: p.plans.filter((x) => x.subject === 'arrears').map((x) => ({ tenancyId: x.tenancyId, text: `${arrearsPlanLine(x, { today: past })}.` })),
    })
    // Wer nur noch Zahlungen aus einer Abrechnung hat, zahlt keine Miete; der Hinweis nennt den Bericht dafür
    const all: PaymentsRow[] = account.filter((r) => r.row !== null || r.arrearsCents !== null).map((r): Omit<PaymentsRow, 'olderCents'> => ({
      ...r, hints: tenantHints(spec, r), propertyId: p.id, propertyName: p.name,
      months: (r.row?.months ?? []).filter((mo) => mo.sollCents > 0 || mo.paidCents !== 0 || inTenancy(r.tenancyId, mo.month)).map((mo) => ({ month: mo.month, facts: monthFacts(r.row ?? {}, mo, year, p.ledger.asOf ?? today) })),
    }))
      // Ein ganzes Jahr nach dem Übergang: der Strich der Monate auch beim Mieter
      .map((r) => (r.row?.rentTransfer !== undefined && r.months.every((m) => m.facts.agreed === null && m.facts.paid === null) ? { ...r, sollCents: null, paidCents: r.paidCents || null } : r))
      .map((r) => ({ ...r, olderCents: Math.max(0, (r.arrearsCents ?? 0) - r.months.reduce((a, m) => a + (m.facts.open ?? 0), 0)) }))
    const rows = all.filter((r) => { const facts = p.units.get(r.tenancyId); return (!byUnit || (facts !== undefined && byUnit(facts))) && (!byState || byState(r.standing)) })
    return { p, all, rows }
  })
  const rows = list.flatMap((x) => x.rows)
  const kept = new Set(rows)
  const left = list.flatMap((x) => x.all.filter((r) => !kept.has(r)))
  const grouped = several && grouping === 'property'
  const columns = (withProperty: boolean): ReportColumn<PaymentsRow>[] => [
    { label: 'Mieter', lines: (r) => [r.tenantName, r.unitName, withProperty ? r.propertyName : ''] },
    { label: 'Vereinbart', num: true, lines: (r) => [amount(r.sollCents)] },
    { label: `Gezahlt im Jahr ${year}`, num: true, lines: (r) => [amount(r.paidCents)] },
    { label: arrearsWord, num: true, lines: (r) => [amount(r.arrearsCents)] },
    { label: 'Stand', lines: (r) => [r.status, r.openingCents !== null ? `Übertrag aus ${year - 1}: ${r.openingCents < 0 ? 'offen' : 'vorausbezahlt'} ${fmtEuro(Math.abs(r.openingCents))}` : '', ...(withMonths ? [] : r.hints)] },
  ]
  const tenantMonths = (r: PaymentsRow, withProperty: boolean): TenantMonths => {
    const name = [r.tenantName, r.unitName, withProperty ? r.propertyName : ''].filter((t) => t !== '').join(', ')
    const f = r.months.map((m) => m.facts)
    return {
      key: `${r.propertyId}:${r.tenancyId}`, name, notes: [...(r.olderCents > 0 ? [`Dazu aus früheren Jahren offen: ${fmtEuro(r.olderCents)}.`] : []), ...r.hints],
      months: reportTable(`${PAYMENTS_TITLE}: ${name}`, monthColumns, r.months, (m) => String(m.month), [['Summe'], [amount(add(f.map((x) => x.agreed)))], [amount(add(f.map((x) => x.paid)))], [amount(add(f.map((x) => x.open)))], ['']]),
    }
  }
  const block = (key: string, title: string | null, own: readonly PaymentsRow[], notes: string[], withProperty: boolean): PaymentsBlock => ({
    key, title, sum: line(sumsOf(own)), notes: [...(spec.footnotes?.(own) ?? []), ...notes],
    table: reportTable(`Je Mieter${title === null ? '' : `: ${title}`}`, columns(withProperty), own, (r) => `${r.propertyId}:${r.tenancyId}`),
    tenants: !withMonths ? [] : own.filter((r) => r.months.length > 0).map((r) => tenantMonths(r, withProperty)),
  })
  const span = [{ label: String(year), from: `${year}-01-01`, to: `${year}-12-31` }]
  const spansOf = (x: (typeof list)[number]) => (x.rows.length > 0 ? span : [])
  const blocks = grouped
    ? list.filter((x) => x.rows.length > 0).map((x) => block(x.p.id, x.p.name, x.rows, ownershipNotes('Mieten', x.p.ownedFrom, spansOf(x)), false))
    : rows.length > 0 ? [block('alle', null, rows, [], several)] : []
  const away = list.filter((x) => x.p.rentElsewhere).map((x) => x.p.name)
  const never = list.filter((x) => !x.p.rentRecorded && x.rows.some((r) => (r.arrearsCents ?? 0) > 0)).map((x) => x.p.name)
  const gaps = rows.filter((r) => r.gaps && r.standing !== 'elsewhere').length
  const sold = list.filter((x) => x.rows.some((r) => r.row?.rentTransfer !== undefined)).map((x) => x.p.name)
  const settlementOnly = list.some((x) => x.p.ledger.settlementOnly.length > 0 || x.p.ledger.rows.some((r) => r.settlementYearCents !== 0))
  const notes = [
    ...(never.length > 0 ? [neverRecordedNote(several ? never : [], past ? `des Jahres ${year}` : undefined)] : []),
    ...(gaps > 0 ? [`Bei ${gaps} ${gaps === 1 ? 'Mieter sind' : 'Mietern sind'} nicht alle Monate hier erfasst; in den Summen fehlt, was dort gezahlt wurde.`] : []),
    ...(away.length > 0 ? [elsewhereArrearsNote(several ? [namesText(away)] : [])] : []),
    ...(sold.length > 0 ? [rentTransferNote(several ? [namesText(sold)] : [])] : []),
    ...(settlementOnly ? ['Zahlungen aus Abrechnungen stehen nicht hier; in diesem Jahr gibt es welche.'] : []),
    ...(several ? ownershipSummary('Mieten', list.map((x) => ({ name: x.p.name, ownedFrom: x.p.ownedFrom, spans: spansOf(x) })), grouped) : list.flatMap((x) => ownershipNotes('Mieten', x.p.ownedFrom, spansOf(x)))),
    ...archivedNotes(list.filter((x) => x.rows.length > 0).map((x) => x.p), [], several).map((n) => n.replace(' Was noch offen ist, steht weiter hier.', '')),
  ]
  const cells = (s: Sums): string[] => [amount(s.agreed), amount(s.paid), amount(s.arrears)]
  return {
    several, year, withMonths, rows, blocks, notes, total: line(sumsOf(rows)), empty: rows.length === 0,
    hidden: left.length > 0 ? `Nicht enthalten: ${left.length} Mieter (${line(sumsOf(left)).replace('Vereinbart', 'vereinbart')}).` : null,
    perProperty: !several ? null : reportTable('Summe je Objekt', [
      { label: 'Objekt', lines: (x) => [x.p.name, x.p.archivedOn !== null ? 'archiviert' : ''] },
      { label: 'Mieter', num: true, lines: (x) => [String(x.rows.length)] },
      ...['Vereinbart', `Gezahlt im Jahr ${year}`, arrearsWord].map((label, i) => ({ label, num: true as const, lines: (x: (typeof list)[number]) => [cells(sumsOf(x.rows))[i] ?? NO_AMOUNT] })),
    ], list, (x) => x.p.id, [[overallLabel(parts.length)], [String(rows.length)], ...cells(sumsOf(rows)).map((c) => [c])]),
  }
}

// Je Mieter und Monat eine Zeile. Ein Rückstand aus früheren Jahren hat eine eigene („vor 2026“), sonst ergäbe die Spalte „Offen“ nicht
// den Rückstand, und ein früher Ausgezogener fehlte.
type CsvRow = { key: string; propertyName: string; tenantName: string; unitName: string; month: string; facts: MonthFacts }
export function paymentsCsv(v: Pick<PaymentsView, 'rows' | 'several' | 'year' | 'withMonths'>): string {
  if (!v.withMonths) return tenantsCsv(v)
  const rows = v.rows.flatMap((r): CsvRow[] => {
    const base = { propertyName: r.propertyName, tenantName: r.tenantName, unitName: r.unitName }
    return [
      ...r.months.map((m) => ({ ...base, key: `${r.propertyId}:${r.tenancyId}:${m.month}`, month: `${v.year}-${String(m.month).padStart(2, '0')}`, facts: m.facts })),
      ...(r.olderCents > 0 ? [{ ...base, key: `${r.propertyId}:${r.tenancyId}:alt`, month: `vor ${v.year}`, facts: { agreed: null, paid: null, open: r.olderCents, lines: [r.row === null ? r.status : 'aus früheren Jahren offen'] } }] : []),
    ]
  })
  const spec: TableSpec<CsvRow> = {
    key: (r) => r.key, text: (r) => r.tenantName,
    columns: [
      ...(v.several ? [{ id: 'property', label: 'Objekt', value: (r: CsvRow) => r.propertyName }] : []),
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName },
      { id: 'unit', label: 'Wohnung', value: (r) => r.unitName },
      { id: 'month', label: 'Monat', value: (r) => r.month },
      { id: 'agreed', label: 'Vereinbart', value: (r) => r.facts.agreed, format: 'cents' },
      { id: 'paid', label: 'Gezahlt', value: (r) => r.facts.paid, format: 'cents' },
      { id: 'open', label: 'Offen', value: (r) => r.facts.open, format: 'cents' },
      { id: 'status', label: 'Stand', value: (r) => r.facts.lines.join(', ') || null },
    ],
  }
  return listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(rows, spec, EMPTY_TABLE_STATE) })
}

// Die Kurzfassung: je Mieter eine Zeile
function tenantsCsv(v: Pick<PaymentsView, 'rows' | 'several' | 'year'>): string {
  const spec: TableSpec<PaymentsRow> = {
    key: (r) => `${r.propertyId}:${r.tenancyId}`, text: (r) => r.tenantName,
    columns: [
      ...(v.several ? [{ id: 'property', label: 'Objekt', value: (r: PaymentsRow) => r.propertyName }] : []),
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName },
      { id: 'unit', label: 'Wohnung', value: (r) => r.unitName },
      { id: 'year', label: 'Jahr', value: () => String(v.year) },
      { id: 'agreed', label: 'Vereinbart', value: (r) => r.sollCents, format: 'cents' },
      { id: 'paid', label: 'Gezahlt im Jahr', value: (r) => r.paidCents, format: 'cents' },
      { id: 'arrears', label: 'Rückstand', value: (r) => r.arrearsCents, format: 'cents' },
      { id: 'status', label: 'Stand', value: (r) => r.status },
      { id: 'hint', label: 'Hinweis', value: (r) => r.hints.join(' ') || null },
    ],
  }
  return listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(v.rows, spec, EMPTY_TABLE_STATE) })
}

// Je Objekt die Tabelle der Mieter, darunter die Monate mit dem Mieter als Zwischenzeile
export function paymentsPrint(v: PaymentsView, year: number, facts: PrintList['facts']): PrintList {
  const months = (b: PaymentsBlock): PrintSection[] => {
    const first = b.tenants[0]
    if (first === undefined) return []
    // Was bei allen gleich ist („Mietkonto geführt ab …“), steht einmal
    const shared = b.tenants.length > 1 ? first.notes.filter((n) => b.tenants.every((t) => t.notes.includes(n))) : []
    return [{
      title: `Je Monat${b.title === null ? '' : `: ${b.title}`}`, headed: true, keepGroups: true, columns: first.months.columns,
      groups: b.tenants.map((t) => { const g = printTable(t.months, null).groups[0]; return { head: t.name, rows: g?.rows ?? [], ...(g?.foot ? { foot: g.foot } : {}) } }),
      notes: [
        ...shared.map((n) => `Alle Mieter: ${n}`),
        ...b.tenants.flatMap((t) => { const own = t.notes.filter((n) => !shared.includes(n)); return own.length > 0 ? [`${t.name}: ${own.join(' ')}`] : [] }),
      ],
    }]
  }
  return {
    title: `${PAYMENTS_TITLE} ${year}`, facts: v.withMonths ? facts : [...facts, { label: 'Umfang', value: 'nur Summen je Mieter, ohne einzelne Monate' }], columns: [], rows: [],
    sections: [
      ...(v.perProperty ? [printTable(v.perProperty, 'Summe je Objekt')] : []),
      ...v.blocks.flatMap((b) => [printTable(b.table, b.title === null ? 'Je Mieter' : `Je Mieter: ${b.title}`, b.notes), ...months(b)]),
    ],
    total: v.total, notes: [...(v.hidden !== null ? [v.hidden] : []), ...v.notes, PAYMENTS_NOTE],
  }
}
