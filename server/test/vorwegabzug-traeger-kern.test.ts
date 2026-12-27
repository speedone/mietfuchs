// Vorwegabzug für Gewerbe (#1015) mit einem Mietverhältnis, das nicht gebucht wird (Pauschale, Inklusivmiete, nicht
// vereinbart): Sein Teil steht je Gruppe unter seinem Grund beim Vermieter (kernel/reasons.ts), nie als Leerstand. Gebaut zu
// drei eingebauten Fehlern an der Bedingung `partRaw(i) === 0` im Vorwegabzug, die kein Test und kein Vergleichslauf fand
// (#1345, #1340).
//
// Ein Laden g1 und zwei Wohnungen w1, w2, je 50 m², je ein Mieter. Müllabfuhr 1.000,00 €, vorweg 30 % für das Gewerbe:
// 300,00 € trägt der Laden allein, die übrigen 700,00 € teilen sich die Wohnungen nach dem Schlüssel, also je 350,00 €.
import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'

const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const shop = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => unit(id, { kind: 'gewerbe', ...over })
const item = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({
  id: 'k', period: calendarPeriod(2025), category: 'Müllbeseitigung', description: 'Müllabfuhr', amountCents: 100000, key: 'area', commercialShare: { mode: 'percent', basisPoints: 3000 }, ...over,
})
const settle = (s: Partial<SnapshotSource>): ComputedSettlement => computeSettlement(snapshotOf({
  units: [shop('g1'), unit('w1'), unit('w2')], tenancies: [tenancy('tg', 'g1'), tenancy('t1', 'w1'), tenancy('t2', 'w2')], costItems: [item()],
  meters: [], readings: [], payments: [], closedSettlements: [], ...s,
}, 2025))
const cell = (s: ComputedSettlement): [string, string] => [
  s.statements.map((st) => `${st.tenancyId}=${st.rows.filter((r) => r.costItemId === 'k').reduce((a, r) => a + r.shareCents, 0)}`).join(' '),
  s.landlord.rows.filter((r) => r.costItemId === 'k').flatMap((r) => (r.landlordParts ?? []).map((p) => `${p.reason}=${p.cents}`)).join(' '),
]

test('Vorwegabzug: Gewerbemieter mit Pauschale, sein Vorwegabzug steht als Pauschale beim Vermieter', () => {
  assert.deepEqual(cell(settle({ tenancies: [tenancy('tg', 'g1', { costModel: 'flatRate' }), tenancy('t1', 'w1'), tenancy('t2', 'w2')] })), ['t1=35000 t2=35000', 'flatRate=30000'])
})
test('Vorwegabzug: Wohnungsmieter mit Inklusivmiete, sein Teil des Rests steht als Inklusivmiete beim Vermieter', () => {
  assert.deepEqual(cell(settle({ tenancies: [tenancy('tg', 'g1'), tenancy('t1', 'w1', { costModel: 'inclusive' }), tenancy('t2', 'w2')] })), ['tg=30000 t2=35000', 'inclusive=35000'])
})
test('Vorwegabzug: Position beim Gewerbemieter nicht vereinbart', () => {
  assert.deepEqual(cell(settle({ costItems: [item({ notAgreedTenancyIds: ['tg'] })] })), ['tg=0 t1=35000 t2=35000', 'notAgreed=30000'])
})
test('Vorwegabzug nach Einheiten: Gewerbemieter mit Pauschale und Wohnungsmieter mit Inklusivmiete, je Gruppe ein Grund', () => {
  assert.deepEqual(cell(settle({ costItems: [item({ key: 'units' })], tenancies: [tenancy('tg', 'g1', { costModel: 'flatRate' }), tenancy('t1', 'w1', { costModel: 'inclusive' }), tenancy('t2', 'w2')] })), ['t2=35000', 'flatRate=30000 inclusive=35000'])
})
test('Vorwegabzug von einem Cent: Auch der einzelne Cent des Gewerbemieters mit Pauschale steht unter seinem Grund', () => {
  assert.deepEqual(cell(settle({ costItems: [item({ amountCents: 100001, commercialShare: { mode: 'amount', amountCents: 1 } })], tenancies: [tenancy('tg', 'g1', { costModel: 'flatRate' }), tenancy('t1', 'w1'), tenancy('t2', 'w2')] })), ['t1=50000 t2=50000', 'flatRate=1'])
})
