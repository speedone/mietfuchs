// #1277: Dienstleister aus einer Tabelle (tableImport/contractorImport.ts), rein: Spalten, Zeilen, Doppeleinträge, Zahlen.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Contractor } from '../../shared/types.ts'
import type { ContractorImportDecisions } from '../../shared/contractorImport.ts'
import { textField } from '../../shared/csv.ts'
import { CONTRACTOR_TEMPLATE, contractorDecisionsOf, contractorImportToken, planContractorImport } from '../src/tableImport/contractorImport.ts'
import { csvTemplate, readCsv } from '../src/tableImport/csv.ts'

const contractor = (id: string, name: string, over: Partial<Contractor> = {}): Contractor =>
  ({ id, name, trade: null, contactPerson: null, address: null, phone: null, emergencyPhone: null, email: null, customerNumber: null, note: null, ...over })
const plan = (csv: string | Buffer, list: Contractor[] = [], decisions: Partial<ContractorImportDecisions> = {}) => {
  const read = readCsv(typeof csv === 'string' ? Buffer.from(csv, 'utf8') : csv)
  if ('problem' in read) return assert.fail(read.problem)
  return planContractorImport(read.table, list, { answers: {}, ...decisions })
}
const targets = (p: ReturnType<typeof plan>) => p.columns.map((c) => c.target)

test('#1277 deutsche Tabelle in Windows-1252 und UTF-8 mit Marke: Spalten erkannt, führende Nullen bleiben', () => {
  const text = 'Firma;Straße;PLZ;Ort;Telefon;Mobil\r\n"Müller; Söhne ""Bad""";Werkstraße 7;01067;Dresden;0351 123;0171 456\r\n'
  for (const data of [Buffer.from(text, 'latin1'), Buffer.from(`﻿${text}`, 'utf8')]) {
    const p = plan(data)
    assert.deepEqual(targets(p), ['name', 'street', 'postcode', 'city', 'phone', 'mobile'])
    assert.deepEqual(p.batch.create.map(({ name, address, phone, note }) => ({ name, address, phone, note })),
      [{ name: 'Müller; Söhne "Bad"', address: 'Werkstraße 7, 01067 Dresden', phone: '0351 123', note: 'Mobil: 0171 456' }])
    assert.equal(p.rows[0]?.line, 2)
  }
})

test('#1277 die Vorlage und die eigene Ausfuhr lassen sich einlesen; Formeln bleiben Text', () => {
  const p = plan(csvTemplate(CONTRACTOR_TEMPLATE))
  assert.equal(p.problem, null)
  assert.ok(p.columns.every((c) => c.target !== null))
  assert.equal(p.batch.create[0]?.address, 'Werkstraße 7, 01067 Dresden')
  const own = plan(`Name;Telefon;Notiz\n${textField('=HYPERLINK("x")')};${textField('+49 351 1')};${textField('@x')}\n`)
  assert.deepEqual([own.batch.create[0]?.name, own.batch.create[0]?.phone, own.batch.create[0]?.note], ['=HYPERLINK("x")', '+49 351 1', '@x'])
  assert.equal(textField(own.batch.create[0]!.name), `"'=HYPERLINK(""x"")"`, 'die Ausfuhr entschärft den Text wieder')
  assert.equal(plan('Name;Telefon\nKlar;="0351123"\n').batch.create[0]?.phone, '0351123')
})

test('#1277 ohne Kopfzeile rät der Vorschlag am Inhalt, und die erste Zeile ist ein Eintrag', () => {
  const csv = '\nKlar AG;Neuweg 2;01067;Dresden;0351 123456;info@klar.example\nDach Meier;Weg 1a;04109;Leipzig;0341 98765;meier@dach.example\n'
  const p = plan(csv)
  assert.equal(p.header, false)
  assert.deepEqual(targets(p), ['name', 'street', 'postcode', 'city', 'phone', 'email'])
  assert.deepEqual(p.rows.map((r) => [r.line, r.name]), [[2, 'Klar AG'], [3, 'Dach Meier']])
  assert.equal(p.batch.create[0]?.address, 'Neuweg 2, 01067 Dresden')
  assert.deepEqual(plan(csv, [], { header: true }).rows, [], 'als Kopfzeile gelesen fehlt der Name')
  assert.match(plan(csv, [], { header: true }).problem ?? '', /Name oder die Firma/)
})

test('#1277 Spalten: Firma und Person getrennt, Wahl des Vermieters geht vor, doppeltes Ziel ist ein Satz', () => {
  const csv = 'Firma;Vorname;Nachname;Telefon;Telefon 2;Rabatt\nKlar AG;Eva;Glas;0351 1;0351 2;5 %\n;Hans;Müller;;;\n'
  const p = plan(csv)
  assert.deepEqual(targets(p), ['name', 'firstName', 'lastName', 'phone', null, null])
  assert.deepEqual(p.batch.create.map((c) => [c.name, c.contactPerson]), [['Klar AG', 'Eva Glas'], ['Hans Müller', null]])
  assert.deepEqual(targets(plan('Firma;Name\nKlar;Eva\n')), ['name', 'contactPerson'])
  assert.deepEqual(targets(plan('Name;Vorname\nGlas;Eva\n')), ['lastName', 'firstName'])
  assert.equal(plan(csv, [], { columns: ['name', null, null, 'phone', 'note', 'note'] }).batch.create[0]?.note, 'Telefon 2: 0351 2\nRabatt: 5 %')
  const twice = plan(csv, [], { columns: ['name', null, null, 'phone', 'phone', null] })
  assert.match(twice.problem ?? '', /„Telefon“ ist zwei Spalten zugeordnet/)
  assert.equal(twice.ready, false)
})

test('#1277 Vorhandenes bleibt: ergänzt wird nur Leeres nach Antwort, Abweichendes wird genannt', () => {
  const list = [contractor('c1', 'Klar AG', { phone: '0351 / 123' })]
  const csv = 'Name;Telefon;E-Mail\nklar  ag;0351 999;info@klar.example\n'
  const asked = plan(csv, list)
  assert.deepEqual([asked.rows[0]?.kind, asked.rows[0]?.action, asked.ready, asked.summary.undecided], ['fill', null, false, 1])
  assert.deepEqual(asked.rows[0]?.targets, [{ id: 'c1', name: 'Klar AG', fields: ['E-Mail'] }])
  assert.deepEqual(asked.rows[0]?.notes, ['Telefon: Im Verzeichnis steht „0351 / 123“, das bleibt.'])
  assert.deepEqual(plan(csv, list, { answers: { 2: 'fill' } }).batch, { create: [], fill: [{ id: 'c1', values: { email: 'info@klar.example' } }] })
  const known = plan('Name;Telefon\nKlar AG;+49 351 123\n', list)
  assert.deepEqual([known.rows[0]?.kind, known.rows[0]?.notes], ['known', []], 'dieselbe Nummer in anderer Schreibweise')
})

test('#1277 mögliche Doppeleinträge sind eine Rückfrage, gegen das Verzeichnis und in der Datei; gleiche Nachnamen nicht', () => {
  const list = [contractor('c1', 'Müller GmbH')]
  const csv = 'Name;Telefon\nFa. Mueller;0351 1\nHans Müller;0351 2\nEva Müller;0351 3\nDach Meier;\nDACH-Meier e.K.;\nDach Meier;\nMÜLLER;0351 4\n'
  const p = plan(csv, list)
  assert.deepEqual(p.rows.map((r) => r.kind), ['similar', 'new', 'new', 'new', 'similar', 'repeated', 'similar'])
  assert.deepEqual(p.batch.create.map((c) => c.name), ['Hans Müller', 'Eva Müller', 'Dach Meier'])
  assert.deepEqual(p.rows[4]?.notes, ['Ähnlich wie „Dach Meier“ in Zeile 5.'])
  const q = plan(csv, list, { answers: { 2: 'fill:c1', 3: 'skip', 6: 'create', 8: 'fill:c1' } })
  assert.deepEqual(q.batch.fill, [{ id: 'c1', values: { phone: '0351 1' } }])
  assert.deepEqual(q.batch.create.map((c) => [c.name, c.despiteSimilar]), [['Eva Müller', undefined], ['Dach Meier', undefined], ['DACH-Meier e.K.', true]])
  assert.match(q.rows[6]?.notes.at(-1) ?? '', /schon mit Zeile 2 ergänzt/)
})

test('#1277 Fehler je Zeile und Hinweise auf vom Tabellenprogramm verdorbene Zahlen', () => {
  const p = plan(`Name;Telefon;PLZ;Ort\n;0351 1;;\n${'x'.repeat(300)};;;\nKlar;;;;zu viel\nEins;4,9123E+11;;\nZwei;351123456;1067;Dresden\n`)
  assert.deepEqual(p.rows.map((r) => r.kind), ['rejected', 'rejected', 'rejected', 'new', 'new'])
  assert.match(p.rows[0]?.notes[0] ?? '', /Name fehlt/)
  assert.match(p.rows[1]?.notes[0] ?? '', /Höchstens/)
  assert.match(p.rows[2]?.notes[0] ?? '', /mehr Spalten/)
  assert.equal(p.batch.create[0]?.phone, null)
  assert.match(p.rows[3]?.notes[0] ?? '', /umgeschrieben/)
  assert.deepEqual(p.rows[4]?.notes.map((n) => n.split(':')[0]), ['Telefon', 'PLZ'])
  assert.equal(p.batch.create[1]?.phone, '351123456', 'ergänzt wird nichts')
})

test('#1277 1.000 Zeilen gegen 1.000 Einträge in weniger als zwei Sekunden; die Marke hängt an Bestand und Antworten', () => {
  const list = Array.from({ length: 1000 }, (_, i) => contractor(`c${i}`, `Firma ${i} GmbH`))
  const csv = `Name;Telefon;Ort\n${Array.from({ length: 1000 }, (_, i) => `Firma ${i + 500};0351 ${i};Dresden`).join('\n')}\n`
  const start = performance.now()
  const p = plan(csv, list)
  assert.ok(performance.now() - start < 2000)
  assert.deepEqual([p.summary.total, p.summary.create, p.summary.undecided], [1000, 500, 500])
  assert.equal(contractorImportToken(p), contractorImportToken(plan(csv, list)))
  assert.notEqual(contractorImportToken(p), contractorImportToken(plan(csv, list.slice(1, 900))))
  assert.notEqual(contractorImportToken(p), contractorImportToken(plan(csv, list, { answers: { 2: 'create' } })))
})

test('#1277 Antworten: unlesbare sind keine', () => {
  assert.deepEqual(contractorDecisionsOf(undefined), { answers: {} })
  assert.deepEqual(contractorDecisionsOf('{"header":false,"columns":["name",null],"answers":{"2":"fill:c1"}}'), { header: false, columns: ['name', null], answers: { 2: 'fill:c1' } })
  for (const bad of ['x', '[]', '{}', '{"answers":{"2":"weg"}}', '{"answers":{},"columns":["id"]}', '{"answers":{},"header":1}']) assert.equal(contractorDecisionsOf(bad), null, bad)
})
