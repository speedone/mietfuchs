// Ergebnisse der Abrechnungen über die Jahre (#1109): Zeiträume, Zellen, Summen, Deckung, Hinweis nach § 560 Abs. 4 BGB und
// CSV. Ohne Server, die Teile der Übersicht nachgebaut; die Gleichheit mit „Ergebnis je Mieter“ prüft
// api-ergebnisse-verlauf.test.ts über die Routen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { BillingPeriod } from '../../shared/types.ts'
import type { OverviewPart, OverviewRow, OverviewSettledRow } from '../../shared/tenantOverview.ts'
import { RESULT_HISTORY_CSV_HEADER } from '../../shared/resultHistory.ts'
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
    tenancies: [
      { id: 'a', prepayments: [{ from: '2020-01', monthlyCents: 10000 }] },
      { id: 'b', prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2024-01', monthlyCents: 5000 }] },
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

test('Hinweis § 560 Abs. 4: mehrere Zeiträume in Folge mit Nachzahlung über einer monatlichen Vorauszahlung', async () => {
  const r = await resultHistoryReport(input({
    2022: [row('a', -9000), row('b', -30000)],
    2023: [row('a', -12000), row('b', -30000)],
    2024: [row('a', -10001), row('b', 1000)],
    2025: [row('a', -10000), row('b', -30000)],
  }))
  const a = r.tenants[0] ?? assert.fail('a fehlt')
  assert.deepEqual(a.cells.map((c) => c?.aboveMonthly), [false, true, true, false], 'genau ein Monatsbetrag ist nicht darüber')
  assert.deepEqual(a.notice, { fromKey: '2023-01', toKey: '2024-01', labels: ['2023', '2024'] })
  assert.deepEqual(r.tenants[1]?.notice, { fromKey: '2022-01', toKey: '2023-01', labels: ['2022', '2023'] }, 'eine einzelne spätere zählt nicht')
  const once = await resultHistoryReport(input({ 2024: [row('a', -50000)], 2025: [row('a', 100)] }))
  assert.equal(once.tenants[0]?.notice, null)
  // Ein Zeitraum ohne den Mieter unterbricht die Folge
  const gap = await resultHistoryReport(input({ 2023: [row('a', -50000)], 2024: [row('b', 0)], 2025: [row('a', -50000)] }))
  assert.equal(gap.tenants[0]?.notice, null)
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
    "2024;01.01.2024;31.12.2024;abgeschlossen;a;'=Anna;W a;1000,00;880,00;-120,00;;-120,00;100,00;;Nachzahlung über einer monatlichen Vorauszahlung",
    '2024;01.01.2024;31.12.2024;abgeschlossen;c;Carl;DG;;;;;;;;ohne Abrechnung: Betriebskostenpauschale',
    '2024;01.01.2024;31.12.2024;abgeschlossen;;Summe;;1000,00;880,00;-120,00;;-120,00;;88,0;',
  ])
})
