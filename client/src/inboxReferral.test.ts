// Ein Eingang für die Belege (#765, Punkt 5): Die Seite Kosten verweist mit einem Satz und einem Knopf auf den Eingang
// der Seite Belege und nennt, was dort für dieses Objekt und diesen Zeitraum ansteht.
import { expect, test } from 'vitest'
import { inboxOpen, inboxReferral, INBOX_DROP_REFUSED, dragCarriesFiles } from './inboxReferral'
import type { ReceiptCard } from './receipts'
import type { QueueEntry } from './evaluationQueue'
import type { AssessmentView } from './types'

const entry = (id: number, status: QueueEntry['status'], extra: Partial<QueueEntry> = {}): QueueEntry =>
  ({ id, fileName: `b${id}.pdf`, status, propertyId: 'p1', year: 2025, period: '2025', data: {}, ...extra })
const open = (id: string, propertyId = 'p1'): AssessmentView =>
  ({ id, propertyId, year: 2025, open: true, lines: [], originalName: `${id}.pdf`, sumWarning: null } as unknown as AssessmentView)

const card = (file: string, over: Partial<ReceiptCard['upload']> = {}): ReceiptCard => ({
  upload: { file, size: 1, mtime: '', originalName: file, mimeType: 'application/pdf', uploadedAt: '', sha256: file, propertyId: 'p1', year: 2025, invoiceDate: null, kind: 'receipt', ...over },
  items: [], vendor: null, amountCents: 0, propertyIds: [],
} as unknown as ReceiptCard)
const FILTER = { propertyId: 'all' as const, year: 2025 }
const counts = (queue: QueueEntry[], open: AssessmentView[] = [], cards: ReceiptCard[] = []) => inboxOpen({ queue, open, cards, filter: FILTER, propertyId: 'p1', period: '2025' })

test('ohne Offenes: nur der Weg, keine Zahl', () => {
  const c = counts([])
  expect(c).toEqual({ busy: 0, total: 0 })
  const r = inboxReferral(c, true)
  expect(r.text).toContain('Eingang der Seite Belege')
  expect(r.status).toBeNull()
})

test('wartende und laufende Einträge zählen als „in der Auswertung“, nur die dieses Objekts und Zeitraums', () => {
  const queue = [entry(1, 'wartend'), entry(2, 'läuft'), entry(3, 'läuft', { propertyId: 'p2' }), entry(4, 'wartend', { period: '2024' }), entry(5, 'übernommen')]
  expect(counts(queue)).toEqual({ busy: 2, total: 2 })
})

test('dieselbe Zahl wie der Reiter „Eingang“: offene Auswertungen, Zählerstände, Fehler, Belege ohne Position', () => {
  const v = open('a1')
  const queue = [
    entry(1, 'fertig', { result: { kind: 'rechnung', assessment: v } as unknown as QueueEntry['result'] }),
    entry(2, 'fertig', { result: { kind: 'zaehler' } as unknown as QueueEntry['result'] }),
    entry(3, 'fehler'),
  ]
  // a1 aus Schlange und Server zählt einmal; a2 dazu; der Zählerstand, der Fehler; zwei Belege ohne Position
  expect(counts(queue, [v, open('a2'), open('x', 'p2')], [card('b1.pdf'), card('b2.pdf', { propertyId: null, year: null })])).toEqual({ busy: 0, total: 6 })
})

test('ein gespeicherter, nicht ausgewerteter Beleg zählt einmal, als Karte unter „Ohne Position“', () => {
  const kept = entry(1, 'gespeichert', { failure: { file: 'k.pdf', error: 'x', kept: true } as unknown as QueueEntry['failure'] })
  expect(counts([kept], [], [card('k.pdf')]).total).toBe(1)
  // Abgelegtes zählt nicht
  expect(counts([entry(2, 'abgelegt')]).total).toBe(0)
})

test('der Satz nennt die Zahl wie der Reiter und, was davon läuft', () => {
  expect(inboxReferral({ busy: 1, total: 1 }, true).status).toBe('Im Eingang ist 1 Eintrag offen, davon 1 in der Auswertung.')
  expect(inboxReferral({ busy: 0, total: 3 }, true).status).toBe('Im Eingang sind 3 Einträge offen.')
})

test('ohne Zeigegerät (Handy) kein Satz über das Ziehen', () => {
  expect(inboxReferral({ busy: 0, total: 0 }, false).text).not.toMatch(/ziehen/i)
})

test('der Satz sagt, was mit einer hierher gezogenen Datei geschieht, und siezt', () => {
  const { text } = inboxReferral({ busy: 0, total: 0 }, true)
  expect(text).toMatch(/ziehen/i)
  expect(text).toMatch(/Sie /)
  expect(text).not.toMatch(/—/)
})

test('abgelehnter Wechsel: ein Satz statt stillen Verwerfens', () => {
  expect(INBOX_DROP_REFUSED).toMatch(/nicht abgelegt/)
  expect(INBOX_DROP_REFUSED).toMatch(/erneut/)
  // Der Satz steht auch nach „Beleg auswählen …“ da: Er nennt deshalb kein Ziehen
  expect(INBOX_DROP_REFUSED).not.toMatch(/zieh/i)
})

test('nur ein Ziehen mit Dateien zählt, kein gezogener Text', () => {
  expect(dragCarriesFiles({ types: ['Files'] })).toBe(true)
  expect(dragCarriesFiles({ types: ['text/plain'] })).toBe(false)
  expect(dragCarriesFiles(null)).toBe(false)
})
