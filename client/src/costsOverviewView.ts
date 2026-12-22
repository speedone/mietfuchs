// „Kosten im Überblick und zum Vorjahr“ über mehrere Objekte (#1145), als reine Regel. Der Vergleich je Kostenart ist der der Seite
// Kosten (costComparison.ts, costPeriods.ts), der Anteil von Mietern und Vermieter kommt aus der Abrechnung (`settlementTotals`).
// Jedes Objekt zählt in seinem eigenen Abrechnungszeitraum; addiert wird nur, was je Objekt dasteht.
import { previousPeriod, periodLabel, periodMismatch } from '../../shared/period.ts'
import { settlementTotals } from '../../shared/settlementTotals.ts'
import { isMaintenanceCategory } from '../../shared/works.ts'
import { csvField, euro, textField } from '../../shared/csv.ts'
import { fmtDate, fmtEuro } from './api'
import { compareCosts, heatingMismatchNotes, mismatchText, NOTABLE_CHANGE_PCT, sumChange, withoutChange, withoutHeatingChange, type ComparedCategory, type CostComparison } from './costComparison'
import { heatingMismatches, periodCosts, type PlantPeriods } from './costPeriods'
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

// Je Abrechnungszeitraum ein Teil: Nach einer Umstellung beginnen in einem Jahr zwei Zeiträume desselben Objekts (`id` doppelt)
export type CostsPart = {
  id: string; name: string; rules: PeriodRules; period: BillingPeriod
  items: readonly Pick<CostItem, 'period' | 'heatingPlantId' | 'category' | 'amountCents'>[]
  settlement: Settlement
  plants: readonly PlantPeriods[]
  archivedOn: string | null; ownedFrom: string | null
  // Zeiträume, die im selben Jahr beginnen und nicht gezeigt sind (nur mit dem Zeitraum der Seitenleiste)
  otherPeriods: readonly string[]
}
export type CostsLine = {
  key: string
  // Das Objekt, mit dem Zeitraum dahinter, wo zwei Zeiträume desselben Objekts dastehen
  title: string
  // Dasselbe in einer Aufzählung, wo ein Komma schon trennt
  listed: string
  part: CostsPart
  label: string
  previousLabel: string
  comparison: CostComparison
  // Zeitraum und Zeitraum davor sind vergleichbar (`periodMismatch`); sonst gibt es keine Veränderung
  even: boolean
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
  // Mehrere Objekte oder mehrere Zeiträume: Es gibt eine Summe und je Zeile einen eigenen Abschnitt
  multi: boolean
  totalTitle: string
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
  const multi = several || parts.length > 1
  const overall = several ? 'alle Objekte' : 'alle Zeiträume'
  const full = parts.map((part) => {
    const before = previousPeriod(part.rules, part.period)
    const periods = periodCosts(part.items, part.rules, part.plants)
    const own = periods.find((p) => p.key === part.period.key)
    const currentMap = own?.byCategory ?? new Map<string, number>()
    const previousMap = periods.find((p) => p.key === before.key)?.byCategory ?? new Map<string, number>()
    const mismatch = periodMismatch(before, part.period)
    const even = mismatch === null
    const compared = compareCosts(currentMap, previousMap, keep)
    // Vier Monate neben zwölf ergäben „-67 %“, ohne dass sich etwas geändert hat
    const comparison = even ? withoutHeatingChange(compared, heatingMismatches(part.items, part.period.key, before.key, part.rules, part.plants)) : withoutChange(compared)
    const totals = settlementTotals(part.settlement)
    const separate = own?.separateCents ?? 0
    const label = periodLabel(part.period)
    const undistributed = undistributedOf(part.settlement)
    const shares = !test && comparison.hasCosts
    const split = parts.filter((p) => p.id === part.id).length > 1
    const title = split ? `${part.name}, ${label}` : part.name
    const listed = split ? `${part.name} (${label})` : part.name
    // Die Kostenarten zählen heute, die Anteile den Abschluss: Was danach erfasst oder geändert wurde, steht nur in den einen
    const billed = (own?.totalCents ?? 0) - separate
    const facts = {
      length: comparison.hasCosts && comparison.hasPrevious && mismatch === 'length', startMonth: comparison.hasCosts && comparison.hasPrevious && mismatch === 'startMonth', heating: comparison.lines.some((l) => l.mismatch !== undefined), carry: shares && totals.carryCents !== 0, separate: shares && separate > 0,
      undistributed: shares && undistributed !== null, changed: shares && part.settlement.closed !== null && billed !== totals.invoicesCents,
    }
    // Über mehrere Objekte zusammengefasst (`notes` unten); `details` gelten nur für dieses eine
    const common = [
      ...(!comparison.hasCosts ? [`Für ${label} sind ${part.archivedOn === null ? 'noch ' : ''}keine Kosten erfasst.`] : !comparison.hasPrevious ? [`Für ${periodLabel(before)} sind keine Kosten erfasst, es gibt keinen Vergleich.`] : []),
      ...(part.period.to >= today && comparison.hasCosts ? [`Der Zeitraum ${label} läuft noch; es können Kosten fehlen.`] : []),
      ...(part.archivedOn !== null ? [`Archiviert seit ${fmtDate(part.archivedOn)}.`] : []),
    ]
    const details = [
      ...(facts.length || facts.startMonth ? [`Keine Veränderung in Prozent, weil ${mismatchText(before, part.period) ?? ''}.`] : []),
      ...heatingMismatchNotes(comparison, true),
      ...(facts.carry ? [`Die Abrechnung verteilt ${fmtEuro(totals.totalCents)}, nicht die ${fmtEuro(totals.invoicesCents)} der Rechnungen: ${plain(carryParts(totals))}.`] : []),
      ...(facts.separate ? [`Darin ${fmtEuro(separate)} Heizkosten mit eigener Heizkostenabrechnung; sie stehen in keinem der beiden Anteile.`] : []),
      ...(shares && undistributed ? [`${fmtEuro(undistributed.cents)} sind wegen eines Fehlers der Abrechnung nicht verteilt und stehen beim Vermieter.`] : []),
      ...(facts.changed ? [`Nach dem Abschluss wurden Kosten geändert: Die Abrechnung ${label} enthält Rechnungen über ${fmtEuro(totals.invoicesCents)}, erfasst sind heute ${fmtEuro(billed)}. Die beiden Anteile gelten für den abgeschlossenen Stand.`] : []),
      ...(part.otherPeriods.length > 0 ? [`Im Jahr ${year} beginnt noch ein Abrechnungszeitraum (${part.otherPeriods.join(', ')}); er ist hier nicht enthalten. Wählen Sie ihn in der Seitenleiste.`] : []),
    ]
    const line: CostsLine = { key: `${part.id}|${part.period.key}`, title, listed, even, part, label, previousLabel: periodLabel(before), comparison, details, notes: [...common, ...details], tenantsCents: shares ? totals.tenantsCents : null, landlordCents: shares ? totals.landlordCents : null }
    const gone = compareCosts(currentMap, previousMap).currentCents - comparison.currentCents
    return { line, currentMap, previousMap, gone, facts, separate, undistributed: undistributed?.cents ?? 0 }
  })
  const lines = full.map((f) => f.line)
  // Ein Objekt ohne Kosten im Jahr zählt nicht mit, auch nicht mit seinem Vorjahr: Sonst sähe die Summe nach einer Ersparnis aus
  const counted = full.filter((f) => f.line.comparison.hasCosts)
  const comparable = counted.every((f) => f.line.comparison.hasPrevious && f.line.even)
  const any = counted.some((f) => f.line.comparison.hasPrevious)
  // Nach einer Umstellung ist der kurze Zeitraum zugleich gewählt und „davor“ des nächsten; über alle zusammen zählten seine Kosten
  // auf beiden Seiten. Dann gibt es keine Summe für davor, die Zeilen behalten ihre.
  const doubled = counted.filter((f) => counted.some((g) => g.line.part.id === f.line.part.id && g.line.part.period.key === previousPeriod(f.line.part.rules, f.line.part.period).key))
  const summed = any && doubled.length === 0
  const all = withoutHeatingChange(compareCosts(sumMaps(counted.map((f) => f.currentMap)), summed ? sumMaps(counted.map((f) => f.previousMap)) : new Map<string, number>(), keep),
    new Map(counted.flatMap((f) => f.line.comparison.lines.flatMap((l) => (l.mismatch === undefined ? [] : [[l.category, l.mismatch] as const])))))
  const names = <T extends keyof CostsLine>(key: T): string => { const set = new Set(lines.map((l) => l[key] as string)); return set.size === 1 ? [...set][0] ?? '' : '' }
  const labels = { previous: names('previousLabel') || 'Zeitraum davor', current: names('label') || `Zeitraum mit Beginn ${year}` }

  const columns = (previous: string, current: string, withPrevious: boolean, withChange: boolean): ReportColumn<ComparedCategory>[] => [
    { label: 'Kostenart', lines: (c) => [c.category] },
    { label: previous, num: true, lines: (c) => [withPrevious && c.previousCents !== 0 ? fmtEuro(c.previousCents) : ''] },
    { label: current, num: true, lines: (c) => [c.currentCents !== 0 ? fmtEuro(c.currentCents) : ''] },
    { label: 'Veränderung', num: true, wraps: true, lines: (c) => (withPrevious && withChange ? [c.change, c.notable ? 'auffällig' : ''] : []) },
  ]
  const categories = (label: string, c: CostComparison, previous: string, current: string, withChange: boolean): ReportTable =>
    reportTable(label, columns(previous, current, c.hasPrevious, withChange), c.lines, (l) => l.category, [
      ['Summe'], [amount(c.hasPrevious ? c.previousCents : null)], [fmtEuro(c.currentCents)], [c.hasPrevious && withChange ? sumChange(c) || NO_AMOUNT : NO_AMOUNT],
    ])
  const tableOf = (l: CostsLine): ReportTable | null => (l.comparison.lines.length > 0 ? categories(`Kosten je Kostenart: ${l.title}`, l.comparison, l.previousLabel, l.label, l.even) : null)

  // Ein archiviertes Objekt ohne Kosten bekommt keine Abrechnung mehr, also auch keinen „Entwurf“
  const state = (l: CostsLine): string => (l.part.settlement.closed ? 'abgeschlossen' : l.part.archivedOn !== null && !l.comparison.hasCosts ? '' : 'Entwurf')
  const shareSum = (key: 'tenantsCents' | 'landlordCents'): string => { const known = lines.flatMap((l) => l[key] ?? []); return amount(known.length > 0 ? known.reduce((a, b) => a + b, 0) : null) }
  const shareColumns: ReportColumn<CostsLine>[] = [
    several ? { label: 'Objekt', lines: (l) => [l.part.name, l.part.archivedOn !== null ? 'archiviert' : ''] } : { label: 'Zeitraum', lines: (l) => [l.label] },
    ...(several ? [{ label: 'Zeitraum', lines: (l: CostsLine) => [l.label] }] : []),
    ...(multi ? [
      { label: names('previousLabel') ? 'Vorjahr' : 'Zeitraum davor', num: true as const, lines: (l: CostsLine) => [amount(l.comparison.hasCosts && l.comparison.hasPrevious ? l.comparison.previousCents : null)] },
      { label: 'Kosten', num: true as const, lines: (l: CostsLine) => [amount(l.comparison.hasCosts ? l.comparison.currentCents : null)] },
      { label: 'Veränderung', num: true as const, lines: (l: CostsLine) => [l.comparison.hasCosts && l.comparison.hasPrevious && l.even ? sumChange(l.comparison) : ''] },
    ] : []),
    ...(test ? [] : [
      { label: 'Auf Mieter umgelegt', num: true as const, lines: (l: CostsLine) => [amount(l.tenantsCents)] },
      { label: 'Vermieteranteil', num: true as const, lines: (l: CostsLine) => [amount(l.landlordCents)] },
    ]),
    { label: 'Abrechnung', lines: (l) => [state(l)] },
  ]
  const shareFoot: ReportCell[] | null = !multi ? null : [
    ...(several ? [[overallLabel(new Set(parts.map((p) => p.id)).size)], ['']] : [['Summe']]), [amount(summed ? all.previousCents : null)], [amount(all.hasCosts ? all.currentCents : null)], [summed && comparable ? sumChange(all) || NO_AMOUNT : NO_AMOUNT],
    ...(test ? [] : [[shareSum('tenantsCents')], [shareSum('landlordCents')]]), [''],
  ]
  const grouped = several ? grouping === 'property' : multi
  const notableText = (l: CostsLine): string => l.comparison.lines.filter((c) => c.notable).map((c) => `${c.category} (${c.change})`).join(', ')
  const blocks = grouped ? lines.filter((l) => !test || l.comparison.lines.length > 0).map((l): CostsBlock => ({
    id: l.key, name: l.title, table: tableOf(l), sum: l.title !== l.part.name && l.comparison.hasCosts ? fmtEuro(l.comparison.currentCents) : l.comparison.hasCosts ? `${l.label}: ${fmtEuro(l.comparison.currentCents)}` : `${l.label}: keine Kosten`,
    notes: [...l.notes, ...ownershipNotes('Kosten', l.part.ownedFrom, spansOf(l))],
  })) : []
  const lacking = counted.filter((f) => !f.line.comparison.hasPrevious).map((f) => f.line.listed)
  const none = full.filter((f) => !f.line.comparison.hasCosts)
  const without = none.filter((f) => f.line.part.archivedOn === null).map((f) => f.line.listed)
  const archived = none.flatMap((f) => (f.line.part.archivedOn !== null ? [`${f.line.part.name} (${fmtDate(f.line.part.archivedOn)})`] : []))
  const having = (key: keyof (typeof full)[number]['facts']) => full.filter((f) => f.facts[key])
  const titles = (list: typeof full): string => namesText(list.map((f) => f.line.listed))
  const uneven = having('length')
  const shifted = having('startMonth')
  const heating = having('heating')
  const separate = having('separate')
  const undistributed = having('undistributed')
  const running = counted.filter((f) => f.line.part.period.to >= today).map((f) => f.line.listed)
  const gone = full.reduce((a, f) => a + f.gone, 0)
  const single = lines[0]
  const notable = multi ? lines.filter((l) => notableText(l) !== '').map((l) => l.listed) : []
  const totalTitle = multi ? `Kosten je Kostenart über ${overall}` : 'Kosten je Kostenart'
  const totalTable = !all.hasCosts || all.lines.length === 0 ? null : multi ? categories(totalTitle, all, labels.previous, labels.current, comparable) : single ? tableOf(single) : null
  // Ohne Gruppen haben die Sätze je Objekt keinen anderen Ort
  const ownNotes = multi && !grouped ? lines.flatMap((l) => l.details.map((n) => `${l.title}: ${n}`)) : []
  // Mit Gruppen stehen die Beträge je Objekt in seinem Abschnitt, der zugeklappt sein kann; bei der Summe steht, wen es betrifft
  const summaries = !grouped ? [] : [
    ...(having('carry').length > 0 ? [`Mit Übertrag aus einem anderen Zeitraum, die beiden Anteile ergeben deshalb nicht die Kosten: ${titles(having('carry'))}.`] : []),
    ...(separate.length > 0 ? [`Darin ${fmtEuro(separate.reduce((a, f) => a + f.separate, 0))} Heizkosten mit eigener Heizkostenabrechnung, in keinem der beiden Anteile: ${titles(separate)}.`] : []),
    ...(undistributed.length > 0 ? [`Wegen eines Fehlers der Abrechnung nicht verteilt und beim Vermieter: ${fmtEuro(undistributed.reduce((a, f) => a + f.undistributed, 0))} (${titles(undistributed)}).`] : []),
    ...(having('changed').length > 0 ? [`Nach dem Abschluss wurden Kosten geändert, die beiden Anteile gelten für den abgeschlossenen Stand: ${titles(having('changed'))}.`] : []),
  ]
  return {
    several, multi, totalTitle, narrowed: test !== null, lines, labels, blocks, total: totalTable, totalLines: all.lines,
    shares: reportTable(several ? 'Summe je Objekt' : multi ? 'Summe je Zeitraum' : 'Anteil von Mietern und Vermieter', shareColumns, lines, (l) => l.key, shareFoot),
    notable: multi
      ? notable.length > 0 ? `Kostenarten mit mindestens ${NOTABLE_CHANGE_PCT} % Veränderung zum Vorjahr gibt es in: ${namesText(notable)}.` : null
      : single && notableText(single) !== '' ? `Auffällige Veränderung (ab ${NOTABLE_CHANGE_PCT} %): ${notableText(single)}. Mieter fragen bei großen Sprüngen erfahrungsgemäß nach.` : null,
    notes: multi ? [
      ...(without.length > 0 ? [`Noch keine Kosten erfasst und deshalb in keiner Summe, auch nicht mit dem Vorjahr: ${namesText(without)}.`] : []),
      ...(archived.length > 0 ? [`Archiviert und ohne Kosten im Zeitraum, deshalb in keiner Summe: ${namesText(archived)}.`] : []),
      ...(lacking.length > 0 && any ? [`Eine Veränderung über ${overall} steht nicht da, weil das Vorjahr fehlt: ${namesText(lacking)}.`] : lacking.length > 0 ? ['Für das Vorjahr sind keine Kosten erfasst, es gibt keinen Vergleich.'] : []),
      ...(doubled.length > 0 ? [`Eine Summe für den Zeitraum davor steht nicht da, weil er zum Teil schon im gewählten Jahr zählt: ${namesText([...new Set(doubled.map((f) => f.line.part.name))])}.`] : []),
      ...(uneven.length > 0 ? [`Eine Veränderung über ${overall} steht nicht da, weil Zeitraum und Zeitraum davor verschieden lang sind: ${titles(uneven)}.`] : []),
      ...(shifted.length > 0 ? [`Eine Veränderung über ${overall} steht nicht da, weil Zeitraum und Zeitraum davor nicht im selben Monat beginnen: ${titles(shifted)}.`] : []),
      ...(heating.length > 0 && comparable && summed ? [`Eine Veränderung über ${overall} steht bei den Heizkosten und in der Summe nicht da, weil die Heizperioden nicht zusammenpassen: ${titles(heating)}.`] : []),
      ...(running.length > 0 ? [`Der Zeitraum läuft noch, es können Kosten fehlen: ${namesText(running)}.`] : []),
      ...summaries,
      ...ownNotes,
      ...ownershipSummary('Kosten', [...new Map(counted.map((f) => [f.line.part.id, f.line.part])).values()].map((p) => ({ name: p.name, ownedFrom: p.ownedFrom, spans: counted.flatMap((f) => (f.line.part.id === p.id ? spansOf(f.line) : [])) })), grouped),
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
    const row = (art: string, name: string, previous: number | null, current: number | null, comparable = l.even): string => [
      textField(l.part.name), csvField(l.label), csvField(l.previousLabel), art, textField(name), previous === null ? '' : euro(previous), current === null ? '' : euro(current),
      previous === null || current === null || !comparable ? '' : euro(current - previous), l.part.settlement.closed ? 'abgeschlossen' : 'Entwurf',
    ].join(';')
    return [
      ...l.comparison.lines.map((c) => row('Kostenart', c.category, l.comparison.hasPrevious ? c.previousCents : null, c.currentCents, l.even && c.mismatch === undefined)),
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
      ...(v.total ? [printTable(v.total, v.totalTitle.replace(/^Kosten je/, 'Je'))] : []),
      ...(v.multi || !v.narrowed ? [printTable(v.shares, v.shares.label)] : []),
      ...v.blocks.flatMap((b) => (b.table ? [printTable(b.table, b.name, b.notes)] : [])),
    ],
    notes: [...(v.hidden !== null ? [v.hidden] : []), ...(v.notable !== null ? [v.notable] : []), ...v.notes, COSTS_OVERVIEW_NOTE],
  }
}
