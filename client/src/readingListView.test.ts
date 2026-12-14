// Texte und Regeln des Wegs „Aus PDF oder Bild lesen (KI)“ (#896).
import { describe, expect, test } from 'vitest'
import { droppedText, listCsvFile, listCsvName, listResultText, openChoiceCount, skipOpenChoices } from './readingListView'
import { SKIP_METER } from './readingImportView'

describe('Ableseliste: Sätze', () => {
  test('gelesen, weggelassen, nichts gefunden', () => {
    expect(listResultText({ rows: 1, pages: 1, dropped: [] })).toBe('Die KI hat 1 Zählerstand gelesen. Darunter sehen Sie, was mit jedem geschieht; gespeichert ist noch nichts.')
    expect(listResultText({ rows: 120, pages: 3, dropped: [{ page: 2, text: 'x', reason: 'y' }] }))
      .toBe('Die KI hat auf 3 Seiten 120 Zählerstände gelesen. Darunter sehen Sie, was mit jedem geschieht; gespeichert ist noch nichts. 1 gelesene Zeile hat Mietfuchs weggelassen, weil sie nicht zum Text der Datei passt; tragen Sie den Stand bei Bedarf von Hand ein.')
    expect(listResultText({ rows: 0, pages: 2, dropped: [] })).toBe('Die KI hat auf 2 Seiten keine Zählerstände gefunden.')
  })

  // Nachprüfung E: Ein gekürzter Text einer Seite wird genannt, denn Zeilen am Ende können fehlen.
  test('gekürzter Text einer Seite wird genannt', () => {
    expect(listResultText({ rows: 3, pages: 1, dropped: [], shortened: [1] }))
      .toBe('Die KI hat 3 Zählerstände gelesen. Darunter sehen Sie, was mit jedem geschieht; gespeichert ist noch nichts. Der Text der Liste war zu lang und wurde gekürzt gelesen; Zeilen am Ende können fehlen. Bitte prüfen Sie, ob jeder Zähler dabei ist, oder teilen Sie die Datei auf.')
    expect(listResultText({ rows: 3, pages: 4, dropped: [], shortened: [2, 4] }))
      .toContain('Der Text der Seiten 2 und 4 war zu lang und wurde gekürzt gelesen; Zeilen am Ende dieser Seiten können fehlen.')
    expect(listResultText({ rows: 3, pages: 4, dropped: [], shortened: [3] }))
      .toContain('Der Text der Seite 3 war zu lang und wurde gekürzt gelesen; Zeilen am Ende dieser Seite können fehlen.')
    expect(listResultText({ rows: 3, pages: 4, dropped: [], shortened: [] })).not.toContain('gekürzt')
  })

  test('weggelassene Zeile mit Seite nur bei mehreren Seiten', () => {
    const d = { page: 2, text: 'KW-200 31.12.2025 12', reason: 'Der gelesene Stand 999 steht nicht in der gelesenen Zeile.' }
    expect(droppedText(d, 3)).toBe('Seite 2: „KW-200 31.12.2025 12“: Der gelesene Stand 999 steht nicht in der gelesenen Zeile.')
    expect(droppedText(d, 1)).toBe('„KW-200 31.12.2025 12“: Der gelesene Stand 999 steht nicht in der gelesenen Zeile.')
  })
})

describe('Ableseliste: Datei und Auswahl', () => {
  test('die gelesene Liste heißt nach der Quelle', async () => {
    expect(listCsvName('Ablesung 2025.pdf')).toBe('Ablesung 2025-gelesen.csv')
    expect(listCsvName('.pdf')).toBe('ableseliste-gelesen.csv')
    const file = listCsvFile({ csv: 'Zählernummer;Datum;Stand\n' }, 'liste.jpg')
    expect(file.name).toBe('liste-gelesen.csv')
    expect(await file.text()).toBe('Zählernummer;Datum;Stand\n')
  })

  test('übrige Zähler nicht einlesen lässt getroffene Wahl stehen', () => {
    const choices = [{ key: 'a' }, { key: 'b' }, { key: 'c' }]
    expect(openChoiceCount(choices, { a: 'm1' })).toBe(2)
    expect(skipOpenChoices(choices, { a: 'm1' })).toEqual({ a: 'm1', b: SKIP_METER, c: SKIP_METER })
  })
})
