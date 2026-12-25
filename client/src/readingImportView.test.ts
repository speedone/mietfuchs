// Zählerstände einlesen (#695): Antworten, Sätze und die Auswahl der gezeigten Zeilen, ohne DOM.
import { expect, test } from 'vitest'
import { dateNotInLine, linesText, numberOptions, numberQuestionHint, readingDecisionsOf, readingDoneText, readingOpenText, readingPreviewText, shownRows, SKIP_METER, sourceColumnLabel, standLines, standText } from './readingImportView'
import type { ReadingImportSummary } from './types'

const summary = (over: Partial<ReadingImportSummary> = {}): ReadingImportSummary =>
  ({ total: 10, write: 6, unconfirmed: 0, open: 0, ambiguous: 0, skipped: 0, duplicates: 0, rejected: 0, ...over })

test('Antworten: nur gewählte Zähler, „Nicht einlesen“ als leere Kennung, nur Zeilen der Vorschau', () => {
  const d = readingDecisionsOf([{ key: 'a' }, { key: 'b' }, { key: 'c' }], [{ line: 2 }, { line: 5 }], { a: 'm1', b: SKIP_METER, c: '', alt: 'm9' }, [5, 9, 2])
  expect(d).toEqual({ meters: { a: 'm1', b: '' }, confirmed: [2, 5] })
  // Die Schreibweise geht nur mit, wenn sie gewählt ist.
  expect(readingDecisionsOf([], [], {}, [], 'technical')).toEqual({ meters: {}, confirmed: [], numbers: 'technical' })
  expect('numbers' in readingDecisionsOf([], [], {}, [], '')).toBe(false)
})

test('Satz der Vorschau: Zahl mit Einzahl und Mehrzahl, der Rest nur, wenn es ihn gibt', () => {
  expect(readingPreviewText(summary())).toBe('6 Zählerstände werden eingelesen (von 10 Zeilen). Gespeichert wird erst mit „Einlesen“.')
  expect(readingPreviewText(summary({ total: 1, write: 1 }))).toBe('1 Zählerstand wird eingelesen (von 1 Zeile). Gespeichert wird erst mit „Einlesen“.')
  expect(readingPreviewText(summary({ write: 5, duplicates: 2, rejected: 1, skipped: 2 })))
    .toBe('5 Zählerstände werden eingelesen (von 10 Zeilen); 2 Zeilen sind schon erfasst und werden übersprungen, 1 Zeile wird abgelehnt, 2 Zeilen lassen Sie aus. Gespeichert wird erst mit „Einlesen“.')
  expect(readingPreviewText(summary({ write: 0, duplicates: 10 }))).toMatch(/^Von 10 Zeilen wird nichts eingelesen; 10 Zeilen sind schon erfasst/)
})

test('Was offen ist: Zählerwahl, unbestätigte Rückfragen, nichts einzulesen', () => {
  expect(readingOpenText(summary())).toEqual([])
  expect(readingOpenText(summary({ open: 3, unconfirmed: 1 }))).toEqual([
    'Bitte wählen Sie zuerst oben den Zähler für 3 Zeilen.',
    '1 Zeile mit Rückfrage wird nur eingelesen, wenn Sie „Trotzdem einlesen“ anhaken.',
  ])
  expect(readingOpenText(summary({ write: 0 }))).toEqual(['In dieser Tabelle ist nichts einzulesen.'])
  expect(readingOpenText(summary({ write: 0, ambiguous: 2 }))).toEqual(['Bitte wählen Sie zuerst oben, wie die Datei Zahlen schreibt; 2 Zeilen lassen sich sonst auf zwei Arten lesen.'])
})

test('Mitteilung danach nennt die Zahl und den Rückweg', () => {
  expect(readingDoneText(1)).toMatch(/^1 Zählerstand eingelesen\. Im Verlauf \(Einstellungen, Reiter „Verlauf“\)/)
  expect(readingDoneText(1234)).toMatch(/^1\.234 Zählerstände eingelesen\./)
})

test('Gezeigte Zeilen: jede mit Befund, glatte nur bis zur Grenze', () => {
  const rows = [...Array.from({ length: 5 }, () => ({ status: 'new' as const })), { status: 'rejected' as const }, { status: 'new' as const }, { status: 'question' as const }]
  const shown = shownRows(rows, 3)
  expect(shown.rows.map((r) => r.status)).toEqual(['new', 'new', 'new', 'rejected', 'question'])
  expect(shown.hidden).toBe(3)
  expect(shownRows(rows).hidden).toBe(0)
})

test('Zeilen einer Wahl: einzeln, mehrere, viele gekürzt', () => {
  expect(linesText([4])).toBe('Zeile 4')
  expect(linesText([2, 3])).toBe('Zeilen 2, 3')
  expect(linesText([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBe('Zeilen 1, 2, 3, 4, 5, 6, 7, 8 und 2 weitere')
})

test('Stand der Vorschau: der gelesene Wert deutsch mit Einheit, bei Abweichung dazu der Text der Datei', () => {
  expect(standText({ value: 123.456, valueText: '123.456' }, 'm³')).toBe('123,456 m³ (Datei: 123.456)')
  expect(standText({ value: 123456, valueText: '123.456' }, 'm³')).toBe('123456 m³ (Datei: 123.456)')
  expect(standText({ value: 1234.5, valueText: '1.234,5' }, 'kWh')).toBe('1234,5 kWh (Datei: 1.234,5)')
  expect(standText({ value: 120, valueText: ' 120 ' }, 'm³')).toBe('120 m³')
  expect(standText({ value: 98.5, valueText: '98,5' }, undefined)).toBe('98,5')
  // Ohne gelesenen Wert (mehrdeutig, abgelehnt) der Text der Datei, nie eine Zahl, die niemand gelesen hat.
  expect(standText({ valueText: '123.456' }, 'm³')).toBe('123.456')
  expect(standText({ valueText: '' }, undefined)).toBe('-')
  // Befund 4 der Durchsicht (#896): Von einem Bild gibt es keinen Text der Datei, nur was die KI gelesen hat.
  expect(standText({ value: 1234.5, valueText: '1.234,5', sourceRead: true }, 'kWh')).toBe('1234,5 kWh (von der KI gelesen: 1.234,5)')
})

test('Ableseliste: die Spalte heißt nach ihrer Herkunft, Text der Datei oder von der KI gelesene Zeile', () => {
  expect(sourceColumnLabel([{ sourceText: 'a' }, {}])).toBe('Text aus der Datei')
  expect(sourceColumnLabel([{ sourceText: 'a', sourceRead: true }])).toBe('Von der KI gelesene Zeile')
  expect(sourceColumnLabel([{ sourceText: 'a' }, { sourceText: 'b', sourceRead: true }])).toBe('Text aus der Datei oder von der KI gelesene Zeile')
})

// Befund 5: Ein Datum aus der Kopfzeile der Liste steht nicht in der Zeile; die Vorschau sagt es, statt es zu verschweigen.
test('Ableseliste: ein Datum, das nicht in der gelesenen Zeile steht, wird genannt', () => {
  expect(dateNotInLine({ dateText: '31.12.2025', sourceText: 'Seite 1: KW-100 31.12.2025 5' })).toBe(false)
  expect(dateNotInLine({ dateText: '31.12.2025', sourceText: 'KW-100 5' })).toBe(true)
  expect(dateNotInLine({ dateText: '31.12.2025' })).toBe(false)
  expect(dateNotInLine({ dateText: '', sourceText: 'KW-100 5' })).toBe(false)
})

test('Schreibweise wählen: beide Lesarten mit ihrem Zeichen, die mit Nachkommastellen zuerst', () => {
  expect(numberOptions({ example: '123.456', german: 123456, technical: 123.456 })).toEqual([
    { value: 'technical', label: '123,456 (Punkt vor den Nachkommastellen)' },
    { value: 'german', label: '123456 (Punkt trennt Tausender)' },
  ])
  expect(numberOptions({ example: '1,234', german: 1.234, technical: 1234 })).toEqual([
    { value: 'german', label: '1,234 (Komma vor den Nachkommastellen)' },
    { value: 'technical', label: '1234 (Komma trennt Tausender)' },
  ])
  expect(numberQuestionHint({ lines: [2, 7], conflict: false })).toBe('Kein anderer Stand der Spalte entscheidet es. Betrifft Zeilen 2, 7; die Wahl gilt für alle Stände dieser Art in der Datei.')
  expect(numberQuestionHint({ lines: [3], conflict: true })).toMatch(/^Die Spalte enthält Stände in beiden Schreibweisen\. Betrifft Zeile 3;/)
})

test('Zwei Tarife (#1023): Summe, beide Stände und der Text der Datei, wenn er anders aussieht', () => {
  expect(standLines({ value: 2100, lowValue: 700, valueText: '1400', lowText: '700' }, 'kWh')).toEqual(['2100 kWh', 'HT 1400, NT 700'])
  expect(standLines({ value: 2100.5, lowValue: 700, valueText: '1.400,5', lowText: '700' }, 'kWh')).toEqual(['2100,5 kWh', 'HT 1400,5, NT 700', 'Datei: HT 1.400,5, NT 700'])
  expect(standLines({ valueText: '1.400', lowText: '700' }, 'kWh')).toEqual(['HT 1.400, NT 700'])
  expect(standLines({ valueText: '', lowText: '700' }, 'kWh')).toEqual(['HT -, NT 700'])
  expect(standLines({ value: 123.456, valueText: '123.456' }, 'm³')).toEqual(['123,456 m³ (Datei: 123.456)'])
})
