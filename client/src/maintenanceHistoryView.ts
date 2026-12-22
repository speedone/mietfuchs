// Bericht „Instandhaltung je Objekt“ (#1110, #1144): was der Bericht aus den Antworten von `GET /api/maintenance-history` je Objekt
// macht, ohne DOM (maintenanceHistoryView.test.ts). Gerechnet hat der Server; hier werden Positionen weggelassen, Cent addiert und
// das Mittel aus den addierten Jahren gebildet (`averageOf`, dieselbe Funktion wie im Server). Ein Jahr, das sich nicht rechnen
// ließ, hat einen Strich, nie 0. Ohne Filter und mit allen Jahren gilt die Antwort unverändert.
import { namesText } from './tenantResultsView'
import { fmtEuro } from './api'
import { withProperty } from './property'
import type { ChartSeries } from './components/Chart'
import type { PrintColumn, PrintList, PrintSection } from './printList'
import { archiveGapText, costTest, inRange, spanText, unitTest, type ReportFilter, type UnitFacts, type YearRange } from './reportFilter'
import { averageEdges, averageOf, fullYears, MAINTENANCE_AVERAGE_YEARS, MAINTENANCE_NOTE, perM2, taxNote, UNPRICED_LABELS, workLabel, type MaintenanceAverage, type MaintenanceHistory, type MaintenanceTax, type MaintenanceYear } from '../../shared/maintenanceHistory.ts'

export const MAINTENANCE_TITLE = 'Instandhaltung je Objekt'
export const EMPTY_TEXT = 'In diesem Objekt ist noch keine Erhaltung bezahlt und keine Reparatur, Erneuerung oder Wartung eingetragen.'
export const EMPTY_SEVERAL_TEXT = 'In diesen Objekten ist noch keine Erhaltung bezahlt und keine Reparatur, Erneuerung oder Wartung eingetragen.'
export const maintenancePath = (propertyId: string): string => withProperty('/api/maintenance-history', propertyId)

type Computed = Extract<MaintenanceYear, { ok: true }>
export type MaintenancePart = { id: string; name: string; history: MaintenanceHistory; units: readonly (UnitFacts & { id: string })[] }

// ---------- Filter und Jahre ----------

// `unit`: welche Einheiten bleiben; das ganze Haus gehört zu keiner und fällt dann heraus. `cost`: welche Positionen bleiben; eine
// Arbeit ohne Betrag gehört zu keiner Kostenart und fällt dann heraus. Die Jahre bleiben alle stehen, denn sie sind der Nenner des
// Mittels; die Werbungskosten gibt es nur für das ganze Objekt.
export type HistoryKeep = { unit: ((unitId: string) => boolean) | null; cost: ((category: string) => boolean) | null }
export function narrowHistory(h: MaintenanceHistory, { unit, cost }: HistoryKeep): MaintenanceHistory {
  if (!unit && !cost) return h
  const keeps = (unitId: string | null): boolean => !unit || (unitId !== null && unit(unitId))
  const rows = h.rows.filter((r) => keeps(r.unitId))
  const years = h.years.map((y): MaintenanceYear => {
    const unpriced = cost ? [] : y.unpriced.filter((u) => keeps(u.unitId))
    if (!y.ok) return { ...y, unpriced }
    const groups = y.groups.filter((g) => keeps(g.unitId)).flatMap((g) => {
      const items = cost ? g.items.filter((i) => cost(i.category)) : g.items
      return items.length > 0 ? [{ ...g, items, amountCents: items.reduce((a, i) => a + i.amountCents, 0) }] : []
    })
    const sum = (list: typeof groups): number => list.reduce((a, g) => a + g.amountCents, 0)
    const cells = rows.map((r) => sum(groups.filter((g) => g.unitId === r.unitId)))
    return { year: y.year, ok: true, cells, totalCents: sum(groups), fromWorksCents: sum(groups.filter((g) => g.works.length > 0)), groups, unpriced, tax: null }
  })
  const narrowed = { ...h, rows, years, areaM2: unit ? Math.round(rows.reduce((a, r) => a + r.areaM2, 0) * 100) / 100 : h.areaM2 }
  return { ...narrowed, average: averageOf(narrowed) }
}
// Das Mittel zuerst, danach kürzen: Es braucht das erste Jahr des Objekts, nicht das erste gezeigte
export function cutYears(h: MaintenanceHistory, range: YearRange | null): MaintenanceHistory {
  return range === null ? h : { ...h, average: averageOf(h, range), years: h.years.filter((y) => inRange(y.year, range)) }
}

// Warum es kein Mittel gibt; `h` vor dem Kürzen, denn das nimmt die Jahre heraus, um die es geht
export function noAverageText(h: Pick<MaintenanceHistory, 'years' | 'toYear' | 'ownedFrom' | 'endedOn'>, range: YearRange | null): string {
  const owned = fullYears(h)
  const to = Math.min(h.toYear - 1, range?.to ?? h.toYear - 1)
  const from = Math.max(h.years[0]?.year ?? h.toYear, range?.from ?? h.toYear - MAINTENANCE_AVERAGE_YEARS)
  const [bought, gone] = [h.ownedFrom, h.endedOn].map((day) => (day === undefined ? null : Number(day.slice(0, 4))))
  if (from > to) return 'Ein Mittel gibt es erst mit einem vollen Kalenderjahr.'
  const years = from === to ? `${from} liegt` : `${spanText({ from, to })} liegen`
  if (gone && from > gone) return `Kein Mittel: ${years} nach der Archivierung ${gone}.`
  if (bought && to < bought) return `Kein Mittel: ${years} vor dem Eigentumsübergang ${bought}.`
  if (Math.max(from, owned.from) > Math.min(to, owned.to)) {
    const cut = [bought && owned.from > bought && owned.from > from ? `das Jahr des Eigentumsübergangs ${bought}` : '', gone && owned.to < gone && owned.to < to ? `das Jahr der Archivierung ${gone}` : ''].filter((t) => t !== '')
    return `Kein Mittel: ${cut.join(' und ')} ${cut.length === 1 ? 'ist angebrochen' : 'sind angebrochen'}, ein volles Kalenderjahr bleibt nicht.`
  }
  return 'Kein Mittel: Kein volles Kalenderjahr ließ sich rechnen.'
}

// ---------- Zusammen über Objekte ----------

export type MaintenanceSumYear = {
  year: number
  // `null`: in keinem Objekt gerechnet
  totalCents: number | null
  houseCents: number
  fromWorksCents: number | null
  perM2Cents: number | null
  tax: MaintenanceTax | null
  note: string
}
// `noAverage`: warum ohne Mittel. `gap`: welche Jahre nach der Archivierung fehlen, weil dort nichts war
type Shown = { id: string; name: string; history: MaintenanceHistory; noAverage?: string; gap?: string }

function addTax(list: readonly (MaintenanceTax | null)[]): MaintenanceTax | null {
  const sum: MaintenanceTax = { amountCents: 0, privateCents: 0, gratuitousCents: 0, deferredOutCents: 0, carriedInCents: 0, deductibleCents: 0 }
  for (const t of list) {
    if (t === null) return null
    for (const key of Object.keys(sum) as (keyof MaintenanceTax)[]) sum[key] += t[key]
  }
  return sum
}
const areaOf = (parts: readonly Shown[]): number => Math.round(parts.reduce((a, p) => a + p.history.areaM2, 0) * 100) / 100
const houseCell = (h: MaintenanceHistory, y: Computed): number => { const i = h.rows.findIndex((r) => r.unitId === null); return i < 0 ? 0 : y.cells[i] ?? 0 }

// Je Jahr die Summe der Objekte. Fehlt einem Objekt das Jahr, war dort nichts; ließ es sich nicht rechnen, nennt der Hinweis es. Je
// m² nur, wenn jedes Objekt das Jahr und eine Fläche hat: Sonst teilte die Summe durch die Fläche von Häusern, die gar nicht zählen.
export function sumYears(parts: readonly Shown[]): MaintenanceSumYear[] {
  const years = [...new Set(parts.flatMap((p) => p.history.years.map((y) => y.year)))].sort((a, b) => a - b)
  return years.map((year) => {
    const found = parts.flatMap((p) => p.history.years.filter((y) => y.year === year).map((y) => ({ p, y })))
    const ok = found.flatMap(({ p, y }) => (y.ok ? [{ p, y }] : []))
    const failed = found.flatMap(({ p, y }) => (y.ok ? [] : [{ name: p.name, error: y.error }]))
    const nobody = ok.length === 0
    const total = ok.reduce((a, { y }) => a + y.totalCents, 0)
    const tax = nobody ? null : addTax(ok.map(({ y }) => y.tax))
    const missing = parts.length === 1 ? failed.map((f) => `Nicht berechnet: ${f.error}`)
      : nobody ? [`Nicht berechnet: ${failed.map((f) => `${f.name}: ${f.error}`).join(' ')}`]
        : failed.length > 0 ? [`Ohne ${failed.map((f) => f.name).join(', ')}: dort nicht berechnet.`] : []
    return {
      year, totalCents: nobody ? null : total, fromWorksCents: nobody ? null : ok.reduce((a, { y }) => a + y.fromWorksCents, 0), houseCents: ok.reduce((a, { p, y }) => a + houseCell(p.history, y), 0), tax,
      perM2Cents: ok.length === parts.length && parts.every((p) => p.history.areaM2 > 0) ? perM2(total, areaOf(parts)) : null,
      note: [...missing, ...(tax ? [taxNote(tax, fmtEuro)] : [])].filter((t) => t !== '').join(' '),
    }
  })
}

// Das Mittel über alle nur, wenn überall dieselben Jahre zählen, sonst mischte es Häuser mit zwei und mit fünf Jahren. Verglichen
// werden die gezählten Jahre, nicht, warum andere fehlen: Das steht je Objekt.
const countedYears = (a: MaintenanceAverage): number[] => Array.from({ length: a.toYear - a.fromYear + 1 }, (_, i) => a.fromYear + i).filter((y) => !a.skipped.includes(y))
function averageOver(parts: readonly Shown[]): MaintenanceAverage | null {
  const [first, ...rest] = parts.map((p) => p.history.average)
  if (!first) return null
  const years = countedYears(first)
  if (rest.some((a) => !a || countedYears(a).join() !== years.join())) return null
  const [fromYear = first.fromYear, toYear = first.toYear] = [years[0], years.at(-1)]
  const counted = parts.flatMap((p) => p.history.years.flatMap((y) => (y.ok && years.includes(y.year) ? [y.totalCents] : []))).reduce((a, c) => a + c, 0)
  const window: MaintenanceAverage = rest.length === 0 ? first : { fromYear, toYear, years: years.length, skipped: first.skipped.filter((y) => y > fromYear && y < toYear), endedIn: null, cells: [], total: first.total }
  return { ...window, cells: [], total: { avgCents: Math.round(counted / first.years), perM2Cents: parts.every((p) => p.history.areaM2 > 0) ? perM2(counted / first.years, areaOf(parts)) : null } }
}

export type MaintenanceSummary = { id: string; name: string; areaM2: number; totalCents: number | null; average: MaintenanceAverage | null; note: string }
export type MaintenanceView = {
  several: boolean
  grouped: boolean
  // Gefiltert und auf die Jahre gekürzt, nur mit Jahren und Zeilen
  parts: Shown[]
  years: MaintenanceSumYear[]
  span: string
  areaM2: number
  average: MaintenanceAverage | null
  perProperty: MaintenanceSummary[]
  // Je Satz, was fehlt oder wegfällt: Bildschirm, Blatt und Meldung zur Datei nennen dasselbe
  gaps: string[]
  empty: boolean
}

export const maintenanceYears = (parts: readonly MaintenancePart[]): number[] => [...new Set(parts.flatMap((p) => p.history.years.map((y) => y.year)))].sort((a, b) => a - b)

const averageSpan = (a: MaintenanceAverage): string => spanText({ from: a.fromYear, to: a.toYear })
function summaryOf(p: Shown): MaintenanceSummary {
  const h = p.history
  const ok = h.years.filter((y): y is Computed => y.ok)
  const failed = h.years.filter((y) => !y.ok).map((y) => y.year)
  const a = h.average
  return {
    id: p.id, name: p.name, areaM2: h.areaM2, average: a, totalCents: ok.length > 0 ? ok.reduce((s, y) => s + y.totalCents, 0) : null,
    note: [
      failed.length > 0 ? `Ohne ${failed.join(', ')}: nicht berechnet.` : '',
      a ? `Mittel ${[averageSpan(a), ...averageEdges(a)].join(', ')}.` : p.noAverage ?? '',
      p.gap ?? '',
    ].filter((t) => t !== '').join(' '),
  }
}

export function maintenanceView(parts: readonly MaintenancePart[], filter: ReportFilter, range: YearRange | null, grouped: boolean, several = parts.length > 1): MaintenanceView {
  const unit = unitTest(filter)
  const category = costTest(filter)
  const cost = category && ((c: string) => category({ category: c, maintenance: true }))
  const each = parts.map((p) => {
    const kept = unit ? new Set(p.units.filter(unit).map((u) => u.id)) : null
    const full = narrowHistory(p.history, { unit: kept && ((id) => kept.has(id)), cost })
    const history = cutYears(full, range)
    const gap = archiveGapText(p.history.endedOn, history.years.map((y) => y.year), range, 'Erhaltung und Arbeiten')
    return { id: p.id, name: p.name, all: cutYears(p.history, range), history, noAverage: history.average ? '' : noAverageText(full, range), gap }
  })
  const shown = each.filter((p) => p.history.years.length > 0 && p.history.rows.length > 0).map(({ all: _all, ...part }) => part)
  const years = sumYears(shown)
  const before = sumYears(each.map(({ id, name, all }) => ({ id, name, history: all })))
  const total = (list: readonly MaintenanceSumYear[], value: (y: MaintenanceSumYear) => number | null): number => list.reduce((a, y) => a + (value(y) ?? 0), 0)
  const left = total(before, (y) => y.totalCents) - total(years, (y) => y.totalCents)
  const leftHouse = total(before, (y) => y.houseCents) - total(years, (y) => y.houseCents)
  const unpriced = (list: readonly MaintenanceHistory[]): number => list.reduce((a, h) => a + h.years.reduce((n, y) => n + y.unpriced.length, 0), 0)
  const leftWorks = unpriced(each.map((p) => p.all)) - unpriced(each.map((p) => p.history))
  const quiet = each.filter((p) => p.history.years.length === 0).map((p) => p.name)
  const unmatched = each.filter((p) => p.history.years.length > 0 && p.history.rows.length === 0).map((p) => p.name)
  const [first, last] = [years[0], years.at(-1)]
  const lines = shown.some((p) => p.history.years.some((y) => y.unpriced.length > 0 || (y.ok && y.totalCents !== 0)))
  return {
    several, grouped: several && grouped, parts: shown, years, average: averageOver(shown), areaM2: areaOf(shown), perProperty: shown.map(summaryOf),
    span: first && last ? spanText({ from: first.year, to: last.year }) : '',
    empty: shown.length === 0 || ((unit !== null || cost !== null) && !lines),
    gaps: [
      left !== 0 ? `Nicht enthalten: ${fmtEuro(left)}, die der Filter weglässt${leftHouse !== 0 ? `, davon ${fmtEuro(leftHouse)} für das ganze Haus` : ''}.` : '',
      unit || cost ? 'Die Werbungskosten gibt es nur für das ganze Objekt, mit diesem Filter stehen sie deshalb nicht da.' : '',
      leftWorks === 0 ? '' : cost ? 'Arbeiten ohne Betrag gehören zu keiner Kostenart und fehlen mit diesem Filter.'
        : `Nicht enthalten: ${leftWorks} ${leftWorks === 1 ? 'Arbeit' : 'Arbeiten'} ohne Betrag an anderen Einheiten oder am ganzen Haus.`,
      ...(several ? [] : shown.map((p) => p.gap)),
      several && quiet.length > 0 ? `Ohne Erhaltung und Arbeiten${range ? ` ${spanText(range)}` : ''}: ${namesText(quiet)}.` : '',
      several && unmatched.length > 0 ? `Ohne passende Einheit: ${namesText(unmatched)}.` : '',
      several && years.some((y) => y.totalCents !== null && y.perM2Cents === null) ? 'Je m² steht nur in Jahren, in denen jedes Objekt Zahlen und eine Fläche hat.' : '',
    ].filter((t) => t !== ''),
  }
}

// ---------- Texte und Zeilen ----------

const AREA_FORMAT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
const cents = (value: number | null | undefined): string => (value === null || value === undefined ? '-' : fmtEuro(value))
const perM2Text = (value: number | null | undefined): string => (value === null || value === undefined ? '-' : `${fmtEuro(value)}/m²`)
const areaText = (m2: number): string => (m2 > 0 ? `${AREA_FORMAT.format(m2)} m²` : '-')

// Je gerechnetem Jahr zwei gestapelte Reihen: was einer Wohnung zugeordnet ist und das ganze Haus
export function maintenanceChart(years: readonly MaintenanceSumYear[]): { categories: string[]; series: ChartSeries[] } {
  const ok = years.flatMap((y) => (y.totalCents === null ? [] : [{ ...y, totalCents: y.totalCents }]))
  return {
    categories: ok.map((y) => String(y.year)),
    series: [
      { key: 'units', label: 'Einer Wohnung zugeordnet', values: ok.map((y) => y.totalCents - y.houseCents) },
      { key: 'house', label: 'Ganzes Haus', values: ok.map((y) => y.houseCents) },
    ],
  }
}

// Spalten und Zellen je Jahr, für Bildschirm und Blatt gleich
export const YEAR_COLUMNS = ['Erhaltung', 'je m²', 'davon aus Arbeiten', 'Werbungskosten (Steuer)'] as const
export const yearCells = (y: MaintenanceSumYear): string[] => [cents(y.totalCents), perM2Text(y.perM2Cents), cents(y.fromWorksCents), cents(y.tax?.deductibleCents)]

export type MaintenanceUnitLine = { key: string; name: string; area: string; cells: string[]; avg: string; perM2: string }
// Die Tabelle je Einheit über die gezeigten Jahre, darunter die Summe; daneben das Mittel und je m². Über mehrere Objekte steht vor
// der Einheit das Objekt; ein Jahr, das ein Objekt nicht hat, ist ein Strich.
// `last`: nur die letzten Jahre (Druck, A4 quer)
export function unitTable(parts: readonly Shown[], last?: number): { years: number[]; lines: MaintenanceUnitLine[]; sum: MaintenanceUnitLine } {
  const sums = sumYears(parts)
  const shown = last === undefined ? sums : sums.slice(-last)
  const average = averageOver(parts)
  return {
    years: shown.map((y) => y.year),
    lines: parts.flatMap((p) => {
      const byYear = new Map(p.history.years.map((y) => [y.year, y]))
      return p.history.rows.map((row, i) => {
        const avg = p.history.average?.cells[i]
        return {
          key: `${p.id}:${row.unitId ?? 'haus'}`, name: parts.length > 1 ? `${p.name} · ${row.name}` : row.name, area: areaText(row.areaM2),
          cells: shown.map(({ year }) => { const y = byYear.get(year); return y?.ok ? fmtEuro(y.cells[i] ?? 0) : '-' }), avg: cents(avg?.avgCents), perM2: perM2Text(avg?.perM2Cents),
        }
      })
    }),
    sum: { key: 'summe', name: 'Summe', area: areaText(areaOf(parts)), cells: shown.map((y) => cents(y.totalCents)), avg: cents(average?.total.avgCents), perM2: perM2Text(average?.total.perM2Cents) },
  }
}

// Im Druck stehen je Einheit höchstens so viele Jahre; der Satz nennt, ab wann
export const PRINTED_YEARS = 8
export function printedUnitNote(parts: readonly Shown[], last = PRINTED_YEARS): string {
  const years = sumYears(parts)
  const first = years.slice(-last)[0]
  return years.length <= last || !first ? '' : `Je Einheit im Druck die Jahre ab ${first.year}; alle Jahre stehen in der Tabelle je Jahr und in der CSV.`
}

export type BreakdownLine = { key: string; unit: string; works: string; items: string; amount: string }
// Je Jahr (neueste zuerst) die Positionen nach Arbeiten, danach die Arbeiten ohne Betrag mit Grund
export function breakdownLines(parts: readonly Shown[]): { year: number; lines: BreakdownLine[] }[] {
  const byYear = new Map<number, BreakdownLine[]>()
  for (const { id, name, history: h } of parts) {
    const unitName = (unitId: string | null) => h.rows.find((r) => r.unitId === unitId)?.name ?? h.rows.find((r) => r.unitId === null)?.name ?? ''
    const nameOf = (unitId: string | null) => (parts.length > 1 ? `${name} · ${unitName(unitId)}` : unitName(unitId))
    for (const y of h.years) {
      const lines = byYear.get(y.year) ?? []
      byYear.set(y.year, lines)
      if (y.ok) y.groups.forEach((g, i) => lines.push({
        key: `${id}:g${i}`, unit: nameOf(g.unitId), works: g.works.length > 0 ? g.works.map(workLabel).join(', ') : 'ohne eingetragene Arbeit',
        items: g.items.map((it) => (it.vendor ? `${it.description} (${it.vendor})` : it.description)).join(', '), amount: fmtEuro(g.amountCents),
      }))
      for (const u of y.unpriced) lines.push({ key: `${id}:w${u.work.id}`, unit: nameOf(u.unitId), works: workLabel(u.work), items: '', amount: `ohne Betrag: ${UNPRICED_LABELS[u.reason]}` })
    }
  }
  return [...byYear].sort((a, b) => b[0] - a[0]).map(([year, lines]) => ({ year, lines }))
}

export function averageText({ average: a, areaM2 }: Pick<MaintenanceHistory, 'average' | 'areaM2'>, none = 'Ein Mittel gibt es erst mit einem vollen Kalenderjahr.'): string {
  if (!a) return none
  const skipped = a.skipped.length === 0 ? '' : `; ${a.skipped.join(', ')} ${a.skipped.length === 1 ? 'ließ' : 'ließen'} sich nicht rechnen und ${a.skipped.length === 1 ? 'zählt' : 'zählen'} nicht`
  const edges = averageEdges(a).map((t) => `; ${t}`).join('')
  const area = a.total.perM2Cents === null ? '' : `, ${fmtEuro(a.total.perM2Cents)} je m² und Jahr bei ${AREA_FORMAT.format(areaM2)} m² Fläche (heutige Fläche)`
  return `Mittel ${averageSpan(a)} (${a.years} ${a.years === 1 ? 'Jahr' : 'Jahre'}${skipped}${edges}): ${fmtEuro(a.total.avgCents)} je Jahr${area}. Eine Obergrenze, keine Empfehlung für die Höhe einer Rücklage.`
}
export function viewAverageText(v: MaintenanceView): string {
  if (v.average !== null || v.parts.length < 2) return averageText(v, v.parts[0]?.noAverage)
  return v.parts.some((p) => p.history.average) ? 'Ein Mittel über alle Objekte gibt es nur, wenn überall dieselben Jahre zählen; je Objekt steht es in „Summe je Objekt“.'
    : 'Ein Mittel gibt es für keins dieser Objekte; den Grund nennt „Summe je Objekt“.'
}

export function cappedText(parts: readonly Pick<MaintenancePart, 'history'>[], range: YearRange | null): string {
  const from = Math.max(0, ...parts.map((p) => p.history.cappedFrom ?? 0))
  return from === 0 || (range !== null && range.from >= from) ? '' : `Gezeigt ab ${from}; ältere Jahre fehlen hier.`
}

export const SUMMARY_COLUMNS = ['Fläche', 'Erhaltung', 'Mittel je Jahr', 'je m² und Jahr'] as const
export const summaryCells = (s: Pick<MaintenanceSummary, 'areaM2' | 'totalCents' | 'average'>): string[] => [areaText(s.areaM2), cents(s.totalCents), cents(s.average?.total.avgCents), perM2Text(s.average?.total.perM2Cents)]
export const totalOf = (v: MaintenanceView): MaintenanceSummary => ({
  id: 'summe', name: `Summe über ${v.parts.length} ${v.parts.length === 1 ? 'Objekt' : 'Objekte'}`, areaM2: v.areaM2, average: v.average, note: '',
  totalCents: v.years.every((y) => y.totalCents === null) ? null : v.years.reduce((a, y) => a + (y.totalCents ?? 0), 0),
})

// ---------- Blatt ----------

const num = (label: string): PrintColumn => ({ label, num: true })
const YEAR_PRINT: PrintColumn[] = [{ label: 'Jahr' }, ...YEAR_COLUMNS.map(num), { label: 'Hinweis' }]
export function maintenancePrint(v: MaintenanceView, place: string, facts: PrintList['facts'], capped: string): PrintList {
  // Jeder Titel steht im Tabellenkopf und damit auf jeder Seite
  const byYear = (name: string, years: readonly MaintenanceSumYear[], notes: string[], ownPage: boolean): PrintSection => ({
    title: `${name} · Instandhaltung je Kalenderjahr · ${v.span}`, headed: true, ...(ownPage ? { ownPage } : {}), notes,
    groups: [{ head: null, rows: years.map((y) => [String(y.year), ...yearCells(y), y.note]) }],
  })
  const details = (name: string, parts: readonly Shown[]): PrintSection[] => {
    const t = unitTable(parts, PRINTED_YEARS)
    const note = printedUnitNote(parts)
    const row = (l: MaintenanceUnitLine): string[] => [l.name, l.area, ...l.cells, l.avg, l.perM2]
    return [
      {
        title: `${name} · Instandhaltung je Einheit`, headed: true, columns: [{ label: 'Einheit' }, num('Fläche'), ...t.years.map((y) => num(String(y))), num('Mittel je Jahr'), num('je m² und Jahr')],
        groups: [{ head: null, rows: t.lines.map(row), foot: row(t.sum) }], ...(note ? { notes: [note] } : {}),
      },
      ...breakdownLines(parts).filter((b) => b.lines.length > 0).map((b): PrintSection => ({
        title: `${name} · Arbeiten und Positionen ${b.year}`, headed: true, columns: [{ label: 'Einheit' }, { label: 'Arbeit' }, { label: 'Positionen' }, { label: 'Betrag', num: true, wraps: true }],
        groups: [{ head: null, rows: b.lines.map((l) => [l.unit, l.works, l.items || '-', l.amount]) }],
      })),
    ]
  }
  const summary = (s: MaintenanceSummary): string[] => [s.name, ...summaryCells(s), s.note]
  return {
    title: MAINTENANCE_TITLE, facts, columns: YEAR_PRINT, rows: [],
    sections: [
      // Was gezählt ist, gleich auf der ersten Seite
      byYear(place, v.years, [...v.gaps, viewAverageText(v), MAINTENANCE_NOTE, ...(capped !== '' ? [capped] : [])], false),
      ...(v.several ? [{ title: `Summe je Objekt · ${v.span}`, headed: true as const, columns: [{ label: 'Objekt' }, ...SUMMARY_COLUMNS.map(num), { label: 'Hinweis' }], groups: [{ head: null, rows: v.perProperty.map(summary), foot: summary(totalOf(v)) }] }] : []),
      ...(v.grouped ? v.parts.flatMap((p) => [byYear(p.name, sumYears([p]), [averageText(p.history, p.noAverage), ...(p.gap ? [p.gap] : [])], true), ...details(p.name, [p])]) : details(place, v.parts)),
    ],
  }
}
