// Um Mitternacht (#1231): Fristen und Tage nach der Ortszeit, nicht nach UTC.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { daysUntil } from './cockpitChecklist'
import { standTitle } from './closedStand'
import { deadlineView, historyView } from './settlementHistory'
import { standText } from './tenantOverviewView'
import { fmtDay } from './components/ReceiptParts'
import { newPaymentDate } from './ledgerView'
import { localDay } from '../../shared/today.ts'

beforeEach(() => { vi.stubEnv('TZ', 'Europe/Berlin') })
afterEach(() => { vi.unstubAllEnvs() })

test.each([
  ['2026-12-30T22:30:00Z', 1], ['2026-12-30T23:30:00Z', 0], ['2026-12-31T09:00:00Z', 0], ['2026-12-31T22:30:00Z', 0], ['2026-12-31T23:30:00Z', -1], ['2027-01-01T09:00:00Z', -1],
])('Abrechnungsfrist 31.12. um %s: %i Tage', (iso, days) => {
  const now = new Date(iso)
  expect(daysUntil('2026-12-31', localDay(now))).toBe(days)
  const text = deadlineView('2025', '2026-12-31', null, [], now, '2025-12-31').text
  expect(text).toMatch(days < 0 ? /ist am 31\.12\.2026 abgelaufen/ : days === 0 ? /heute ist der letzte Tag\./ : /noch 1 Tag\./)
})

test('Abgeschlossen, hochgeladen: der örtliche Tag des Zeitpunkts', () => {
  const at = '2026-01-01T23:30:00.000Z'
  expect(standTitle('2025', { closedAt: at, sentAt: null })).toMatch(/abgeschlossen am 02\.01\.2026/)
  expect(standText({ kind: 'closed', closedAt: at })).toMatch(/abgeschlossen am 02\.01\.2026/)
  expect(historyView([{ id: 'h', closedAt: at, sentAt: null, reopenedAt: '2026-02-01T23:30:00.000Z', settlement: null }])[0]?.head).toBe('Abgeschlossen am 02.01.2026, nicht versandt, wiedergeöffnet am 02.02.2026')
  expect(fmtDay(at)).toBe('02.01.2026')
})

test('Zahlung vorbelegen: heute nach der Ortszeit', () => {
  expect(newPaymentDate(2027, new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01')
})
