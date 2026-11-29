// Ein Eingang für die Belege (#765, Punkt 5): Die Seite Kosten verweist mit einem Satz und einem Knopf auf den Eingang
// der Seite Belege und nennt, was dort für dieses Objekt und diesen Zeitraum ansteht.
import { expect, test } from 'vitest'
import { inboxCounts, inboxReferral, INBOX_DROP_REFUSED, dragCarriesFiles } from './inboxReferral'
import type { QueueEntry } from './evaluationQueue'
import type { AssessmentView } from './types'

const entry = (id: number, status: QueueEntry['status'], extra: Partial<QueueEntry> = {}): QueueEntry =>
  ({ id, fileName: `b${id}.pdf`, status, propertyId: 'p1', year: 2025, period: '2025', data: {}, ...extra })
const open = (id: string, propertyId = 'p1'): AssessmentView =>
  ({ id, propertyId, year: 2025, open: true, lines: [], originalName: `${id}.pdf`, sumWarning: null } as unknown as AssessmentView)

test('ohne Offenes: nur der Weg, keine Zahl', () => {
  const c = inboxCounts([], [], 'p1', '2025')
  expect(c).toEqual({ busy: 0, review: 0 })
  const r = inboxReferral(c)
  expect(r.text).toContain('Eingang der Seite Belege')
  expect(r.status).toBeNull()
})

test('wartende und laufende Einträge zählen als „wird ausgewertet“, nur die dieses Objekts und Zeitraums', () => {
  const queue = [entry(1, 'wartend'), entry(2, 'läuft'), entry(3, 'läuft', { propertyId: 'p2' }), entry(4, 'wartend', { period: '2024' }), entry(5, 'übernommen')]
  expect(inboxCounts(queue, [], 'p1', '2025')).toEqual({ busy: 2, review: 0 })
})

test('offene Auswertungen des Objekts und erkannte Zählerstände sind zu prüfen, eine Auswertung zählt nur einmal', () => {
  const v = open('a1')
  const queue = [
    entry(1, 'fertig', { result: { kind: 'rechnung', assessment: v } as unknown as QueueEntry['result'] }),
    entry(2, 'fertig', { result: { kind: 'zaehler' } as unknown as QueueEntry['result'] }),
  ]
  expect(inboxCounts(queue, [v, open('a2'), open('x', 'p2')], 'p1', '2025')).toEqual({ busy: 0, review: 3 })
})

test('ein gespeicherter, nicht ausgewerteter Beleg ist zu prüfen; Fehler, Abgebrochenes und Abgelegtes nicht', () => {
  const queue = [entry(1, 'gespeichert'), entry(2, 'fehler'), entry(3, 'abgebrochen'), entry(4, 'abgelegt')]
  expect(inboxCounts(queue, [], 'p1', '2025')).toEqual({ busy: 0, review: 1 })
})

test('der Satz nennt beide Zahlen in Worten mit Einzahl und Mehrzahl', () => {
  expect(inboxReferral({ busy: 1, review: 0 }).status).toBe('Im Eingang: 1 Beleg wird ausgewertet.')
  expect(inboxReferral({ busy: 0, review: 2 }).status).toBe('Im Eingang: 2 Belege sind zu prüfen.')
  expect(inboxReferral({ busy: 2, review: 1 }).status).toBe('Im Eingang: 2 Belege werden ausgewertet, 1 Beleg ist zu prüfen.')
})

test('der Satz sagt, was mit einer hierher gezogenen Datei geschieht, und siezt', () => {
  const { text } = inboxReferral({ busy: 0, review: 0 })
  expect(text).toMatch(/ziehen/i)
  expect(text).toMatch(/Sie /)
  expect(text).not.toMatch(/—/)
})

test('abgelehnter Wechsel: ein Satz statt stillen Verwerfens', () => {
  expect(INBOX_DROP_REFUSED).toMatch(/nicht abgelegt/)
  expect(INBOX_DROP_REFUSED).toMatch(/erneut/)
})

test('nur ein Ziehen mit Dateien zählt, kein gezogener Text', () => {
  expect(dragCarriesFiles({ types: ['Files'] })).toBe(true)
  expect(dragCarriesFiles({ types: ['text/plain'] })).toBe(false)
  expect(dragCarriesFiles(null)).toBe(false)
})
