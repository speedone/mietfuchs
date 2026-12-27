// Besitzzeit bei Kauf im Jahr (#1340, #1346; server/src/ownedWindow.ts `ownedShares`): der Teil eines Mieters mit
// Pauschale und der Rest des Hauptzählers, den eine selbstgenutzte Wohnung ohne Zähler trägt (#1331). Gebaute Fälle zu
// Stellen, an denen ein kleiner Fehler von keinem Test bemerkt wurde. Jeder Sollwert von Hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import type { snapshotFor } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'

type Source = Parameters<typeof snapshotFor>[0]
type Tenancy = Source['tenancies'][number]
const H = 'h'
const tenancy = (id: string, unitId: string, over: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {},
  baseRents: [{ from: '2024-01', monthlyCents: 20000 }], ...over,
})

const HIGH = { from: '2020-01', monthlyCents: 1000000, source: 'Mietspiegel', sourceDate: '2024-01-01' }
// Der Anteil des verbilligten Mieters an der Position in der Besitzzeit, wie ihn der Rechenweg der Steuer nennt.
function shareText(source: Source, costItemId: string): string {
  const entry = taxReportFor(source, H, 2026).expenses.items.find((i) => i.costItemId === costItemId) ?? assert.fail('Position fehlt')
  const found = entry.steps.flatMap((x) => [...x.value.matchAll(/^(-?[\d.]+,\d\d) € Anteil .* laut Abrechnung/g)])
  assert.equal(found.length, 1, JSON.stringify(entry.steps))
  return found[0]?.[1] ?? ''
}
// Wasser nach Verbrauch: der verbilligte Mieter B mit Zähler, Mieter A mit Zähler, eine selbstgenutzte Wohnung ohne Zähler
// und der Hauptzähler; abgelesen am 31.12.2025, 30.06.2026 und 31.12.2026. Kauf am 01.07.2026: Die Besitzzeit ist genau
// die zweite Jahreshälfte der Ablesungen.
const water = (amountCents: number, main: [number, number], a: [number, number], b: [number, number]): Source => {
  const reads = (meterId: string, [mid, end]: [number, number]) => [['2025-12-31', 0], ['2026-06-30', mid], ['2026-12-31', end]].map(([date, value]) => ({ id: `${meterId}-${date}`, meterId, date: String(date), value: Number(value) }))
  return {
    properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, ownershipTransferOn: '2026-07-01' }],
    units: [
      { id: 'b', propertyId: H, name: 'B', areaM2: 50, participates: true, localRents: [HIGH] },
      { id: 'a', propertyId: H, name: 'A', areaM2: 50, participates: true, localRents: [] },
      { id: 'e', propertyId: H, name: 'E', areaM2: 50, participates: false, selfUsed: true, selfPersons: 2, localRents: [] },
    ],
    tenancies: [tenancy('B', 'b'), tenancy('A', 'a')],
    costItems: [{ id: 'w', propertyId: H, period: calendarPeriod(2026), category: 'Wasser/Abwasser', description: 'w', amountCents, key: 'meter', meterType: 'kaltwasser' }],
    meters: [['mb', 'b'], ['ma', 'a'], ['h', null]].map(([id, unitId]) => ({ id: String(id), propertyId: H, name: String(id), unitId, type: 'kaltwasser' as const, unit: 'm³' })),
    readings: [...reads('h', main), ...reads('ma', a), ...reads('mb', b)], payments: [], closedSettlements: [],
  }
}

test('Besitzzeit: Rest des Hauptzählers als Eigenanteil, auch wenn der Hauptzähler im Jahr weniger als 1 m³ misst', () => {
  // Hauptzähler 0,3 m³ bis 30.06. und 0,6 m³ danach (0,9 im Jahr). B misst 0,15 + 0,15, A nichts. Wasser 900 €: B trägt
  // 0,3/0,9 = 300 €, der Rest (0,6 m³, 600 €) ist Eigenanteil der selbstgenutzten Wohnung ohne Zähler.
  // In der Besitzzeit misst der Hauptzähler 0,6 m³, davon B 0,15: Anteil B an der Position 900 € × 0,15/0,6 = 225,00 €.
  // Fiele der Rest unter den Tisch (Eigenanteil wie der Durchschnitt), bliebe es beim Anteil des Jahres, 300,00 €.
  assert.equal(shareText(water(90000, [0.3, 0.9], [0, 0], [0.15, 0.3]), 'w'), '225,00')
})

test('Besitzzeit: In ihr kann der Rest des Hauptzählers größer sein als im ganzen Jahr; der Eigenanteil daran zählt dann mehrfach', () => {
  // Hauptzähler 100 m³ je Halbjahr. A misst 150 m³ im ersten Halbjahr und danach nichts, B 10 + 10. Im Jahr: Wohnungen 170,
  // Rest 30. Wasser 2.000 €: A 1.500 €, B 200 €, Eigenanteil am Rest 300 €.
  // Im ersten Halbjahr zeigen die Wohnungen mehr als der Hauptzähler (Rest 0), im zweiten ist der Rest 100 - 10 = 90 m³,
  // dreimal der Rest des Jahres. In der Besitzzeit misst der Hauptzähler 100 m³, davon B 10: Anteil B an der Position
  // 2.000 € × 10/100 = 200,00 €. Auf den Rest des Jahres begrenzt (30 statt 90 m³), wären es 2.000 € × 100/400 = 500,00 €.
  assert.equal(shareText(water(200000, [100, 200], [150, 150], [10, 20]), 'w'), '200,00')
})

test('Besitzzeit: Der Eigenanteil am Rest des Hauptzählers ist nie mehr als der Rest, auch wenn der Eigenanteil auf den Cent aufgerundet ist', () => {
  // Ohne Mieter A, dafür eine zweite selbstgenutzte Wohnung F mit Zähler: 7 m³ im ersten Halbjahr, danach nichts.
  // Hauptzähler 10 m³ je Halbjahr, B 1 + 5. Im Jahr: B 6, F 7, Rest 7 (Eigenanteil der Wohnung ohne Zähler).
  // Wasser 599,98 €: B 59.998 × 6/20 = 17.999,4, also 179,99 €; Eigenanteil 41.998,6, aufgerundet 419,99 €.
  // Aus dem Betrag zurückgerechnet, wäre der Eigenanteil am Rest 41.999/59.998 × 20 - 7 = 7,00013 m³, mehr als der Rest: es
  // bleibt beim ganzen Rest. In der Besitzzeit: B 5 von 6 m³ (17.999 × 5/6 = 14.999,17), eigen 0 + 5 von 7 + 7 m³
  // (41.999 × 5/14 = 14.999,64). Anteil B an der Position: 59.998 × 14.999,17 / 29.998,81 = 29.998,52, also 299,99 €.
  // Mit 7,00013 statt 7 m³ wäre der eigene Teil 14.999,86 und der Anteil B 29.998,31, also 299,98 €.
  const base = water(59998, [10, 20], [0, 0], [1, 6])
  const source: Source = {
    ...base,
    units: [...base.units.filter((u) => u.id !== 'a'), { id: 'f', propertyId: H, name: 'F', areaM2: 50, participates: false, selfUsed: true, selfPersons: 1, localRents: [] }],
    tenancies: base.tenancies.filter((t) => t.id !== 'A'),
    meters: [...base.meters.filter((m) => m.id !== 'ma'), { id: 'mf', propertyId: H, name: 'mf', unitId: 'f', type: 'kaltwasser', unit: 'm³' }],
    readings: [...base.readings.filter((r) => r.meterId !== 'ma'), ...[['2025-12-31', 0], ['2026-06-30', 7], ['2026-12-31', 7]].map(([date, value]) => ({ id: `mf-${date}`, meterId: 'mf', date: String(date), value: Number(value) }))],
  }
  assert.equal(shareText(source, 'w'), '299,99')
})

test('Besitzzeit: Der Teil eines Mieters mit Pauschale zählt mit dessen Tagen', () => {
  // Gartenpflege 1.200 € nach Fläche, zwei Wohnungen zu 50 m². A wohnt das ganze Jahr und rechnet ab: 600 €. B zieht am
  // 01.07.2026 ein und zahlt eine Pauschale: Sein Teil, 600 € × 184/365 = 302,47 €, bleibt beim Vermieter; Januar bis Juni
  // steht B leer (297,53 €). Kauf am 01.07.: In der Besitzzeit liegen von A 600 € × 184/365 = 302,47 €, der Teil der
  // Pauschale ganz (302,47 €), vom Leerstand nichts. Anteil A an der Position: 1.200 € × 302,47 / 604,93 = 600,00 €.
  // Zählte der Teil der Pauschale wie A (184/365), wären es 1.200 € × 302,47 / 454,93 = 797,83 €.
  const source: Source = {
    properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, ownershipTransferOn: '2026-07-01' }],
    units: [
      // Die ortsübliche Miete von A ist so hoch, dass A der verbilligte Mieter ist; an seinem Anteil hängt der Rechenweg.
      { id: 'a', propertyId: H, name: 'A', areaM2: 50, participates: true, localRents: [{ from: '2020-01', monthlyCents: 1000000, source: 'Mietspiegel', sourceDate: '2024-01-01' }] },
      { id: 'b', propertyId: H, name: 'B', areaM2: 50, participates: true, localRents: [] },
    ],
    tenancies: [tenancy('A', 'a'), tenancy('B', 'b', { start: '2026-07-01', costModel: 'flatRate', flatRates: [{ from: '2026-07', monthlyCents: 5000 }] })],
    costItems: [{ id: 'g', propertyId: H, period: calendarPeriod(2026), category: 'Gartenpflege', description: 'g', amountCents: 120000, key: 'area' }],
    meters: [], readings: [], payments: [], closedSettlements: [],
  }
  const entry = taxReportFor(source, H, 2026).expenses.items.find((i) => i.costItemId === 'g') ?? assert.fail('Position fehlt')
  const found = entry.steps.flatMap((x) => [...x.value.matchAll(/^(-?[\d.]+,\d\d) € Anteil .* laut Abrechnung/g)])
  assert.equal(found.length, 1, JSON.stringify(entry.steps))
  assert.equal(found[0]?.[1], '600,00')
})
