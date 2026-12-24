// {Nummer} im eigenen Verwendungszweck (#1250): dieselbe Regel wie vor dem Zweck von Mietfuchs, und der Kontoauszug schlägt daraus
// keine Kaution vor.
import { expect, test } from 'vitest'
import { claimLetter } from './claimLetter'
import { suggest, type MatchContext } from '../../server/src/bank/match.ts'
import type { BankTransaction } from '../../server/src/bank/model.ts'
import type { TenantClaimView } from './types'

const IBAN = 'DE02120300000000202051'
const claim = (number: string): TenantClaimView => ({
  designation: 'forderung:c1', claimId: 'c1', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', kind: 'damage', reason: 'Brandfleck',
  label: 'Schaden: Brandfleck vom 01.03.2026', date: '2026-03-01', amountCents: 25000, paidCents: 0, openCents: 25000, payments: [], number,
})
const purpose = (number: string) => claimLetter({
  tenancy: { tenantName: 'Erika Mustermann' }, property: { name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' },
  landlord: { landlordName: 'Petra Vermieterin', landlordAddress: '', landlordContact: '', iban: IBAN }, today: '2026-08-01', payBy: '2026-08-15', extra: '', qr: true,
  mode: 'statement', claims: [claim(number)], texts: { purpose: '{Nummer}, {Mieter}' },
}).qr?.purpose ?? ''

test('eine Nummer mit „Kaution“ kommt auch über {Nummer} nicht in den Verwendungszweck', () => {
  expect(purpose('Kaution 7')).not.toMatch(/kaution/i)
})
test('der Kontoauszug schlägt daraus keine Kaution vor', () => {
  const tx: BankTransaction = {
    id: 'x', accountId: 'a', importId: 'i', bookingDate: '2026-08-10', valueDate: '2026-08-10', amountCents: 25000, counterpartyName: 'Erika Mustermann', counterpartyIban: IBAN,
    ultimatePartyName: null, purpose: purpose('Kaution 7'), bankReference: null, endToEndId: null, reversal: false, fingerprint: 'f', batchReference: null, batchPart: null, batchParts: null,
    batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null,
  }
  const ctx: MatchContext = {
    tenancies: [{ id: 't1', iban: IBAN, start: '2026-07-01', end: null, depositCents: 240000 }], payers: [], payments: [], linkedPaymentIds: new Set(), depositEntries: [], linkedDepositEntryIds: new Set(),
    monthlySollCents: () => 80000, openTenantClaims: () => [claim('Kaution 7')], monthChangesNothing: () => true,
  }
  expect(suggest(tx, ctx)?.target.type).not.toBe('deposit')
})
test('eine Nummer mit nicht übertragbaren Zeichen steht nicht verändert im Zweck', () => {
  expect(purpose('A#7')).not.toContain('A7')
})
