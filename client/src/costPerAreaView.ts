// Bericht „Betriebskosten je m² im Verlauf“ (#1101, #1144): was der Bericht aus den Antworten von `GET /api/cost-per-area` je
// Objekt macht, ohne DOM (costPerAreaView.test.ts). Gerechnet hat der Server; hier werden Kostenarten weggelassen und Cent addiert.
// Je m² ist immer die Summe der Kosten durch die Summe der Flächen, nie ein Mittel der Werte je Objekt; geht das in einem Jahr nicht
// auf, steht ein Strich mit Grund. Die Regel für die Veränderung steht in shared/costPerArea.ts, damit die CSV dieselbe Zahl nennt.
import { fmtEuro } from './api'
import { groupedNotes } from './groupedNotes'
import { withProperty } from './property'
import { CHART_COLORS, type ChartSeries } from './components/Chart'
import type { PrintColumn, PrintList, PrintSection } from './printList'
import { costTest, inRange, spanText, type ReportFilter, type YearRange } from './reportFilter'
import { namesText } from './tenantResultsView'
import { NO_VALUE } from './tenantOverviewView'
import { ownershipNotes, ownershipSummary, type ShownSpan } from './ownershipNote'
import {
  COST_PER_AREA_NOTE, HEATING_NO_CHANGE, RUNNING_STATE, SELECTION_TOTAL, balanceNote, byCategory, categoryCents, comparisonOf, hasNoCosts, heatingBlocked, percentChange, perM2Cents, percentText, periodNotes, periodState, unitsWithoutAreaNote,
  type Comparison, type CostPerAreaCategory, type CostPerAreaGroup, type CostPerAreaPeriod, type CostPerAreaReport,
} from '../../shared/costPerArea.ts'

export const COST_PER_AREA_TITLE = 'Betriebskosten je m² im Verlauf'
export const costPerAreaPath = (propertyId: string): string => withProperty('/api/cost-per-area', propertyId)

// `ownedFrom`: Tag des Eigentumsübergangs
export type AreaPart = { id: string; name: string; report: CostPerAreaReport; ownedFrom: string | null }

// ---------- Filter ----------

const sumOf = (categories: readonly CostPerAreaCategory[], group: CostPerAreaGroup): number => categories.reduce((a, c) => a + (c.group === group ? c.cents : 0), 0)
const totalsOf = (categories: CostPerAreaCategory[]): Pick<CostPerAreaPeriod, 'categories' | 'operatingCents' | 'heatingCents' | 'notAllocableCents' | 'balanceCents' | 'totalCents'> => ({
  categories, operatingCents: sumOf(categories, 'operating'), heatingCents: sumOf(categories, 'heating'), notAllocableCents: sumOf(categories, 'notAllocable'), balanceCents: sumOf(categories, 'balance'),
  totalCents: categories.reduce((a, c) => a + c.cents, 0),
})
// Der Ausgleich zur Abrechnung gehört zu keiner Kostenart und fällt mit einem Filter weg. Die Zeiträume bleiben alle stehen: Der
// Vergleich braucht den davor.
export function narrowCosts(report: CostPerAreaReport, keep: ((c: CostPerAreaCategory) => boolean) | null): CostPerAreaReport {
  if (!keep) return report
  return { ...report, periods: report.periods.map((p) => ({ ...p, ...totalsOf(p.categories.filter((c) => c.group !== 'balance' && keep(c))) })) }
}

// ---------- Zusammen über Objekte ----------

// Ein Zeitraum oder die Summe eines Abrechnungsjahres über Objekte. `sum`: wer darin zählt (verglichen wird nur mit denselben), warum
// nicht verglichen wird, der Stand und die Sätze darunter; `heating`: wessen Heizperioden nicht zusammenpassen; `why`: in wenigen Worten, warum es keinen Betrag je m² gibt (Objektvergleich).
type Column = CostPerAreaPeriod & { sum?: { members: string; blocked: string | null; state: string; notes: string[]; why: string[]; heating: string } }
export const startYear = (p: Pick<CostPerAreaPeriod, 'from'>): number => Number(p.from.slice(0, 4))
export const costYears = (parts: readonly AreaPart[]): number[] => [...new Set(parts.flatMap((p) => p.report.periods.map(startYear)))].sort((a, b) => a - b)

const MEMBERS_NOTE = 'Nicht dieselben Objekte wie im Jahr davor, deshalb keine Veränderung in Prozent.'
function compared(prev: Column | undefined, cur: Column): Comparison {
  if (cur.sum?.blocked) return { ok: false, reason: cur.sum.blocked }
  const plain = comparisonOf(prev, cur)
  if (!plain.ok || !prev?.sum || !cur.sum) return plain
  return prev.sum.blocked ? { ok: false, reason: 'Im Jahr davor sind die Zeiträume nicht vergleichbar, deshalb keine Veränderung in Prozent.' }
    : prev.sum.members !== cur.sum.members ? { ok: false, reason: MEMBERS_NOTE } : plain
}
const change = (prev: Column | undefined, cur: Column, pick: (p: Column) => number | null): string => percentText(prev && compared(prev, cur).ok ? percentChange(pick(prev), pick(cur)) : null)
const operatingPerM2 = (p: Column): number | null => (p.areaM2 !== null && p.areaM2 > 0 ? p.operatingCents / p.areaM2 : null)

const statesText = (states: readonly string[]): string => {
  const kinds = [...new Set(states)]
  return kinds.length === 1 ? kinds[0] ?? '' : kinds.map((k) => `${states.filter((s) => s === k).length} ${k}`).join(', ')
}

export function sumYears(parts: readonly AreaPart[]): Column[] {
  return costYears(parts).map((year): Column => {
    const all = parts.flatMap((part) => part.report.periods.filter((p) => startYear(p) === year).map((p) => ({ id: part.id, p, name: p.label === String(year) ? part.name : `${part.name} (${p.label})` })))
    const ok = all.filter(({ p }) => p.problem === undefined)
    const names = (test: (p: CostPerAreaPeriod) => boolean): string => namesText(ok.filter(({ p }) => test(p)).map((x) => x.name))
    const line = (text: string, list: string): string[] => (list === '' ? [] : [`${text}: ${list}.`])
    const twice = ok.filter((x) => ok.some((y) => y !== x && y.id === x.id))
    const lengths = new Set(ok.map(({ p }) => p.months))
    // Jeder Grund für sich: je m² und Veränderung brauchen gleich lange, abgelaufene Zeiträume, je m² dazu jede Fläche
    const uneven = twice.length > 0 ? line('Mehrere Zeiträume in diesem Jahr', namesText(twice.map((x) => x.name)))
      : lengths.size > 1 ? line('Verschieden lange Zeiträume', namesText(ok.map((x) => `${x.name} ${x.p.months} Monate`))) : []
    const running = line('Läuft noch, es fehlen Kosten', names((p) => p.running))
    const noArea = line('Ohne Fläche', names((p) => p.areaM2 === null))
    const reasons = [...uneven, ...running, ...noArea]
    const [runs, bare] = [ok.filter(({ p }) => p.running).length, ok.filter(({ p }) => p.areaM2 === null).length]
    const why = [
      ...(uneven.length === 0 ? [] : [twice.length > 0 ? 'mehrere Zeiträume bei einem Objekt' : 'Zeiträume verschieden lang']),
      ...(runs > 0 ? [runs === 1 ? 'ein Zeitraum läuft noch' : `${runs} Zeiträume laufen noch`] : []), ...(bare > 0 ? [`bei ${bare} ${bare === 1 ? 'Objekt' : 'Objekten'} fehlt die Fläche`] : []),
    ]
    const categories = new Map<string, CostPerAreaCategory>()
    for (const { p } of ok) for (const c of p.categories) { const key = `${c.group}|${c.category}`; categories.set(key, { ...c, cents: (categories.get(key)?.cents ?? 0) + c.cents }) }
    const without = ok.flatMap(({ p, name }) => p.unitsWithoutArea.map((u) => `${name} · ${u}`))
    const failed = all.filter(({ p }) => p.problem !== undefined)
    const absent = parts.filter((part) => part.report.periods.length > 0 && !all.some((x) => x.id === part.id)).map((part) => part.name)
    const mismatched = ok.filter(({ p }) => p.heatingMismatch !== undefined && p.heatingCents !== 0)
    const mismatch = mismatched[0]?.p.heatingMismatch
    const totals = totalsOf([...categories.values()].sort(byCategory))
    return {
      key: String(year), label: String(year), from: `${year}-01-01`, to: `${year}-12-31`, months: ok[0]?.p.months ?? 0, closed: false, running: false, areaMissing: null, unitsWithoutArea: [], separateHeating: ok.some(({ p }) => p.separateHeating), ...(mismatch !== undefined ? { heatingMismatch: mismatch } : {}), ...totals,
      areaM2: ok.length > 0 && reasons.length === 0 ? Math.round(ok.reduce((a, { p }) => a + (p.areaM2 ?? 0), 0) * 100) / 100 : null,
      ...(ok.length === 0 ? { problem: failed.map(({ p, name }) => `${name}: ${p.problem ?? ''}`).join(' ') } : {}),
      sum: {
        why, heating: namesText(mismatched.map((x) => x.name)), members: JSON.stringify(ok.map((x) => x.id)), state: statesText(all.map(({ p }) => periodState(p))),
        blocked: uneven.length > 0 || running.length > 0 ? 'Deshalb kein Betrag je m² und keine Veränderung in Prozent.' : null,
        notes: ok.length === 0 ? [] : [
          ...reasons, ...(noArea.length > 0 && uneven.length === 0 && running.length === 0 ? ['Deshalb kein Betrag je m².'] : []),
          ...failed.map(({ p, name }) => `Ohne ${name}, dort nicht berechnet: ${p.problem ?? ''}`),
          ...line('Ohne Abrechnungszeitraum mit Kosten', namesText(absent)),
          ...(without.length > 0 ? [unitsWithoutAreaNote(without)] : []),
          ...line('Die Heizung rechnet getrennt ab, ihre Kosten fehlen hier', names((p) => p.separateHeating)),
          ...(totals.balanceCents !== 0 ? [balanceNote(totals.balanceCents)] : []),
        ],
      },
    }
  })
}

// ---------- Zeilen ----------

const AREA_FORMAT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
export const areaText = (m2: number | null): string => (m2 === null ? NO_VALUE : `${AREA_FORMAT.format(m2)} m²`)
export const perM2Text = (cents: number | null): string => (cents === null ? NO_VALUE : `${fmtEuro(cents)}/m²`)

// Eine Zeile der Übersicht je Zeitraum, über mehrere Objekte je Abrechnungsjahr. Ohne Wert ein Strich, nie 0.
export type OverviewLine = {
  key: string
  label: string
  state: string
  area: string
  operating: string
  perM2: string
  perM2Change: string
  heating: string
  heatingChange: string
  notAllocable: string
  total: string
  totalChange: string
  // Sätze unter der Zeile: warum ohne €/m², Einheiten ohne Fläche, warum ohne Veränderung, getrennte Heizung, Ausgleich zur
  // Abrechnung (`periodNotes`, dieselben wie in der CSV)
  notes: string[]
}
type Shows = (p: CostPerAreaPeriod) => boolean
const everything: Shows = () => true

function notesOf(prev: Column | undefined, p: Column): string[] {
  if (!p.sum || p.problem !== undefined) return periodNotes(prev, p)
  const compare = compared(prev, p)
  return [...p.sum.notes, ...(compare.ok ? (heatingBlocked(prev, p) ? [`${HEATING_NO_CHANGE} die Heizperioden nicht zusammenpassen: ${p.sum.heating}.`] : []) : compare.reason === null ? [] : [compare.reason])]
}

export function overviewLines(periods: readonly Column[], narrowed = false, shows: Shows = everything): OverviewLine[] {
  return periods.flatMap((p, i) => {
    if (!shows(p)) return []
    const prev = periods[i - 1]
    const none = { area: NO_VALUE, operating: NO_VALUE, perM2: NO_VALUE, perM2Change: '', heating: NO_VALUE, heatingChange: '', notAllocable: NO_VALUE, total: NO_VALUE, totalChange: '' }
    const frame = { key: p.key, label: p.label, state: p.sum?.state ?? periodState(p), notes: notesOf(prev, p) }
    // Ohne Rechnung (Integrationsdurchsicht 0.28, S3): keine Beträge, nur der Grund
    if (p.problem !== undefined) return [{ ...frame, ...none }]
    if (narrowed && hasNoCosts(p)) return [{ ...frame, ...none, area: areaText(p.areaM2), notes: ['Keine Kosten zu dieser Auswahl.'] }]
    const operating = !narrowed || p.categories.some((c) => c.group === 'operating')
    return [{
      ...frame,
      area: areaText(p.areaM2),
      operating: operating ? fmtEuro(p.operatingCents) : NO_VALUE,
      perM2: operating ? perM2Text(perM2Cents(p.operatingCents, p.areaM2)) : NO_VALUE,
      perM2Change: operating ? change(prev, p, operatingPerM2) : '',
      heating: p.heatingCents === 0 ? NO_VALUE : fmtEuro(p.heatingCents),
      heatingChange: p.heatingCents === 0 || heatingBlocked(prev, p) ? '' : change(prev, p, (x) => x.heatingCents),
      notAllocable: p.notAllocableCents === 0 ? NO_VALUE : fmtEuro(p.notAllocableCents),
      total: fmtEuro(p.totalCents),
      totalChange: heatingBlocked(prev, p) ? '' : change(prev, p, (x) => x.totalCents),
    }]
  })
}

// Je Kostenart der Betriebskosten eine Zeile, je Zeitraum eine Zelle mit Betrag, €/m² und Veränderung des Betrags. Die
// Kostenarten in der Reihenfolge, in der sie zuerst vorkommen (der Server ordnet sie wie das Formular). Mit `last` nur die
// letzten Zeiträume (Druck, Durchsicht #1101, 6: je Zeitraum eine Spalte, mehr passen nicht auf das Blatt); die Veränderung
// rechnet weiter gegen den Zeitraum davor, auch wenn er nicht gezeigt wird.
export type CategoryCell = { amount: string; perM2: string; change: string }
export type CategoryTable = { columns: { key: string; label: string }[]; lines: { category: string; cells: CategoryCell[] }[] }
export function categoryTable(periods: readonly Column[], last?: number, shows: Shows = everything): CategoryTable {
  const all = periods.map((p, i) => ({ p, prev: periods[i - 1] })).filter(({ p }) => shows(p))
  const shown = last === undefined ? all : all.slice(-last)
  const names: string[] = []
  for (const { p } of shown) for (const c of p.categories) if (c.group === 'operating' && !names.includes(c.category)) names.push(c.category)
  return {
    columns: shown.map(({ p }) => ({ key: p.key, label: p.label })),
    lines: names.map((category) => ({
      category,
      cells: shown.map(({ p, prev }) => {
        if (!p.categories.some((c) => c.category === category)) return { amount: NO_VALUE, perM2: '', change: '' }
        const cents = categoryCents(p, category)
        const perM2 = perM2Cents(cents, p.areaM2)
        return { amount: fmtEuro(cents), perM2: perM2 === null ? '' : perM2Text(perM2), change: change(prev, p, (x) => categoryCents(x, category)) }
      }),
    })),
  }
}

// Im Druck: höchstens so viele Zeiträume in den Tabellen mit einer Spalte je Zeitraum (A4 quer, print-width-views.mjs)
export const PRINT_CATEGORY_PERIODS = 6
export const printColumnsNote = (count: number): string =>
  (count > PRINT_CATEGORY_PERIODS ? `Im Druck die letzten ${PRINT_CATEGORY_PERIODS} von ${count} Zeiträumen; alle enthält die CSV-Datei.` : '')

// ---------- Je Objekt ----------

export type PropertyTable = { title: string; columns: { key: string; label: string }[]; rows: { id: string; name: string; cells: string[][] }[]; foot: string[][] }
// Je Objekt eine Zeile, je Abrechnungsjahr Betriebskosten je m² und der Betrag, darunter alle zusammen. Eine Zelle hat mehrere
// Zeilen: Wert, Betrag, was einschränkt. Gibt es zur Auswahl keine Betriebskosten, stehen nur die Beträge da.
export function propertyTable(parts: readonly AreaPart[], sums: readonly Column[], narrowed: boolean, last?: number): PropertyTable {
  const operating = parts.some((p) => p.report.periods.some((x) => x.categories.some((c) => c.group === 'operating')))
  const columns = last === undefined ? sums : sums.slice(-last)
  const values = (p: Column, short: string): string[] => {
    const none = narrowed && !p.categories.some((c) => !operating || c.group === 'operating')
    if (p.problem !== undefined || none) return [NO_VALUE, p.problem !== undefined ? 'nicht berechnet' : 'keine Kosten']
    return [...(operating ? [perM2Text(perM2Cents(p.operatingCents, p.areaM2)), fmtEuro(p.operatingCents)] : [fmtEuro(p.totalCents)]), short].filter((t) => t !== '')
  }
  const short = (p: CostPerAreaPeriod): string => [p.running ? RUNNING_STATE : '', p.months < 12 ? `${p.months} Monate` : '', operating && p.areaM2 === null ? 'ohne Fläche' : ''].filter((t) => t !== '').join(', ')
  return {
    title: operating ? 'Betriebskosten je m² je Objekt' : `${SELECTION_TOTAL} je Objekt`,
    columns: columns.map((c) => ({ key: c.key, label: c.label })),
    rows: parts.map((part) => ({
      id: part.id, name: part.name,
      cells: columns.map((c) => {
        const own = part.report.periods.filter((p) => String(startYear(p)) === c.key)
        return own.length === 0 ? [NO_VALUE] : own.length === 1 ? own.flatMap((p) => values(p, short(p))) : own.flatMap((p) => [`${p.label}:`, ...values(p, short(p))])
      }),
    })),
    foot: columns.map((c) => values(c, '')),
  }
}

// ---------- Diagramm ----------

// Betriebskosten je m² (in Cent) je Zeitraum mit Fläche; Zeiträume ohne Fläche fehlen darin. Rumpf und laufender Zeitraum stehen in
// der Beschriftung, der Wechsel zur getrennten Heizkostenabrechnung als Satz darunter (Durchsicht #1101, 4: sonst sähe ein kurzer
// oder halb erfasster Zeitraum aus wie ein günstiges Jahr).
export const SHORT_MARK = 'Rumpf'
export type AreaChart = { categories: string[]; series: ChartSeries[]; notes: string[] }
export function costPerAreaChart(periods: readonly Column[]): AreaChart | null {
  const withArea = periods.filter((p) => p.areaM2 !== null && p.problem === undefined && p.categories.some((c) => c.group === 'operating'))
  if (withArea.length === 0) return null
  const notes: string[] = []
  if (withArea.some((p) => p.months < 12)) notes.push(`${SHORT_MARK}: kürzer als zwölf Monate, die Kosten sind deshalb niedriger als in einem ganzen Jahr.`)
  if (withArea.some((p) => p.running)) notes.push(`${RUNNING_STATE}: Es fehlen noch Kosten dieses Zeitraums.`)
  withArea.forEach((p, i) => {
    if (p.sum) return
    const before = withArea[i - 1]?.separateHeating ?? false
    if (p.separateHeating && !before) notes.push(`Ab ${p.label} rechnet die Heizung getrennt ab; die Heizkosten stehen dann nicht in diesen Zeiträumen.`)
    if (!p.separateHeating && before) notes.push(`Ab ${p.label} rechnet die Heizung wieder mit der Abrechnung ab.`)
  })
  const label = (p: CostPerAreaPeriod) => [p.label, p.months < 12 ? `(${SHORT_MARK})` : '', p.running ? `(${RUNNING_STATE})` : ''].filter((t) => t !== '').join(' ')
  return {
    categories: withArea.map(label),
    series: [{ key: 'operatingPerM2', label: 'Betriebskosten je m²', values: withArea.map((p) => perM2Cents(p.operatingCents, p.areaM2) ?? 0) }],
    notes,
  }
}
// Bis vier Objekte nebeneinander, darüber alle zusammen. Nur ganze, abgelaufene Zeiträume; die Tabelle je Objekt nennt auch die übrigen.
function chartOf(parts: readonly AreaPart[], sums: readonly Column[]): AreaChart | null {
  if (parts.length > CHART_COLORS.length) {
    const chart = costPerAreaChart(sums)
    const missing = sums.filter((c) => !chart?.categories.includes(c.label)).map((c) => c.label)
    return chart && missing.length > 0 ? { ...chart, notes: [...chart.notes, `Nicht im Diagramm: ${namesText(missing)}, ohne Betrag je m² (Grund in der Tabelle).`] } : chart
  }
  const value = (part: AreaPart, year: string): number | null => {
    const [p, ...more] = part.report.periods.filter((x) => String(startYear(x)) === year)
    return !p || more.length > 0 || p.problem !== undefined || p.running || p.months < 12 || !p.categories.some((c) => c.group === 'operating') ? null : perM2Cents(p.operatingCents, p.areaM2)
  }
  const series = parts.map((part) => ({ key: part.id, label: part.name, values: sums.map((c) => value(part, c.key)) })).filter((s) => s.values.some((v) => v !== null))
  return series.length === 0 ? null : { categories: sums.map((c) => c.label), series, notes: ['Im Diagramm nur ganze, abgelaufene Zeiträume mit Fläche.'] }
}

// ---------- Ansicht ----------

// `latest`: der letzte gezeigte Zeitraum in einem Satz, für den zugeklappten Abschnitt
// `span`: die Jahre dieses Objekts; `notes`: was zum Objekt zu sagen ist; `hints`: Zahl der Hinweise darin, auch für den zugeklappten
export type AreaBlock = { notes: string[]; hints: number; id: string; name: string; span: string; latest: string; lines: OverviewLine[]; categories: CategoryTable; printCategories: CategoryTable; chartNotes: string[] }
export type AreaView = {
  several: boolean
  narrowed: boolean
  // Alle Zeiträume, weil die Datei den davor für die Veränderung braucht; gezeigt werden die in den Jahren
  parts: AreaPart[]
  shows: Shows
  // Ein Objekt: seine Zeiträume; mehrere: je Abrechnungsjahr
  all: AreaBlock
  perProperty: PropertyTable | null
  printPerProperty: PropertyTable | null
  blocks: AreaBlock[]
  chart: AreaChart | null
  heating: boolean
  other: boolean
  span: string
  // Je Satz, was fehlt oder wegfällt: Bildschirm, Blatt und Meldung zur Datei nennen dasselbe
  gaps: string[]
  // Was sonst zu sagen ist, nur Bildschirm und Blatt: Der Datei fehlt nichts davon
  remarks: string[]
  empty: boolean
}

const latestText = (l: OverviewLine | undefined): string => (l ? `${l.label}: ${l.perM2 === NO_VALUE ? l.total : l.perM2}` : '')

export function costPerAreaView(given: readonly AreaPart[], filter: ReportFilter, range: YearRange | null, grouped: boolean, several = given.length > 1): AreaView {
  const test = costTest(filter)
  const narrowed = test !== null
  // „Betriebskosten“ und „nicht umlagefähig“ wie die Spalten dieses Berichts
  const narrow = (p: AreaPart): AreaPart => ({ ...p, report: narrowCosts(p.report, test && ((c) => test({ category: c.category, maintenance: c.group === 'notAllocable' }))) })
  const shows: Shows = (p) => inRange(startYear(p), range)
  const inYears = (p: AreaPart): CostPerAreaPeriod[] => p.report.periods.filter(shows)
  const counts = (p: CostPerAreaPeriod): boolean => p.problem !== undefined || !narrowed || !hasNoCosts(p)
  const quiet = given.filter((p) => inYears(p).length === 0)
  const each = given.filter((p) => inYears(p).length > 0).map(narrow)
  const unmatched = each.filter((p) => !inYears(p).some(counts))
  const parts = several ? each.filter((p) => inYears(p).some(counts)) : each
  const spanOf = (list: readonly AreaPart[]): string => {
    const years = costYears(list).filter((y) => inRange(y, range))
    const [first, last] = [years[0], years.at(-1)]
    return first !== undefined && last !== undefined ? spanText({ from: first, to: last }) : ''
  }
  const spans = (p: AreaPart): ShownSpan[] => inYears(p).filter(counts)
  const bought = (p: AreaPart): string[] => ownershipNotes('Kosten', p.ownedFrom, spans(p))
  const block = (id: string, name: string, periods: readonly Column[], of: readonly AreaPart[], notes: string[] = []): AreaBlock => {
    const lines = overviewLines(periods, narrowed, shows)
    return {
      id, name, span: spanOf(of), notes, hints: notes.length + new Set(lines.flatMap((l) => l.notes)).size, lines, latest: latestText(lines.at(-1)), categories: categoryTable(periods, undefined, shows), printCategories: categoryTable(periods, PRINT_CATEGORY_PERIODS, shows),
      chartNotes: costPerAreaChart(periods.filter(shows))?.notes ?? [],
    }
  }
  const sums = several ? sumYears(parts) : []
  const shownSums = sums.filter(shows)
  const only = parts[0]
  const shownPeriods = parts.flatMap(inYears)
  const total = (list: readonly CostPerAreaPeriod[]): number => list.reduce((a, p) => a + (p.problem === undefined ? p.totalCents : 0), 0)
  const before = given.flatMap(inYears)
  const left = total(before) - total(shownPeriods)
  const balance = before.reduce((a, p) => a + p.balanceCents, 0)
  const offCalendar = parts.filter((p) => inYears(p).some((x) => !x.from.endsWith('-01-01'))).map((p) => p.name)
  return {
    several, narrowed, parts, shows,
    all: several ? block('alle', '', sums, parts) : block(only?.id ?? '', only?.name ?? '', only?.report.periods ?? [], parts),
    perProperty: several ? propertyTable(parts, shownSums, narrowed) : null, printPerProperty: several ? propertyTable(parts, shownSums, narrowed, PRINT_CATEGORY_PERIODS) : null,
    blocks: several && grouped ? parts.map((p) => block(p.id, p.name, p.report.periods, [p], bought(p))) : [],
    chart: several ? chartOf(parts, shownSums) : costPerAreaChart(shownPeriods),
    heating: shownPeriods.some((p) => p.heatingCents !== 0), other: shownPeriods.some((p) => p.notAllocableCents !== 0),
    span: spanOf(parts),
    empty: !shownPeriods.some(counts),
    gaps: [
      narrowed && left !== 0 ? `Nicht enthalten: ${fmtEuro(left)}, die der Filter weglässt.` : '',
      narrowed && balance !== 0 ? 'Der Ausgleich zur Abrechnung gehört zu keiner Kostenart und fehlt mit diesem Filter.' : '',
      several && quiet.length > 0 ? `Ohne Abrechnungszeitraum mit Kosten${range ? ` ${spanText(range)}` : ''}: ${namesText(quiet.map((p) => p.name))}.` : '',
      several && unmatched.length > 0 ? `Ohne Kosten zu dieser Auswahl: ${namesText(unmatched.map((p) => p.name))}.` : '',
    ].filter((t) => t !== ''),
    remarks: [
      ...(several ? ownershipSummary('Kosten', parts.map((p) => ({ name: p.name, ownedFrom: p.ownedFrom, spans: spans(p) })), grouped) : parts.flatMap(bought)),
      several && offCalendar.length > 0 ? `Nicht nach dem Kalenderjahr rechnen ab: ${namesText(offCalendar)}.` : '',
    ].filter((t) => t !== ''),
  }
}

export const EMPTY_TEXT = 'Für dieses Objekt gibt es noch keinen Abrechnungszeitraum mit Kosten. Sobald Kostenpositionen erfasst sind, steht hier ihr Verlauf.'
export const EMPTY_SEVERAL_TEXT = 'Für diese Objekte gibt es noch keinen Abrechnungszeitraum mit Kosten. Sobald Kostenpositionen erfasst sind, steht hier ihr Verlauf.'
export const SEVERAL_NOTE = 'Über mehrere Objekte ist der Betrag je m² die Summe ihrer Kosten geteilt durch die Summe ihrer Flächen.'
export const areaNote = (v: AreaView): string => [COST_PER_AREA_NOTE, ...(v.several ? [SEVERAL_NOTE] : [])].join(' ')

// ---------- Spalten, für Bildschirm und Blatt gleich ----------

// Die Veränderung zum Zeitraum davor steht als zweite Zeile unter dem Betrag: Elf Spalten passten nicht auf das Blatt
export function overviewColumns(v: Pick<AreaView, 'heating' | 'other' | 'narrowed'>): string[] {
  return ['Fläche', 'Betriebskosten', 'je m² (Veränderung)', ...(v.heating ? ['Heizung und Warmwasser (Veränderung)'] : []), ...(v.other ? ['Nicht umlagefähig'] : []), `${v.narrowed ? SELECTION_TOTAL : 'Gesamtkosten'} (Veränderung)`]
}
const lines = (...texts: string[]): string[] => texts.filter((t) => t !== '')
export const overviewCells = (l: OverviewLine, v: Pick<AreaView, 'heating' | 'other'>): string[][] =>
  [[l.area], [l.operating], lines(l.perM2, l.perM2Change), ...(v.heating ? [lines(l.heating, l.heatingChange)] : []), ...(v.other ? [[l.notAllocable]] : []), lines(l.total, l.totalChange)]
export const categoryLines = (c: CategoryCell): string[] => lines(c.amount, c.perM2, c.change)

// ---------- Blatt ----------

const num = (label: string): PrintColumn => ({ label, num: true })
const wide = (label: string): PrintColumn => ({ label, num: true, wraps: true })
export function costPerAreaPrint(v: AreaView, place: string, facts: PrintList['facts']): PrintList {
  const first = v.several ? 'Abrechnungsjahr' : 'Zeitraum'
  const joined = (cell: readonly string[]): string => cell.join('\n')
  const overview = (b: AreaBlock, name: string, label: string, notes: string[], ownPage: boolean): PrintSection => ({
    title: `${name} · Kosten je ${label} · ${b.span}`, headed: true, ...(ownPage ? { ownPage } : {}), columns: [{ label }, { label: 'Stand' }, ...overviewColumns(v).map(num)],
    groups: [{ head: null, rows: b.lines.map((l) => [l.label, l.state, ...overviewCells(l, v).map(joined)]) }], notes: [...groupedNotes(b.lines), ...b.chartNotes, ...notes],
  })
  const categories = (b: AreaBlock, name: string): PrintSection[] => {
    const cut = printColumnsNote(b.categories.columns.length)
    return b.printCategories.lines.length === 0 ? [] : [{
      title: `${name} · Betriebskosten je Kostenart`, headed: true, columns: [{ label: 'Kostenart' }, ...b.printCategories.columns.map((c) => num(c.label))],
      groups: [{ head: null, rows: b.printCategories.lines.map((l) => [l.category, ...l.cells.map((c) => joined(categoryLines(c)))]) }], ...(cut === '' ? {} : { notes: [cut] }),
    }]
  }
  const table = v.printPerProperty
  const cut = printColumnsNote(v.perProperty?.columns.length ?? 0)
  return {
    title: COST_PER_AREA_TITLE, facts, columns: [], rows: [],
    sections: [
      // Was gezählt ist, gleich auf der ersten Seite
      overview(v.all, place, first, [...v.gaps, ...v.remarks, areaNote(v)], false),
      ...(table ? [{
        title: `${table.title} · ${v.span}`, headed: true as const, columns: [{ label: 'Objekt' }, ...table.columns.map((c) => wide(c.label))],
        groups: [{ head: null, rows: table.rows.map((r) => [r.name, ...r.cells.map(joined)]), foot: ['Zusammen', ...table.foot.map(joined)] }], ...(cut === '' ? {} : { notes: [cut] }),
      }] : []),
      ...(v.blocks.length > 0 ? v.blocks.flatMap((b) => [overview(b, b.name, 'Zeitraum', b.notes, true), ...categories(b, b.name)]) : categories(v.all, place)),
    ],
  }
}
