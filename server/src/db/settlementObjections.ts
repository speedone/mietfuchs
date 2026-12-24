// Einwendungen des Mieters (#1016): lesen und schreiben. Jede hängt an der Fassung der Abrechnung, gegen die sie sich
// richtet (schema.ts, `closingRef`), und wandert beim Wiederöffnen mit ihr in den Verlauf (`moveClosingRows`). Welche Fassung
// ein Mieter bekommen hat und wann seine Frist endet, rechnet objections.ts.
import { eq, inArray, sql } from 'drizzle-orm'
import type { ObjectionStatus, PeriodKey, SettlementDispatch } from '../../../shared/types.ts'
import type { Executor } from './client.ts'
import { requireUnchanged } from './repository.ts'
import { closedHeatingSettlementHistory, closedHeatingSettlements, closedSettlementHistory, closedSettlements, settlementObjections } from './schema.ts'
import { CLOSING_COLUMN, dispatchesByClosing, dispatchesIn, type ClosingKind, type ClosingTarget } from './settlementDispatches.ts'

export type StoredObjection = { id: string; tenancyId: string; tenantName: string; receivedOn: string; status: ObjectionStatus; note: string | null; closing: ClosingTarget }
export type ObjectionValues = Pick<StoredObjection, 'receivedOn' | 'status' | 'note'>

const KINDS = Object.keys(CLOSING_COLUMN) as ClosingKind[]
export async function readObjections(db: Executor): Promise<StoredObjection[]> {
  return (await db.select().from(settlementObjections).orderBy(settlementObjections.receivedOn, sql`rowid`)).flatMap((r) => {
    const kind = KINDS.find((k) => r[CLOSING_COLUMN[k]] !== null)
    const id = kind && r[CLOSING_COLUMN[kind]]
    return kind && id ? [{ id: r.id, tenancyId: r.tenancyId, tenantName: r.tenantName, receivedOn: r.receivedOn, status: r.status, note: r.note, closing: { kind, id } }] : []
  })
}

export async function insertObjection(db: Executor, o: StoredObjection): Promise<void> {
  const { closing, ...values } = o
  await db.insert(settlementObjections).values({ ...values, [CLOSING_COLUMN[closing.kind]]: closing.id })
}

// `closing`: die Fassung nach dem Tag des Eingangs, sie wechselt mit ihm.
// Verglichen werden nur die Angaben des Fensters (`ifUnchanged`): Versand und Frist daneben sind gerechnet.
export async function updateObjection(db: Executor, current: StoredObjection, values: ObjectionValues, body: unknown, closing: ClosingTarget): Promise<void> {
  requireUnchanged('Die Einwendung', { receivedOn: current.receivedOn, status: current.status, note: current.note }, values, body)
  await db.update(settlementObjections).set({ ...values, ...Object.fromEntries(KINDS.map((k) => [CLOSING_COLUMN[k], k === closing.kind ? closing.id : null])) }).where(eq(settlementObjections.id, current.id))
}

export async function removeObjection(db: Executor, id: string): Promise<void> {
  await db.delete(settlementObjections).where(eq(settlementObjections.id, id))
}

// Der Abschluss einer Einwendung ohne den eingefrorenen Stand (`owner`: Objekt bzw. Heizanlage). Für „Demnächst fällig“: Der
// Verlauf steht nicht im gemerkten Bestand, und seine Stände zu lesen kostete je Objekt.
export type ObjectionClosing = { objection: StoredObjection; owner: string; period: PeriodKey; sentAt: string | null; dispatches?: SettlementDispatch[] }
export const openObjections = async (db: Executor): Promise<ObjectionClosing[]> => objectionClosings(db, (await readObjections(db)).filter((o) => o.status === 'open'))
export async function objectionClosings(db: Executor, objections: readonly StoredObjection[]): Promise<ObjectionClosing[]> {
  const out: ObjectionClosing[] = []
  for (const kind of KINDS) {
    const of = objections.filter((o) => o.closing.kind === kind)
    if (of.length === 0) continue
    const ids = [...new Set(of.map((o) => o.closing.id))]
    const rows = new Map((await closingRows(db, kind, ids)).map((r) => [r.id, r]))
    const dispatches = await dispatchesByClosing(db, kind)
    for (const objection of of) {
      const r = rows.get(objection.closing.id)
      if (r) out.push({ objection, owner: r.owner, period: r.period, sentAt: r.sentAt, ...dispatchesIn(dispatches, r.id) })
    }
  }
  return out
}
function closingRows(db: Executor, kind: ClosingKind, ids: string[]): Promise<{ id: string; owner: string; period: PeriodKey; sentAt: string | null }[]> {
  if (kind === 'closed' || kind === 'history') {
    const t = kind === 'closed' ? closedSettlements : closedSettlementHistory
    return db.select({ id: t.id, owner: t.propertyId, period: t.period, sentAt: t.sentAt }).from(t).where(inArray(t.id, ids))
  }
  const t = kind === 'heatingClosed' ? closedHeatingSettlements : closedHeatingSettlementHistory
  return db.select({ id: t.id, owner: t.plantId, period: t.period, sentAt: t.sentAt }).from(t).where(inArray(t.id, ids))
}
