// Ergebnisse der Abrechnungen über die Jahre (#1109): Texte, Zeilen und Diagramm aus der Antwort des Servers, ohne DOM.
import { expect, test } from 'vitest'
import type { ResultHistoryCell, ResultHistoryPeriod, ResultHistoryReport } from '../../shared/resultHistory.ts'
import type { OverviewSums } from '../../shared/tenantOverview.ts'
import { periodLines, printedReport, resultHistoryChart, resultHistoryPath, tenantLines, noticeLines } from './resultHistoryView'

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

test('Pfad mit Objekt und Format', () => {
  expect(resultHistoryPath('p1')).toBe('/api/result-history?property=p1')
  expect(resultHistoryPath('p1', 'csv')).toBe('/api/result-history?format=csv&property=p1')
})

test('je Zeitraum Stand, Summen in Worten und Deckung', () => {
  const lines = periodLines(report)
  expect(lines.map((l) => [l.label, l.stand, l.coverage])).toEqual([['2023', 'abgeschlossen', '88,0 %'], ['2024', 'abgeschlossen', '103,0 %'], ['2025', 'vorläufig', '100,0 %']])
  expect(lines[0]?.balance).toMatch(/^Nachzahlung 120,00\s€$/)
  expect(lines[1]?.balance).toMatch(/^Guthaben 30,00\s€$/)
  expect(lines[2]?.problems).toEqual(['Heizkostenabrechnung „Kessel“: Fehler'])
})

test('je Mieter: Ergebnis in Worten, Teile nur mit Heizkosten, Grund ohne Ergebnis, Lücke leer', () => {
  const [anna, carl] = tenantLines(report)
  expect(anna?.cells[0]?.result).toMatch(/^Nachzahlung 120,00\s€$/)
  expect(anna?.cells[0]?.parts).toEqual([])
  expect(anna?.cells[0]?.above).toBe(true)
  expect(anna?.cells[1]?.parts.map((p) => p.replace(/\s/g, ' '))).toEqual(['Betriebskosten: Nachzahlung 160,00 €', 'Heizkosten: Guthaben 10,00 €'])
  expect(anna?.cells[2]?.result).toBe('noch keine Kosten erfasst')
  expect(carl?.cells[0]).toEqual({ result: '', parts: [], note: '', above: false })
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
  expect(resultHistoryChart(running)).toEqual({
    categories: ['2023', '2024', '2025'],
    series: [{ key: 'backPayment', label: 'Nachzahlungen', values: [12000, 0, 0] }, { key: 'credit', label: 'Guthaben', values: [0, 3000, 0] }],
  })
})

test('Druck: höchstens fünf Zeiträume, die jüngsten', () => {
  const many = { ...report, periods: [2019, 2020, 2021, 2022, 2023, 2024, 2025].map((y) => period(y, 0)), tenants: [{ ...(report.tenants[0] ?? expect.fail('kein Mieter')), cells: [2019, 2020, 2021, 2022, 2023, 2024, 2025].map((y) => cell(-y)) }] }
  const { report: printed, omitted } = printedReport(many)
  expect(omitted).toBe(2)
  expect(printed.periods.map((p) => p.label)).toEqual(['2021', '2022', '2023', '2024', '2025'])
  expect(printed.tenants[0]?.cells.map((c) => c?.balanceCents)).toEqual([-2021, -2022, -2023, -2024, -2025])
})

test('Hinweis bei Gewerbe nach Vertrag ohne Norm; Rate aus der heutigen Staffel benannt (Durchsicht S1, S3)', () => {
  const contract = { ...report, tenants: [{ ...(report.tenants[0] ?? expect.fail('kein Mieter')), notice: { fromKey: '2023-01', toKey: '2024-01', labels: ['2023', '2024'], basis: 'contract' as const, todaysSchedule: true } }] }
  const [n] = noticeLines(contract)
  expect(n?.text).toContain('(laut heutiger Staffel)')
  expect(n?.text).toContain('richtet sich nach Ihrem Vertrag')
  expect(n?.text).not.toContain('§ 560')
  const today = { ...report, tenants: [{ ...(report.tenants[0] ?? expect.fail('kein Mieter')), cells: [cell(-12000, { monthlySource: 'today' })] }], periods: report.periods.slice(0, 1) }
  expect(tenantLines(today)[0]?.cells[0]?.note.replace(/\s/g, ' ')).toBe('über einer Monatsvorauszahlung (100,00 € laut heutiger Staffel)')
})

test('Integrationsdurchsicht 0.28 (C1): ein Abschluss, von dem die heutige Rechnung abweicht, nennt es unter dem Zeitraum', () => {
  const deviation = 'Die heutige Rechnung ergäbe bei einem Mietverhältnis andere Beträge als dieser Abschluss; die Seite Abrechnung zeigt die Abweichung.'
  const lines = periodLines({ propertyId: 'p', propertyName: 'Haus', today: '2026-03-10', periods: [period(2024, -5000, { deviation }), period(2025, 3000)], tenants: [] })
  expect(lines[0]?.problems).toEqual([deviation])
  expect(lines[1]?.problems).toEqual([])
})
