// Nachgezahlte Vorauszahlungen (#790, laterPrepayments.ts), feste Fälle. Die Invariante über zufällige Bestände steht in
// invariant-vorauszahlung-gezahlt.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { ledgerStatementsFor } from '../src/ledgerStatements.ts'
import { laterPrepayments } from '../src/laterPrepayments.ts'
import { claimsOfStock } from '../src/settlementClaims.ts'

const P23 = calendarPeriod(2023)
const pad = (n: number): string => String(n).padStart(2, '0')

// Vierte Durchsicht M1: Abrechnung 2023 mit Jahreskorrektur von Hand (1.000 statt 1.200 €), das Mietkonto wird erst ab 2024
// geführt. Die Monate 2023 kennt es nicht; sie gelten nicht als gezahlt, also ist nichts nachgezahlt.
test('#790 vierte Durchsicht M1: Monate vor der Erfassung erfinden keine nachgezahlten Vorauszahlungen', () => {
  const t: SnapshotTenancy = {
    id: 't', unitId: 'a', tenantName: 'Mieter', persons: 1, personHistory: [], start: '2020-01-01', end: null,
    prepayments: [{ from: '2020-01', monthlyCents: 10000 }], prepaymentOverrides: { [P23]: 100000 }, baseRents: [{ from: '2020-01', monthlyCents: 50000 }],
  }
  const source = (payments: SnapshotPayment[]): SnapshotSource => ({
    units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }], tenancies: [t],
    costItems: [{ id: 'g', period: P23, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 130000, key: 'area' }],
    meters: [], readings: [], payments, closedSettlements: [],
  })
  const frozen = computeSettlement(snapshotOf(source([]), 2023), { asOf: '2024-03-01' })
  assert.equal(frozen.statements[0]?.balanceCents, -30000, 'Nachzahlung 300 €')
  const closed = [{ period: P23, sentAt: '2024-03-05', settlement: frozen }]
  const rents: SnapshotPayment[] = Array.from({ length: 24 }, (_, i) => ({ id: `r${i}`, tenancyId: 't', date: `${2024 + Math.floor(i / 12)}-${pad(i % 12 + 1)}-03`, amountCents: 60000, kind: 'rent' }))
  const now = snapshotOf(source(rents), 2026)
  const later = laterPrepayments(now, ledgerStatementsFor(now, closed, [], '2026-06-30', 'h'), '2026-06-30')
  assert.deepEqual([...later], [])
  const claims = claimsOfStock({
    properties: [{ id: 'h' }], heatingPlants: [], closedSettlements: [{ ...closed[0]!, propertyId: 'h', closedAt: '2024-03-01T10:00:00.000Z' }],
    closedHeatingSettlements: [], payments: rents.map((p) => ({ ...p, kind: 'rent' as const })), laterPrepayments: later,
  })
  assert.deepEqual(claims.open.map((o) => o.openCents), [30000])
})
