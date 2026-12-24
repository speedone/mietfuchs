// „Mieteinnahmen“ (#1146, vorher „Zahlungen je Monat“) über Jahre, Monate und mehrere Objekte, als reine Regel. Je Mieter und Jahr die
// Zeile der Liste im Mietkonto (`ledgerTableRows`), je Monat, was der Server ihm zuordnet; gerechnet wird nichts außer Summen.
// `monthFacts` ist die eine Stelle, die einen Monat in Worte fasst: Was Mietfuchs nicht führt, hat Worte und keinen Betrag.
//
// Die Monate eines Jahres kommen aus dem Mietkonto dieses Jahres, das am 31.12. endet: Eine spätere Zahlung steht nicht bei ihrem Monat,
// sondern beim Jahr des Eingangs in der Zeile „Für andere Jahre“ (`otherCents`). So ergeben die Monate das Gezahlte des Jahres.
//
// Vereinbartes und Gezahltes lassen sich über Jahre addieren, ein Rückstand nicht: Er ist je Jahr der Stand am 31.12. und enthält die
// Jahre davor. Über mehrere Jahre gilt deshalb der des letzten.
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
import { monthArrears, tenantHints } from './openItemsView'
import { spanText, stateTest, unitTest, type GroupingId, type ReportFilter, type UnitFacts } from './reportFilter'
import { amount, NO_AMOUNT, printTable, reportTable, type ReportColumn, type ReportTable, type TenantRef } from './reportList'
import { archivedNotes, neverRecordedNote, rentMissingNote, unknownArrearsNote } from './reportNotes'
import { applyTable, EMPTY_TABLE_STATE, type TableSpec } from './tableView'
import { namesText } from './tenantResultsView'
import type { InstallmentPlanView, RentLedger, RentLedgerRow, RentMonth, SettlementClaim, Tenancy } from './types'

export const INCOME_TITLE = 'Mieteinnahmen'
export const INCOME_NOTE = 'Vereinbart ist die Miete samt Vorauszahlungen. „Gezahlt“ je Jahr ist, was im Kalenderjahr einging. In den Monaten steht eine Zahlung bei dem Monat, für den sie zählt, soweit sie bis zum Jahresende einging, im laufenden Jahr bis heute. Was für Monate eines anderen Jahres kam, steht darunter in einer eigenen Zeile. Zahlungen aus Abrechnungen und auf sonstige Forderungen stehen nicht hier.'
export const INCOME_TAX_NOTE = 'Das sind die Zahlen des Mietkontos, nicht die der Steuer. Dort zählen auch Zahlungen aus Abrechnungen und andere Einnahmen, in der Regel in dem Jahr, in dem das Geld eingeht (§ 11 EStG). Für die Steuer gilt der Bericht „Überschuss je Objekt über die Jahre“.'

export type IncomePart = {
  id: string; name: string
  // Die Mietkonten der gewählten Jahre, aufsteigend
  ledgers: readonly RentLedger[]; settlements: readonly SettlementClaim[]; plans: readonly InstallmentPlanView[]
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'start' | 'end'>[]
  // Nutzungsart und Fläche je Mietverhältnis
  units: ReadonlyMap<string, UnitFacts>
  archivedOn: string | null; ownedFrom: string | null; rentElsewhere: boolean
  // Im Objekt ist je eine Mietzahlung erfasst; ohne sie steht das ganze gezeigte Jahr offen
  rentRecorded: boolean
  // #1293: Jahre mit Miete im Rückstand, aber ohne erfasste Zahlung (`rentMissingIn`)
  rentMissingYears: readonly number[]
}

// `null` heißt nicht bekannt oder nicht geführt. `open` ist nur, was Rückstand ist: Die Summe der Monate und der Teil aus früheren
// Jahren ergeben den Rückstand der Zeile.
// `parking`: der Teil von `agreed`, der auf den Stellplatz als eigenen Posten entfällt (#829, #1253); fehlt ohne einen
export type MonthFacts = { agreed: number | null; parking?: number; paid: number | null; open: number | null; lines: string[] }
export function monthFacts(row: Pick<RentLedgerRow, 'rentElsewhere' | 'rentTransfer'>, mo: RentMonth, year: number, asOf: string): MonthFacts {
  const facts = factsOf(row, mo, year, asOf)
  // Nur, wo der ganze Monat als vereinbart zählt: Von einem Teil, den hier zahlt, wer sonst woanders zahlt, ist die Aufteilung nicht bekannt
  return facts.agreed === mo.sollCents && (mo.parkingRentCents ?? 0) > 0 ? { ...facts, parking: mo.parkingRentCents ?? 0 } : facts
}
function factsOf(row: Pick<RentLedgerRow, 'rentElsewhere' | 'rentTransfer'>, mo: RentMonth, year: number, asOf: string): MonthFacts {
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

// Ein Mieter in einem Jahr. `olderCents`: der Teil des Rückstands aus früheren Jahren; `otherCents`: was im Jahr einging, aber für Monate
// anderer Jahre zählt, abzüglich dessen, was für Monate dieses Jahres schon vorher da war
type MonthRow = { year: number; month: number; facts: MonthFacts }
export type IncomeCell = LedgerTableRow & { year: number; olderCents: number; otherCents: number; hints: string[]; months: MonthRow[] }
// Ein Mieter oder eine Wohnung über die gewählten Jahre; `cells` nach Jahr, bei einer Wohnung auch mehrere Mieter je Jahr.
// `people`: wer in der Reihe steht, in der Reihenfolge der Namen
export type IncomeRow = Sums & { key: string; propertyId: string; propertyName: string; tenantName: string; unitName: string; unitKey: string; under: string[]; people: TenantRef[]; cells: IncomeCell[] }
export type IncomeDetail = { key: string; name: string; tables: ReportTable[]; notes: string[] }
export type IncomeBlock = { key: string; title: string | null; table: ReportTable; details: IncomeDetail[]; sum: string; notes: string[] }
export type IncomeView = {
  several: boolean
  // Das letzte gewählte Jahr; `multi`: mehrere
  year: number
  multi: boolean
  // Falsch: nur Summen je Jahr (Kurzfassung), auf Schirm, Blatt und in der Datei
  withMonths: boolean
  // Die Monate enden am Jahresende, nicht heute
  closed: boolean
  // Je Mieter, unabhängig von der Gruppierung
  rows: IncomeRow[]
  blocks: IncomeBlock[]
  // Alles zusammen je Jahr und je Monat
  periods: ReportTable[]
  perProperty: ReportTable | null
  total: string
  hidden: string | null
  notes: string[]
  empty: boolean
}

type Sums = { agreed: number | null; parking: number | null; paid: number | null; arrears: number | null }
const add = (list: readonly (number | null)[]): number | null => { const known = list.filter((c): c is number => c !== null); return known.length > 0 ? known.reduce((a, c) => a + c, 0) : null }
// Der Stellplatz im Vereinbarten einer Zeile; `null` ohne eigenen Posten oder ohne Vereinbartes
const parkingOf = (c: IncomeCell): number | null => (c.sollCents === null ? null : add(c.months.map((m) => m.facts.parking ?? null)))
export const PARKING_LABEL = 'davon Stellplatz'
const agreedLines = (s: Pick<Sums, 'agreed' | 'parking'>): string[] => [amount(s.agreed), ...(s.parking !== null ? [`${PARKING_LABEL} ${fmtEuro(s.parking)}`] : [])]
// `year`: das Jahr, dessen Rückstand gilt; wer darin nicht vorkommt, schuldet nichts mehr
const sumsOf = (cells: readonly IncomeCell[], year: number): Sums => ({ agreed: add(cells.map((r) => r.sollCents)), parking: add(cells.map(parkingOf)), paid: add(cells.map((r) => r.paidCents)), arrears: add(cells.filter((c) => c.year === year).map((r) => r.arrearsCents)) })
const refOf = (c: Pick<IncomeCell, 'tenancyId' | 'tenantName'>, propertyId: string): TenantRef => ({ tenancyId: c.tenancyId, propertyId, name: c.tenantName })
const unique = <T,>(list: readonly T[]): T[] => [...new Set(list)]

// Mehrere Mieter in einem Monat: in einer Wohnung mit Namen, sonst gezählt
function mergedFacts(list: readonly { tenantName: string; facts: MonthFacts }[], named: boolean): MonthFacts {
  const [first] = list
  if (first && list.length === 1) return first.facts
  const count = (test: (f: MonthFacts) => boolean, what: string): string[] => { const n = list.filter((x) => test(x.facts)).length; return n > 0 ? [`${n} ${what}`] : [] }
  const parking = add(list.map((x) => x.facts.parking ?? null))
  return {
    agreed: add(list.map((x) => x.facts.agreed)), ...(parking !== null ? { parking } : {}), paid: add(list.map((x) => x.facts.paid)), open: add(list.map((x) => x.facts.open)),
    lines: named ? list.map((x) => `${x.tenantName}: ${x.facts.lines.join(', ')}`) : [
      ...count((f) => f.open !== null, 'offen'), ...count((f) => f.lines.includes('nicht erfasst'), 'nicht erfasst'), ...count((f) => f.lines.some((l) => l.startsWith('in einem anderen Programm')), 'in einem anderen Programm'),
    ],
  }
}

const OTHER_LABEL = 'für andere Jahre'
// Die Zeile unter den Monaten eines Jahres; `null`, wo beides dasselbe ergibt
function otherFacts(year: number, list: readonly number[]): MonthFacts | null {
  const later = list.filter((c) => c > 0).reduce((a, c) => a + c, 0)
  const before = list.filter((c) => c < 0).reduce((a, c) => a + c, 0)
  if (later === 0 && before === 0) return null
  const both = later > 0 && before < 0
  return {
    agreed: null, paid: later + before, open: null,
    lines: [...(later > 0 ? [`${year} eingegangen für Monate davor oder danach${both ? `: ${fmtEuro(later)}` : ''}`] : []), ...(before < 0 ? [`vor ${year} eingegangen, oben schon bei den Monaten${both ? `: ${fmtEuro(-before)}` : ''}`] : [])],
  }
}
// Der Stichtag der Monate, gleich bei einem und mehreren Jahren
const monthHeads = (closed: boolean): { paid: string; open: string } => (closed ? { paid: 'Gezahlt bis Jahresende', open: 'Offen am Jahresende' } : { paid: 'Gezahlt bis heute', open: 'Offen heute' })

export function rentIncomeView(parts: readonly IncomePart[], filter: ReportFilter, grouping: GroupingId, several: boolean, today: string, withMonths = true): IncomeView {
  const byUnit = unitTest(filter)
  const byState = stateTest(filter, 'rent')
  const currentYear = Number(today.slice(0, 4))
  const years = unique(parts.flatMap((p) => p.ledgers.map((l) => l.year))).sort((a, b) => a - b)
  const year = years.at(-1) ?? currentYear
  const firstYear = years[0] ?? year
  const multi = years.length > 1
  const span = spanText({ from: firstYear, to: year })
  const past = year < currentYear
  const closed = multi || past
  const arrearsWord = past ? `Rückstand zum 31.12.${year}` : multi ? 'Rückstand heute' : 'Rückstand'
  const paidWord = multi ? `Gezahlt ${span}` : `Gezahlt im Jahr ${year}`
  const line = (s: Sums): string => `Vereinbart ${amount(s.agreed)}, ${multi ? `${span}` : `im Jahr ${year}`} gezahlt ${amount(s.paid)}, ${arrearsWord} ${amount(s.arrears)}`
  const list = parts.map((p) => {
    const tenancies = new Map(p.tenancies.map((t) => [t.id, t]))
    const cellsOf = (ledger: RentLedger): IncomeCell[] => {
      const spec = ledgerTableSpec(ledger.year, currentYear)
      const inTenancy = (tenancyId: string, month: number): boolean => {
        const t = tenancies.get(tenancyId)
        const m = `${ledger.year}-${String(month).padStart(2, '0')}`
        return t === undefined || (t.start.slice(0, 7) <= m && (t.end === null || t.end.slice(0, 7) >= m))
      }
      const account = ledgerTableRows(ledger, {
        claims: p.settlements, currentYear, plans: p.plans.filter((x) => x.subject === 'arrears').map((x) => ({ tenancyId: x.tenancyId, text: `${arrearsPlanLine(x, { today: ledger.year < currentYear })}.` })),
      })
      // Wer nur noch Zahlungen aus einer Abrechnung hat, zahlt keine Miete; der Hinweis sagt es
      return account.filter((r) => r.row !== null || r.arrearsCents !== null).map((r): IncomeCell => {
        const months = (r.row?.months ?? []).filter((mo) => mo.sollCents > 0 || mo.paidCents !== 0 || inTenancy(r.tenancyId, mo.month)).map((mo) => ({ year: ledger.year, month: mo.month, facts: monthFacts(r.row ?? {}, mo, ledger.year, ledger.asOf ?? today) }))
        // Ein ganzes Jahr nach dem Übergang: der Strich der Monate auch beim Mieter, beim Rückstand nur, wenn nie eine Miete erfasst ist
        const gone = r.row?.rentTransfer !== undefined && months.every((m) => m.facts.agreed === null && m.facts.paid === null)
        return { ...r, ...(gone ? { sollCents: null, paidCents: r.paidCents || null, arrearsCents: p.rentRecorded ? r.arrearsCents : r.arrearsCents || null } : {}), year: ledger.year, hints: tenantHints(spec, r), months, olderCents: Math.max(0, (r.arrearsCents ?? 0) - months.reduce((a, m) => a + (m.facts.open ?? 0), 0)), otherCents: r.paidCents === null ? 0 : r.paidCents - months.reduce((a, m) => a + (m.facts.paid ?? 0), 0) }
      })
    }
    const byTenancy = new Map<string, IncomeCell[]>()
    for (const cell of [...p.ledgers].sort((a, b) => a.year - b.year).flatMap(cellsOf)) byTenancy.set(cell.tenancyId, [...(byTenancy.get(cell.tenancyId) ?? []), cell])
    const all = [...byTenancy].map(([id, cells]): IncomeRow => {
      const last = cells.at(-1) as IncomeCell
      return { key: `${p.id}:${id}`, propertyId: p.id, propertyName: p.name, tenantName: last.tenantName, unitName: last.unitName, unitKey: `${p.id}:${tenancies.get(id)?.unitId ?? last.unitName}`, under: [last.unitName], people: [refOf(last, p.id)], cells, ...sumsOf(cells, year) }
    })
    // Der Stand der Miete ist der des letzten Jahres, in dem der Mieter vorkommt
    const rows = all.filter((r) => { const facts = p.units.get(r.cells[0]?.tenancyId ?? ''); return (!byUnit || (facts !== undefined && byUnit(facts))) && (!byState || byState(r.cells.at(-1)?.standing ?? '')) })
    return { p, all, rows }
  })
  const rows = list.flatMap((x) => x.rows)
  const kept = new Set(rows)
  const left = list.flatMap((x) => x.all.filter((r) => !kept.has(r)))
  const cellsOfAll = (own: readonly IncomeRow[]): IncomeCell[] => own.flatMap((r) => r.cells)
  // Je Wohnung alle Mieter nacheinander
  const unitRows = (own: readonly IncomeRow[]): IncomeRow[] => unique(own.map((r) => r.unitKey)).flatMap((key) => {
    const mine = own.filter((r) => r.unitKey === key)
    const [first] = mine
    const cells = cellsOfAll(mine).sort((a, b) => a.year - b.year)
    return first ? [{ ...first, key, under: [namesText(mine.map((r) => r.tenantName))], people: mine.flatMap((r) => r.people), cells, ...sumsOf(cells, year) }] : []
  })
  const byFlat = grouping === 'unit'
  const statusCells = (r: IncomeRow): IncomeCell[] => r.cells.filter((c) => c.year === r.cells.at(-1)?.year)
  const statusLines = (r: IncomeRow): string[] => {
    const own = statusCells(r)
    const opening = own.length === 1 && !multi ? own[0]?.openingCents ?? null : null
    return [
      ...own.map((c) => `${multi ? `${c.year}: ` : ''}${byFlat && own.length > 1 ? `${c.tenantName}: ` : ''}${c.status}`),
      opening !== null ? `Übertrag aus ${year - 1}: ${opening < 0 ? 'offen' : 'vorausbezahlt'} ${fmtEuro(Math.abs(opening))}` : '',
      ...(withMonths || multi ? [] : hintsOf(r)),
    ]
  }
  // Derselbe Hinweis in mehreren Jahren steht einmal da, mit ihnen davor
  const hintsOf = (r: IncomeRow): string[] => {
    const named = byFlat && new Set(r.cells.map((c) => c.tenancyId)).size > 1
    const found = new Map<string, number[]>()
    for (const c of r.cells) for (const h of c.hints) { const text = `${named ? `${c.tenantName}: ` : ''}${h}`; found.set(text, unique([...(found.get(text) ?? []), c.year])) }
    const when = (list: readonly number[]): string => { const [from, to] = [list[0] ?? year, list.at(-1) ?? year]; return to - from + 1 === list.length ? spanText({ from, to }) : list.join(', ') }
    return [...found].map(([text, own]) => (multi ? `${when(own)}: ${text}` : text))
  }
  // Heißen zwei gleich, steht der Name nur einmal da (`namesText`) und meint keinen von beiden allein: ein Eintrag ohne Akte. Nach Wohnung stehen sie in der zweiten Zeile
  const tenantsOf = (r: IncomeRow): TenantRef[] => unique(r.people.map((t) => t.name)).flatMap((name) => { const same = r.people.filter((t) => t.name === name); return same.length > 1 ? [{ tenancyId: null, propertyId: r.propertyId, name }] : same })
  const columns = (withProperty: boolean): ReportColumn<IncomeRow>[] => [
    {
      label: byFlat ? 'Wohnung' : 'Mieter', lines: (r) => [byFlat ? r.unitName : r.tenantName, ...r.under, withProperty ? r.propertyName : ''],
      tenants: (r, line) => (line === (byFlat ? 1 : 0) ? tenantsOf(r) : []),
    },
    { label: 'Vereinbart', num: true, ...(rows.some((r) => r.parking !== null) ? { wraps: true as const } : {}), lines: agreedLines },
    { label: paidWord, num: true, lines: (r) => [amount(r.paid)] },
    { label: arrearsWord, num: true, lines: (r) => [amount(r.arrears)] },
    { label: 'Stand', lines: statusLines, tenants: (r, line) => { const own = statusCells(r); return byFlat && own.length > 1 ? own.slice(line, line + 1).map((c) => refOf(c, r.propertyId)) : [] } },
  ]
  const yearTable = (label: string, cells: readonly IncomeCell[]): ReportTable => {
    const own = unique(cells.map((c) => c.year)).sort((a, b) => a - b)
    const total = sumsOf(cells, year)
    return reportTable(label, [
      { label: 'Jahr', lines: (y: number) => [String(y)] },
      { label: 'Vereinbart', num: true, lines: (y) => agreedLines(sumsOf(cells.filter((c) => c.year === y), y)) },
      { label: 'Gezahlt im Jahr', num: true, lines: (y) => [amount(sumsOf(cells.filter((c) => c.year === y), y).paid)] },
      { label: 'Rückstand am Jahresende', num: true, lines: (y) => [amount(sumsOf(cells.filter((c) => c.year === y), y).arrears), y >= currentYear ? 'Stand heute' : ''] },
      { label: 'Stand', lines: (y) => { const mine = cells.filter((c) => c.year === y); const n = mine.filter((c) => c.gaps).length; return mine.length === 1 ? [mine[0]?.status ?? ''] : [n > 0 ? `bei ${n} von ${mine.length} Mietern nicht alle Monate hier erfasst` : ''] } },
    ], own, String, own.length > 1 ? [['Summe'], agreedLines(total), [amount(total.paid)], ['nicht addiert'], ['']] : null)
  }
  // `owner`: das Objekt eines Mieters oder einer Wohnung, deren Mieter im Monat eines Wechsels mit Namen dastehen; `null`: alle zusammen, gezählt
  const monthTable = (label: string, cells: readonly IncomeCell[], owner: string | null): ReportTable => {
    const byMonth = new Map<string, (Pick<IncomeCell, 'tenancyId' | 'tenantName'> & { facts: MonthFacts })[]>()
    for (const c of cells) for (const m of c.months) { const key = `${m.year}-${String(m.month).padStart(2, '0')}`; byMonth.set(key, [...(byMonth.get(key) ?? []), { tenancyId: c.tenancyId, tenantName: c.tenantName, facts: m.facts }]) }
    const other = unique(cells.map((c) => c.year)).flatMap((y) => { const facts = otherFacts(y, cells.filter((c) => c.year === y).map((c) => c.otherCents)); return facts ? [{ key: `${y}-13`, facts, who: [] }] : [] })
    const own = [...[...byMonth].map(([key, facts]) => ({ key, facts: mergedFacts(facts, owner !== null), who: owner !== null && facts.length > 1 ? facts.map((f) => refOf(f, owner)) : [] })), ...other].sort((a, b) => (a.key < b.key ? -1 : 1))
    const heads = monthHeads(closed)
    const sum = (pick: (f: MonthFacts) => number | null): string => amount(add(own.map((m) => pick(m.facts))))
    return reportTable(label, [
      { label: 'Monat', lines: (m: (typeof own)[number]) => [`${MONTH_NAMES[Number(m.key.slice(5)) - 1] ?? 'Für andere Jahre'}${multi ? ` ${m.key.slice(0, 4)}` : ''}`] },
      { label: 'Vereinbart', num: true, lines: (m) => [amount(m.facts.agreed)] },
      { label: heads.paid, num: true, lines: (m) => [amount(m.facts.paid)] },
      { label: heads.open, num: true, lines: (m) => [amount(m.facts.open)] },
      { label: 'Stand', lines: (m) => m.facts.lines, tenants: (m, line) => m.who.slice(line, line + 1) },
    ], own, (m) => m.key, [['Summe'], agreedLines({ agreed: add(own.map((m) => m.facts.agreed)), parking: add(own.map((m) => m.facts.parking ?? null)) }), [sum((f) => f.paid)], [multi ? 'nicht addiert' : sum((f) => f.open)], ['']])
  }
  const detail = (r: IncomeRow, withProperty: boolean): IncomeDetail => {
    const name = [byFlat ? r.unitName : r.tenantName, byFlat ? '' : r.unitName, withProperty ? r.propertyName : ''].filter((t) => t !== '').join(', ')
    const older = r.cells.filter((c) => c.year === firstYear).reduce((a, c) => a + c.olderCents, 0)
    return {
      key: r.key, name, notes: [...(older > 0 ? [`Dazu aus ${multi ? `den Jahren vor ${firstYear}` : 'früheren Jahren'} offen${multi && firstYear < currentYear ? ` (am 31.12.${firstYear})` : ''}: ${fmtEuro(older)}.`] : []), ...hintsOf(r)],
      tables: [...(multi ? [yearTable(`${INCOME_TITLE} je Jahr: ${name}`, r.cells)] : []), ...(withMonths && r.cells.some((c) => c.months.length > 0) ? [monthTable(`${INCOME_TITLE} je Monat: ${name}`, r.cells, r.propertyId)] : [])],
    }
  }
  const heading = byFlat ? 'Je Wohnung' : 'Je Mieter'
  const block = (key: string, title: string | null, own: readonly IncomeRow[], notes: string[], withProperty: boolean): IncomeBlock => {
    const shown = byFlat ? unitRows(own) : own
    const cells = cellsOfAll(own)
    return {
      key, title, sum: line(sumsOf(cells, year)), notes: [...(ledgerTableSpec(year, currentYear).footnotes?.(cells.filter((c) => c.year === year)) ?? []), ...notes],
      table: reportTable(`${heading}${title === null ? '' : `: ${title}`}`, columns(withProperty), shown, (r) => r.key),
      details: !withMonths && !multi ? [] : shown.map((r) => detail(r, withProperty)).filter((d) => d.tables.length > 0),
    }
  }
  const grouped = several && grouping === 'property'
  const spansOf = (x: (typeof list)[number]) => unique(cellsOfAll(x.rows).map((c) => c.year)).map((y) => ({ label: String(y), from: `${y}-01-01`, to: `${y}-12-31` }))
  const blocks = grouping === 'none' || rows.length === 0 ? [] : grouped
    ? list.filter((x) => x.rows.length > 0).map((x) => block(x.p.id, x.p.name, x.rows, ownershipNotes('Mieten', x.p.ownedFrom, spansOf(x)), false))
    : [block('alle', null, rows, [], several)]
  const cells = cellsOfAll(rows)
  const overall = rows.length > 1 || grouping === 'none'
  const periods = rows.length === 0 ? [] : [
    ...((multi && overall) || (grouping === 'none' && !withMonths) ? [yearTable('Je Jahr', cells)] : []),
    ...(withMonths && overall ? [monthTable('Je Monat', cells, null)] : []),
  ]
  const away = list.filter((x) => x.p.rentElsewhere).map((x) => x.p.name)
  const never = list.filter((x) => !x.p.rentRecorded && cellsOfAll(x.rows).some((c) => (c.arrearsCents ?? 0) > 0)).map((x) => x.p.name)
  const missing = unique(list.flatMap((x) => (x.p.rentRecorded ? x.p.rentMissingYears : []))).sort((a, b) => a - b).flatMap((y) => {
    const names = list.filter((x) => x.p.rentRecorded && x.p.rentMissingYears.includes(y) && cellsOfAll(x.rows).some((c) => c.year === y && (c.arrearsCents ?? 0) > 0)).map((x) => x.p.name)
    return names.length > 0 ? [rentMissingNote(several ? names : [], y, y >= currentYear)] : []
  })
  const unsure = list.filter((x) => !x.p.rentRecorded && !x.p.rentElsewhere && cellsOfAll(x.rows).some((c) => c.year === year && c.row?.rentTransfer !== undefined && c.arrearsCents === null)).map((x) => x.p.name)
  const gaps = rows.filter((r) => r.cells.some((c) => c.gaps && c.standing !== 'elsewhere')).length
  const sold = list.filter((x) => cellsOfAll(x.rows).some((c) => c.row?.rentTransfer !== undefined)).map((x) => x.p.name)
  const settlementOnly = list.some((x) => x.p.ledgers.some((l) => l.settlementOnly.length > 0 || l.rows.some((r) => r.settlementYearCents !== 0)))
  const notes = [
    ...(never.length > 0 ? [neverRecordedNote(several ? never : [], multi ? 'des jeweiligen Jahres' : past ? `des Jahres ${year}` : undefined)] : []),
    ...missing,
    ...(unsure.length > 0 ? [unknownArrearsNote(several ? unsure : [])] : []),
    ...(multi ? [`Der Rückstand ist je Jahr der Stand am 31.12.${past ? '' : ', im laufenden Jahr der von heute'}, und er enthält die Jahre davor. Er wird deshalb nicht zusammengezählt.`] : []),
    ...(gaps > 0 ? [`Bei ${gaps} ${gaps === 1 ? 'Mieter sind' : 'Mietern sind'} nicht alle Monate hier erfasst; in den Summen fehlt, was dort gezahlt wurde.`] : []),
    ...(away.length > 0 ? [elsewhereArrearsNote(several ? [namesText(away)] : [])] : []),
    ...(sold.length > 0 ? [rentTransferNote(several ? [namesText(sold)] : [])] : []),
    ...(settlementOnly ? [`Zahlungen aus Abrechnungen stehen nicht hier; ${multi ? 'in diesen Jahren' : 'in diesem Jahr'} gibt es welche.`] : []),
    ...(several ? ownershipSummary('Mieten', list.map((x) => ({ name: x.p.name, ownedFrom: x.p.ownedFrom, spans: spansOf(x) })), grouped) : list.flatMap((x) => ownershipNotes('Mieten', x.p.ownedFrom, spansOf(x)))),
    ...archivedNotes(list.filter((x) => x.rows.length > 0).map((x) => x.p), [], several).map((n) => n.replace(' Was noch offen ist, steht weiter hier.', '')),
  ]
  const sumCells = (s: Sums): string[] => [amount(s.agreed), amount(s.paid), amount(s.arrears)]
  const leftSums = sumsOf(cellsOfAll(left), year)
  return {
    several, year, multi, withMonths, closed, rows, blocks, periods, notes, total: line(sumsOf(cells, year)), empty: rows.length === 0,
    hidden: left.length > 0 ? `Nicht enthalten: ${left.length} Mieter (${line(leftSums).replace('Vereinbart', 'vereinbart')}).` : null,
    perProperty: !several ? null : reportTable('Summe je Objekt', [
      { label: 'Objekt', lines: (x) => [x.p.name, x.p.archivedOn !== null ? 'archiviert' : ''] },
      { label: 'Mieter', num: true, lines: (x) => [String(x.rows.length)] },
      ...['Vereinbart', paidWord, arrearsWord].map((label, i) => ({ label, num: true as const, lines: (x: (typeof list)[number]) => [sumCells(sumsOf(cellsOfAll(x.rows), year))[i] ?? NO_AMOUNT] })),
    ], list, (x) => x.p.id, [[overallLabel(parts.length)], [String(rows.length)], ...sumCells(sumsOf(cells, year)).map((c) => [c])]),
  }
}

// Zuletzt und nur, wo eine Zeile einen Stellplatz als eigenen Posten hat, wie „Dem Erwerber übergeben“ bei den Kautionen
const parkingColumn = <R,>(rows: readonly R[], value: (r: R) => number | null): TableSpec<R>['columns'] => (rows.some((r) => value(r) !== null) ? [{ id: 'parking', label: PARKING_LABEL, value, format: 'cents' }] : [])

// Je Mieter und Monat eine Zeile, Gruppen ändern sie nicht. Ein Rückstand aus der Zeit vor dem ersten Jahr hat eine eigene („vor 2026“),
// sonst ergäbe die Spalte „Offen“ eines Jahres nicht den Rückstand, und ein früher Ausgezogener fehlte.
type CsvRow = { key: string; propertyName: string; tenantName: string; unitName: string; month: string; facts: MonthFacts }
export function rentIncomeCsv(v: Pick<IncomeView, 'rows' | 'several' | 'multi' | 'withMonths' | 'closed'>): string {
  if (!v.withMonths) return yearsCsv(v)
  const firstYear = Math.min(...v.rows.flatMap((r) => r.cells.map((c) => c.year)))
  const rows = v.rows.flatMap((r) => r.cells.flatMap((c): CsvRow[] => {
    const base = { propertyName: r.propertyName, tenantName: r.tenantName, unitName: r.unitName }
    return [
      ...c.months.map((m) => { const month = `${c.year}-${String(m.month).padStart(2, '0')}`; return { ...base, key: `${r.key}:${month}`, month, facts: m.facts } }),
      ...[otherFacts(c.year, [c.otherCents])].flatMap((facts) => (facts ? [{ ...base, key: `${r.key}:${c.year}:andere`, month: `${c.year} ${OTHER_LABEL}`, facts }] : [])),
      ...(c.olderCents > 0 && c.year === firstYear ? [{ ...base, key: `${r.key}:alt`, month: `vor ${c.year}`, facts: { agreed: null, paid: null, open: c.olderCents, lines: [c.row === null ? c.status : 'aus früheren Jahren offen'] } }] : []),
    ]
  }))
  const spec: TableSpec<CsvRow> = {
    key: (r) => r.key, text: (r) => r.tenantName,
    columns: [
      ...(v.several ? [{ id: 'property', label: 'Objekt', value: (r: CsvRow) => r.propertyName }] : []),
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName },
      { id: 'unit', label: 'Wohnung', value: (r) => r.unitName },
      { id: 'month', label: 'Monat', value: (r) => r.month },
      { id: 'agreed', label: 'Vereinbart', value: (r) => r.facts.agreed, format: 'cents' },
      { id: 'paid', label: monthHeads(v.closed).paid, value: (r) => r.facts.paid, format: 'cents' },
      { id: 'open', label: monthHeads(v.closed).open, value: (r) => r.facts.open, format: 'cents' },
      { id: 'status', label: 'Stand', value: (r) => r.facts.lines.join(', ') || null },
      ...parkingColumn(rows, (r) => r.facts.parking ?? null),
    ],
  }
  return listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(rows, spec, EMPTY_TABLE_STATE) })
}

// Die Kurzfassung: je Mieter und Jahr eine Zeile
function yearsCsv(v: Pick<IncomeView, 'rows' | 'several' | 'multi'>): string {
  type YearCsvRow = IncomeCell & { propertyName: string; rowKey: string }
  const rows = v.rows.flatMap((r) => r.cells.map((c): YearCsvRow => ({ ...c, propertyName: r.propertyName, rowKey: `${r.key}:${c.year}` })))
  const spec: TableSpec<YearCsvRow> = {
    key: (r) => r.rowKey, text: (r) => r.tenantName,
    columns: [
      ...(v.several ? [{ id: 'property', label: 'Objekt', value: (r: YearCsvRow) => r.propertyName }] : []),
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName },
      { id: 'unit', label: 'Wohnung', value: (r) => r.unitName },
      { id: 'year', label: 'Jahr', value: (r) => String(r.year) },
      { id: 'agreed', label: 'Vereinbart', value: (r) => r.sollCents, format: 'cents' },
      { id: 'paid', label: 'Gezahlt im Jahr', value: (r) => r.paidCents, format: 'cents' },
      { id: 'arrears', label: v.multi ? 'Rückstand am Jahresende' : 'Rückstand', value: (r) => r.arrearsCents, format: 'cents' },
      { id: 'status', label: 'Stand', value: (r) => r.status },
      { id: 'hint', label: 'Hinweis', value: (r) => r.hints.join(' ') || null },
      ...parkingColumn(rows, parkingOf),
    ],
  }
  return listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(rows, spec, EMPTY_TABLE_STATE) })
}

// Zuerst alles zusammen, dann je Gruppe die Tabelle und darunter Jahre und Monate mit dem Mieter als Zwischenzeile
export function rentIncomePrint(v: IncomeView, facts: PrintList['facts']): PrintList {
  const details = (b: IncomeBlock): PrintSection[] => (['Je Jahr', 'Je Monat'] as const).flatMap((title): PrintSection[] => {
    const kind = title === 'Je Jahr' ? 'Jahr' : 'Monat'
    const own = b.details.flatMap((d) => d.tables.filter((t) => t.columns[0]?.label === kind).map((t) => ({ d, t })))
    const [first] = own
    const last = kind === 'Monat' || !v.withMonths
    // Was bei allen gleich ist („Mietkonto geführt ab …“), steht einmal
    const shared = b.details.length > 1 ? (b.details[0]?.notes ?? []).filter((n) => b.details.every((d) => d.notes.includes(n))) : []
    return first === undefined ? [] : [{
      title: `${title}${b.title === null ? '' : `: ${b.title}`}`, headed: true, ...(v.multi && kind === 'Monat' ? {} : { keepGroups: true as const }), columns: first.t.columns,
      groups: own.map(({ d, t }) => { const g = printTable(t, null).groups[0]; return { head: d.name, rows: g?.rows ?? [], ...(g?.foot ? { foot: g.foot } : {}) } }),
      notes: last ? [
        ...shared.map((n) => `Alle ${b.table.columns[0]?.label === 'Wohnung' ? 'Wohnungen' : 'Mieter'}: ${n}`),
        ...b.details.flatMap((d) => { const mine = d.notes.filter((n) => !shared.includes(n)); return mine.length > 0 ? [`${d.name}: ${mine.join(' ')}`] : [] }),
      ] : [],
    }]
  })
  return {
    title: INCOME_TITLE, facts: v.withMonths ? facts : [...facts, { label: 'Umfang', value: 'nur Summen je Jahr, ohne einzelne Monate' }], columns: [], rows: [],
    sections: [
      ...v.periods.map((t) => printTable(t, `Zusammen ${t.label.toLowerCase().replace('jahr', 'Jahr').replace('monat', 'Monat')}`)),
      ...(v.perProperty ? [printTable(v.perProperty, 'Summe je Objekt')] : []),
      ...v.blocks.flatMap((b) => [printTable(b.table, b.table.label, b.notes), ...details(b)]),
    ],
    total: v.total, notes: [...(v.hidden !== null ? [v.hidden] : []), ...v.notes, INCOME_NOTE, INCOME_TAX_NOTE],
  }
}
