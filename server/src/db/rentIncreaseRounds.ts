// Runden der Mieterhöhung (#1154): `rent_increase_rounds` und die Zugehörigkeit je Schreiben. Eine Runde ist nur ein Name mit
// Tag; Stand und Summen kommen immer aus den Schreiben. Eine Runde ohne Schreiben gibt es für niemanden: Wer das letzte
// herausnimmt oder löscht, löst sie auf. Geht das letzte mit seinem Mietverhältnis, bleibt nur ihre Zeile zurück, damit ein
// Rücksprung beides wiederfindet; gelesen wird sie nicht.
import { eq, inArray } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { monthName } from '../../../shared/monthlyInfo.ts'
import { ROUND_NAME_MAX_LENGTH } from '../../../shared/rentIncreaseGroup.ts'
import { cleanFeature } from '../../../shared/unitFeatures.ts'
import type { RentIncreaseRound, RentIncreaseRoundChange } from '../../../shared/types.ts'
import { compareText } from '../apportion.ts'
import type { Executor } from './client.ts'
import { currentGroupId, retitleCurrentGroup } from './journal.ts'
import { INSERTION_ORDER } from './read.ts'
import { rentIncreaseRoundLetters, rentIncreaseRounds, rentIncreases } from './schema.ts'

export class RentRoundError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export type RoundsOfLetters = { rounds: RentIncreaseRound[]; roundOf: Map<string, string> }

// Alle Runden mit mindestens einem Schreiben, die jüngste zuerst, und die Runde je Schreiben.
export async function readRentIncreaseRounds(db: Executor): Promise<RoundsOfLetters> {
  const links = await db.select().from(rentIncreaseRoundLetters)
  const roundOf = new Map(links.map((l) => [l.increaseId, l.roundId]))
  const used = new Set(roundOf.values())
  const rows = await db.select().from(rentIncreaseRounds).orderBy(INSERTION_ORDER)
  // Umgedreht vor dem Sortieren: am selben Tag die zuletzt angelegte zuerst
  return { rounds: rows.filter((r) => used.has(r.id)).reverse().sort((a, b) => compareText(b.createdOn, a.createdOn)), roundOf }
}

// Wie bei den Merkmalen: Unsichtbare Zeichen ergäben zwei gleich aussehende Namen oder einen, den niemand sieht
const cleanName = (v: unknown): string => (typeof v === 'string' ? cleanFeature(v) : '')
const nameKey = (name: string): string => name.toLowerCase()
function nameOf(v: unknown, rounds: readonly RentIncreaseRound[], self: string | null): string {
  const name = cleanName(v)
  if (name === '') throw new RentRoundError(400, 'Bitte geben Sie der Runde einen Namen.')
  if (name.length > ROUND_NAME_MAX_LENGTH) throw new RentRoundError(400, `Der Name der Runde ist zu lang (höchstens ${ROUND_NAME_MAX_LENGTH} Zeichen).`)
  if (rounds.some((r) => r.id !== self && nameKey(r.name) === nameKey(name))) throw new RentRoundError(409, `Eine Runde „${name}“ gibt es schon. Bitte wählen Sie einen anderen Namen.`)
  return name
}
function idsOf(v: unknown): string[] {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === 'string')) throw new RentRoundError(400, 'Die Auswahl der Schreiben ist nicht lesbar. Bitte laden Sie die Seite neu.')
  return [...new Set(v)]
}
function roundById(rounds: readonly RentIncreaseRound[], id: string): RentIncreaseRound {
  const round = rounds.find((r) => r.id === id)
  if (!round) throw new RentRoundError(404, 'Diese Runde gibt es nicht (mehr). Bitte laden Sie die Seite neu; geändert wurde nichts.')
  return round
}
const lettersText = (n: number): string => (n === 1 ? '1 Schreiben' : `${n} Schreiben`)

export async function dropRoundIfEmpty(tx: Executor, roundId: string): Promise<boolean> {
  const [left] = await tx.select().from(rentIncreaseRoundLetters).where(eq(rentIncreaseRoundLetters.roundId, roundId)).limit(1)
  if (left) return false
  await tx.delete(rentIncreaseRounds).where(eq(rentIncreaseRounds.id, roundId))
  return true
}

// Die Schreiben in diese Runde; wer schon in einer anderen steht, wechselt. Gibt die Zahl der geänderten zurück.
async function assign(tx: Executor, roundId: string, ids: readonly string[], roundOf: ReadonlyMap<string, string>): Promise<number> {
  const known = ids.length > 0 ? new Set((await tx.select({ id: rentIncreases.id }).from(rentIncreases).where(inArray(rentIncreases.id, [...ids]))).map((r) => r.id)) : new Set<string>()
  if (ids.some((id) => !known.has(id))) throw new RentRoundError(404, 'Eines der gewählten Schreiben gibt es nicht (mehr). Bitte laden Sie die Seite neu; geändert wurde nichts.')
  const left = new Set<string>()
  let count = 0
  for (const increaseId of ids) {
    const before = roundOf.get(increaseId)
    if (before === roundId) continue
    count++
    if (before === undefined) await tx.insert(rentIncreaseRoundLetters).values({ increaseId, roundId })
    else {
      await tx.update(rentIncreaseRoundLetters).set({ roundId }).where(eq(rentIncreaseRoundLetters.increaseId, increaseId))
      left.add(before)
    }
  }
  for (const id of left) await dropRoundIfEmpty(tx, id)
  return count
}

// Die Runde einer Gruppe, in der Transaktion der Schreiben. Ist der Name schon vergeben, mit Nummer.
export async function createGroupRound(tx: Executor, day: string, increaseIds: readonly string[]): Promise<RentIncreaseRound> {
  const { rounds, roundOf } = await readRentIncreaseRounds(tx)
  const taken = new Set(rounds.map((r) => nameKey(r.name)))
  const base = `Mieterhöhung ${monthName(day.slice(0, 7))}`
  let name = base
  for (let n = 2; taken.has(nameKey(name)); n++) name = `${base} (${n})`
  const round: RentIncreaseRound = { id: randomUUID(), name, createdOn: day }
  await tx.insert(rentIncreaseRounds).values(round)
  await assign(tx, round.id, increaseIds, roundOf)
  return round
}

// Eine Runde aus vorhandenen Schreiben.
export async function createRound(tx: Executor, day: string, body: { name?: unknown; increaseIds?: unknown }): Promise<RentIncreaseRoundChange> {
  const { rounds, roundOf } = await readRentIncreaseRounds(tx)
  const name = nameOf(body.name, rounds, null)
  const ids = idsOf(body.increaseIds)
  if (ids.length === 0) throw new RentRoundError(400, 'Wählen Sie mindestens ein Schreiben für die Runde.')
  const id = randomUUID()
  await tx.insert(rentIncreaseRounds).values({ id, name, createdOn: day })
  const count = await assign(tx, id, ids, roundOf)
  await retitleCurrentGroup(tx, `Runde „${name}“ aus ${lettersText(count)} gebildet`)
  return { id, name, count, groupId: await currentGroupId(tx) }
}

export async function renameRound(tx: Executor, id: string, body: { name?: unknown }): Promise<RentIncreaseRoundChange> {
  const { rounds } = await readRentIncreaseRounds(tx)
  const round = roundById(rounds, id)
  const name = nameOf(body.name, rounds, id)
  if (name !== round.name) {
    await tx.update(rentIncreaseRounds).set({ name }).where(eq(rentIncreaseRounds.id, id))
    await retitleCurrentGroup(tx, `Runde „${round.name}“ in „${name}“ umbenannt`)
  }
  return { id, name, count: 0, groupId: name === round.name ? null : await currentGroupId(tx) }
}

// Schreiben zuordnen und herausnehmen, in einem Schritt. Wird die Runde dabei leer, gibt es sie danach nicht mehr (`id: null`).
export async function changeRoundLetters(tx: Executor, id: string, body: { add?: unknown; remove?: unknown }): Promise<RentIncreaseRoundChange> {
  const { rounds, roundOf } = await readRentIncreaseRounds(tx)
  const round = roundById(rounds, id)
  const added = await assign(tx, id, idsOf(body.add), roundOf)
  const out = idsOf(body.remove).filter((x) => roundOf.get(x) === id)
  if (out.length > 0) await tx.delete(rentIncreaseRoundLetters).where(inArray(rentIncreaseRoundLetters.increaseId, out))
  const count = added + out.length
  if (count === 0) return { id, name: round.name, count, groupId: null }
  const gone = await dropRoundIfEmpty(tx, id)
  await retitleCurrentGroup(tx, [
    ...(added > 0 ? [`${lettersText(added)} der Runde „${round.name}“ zugeordnet`] : []),
    ...(out.length > 0 ? [`${lettersText(out.length)} aus der Runde „${round.name}“ genommen`] : []),
  ].join(', '))
  return { id: gone ? null : id, name: round.name, count, groupId: await currentGroupId(tx) }
}

// Auflösen: Runde und Zugehörigkeit gehen, die Schreiben bleiben, wie sie sind.
export async function dissolveRound(tx: Executor, id: string): Promise<RentIncreaseRoundChange> {
  const { rounds, roundOf } = await readRentIncreaseRounds(tx)
  const round = roundById(rounds, id)
  await tx.delete(rentIncreaseRoundLetters).where(eq(rentIncreaseRoundLetters.roundId, id))
  await tx.delete(rentIncreaseRounds).where(eq(rentIncreaseRounds.id, id))
  const count = [...roundOf.values()].filter((r) => r === id).length
  await retitleCurrentGroup(tx, `Runde „${round.name}“ aufgelöst (${lettersText(count)} ${count === 1 ? 'bleibt' : 'bleiben'})`)
  return { id: null, name: round.name, count, groupId: await currentGroupId(tx) }
}

// Nach dem Löschen eines Entwurfs: War er der letzte seiner Runde, geht sie mit.
export async function roundIdOfLetter(db: Executor, increaseId: string): Promise<string | null> {
  const [row] = await db.select().from(rentIncreaseRoundLetters).where(eq(rentIncreaseRoundLetters.increaseId, increaseId))
  return row?.roundId ?? null
}
