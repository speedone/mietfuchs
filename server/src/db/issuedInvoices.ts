// Das Archiv der ausgestellten Rechnungen (#316, Plan E8/E9): **nur anfügen, nie ändern, nie löschen**. Deshalb gibt
// es hier kein UPDATE und kein DELETE; eine Berichtigung ist eine neue Zeile der Art `K` mit `corrects`. Jede Zeile
// trägt die Sperre nach § 14b UStG (`retentionLock`), ein Rücksprung und ein Einspielen holen sie zurück
// (retention.ts). Ohne Fremdschlüssel (Muster `documents.equipment_id`): Eine ausgestellte Rechnung bleibt, auch wenn
// Mietverhältnis oder Objekt später gelöscht werden.
import { asc, eq } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { issuedInvoices } from './schema.ts'
import { retentionLock } from '../retention.ts'

export type IssuedInvoiceRow = typeof issuedInvoices.$inferSelect
export type NewIssuedInvoice = Omit<IssuedInvoiceRow, 'lockedUntil' | 'lockRule'> & { issuedOn: string }

// Fügt eine Rechnung an; die Sperre rechnet sich aus dem Tag der Ausstellung (`issuedOn`, örtlich; `issuedAt` ist UTC). Eine vergebene Nummer kommt nicht
// wieder (Primärschlüssel).
export async function appendIssuedInvoice(db: Executor, row: NewIssuedInvoice): Promise<IssuedInvoiceRow> {
  const { issuedOn, ...values } = row
  const full: IssuedInvoiceRow = { ...values, ...retentionLock(issuedOn) }
  await db.insert(issuedInvoices).values(full)
  return full
}

export async function readIssuedInvoices(db: Executor, tenancyId?: string): Promise<IssuedInvoiceRow[]> {
  const query = db.select().from(issuedInvoices)
  return tenancyId === undefined
    ? query.orderBy(asc(issuedInvoices.issuedAt), asc(issuedInvoices.number))
    : query.where(eq(issuedInvoices.tenancyId, tenancyId)).orderBy(asc(issuedInvoices.issuedAt), asc(issuedInvoices.number))
}
