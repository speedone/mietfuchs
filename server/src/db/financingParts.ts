// Die Zuordnung zur Finanzierung (`cost_item_financing`, #1148) gilt für die ganze Rechnung: Wird sie aufgeteilt oder werden
// Teile zusammengelegt (repository.ts), geht sie mit, sonst zählten Zinsen im Bericht still doppelt.
import { inArray } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { costItemFinancing } from './schema.ts'
import type { ItemFinancing } from '../../../shared/types.ts'

export type CarriedFinancing = Pick<ItemFinancing, 'decision' | 'loanId'> | 'conflict' | null

// Die gemeinsame Zuordnung der bisherigen Teile; einer ohne Angabe widerspricht nicht. Vor dem Löschen lesen (CASCADE).
export async function financingOf(tx: Executor, ids: readonly string[]): Promise<CarriedFinancing> {
  const rows = await tx.select().from(costItemFinancing).where(inArray(costItemFinancing.costItemId, [...ids]))
  const first = rows[0]
  if (first === undefined) return null
  return rows.some((r) => r.decision !== first.decision || r.loanId !== first.loanId) ? 'conflict' : { decision: first.decision, loanId: first.loanId }
}
export async function giveFinancing(tx: Executor, ids: readonly string[], financing: CarriedFinancing): Promise<void> {
  if (financing === null || financing === 'conflict') return
  for (const costItemId of ids) await tx.insert(costItemFinancing).values({ costItemId, ...financing }).onConflictDoNothing()
}
