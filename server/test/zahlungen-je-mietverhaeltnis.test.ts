// Die Zahlungen eines Mietverhältnisses (#1084, `paymentsOfTenancy` in rentAllocation.ts) sind dieselben wie
// `payments.filter((p) => p.tenancyId === id)`, in derselben Reihenfolge und als eigene Liste; aus einer eingefrorenen
// Liste einmal je Liste gesammelt. Dazu: Ein eingefrorener Bestand gibt die Zahlungen eines Objekts eingefroren zurück
// (`narrowToProperty`), damit das Gesammelte greift.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paymentsOfTenancy } from '../src/rentAllocation.ts'
import { narrowToProperty, type SnapshotPayment, type SnapshotTenancy } from '../src/snapshot.ts'
import { deepFreeze } from '../src/db/stockCache.ts'
import { rentTenancy } from '../testing/rentStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

const pay = (id: string, date: string, amountCents: number, tenancyId: string): SnapshotPayment => ({ id, tenancyId, date, amountCents })

test('paymentsOfTenancy: wie der Filter, offen und eingefroren, als eigene Liste', () => {
  const rnd = makeRng(1084)
  for (let run = 0; run < 50; run++) {
    const ids = ['a', 'b', 'c', 'd']
    const payments = Array.from({ length: Math.floor(rnd() * 80) }, (_, i) =>
      pay(`p${i}`, `2024-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-15`, 1000 + i, ids[Math.floor(rnd() * ids.length)] ?? 'a'))
    const frozen = deepFreeze(structuredClone(payments))
    for (const id of [...ids, 'fehlt']) {
      const expected = payments.filter((p) => p.tenancyId === id)
      assert.deepEqual(paymentsOfTenancy(payments, id), expected)
      const fromFrozen = paymentsOfTenancy(frozen, id)
      assert.deepEqual(fromFrozen, expected)
      // Eine eigene Liste: Wer sie verändert, verändert nicht das Gesammelte.
      fromFrozen.push(pay('neu', '2024-01-01', 1, id))
      assert.deepEqual(paymentsOfTenancy(frozen, id), expected)
    }
  }
})

test('narrowToProperty: aus einem eingefrorenen Bestand die Zahlungen des Objekts eingefroren, sonst wie bisher', () => {
  const source = {
    units: [{ id: 'u1', propertyId: 'o1', name: 'EG', areaM2: 50, participates: true }, { id: 'u2', propertyId: 'o2', name: 'OG', areaM2: 50, participates: true }],
    tenancies: [rentTenancy({ id: 't1', unitId: 'u1' }), rentTenancy({ id: 't2', unitId: 'u2' })] satisfies SnapshotTenancy[],
    costItems: [], meters: [], readings: [],
    payments: [pay('p1', '2024-01-03', 100, 't1'), pay('p2', '2024-01-03', 200, 't2'), pay('p3', '2024-02-03', 300, 't1')],
    closedSettlements: [],
  }
  const open = narrowToProperty(source, 'o1')
  assert.deepEqual(open.payments.map((p) => p.id), ['p1', 'p3'])
  assert.equal(Object.isFrozen(open.payments), false)
  const frozen = narrowToProperty(deepFreeze(structuredClone(source)), 'o1')
  assert.deepEqual(frozen.payments.map((p) => p.id), ['p1', 'p3'])
  assert.equal(Object.isFrozen(frozen.payments), true)
  assert.equal(Object.isFrozen(frozen.tenancies), false, 'die übrigen Listen bleiben Kopien')
})
