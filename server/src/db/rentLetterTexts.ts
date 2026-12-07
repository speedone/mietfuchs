// Die Vorlagen der freien Texte im Schreiben einer Mieterhöhung (#793), je Ebene (alle Objekte, Objekt). Mechanisch wie
// die Texte des Anschreibens (letters.ts): Was ein Text darf, prüft shared/rentLetterTexts.ts (`parseRentLetterTexts`),
// bevor hier geschrieben wird. Ein Baustein mit Text setzt ihn, mit `null` entfällt die Zeile (die Ebene darüber gilt),
// ein fehlender bleibt, wie er war. Getrennt nach Art (Durchsicht S1): Vergleichsmiete und Indexmiete haben je eigene.
import { and, eq } from 'drizzle-orm'
import type { RentIncreaseKind, RentLetterBlock, RentLetterTexts } from '../../../shared/types.ts'
import type { Executor } from './client.ts'
import { propertyRentLetterTexts, rentLetterTexts } from './schema.ts'

export type RentTextChanges = Partial<Record<RentLetterBlock, string | null>>

const asTexts = (rows: { block: RentLetterBlock, text: string }[]): RentLetterTexts => Object.fromEntries(rows.map((r) => [r.block, r.text]))

export async function readInstallationRentLetterTexts(db: Executor, kind: RentIncreaseKind): Promise<RentLetterTexts> {
  return asTexts(await db.select({ block: rentLetterTexts.block, text: rentLetterTexts.text }).from(rentLetterTexts).where(eq(rentLetterTexts.kind, kind)))
}

export async function readPropertyRentLetterTexts(db: Executor, propertyId: string, kind: RentIncreaseKind): Promise<RentLetterTexts> {
  return asTexts(await db.select({ block: propertyRentLetterTexts.block, text: propertyRentLetterTexts.text }).from(propertyRentLetterTexts)
    .where(and(eq(propertyRentLetterTexts.propertyId, propertyId), eq(propertyRentLetterTexts.kind, kind))))
}

export async function saveInstallationRentLetterTexts(db: Executor, kind: RentIncreaseKind, changes: RentTextChanges): Promise<void> {
  for (const [block, text] of Object.entries(changes) as [RentLetterBlock, string | null][]) {
    if (text === null) await db.delete(rentLetterTexts).where(and(eq(rentLetterTexts.kind, kind), eq(rentLetterTexts.block, block)))
    else await db.insert(rentLetterTexts).values({ kind, block, text }).onConflictDoUpdate({ target: [rentLetterTexts.kind, rentLetterTexts.block], set: { text } })
  }
}

export async function savePropertyRentLetterTexts(db: Executor, propertyId: string, kind: RentIncreaseKind, changes: RentTextChanges): Promise<void> {
  for (const [block, text] of Object.entries(changes) as [RentLetterBlock, string | null][]) {
    const where = and(eq(propertyRentLetterTexts.propertyId, propertyId), eq(propertyRentLetterTexts.kind, kind), eq(propertyRentLetterTexts.block, block))
    if (text === null) await db.delete(propertyRentLetterTexts).where(where)
    else await db.insert(propertyRentLetterTexts).values({ propertyId, kind, block, text }).onConflictDoUpdate({ target: [propertyRentLetterTexts.propertyId, propertyRentLetterTexts.kind, propertyRentLetterTexts.block], set: { text } })
  }
}
