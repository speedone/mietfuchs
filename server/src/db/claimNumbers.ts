// Nummern der Forderungen (#1250) lesen und schreiben. Aus dem Fenster der Forderung kommt die Nummer mit der Forderung
// (`claimNumberIn`), aus dem Druckfenster für sich, dort auch zur Kleinreparatur (`saveClaimNumbers`).
import { and, asc, eq } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { claimNumbers } from './schema.ts'
import { TenantClaimError, NO_TENANT_CLAIM } from './tenantClaims.ts'
import { claimNumberOf, claimNumberProblem, type ClaimNumber } from '../../../shared/claimNumber.ts'

export async function readClaimNumbers(db: Executor): Promise<ClaimNumber[]> {
  return db.select().from(claimNumbers).orderBy(asc(claimNumbers.tenancyId), asc(claimNumbers.designation))
}

// Die geprüfte Nummer, `null` für keine.
function checked(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string') throw new TenantClaimError(400, 'Die Nummer ist ein Text.')
  const problem = claimNumberProblem(value)
  if (problem !== null) throw new TenantClaimError(400, problem)
  return claimNumberOf(value) || null
}
// Die Nummer im Rumpf der Forderung; `undefined`: nicht genannt, sie bleibt.
export const claimNumberIn = (body: Record<string, unknown>): string | null | undefined => (Object.hasOwn(body, 'number') ? checked(body.number) : undefined)

export async function writeClaimNumber(db: Executor, tenancyId: string, designation: string, number: string | null): Promise<void> {
  if (number === null) await db.delete(claimNumbers).where(and(eq(claimNumbers.tenancyId, tenancyId), eq(claimNumbers.designation, designation)))
  else await db.insert(claimNumbers).values({ tenancyId, designation, number }).onConflictDoUpdate({ target: [claimNumbers.tenancyId, claimNumbers.designation], set: { number } })
}

export const CLAIM_NUMBER_CHANGED = 'Die Nummer dieser Forderung wurde inzwischen geändert. Bitte schließen Sie das Fenster, laden Sie die Seite neu und drucken Sie dann; gespeichert wurde nichts.'
// `numbers`: je Forderung die neue Nummer und die, die das Fenster kannte (`previous`). Ganz oder gar nicht: Der Aufrufer
// schreibt in einer Transaktion. `known`: die Forderungen dieses Mietverhältnisses.
export async function saveClaimNumbers(db: Executor, tenancyId: string, numbers: unknown, known: ReadonlySet<string>): Promise<void> {
  if (!Array.isArray(numbers)) throw new TenantClaimError(400, 'Es fehlen die Nummern der Forderungen.')
  const stored = new Map((await readClaimNumbers(db)).filter((n) => n.tenancyId === tenancyId).map((n) => [n.designation, n.number]))
  for (const entry of numbers) {
    const { designation, number, previous }: Record<string, unknown> = typeof entry === 'object' && entry !== null ? { ...entry } : {}
    if (typeof designation !== 'string' || !known.has(designation)) throw new TenantClaimError(404, NO_TENANT_CLAIM)
    const next = checked(number)
    const now = stored.get(designation) ?? null
    if (now === next) continue
    if (now !== (previous ?? null)) throw new TenantClaimError(409, CLAIM_NUMBER_CHANGED)
    await writeClaimNumber(db, tenancyId, designation, next)
  }
}
