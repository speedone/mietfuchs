// Die gebundenen Buchungen einer Aufrechnung im Anschreiben (#1013), mechanisch: welche Zahlungen dazugehören, und der
// Satz, mit dem eine Änderung an ihnen abgelehnt wird. Was gebucht wird, entscheidet server/src/letterOffset.ts.
import { and, eq, inArray } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { letterOffsetPayments, payments } from './schema.ts'

export const OFFSET_PAYMENT_TEXT = 'Diese Zahlung stammt aus der Aufrechnung im Anschreiben zur Abrechnung. Sie ändert sich nur mit dem Versanddatum der Abrechnung: Entfernen Sie das Versanddatum oder öffnen Sie die Abrechnung wieder.'

export async function offsetPaymentRefusal(db: Executor, paymentId: string): Promise<string | null> {
  const [bound] = await db.select({ id: letterOffsetPayments.paymentId }).from(letterOffsetPayments).where(eq(letterOffsetPayments.paymentId, paymentId))
  return bound ? OFFSET_PAYMENT_TEXT : null
}

// Die Kennungen aller gebundenen Buchungen (für `fromOffset` in den Listen).
export async function offsetPaymentIds(db: Executor): Promise<Set<string>> {
  return new Set((await db.select({ id: letterOffsetPayments.paymentId }).from(letterOffsetPayments)).map((r) => r.id))
}

// Je gebundener Buchung das Anschreiben (`doc`), für den Vermerk im Auszug des Mietkontos (Durchsicht D-S1).
export async function offsetPaymentDocs(db: Executor): Promise<Map<string, string>> {
  return new Map((await db.select({ id: letterOffsetPayments.paymentId, doc: letterOffsetPayments.doc }).from(letterOffsetPayments)).map((r) => [r.id, r.doc]))
}

// `tenancyIds` (#699): nur die Buchungen dieser Mietverhältnisse; ohne Angabe alle.
export async function offsetPaymentsOf(db: Executor, doc: string, tenancyIds?: readonly string[]): Promise<string[]> {
  const wanted = tenancyIds === undefined ? eq(letterOffsetPayments.doc, doc) : and(eq(letterOffsetPayments.doc, doc), inArray(letterOffsetPayments.tenancyId, [...tenancyIds]))
  return (await db.select({ id: letterOffsetPayments.paymentId }).from(letterOffsetPayments).where(wanted)).map((r) => r.id)
}

// Die Buchungen einer Abrechnung, je Mietverhältnis, entfallen gemeinsam; die Zeilen hier gehen mit den Zahlungen (CASCADE).
export async function dropOffsetPayments(db: Executor, doc: string, tenancyIds?: readonly string[]): Promise<number> {
  const ids = await offsetPaymentsOf(db, doc, tenancyIds)
  if (ids.length > 0) await db.delete(payments).where(inArray(payments.id, ids))
  return ids.length
}

// Die Miete der Aufrechnung tilgt nur die Grundmiete ihres Monats (`component`), die Buchung der Abrechnung trägt keinen.
export async function bindOffsetPayment(db: Executor, paymentId: string, tenancyId: string, doc: string, component: 'baseRent' | null): Promise<void> {
  if (component !== null) await db.update(payments).set({ designatedComponent: component }).where(eq(payments.id, paymentId))
  await db.insert(letterOffsetPayments).values({ paymentId, tenancyId, doc })
}
