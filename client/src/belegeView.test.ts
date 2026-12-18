// @vitest-environment jsdom
// Entscheidungslogik des Eingangs (#490, seit #802 eigene Seite): Ablage, „Ohne Position“, Zeile für anderswo
// Offenes, Ort eines Treffers der Suche.
import { afterEach, expect, test, vi } from 'vitest'
import { aiMode, discardQuestion, elsewhereGroups, hitPlace, receiptPeriodKey, RECEIPT_ACCEPT, SKIPPED_FILES, splitFiles, splitForStore, withoutPosition, isBankFileError, skippedText, BANK_FILE_TEXT } from './belegeView'
import { receiptCards, type ReceiptUpload } from './receipts'
import type { QueueEntry } from './evaluationQueue'
import type { CostItem } from './types'
import { CALENDAR_RULES as calendarRules, calendarPeriod, periodKey, periodOfKey } from '../../shared/period.ts'

const up = (file: string, over: Partial<ReceiptUpload> = {}): ReceiptUpload => ({
  file, size: 1, mtime: '2026-01-01T00:00:00.000Z', originalName: file, mimeType: 'application/pdf', uploadedAt: '2026-01-01T00:00:00.000Z',
  sha256: file, propertyId: null, year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: null, ...over,
})
const entry = (id: number, over: Partial<QueueEntry>): QueueEntry => ({ id, fileName: `f${id}`, status: 'wartend', year: 2025, data: {}, ...over })

afterEach(() => {
  sessionStorage.clear()
  vi.restoreAllMocks()
})

test('Ablage: nur PDF und Bilder, die übrigen werden gezählt und mit einem Satz genannt', () => {
  const files = [new File(['x'], 'a.pdf', { type: 'application/pdf' }), new File(['x'], 'b.jpg', { type: 'image/jpeg' }), new File(['x'], 'c.docx', { type: 'application/msword' })]
  const { ok, skipped } = splitFiles(files)
  expect(ok.map((f) => f.name)).toEqual(['a.pdf', 'b.jpg'])
  expect(skipped).toBe(1)
  expect(SKIPPED_FILES).toMatch(/übergangen/)
})

test('Ablage: eine XML-Datei kommt mit (E-Rechnung, #189); ob sie eine ist, prüft der Server', () => {
  const files = [new File(['x'], 'x.xml', { type: 'text/xml' }), new File(['x'], 'y.xml', { type: 'application/xml' }), new File(['x'], 'Z.XML', { type: '' }), new File(['x'], 'g.svg', { type: 'image/svg+xml' })]
  const { ok, skipped } = splitFiles(files)
  expect(ok.map((f) => f.name)).toEqual(['x.xml', 'y.xml', 'Z.XML'])
  expect(skipped).toBe(1)
  expect(SKIPPED_FILES).toMatch(/E-Rechnungen/)
  // Nur mit Endung .xml, wie der Server (Durchsicht): sonst stünde eine Ablehnung statt „übergangen“
  expect(splitFiles([new File(['x'], 'a.txt', { type: 'text/xml' })]).skipped).toBe(1)
  expect(RECEIPT_ACCEPT).toMatch(/\.xml/)
})

test('Ablage: nur „nicht erreichbar“ ohne laufende Auswertung heißt ohne KI; ein Dienst im Internet wird nicht gefragt', () => {
  expect(aiMode(null, false)).toBe('ki')
  expect(aiMode({ ok: true }, false)).toBe('ki')
  expect(aiMode({ ok: false, reason: 'unreachable' }, false)).toBe('ohne')
  expect(aiMode({ ok: false, reason: 'timeout' }, false)).toBe('ki')
  expect(aiMode({ ok: false, reason: 'key' }, false)).toBe('ki')
  expect(aiMode({ ok: false }, false)).toBe('ki')
  expect(aiMode({ ok: false, reason: 'unreachable' }, false, true)).toBe('ki')
  expect(aiMode({ ok: false, reason: 'unreachable' }, true)).toBe('ki')
})

test('„Ohne Position“ lässt aus, was ausgewertet wird oder unter „Zu prüfen“ steht, und nennt Gespeichertes', () => {
  const cards = receiptCards([
    up('1_frei.pdf'),
    up('2_laeuft.pdf'),
    up('3_offen.pdf', { assessment: { id: 'a3', propertyId: 'p1', open: true } }),
    up('4_offen-anderswo.pdf', { assessment: { id: 'a4', propertyId: null, open: true } }),
    up('5_gescheitert.pdf'),
  ], [])
  const queue = [
    entry(1, { status: 'läuft', file: '2_laeuft.pdf' }),
    entry(2, { status: 'gespeichert', file: '5_gescheitert.pdf', failure: { reason: 'unreachable', file: '5_gescheitert.pdf', error: '' } as QueueEntry['failure'] }),
  ]
  const { cards: shown, kept } = withoutPosition(cards, queue, new Set(['a3']))
  expect(shown.map((c) => c.upload.file)).toEqual(['1_frei.pdf', '4_offen-anderswo.pdf', '5_gescheitert.pdf'])
  expect(kept.get('5_gescheitert.pdf')?.id).toBe(2)
})

test('Belege für ein anderes Objekt oder Jahr: je Ziel ihre Zahl; ohne Zuordnung zählt nicht', () => {
  const item: CostItem = { id: 'x', propertyId: 'p1', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'GS', amountCents: 1, key: 'area', invoiceFile: '9_gebucht.pdf' }
  const cards = receiptCards([
    up('1_hier.pdf', { propertyId: 'p1', year: 2025 }),
    up('2_ohne.pdf'),
    up('3_p2.pdf', { propertyId: 'p2', year: 2025 }),
    up('4_p2.pdf', { propertyId: 'p2', year: 2025 }),
    up('5_vorjahr.pdf', { propertyId: 'p1', year: 2024 }),
    up('6_vorjahr-ohne-objekt.pdf', { year: 2024 }),
    up('7_foto.jpg', { propertyId: 'p2', kind: 'meterPhoto' }),
    up('9_gebucht.pdf', { propertyId: 'p2' }),
  ], [item])
  expect(elsewhereGroups(cards, { propertyId: 'p1', year: 2025 })).toEqual([
    { propertyId: 'p2', year: null, period: null, count: 2 },
    { propertyId: null, year: 2024, period: null, count: 2 },
  ])
  expect(elsewhereGroups(cards, { propertyId: 'all', year: 'all' })).toEqual([])
})

test('Suche: ein Treffer nennt Objekt und Jahr, ein Beleg ohne Position, wem er zugedacht ist', () => {
  const items: CostItem[] = [
    { id: 'a', propertyId: 'p1', period: calendarPeriod(2024), category: 'Grundsteuer', description: 'GS', amountCents: 1, key: 'area', invoiceFile: '1_gs.pdf' },
  ]
  const [linked, free, loose] = receiptCards([up('1_gs.pdf'), up('2_frei.pdf', { propertyId: 'p2', year: 2025 }), up('3_lose.pdf')], items)
  const name = (id: string) => ({ p1: 'Lindenstraße', p2: 'Ahornweg' }[id] ?? '?')
  expect(linked && hitPlace(linked, name, true)).toBe('Lindenstraße · 2024')
  expect(free && hitPlace(free, name, true)).toBe('Ahornweg · 2025')
  expect(loose && hitPlace(loose, name, true)).toBe('ohne Objekt · ohne Jahr')
  expect(linked && hitPlace(linked, name, false)).toBe('2024')
})

// Durchsicht (Kann): Ein Beleg eines anderen Jahres, dessen offene Auswertung schon unter „Zu prüfen“ steht, zählt in der
// Zeile „Ohne Position an anderer Stelle“ nicht noch einmal.
test('anderswo: ein Beleg mit gezeigter Auswertung zählt nicht', () => {
  const cards = receiptCards([
    up('1_vorjahr.pdf', { propertyId: 'p1', year: 2024, assessment: { id: 'a1', propertyId: 'p1', open: true } }),
    up('2_vorjahr.pdf', { propertyId: 'p1', year: 2024 }),
  ], [])
  expect(elsewhereGroups(cards, { propertyId: 'p1', year: 2025 }, new Set(['a1']))).toEqual([{ propertyId: null, year: 2024, period: null, count: 1 }])
})

test('ohne KI: E-Rechnungen werden ausgewertet, alles andere nur abgelegt (#189)', async () => {
  const zugferd = new File(['%PDF'], 'zugferd.pdf', { type: 'application/pdf' })
  const plain = new File(['%PDF'], 'scan.pdf', { type: 'application/pdf' })
  const photo = new File(['JPEG'], 'foto.jpg', { type: 'image/jpeg' })
  const split = await splitForStore([zugferd, plain, photo], async (f) => f === zugferd)
  expect(split.evaluate.map((f) => f.name)).toEqual(['zugferd.pdf'])
  expect(split.store.map((f) => f.name)).toEqual(['scan.pdf', 'foto.jpg'])
})

test('Zuordnen statt Buchen: die Rückfrage nennt, woher die Vorschläge kommen (#189)', () => {
  expect(discardQuestion('ki')).toEqual({ title: 'Vorschläge der KI verwerfen?', message: 'Die Vorschläge der KI zu diesem Beleg werden verworfen; der Beleg kommt an die gewählte Position.' })
  expect(discardQuestion('e-rechnung')).toEqual({ title: 'Vorschläge aus der E-Rechnung verwerfen?', message: 'Die Vorschläge aus der E-Rechnung zu diesem Beleg werden verworfen; der Beleg kommt an die gewählte Position.' })
})

test('Kontoauszug (#188): die Ablehnung des Servers wird erkannt, andere Fehler nicht', () => {
  expect(isBankFileError('Das ist ein Kontoauszug. Kontoauszüge lesen Sie im Mietkonto im Reiter „Kontoauszug“ ein.')).toBe(true)
  expect(isBankFileError('Die Datei ist zu groß.')).toBe(false)
  expect(isBankFileError(undefined)).toBe(false)
})

test('Durchsicht Teil 3, W5: übergangene Dateien eines Kontoauszugs bekommen den Satz zum Reiter „Kontoauszug“', () => {
  const file = (name: string, type = '') => new File(['x'], name, { type })
  expect(skippedText([file('rechnung.pdf', 'application/pdf'), file('auszuege.zip', 'application/zip')])).toBe(BANK_FILE_TEXT)
  expect(skippedText([file('umsaetze.sta')])).toBe(BANK_FILE_TEXT)
  expect(skippedText([file('liste.docx')])).toBe(SKIPPED_FILES)
  expect(skippedText([file('rechnung.pdf', 'application/pdf')])).toBe('')
})

// Durchsicht S2 (#985): „Von Hand erfassen“ springt in den Zeitraum, in dem das Rechnungsdatum liegt, sonst in den der
// Seite. Das Jahr am Beleg ist nach einer Auswertung das Kalenderjahr des Rechnungsdatums; der Zeitraum, der in ihm
// beginnt, war bei Juli bis Juni der falsche (Rechnung 15.03.2026 unter 2026/2027 statt 2025/2026).
test('Von Hand erfassen (#985, Durchsicht S2): Zeitraum mit dem Rechnungsdatum, sonst der der Seite', () => {
  const juli = { startMonth: 7, changes: [] }
  const seite = periodOfKey(juli, periodKey('2025-07')) ?? expect.fail('kein Zeitraum')
  expect(receiptPeriodKey(juli, { year: 2026, invoiceDate: '2026-03-15' }, seite)).toBe('2025-07')
  expect(receiptPeriodKey(juli, { year: 2026, invoiceDate: '2026-03-15' }, null)).toBe('2025-07')
  const spaeter = periodOfKey(juli, periodKey('2026-07')) ?? expect.fail('kein Zeitraum')
  expect(receiptPeriodKey(juli, { year: 2026, invoiceDate: '2026-03-15' }, spaeter)).toBe('2025-07') // auch wenn die Seite im Jahr des Belegs beginnt
  // Ohne Rechnungsdatum: der Zeitraum der Seite, wenn er das Jahr des Belegs berührt, sonst der, der im Jahr beginnt.
  expect(receiptPeriodKey(juli, { year: 2026, invoiceDate: null }, seite)).toBe('2025-07')
  expect(receiptPeriodKey(juli, { year: 2028, invoiceDate: null }, seite)).toBe('2028-07')
  expect(receiptPeriodKey(juli, { year: null, invoiceDate: null }, seite)).toBe('2025-07')
  expect(receiptPeriodKey(juli, { year: null, invoiceDate: null }, null)).toBeNull()
  // Ein von Hand geändertes Jahr gewinnt gegen das Datum, wie in der Belegbuchung (`invoiceDayOfAssessment`).
  expect(receiptPeriodKey(juli, { year: 2025, invoiceDate: '2026-03-15' }, null)).toBe('2025-07')
  expect(receiptPeriodKey(juli, { year: 2024, invoiceDate: '2026-03-15' }, null)).toBe('2024-07')
  // Kalenderobjekt wie bisher.
  expect(receiptPeriodKey(calendarRules, { year: 2026, invoiceDate: '2026-03-15' }, null)).toBe('2026-01')
})
