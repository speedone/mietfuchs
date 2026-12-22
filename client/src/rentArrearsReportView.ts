// „Mietrückstände“ über mehrere Objekte (#1145), als reine Regel. Der Rückstand ist der mahnfähige des Mietkontos (`ledgerTableRows`,
// dieselbe Zahl wie die Karte im Cockpit). Was gestundet, nur noch über die Abrechnung oder als Forderung offen ist, steht daneben und
// wird nie dazugezählt, wie auf dem Blatt „Stand des Mietverhältnisses“ (tenancyStanding.ts).
import { monthSpanText } from '../../shared/heatingPeriod.ts'
import { elsewhereArrearsNote } from '../../shared/rentArrears.ts'
import { fmtDate, fmtEuro } from './api'
import { overallLabel } from './costsByUnitView'
import { arrearsPlanLine } from './installmentForm'
import { claimKey, claimTableSpec, ledgerTableRows, ledgerTableSpec, loosePaymentsText, type LedgerTableRow } from './ledgerTable'
import { deferredText, rentTransferNote, rentTransferText } from './ledgerView'
import { listCsv } from './listExport'
import { arrearsTotalText } from './overviewExtras'
import { ownershipNotes, ownershipSummary } from './ownershipNote'
import type { PrintList } from './printList'
import { unitTest, type GroupingId, type ReportFilter, type UnitFacts } from './reportFilter'
import { amount, NO_AMOUNT, printTable, reportTable, type ReportColumn, type ReportTable } from './reportList'
import { archivedNotes, neverRecordedNote } from './reportNotes'
import { applyTable, EMPTY_TABLE_STATE, type TableSpec } from './tableView'
import { claimRowView } from './tenantClaimsView'
import { namesText } from './tenantResultsView'
import type { InstallmentPlanView, RentLedger, RentMonth, SettlementClaim, Tenancy, TenantClaims, TenantClaimView } from './types'

export const ARREARS_TITLE = 'Mietrückstände'
export const ARREARS_NOTE = 'Rückstand ist die Miete samt Vorauszahlungen, deren Eingang bis heute zu erwarten war und die nicht gezahlt ist, über alle Jahre seit der ersten erfassten Miete, wie im Mietkonto. Nachzahlungen aus Abrechnungen stehen im Bericht „Nachzahlungen und Guthaben aus Abrechnungen“, nicht hier.'

export type ArrearsPart = {
  id: string; name: string
  // Das Mietkonto des laufenden Jahres: Nur dort zählt der Rückstand bis heute
  ledger: RentLedger
  claims: TenantClaims; settlements: readonly SettlementClaim[]; plans: readonly InstallmentPlanView[]
  tenancies: readonly Pick<Tenancy, 'id' | 'start' | 'end'>[]
  // Nutzungsart und Fläche je Mietverhältnis
  units: ReadonlyMap<string, UnitFacts>
  // Im Objekt ist je eine Mietzahlung erfasst; ohne sie steht das ganze laufende Jahr offen
  rentRecorded: boolean
  archivedOn: string | null; ownedFrom: string | null; rentElsewhere: boolean
}
type Person = { propertyId: string; propertyName: string; tenancyId: string; tenantName: string; unitName: string; movedOut: string | null }
export type ArrearsRow = Person & {
  arrearsCents: number | null; deferredCents: number | null; notDemandableCents: number | null
  // Woraus der Rückstand besteht, je Zeile ein Satzteil, und was dazu zu sagen ist
  detail: string[]; notes: string[]
  // Erster Tag, von dem etwas offen sein kann
  since: string
}
export type OpenClaim = TenantClaimView & Pick<Person, 'propertyId' | 'propertyName' | 'movedOut'>

// Was an einem Monat Rückstand ist: das Offene ohne Gestundetes und ohne das, was nur noch über die Abrechnung geht
export const monthArrears = (mo: RentMonth): number =>
  (mo.status !== 'open' && mo.status !== 'partial' ? 0 : Math.max(0, mo.openPrepaymentCents + mo.openRentCents - (mo.deferredCents ?? 0) - (mo.notDemandableCents ?? 0)))
const isAwaited = (mo: RentMonth, asOf: string): boolean => mo.status === 'notDue' && mo.dueOn !== undefined && mo.dueOn <= asOf && mo.paidCents + (mo.deferredCents ?? 0) < mo.sollCents
const key = (year: number, month: number): string => `${year}-${String(month).padStart(2, '0')}`

// „November bis Dezember 2026: …“ und der Teil aus früheren Jahren. Beides zerlegt nur den Rückstand der Zeile.
function openDetail(r: LedgerTableRow, year: number): { detail: string[]; first: string | null } {
  const open = (r.row?.months ?? []).filter((mo) => monthArrears(mo) > 0)
  const inYear = open.reduce((a, mo) => a + monthArrears(mo), 0)
  const older = (r.arrearsCents ?? 0) - inYear
  if ((r.arrearsCents ?? 0) <= 0 || older < 0) return { detail: [], first: null }
  return {
    detail: [...(inYear > 0 ? [`${monthSpanText(open.map((mo) => key(year, mo.month)))}: ${fmtEuro(inYear)}`] : []), ...(older > 0 ? [`aus früheren Jahren: ${fmtEuro(older)}`] : [])],
    first: older > 0 ? null : `${key(year, open[0]?.month ?? 1)}-01`,
  }
}

// Die Hinweise des Mietkontos zu einem Mieter. Den Übergang eines verkauften Objekts sagt ein Satz je Objekt; hier steht er nur, wenn
// eine Zahlung danach ältere Monate getilgt hat.
export const tenantHints = (spec: TableSpec<LedgerTableRow>, r: LedgerTableRow): string[] =>
  hintParts(spec)(r).filter((n) => r.row === null || (r.row.rentTransfer?.olderCents ?? 0) > 0 || n !== rentTransferText(r.row))
const hintParts = <R,>(spec: TableSpec<R>) => (r: R): readonly string[] => spec.columns.find((c) => c.parts !== undefined)?.parts?.(r) ?? []

type Sums = { arrears: number; deferred: number; notDemandable: number; claims: number }
const sumsOf = (rows: readonly ArrearsRow[], claims: readonly OpenClaim[]): Sums => ({
  arrears: rows.reduce((a, r) => a + (r.arrearsCents ?? 0), 0), deferred: rows.reduce((a, r) => a + (r.deferredCents ?? 0), 0),
  notDemandable: rows.reduce((a, r) => a + (r.notDemandableCents ?? 0), 0), claims: claims.reduce((a, c) => a + Math.max(c.openCents, 0), 0),
})
const besideOf = (s: Sums): string[] => [
  ...(s.deferred > 0 ? [`in Raten gestundet ${fmtEuro(s.deferred)}`] : []), ...(s.notDemandable > 0 ? [`nur noch über die Abrechnung einforderbar ${fmtEuro(s.notDemandable)}`] : []),
  ...(s.claims > 0 ? [`sonstige Forderungen offen ${fmtEuro(s.claims)}`] : []),
]
const sumsLine = (s: Sums): string => [`Rückstand ${fmtEuro(s.arrears)}`, ...besideOf(s)].join(', ')

export type ArrearsBlock = { key: string; title: string | null; table: ReportTable | null; claims: ReportTable | null; sum: string; notes: string[] }
export type ArrearsView = {
  several: boolean
  rows: ArrearsRow[]
  claims: OpenClaim[]
  blocks: ArrearsBlock[]
  // Ab zwei Objekten: je Objekt die Summen
  perProperty: ReportTable | null
  total: string
  // Was neben dem Rückstand offen ist
  beside: string | null
  hidden: string | null
  notes: string[]
  empty: boolean
}

const who = (r: Person, withProperty: boolean): string[] => [r.tenantName, r.unitName, withProperty ? r.propertyName : '', r.movedOut !== null ? `ausgezogen am ${fmtDate(r.movedOut)}` : '']
const STALE = 'zu einer Forderung, die es nicht mehr gibt'

export function rentArrearsView(parts: readonly ArrearsPart[], filter: ReportFilter, grouping: GroupingId, several: boolean, today: string): ArrearsView {
  const test = unitTest(filter)
  const year = Number(today.slice(0, 4))
  const accountSpec = ledgerTableSpec(year)
  const claimHints = hintParts(claimTableSpec(today))
  const list = parts.map((p) => {
    const kept = (tenancyId: string): boolean => { const facts = p.units.get(tenancyId); return !test || (facts !== undefined && test(facts)) }
    const tenancies = new Map(p.tenancies.map((t) => [t.id, t]))
    const arrearsPlans = p.plans.filter((x) => x.subject === 'arrears')
    const account = ledgerTableRows(p.ledger, { claims: p.settlements, currentYear: year, plans: arrearsPlans.map((x) => ({ tenancyId: x.tenancyId, text: `${arrearsPlanLine(x)}.` })) })
    const person = (x: { tenancyId: string; tenantName: string; unitName: string }): Person => {
      const end = tenancies.get(x.tenancyId)?.end ?? p.ledger.carriedOnly.find((c) => c.tenancyId === x.tenancyId)?.end ?? null
      return { propertyId: p.id, propertyName: p.name, tenancyId: x.tenancyId, tenantName: x.tenantName, unitName: x.unitName, movedOut: end !== null && end <= today ? end : null }
    }
    const allRows = account.flatMap((r): ArrearsRow[] => {
      // Gestundet ist, was die noch nicht überfälligen Raten verlangen, auch aus früheren Jahren (das Mietkonto nennt nur die Monate des Jahres)
      const deferredCents = arrearsPlans.filter((x) => x.tenancyId === r.tenancyId).reduce((a, x) => a + x.openCents - x.overdueCents, 0)
      if ((r.arrearsCents ?? 0) <= 0 && (r.notDemandableCents ?? 0) <= 0 && deferredCents <= 0) return []
      const { detail, first } = openDetail(r, year)
      const inYear = deferredText({ deferredCents: (r.row?.months ?? []).reduce((a, m) => a + (m.deferredCents ?? 0), 0) })
      return [{
        ...person(r), arrearsCents: (r.arrearsCents ?? 0) > 0 ? r.arrearsCents : null, deferredCents: deferredCents || null, notDemandableCents: r.notDemandableCents,
        detail, since: first ?? [tenancies.get(r.tenancyId)?.start ?? '', r.row?.ledgerStart ?? ''].sort().at(-1) ?? '', notes: tenantHints(accountSpec, r).filter((n) => n !== `${inYear}.`),
      }]
    }).sort((a, b) => (b.arrearsCents ?? 0) - (a.arrearsCents ?? 0))
    const allClaims = p.claims.claims.filter((c) => !c.superseded && c.openCents !== 0).map((c): OpenClaim => ({ ...c, propertyId: p.id, propertyName: p.name, movedOut: person(c).movedOut }))
      .sort((a, b) => Number(b.kind === 'arrears') - Number(a.kind === 'arrears') || Number(b.openCents > 0) - Number(a.openCents > 0))
    // Nie eine Miete erfasst und auch kein Rückstand daraus (etwa verkauft, bevor Mietfuchs etwas führte): Dann ist nichts bekannt
    const blind = !p.rentRecorded && !p.rentElsewhere && !allRows.some((r) => r.arrearsCents !== null) && p.tenancies.some((t) => t.start <= today)
    const unsure = blind && p.tenancies.some((t) => t.start <= today && kept(t.id))
    return {
      p, blind, unsure, allRows, allClaims, rows: allRows.filter((r) => kept(r.tenancyId)), claims: allClaims.filter((c) => kept(c.tenancyId)),
      account: account.filter((r) => kept(r.tenancyId)),
      // Ob das Mietkonto überhaupt etwas weiß: Sonst wäre „kein Rückstand“ geraten
      known: !unsure && account.some((r) => kept(r.tenancyId) && r.arrearsCents !== null), stale: p.claims.stale.filter((s) => kept(s.tenancyId)),
      awaited: p.ledger.rows.filter((r) => kept(r.tenancyId)).map((r) => r.months.filter((m) => isAwaited(m, p.ledger.asOf ?? today)).reduce((a, m) => a + m.sollCents - m.paidCents - (m.deferredCents ?? 0), 0)).filter((c) => c > 0),
    }
  })
  // „Alle Objekte“ nimmt archivierte mit; ohne Offenes stehen sie nur als Name da, aber nur, wo die Mieten hier erfasst sind
  const quiet = (x: (typeof list)[number]): boolean => several && x.p.archivedOn !== null && !x.blind && !x.p.rentElsewhere && x.allRows.length + x.allClaims.length === 0
  const shown = list.filter((x) => !quiet(x))
  const byAmount = (a: ArrearsRow, b: ArrearsRow): number => (b.arrearsCents ?? 0) - (a.arrearsCents ?? 0)
  const rows = shown.flatMap((x) => x.rows)
  const claims = shown.flatMap((x) => x.claims)
  const all = sumsOf(rows, claims)
  const grouped = several && grouping === 'property'
  const columns = (withProperty: boolean): ReportColumn<ArrearsRow>[] => [
    { label: 'Mieter', lines: (r) => who(r, withProperty) },
    { label: 'Rückstand', num: true, lines: (r) => [amount(r.arrearsCents)] },
    ...(all.deferred > 0 ? [{ label: 'In Raten gestundet', num: true as const, lines: (r: ArrearsRow) => [amount(r.deferredCents)] }] : []),
    ...(all.notDemandable > 0 ? [{ label: 'Nur noch über die Abrechnung', num: true as const, lines: (r: ArrearsRow) => [amount(r.notDemandableCents)] }] : []),
    { label: 'Offen sind', lines: (r) => [...(r.detail.length > 0 ? r.detail : [NO_AMOUNT]), ...r.notes] },
  ]
  const claimColumns = (withProperty: boolean): ReportColumn<OpenClaim>[] => [
    { label: 'Mieter', lines: (c) => who(c, withProperty) },
    { label: 'Forderung', lines: (c) => [c.label, `entstanden am ${fmtDate(c.date)}`, ...claimHints(c)] },
    { label: 'Betrag', num: true, lines: (c) => [fmtEuro(c.amountCents)] },
    { label: 'Stand', lines: (c) => [claimRowView(c).badge.text] },
  ]
  const block = (id: string, title: string | null, own: readonly ArrearsRow[], open: readonly OpenClaim[], accounts: readonly LedgerTableRow[], notes: string[], withProperty: boolean): ArrearsBlock => {
    const at = title === null ? '' : `: ${title}`
    return {
      key: id, title, sum: sumsLine(sumsOf(own, open)),
      table: own.length > 0 ? reportTable(`${ARREARS_TITLE}${at}`, columns(withProperty), own, (r) => `${r.propertyId}:${r.tenancyId}`) : null,
      claims: open.length > 0 ? reportTable(`Sonstige offene Forderungen${at}`, claimColumns(withProperty), open, (c) => `${c.propertyId}:${claimKey(c)}`) : null,
      notes: [...(accountSpec.footnotes?.(accounts.filter((a) => own.some((r) => r.tenancyId === a.tenancyId))) ?? []), ...notes],
    }
  }
  const spans = (own: readonly ArrearsRow[]) => own.filter((r) => r.since !== '').map((r) => ({ label: '', from: r.since, to: r.since }))
  const blocks = grouped
    ? shown.filter((x) => x.rows.length + x.claims.length > 0).map((x) => block(x.p.id, x.p.name, x.rows, x.claims, x.account, [], false))
    : rows.length + claims.length > 0 ? [block('alle', null, [...rows].sort(byAmount), claims, shown.flatMap((x) => x.account), [], several)] : []
  const names = (pick: (x: (typeof list)[number]) => boolean): string[] => list.filter(pick).map((x) => x.p.name)
  const never = names((x) => !x.p.rentRecorded && x.rows.some((r) => r.arrearsCents !== null))
  const unsure = names((x) => x.unsure)
  const away = names((x) => x.p.rentElsewhere)
  const sold = names((x) => x.account.some((r) => r.row?.rentTransfer !== undefined))
  const awaited = shown.flatMap((x) => x.awaited)
  const stale = loosePaymentsText(shown.flatMap((x) => x.stale), STALE)
  const older = rows.some((r) => r.arrearsCents !== null && r.since < `${year - 3}-01-01`)
  const notes = [
    ...(awaited.length > 0 ? [`Fällig, aber noch nicht als Rückstand gezählt, weil der Eingang noch erwartet wird: ${fmtEuro(awaited.reduce((a, c) => a + c, 0))} bei ${awaited.length} ${awaited.length === 1 ? 'Mieter' : 'Mietern'}.`] : []),
    ...(away.length > 0 ? [elsewhereArrearsNote(several ? [namesText(away)] : [])] : []),
    ...(sold.length > 0 ? [rentTransferNote(several ? [namesText(sold)] : [])] : []),
    ...(never.length > 0 ? [neverRecordedNote(several ? never : [])] : []),
    ...(unsure.length > 0 ? [`Keine Miete erfasst, ob etwas offen ist, weiß Mietfuchs nicht${several ? `: ${namesText(unsure)}` : ''}.`] : []),
    ...(stale !== null ? [`${stale}, in keiner Zahl enthalten.`] : []),
    ...(older ? ['Mietforderungen verjähren drei Jahre nach Ende des Jahres, in dem sie fällig waren (§§ 195, 199 BGB). Mietfuchs prüft das für die Monate im Mietkonto nicht.'] : []),
    ...(several ? ownershipSummary('Mieten', shown.map((x) => ({ name: x.p.name, ownedFrom: x.p.ownedFrom, spans: spans(x.rows) })), true) : shown.flatMap((x) => ownershipNotes('Mieten', x.p.ownedFrom, spans(x.rows)))),
    ...archivedNotes(shown.map((x) => x.p), list.filter(quiet).map((x) => x.p), several),
  ]
  const keptRows = new Set(rows)
  const keptClaims = new Set(claims)
  const left = { rows: shown.flatMap((x) => x.allRows.filter((r) => !keptRows.has(r))), claims: shown.flatMap((x) => x.allClaims.filter((c) => !keptClaims.has(c))) }
  const leftCount = new Set([...left.rows, ...left.claims].map((r) => `${r.propertyId}:${r.tenancyId}`)).size
  const inArrears = rows.filter((r) => r.arrearsCents !== null)
  const beside = besideOf(all)
  const propertyCells = (own: readonly ArrearsRow[], open: readonly OpenClaim[], known: boolean): string[] => {
    const s = sumsOf(own, open)
    return [
      known ? String(own.filter((r) => r.arrearsCents !== null).length) : NO_AMOUNT, known ? fmtEuro(s.arrears) : NO_AMOUNT,
      s.deferred > 0 ? fmtEuro(s.deferred) : NO_AMOUNT, s.notDemandable > 0 ? fmtEuro(s.notDemandable) : NO_AMOUNT, s.claims > 0 ? fmtEuro(s.claims) : NO_AMOUNT,
    ]
  }
  const known = shown.some((x) => x.known)
  return {
    several, rows: [...rows].sort(byAmount), claims, blocks, notes, empty: rows.length + claims.length === 0,
    total: inArrears.length > 0 ? arrearsTotalText(inArrears.map((r) => ({ key: '', propertyId: r.propertyId, propertyName: r.propertyName, tenancyId: r.tenancyId, tenantName: r.tenantName, unitName: r.unitName, movedOut: r.movedOut, cents: r.arrearsCents ?? 0 })))
      : known ? arrearsTotalText([]) : 'Ob Miete offen ist, weiß Mietfuchs hier nicht.',
    beside: beside.length > 0 ? `Daneben, nicht im Rückstand enthalten: ${beside.join(', ')}.` : null,
    hidden: leftCount > 0 ? `Nicht enthalten: ${leftCount} Mieter (${sumsLine(sumsOf(left.rows, left.claims))}).` : null,
    perProperty: !several ? null : reportTable('Summe je Objekt', [
      { label: 'Objekt', lines: (x) => [x.p.name, x.p.archivedOn !== null ? 'archiviert' : ''] },
      ...['Mieter im Rückstand', 'Rückstand', 'In Raten gestundet', 'Nur noch über die Abrechnung', 'Sonstige Forderungen offen'].map((label, i) => ({ label, num: true as const, lines: (x: (typeof list)[number]) => [propertyCells(x.rows, x.claims, x.known)[i] ?? NO_AMOUNT] })),
    ], shown, (x) => x.p.id, [[overallLabel(shown.length)], ...propertyCells(rows, claims, known).map((c) => [c])]),
  }
}

// Je Mieter eine Zeile, jede Art in ihrer Spalte: So lässt sich keine mit einer anderen zusammenzählen, ohne es zu merken.
type CsvRow = Person & Pick<ArrearsRow, 'arrearsCents' | 'deferredCents' | 'notDemandableCents'> & { otherRentCents: number | null; claimCents: number | null; hint: string }
export function rentArrearsCsv(v: Pick<ArrearsView, 'rows' | 'claims' | 'several'>): string {
  const keyOf = (r: Pick<Person, 'propertyId' | 'tenancyId'>): string => `${r.propertyId}:${r.tenancyId}`
  const people = new Map<string, Person>()
  for (const r of [...v.rows, ...v.claims]) if (!people.has(keyOf(r))) people.set(keyOf(r), r)
  const rows = [...people].map(([id, p]): CsvRow => {
    const own = v.rows.find((r) => keyOf(r) === id)
    const claims = v.claims.filter((c) => keyOf(c) === id)
    const open = (kind: boolean): number | null => claims.filter((c) => (c.kind === 'arrears') === kind).reduce((a, c) => a + Math.max(c.openCents, 0), 0) || null
    return {
      propertyId: p.propertyId, propertyName: p.propertyName, tenancyId: p.tenancyId, tenantName: p.tenantName, unitName: p.unitName, movedOut: p.movedOut,
      arrearsCents: own?.arrearsCents ?? null, deferredCents: own?.deferredCents ?? null, notDemandableCents: own?.notDemandableCents ?? null, otherRentCents: open(true), claimCents: open(false),
      hint: [own && own.detail.length > 0 ? `${own.detail.join(', ')}.` : '', ...(own?.notes ?? []), ...claims.map((c) => `${c.label}: ${claimRowView(c).badge.text}.`)].filter(Boolean).join(' '),
    }
  })
  const spec: TableSpec<CsvRow> = {
    key: keyOf, text: (r) => r.tenantName,
    columns: [
      ...(v.several ? [{ id: 'property', label: 'Objekt', value: (r: CsvRow) => r.propertyName }] : []),
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName },
      { id: 'unit', label: 'Wohnung', value: (r) => r.unitName },
      { id: 'movedOut', label: 'Ausgezogen am', value: (r) => r.movedOut, format: 'date' },
      { id: 'arrears', label: 'Rückstand', value: (r) => r.arrearsCents, format: 'cents' },
      { id: 'deferred', label: 'In Raten gestundet', value: (r) => r.deferredCents, format: 'cents' },
      { id: 'notDemandable', label: 'Nur noch über die Abrechnung', value: (r) => r.notDemandableCents, format: 'cents' },
      { id: 'otherRent', label: 'Mietrückstand aus einem anderen Programm', value: (r) => r.otherRentCents, format: 'cents' },
      { id: 'claims', label: 'Sonstige Forderungen offen', value: (r) => r.claimCents, format: 'cents' },
      { id: 'hint', label: 'Hinweis', value: (r) => r.hint || null },
    ],
  }
  return listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(rows, spec, EMPTY_TABLE_STATE) })
}

export function rentArrearsPrint(v: ArrearsView, facts: PrintList['facts']): PrintList {
  return {
    title: ARREARS_TITLE, facts, columns: [], rows: [],
    sections: [
      ...(v.perProperty ? [printTable(v.perProperty, 'Summe je Objekt')] : []),
      ...v.blocks.flatMap((b) => {
        const name = b.title === null ? '' : `: ${b.title}`
        const under = b.title === null ? b.notes : [`${b.sum}.`, ...b.notes]
        return [...(b.table ? [printTable(b.table, `${ARREARS_TITLE}${name}`, under)] : []), ...(b.claims ? [printTable(b.claims, `Sonstige offene Forderungen${name}`, b.table ? [] : under)] : [])]
      }),
    ],
    total: [v.total, ...(v.beside !== null ? [v.beside] : [])].join(' '), notes: [...(v.hidden !== null ? [v.hidden] : []), ...v.notes, ARREARS_NOTE],
  }
}
