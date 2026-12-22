// Erledigte Umsätze des Kontoauszugs als Liste (#1139, #1140)
import { expect, test } from 'vitest'
import { bankDoneSpec } from './bankTable'
import { listCsv } from './listExport'
import { applyTable, EMPTY_TABLE_STATE, sumsText } from './tableView'
import type { BankTransactionView } from './types'

const tx = (id: string, patch: Partial<BankTransactionView>): BankTransactionView => ({
  id, bookingDate: '2026-03-01', valueDate: null, amountCents: 80000, counterpartyName: 'Becker', counterpartyIban: null, ultimatePartyName: null, purpose: 'Miete März', reversal: false, setAside: null, openCents: 0, links: [], suggestion: null, ...patch,
})
const rows = [
  tx('1', { links: [{ id: 'l', paymentId: 'p', depositEntryId: null, created: true, cents: 50000, tenancyId: 't' }], setAside: 'other' }),
  tx('2', { amountCents: -1200, counterpartyName: null, counterpartyIban: 'DE02', purpose: 'Gebühr', setAside: 'notRental' }),
]

test('CSV nennt Zuordnung und beiseitegelegten Rest; Ein- und Ausgänge stehen getrennt', () => {
  const csv = listCsv({ spec: bankDoneSpec, state: EMPTY_TABLE_STATE, result: applyTable(rows, bankDoneSpec, EMPTY_TABLE_STATE) }).replace(/\u00a0/g, ' ')
  expect(csv).toContain('01.03.2026;800,00;Becker;Miete März;')
  expect(csv).toContain('Zahlung über 500,00 €')
  expect(csv).toContain('Rest 300,00 € beiseitegelegt (Sonstiges)')
  expect(csv).toContain('DE02;Gebühr;')
  expect(csv).toContain('beiseitegelegt (gehört nicht zur Vermietung)')
  expect((sumsText(bankDoneSpec, rows) ?? '').replace(/\u00a0/g, ' ')).toBe('Eingänge 800,00 € · Ausgänge -12,00 €')
  expect([...applyTable(rows, bankDoneSpec, { ...EMPTY_TABLE_STATE, filters: ['aside'] }).shown]).toEqual(['1', '2'])
})
