// Besitzzeit und Belegung (#1345): Die leeren Tage der Besitzzeit kommen aus der Belegung des **Jahres**, nicht aus der
// der gefragten Spanne. Ein gebauter Fall zu einem Fehler, den kein Test und kein Vergleichslauf fand (in `vacantRanges`
// die Belegung nur der Besitzzeit gefragt): in der Anlage V 268,55 € zu viel unentgeltlicher Teil.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import { vacantRanges } from '../src/ownedWindow.ts'
import { snapshotFor, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'

type TaxSource = Parameters<typeof snapshotFor>[0]
const YEAR = { from: '2025-01-01', to: '2025-12-31' }
// Wohnung a: bis 31.03. vermietet (90 Tage), vom 01.04. bis 30.06. selbstgenutzt (91 Tage), ab 01.07. wieder vermietet (184
// Tage). Das Mietverhältnis A läuft durch. Seine Kostentage sind der erste vermietete Abschnitt des Jahres (bis 31.03.); die
// Zeit ab 01.07. ist Leerstand, obwohl A dort wohnt.
const USAGE: SnapshotUnit['usageChanges'] = [{ from: '2025-04-01', usage: 'eigen' }, { from: '2025-07-01', usage: 'vermietet' }]
const tenancy = (id: string, unitId: string): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 2, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 60000 }],
})

test('Besitzzeit: Leerstand in einer Spanne folgt den Kostentagen des Jahres, nicht denen der Spanne', () => {
  const u: SnapshotUnit = { id: 'a', name: 'a', areaM2: 50, participates: true, usageChanges: USAGE }
  // Nur nach der zweiten Jahreshälfte gefragt: Sie bleibt Leerstand. In einer Belegung nur dieser Hälfte begänne A dort neu zu halten.
  assert.deepEqual(vacantRanges(u, [tenancy('A', 'a')], YEAR, { from: '2025-07-01', to: '2025-12-31' }), [{ from: '2025-07-01', to: '2025-12-31' }])
  assert.deepEqual(vacantRanges(u, [tenancy('A', 'a')], YEAR, { from: '2025-01-01', to: '2025-06-30' }), [])
  // Ein Teil des Leerstands
  assert.deepEqual(vacantRanges(u, [tenancy('A', 'a')], YEAR, { from: '2025-06-01', to: '2025-07-31' }), [{ from: '2025-07-01', to: '2025-07-31' }])
})

test('Anlage V bei Kauf am 01.07.: Die Tage von A nach der Eigennutzung zählen neben dem verbilligten Mieter, sein unentgeltlicher Teil sind 402,84 €', () => {
  // Zwei Wohnungen, je 600 € Miete bei 2.000 € ortsüblich. Müllabfuhr 1.200 € nach Personen.
  //
  // Abrechnung des Jahres, Personentage: A 2 × 90 = 180; Eigennutzung von a 2 × 91 = 182; Leerstand von a 184 × 1 = 184;
  // B 2 × 365 = 730; zusammen 1.276. Anteil B: 1.200 € × 730 / 1.276 = 686,52 €; Eigenanteil 1.200 € × 182 / 1.276 = 171,16 €.
  //
  // Besitzzeit 01.07. bis 31.12. (184 Tage): Darin liegen von B 2 × 184 = 368 Personentage, von der Eigennutzung nichts. A wohnt in dieser
  // Zeit wieder in a, mit zwei Personen, 368 Personentage; die Abrechnung führt sie als Leerstand mit einer Person. Für die Steuer zählt,
  // wer dort wohnt (`asHeld` in ownedWindow.ts). Anteil B an der Position in der Besitzzeit: 368 / 736 = 1/2, also 600,00 €
  // (nach der Zählung der Abrechnung wären es 368 / 552 = 800,00 €).
  // Quote von B: (6 × 600 € Miete + 686,52 € × 6/12 Umlagen) / (6 × 2.000 €) = 3.943,26 / 12.000 = 32,8605 %, unter 50 %:
  // unentgeltlich 67,1395 %. Unentgeltlicher Teil: 600,00 € × 67,1395 % = 402,84 €. A bleibt ungekürzt, solange seine Umlagen ab 01.07. fehlen.
  //
  // Mit der Belegung nur der Besitzzeit gäbe es dort keinen Leerstand (A hielte ab 01.07. neu), und B stünde in der
  // Besitzzeit allein da: 1.200,00 € × 67,1395 % = 805,67 €.
  const local = { localRents: [{ from: '2020-01', monthlyCents: 200000, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }
  const source: TaxSource = {
    properties: [{ id: 'o1', kind: 'mfh', cableBuiltBeforeDec2021: null, ownershipTransferOn: '2025-07-01' }],
    units: [
      { id: 'a', propertyId: 'o1', name: 'A', areaM2: 50, participates: true, selfPersons: 2, usageChanges: USAGE, ...local },
      { id: 'b', propertyId: 'o1', name: 'B', areaM2: 50, participates: true, ...local },
    ],
    tenancies: [tenancy('A', 'a'), tenancy('B', 'b')],
    costItems: [{ id: 'm', propertyId: 'o1', period: calendarPeriod(2025), category: 'Müllabfuhr', description: 'Müll', amountCents: 120000, key: 'persons' }],
    meters: [], readings: [], payments: [], closedSettlements: [],
  }
  const report = taxReportFor(source, 'o1', 2025, undefined, { asOf: '2027-01-01' })
  const item = report.expenses.items.find((i) => i.costItemId === 'm') ?? assert.fail('Position fehlt')
  assert.equal(item.gratuitousCents, 40284)
  assert.equal(report.expenses.privateCents, 0, 'Eigennutzung vor dem Kauf ist nicht die eigene (#1434)')
  assert.ok(item.steps?.some((s) => s.value.startsWith('600,00 € statt 800,00 € Anteil B laut Abrechnung × 67,14 % = 402,84 € unentgeltlich')), JSON.stringify(item.steps))
  const b = report.cheapRent?.units.find((u) => u.unitId === 'b')?.tenancies[0] ?? assert.fail('Quote von B fehlt')
  assert.deepEqual([b.baseRentCents, b.chargesCents, b.comparisonCents, b.quotePercent], [360000, 34326, 1200000, 32.86])
})
