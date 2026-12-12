// Übersicht der Kautionen (#886): je Mietverhältnis vereinbart, Form, Zu- und Abflüsse, Stand und Hinweise; Summen je
// Objekt. Der Stand kommt aus `depositState` (shared/deposit.ts), Einbehalt und Auszahlung aus `depositSettlement`, die
// Hervorhebung nach dem Auszug aus `depositsAfterMoveOut`: nichts wird hier neu gerechnet.
import { expect, test } from 'vitest'
import { depositOverview } from './depositOverview'
import { depositState } from '../../shared/deposit.ts'
import { depositSettlement } from './depositSettlement'
import type { DepositEntry, Tenancy, Unit } from './types'

const unit = (id: string, name: string): Unit => ({ id, propertyId: 'p', name, areaM2: 50, participates: true })
const tenancy = (id: string, unitId: string, start: string, end: string | null, extra: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...extra,
})
const entry = (id: string, tenancyId: string, date: string, kind: DepositEntry['kind'], amountCents: number, extra: Partial<DepositEntry> = {}): DepositEntry =>
  ({ id, tenancyId, date, kind, amountCents, ...extra })

const UNITS = [unit('A', 'Whg A'), unit('B', 'Whg B'), unit('C', 'Whg C')]
const TODAY = '2026-12-12'
// fmtEuro setzt ein geschütztes Leerzeichen vor das Euro-Zeichen
const plain = (notes: string[]) => notes.map((n) => n.replace(/\u00a0/g, ' '))

test('ohne Kaution kein Eintrag; leerer Bestand ergibt keine Zeilen und Summen 0', () => {
  const o = depositOverview([tenancy('x', 'A', '2020-01-01', null)], UNITS, [], TODAY)
  expect(o.rows).toEqual([])
  expect(o.totals).toEqual({ receivedCents: 0, interestCents: 0, outCents: 0, balanceCents: 0, agreedOpenCents: 0, unsettledCount: 0, unsettledCents: 0 })
})

test('laufend in Raten: Zu- und Abflüsse, Stand wie depositState, noch nicht eingegangen, Form', () => {
  const t = tenancy('t', 'A', '2025-01-01', null, { depositCents: 240000, depositForm: 'account' })
  const entries = [
    entry('1', 't', '2025-01-05', 'received', 80000, { note: 'erste Rate' }),
    entry('2', 't', '2025-02-03', 'received', 80000),
    entry('3', 't', '2025-12-31', 'interest', 120),
    entry('4', 't', '2026-03-01', 'applied', 5000, { purpose: 'rent' }),
  ]
  const o = depositOverview([t], UNITS, entries, TODAY)
  expect(o.rows).toHaveLength(1)
  const r = o.rows[0]!
  const s = depositState(t, entries)
  expect(r).toMatchObject({
    tenancyId: 't', tenantName: 'Mieter t', unitName: 'Whg A', period: 'seit 01.01.2025', agreedCents: 240000,
    formLabel: 'Kautionskonto oder Sparbuch auf Ihren Namen', derived: true, statusLabel: 'teilweise erhalten',
    receivedCents: s.receivedCents, interestCents: 120, outCents: 5000, balanceCents: s.balanceCents, missingCents: 80000,
    unsettled: false, highlight: false,
  })
  expect(plain(r.notes)).toContain('noch nicht eingegangen: 800,00 €')
  // Buchungen nach Datum, Beträge mit Vorzeichen wie im Seitenfenster
  expect(r.entries.map((e) => [e.date, e.label, e.cents, e.note])).toEqual([
    ['2025-01-05', 'Eingang', 80000, 'erste Rate'], ['2025-02-03', 'Eingang', 80000, ''], ['2025-12-31', 'Ertrag (Zinsen)', 120, ''],
    ['2026-03-01', 'Verrechnung (Mietrückstand)', -5000, ''],
  ])
  expect(o.totals).toMatchObject({ receivedCents: 160000, interestCents: 120, outCents: 5000, balanceCents: s.balanceCents, agreedOpenCents: 240000 })
})

test('ausgezogen mit Geld: hervorgehoben, Einbehalt und Auszahlung aus der Aufstellung zum Auszug, steht vorn', () => {
  const now = tenancy('n', 'A', '2024-01-01', null, { depositCents: 100000 })
  const gone = tenancy('g', 'B', '2018-01-01', '2026-10-31', { depositCents: 150000, depositHoldCents: 30000, depositHoldNote: 'Nebenkosten 2026' })
  const entries = [entry('1', 'n', '2024-01-02', 'received', 100000), entry('2', 'g', '2018-01-02', 'received', 150000)]
  const o = depositOverview([now, gone], UNITS, entries, TODAY)
  expect(o.rows.map((r) => r.tenancyId)).toEqual(['g', 'n'])
  const g = o.rows[0]!
  const settlement = depositSettlement(gone, entries.filter((e) => e.tenancyId === 'g'), undefined, TODAY)
  expect(g.unsettled).toBe(true)
  expect(g.highlight).toBe(true)
  expect(g.period).toBe('01.01.2018 bis 31.10.2026')
  expect(g.hold).toEqual(settlement?.hold)
  expect(g.payoutCents).toBe(settlement?.payoutCents)
  expect(plain(g.notes)).toContain('ausgezogen am 31.10.2026, Kaution noch nicht abgerechnet')
  expect(plain(g.notes)).toContain('einbehalten 300,00 € (Nebenkosten 2026), auszuzahlen 1.200,00 €')
  expect(o.totals).toMatchObject({ balanceCents: 250000, unsettledCount: 1, unsettledCents: 150000, agreedOpenCents: 100000 })
})

test('abgerechnet nach Auszug: nicht hervorgehoben, Marke „abgerechnet“ bei Verrechnung', () => {
  const gone = tenancy('g', 'A', '2018-01-01', '2025-06-30', { depositCents: 100000 })
  const entries = [
    entry('1', 'g', '2018-01-02', 'received', 100000),
    entry('2', 'g', '2025-08-01', 'applied', 20000, { purpose: 'damage' }),
    entry('3', 'g', '2025-08-01', 'refunded', 80000),
  ]
  const r = depositOverview([gone], UNITS, entries, TODAY).rows[0]!
  expect(r).toMatchObject({ statusLabel: 'abgerechnet', balanceCents: 0, outCents: 100000, unsettled: false, highlight: false, missingCents: null })
})

test('ohne Buchung: Stand aus den Stammdaten, keine Beträge, nicht in den Summen; nach Auszug mit „erhalten“ hervorgehoben', () => {
  const now = tenancy('n', 'A', '2024-01-01', null, { depositCents: 90000, depositStatus: 'erhalten' })
  const gone = tenancy('g', 'B', '2015-01-01', '2026-01-31', { depositCents: 60000, depositStatus: 'erhalten' })
  const back = tenancy('b', 'C', '2010-01-01', '2014-12-31', { depositCents: 50000, depositStatus: 'zurückgezahlt' })
  const o = depositOverview([now, gone, back], UNITS, [], TODAY)
  const by = (id: string) => o.rows.find((r) => r.tenancyId === id)!
  expect(by('n')).toMatchObject({ derived: false, statusLabel: 'erhalten', balanceCents: null, receivedCents: null, highlight: false })
  expect(by('g')).toMatchObject({ derived: false, unsettled: false, highlight: true })
  expect(plain(by('g').notes)).toContain('ausgezogen am 31.01.2026; laut Stammdaten erhalten, ohne Kautionsbuchung')
  expect(by('b').highlight).toBe(false)
  expect(o.rows[0]!.tenancyId).toBe('g')
  expect(o.totals).toMatchObject({ balanceCents: 0, receivedCents: 0, unsettledCount: 0, agreedOpenCents: 90000 })
})

test('künftiges Mietverhältnis: „ab“; Form ohne Geld nennt keinen offenen Betrag', () => {
  const later = tenancy('f', 'A', '2027-02-01', null, { depositCents: 90000, depositForm: 'guarantee' })
  const r = depositOverview([later], UNITS, [], TODAY).rows[0]!
  expect(r.period).toBe('ab 01.02.2027')
  expect(r.formLabel).toBe('Bürgschaft oder Kautionsversicherung')
  expect(r.missingCents).toBeNull()
})

test('Buchungen ohne vereinbarte Kaution zählen; ein Mietverhältnis eines anderen Objekts nicht', () => {
  const t = tenancy('t', 'A', '2020-01-01', null)
  const o = depositOverview([t], UNITS, [entry('1', 't', '2020-01-01', 'received', 50000), entry('2', 'fremd', '2020-01-01', 'received', 99999)], TODAY)
  expect(o.rows).toHaveLength(1)
  expect(o.rows[0]).toMatchObject({ agreedCents: null, balanceCents: 50000, missingCents: null })
  expect(o.totals.balanceCents).toBe(50000)
})

test('Reihenfolge: offen nach Auszug, dann laufend und künftig nach Einheit, dann frühere, neueste zuerst', () => {
  const ts = [
    tenancy('alt1', 'A', '2010-01-01', '2012-12-31', { depositCents: 1, depositStatus: 'zurückgezahlt' }),
    tenancy('alt2', 'A', '2013-01-01', '2016-12-31', { depositCents: 1, depositStatus: 'zurückgezahlt' }),
    tenancy('b', 'B', '2020-01-01', null, { depositCents: 1 }),
    tenancy('a', 'A', '2020-01-01', null, { depositCents: 1 }),
  ]
  expect(depositOverview(ts, UNITS, [], TODAY).rows.map((r) => r.tenancyId)).toEqual(['a', 'b', 'alt2', 'alt1'])
})
