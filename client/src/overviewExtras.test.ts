// #991, Schritt 6 (Konzept Abschnitt 3): Mietrückstände und Belege über alle Objekte im Cockpit „Alle Objekte“
import { expect, test } from 'vitest'
import type { RentLedger, RentLedgerRow } from './types'
import { arrearsOf, arrearsTotalText, inboxLine } from './overviewExtras'

const row = (tenancyId: string, tenantName: string, unitName: string, arrearsCents: number): RentLedgerRow => ({
  tenancyId, tenantName, unitName, months: [], sollYearCents: 0, baseRentYearCents: 0, prepaymentYearCents: 0, flatRateYearCents: 0, paidYearCents: 0, settlementYearCents: 0, balanceCents: 0, dueSollCents: 0,
  arrearsCents, notDemandableCents: 0, notDemandable: [], openMonths: 0, openingBalanceCents: 0, closingBalanceCents: 0,
})
const ledger = (rows: RentLedgerRow[], carried: RentLedger['carriedOnly'] = []): RentLedger => ({
  year: 2026, rows, settlementOnly: [], carriedOnly: carried,
  totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 },
})

test('Mietrückstände: nur mahnfähige Rückstände über 0, auch ausgezogene, größter zuerst', () => {
  const l = ledger([row('t1', 'Meier', 'EG', 0), row('t2', 'Schulz', 'OG', 45000), row('t3', 'Kaya', 'DG', 120000)], [
    { tenancyId: 't4', tenantName: 'Alt', unitName: 'EG', end: '2025-06-30', openCents: 30000, notDemandableCents: 0, notDemandable: [] },
    { tenancyId: 't5', tenantName: 'Null', unitName: 'OG', end: '2025-06-30', openCents: 0, notDemandableCents: 0, notDemandable: [] },
  ])
  expect(arrearsOf('p1', 'Lindenweg 12', l)).toEqual([
    { key: 'p1:t3', propertyId: 'p1', propertyName: 'Lindenweg 12', tenancyId: 't3', tenantName: 'Kaya', unitName: 'DG', cents: 120000, movedOut: null },
    { key: 'p1:t2', propertyId: 'p1', propertyName: 'Lindenweg 12', tenancyId: 't2', tenantName: 'Schulz', unitName: 'OG', cents: 45000, movedOut: null },
    { key: 'p1:t4', propertyId: 'p1', propertyName: 'Lindenweg 12', tenancyId: 't4', tenantName: 'Alt', unitName: 'EG', cents: 30000, movedOut: '2025-06-30' },
  ])
})

test('Mietrückstände: Satz über der Liste', () => {
  expect(arrearsTotalText([])).toBe('Kein Mieter ist mit der Miete im Rückstand.')
  const one = arrearsOf('p1', 'A', ledger([row('t1', 'M', 'EG', 1000)]))
  expect(arrearsTotalText(one)).toBe('1 Mietverhältnis mit Rückstand, zusammen 10,00\u00a0€.')
  const two = [...one, ...arrearsOf('p2', 'B', ledger([row('t2', 'N', 'OG', 2550)]))]
  expect(arrearsTotalText(two)).toBe('2 Mietverhältnisse mit Rückstand, zusammen 35,50\u00a0€.')
})

test('Belege: Zeile je Objekt mit offenen Einträgen im Eingang', () => {
  expect(inboxLine(0)).toBe(null)
  expect(inboxLine(1)).toBe('1 Eintrag im Eingang offen')
  expect(inboxLine(4)).toBe('4 Einträge im Eingang offen')
})

test('#1297: Möglicher Mehrbetrag im Cockpit ohne Betrag, auch ohne Rückstand, und nie gezählt', () => {
  const gap = { from: '2024-01', to: '2024-12', possiblyMoreCents: 720000, end: null }
  const rows = arrearsOf('p1', 'A', { ...ledger([row('t1', 'M', 'EG', 1000), row('t2', 'N', 'OG', 0)]), rentGaps: [{ ...gap, tenancyId: 't1', tenantName: 'M', unitName: 'EG' }, { ...gap, tenancyId: 't2', tenantName: 'N', unitName: 'OG' }] })
  expect(rows.map((r) => [r.tenancyId, r.cents, r.more])).toEqual([['t1', 1000, true], ['t2', 0, true]])
  expect(arrearsTotalText(rows)).toBe('1 Mietverhältnis mit Rückstand, zusammen 10,00\u00a0€; bei einem weiteren möglich.')
  expect(arrearsTotalText(rows.slice(1))).toBe('Nach dem Mietkonto ist kein Mieter im Rückstand, es kann aber etwas offen sein.')
})
