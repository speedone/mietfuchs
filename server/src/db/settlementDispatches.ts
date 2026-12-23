// Versand je Mieter (#699) und was sonst an einem Abschluss hängt: lesen, setzen, beim Wiederöffnen mit in den Verlauf nehmen. Ein Bezug nennt genau einen
// Abschluss (schema.ts, `closingRef`): den geltenden oder einen früheren, des Objekts oder einer Heizanlage.
import { and, eq } from 'drizzle-orm'
import type { SettlementDispatch } from '../../../shared/types.ts'
import type { Executor } from './client.ts'
import { settlementDispatches, settlementObjections } from './schema.ts'

export type ClosingKind = 'closed' | 'history' | 'heatingClosed' | 'heatingHistory'
export type ClosingTarget = { kind: ClosingKind; id: string }
type Row = typeof settlementDispatches.$inferSelect

// Die Spalte, in der ein Bezug steht.
export const CLOSING_COLUMN = { closed: 'closedId', history: 'historyId', heatingClosed: 'heatingClosedId', heatingHistory: 'heatingHistoryId' } as const satisfies Record<ClosingKind, keyof Row>

const dispatchOf = (r: Row): SettlementDispatch => ({ tenancyId: r.tenancyId, ownDate: r.ownDate, sentAt: r.sentAt, delivery: r.delivery })

// Alle Zeilen einer Art, je Abschluss. Eine Abfrage je Leser, denn die Sammlungen des Bestands lesen alles.
export async function dispatchesByClosing(db: Executor, kind: ClosingKind): Promise<ReadonlyMap<string, SettlementDispatch[]>> {
  const out = new Map<string, SettlementDispatch[]>()
  for (const r of await db.select().from(settlementDispatches)) {
    const id = r[CLOSING_COLUMN[kind]]
    if (id === null) continue
    const list = out.get(id)
    if (list) list.push(dispatchOf(r))
    else out.set(id, [dispatchOf(r)])
  }
  return out
}

// Als Feld eines Abschlusses: nur, wenn es Zeilen gibt (ein neues Feld steht im Bestand nur mit einem Wert).
export const dispatchesIn = (all: ReadonlyMap<string, SettlementDispatch[]>, id: string): { dispatches?: SettlementDispatch[] } => {
  const own = all.get(id)
  return own ? { dispatches: own } : {}
}

// Ohne Abweichung und ohne Notiz gibt es keine Zeile: Dann gilt wieder das gemeinsame Datum.
export async function setDispatch(db: Executor, target: ClosingTarget, dispatch: SettlementDispatch, newId: () => string): Promise<void> {
  const column = CLOSING_COLUMN[target.kind]
  const own = and(eq(settlementDispatches[column], target.id), eq(settlementDispatches.tenancyId, dispatch.tenancyId))
  if (!dispatch.ownDate && dispatch.delivery === null) {
    await db.delete(settlementDispatches).where(own)
    return
  }
  // Eine vorhandene Zeile ändern statt ersetzen: Der Verlauf zeigt dann alt und neu.
  const [row] = await db.select({ id: settlementDispatches.id }).from(settlementDispatches).where(own)
  if (row) await db.update(settlementDispatches).set(dispatch).where(eq(settlementDispatches.id, row.id))
  else await db.insert(settlementDispatches).values({ id: newId(), [column]: target.id, ...dispatch })
}

// Beim Wiederöffnen, nach dem Anlegen der Zeile im Verlauf und vor dem Löschen des Abschlusses (sonst nähme die Kaskade
// die Angaben mit).
export async function moveClosingRows(tx: Executor, heating: boolean, closedId: string, historyId: string): Promise<void> {
  const from = heating ? 'heatingClosedId' : 'closedId'
  const to = heating ? 'heatingHistoryId' : 'historyId'
  await tx.update(settlementDispatches).set({ [from]: null, [to]: historyId }).where(eq(settlementDispatches[from], closedId))
  // #1016: Eine Einwendung bleibt bei der Fassung, gegen die sie sich richtet.
  await tx.update(settlementObjections).set({ [from]: null, [to]: historyId }).where(eq(settlementObjections[from], closedId))
}
