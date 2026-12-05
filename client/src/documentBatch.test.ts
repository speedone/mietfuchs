// Mehrere Dateien auf einmal ablegen und das Datum aus dem Kontext (Praxisrunde B zu #802, #801). Ohne DOM.
import { describe, expect, test } from 'vitest'
import { emptyDocumentForm, withKind } from './documentForm'
import { batchOutcomeText, contextDateOf, dateFromFileName, documentBatch, withFiles } from './documentBatch'

const today = '2026-12-05'
const file = (name: string, type = '') => ({ name, type })

describe('Datum aus dem Dateinamen', () => {
  test('ISO-Datum und JJJJMMTT, nur ein gültiger Tag und nicht in der Zukunft', () => {
    expect(dateFromFileName('Protokoll_2026-03-15.pdf', today)).toBe('2026-03-15')
    expect(dateFromFileName('IMG_20260618_101500.jpg', today)).toBe('2026-06-18')
    expect(dateFromFileName('Scan 2026_02_01.pdf', today)).toBe('2026-02-01')
    expect(dateFromFileName('Foto.jpg', today)).toBeNull()
    expect(dateFromFileName('2026-13-40.pdf', today)).toBeNull()
    expect(dateFromFileName('Termin 2027-01-10.pdf', today)).toBeNull()
    // Zwei verschiedene Tage: nicht eindeutig
    expect(dateFromFileName('Vertrag 2020-01-01 bis 2025-12-31.pdf', today)).toBeNull()
    // Derselbe Tag zweimal ist eindeutig
    expect(dateFromFileName('2026-03-15_Bericht_20260315.pdf', today)).toBe('2026-03-15')
    // Eine lange Ziffernfolge ist keine Datumsangabe
    expect(dateFromFileName('Rechnung 1202603151.pdf', today)).toBeNull()
  })
})

describe('Datum aus dem Kontext', () => {
  const works = [{ id: 'w1', doneOn: '2026-06-18' }]
  const damages = [{ id: 's1', noticedOn: '2026-06-10' }]
  test('Arbeit: ihr Tag; Schaden: bemerkt am; sonst keines', () => {
    expect(contextDateOf('w:w1', { works, damages })).toBe('2026-06-18')
    expect(contextDateOf('d:s1', { works, damages })).toBe('2026-06-10')
    expect(contextDateOf('t:t1', { works, damages })).toBeNull()
    expect(contextDateOf('w:weg', { works, damages })).toBeNull()
  })

  test('der Kontext geht dem Dateinamen vor, der Dateiname dem heutigen Tag', () => {
    const atWork = emptyDocumentForm(today, '', '2026-06-18')
    expect(atWork.date).toBe('2026-06-18')
    expect(withFiles(atWork, [file('IMG_20260620.jpg', 'image/jpeg')], today).date).toBe('2026-06-18')
    const plain = emptyDocumentForm(today)
    expect(withFiles(plain, [file('Protokoll_2026-03-15.pdf')], today).date).toBe('2026-03-15')
    expect(withFiles(plain, [file('Protokoll.pdf')], today).date).toBe(today)
    // Ein selbst gesetztes Datum bleibt
    expect(withFiles({ ...plain, date: '2026-01-02', dateTouched: true }, [file('Protokoll_2026-03-15.pdf')], today).date).toBe('2026-01-02')
  })
})

describe('Mehrere Dateien', () => {
  test('je Datei ein Rumpf mit gemeinsamer Art, Titel und Datum je Datei', () => {
    const files = [file('Bad_20260610.jpg', 'image/jpeg'), file('Decke.jpg', 'image/jpeg'), file('Flur.png', 'image/png')]
    const form = withFiles(emptyDocumentForm(today, 'foto', '2026-06-10'), files, today)
    const result = documentBatch(form, files, today)
    if ('problems' in result) return expect.fail(JSON.stringify(result.problems))
    expect(result.bodies.map((b) => [b.name, b.body.kind, b.body.title, b.body.date])).toEqual([
      ['Bad_20260610.jpg', 'foto', 'Bad 20260610', '2026-06-10'],
      ['Decke.jpg', 'foto', 'Decke', '2026-06-10'],
      ['Flur.png', 'foto', 'Flur', '2026-06-10'],
    ])
  })

  test('ohne Kontext nimmt jede Datei das Datum aus ihrem Namen, sonst das des Formulars', () => {
    const files = [file('Bericht_2026-03-15.pdf'), file('Anlage.pdf')]
    const form = withKind(withFiles(emptyDocumentForm(today), files, today), 'pruefnachweis')
    const result = documentBatch(form, files, today)
    if ('problems' in result) return expect.fail(JSON.stringify(result.problems))
    expect(result.bodies.map((b) => b.body.date)).toEqual(['2026-03-15', today])
  })

  test('in einer gemischten Auswahl bleiben Bilder Fotos, die Art gilt den übrigen Dateien', () => {
    const files = [file('Riss.jpg', 'image/jpeg'), file('Gutachten.pdf', 'application/pdf')]
    // Gemischt und ohne Vorbelegung: Die Art ist für die übrigen Dateien zu wählen.
    const mixed = withFiles(emptyDocumentForm(today), files, today)
    expect(mixed.kind).toBe('')
    expect('problems' in documentBatch(mixed, files, today)).toBe(true)
    const chosen = documentBatch(withKind(mixed, 'versicherung'), files, today)
    if ('problems' in chosen) return expect.fail('Problem')
    expect(chosen.bodies.map((b) => b.body.kind)).toEqual(['foto', 'versicherung'])
    // Am Schaden ist „Foto“ vorbelegt; ein Gutachten dazu wird kein Foto, seine Art ist zu wählen.
    expect(withFiles(emptyDocumentForm(today, 'foto'), files, today).kind).toBe('')
    // Nur Bilder: Foto, auch ohne Vorbelegung; selbst gewählt gilt die Art für alle Bilder.
    const images = [file('a.jpg', 'image/jpeg'), file('b.heic')]
    expect(withFiles(emptyDocumentForm(today), images, today).kind).toBe('foto')
    const protocol = documentBatch(withKind(withFiles(emptyDocumentForm(today), images, today), 'uebergabeprotokoll'), images, today)
    if ('problems' in protocol) return expect.fail('Problem')
    expect(protocol.bodies.map((b) => b.body.kind)).toEqual(['uebergabeprotokoll', 'uebergabeprotokoll'])
  })

  test('ein Haken fürs Steuer-ZIP folgt der Art je Datei, ein gesetzter gilt für alle', () => {
    const files = [file('Riss.jpg', 'image/jpeg'), file('Vertrag.pdf')]
    const form = withFiles(emptyDocumentForm(today, 'mietvertrag'), files, today)
    const result = documentBatch(form, files, today)
    if ('problems' in result) return expect.fail('Problem')
    expect(result.bodies.map((b) => [b.body.kind, b.body.inTaxZip])).toEqual([['foto', 'false'], ['mietvertrag', 'true']])
  })

  test('eine Datei behält den eingegebenen Titel; ohne Datei ist es ein Fehler', () => {
    const one = [file('a.pdf')]
    const form = { ...withFiles(emptyDocumentForm(today, 'schreiben'), one, today), title: 'Brief', titleTouched: true }
    const result = documentBatch(form, one, today)
    if ('problems' in result) return expect.fail('Problem')
    expect(result.bodies[0]?.body.title).toBe('Brief')
    expect(documentBatch(emptyDocumentForm(today, 'schreiben'), [], today)).toMatchObject({ problems: [{ field: 'file' }] })
  })

  test('das Ergebnis in einem Satz, jeder Fehler mit seiner Datei', () => {
    expect(batchOutcomeText(3, [])).toBe('3 Dokumente abgelegt.')
    expect(batchOutcomeText(1, [])).toBe('Dokument abgelegt.')
    expect(batchOutcomeText(2, [{ name: 'c.pdf', error: 'Die Datei ist größer als 25 MB.' }]))
      .toBe('2 von 3 Dateien abgelegt. Nicht abgelegt: „c.pdf“ (Die Datei ist größer als 25 MB.) Diese Dateien bleiben ausgewählt; Sie können es erneut versuchen.')
  })
})
