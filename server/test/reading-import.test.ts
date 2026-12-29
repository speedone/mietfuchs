// Zählerstände aus einer Tabelle einlesen (#695): der CSV-Leser und jede Regel des Plans, ohne Server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { csvTemplate, MAX_TABLE_ROWS, readCsv, type CsvTable } from '../src/tableImport/csv.ts'
import {
  NO_DECISIONS, parseDay, planReadingImport, READING_TEMPLATE, READING_TEMPLATE_TWO_TARIFFS, readingDecisionsOf, readingImportToken, readingTableProblem,
  type ReadingImportChecks, type ReadingImportStock,
} from '../src/tableImport/readingImport.ts'
import { tariffProblem } from '../../shared/tariffs.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { createEntity, insertReadings } from '../src/db/repository.ts'
import { readStock } from '../src/db/read.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Meter, Reading, ReadingImportDecisions } from '../../shared/types.ts'

const tableOf = (text: string | Buffer): CsvTable => {
  const read = readCsv(typeof text === 'string' ? Buffer.from(text, 'utf8') : text)
  if ('problem' in read) assert.fail(read.problem)
  return read.table
}

// ---------- CSV ----------

test('CSV: Semikolon, Komma und Tabulator, je an der Kopfzeile erkannt', () => {
  assert.deepEqual(tableOf('Zähler;Datum;Stand\nKaltwasser;31.12.2025;1234,5\n').rows, [{ line: 2, cells: ['Kaltwasser', '31.12.2025', '1234,5'] }])
  assert.deepEqual(tableOf('Zähler,Datum,Stand\nKaltwasser,2025-12-31,1234.5\n').rows, [{ line: 2, cells: ['Kaltwasser', '2025-12-31', '1234.5'] }])
  assert.deepEqual(tableOf('Zähler\tDatum\tStand\nKaltwasser\t31.12.2025\t1234,5').rows, [{ line: 2, cells: ['Kaltwasser', '31.12.2025', '1234,5'] }])
  // Mit Komma getrennt steht eine deutsche Zahl in Anführungszeichen.
  assert.deepEqual(tableOf('Zähler,Datum,Stand\nKaltwasser,31.12.2025,"1.234,5"\n').rows[0]?.cells, ['Kaltwasser', '31.12.2025', '1.234,5'])
})

test('CSV: Byte-Order-Mark, Zeilenenden von Windows, leere Zeilen zählen mit', () => {
  const t = tableOf(`﻿Zähler;Datum;Stand\r\n\r\nKaltwasser;31.12.2025;7\r\n;;\r\nStrom;31.12.2025;9\r\n`)
  assert.deepEqual(t.header, ['Zähler', 'Datum', 'Stand'])
  assert.deepEqual(t.rows.map((r) => r.line), [3, 5])
})

test('CSV: Anführungszeichen um Trennzeichen, Umbruch und verdoppelte Anführungszeichen', () => {
  const t = tableOf('Zähler;Wohnung;Datum;Stand\n"Wasser; kalt";"EG ""links""";31.12.2025;5\n"Zeile\n zwei";;31.12.2025;6\nZähler 3/4";;31.12.2025;7\n')
  assert.deepEqual(t.rows.map((r) => r.cells[0]), ['Wasser; kalt', 'Zeile\n zwei', 'Zähler 3/4"'])
  assert.equal(t.rows[0]?.cells[1], 'EG "links"')
  // Die Zeile nach der mehrzeiligen Zelle zählt als Datensatz, wie das Tabellenprogramm sie zählt.
  assert.deepEqual(t.rows.map((r) => r.line), [2, 3, 4])
})

test('CSV: Windows-1252 und UTF-16 mit Marke werden gelesen wie UTF-8', () => {
  const text = 'Zähler;Datum;Stand\nKüche Süd;31.12.2025;5\n'
  const expected = tableOf(text)
  assert.deepEqual(tableOf(Buffer.from(text, 'latin1')), expected)
  assert.deepEqual(tableOf(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])), expected)
})

test('CSV: keine Textdatei, leer, zu viele Zeilen: je ein Satz', () => {
  const problem = (data: Buffer): string => {
    const read = readCsv(data)
    return 'problem' in read ? read.problem : assert.fail('gelesen')
  }
  assert.match(problem(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0])), /keine CSV-Datei/)
  assert.match(problem(Buffer.from('\n\n')), /leer/)
  assert.match(problem(Buffer.from(`a;b\n${'x;y\n'.repeat(MAX_TABLE_ROWS + 1)}`)), /mehr als 5\.000 Zeilen/)
})

test('Vorlage: Kopfzeile und eine Beispielzeile, lesbar vom eigenen Leser und ohne Befund der Spalten', () => {
  const template = csvTemplate(READING_TEMPLATE)
  assert.ok(template.startsWith('﻿Zählernummer;Zähler;Wohnung;Datum;Stand\r\n'))
  const t = tableOf(template)
  assert.equal(t.rows.length, 1)
  assert.equal(readingTableProblem(t), null)
})

// ---------- Datum ----------

test('Datum: deutsch und technisch, mit Mitternacht; kein Tag, den es nicht gibt, kein zweistelliges Jahr', () => {
  assert.deepEqual(parseDay('31.12.2025'), { day: '2025-12-31' })
  assert.deepEqual(parseDay('1.3.2025'), { day: '2025-03-01' })
  assert.deepEqual(parseDay('2025-12-31'), { day: '2025-12-31' })
  assert.deepEqual(parseDay('31.12.2025 00:00'), { day: '2025-12-31' })
  assert.deepEqual(parseDay('2025-12-31T00:00:00'), { day: '2025-12-31' })
  for (const [raw, pattern] of [['31.02.2025', /gibt es nicht/], ['2025-13-01', /gibt es nicht/], ['31.12.25', /zweistelliges Jahr/], ['gestern', /kein Datum/], ['', /fehlt/], ['31.12.1850', /außerhalb/], ['12/31/2025', /kein Datum/]] as const) {
    const parsed = parseDay(raw)
    assert.ok('problem' in parsed && pattern.test(parsed.problem), `${raw}: ${JSON.stringify(parsed)}`)
  }
})

// ---------- Plan ----------

const meter = (id: string, name: string, unitId: string | null, more: Partial<Meter> = {}): Meter =>
  ({ id, propertyId: 'objekt-1', name, unitId, type: 'kaltwasser', unit: 'm³', ...more })
const reading = (meterId: string, date: string, value: number, more: Partial<Reading> = {}): Reading =>
  ({ id: `${meterId}-${date}`, meterId, date, value, ...more })
const STOCK: ReadingImportStock = {
  units: [{ id: 'u1', name: 'EG links' }, { id: 'u2', name: 'OG rechts' }],
  meters: [
    meter('m1', 'Kaltwasser', 'u1', { meterNumber: 'KW-100' }),
    meter('m2', 'Kaltwasser', 'u2', { meterNumber: 'KW-200' }),
    meter('m3', 'Hauptzähler', null),
    meter('m4', 'Heizkörper Küche', 'u1', { type: 'hkv', unit: '' }),
  ],
  readings: [reading('m1', '2024-12-31', 100), reading('m2', '2024-12-31', 50)],
}
const CHECKS: ReadingImportChecks = { today: '2026-01-15', closedAt: () => null, heatingClosedAt: () => null, refusal: async () => null }
const plan = (csv: string, decisions: ReadingImportDecisions = NO_DECISIONS, checks: Partial<ReadingImportChecks> = {}, stock = STOCK) =>
  planReadingImport(tableOf(csv), stock, decisions, { ...CHECKS, ...checks })
const HEAD = 'Zählernummer;Zähler;Wohnung;Datum;Stand\n'

test('Spalten: Reihenfolge frei, Groß und Klein und Umschrift egal, fehlende Pflichtspalte ist ein Satz', async () => {
  const p = await plan('STAND;datum;Zaehlernummer;Bemerkung\n120;31.12.2025;kw-100;egal\n')
  assert.deepEqual(p.writes, [{ meterId: 'm1', date: '2025-12-31', value: 120 }])
  assert.match(readingTableProblem(tableOf('Zähler;Stand\nx;1\n')) ?? '', /fehlt die Spalte „Datum“/)
  assert.match(readingTableProblem(tableOf('Zähler;Datum\nx;1\n')) ?? '', /fehlt die Spalte „Stand“/)
  assert.match(readingTableProblem(tableOf('Datum;Stand\nx;1\n')) ?? '', /Spalte für den Zähler/)
  assert.match(readingTableProblem(tableOf('Zähler;Datum;Stand\n')) ?? '', /nur die Kopfzeile/)
})

test('Zuordnung: über die Zählernummer, sonst über Name und Wohnung; das Haus für den Zähler ohne Wohnung', async () => {
  const p = await plan(`${HEAD}kw-200 ;;;31.12.2025;60\n;kaltwasser;EG-links;31.12.2025;120\n;Hauptzähler;Haus;31.12.2025;900\n;Hauptzähler;;30.11.2025;880\n`)
  assert.deepEqual(p.rows.map((r) => [r.status, r.meterId]), [['new', 'm2'], ['new', 'm1'], ['new', 'm3'], ['new', 'm3']])
  assert.equal(p.ready, true)
  assert.deepEqual(p.choices, [])
})

test('Zuordnung: Bei der Zählernummer zählt jedes Zeichen außer Groß, Klein und Leerraum, beim Namen dieselben Wörter', async () => {
  const stock: ReadingImportStock = { ...STOCK, meters: [meter('a', 'Zähler 12', 'u1', { meterNumber: '12-3' }), meter('b', 'Wasser', 'u2')] }
  const p = await plan(`${HEAD}1-23;;;31.12.2025;5\n123;;;31.12.2025;5\n;Zähler 1.2;;31.12.2025;5\n;zaehler  12;;30.11.2025;4\n12-3;;;31.10.2025;3\n`, NO_DECISIONS, {}, stock)
  assert.deepEqual(p.rows.map((r) => [r.status, r.meterId]), [['choose', undefined], ['choose', undefined], ['choose', undefined], ['new', 'a'], ['new', 'a']])
})

test('Zuordnung: Die Nummer geht vor, auch wenn Name und Wohnung einen anderen Zähler nennen', async () => {
  const p = await plan(`${HEAD}KW-200;Kaltwasser;EG links;31.12.2025;60\n`)
  assert.deepEqual(p.rows.map((r) => r.meterId), ['m2'])
})

test('Zuordnung: nicht eindeutig oder unbekannt ist gelb mit Auswahl und wird nie geraten', async () => {
  const csv = `${HEAD};Kaltwasser;;31.12.2025;120\n;Kaltwasser;;30.11.2025;118\n;Gartenwasser;;31.12.2025;5\nKW-999;Kaltwasser;EG links;31.12.2025;121\n`
  const p = await plan(csv)
  assert.deepEqual(p.rows.map((r) => r.status), ['choose', 'choose', 'choose', 'choose'])
  assert.deepEqual(p.writes, [])
  assert.equal(p.ready, false)
  const [same, unknown, number] = p.choices
  assert.deepEqual([same?.candidates, same?.lines], [['m1', 'm2'], [2, 3]])
  assert.match(same?.reason ?? '', /Mehrere Zähler heißen „Kaltwasser“/)
  // Unbekannter Name: alle Zähler des Objekts stehen zur Wahl.
  assert.deepEqual(unknown?.candidates, ['m1', 'm2', 'm3', 'm4'])
  assert.match(unknown?.reason ?? '', /gibt es in diesem Objekt nicht/)
  // Unbekannte Nummer: Der Name allein entscheidet nicht, sein Zähler steht nur zur Wahl.
  assert.deepEqual(number?.candidates, ['m1'])
  assert.match(number?.reason ?? '', /Zählernummer KW-999 trägt kein Zähler/)

  // Mit Antwort: eine Wahl gilt für alle Zeilen dieses Zählers, „nicht einlesen“ nimmt sie heraus.
  const answered = await plan(csv, { meters: { [same?.key ?? '']: 'm2', [unknown?.key ?? '']: '', [number?.key ?? '']: 'm1' }, confirmed: [] })
  assert.deepEqual(answered.rows.map((r) => [r.status, r.meterId]), [['new', 'm2'], ['new', 'm2'], ['skipped', undefined], ['new', 'm1']])
  assert.equal(answered.ready, true)
  // Eine Antwort mit einem Zähler, den es nicht gibt, gilt nicht.
  const wrong = await plan(csv, { meters: { [same?.key ?? '']: 'fremd' }, confirmed: [] })
  assert.equal(wrong.rows[0]?.status, 'choose')
})

test('Schreibweise: deutsche und technische Zahl wie im Formular, Unlesbares und Negatives abgelehnt mit Zeile und Grund', async () => {
  const p = await plan(`${HEAD}KW-100;;;31.12.2025;1.234,5\nKW-200;;;31.12.2025;1234.5\n;Hauptzähler;;31.12.2025;12 Stück\n;Hauptzähler;;30.11.2025;-3\n;Hauptzähler;;31.10.2025;\n;Hauptzähler;;31.13.2025;5\n;;;31.12.2025;5\n`)
  assert.deepEqual(p.writes, [{ meterId: 'm1', date: '2025-12-31', value: 1234.5 }, { meterId: 'm2', date: '2025-12-31', value: 1234.5 }])
  const rejected = p.rows.filter((r) => r.status === 'rejected').map((r) => r.message ?? '')
  assert.equal(rejected.length, 5)
  assert.match(rejected[0] ?? '', /^Zeile 4: „12 Stück“ ist kein Zählerstand/)
  assert.match(rejected[1] ?? '', /^Zeile 5: „-3“ ist kein Zählerstand/)
  assert.match(rejected[2] ?? '', /^Zeile 6: Der Zählerstand fehlt\.$/)
  assert.match(rejected[3] ?? '', /^Zeile 7: Das Datum „31\.13\.2025“ gibt es nicht\.$/)
  assert.match(rejected[4] ?? '', /^Zeile 8: Der Zähler fehlt/)
  for (const text of rejected) assert.match(text, /[.!?]$/)
})

test('Doppelte: gleicher Zähler, Tag und Stand im Bestand oder weiter oben in der Datei wird übersprungen', async () => {
  const p = await plan(`${HEAD}KW-100;;;31.12.2024;100\nKW-100;;;31.12.2025;120\n;Kaltwasser;EG links;31.12.2025;120,0\n`)
  assert.deepEqual(p.rows.map((r) => r.status), ['duplicate', 'new', 'duplicate'])
  assert.match(p.rows[2]?.message ?? '', /Zeile 3/)
  assert.deepEqual(p.writes, [{ meterId: 'm1', date: '2025-12-31', value: 120 }])
  assert.deepEqual([p.summary.write, p.summary.duplicates], [1, 2])
})

test('Derselbe Tag mit anderem Stand wird abgelehnt, im Bestand wie in der Datei', async () => {
  const p = await plan(`${HEAD}KW-100;;;31.12.2024;101\nKW-200;;;31.12.2025;60\nKW-200;;;31.12.2025;61\n`)
  assert.deepEqual(p.rows.map((r) => r.status), ['rejected', 'new', 'rejected'])
  assert.match(p.rows[0]?.message ?? '', /^Zeile 2: .*schon ein anderer Stand erfasst \(100\)/)
  assert.match(p.rows[2]?.message ?? '', /^Zeile 4: .*nennt Zeile 3 .*anderen Stand \(60\)/)
})

test('Rückfrage wie im Fenster der Ablesung: Rücklauf und Zukunft sind gelb und nur mit Bestätigung dabei', async () => {
  const csv = `${HEAD}KW-100;;;31.12.2025;90\nKW-200;;;31.12.2026;70\nKW-200;;;31.12.2025;60\n`
  const p = await plan(csv)
  assert.deepEqual(p.rows.map((r) => [r.status, r.confirmed]), [['question', false], ['question', false], ['new', undefined]])
  assert.match(p.rows[0]?.message ?? '', /Der Stand 90 m³ liegt unter dem vorigen Stand 100 m³ vom 31\.12\.2024; der Verbrauch dazwischen wäre negativ\. Wurde der Zähler getauscht, erfassen Sie den Zählerwechsel auf der Seite „Zähler“ von Hand\./)
  assert.match(p.rows[1]?.message ?? '', /Das Datum 31\.12\.2026 liegt in der Zukunft\./)
  assert.deepEqual(p.writes, [{ meterId: 'm2', date: '2025-12-31', value: 60 }])
  assert.equal(p.summary.unconfirmed, 2)
  const confirmed = await plan(csv, { meters: {}, confirmed: [2] })
  assert.deepEqual(confirmed.rows.map((r) => [r.status, r.confirmed]), [['question', true], ['question', false], ['new', undefined]])
  assert.deepEqual(confirmed.writes.map((w) => w.value), [90, 60])
})

test('Rückfrage sieht die Nachbarzeilen der Tabelle: ein Vertipper macht auch den folgenden Stand gelb', async () => {
  const p = await plan(`${HEAD}KW-100;;;31.03.2025;105\nKW-100;;;30.06.2025;1100\nKW-100;;;30.09.2025;115\n`)
  assert.deepEqual(p.rows.map((r) => r.status), ['new', 'question', 'question'])
  assert.match(p.rows[1]?.message ?? '', /liegt über dem folgenden Stand 115 m³ vom 30\.09\.2025/)
  assert.match(p.rows[2]?.message ?? '', /liegt unter dem vorigen Stand 1\.100 m³ vom 30\.06\.2025/)
})

test('Rückfrage am Zählerwechsel und am Heizkostenverteiler rechnet wie die Segmente', async () => {
  const stock: ReadingImportStock = {
    ...STOCK,
    readings: [reading('m1', '2024-12-31', 100), reading('m1', '2025-06-30', 0, { replacement: true, oldEndValue: 130 }), reading('m4', '2024-12-31', 800)],
  }
  const p = await plan(`${HEAD}KW-100;;;31.03.2025;140\nKW-100;;;31.12.2025;20\n;Heizkörper Küche;EG links;31.12.2025;300\n`, NO_DECISIONS, {}, stock)
  assert.deepEqual(p.rows.map((r) => r.status), ['question', 'new', 'question'])
  assert.match(p.rows[0]?.message ?? '', /über dem Endstand des alten Zählers 130 m³ beim Zählerwechsel am 30\.06\.2025/)
  assert.match(p.rows[2]?.message ?? '', /Hat der Heizkostenverteiler am Stichtag auf null gesetzt, erfassen Sie den Stichtagswert/)
})

test('Abgeschlossener Zeitraum und Ablehnung des Wächters: abgelehnt mit Zeile und Grund, nichts davon wird geschrieben', async () => {
  const p = await plan(`${HEAD}KW-100;;;30.06.2025;110\nKW-100;;;31.03.2026;125\nKW-200;;;31.03.2026;70\n`, NO_DECISIONS, {
    today: '2026-04-01',
    closedAt: (day) => (day.startsWith('2025') ? '2025' : null),
    refusal: async (r) => (r.meterId === 'm2' ? 'Die Heizperiode 2026 ist abgeschlossen.' : null),
  })
  assert.deepEqual(p.rows.map((r) => r.status), ['rejected', 'new', 'rejected'])
  assert.match(p.rows[0]?.message ?? '', /^Zeile 2: Der 30\.06\.2025 liegt im abgeschlossenen Zeitraum 2025/)
  assert.equal(p.rows[2]?.message, 'Zeile 4: Die Heizperiode 2026 ist abgeschlossen.')
  assert.deepEqual(p.writes, [{ meterId: 'm1', date: '2026-03-31', value: 125 }])
})

test('Prüfmarke: gleich bei gleichem Plan, anders bei anderer Antwort oder anderem Bestand', async () => {
  const csv = `${HEAD}KW-100;;;31.12.2025;90\n`
  const token = async (d: ReadingImportDecisions, stock = STOCK) => readingImportToken(await plan(csv, d, {}, stock), d)
  assert.equal(await token(NO_DECISIONS), await token({ meters: {}, confirmed: [] }))
  assert.notEqual(await token(NO_DECISIONS), await token({ meters: {}, confirmed: [2] }))
  assert.notEqual(await token(NO_DECISIONS), await token(NO_DECISIONS, { ...STOCK, readings: [...STOCK.readings, reading('m1', '2025-06-30', 95)] }))
})

test('Antworten des Browsers: lesbar oder null, nie halb', () => {
  assert.deepEqual(readingDecisionsOf(undefined), NO_DECISIONS)
  assert.deepEqual(readingDecisionsOf('{"meters":{"a|b|c":"m1","x":""},"confirmed":[2,5]}'), { meters: { 'a|b|c': 'm1', x: '' }, confirmed: [2, 5] })
  for (const raw of ['{', '[]', '{"meters":[]}', '{"meters":{"a":1}}', '{"confirmed":["2"]}', '{"confirmed":[1.5]}', 'null']) {
    assert.equal(readingDecisionsOf(raw), null, raw)
  }
  assert.deepEqual(readingDecisionsOf('{"numbers":"technical"}'), { meters: {}, confirmed: [], numbers: 'technical' })
  assert.equal(readingDecisionsOf('{"numbers":"us"}'), null)
})

// ---------- Durchsicht: mehrdeutige Zahlen, überzählige Zellen, widersprechender Name, doppelte Spalten ----------

test('Mehrdeutiger Stand („123.456“, „1,234“) wird nie still gelesen: gelb mit beiden Lesarten, ohne Wahl nicht eingelesen', async () => {
  const csv = `${HEAD}KW-100;;;31.07.2025;123.456\nKW-200;;;31.07.2025;1,234\nKW-100;;;31.08.2025;130\n`
  const p = await plan(csv)
  assert.deepEqual(p.rows.map((r) => [r.status, r.value]), [['ambiguous', undefined], ['ambiguous', undefined], ['new', 130]])
  assert.match(p.rows[0]?.message ?? '', /„123\.456“ ist mehrdeutig: 123,456 oder 123456\?/)
  assert.match(p.rows[1]?.message ?? '', /„1,234“ ist mehrdeutig: 1,234 oder 1234\?/)
  assert.deepEqual(p.numberQuestion?.lines, [2, 3])
  assert.deepEqual([p.ready, p.summary.ambiguous], [false, 2], 'solange die Schreibweise offen ist, wird nichts eingelesen')
  assert.deepEqual(p.writes.map((w) => w.value), [130], 'kein mehrdeutiger Stand unter den Schreibvorgängen')
  // Die Wahl gilt für die mehrdeutigen Werte der Datei.
  const german = await plan(csv, { ...NO_DECISIONS, numbers: 'german' })
  assert.deepEqual(german.rows.slice(0, 2).map((r) => r.value), [123456, 1.234])
  const technical = await plan(csv, { ...NO_DECISIONS, numbers: 'technical' })
  assert.deepEqual(technical.rows.slice(0, 2).map((r) => r.value), [123.456, 1234])
  assert.equal(technical.summary.ambiguous, 0)
})

test('Mehrdeutiger Stand: Eindeutige Werte derselben Spalte entscheiden die Schreibweise, widersprüchliche nicht', async () => {
  // „98.5“ beweist den Dezimalpunkt.
  const point = await plan(`${HEAD}KW-100;;;31.07.2025;123.456\nKW-200;;;31.07.2025;98.5\n`)
  assert.deepEqual(point.rows.map((r) => [r.status === 'ambiguous', r.value]), [[false, 123.456], [false, 98.5]])
  // „1.234,5“ beweist den Tausenderpunkt, „98,5“ das Dezimalkomma.
  const thousands = await plan(`${HEAD}KW-100;;;31.07.2025;123.456\nKW-200;;;31.07.2025;1.234,5\n`)
  assert.equal(thousands.rows[0]?.value, 123456)
  const comma = await plan(`${HEAD}KW-100;;;31.07.2025;123.456\nKW-200;;;31.07.2025;98,5\n`)
  assert.equal(comma.rows[0]?.value, 123456)
  // „0,456“ kann kein Tausender sein und beweist ebenfalls das Dezimalkomma; „0.456“ den Dezimalpunkt.
  assert.equal((await plan(`${HEAD}KW-100;;;31.07.2025;123.456\nKW-200;;;31.07.2025;0,456\n`)).rows[0]?.value, 123456)
  assert.equal((await plan(`${HEAD}KW-100;;;31.07.2025;123.456\nKW-200;;;31.07.2025;0.456\n`)).rows[0]?.value, 123.456)
  // Beides in einer Spalte: Es bleibt bei der Frage.
  const both = await plan(`${HEAD}KW-100;;;31.07.2025;123.456\nKW-200;;;31.07.2025;98.5\nKW-200;;;31.08.2025;99,5\n`)
  assert.equal(both.rows[0]?.status, 'ambiguous')
  assert.deepEqual(both.rows.slice(1).map((r) => r.value), [98.5, 99.5])
})

test('Überzählige Zellen: Eine Zeile mit mehr gefüllten Zellen als die Kopfzeile wird abgelehnt', async () => {
  const comma = await plan('Zählernummer,Datum,Stand\nKW-100,01.03.2025,1234,5\nKW-200,01.03.2025,60\nKW-200,01.04.2025,61,\n')
  assert.deepEqual(comma.rows.map((r) => r.status), ['rejected', 'new', 'new'])
  assert.match(comma.rows[0]?.message ?? '', /^Zeile 2 hat mehr Spalten als die Kopfzeile; steht ein Komma im Stand, setzen Sie den Wert in Anführungszeichen oder speichern Sie die Tabelle mit Semikolon\.$/)
  const semi = await plan('Zählernummer;Datum;Stand\nKW-100;01.03.2025;12;34\n')
  assert.deepEqual(semi.rows.map((r) => r.status), ['rejected'])
  assert.equal(semi.writes.length, 0)
})

test('Nummer trifft, Name oder Wohnung der Datei widersprechen: gelb mit beiden Angaben, nur mit Bestätigung', async () => {
  const csv = `${HEAD}KW-200;Hauptzähler;;31.12.2025;60\nKW-100;Kaltwasser;OG rechts;31.12.2025;120\nKW-100;kaltwasser;EG links;30.11.2025;118\nKW-200;Wasser;;30.11.2025;58\n`
  const p = await plan(csv)
  assert.deepEqual(p.rows.map((r) => [r.status, r.meterId]), [['question', 'm2'], ['question', 'm1'], ['new', 'm1'], ['question', 'm2']])
  assert.match(p.rows[0]?.message ?? '', /Die Zählernummer KW-200 gehört zu „Kaltwasser \(OG rechts, Nr\. KW-200\)“, die Datei nennt „Hauptzähler“\./)
  assert.match(p.rows[1]?.message ?? '', /die Datei nennt „Kaltwasser · OG rechts“/)
  assert.deepEqual(p.writes.map((w) => w.value), [118])
  const confirmed = await plan(csv, { ...NO_DECISIONS, confirmed: [2] })
  assert.deepEqual(confirmed.writes.map((w) => w.value), [60, 118])
  // Ein Name, der nur einen Teil des Zählernamens nennt, widerspricht nicht.
  const stock: ReadingImportStock = { ...STOCK, meters: [meter('m1', 'Kaltwasser EG links', 'u1', { meterNumber: 'KW-100' })] }
  const part = await plan(`${HEAD}KW-100;Kaltwasser;EG links;31.12.2025;120\n`, NO_DECISIONS, {}, stock)
  assert.deepEqual(part.rows.map((r) => r.status), ['new'])
})

test('Spalten: zwei Spalten für dieselbe Angabe lehnen die Datei ab, eine Einheit in Klammern stört nicht', async () => {
  assert.match(readingTableProblem(tableOf('Zählernummer;Datum;Wert;Stand\nKW-100;31.12.2025;10;50\n')) ?? '', /Die Spalten „Wert“ und „Stand“ nennen beide den Zählerstand\./)
  assert.match(readingTableProblem(tableOf('Zähler;Datum;Stand;Datum;Stand\nx;31.12.2025;1;31.12.2024;2\n')) ?? '', /Die Spalten „Datum“ und „Datum“ nennen beide das Datum\./)
  const p = await plan('Zählernummer;Datum;Stand (m³)\nKW-100;31.12.2025;120\n')
  assert.deepEqual(p.writes, [{ meterId: 'm1', date: '2025-12-31', value: 120 }])
  const bracket = await plan('Zählernummer;Ablesedatum;Zählerstand [kWh]\nKW-100;31.12.2025;121\n')
  assert.equal(bracket.writes[0]?.value, 121)
})

test('Kopfzeile: sep= wird übersprungen; steht der Kopf nicht in der ersten Zeile, sagt es die Meldung', () => {
  const withSep = tableOf('sep=;\r\nZählernummer;Datum;Stand\r\nKW-100;31.12.2025;120\r\n')
  assert.deepEqual(withSep.header, ['Zählernummer', 'Datum', 'Stand'])
  assert.deepEqual(withSep.rows.map((r) => r.line), [2], 'die Zeile sep= zeigt das Tabellenprogramm nicht')
  assert.deepEqual(tableOf('sep=,\nZählernummer,Datum,Stand\nKW-100,31.12.2025,120\n').rows[0]?.cells, ['KW-100', '31.12.2025', '120'])
  const titled = readingTableProblem(tableOf('Zählerstände 2025;;\nZählernummer;Datum;Stand\nKW-100;31.12.2025;120\n')) ?? ''
  assert.match(titled, /Die Spaltennamen stehen in Zeile 2\. Die erste Zeile der Tabelle muss die Spaltennamen tragen/)
  const noise = readingTableProblem(tableOf('qwertz;asdf\n1;2\n')) ?? ''
  assert.match(noise, /In der ersten Zeile stehen keine Spaltennamen\. Die erste Zeile der Tabelle muss die Spaltennamen tragen/)
})

test('Zählernummer: Groß und Klein und Leerraum zählen nicht, führende Nullen, Bindestriche und andere Zeichen schon', async () => {
  const stock: ReadingImportStock = { ...STOCK, meters: [meter('a', 'A', 'u1', { meterNumber: 'X 1' }), meter('b', 'B', 'u2', { meterNumber: '0042' })] }
  const p = await plan(`${HEAD}x1;;;31.12.2025;1\n X  1 ;;;30.11.2025;1\n42;;;31.12.2025;1\n0042;;;31.12.2025;1\nX-1;;;31.12.2025;1\nX.1;;;31.12.2025;1\n`, NO_DECISIONS, {}, stock)
  assert.deepEqual(p.rows.map((r) => [r.status, r.meterId]), [['new', 'a'], ['new', 'a'], ['choose', undefined], ['new', 'b'], ['choose', undefined], ['choose', undefined]])
})

test('Datum mit Uhrzeit außer Mitternacht bleibt abgelehnt', () => {
  assert.ok('problem' in parseDay('31.12.2025 14:30'))
  assert.ok('problem' in parseDay('2025-12-31T14:30:00'))
})

// ---------- Durchsicht 2 ----------

test('Negativer mehrdeutiger Stand („-1.234“, „−1,234“) behält sein Vorzeichen und wird abgelehnt, auch mit Antwort', async () => {
  const csv = `${HEAD}KW-100;;;31.07.2025;-1.234\nKW-200;;;31.07.2025;−1,234\nKW-100;;;31.08.2025;130\n`
  for (const decisions of [NO_DECISIONS, { ...NO_DECISIONS, numbers: 'german' as const }, { ...NO_DECISIONS, numbers: 'technical' as const }]) {
    const p = await plan(csv, decisions)
    assert.deepEqual(p.rows.map((r) => r.status), ['rejected', 'rejected', 'new'], JSON.stringify(decisions))
    assert.match(p.rows[0]?.message ?? '', /^Zeile 2: „-1\.234“ ist kein Zählerstand/)
    assert.match(p.rows[1]?.message ?? '', /^Zeile 3: „−1,234“ ist kein Zählerstand/)
    assert.equal(p.numberQuestion, undefined, 'ein negativer Wert fragt nicht nach der Schreibweise')
    assert.deepEqual(p.writes.map((w) => w.value), [130])
  }
})

test('CSV: Ein nicht geschlossenes Anführungszeichen lehnt die Datei mit der Zeile ab, statt den Rest zu verschlucken', () => {
  const problem = (text: string): string => {
    const read = readCsv(Buffer.from(text, 'utf8'))
    return 'problem' in read ? read.problem : assert.fail(`gelesen: ${JSON.stringify(read.table.rows)}`)
  }
  assert.match(problem('Zählernummer;Zähler;Datum;Stand\n111;"Kaltwasser;31.12.2023;10\n111;Kaltwasser;31.12.2024;20\n'),
    /^In Zeile 2 öffnet ein Anführungszeichen eine Zelle, die bis zum Ende der Datei nicht geschlossen wird\./)
  // Die Zeile sep= zählt nicht mit, eine mehrzeilige Zelle davor ist ein Datensatz.
  assert.match(problem('sep=;\nZähler;Datum;Stand\n"a\nb";31.12.2025;1\nx;"31.12.2025;2\n'), /^In Zeile 3 /)
})

test('Abgeschlossene Heizkostenabrechnung (Weg d): der Stand eines Geräts darin abgelehnt, auch nach der Wahl des Zählers', async () => {
  const checks = { heatingClosedAt: (meterId: string, day: string) => (meterId === 'm4' && day <= '2025-04-30' ? '2024/2025' : null) }
  const p = await plan(`${HEAD};Heizkörper Küche;EG links;30.04.2025;300\n;Heizkörper Küche;EG links;31.05.2025;320\nKW-100;;;30.04.2025;110\n`, NO_DECISIONS, checks)
  assert.deepEqual(p.rows.map((r) => r.status), ['rejected', 'new', 'new'])
  assert.equal(p.rows[0]?.message, 'Zeile 2: Der 30.04.2025 liegt in der abgeschlossenen Heizkostenabrechnung 2024/2025; daran ändert das Einlesen nichts. Öffnen Sie die Heizkostenabrechnung wieder, wenn der Stand dorthin gehört.')
  assert.deepEqual(p.writes.map((w) => w.value), [320, 110])
})

test('Zählerwechsel am selben Tag: abgelehnt mit dem Wechsel statt „anderer Stand (0)“; seine Stände sind schon erfasst', async () => {
  const stock: ReadingImportStock = { ...STOCK, readings: [reading('m1', '2024-12-31', 100), reading('m1', '2025-06-30', 0, { replacement: true, oldEndValue: 130 })] }
  const p = await plan(`${HEAD}KW-100;;;30.06.2025;135\nKW-100;;;30.06.2025;130\nKW-100;;;30.06.2025;0\n`, NO_DECISIONS, {}, stock)
  assert.deepEqual(p.rows.map((r) => r.status), ['rejected', 'duplicate', 'duplicate'])
  assert.equal(p.rows[0]?.message, 'Zeile 2: Am 30.06.2025 ist für diesen Zähler ein Zählerwechsel erfasst (Endstand des alten Zählers 130, Anfangsstand des neuen 0). Einen weiteren Stand an diesem Tag liest die Tabelle nicht ein; prüfen Sie den Wechsel auf der Seite „Zähler“.')
  assert.equal(p.rows[1]?.message, 'Dieser Stand steht schon im Zählerwechsel vom 30.06.2025.')
  assert.deepEqual(p.writes, [])
})

test('Antwort zur Wahl des Zählers gilt nur mit einem Zähler aus der Auswahl', async () => {
  const csv = `${HEAD};Kaltwasser;;31.12.2025;120\n`
  const key = (await plan(csv)).choices[0]?.key ?? assert.fail('keine Wahl')
  assert.equal((await plan(csv, { meters: { [key]: 'm3' }, confirmed: [] })).rows[0]?.status, 'choose', 'm3 steht nicht zur Wahl')
  assert.equal((await plan(csv, { meters: { [key]: 'm2' }, confirmed: [] })).rows[0]?.status, 'new')
})

test('Schreibweise: Ein negativer Wert beweist nichts über die Schreibweise der Spalte', async () => {
  // „-98.5“ ist abgelehnt; die Frage zu „123.456“ bleibt offen, statt still technisch gelesen zu werden.
  const p = await plan(`${HEAD}KW-100;;;31.07.2025;123.456\nKW-200;;;31.07.2025;-98.5\n`)
  assert.deepEqual(p.rows.map((r) => r.status), ['ambiguous', 'rejected'])
})

// ---------- Schreiben ----------

test('Einlesen: scheitert die zweite Zeile (unbekannter Zähler) beim Schreiben, bleibt keine Ablesung gespeichert', async () => {
  const opened = await openFreshDatabase(fs.mkdtempSync(path.join(os.tmpdir(), 'mf-reading-tx-')))
  try {
    const propertyId = (await opened.read((db) => readStock(db))).properties[0]?.id ?? assert.fail('kein Objekt')
    await opened.write((db) => createEntity(db, 'meters', 'm1', { propertyId, name: 'K1', type: 'kaltwasser', unitId: null }))
    let n = 0
    await assert.rejects(opened.write((db) => insertReadings(db, [{ meterId: 'm1', date: '2025-01-01', value: 1 }, { meterId: 'gibtsnicht', date: '2025-02-01', value: 2 }], () => `r${n++}`, 'Einlesen')))
    assert.equal((await opened.read((db) => readStock(db))).readings.length, 0, 'ganz oder gar nicht')
  } finally {
    opened.close()
  }
})

// ---------- Zwei Tarife (#1023) ----------

const TWO: ReadingImportStock = {
  ...STOCK,
  meters: [...STOCK.meters, meter('s1', 'Strom', 'u1', { type: 'strom', unit: 'kWh', meterNumber: 'ST-1', twoTariffs: true })],
  readings: [...STOCK.readings, reading('s1', '2024-12-31', 1500, { lowValue: 500 })],
}
const NT_HEAD = 'Zählernummer;Datum;Stand;Stand NT\n'
// Die Ablehnung wie im Betrieb: der Wächter der Ablesung, hier ohne Datenbank
const tariffRefusal: ReadingImportChecks['refusal'] = async (r) =>
  tariffProblem(TWO.meters.find((m) => m.id === r.meterId) ?? {}, r, TWO.readings.filter((x) => x.meterId === r.meterId))
const twoPlan = (csv: string, decisions: ReadingImportDecisions = NO_DECISIONS, stock = TWO) => plan(csv, decisions, { refusal: tariffRefusal }, stock)

test('Zwei Tarife: Stand ist HT, Stand NT kommt dazu, geschrieben wird die Summe; ein Zähler mit einem Tarif bleibt daneben wie bisher', async () => {
  const p = await twoPlan(`${NT_HEAD}ST-1;31.12.2025;1.400,5;700,25\nKW-100;31.12.2025;120;\n`)
  assert.deepEqual(p.writes, [{ meterId: 's1', date: '2025-12-31', value: 2100.75, lowValue: 700.25 }, { meterId: 'm1', date: '2025-12-31', value: 120 }])
  assert.deepEqual([p.rows[0]?.value, p.rows[0]?.lowValue, p.rows[0]?.lowText, 'lowText' in (p.rows[1] ?? {})], [2100.75, 700.25, '700,25', false])
  for (const head of ['Zähler-Nr.;Ablesedatum;Stand HT (kWh);Stand NT (kWh)\n', 'Nummer;Datum;HT;NT\n']) {
    assert.deepEqual((await twoPlan(`${head}ST-1;31.12.2025;1400;700\n`)).writes.map((w) => [w.value, w.lowValue]), [[2100, 700]], head)
  }
  // „Stand“ und „Stand HT“ nebeneinander: Welche gilt, wird nicht geraten
  assert.match(readingTableProblem(tableOf('Zähler;Datum;Stand;Stand HT;Stand NT\nx;1;1;1;1\n'), true) ?? '', /nennen beide den Zählerstand/)
})

test('Zwei Tarife: Fehlt ein Stand, wird die Zeile abgelehnt; ein leeres Feld ist nie 0, und ein NT am Zähler mit einem Tarif fällt auf', async () => {
  const p = await twoPlan(`${NT_HEAD}ST-1;31.12.2025;1400;\nST-1;30.11.2025;;700\nKW-100;31.12.2025;120;5\nST-1;31.10.2025;1400;x\nST-1;30.09.2025;1400;-1\n`)
  assert.deepEqual(p.rows.map((r) => r.status), Array(5).fill('rejected'))
  assert.deepEqual(p.writes, [])
  for (const [i, text] of [[0, /beide Stände/], [1, /Zählerstand fehlt/], [2, /nur einen Tarif/], [3, /„x“ ist kein Zählerstand/], [4, /„-1“ ist kein Zählerstand/]] as const) assert.match(p.rows[i]?.message ?? '', text)
  // Ohne die Spalte „Stand NT“ ebenso
  const without = await twoPlan(`${HEAD}ST-1;;;31.12.2025;2100\n`)
  assert.match(without.rows[0]?.message ?? '', /beide Stände/)
})

test('Zwei Tarife: dieselbe Zeile ist doppelt, dieselbe Summe mit anderem NT ein anderer Stand', async () => {
  const p = await twoPlan(`${NT_HEAD}ST-1;31.12.2024;1000;500\nST-1;31.12.2024;900;600\nST-1;31.12.2025;1400;700\nST-1;31.12.2025;1300;800\n`)
  assert.deepEqual(p.rows.map((r) => r.status), ['duplicate', 'rejected', 'new', 'rejected'])
  assert.match(p.rows[1]?.message ?? '', /anderer Stand erfasst \(HT 1000, NT 500\)/)
  assert.match(p.rows[3]?.message ?? '', /anderen Stand \(HT 1400, NT 700\)/)
})

test('Zwei Tarife: Läuft ein Zählwerk rückwärts, fragt die Vorschau, auch wenn die Summe steigt; die Schreibweise gilt für beide Spalten', async () => {
  const swapped = await twoPlan(`${NT_HEAD}ST-1;31.12.2025;700;1400\n`)
  assert.equal(swapped.rows[0]?.status, 'question')
  assert.match(swapped.rows[0]?.message ?? '', /HT und NT vertauscht/)
  const open = await twoPlan(`${NT_HEAD}ST-1;31.12.2025;1400;1.500\n`)
  assert.deepEqual([open.rows[0]?.status, open.numberQuestion?.example, open.numberQuestion?.lines], ['ambiguous', '1.500', [2]])
  assert.deepEqual((await twoPlan(`${NT_HEAD}ST-1;31.12.2025;1400;1.500\n`, { meters: {}, confirmed: [], numbers: 'german' })).writes.map((w) => w.lowValue), [1500])
  // Der Beweis der Schreibweise darf auch aus der Spalte NT kommen
  assert.deepEqual((await twoPlan(`${NT_HEAD}ST-1;31.12.2025;1.400;700,25\n`)).writes.map((w) => w.value), [2100.25])
})

test('Zwei Tarife: Heißt die Spalte „Stand“, sagt die Vorschau, wie sie gelesen ist und dass die Summe dort NT doppelt zählte', async () => {
  // Die Datei nennt in „Stand“ die Summe; ohne Stand im Bestand merkt es keine Rückfrage
  const empty = { ...TWO, readings: [] }
  const rows = 'ST-1;31.12.2024;1500;500\nST-1;31.12.2025;1800;600\n'
  const p = await twoPlan(`${NT_HEAD}${rows}`, NO_DECISIONS, empty)
  assert.match(p.tariffHints?.join() ?? '', /„Stand“ als Stand HT.*Zeile 2 also HT 1500 und NT 500, zusammen 2000\..*Summe \(1\.8\.0\).*doppelt/)
  assert.equal((await twoPlan(`Zählernummer;Datum;Stand HT;Stand NT\n${rows}`, NO_DECISIONS, empty)).tariffHints, undefined)
  assert.equal((await twoPlan(`${NT_HEAD}KW-100;31.12.2025;120;\n`)).tariffHints, undefined)
})

test('Zwei Tarife: Ein Stand vor der Umstellung ist HT allein, das steht in der Vorschau; mit NT wird die Zeile abgelehnt', async () => {
  const stock = { ...TWO, readings: [reading('s1', '2023-12-31', 3000), reading('s1', '2024-12-31', 6000, { lowValue: 2000, replacement: true, oldEndValue: 4000 })] }
  const checks = { refusal: async (r: Parameters<ReadingImportChecks['refusal']>[0]) => tariffProblem({ twoTariffs: true }, r, stock.readings) }
  const p = await plan(`${NT_HEAD}ST-1;30.06.2024;3500;\nST-1;31.03.2024;3200;1700\n`, NO_DECISIONS, checks, stock)
  assert.deepEqual(p.rows.map((r) => r.status), ['new', 'rejected'])
  assert.match(p.rows[1]?.message ?? '', /nur den Stand HT/)
  assert.match(p.tariffHints?.join() ?? '', /Zeile 2, Strom .*nur den Stand HT.*31\.12\.2024/)
})

test('Vorlage für zwei Tarife: Spalte „Stand NT“ und ein Beispiel mit beiden Ständen; die andere bleibt', () => {
  const t = tableOf(csvTemplate(READING_TEMPLATE_TWO_TARIFFS))
  assert.deepEqual(t.header, [...READING_TEMPLATE[0] ?? [], 'Stand NT'])
  assert.equal(readingTableProblem(t, true), null)
  assert.deepEqual(t.rows.map((r) => r.cells.length), [6, 6])
})

test('Ohne Zähler mit zwei Tarifen wie bisher: Spalten HT und NT sind fremde Spalten', async () => {
  for (const head of ['Zählernummer;Datum;Stand;HT;NT\n', 'Zählernummer;Datum;Stand;NT;Stand HT\n']) {
    assert.equal(readingTableProblem(tableOf(`${head}KW-100;31.12.2025;120;1;2\n`)), null, head)
    const p = await plan(`${head}KW-100;31.12.2025;120;1;2\n`)
    assert.deepEqual(p.writes, [{ meterId: 'm1', date: '2025-12-31', value: 120 }], head)
    assert.equal('lowText' in (p.rows[0] ?? {}), false)
  }
  assert.match(readingTableProblem(tableOf('Zählernummer;Datum;HT\nKW-100;31.12.2025;120\n')) ?? '', /fehlt die Spalte „Stand“/)
  assert.ok(!(readingTableProblem(tableOf('Zählernummer;Datum\nKW-100;31.12.2025\n')) ?? '').includes('NT'))
})

test('Zwei Tarife: Kennzahlen als Spaltennamen werden nicht geraten, die Meldung nennt beide Spalten', () => {
  const problem = readingTableProblem(tableOf('Zählernummer;Datum;1.8.1;1.8.2\nST-1;31.12.2025;1400;700\n'), true) ?? ''
  assert.match(problem, /„Stand“/)
  assert.match(problem, /„Stand NT“/)
})

test('Zwei Tarife: Sieht der Stand HT aus wie die Summe (1.8.0), fragt die Vorschau', async () => {
  const p = await twoPlan(`${NT_HEAD}ST-1;31.12.2025;2100;700\n`)
  assert.equal(p.rows[0]?.status, 'question')
  assert.match(p.rows[0]?.message ?? '', /1\.8\.0/)
})

test('Umstellung auf zwei Tarife am selben Tag: kein Zählerwechsel; HT allein und HT mit NT sind schon erfasst', async () => {
  const stock = { ...TWO, readings: [reading('s1', '2023-12-31', 3000), reading('s1', '2024-12-31', 6000, { lowValue: 2000, replacement: true, oldEndValue: 4000 })] }
  const at = async (row: string) => (await plan(`${NT_HEAD}ST-1;${row}\n`, NO_DECISIONS, {}, stock)).rows[0]
  assert.equal((await at('31.12.2024;4000;'))?.status, 'duplicate')
  assert.equal((await at('31.12.2024;4000;2000'))?.status, 'duplicate')
  const other = await at('31.12.2024;4500;2000')
  assert.equal(other?.status, 'rejected')
  assert.match(other?.message ?? '', /schon ein anderer Stand erfasst/)
  assert.match((await at('30.06.2024;4200;'))?.message ?? '', /über dem folgenden Stand HT 4\.000 kWh vom 31\.12\.2024/)
})

test('#1525: Nach einem Zähler wird nur gefragt, wenn eine seiner Zeilen eingelesen werden kann', async () => {
  const none = await plan(`${HEAD};Fremd;;32.12.2025;5\n;Fremd;;31.12.2025;abc\n`)
  assert.deepEqual([none.rows.map((r) => r.status), none.choices], [['rejected', 'rejected'], []])
  const some = await plan(`${HEAD};Fremd;;32.12.2025;5\n;Fremd;;31.12.2025;7\n`)
  assert.deepEqual(some.choices.map((c) => [c.text, c.lines]), [['Fremd', [3]]])
  // Eine mehrdeutige Zahl ist noch nicht abgelehnt: Mit der Schreibweise wird die Zeile lesbar, also gehört der Zähler gefragt
  const unsure = await plan(`${HEAD};Fremd;;31.12.2025;123.456\n`)
  assert.deepEqual([unsure.rows[0]?.status, unsure.choices.map((c) => c.lines)], ['ambiguous', [[2]]])
  // Beantwortet bleibt die Frage stehen, auch wenn die Zeile danach aus einem anderen Grund ausfällt
  const key = some.choices[0]!.key
  const answered = await plan(`${HEAD};Fremd;;31.12.2025;7\n`, { ...NO_DECISIONS, meters: { [key]: 'm1' } }, { refusal: async () => 'geht nicht' })
  assert.deepEqual([answered.rows[0]?.status, answered.choices.length], ['rejected', 1])
})
