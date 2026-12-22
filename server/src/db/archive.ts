// Objekte archivieren (#802, Entwurf 2026-12-05 Abschnitt 15): Übergang von Nutzen und Lasten, Grund und beim Verkauf
// freiwillig der Tag des Kaufvertrags, nur über `PUT /api/properties/:id/archive`. `archivedOn: null` stellt wieder her und
// leert alle drei. Gelesen werden die Spalten von der Rechnung nur über `rentTransferMonth` (#1161, shared/archive.ts).
import { eq } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { isCalendarDay } from './repository.ts'
import { ARCHIVE_REASONS, properties } from './schema.ts'
import type { ArchiveReason } from '../../../shared/types.ts'

export class ArchiveError extends Error {
  status = 400
}

export type ArchiveChange = { archivedOn: string | null, archiveReason: ArchiveReason | null, saleContractOn: string | null }

export function archiveChangeOf(body: Record<string, unknown>): ArchiveChange {
  if (body.archivedOn === null) return { archivedOn: null, archiveReason: null, saleContractOn: null }
  if (typeof body.archivedOn !== 'string' || !isCalendarDay(body.archivedOn)) throw new ArchiveError('Bitte geben Sie den Tag des Übergangs von Nutzen und Lasten an.')
  const reason = body.reason
  if (typeof reason !== 'string' || !(ARCHIVE_REASONS as readonly string[]).includes(reason)) throw new ArchiveError('Bitte wählen Sie den Grund: verkauft, übertragen, selbst genutzt oder sonstiges.')
  const sale = body.saleContractOn
  if (sale !== undefined && sale !== null && sale !== '') {
    if (reason !== 'verkauft') throw new ArchiveError('Einen Kaufvertrag gibt es nur beim Grund „verkauft“.')
    if (typeof sale !== 'string' || !isCalendarDay(sale)) throw new ArchiveError('„Kaufvertrag vom“ ist kein Datum. Bitte wählen Sie es im Kalender oder lassen Sie das Feld leer.')
  }
  return { archivedOn: body.archivedOn, archiveReason: reason as ArchiveReason, saleContractOn: typeof sale === 'string' && sale !== '' ? sale : null }
}

export async function archiveProperty(db: Executor, id: string, change: ArchiveChange): Promise<boolean> {
  const [row] = await db.select({ id: properties.id }).from(properties).where(eq(properties.id, id))
  if (!row) return false
  await db.update(properties).set(change).where(eq(properties.id, id))
  return true
}
