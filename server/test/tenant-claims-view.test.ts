// Der Stand der sonstigen Forderungen (#1035, server/src/tenantClaims.ts), rein aus dem Bestand. Integrationsdurchsicht
// 0.27: Wird eine früher erledigte Kleinreparatur desselben Jahres später erfasst, sinkt der Anteil der späteren unter
// das, was der Mieter auf sie schon gezahlt hat. Der offene Rest geht dann unter 0: zu viel gezahlt, zu erstatten. Der
// Test hält das Verhalten fest, auf das Mietkonto, Aufstellung zum Auszug und „Kann weg“ bauen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, Payment, Tenancy, Unit } from '../../shared/types.ts'
import { periodKey } from '../../shared/period.ts'
import { tenantClaimsView } from '../src/tenantClaims.ts'

const unit: Unit = { id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }
const tenancy: Tenancy = {
  id: 't1', unitId: 'u1', tenantName: 'Becker', persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 60000 }],
  smallRepair: { perRepairCents: 10000, yearCents: 15000 },
}
const repair = (id: string, amountCents: number, repairedOn: string): CostItem => ({
  id, propertyId: 'p1', period: periodKey('2026-01'), category: 'Nicht umlagefähig', description: `Reparatur ${id}`, amountCents, key: 'direct',
  directUnitId: 'u1', smallRepair: { tenancyId: 't1', repairedOn },
})
const pay: Payment = { id: 'z1', tenancyId: 't1', date: '2026-07-01', amountCents: 9000, kind: 'tenantClaim', designatedClaim: 'kleinreparatur:spaet' }

test('Forderungen: eine früher erledigte Reparatur, später erfasst, macht die bezahlte spätere überzahlt', () => {
  const later = repair('spaet', 9000, '2026-06-01')
  const stock = { units: [unit], tenancies: [tenancy], costItems: [later], claimPayments: [pay] }
  const before = tenantClaimsView(stock, 'p1').claims.find((c) => c.costItemId === 'spaet') ?? assert.fail('Forderung fehlt')
  assert.deepEqual([before.amountCents, before.paidCents, before.openCents], [9000, 9000, 0])

  // Die Reparatur im März kommt dazu: Sie nimmt 90 € der Jahresgrenze von 150 €, für die im Juni bleiben 60 €.
  const after = tenantClaimsView({ ...stock, costItems: [later, repair('frueh', 9000, '2026-03-01')] }, 'p1').claims
  const early = after.find((c) => c.costItemId === 'frueh') ?? assert.fail('frühe Forderung fehlt')
  const late = after.find((c) => c.costItemId === 'spaet') ?? assert.fail('späte Forderung fehlt')
  assert.deepEqual([early.amountCents, early.paidCents, early.openCents], [9000, 0, 9000])
  assert.deepEqual([late.amountCents, late.paidCents, late.openCents], [6000, 9000, -3000], 'zu viel gezahlt: 30 € zu erstatten')
})
