// Ergebnisse der Abrechnungen über die Jahre (#1109): Texte, Zeilen und Diagramm aus der Antwort des Servers, ohne DOM.
import { expect, test } from 'vitest'
import type { ResultHistoryCell, ResultHistoryEntry, ResultHistoryPeriod, ResultHistoryReport } from '../../shared/resultHistory.ts'
import type { OverviewSums } from '../../shared/tenantOverview.ts'
import { cutYears, entryFacts, narrowResults, noticeLines, periodLines, printedNote, resultHistoryChart, resultHistoryPath, resultHistoryPrint, resultHistoryView, sumYears, tenantTable, type HistoryPart } from './resultHistoryView'
import { EMPTY_REPORT_FILTER, type ReportFilter, type UnitFacts } from './reportFilter'
import { resultHistoriesCsv } from '../../shared/resultHistoryCsv.ts'
import frozenRaw from './testing/periodCsv.json?raw'

const sums = (balanceCents: number, count = 1): OverviewSums => ({
  count, costsCents: 100000, prepaymentCents: 100000 + balanceCents, creditCents: Math.max(balanceCents, 0), backPaymentCents: Math.max(-balanceCents, 0), balanceCents,
})
const period = (year: number, balanceCents: number, more: Partial<ResultHistoryPeriod> = {}): ResultHistoryPeriod => ({
  key: `${year}-01`, label: String(year), from: `${year}-01-01`, to: `${year}-12-31`, state: { kind: 'closed', closedAt: `${year + 1}-02-01T09:00:00.000Z` },
  provisional: false, running: false, sums: { operating: sums(balanceCents), heating: sums(0, 0), total: sums(balanceCents) }, coverageTenths: 1000 + balanceCents / 100, problems: [], deviation: null, ...more,
})
const cell = (balanceCents: number | null, more: Partial<ResultHistoryCell> = {}): ResultHistoryCell => ({
  entries: [], unsettled: null, operatingCents: balanceCents, heatingCents: null, balanceCents, costsCents: balanceCents === null ? null : 100000, prepaymentCents: null,
  monthlyPrepaymentCents: 10000, monthlySource: 'letter', aboveMonthly: balanceCents !== null && balanceCents < -10000, ...more,
})

const report: ResultHistoryReport = {
  propertyId: 'p', propertyName: 'Haus', today: '2026-03-10',
  periods: [period(2023, -12000), period(2024, 3000), period(2025, 0, { state: { kind: 'draft' }, provisional: true, running: false, problems: ['Heizkostenabrechnung „Kessel“: Fehler'] })],
  tenants: [
    {
      tenancyId: 'a', tenantName: 'Anna', unitName: 'EG', notice: { fromKey: '2023-01', toKey: '2024-01', labels: ['2023', '2024'], basis: 'law', todaysSchedule: false },
      cells: [cell(-12000), cell(-15000, { operatingCents: -16000, heatingCents: 1000 }), cell(null, { entries: [{ kind: 'operating', plantName: null, periodLabel: '2025', state: { kind: 'draft' }, caveat: 'noCosts', costsCents: 0, prepaymentCents: 1, balanceCents: 1, adjustment: 'noLetter', beforeMonthlyCents: null }] })],
    },
    { tenancyId: 'c', tenantName: 'Carl', unitName: 'DG', notice: null, cells: [null, cell(null, { unsettled: { reasonCode: 'Pauschale', reason: 'Betriebskostenpauschale' } }), null] },
  ],
}

test('Pfad mit Objekt', () => {
  expect(resultHistoryPath('p1')).toBe('/api/result-history?property=p1')
})

test('je Zeitraum Stand, Summen in Worten und Deckung', () => {
  const lines = periodLines(report)
  expect(lines.map((l) => [l.label, l.stand, l.coverage])).toEqual([['2023', 'abgeschlossen', '88,0 %'], ['2024', 'abgeschlossen', '103,0 %'], ['2025', 'vorläufig', '100,0 %']])
  expect(lines[0]?.balance).toMatch(/^Nachzahlung 120,00\s€$/)
  expect(lines[1]?.balance).toMatch(/^Guthaben 30,00\s€$/)
  expect(lines[2]?.problems).toEqual(['Heizkostenabrechnung „Kessel“: Fehler'])
})

test('je Mieter: Ergebnis in Worten, Teile nur mit Heizkosten, Grund ohne Ergebnis, Lücke ein Strich', () => {
  const [anna, carl] = tenantTable(report).lines.map((l) => ({ cells: l.cells.flat() }))
  expect(anna?.cells[0]?.result).toMatch(/^Nachzahlung 120,00\s€$/)
  expect(anna?.cells[0]?.parts).toEqual([])
  expect(anna?.cells[0]?.above).toBe(true)
  expect(anna?.cells[1]?.parts.map((p) => p.replace(/\s/g, ' '))).toEqual(['Betriebskosten: Nachzahlung 160,00 €', 'Heizkosten: Guthaben 10,00 €'])
  expect(anna?.cells[2]?.result).toBe('noch keine Kosten erfasst')
  expect(carl?.cells[0]).toEqual({ result: '-', parts: [], note: '', above: false })
  expect(carl?.cells[1]?.result).toBe('Pauschale')
})

test('Hinweis nach § 560 Abs. 4 BGB: Tatsache und Norm, kein Rat', () => {
  const [n] = noticeLines(report)
  expect(n?.title).toBe('Anna (EG)')
  expect(n?.text).toContain('in 2 abgeschlossenen Abrechnungen in Folge (2023, 2024)')
  expect(n?.text).toContain('§ 560 Abs. 4 BGB')
  expect(n?.text).not.toMatch(/sollten|empfehlen|erhöhen Sie/i)
})

test('Diagramm: Nachzahlungen und Guthaben je Zeitraum mit Ergebnis', () => {
  const running = { ...report, periods: [...report.periods, period(2026, 0, { state: { kind: 'draft' }, provisional: true, running: true, sums: { operating: sums(0, 0), heating: sums(0, 0), total: sums(0, 0) } })] }
  expect(resultHistoryChart(running.periods)).toEqual({
    categories: ['2023', '2024', '2025'],
    series: [{ key: 'backPayment', label: 'Nachzahlungen', values: [12000, 0, 0] }, { key: 'credit', label: 'Guthaben', values: [0, 3000, 0] }],
  })
})

test('Druck: höchstens fünf Zeiträume, die jüngsten', () => {
  const many = { ...report, periods: [2019, 2020, 2021, 2022, 2023, 2024, 2025].map((y) => period(y, 0)), tenants: [{ ...(report.tenants[0] ?? expect.fail('kein Mieter')), cells: [2019, 2020, 2021, 2022, 2023, 2024, 2025].map((y) => cell(-y)) }] }
  const printed = tenantTable(many, 5)
  expect(printed.columns.map((c) => c.label)).toEqual(['2021', '2022', '2023', '2024', '2025'])
  expect(printed.lines[0]?.cells.map((c) => c[0]?.result.replace(/\s/g, ' '))).toEqual(['Nachzahlung 20,21 €', 'Nachzahlung 20,22 €', 'Nachzahlung 20,23 €', 'Nachzahlung 20,24 €', 'Nachzahlung 20,25 €'])
  expect([printedNote(5), printedNote(7)]).toEqual(['', expect.stringMatching(/^Im Druck die letzten fünf von 7 Zeiträumen/)])
})

test('Hinweis bei Gewerbe nach Vertrag ohne Norm; Rate aus der heutigen Staffel benannt (Durchsicht S1, S3)', () => {
  const contract = { ...report, tenants: [{ ...(report.tenants[0] ?? expect.fail('kein Mieter')), notice: { fromKey: '2023-01', toKey: '2024-01', labels: ['2023', '2024'], basis: 'contract' as const, todaysSchedule: true } }] }
  const [n] = noticeLines(contract)
  expect(n?.text).toContain('(laut heutiger Staffel)')
  expect(n?.text).toContain('richtet sich nach Ihrem Vertrag')
  expect(n?.text).not.toContain('§ 560')
  const today = { ...report, tenants: [{ ...(report.tenants[0] ?? expect.fail('kein Mieter')), cells: [cell(-12000, { monthlySource: 'today' })] }], periods: report.periods.slice(0, 1) }
  expect(tenantTable(today).lines[0]?.cells[0]?.[0]?.note.replace(/\s/g, ' ')).toBe('über einer Monatsvorauszahlung (100,00 € laut heutiger Staffel)')
})

test('Integrationsdurchsicht 0.28 (C1): ein Abschluss, von dem die heutige Rechnung abweicht, nennt es unter dem Zeitraum', () => {
  const deviation = 'Die heutige Rechnung ergäbe bei einem Mietverhältnis andere Beträge als dieser Abschluss; die Seite Abrechnung zeigt die Abweichung.'
  const lines = periodLines({ propertyId: 'p', propertyName: 'Haus', today: '2026-03-10', periods: [period(2024, -5000, { deviation }), period(2025, 3000)], tenants: [] })
  expect(lines[0]?.problems).toEqual([deviation])
  expect(lines[1]?.problems).toEqual([])
})

// ---------- Leiste (#1144) ----------

const filter = (patch: Partial<ReportFilter>): ReportFilter => ({ ...EMPTY_REPORT_FILTER, ...patch })
const plain = (t: string | undefined) => (t ?? '').replace(/\s/g, ' ')
const entry = (balanceCents: number, more: Partial<ResultHistoryEntry> = {}): ResultHistoryEntry => ({
  kind: 'operating', plantName: null, periodLabel: '', state: { kind: 'closed', closedAt: '2025-02-01T09:00:00.000Z' }, caveat: null, costsCents: 100000, prepaymentCents: 100000 + balanceCents, balanceCents, adjustment: 'noLetter', beforeMonthlyCents: null, ...more,
})
// Eine Zelle, deren Summen zu ihren Abrechnungen passen
const filled = (entries: ResultHistoryEntry[]): ResultHistoryCell => {
  const sum = (kind: string | null, value: (e: ResultHistoryEntry) => number) => { const list = entries.filter((e) => kind === null || e.kind === kind); return list.length > 0 ? list.reduce((a, e) => a + value(e), 0) : null }
  return cell(sum(null, (e) => e.balanceCents), { entries, operatingCents: sum('operating', (e) => e.balanceCents), heatingCents: sum('heating', (e) => e.balanceCents), costsCents: sum(null, (e) => e.costsCents), prepaymentCents: sum(null, (e) => e.prepaymentCents) })
}
const facts = (kind: UnitFacts['kind'], areaM2: number): UnitFacts => ({ kind, areaM2, free: false }) as UnitFacts
const tenant = (id: string, cells: (ResultHistoryCell | null)[], notice: ResultHistoryReport['tenants'][number]['notice'] = null) => ({ tenancyId: id, tenantName: id, unitName: 'EG', notice, cells })
const part = (name: string, tenants: ResultHistoryReport['tenants'], periods = [period(2023, 0), period(2024, 0)]): HistoryPart => {
  // Die Summen des Servers sind die der Zellen
  const base = { propertyId: name, propertyName: name, today: '2026-03-10', periods, tenants }
  return { id: name, name, ownedFrom: null, report: { ...narrowResults(base, () => true, null), tenants }, tenancies: new Map([['Anna', facts('wohnung', 60)], ['Laden', facts('gewerbe', 120)]]) }
}
const BOTH = [entry(-5000), entry(3000, { kind: 'heating', costsCents: 50000, prepaymentCents: 53000 })]
const HOUSE = part('Haus', [tenant('Anna', [filled([entry(-12000)]), filled(BOTH)]), tenant('Laden', [filled([entry(4000, { costsCents: 400000, prepaymentCents: 404000 })]), null])])

test('über Objekte: je Abrechnungsjahr addiert, die Deckung aus den addierten Beträgen und nicht als Mittel', () => {
  const small = part('Klein', [tenant('Anna', [filled([entry(-50000, { costsCents: 100000, prepaymentCents: 50000 })]), null])])
  const big = part('Groß', [tenant('Anna', [filled([entry(0, { costsCents: 900000, prepaymentCents: 900000 })]), null])])
  const v = resultHistoryView([small, big], EMPTY_REPORT_FILTER, { from: 2023, to: 2023 }, true)
  // Das Mittel aus 50 und 100 wäre 75 Prozent
  expect(v.periods.map((l) => [l.label, l.stand, plain(l.costs), l.coverage, plain(l.balance)])).toEqual([['2023', 'abgeschlossen', '10.000,00 €', '95,0 %', 'Nachzahlung 500,00 €']])
  expect(v.perProperty?.rows.map((r) => [r.name, r.cells[2]])).toEqual([['Klein', '50,0 %'], ['Groß', '100,0 %']])
  expect([v.perProperty?.foot.name, v.perProperty?.foot.cells[2]]).toEqual(['Summe über 2 Objekte', '95,0 %'])
  expect(v.blocks.map((b) => b.name)).toEqual(['Klein', 'Groß'])
  // Ohne Gruppen eine Tabelle, das Objekt vor der Wohnung
  expect(resultHistoryView([small, big], EMPTY_REPORT_FILTER, null, false).table.lines.map((l) => l.unit)).toEqual(['Klein · EG', 'Groß · EG'])
})

test('Filter Guthaben: nur die Abrechnung mit Guthaben bleibt in der Zelle, die Summe folgt ihr, der Rest ist gezählt', () => {
  const v = resultHistoryView([HOUSE], filter({ filters: ['result:credit'] }), null, false)
  expect(v.table.lines.map((l) => [l.name, ...l.cells.flat().map((c) => plain(c.result))])).toEqual([['Anna', '-', 'Guthaben 30,00 €'], ['Laden', 'Guthaben 40,00 €', '-']])
  expect(v.periods.map((l) => plain(l.balance))).toEqual(['Guthaben 40,00 €', 'Guthaben 30,00 €'])
  expect(v.gaps).toEqual(['Nicht enthalten: 2 Abrechnungen, die der Filter weglässt.'])
  // Nach Nutzungsart: 2024 hat der Laden keine Abrechnung
  const shop = resultHistoryView([HOUSE], filter({ filters: ['usage:gewerbe'] }), null, false)
  expect(shop.periods.map((l) => [plain(l.costs), l.coverage, plain(l.balance)])).toEqual([['4.000,00 €', '101,0 %', 'Guthaben 40,00 €'], ['-', '-', 'keine Abrechnung zu dieser Auswahl']])
  expect(resultHistoryView([HOUSE], filter({ filters: ['stage:sent'] }), null, false).empty).toBe(true)
})

test('gefiltert zählt der Stand nur Abrechnungen der Auswahl', () => {
  const draft = part('Hof', [tenant('Anna', [null, filled([entry(-1000)])])], [period(2023, 0), period(2024, 0, { state: { kind: 'draft' }, provisional: true })])
  const credit = resultHistoryView([HOUSE, draft], filter({ filters: ['usage:wohnung', 'result:backPayment'] }), null, true)
  expect(resultHistoryView([HOUSE, draft], EMPTY_REPORT_FILTER, null, true).periods.map((l) => l.stand)).toEqual(['abgeschlossen', '1 abgeschlossen, 1 vorläufig'])
  expect(credit.periods.map((l) => l.stand)).toEqual(['abgeschlossen', '1 abgeschlossen, 1 vorläufig'])
  const shop = resultHistoryView([HOUSE, { ...HOUSE, id: 'x', name: 'Zweites' }], filter({ filters: ['usage:gewerbe'] }), null, true)
  expect(shop.periods.map((l) => l.stand)).toEqual(['abgeschlossen', '-'])
  expect(shop.blocks[0]?.periods.map((l) => l.stand)).toEqual(['abgeschlossen', '-'])
  const mixed = resultHistoryView([HOUSE, draft], filter({ filters: ['result:credit'] }), null, true)
  expect(mixed.periods.map((l) => l.stand)).toEqual(['abgeschlossen', 'abgeschlossen'])
})

test('Eigentumsübergang: oben genannt, auf dem Blatt des Objekts und gezählt; die Summen bleiben', () => {
  const bought = { ...HOUSE, ownedFrom: '2024-01-01' }
  const text = 'Vor dem Eigentumsübergang am 01.01.2024 sind es die Ergebnisse des vorigen Eigentümers.'
  expect(resultHistoryView([bought], EMPTY_REPORT_FILTER, null, false)).toMatchObject({ gaps: [], remarks: [text] })
  expect(resultHistoryView([bought], EMPTY_REPORT_FILTER, null, false).periods).toEqual(resultHistoryView([HOUSE], EMPTY_REPORT_FILTER, null, false).periods)
  expect(resultHistoryView([bought], EMPTY_REPORT_FILTER, { from: 2024, to: 2024 }, false).remarks).toEqual([])
  const v = resultHistoryView([bought, { ...HOUSE, id: 'x', name: 'Zweites' }], EMPTY_REPORT_FILTER, null, true)
  expect(v).toMatchObject({ gaps: [], remarks: ['Vor dem Eigentumsübergang sind es die Ergebnisse des vorigen Eigentümers: Haus (01.01.2024).'] })
  expect(v.blocks.map((b) => [b.notes, b.hints])).toEqual([[[text], 1], [[], 0]])
  expect(resultHistoryPrint(v, 'Alle', []).sections?.find((s) => s.title?.startsWith('Haus · Summe je Zeitraum'))?.notes).toEqual([text])
  expect(resultHistoryView([{ ...HOUSE, ownedFrom: '2024-07-01' }], EMPTY_REPORT_FILTER, null, false).remarks[0]).toContain('Der Übergang fällt in den Zeitraum 2024.')
})

test('ein Zeitraum, der sich nicht lesen ließ, bleibt gefiltert genannt, mit Objekt', () => {
  const broken = part('Hof', [], [period(2023, 0, { problems: ['Der Einzug fehlt.'] })])
  const v = resultHistoryView([HOUSE, broken], filter({ filters: ['result:credit'] }), null, true)
  expect(v.periods[0]?.problems).toEqual(['Hof: Der Einzug fehlt.'])
  expect(v.perProperty?.rows[1]).toMatchObject({ name: 'Hof', note: 'Unvollständig 2023, Grund oben.' })
  expect(resultHistoryPrint(v, 'Alle', []).sections?.[0]?.notes?.[0]).toBe('2023: Hof: Der Einzug fehlt.')
})

test('Hinweis nach § 560: nur, wo sein jüngster Zeitraum gezeigt ist; über mehrere Objekte mit Objekt', () => {
  const notice = { fromKey: '2023-01', toKey: '2024-01', labels: ['2023', '2024'], basis: 'law' as const, todaysSchedule: false }
  const p = part('Haus', [tenant('Anna', [filled([entry(-20000)]), filled([entry(-20000)])], notice)])
  const titles = (range: { from: number; to: number } | null, parts = [p]) => resultHistoryView(parts, EMPTY_REPORT_FILTER, range, false).notices.map((n) => n.title)
  expect(titles(null)).toEqual(['Anna (EG)'])
  expect(titles({ from: 2023, to: 2023 })).toEqual([])
  expect(titles(null, [p, HOUSE])).toEqual(['Anna (Haus · EG)'])
})

test('zwei Zeiträume in einem Jahr stehen beide in der Zelle, mit Bezeichnung; ein abweichendes Abrechnungsjahr ist genannt', () => {
  const two = part('Hof', [tenant('Anna', [filled([entry(-1000)]), filled([entry(-2000)])])], [period(2024, 0, { label: '2024 (1)' }), period(2024, 0, { key: '2024-07', from: '2024-07-01', label: '2024/25' })])
  const v = resultHistoryView([two, HOUSE], EMPTY_REPORT_FILTER, { from: 2024, to: 2024 }, false)
  expect(v.table.lines[0]?.cells[0]?.map((c) => [plain(c.result), c.parts[0]])).toEqual([['Nachzahlung 10,00 €', '2024 (1)'], ['Nachzahlung 20,00 €', '2024/25']])
  expect(v.remarks).toEqual(['Nicht nach dem Kalenderjahr rechnen ab: Hof.'])
})

test('Blatt: jede Tabelle nennt Objekt und Inhalt, je Objekt eine neue Seite; Datei mit Spalte Objekt', () => {
  const v = resultHistoryView([HOUSE, { ...HOUSE, id: 'x', name: 'Zweites' }], EMPTY_REPORT_FILTER, null, true)
  expect(resultHistoryPrint(v, 'Alle Objekte', []).sections?.map((s) => [s.title, s.headed, s.ownPage])).toEqual([
    ['Alle Objekte · Summe je Abrechnungsjahr · 2023 bis 2024', true, undefined], ['Summe je Objekt · 2023 bis 2024', true, undefined],
    ['Haus · Summe je Zeitraum · 2023 bis 2024', true, true], ['Haus · Ergebnis je Mieter', true, undefined],
    ['Zweites · Summe je Zeitraum · 2023 bis 2024', true, true], ['Zweites · Ergebnis je Mieter', true, undefined],
  ])
  const lines = resultHistoriesCsv(v.parts.map((p) => ({ property: p.name, report: p.report })), true).trim().split('\r\n')
  expect(new Set(lines.map((l) => l.split(';').at(-1)))).toEqual(new Set(['Objekt', 'Haus', 'Zweites']))
})

const FROZEN = (JSON.parse(frozenRaw) as { results: { report: ResultHistoryReport }[] }).results.map(({ report: r }, i): HistoryPart => ({ id: `o${i}`, name: `o${i}`, ownedFrom: null, report: r, tenancies: new Map() }))

test('Invariante: Die Zellen ergeben die Summen des Servers, Guthaben, Nachzahlung und Ausgeglichenes ergeben alles, Objekte ergeben Gesamt', () => {
  for (const { report: r } of FROZEN) {
    expect(narrowResults(r, null, null)).toBe(r)
    expect(cutYears(r, null)).toBe(r)
    expect(narrowResults(r, () => true, null)).toEqual(r)
    const by = (['credit', 'backPayment', null] as const).map((result) => narrowResults(r, null, (s) => s.result === result))
    r.periods.forEach((p, i) => {
      for (const key of ['balanceCents', 'costsCents', 'prepaymentCents', 'count'] as const) expect(by.reduce((a, x) => a + (x.periods[i]?.sums.total[key] ?? 0), 0)).toBe(p.sums.total[key])
    })
  }
  const all = FROZEN.flatMap((p) => p.report.periods)
  expect(all.length).toBeGreaterThan(5)
  expect(sumYears(FROZEN).reduce((a, y) => a + y.sums.total.balanceCents, 0)).toBe(all.reduce((a, p) => a + p.sums.total.balanceCents, 0))
  expect(entryFacts(entry(0)).result).toBeNull()
})
