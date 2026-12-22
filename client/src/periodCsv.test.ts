// Die Dateien „Betriebskosten je m² im Verlauf“, „Ergebnisse der Abrechnungen über die Jahre“ und „Miete im Verlauf“ wie vor #1144:
// Die Vorlage (testing/periodCsv.json) entstand aus den Funktionen des Servers, bevor sie nach shared/ zogen. Bewusst anders ist nur
// eins: Hat in einem Zeitraum noch keine Abrechnung ein Ergebnis, ist die Zeile „Summe“ leer statt 0,00.
import { expect, test } from 'vitest'
import type { CostPerAreaReport } from '../../shared/costPerArea.ts'
import { costPerAreaCsv } from '../../shared/costPerAreaCsv.ts'
import type { RentHistoryReport } from '../../shared/rentHistory.ts'
import { spreadsOf } from '../../shared/rentHistory.ts'
import { rentHistoryCsv } from '../../shared/rentHistoryCsv.ts'
import type { ResultHistoryReport } from '../../shared/resultHistory.ts'
import { resultHistoryCsv } from '../../shared/resultHistoryCsv.ts'
import frozenRaw from './testing/periodCsv.json?raw'

type Frozen = { cost: { report: CostPerAreaReport; csv: string }[]; results: { report: ResultHistoryReport; csv: string }[]; rent: { report: RentHistoryReport; csv: string }[] }
const FROZEN = JSON.parse(frozenRaw) as Frozen

test('Betriebskosten je m²: jede Datei wie vorher', () => {
  expect(FROZEN.cost).toHaveLength(3)
  for (const { report, csv } of FROZEN.cost) expect(costPerAreaCsv(report)).toBe(csv)
})

test('Ergebnisse über die Jahre: jede Datei wie vorher, nur ohne 0,00 in einer Summe ohne Ergebnis', () => {
  expect(FROZEN.results).toHaveLength(3)
  for (const { report, csv } of FROZEN.results) expect(resultHistoryCsv(report)).toBe(csv.replaceAll(';Summe;;0,00;0,00;;;0,00;', ';Summe;;;;;;;'))
})

test('Miete im Verlauf: jede Datei und der Abstand wie vorher', () => {
  expect(FROZEN.rent).toHaveLength(3)
  for (const { report, csv } of FROZEN.rent) {
    expect(rentHistoryCsv(report)).toBe(csv)
    expect(spreadsOf(report.units, report.columns.length)).toEqual(report.spreads)
  }
})
