// Ergebnisse der Abrechnungen über die Jahre (#1109): Zeiträume, Zellen, Summen, Deckung, Hinweis nach § 560 Abs. 4 BGB und
// CSV. Ohne Server, die Teile der Übersicht nachgebaut; die Gleichheit mit „Ergebnis je Mieter“ prüft
// api-ergebnisse-verlauf.test.ts über die Routen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { BillingPeriod } from '../../shared/types.ts'
import type { OverviewPart, OverviewRow, OverviewSettledRow } from '../../shared/tenantOverview.ts'
import { RESULT_HISTORY_CSV_HEADER, noticeText } from '../../shared/resultHistory.ts'
import { overviewPart } from '../src/tenantOverview.ts'
import { resultHistoryCsv, resultHistoryReport, type ResultHistoryInput } from '../src/resultHistory.ts'

const property = { id: 'p', name: 'Haus' }
const row = (tenancyId: string, balanceCents: number, more: Partial<OverviewSettledRow> = {}): OverviewSettledRow => ({
  settled: true, kind: 'operating', tenancyId, tenantName: `Mieter ${tenancyId}`, unitName: `W ${tenancyId}`, plantName: null, periodLabel: '', periodFrom: '', periodTo: '',
  state: { kind: 'draft' }, caveat: null, costsCents: 100000, prepaymentCents: 100000 + balanceCents, balanceCents, prepaymentScope: 'all', adjustment: 'none', ended: false,
  beforeMonthlyCents: null, beforeMissing: false, newMonthlyCents: null, changeMonthlyCents: null, fromMonth: null, heatingBeforeCents: null, heatingNewCents: null, heatingLabel: null, ...more,
})
const closedState = { kind: 'closed' as const, closedAt: '2026-02-01T10:00:00.000Z' }

function input(rowsOf: Record<string, OverviewRow[]>, more: Partial<ResultHistoryInput> = {}): ResultHistoryInput {
  return {
    property, today: '2026-03-10', plants: [], closed: [],
    costItems: Object.keys(rowsOf).map((y) => ({ period: `${y}-01` })),
    units: [{ id: 'ua' }, { id: 'ub' }, { id: 'laden', kind: null, kindChanges: [{ from: '2023-07-01', kind: 'gewerbe' }] }],
    tenancies: [
      { id: 'a', unitId: 'ua', prepayments: [{ from: '2015-01', monthlyCents: 10000 }] },
      { id: 'b', unitId: 'ub', prepayments: [{ from: '2015-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2024-01', monthlyCents: 5000 }] },
      { id: 'g', unitId: 'laden', prepayments: [{ from: '2015-01', monthlyCents: 10000 }] },
    ],
    partOf: async (period: BillingPeriod): Promise<OverviewPart> => {
      const rows = (rowsOf[period.key.slice(0, 4)] ?? []).map((r) => (r.settled ? { ...r, periodTo: period.to } : r))
      const state = (more.closed ?? []).some((c) => c.period === period.key) ? closedState : { kind: 'draft' as const }
      return overviewPart(property, { key: period.key, from: period.from, to: period.to, label: period.key.slice(0, 4) }, state, rows.map((r) => (r.settled ? { ...r, state } : r)))
    },
    ...more,
  }
}

test('je Mietverhältnis und Zeitraum die Ergebnisse der Übersicht, Betriebs- und Heizkosten getrennt, Summen unverändert', async () => {
  const r = await resultHistoryReport(input({
    2023: [row('a', -12000)],
    2024: [row('a', -15000), row('b', 3000), row('b', -2500, { kind: 'heating', plantName: 'Kessel', costsCents: 40000, prepaymentCents: 37500 })],
    2025: [row('b', 0, { caveat: 'running' }), { settled: false, tenancyId: 'c', tenantName: 'Mieter c', unitName: 'W c', reasonCode: 'Pauschale', reason: 'Betriebskostenpauschale' }],
  }, { closed: [{ period: '2023-01' }, { period: '2024-01' }] }))
  assert.deepEqual(r.periods.map((p) => [p.key, p.provisional, p.running]), [['2023-01', false, false], ['2024-01', false, false], ['2025-01', true, false]])
  assert.deepEqual(r.tenants.map((t) => t.tenancyId), ['a', 'b', 'c'])
  const b = r.tenants[1] ?? assert.fail('b fehlt')
  assert.equal(b.cells[0], null, '2023 nicht in der Übersicht')
  assert.deepEqual([b.cells[1]?.operatingCents, b.cells[1]?.heatingCents, b.cells[1]?.balanceCents, b.cells[1]?.costsCents, b.cells[1]?.prepaymentCents], [3000, -2500, 500, 140000, 140500])
  assert.equal(b.cells[1]?.monthlyPrepaymentCents, 20000, 'beide Staffeln im letzten Monat')
  assert.deepEqual([b.cells[2]?.balanceCents, b.cells[2]?.entries[0]?.caveat], [null, 'running'], 'ohne Ergebnis keine Zahl')
  assert.deepEqual(r.tenants[2]?.cells[2]?.unsettled, { reasonCode: 'Pauschale', reason: 'Betriebskostenpauschale' })
  const p2024 = r.periods[1] ?? assert.fail('2024 fehlt')
  assert.equal(p2024.sums.total.balanceCents, -14500)
  assert.equal(p2024.coverageTenths, Math.round((p2024.sums.total.prepaymentCents * 1000) / p2024.sums.total.costsCents))
  // Je Zeitraum ergeben die Zellen die Summe der Übersicht
  r.periods.forEach((p, i) => {
    const sum = r.tenants.reduce((s, t) => s + (t.cells[i]?.balanceCents ?? 0), 0)
    assert.equal(sum, p.sums.total.balanceCents, p.key)
  })
})

// Alle Jahre abgeschlossen, außer wo der Test es anders will
const closedYears = (...years: number[]) => ({ closed: years.map((y) => ({ period: `${y}-01` })) })
const LAW = { basis: 'law' as const, todaysSchedule: true }

test('Hinweis § 560 Abs. 4: abgeschlossene Zeiträume in Folge mit Nachzahlung über einer Monatsrate, bis zum jüngsten', async () => {
  const r = await resultHistoryReport(input({
    2022: [row('a', -9000), row('b', -30000)],
    2023: [row('a', -12000), row('b', -30000)],
    2024: [row('a', -10001), row('b', 1000)],
  }, closedYears(2022, 2023, 2024)))
  const a = r.tenants[0] ?? assert.fail('a fehlt')
  assert.deepEqual(a.cells.map((c) => c?.aboveMonthly), [false, true, true], 'genau ein Monatsbetrag ist nicht darüber')
  assert.deepEqual(a.notice, { fromKey: '2023-01', toKey: '2024-01', labels: ['2023', '2024'], ...LAW })
  assert.equal(r.tenants[1]?.notice, null, 'Folge 2022 bis 2023, danach ein Guthaben: nicht mehr aktuell')
  const once = await resultHistoryReport(input({ 2024: [row('a', -50000)], 2025: [row('a', 100)] }, closedYears(2024, 2025)))
  assert.equal(once.tenants[0]?.notice, null)
})

test('Hinweis: eine alte Folge mit späteren Jahren ohne Nachzahlung zählt nicht (Durchsicht S2)', async () => {
  const years = [2018, 2019, 2020, 2021, 2022, 2023, 2024]
  const r = await resultHistoryReport(input(Object.fromEntries(years.map((y) => [y, [row('a', y <= 2019 ? -20000 : 500)]])), closedYears(...years)))
  assert.equal(r.tenants[0]?.notice, null)
})

test('Hinweis: nur lückenlos aufeinanderfolgende Zeiträume (Durchsicht C1)', async () => {
  // 2023 ohne Kosten und Abschluss: kein Zeitraum dazwischen, die beiden sind nicht benachbart
  const r = await resultHistoryReport(input({ 2022: [row('a', -20000)], 2024: [row('a', -20000)] }, closedYears(2022, 2024)))
  assert.deepEqual(r.periods.map((p) => p.key), ['2022-01', '2024-01'])
  assert.equal(r.tenants[0]?.notice, null)
  // Ein Zeitraum ohne den Mieter unterbricht die Folge ebenso
  const gap = await resultHistoryReport(input({ 2023: [row('a', -50000)], 2024: [row('b', 0)], 2025: [row('a', -50000)] }, closedYears(2023, 2024, 2025)))
  assert.equal(gap.tenants[0]?.notice, null)
})

test('Hinweis: vorläufige Zeiträume lösen ihn nicht aus (Durchsicht C2)', async () => {
  const r = await resultHistoryReport(input({ 2023: [row('a', -50000)], 2024: [row('a', -50000)], 2025: [row('a', -50000)] }, closedYears(2023)))
  assert.equal(r.tenants[0]?.notice, null, 'nur 2023 abgeschlossen')
  const two = await resultHistoryReport(input({ 2023: [row('a', -50000)], 2024: [row('a', -50000)], 2025: [row('a', -50000)] }, closedYears(2023, 2024)))
  assert.deepEqual(two.tenants[0]?.notice?.labels, ['2023', '2024'], 'der vorläufige Zeitraum 2025 zählt nicht und verlängert nicht')
})

test('Hinweis: kündigt der jüngste Abschluss eine Anpassung an, kein Hinweis (Durchsicht S2)', async () => {
  const r = await resultHistoryReport(input({
    2023: [row('a', -50000)], 2024: [row('a', -50000, { adjustment: 'announced', beforeMonthlyCents: 10000, newMonthlyCents: 14000 })],
  }, closedYears(2023, 2024)))
  assert.equal(r.tenants[0]?.notice, null)
})

test('Monatsrate abgeschlossen aus dem Anschreiben, sonst heutige Staffel mit Vermerk (Durchsicht S3)', async () => {
  // Heute steht die Staffel auf 100 €; der Brief nannte 2023 bisher 300 €: 250 € Nachzahlung sind keine Monatsrate darüber
  const r = await resultHistoryReport(input({
    2023: [row('a', -25000, { adjustment: 'announced', beforeMonthlyCents: 30000, newMonthlyCents: 32000 })], 2024: [row('a', -25000)], 2025: [row('a', -25000)],
  }, closedYears(2023, 2024, 2025)))
  const cells = r.tenants[0]?.cells ?? assert.fail('a fehlt')
  assert.deepEqual(cells.map((c) => [c?.monthlyPrepaymentCents, c?.monthlySource, c?.aboveMonthly]), [[30000, 'letter', false], [10000, 'today', true], [10000, 'today', true]])
  assert.deepEqual(r.tenants[0]?.notice, { fromKey: '2024-01', toKey: '2025-01', labels: ['2024', '2025'], ...LAW })
  assert.match(noticeText(r.tenants[0]?.notice ?? assert.fail('kein Hinweis')), /laut heutiger Staffel/)
  const fromLetters = await resultHistoryReport(input({
    2024: [row('a', -25000, { adjustment: 'announced', beforeMonthlyCents: 20000, newMonthlyCents: 22000 })], 2025: [row('a', -25000, { adjustment: 'none' })],
    2026: [row('a', 0, { caveat: 'running' })],
  }, { ...closedYears(2024, 2025), today: '2026-03-10' }))
  assert.deepEqual(fromLetters.tenants[0]?.cells.map((c) => c?.monthlySource), ['letter', 'today', 'today'])
})

test('Gewerbe am Ende des jüngsten Zeitraums: nur die Tatsache, Anpassung nach Vertrag, keine Norm (Durchsicht S1)', async () => {
  const r = await resultHistoryReport(input({ 2023: [row('g', -50000)], 2024: [row('g', -50000)] }, closedYears(2023, 2024)))
  const n = r.tenants[0]?.notice ?? assert.fail('kein Hinweis')
  assert.equal(n.basis, 'contract')
  assert.match(noticeText(n), /richtet sich nach Ihrem Vertrag/)
  assert.doesNotMatch(noticeText(n), /§ 560/)
})

test('Zeiträume aus Kostenpositionen und Abschlüssen, nur bis heute, leere fehlen', async () => {
  const asked: string[] = []
  const base = input({ 2024: [row('a', -100)], 2026: [row('a', 0, { caveat: 'running' })] })
  const r = await resultHistoryReport({
    ...base,
    costItems: [{ period: '2024-01' }, { period: '2026-01' }, { period: '2027-01' }, { period: '2023-01' }],
    partOf: async (p) => { asked.push(p.key); return base.partOf(p) },
  })
  assert.deepEqual(asked, ['2023-01', '2024-01', '2026-01'], '2027 beginnt nach heute')
  assert.deepEqual(r.periods.map((p) => [p.key, p.running]), [['2024-01', false], ['2026-01', true]], '2023 ohne Zeile fehlt')
})

test('CSV: Kopfzeile, je Mieter und Zeitraum eine Zeile, Summe je Zeitraum mit Deckung, Formeln entschärft', async () => {
  const r = await resultHistoryReport(input({
    2024: [row('a', -12000, { tenantName: '=Anna' }), { settled: false, tenancyId: 'c', tenantName: 'Carl', unitName: 'DG', reasonCode: 'Pauschale', reason: 'Betriebskostenpauschale' }],
  }, { closed: [{ period: '2024-01' }] }))
  const csv = resultHistoryCsv(r)
  assert.ok(csv.startsWith('\ufeff') && csv.endsWith('\r\n'))
  assert.deepEqual(csv.slice(1).trimEnd().split('\r\n'), [
    RESULT_HISTORY_CSV_HEADER,
    "2024;01.01.2024;31.12.2024;abgeschlossen;a;'=Anna;W a;1000,00;880,00;-120,00;;-120,00;100,00;;Nachzahlung über einer monatlichen Vorauszahlung (laut heutiger Staffel)",
    '2024;01.01.2024;31.12.2024;abgeschlossen;c;Carl;DG;;;;;;;;ohne Abrechnung: Betriebskostenpauschale',
    '2024;01.01.2024;31.12.2024;abgeschlossen;;Summe;;1000,00;880,00;-120,00;;-120,00;;88,0;',
  ])
})
