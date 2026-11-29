// #760 (Durchsicht A6): Welche Position ein Fehler aus der Verteilung nimmt, mit Betrag und den Mietverhältnissen, die sie
// beteiligt hätte (`undistributed` der Abrechnung). Eine Position, die nur eine Warnung an den Vermieter gibt (Garten ohne
// Teilnehmer), zählt nicht; ein Fehler an einer Position nur des EG betrifft nur das EG.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calendarPeriod } from '../../shared/period.ts'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'

const tenancy = (id: string, unitId: string): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [{ from: '2024-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [],
})
const unit = (id: string): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true })
const P = calendarPeriod(2025)
// Garten: keine Wohnung nimmt teil, nur eine Warnung (`item.no-basis`), der Betrag geht an den Vermieter.
const garten: SnapshotCostItem = { id: 'garten', period: P, category: 'Gartenpflege', description: 'Garten', amountCents: 40000, key: 'area', participantUnitIds: [] }
// Nur das EG trägt die Position; die Einzelbeträge übersteigen die Rechnung: Fehler, nichts verteilt.
const egOnly: SnapshotCostItem = { id: 'eg', period: P, category: 'Sonstige Betriebskosten', description: 'Nur EG', amountCents: 50000, key: 'amounts', participantUnitIds: ['eg'], tenancyAmounts: { 't-eg': 60000 }, namedTenancyIds: ['t-eg'] }
const settle = (s: Partial<SnapshotSource>) => computeSettlement(snapshotOf({
  units: [unit('eg'), unit('og')], tenancies: [tenancy('t-eg', 'eg'), tenancy('t-og', 'og')],
  costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...s,
}, 2025))

test('Nicht verteilt wegen Fehler: nur die Position mit dem Fehler, nicht die Warnung daneben (#760)', () => {
  const s = settle({ costItems: [garten, egOnly] })
  assert.ok(s.notices.some((n) => n.code === 'item.no-basis'))
  assert.ok(s.notices.some((n) => n.code === 'amounts.exceed' && n.level === 'error'))
  assert.deepEqual(s.undistributed, [{ costItemId: 'eg', description: 'Nur EG', cents: 50000, codes: ['amounts.exceed'], tenancyIds: ['t-eg'] }])
})

test('Ohne Fehler kein Feld, auch wenn eine Warnung eine Position ganz an den Vermieter gibt (#760)', () => {
  const s = settle({ costItems: [garten] })
  assert.equal(s.undistributed, undefined)
})
