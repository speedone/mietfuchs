// Zählerstände aus einer Ableseliste per KI (#896): Schema und Prompt, das Einengen der Antwort des Modells an der
// einen Grenze, die Seiten aus dem Browser und die Umwandlung in die Zeilen einer CSV-Datei, die danach denselben
// Weg geht wie eine Tabelle (tableImport/readingImport.ts). Nicht geprüft wird der Weg zum Anbieter
// (api-tabelle-einlesen.test.ts) und nicht die Lesefähigkeit eines Modells (KI-Prüflauf).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  extractReadingList, listPagesOf, READING_CHECK_COLUMN, READING_LIST_MAX_PAGES, READING_LIST_PROMPT, READING_LIST_SCHEMA, READING_READ_COLUMN, READING_SOURCE_COLUMN, readingListCsv, readingListFromAnswer, readingListRequest,
  type ReadingListRow,
} from '../src/extractReadingList.ts'
import { readCsv } from '../src/tableImport/csv.ts'
import { chatRequests, fakeOllama, ollamaSlot } from '../testing/api.ts'
import type { AiSettings } from '../../shared/types.ts'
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
      { meterNumber: 4711, date: '2025-12-31', value: 1234, text: '4711 Hauptzähler 31.12.2025 1234' },
      // Erfundene Felder kommen nicht weiter, eine Einheit hinter dem Stand fällt weg, ein Leerzeichen als Tausendertrenner auch.
      { meterNumber: 'WW 7', unit: 'OG', date: '31.12.2025', value: "12'345 m³", text: "WW 7 OG 31.12.2025 12'345 m³", geheim: 'x' },
    ],
    weiteres: 'x',
  }, 2)
  assert.deepEqual(dropped, [])
  assert.deepEqual(rows, [
    { page: 2, meterNumber: 'KW-100', meterName: 'Kaltwasser', unit: 'EG links', date: '31.12.2025', value: '1.234,5', text: 'Haus A KW-100 EG links 31.12.2025 1.234,5', fromImage: true },
    { page: 2, meterNumber: '4711', meterName: '', unit: '', date: '2025-12-31', value: '1234', text: '4711 Hauptzähler 31.12.2025 1234', fromImage: true },
    { page: 2, meterNumber: 'WW 7', meterName: '', unit: 'OG', date: '31.12.2025', value: '12345', text: "WW 7 OG 31.12.2025 12'345 m³", fromImage: true },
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
      // Ohne Text lässt sich nichts gegenprüfen: verworfen, nicht ungeprüft übernommen.
      { meterNumber: 'KW-100', date: '31.12.2025', value: '7', text: '' },
    ],
  }, 1)
  assert.deepEqual(rows, [])
  assert.deepEqual(dropped.map((d) => d.reason), [
    'Der gelesene Stand 1.999 steht nicht in der gelesenen Zeile.',
    'Die gelesene Zählernummer KW-999 steht nicht in der gelesenen Zeile.',
    'Der gelesene Stand „defekt“ ist keine Zahl.',
    'Der gelesene Stand „-5“ ist keine Zahl.',
    'Die Zeile ist nicht lesbar.',
    'Die KI hat die Zeile zum Stand 7 nicht mitgeliefert; ohne sie lässt sich der Stand nicht gegenprüfen.',
  ])
  assert.deepEqual(dropped.map((d) => d.page), [1, 1, 1, 1, 1, 1])
  assert.equal(dropped[0]?.text, 'KW-100 31.12.2025 1.234,5')
})

// Befund 1 der Durchsicht: Der Stand stand vorher als Teil der Ziffern der Zeile, „123,45“ und „2025“ gingen durch.
test('Antwort: der Stand muss als ganze Zahl der Zeile dastehen, wie gedruckt, nicht als Teil von Nummer oder Datum', () => {
  const line = 'KW-100 EG links 31.12.2025 1.234,5'
  const read = (value: unknown, meterNumber: unknown = 'KW-100') => readingListFromAnswer({ readings: [{ meterNumber, date: '31.12.2025', value, text: line }] }, 1)
  assert.deepEqual(read('1.234,5').rows.map((r) => r.value), ['1.234,5'])
  for (const value of ['123,45', '12.345', '1234', '2025', '100', '31.12', 1.2345, 1234.5]) {
    const { rows, dropped } = read(value)
    assert.deepEqual(rows, [], `${value} ist kein Stand der Zeile`)
    assert.match(dropped[0]?.reason ?? '', /nicht in der gelesenen Zeile/)
  }
  // Ohne Zählernummer ist die Nummer der Zeile trotzdem kein Stand.
  assert.deepEqual(read('100', '').rows, [])
  // Eine Zahl aus der Antwort zählt nur, wenn sie so in der Zeile steht.
  assert.deepEqual(readingListFromAnswer({ readings: [{ meterNumber: 'KW-1', date: '31.12.2025', value: 98.25, text: 'KW-1 31.12.2025 98,25' }] }, 1).rows, [])
  assert.deepEqual(readingListFromAnswer({ readings: [{ meterNumber: 'KW-1', date: '31.12.2025', value: 98.25, text: 'KW-1 31.12.2025 98.25' }] }, 1).rows.map((r) => r.value), ['98.25'])
  // Tausender mit Leerzeichen oder Apostroph bleiben eine Zahl, eine Einheit dahinter stört nicht.
  assert.deepEqual(readingListFromAnswer({ readings: [{ meterNumber: 'WW 7', date: '31.12.2025', value: "12'345", text: "WW 7 31.12.2025 12'345m³" }] }, 1).rows.map((r) => r.value), ['12345'])
})

// Nachprüfung A: Die Gruppen eines Tausenders zählten einzeln, und „Whg 1 234,5“ ergab 1234,5.
test('Antwort: Gruppen eines Tausenders zählen nicht einzeln, Ziffern mit Leerzeichen dazwischen sind keine sichere Zahl', () => {
  const read = (value: string, text: string, meterNumber = 'X1') => readingListFromAnswer({ readings: [{ meterNumber, date: '31.12.2025', value, text }] }, 1)
  for (const value of ['345', '12', '12345', '12 345']) {
    const { rows, dropped } = read(value, 'WW 7 OG 31.12.2025 12 345 m³', 'WW 7')
    assert.deepEqual(rows, [], `${value} ist gegen „12 345“ nicht sicher`)
    assert.match(dropped[0]?.reason ?? '', value === '12345' || value === '12 345' ? /Leerzeichen/ : /steht nicht|Leerzeichen/)
  }
  const unit = read('1234,5', 'X1 Whg 1 234,5 31.12.2025')
  assert.deepEqual(unit.rows, [])
  assert.match(unit.dropped[0]?.reason ?? '', /Leerzeichen/)
  assert.deepEqual(read('234,5', 'X1 Whg 1 234,5 31.12.2025').rows, [])
  // Der Apostroph trennt eindeutig: das Ganze zählt, die Gruppen nicht.
  assert.deepEqual(read("12'345,5", "X1 31.12.2025 12'345,5").rows.map((r) => r.value), ['12345,5'])
  assert.deepEqual(read('345,5', "X1 31.12.2025 12'345,5").rows, [])
  assert.deepEqual(read('12', "X1 31.12.2025 12'345,5").rows, [])
  // Gehört die Zahl davor zur Zählernummer, ist der Stand allein.
  assert.deepEqual(read('120', 'WW 7 120 31.12.2025', 'WW 7').rows.map((r) => r.value), ['120'])
})

// Nachprüfung B: Eine Zahl aus der Antwort, die so nicht gedruckt ist, nennt ihren eigenen Grund.
test('Antwort: ein Stand, den die KI als Zahl statt wie gedruckt schickt, nennt das als Grund', () => {
  const { rows, dropped } = readingListFromAnswer({ readings: [{ meterNumber: 'KW-1', date: '31.12.2025', value: 98.25, text: 'KW-1 31.12.2025 98,25' }] }, 1)
  assert.deepEqual(rows, [])
  assert.equal(dropped[0]?.reason, 'Die KI hat den Stand als Zahl 98.25 geliefert, nicht wie gedruckt; so steht er nicht in der gelesenen Zeile.')
})

// Befund 2: „KW-10“ und „1“ gingen gegen „KW-100“ durch; mit beiden Zählern im Bestand landete der Stand am falschen.
test('Antwort: die Zählernummer muss als ganze Nummer in der Zeile stehen', () => {
  const read = (meterNumber: string, text = 'KW-100 EG links 31.12.2025 1.234,5') => readingListFromAnswer({ readings: [{ meterNumber, date: '31.12.2025', value: '1.234,5', text }] }, 1)
  for (const meterNumber of ['KW-10', '1', '100', 'W-100', 'KW-1000']) {
    const { rows, dropped } = read(meterNumber)
    assert.deepEqual(rows, [], `${meterNumber} ist nicht die Nummer der Zeile`)
    assert.match(dropped[0]?.reason ?? '', /Zählernummer .* steht nicht in der gelesenen Zeile/)
  }
  assert.equal(read('kw-100').rows.length, 1, 'Groß und Klein zählen nicht')
  assert.equal(read('WW 7', 'WW7 31.12.2025 1.234,5').rows.length, 1, 'Leerraum in der Nummer zählt nicht')
  assert.equal(read('4711', 'Nr. 4711: 31.12.2025 1.234,5').rows.length, 1)
})

// Befund 4 und 5: Bei einer Seite mit Text prüft der Text der Seite selbst, nicht nur die Zeile, die das Modell nennt.
test('Antwort: bei einer Seite mit Text stehen Stand, Nummer und Datum auch im Text der Seite', () => {
  const page = 'Ableseliste Haus A\nKW-100 EG links 31.12.2025 1.234,5\nKW-200 OG 31.12.2025 77'
  const read = (item: Record<string, unknown>) => readingListFromAnswer({ readings: [{ meterNumber: 'KW-100', date: '31.12.2025', value: '1.234,5', text: 'KW-100 EG links 31.12.2025 1.234,5', ...item }] }, 1, page)
  assert.equal(read({}).rows.length, 1)
  assert.equal(read({ meterNumber: 'KW-200', value: '77', text: 'KW-200 OG 31.12.2025 77' }).rows.length, 1)
  // Das Modell nennt eine Zeile, die so nicht auf der Seite steht.
  assert.deepEqual(read({ value: '1.999', text: 'KW-100 EG links 31.12.2025 1.999' }).dropped.map((d) => d.reason), ['Der gelesene Stand 1.999 steht nicht im Text der Seite.'])
  assert.deepEqual(read({ meterNumber: 'KW-300', text: 'KW-300 EG links 31.12.2025 1.234,5' }).dropped.map((d) => d.reason), ['Die gelesene Zählernummer KW-300 steht nicht im Text der Seite.'])
  assert.deepEqual(read({ date: '30.12.2025' }).dropped.map((d) => d.reason), ['Das gelesene Datum 30.12.2025 steht nicht im Text der Seite.'])
  // Das Datum aus der Kopfzeile der Seite ist im Text der Seite; dass es nicht in der Zeile steht, sagt die Vorschau.
  const header = readingListFromAnswer({ readings: [{ meterNumber: 'KW-100', date: '31.12.2025', value: '5', text: 'KW-100 5' }] }, 1, 'Ablesung vom 31.12.2025\nKW-100 5')
  assert.equal(header.rows.length, 1)
})

// Nachprüfung B: Das Datum zählt als Tag, nicht als Zeichenfolge; „31.12.25“ und „2025-12-31“ sind der 31.12.2025.
test('Antwort: das Datum einer Seite mit Text wird als Tag verglichen, nicht als Zeichenfolge', () => {
  const read = (date: string, page = 'Ablesedatum 31.12.2025\nKW-100 EG links 1.234,5') =>
    readingListFromAnswer({ readings: [{ meterNumber: 'KW-100', date, value: '1.234,5', text: 'KW-100 EG links 1.234,5' }] }, 1, page)
  for (const date of ['31.12.2025', '31.12.25', '2025-12-31', '31. Dezember 2025']) assert.equal(read(date).rows.length, 1, date)
  assert.equal(read('31.12.2025', 'Ablesedatum 31.12.25\nKW-100 EG links 1.234,5').rows.length, 1)
  assert.equal(read('31.12.2025', 'Ablesung am 31. Dezember 2025\nKW-100 EG links 1.234,5').rows.length, 1)
  assert.deepEqual(read('30.12.2025').dropped.map((d) => d.reason), ['Das gelesene Datum 30.12.2025 steht nicht im Text der Seite.'])
  assert.deepEqual(read('2025-12-30').dropped.map((d) => d.reason), ['Das gelesene Datum 2025-12-30 steht nicht im Text der Seite.'])
})

// Nachprüfung D: Nummer und Stand aus zwei Zeilen der Seite (vertauscht) wurden angenommen.
test('Antwort: stehen auf der Seite Nummer und Stand in Zeilen, müssen sie in derselben Zeile stehen', () => {
  const page = 'Ablesedatum 31.12.2025\nKW-100 EG links 1.234,5\nKW-200 OG 987'
  const read = (meterNumber: string, value: string, pageText = page) =>
    readingListFromAnswer({ readings: [{ meterNumber, date: '31.12.2025', value, text: `${meterNumber} ${value}` }] }, 1, pageText)
  assert.deepEqual(read('KW-100', '987').dropped.map((d) => d.reason), ['Zählernummer KW-100 und Stand 987 stehen im Text der Seite nicht in derselben Zeile.'])
  assert.equal(read('KW-200', '987').rows.length, 1)
  // Liefert die Seite jede Zelle als eigene Zeile, gibt es keine Zeile mit beidem; dann gilt die Seite als Ganzes.
  assert.equal(read('KW-100', '1.234,5', 'Ablesedatum 31.12.2025\nKW-100\nEG links\n1.234,5\nKW-200\nOG\n987').rows.length, 1)
})

// Nachprüfung E: Ein gekürzter Text einer Seite wird genannt, denn Zeilen am Ende können fehlen.
test('Seiten: ein gekürzter Text wird genannt, vom Server wie vom Browser', () => {
  const long = listPagesOf(JSON.stringify(['kurz genug', 'x'.repeat(20001)]), [])
  assert.deepEqual('pages' in long ? long.shortened : null, [2])
  const fromBrowser = listPagesOf(JSON.stringify(['Seite eins', 'Seite zwei']), [], JSON.stringify([1]))
  assert.deepEqual('pages' in fromBrowser ? fromBrowser.shortened : null, [1])
  // Unsinn vom Browser zählt nicht.
  const odd = listPagesOf(JSON.stringify(['Seite eins']), [], JSON.stringify([0, 5, 'x', 1.5]))
  assert.deepEqual('pages' in odd ? odd.shortened : null, [])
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
  // Befund 6: auch ein Minus, ein Tabulator und ein Wagenrücklauf am Anfang.
  const more = readingListFromAnswer({ readings: [{ meterNumber: 'KW1', meterName: '\t=x', unit: '\r@y', date: '31.12.2025', value: '5', text: '-2+3+cmd|x KW1 5' }] }, 1)
  assert.equal(more.rows[0]?.meterName, 'x')
  assert.equal(more.rows[0]?.unit, 'y')
  assert.ok(!/^[-=+@\t\r]/.test(more.rows[0]?.text ?? '-'), more.rows[0]?.text)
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

// Befund 4: Von einem Bild gibt es keinen Text der Datei, nur die Zeile, wie die KI sie gelesen hat.
test('CSV: eine Zeile von einem Bild steht in der Spalte der von der KI gelesenen Zeile, die Vorschau weiß es', async () => {
  const csv = readingListCsv([row(), row({ page: 2, value: '7', text: 'KW-100 31.12.2025 7', fromImage: true })], { pages: 2 })
  const read = readCsv(Buffer.from(csv, 'utf8'))
  if ('problem' in read) assert.fail(read.problem)
  assert.deepEqual(read.table.header, ['Zählernummer', 'Zähler', 'Wohnung', 'Datum', 'Stand', READING_SOURCE_COLUMN, READING_READ_COLUMN])
  const plan = await planReadingImport(read.table, STOCK, NO_DECISIONS, CHECKS)
  assert.deepEqual(plan.rows.map((r) => [r.sourceText, r.sourceRead]), [
    ['Seite 1: Haus A | KW-100 | EG links | 31.12.2025 | 1.234,5', undefined],
    ['Seite 2: KW-100 31.12.2025 7', true],
  ])
  // Nur Bilder: nur die Spalte der gelesenen Zeile.
  const only = readCsv(Buffer.from(readingListCsv([row({ fromImage: true })], { pages: 1 }), 'utf8'))
  if ('problem' in only) assert.fail(only.problem)
  assert.deepEqual(only.table.header.slice(5), [READING_READ_COLUMN])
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
    total: 3,
    shortened: [],
  })
  // Ein Foto allein: ohne Angabe ist jedes Bild eine Seite.
  assert.deepEqual(listPagesOf(undefined, [image('image/png')]), { pages: [{ page: 1, image: { mimeType: 'image/png', data: Buffer.from('Bild-1').toString('base64') } }], total: 1, shortened: [] })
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
  // Befund 11: Die Zahl der Seiten ist die der Liste, auch wenn die letzte leer ist.
  const tail = listPagesOf(JSON.stringify(['Seite eins mit Text', '']), [])
  assert.deepEqual('pages' in tail ? tail.total : null, 2)
})

const aiOf = (url: string): { ai: AiSettings } => ({
  ai: { text: ollamaSlot(url), images: null, timeoutSeconds: null, numCtx: null, maxOutputTokens: null, pageImageEdge: null, jsonMode: 'auto', reasoningEffort: null, extraInstructions: '', consent: {} },
})

test('Lesen: die Zahl der Seiten kommt aus der Liste, nicht von der letzten Seite mit Inhalt', async () => {
  const ollama = await fakeOllama()
  try {
    const result = await extractReadingList({ pages: [{ page: 1, text: 'Ableseliste Haus A\nKW-100 EG links 31.12.2025 1.120,5' }], total: 3, shortened: [1] }, aiOf(ollama.url))
    assert.equal(result.pages, 3)
    assert.deepEqual(result.shortened, [1])
    assert.match(JSON.stringify(chatRequests(ollama)[0]?.body.messages), /Seite 1 von 3/)
  } finally {
    ollama.stop()
  }
})

// Befund 7: Vorher durfte jede der 30 Seiten 20 Minuten dauern, zusammen zehn Stunden.
test('Lesen: für die ganze Liste gilt ein Zeitlimit, nicht nur je Seite', async () => {
  const ollama = await fakeOllama({ chat: 'hang' })
  try {
    const started = Date.now()
    const pages = [{ page: 1, text: 'KW-100 5' }, { page: 2, text: 'KW-200 6' }]
    await assert.rejects(extractReadingList({ pages, total: 2, shortened: [] }, aiOf(ollama.url), { totalMs: 300 }), (err: Error & { reason?: string }) => {
      assert.match(err.message, /Das Lesen der Liste hat länger als/)
      assert.equal(err.reason, 'timeout')
      return true
    })
    assert.ok(Date.now() - started < 5000, 'das Limit gilt sofort')
    assert.equal(chatRequests(ollama).length, 1, 'nach dem Limit wird keine Seite mehr gefragt')
  } finally {
    ollama.stop()
  }
})

// Integrationsdurchsicht S1: Der Stand war nicht an sein Datum gebunden. „Vorjahr 31.12.2024 1.189,3 Ablesung
// 31.12.2025 1.234,5“ mit dem Vorjahresstand zum 31.12.2025 ging durch; steht der Vorjahresstand schon im Bestand,
// entsteht still Verbrauch 0, und die Kosten wandern zu den anderen Mietern.
const TWO_DATES = '12345678 Kaltwasser EG links Vorjahr 31.12.2024 1.189,3 Ablesung 31.12.2025 1.234,5'
test('Prompt: nur der Stand zum Ablesedatum, keine Vorjahresstände, Verbräuche oder Differenzen', () => {
  assert.match(READING_LIST_PROMPT, /Vorjahr/)
  assert.match(READING_LIST_PROMPT, /Differenz/)
  assert.match(READING_LIST_PROMPT, /Verbr/)
})

test('Antwort: nennt die Zeile mehrere Daten, muss der Stand beim gelesenen Datum stehen', () => {
  const read = (value: string, date: string, text = TWO_DATES, pageText?: string) =>
    readingListFromAnswer({ readings: [{ meterNumber: '12345678', meterName: 'Kaltwasser', unit: 'EG links', date, value, text }] }, 1, pageText)
  const wrong = read('1.189,3', '31.12.2025')
  assert.deepEqual(wrong.rows, [])
  assert.deepEqual(wrong.dropped.map((d) => d.reason), ['Die Zeile nennt mehrere Daten; der gelesene Stand 1.189,3 steht beim 31.12.2024, nicht beim gelesenen Datum 31.12.2025. Bitte prüfen Sie die Liste und tragen Sie den Stand von Hand ein.'])
  // Der Stand beim gelesenen Datum geht durch, auch mit dem Datum in anderer Schreibweise.
  assert.deepEqual(read('1.234,5', '31.12.2025').rows.map((r) => [r.value, r.check]), [['1.234,5', undefined]])
  assert.deepEqual(read('1.234,5', '2025-12-31').rows.map((r) => r.value), ['1.234,5'])
  // Ein gelesenes Datum, das keines der Zeile ist.
  assert.match(read('1.234,5', '30.12.2025').dropped[0]?.reason ?? '', /mehrere Daten.*30\.12\.2025 ist keines davon/)
  // Der Vorjahresstand mit dem Vorjahresdatum ist eine echte Ablesung jenes Tages.
  assert.deepEqual(read('1.189,3', '31.12.2024').rows.map((r) => r.value), ['1.189,3'])
  // Auch wenn die KI die Zeile gekürzt wiedergibt: Der Text der Seite bindet den Stand.
  const trimmed = read('1.189,3', '31.12.2025', '12345678 Kaltwasser EG links 31.12.2025 1.189,3', `Ableseliste\n${TWO_DATES}`)
  assert.deepEqual(trimmed.rows, [])
  assert.match(trimmed.dropped[0]?.reason ?? '', /beim 31\.12\.2024/)
})

test('Antwort: mehrere Zahlen, die der Stand sein können, ohne eigenes Datum: Rückfrage statt still angenommen', async () => {
  const read = (value: string, text: string, pageText?: string, unit = 'EG links') =>
    readingListFromAnswer({ readings: [{ meterNumber: 'KW-100', meterName: 'Kaltwasser', unit, date: '31.12.2025', value, text }] }, 1, pageText)
  // Vorjahr und aktueller Stand in zwei Spalten, das Datum einmal in der Zeile oder nur im Kopf der Seite.
  for (const [text, page] of [['KW-100 EG links 31.12.2025 1.189,3 1.234,5', undefined], ['KW-100 EG links 1.189,3 1.234,5', 'Ablesung 31.12.2025\nKW-100 EG links 1.189,3 1.234,5']] as const) {
    const { rows, dropped } = read('1.189,3', text, page)
    assert.deepEqual(dropped, [])
    assert.equal(rows[0]?.check, 'In der Zeile stehen mehrere Zahlen, die der Stand sein können (1.189,3 und 1.234,5); gelesen wurde 1.189,3. Bitte prüfen Sie an der Liste, ob das der Stand zum 31.12.2025 ist und nicht ein Vorjahresstand oder Verbrauch.')
  }
  // Übliche einspaltige Listen gehen ohne Rückfrage durch, auch mit der Wohnung als Zahl (K1) und einer Einheit.
  for (const [value, text, unit] of [
    ['1.234,5', 'Haus A | KW-100 | EG links | 31.12.2025 | 1.234,5', 'EG links'],
    ['123,5', 'KW-100 Whg 3 123,5 31.12.2025', 'Whg 3'],
    ['123,5', 'KW-100 Whg 3 123,5 m³ 31.12.2025', 'Whg 3'],
  ] as const) {
    const { rows, dropped } = read(value, text, undefined, unit)
    assert.deepEqual(dropped, [], text)
    assert.deepEqual(rows.map((r) => [r.value, r.check]), [[value, undefined]], text)
  }
  // Die Rückfrage geht als Spalte der Tabelle in den Plan und macht die Zeile zur Rückfrage mit „Trotzdem einlesen“.
  const { rows } = read('1.189,3', 'KW-100 EG links 31.12.2025 1.189,3 1.234,5')
  const csv = readCsv(Buffer.from(readingListCsv(rows, { pages: 1 }), 'utf8'))
  if ('problem' in csv) assert.fail(csv.problem)
  assert.equal(readingTableProblem(csv.table), null)
  assert.deepEqual(csv.table.header.slice(5), [READING_READ_COLUMN, READING_CHECK_COLUMN])
  const plan = await planReadingImport(csv.table, STOCK, NO_DECISIONS, CHECKS)
  assert.equal(plan.rows[0]?.status, 'question')
  assert.match(plan.rows[0]?.message ?? '', /mehrere Zahlen, die der Stand sein können/)
  assert.equal(plan.ready, false)
  const confirmed = await planReadingImport(csv.table, STOCK, { ...NO_DECISIONS, confirmed: [plan.rows[0]?.line ?? 0] }, CHECKS)
  assert.equal(confirmed.writes.length, 1)
  // Ohne Rückfrage bleibt die Tabelle, wie sie war.
  assert.ok(!readingListCsv([row()], { pages: 1 }).includes(READING_CHECK_COLUMN))
})

// Integrationsdurchsicht K1: Die Wohnung zählte als Zahl der Zeile, „Whg 3 123,5“ war ein Tausender oder zwei Angaben.
test('Antwort: die Wohnung gehört nicht zum Stand', () => {
  const { rows, dropped } = readingListFromAnswer({ readings: [{ meterNumber: '4711', unit: 'Whg 3', date: '31.12.2025', value: '123,5', text: 'Nr. 4711 Whg 3 123,5 31.12.2025' }] }, 1)
  assert.deepEqual(dropped, [])
  assert.deepEqual(rows.map((r) => r.value), ['123,5'])
})

// Durchsicht M1: Nannte die Zeile nur ein Datum und war es nicht das gelesene, ging der Stand still durch.
test('Antwort: nennt die Zeile nur ein anderes Datum als das gelesene, ist es eine Rückfrage', () => {
  const read = (text: string, pageText?: string) =>
    readingListFromAnswer({ readings: [{ meterNumber: 'KW-100', unit: 'EG links', date: '31.12.2025', value: '1.189,3', text }] }, 1, pageText)
  const question = 'Der gelesene Stand 1.189,3 steht beim 31.12.2024, nicht beim gelesenen Datum 31.12.2025. Bitte prüfen Sie an der Liste, ob das der Stand zum 31.12.2025 ist und nicht ein Vorjahresstand.'
  // (a) Seite mit einer Zeile je Jahr, die KI nennt die Zeile des Vorjahres mit dem Datum der Ablesung.
  const page = 'Ablesungen Kaltwasser\nKW-100 EG links 31.12.2024 1.189,3\nKW-100 EG links 31.12.2025 1.234,5'
  const a = read('KW-100 EG links 31.12.2024 1.189,3', page)
  assert.deepEqual(a.dropped, [])
  assert.deepEqual(a.rows.map((r) => r.check), [question])
  // (b) Foto, auch mit zweistelligem Jahr.
  assert.deepEqual(read('KW-100 EG links Vorjahr 31.12.2024 1.189,3').rows.map((r) => r.check), [question])
  assert.deepEqual(read('KW-100 EG links Vorjahr 31.12.24 1.189,3').rows.map((r) => r.check), [question])
  // (c) Die KI gibt die Zeile gekürzt mit dem gelesenen Datum wieder; die Zeile der Seite ordnet den Stand dem Vorjahr zu.
  assert.deepEqual(read('KW-100 31.12.2025 1.189,3', page).rows.map((r) => r.check), [question])
  // Das gelesene Datum in der Zeile: keine Rückfrage.
  assert.deepEqual(readingListFromAnswer({ readings: [{ meterNumber: 'KW-100', date: '31.12.2025', value: '1.234,5', text: 'KW-100 EG links 31.12.2025 1.234,5' }] }, 1, page).rows.map((r) => r.check), [undefined])
})

// Durchsicht S1: Eine laufende Nummer am Anfang der Zeile machte jede Zeile zur Rückfrage; Uhrzeit und Monat ebenso.
test('Antwort: laufende Nummer, Uhrzeit und Monat zählen nicht als Stand', () => {
  const read = (text: string, value = '1.234,5') =>
    readingListFromAnswer({ readings: [{ meterNumber: 'KW-100', unit: 'EG links', date: '31.12.2025', value, text }] }, 1)
  for (const text of [
    '1 KW-100 EG links 31.12.2025 1.234,5',
    '12 KW-100 EG links 1.234,5 m³ 31.12.2025',
    '3. KW-100 EG links 31.12.2025 1.234,5',
    '| 7 | KW-100 | EG links | 31.12.2025 | 1.234,5',
    'KW-100 EG links 31.12.2025 10:30 1.234,5',
    'KW-100 EG links 12/2025 31.12.2025 1.234,5',
  ]) {
    const { rows, dropped } = read(text)
    assert.deepEqual(dropped, [], text)
    assert.deepEqual(rows.map((r) => [r.value, r.check]), [['1.234,5', undefined]], text)
  }
  // Ohne Zählernummer dahinter ist die Zahl am Anfang keine laufende Nummer: Sie kann der Stand sein.
  assert.deepEqual(readingListFromAnswer({ readings: [{ meterNumber: '4711', date: '31.12.2025', value: '1234', text: '4711 Hauptzähler 31.12.2025 1234' }] }, 1).rows.map((r) => r.check), [undefined])
})

// ---------- Zwei Tarife (#1023) ----------

test('Zwei Tarife: Anfrage und Antwort ohne Zähler mit zwei Tarifen bleiben, wie sie waren', () => {
  assert.deepEqual(readingListRequest(false), { prompt: READING_LIST_PROMPT, schema: READING_LIST_SCHEMA })
  assert.ok(!READING_LIST_PROMPT.includes('NT'))
  const two = readingListRequest(true)
  assert.match(two.prompt, /"lowValue"/)
  assert.ok(two.schema.properties.readings.items.required.includes('lowValue'))
  // Ungefragt gelieferte Angaben kommen nicht weiter
  const { rows } = readingListFromAnswer({ readings: [{ meterNumber: 'ST-1', date: '31.12.2025', value: '1400', lowValue: '700', text: 'ST-1 31.12.2025 1400' }] }, 1)
  assert.equal('lowValue' in (rows[0] ?? {}), false)
})

test('Zwei Tarife: HT und NT aus einer Zeile, beide gegengeprüft; der andere Tarif ist keine Rückfrage', () => {
  const answer = (value: string, lowValue: string, text: string) => ({ readings: [{ meterNumber: 'ST-1', meterName: '', unit: '', date: '31.12.2025', value, lowValue, text }] })
  const read = (value: string, lowValue: string, text: string, page?: string) => readingListFromAnswer(answer(value, lowValue, text), 1, page, true)
  const line = 'ST-1 31.12.2025 HT 1.400,5 NT 700,25'
  const good = read('1.400,5', '700,25', line, `Ablesung\n${line}`)
  assert.deepEqual(good.dropped, [])
  assert.deepEqual([good.rows[0]?.value, good.rows[0]?.lowValue, good.rows[0]?.check], ['1.400,5', '700,25', undefined])
  // Eine dritte Zahl bleibt eine Rückfrage
  assert.match(read('1400', '700', 'ST-1 31.12.2025 1400 700 2100').rows[0]?.check ?? '', /mehrere Zahlen/)
  // Erfunden oder doppelt genommen: weg, mit Grund
  assert.match(read('1400', '701', 'ST-1 31.12.2025 1400 700').dropped[0]?.reason ?? '', /701 steht nicht/)
  assert.match(read('1400', '1400', 'ST-1 31.12.2025 1400 700').dropped[0]?.reason ?? '', /nur einmal/)
  assert.deepEqual(read('0', '0', 'ST-1 31.12.2025 0 0').rows.map((r) => [r.value, r.lowValue]), [['0', '0']])
  assert.match(read('1400', '700', 'ST-1 31.12.2025 1400 700', 'ST-1 31.12.2025 1400\nST-2 31.12.2025 700').dropped[0]?.reason ?? '', /nicht in derselben Zeile/)
  assert.match(read('1400', 'x', 'ST-1 31.12.2025 1400 x').dropped[0]?.reason ?? '', /„x“ ist keine Zahl/)
  // Eine Zeile mit einem Stand (Wasser) hat kein NT
  assert.equal('lowValue' in (read('5', '', 'ST-1 31.12.2025 5').rows[0] ?? {}), false)
})

test('Zwei Tarife: Die gelesene Liste trägt die Spalte „Stand NT“ nur, wenn eine Zeile sie hat', () => {
  const row = { page: 1, meterNumber: 'ST-1', meterName: '', unit: '', date: '31.12.2025', value: '1400', text: 'x' }
  assert.ok(!readingListCsv([row], { pages: 1 }).includes('NT'))
  const csv = readingListCsv([{ ...row, lowValue: '700' }, { ...row, meterNumber: 'KW-1' }], { pages: 1 })
  const [head, first, second] = csv.split('\r\n')
  assert.match(head ?? '', /Datum;Stand;Stand NT;Text aus der Datei/)
  assert.match(first ?? '', /31\.12\.2025;1400;700;x/)
  assert.match(second ?? '', /31\.12\.2025;1400;;x/)
})
