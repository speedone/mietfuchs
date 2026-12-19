// Sortierwerte der Mietverhältnisse (#1051). K7 der Durchsicht: Im Einzugsmonat gilt die erste Stufe ab dem Folgemonat
// schon (dieselbe Regel wie die Belegung, occupancy.ts); sonst stand die Miete da, sortierte aber als leer ganz unten.
import { expect, test } from 'vitest'
import type { Tenancy } from '../../shared/types.ts'
import { occupancyRows } from './occupancy'
import { tenancyPrepaymentAt, tenancyRentAt } from './tenancyTable'

const tenancy = (patch: Partial<Tenancy> = {}): Tenancy => ({
  id: 't1', unitId: 'u1', tenantName: 'Mieter', persons: 1, personHistory: [{ from: '2026-03-15', persons: 1 }],
  start: '2026-03-15', end: null, prepayments: [{ from: '2026-04', monthlyCents: 20000 }], prepaymentOverrides: {},
  baseRents: [{ from: '2026-04', monthlyCents: 65000 }], ...patch,
})

test('Einzug am 15.03., erste Stufe ab 04: am 20.03. gilt sie schon, wie in der Belegung', () => {
  const t = tenancy()
  expect(tenancyRentAt(t, '2026-03-20')).toBe(65000)
  expect(tenancyPrepaymentAt(t, '2026-03-20')).toBe(20000)
  const row = occupancyRows([{ id: 'u1', propertyId: 'p', name: 'W', areaM2: 50, participates: true }], [t], '2026-03-20')[0]
  expect(row?.tenancies[0]?.rentCents).toBe(tenancyRentAt(t, '2026-03-20'))
})

test('eine Stufe zwei Monate nach dem Einzug gilt im Einzugsmonat nicht', () => {
  expect(tenancyRentAt(tenancy({ baseRents: [{ from: '2026-05', monthlyCents: 65000 }] }), '2026-03-20')).toBeNull()
})

test('ohne Staffel leer, nach dem Auszug der letzte Stand', () => {
  expect(tenancyRentAt(tenancy({ baseRents: [] }), '2026-03-20')).toBeNull()
  const former = tenancy({ start: '2020-01-01', end: '2024-06-30', baseRents: [{ from: '2020-01', monthlyCents: 50000 }, { from: '2023-01', monthlyCents: 55000 }] })
  expect(tenancyRentAt(former, '2026-12-19')).toBe(55000)
})
