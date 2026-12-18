// Zeitraum eines Belegs ohne Position (#1029) und Zeiträume der Kandidaten beim Zuordnen (#1030).
import { describe, expect, it } from 'vitest'
import { attachPeriods, inboxPeriodKey, inboxPeriodLabel } from './inboxPeriod'
import { elsewhereGroups } from './belegeView'
import { inboxFilter, inboxFor, inboxOf, receiptCards, type ReceiptUpload } from './receipts'
import type { CostItem, PeriodKey, PeriodRules } from './types'
import { CALENDAR_RULES, periodKey } from '../../shared/period.ts'

const JULY: PeriodRules = { startMonth: 7, changes: [] }
// Januar bis Juli 2026 als Rumpf, ab August 2026 August bis Juli
const RUMPF: PeriodRules = { startMonth: 1, changes: ['2026-08'] }
const k = (s: string): PeriodKey => periodKey(s)

const up = (file: string, over: Partial<ReceiptUpload> = {}): ReceiptUpload => ({
  file, size: 1, mtime: '2026-01-01T00:00:00.000Z', originalName: file, mimeType: 'application/pdf', uploadedAt: '2026-01-01T00:00:00.000Z',
  sha256: file, propertyId: 'p1', year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: null, period: null, ...over,
})
const item = (id: string, period: PeriodKey, over: Partial<CostItem> = {}): CostItem => ({
  id, propertyId: 'p1', period, category: 'Grundsteuer', description: id, amountCents: 100, key: 'area', ...over,
})
const assessed = (period: PeriodKey, periods: PeriodKey[] = [period]) => ({ id: 'a1', propertyId: 'p1', open: true, period, periods })

describe('Zeitraum im Posteingang (#1029)', () => {
  it('Juli bis Juni: ein ausgewerteter Beleg steht im Zeitraum seiner Buchung, nicht unter dem Kalenderjahr der Rechnung', () => {
    // Abgelegt im Zeitraum 2025/2026, Rechnung vom 01.03.2026: das Jahr am Beleg wird 2026
    const u = up('a.pdf', { year: 2026, invoiceDate: '2026-03-01', assessment: assessed(k('2025-07')) })
    expect(inboxPeriodKey(JULY, u)).toBe('2025-07')
  })

  it('Juli bis Juni ohne Auswertung: der Zeitraum mit dem Rechnungsdatum, sonst der, der im Jahr beginnt', () => {
    expect(inboxPeriodKey(JULY, up('a.pdf', { year: 2026, invoiceDate: '2026-03-01' }))).toBe('2025-07')
    expect(inboxPeriodKey(JULY, up('b.pdf', { year: 2026 }))).toBe('2026-07')
    expect(inboxPeriodKey(JULY, up('c.pdf', { year: null }))).toBeNull()
  })

  it('Rumpf: der beim Ablegen gewählte Zeitraum unterscheidet zwei Zeiträume, die im selben Jahr beginnen', () => {
    expect(inboxPeriodKey(RUMPF, up('a.pdf', { year: 2026, period: k('2026-08') }))).toBe('2026-08')
    expect(inboxPeriodKey(RUMPF, up('b.pdf', { year: 2026, period: k('2026-01') }))).toBe('2026-01')
    // Ein Zeitraum, der nicht im Jahr am Beleg beginnt (Jahr von Hand geändert), zählt nicht
    expect(inboxPeriodKey(RUMPF, up('c.pdf', { year: 2027, period: k('2026-08') }))).toBe('2027-08')
    // Ein Schlüssel, den es nach den Regeln nicht gibt (Rhythmus geändert), zählt nicht
    expect(inboxPeriodKey(RUMPF, up('d.pdf', { year: 2026, period: k('2026-03') }))).toBe('2026-01')
  })

  // Durchsicht K2: Ein Zeitraum ohne Objekt (Objekt gelöscht, alter Stand) gilt nach keinen Regeln.
  it('ohne Objekt zählt ein gespeicherter Zeitraum nicht', () => {
    expect(inboxPeriodKey(RUMPF, up('a.pdf', { propertyId: null, year: 2026, period: k('2026-08') }))).toBe('2026-01')
  })

  it('Kalenderobjekt: das Jahr am Beleg', () => {
    expect(inboxPeriodKey(CALENDAR_RULES, up('a.pdf', { year: 2026, invoiceDate: '2026-03-01' }))).toBe('2026-01')
    expect(inboxPeriodKey(CALENDAR_RULES, up('b.pdf', { year: 2025, invoiceDate: '2026-03-01' }))).toBe('2025-01')
  })

  it('Rumpf: jeder Beleg steht nur auf einer der beiden Seiten', () => {
    const cards = receiptCards([
      up('rumpf.pdf', { year: 2026, period: k('2026-01') }),
      up('neu.pdf', { year: 2026, period: k('2026-08') }),
      up('ohne.pdf', { year: null }),
    ], [])
    const first = inboxOf(cards, inboxFilter({ many: true, propertyId: 'p1', year: 2026, key: k('2026-01'), rules: RUMPF }))
    const second = inboxOf(cards, inboxFilter({ many: true, propertyId: 'p1', year: 2026, key: k('2026-08'), rules: RUMPF }))
    expect(first.here.map((c) => c.upload.file)).toEqual(['rumpf.pdf', 'ohne.pdf'])
    expect(second.here.map((c) => c.upload.file)).toEqual(['neu.pdf', 'ohne.pdf'])
  })

  it('Juli bis Juni: Gruppen und Sprung nennen den Zeitraum', () => {
    const cards = receiptCards([
      up('hier.pdf', { year: 2026, invoiceDate: '2026-03-01', assessment: { ...assessed(k('2025-07')), open: false } }),
      up('dort.pdf', { year: 2026, invoiceDate: '2026-09-01' }),
    ], [])
    const filter = inboxFilter({ many: true, propertyId: 'p1', year: 2025, key: k('2025-07'), rules: JULY })
    expect(inboxOf(cards, filter).here.map((c) => c.upload.file)).toEqual(['hier.pdf'])
    expect(elsewhereGroups(cards, filter, new Set(), () => JULY)).toEqual([{ propertyId: null, year: 2026, period: '2026-07', count: 1 }])
  })

  it('Kalenderobjekt: Filter und Gruppen wie bisher nach dem Jahr', () => {
    const filter = inboxFilter({ many: true, propertyId: 'p1', year: 2026, key: k('2026-01'), rules: CALENDAR_RULES })
    expect(filter).toEqual({ propertyId: 'p1', year: 2026, period: null })
    const cards = receiptCards([up('a.pdf', { year: 2026 }), up('b.pdf', { year: 2025 })], [])
    expect(inboxOf(cards, filter).here.map((c) => c.upload.file)).toEqual(['a.pdf'])
    expect(elsewhereGroups(cards, filter, new Set(), () => CALENDAR_RULES)).toEqual([{ propertyId: null, year: 2025, period: null, count: 1 }])
  })

  // Durchsicht M1: Ein Beleg eines anderen Objekts mit eigenem Rhythmus springt in dessen Zeitraum, nicht in den, der im
  // Jahr der Seite beginnt.
  it('anderes Objekt Juli bis Juni: die Gruppe trägt den Zeitraum nach dessen Regeln', () => {
    const rules = (pid: string) => (pid === 'p2' ? JULY : CALENDAR_RULES)
    const cards = receiptCards([up('fremd.pdf', { propertyId: 'p2', year: 2026, invoiceDate: '2026-03-15' })], [])
    const page = inboxFilter({ many: true, propertyId: 'p1', year: 2026, key: k('2026-01'), rules: CALENDAR_RULES })
    expect(elsewhereGroups(cards, page, new Set(), rules)).toEqual([{ propertyId: 'p2', year: 2025, period: '2025-07', count: 1 }])
    // Beide Objekte Juli bis Juni, die Seite zeigt 2026/2027
    const july = inboxFilter({ many: true, propertyId: 'p1', year: 2026, key: k('2026-07'), rules: JULY })
    expect(elsewhereGroups(cards, july, new Set(), () => JULY)).toEqual([{ propertyId: 'p2', year: 2025, period: '2025-07', count: 1 }])
  })

  // Durchsicht S3: Derselbe Zeitraum aus zwei Jahren am Beleg ist eine Zeile, nicht zwei gleiche Knöpfe.
  it('ein Zeitraum, eine Gruppe, auch bei verschiedenen Jahren am Beleg', () => {
    const cards = receiptCards([
      up('a.pdf', { year: 2026, invoiceDate: '2026-09-01' }),
      up('b.pdf', { year: 2027, invoiceDate: '2027-02-01' }),
    ], [])
    const filter = inboxFilter({ many: true, propertyId: 'p1', year: 2025, key: k('2025-07'), rules: JULY })
    expect(elsewhereGroups(cards, filter, new Set(), () => JULY)).toEqual([{ propertyId: null, year: 2026, period: '2026-07', count: 2 }])
  })

  // Durchsicht K3: Der Knopf nennt einen Rumpf wie die Seitenleiste.
  it('Bezeichnung eines Zeitraums nennt den Rumpf', () => {
    expect(inboxPeriodLabel(RUMPF, k('2026-01'))).toMatch(/\(Rumpf\)$/)
    expect(inboxPeriodLabel(RUMPF, k('2026-08'))).not.toMatch(/Rumpf/)
  })
})

describe('Kandidaten beim Zuordnen (#1030)', () => {
  it('Juli bis Juni: Rechnung vom 15.03.2026 bietet Positionen 2025/2026', () => {
    expect(attachPeriods(JULY, up('a.pdf', { year: 2026, invoiceDate: '2026-03-15' }))).toEqual(['2025-07'])
  })

  it('nimmt die Zeiträume der Auswertung (gewählter Zeitraum, geteilter Leistungszeitraum)', () => {
    expect(attachPeriods(JULY, up('a.pdf', { year: 2026, assessment: assessed(k('2025-07'), [k('2025-07'), k('2026-07')]) }))).toEqual(['2025-07', '2026-07'])
  })

  it('Ordner: die Belege des Eingangs für eine Position folgen dem Zeitraum', () => {
    const cards = receiptCards([
      up('passt.pdf', { year: 2026, invoiceDate: '2026-03-15' }),
      up('spaeter.pdf', { year: 2026, invoiceDate: '2026-09-15' }),
      up('ohne.pdf', { year: null }),
    ], [])
    expect(inboxFor(cards, item('i', k('2025-07')), JULY).map((c) => c.upload.file)).toEqual(['passt.pdf', 'ohne.pdf'])
    // Kalenderobjekt wie bisher nach dem Jahr
    expect(inboxFor(cards, item('j', k('2026-01')), CALENDAR_RULES).map((c) => c.upload.file)).toEqual(['passt.pdf', 'spaeter.pdf', 'ohne.pdf'])
  })
})
