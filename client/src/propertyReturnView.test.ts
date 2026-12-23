// „Rendite und Geldfluss“ (#1148) ohne DOM: Zeilen, Blöcke je Objekt, Blatt und Datei nennen dieselben Zahlen.
import { expect, test } from 'vitest'
import { propertyReturnCsv, RETURN_CSV_HEADER } from '../../shared/propertyReturnCsv.ts'
import type { PropertyReturn } from '../../shared/propertyReturn.ts'
import { returnFileBlocks, returnPrint, returnView, returnYears, type ReturnPart } from './propertyReturnView'

const plain = (t: string) => t.replace(/\u00a0/g, ' ')
const part = (id: string, years: PropertyReturn['years'], extra: Partial<PropertyReturn> = {}): ReturnPart => ({ id, name: `Haus ${id}`, data: { propertyId: id, propertyName: '', years, ...extra } })
const A = part('A', [
  { year: 2024, rentCents: 660_000, priceCents: 40_000_000, from: '2024-10-01' }, { year: 2025, rentCents: 2_640_000, priceCents: 40_000_000 }, { year: 2026, rentCents: 2_700_000, priceCents: 40_000_000, running: true },
])
const B = part('B', [{ year: 2025, rentCents: 1_000_000, priceCents: null, gap: 'price' }])
const cells = (rows: readonly { cells: readonly (readonly string[])[] }[]) => rows.map((r) => r.cells.map((c) => plain(c.join('|'))))

test('ein Objekt: Kaltmiete, Kaufpreis und Rendite je Jahr, das Teiljahr gekennzeichnet', () => {
  const v = returnView([A], null, true, 'Haus A')
  expect(cells(v.table.rows)).toEqual([
    ['2024', '6.600,00 €', '400.000,00 €', '1,65 %', 'Nur ab 01.10.2024, nicht hochgerechnet.'],
    ['2025', '26.400,00 €', '400.000,00 €', '6,60 %', '-'],
    ['2026', '27.000,00 €', '400.000,00 €', '6,75 %', 'Laufendes Jahr: Miete laut Vertrag bis 31.12.'],
  ])
  expect([v.years, v.blocks.length, v.missing]).toEqual(['2024 bis 2026', 0, null])
  expect(returnYears([A, B])).toEqual([2024, 2025, 2026])
  expect(returnView([A], { from: 2025, to: 2025 }, true, 'Haus A').rows.map((r) => r.year)).toEqual([2025])
})

test('ohne Kaufpreis ein Strich, keine Null; in der Datei leer', () => {
  const v = returnView([B], null, true, 'Haus B')
  expect(cells(v.table.rows)).toEqual([['2025', '10.000,00 €', '-', '-', 'Kaufpreis fehlt.']])
  expect(v.missing).toBe('purchase')
  expect(propertyReturnCsv(returnFileBlocks(v, 'Haus B'))).toBe(`\ufeff${RETURN_CSV_HEADER}\r\n2025;Haus B;10000,00;;;Kaufpreis fehlt.\r\n`)
})

test('mehrere Objekte: Summe nur über Objekte mit Kaufpreis, je Objekt ein Block; Blatt und Datei vollständig', () => {
  const v = returnView([A, B], null, true, 'Alle Objekte')
  expect(cells(v.table.rows)[1]).toEqual(['2025', '26.400,00 €', '400.000,00 €', '6,60 %', 'Ohne Haus B: Kaufpreis fehlt.'])
  expect(v.blocks.map((b) => [b.name, b.sum, b.missing])).toEqual([['Haus A', 'Mietrendite vor Kosten 2025: 6,60 %', null], ['Haus B', 'ohne Rendite', 'purchase']])
  expect(returnPrint(v, 'Alle Objekte', []).sections?.map((s) => s.title)).toEqual(['Alle Objekte · 2024 bis 2026', 'Haus A', 'Haus B'])
  const lines = propertyReturnCsv(returnFileBlocks(v, 'Alle Objekte')).trimEnd().split('\r\n')
  expect(lines[2]).toBe('2025;Haus A;26400,00;400000,00;6,60;')
  expect(lines).toHaveLength(5)
  expect(returnView([A, B], null, false, 'Alle Objekte').blocks).toEqual([])
})

test('gleicher Grund bei mehreren Objekten steht einmal in der Summe', () => {
  const year = (gap: 'price' | 'rentedPrice') => [{ year: 2025, rentCents: 1_000_000, priceCents: null, gap }]
  const list = [B, part('C', year('rentedPrice')), part('D', year('price'))]
  const note = (parts: ReturnPart[]) => returnView(parts, { from: 2025, to: 2025 }, false, 'Alle Objekte').rows[0]?.notes
  expect(note([A, ...list])).toEqual(['Ohne Haus B und Haus D: Kaufpreis fehlt.', 'Ohne Haus C: Kaufpreis des vermieteten Teils fehlt.'])
  expect(note(list)).toEqual(['Haus B und Haus D: Kaufpreis fehlt.', 'Haus C: Kaufpreis des vermieteten Teils fehlt.'])
})

test('zugeklappte Zeile: das letzte volle Jahr, sonst ist das Teiljahr gekennzeichnet', () => {
  const full = { year: 2024, rentCents: 2_640_000, priceCents: 40_000_000 }
  const sold = { year: 2025, rentCents: 220_000, priceCents: 40_000_000, to: '2025-01-31' }
  const sum = (years: PropertyReturn['years']) => returnView([part('A', years), part('B', years)], null, true, 'Alle').blocks[0]?.sum
  expect(sum([full, sold])).toBe('Mietrendite vor Kosten 2024: 6,60 %')
  expect(sum([sold])).toBe('Mietrendite vor Kosten 2025 (Teiljahr): 0,55 %')
  expect(sum([{ ...full, year: 2026, running: true }])).toBe('Mietrendite vor Kosten 2026 (laufendes Jahr): 6,60 %')
})

test('was einzutragen ist: der ganze Preis, der vermietete Teil oder nichts', () => {
  const missing = (gap: 'price' | 'rentedPrice' | 'allSelfUsed') => returnView([part('A', [{ year: 2025, rentCents: 0, priceCents: null, gap }])], null, true, 'A').missing
  expect([missing('price'), missing('rentedPrice'), missing('allSelfUsed')]).toEqual(['purchase', 'purchaseRented', null])
  expect(returnView([A, B], null, false, 'Alle').open).toEqual([{ id: 'B', name: 'Haus B', missing: 'purchase' }])
})
