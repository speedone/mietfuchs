// Die Dateien „Überschuss je Jahr“ und „Instandhaltung“ wie vor #1144: Die Vorlage (testing/historyCsv.json) entstand aus den
// Funktionen des Servers, bevor sie nach shared/ zogen. Bewusst anders ist zweierlei: Fehlt der Summe ein Objekt, steht keine
// Veränderung zum Vorjahr da (vorher war das fehlende Objekt die Veränderung), und „Mieten in einem anderen Programm“ nennt es.
import { expect, test } from 'vitest'
import { surplusCsv } from '../../shared/surplusCsv.ts'
import { surplusRows, type SurplusScope, type SurplusYears } from '../../shared/surplusYears.ts'
import { averageOf, type MaintenanceHistory } from '../../shared/maintenanceHistory.ts'
import { maintenanceHistoryCsv } from '../../shared/maintenanceHistoryCsv.ts'
import frozenRaw from './testing/historyCsv.json?raw'

type Frozen = { surplus: { data: SurplusYears; files: { scope: SurplusScope; csv: string }[] }; maintenance: { history: MaintenanceHistory; csv: string }[] }
const FROZEN = JSON.parse(frozenRaw) as Frozen

test('Überschuss: jede Datei wie vorher', () => {
  const { data, files } = FROZEN.surplus
  expect(files).toHaveLength(4)
  for (const { scope, csv } of files) {
    const properties = scope.kind === 'all' ? data.properties : data.properties.filter((p) => p.propertyId === scope.propertyId)
    const before = scope.kind === 'all' ? csv.replace(';-8866,66;-100,0;', ';;;').replace(';7399,98;73999800,0;', ';;;').replace(/anderen Programm$/m, 'anderen Programm (Lindenweg 12)') : csv
    expect(surplusCsv([{ name: scope.kind === 'all' ? 'Alle Objekte' : properties[0]?.name ?? '', rows: surplusRows(properties) }])).toBe(before)
  }
})

test('Instandhaltung: jede Datei wie vorher, und das Mittel bildet die gemeinsame Funktion wie vorher der Server', () => {
  expect(FROZEN.maintenance).toHaveLength(4)
  for (const { history, csv } of FROZEN.maintenance) {
    expect(maintenanceHistoryCsv(history)).toBe(csv)
    const { average, ...rest } = history
    expect(averageOf({ ...rest, ...(average?.endedIn ? { endedOn: `${average.endedIn}-12-31` } : {}) })).toEqual(average)
  }
})
