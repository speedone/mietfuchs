// „Überschuss je Objekt über die Jahre“ (#1100): Auswahl der Zeilen, Veränderung zum Vorjahr, Texte, Diagramm und Pfade.
// Die Zahlen selbst kommen vom Server (Gleichheit mit der Steuer in server/test/api-steuer-gesamt.test.ts).
import { expect, test } from 'vitest'
import { changeOf, percentText, surplusRows, type SurplusYears } from '../../shared/surplusYears.ts'
import { signedEuro, surplusChartOf, surplusCsvPath, surplusHead, surplusViewRows, yearsText } from './surplusView'

// fmtEuro setzt ein geschütztes Leerzeichen vor €
const plain = (t: string) => t.replace(/\u00a0/g, ' ')
const sums = (income: number, deductible: number) => ({ incomeCents: income, deductibleCents: deductible, surplusCents: income - deductible })
const DATA: SurplusYears = {
  fromYear: 2020, toYear: 2026,
  properties: [
    { propertyId: 'p1', name: 'Haus Eins', cells: [
      { year: 2021, ok: true, sums: sums(600_000, 100_000) },
      { year: 2022, ok: true, sums: sums(660_000, 110_000) },
      { year: 2023, ok: false, error: 'Teilbetrag abgeflossen.' },
      { year: 2024, ok: true, sums: sums(660_000, 160_000) },
      { year: 2026, ok: true, sums: sums(0, 50_000) },
    ] },
    { propertyId: 'p2', name: 'Wohnung', cells: [{ year: 2022, ok: true, sums: sums(0, 0) }, { year: 2023, ok: true, sums: sums(100_000, 0) }] },
  ],
  totals: [
    { year: 2021, sums: sums(600_000, 100_000), failed: [] },
    { year: 2022, sums: sums(660_000, 110_000), failed: [] },
    { year: 2023, sums: sums(100_000, 0), failed: ['Haus Eins'] },
  ],
}

test('Veränderung: Betrag immer, Prozent nur bei einem Vorjahr ungleich 0, bezogen auf dessen Betrag', () => {
  expect(changeOf(550_000, 500_000)).toEqual({ cents: 50_000, percentTenths: 100 })
  expect(changeOf(-100, 0)).toEqual({ cents: -100, percentTenths: null })
  // Vorjahr Verlust: weniger Verlust ist ein Plus
  expect(changeOf(-50_000, -100_000)).toEqual({ cents: 50_000, percentTenths: 500 })
  expect(changeOf(1, 3)).toEqual({ cents: -2, percentTenths: -667 })
  // Halbe Zehntel runden vom Nullpunkt weg, in beide Richtungen gleich (Durchsicht C2)
  expect(changeOf(2001, 2000)).toEqual({ cents: 1, percentTenths: 1 })
  expect(changeOf(1999, 2000)).toEqual({ cents: -1, percentTenths: -1 })
  expect([percentText(100), percentText(-667), percentText(0), percentText(null), percentText(5)]).toEqual(['+10,0 %', '-66,7 %', '0,0 %', '', '+0,5 %'])
})

test('ein Objekt: seine Jahre; Veränderung nur gegen ein gezeigtes Vorjahr, nicht über eine Lücke oder einen Fehler', () => {
  const rows = surplusRows(DATA, { kind: 'property', propertyId: 'p1' })
  expect(rows.map((r) => r.year)).toEqual([2021, 2022, 2023, 2024, 2026])
  expect(rows.map((r) => (r.ok ? r.change : 'Fehler'))).toEqual([null, { cents: 50_000, percentTenths: 100 }, 'Fehler', null, null])
  expect(surplusRows(DATA, { kind: 'property', propertyId: 'fehlt' })).toEqual([])
})

test('alle Objekte: die Summen, mit den Objekten, die darin fehlen', () => {
  const rows = surplusViewRows(DATA, { kind: 'all' })
  expect(rows.map((r) => [r.year, plain(r.changeAmount), r.changePercent, r.note])).toEqual([
    [2021, '', '', ''],
    [2022, '+500,00 €', '+10,0 %', ''],
    [2023, '-4.500,00 €', '-81,8 %', 'Ohne Haus Eins: dort nicht berechnet.'],
  ])
})

test('Texte: Fehlerzeile mit Grund, Vorzeichen am Betrag, Jahre und Kopf des Blatts', () => {
  const rows = surplusViewRows(DATA, { kind: 'property', propertyId: 'p1' })
  expect(rows[2]).toMatchObject({ ok: false, changeAmount: '', changePercent: '', note: 'Nicht berechnet: Teilbetrag abgeflossen.' })
  expect([signedEuro(100), signedEuro(-100), signedEuro(0)].map(plain)).toEqual(['+1,00 €', '-1,00 €', '0,00 €'])
  expect(yearsText(rows)).toBe('2021 bis 2026')
  expect(yearsText(rows.slice(0, 1))).toBe('2021')
  expect(yearsText([])).toBe('')
  expect(surplusHead(DATA, { kind: 'property', propertyId: 'p1' }, rows, '2026-12-21')).toEqual([
    { label: 'Objekt', value: 'Haus Eins' }, { label: 'Jahre', value: '2021 bis 2026' }, { label: 'Stand', value: '21.12.2026' },
  ])
  expect(surplusHead(DATA, { kind: 'all' }, rows, '2026-12-21')[0]).toEqual({ label: 'Objekte', value: 'Alle Objekte' })
})

test('Diagramm: Jahre mit Zahlen, drei Reihen; ein Jahr mit Fehler fehlt darin', () => {
  const chart = surplusChartOf(surplusRows(DATA, { kind: 'property', propertyId: 'p1' }))
  expect(chart.categories).toEqual(['2021', '2022', '2024', '2026'])
  expect(chart.series.map((s) => [s.label, s.values])).toEqual([
    ['Einnahmen', [600_000, 660_000, 660_000, 0]],
    ['Werbungskosten', [100_000, 110_000, 160_000, 50_000]],
    ['Überschuss', [500_000, 550_000, 500_000, -50_000]],
  ])
})

test('CSV: ein Objekt mit ?property=, alle ohne', () => {
  expect(surplusCsvPath({ kind: 'property', propertyId: 'p 1' })).toBe('/api/tax/overview/years?format=csv&scope=property&property=p%201')
  expect(surplusCsvPath({ kind: 'all' })).toBe('/api/tax/overview/years?format=csv&scope=all')
})
