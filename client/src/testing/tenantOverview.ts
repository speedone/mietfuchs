// Testdaten der Übersicht „Ergebnis je Mieter“ (#773), über die Typen des Modells gebaut (shared/tenantOverview.ts).
import type { OverviewPart, OverviewRow, OverviewSettledRow, OverviewSplitSums, OverviewState, OverviewSums, SettlementOverview } from '../../../shared/tenantOverview.ts'

export const DRAFT: OverviewState = { kind: 'draft' }

export const settledRow = (over: Partial<OverviewSettledRow> = {}): OverviewSettledRow => ({
  settled: true, kind: 'operating', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG', plantName: null, caveat: null, periodLabel: '2025',
  periodFrom: '2025-01-01', periodTo: '2025-12-31', state: DRAFT, costsCents: 60000, prepaymentCents: 48000, balanceCents: -12000, prepaymentScope: 'all',
  adjustment: 'none', ended: false, beforeMonthlyCents: null, beforeMissing: false, newMonthlyCents: null, changeMonthlyCents: null, fromMonth: null,
  heatingBeforeCents: null, heatingNewCents: null, heatingLabel: null, ...over,
})

export const announced = (over: Partial<OverviewSettledRow> = {}): OverviewSettledRow =>
  settledRow({ adjustment: 'announced', beforeMonthlyCents: 4000, newMonthlyCents: 6500, changeMonthlyCents: 2500, fromMonth: '2026-05', ...over })

const sumsOf = (rows: readonly OverviewRow[]): OverviewSums => {
  const done = rows.flatMap((r) => (r.settled && r.caveat !== 'running' && r.caveat !== 'noCosts' ? [r] : []))
  return {
    count: done.length, costsCents: done.reduce((s, r) => s + r.costsCents, 0), prepaymentCents: done.reduce((s, r) => s + r.prepaymentCents, 0),
    creditCents: done.reduce((s, r) => s + Math.max(r.balanceCents, 0), 0), backPaymentCents: done.reduce((s, r) => s + Math.max(-r.balanceCents, 0), 0), balanceCents: done.reduce((s, r) => s + r.balanceCents, 0),
  }
}
export const splitSums = (rows: readonly OverviewRow[]): OverviewSplitSums => ({
  operating: sumsOf(rows.filter((r) => r.settled && r.kind === 'operating')), heating: sumsOf(rows.filter((r) => r.settled && r.kind === 'heating')), total: sumsOf(rows),
})

export const part = (name: string, rows: OverviewRow[], over: Partial<OverviewPart> = {}): OverviewPart => ({
  propertyId: name, propertyName: name, period: { key: '2025-01', from: '2025-01-01', to: '2025-12-31', label: '2025' }, state: DRAFT, rows, sums: splitSums(rows), problems: [], deviation: null, ...over,
})

export const overview = (scope: SettlementOverview['scope'], parts: OverviewPart[]): SettlementOverview => ({
  scope, year: 2025, parts, sums: parts.reduce((all, p) => ({
    operating: sum(all.operating, p.sums.operating), heating: sum(all.heating, p.sums.heating), total: sum(all.total, p.sums.total),
  }), splitSums([])),
})
const sum = (a: OverviewSums, b: OverviewSums): OverviewSums => ({
  count: a.count + b.count, costsCents: a.costsCents + b.costsCents, prepaymentCents: a.prepaymentCents + b.prepaymentCents,
  creditCents: a.creditCents + b.creditCents, backPaymentCents: a.backPaymentCents + b.backPaymentCents, balanceCents: a.balanceCents + b.balanceCents,
})
