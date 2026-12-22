// „Ergebnis je Mieter“ über mehrere Objekte (#1144): weglassen und neu addieren, nie neu rechnen. Was fehlt, steht mit Zahl da.
import { describe, expect, test } from 'vitest'
import { addSplit, hasResult, overviewOf, overviewPart, sumsOf } from '../../shared/tenantOverviewCsv.ts'
import type { OverviewRow, OverviewSplitSums, OverviewState } from '../../shared/tenantOverview.ts'
import type { UnitKind } from '../../shared/types.ts'
import { EMPTY_REPORT_FILTER, type GroupingId, type ReportFilter } from './reportFilter'
import { blockFoot, hiddenResultsText, resultsCsv, resultsPrint, resultsView, type ResultsPart } from './tenantResultsView'
import { announced, settledRow } from './testing/tenantOverview'

const plain = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ')
const filter = (patch: Partial<ReportFilter>): ReportFilter => ({ ...EMPTY_REPORT_FILTER, ...patch })
const Y2025 = { key: '2025-01', from: '2025-01-01', to: '2025-12-31', label: '2025' }
const MAY = { key: '2025-05', from: '2025-05-01', to: '2026-04-30', label: '2025/2026' }
const CLOSED: OverviewState = { kind: 'closed', closedAt: '2026-03-01T10:00:00.000Z' }
const SENT: OverviewState = { kind: 'sent', closedAt: '2026-03-01T10:00:00.000Z', sentAt: '2026-03-05' }
const unsettled: OverviewRow = { settled: false, tenancyId: 'p', tenantName: 'Pauschal Paula', unitName: 'DG', reasonCode: 'Pauschale', reason: 'Nebenkosten als Pauschale' }
const one = (id: string, name: string, rows: OverviewRow[], { period = Y2025 as typeof Y2025 | null, state = { kind: 'draft' } as OverviewState, kinds = {} as Record<string, UnitKind>, problems = [] as string[], raw = name } = {}): ResultsPart => ({
  id, name, parts: [overviewPart({ id, name: raw }, period, state, rows, { problems })], tenancies: new Map(rows.map((r) => [r.tenancyId, { kind: kinds[r.tenancyId] ?? 'wohnung', areaM2: 50 }])),
})

function random(seed: number) {
  let s = seed
  return (n: number): number => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n) }
}
const pick = <T,>(list: readonly T[], n: number): T => list[n] as T
function stock(seed: number): ResultsPart[] {
  const next = random(seed)
  return Array.from({ length: 1 + next(4) }, (_, p) => {
    const rows = Array.from({ length: next(6) }, (_x, i): OverviewRow => next(6) === 0 ? { ...unsettled, tenancyId: `${p}-${i}` } : settledRow({
      tenancyId: `${p}-${i}`, kind: next(3) === 0 ? 'heating' : 'operating', state: pick([{ kind: 'draft' }, CLOSED, SENT] as const, next(3)), caveat: pick([null, null, null, 'running', 'undistributed', 'errors'] as const, next(6)),
      costsCents: next(90000), prepaymentCents: next(90000), balanceCents: next(40000) - 20000,
    }))
    return one(`h${p}`, `Haus ${p}`, rows, { period: next(5) === 0 ? null : pick([Y2025, MAY], next(2)), kinds: Object.fromEntries(rows.map((r) => [r.tenancyId, pick(['wohnung', 'gewerbe'] as const, next(2))])) })
  })
}
const STOCKS = Array.from({ length: 80 }, (_, i) => stock(i + 1))
const GROUPINGS: GroupingId[] = ['none', 'property', 'status']
const FILTERS = [EMPTY_REPORT_FILTER, filter({ filters: ['result:credit'] }), filter({ filters: ['stage:sent', 'usage:gewerbe'] }), filter({ filters: ['usage:wohnung'], ranges: { area: { from: '60', to: '' } } })]
const zero = (): OverviewSplitSums => sumsOf([])

describe('Invarianten über zufällige Bestände', () => {
  test('ohne Filter dieselben Teile und Summen wie der Server', () => {
    for (const parts of STOCKS) {
      const v = resultsView(parts, EMPTY_REPORT_FILTER, 'property', 2025)
      const server = overviewOf('all', 2025, parts.flatMap((p) => p.parts))
      expect(v.total).toEqual(server.sums)
      expect(v.parts).toEqual(server.parts)
      expect(hiddenResultsText(v)).toBeNull()
    }
  })
  test('Gruppen, Übersichten und Objekte ergeben bei jeder Gruppierung und jedem Filter dieselbe Gesamtsumme; Gezeigtes und Nicht-Enthaltenes zusammen alles', () => {
    for (const parts of STOCKS) for (const f of FILTERS) for (const g of GROUPINGS) {
      const v = resultsView(parts, f, g, 2025)
      expect(v.blocks.reduce((s, b) => addSplit(s, b.sums), zero())).toEqual(v.total)
      expect(v.perProperty.reduce((s, p) => addSplit(s, p.sums), zero())).toEqual(v.total)
      const all = parts.flatMap((p) => p.parts.flatMap((x) => x.rows))
      expect(addSplit(v.total, v.hidden.sums)).toEqual(sumsOf(all))
      const shown = v.blocks.flatMap((b) => b.rows)
      expect(shown.length + v.hidden.sums.total.count + v.hidden.withoutResult).toBe(all.length)
      // Blatt und Datei zeigen dieselben Zeilen
      const csv = resultsCsv(v, new Map()).trimEnd().split('\r\n').slice(1)
      expect(csv.length).toBe(shown.length)
      const sheet = resultsPrint(v, [])
      expect((sheet.sections ?? []).filter((x) => x.columns === undefined).flatMap((x) => x.groups.flatMap((y) => y.rows)).length).toBe(shown.length)
    }
  })
  test('nichts ohne Ergebnis zählt', () => {
    for (const parts of STOCKS) expect(resultsView(parts, EMPTY_REPORT_FILTER, 'none', 2025).total.total.count).toBe(parts.flatMap((p) => p.parts.flatMap((x) => x.rows)).filter(hasResult).length)
  })
})

const A = one('a', 'Haus A', [announced({ tenancyId: 'a1', state: SENT, tenantName: 'Erika' }), settledRow({ tenancyId: 'a2', state: SENT, balanceCents: 8000, tenantName: 'Hans' })], { state: SENT, kinds: { a2: 'gewerbe' } })
const B = one('b', 'Haus B', [settledRow({ tenancyId: 'b1', tenantName: 'Olga', caveat: 'running', balanceCents: 48000 }), unsettled], { period: MAY })
const MAI = one('c', 'Haus Mai', [], { period: null })
const BAD = one('d', 'Ohne Namen', [], { problems: ['Abrechnung „“ (2025): kaputt'], raw: '' })

describe('was fehlt, steht da', () => {
  test('verschiedene Zeiträume, Objekte ohne Zeitraum, ohne Ergebnis oder nicht lesbar werden genannt und nie als 0 gezeigt', () => {
    const v = resultsView([A, B, MAI, BAD], EMPTY_REPORT_FILTER, 'property', 2025)
    expect(v.gaps).toEqual([
      'Die Abrechnungszeiträume sind verschieden: 2025 (Haus A), 2025/2026 (Haus B).',
      'Im Jahr 2025 beginnt kein Abrechnungszeitraum, deshalb keine Abrechnung: Haus Mai.',
      'Noch ohne Ergebnis und in keiner Summe: 1 Abrechnung (Haus B).',
      'Nicht vollständig lesbar, in den Summen fehlt etwas: Ohne Namen.',
    ])
    const [objects] = v.summaries
    expect(objects?.rows.map((r) => r.cells.map(plain))).toEqual([
      ['Haus A', '2', '1.200,00 €', '960,00 €', '80,00 €', '120,00 €', 'Nachzahlung 40,00 €'],
      ['Haus B', '-', '-', '-', '-', '-', '-'], ['Haus Mai', '-', '-', '-', '-', '-', '-'], ['Ohne Namen', '-', '-', '-', '-', '-', '-'],
    ])
    expect(plain(objects?.foot[0])).toBe('Summe über 4 Objekte')
    expect(v.blocks.map((b) => b.title)).toEqual(['Haus A', 'Haus B', 'Haus Mai', 'Ohne Namen'])
    expect(v.blocks[3]?.remarks).toEqual(['Nicht lesbar: Abrechnung „“ (2025): kaputt'])
  })
  test('ein Filter nennt, was er weglässt', () => {
    const v = resultsView([A, B], filter({ filters: ['result:credit'] }), 'property', 2025)
    expect(plain(hiddenResultsText(v))).toBe('Nicht enthalten: 1 Abrechnung (Guthaben 0,00 €, Nachzahlungen 120,00 €) und 2 Mietverhältnisse ohne Ergebnis.')
    expect(v.blocks.map((b) => b.title)).toEqual(['Haus A'])
    // auf dem Blatt ebenso
    expect(plain(resultsPrint(v, []).sections?.[0]?.notes?.[0])).toMatch(/^Nicht enthalten: 1 Abrechnung/)
  })
  test('ein Mietverhältnis, das es nicht mehr gibt, fällt mit einem Filter auf die Einheit weg und steht unter „Nicht enthalten“', () => {
    const v = resultsView([{ ...A, tenancies: new Map() }], filter({ filters: ['usage:wohnung'] }), 'none', 2025)
    expect(v.total.total.count).toBe(0)
    expect(plain(hiddenResultsText(v))).toContain('2 Abrechnungen')
  })
})

test('nach Stand gruppiert: Entwurf, abgeschlossen, versendet; jede Zeile nennt ihr Objekt', () => {
  const v = resultsView([A, B], EMPTY_REPORT_FILTER, 'status', 2025)
  expect(v.blocks.map((b) => b.title)).toEqual(['Entwurf', 'Versendet'])
  expect(v.blocks[1]?.rows.map((r) => r.unit)).toEqual(['Haus A · EG', 'Haus A · EG'])
  expect(v.summaries.map((s) => s.title)).toEqual(['Summe je Stand', 'Summe je Objekt'])
})

test('ein Objekt mit zwei Zeiträumen im Jahr: zwei Teile mit Zeitraum im Titel', () => {
  const v = resultsView([{ ...A, parts: [...A.parts, ...one('a', 'Haus A', [settledRow({ tenancyId: 'a1', balanceCents: 100 })], { period: MAY }).parts] }], EMPTY_REPORT_FILTER, 'none', 2025)
  expect(v.blocks.map((b) => b.title)).toEqual(['Haus A, 2025', 'Haus A, 2025/2026'])
})

test('Datei: eines Objekts wie vom Server, über mehrere mit dem Namen, den die Seite zeigt', () => {
  const single = resultsView([BAD], EMPTY_REPORT_FILTER, 'none', 2025)
  expect(resultsCsv(single, new Map()).split('\r\n')[1]).toMatch(/^;d;/)
  const both = resultsView([A, BAD], EMPTY_REPORT_FILTER, 'none', 2025)
  expect(resultsCsv(both, new Map()).split('\r\n')[3]).toMatch(/^Ohne Namen;d;/)
})

test('Blatt: Titel, Summen zuerst, Zeilen mit Zeitraum und Stand, Vorauszahlung in mehreren Zeilen', () => {
  const p = resultsPrint(resultsView([A], EMPTY_REPORT_FILTER, 'none', 2025), [{ label: 'Objekt', value: 'Haus A' }])
  expect(p.title).toBe('Ergebnis je Mieter 2025')
  const [sums, rows] = p.sections ?? []
  expect(sums?.groups[0]?.foot?.map(plain)).toEqual(['Summe', '2', '1.200,00 €', '960,00 €', '80,00 €', '120,00 €', 'Nachzahlung 40,00 €'])
  expect(rows?.title).toBe('Haus A · Zeitraum 01.01.2025 – 31.12.2025 · abgeschlossen am 01.03.2026, versendet am 05.03.2026')
  expect(rows?.groups[0]?.rows[0]?.map(plain)).toEqual(['Erika\nEG', '01.01.2025 – 31.12.2025', '600,00 €', '480,00 €', 'Nachzahlung 120,00 €', 'bisher 40,00 €\nneu 65,00 € ab Mai 2026\nErhöhung um 25,00 €'])
  expect(plain(rows?.groups[0]?.foot?.[0])).toBe('Summe (2 Abrechnungen)')
})

// ---------- Befunde der Durchsicht zu Teil 2 ----------

test('M2: Zeilen ohne Ergebnis haben in der Summenzeile Striche, nicht „0,00 €“ und „ausgeglichen“', () => {
  const v = resultsView([B], EMPTY_REPORT_FILTER, 'none', 2025)
  const [, rows] = resultsPrint(v, []).sections ?? []
  expect(rows?.groups[0]?.foot).toEqual(['Summe (0 Abrechnungen)', '', '-', '-', '-', ''])
  expect(blockFoot({ sums: v.total })).toEqual(['-', '-', '-'])
})
test('K1: was der Filter weglässt, steht einmal da; was er übrig lässt, ohne Ergebnis, weiter als Lücke', () => {
  expect(resultsView([A, B], filter({ filters: ['result:credit'] }), 'property', 2025).gaps.join(' ')).not.toContain('Noch ohne Ergebnis')
  expect(resultsView([A, B], filter({ filters: ['stage:draft'] }), 'property', 2025).gaps.join(' ')).toContain('Noch ohne Ergebnis und in keiner Summe: 1 Abrechnung (Haus B)')
})
test('K2: verschiedene Zeiträume zählen nur bei Objekten mit Mietverhältnissen', () => {
  const empty = one('e', 'Leer', [])
  expect(resultsView([B, empty], EMPTY_REPORT_FILTER, 'property', 2025).gaps.join(' ')).not.toContain('Abrechnungszeiträume sind verschieden')
})
test('S2: Objekte, die in der Datei nicht stehen, mit Namen', () => {
  expect(resultsView([A, B, MAI, BAD, one('e', 'Leer', [])], EMPTY_REPORT_FILTER, 'property', 2025).notInFile).toEqual(['Haus Mai', 'Leer'])
})
