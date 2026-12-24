// Mehrere Belege im Eingang auf einmal (#974): Auswahl, wofür sie taugt, und der Ablauf von „Per KI auswerten“ für die
// Auswahl. Was die Seite daraus zeigt, prüft pages/eingangAuswahl.test.tsx.
import { describe, expect, test } from 'vitest'
import type { ReceiptCard } from './receipts'
import { stopsBatch, type QueueEntry } from './evaluationQueue'
import type { UploadInfo } from './types'
import {
  batchDone, batchProgressText, batchStatus, bulkPlan, deleteQuestion, deleteResultText, keepPresent, skipText, unsavedText,
  selectAllLabel, selectedCountText, selectionState, toggleAll, toggleFile,
} from './inboxSelection'

const up = (file: string, extra: Partial<UploadInfo> & { assessment?: { id: string; open: boolean } } = {}): ReceiptCard => ({
  upload: {
    file, size: 1, mtime: '', originalName: `${file}.pdf`, mimeType: 'application/pdf', uploadedAt: '', sha256: file,
    propertyId: null, year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: null, ...extra,
  } as ReceiptCard['upload'],
  items: [], vendor: null, amountCents: 0, propertyIds: [], years: [],
})

const entry = (id: number, status: QueueEntry['status'], extra: Partial<QueueEntry> = {}): QueueEntry =>
  ({ id, fileName: `b${id}.pdf`, status, year: 2025, data: {}, file: `srv-${id}`, ...extra })

describe('Auswahl', () => {
  test('„alle auswählen“ kennt keinen, einige und alle; ein zweiter Klick auf „alle“ hebt sie auf', () => {
    const files = ['a', 'b', 'c']
    expect(selectionState(new Set(), files)).toBe('none')
    expect(selectionState(new Set(['a']), files)).toBe('some')
    expect(selectionState(new Set(['a', 'b', 'c']), files)).toBe('all')
    expect(selectionState(new Set(), [])).toBe('none')
    expect([...toggleAll(new Set(['a']), files)]).toEqual(['a', 'b', 'c'])
    expect([...toggleAll(new Set(files), files)]).toEqual([])
    expect([...toggleFile(new Set(['a']), 'b')]).toEqual(['a', 'b'])
    expect([...toggleFile(new Set(['a', 'b']), 'a')]).toEqual(['b'])
  })

  test('verschwundene Belege fallen aus der Auswahl; unverändert bleibt es dieselbe Menge', () => {
    const sel = new Set(['a', 'b'])
    expect(keepPresent(sel, ['a', 'b', 'c'])).toBe(sel)
    expect([...keepPresent(sel, ['b', 'c'])]).toEqual(['b'])
  })

  test('Texte: Anzahl mit Wort, „Alle auswählen“ mit Zahl', () => {
    expect(selectedCountText(1)).toBe('1 Beleg ausgewählt')
    expect(selectedCountText(3)).toBe('3 Belege ausgewählt')
    expect(selectAllLabel(30)).toBe('Alle auswählen (30)')
  })
})

describe('Wofür die Auswahl taugt', () => {
  test('ausgewertet wird, was noch keine offene Auswertung hat; „keine Rechnung“ ist kein Zählerfoto', () => {
    const cards = [up('a'), up('b', { assessment: { id: 'x', open: true } }), up('c', { kind: 'meterPhoto' }), up('d')]
    const plan = bulkPlan(cards, new Set(['a', 'b', 'c']))
    expect(plan.chosen.map((u) => u.file)).toEqual(['a', 'b', 'c'])
    expect(plan.evaluate.map((u) => u.file)).toEqual(['a', 'c'])
    expect(plan.document.map((u) => u.file)).toEqual(['a'])
  })

  test('ungespeichertes Objekt oder Jahr: nicht ausgewertet (wie der Knopf am Beleg), und der Satz sagt es', () => {
    const cards = [up('a'), up('b'), up('c', { assessment: { id: 'x', open: true } })]
    const plan = bulkPlan(cards, new Set(['a', 'b', 'c']), new Set(['b', 'c']))
    expect(plan.evaluate.map((u) => u.file)).toEqual(['a'])
    expect(plan.unsaved.map((u) => u.file)).toEqual(['b'])
    // „Ist keine Rechnung“ hängt am Beleg nicht an Objekt und Jahr
    expect(plan.document.map((u) => u.file)).toEqual(['a', 'b'])
    expect(unsavedText(0)).toBe('')
    expect(unsavedText(1)).toBe('1 Beleg hat ungespeicherte Angaben zu Objekt oder Jahr und wurde nicht ausgewertet. Speichern oder verwerfen Sie sie zuerst.')
    expect(unsavedText(2)).toBe('2 Belege haben ungespeicherte Angaben zu Objekt oder Jahr und wurden nicht ausgewertet. Speichern oder verwerfen Sie sie zuerst.')
  })

  test('der Satz zu Übergangenem nennt Zahl und Grund, ohne Übergangenes nichts', () => {
    expect(skipText(0)).toBe('')
    expect(skipText(1)).toBe('1 Beleg ist schon ausgewertet und wird mit „Weiter prüfen“ geprüft; er bleibt außen vor.')
    expect(skipText(2)).toBe('2 Belege sind schon ausgewertet und werden mit „Weiter prüfen“ geprüft; sie bleiben außen vor.')
  })

  test('Löschen fragt einmal und nennt die Zahl', () => {
    expect(deleteQuestion(1)).toEqual({
      title: 'Beleg löschen?',
      message: 'Der ausgewählte Beleg wird aus den Belegen entfernt und in den Papierkorb gelegt. Zurückholen können Sie ihn im Verlauf.',
    })
    expect(deleteQuestion(30)).toEqual({
      title: '30 Belege löschen?',
      message: 'Die 30 ausgewählten Belege werden aus den Belegen entfernt und in den Papierkorb gelegt. Zurückholen können Sie sie im Verlauf mit einem Schritt.',
    })
  })

  test('das Ergebnis des Löschens nennt Gelöschtes und was an einer Position hängt', () => {
    expect(deleteResultText({ deleted: ['a', 'b'], inUse: [], missing: [] }, (f) => f)).toBe('2 Belege gelöscht. Der Verlauf holt sie aus dem Papierkorb zurück.')
    expect(deleteResultText({ deleted: ['a'], inUse: [], missing: [] }, (f) => f)).toBe('Beleg gelöscht. Der Verlauf holt ihn aus dem Papierkorb zurück.')
    expect(deleteResultText({ deleted: ['a'], inUse: ['x'], missing: ['y'] }, (f) => `${f}.pdf`))
      .toBe('Beleg gelöscht. Der Verlauf holt ihn aus dem Papierkorb zurück. Nicht gelöscht, weil er an einer Kostenposition oder einem Darlehen hängt: x.pdf. Nicht mehr vorhanden: y.pdf.')
    expect(deleteResultText({ deleted: [], inUse: ['x', 'z'], missing: [] }, (f) => f))
      .toBe('Nichts gelöscht. Nicht gelöscht, weil sie an einer Kostenposition oder einem Darlehen hängen: x, z.')
  })
})

describe('„Per KI auswerten“ für die Auswahl', () => {
  test('Fortschritt: erledigt ist, was nicht mehr wartet oder läuft, auch ein entfernter Eintrag', () => {
    const entries = [entry(1, 'fertig'), entry(2, 'läuft'), entry(3, 'wartend')]
    const s = batchStatus([1, 2, 3, 4], entries)
    expect([s.total, s.done]).toEqual([4, 2])
    expect(batchDone(s)).toBe(false)
    expect(batchProgressText(s)).toBe('Per KI auswerten: 2 von 4 erledigt')
    expect(batchDone(batchStatus([1, 4], entries))).toBe(true)
    // Nicht mehr in der Schlange (angehalten oder entfernt): nicht ausgewertet, also abgebrochen
    expect(batchStatus([1, 4], entries).cancelled).toBe(1)
  })

  test('Fehler je Beleg werden gesammelt, mit Namen und Grund; abgebrochen ist kein Fehler', () => {
    const failure = { error: 'zu lange', file: 'srv-2', reason: 'timeout' as const, kept: true as const }
    const s = batchStatus([1, 2, 3, 4], [
      entry(1, 'fertig'), entry(2, 'gespeichert', { failure }), entry(3, 'fehler', { error: 'Die Datei ist nicht mehr da.' }), entry(4, 'abgebrochen'),
    ])
    expect(s.failures).toEqual([
      { fileName: 'b2.pdf', text: 'Die Auswertung hat zu lange gedauert.' },
      { fileName: 'b3.pdf', text: 'Die Datei ist nicht mehr da.' },
    ])
    expect(s.cancelled).toBe(1)
    expect(s.stop).toBeNull()
  })

  test('scheitert es an der KI selbst (nicht erreichbar, Schlüssel, Zustimmung), hält der Rest an', () => {
    expect(stopsBatch('unreachable')).toBe(true)
    expect(stopsBatch('consent')).toBe(true)
    expect(stopsBatch('key')).toBe(true)
    expect(stopsBatch('quota')).toBe(true)
    expect(stopsBatch('address')).toBe(true)
    expect(stopsBatch('timeout')).toBe(false)
    expect(stopsBatch('model')).toBe(false)
    expect(stopsBatch('other')).toBe(false)
    const failure = { error: 'x', file: 'srv-1', reason: 'consent' as const, kept: true as const, service: 'api.example.com' }
    const s = batchStatus([1, 2], [entry(1, 'gespeichert', { failure }), entry(2, 'wartend')])
    expect(s.stop).toBe('Die Übermittlung an api.example.com ist noch nicht bestätigt.')
    expect(s.waiting).toEqual([2])
  })

  test('am Ende ein Satz: alles ausgewertet, oder was nicht und warum', () => {
    const ok = batchStatus([1, 2], [entry(1, 'fertig'), entry(2, 'übernommen')])
    expect(batchProgressText(ok)).toBe('Per KI auswerten: 2 Belege ausgewertet. Sie stehen unter „Zu prüfen“.')
    const one = batchStatus([1], [entry(1, 'fertig')])
    expect(batchProgressText(one)).toBe('Per KI auswerten: 1 Beleg ausgewertet. Er steht unter „Zu prüfen“.')
    const mixed = batchStatus([1, 2, 3], [entry(1, 'fertig'), entry(2, 'fehler', { error: 'kaputt' }), entry(3, 'abgebrochen')])
    expect(batchProgressText(mixed)).toBe('Per KI auswerten: 1 von 3 Belegen ausgewertet, 1 nicht ausgewertet, 1 abgebrochen. Nicht ausgewertete und abgebrochene Belege stehen weiter unter „Ohne Position“.')
  })
})
