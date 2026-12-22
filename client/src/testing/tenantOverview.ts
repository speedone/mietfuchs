// Testdaten der Übersicht „Ergebnis je Mieter“ (#773), über die Typen des Modells gebaut (shared/tenantOverview.ts).
import { overviewOf, sumsOf } from '../../../shared/tenantOverviewCsv.ts'
import type { OverviewPart, OverviewRow, OverviewSettledRow, OverviewState, SettlementOverview } from '../../../shared/tenantOverview.ts'

export const DRAFT: OverviewState = { kind: 'draft' }

export const settledRow = (over: Partial<OverviewSettledRow> = {}): OverviewSettledRow => ({
  settled: true, kind: 'operating', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG', plantName: null, caveat: null, periodLabel: '2025',
  periodFrom: '2025-01-01', periodTo: '2025-12-31', state: DRAFT, costsCents: 60000, prepaymentCents: 48000, balanceCents: -12000, prepaymentScope: 'all',
  adjustment: 'none', ended: false, beforeMonthlyCents: null, beforeMissing: false, newMonthlyCents: null, changeMonthlyCents: null, fromMonth: null,
  heatingBeforeCents: null, heatingNewCents: null, heatingLabel: null, ...over,
})

export const announced = (over: Partial<OverviewSettledRow> = {}): OverviewSettledRow =>
  settledRow({ adjustment: 'announced', beforeMonthlyCents: 4000, newMonthlyCents: 6500, changeMonthlyCents: 2500, fromMonth: '2026-05', ...over })

export const part = (name: string, rows: OverviewRow[], over: Partial<OverviewPart> = {}): OverviewPart => ({
  propertyId: name, propertyName: name, period: { key: '2025-01', from: '2025-01-01', to: '2025-12-31', label: '2025' }, state: DRAFT, rows, sums: sumsOf(rows), problems: [], deviation: null, ...over,
})

export const overview = (scope: SettlementOverview['scope'], parts: OverviewPart[]): SettlementOverview => overviewOf(scope, 2025, parts)
