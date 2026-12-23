// Die Dateien der Berichte „Ergebnis je Mieter“, „Leerstand und Mietausfall“ und „Müllmeldung“ Byte für Byte wie vor #1144: Die
// Vorlage (testing/reportCsv.json) entstand aus den Funktionen des Servers, bevor sie nach shared/ zogen.
// Bewusst geändert ist seither nur der Leerstand: Der Hinweis der Summenzeile nennt Einheiten ohne vereinbarte Miete, und
// `Leerstandsmiete (EUR)` ist als letzte Spalte dazugekommen (#1199).
import { expect, test } from 'vitest'
import { filterOverview, overviewCsv } from '../../shared/tenantOverviewCsv.ts'
import type { OverviewSplitSums, SettlementOverview } from '../../shared/tenantOverview.ts'
import type { VacancyReport } from '../../shared/vacancy.ts'
import { vacancyCsv } from '../../shared/vacancyCsv.ts'
import type { WasteReport } from '../../shared/wasteReport.ts'
import { wasteReportCsv, wasteReportsCsv } from '../../shared/wasteReportCsv.ts'
import frozenRaw from './testing/reportCsv.json?raw'

type Frozen = {
  overview: { overview: SettlementOverview; numbers: [string, string][]; csv: string; credit: OverviewSplitSums; backPayment: OverviewSplitSums }[]
  vacancy: { report: VacancyReport; csv: string }[]
  waste: { report: WasteReport; csv: string }[]
}
const FROZEN = JSON.parse(frozenRaw) as Frozen

test('die drei Dateien Byte für Byte wie vor dem Umzug', () => {
  expect([FROZEN.overview.length, FROZEN.vacancy.length, FROZEN.waste.length]).toEqual([3, 3, 2])
  for (const f of FROZEN.overview) {
    expect(overviewCsv(f.overview, new Map(f.numbers))).toBe(f.csv)
    expect(filterOverview(f.overview, 'credit').sums).toEqual(f.credit)
    expect(filterOverview(f.overview, 'backPayment').sums).toEqual(f.backPayment)
  }
  for (const f of FROZEN.vacancy) expect(vacancyCsv(f.report)).toBe(f.csv)
  for (const f of FROZEN.waste) {
    expect(wasteReportCsv(f.report)).toBe(f.csv)
    expect(wasteReportsCsv([{ property: 'egal', report: f.report }], false)).toBe(f.csv)
  }
})

test('Müllmeldung über mehrere Objekte: eine Kopfzeile, `Objekt` als letzte Spalte, Summen je Objekt und keine über alle', () => {
  const [a, b] = FROZEN.waste
  if (!a || !b) return expect.fail('Vorlage fehlt')
  const lines = wasteReportsCsv([{ property: 'Haus A', report: a.report }, { property: '=B; x', report: b.report }], true).trimEnd().split('\r\n')
  const [head, ...one] = a.csv.trimEnd().split('\r\n')
  expect(lines[0]).toBe(`${head};Objekt`)
  expect(lines.slice(1, one.length + 1)).toEqual(one.map((l) => `${l};Haus A`))
  expect(lines.filter((l) => l.startsWith('Alle Eingänge'))).toHaveLength(2)
  expect(lines.at(-1)).toMatch(/;"'=B; x"$/)
})
