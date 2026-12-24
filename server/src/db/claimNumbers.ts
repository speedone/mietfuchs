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
const claimNumberIn = (body: Record<string, unknown>): string | null | undefined => (Object.hasOwn(body, 'number') ? checked(body.number) : undefined)

async function writeClaimNumber(db: Executor, tenancyId: string, designation: string, number: string | null): Promise<void> {
  if (number === null) await db.delete(claimNumbers).where(and(eq(claimNumbers.tenancyId, tenancyId), eq(claimNumbers.designation, designation)))
  else await db.insert(claimNumbers).values({ tenancyId, designation, number }).onConflictDoUpdate({ target: [claimNumbers.tenancyId, claimNumbers.designation], set: { number } })
}

export const CLAIM_NUMBER_CHANGED = 'Die Nummer dieser Forderung wurde inzwischen geändert. Bitte schließen Sie das Fenster, laden Sie die Seite neu und versuchen Sie es dann noch einmal; gespeichert wurde nichts.'
// `previous`: die Nummer, die das Fenster kannte, ohne Angabe keine. Steht inzwischen eine andere da, ist sie vielleicht schon gedruckt.
async function changeClaimNumber(db: Executor, c: { tenancyId: string; designation: string; stored: string | null; next: string | null; previous: unknown }): Promise<void> {
  if (c.stored === c.next) return
  if (c.stored !== (c.previous ?? null)) throw new TenantClaimError(409, CLAIM_NUMBER_CHANGED)
  await writeClaimNumber(db, c.tenancyId, c.designation, c.next)
}
// Die Nummer aus dem Fenster der Forderung (`number`, dazu `previousNumber`); nicht genannt, bleibt sie.
export async function saveClaimNumber(db: Executor, tenancyId: string, designation: string, body: Record<string, unknown>): Promise<void> {
  const next = claimNumberIn(body)
  if (next === undefined) return
  const stored = (await readClaimNumbers(db)).find((n) => n.tenancyId === tenancyId && n.designation === designation)?.number ?? null
  await changeClaimNumber(db, { tenancyId, designation, stored, next, previous: body.previousNumber })
}
// `numbers`: je Forderung die neue Nummer und die, die das Fenster kannte (`previous`). Ganz oder gar nicht: Der Aufrufer
// schreibt in einer Transaktion. `known`: die Forderungen dieses Mietverhältnisses.
export async function saveClaimNumbers(db: Executor, tenancyId: string, numbers: unknown, known: ReadonlySet<string>): Promise<void> {
  if (!Array.isArray(numbers)) throw new TenantClaimError(400, 'Es fehlen die Nummern der Forderungen.')
  const stored = new Map((await readClaimNumbers(db)).filter((n) => n.tenancyId === tenancyId).map((n) => [n.designation, n.number]))
  for (const entry of numbers) {
    const { designation, number, previous }: Record<string, unknown> = typeof entry === 'object' && entry !== null ? { ...entry } : {}
    if (typeof designation !== 'string' || !known.has(designation)) throw new TenantClaimError(404, NO_TENANT_CLAIM)
    await changeClaimNumber(db, { tenancyId, designation, stored: stored.get(designation) ?? null, next: checked(number), previous })
  }
}
