// Invariante zur Rückgabe im Kontoauszug (#1512) über zufällige Folgen von Mieten, Rückgaben und Auszahlungen mit festem
// Startwert. Die Gegenrechnung kennt die wahre Herkunft jedes Ausgangs und zählt nur, was je Betrag noch nicht zurückging.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestWithSettlement, type MatchContext } from '../src/bank/match.ts'
import type { BankTransaction } from '../src/bank/model.ts'
import type { Payment } from '../../shared/types.ts'
import { makeRng } from '../../shared/testing/random.ts'

const IBAN = 'DE02120300000000202051'
const RENTS = [70000, 85000, 91234]

test('Rückgabe: nie ein Guthaben, nie mehr zurück als bezahlt; eine Auszahlung ohne Hinweis nie eine Miete', () => {
  const seen = { rent: 0, asked: 0, payout: 0 }
  for (let seed = 1; seed <= 400; seed++) {
    const rnd = makeRng(seed)
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)] as T
    const payments: Payment[] = []
    const left = new Map<number, number>() // Betrag -> Mieten, die noch nicht zurückgingen
    let day = Date.parse('2025-01-02T00:00:00Z')
    for (let i = 0; i < 14; i++) {
      day += Math.floor(rnd() * 25) * 86_400_000
      const date = new Date(day).toISOString().slice(0, 10)
      if (rnd() < 0.55) {
        const amountCents = pick(RENTS)
        payments.push({ id: `p${i}`, tenancyId: 't', date, amountCents, kind: 'rent' })
        left.set(amountCents, (left.get(amountCents) ?? 0) + 1)
        continue
      }
      const returned = rnd() < 0.6
      const byBank = returned && rnd() < 0.5
      const fee = returned ? pick([0, 0, 350]) : 0
      const rent = pick(RENTS)
      const tx: BankTransaction = {
        id: `x${i}`, accountId: 'a', importId: 'i', bookingDate: date, valueDate: null, amountCents: -(rent + fee), counterpartyName: null, counterpartyIban: IBAN, ultimatePartyName: null,
        purpose: returned && !byBank ? 'Ruecklastschrift' : 'Ueberweisung', bankReference: null, endToEndId: null, reversal: byBank, fingerprint: 'f',
        batchReference: null, batchPart: null, batchParts: null, batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null,
      }
      const ctx: MatchContext = {
        tenancies: [{ id: 't', iban: IBAN, start: '2025-01-01', end: null }], payers: [], payments, linkedPaymentIds: new Set(payments.map((p) => p.id)),
        depositEntries: [], linkedDepositEntryIds: new Set(), monthlySollCents: () => 85000,
      }
      const at = `Startwert ${seed}, ${date}, ${tx.amountCents}`
      const { suggestion, noSuggestion } = suggestWithSettlement(tx, ctx)
      if (!returned) {
        assert.deepEqual(suggestion?.target, { type: 'newPayment', kind: 'settlement' }, at)
        seen.payout++
        continue
      }
      const possible = (left.get(rent) ?? 0) > 0
      if (!possible) {
        assert.deepEqual([suggestion, noSuggestion?.reason], [null, 'returned'], at)
        seen.asked++
        continue
      }
      assert.deepEqual([suggestion?.target, suggestion?.light], [{ type: 'newPayment', kind: 'rent' }, 'yellow'], at)
      assert.equal(suggestion?.parts?.[0]?.amountCents ?? tx.amountCents, -rent, at)
      seen.rent++
      payments.push({ id: `p${i}`, tenancyId: 't', date, amountCents: -rent, kind: 'rent' })
      left.set(rent, (left.get(rent) ?? 0) - 1)
    }
  }
  assert.ok(seen.rent > 200 && seen.asked > 200 && seen.payout > 200, JSON.stringify(seen))
})
