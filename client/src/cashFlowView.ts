// Der Geldfluss im Bericht „Rendite und Geldfluss“ (#1148, Schritte 2 und 4), ohne DOM (propertyReturnView.test.ts): die Zeilen aus
// shared/cashFlow.ts mit den Jahren nebeneinander und die Positionen, die er nennt. Gerechnet wird hier nichts.
import { fmtDate } from './api'
import { AFTER_NOTE, AFTER_TITLE, CASH_LABELS, CASH_NOTE, CASH_TITLE, cashRows, COST_LINES, DECIDED_NOTE, EARLY_NOTE, ESTIMATE_NOTE, FINANCING_NOTE, INCOME_LINES, LOAN_ENDS_NOTE, LOAN_ENDS_TITLE, UNDATED_NOTE, type CashFlowYear, type CashItem, type CashLine, type CashRow, type DecidedItem, type LoanFixedEndShare } from '../../shared/cashFlow.ts'
import { ESTIMATE_WORD, estimateReasonText } from '../../shared/loanEstimate.ts'
import { FINANCING_LABELS } from '../../shared/loans.ts'
import type { PrintSection } from './printList'
import { inRange, spanText, type YearRange } from './reportFilter'
import { amount, NO_AMOUNT, printTable, reportTable, type ReportCell, type ReportColumn, type ReportTable } from './reportList'

// So viele Jahre stehen am Bildschirm nebeneinander; auf A4 quer passen auch mit Beträgen im Millionenbereich mehr
const YEARS_PER_TABLE = 5
const YEARS_PER_SHEET = 7
export type CashPosition = { key: string; propertyId: string; name: string; year: number; item: CashItem }
// `fileRows`: dieselben Zeilen für die Datei, mit allen Namen in den Hinweisen
// Ein Darlehen, dem in einem abgeschlossenen Jahr Zinsen oder Tilgung fehlen, je Darlehen das jüngste Jahr
export type MissingYear = { key: string; propertyId: string; loanId: string; label: string; year: number }
// `after`: der Geldfluss nach Raten; leer, wo es kein Darlehen und keine anderen Finanzierungskosten gibt
// `offersEstimate`: Es gibt etwas zu schätzen; `estimated`: Eine der Zahlen ist geschätzt; `ends`: nur mit Schätzung
export type CashView = { offersEstimate: boolean; estimated: boolean; ends: ReportTable | null; rows: CashRow[]; fileRows: CashRow[]; tables: ReportTable[]; after: ReportTable[]; missing: MissingYear[]; notes: string[]; financing: CashPosition[]; decided: CashPosition[]; undated: CashPosition[]; early: CashPosition[] }
export type CashPart = { id: string; name: string; ownedFrom?: string; years: readonly CashFlowYear[]; loanEnds?: readonly LoanFixedEndShare[] }

const TOTAL = 'Geldfluss vor Finanzierung'

const chunks = (rows: readonly CashRow[], size: number): CashRow[][] => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size))

function tablesOf(rows: readonly CashRow[], place: string, size = YEARS_PER_TABLE): ReportTable[] {
  // Die beiden Ausgangszeilen immer, jede Abweichung nur, wenn sie in einem der Jahre vorkommt
  const used = (k: CashLine): boolean => k === 'rent' || k === 'taxCosts' || rows.some((r) => (r.lines?.[k] ?? 0) !== 0)
  const line = (k: CashLine, income: boolean) => ({ key: k as string, label: CASH_LABELS[k], of: (r: CashRow) => (income && r.incomeCents === null ? null : r.lines?.[k] ?? null), total: false })
  const lines = [
    ...INCOME_LINES.filter(used).map((k) => line(k, true)), { key: 'income', label: 'Einnahmen', of: (r: CashRow) => r.incomeCents, total: true },
    ...COST_LINES.filter(used).map((k) => line(k, false)), { key: 'costs', label: 'Kosten', of: (r: CashRow) => r.costsCents, total: true },
  ]
  const tables: ReportTable[] = []
  for (const years of chunks(rows, size)) {
    const columns: ReportColumn<(typeof lines)[number]>[] = [
      { label: 'Geldfluss', lines: (l) => [l.label] },
      ...years.map((r) => ({ label: String(r.year), num: true as const, lines: (l: (typeof lines)[number]): ReportCell => [amount(l.of(r))] })),
    ]
    const span = spanText({ from: years[0]?.year ?? 0, to: years.at(-1)?.year ?? 0 })
    const table = reportTable(`${CASH_TITLE}: ${place}, ${span}`, columns, lines, (l) => l.key, [[TOTAL], ...years.map((r) => [amount(r.flowCents)])])
    tables.push({ ...table, rows: table.rows.map((r, n) => (lines[n]?.total ? { ...r, strong: true as const } : r)) })
  }
  return tables
}

// Deckung in ganzen Prozent, abgerundet: 99,6 % decken die Raten nicht
const coverage = (hundredths: number | null | undefined): string => (hundredths == null ? NO_AMOUNT : `${Math.floor(hundredths / 100)} %`)
function afterTables(rows: readonly CashRow[], place: string, size = YEARS_PER_TABLE): ReportTable[] {
  if (!rows.some((r) => r.withLoans)) return []
  const used = (of: (r: CashRow) => number | null | undefined): boolean => rows.some((r) => (of(r) ?? 0) !== 0)
  type Line = { key: string; label: string; text: (r: CashRow) => string; strong?: true; ofLoans?: true }
  const cents = (key: string, label: string, of: (r: CashRow) => number | null | undefined, more: Pick<Line, 'strong' | 'ofLoans'> = {}): Line => ({ key, label, text: (r) => amount(of(r) ?? null), ...more })
  // `ofLoans`: enthält Zinsen und Tilgung und trägt deshalb das Wort „Schätzung“, sobald ein Darlehen geschätzt ist
  const ofLoans = true as const
  const cell = (l: Line, r: CashRow): ReportCell => { const text = l.text(r); return l.ofLoans && r.after?.origin === 'estimate' && text !== NO_AMOUNT ? [text, ESTIMATE_WORD] : [text] }
  const lines: Line[] = [
    cents('before', TOTAL, (r) => r.flowCents, { strong: true }), cents('interest', 'Zinsen', (r) => r.after?.interestCents, { ofLoans }), cents('principal', 'Tilgung', (r) => r.after?.principalCents, { ofLoans }),
    ...(used((r) => r.after?.extraCents) ? [cents('extra', 'Sondertilgung', (r) => r.after?.extraCents)] : []),
    ...(used((r) => r.after?.otherCents) ? [cents('other', 'Andere Finanzierungskosten', (r) => r.after?.otherCents)] : []),
    cents('left', 'Bleibt übrig', (r) => r.after?.leftCents, { strong: true, ofLoans }),
    { key: 'coverage', label: 'Deckung der Raten', text: (r) => coverage(r.after?.coverageHundredths), ofLoans },
    ...(used((r) => r.after?.restCents) ? [cents('rest', 'Privater oder nicht zugeordneter Teil der Darlehen, zählt nicht mit', (r) => r.after?.restCents, { ofLoans })] : []),
  ]
  return chunks(rows, size).map((years) => {
    const table = reportTable(`${AFTER_TITLE}: ${place}, ${spanText({ from: years[0]?.year ?? 0, to: years.at(-1)?.year ?? 0 })}`, [
      { label: 'Geldfluss', lines: (l: Line) => [l.label] }, ...years.map((r) => ({ label: String(r.year), num: true as const, lines: (l: Line): ReportCell => cell(l, r) })),
    ], lines, (l) => l.key)
    return { ...table, rows: table.rows.map((r, n) => (lines[n]?.strong ? { ...r, strong: true as const } : r)) }
  })
}
function missingYears(parts: readonly CashPart[], range: YearRange | null): MissingYear[] {
  const latest = new Map<string, MissingYear>()
  for (const p of parts) for (const y of p.years) {
    if (!y.ok || y.running || !inRange(y.year, range)) continue
    for (const l of y.loans ?? []) if ((l.interestCents === null || l.principalCents === null) && (latest.get(l.loanId)?.year ?? 0) < y.year) latest.set(l.loanId, { key: l.loanId, propertyId: p.id, loanId: l.loanId, label: l.label, year: y.year })
  }
  return [...latest.values()]
}

// „2014 bis 2018, 2024“: ab drei Jahren in Folge als Spanne
function yearsText(years: readonly number[]): string {
  const runs: number[][] = []
  for (const y of years) {
    const last = runs.at(-1)
    if (last && last.at(-1) === y - 1) last.push(y)
    else runs.push([y])
  }
  return runs.map((r) => (r.length > 2 ? `${r[0]} bis ${r.at(-1)}` : r.join(', '))).join(', ')
}

// Je Darlehen eine Zeile; über mehrere Objekte ist der Anteil die Summe der gewählten
function endsTable(parts: readonly CashPart[], place: string): ReportTable | null {
  const byLoan = new Map<string, { end: LoanFixedEndShare; ownCents: number }>()
  for (const end of parts.flatMap((p) => p.loanEnds ?? [])) byLoan.set(end.loanId, { end, ownCents: (byLoan.get(end.loanId)?.ownCents ?? 0) + ('ownCents' in end ? end.ownCents : 0) })
  const rows = [...byLoan.values()].sort((a, b) => (a.end.date < b.end.date ? -1 : a.end.date > b.end.date ? 1 : 0))
  if (rows.length === 0) return null
  const shared = rows.some(({ end, ownCents }) => 'balanceCents' in end && end.balanceCents !== ownCents)
  const columns: ReportColumn<(typeof rows)[number]>[] = [
    { label: 'Darlehen', lines: ({ end }) => [end.label] }, { label: 'Zinsbindung bis', lines: ({ end }) => [fmtDate(end.date)] },
    { label: 'Restschuld', num: true, lines: ({ end }) => ('balanceCents' in end ? [amount(end.balanceCents), ESTIMATE_WORD] : []) },
    ...(shared ? [{ label: parts.length > 1 ? 'Anteil dieser Objekte' : 'Anteil dieses Objekts', num: true as const, lines: ({ end, ownCents }: (typeof rows)[number]) => ('balanceCents' in end ? [amount(ownCents), ESTIMATE_WORD] : []) }] : []),
    ...(rows.some(({ end }) => 'reason' in end) ? [{ label: 'Hinweis', lines: ({ end }: (typeof rows)[number]) => ('reason' in end ? [estimateReasonText(end)] : ['']) }] : []),
  ]
  return reportTable(`${LOAN_ENDS_TITLE}: ${place}`, columns, rows, ({ end }) => end.loanId)
}

export function cashView(parts: readonly CashPart[], range: YearRange | null, place: string, estimates = false): CashView {
  const rows = cashRows(parts, false, estimates).filter((r) => inRange(r.year, range))
  const pick = (kind: 'financing' | 'decided' | 'undated' | 'beforePurchase'): CashPosition[] => parts.flatMap((p) => p.years.flatMap((y) => (y.ok && inRange(y.year, range)
    ? (y[kind] ?? []).map((item) => ({ key: `${p.id}-${y.year}-${item.costItemId}`, propertyId: p.id, name: p.name, year: y.year, item })) : [])))
  // Derselbe Satz in mehreren Jahren steht einmal da, mit den Jahren davor
  const byText = new Map<string, number[]>()
  for (const r of rows) for (const n of r.notes) byText.set(n, [...(byText.get(n) ?? []), r.year])
  const offersEstimate = parts.some((p) => (p.loanEnds ?? []).length > 0 || p.years.some((y) => y.ok && inRange(y.year, range) && (y.loans ?? []).some((l) => l.estimate !== undefined)))
  return { offersEstimate, estimated: rows.some((r) => r.after?.origin === 'estimate'), ends: estimates ? endsTable(parts, place) : null, rows, fileRows: cashRows(parts, true, estimates).filter((r) => inRange(r.year, range)), tables: tablesOf(rows, place), after: afterTables(rows, place), missing: missingYears(parts, range), notes: [...byText].map(([n, years]) => `${yearsText(years)}: ${n}`), financing: pick('financing'), decided: pick('decided'), undated: pick('undated'), early: pick('beforePurchase') }
}

const POSITION_COLUMNS: readonly ReportColumn<CashPosition>[] = [
  { label: 'Position', lines: (p) => [p.item.description] },
  { label: 'Jahr', lines: (p) => [String(p.year)] },
  { label: 'Betrag', num: true, lines: (p) => [amount(p.item.cents)] },
]
const OBJECT_COLUMN: ReportColumn<CashPosition> = { label: 'Objekt', lines: (p) => [p.name] }
export const FINANCING_TITLE = 'Vermutlich Finanzierung'
export const DECIDED_TITLE = 'Der Finanzierung zugeordnet'
export const EARLY_TITLE = 'Vor dem Übergang beim Kauf bezahlt'
export const UNDATED_TITLE = 'Kosten ohne Zahlungsdatum'
const isDecided = (item: CashItem): item is DecidedItem => 'decision' in item
const DECISION_COLUMN: ReportColumn<CashPosition> = { label: 'Zugeordnet als', lines: (p) => (isDecided(p.item) ? [FINANCING_LABELS[p.item.decision], p.item.loanLabel ?? '', p.item.uncovered ? 'zählt als andere Finanzierungskosten' : ''] : []) }
export const positionTable = (title: string, list: readonly CashPosition[], several: boolean): ReportTable =>
  reportTable(title, [...POSITION_COLUMNS, ...(list.some((p) => isDecided(p.item)) ? [DECISION_COLUMN] : []), ...(several ? [OBJECT_COLUMN] : [])], list, (p) => p.key)

// Eine kurze Tabelle bleibt auf dem Blatt zusammen; eine längere bricht zwischen den Zeilen um und wiederholt ihren Kopf, sonst
// bliebe vor ihr eine halbe Seite leer
const KEEP_ROWS = 6
export const shortTable = (t: ReportTable): boolean => t.rows.length <= KEEP_ROWS
// Auf dem Blatt stehen die Hinweise derselben Jahre in einem Absatz, die Jahre einmal davor
function sheetNotes(notes: readonly string[]): string[] {
  const byYears = new Map<string, string[]>()
  for (const n of notes) {
    const at = n.indexOf(': ')
    byYears.set(n.slice(0, at), [...(byYears.get(n.slice(0, at)) ?? []), n.slice(at + 2)])
  }
  return [...byYears].map(([years, texts]) => `${years}: ${texts.join(' ')}`)
}
// Das Blatt: der Geldfluss, darunter die herausgenommenen Positionen; die ohne Zahlungsdatum nur mit ihrer Zahl
export function cashPrint(v: CashView, place: string, several: boolean, main: boolean): PrintSection[] {
  const tables = tablesOf(v.rows, place, YEARS_PER_SHEET)
  const after = afterTables(v.rows, place, YEARS_PER_SHEET)
  const positions = (title: string, note: string, list: readonly CashPosition[]): PrintSection[] => {
    const table = positionTable(title, list, several)
    return list.length > 0 ? [printTable(table, `${title}: ${place}`, [note], shortTable(table))] : []
  }
  return [
    ...tables.map((t, i): PrintSection => printTable(t, t.label, i === tables.length - 1 ? [
      ...(after.length > 0 ? [] : sheetNotes(v.notes)), ...(main && v.undated.length > 0 ? [`${UNDATED_TITLE}: ${v.undated.length}. ${UNDATED_NOTE}`] : []), ...(main ? [CASH_NOTE] : []),
    ] : [], shortTable(t))),
    ...after.map((t, i): PrintSection => printTable(t, t.label, i === after.length - 1 ? [...sheetNotes(v.notes), ...(main ? [AFTER_NOTE, ...(v.estimated ? [ESTIMATE_NOTE] : [])] : [])] : [], shortTable(t))),
    ...(main && v.ends ? [printTable(v.ends, v.ends.label, [LOAN_ENDS_NOTE], shortTable(v.ends))] : []),
    ...(main ? [...positions(DECIDED_TITLE, DECIDED_NOTE, v.decided), ...positions(FINANCING_TITLE, FINANCING_NOTE, v.financing), ...positions(EARLY_TITLE, EARLY_NOTE, v.early)] : []),
  ]
}
