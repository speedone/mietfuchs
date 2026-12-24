// Bericht „Miete im Verlauf“ (#1107, #1144): was der Bericht aus den Antworten von `GET /api/rent-history` je Objekt macht, ohne DOM
// (rentHistoryView.test.ts). Gerechnet hat der Server (server/src/rentHistory.ts); hier werden Wohnungen und Stichtage weggelassen und
// der Durchschnitt je Objekt gebildet: Summe der Kaltmieten durch Summe der Flächen, nie ein Mittel der Werte je m². Eine Lücke (an
// dem Tag nicht vermietet) ist ein Strich, nie 0.
import { fmtDate, fmtEuro } from './api'
import { withProperty } from './property'
import { CHART_COLORS, type ChartSeries } from './components/Chart'
import type { PrintColumn, PrintList, PrintSection } from './printList'
import { inRange, spanText, unitTest, type ReportFilter, type YearRange } from './reportFilter'
import type { TenantRef } from './reportList'
import { namesText } from './tenantResultsView'
import { NO_VALUE } from './tenantOverviewView'
import { ownershipNotes, ownershipSummary, type ShownSpan } from './ownershipNote'
import {
  RENT_CHANGE_LABELS, RENT_HISTORY_NOTE, archivedNote, perM2Of, spreadsOf, type RentHistoryColumn, type RentHistoryReport, type RentHistorySpreadCell, type RentHistoryUnit,
} from '../../shared/rentHistory.ts'

export const RENT_HISTORY_TITLE = 'Miete im Verlauf'
export const rentHistoryPath = (propertyId: string | null | undefined): string => withProperty('/api/rent-history', propertyId)

// `ownedFrom`: Tag des Eigentumsübergangs; Mieten davor waren die des Verkäufers und sind als solche benannt
export type RentPart = { id: string; name: string; report: RentHistoryReport; ownedFrom: string | null }

const AREA_FORMAT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
export const perM2Text = (cents: number): string => `${fmtEuro(cents)}/m²`

// Beschriftung einer Zelle (data-label): der Stichtag, heute als „heute“ (der Tag steht im Kopf des Blatts)
export const columnLabel = (c: RentHistoryColumn): string => (c.today && !c.archived ? 'heute' : fmtDate(c.day))
// Kopf der Spalte: das Jahr (Stand am 1. Januar, so sagt es der Satz über der Tabelle), sonst „heute“. Der volle Tag
// brach im Druck mitten in der Jahreszahl um.
// Bei einem archivierten Objekt heißt die letzte Spalte nach dem Tag des Übergangs (Integrationsdurchsicht 0.28, C5).
export const columnHead = (c: RentHistoryColumn): string => (c.archived ? fmtDate(c.day) : c.today ? 'heute' : c.day.slice(0, 4))

// ---------- Filter und Jahre ----------

const yearOf = (c: RentHistoryColumn): number => Number(c.day.slice(0, 4))
export const rentYears = (parts: readonly { report: RentHistoryReport }[]): number[] => [...new Set(parts.flatMap((p) => p.report.columns.map(yearOf)))].sort((a, b) => a - b)

export function narrowUnits(report: RentHistoryReport, keep: ((u: RentHistoryUnit) => boolean) | null): RentHistoryReport {
  if (!keep) return report
  const units = report.units.filter(keep)
  return { ...report, units, spreads: spreadsOf(units, report.columns.length) }
}
function pickColumns(report: RentHistoryReport, keep: (c: RentHistoryColumn, index: number) => boolean): RentHistoryReport {
  const kept = report.columns.map(keep)
  const pick = <T>(list: readonly T[]): T[] => list.filter((_, i) => kept[i])
  return { ...report, columns: pick(report.columns), units: report.units.map((u) => ({ ...u, cells: pick(u.cells) })), spreads: report.spreads.map((s) => ({ ...s, cells: pick(s.cells) })) }
}
// „heute“ und der Tag des Übergangs gehören zu ihrem Jahr
export const cutYears = (report: RentHistoryReport, range: YearRange | null): RentHistoryReport => (range === null ? report : pickColumns(report, (c) => inRange(yearOf(c), range)))

// Im Druck höchstens die letzten `PRINT_YEARS` Stichtage zum 1. Januar und heute: Je Stichtag eine Spalte, Beträge brechen
// nicht um, und die Prüfung der Druckbreite misst auch ein Blatt quer am Satzspiegel von A4 hoch (186 mm; Fall
// `miete-im-verlauf` in scripts/print-width-views.mjs). Die Ansicht und die CSV nennen alle.
export const PRINT_YEARS = 5
const lastColumns = (columns: readonly { today: boolean }[], years: number): boolean[] => { const from = columns.filter((c) => !c.today).length - years; return columns.map((c, i) => c.today || i >= from) }
export function printedReport(report: RentHistoryReport): RentHistoryReport {
  const kept = lastColumns(report.columns, PRINT_YEARS)
  return pickColumns(report, (_, i) => kept[i] ?? false)
}
export const printedNote = (columns: readonly { today: boolean }[]): string =>
  (columns.filter((c) => !c.today).length <= PRINT_YEARS ? '' : 'Im Druck die letzten fünf Jahre; die übrigen stehen in der Ansicht und in der CSV-Datei.')

// ---------- Zeilen je Wohnung ----------

// „Staffel ab 01.07.2025“, die Neuvermietung mit dem Tag des Beginns
export function lastChangeText(change: RentHistoryUnit['lastChange']): string {
  if (!change) return NO_VALUE
  return change.kind === 'newTenancy' ? `${RENT_CHANGE_LABELS.newTenancy} am ${fmtDate(change.on)}` : `${RENT_CHANGE_LABELS[change.kind]} ab ${fmtDate(change.on)}`
}

export type RentHistoryCellLine = { rent: string; perM2: string; tenant: string; ref: TenantRef | null; note: string }
export type RentHistoryLine = { key: string; name: string; area: string; cells: RentHistoryCellLine[]; lastChange: string }
const GAP: RentHistoryCellLine = { rent: NO_VALUE, perM2: '', tenant: '', ref: null, note: '' }
const unitName = (u: RentHistoryUnit): string => (u.room ? `${u.unitName} (Zimmer)` : u.unitName)

export function unitLines(report: RentHistoryReport): RentHistoryLine[] {
  return report.units.map((u) => ({
    key: u.unitId,
    name: unitName(u),
    area: u.areaM2 > 0 ? `${AREA_FORMAT.format(u.areaM2)} m²` : NO_VALUE,
    cells: u.cells.map((c) => {
      if (!c) return GAP
      // Was die Zahl einschränkt; „nicht im Abstand“, wenn eine Miete dasteht, die der Abstand nicht zählt
      const note = [
        c.rentCents === null ? 'keine Kaltmiete eingetragen' : '',
        c.inclusive ? 'Inklusivmiete' : '',
        c.withParking ? 'mit Stellplatz' : '',
        c.garageLike ? 'ohne Bewohner' : '',
        c.rentCents !== null && !c.inSpread ? 'nicht im Abstand' : '',
      ].filter((t) => t !== '').join(', ')
      return { rent: c.rentCents === null ? NO_VALUE : fmtEuro(c.rentCents), perM2: c.perM2Cents === null ? '' : perM2Text(c.perM2Cents), tenant: c.tenantName, ref: { tenancyId: c.tenancyId, propertyId: report.propertyId, name: c.tenantName }, note }
    }),
    lastChange: lastChangeText(u.lastChange),
  }))
}

// Der Abstand als Betrag, darunter von bis
export type SpreadCellText = { spread: string; range: string }
const spreadText = (c: RentHistorySpreadCell | null): SpreadCellText =>
  c === null ? { spread: NO_VALUE, range: '' } : { spread: perM2Text(c.spreadCents), range: `${fmtEuro(c.minCents).replace(/\s*€$/, '')} bis ${perM2Text(c.maxCents)}` }

export type SpreadLine = { key: string; label: string; cells: SpreadCellText[] }
export function spreadLines(report: RentHistoryReport): SpreadLine[] {
  return report.spreads.map((s) => ({
    key: s.group,
    label: s.group === 'rooms' ? 'Abstand je m² (Zimmer)' : 'Abstand je m² (Wohnungen)',
    cells: s.cells.map(spreadText),
  }))
}

// `change`: Die letzte Änderung gehört zum Stand von heute und steht nur da, wenn er gezeigt ist
export type RentTable = { columns: { key: string; head: string; label: string; today: boolean }[]; lines: RentHistoryLine[]; spreads: SpreadLine[]; change: boolean }
export const rentTable = (report: RentHistoryReport): RentTable => ({
  columns: report.columns.map((c) => ({ key: c.day, head: columnHead(c), label: columnLabel(c), today: c.today })), lines: unitLines(report), spreads: spreadLines(report), change: report.columns.some((c) => c.today),
})

// Das Diagramm: je Wohnung eine Linie der Kaltmiete je m² (Cent) über die Stichtage; Wohnungen ohne einen Wert fehlen.
export type RentChart = { categories: string[]; series: ChartSeries[] }
export function rentHistoryChart(report: RentHistoryReport): RentChart | null {
  const series = report.units.map((u) => ({ key: u.unitId, label: unitName(u), values: u.cells.map((c) => c?.perM2Cents ?? null) })).filter((s) => s.values.some((v) => v !== null))
  if (series.length === 0) return null
  return { categories: report.columns.map(columnHead), series }
}

// ---------- Mehrere Objekte ----------

// Gemeinsame Stichtage: der 1. Januar je Jahr und heute. Der Tag des Übergangs eines archivierten Objekts ist keiner davon.
type Shared = { key: string; head: string; label: string; today: boolean }
const TODAY: Shared = { key: 'today', head: 'heute', label: 'heute', today: true }
const sharedKey = (c: RentHistoryColumn): string | null => (c.today && !c.archived ? TODAY.key : c.day.endsWith('-01-01') ? c.day.slice(0, 4) : null)
export function sharedColumns(parts: readonly { report: RentHistoryReport }[]): Shared[] {
  const keys = new Set(parts.flatMap((p) => p.report.columns.flatMap((c) => sharedKey(c) ?? [])))
  return [...[...keys].filter((k) => k !== TODAY.key).sort().map((k) => ({ key: k, head: k, label: `01.01.${k}`, today: false })), ...(keys.has(TODAY.key) ? [TODAY] : [])]
}

// Summe der Kaltmieten und der Flächen der Wohnungen, die im Abstand zählen, an einem Stichtag
export type RentSum = { rentCents: number; hundredthsM2: number; count: number }
export function sumAt(parts: readonly { report: RentHistoryReport }[], key: string, room: boolean): RentSum {
  const sum: RentSum = { rentCents: 0, hundredthsM2: 0, count: 0 }
  for (const { report } of parts) {
    const at = report.columns.findIndex((c) => sharedKey(c) === key)
    for (const u of report.units) {
      const c = u.room === room ? u.cells[at] : null
      if (!c || !c.inSpread || c.rentCents === null) continue
      sum.rentCents += c.rentCents
      sum.hundredthsM2 += Math.round(u.areaM2 * 100)
      sum.count += 1
    }
  }
  return sum
}
export const averageCents = (s: RentSum): number | null => (s.count === 0 ? null : perM2Of(s.rentCents, s.hundredthsM2 / 100))

export type AverageLine = { key: string; name: string; cells: string[][] }
export type AverageTable = { columns: Shared[]; lines: AverageLine[]; foot: AverageLine[] }
export function averageTable(parts: readonly Pick<RentPart, 'id' | 'name' | 'report'>[], last?: number): AverageTable {
  const all = sharedColumns(parts)
  const kept = lastColumns(all, last ?? all.length)
  const columns = all.filter((_, i) => kept[i])
  const rooms = parts.some((p) => p.report.units.some((u) => u.room))
  const line = (key: string, name: string, list: readonly { report: RentHistoryReport }[], room: boolean): AverageLine => ({
    key: `${key}:${room ? 'rooms' : 'flats'}`, name: rooms ? `${name} (${room ? 'Zimmer' : 'Wohnungen'})` : name,
    cells: columns.map((c) => {
      const s = sumAt(list, c.key, room)
      const cents = averageCents(s)
      return cents === null ? [NO_VALUE] : [perM2Text(cents), room ? `${s.count} Zimmer` : `${s.count} ${s.count === 1 ? 'Wohnung' : 'Wohnungen'}`]
    }),
  })
  const linesOf = (key: string, name: string, list: readonly { report: RentHistoryReport }[]): AverageLine[] => [false, true].flatMap((room) => (list.some((p) => p.report.units.some((u) => u.room === room)) ? [line(key, name, list, room)] : []))
  return { columns, lines: parts.flatMap((p) => linesOf(p.id, p.name, [p])), foot: linesOf('zusammen', 'Zusammen', parts) }
}

// Zieht jemand aus oder ein, zählt am nächsten Stichtag eine andere Menge: Der Durchschnitt springt, ohne dass sich eine Miete ändert
export function membersNote(parts: readonly { report: RentHistoryReport }[]): string {
  const counted = sharedColumns(parts).map(({ key, head }) => ({
    head,
    members: parts.flatMap(({ report }) => { const at = report.columns.findIndex((c) => sharedKey(c) === key); return report.units.filter((u) => u.cells[at]?.inSpread).map((u) => `${report.propertyId}:${u.unitId}`) }).sort().join('|'),
  }))
  const changed = counted.filter((c, i) => { const before = counted[i - 1]?.members ?? ''; return before !== '' && c.members !== '' && c.members !== before }).map((c) => c.head)
  const rooms = parts.some((p) => p.report.units.some((u) => u.room))
  return changed.length === 0 ? '' : `Nicht dieselben Wohnungen${rooms ? ' oder Zimmer' : ''} wie am Stichtag davor: ${namesText(changed)}. Der Durchschnitt ändert sich dort auch ohne geänderte Miete.`
}

// Alle Wohnungen in einer Tabelle, vor jeder das Objekt. Der Abstand steht je Objekt, hier also nicht.
function mixedTable(parts: readonly RentPart[], last?: number): RentTable {
  const all = sharedColumns(parts)
  const kept = lastColumns(all, last ?? all.length)
  const columns = all.filter((_, i) => kept[i])
  const lines = parts.flatMap(({ id, name, report }) => unitLines(report).map((l): RentHistoryLine => ({
    ...l, key: `${id}:${l.key}`, name: `${name} · ${l.name}`, cells: columns.map((c) => l.cells[report.columns.findIndex((x) => sharedKey(x) === c.key)] ?? GAP), lastChange: report.archivedOn ? NO_VALUE : l.lastChange,
  })))
  return { columns, lines, spreads: [], change: columns.some((c) => c.today) }
}

// Bis vier Objekte je eine Linie, darüber alle zusammen; Zimmer nur in der Tabelle
function averageChart(parts: readonly RentPart[]): RentChart | null {
  const columns = sharedColumns(parts)
  const lines = parts.length <= CHART_COLORS.length ? parts.map((p) => ({ key: p.id, label: p.name, list: [p] })) : [{ key: 'zusammen', label: 'Zusammen', list: parts }]
  const series = lines.map((l) => ({ key: l.key, label: l.label, values: columns.map((c) => averageCents(sumAt(l.list, c.key, false))) })).filter((s) => s.values.some((v) => v !== null))
  return series.length === 0 ? null : { categories: columns.map((c) => c.head), series }
}

// ---------- Ansicht ----------

function spanOf(parts: readonly { report: RentHistoryReport }[]): string {
  const years = rentYears(parts)
  const [first, last] = [years[0], years.at(-1)]
  return first !== undefined && last !== undefined ? spanText({ from: first, to: last }) : ''
}

// `span`: die Jahre dieses Objekts, ein archiviertes endet früher
// `hints`: Zahl der Hinweise, für den zugeklappten Abschnitt
export type RentBlock = { id: string; name: string; span: string; hints: number; table: RentTable; printTable: RentTable; notes: string[]; cut: string; latest: string }
export type RentView = {
  several: boolean
  parts: RentPart[]
  averages: AverageTable | null
  printAverages: AverageTable | null
  blocks: RentBlock[]
  // Ein Objekt oder alle in einer Tabelle
  table: RentTable
  printTable: RentTable
  chart: RentChart | null
  notes: string[]
  // Ob die Jahre den Stand von heute enthalten; sonst kein Satz dazu
  now: boolean
  // Der Satz im Druck, wenn dort Jahre fehlen
  cut: string
  span: string
  gaps: string[]
  // Was sonst zu sagen ist, nur Bildschirm und Blatt: Der Datei fehlt nichts davon
  remarks: string[]
  empty: boolean
}

export const notResidentialText = (n: number): string =>
  n === 0 ? '' : n === 1 ? 'Eine Einheit für Gewerbe, Stellplatz oder Lager fehlt hier.' : `${n} Einheiten für Gewerbe, Stellplatz oder Lager fehlen hier.`
// Was zu einem Objekt zu sagen ist: bis wann es Ihres war und ab wann
const soldNotes = ({ report }: Pick<RentPart, 'report'>): string[] => (report.archivedOn && report.columns.some((c) => c.archived) ? [archivedNote(report.archivedOn)] : [])
const spansOf = ({ report }: Pick<RentPart, 'report'>): ShownSpan[] => report.columns.filter((_, i) => report.units.some((u) => u.cells[i])).map((c) => ({ label: columnHead(c), from: c.day, to: c.day }))
const boughtNotes = (p: Pick<RentPart, 'report' | 'ownedFrom'>): string[] => ownershipNotes('Mieten', p.ownedFrom, spansOf(p))
export const propertyNotes = (p: Pick<RentPart, 'report' | 'ownedFrom'>): string[] => [...soldNotes(p), ...boughtNotes(p)]
export const AVERAGE_NOTE = 'Der Durchschnitt je Objekt ist die Summe der Kaltmieten geteilt durch die Summe der Flächen, nur mit Wohnungen, die im Abstand zählen.'
export const EMPTY_TEXT = 'Für dieses Objekt ist noch keine Kaltmiete eingetragen. Sobald ein Mietverhältnis eine Miete hat, steht hier ihr Verlauf.'
export const EMPTY_SEVERAL_TEXT = 'Für diese Objekte ist noch keine Kaltmiete eingetragen. Sobald ein Mietverhältnis eine Miete hat, steht hier ihr Verlauf.'

const NOTHING: RentHistoryReport = { propertyId: '', propertyName: '', today: '', archivedOn: null, columns: [], units: [], spreads: [], notResidential: 0 }
const unitsText = (n: number): string => `${n} ${n === 1 ? 'Wohnung oder Zimmer' : 'Wohnungen und Zimmer'}`

export function rentHistoryView(given: readonly RentPart[], filter: ReportFilter, range: YearRange | null, grouped: boolean, several = given.length > 1): RentView {
  const test = unitTest(filter)
  const cut = given.map((p) => ({ ...p, report: cutYears(p.report, range) }))
  const each = cut.map((p) => ({ ...p, report: narrowUnits(p.report, test && ((u) => test({ kind: 'wohnung', areaM2: u.areaM2 > 0 ? u.areaM2 : null }))) }))
  const quiet = each.filter((p) => p.report.columns.length === 0)
  const unmatched = each.filter((p) => p.report.columns.length > 0 && p.report.units.length === 0)
  const parts = each.filter((p) => p.report.columns.length > 0 && p.report.units.length > 0)
  const count = (list: readonly RentPart[]): number => list.reduce((a, p) => a + (p.report.columns.length > 0 ? p.report.units.length : 0), 0)
  const left = count(cut) - count(each)
  const only = parts[0]?.report ?? NOTHING
  const gone = parts.filter((p) => p.report.columns.some((c) => c.archived))
  const latest = (p: RentPart): string => {
    // Vermietet ein Haus nur Zimmer, deren Durchschnitt
    for (const room of [false, true]) {
      const c = sharedColumns([p]).filter((x) => sumAt([p], x.key, room).count > 0).at(-1)
      const cents = c ? averageCents(sumAt([p], c.key, room)) : null
      if (c && cents !== null) return `Durchschnitt ${room ? 'der Zimmer ' : ''}${c.head}: ${perM2Text(cents)}`
    }
    return ''
  }
  const today = given[0]?.report.today ?? ''
  const now = range === null || today === '' || inRange(Number(today.slice(0, 4)), range)
  const allColumns = several ? sharedColumns(parts) : only.columns
  return {
    several, parts, now, averages: several ? averageTable(parts) : null, printAverages: several ? averageTable(parts, PRINT_YEARS) : null,
    blocks: several && grouped ? parts.map((p) => ({ id: p.id, name: p.name, span: spanOf([p]), table: rentTable(p.report), printTable: rentTable(printedReport(p.report)), notes: propertyNotes(p), hints: propertyNotes(p).length, cut: printedNote(p.report.columns), latest: latest(p) })) : [],
    table: several ? mixedTable(parts) : rentTable(only), printTable: several ? mixedTable(parts, PRINT_YEARS) : rentTable(printedReport(only)),
    chart: several ? averageChart(parts) : rentHistoryChart(only),
    notes: [RENT_HISTORY_NOTE, ...(several ? [AVERAGE_NOTE] : parts.flatMap(soldNotes)), notResidentialText(given.reduce((a, p) => a + p.report.notResidential, 0))].filter((t) => t !== ''),
    cut: printedNote(allColumns), span: spanOf(parts), empty: parts.length === 0,
    gaps: [
      left > 0 ? `Nicht enthalten: ${unitsText(left)}, die der Filter weglässt.` : '',
      several && quiet.length > 0 ? `Ohne eingetragene Kaltmiete${range ? ` ${spanText(range)}` : ''}: ${namesText(quiet.map((p) => p.name))}.` : '',
      several && unmatched.length > 0 ? `Ohne passende Wohnung: ${namesText(unmatched.map((p) => p.name))}.` : '',
    ].filter((t) => t !== ''),
    remarks: [
      several ? membersNote(parts) : '',
      several && gone.length > 0 && (now || !grouped) ? `${now ? 'Archiviert und deshalb ohne Stand heute' : 'Archiviert'}: ${namesText(gone.map((p) => `${p.name} (${fmtDate(p.report.archivedOn ?? '')})`))}.${grouped ? '' : ' Der Stand an diesem Tag steht nach Objekt gruppiert und in der CSV-Datei.'}` : '',
      ...(several ? ownershipSummary('Mieten', parts.map((p) => ({ name: p.name, ownedFrom: p.ownedFrom, spans: spansOf(p) })), grouped) : parts.flatMap(boughtNotes)),
      several && !grouped ? 'Der Abstand der Wohnungen untereinander steht je Objekt, wenn nach Objekt gruppiert ist.' : '',
    ].filter((t) => t !== ''),
  }
}

// ---------- Blatt ----------

const num = (label: string): PrintColumn => ({ label, num: true })
const wide = (label: string): PrintColumn => ({ label, num: true, wraps: true })
const joined = (cell: readonly string[]): string => cell.filter((t) => t !== '').join('\n')
export function rentHistoryPrint(v: RentView, place: string, facts: PrintList['facts']): PrintList {
  const byUnit = (name: string, span: string, t: RentTable, notes: string[], ownPage: boolean): PrintSection => ({
    title: `${name} · Kaltmiete je Wohnung · ${span}`, headed: true, ...(ownPage ? { ownPage } : {}),
    columns: [{ label: 'Wohnung' }, num('Fläche'), ...t.columns.map((c) => wide(c.head)), ...(t.change ? [{ label: 'Letzte Änderung' }] : [])],
    groups: [
      { head: null, rows: t.lines.map((l) => [l.name, l.area, ...l.cells.map((c) => joined([c.rent, c.perM2, c.tenant, c.note])), ...(t.change ? [l.lastChange] : [])]) },
      ...(t.spreads.length > 0 ? [{ head: 'Abstand der Wohnungen untereinander', rows: t.spreads.map((s) => [s.label, '', ...s.cells.map((c) => joined([c.spread, c.range])), ...(t.change ? [''] : [])]) }] : []),
    ],
    notes: notes.filter((t) => t !== ''),
  })
  const general = [...v.gaps, ...v.remarks, ...v.notes]
  const { printAverages: a } = v
  return {
    title: RENT_HISTORY_TITLE, facts, columns: [], rows: [],
    sections: a === null ? [byUnit(place, v.span, v.printTable, [...general, v.cut], false)] : [
      {
        title: `${place} · Durchschnittliche Kaltmiete je m² · ${v.span}`, headed: true, columns: [{ label: 'Objekt' }, ...a.columns.map((c) => num(c.head))],
        groups: [{ head: null, rows: [...a.lines, ...a.foot].map((l) => [l.name, ...l.cells.map(joined)]) }], notes: [...general, v.cut].filter((t) => t !== ''),
      },
      ...(v.blocks.length > 0 ? v.blocks.map((b) => byUnit(b.name, b.span, b.printTable, [...b.notes, b.cut], true)) : [byUnit(place, v.span, v.printTable, [v.cut], true)]),
    ],
  }
}
