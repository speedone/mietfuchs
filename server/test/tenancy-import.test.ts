// Mietverhältnisse aus einer Tabelle einlesen (#695, zweite Stufe): jede Regel des Plans, ohne Server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { csvTemplate, readCsv, type CsvTable } from '../src/tableImport/csv.ts'
import {
  NO_TENANCY_DECISIONS, parseEuroCell, parseFrom, planTenancyImport, TENANCY_TEMPLATE, tenancyDecisionsOf, tenancyImportTitle, tenancyImportToken,
  tenancyTableProblem, type TenancyImportChecks, type TenancyImportStock,
} from '../src/tableImport/tenancyImport.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { createEntity, insertTenancies } from '../src/db/repository.ts'
import { readStock } from '../src/db/read.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Tenancy, TenancyImportDecisions, TenancyImportEntry } from '../../shared/types.ts'

const tableOf = (text: string): CsvTable => {
  const read = readCsv(Buffer.from(text, 'utf8'))
  if ('problem' in read) assert.fail(read.problem)
  return read.table
}
const HEAD = 'Wohnung;Mieter;Einzug;Auszug;Personen;Kaltmiete;Vorauszahlung;Gilt ab\n'

const tenancy = (t: Partial<Tenancy> & Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start'>): Tenancy => ({
  persons: 1, personHistory: [{ from: t.start, persons: 1 }], end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...t,
})
const STOCK: TenancyImportStock = {
  units: [{ id: 'u1', name: 'EG links' }, { id: 'u2', name: 'OG rechts' }, { id: 'u3', name: 'OG rechts ' }],
  tenancies: [],
}
const CHECKS: TenancyImportChecks = { closedAt: () => null, heatingClosedAt: () => null, separateHeatingAt: () => null, refusal: async () => null }
const plan = (csv: string, stock: TenancyImportStock = STOCK, decisions: TenancyImportDecisions = NO_TENANCY_DECISIONS, checks: TenancyImportChecks = CHECKS) =>
  planTenancyImport(tableOf(csv), stock, decisions, checks)
const only = (entries: readonly TenancyImportEntry[]): TenancyImportEntry => {
  const [e, ...more] = entries
  if (!e || more.length > 0) assert.fail(`genau ein Mietverhältnis erwartet, gefunden ${entries.length}`)
  return e
}

test('Beträge: deutsch und technisch, mit Euro-Zeichen; mehr als zwei Nachkommastellen und Negatives abgelehnt', () => {
  assert.deepEqual(parseEuroCell('650'), { cents: 65000 })
  assert.deepEqual(parseEuroCell('650,50 €'), { cents: 65050 })
  assert.deepEqual(parseEuroCell('1.200,00'), { cents: 120000 })
  assert.deepEqual(parseEuroCell('1.200'), { cents: 120000 }, 'drei Stellen nach dem Punkt können keine Cent sein')
  assert.deepEqual(parseEuroCell('650.5'), { cents: 65050 })
  assert.deepEqual(parseEuroCell('180 EUR'), { cents: 18000 })
  assert.deepEqual(parseEuroCell('0'), { cents: 0 })
  for (const raw of ['1,200', '12,345', '-50', 'zwölf', '1,234.56']) assert.ok('problem' in parseEuroCell(raw), raw)
})

test('Gilt ab: Tag oder Monat, deutsch und technisch', () => {
  assert.deepEqual(parseFrom('01.03.2025'), { day: '2025-03-01' })
  assert.deepEqual(parseFrom('2025-03-15'), { day: '2025-03-15' })
  assert.deepEqual(parseFrom('03.2025'), { day: '2025-03-01', monthOnly: true })
  assert.deepEqual(parseFrom('3/2025'), { day: '2025-03-01', monthOnly: true })
  assert.deepEqual(parseFrom('2025-03'), { day: '2025-03-01', monthOnly: true })
  assert.ok('problem' in parseFrom('13.2025'))
  assert.ok('problem' in parseFrom('März'))
})

test('Vorlage: lesbar ohne Befund der Spalten, die Beispielzeilen ergeben ein Mietverhältnis mit zwei Stufen', async () => {
  const template = csvTemplate(TENANCY_TEMPLATE)
  assert.ok(template.startsWith('﻿Wohnung;Mieter;Einzug;Auszug;Personen;Kaltmiete;Vorauszahlung;Gilt ab\r\n'))
  const read = readCsv(Buffer.from(template, 'utf8'))
  if ('problem' in read) assert.fail(read.problem)
  assert.equal(tenancyTableProblem(read.table), null)
  const p = await planTenancyImport(read.table, STOCK, NO_TENANCY_DECISIONS, CHECKS)
  const e = only(p.entries)
  assert.equal(e.status, 'new')
  assert.deepEqual(e.lines, [2, 3])
  assert.deepEqual(e.prepayments?.map((s) => s.from), ['2024-03', '2025-01'])
})

test('Spalten: fehlende und doppelte je mit Satz, Kopfzeile weiter unten erkannt', () => {
  assert.match(tenancyTableProblem(tableOf('Wohnung;Einzug\nEG;01.01.2025\n')) ?? '', /fehlt die Spalte „Mieter“/)
  assert.match(tenancyTableProblem(tableOf('Mieter;Einzug\nA;01.01.2025\n')) ?? '', /fehlt die Spalte „Wohnung“/)
  assert.match(tenancyTableProblem(tableOf('Wohnung;Mieter\nEG;A\n')) ?? '', /fehlt die Spalte „Einzug“/)
  assert.match(tenancyTableProblem(tableOf('Wohnung;Mieter;Name;Einzug\nEG;A;B;01.01.2025\n')) ?? '', /„Mieter“ und „Name“ nennen beide/)
  assert.match(tenancyTableProblem(tableOf(`Meine Mieter\n${HEAD}EG links;A;01.01.2025;;1;;;\n`)) ?? '', /Spaltennamen stehen in Zeile 2/)
  assert.match(tenancyTableProblem(tableOf(HEAD)) ?? '', /nur die Kopfzeile/)
})

test('Ein Mietverhältnis aus mehreren Zeilen: Stufen je „Gilt ab“, leere Zellen ändern nichts, Personen ab Tag', async () => {
  const csv = `${HEAD}EG links;Familie Müller;01.03.2024;;2;650,00;180,00;\n` +
    'eg-links;familie müller;01.03.2024;;;700;;01.01.2025\n' +
    'EG links;Familie Müller;;;3;;200;15.06.2025\n'
  const e = only((await plan(csv)).entries)
  // Die dritte Zeile nennt den Ersten nicht: Die Vorauszahlung gälte ab einem Monatsersten, deshalb abgelehnt.
  assert.equal(e.status, 'rejected')
  assert.match(e.message ?? '', /^Zeile 4: Kaltmiete und Vorauszahlung gelten ab einem Monatsersten/)

  const fixed = csv.replace('200;15.06.2025', '200;06.2025').replace('EG links;Familie Müller;;;3;', 'EG links;Familie Müller;;;;')
    + 'EG links;Familie Müller;;;3;;;15.06.2025\n'
  const ok = only((await plan(fixed)).entries)
  assert.equal(ok.status, 'new', ok.message)
  assert.deepEqual(ok.lines, [2, 3, 4, 5])
  assert.equal(ok.unitId, 'u1')
  assert.equal(ok.start, '2024-03-01')
  assert.equal(ok.end, null)
  assert.deepEqual(ok.baseRents, [{ from: '2024-03', monthlyCents: 65000 }, { from: '2025-01', monthlyCents: 70000 }])
  assert.deepEqual(ok.prepayments, [{ from: '2024-03', monthlyCents: 18000 }, { from: '2025-06', monthlyCents: 20000 }])
  assert.deepEqual(ok.personHistory, [{ from: '2024-03-01', persons: 2 }, { from: '2025-06-15', persons: 3 }])
})

test('Einzug mitten im Monat: die erste Stufe gilt ab dem Monat des Einzugs', async () => {
  const e = only((await plan(`${HEAD}EG links;A;15.03.2024;;1;500;100;\n`)).entries)
  assert.equal(e.status, 'new')
  assert.deepEqual(e.baseRents, [{ from: '2024-03', monthlyCents: 50000 }])
  assert.deepEqual(e.personHistory, [{ from: '2024-03-15', persons: 1 }])
})

// #880: Wie im Formular ist die Personenzahl bei einer Einheit ohne Wohnzweck (Art am Einzug) keine Pflicht; ohne Angabe
// zum Einzug gilt dort 0, wie vorher die Eingabe 0. Bei einer Wohnung und ohne gewählte Art bleibt es abgelehnt.
test('#880: Personen bei einer Einheit ohne Wohnzweck keine Pflicht, leer gilt 0 ab Einzug', async () => {
  const stock: TenancyImportStock = {
    units: [
      { id: 'b1', name: 'Büro', kind: 'gewerbe' },
      { id: 'g1', name: 'Garage', kind: 'stellplatz' },
      { id: 'w1', name: 'Laden', kind: 'gewerbe', kindChanges: [{ from: '2024-01-01', kind: 'wohnung' }] },
      { id: 'u1', name: 'EG links' },
    ],
    tenancies: [],
  }
  for (const unit of ['Büro', 'Garage']) {
    const p = await plan(`${HEAD}${unit};A;01.03.2024;;;500;100;\n`, stock)
    const e = only(p.entries)
    assert.equal(e.status, 'new', e.message)
    assert.deepEqual(e.personHistory, [{ from: '2024-03-01', persons: 0 }])
    assert.equal(p.writes[0]?.persons, 0)
    assert.deepEqual(p.writes[0]?.personHistory, [{ from: '2024-03-01', persons: 0 }])
  }
  // Eine spätere Stufe bleibt; zum Einzug gilt 0.
  const later = only((await plan(`${HEAD}Büro;A;01.03.2024;;;500;100;\nBüro;A;;;2;;;01.06.2024\n`, stock)).entries)
  assert.equal(later.status, 'new', later.message)
  assert.deepEqual(later.personHistory, [{ from: '2024-03-01', persons: 0 }, { from: '2024-06-01', persons: 2 }])
  // Wohnung am Einzug (Umbau zuvor) und ohne gewählte Art: Pflicht wie bisher.
  for (const unit of ['Laden', 'EG links']) {
    const e = only((await plan(`${HEAD}${unit};A;01.03.2024;;;500;100;\n`, stock)).entries)
    assert.equal(e.status, 'rejected', unit)
    assert.match(e.message ?? '', /^Zeile 2: Die Personenzahl zum Einzug fehlt/, unit)
  }
  // Erst gewählte Einheit: Die Art der gewählten entscheidet.
  const ask = `${HEAD}Kanzlei;A;01.03.2024;;;500;100;\n`
  const open = only((await plan(ask, stock)).entries)
  assert.equal(open.status, 'choose')
  const chosen = only((await plan(ask, stock, { units: { [open.choiceKey ?? '']: 'b1' }, confirmed: [] })).entries)
  assert.equal(chosen.status, 'new', chosen.message)
  assert.deepEqual(chosen.personHistory, [{ from: '2024-03-01', persons: 0 }])
  const home = only((await plan(ask, stock, { units: { [open.choiceKey ?? '']: 'u1' }, confirmed: [] })).entries)
  assert.equal(home.status, 'rejected')
  assert.match(home.message ?? '', /^Zeile 2: Die Personenzahl zum Einzug fehlt/)
})

test('Dieselben Prüfungen wie das Formular: Personen Pflicht, Auszug vor Einzug, Tag, den es nicht gibt, Stufe vor Einzug', async () => {
  const cases: [string, RegExp][] = [
    ['EG links;A;01.03.2024;;;500;100;', /^Zeile 2: Die Personenzahl zum Einzug fehlt/],
    ['EG links;A;01.03.2024;28.02.2024;1;500;100;', /^Zeile 2: Der Auszug \(28\.02\.2024\) liegt vor dem Einzug \(01\.03\.2024\)/],
    ['EG links;A;31.02.2024;;1;500;100;', /^Zeile 2: Der Einzug: Das Datum „31\.02\.2024“ gibt es nicht\./],
    ['EG links;A;01.03.2024;;1,5;500;100;', /^Zeile 2: „1,5“ ist keine Personenzahl/],
    ['EG links;A;01.03.2024;;1;500;100;01.01.2024', /^Zeile 2: „Gilt ab“ \(01\.01\.2024\) liegt vor dem Einzug/],
    ['EG links;A;01.03.2024;31.12.2024;1;500;100;01.01.2025', /liegt nach dem Auszug/],
    [';A;01.03.2024;;1;500;100;', /^Zeile 2: Die Wohnung fehlt\./],
    ['EG links;;01.03.2024;;1;500;100;', /^Zeile 2: Der Name des Mieters fehlt\./],
    ['EG links;A;01.03.2024;;1;1,200;100;', /^Zeile 2: Kaltmiete: „1,200“ hat mehr als zwei Stellen nach dem Komma/],
  ]
  for (const [row, expected] of cases) {
    const e = only((await plan(`${HEAD}${row}\n`)).entries)
    assert.equal(e.status, 'rejected', row)
    assert.match(e.message ?? '', expected, row)
  }
})

test('Widersprüche zwischen Zeilen desselben Mietverhältnisses werden abgelehnt, nie still eine gewählt', async () => {
  const e = only((await plan(`${HEAD}EG links;A;01.03.2024;31.12.2025;1;500;100;\nEG links;A;01.03.2024;30.11.2025;;;;\n`)).entries)
  assert.equal(e.status, 'rejected')
  assert.match(e.message ?? '', /Zeile 3 nennt den Auszug 30\.11\.2025, Zeile 2 den 31\.12\.2025/)
  const twice = only((await plan(`${HEAD}EG links;A;01.03.2024;;1;500;100;\nEG links;A;01.03.2024;;;550;;\n`)).entries)
  assert.equal(twice.status, 'rejected')
  assert.match(twice.message ?? '', /Zeilen 2 und 3 nennen ab 03\.2024 verschiedene Kaltmieten/)
  // Dieselbe Angabe zweimal ist kein Widerspruch.
  assert.equal(only((await plan(`${HEAD}EG links;A;01.03.2024;;1;500;100;\nEG links;A;01.03.2024;;1;500;;\n`)).entries).status, 'new')
})

test('Eine Zeile ohne Einzug gehört zum einzigen Mietverhältnis desselben Mieters in derselben Wohnung, sonst Ablehnung', async () => {
  const two = await plan(`${HEAD}EG links;A;01.01.2020;31.12.2021;1;;;\nEG links;A;01.01.2024;;1;;;\nEG links;A;;;2;;;01.06.2024\n`)
  // Die Zeile könnte zu beiden gehören; angelegt wird keines ohne sie (Durchsicht 2, M2).
  assert.deepEqual(two.entries.map((e) => [e.lines, e.status]), [[[2], 'rejected'], [[3], 'rejected'], [[4], 'rejected']])
  assert.match(two.entries[2]?.message ?? '', /^Zeile 4: Der Einzug fehlt, und „A“ hat in „EG links“ mehrere Mietverhältnisse in der Tabelle/)
  assert.match(two.entries[0]?.message ?? '', /Zeile 4 könnte zu diesem Mietverhältnis gehören und ist abgelehnt/)
  assert.deepEqual(two.writes, [])
  const none = only((await plan(`${HEAD}EG links;A;;;2;;;\n`)).entries)
  assert.match(none.message ?? '', /^Zeile 2: Der Einzug fehlt\./)
})

test('Wohnung nie geraten: unbekannt oder mehrdeutig ist eine Wahl; die Antwort ordnet zu oder lässt aus', async () => {
  const csv = `${HEAD}Dachgeschoss;A;01.01.2024;;1;;;\nOG rechts;B;01.01.2024;;1;;;\nDachgeschoss;C;01.01.2024;;1;;;\n`
  const p = await plan(csv)
  assert.deepEqual(p.entries.map((e) => e.status), ['choose', 'choose', 'choose'])
  assert.deepEqual(p.choices.map((c) => [c.text, c.lines, c.candidates]), [
    ['Dachgeschoss', [2, 4], ['u1', 'u2', 'u3']],
    ['OG rechts', [3], ['u2', 'u3']],
  ])
  assert.match(p.choices[0]?.reason ?? '', /Eine Wohnung „Dachgeschoss“ gibt es in diesem Objekt nicht/)
  assert.match(p.choices[1]?.reason ?? '', /Mehrere Wohnungen heißen „OG rechts“/)
  assert.equal(p.ready, false)
  const key = p.choices[0]?.key ?? assert.fail('Wahl fehlt')
  const answered = await plan(csv, STOCK, { units: { [key]: 'u1', [p.choices[1]?.key ?? '']: '' }, confirmed: [] })
  assert.deepEqual(answered.entries.map((e) => [e.status, e.unitId]), [['question', 'u1'], ['skipped', undefined], ['question', 'u1']])
  // Eine Kennung, die das Objekt nicht hat, gilt nicht als Antwort.
  const foreign = await plan(csv, STOCK, { units: { [key]: 'fremd' }, confirmed: [] })
  assert.equal(foreign.entries[0]?.status, 'choose')
})

test('Überschneidung mit einem Mietverhältnis derselben Wohnung, im Bestand oder in der Datei: Rückfrage, angelegt nur mit Bestätigung', async () => {
  const stock: TenancyImportStock = { ...STOCK, tenancies: [tenancy({ id: 't1', unitId: 'u1', tenantName: 'Vormieter', start: '2020-01-01', end: '2024-03-31' })] }
  const csv = `${HEAD}EG links;A;01.03.2024;;1;;;\n`
  const p = await plan(csv, stock)
  const e = only(p.entries)
  assert.equal(e.status, 'question')
  assert.match(e.message ?? '', /überschneidet sich in derselben Wohnung mit „Vormieter“ vom 01\.03\.2024 bis 31\.03\.2024/)
  assert.equal(p.ready, false)
  assert.equal(p.summary.unconfirmed, 1)
  const yes = await plan(csv, stock, { units: {}, confirmed: [2] })
  assert.deepEqual([yes.entries[0]?.status, yes.entries[0]?.confirmed, yes.ready, yes.writes.length], ['question', true, true, 1])
  // Zwei Mietverhältnisse der Datei in derselben Wohnung zugleich: beide fragen.
  const both = await plan(`${HEAD}EG links;A;01.01.2024;;1;;;\nEG links;B;01.06.2024;;1;;;\n`)
  assert.deepEqual(both.entries.map((x) => x.status), ['question', 'question'])
  // Lückenlos aufeinander folgend ist keine Überschneidung.
  const seq = await plan(`${HEAD}EG links;A;01.01.2024;31.05.2024;1;;;\nEG links;B;01.06.2024;;1;;;\n`)
  assert.deepEqual(seq.entries.map((x) => x.status), ['new', 'new'])
})

test('Schon im Bestand: genau gleich übersprungen, abweichend abgelehnt mit dem Unterschied', async () => {
  const stored = tenancy({
    id: 't1', unitId: 'u1', tenantName: 'Familie Müller', start: '2024-03-01', persons: 2, personHistory: [{ from: '2024-03-01', persons: 2 }],
    baseRents: [{ from: '2024-03', monthlyCents: 65000 }], prepayments: [{ from: '2024-03', monthlyCents: 18000 }],
  })
  const stock = { ...STOCK, tenancies: [stored] }
  const same = only((await plan(`${HEAD}EG links;familie müller;01.03.2024;;2;650;180;\n`, stock)).entries)
  assert.equal(same.status, 'duplicate')
  const other = only((await plan(`${HEAD}EG links;Familie Müller;01.03.2024;;2;650;200;\n`, stock)).entries)
  assert.equal(other.status, 'rejected')
  assert.match(other.message ?? '', /gibt es schon.*Vorauszahlung.*Stammdaten/)
})

test('Abgeschlossener Zeitraum und Wächter beim Speichern: abgelehnt mit Satz, ohne zu schreiben', async () => {
  const closed: TenancyImportChecks = { ...CHECKS, closedAt: (span) => (span.start <= '2024-12-31' ? '2024' : null) }
  const e = only((await plan(`${HEAD}EG links;A;01.03.2024;;1;;;\n`, STOCK, NO_TENANCY_DECISIONS, closed)).entries)
  assert.equal(e.status, 'rejected')
  assert.match(e.message ?? '', /abgeschlossenen Zeitraum 2024/)
  const refused: TenancyImportChecks = { ...CHECKS, refusal: async () => 'Diese Wohnung hat Zimmer.' }
  const r = only((await plan(`${HEAD}EG links;A;01.03.2025;;1;;;\n`, STOCK, NO_TENANCY_DECISIONS, refused)).entries)
  assert.equal(r.status, 'rejected')
  assert.equal(r.message, 'Zeile 2: Diese Wohnung hat Zimmer.')
})

test('Eine verrutschte Zeile wird abgelehnt; eine abgelehnte Zeile nimmt ihr Mietverhältnis mit', async () => {
  const p = await plan(`Wohnung,Mieter,Einzug,Personen,Kaltmiete\nEG links,A,01.03.2024,1,650,50\nEG links,B,01.03.2025,1,500\nEG links,B,,x,,\nEG links,A,01.03.2024,,700,00\n`)
  assert.deepEqual(p.entries.map((e) => [e.lines, e.status]), [[[2, 5], 'rejected'], [[3, 4], 'rejected']])
  assert.match(p.entries[0]?.message ?? '', /mehr Spalten als die Kopfzeile/)
  assert.match(p.entries[1]?.message ?? '', /^Zeile 4: „x“ ist keine Personenzahl/)
})

test('Schreiben: Rumpf wie das Formular, nur was neu oder bestätigt ist; Marke hängt an Antworten', async () => {
  const csv = `${HEAD}EG links;A;01.03.2024;;2;650;180;\nOG;B;01.01.2024;;1;;;\n`
  const p = await plan(csv)
  assert.deepEqual(p.writes, [{
    unitId: 'u1', tenantName: 'A', start: '2024-03-01', end: null, persons: 2, personHistory: [{ from: '2024-03-01', persons: 2 }],
    baseRents: [{ from: '2024-03', monthlyCents: 65000 }], prepayments: [{ from: '2024-03', monthlyCents: 18000 }],
  }])
  assert.equal(p.ready, false, 'die Wohnung „OG“ ist noch nicht gewählt')
  const key = p.choices[0]?.key ?? assert.fail('Wahl fehlt')
  const skip: TenancyImportDecisions = { units: { [key]: '' }, confirmed: [] }
  const skipped = await plan(csv, STOCK, skip)
  assert.equal(skipped.ready, true)
  assert.notEqual(tenancyImportToken(p, NO_TENANCY_DECISIONS), tenancyImportToken(skipped, skip))
  assert.equal(tenancyImportTitle(1), '1 Mietverhältnis aus einer Tabelle eingelesen')
  assert.equal(tenancyImportTitle(3), '3 Mietverhältnisse aus einer Tabelle eingelesen')
})

test('Antworten des Browsers: nur in erwarteter Gestalt', () => {
  assert.deepEqual(tenancyDecisionsOf(undefined), NO_TENANCY_DECISIONS)
  assert.deepEqual(tenancyDecisionsOf('{"units":{"a":"u1"},"confirmed":[2]}'), { units: { a: 'u1' }, confirmed: [2] })
  assert.equal(tenancyDecisionsOf('{'), null)
  assert.equal(tenancyDecisionsOf('{"units":{"a":1}}'), null)
  assert.equal(tenancyDecisionsOf('{"confirmed":["2"]}'), null)
})

// ---------- Durchsicht 2 ----------

test('Eine abgelehnte Zeile ohne Wohnung, ohne Mieter oder mit unlesbarem Einzug nimmt das Mietverhältnis mit, zu dem sie gehören könnte', async () => {
  const first = 'EG links;Müller;01.03.2024;;2;650,00;180,00;\n'
  const cases: [string, string, RegExp][] = [
    ['ohne Wohnung', ';Müller;;;;;200,00;01.01.2025\n', /^Zeile 3: Die Wohnung fehlt\./],
    ['ohne Mieter', 'EG links;;;;;;200,00;01.01.2025\n', /^Zeile 3: Der Name des Mieters fehlt\./],
    ['Einzug vertippt', 'EG links;Müller;31.02.2024;;;;200,00;01.01.2025\n', /^Zeile 3: Der Einzug: /],
  ]
  for (const [what, stray, own] of cases) {
    const p = await plan(`${HEAD}${first}${stray}`)
    assert.deepEqual(p.entries.map((e) => [e.lines, e.status]), [[[2], 'rejected'], [[3], 'rejected']], what)
    assert.match(p.entries[0]?.message ?? '', /Zeile 3 könnte zu diesem Mietverhältnis gehören und ist abgelehnt/, what)
    assert.match(p.entries[1]?.message ?? '', own, what)
    assert.deepEqual([p.writes, p.ready], [[], false], what)
  }
  // Ein anderer Mieter oder eine andere Wohnung bleibt unberührt.
  const other = await plan(`${HEAD}${first}OG rechts;;;;;;200,00;01.01.2025\n;Schmidt;;;;;200,00;01.01.2025\n`)
  assert.deepEqual(other.entries.map((e) => [e.lines, e.status]), [[[2], 'new'], [[3], 'rejected'], [[4], 'rejected']])
})

test('Abgeschlossene Heizkostenabrechnung (Weg d): ein Mietverhältnis einer versorgten Wohnung darin wird nicht angelegt', async () => {
  const checks: TenancyImportChecks = { ...CHECKS, heatingClosedAt: (unitId, span) => (unitId === 'u1' && span.start <= '2025-04-30' ? '2024/2025' : null) }
  const p = await plan(`${HEAD}EG links;A;01.03.2025;;1;500;100;\nEG links;B;01.06.2025;;1;500;100;\nOG rechts;C;01.03.2025;;1;500;100;\n`, { ...STOCK, units: STOCK.units.slice(0, 2) }, NO_TENANCY_DECISIONS, checks)
  assert.deepEqual(p.entries.map((e) => [e.lines, e.status]), [[[2], 'rejected'], [[3], 'new'], [[4], 'new']])
  assert.equal(p.entries[0]?.message, 'Zeile 2: Das Mietverhältnis bestünde in der abgeschlossenen Heizkostenabrechnung 2024/2025; daran ändert das Einlesen nichts. Öffnen Sie die Heizkostenabrechnung wieder, wenn es dorthin gehört.')
})

test('Schreiben: scheitert die zweite Zeile (unbekannte Wohnung), bleibt kein Mietverhältnis gespeichert', async () => {
  const opened = await openFreshDatabase(fs.mkdtempSync(path.join(os.tmpdir(), 'mf-tenancy-tx-')))
  try {
    const propertyId = (await opened.read((db) => readStock(db))).properties[0]?.id ?? assert.fail('kein Objekt')
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId, name: 'EG', areaM2: 60, participates: true }))
    const body = (unitId: string) => ({ unitId, tenantName: 'Erika', persons: 1, start: '2025-01-01', end: null, prepayments: [{ from: '2025-01', monthlyCents: 10000 }], baseRents: [{ from: '2025-01', monthlyCents: 50000 }] })
    let n = 0
    await assert.rejects(opened.write((db) => insertTenancies(db, [body('u1'), body('gibtsnicht')], () => `t${n++}`, 'Einlesen')))
    assert.equal((await opened.read((db) => readStock(db))).tenancies.length, 0, 'ganz oder gar nicht')
  } finally {
    opened.close()
  }
})

test('#1018 Trägt jeder Betrag drei Stellen, wird keiner geraten: 850.000 kann 850 € oder 850.000 € sein', async () => {
  const table = (rent: string, prepayment: string) => `Wohnung;Mieter;Einzug;Personen;Kaltmiete;Vorauszahlung\nEG;Erika Beispiel;01.01.2025;2;${rent};${prepayment}\n`
  const p = await plan(table('850.000', '120.500'))
  assert.equal(p.writes.length, 0)
  assert.match(p.entries[0]?.message ?? '', /„850\.000“ kann 850\.000,00 € oder 850,00 € heißen/)
  assert.deepEqual((await plan(table('1.200', '250'))).entries[0]?.baseRents, [{ from: '2025-01', monthlyCents: 120000 }])
})
