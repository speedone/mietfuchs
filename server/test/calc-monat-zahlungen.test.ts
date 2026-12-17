// Von einem bezahlten Monat zu seiner Zahlung (#1004): Das Mietkonto nennt je Monat die Zahlungen, die ihn bis zum
// Jahresende tilgen (nach § 366 BGB, wie `paidCents`), damit die Seite zu ihnen führt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ledgerRows } from '../src/calc.ts'
import { snapshotOf, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'

const tenancy: SnapshotTenancy = {
  id: 'm', unitId: 'a', tenantName: 'M', persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [{ from: '2024-01', monthlyCents: 10000 }], prepaymentOverrides: {},
  baseRents: [{ from: '2024-01', monthlyCents: 50000 }],
}
const source = (payments: SnapshotSource['payments']): SnapshotSource => ({
  units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }], tenancies: [tenancy],
  costItems: [], meters: [], readings: [], payments, closedSettlements: [],
})
const rowOf = (payments: SnapshotSource['payments']) =>
  ledgerRows(snapshotOf(source(payments), 2025), calendarYearPeriod(2025)).find((r) => r.tenancyId === 'm') ?? assert.fail('keine Zeile')

test('Mietkonto: jeder Monat nennt die Zahlungen, die ihn tilgen, auch eine aus dem Vorjahr und geteilte', () => {
  const row = rowOf([
    { id: 'dez', tenancyId: 'm', date: '2024-12-28', amountCents: 60000, designatedMonth: '2025-01' },
    { id: 'feb', tenancyId: 'm', date: '2025-02-03', amountCents: 90000 },
    { id: 'mrz', tenancyId: 'm', date: '2025-03-03', amountCents: 30000 },
    { id: 'spaet', tenancyId: 'm', date: '2026-01-05', amountCents: 60000 },
  ])
  assert.deepEqual(row.months.slice(0, 4).map((m) => m.paymentIds ?? []), [['dez'], ['feb'], ['feb', 'mrz'], []])
  // Nach dem Jahresende gezahlt zählt im Mietkonto des Jahres nicht, also auch nicht hier.
  assert.equal(row.months.some((m) => m.paymentIds?.includes('spaet')), false)
})
