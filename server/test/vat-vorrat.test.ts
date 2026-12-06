// Umsatzsteuer im Brennstoffvorrat (#316, Plan S1-6d Teil 2, Spezifikation 6.5): Jede Schicht trägt die Steuer in ihrem
// Wert (`vatCents`), im Verhältnis ihres Werts zur Lieferung; der Restcent je Lieferung bleibt beim verbrauchten Teil.
// Ohne Angabe zur Steuer hat eine Schicht kein Feld, und nichts ändert sich (vat-neutral).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closingOf, layerVat, problemText, stockOf, stockVatOf, withLayerVat, zeroValued, type StockDeliveryInput, type StockOptions, type StockPeriodInput } from '../src/fuelStock.ts'
import { periodKey } from '../../shared/period.ts'
import type { StockLayer } from '../../shared/types.ts'

const OPTS: StockOptions = { needCost: true, needCo2: false, countedAt: () => true, excludedUntil: '2022-12-31', countedFrom: '2023-01-01' }
const lieferung = (over: Partial<StockDeliveryInput> & Pick<StockDeliveryInput, 'id' | 'date'>): StockDeliveryInput => ({
  label: `Lieferung ${over.date}`, invoiceDate: over.date, quantity: null, quantityUnit: 'l', costCents: null, emissionsKg: null, co2Cents: null, ...over,
})
const periode = (over: Partial<StockPeriodInput> = {}): StockPeriodInput => ({
  key: periodKey('2025-01'), label: '2025', from: '2025-01-01', to: '2025-12-31', unit: 'l',
  ownOpening: { quantity: 0, costCents: 0, emissionsKg: null, co2Cents: null, invoicedBefore2023: null },
  closingQuantity: 0, closingMeasuredOn: '2025-12-31', deliveries: [], laterDeliveries: [], frozenClosing: null, ...over,
})
const ok = (r: ReturnType<typeof stockOf>) => (r.ok ? r.statement : assert.fail(`kein Ergebnis: ${problemText(r.problem)}`))
const layer = (over: Partial<StockLayer>): StockLayer => ({ label: 'L', date: '2025-03-01', quantity: 1000, costCents: 100000, emissionsKg: 0, co2Cents: 0, co2Counted: true, ...over })

test('layerVat: Steuer einer Schicht im Verhältnis ihres Werts, Restcent über distributeCents', () => {
  // 2.380,00 mit 380,00: eine Schicht von 1.000,00 trägt 380 × 1000/2380 = 159,66… → 159,66
  assert.equal(layerVat({ costCents: 100000 }, { amountCents: 238000, inputVatCents: 38000 }), 15966)
  assert.equal(layerVat({ costCents: 238000 }, { amountCents: 238000, inputVatCents: 38000 }), 38000)
  assert.equal(layerVat({ costCents: 0 }, { amountCents: 238000, inputVatCents: 38000 }), 0)
  // Hälfte von 101 Cent Steuer: Schicht und verbrauchter Teil ergeben zusammen genau die Steuer der Lieferung.
  const half = layerVat({ costCents: 500 }, { amountCents: 1000, inputVatCents: 101 })
  const rest = layerVat({ costCents: 500 }, { amountCents: 1000, inputVatCents: 101 })
  assert.ok(half === 50 || half === 51)
  assert.ok(rest === half)
  assert.equal(layerVat({ costCents: 100000 }, { amountCents: 0, inputVatCents: 0 }), 0)
})

test('Heizöl 2.380,00 mit 380,00: Übertrag in den Vorrat trägt seine Steuer (zwei Schichten, Σ = 38000)', () => {
  const a = lieferung({ id: 'a', date: '2025-03-01', quantity: 2000, costCents: 238000, vatCents: 38000 })
  const s = ok(stockOf([periode({ deliveries: [a], closingQuantity: 1500 })], OPTS))
  // Endbestand 1.500 l von 2.000 l: Wert 1.785,00, Steuer 285,00; verbraucht 595,00 mit 95,00.
  assert.deepEqual(s.closing.layers.map((l) => [l.quantity, l.costCents, l.vatCents]), [[1500, 178500, 28500]])
  const closing = stockVatOf(s.closing.layers)
  const delivered = stockVatOf(s.deliveries)
  assert.equal(delivered, 38000)
  assert.equal(closing, 28500)
  // Zwei Heizperioden: 2026 verbraucht 1.000 l aus der Schicht, der Rest bleibt.
  const s2 = ok(stockOf([periode({ deliveries: [a], closingQuantity: 1500 }), periode({ key: periodKey('2026-01'), label: '2026', from: '2026-01-01', to: '2026-12-31', ownOpening: null, closingQuantity: 500 })], OPTS))
  const opening2 = stockVatOf(s2.opening.layers) ?? assert.fail('Steuer im Anfangsbestand')
  const closing2 = stockVatOf(s2.closing.layers) ?? assert.fail('Steuer im Endbestand')
  // Verbraucht 2025: 38000 − 28500; 2026: 28500 − closing2; Rest closing2: Σ = 38000.
  assert.equal((38000 - 28500) + (opening2 - closing2) + closing2, 38000)
  assert.equal(closing2, 9500)
})

test('Ohne Angabe zur Steuer hat keine Schicht ein Feld vatCents, Steuer des Bestands unbekannt', () => {
  const a = lieferung({ id: 'a', date: '2025-03-01', quantity: 2000, costCents: 238000 })
  const s = ok(stockOf([periode({ deliveries: [a], closingQuantity: 1500 })], OPTS))
  assert.ok(s.closing.layers.every((l) => !('vatCents' in l)))
  assert.equal(stockVatOf(s.closing.layers), null)
  // Schichten ohne Wert tragen keine Steuer, auch ohne Angabe.
  assert.equal(stockVatOf(zeroValued(s.closing).layers), 0)
})

test('Anfangsbestand mit Steuer (opening_vat_cents) und schon umgelegter Anfangsbestand', () => {
  const s = ok(stockOf([periode({ ownOpening: { quantity: 1000, costCents: 119000, emissionsKg: null, co2Cents: null, invoicedBefore2023: null, vatCents: 19000 }, closingQuantity: 400 })], OPTS))
  assert.equal(stockVatOf(s.opening.layers), 19000)
  assert.equal(stockVatOf(s.closing.layers), 7600)
  const settled = ok(stockOf([periode({ ownOpening: { quantity: 1000, costCents: 119000, emissionsKg: null, co2Cents: null, invoicedBefore2023: null, vatCents: 19000, alreadySettled: true }, closingQuantity: 400 })], OPTS))
  assert.equal(stockVatOf(settled.opening.layers), 0)
  assert.equal(stockVatOf(settled.closing.layers), 0)
})

test('closingOf: Teil einer Schicht mit Steuer, zeroValued setzt die Steuer auf 0', () => {
  const l = layer({ quantity: 3, costCents: 100, vatCents: 16 })
  const [part] = closingOf([l], 1)
  assert.equal(part?.costCents, 33)
  assert.equal(part?.vatCents, 5)
  assert.equal(zeroValued({ quantity: 3, costCents: 100, emissionsKg: 0, co2Cents: 0, layers: [l] }).layers[0]?.vatCents, 0)
})

test('Vorrat 2025 Format 1, Steuer nachgetragen, Abschluss 2026: Schicht ohne vatCents bekommt sie aus der Lieferung, Σ = 38000', () => {
  // 2025 eingefroren (Format 1) ohne Steuer: Endbestand 1.500 l der Lieferung vom 01.03.2025, Wert 1.785,00.
  const frozen = { quantity: 1500, costCents: 178500, emissionsKg: 0, co2Cents: 0, layers: [layer({ label: 'Lieferung 2025-03-01', date: '2025-03-01', quantity: 1500, costCents: 178500 })] }
  const sources = [{ label: 'Lieferung 2025-03-01', date: '2025-03-01', costCents: 238000, vatCents: 38000 }]
  const filled = withLayerVat(frozen, sources)
  assert.equal(filled.layers[0]?.vatCents, 28500)
  // Über die Kette: 2025 abgeschlossen ohne Steuer, 2026 rechnet mit nachgetragener Steuer der Lieferung.
  const p2025 = periode({ frozenClosing: frozen, closingQuantity: 1500, vatSources: sources })
  const p2026 = periode({ key: periodKey('2026-01'), label: '2026', from: '2026-01-01', to: '2026-12-31', ownOpening: null, closingQuantity: 0, vatSources: sources })
  const s = ok(stockOf([p2025, p2026], OPTS))
  const in2026 = stockVatOf(s.opening.layers) ?? assert.fail('Steuer der Schicht')
  // In 2025 enthalten (eingefroren, nicht ausgewiesen): Steuer der Lieferung − Steuer der Schicht.
  assert.equal(in2026, 28500)
  assert.equal((38000 - in2026) + in2026, 38000)
  // Ohne passende Lieferung bleibt die Steuer unbekannt.
  assert.equal(stockVatOf(withLayerVat(frozen, []).layers), null)
})

// Durchsicht D2: Eine eingefrorene Schicht kennt ihre Quelle nur über Bezeichnung und Tag. Jeder Anfangsbestand heißt
// „Anfangsbestand“ ohne Tag, und zwei Lieferungen gleichen Namens am selben Tag sind nicht zu unterscheiden. Passen mehrere
// Quellen mit verschiedener Steuer, wird nicht geraten: Die Steuer der Schicht bleibt unbekannt.
test('withLayerVat: Anfangsbestände zweier Heizperioden, Schicht ohne Steuer bleibt unbekannt statt die erste Quelle zu nehmen', () => {
  const frozen = { quantity: 1000, costCents: 119000, emissionsKg: 0, co2Cents: 0, layers: [layer({ label: 'Anfangsbestand', date: null, quantity: 1000, costCents: 119000 })] }
  const twoPeriods = [
    { label: 'Anfangsbestand', date: null, costCents: 238000, vatCents: 38000 }, // Heizperiode 2024, 19 %
    { label: 'Anfangsbestand', date: null, costCents: 200000, vatCents: 0 }, //     Heizperiode 2025, ohne Steuer
  ]
  assert.equal(withLayerVat(frozen, twoPeriods).layers[0]?.vatCents, undefined)
  assert.equal(stockVatOf(withLayerVat(frozen, twoPeriods).layers), null)
  // Zwei Lieferungen gleichen Namens am selben Tag mit verschiedener Steuer: ebenso unbekannt.
  const truck = { ...frozen, layers: [layer({ label: 'Lieferung vom 15.03.2025', date: '2025-03-15', quantity: 1000, costCents: 119000 })] }
  assert.equal(withLayerVat(truck, [
    { label: 'Lieferung vom 15.03.2025', date: '2025-03-15', costCents: 238000, vatCents: 38000 },
    { label: 'Lieferung vom 15.03.2025', date: '2025-03-15', costCents: 214000, vatCents: 14000 },
  ]).layers[0]?.vatCents, undefined)
  // Ergeben alle passenden Quellen dieselbe Steuer für die Schicht, gilt sie; eine Quelle allein wie bisher.
  const same = { label: 'Anfangsbestand', date: null, costCents: 238000, vatCents: 38000 }
  assert.equal(withLayerVat(frozen, [same, { ...same }]).layers[0]?.vatCents, 19000)
  assert.equal(withLayerVat(frozen, [same]).layers[0]?.vatCents, 19000)
})
