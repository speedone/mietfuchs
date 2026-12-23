// Wächter an Zielen eines Kontoumsatzes (#188, Teil 2): Eine Zahlung oder Kautionsbuchung, die einem Umsatz zugeordnet
// ist, darf gesenkt werden (der Rest des Umsatzes ist dann wieder offen), aber nicht über den Umsatz hinaus wachsen, nicht
// das Vorzeichen wechseln und nicht auf ein anderes Mietverhältnis wandern. Sonst stünde im Mietkonto mehr, als auf dem
// Konto ankam. Eigenes Modul ohne Abhängigkeit von repository.ts oder deposits.ts, die es beide rufen.

import { eq } from 'drizzle-orm'
import { depositDelta } from '../../../shared/deposit.ts'
import type { Executor } from './client.ts'
import { bankTransactionLinks, bankTransactions, depositEntries, payments } from './schema.ts'

const euro = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`

// Ergibt den Satz der Ablehnung oder null. `after.cents` ist der zugeordnete Betrag mit Vorzeichen (bei einer
// Kautionsbuchung nach ihrer Art).
export async function linkedTargetRefusal(
  db: Executor,
  target: { paymentId: string } | { depositEntryId: string },
  before: { tenancyId: string; kind?: string },
  after: { tenancyId: string; cents: number; kind?: string },
): Promise<string | null> {
  const where = 'paymentId' in target ? eq(bankTransactionLinks.paymentId, target.paymentId) : eq(bankTransactionLinks.depositEntryId, target.depositEntryId)
  const [link] = await db.select().from(bankTransactionLinks).where(where)
  if (!link) return null
  const [tx] = await db.select({ amountCents: bankTransactions.amountCents }).from(bankTransactions).where(eq(bankTransactions.id, link.transactionId))
  if (!tx) return null
  const what = 'paymentId' in target ? 'Diese Zahlung' : 'Diese Kautionsbuchung'
  const refusal = `${what} ist einem Kontoumsatz über ${euro(Math.abs(tx.amountCents))} zugeordnet. Lösen Sie zuerst die Zuordnung im Mietkonto im Reiter „Kontoauszug“.`
  if (after.tenancyId !== before.tenancyId) return refusal
  // Eine Kautionsbuchung behält ihre Art (Durchsicht I1): Aus einer Rückzahlung an den Mieter würde sonst eine Verrechnung,
  // bei der kein Geld fließt, mit einer neuen Mietzahlung daneben. Nur Eingang und Ertrag sind beide Zufluss,
  // Rückzahlung und Übergabe an den Erwerber (#1169) beide Abfluss.
  const inflow = (k: string | undefined): boolean => k === 'received' || k === 'interest'
  const outflow = (k: string | undefined): boolean => k === 'refunded' || k === 'handedOver'
  if (before.kind !== after.kind && !(inflow(before.kind) && inflow(after.kind)) && !(outflow(before.kind) && outflow(after.kind))) return refusal
  let others = 0
  for (const l of await db.select().from(bankTransactionLinks).where(eq(bankTransactionLinks.transactionId, link.transactionId))) {
    if (l.id === link.id) continue
    if (l.paymentId) {
      const [p] = await db.select({ amountCents: payments.amountCents }).from(payments).where(eq(payments.id, l.paymentId))
      others += p?.amountCents ?? 0
    } else if (l.depositEntryId) {
      const [d] = await db.select({ kind: depositEntries.kind, amountCents: depositEntries.amountCents }).from(depositEntries).where(eq(depositEntries.id, l.depositEntryId))
      others += d ? depositDelta(d) : 0
    }
  }
  const sign = Math.sign(tx.amountCents)
  if (after.cents === 0 || Math.sign(after.cents) !== sign || Math.abs(others + after.cents) > Math.abs(tx.amountCents)) return refusal
  return null
}

// Eine Zahlung, die einem Kontoumsatz zugeordnet ist, behält Betrag, Datum und Mietverhältnis (#764): Der Umsatz der
// Bank ist die Wahrheit. Wer sie ändern will, löst zuerst die Zuordnung. Die Notiz und der Monat laut Verwendungszweck
// bleiben frei.
export async function linkedPaymentRefusal(db: Executor, paymentId: string): Promise<string | null> {
  const [link] = await db.select().from(bankTransactionLinks).where(eq(bankTransactionLinks.paymentId, paymentId))
  if (!link) return null
  const [tx] = await db.select({ amountCents: bankTransactions.amountCents }).from(bankTransactions).where(eq(bankTransactions.id, link.transactionId))
  if (!tx) return null
  return `Diese Zahlung ist einem Kontoumsatz über ${euro(Math.abs(tx.amountCents))} zugeordnet. Lösen Sie zuerst die Zuordnung im Mietkonto im Reiter „Kontoauszug“.`
}
