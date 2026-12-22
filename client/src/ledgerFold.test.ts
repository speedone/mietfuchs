// @vitest-environment jsdom
// Mietkonto je Mieter einklappbar (#765, Punkt 9): Wer etwas tun muss, sieht die Karte offen; die übrigen zeigen
// zugeklappt eine Zeile mit Soll, gezahlt und Stand. Die Wahl gilt je Sitzung, Sprünge öffnen ihr Ziel.
import { beforeEach, expect, test } from 'vitest'
import type { RentLedgerRow, RentMonth } from './types'
import { rowStanding } from './ledgerView'
import { arrearsList, foldKey, foldSummary, isFolded, needsAttention, readFold, toggleAll, writeFold } from './ledgerFold'

const month = (m: number, soll: number, status: RentMonth['status'] = 'paid'): RentMonth => ({
  month: m, baseRentCents: soll, prepaymentCents: 0, flatRateCents: 0, sollCents: soll, paidCents: status === 'paid' ? soll : 0, status,
  openPrepaymentCents: 0, openRentCents: status === 'paid' ? 0 : soll,
})
const row = (patch: Partial<RentLedgerRow> = {}): RentLedgerRow => ({
  tenancyId: 't1', tenantName: 'Becker', unitName: 'EG',
  months: Array.from({ length: 12 }, (_, i) => month(i + 1, 93000)),
  sollYearCents: 1116000, baseRentYearCents: 780000, prepaymentYearCents: 336000, flatRateYearCents: 0,
  paidYearCents: 1116000, settlementYearCents: 0, balanceCents: 0, dueSollCents: 1116000, arrearsCents: 0, openMonths: 0,
  notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0, ...patch,
})
const plain = (t: string) => t.replace(/\s/g, ' ')

beforeEach(() => { try { sessionStorage.clear() } catch { /* ohne Speicher */ } })

test('ohne Rückstand und ohne Hinweis zugeklappt; mit Rückstand, ohne Kaltmiete, mit Übertrag eines Rückstands oder Hinweis offen', () => {
  expect(needsAttention(row(), '2026-11-30')).toBe(false)
  expect(needsAttention(row({ arrearsCents: 25000, closingBalanceCents: -25000 }), '2026-11-30')).toBe(true)
  expect(needsAttention(row({ sollYearCents: 0 }), '2026-11-30')).toBe(true)
  expect(needsAttention(row({ openingBalanceCents: -5000 }), '2026-11-30')).toBe(true)
  expect(needsAttention(row({ openingBalanceCents: 5000 }), '2026-11-30')).toBe(false)
  expect(needsAttention(row({ designatedOutside: ['p1'] }), '2026-11-30')).toBe(true)
  expect(needsAttention(row({ offsetMissed: [{ month: '2026-01', cents: 60000 }] }), '2026-11-30')).toBe(true)
  expect(needsAttention(row({ notDemandable: [{ reason: 'creditedAsPaid', label: '2024', cents: 100, differenceCents: 100 }] as RentLedgerRow['notDemandable'] }), '2026-11-30')).toBe(true)
  // Ein bloßer Hinweis, dass die Vorauszahlung in der Abrechnung steckt, verlangt nichts
  expect(needsAttention(row({ notDemandable: [{ reason: 'inStatement', label: '2024', cents: 100 }] as RentLedgerRow['notDemandable'] }), '2026-11-30')).toBe(false)
})

test('ein offener Monat, dessen Fälligkeit verstrichen ist, öffnet die Karte (rote Zeile „offen seit“)', () => {
  const months = Array.from({ length: 12 }, (_, i) => month(i + 1, 93000))
  months[10] = { ...month(11, 93000, 'open'), dueOn: '2026-11-03' }
  expect(needsAttention(row({ months }), '2026-11-30')).toBe(true)
})

test('die Zeile zugeklappt nennt Soll, gezahlt und Stand', () => {
  expect(plain(foldSummary(row({ paidYearCents: 1091000, closingBalanceCents: -25000, arrearsCents: 25000 }), 2025))).toBe('Soll 11.160,00 € · gezahlt 10.910,00 € · Stand 31.12.2025: -250,00 €')
  expect(plain(foldSummary(row(), 2025))).toBe('Soll 11.160,00 € · gezahlt 11.160,00 € · Stand 31.12.2025: 0,00 €')
})

test('eigene Wahl vor der Voreinstellung; „Alle öffnen/schließen“ setzt jede Karte', () => {
  expect(isFolded({}, 't1', false)).toBe(true)
  expect(isFolded({}, 't1', true)).toBe(false)
  expect(isFolded({ t1: 'open' }, 't1', false)).toBe(false)
  expect(isFolded({ t1: 'closed' }, 't1', true)).toBe(true)
  expect(toggleAll(['t1', 't2'], 'open')).toEqual({ t1: 'open', t2: 'open' })
  expect(toggleAll(['t1', 't2'], 'closed')).toEqual({ t1: 'closed', t2: 'closed' })
})

test('gemerkt je Sitzung, Objekt und Jahr; ein kaputter Speicher ergibt die Voreinstellung', () => {
  const key = foldKey('p1', 2025)
  expect(readFold(key)).toEqual({})
  writeFold(key, { t1: 'open' })
  expect(readFold(key)).toEqual({ t1: 'open' })
  expect(readFold(foldKey('p1', 2024))).toEqual({})
  sessionStorage.setItem(key, '{kaputt')
  expect(readFold(key)).toEqual({})
  sessionStorage.setItem(key, JSON.stringify({ t1: 'irgendwas', t2: 'closed' }))
  expect(readFold(key)).toEqual({ t2: 'closed' })
})

test('wer im Rückstand ist, in der Reihenfolge der Karten, mit Wohnung und Betrag', () => {
  const rows = [row({ tenancyId: 'a', tenantName: 'Becker' }), row({ tenancyId: 'b', tenantName: 'Yilmaz', unitName: 'OG', arrearsCents: 25000 }), row({ tenancyId: 'c', tenantName: 'Klein', unitName: 'DG', arrearsCents: 6000 })]
  expect(arrearsList(rows).map((x) => [x.tenancyId, plain(x.label)])).toEqual([['b', 'Yilmaz (OG): 250,00 €'], ['c', 'Klein (DG): 60,00 €']])
  expect(arrearsList([row()])).toEqual([])
})

test('Mieten in einem anderen Programm (#1119, Gegenprüfung S3): das Soll zählt nur Monate des Mietkontos', () => {
  const part = row({ rentElsewhere: { from: '2026-07', sollCents: 558000 }, paidYearCents: 558000 })
  expect(plain(foldSummary(part, 2026))).toBe('Soll 5.580,00 € · gezahlt 5.580,00 € · Stand 31.12.2026: 0,00 €. Die Mieten ab Juli 2026 führen Sie in einem anderen Programm. Bis dahin gilt dieses Mietkonto.')
  const all = row({ rentElsewhere: { from: null, sollCents: 1116000 }, paidYearCents: 0 })
  expect(foldSummary(all, 2026)).toBe('Die Mieten führen Sie in einem anderen Programm.')
  expect(needsAttention(all, '2026-11-30')).toBe(false)
  expect(rowStanding(all, '2026-11-30').kind).toBe('elsewhere')
  expect(rowStanding(row({ ...part, arrearsCents: 100, closingBalanceCents: -100 }), '2026-11-30').kind).toBe('arrears')
})

test('Verkauftes Objekt (#1161): ein Jahr nach dem Übergang ist weder Rückstand noch fehlende Kaltmiete', () => {
  const gone = row({ rentTransfer: { from: '2026-01', whole: true }, sollYearCents: 0, paidYearCents: 0 })
  expect(foldSummary(gone, 2026)).toBe('Ab Januar 2026 gebührt die Miete dem Erwerber des Objekts. Für diese Monate steht hier nichts offen, nur Miete, die noch bei Ihnen eingegangen ist.')
  expect(needsAttention(gone, '2026-11-30')).toBe(false)
  expect(rowStanding(gone, '2026-11-30').kind).toBe('transferred')
  // Ein Rückstand von davor bleibt offen und die Karte auf
  const debt = row({ ...gone, arrearsCents: 70000, openingBalanceCents: -70000, closingBalanceCents: -70000 })
  expect(needsAttention(debt, '2026-11-30')).toBe(true)
  expect(rowStanding(debt, '2026-11-30').kind).toBe('arrears')
  // Ohne Soll und ohne Übergang fehlt weiter die Kaltmiete
  expect(needsAttention(row({ sollYearCents: 0, paidYearCents: 0 }), '2026-11-30')).toBe(true)
})
