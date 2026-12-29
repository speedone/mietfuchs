// Positionen gleicher Kostenart in einer Zeile (#946). Der Schalter am Objekt fasst in der Aufstellung des Mieters
// (`Statement.combinedRows`) nur Positionen zusammen, die sich allein im Betrag unterscheiden: gleiche Kostenart, gleicher
// Umlageschlüssel und dieselbe Verteilung. `rows` und jede Zahl der Abrechnung bleiben, wie sie ohne Schalter sind.
//
// Z1 Beispiel: drei Rechnungen des Schornsteinfegers nach Fläche werden eine Zeile; nach Personen und mit anderen
//    Teilnehmern bleiben eigene Zeilen.
// Z2 Ohne Schalter (fehlend, `false`, `null`) ist die Abrechnung wortgleich wie ohne die Angabe.
// Z3 Invariante über Zufallsbestände (`randomTaxStock`, jede Position in zwei oder drei Teile zerlegt): Mit Schalter ist
//    die Abrechnung bis auf `combinedRows` gleich; je Mieter ist die Summe der zusammengefassten Zeilen gleich der Summe
//    der Einzelzeilen (Kosten, Anteil, Lohnanteil, Steuer), jede Position steht genau einmal, und jede Zeile fasst nur
//    Gleiches zusammen.
//
// Startwerte über INV_FROM/INV_TO, Vorgabe 1 bis 60.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { snapshotFor, snapshotOf, type SnapshotSource } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { categoryLabelOf } from '../../shared/includesWater.ts'
import type { SettlementRow, Statement } from '../../shared/types.ts'
import { combineRows } from '../src/combineRows.ts'
import { GEWERBE_ONLY_CATEGORY } from '../../shared/categories.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 60)

const P = calendarPeriod(2025)
const tenancy = (id: string, unitId: string, persons: number) => ({
  id, unitId, tenantName: id, persons, personHistory: [{ from: '2020-01-01', persons }], start: '2020-01-01', end: null,
  prepayments: [{ from: '2020-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [],
})
const stock = (): SnapshotSource => ({
  units: [
    { id: 'u1', name: 'EG', areaM2: 60, participates: true },
    { id: 'u2', name: 'OG', areaM2: 90, participates: true },
    { id: 'u3', name: 'DG', areaM2: 90, participates: true },
  ],
  tenancies: [tenancy('t1', 'u1', 2), tenancy('t2', 'u2', 1), tenancy('t3', 'u3', 3)],
  costItems: [
    { id: 's1', period: P, category: 'Schornsteinfeger', description: 'Kehrung Frühjahr', amountCents: 12000, key: 'area', labor35aCents: 9000 },
    { id: 'gs', period: P, category: 'Grundsteuer', description: 'Bescheid 2025', amountCents: 80000, key: 'area' },
    { id: 's2', period: P, category: 'Schornsteinfeger', description: 'Kehrung Herbst', amountCents: 8000, key: 'area', labor35aCents: 6000 },
    { id: 's3', period: P, category: 'Schornsteinfeger', description: 'Messung', amountCents: 4001, key: 'area' },
    { id: 's4', period: P, category: 'Schornsteinfeger', description: 'Nach Personen', amountCents: 3000, key: 'persons' },
    { id: 's5', period: P, category: 'Schornsteinfeger', description: 'Nur EG und OG', amountCents: 5000, key: 'area', participantUnitIds: ['u1', 'u2'] },
  ],
  meters: [], readings: [], payments: [], closedSettlements: [],
})
const settle = (combine: boolean | null | undefined) => {
  const base = snapshotOf(stock(), 2025)
  return computeSettlement({ ...base, property: { kind: 'mfh', cableBuiltBeforeDec2021: null, ...(combine === undefined ? {} : { combineSameCategory: combine }) } })
}
const statementOf = (s: ComputedSettlement, id: string): Statement => s.statements.find((x) => x.tenancyId === id) ?? assert.fail(`keine Abrechnung für ${id}`)

test('Z1: drei Rechnungen des Schornsteinfegers nach Fläche werden eine Zeile, abweichende bleiben eigene', () => {
  const st = statementOf(settle(true), 't1')
  const combined = st.combinedRows ?? assert.fail('keine zusammengefasste Aufstellung')
  assert.deepEqual(combined.map((r) => r.combines ?? [r.costItemId]), [['s1', 's2', 's3'], ['gs'], ['s4'], ['s5']])
  const row = combined[0] ?? assert.fail('keine Zeile')
  const parts = ['s1', 's2', 's3'].map((id) => st.rows.find((r) => r.costItemId === id) ?? assert.fail(id))
  assert.equal(row.category, 'Schornsteinfeger')
  assert.equal(row.description, '3 Positionen zusammengefasst')
  assert.equal(row.costItemId, 's1')
  assert.equal(row.totalCents, 24001)
  assert.equal(row.keyLabel, parts[0]?.keyLabel)
  assert.equal(row.basisText, parts[0]?.basisText)
  // Der Anteil ist die Summe der einzeln gerundeten Anteile, nie neu gerundet.
  assert.equal(row.shareCents, parts.reduce((a, r) => a + r.shareCents, 0))
  assert.equal(row.labor35aCents, parts.reduce((a, r) => a + (r.labor35aCents ?? 0), 0))
  const steps = row.steps ?? assert.fail('kein Rechenweg')
  assert.deepEqual(steps.map((s) => s.label), ['Zusammengefasst', 'Gesamtkosten', 'Umlageschlüssel', 'Anteil an der Verteilbasis', 'Ihr Anteil, Summe der Anteile je Position'])
  assert.equal(steps[1]?.value, '120,00 € + 80,00 € + 40,01 € = 240,01 €')
  assert.equal(steps[4]?.value, `${parts.map((r) => `${(r.shareCents / 100).toFixed(2).replace('.', ',')} €`).join(' + ')} = ${(row.shareCents / 100).toFixed(2).replace('.', ',')} €`)
  // `rows` bleibt je Position (Rechenweg, Kontrollansicht, § 35a EStG).
  assert.deepEqual(st.rows.map((r) => r.costItemId), ['s1', 'gs', 's2', 's3', 's4', 's5'])
})

test('Z1: steht keine Position mit einer gleichen zusammen, fehlt die zusammengefasste Aufstellung', () => {
  const base = snapshotOf({ ...stock(), costItems: stock().costItems.filter((c) => c.id !== 's2' && c.id !== 's3') }, 2025)
  const s = computeSettlement({ ...base, property: { kind: 'mfh', cableBuiltBeforeDec2021: null, combineSameCategory: true } })
  for (const st of s.statements) assert.equal('combinedRows' in st, false, st.tenancyId)
})

test('Z2: ohne Schalter ist die Abrechnung wortgleich', () => {
  const without = settle(undefined)
  assert.deepEqual(settle(false), without)
  assert.deepEqual(settle(null), without)
  for (const st of without.statements) assert.equal('combinedRows' in st, false)
  // Mit Schalter ändert sich nur `combinedRows`.
  const on = settle(true)
  assert.deepEqual({ ...on, statements: on.statements.map(({ combinedRows: _c, ...st }) => st) }, without)
})

// Jede Position (außer Abzügen des Betriebsstroms, die auf andere Positionen verweisen) in zwei oder drei Teile mit
// eigener Kennung, gleicher Verteilung und Teilbeträgen; der Lohnanteil anteilig, nie über dem Teil.
const splitItems = (source: TaxSource, rnd: () => number): TaxSource => ({
  ...source,
  costItems: source.costItems.flatMap((c) => {
    if (c.operatingPower != null || c.amountCents === 0) return [c]
    const n = rnd() < 0.5 ? 2 : 3
    const weights = Array.from({ length: n }, () => 1 + Math.floor(rnd() * 9))
    const sum = weights.reduce((a, w) => a + w, 0)
    let restAmount = c.amountCents
    let restLabor = c.labor35aCents ?? 0
    return weights.map((w, k) => {
      const last = k === n - 1
      const amount = last ? restAmount : Math.trunc((c.amountCents * w) / sum)
      const labor = c.labor35aCents == null ? undefined : last ? restLabor : Math.min(Math.trunc((c.labor35aCents * w) / sum), Math.abs(amount))
      restAmount -= amount
      if (labor !== undefined) restLabor -= labor
      const { labor35aCents: _l, ...rest } = c
      return { ...rest, id: `${c.id}~${k}`, description: `${c.description} (${k + 1})`, amountCents: amount, ...(labor !== undefined ? { labor35aCents: labor } : {}) }
    })
  }),
})

const sums = (rows: readonly SettlementRow[]) => ({
  totalCents: rows.reduce((a, r) => a + r.totalCents, 0),
  shareCents: rows.reduce((a, r) => a + r.shareCents, 0),
  labor35aCents: rows.reduce((a, r) => a + (r.labor35aCents ?? 0), 0),
  inputVatCents: rows.reduce((a, r) => a + (r.inputVatCents ?? 0), 0),
})

test('Z3: zusammengefasst ist je Mieter centgenau die Summe der Einzelzeilen, und sonst ändert sich nichts', () => {
  let combinedLines = 0
  let statements = 0
  for (let seed = FROM; seed <= TO; seed++) {
    const rnd = makeRng(seed * 9461)
    const { source, periods } = randomTaxStock(rnd)
    const split = splitItems(source, rnd)
    const on = { ...split, properties: (split.properties ?? []).map((p) => ({ ...p, combineSameCategory: true })) }
    for (const p of periods) {
      const a = computeSettlement(snapshotFor(on, TAX_STOCK_PROPERTY, p))
      const b = computeSettlement(snapshotFor(split, TAX_STOCK_PROPERTY, p))
      const where = `Startwert ${seed}, ${p.key}`
      assert.deepEqual({ ...a, statements: a.statements.map(({ combinedRows: _c, ...st }) => st) }, b, where)
      for (const st of a.statements) {
        statements++
        const shown = st.combinedRows ?? st.rows
        // Zusammengefasst-Summe = Einzelsumme je Mieter, und beide = Anteil des Mieters
        assert.deepEqual(sums(shown), sums(st.rows), `${where}, ${st.tenancyId}`)
        assert.equal(sums(shown).shareCents, st.totalShareCents, `${where}, ${st.tenancyId}`)
        // Jede Zeile von `rows` genau einmal
        const covered = shown.flatMap((r) => r.combines ?? [r.costItemId])
        assert.deepEqual([...covered].sort(), st.rows.map((r) => r.costItemId).sort(), `${where}, ${st.tenancyId}: Abdeckung`)
        for (const row of shown) {
          if (!row.combines) continue
          combinedLines++
          assert.ok(row.combines.length >= 2, where)
          const parts = row.combines.map((id) => st.rows.find((r) => r.costItemId === id) ?? assert.fail(`${where}: ${id} fehlt`))
          for (const part of parts) {
            assert.equal(categoryLabelOf(part), categoryLabelOf(row), where)
            assert.equal(part.key, row.key, where)
            assert.equal(part.keyLabel, row.keyLabel, where)
            assert.equal(part.basisText, row.basisText, where)
            assert.equal(part.kind, undefined, where)
          }
          assert.deepEqual(sums([row]), sums(parts), where)
        }
      }
    }
  }
  assert.ok(statements > 100, `zu wenige Abrechnungen (${statements})`)
  assert.ok(combinedLines > 100, `zu wenige zusammengefasste Zeilen (${combinedLines})`)
})

// Durchsicht Recht (#946): was nie zusammengefasst wird, und der Rechenweg bei Gutschriften.
const withItems = (costItems: SnapshotSource['costItems']): ComputedSettlement => {
  const base = snapshotOf({ ...stock(), costItems }, 2025)
  return computeSettlement({ ...base, property: { kind: 'mfh', cableBuiltBeforeDec2021: null, combineSameCategory: true } })
}
const linesOf = (s: ComputedSettlement) => (statementOf(s, 't1').combinedRows ?? statementOf(s, 't1').rows).map((r) => r.combines ?? [r.costItemId])

test('M1: „Sonstige Betriebskosten“ ist ein Sammelbegriff und bleibt je Position', () => {
  const s = withItems([
    { id: 'd', period: P, category: 'Sonstige Betriebskosten', description: 'Dachrinnenreinigung', amountCents: 9000, key: 'area' },
    { id: 'f', period: P, category: 'Sonstige Betriebskosten', description: 'Wartung Feuerlöscher', amountCents: 6000, key: 'area' },
  ])
  assert.deepEqual(linesOf(s), [['d'], ['f']])
})

test('M1: „Sonstige, nur Gewerbe laut Vertrag“ bleibt je Position', () => {
  const row = (id: string): SettlementRow => ({ costItemId: id, category: GEWERBE_ONLY_CATEGORY, description: id, totalCents: 1000, key: 'area', keyLabel: 'Wohnfläche', shareCents: 500 })
  assert.equal(combineRows([row('a'), row('b')], () => 'gleich', (c) => String(c)), null)
})

test('M2: nur bei gleichem Leistungszeitraum im Abrechnungszeitraum', () => {
  const gs = (id: string, description: string, from: string, to: string) =>
    ({ id, period: P, category: 'Grundsteuer', description, amountCents: 80000, key: 'area' as const, serviceFrom: from, serviceTo: to })
  // Nachveranlagung 2024 und Grundsteuer 2025: verschiedene Leistungszeiträume
  assert.deepEqual(linesOf(withItems([gs('a', 'Grundsteuer 2025', '2025-01-01', '2025-12-31'), gs('b', 'Nachveranlagung 2024', '2024-01-01', '2024-12-31')])), [['a'], ['b']])
  // Gleich, aber über den Abrechnungszeitraum hinaus: nie
  assert.deepEqual(linesOf(withItems([gs('a', 'Teil 1', '2024-07-01', '2025-06-30'), gs('b', 'Teil 2', '2024-07-01', '2025-06-30')])), [['a'], ['b']])
  // Gleich und im Abrechnungszeitraum: zusammen
  assert.deepEqual(linesOf(withItems([gs('a', 'Rate 1', '2025-01-01', '2025-12-31'), gs('b', 'Rate 2', '2025-01-01', '2025-12-31')])), [['a', 'b']])
  // Einer mit, einer ohne Leistungszeitraum: getrennt
  const { serviceFrom: _f, serviceTo: _t, ...plain } = gs('b', 'Rate 2', '2025-01-01', '2025-12-31')
  assert.deepEqual(linesOf(withItems([gs('a', 'Rate 1', '2025-01-01', '2025-12-31'), plain])), [['a'], ['b']])
})

test('S1: Heizung und Warmwasser bleibt je Position', () => {
  const s = withItems([
    { id: 'h1', period: P, category: HEATING_CATEGORY, description: 'Heizöl 2.000 l', amountCents: 200000, key: 'area' },
    { id: 'h2', period: P, category: HEATING_CATEGORY, description: 'Heizöl 1.000 l', amountCents: 100000, key: 'area' },
  ])
  assert.deepEqual(linesOf(s), [['h1'], ['h2']])
})

// Integrationsdurchsicht 0.23 (Geld K1): Ein Abzug (etwa der Betriebsstrom aus dem Allgemeinstrom) oder eine Gutschrift
// verschwände in der Sammelzeile; der Rechenweg wird nicht gedruckt. Negative Positionen bleiben deshalb eigene Zeilen.
test('Integrationsdurchsicht 0.23: Gutschrift und Abzug bleiben eigene Zeilen, die übrigen werden zusammengefasst', () => {
  const s = withItems([
    { id: 'w1', period: P, category: 'Gartenpflege', description: 'Pflege Frühjahr', amountCents: 30000, key: 'units' },
    { id: 'w2', period: P, category: 'Gartenpflege', description: 'Pflege Herbst', amountCents: 20000, key: 'units' },
    { id: 'g', period: P, category: 'Gartenpflege', description: 'Gutschrift', amountCents: -5000, key: 'units' },
  ])
  assert.deepEqual(linesOf(s), [['w1', 'w2'], ['g']])
  const row = statementOf(s, 't1').combinedRows?.[0] ?? assert.fail('nicht zusammengefasst')
  assert.equal(row.steps?.[1]?.value, '300,00 € + 200,00 € = 500,00 €')
})
