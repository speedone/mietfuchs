// Mietkonto: der dezente Weg zum Häkchen „Die Mieten ziehe ich in einem anderen Programm ein“ (#1119), Teilbeträge in
// dessen Monaten und die Suche danach.
import { describe, expect, it } from 'vitest'
import { localSearch } from './globalSearch'
import { rentElsewhereOffer, rentMissingText, rentUnclaimedText, tileAmounts } from './ledgerView'
import type { RentLedger, RentMonth } from './types'

const T = [{ id: 'A', start: '2024-01-01', end: null }, { id: 'B', start: '2024-01-01', end: null }]
const pay = (tenancyId: string, date: string) => ({ tenancyId, date, kind: 'rent', amountCents: 100000 })
const TODAY = '2026-12-22'

describe('rentMissingText (#1293)', () => {
  const l = (year: number) => ({ year, rows: [{ arrearsCents: 100, months: [{ status: 'open' }] }] }) as unknown as RentLedger
  it('nennt das Jahr ohne Mietzahlung, die Frage nach dem anderen Programm folgt ohne Wiederholung', () => {
    expect(rentMissingText(l(2026), [pay('A', '2025-12-02')], TODAY)).toBe('Im Jahr 2026 ist in diesem Objekt noch keine Mietzahlung erfasst. Als Rückstand stehen hier deshalb auch alle fälligen Mieten dieses Jahres.')
    expect(rentMissingText(l(2025), [pay('A', '2024-12-02')], TODAY)).toMatch(/^Im Jahr 2025 ist in diesem Objekt keine Mietzahlung/)
    expect(rentMissingText(l(2026), [], TODAY)).toMatch(/^In diesem Objekt ist noch keine Miete erfasst\. Als Rückstand/)
    expect(rentMissingText(l(2026), [pay('A', '2026-01-02')], TODAY)).toBeNull()
    expect(rentElsewhereOffer(false, 100, [], T, TODAY, true)).toBe('Ziehen Sie die Mieten in einem anderen Programm ein?')
    expect(rentElsewhereOffer(false, 100, [pay('A', '2025-06-02')], T, TODAY, true)).toBe('Ziehen Sie die Mieten jetzt in einem anderen Programm ein?')
  })
})

describe('rentElsewhereOffer', () => {
  it('fragt ohne jede erfasste Miete und nach drei Monaten ohne Miete aller laufenden Mietverhältnisse', () => {
    expect(rentElsewhereOffer(false, 100, [], T, TODAY)).toMatch(/noch keine Miete erfasst/)
    expect(rentElsewhereOffer(false, 100, [pay('A', '2026-09-02'), pay('B', '2026-09-22')], T, TODAY)).toMatch(/drei Monaten/)
    // Eine Zahlung eines Ausgezogenen und eine verrechnete Kaution zählen nicht
    expect(rentElsewhereOffer(false, 100, [pay('A', '2026-06-02'), { ...pay('A', '2026-12-01'), fromDeposit: true }, pay('C', '2026-12-01')], [...T, { id: 'C', start: '2024-01-01', end: '2026-11-30' }], TODAY)).not.toBeNull()
  })
  it('schweigt beim gewöhnlichen Rückstand, ohne Offenes, bei neuen Mietverhältnissen und mit der Angabe', () => {
    expect(rentElsewhereOffer(false, 100, [pay('A', '2026-12-02'), pay('B', '2026-01-02')], T, TODAY)).toBeNull()
    expect(rentElsewhereOffer(false, 0, [], T, TODAY)).toBeNull()
    expect(rentElsewhereOffer(true, 100, [], T, TODAY)).toBeNull()
    expect(rentElsewhereOffer(false, 100, [pay('C', '2026-02-01')], [{ id: 'A', start: '2026-11-01', end: null }, { id: 'C', start: '2024-01-01', end: '2026-10-31' }], TODAY)).toBeNull()
  })
})

it('Ein Teilbetrag in einem Monat des anderen Programms steht als gezahlt, der Rest ohne Forderung wird erklärt', () => {
  expect(tileAmounts({ status: 'notRecorded', sollCents: 100000, paidCents: 30000 } as RentMonth)).toEqual([{ label: 'gezahlt', cents: 30000 }])
  expect(rentUnclaimedText({ rentElsewhere: { from: '2026-07', sollCents: 0, unclaimedCents: 20000 } })).toMatch(/^200,00\s€ .*nicht als Guthaben/)
  expect(rentUnclaimedText({ rentElsewhere: { from: '2026-07', sollCents: 0 } })).toBeNull()
})

it('Die Suche nach „anderes Programm“ findet Stammdaten und Lexikon', () => {
  const hits = localSearch('anderes Programm', { hasHeatingPlant: false }).map((h) => h.id)
  expect(hits).toContain('stammdaten')
  expect(hits).toContain('rentElsewhere')
})
