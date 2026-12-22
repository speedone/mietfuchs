// „Kosten im Überblick und zum Vorjahr“ über mehrere Objekte (#1145), als reine Regel. Der Vergleich je Kostenart ist der der Seite
// Kosten (costComparison.ts, costPeriods.ts), der Anteil von Mietern und Vermieter kommt aus der Abrechnung (`settlementTotals`).
// Jedes Objekt zählt in seinem eigenen Abrechnungszeitraum; addiert wird nur, was je Objekt dasteht.
import { previousPeriod, periodLabel, periodMonths } from '../../shared/period.ts'
import { settlementTotals } from '../../shared/settlementTotals.ts'
import { isMaintenanceCategory } from '../../shared/works.ts'
import { csvField, euro, textField } from '../../shared/csv.ts'
import { fmtDate, fmtEuro } from './api'
import { changeText, compareCosts, NOTABLE_CHANGE_PCT, type ComparedCategory, type CostComparison } from './costComparison'
import { periodCosts, type PlantPeriods } from './costPeriods'
import { overallLabel } from './costsByUnitView'
import { ownershipNotes, ownershipSummary } from './ownershipNote'
import type { PrintList } from './printList'
import { costTest, type GroupingId, type ReportFilter } from './reportFilter'
import { amount, NO_AMOUNT, printTable, reportTable, type ReportCell, type ReportColumn, type ReportTable } from './reportList'
import { carryParts } from './settlementOverview'
import { namesText } from './tenantResultsView'
import { undistributedOf } from './undistributed'
import type { BillingPeriod, CostItem, PeriodRules, Settlement } from './types'

export const COSTS_OVERVIEW_TITLE = 'Kosten im Überblick und zum Vorjahr'
export const COSTS_OVERVIEW_NOTE = 'Die Kostenarten zählen die erfassten Kostenpositionen von heute, wie die Seite Kosten. „Auf Mieter umgelegt“ und „Vermieteranteil“ kommen aus der Abrechnung, nach dem Abschluss aus ihrem abgeschlossenen Stand.'

export type CostsPart = {
  id: string; name: string; rules: PeriodRules; period: BillingPeriod
  items: readonly Pick<CostItem, 'period' | 'heatingPlantId' | 'category' | 'amountCents'>[]
  settlement: Settlement
  plants: readonly PlantPeriods[]
  archivedOn: string | null; ownedFrom: string | null
  // Zeiträume, die im selben Jahr beginnen und nicht gezeigt sind (nach einer Umstellung)
  otherPeriods: readonly string[]
}
export type CostsLine = {
  part: CostsPart
  label: string
  previousLabel: string
  comparison: CostComparison
  // Aus der Abrechnung; `null` ohne Kosten im Zeitraum oder mit einem Filter nach Kosten
  tenantsCents: number | null
  landlordCents: number | null
  notes: string[]
  // Der Teil davon, den kein Satz über alle Objekte zusammenfasst
  details: string[]
}
export type CostsBlock = { id: string; name: string; table: ReportTable | null; sum: string; notes: string[] }
export type CostsOverview = {
  several: boolean
  narrowed: boolean
  lines: CostsLine[]
  // Alle Objekte zusammen je Kostenart; `null` ohne Kosten
  total: ReportTable | null
  totalLines: ComparedCategory[]
  labels: { previous: string; current: string }
  shares: ReportTable
  blocks: CostsBlock[]
  notable: string | null
  notes: string[]
  hidden: string | null
  chart: { categories: string[]; series: { key: string; label: string; values: (number | null)[] }[] } | null
  empty: boolean
}

// Ab so vielen Kostenarten sind die Balken nicht mehr zu lesen; die Tabelle nennt alle
const CHART_UP_TO = 12
const plain = (parts: ReturnType<typeof carryParts>): string => parts.map((p) => (typeof p === 'string' ? p : p.text)).join('')
const sumMaps = (maps: readonly ReadonlyMap<string, number>[]): Map<string, number> => {
  const out = new Map<string, number>()
  for (const m of maps) for (const [k, v] of m) out.set(k, (out.get(k) ?? 0) + v)
  return out
}

export function costsOverviewView(parts: readonly CostsPart[], filter: ReportFilter, grouping: GroupingId, several: boolean, year: number, today: string): CostsOverview {
  const test = costTest(filter)
  const keep = (category: string): boolean => !test || test({ category, maintenance: isMaintenanceCategory(category) })
  const full = parts.map((part) => {
    const before = previousPeriod(part.rules, part.period)
    const periods = periodCosts(part.items, part.rules, part.plants)
    const own = periods.find((p) => p.key === part.period.key)
    const currentMap = own?.byCategory ?? new Map<string, number>()
    const previousMap = periods.find((p) => p.key === before.key)?.byCategory ?? new Map<string, number>()
    const comparison = compareCosts(currentMap, previousMap, keep)
    const totals = settlementTotals(part.settlement)
    const separate = own?.separateCents ?? 0
    const label = periodLabel(part.period)
    const months = [periodMonths(before).length, periodMonths(part.period).length]
    const undistributed = undistributedOf(part.settlement)
    const shares = !test && comparison.hasCosts
    // Über mehrere Objekte zusammengefasst (`notes` unten); `details` gelten nur für dieses eine
    const common = [
      ...(!comparison.hasCosts ? [`Für ${label} sind noch keine Kosten erfasst.`] : !comparison.hasPrevious ? [`Für ${periodLabel(before)} sind keine Kosten erfasst, es gibt keinen Vergleich.`] : []),
      ...(part.period.to >= today && comparison.hasCosts ? [`Der Zeitraum ${label} läuft noch; es können Kosten fehlen.`] : []),
      ...(part.archivedOn !== null ? [`Archiviert seit ${fmtDate(part.archivedOn)}.`] : []),
    ]
    const details = [
      ...(comparison.hasCosts && comparison.hasPrevious && months[0] !== months[1] ? [`Verschieden lange Zeiträume: ${periodLabel(before)} mit ${months[0]} Monaten, ${label} mit ${months[1]}.`] : []),
      ...(shares && totals.carryCents !== 0 ? [`Die Abrechnung verteilt ${fmtEuro(totals.totalCents)}, nicht die ${fmtEuro(totals.invoicesCents)} der Rechnungen: ${plain(carryParts(totals))}.`] : []),
      ...(shares && separate > 0 ? [`Darin ${fmtEuro(separate)} Heizkosten mit eigener Heizkostenabrechnung; sie stehen in keinem der beiden Anteile.`] : []),
      ...(shares && undistributed ? [`${fmtEuro(undistributed.cents)} sind wegen eines Fehlers der Abrechnung nicht verteilt und stehen beim Vermieter.`] : []),
      ...(part.otherPeriods.length > 0 ? [`Im Jahr ${year} beginnt noch ein Abrechnungszeitraum (${part.otherPeriods.join(', ')}); er ist hier nicht enthalten.`] : []),
    ]
    const line: CostsLine = { part, label, previousLabel: periodLabel(before), comparison, details, notes: [...common, ...details], tenantsCents: shares ? totals.tenantsCents : null, landlordCents: shares ? totals.landlordCents : null }
    const gone = compareCosts(currentMap, previousMap).currentCents - comparison.currentCents
    return { line, currentMap, previousMap, gone, before }
  })
  const lines = full.map((f) => f.line)
  // Ein Objekt ohne Kosten im Jahr zählt nicht mit, auch nicht mit seinem Vorjahr: Sonst sähe die Summe nach einer Ersparnis aus
  const counted = full.filter((f) => f.line.comparison.hasCosts)
  const comparable = counted.every((f) => f.line.comparison.hasPrevious)
  const any = counted.some((f) => f.line.comparison.hasPrevious)
  const all = compareCosts(sumMaps(counted.map((f) => f.currentMap)), sumMaps(counted.map((f) => f.previousMap)), keep)
  const names = <T extends keyof CostsLine>(key: T): string => { const set = new Set(lines.map((l) => l[key] as string)); return set.size === 1 ? [...set][0] ?? '' : '' }
  const labels = { previous: names('previousLabel') || 'Vorjahr', current: names('label') || `Beginn ${year}` }

  const columns = (previous: string, current: string, withPrevious: boolean, withChange: boolean): ReportColumn<ComparedCategory>[] => [
    { label: 'Kostenart', lines: (c) => [c.category] },
    { label: previous, num: true, lines: (c) => [withPrevious && c.previousCents !== 0 ? fmtEuro(c.previousCents) : ''] },
    { label: current, num: true, lines: (c) => [c.currentCents !== 0 ? fmtEuro(c.currentCents) : ''] },
    { label: 'Veränderung', num: true, wraps: true, lines: (c) => (withPrevious && withChange ? [c.change, c.notable ? 'auffällig' : ''] : []) },
  ]
  const categories = (label: string, c: CostComparison, previous: string, current: string, withChange: boolean): ReportTable =>
    reportTable(label, columns(previous, current, c.hasPrevious, withChange), c.lines, (l) => l.category, [
      ['Summe'], [amount(c.hasPrevious ? c.previousCents : null)], [fmtEuro(c.currentCents)], [c.hasPrevious && withChange ? changeText(c.previousCents, c.currentCents) || NO_AMOUNT : NO_AMOUNT],
    ])
  const tableOf = (l: CostsLine): ReportTable | null => (l.comparison.lines.length > 0 ? categories(`Kosten je Kostenart: ${l.part.name}`, l.comparison, l.previousLabel, l.label, true) : null)

  const state = (l: CostsLine): string => (l.part.settlement.closed ? 'abgeschlossen' : 'Entwurf')
  const shareSum = (key: 'tenantsCents' | 'landlordCents'): string => { const known = lines.flatMap((l) => l[key] ?? []); return amount(known.length > 0 ? known.reduce((a, b) => a + b, 0) : null) }
  const shareColumns: ReportColumn<CostsLine>[] = [
    several ? { label: 'Objekt', lines: (l) => [l.part.name, l.part.archivedOn !== null ? 'archiviert' : ''] } : { label: 'Zeitraum', lines: (l) => [l.label] },
    ...(several ? [
      { label: 'Zeitraum', lines: (l: CostsLine) => [l.label] },
      { label: 'Vorjahr', num: true as const, lines: (l: CostsLine) => [amount(l.comparison.hasCosts && l.comparison.hasPrevious ? l.comparison.previousCents : null)] },
      { label: 'Kosten', num: true as const, lines: (l: CostsLine) => [amount(l.comparison.hasCosts ? l.comparison.currentCents : null)] },
      { label: 'Veränderung', num: true as const, lines: (l: CostsLine) => [l.comparison.hasCosts && l.comparison.hasPrevious ? changeText(l.comparison.previousCents, l.comparison.currentCents) : ''] },
    ] : []),
    ...(test ? [] : [
      { label: 'Auf Mieter umgelegt', num: true as const, lines: (l: CostsLine) => [amount(l.tenantsCents)] },
      { label: 'Vermieteranteil', num: true as const, lines: (l: CostsLine) => [amount(l.landlordCents)] },
    ]),
    { label: 'Abrechnung', lines: (l) => [state(l)] },
  ]
  const shareFoot: ReportCell[] | null = !several ? null : [
    [overallLabel(lines.length)], [''], [amount(any ? all.previousCents : null)], [amount(all.hasCosts ? all.currentCents : null)], [any && comparable ? changeText(all.previousCents, all.currentCents) : NO_AMOUNT],
    ...(test ? [] : [[shareSum('tenantsCents')], [shareSum('landlordCents')]]), [''],
  ]
  const grouped = several && grouping === 'property'
  const notableText = (l: CostsLine): string => l.comparison.lines.filter((c) => c.notable).map((c) => `${c.category} (${c.change})`).join(', ')
  const blocks = grouped ? lines.filter((l) => !test || l.comparison.lines.length > 0).map((l): CostsBlock => ({
    id: l.part.id, name: l.part.name, table: tableOf(l), sum: l.comparison.hasCosts ? `${l.label}: ${fmtEuro(l.comparison.currentCents)}` : `${l.label}: keine Kosten`,
    notes: [...l.notes, ...ownershipNotes('Kosten', l.part.ownedFrom, spansOf(l))],
  })) : []
  const lacking = counted.filter((f) => !f.line.comparison.hasPrevious).map((f) => f.line.part.name)
  const without = full.filter((f) => !f.line.comparison.hasCosts).map((f) => f.line.part.name)
  const running = counted.filter((f) => f.line.part.period.to >= today).map((f) => f.line.part.name)
  const gone = full.reduce((a, f) => a + f.gone, 0)
  const single = lines[0]
  const notable = several ? lines.filter((l) => notableText(l) !== '').map((l) => l.part.name) : []
  const totalTable = !all.hasCosts || all.lines.length === 0 ? null : several ? categories('Kosten je Kostenart über alle Objekte', all, labels.previous, labels.current, comparable) : single ? tableOf(single) : null
  // Ohne Gruppen haben die Sätze je Objekt keinen anderen Ort
  const ownNotes = several && !grouped ? lines.flatMap((l) => l.details.map((n) => `${l.part.name}: ${n}`)) : []
  return {
    several, narrowed: test !== null, lines, labels, blocks, total: totalTable, totalLines: all.lines,
    shares: reportTable(several ? 'Summe je Objekt' : 'Anteil von Mietern und Vermieter', shareColumns, lines, (l) => l.part.id, shareFoot),
    notable: several
      ? notable.length > 0 ? `Kostenarten mit mindestens ${NOTABLE_CHANGE_PCT} % Veränderung zum Vorjahr gibt es in: ${namesText(notable)}.` : null
      : single && notableText(single) !== '' ? `Auffällige Veränderung (ab ${NOTABLE_CHANGE_PCT} %): ${notableText(single)}. Mieter fragen bei großen Sprüngen erfahrungsgemäß nach.` : null,
    notes: several ? [
      ...(without.length > 0 ? [`Noch keine Kosten erfasst und deshalb in keiner Summe, auch nicht mit dem Vorjahr: ${namesText(without)}.`] : []),
      ...(lacking.length > 0 && any ? [`Eine Veränderung über alle Objekte steht nicht da, weil das Vorjahr fehlt: ${namesText(lacking)}.`] : lacking.length > 0 ? ['Für das Vorjahr sind keine Kosten erfasst, es gibt keinen Vergleich.'] : []),
      ...(running.length > 0 ? [`Der Zeitraum läuft noch, es können Kosten fehlen: ${namesText(running)}.`] : []),
      ...ownNotes,
      ...ownershipSummary('Kosten', counted.map((f) => ({ name: f.line.part.name, ownedFrom: f.line.part.ownedFrom, spans: spansOf(f.line) })), grouped),
    ] : single ? [...single.notes, ...(single.comparison.hasCosts ? ownershipNotes('Kosten', single.part.ownedFrom, spansOf(single)) : [])] : [],
    hidden: !test ? null : `${gone !== 0 ? `Nicht enthalten: ${fmtEuro(gone)} anderer Kostenarten. ` : ''}Mit einem Filter nach Kosten gibt es keinen Anteil von Mietern und Vermieter; die Abrechnung rechnet ihn nur für alle Kosten zusammen.`,
    chart: all.lines.length === 0 || all.lines.length > CHART_UP_TO ? null : {
      categories: all.lines.map((l) => l.category),
      series: [
        ...(all.hasPrevious && comparable ? [{ key: 'previous', label: labels.previous, values: all.lines.map((l) => (l.previousCents === 0 ? null : l.previousCents)) }] : []),
        { key: 'current', label: labels.current, values: all.lines.map((l) => (l.currentCents === 0 ? null : l.currentCents)) },
      ],
    },
    empty: !lines.some((l) => l.comparison.lines.length > 0),
  }
}
// Der gezeigte Zeitraum, dazu der davor, wo er verglichen wird
function spansOf(l: CostsLine): { label: string; from: string; to: string }[] {
  const before = previousPeriod(l.part.rules, l.part.period)
  return [...(l.comparison.hasPrevious ? [{ label: l.previousLabel, from: before.from, to: before.to }] : []), { label: l.label, from: l.part.period.from, to: l.part.period.to }]
}

// ---------- Datei und Blatt ----------

// Die Kopfzeile fällt unter die Zusage der übrigen Dateien (docs/daten-backup.md)
export const COSTS_OVERVIEW_CSV_HEADER = 'Objekt;Zeitraum;Zeitraum davor;Art;Bezeichnung;Vorjahr (EUR);Betrag (EUR);Veränderung (EUR);Abrechnung'
export function costsOverviewCsv(v: Pick<CostsOverview, 'lines'>): string {
  const rows = v.lines.flatMap((l) => {
    const row = (art: string, name: string, previous: number | null, current: number | null): string => [
      textField(l.part.name), csvField(l.label), csvField(l.previousLabel), art, textField(name), previous === null ? '' : euro(previous), current === null ? '' : euro(current),
      previous === null || current === null ? '' : euro(current - previous), l.part.settlement.closed ? 'abgeschlossen' : 'Entwurf',
    ].join(';')
    return [
      ...l.comparison.lines.map((c) => row('Kostenart', c.category, l.comparison.hasPrevious ? c.previousCents : null, c.currentCents)),
      ...(l.tenantsCents !== null ? [row('Anteil', 'Auf Mieter umgelegt', null, l.tenantsCents)] : []),
      ...(l.landlordCents !== null ? [row('Anteil', 'Vermieteranteil', null, l.landlordCents)] : []),
    ]
  })
  return `\ufeff${[COSTS_OVERVIEW_CSV_HEADER, ...rows].join('\r\n')}\r\n`
}

export function costsOverviewPrint(v: CostsOverview, facts: PrintList['facts']): PrintList {
  return {
    title: COSTS_OVERVIEW_TITLE, facts, columns: [], rows: [],
    sections: [
      ...(v.total ? [printTable(v.total, v.several ? 'Je Kostenart über alle Objekte' : 'Je Kostenart')] : []),
      ...(v.several || !v.narrowed ? [printTable(v.shares, v.several ? 'Summe je Objekt' : 'Anteil von Mietern und Vermieter')] : []),
      ...v.blocks.flatMap((b) => (b.table ? [printTable(b.table, b.name, b.notes)] : [])),
    ],
    notes: [...(v.hidden !== null ? [v.hidden] : []), ...(v.notable !== null ? [v.notable] : []), ...v.notes, COSTS_OVERVIEW_NOTE],
  }
}
