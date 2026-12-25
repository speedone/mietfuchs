// Nachberechnungen (#1021): lesen und schreiben. Objekt und Zeitraum kommen vom Abschluss, an dem sie hängen.
import { eq, sql } from 'drizzle-orm'
import type { PeriodKey, SupplementStand } from '../../../shared/types.ts'
import { FROZEN_FORMAT, FROZEN_FORMAT_FIELD, FROZEN_VERSION_FIELD, openFrozen } from '../frozenStand.ts'
import type { Executor } from './client.ts'
import { closedSettlements, supplementarySettlements } from './schema.ts'

export type StoredSupplement = { id: string; closedId: string; propertyId: string; period: PeriodKey; createdAt: string; sentAt: string | null; stand: SupplementStand }

// Die älteste zuerst. Ein Stand aus einem neueren Format wirft wie ein Abschluss (`openFrozen`).
export async function readSupplements(db: Executor): Promise<StoredSupplement[]> {
  const rows = await db.select({ s: supplementarySettlements, propertyId: closedSettlements.propertyId, period: closedSettlements.period })
    .from(supplementarySettlements).innerJoin(closedSettlements, eq(closedSettlements.id, supplementarySettlements.closedId))
    .orderBy(supplementarySettlements.createdAt, sql`"supplementary_settlements"."rowid"`)
  return rows.flatMap(({ s, propertyId, period }) => {
    const stand = openFrozen(s.settlement)
    return stand === null ? [] : [{ id: s.id, closedId: s.closedId, propertyId, period, createdAt: s.createdAt, sentAt: s.sentAt, stand: stand as SupplementStand }]
  })
}

export async function insertSupplement(db: Executor, s: { id: string; closedId: string; createdAt: string; stand: SupplementStand }, version: string): Promise<void> {
  await db.insert(supplementarySettlements).values({
    id: s.id, closedId: s.closedId, createdAt: s.createdAt, sentAt: null,
    settlement: { ...s.stand, [FROZEN_FORMAT_FIELD]: FROZEN_FORMAT, [FROZEN_VERSION_FIELD]: version },
  })
}
export async function setSupplementSentAt(db: Executor, id: string, sentAt: string | null): Promise<void> {
  await db.update(supplementarySettlements).set({ sentAt }).where(eq(supplementarySettlements.id, id))
}
export async function removeSupplement(db: Executor, id: string): Promise<void> {
  await db.delete(supplementarySettlements).where(eq(supplementarySettlements.id, id))
}
