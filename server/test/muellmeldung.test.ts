// Müllmeldung (#964): Personen je Einheit und Monat, Summe je Eingang (Anschrift der Wohnung, sonst die des Objekts) und
// gesamt; dazu die Anschrift der Wohnung als Rückfall der Briefanschrift. Reine Funktionen, ohne Server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, Tenancy, Unit } from '../../shared/types.ts'
import { recipientLines, unitAddress } from '../../shared/landlord.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { countDays, wasteReport, wasteReportCsv } from '../src/wasteReport.ts'
import { wasteReportFilename } from '../../shared/wasteReport.ts'

const property: Pick<Property, 'id' | 'name' | 'address'> = { id: 'p1', name: 'Lindenweg', address: 'Lindenweg 12, 12345 Musterstadt' }
const unit = (id: string, over: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p1', name: id, areaM2: 50, participates: true, ...over })
const tenancy = (id: string, unitId: string, start: string, end: string | null, history: Tenancy['personHistory'], over: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: id, persons: history.at(-1)?.persons ?? 0, personHistory: history, start, end,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})

test('Anschrift der Wohnung: eigene vor der des Objekts; ohne Postleitzahl ergänzt um Postleitzahl und Ort des Objekts', () => {
  assert.equal(unitAddress(undefined, property), 'Lindenweg 12, 12345 Musterstadt')
  assert.equal(unitAddress({ address: '  ' }, property), 'Lindenweg 12, 12345 Musterstadt')
  assert.equal(unitAddress({ address: 'Lindenweg 12a' }, property), 'Lindenweg 12a, 12345 Musterstadt')
  assert.equal(unitAddress({ address: 'Birkenweg 3, 54321 Anderswo' }, property), 'Birkenweg 3, 54321 Anderswo')
  assert.equal(unitAddress({ address: 'Lindenweg 12a' }, { address: '' }), 'Lindenweg 12a')
  assert.equal(unitAddress({ address: 'Lindenweg 12a' }, { address: 'Lindenweg 12' }), 'Lindenweg 12a', 'ohne Postleitzahl am Objekt nichts zu ergänzen')
  assert.equal(unitAddress(null, null), '')
})

test('Briefanschrift: abweichende Anschrift am Mietverhältnis, sonst die der Wohnung, sonst die des Objekts', () => {
  const premises = { address: unitAddress({ address: 'Lindenweg 12a' }, property) }
  assert.deepEqual(recipientLines('Becker', {}, premises), ['Becker', 'Lindenweg 12a', '12345 Musterstadt'])
  assert.deepEqual(recipientLines('Becker', { correspondenceAddress: 'Birkenweg 3, 54321 Anderswo' }, premises), ['Becker', 'Birkenweg 3', '54321 Anderswo'])
  assert.deepEqual(recipientLines('Becker', {}, { address: unitAddress(undefined, property) }), ['Becker', 'Lindenweg 12', '12345 Musterstadt'])
})

test('Zähltage: Vorgabe Monatserster, sonst der gewählte Tag, in kürzeren Monaten der letzte', () => {
  assert.deepEqual(countDays(2025, 1).slice(0, 3), ['2025-01-01', '2025-02-01', '2025-03-01'])
  assert.deepEqual(countDays(2025, 15).slice(0, 2), ['2025-01-15', '2025-02-15'])
  const last = countDays(2024, 31)
  assert.deepEqual([last[0], last[1], last[3]], ['2024-01-31', '2024-02-29', '2024-04-30'])
  assert.equal(countDays(2025, 31)[1], '2025-02-28')
})

test('Müllmeldung: Personen aus der Staffel am Zähltag, Auszug und Nachmieter, frei mit 0, Summe je Eingang und gesamt', () => {
  const units = [unit('EG', { address: 'Lindenweg 12a' }), unit('OG', { address: 'Lindenweg 12a' }), unit('DG')]
  const tenancies = [
    // zwei Personen, ab dem 10.03. drei (Geburt): zählt am Monatsersten ab April
    tenancy('Becker', 'EG', '2020-01-01', null, [{ from: '2020-01-01', persons: 2 }, { from: '2025-03-10', persons: 3 }]),
    // zieht am 30.04. aus, Mai und Juni frei, der Nachmieter ab 01.07.
    tenancy('Alt', 'OG', '2019-01-01', '2025-04-30', [{ from: '2019-01-01', persons: 1 }]),
    tenancy('Neu', 'OG', '2025-07-01', null, [{ from: '2025-07-01', persons: 4 }]),
  ]
  const r = wasteReport({ property, units, tenancies, year: 2025, countDay: 1, includeSelf: true })
  assert.equal(r.groups.length, 2)
  const [a, b] = r.groups
  assert.equal(a?.address, 'Lindenweg 12a, 12345 Musterstadt')
  assert.deepEqual(a?.rows.map((x) => x.unitName), ['EG', 'OG'])
  assert.deepEqual(a?.rows[0]?.cells.map((c) => c.persons), [2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3])
  assert.deepEqual(a?.rows[1]?.cells.map((c) => c.status), ['occupied', 'occupied', 'occupied', 'occupied', 'vacant', 'vacant', 'occupied', 'occupied', 'occupied', 'occupied', 'occupied', 'occupied'])
  assert.deepEqual(a?.sums, [3, 3, 3, 4, 3, 3, 7, 7, 7, 7, 7, 7])
  assert.equal(a?.empty.some(Boolean), false)
  assert.equal(b?.address, 'Lindenweg 12, 12345 Musterstadt', 'ohne Anschrift an der Wohnung die des Objekts')
  assert.deepEqual(b?.sums, Array(12).fill(0))
  assert.deepEqual(b?.empty, Array(12).fill(true), 'ein Eingang ohne Bewohner ist in jedem Monat ganz leer')
  assert.deepEqual(r.sums, [3, 3, 3, 4, 3, 3, 7, 7, 7, 7, 7, 7])
  assert.equal(r.personMonths, a?.personMonths)
  assert.equal(a?.rows[0]?.personMonths, 2 * 3 + 3 * 9)

  // Zähltag 15.: Die Geburt am 10.03. zählt schon im März, der Auszug am 30.04. noch im April.
  const mid = wasteReport({ property, units, tenancies, year: 2025, countDay: 15, includeSelf: true })
  assert.deepEqual(mid.groups[0]?.rows[0]?.cells.map((c) => c.persons).slice(0, 4), [2, 2, 3, 3])
  assert.deepEqual(mid.groups[0]?.rows[1]?.cells.map((c) => c.status).slice(3, 7), ['occupied', 'vacant', 'vacant', 'occupied'])
})

test('Müllmeldung: Eingang ganz leer nur in Monaten, in denen niemand dort wohnt; die Zuordnung hängt an der Wohnung, nicht am Mieter', () => {
  const units = [unit('A1', { address: 'Hof 1' }), unit('A2', { address: 'hof  1' }), unit('B1', { address: 'Hof 2' })]
  const tenancies = [
    // Nach dem Auszug steht am Mietverhältnis die neue Anschrift; an der Zuordnung zum Eingang ändert das nichts.
    tenancy('Weg', 'A1', '2020-01-01', '2025-02-28', [{ from: '2020-01-01', persons: 2 }], { correspondenceAddress: 'Fernweg 9, 99999 Fernstadt' }),
    tenancy('Später', 'A2', '2025-06-01', null, [{ from: '2025-06-01', persons: 1 }]),
    tenancy('B', 'B1', '2020-01-01', null, [{ from: '2020-01-01', persons: 2 }]),
  ]
  const r = wasteReport({ property, units, tenancies, year: 2025, countDay: 1, includeSelf: true })
  assert.equal(r.groups.length, 2, 'gleiche Anschrift ohne Rücksicht auf Groß, Klein und Leerraum')
  const hof1 = r.groups[0] ?? assert.fail('Eingang fehlt')
  assert.equal(hof1.address, 'Hof 1, 12345 Musterstadt')
  assert.deepEqual(hof1.sums, [2, 2, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
  assert.deepEqual(hof1.empty, [false, false, true, true, true, false, false, false, false, false, false, false])
  assert.deepEqual(r.sums, [4, 4, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3])
})

test('Müllmeldung: Selbstnutzung zählt mit ihren Personen, abschaltbar; Zimmer unter der Anschrift ihrer Wohnung; Gewerbe ist keine Wohnung', () => {
  const units = [
    unit('Eigen', { participates: false, selfUsed: true, selfPersons: 2, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }),
    unit('WG', { participates: false, address: 'Hinterhaus 4' }),
    unit('Zimmer 1', { parentUnitId: 'WG' }),
    unit('Laden', { kind: 'gewerbe' }),
    unit('Umbau', { kind: 'gewerbe', kindChanges: [{ from: '2025-10-01', kind: 'wohnung' }] }),
  ]
  const tenancies = [
    tenancy('Z', 'Zimmer 1', '2025-01-01', null, [{ from: '2025-01-01', persons: 1 }]),
    tenancy('L', 'Laden', '2025-01-01', null, [{ from: '2025-01-01', persons: 0 }]),
    tenancy('M', 'Eigen', '2025-08-01', null, [{ from: '2025-08-01', persons: 3 }]),
  ]
  const r = wasteReport({ property, units, tenancies, year: 2025, countDay: 1, includeSelf: true })
  const names = r.groups.flatMap((g) => g.rows.map((x) => x.unitName))
  assert.deepEqual(names, ['Eigen', 'Umbau', 'Zimmer 1 in der Wohnung WG'], 'die Wohnung mit Zimmern und reines Gewerbe stehen nicht da')
  const eigen = r.groups[0]?.rows[0] ?? assert.fail('Zeile fehlt')
  assert.deepEqual(eigen.cells.map((c) => `${c.status}:${c.persons}`).slice(5, 9), ['self:2', 'vacant:0', 'occupied:3', 'occupied:3'])
  const umbau = r.groups[0]?.rows[1] ?? assert.fail('Zeile fehlt')
  assert.deepEqual(umbau.cells.map((c) => c.status).slice(8, 10), ['notDwelling', 'vacant'])
  assert.equal(r.groups[1]?.address, 'Hinterhaus 4, 12345 Musterstadt')
  assert.deepEqual(r.groups[1]?.sums, Array(12).fill(1))

  const off = wasteReport({ property, units, tenancies, year: 2025, countDay: 1, includeSelf: false })
  const eigenOff = off.groups[0]?.rows[0] ?? assert.fail('Zeile fehlt')
  assert.deepEqual(eigenOff.cells.map((c) => `${c.status}:${c.persons}`).slice(0, 2), ['selfExcluded:0', 'selfExcluded:0'])
  assert.equal(off.groups[0]?.empty[0], false, 'selbst bewohnt ist der Eingang nicht leer, auch wenn nicht gezählt')
  assert.equal(off.sums[0], 1)
})

test('Müllmeldung als CSV: Kopf, Zeilen je Einheit mit Vermerk, Summe je Eingang und gesamt', () => {
  const units = [unit('EG', { name: '=EG' }), unit('OG')]
  const tenancies = [tenancy('A', 'EG', '2020-01-01', '2025-01-31', [{ from: '2020-01-01', persons: 2 }])]
  const csv = wasteReportCsv(wasteReport({ property, units, tenancies, year: 2025, countDay: 1, includeSelf: true }))
  assert.ok(csv.startsWith('\ufeff'))
  const lines = csv.slice(1).trimEnd().split('\r\n')
  assert.equal(lines[0], 'Eingang;Einheit;01.2025;02.2025;03.2025;04.2025;05.2025;06.2025;07.2025;08.2025;09.2025;10.2025;11.2025;12.2025;Personenmonate;Vermerk')
  assert.equal(lines[1], `Lindenweg 12, 12345 Musterstadt;'=EG;2;0;0;0;0;0;0;0;0;0;0;0;2;frei: 02.2025 bis 12.2025`)
  assert.equal(lines[2], 'Lindenweg 12, 12345 Musterstadt;OG;0;0;0;0;0;0;0;0;0;0;0;0;0;frei: 01.2025 bis 12.2025')
  assert.equal(lines[3], 'Lindenweg 12, 12345 Musterstadt;Summe Eingang;2;0;0;0;0;0;0;0;0;0;0;0;2;keine Bewohner: 02.2025 bis 12.2025')
  assert.equal(lines[4], 'Alle Eingänge;Summe gesamt;2;0;0;0;0;0;0;0;0;0;0;0;2;')
})

test('Durchsicht S1: überschneidende Mietverhältnisse werden gezählt, aber kenntlich gemacht, in der Zelle und im Vermerk', () => {
  const units = [unit('A')]
  const tenancies = [
    tenancy('t1', 'A', '2024-01-01', '2025-09-30', [{ from: '2024-01-01', persons: 2 }]),
    tenancy('t2', 'A', '2025-09-01', null, [{ from: '2025-09-01', persons: 3 }]),
  ]
  const r = wasteReport({ property, units, tenancies, year: 2025, countDay: 1, includeSelf: true })
  const row = r.groups[0]?.rows[0] ?? assert.fail('Zeile fehlt')
  assert.deepEqual(row.cells[8], { persons: 5, status: 'occupied', overlap: true })
  assert.equal(row.cells[7]?.overlap, undefined)
  assert.equal(row.cells[9]?.overlap, undefined)
  const lines = wasteReportCsv(r).slice(1).split('\r\n')
  assert.match(lines[1] ?? '', /Mietverhältnisse überschneiden sich: 09\.2025$/)
})

test('Durchsicht S2: ein Mietverhältnis ohne Personenzahl in einer Wohnung heißt „Personenzahl fehlt“, nicht bewohnt mit 0', () => {
  const units = [unit('A'), unit('Laden', { kind: 'gewerbe' })]
  const tenancies = [
    tenancy('t1', 'A', '2025-01-01', null, [{ from: '2025-01-01', persons: 0 }]),
    tenancy('t2', 'Laden', '2025-01-01', null, [{ from: '2025-01-01', persons: 0 }]),
  ]
  const r = wasteReport({ property, units, tenancies, year: 2025, countDay: 1, includeSelf: true })
  assert.equal(r.groups[0]?.rows.length, 1, 'Gewerbe ohne Personen ist keine Wohnung und fehlt')
  const row = r.groups[0]?.rows[0] ?? assert.fail('Zeile fehlt')
  assert.deepEqual(row.cells[0], { persons: 0, status: 'personsMissing' })
  assert.equal(r.groups[0]?.empty[0], false, 'dort wohnt jemand, nur die Zahl fehlt')
  const lines = wasteReportCsv(r).slice(1).split('\r\n')
  assert.match(lines[1] ?? '', /;Personenzahl fehlt: 01\.2025 bis 12\.2025$/)
})

test('Durchsicht S4: dieselbe Anschrift mit Komma, Umbruch oder ohne Trennzeichen ist ein Eingang', () => {
  const p = { ...property, address: 'Lindenweg 12 12345 Musterstadt' }
  const units = [
    unit('A', { address: 'Hof 1\n12345 Musterstadt' }), unit('B', { address: 'Hof 1, 12345 Musterstadt' }), unit('C', { address: 'Hof 1,12345  Musterstadt' }),
    unit('D'), unit('E', { address: 'Lindenweg 12' }), unit('F', { address: 'lindenweg 12, 12345 Musterstadt' }),
  ]
  const r = wasteReport({ property: p, units, tenancies: [], year: 2025, countDay: 1, includeSelf: true })
  assert.deepEqual(r.groups.map((g) => g.rows.map((x) => x.unitName)), [['A', 'B', 'C'], ['D', 'E', 'F']])
  assert.equal(r.groups[0]?.address, 'Hof 1, 12345 Musterstadt', 'in einer Zeile')
})

test('Nachprüfung S4: alle Teile der Anschrift zählen, „10 a“ ist „10a“, „12“ nicht „12a“', () => {
  const p = { ...property, address: 'Gewerbepark, Halle 1, Haus 2, 12345 Musterstadt' }
  const units = [
    unit('A', { address: 'Gewerbepark, Halle 1, Haus 2, Eingang 3, 12345 Musterstadt' }), unit('B', { address: 'Gewerbepark, Halle 1, Haus 2, Eingang 4, 12345 Musterstadt' }),
    unit('C', { address: 'Lindenweg 10a, 12345 Musterstadt' }), unit('D', { address: 'Lindenweg 10 a\n12345 Musterstadt' }),
    unit('E', { address: 'Lindenweg 12' }), unit('F', { address: 'Lindenweg 12a' }),
  ]
  const r = wasteReport({ property: p, units, tenancies: [], year: 2025, countDay: 1, includeSelf: true })
  assert.deepEqual(r.groups.map((g) => g.rows.map((x) => x.unitName)).sort(), [['A'], ['B'], ['C', 'D'], ['E'], ['F']])
})

test('Durchsicht K4: ein Mietverhältnis ohne Einzugsdatum steht im Vermerk', () => {
  const units = [unit('A')]
  const tenancies = [tenancy('t1', 'A', '', null, [{ from: '', persons: 2 }])]
  const r = wasteReport({ property, units, tenancies, year: 2025, countDay: 1, includeSelf: true })
  const row = r.groups[0]?.rows[0] ?? assert.fail('Zeile fehlt')
  assert.equal(row.missingStart, true)
  const lines = wasteReportCsv(r).slice(1).split('\r\n')
  assert.match(lines[1] ?? '', /;Einzugsdatum fehlt$/)
  // Ein Einzug, der dasteht und sich nicht lesen lässt, ist kein Vermerk: Der Mieter zählte sonst still in keinem Monat (#1374).
  for (const start of ['bald', '99.99.2025', '2025-13-01']) assert.throws(() => wasteReport({ property, units, tenancies: [tenancy('t1', 'A', start, null, [{ from: '2025-01-01', persons: 2 }])], year: 2025, countDay: 1, includeSelf: true }), /fehlt der Einzug oder er ist kein Datum/, start)
})

test('Durchsicht K3: Dateiname mit dem Objekt, ohne Schrägstrich und Sonderzeichen', () => {
  assert.equal(wasteReportFilename('Haus A/B: "Hof"', 2025), 'muellmeldung-Haus-A-B-Hof-2025.csv')
  assert.equal(wasteReportFilename('Lindenstraße 3', 2025), 'muellmeldung-Lindenstraße-3-2025.csv')
  assert.equal(wasteReportFilename('///', 2025), 'muellmeldung-objekt-2025.csv')
})

// Durchsicht #1144 M1: dieselbe Regel wie der Leerstand (`countWindow`), aber ohne „bis heute“, gemeldet wird auch das nächste Jahr
test('Eigentumsübergang: Monate davor und nach dem Archivieren sind nicht „frei“ und zählen nicht; ohne gezählten Tag keine Liste', () => {
  const units = [unit('EG')]
  const lived = [tenancy('Becker', 'EG', '2020-01-01', null, [{ from: '2020-01-01', persons: 2 }])]
  const at = (over: Partial<Property>, year: number, day = 1) => wasteReport({ property: { ...property, ...over }, units, tenancies: lived, year, countDay: day, includeSelf: true })
  const sold = at({ archivedOn: '2024-07-01' }, 2024)
  assert.deepEqual(sold.counted, { from: '2024-01-01', to: '2024-06-30' })
  assert.deepEqual(sold.groups[0]?.rows[0]?.cells.map((c) => c.status), [...Array<string>(6).fill('occupied'), ...Array<string>(6).fill('outside')])
  assert.deepEqual([sold.groups[0]?.personMonths, sold.personMonths, sold.groups[0]?.empty.some(Boolean)], [12, 12, false])
  const csv = wasteReportCsv(sold).split('\r\n')
  assert.match(csv[1] ?? '', /;EG;2;2;2;2;2;2;;;;;;;12;"?nicht gezählt \(vor dem Eigentumsübergang oder nach dem Archivieren\): 07\.2024 bis 12\.2024/)
  assert.match(csv[3] ?? '', /;Summe gesamt;2;2;2;2;2;2;;;;;;;12;/)

  const after = at({ archivedOn: '2024-07-01' }, 2025)
  assert.deepEqual([after.counted, after.groups, after.personMonths], [null, [], 0])
  assert.match(wasteReportCsv(after).split('\r\n')[1] ?? '', /^Alle Eingänge;Summe gesamt;;;;;;;;;;;;;;.*nicht gezählt/)
  assert.deepEqual(at({ ownershipTransferOn: '2025-07-10' }, 2025).groups[0]?.sums, [0, 0, 0, 0, 0, 0, 0, 2, 2, 2, 2, 2])
  assert.deepEqual(at({ ownershipTransferOn: '2025-07-10' }, 2025, 15).groups[0]?.sums, [0, 0, 0, 0, 0, 0, 2, 2, 2, 2, 2, 2])
  assert.equal('counted' in at({}, 2099), false, 'ganzes Jahr: keine Angabe, auch in der Zukunft')
  assert.equal('counted' in at({ archivedOn: '2025-12-15' }, 2025), false, 'alle zwölf Zähltage liegen davor')
})

test('Garage ohne gewählte Art: 0 m² und nie Bewohner ist keine Wohnung und fehlt, vermietet wie leer', () => {
  const units = [unit('A'), unit('Garage', { areaM2: 0 }), unit('Leere Garage', { areaM2: 0 }), unit('Ausgenommen', { areaM2: 0, participates: false })]
  const tenancies = [
    tenancy('t1', 'A', '2025-01-01', null, [{ from: '2025-01-01', persons: 2 }]),
    // `persons` steht ohne eigene Angabe auf 1; maßgeblich ist die Staffel
    tenancy('t2', 'Garage', '2025-04-01', '2025-09-30', [{ from: '2025-04-01', persons: 0 }], { persons: 1 }),
  ]
  const r = wasteReport({ property, units, tenancies, year: 2025, countDay: 1, includeSelf: true })
  assert.deepEqual(r.groups.flatMap((g) => g.rows.map((x) => x.unitName)), ['A'])
  assert.deepEqual(r.sums, Array(12).fill(2))
  assert.doesNotMatch(wasteReportCsv(r), /Garage|Personenzahl fehlt|frei/)
  const yard = wasteReport({ property, units: units.slice(1), tenancies, year: 2025, countDay: 1, includeSelf: true })
  assert.deepEqual(yard.groups, [], 'ein Garagenhof hat keine Wohnung')
  assert.deepEqual(r.omitted, ['Garage', 'Leere Garage', 'Ausgenommen'], 'was nur vermutet wegfällt, nennt der Bericht')
  assert.deepEqual(yard.omitted, r.omitted, 'auch ohne jede Wohnung')
  const chosen = wasteReport({ property, units: units.map((u) => (u.areaM2 > 0 ? u : { ...u, kind: 'stellplatz' as const })), tenancies, year: 2025, countDay: 1, includeSelf: true })
  assert.equal('omitted' in chosen, false, 'mit gewählter Art ist nichts vermutet')
  const sold = wasteReport({ property: { ...property, ownershipTransferOn: '2027-01-01' }, units, tenancies, year: 2025, countDay: 1, includeSelf: true })
  assert.equal('omitted' in sold, false, 'ohne gezählten Monat keine Liste und nichts weggelassen')
})

test('Garage ohne gewählte Art: eine Wohnung mit vergessener Fläche, ein Zimmer und Selbstgenutztes verschwinden nicht', () => {
  const rowsOf = (units: Unit[], tenancies: Tenancy[]) => wasteReport({ property, units, tenancies, year: 2025, countDay: 1, includeSelf: true })
    .groups.flatMap((g) => g.rows.map((x) => [x.unitName, ...x.cells.map((c) => `${c.status}:${c.persons}`)]))
  const none = (id: string, u: string) => tenancy(id, u, '2025-01-01', null, [{ from: '2025-01-01', persons: 0 }])
  const all = (cell: string) => Array<string>(12).fill(cell)

  assert.deepEqual(rowsOf([unit('A')], [none('t', 'A')]), [['A', ...all('personsMissing:0')]], 'mit Fläche warnt die 0')
  assert.deepEqual(rowsOf([unit('A', { areaM2: 0, kind: 'wohnung' })], [none('t', 'A')]), [['A', ...all('personsMissing:0')]], 'die gewählte Art geht vor')
  assert.deepEqual(rowsOf([unit('A', { areaM2: 0 })], [tenancy('t', 'A', '2025-01-01', null, [{ from: '2025-01-01', persons: 3 }])]), [['A', ...all('occupied:3')]])
  assert.deepEqual(rowsOf([unit('A', { areaM2: 0 })], [tenancy('t', 'A', '2020-01-01', '2024-12-31', [{ from: '2020-01-01', persons: 3 }])]), [['A', ...all('vacant:0')]], 'früher bewohnt, jetzt leer')
  assert.deepEqual(
    rowsOf([unit('A', { areaM2: 0 })], [tenancy('t', 'A', '2020-01-01', '2024-12-31', [{ from: '2020-01-01', persons: 3 }]), none('n', 'A')]),
    [['A', ...all('personsMissing:0')]], 'nach einem Mieter mit Bewohnern fehlt die Zahl',
  )
  assert.deepEqual(
    rowsOf([unit('WG', { areaM2: 0 }), unit('Z1', { areaM2: 0, parentUnitId: 'WG' }), unit('Z2', { areaM2: 0, parentUnitId: 'WG' })], [none('t', 'Z1')]),
    [['Z1 in der Wohnung WG', ...all('personsMissing:0')], ['Z2 in der Wohnung WG', ...all('vacant:0')]],
  )
  const self = { areaM2: 0, participates: false, selfUsed: true }
  const change = { usageChanges: [{ from: '2025-07-01', usage: 'vermietet' as const }] }
  assert.deepEqual(rowsOf([unit('A', { ...self, selfPersons: 0 })], []), [['A', ...all('self:0')]])
  assert.deepEqual(rowsOf([unit('A', { ...self, ...change, selfPersons: 2 })], []), [['A', ...all('self:2').slice(6), ...all('vacant:0').slice(6)]], 'der Vermieter hat dort gewohnt')
  assert.deepEqual(rowsOf([unit('A', { ...self, ...change })], []), [['A', ...all('self:0').slice(6), ...all('vacant:0').slice(6)]], 'ohne Angabe der eigenen Personen ist die 0 keine Angabe')
})

test('Invariante: Weglassen ändert keine Summe, und jede Einheit steht in der Liste, unter den weggelassenen oder ist ausdrücklich keine Wohnung', () => {
  let omitted = 0
  for (let seed = 1; seed <= 400; seed++) {
    const rnd = makeRng(seed * 7919)
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)] as T
    const day = (year: number) => `${year}-${pick(['01', '04', '07', '10'])}-${pick(['01', '15'])}`
    const units: Unit[] = []
    const tenancies: Tenancy[] = []
    for (let i = 0; i < 6; i++) {
      const id = `u${i}`
      const usage = pick(['vermietet', 'vermietet', 'eigen', 'ausgenommen'] as const)
      const flat = pick([undefined, undefined, undefined, units.find((u) => !u.parentUnitId)?.id])
      units.push(unit(id, {
        areaM2: pick([0, 0, 0, 50]), participates: usage === 'vermietet', selfUsed: usage === 'eigen',
        ...(flat === undefined ? {} : { parentUnitId: flat }),
        ...pick([{}, { selfPersons: 0 }, { selfPersons: 2 }]),
        ...pick([{}, {}, {}, { kind: 'wohnung' as const }, { kind: 'stellplatz' as const }, { kindChanges: [{ from: day(2025), kind: 'stellplatz' as const }] }]),
        ...pick([{}, {}, { usageChanges: [{ from: day(2025), usage: pick(['vermietet', 'eigen'] as const) }] }]),
      }))
      const persons = () => pick([0, 0, 0, 1, 3])
      if (rnd() < 0.7) tenancies.push(tenancy(`a${i}`, id, '2023-01-01', pick([null, '2024-12-31', '2025-05-20']), [{ from: '2023-01-01', persons: persons() }, ...pick([[], [{ from: day(2025), persons: persons() }]])], { persons: 1 }))
      if (rnd() < 0.4) tenancies.push(tenancy(`b${i}`, id, '2025-06-10', null, [{ from: '2025-06-10', persons: persons() }], { persons: 1 }))
    }
    const input = { property, tenancies, year: 2025, countDay: pick([1, 15]), includeSelf: rnd() < 0.5 }
    const r = wasteReport({ ...input, units })
    // Ausdrücklich eine Wohnung: Dann fällt nichts durch die Vermutung weg
    const all = wasteReport({ ...input, units: units.map((u) => (u.kind ? u : { ...u, kind: 'wohnung' as const })) })
    assert.deepEqual([r.sums, r.personMonths], [all.sums, all.personMonths], `Startwert ${seed}`)
    const names = (x: typeof r) => x.groups.flatMap((g) => g.rows.map((row) => row.unitName))
    assert.deepEqual([...names(r), ...(r.omitted ?? [])].sort(), names(all).sort(), `Startwert ${seed}: keine Einheit verschwindet unerwähnt`)
    for (const name of r.omitted ?? []) {
      assert.ok(tenancies.filter((t) => t.unitId === name).every((t) => t.personHistory.every((e) => e.persons === 0)), `Startwert ${seed}: ${name} war bewohnt und fehlt`)
    }
    omitted += r.omitted?.length ?? 0
  }
  assert.ok(omitted > 100, `nur ${omitted} weggelassen, der Test prüft zu wenig`)
})
