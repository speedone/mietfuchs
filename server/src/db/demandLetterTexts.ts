// Die Vorlagen der freien Texte in Zahlungserinnerungen und im Schreiben zur Forderung (#1225), je Ebene (alle Objekte,
// Objekt), wie rentLetterTexts.ts: `null` nimmt die Zeile weg (die Ebene darüber gilt), ein fehlender Baustein bleibt. Geprüft
// wird vorher (`parseDemandLetterTexts`).
import { and, eq } from 'drizzle-orm'
import type { DemandLetterKind, DemandLetterBlock } from '../../../shared/types.ts'
import type { DemandLetterTexts } from '../../../shared/demandLetterTexts.ts'
import type { Executor } from './client.ts'
import { propertyDemandLetterTexts, demandLetterTexts } from './schema.ts'

export type DemandTextChanges = Partial<Record<DemandLetterBlock, string | null>>

const asTexts = (rows: { block: DemandLetterBlock, text: string }[]): DemandLetterTexts => Object.fromEntries(rows.map((r) => [r.block, r.text]))

export async function readInstallationDemandLetterTexts(db: Executor, kind: DemandLetterKind): Promise<DemandLetterTexts> {
  return asTexts(await db.select({ block: demandLetterTexts.block, text: demandLetterTexts.text }).from(demandLetterTexts).where(eq(demandLetterTexts.kind, kind)))
}

export async function readPropertyDemandLetterTexts(db: Executor, propertyId: string, kind: DemandLetterKind): Promise<DemandLetterTexts> {
  return asTexts(await db.select({ block: propertyDemandLetterTexts.block, text: propertyDemandLetterTexts.text }).from(propertyDemandLetterTexts)
    .where(and(eq(propertyDemandLetterTexts.propertyId, propertyId), eq(propertyDemandLetterTexts.kind, kind))))
}

export async function saveInstallationDemandLetterTexts(db: Executor, kind: DemandLetterKind, changes: DemandTextChanges): Promise<void> {
  for (const [block, text] of Object.entries(changes) as [DemandLetterBlock, string | null][]) {
    if (text === null) await db.delete(demandLetterTexts).where(and(eq(demandLetterTexts.kind, kind), eq(demandLetterTexts.block, block)))
    else await db.insert(demandLetterTexts).values({ kind, block, text }).onConflictDoUpdate({ target: [demandLetterTexts.kind, demandLetterTexts.block], set: { text } })
  }
}

export async function savePropertyDemandLetterTexts(db: Executor, propertyId: string, kind: DemandLetterKind, changes: DemandTextChanges): Promise<void> {
  for (const [block, text] of Object.entries(changes) as [DemandLetterBlock, string | null][]) {
    const where = and(eq(propertyDemandLetterTexts.propertyId, propertyId), eq(propertyDemandLetterTexts.kind, kind), eq(propertyDemandLetterTexts.block, block))
    if (text === null) await db.delete(propertyDemandLetterTexts).where(where)
    else await db.insert(propertyDemandLetterTexts).values({ propertyId, kind, block, text }).onConflictDoUpdate({ target: [propertyDemandLetterTexts.propertyId, propertyDemandLetterTexts.kind, propertyDemandLetterTexts.block], set: { text } })
  }
}
