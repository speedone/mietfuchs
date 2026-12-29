// Archivieren (#802, Entwurf 2026-12-05 Abschnitt 15, harte Regel): Bleibt der Vermieter derselbe (selbst genutzt,
// sonstiges, ohne Grund), ändert der Schalter keine Zahl; mit Übergang auf einen Erwerber endet nur das Mietkonto (#1161,
// verkauftes-objekt.test.ts). Über 50 Zufallsbestände mit festem Startwert (Generator der Steuer, testing/taxStock.ts, zwei Objekte) sind Abrechnung, Mietkonto, Steuer und die
// Gesamtsicht der Steuer je Jahr gleich, ob das Objekt archiviert ist oder nicht; nur die Gesamtsicht trägt die Kennzeichnung.
// Dazu ein Wächter, dass die Rechnungen die Felder nicht selbst lesen: Den Übergang kennt nur `rentTransferMonth`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { computeSettlement, rentLedger, taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { taxOverview } from '../src/taxOverview.ts'
import { periodOfKey, periodKey } from '../../shared/period.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, TAX_STOCK_SECOND, TAX_STOCK_YEARS, withSecondProperty, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

const CALENDAR = { startMonth: 1, changes: [] }

function archived(source: TaxSource, seed: number): TaxSource {
  const year = TAX_STOCK_YEARS[seed % TAX_STOCK_YEARS.length] ?? 2026
  return {
    ...source,
    properties: (source.properties ?? []).map((p) => (p.id === TAX_STOCK_PROPERTY
      ? { ...p, archivedOn: `${year}-06-30`, archiveReason: ['selbstgenutzt', 'sonstiges', null][seed % 3] }
      : p)),
  } as TaxSource
}

test('Archivieren ohne Erwerber ändert keine Zahl: Abrechnung, Mietkonto, Steuer und Gesamtsicht über 50 Bestände', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const plain = withSecondProperty(randomTaxStock(makeRng(seed)), makeRng(seed * 31 + 3)).source
    const marked = archived(plain, seed)
    const listed = (s: TaxSource) => (s.properties ?? []).map((p) => ({ id: p.id, name: p.id, kind: 'mfh' as const, ...((p as { archivedOn?: string }).archivedOn ? { archivedOn: (p as { archivedOn?: string }).archivedOn } : {}) }))
    for (const year of TAX_STOCK_YEARS) {
      const p = periodOfKey(CALENDAR, periodKey(`${year}-01`)) ?? assert.fail('kein Zeitraum')
      for (const pid of [TAX_STOCK_PROPERTY, TAX_STOCK_SECOND]) {
        const a = snapshotFor(plain, pid, p)
        const b = snapshotFor(marked, pid, p)
        assert.deepEqual(computeSettlement(b), computeSettlement(a), `Startwert ${seed}, ${year}, ${pid}: Abrechnung`)
        assert.deepEqual(rentLedger(b), rentLedger(a), `Startwert ${seed}, ${year}, ${pid}: Mietkonto`)
        assert.deepEqual(taxReportFor(marked, pid, year), taxReportFor(plain, pid, year), `Startwert ${seed}, ${year}, ${pid}: Steuer`)
      }
      const without = taxOverview(plain, listed(plain), year, taxReportFor)
      const withMark = taxOverview(marked, listed(marked), year, taxReportFor)
      assert.deepEqual(withMark.totals, without.totals, `Startwert ${seed}, ${year}: Summe der Gesamtsicht`)
      assert.deepEqual(withMark.rows.map(({ archivedOn: _, ...r }) => r), without.rows, `Startwert ${seed}, ${year}: Zeilen`)
      assert.equal(withMark.rows.find((r) => r.propertyId === TAX_STOCK_PROPERTY)?.archivedOn, (marked.properties?.[0] as { archivedOn?: string }).archivedOn)
    }
  }
})

test('Wächter: Abrechnung, Mietkonto, Steuer und Steuer-ZIP lesen archivedOn nie, der Schnappschuss nur über rentTransferMonth', () => {
  for (const file of ['calc.ts', 'snapshot.ts', 'outflow.ts', 'taxReceipts.ts', 'taxDocuments.ts', 'settlementClaims.ts']) {
    const text = fs.readFileSync(path.join(import.meta.dirname, '../src', file), 'utf8').replace(/^export type SnapshotProperty = .*$/m, '')
    assert.doesNotMatch(text, /archivedOn|archiveReason|saleContractOn/, file)
  }
})
