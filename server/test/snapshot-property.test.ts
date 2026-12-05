// Der Schnappschuss eines Objekts (#92): `narrowToProperty` ist die einzige Stelle, die einen
// Bestand auf ein Objekt eingrenzt. Geprüft wird je Sammlung, dass genau das Objekt bleibt und
// nichts vom anderen durchrutscht. Die Invariante in calc.test.ts prüft dasselbe rechnend.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { narrowToProperty, snapshotFor, snapshotOf, type PropertyScopedSource } from '../src/snapshot.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'

// Kennungen der Zahlungen (#281: Die Tilgung braucht sie als Nachrang beim Sortieren).
let paymentSeq = 0
const pid = (): string => `p${String(++paymentSeq).padStart(4, '0')}`


const tenancy = (id: string, unitId: string) => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})

// Zwei Objekte, jedes mit Wohnung, Mietverhältnis, Zahlung, Wohnungszähler, Hauptzähler,
// Ablesungen, Kostenposition und einem Abschluss für dasselbe Jahr.
const source: PropertyScopedSource = {
  units: [
    { id: 'a-w', propertyId: 'A', name: 'A-EG', areaM2: 50, participates: true },
    { id: 'b-w', propertyId: 'B', name: 'B-EG', areaM2: 70, participates: true },
  ],
  tenancies: [tenancy('a-t', 'a-w'), tenancy('b-t', 'b-w')],
  costItems: [
    { id: 'a-k', propertyId: 'A', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'A', amountCents: 100, key: 'area' },
    { id: 'b-k', propertyId: 'B', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'B', amountCents: 200, key: 'area' },
  ],
  meters: [
    { id: 'a-m', propertyId: 'A', unitId: 'a-w', type: 'kaltwasser' },
    { id: 'a-haupt', propertyId: 'A', unitId: null, type: 'kaltwasser' },
    { id: 'b-haupt', propertyId: 'B', unitId: null, type: 'kaltwasser' },
  ],
  readings: [
    { meterId: 'a-m', date: '2025-12-31', value: 10 },
    { meterId: 'a-haupt', date: '2025-12-31', value: 30 },
    { meterId: 'b-haupt', date: '2025-12-31', value: 50 },
  ],
  payments: [
    { id: pid(), tenancyId: 'a-t', date: '2025-01-05', amountCents: 1000 },
    { id: pid(), tenancyId: 'b-t', date: '2025-01-05', amountCents: 2000 },
  ],
  closedSettlements: [
    { propertyId: 'A', period: calendarPeriod(2024), closedAt: '2025-01-15T10:00:00.000Z', selfUsedShareCents: 1, prepaymentCents: 10, prepaymentOverridden: false },
    { propertyId: 'B', period: calendarPeriod(2024), closedAt: '2025-01-15T10:00:00.000Z', selfUsedShareCents: 2, prepaymentCents: 20, prepaymentOverridden: true },
  ],
}

const ids = (rows: readonly { id?: string }[]) => rows.map((r) => r.id)

test('Objekt: die Wurzeln bleiben, die ihr Objekt tragen', () => {
  const a = narrowToProperty(source, 'A')
  assert.deepEqual(ids(a.units), ['a-w'])
  assert.deepEqual(ids(a.costItems), ['a-k'])
  // Auch der Hauptzähler: Er hat keine Wohnung, gehört aber zum Objekt.
  assert.deepEqual(ids(a.meters), ['a-m', 'a-haupt'])
})

test('Objekt: was erbt, folgt seiner Wurzel', () => {
  const b = narrowToProperty(source, 'B')
  assert.deepEqual(ids(b.tenancies), ['b-t'], 'Mietverhältnis über seine Wohnung')
  assert.deepEqual(b.payments.map((p) => p.amountCents), [2000], 'Zahlung über ihr Mietverhältnis')
  assert.deepEqual(b.readings.map((r) => r.value), [50], 'Ablesung über ihren Zähler, auch am Hauptzähler')
})

test('Objekt: der Abschluss desselben Jahres im anderen Objekt gilt nicht', () => {
  const snapshot = snapshotFor(source, 'A', calendarYearPeriod(2024))
  assert.deepEqual(snapshot.closedSettlement, { selfUsedShareCents: 1, prepaymentCents: 10, prepaymentOverridden: false, selfUseByItem: null, itemTotals: null })
  assert.equal(snapshot.propertyId, 'A')
})

test('Objekt: ein Schnappschuss ohne Objekt sagt das', () => {
  // Der Stand vor den Objekten, wie ihn Regression und Umstieg rechnen.
  assert.equal(snapshotOf(narrowToProperty(source, 'A'), 2025).propertyId, null)
})

test('Objekt: ein unbekanntes Objekt ergibt einen leeren Bestand und keinen fremden', () => {
  const x = narrowToProperty(source, 'gibt-es-nicht')
  assert.deepEqual([x.units, x.tenancies, x.costItems, x.meters, x.readings, x.payments, x.closedSettlements], [[], [], [], [], [], [], []])
})

// #334: Das Land des Objekts und die Fälligkeit am Mietverhältnis kommen in den Schnappschuss; ohne Land `null`.
test('Fälligkeit (#334): Land des Objekts und Fälligkeit des Mietverhältnisses stehen im Schnappschuss', () => {
  const withTerms: PropertyScopedSource = {
    ...source,
    tenancies: [{ ...tenancy('a-t', 'a-w'), rentDue: 'dayOfMonth', rentDueDay: 15, firstRentAtStart: true }, tenancy('b-t', 'b-w')],
  }
  const properties = [{ id: 'A', kind: 'mfh' as const, cableBuiltBeforeDec2021: null, state: 'NW' as const }, { id: 'B', kind: 'mfh' as const, cableBuiltBeforeDec2021: null }]
  const a = snapshotFor({ ...withTerms, properties }, 'A', calendarYearPeriod(2025))
  assert.equal(a.property?.state, 'NW')
  const [t] = a.tenancies
  assert.deepEqual([t?.rentDue, t?.rentDueDay, t?.firstRentAtStart], ['dayOfMonth', 15, true])
  const b = snapshotFor({ ...withTerms, properties }, 'B', calendarYearPeriod(2025))
  assert.equal(b.property?.state, null)
  assert.deepEqual([b.tenancies[0]?.rentDue, b.tenancies[0]?.rentDueDay, b.tenancies[0]?.firstRentAtStart], [undefined, undefined, undefined])
})
