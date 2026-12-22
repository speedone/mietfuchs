// Merkmale der Wohnung (#1156): Begriffe je Einheit in `unit_features`, Regeln in shared/unitFeatures.ts. Ein Begriff gilt
// über alle Objekte und hat keine eigene Zeile: Es gibt ihn, solange eine Einheit ihn trägt. Dass er überall gleich
// geschrieben ist, hält `writeUnitFeatures` beim Speichern und der eine Schritt beim Umbenennen.
import { and, eq } from 'drizzle-orm'
import { compareName } from '../../../shared/compareName.ts'
import type { UnitFeatureCount } from '../../../shared/types.ts'
import { cleanFeature, FEATURES_PER_UNIT, featureKey, featureProblem, isInvisible, TOO_MANY_FEATURES, uniqueFeatures } from '../../../shared/unitFeatures.ts'
import type { Database, Executor } from './client.ts'
import { currentGroupId, retitleCurrentGroup } from './journal.ts'
import { INSERTION_ORDER } from './read.ts'
import { unitFeatures } from './schema.ts'

// `question`: eine Rückfrage, die mit `merge` bestätigt wird
export class UnitFeatureError extends Error {
  readonly status: number
  readonly question: 'mergeFeature' | undefined
  constructor(status: number, message: string, question?: 'mergeFeature') {
    super(message)
    this.status = status
    this.question = question
  }
}

// Aus einem Rumpf: ganz ersetzt, `null` oder leer entfernt. Was keine Liste von Begriffen ist, wird abgelehnt und nicht
// still geleert.
export function readFeatures(v: unknown): string[] | undefined {
  if (v === null || v === undefined) return undefined
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === 'string')) throw new UnitFeatureError(400, 'Die Merkmale der Einheit sind keine Liste von Begriffen. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.')
  const names = uniqueFeatures(v)
  for (const n of [...v.filter(isInvisible), ...names]) {
    const problem = featureProblem(n)
    if (problem !== null) throw new UnitFeatureError(400, problem)
  }
  if (names.length > FEATURES_PER_UNIT) throw new UnitFeatureError(400, TOO_MANY_FEATURES)
  return names.length > 0 ? names.sort(compareName) : undefined
}

const allRows = (db: Executor) => db.select().from(unitFeatures).orderBy(INSERTION_ORDER)

export async function writeUnitFeatures(db: Executor, unitId: string, features: readonly string[] | undefined): Promise<void> {
  // Vor dem Löschen gelesen: Auch die eigene bisherige Schreibweise ist eine erste Verwendung.
  const known = features && features.length > 0 ? (await allRows(db)).map((r) => r.feature) : []
  await db.delete(unitFeatures).where(eq(unitFeatures.unitId, unitId))
  const names = uniqueFeatures(features ?? [], known)
  if (names.length > 0) await db.insert(unitFeatures).values(names.map((feature) => ({ unitId, feature })))
}

export async function listUnitFeatures(db: Executor): Promise<UnitFeatureCount[]> {
  const counts = new Map<string, UnitFeatureCount>()
  for (const r of await allRows(db)) {
    const key = featureKey(r.feature)
    const seen = counts.get(key)
    if (seen) seen.units++
    else counts.set(key, { name: r.feature, units: 1 })
  }
  return [...counts.values()].sort((a, b) => compareName(a.name, b.name))
}

const unitsText = (n: number): string => (n === 1 ? '1 Einheit' : `${n} Einheiten`)
const nameOf = (v: unknown): string => (typeof v === 'string' ? cleanFeature(v) : '')
async function rowsOf(db: Executor, name: string) {
  const all = await allRows(db)
  const rows = all.filter((r) => featureKey(r.feature) === featureKey(name))
  const [first] = rows
  if (first === undefined) throw new UnitFeatureError(404, 'Dieses Merkmal gibt es nicht (mehr). Bitte laden Sie die Seite neu; geändert wurde nichts.')
  return { all, rows, name: first.feature }
}

// `groupId`: der Eintrag im Verlauf für „Rückgängig“, `null`, wenn nichts geändert wurde
export type FeatureChange = { name: string; units: number; merged: boolean; groupId: number | null }

// Umbenennen an allen Einheiten aller Objekte. Gibt es den neuen Begriff schon, ist das ein Zusammenführen, und das
// geschieht nur mit `merge`: Danach lassen sich die beiden nicht mehr unterscheiden.
export async function renameUnitFeature(db: Database, body: { from?: unknown; to?: unknown; merge?: unknown }): Promise<FeatureChange> {
  const wanted = nameOf(body.to)
  const problem = featureProblem(wanted)
  if (problem !== null) throw new UnitFeatureError(400, problem)
  return db.transaction(async (tx) => {
    const { all, rows, name } = await rowsOf(tx, nameOf(body.from))
    const target = featureKey(wanted) === featureKey(name) ? [] : all.filter((r) => featureKey(r.feature) === featureKey(wanted))
    const [existing] = target
    const to = existing?.feature ?? wanted
    if (existing && body.merge !== true) {
      throw new UnitFeatureError(409, `Das Merkmal „${to}“ gibt es schon, an ${unitsText(target.length)}. „${name}“ wird damit zusammengeführt: ${unitsText(rows.length)} mit „${name}“ ${rows.length === 1 ? 'trägt' : 'tragen'} danach „${to}“.`, 'mergeFeature')
    }
    // Derselbe Name in derselben Schreibweise: nichts zu schreiben, also kein Eintrag im Verlauf. Die laufende Nummer bekäme
    // erst die nächste, fremde Änderung, und „Rückgängig“ nähme sie zurück.
    if (rows.every((r) => r.feature === to)) return { name: to, units: rows.length, merged: false, groupId: null }
    const has = new Set(target.map((r) => r.unitId))
    for (const r of rows) {
      const own = and(eq(unitFeatures.unitId, r.unitId), eq(unitFeatures.feature, r.feature))
      if (has.has(r.unitId)) await tx.delete(unitFeatures).where(own)
      else if (r.feature !== to) await tx.update(unitFeatures).set({ feature: to }).where(own)
    }
    await retitleCurrentGroup(tx, existing ? `Merkmal „${name}“ mit „${to}“ zusammengeführt (${unitsText(rows.length)})` : `Merkmal „${name}“ in „${to}“ umbenannt (${unitsText(rows.length)})`)
    return { name: to, units: rows.length, merged: existing !== undefined, groupId: await currentGroupId(tx) }
  })
}

export async function deleteUnitFeature(db: Database, body: { name?: unknown }): Promise<FeatureChange> {
  return db.transaction(async (tx) => {
    const { rows, name } = await rowsOf(tx, nameOf(body.name))
    for (const r of rows) await tx.delete(unitFeatures).where(and(eq(unitFeatures.unitId, r.unitId), eq(unitFeatures.feature, r.feature)))
    await retitleCurrentGroup(tx, `Merkmal „${name}“ gelöscht (${unitsText(rows.length)})`)
    return { name, units: rows.length, merged: false, groupId: await currentGroupId(tx) }
  })
}
