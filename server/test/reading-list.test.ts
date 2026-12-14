// Zählerstände aus einer Ableseliste per KI (#896): Schema und Prompt, das Einengen der Antwort des Modells an der
// einen Grenze, die Seiten aus dem Browser und die Umwandlung in die Zeilen einer CSV-Datei, die danach denselben
// Weg geht wie eine Tabelle (tableImport/readingImport.ts). Nicht geprüft wird der Weg zum Anbieter
// (api-tabelle-einlesen.test.ts) und nicht die Lesefähigkeit eines Modells (KI-Prüflauf).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  listPagesOf, READING_LIST_MAX_PAGES, READING_LIST_PROMPT, READING_LIST_SCHEMA, READING_SOURCE_COLUMN, readingListCsv, readingListFromAnswer,
  type ReadingListRow,
} from '../src/extractReadingList.ts'
import { readCsv } from '../src/tableImport/csv.ts'
import { NO_DECISIONS, planReadingImport, readingTableProblem, type ReadingImportChecks, type ReadingImportStock } from '../src/tableImport/readingImport.ts'

const row = (over: Partial<ReadingListRow> = {}): ReadingListRow =>
  ({ page: 1, meterNumber: 'KW-100', meterName: 'Kaltwasser', unit: 'EG links', date: '31.12.2025', value: '1.234,5', text: 'Haus A | KW-100 | EG links | 31.12.2025 | 1.234,5', ...over })

test('Schema: eine Liste von Zeilen mit genau den Feldern einer CSV-Zeile und dem Text, wie er dasteht', () => {
  const readings = READING_LIST_SCHEMA.properties.readings
  assert.equal(readings.type, 'array')
  assert.deepEqual(Object.keys(readings.items.properties).sort(), ['date', 'meterName', 'meterNumber', 'text', 'unit', 'value'])
  // Der Stand kommt als Text, wie gedruckt: Die Schreibweise („1.234“) entscheidet danach der Plan, nie das Modell.
  assert.equal(readings.items.properties.value.type, 'string')
  assert.match(READING_LIST_PROMPT, /wie gedruckt/)
  assert.match(READING_LIST_PROMPT, /Erfinde nichts/)
})

test('Antwort: Zeilen werden eingeengt, Zahlen als Text gelesen, Leerraum zusammengezogen, nichts erfunden übernommen', () => {
  const { rows, dropped } = readingListFromAnswer({
    readings: [
      { meterNumber: 'KW-100', meterName: 'Kaltwasser', unit: 'EG links', date: '31.12.2025', value: '1.234,5', text: 'Haus A  KW-100   EG links 31.12.2025 1.234,5' },
      // Ein Modell schickt Nummer und Stand gern als Zahl; dann gilt die technische Schreibweise.
      { meterNumber: 4711, date: '2025-12-31', value: 98.25, text: '4711 Hauptzähler 31.12.2025 98,25' },
      // Erfundene Felder kommen nicht weiter, eine Einheit hinter dem Stand fällt weg, ein Leerzeichen als Tausendertrenner auch.
      { meterNumber: 'WW 7', unit: 'OG', date: '31.12.2025', value: '12 345 m³', text: 'WW 7 OG 31.12.2025 12 345 m³', geheim: 'x' },
    ],
    weiteres: 'x',
  }, 2)
  assert.deepEqual(dropped, [])
  assert.deepEqual(rows, [
    { page: 2, meterNumber: 'KW-100', meterName: 'Kaltwasser', unit: 'EG links', date: '31.12.2025', value: '1.234,5', text: 'Haus A KW-100 EG links 31.12.2025 1.234,5' },
    { page: 2, meterNumber: '4711', meterName: '', unit: '', date: '2025-12-31', value: '98.25', text: '4711 Hauptzähler 31.12.2025 98,25' },
    { page: 2, meterNumber: 'WW 7', meterName: '', unit: 'OG', date: '31.12.2025', value: '12345', text: 'WW 7 OG 31.12.2025 12 345 m³' },
  ])
})

test('Antwort: Unplausibles wird verworfen und mit Grund genannt, Leeres übergangen', () => {
  const { rows, dropped } = readingListFromAnswer({
    readings: [
      'keine Zeile',
      { meterNumber: '', meterName: '', unit: '', date: '', value: '', text: '' },
      // Der Stand steht nicht in der gelesenen Zeile: erfunden oder verlesen, jedenfalls nicht übernommen.
      { meterNumber: 'KW-100', date: '31.12.2025', value: '1.999', text: 'KW-100 31.12.2025 1.234,5' },
      // Die Nummer steht nicht in der Zeile.
      { meterNumber: 'KW-999', date: '31.12.2025', value: '5', text: 'KW-100 31.12.2025 5' },
      // Kein Stand, der eine Zahl ist.
      { meterNumber: 'KW-100', date: '31.12.2025', value: 'defekt', text: 'KW-100 31.12.2025 defekt' },
      { meterNumber: 'KW-100', date: '31.12.2025', value: '-5', text: 'KW-100 31.12.2025 -5' },
      { meterNumber: ['KW'], date: '31.12.2025', value: '5', text: 'KW 5' },
      // Ohne Text lässt sich nichts gegenprüfen; die Vorschau zeigt dann nur die gelesenen Felder.
      { meterNumber: 'KW-100', date: '31.12.2025', value: '7', text: '' },
    ],
  }, 1)
  assert.deepEqual(rows.map((r) => r.value), ['7'])
  assert.deepEqual(dropped.map((d) => d.reason), [
    'Der gelesene Stand 1.999 steht nicht in der gelesenen Zeile.',
    'Die gelesene Zählernummer KW-999 steht nicht in der gelesenen Zeile.',
    'Der gelesene Stand „defekt“ ist keine Zahl.',
    'Der gelesene Stand „-5“ ist keine Zahl.',
    'Die Zeile ist nicht lesbar.',
  ])
  assert.deepEqual(dropped.map((d) => d.page), [1, 1, 1, 1, 1])
  assert.equal(dropped[0]?.text, 'KW-100 31.12.2025 1.234,5')
})

test('Antwort: ohne Liste von Zeilen ist es keine Auswertung', () => {
  assert.throws(() => readingListFromAnswer({ readings: 'keine' }, 1), /keine Liste von Zählerständen/)
  assert.throws(() => readingListFromAnswer({}, 1), /keine Liste von Zählerständen/)
  assert.deepEqual(readingListFromAnswer({ readings: [] }, 1), { rows: [], dropped: [] })
})

test('Antwort: Zeichen, mit denen ein Tabellenprogramm eine Formel beginnt, und Steuerzeichen fallen weg; überlange Texte werden gekürzt', () => {
  const { rows } = readingListFromAnswer({ readings: [{ meterNumber: '=KW1', meterName: '@x\u0007y', date: '31.12.2025', value: '5', text: `=KW1 5 ${'a'.repeat(900)}` }] }, 1)
  assert.equal(rows[0]?.meterNumber, 'KW1')
  assert.equal(rows[0]?.meterName, 'xy')
  assert.ok((rows[0]?.text.length ?? 0) <= 300)
  assert.ok(!rows[0]?.text.startsWith('='))
})

test('CSV: die Zeilen werden eine Tabelle mit den Spalten der Vorlage und dem Text aus der Datei, auch mit Semikolon und Anführungszeichen', () => {
  const csv = readingListCsv([row(), row({ page: 2, meterNumber: '', meterName: 'Haus; Strom', unit: '', value: '7', text: 'Strom "Haus" 31.12.2025 7' })], { pages: 2 })
  const read = readCsv(Buffer.from(csv, 'utf8'))
  if ('problem' in read) assert.fail(read.problem)
  assert.equal(readingTableProblem(read.table), null)
  assert.deepEqual(read.table.header, ['Zählernummer', 'Zähler', 'Wohnung', 'Datum', 'Stand', READING_SOURCE_COLUMN])
  assert.deepEqual(read.table.rows.map((r) => r.cells), [
    ['KW-100', 'Kaltwasser', 'EG links', '31.12.2025', '1.234,5', 'Seite 1: Haus A | KW-100 | EG links | 31.12.2025 | 1.234,5'],
    ['', 'Haus; Strom', '', '31.12.2025', '7', 'Seite 2: Strom "Haus" 31.12.2025 7'],
  ])
  // Eine Seite allein nennt keine Seitenzahl.
  const one = readCsv(Buffer.from(readingListCsv([row()], { pages: 1 }), 'utf8'))
  if ('problem' in one) assert.fail(one.problem)
  assert.equal(one.table.rows[0]?.cells[5], 'Haus A | KW-100 | EG links | 31.12.2025 | 1.234,5')
})

test('CSV: ohne gelesene Zeile sagt die Tabelle es, statt leer zu planen', () => {
  const read = readCsv(Buffer.from(readingListCsv([], { pages: 1 }), 'utf8'))
  if ('problem' in read) assert.fail(read.problem)
  assert.match(readingTableProblem(read.table) ?? '', /nur die Kopfzeile/)
})

const STOCK: ReadingImportStock = {
  meters: [{ id: 'm1', name: 'Kaltwasser', unitId: 'u1', type: 'kaltwasser', meterNumber: 'KW-100', unit: 'm³' }],
  units: [{ id: 'u1', name: 'EG links' }],
  readings: [],
}
const CHECKS: ReadingImportChecks = { today: '2026-06-30', closedAt: () => null, heatingClosedAt: () => null, refusal: async () => null }

test('Plan: der Text aus der Datei steht an der Zeile der Vorschau; eine Tabelle ohne die Spalte bleibt, wie sie war', async () => {
  const read = readCsv(Buffer.from(readingListCsv([row()], { pages: 1 }), 'utf8'))
  if ('problem' in read) assert.fail(read.problem)
  const plan = await planReadingImport(read.table, STOCK, NO_DECISIONS, CHECKS)
  assert.equal(plan.rows[0]?.status, 'new')
  assert.equal(plan.rows[0]?.value, 1234.5)
  assert.equal(plan.rows[0]?.sourceText, 'Haus A | KW-100 | EG links | 31.12.2025 | 1.234,5')
  const plain = readCsv(Buffer.from('Zählernummer;Datum;Stand\nKW-100;31.12.2025;7\n', 'utf8'))
  if ('problem' in plain) assert.fail(plain.problem)
  const without = await planReadingImport(plain.table, STOCK, NO_DECISIONS, CHECKS)
  assert.ok(!('sourceText' in (without.rows[0] ?? {})), 'eine Tabelle ohne die Spalte trägt keinen Text')
})

const image = (mimetype: string, n = 1) => ({ mimetype, buffer: Buffer.from(`Bild-${n}`) })

test('Seiten: Text je Seite oder ein Bild, in der Reihenfolge der Liste; Ungültiges ist ein Satz', () => {
  assert.deepEqual(listPagesOf(JSON.stringify(['Seite eins mit Text', null, 'Seite drei']), [image('image/jpeg')]), {
    pages: [
      { page: 1, text: 'Seite eins mit Text' },
      { page: 2, image: { mimeType: 'image/jpeg', data: Buffer.from('Bild-1').toString('base64') } },
      { page: 3, text: 'Seite drei' },
    ],
  })
  // Ein Foto allein: ohne Angabe ist jedes Bild eine Seite.
  assert.deepEqual(listPagesOf(undefined, [image('image/png')]), { pages: [{ page: 1, image: { mimeType: 'image/png', data: Buffer.from('Bild-1').toString('base64') } }] })
  const problem = (layout: unknown, images: ReturnType<typeof image>[]): string => {
    const r = listPagesOf(layout, images)
    return 'problem' in r ? r.problem : assert.fail('angenommen')
  }
  assert.match(problem(undefined, []), /keine Seite/)
  assert.match(problem('kein JSON', []), /nicht lesbar/)
  assert.match(problem(JSON.stringify([null, null]), [image('image/jpeg')]), /nicht lesbar/, 'zu wenige Bilder')
  assert.match(problem(JSON.stringify(['a']), [image('image/jpeg')]), /nicht lesbar/, 'ein Bild zu viel')
  assert.match(problem(JSON.stringify([5]), []), /nicht lesbar/)
  assert.match(problem(undefined, [image('image/svg+xml')]), /Bild/)
  assert.match(problem(JSON.stringify(Array.from({ length: READING_LIST_MAX_PAGES + 1 }, () => 'Text')), []), new RegExp(`höchstens ${READING_LIST_MAX_PAGES} Seiten`))
  assert.match(problem(JSON.stringify(['', '  ']), []), /keine Seite/)
})
