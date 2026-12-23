// Übersicht der Kautionen (#886): je Mietverhältnis vereinbart, Form, Zu- und Abflüsse, Stand und Hinweise; Summen je
// Objekt. Der Stand kommt aus `depositState` (shared/deposit.ts), Einbehalt und Auszahlung aus `depositSettlement`, die
// Hervorhebung nach dem Auszug aus `depositsAfterMoveOut`: nichts wird hier neu gerechnet.
import { expect, test } from 'vitest'
import { DEPOSIT_ATTENTION_LABELS, depositOverview, depositScopeShown, depositFootnotes } from './depositOverview'
import { depositState } from '../../shared/deposit.ts'
import { depositSettlement } from './depositSettlement'
import { DEPOSIT_OVER_TEXT, depositStateText } from './depositForm'
import { DEPOSIT_ACQUIRER_ACTION, DEPOSIT_ACQUIRER_TEXT } from './upcomingView'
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
  // Bedienwege (#991): Wer keine Kaution eingetragen hat, steht nicht in der Tabelle, aber darunter mit dem Weg zum Eintragen
  expect(o.withoutDeposit).toEqual([{ tenancyId: 'x', tenantName: 'Mieter x', unitName: 'Whg A' }])
  expect(o.totals).toEqual({ receivedCents: 0, interestCents: 0, outCents: 0, handedOverCents: 0, balanceCents: 0, agreedOpenCents: 0, unsettledCount: 0, unsettledCents: 0, uncertainCount: 0, storedHeldCount: 0, storedHeldAgreedCents: 0 })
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
    unsettled: false, attention: null,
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
  expect(g.attention).toBe('settle')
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
  expect(r).toMatchObject({ statusLabel: 'abgerechnet', balanceCents: 0, outCents: 100000, unsettled: false, attention: null, missingCents: null })
})

test('ohne Buchung: Stand aus den Stammdaten, keine Beträge, nicht in den Summen; nach Auszug mit „erhalten“ zu prüfen, mit Ausweg', () => {
  const now = tenancy('n', 'A', '2024-01-01', null, { depositCents: 90000, depositStatus: 'erhalten' })
  const gone = tenancy('g', 'B', '2015-01-01', '2026-01-31', { depositCents: 60000, depositStatus: 'erhalten' })
  const back = tenancy('b', 'C', '2010-01-01', '2014-12-31', { depositCents: 50000, depositStatus: 'zurückgezahlt' })
  const o = depositOverview([now, gone, back], UNITS, [], TODAY)
  const by = (id: string) => o.rows.find((r) => r.tenancyId === id)!
  expect(by('n')).toMatchObject({ derived: false, statusLabel: 'erhalten', balanceCents: null, receivedCents: null, attention: null })
  expect(by('g')).toMatchObject({ derived: false, unsettled: false, attention: 'check' })
  expect(plain(by('g').notes)).toContain('ausgezogen am 31.01.2026; laut Stammdaten erhalten, ohne Kautionsbuchung. Buchen Sie Rückzahlung oder Verrechnung im Fenster „Kaution“ über den Knopf in dieser Zeile, oder setzen Sie beim Mietverhältnis den „Kautionsstatus“ auf „zurückgezahlt“.')
  expect(by('b').attention).toBeNull()
  expect(o.rows[0]!.tenancyId).toBe('g')
  expect(o.totals).toMatchObject({ balanceCents: 0, receivedCents: 0, unsettledCount: 0, agreedOpenCents: 90000, uncertainCount: 1, storedHeldCount: 2, storedHeldAgreedCents: 150000 })
})

test('ohne Kaution: nur laufende und künftige Mietverhältnisse, ausgezogene nicht', () => {
  const o = depositOverview([tenancy('alt', 'A', '2010-01-01', '2019-12-31'), tenancy('neu', 'B', '2027-01-01', null), tenancy('mit', 'C', '2020-01-01', null, { depositCents: 90000 })], UNITS, [], TODAY)
  expect(o.withoutDeposit.map((t) => t.tenancyId)).toEqual(['neu'])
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

test('zu prüfen ohne Buchung steht hinter den abzurechnenden', () => {
  const settle = tenancy('s', 'A', '2018-01-01', '2026-06-30', { depositCents: 100000 })
  const check = tenancy('c', 'B', '2015-01-01', '2026-01-31', { depositCents: 60000, depositStatus: 'teilweise' })
  const run = tenancy('r', 'C', '2024-01-01', null, { depositCents: 1 })
  const o = depositOverview([run, check, settle], UNITS, [entry('1', 's', '2018-01-02', 'received', 100000)], TODAY)
  expect(o.rows.map((r) => [r.tenancyId, r.attention])).toEqual([['s', 'settle'], ['c', 'check'], ['r', null]])
  expect(o.totals).toMatchObject({ unsettledCount: 1, uncertainCount: 1 })
})

test('mehr eingegangen als vereinbart: derselbe Satz wie im Fenster „Kaution“', () => {
  const t = tenancy('t', 'A', '2025-01-01', null, { depositCents: 100000 })
  const r = depositOverview([t], UNITS, [entry('1', 't', '2025-01-02', 'received', 120000)], TODAY).rows[0]!
  expect(r.notes).toContain(DEPOSIT_OVER_TEXT)
  expect(depositStateText(depositState(t, [entry('1', 't', '2025-01-02', 'received', 120000)]), t)).toContain(DEPOSIT_OVER_TEXT)
})

test('Mietende am oder nach dem Übergang eines verkauften Objekts: abrechnen oder dem Erwerber übergeben, Satz wie im Cockpit', () => {
  const late = tenancy('l', 'A', '2018-01-01', '2026-09-30', { depositCents: 100000 })
  const early = tenancy('e', 'B', '2018-01-01', '2026-03-31', { depositCents: 50000 })
  const entries = [entry('1', 'l', '2018-01-02', 'received', 100000), entry('2', 'e', '2018-01-02', 'received', 50000)]
  const o = depositOverview([late, early], UNITS, entries, TODAY, { archivedOn: '2026-09-30', archiveReason: 'verkauft' })
  const by = (id: string) => o.rows.find((r) => r.tenancyId === id)!
  expect(by('l').attention).toBe('settleOrHandOver')
  // Der Satz steht einmal unter der Tabelle, in der Zeile nur die Marke (Durchsicht #1169, S2)
  expect(by('l').notes.join(' ')).not.toContain('Grundbuch')
  expect(depositFootnotes(o.rows)).toEqual([`„${DEPOSIT_ACQUIRER_ACTION}“: ${DEPOSIT_ACQUIRER_TEXT}`])
  expect(by('e').attention).toBe('settle')
  expect(DEPOSIT_ATTENTION_LABELS.settleOrHandOver).toBe(DEPOSIT_ACQUIRER_ACTION)
})

// Durchsicht #1145 Teil 2, S2: Läuft das Mietverhältnis nach dem Übergang weiter, ist die Kaution zu übergeben
test('laufendes Mietverhältnis eines verkauften oder übertragenen Objekts mit Kaution: dem Erwerber übergeben, sonst nichts zu tun', () => {
  const runs = tenancy('r', 'A', '2018-01-01', null, { depositCents: 100000 })
  const leaves = tenancy('k', 'B', '2018-01-01', '2027-03-31', { depositCents: 50000 })
  const paid = tenancy('z', 'C', '2018-01-01', null, { depositCents: 50000 })
  const entries = [entry('1', 'r', '2018-01-02', 'received', 100000), entry('2', 'k', '2018-01-02', 'received', 50000), entry('3', 'z', '2018-01-02', 'received', 50000), entry('4', 'z', '2026-07-01', 'refunded', 50000)]
  const at = (archivedOn: string | null, archiveReason: 'verkauft' | 'uebertragen' | 'selbstgenutzt') => depositOverview([paid, runs, leaves], UNITS, entries, TODAY, { archivedOn, archiveReason })
  for (const reason of ['verkauft', 'uebertragen'] as const) {
    const o = at('2026-06-30', reason)
    expect(o.rows.map((r) => [r.tenancyId, r.attention])).toEqual([['r', 'handOver'], ['k', 'handOver'], ['z', null]])
    expect(o.rows.flatMap((r) => r.notes)).toEqual([])
    expect(depositFootnotes(o.rows)).toHaveLength(1)
    expect(depositFootnotes(o.rows)[0]).toMatch(/^„noch dem Erwerber zu übergeben“: .*Übergeben Sie die Kaution dem Erwerber und belegen Sie die Übergabe.*§ 566a BGB/)
    // Abzurechnen ist nichts
    expect(o.totals).toMatchObject({ unsettledCount: 0, unsettledCents: 0, uncertainCount: 0, balanceCents: 150000 })
  }
  expect(at('2026-06-30', 'selbstgenutzt').rows.every((r) => r.attention === null)).toBe(true)
  // Der Übergang steht noch bevor
  expect(at('2027-02-01', 'verkauft').rows.every((r) => r.attention === null)).toBe(true)
  expect(at(null, 'verkauft').rows.every((r) => r.attention === null)).toBe(true)
})

// #1169: Nach der Übergabe ist nichts mehr zu tun; sie zählt nicht als ausgezahlt, und die Haftung steht da
test('dem Erwerber übergeben: keine Marke, eigener Betrag, bei einem Rest bleibt sie', () => {
  const runs = tenancy('r', 'A', '2018-01-01', null, { depositCents: 100000 })
  const left = tenancy('l', 'B', '2018-01-01', '2026-06-30', { depositCents: 50000 })
  const at = (cents: number) => depositOverview([runs, left], UNITS, [
    entry('1', 'r', '2018-01-02', 'received', 100000), entry('2', 'r', '2026-07-01', 'handedOver', cents),
    entry('3', 'l', '2018-01-02', 'received', 50000), entry('4', 'l', '2026-07-01', 'handedOver', 50000),
  ], TODAY, { archivedOn: '2026-06-30', archiveReason: 'verkauft' })
  const done = at(100000)
  expect(done.rows.map((r) => [r.attention, r.statusLabel, r.outCents, r.handedOverCents, r.balanceCents])).toEqual([
    [null, 'an den Erwerber übergeben', 0, 100000, 0], [null, 'an den Erwerber übergeben', 0, 50000, 0],
  ])
  expect(done.rows.flatMap((r) => r.notes)).toEqual([])
  expect(depositFootnotes(done.rows)).toHaveLength(1)
  expect(depositFootnotes(done.rows)[0]).toMatch(/^„an den Erwerber übergeben“: Sie haften weiter.*soweit sie ihm zusteht.*§ 566a BGB.*VIII ZR 143\/12/)
  expect(done.rows[0]?.entries.at(-1)).toMatchObject({ label: 'Übergabe an den Erwerber', cents: -100000 })
  expect(done.totals).toMatchObject({ outCents: 0, handedOverCents: 150000, balanceCents: 0, unsettledCount: 0 })
  const part = at(60000).rows.find((r) => r.tenancyId === 'r')
  expect([part?.attention, part?.statusLabel, part?.balanceCents]).toEqual(['handOver', 'erhalten', 40000])
})

// Durchsicht Schritt 4, C4: Welcher Umfang gilt, entscheidet eine Regel für Reiter und Kontextzeile. Wird nach der Wahl
// „Alle Objekte“ ein Objekt archiviert, zeigen beide wieder das gewählte Objekt.
test('Umfang der Kautionen: „Alle Objekte“ nur ab zwei nicht archivierten Objekten', () => {
  const active = { archivedOn: null }, archived = { archivedOn: '2026-01-01' }
  expect(depositScopeShown('all', [active, active])).toBe('all')
  expect(depositScopeShown('all', [active, archived])).toBe('property')
  expect(depositScopeShown('property', [active, active])).toBe('property')
})

// Durchsicht #1169, S3: Übergabe gebucht, das Objekt danach wiederhergestellt
test('Übergabe gebucht, aber nicht mehr als verkauft archiviert: „Übergabe prüfen“, bis die Kaution zurück ist', () => {
  const t = tenancy('r', 'A', '2018-01-01', null, { depositCents: 100000 })
  const booked = [entry('1', 'r', '2018-01-02', 'received', 100000), entry('2', 'r', '2026-07-01', 'handedOver', 100000)]
  const at = (entries: DepositEntry[], archive = {}) => depositOverview([t], UNITS, entries, TODAY, archive).rows
  expect(at(booked)[0]?.attention).toBe('checkHandOver')
  expect(DEPOSIT_ATTENTION_LABELS.checkHandOver).toBe('Übergabe prüfen')
  expect(depositFootnotes(at(booked))).toEqual([expect.stringMatching(/^„Übergabe prüfen“: .*nicht als verkauft oder übertragen archiviert.*löschen Sie die Buchung.*Eingang/)])
  expect(at(booked, { archivedOn: '2026-06-30', archiveReason: 'selbstgenutzt' })[0]?.attention).toBe('checkHandOver')
  const back = at([...booked, entry('3', 'r', '2026-08-01', 'received', 100000)])
  expect([back[0]?.attention, back[0]?.balanceCents, back[0]?.notes]).toEqual([null, 100000, []])
  expect(depositFootnotes(back)).toEqual([])
})

// Durchsicht #1169, K6
test('verkauft, Kaution nur laut Stammdaten erhalten: dieselbe Marke, die Zeile nennt den ersten Schritt', () => {
  const sold = { archivedOn: '2026-06-30', archiveReason: 'verkauft' as const }
  const t = tenancy('r', 'A', '2018-01-01', null, { depositCents: 100000, depositStatus: 'erhalten' })
  const row = (over = {}, archive = {}) => depositOverview([{ ...t, ...over }], UNITS, [], TODAY, archive).rows[0]
  expect([row({}, sold)?.attention, row({}, sold)?.notes]).toEqual(['handOver', ['zuerst den Eingang buchen']])
  expect(row()?.attention).toBeNull()
  expect(row({ depositStatus: 'offen' }, sold)?.attention).toBeNull()
  expect(row({ depositForm: 'guarantee' }, sold)?.attention).toBeNull()
})
