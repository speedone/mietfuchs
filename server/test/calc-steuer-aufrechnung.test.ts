// Aufrechnung im Anschreiben über den Jahreswechsel (#1013): Die Abrechnung 2025 geht im Januar 2027 hinaus und rechnet
// ihr Guthaben gegen die offene Grundmiete Dezember 2026 auf. Die beiden gebundenen Buchungen tragen das Versanddatum.
// Steuerlich fließt beides mit der Aufrechnung zu bzw. ab (§ 11 Abs. 1 Satz 1, Abs. 2 Satz 1 EStG; die Aufrechnung ist
// eine Leistung an Erfüllungs statt): die Dezembermiete als Miete für ein früheres Jahr im Jahr 2027 (Zeile wie jede
// nachgezahlte Miete), das Guthaben als Erstattung aus der Abrechnung ebenfalls 2027. Das Jahr 2026 bleibt unberührt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import type { SnapshotTenancy } from '../src/snapshot.ts'
import { CALENDAR_RULES } from '../../shared/period.ts'
import type { TaxSource } from '../testing/taxStock.ts'
import { offsetBookings, planOffsets } from '../src/letterOffset.ts'

type Pay = TaxSource['payments'][number]
let seq = 0
const pay = (date: string, amountCents: number, over: Partial<Pay> = {}): Pay => ({ id: `p${String(++seq).padStart(4, '0')}`, tenancyId: 't', date, amountCents, kind: 'rent', ...over })
const monthly = (year: number, months: number, amountCents: number): Pay[] =>
  Array.from({ length: months }, (_, i) => pay(`${year}-${String(i + 1).padStart(2, '0')}-03`, amountCents))

// 600 € Kaltmiete und 200 € Vorauszahlung seit 2025; 2026 zahlt der Mieter Januar bis November, der Dezember bleibt offen.
const tenancy: SnapshotTenancy = {
  id: 't', unitId: 'eg', tenantName: 'Mieter t', persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
  prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 60000 }],
}
const source = (payments: Pay[]): TaxSource => ({
  properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
  units: [{ id: 'eg', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
  tenancies: [tenancy], costItems: [], meters: [], readings: [], payments, closedSettlements: [],
}) as TaxSource

// 2027 hat er noch nichts gezahlt; an der Zahl ändert die Aufrechnung so nur, was sie selbst bucht.
const base = [...monthly(2025, 12, 80000), ...monthly(2026, 11, 80000)]
// Die Buchungen aus der Aufrechnung von 500 € am 20.01.2027, gebaut wie beim Versand (Durchsicht G-S6: über
// `offsetBookings`, die Zeilen von `bookOffsets`, nicht von Hand nachgestellt).
const offset: Pay[] = offsetBookings(
  planOffsets({ t: { offset: { months: [{ month: '2026-12', cents: 50000 }], cents: 50000, creditCents: 50000, openAfterCents: 30000 } } }, new Map([['t', 'Mieter t']]), () => [{ month: '2026-12', cents: 60000 }]),
  { designation: 'objekt:objekt-1|2025-01', sentAt: '2027-01-20' }, () => `a${String(++seq).padStart(4, '0')}`,
).map(({ component, note: _note, ...p }) => ({ ...p, ...(component ? { designatedComponent: component } : {}) }))

test('#1013: Aufrechnung im Januar gegen die Grundmiete Dezember: Zufluss und Erstattung 2027, 2026 unberührt', () => {
  const without = source(base)
  const withOffset = source([...base, ...offset])
  assert.deepEqual(taxReportFor(withOffset, 'objekt-1', 2026).income, taxReportFor(without, 'objekt-1', 2026).income, '2026 ändert sich nicht')

  const before = taxReportFor(without, 'objekt-1', 2027).income
  const after = taxReportFor(withOffset, 'objekt-1', 2027).income
  const r0 = before.received ?? assert.fail('received fehlt')
  const r1 = after.received ?? assert.fail('received fehlt')
  assert.equal(r1.formerYearsCents - r0.formerYearsCents, 50000, 'die Grundmiete Dezember 2026 fließt 2027 zu, als Miete für ein früheres Jahr')
  assert.equal(r1.rentCents - r0.rentCents, 0, 'die Miete 2027 bleibt, wie sie war')
  assert.equal(r1.allocationsCents - r0.allocationsCents, 0, 'keine Vorauszahlung aus der Aufrechnung (BGH VIII ZR 258/09)')
  assert.equal(after.settlementRefundsCents - before.settlementRefundsCents, 50000, 'das Guthaben gilt 2027 als erstattet')
  assert.equal(after.paidCents - before.paidCents, 0, 'kein Geld geflossen: Zufluss und Erstattung gleichen sich aus')
})
