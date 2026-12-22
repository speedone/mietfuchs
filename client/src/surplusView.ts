// „Überschuss je Objekt über die Jahre“ (#1100, #1144): was der Bericht aus der Antwort von `GET /api/tax/overview/years` macht, ohne
// DOM (surplusView.test.ts). Die Antwort enthält immer alle Objekte; hier werden Objekte und Jahre ausgewählt und Cent addiert
// (shared/surplusYears.ts, dieselben Zeilen wie in der Datei), nie neu gerechnet.
import { namesText } from './tenantResultsView'
import { fmtEuro } from './api'
import { addSurplus, elsewhereText, percentText, SURPLUS_NOTE, surplusRows, type SurplusProperty, type SurplusRow, type SurplusSums, type SurplusYears } from '../../shared/surplusYears.ts'
import type { ChartSeries } from './components/Chart'
import type { PrintColumn, PrintList, PrintSection } from './printList'
import { archiveGapText, inRange, spanText, type YearRange } from './reportFilter'

export const SURPLUS_PATH = '/api/tax/overview/years'
export const SURPLUS_TITLE = 'Überschuss je Objekt über die Jahre'

// „+1.234,00 €“, „-56,00 €“; 0 ohne Vorzeichen
export const signedEuro = (cents: number): string => (cents > 0 ? `+${fmtEuro(cents)}` : fmtEuro(cents))

// Die Zeile mit ihren Texten: Veränderung als Betrag und Prozent (je eine Zeile in der Zelle) und Hinweis (`note`)
export type SurplusViewRow = SurplusRow & { changeAmount: string; changePercent: string; note: string }
const elsewhereNote = (s: SurplusSums, names: readonly string[] = []): string[] => (s.rentElsewhereCents ? [`${elsewhereText(names)}.`] : [])
function viewRow(r: SurplusRow): SurplusViewRow {
  if (!r.ok) return { ...r, changeAmount: '', changePercent: '', note: `Nicht berechnet: ${r.error}` }
  return {
    ...r, changeAmount: r.change ? signedEuro(r.change.cents) : '', changePercent: r.change ? percentText(r.change.percentTenths) : '',
    note: [...(r.failed.length > 0 ? [`Ohne ${r.failed.join(', ')}: dort nicht berechnet.`] : []), ...elsewhereNote(r.sums, r.elsewhere)].join(' '),
  }
}

// Die Jahre mit einer Zeile, für die Auswahl
export const surplusDataYears = (properties: readonly SurplusProperty[]): number[] => [...new Set(properties.flatMap((p) => p.cells.map((c) => c.year)))].sort((a, b) => a - b)

// Die Summe eines Objekts über die gezeigten Jahre; `sums` null, wenn sich keins rechnen ließ
export type SurplusSummary = { id: string; name: string; sums: SurplusSums | null; note: string }
// `gap`: welche Jahre nach der Archivierung fehlen, weil dort nichts war
export type SurplusBlock = { id: string; name: string; rows: SurplusViewRow[]; gap: string }
export type SurplusView = {
  several: boolean
  // Nach Objekt gruppiert: je Objekt ein Block und die Übersicht davor
  blocks: SurplusBlock[]
  perProperty: SurplusSummary[]
  total: SurplusSummary | null
  // Je Jahr: das Objekt oder die Summe der gewählten
  rows: SurplusViewRow[]
  // „2021 bis 2026“, was wirklich dasteht
  years: string
  // Gewählte Objekte ohne eine Zahl in diesen Jahren
  silent: string[]
  // Ein Objekt: der Satz zur Lücke nach der Archivierung
  gap: string
}

const failedYears = (rows: readonly SurplusRow[]): number[] => rows.flatMap((r) => (r.ok ? [] : [r.year]))
function summary(id: string, name: string, rows: readonly SurplusRow[], incomplete: readonly string[] = [], gap = ''): SurplusSummary {
  const sums = rows.flatMap((r) => (r.ok ? [r.sums] : []))
  const failed = failedYears(rows)
  const total = sums.length > 0 ? addSurplus(sums) : null
  const missing = [...(failed.length > 0 && incomplete.length === 0 ? [`Ohne ${failed.join(', ')}: nicht berechnet.`] : []), ...incomplete]
  return { id, name, sums: total, note: [...missing, ...(total ? elsewhereNote(total, [...new Set(rows.flatMap((r) => (r.ok ? r.elsewhere ?? [] : [])))]) : []), gap].filter((t) => t !== '').join(' ') }
}

export function surplusView(properties: readonly SurplusProperty[], range: YearRange | null, grouped: boolean): SurplusView {
  // Erst zusammenlegen und vergleichen, dann kürzen: So behält das erste gezeigte Jahr seine Veränderung
  const rowsOf = (list: readonly SurplusProperty[]): SurplusViewRow[] => surplusRows(list).filter((r) => inRange(r.year, range)).map(viewRow)
  const several = properties.length > 1
  const rows = rowsOf(properties)
  const each = properties.map((p): SurplusBlock => {
    const own = rowsOf([p])
    return { id: p.propertyId, name: p.name, rows: own, gap: archiveGapText(p.archivedOn, own.map((r) => r.year), range, 'Einnahmen und Werbungskosten') }
  })
  const blocks = several && grouped ? each.filter((b) => b.rows.length > 0) : []
  const only = several ? undefined : each[0]
  const broken = each.flatMap((b) => { const years = failedYears(b.rows); return years.length > 0 ? [`${b.name} (${years.join(', ')})`] : [] })
  const gaps = broken.length > 0 ? [`Ohne ${broken.join(', ')}: dort nicht berechnet.`] : []
  const [first, last] = [rows[0], rows.at(-1)]
  return {
    several, blocks, rows, gap: only?.gap ?? '',
    perProperty: blocks.map((b) => summary(b.id, b.name, b.rows, [], b.gap)),
    total: blocks.length > 0 ? summary('summe', `Summe über ${blocks.length} ${blocks.length === 1 ? 'Objekt' : 'Objekte'}`, rows, gaps) : null,
    years: first && last ? spanText({ from: first.year, to: last.year }) : '',
    silent: several ? each.filter((b) => b.rows.length === 0).map((b) => b.name) : [],
  }
}

// `short`: gekürzt für die Meldung zur Datei
export const silentText = (v: Pick<SurplusView, 'silent'>, range: YearRange | null, short = false): string | null =>
  (v.silent.length > 0 ? `Ohne Einnahmen und Werbungskosten${range ? ` ${spanText(range)}` : ''}: ${short ? namesText(v.silent) : v.silent.join(', ')}.` : null)

// Das Diagramm: je gezeigtem Jahr Einnahmen, Werbungskosten und Überschuss nebeneinander; Jahre mit Fehler fehlen darin
// (die Tabelle nennt sie).
export function surplusChartOf(rows: readonly SurplusRow[]): { categories: string[]; series: ChartSeries[] } {
  const ok = rows.flatMap((r) => (r.ok ? [r] : []))
  return {
    categories: ok.map((r) => String(r.year)),
    series: [
      { key: 'income', label: 'Einnahmen', values: ok.map((r) => r.sums.incomeCents) },
      { key: 'deductible', label: 'Werbungskosten', values: ok.map((r) => r.sums.deductibleCents) },
      { key: 'surplus', label: 'Überschuss', values: ok.map((r) => r.sums.surplusCents) },
    ],
  }
}

// ---------- Blatt ----------

const AMOUNTS = ['Einnahmen', 'Werbungskosten', 'Überschuss'] as const
export const surplusCells = (s: SurplusSums | null): string[] => (s ? [s.incomeCents, s.deductibleCents, s.surplusCents].map(fmtEuro) : AMOUNTS.map(() => '-'))
const amountColumns: PrintColumn[] = AMOUNTS.map((label) => ({ label, num: true }))

export function surplusPrint(v: SurplusView, place: string, range: YearRange | null, facts: PrintList['facts']): PrintList {
  const columns: PrintColumn[] = [{ label: 'Jahr' }, ...amountColumns, { label: 'Veränderung zum Vorjahr', num: true }, { label: 'Hinweis' }]
  // Der Titel steht im Tabellenkopf und damit auf jeder Seite
  const byYear = (name: string, rows: readonly SurplusViewRow[], notes: string[] = []): PrintSection => ({
    title: `${name} · Überschuss nach Anlage V je Kalenderjahr · ${v.years}`, headed: true, notes,
    groups: [{ head: null, rows: rows.map((r) => [String(r.year), ...surplusCells(r.ok ? r.sums : null), [r.changeAmount || '-', r.changePercent].filter(Boolean).join('\n'), r.note]) }],
  })
  const row = (s: SurplusSummary): string[] => [s.name, ...surplusCells(s.sums), s.note]
  const silent = silentText(v, range)
  return {
    title: SURPLUS_TITLE, facts, columns, rows: [],
    sections: [
      byYear(place, v.rows, [...(silent ? [silent] : []), ...(v.gap ? [v.gap] : []), SURPLUS_NOTE]),
      ...(v.total ? [{ title: `Summe je Objekt · ${v.years}`, headed: true as const, columns: [{ label: 'Objekt' }, ...amountColumns, { label: 'Hinweis' }], groups: [{ head: null, rows: v.perProperty.map(row), foot: row(v.total) }] }] : []),
      ...v.blocks.map((b) => byYear(b.name, b.rows, b.gap ? [b.gap] : [])),
    ],
  }
}

// Was in die Datei kommt: nach Objekt gruppiert je Objekt seine Zeilen (ohne Summe, wer die Spalte summiert, zählte sonst
// doppelt), sonst die Zeilen der Tabelle.
export const surplusFileBlocks = (v: SurplusView, place: string): { name: string; rows: readonly SurplusRow[] }[] => (v.blocks.length > 0 ? v.blocks : [{ name: place, rows: v.rows }])

export const SURPLUS_EMPTY = 'Noch kein Jahr mit Einnahmen oder Werbungskosten. Der Bericht füllt sich, sobald Mieten oder Kosten erfasst sind.'
// Ohne gewähltes Objekt (es gibt keins in der Seitenleiste) die Summe aller, sonst stünde nach dem Laden nichts da
export const surplusChosen = (data: SurplusYears, chosen: readonly { id: string }[], everything: boolean): SurplusProperty[] =>
  (everything ? data.properties : chosen.flatMap((c) => data.properties.filter((p) => p.propertyId === c.id)))
