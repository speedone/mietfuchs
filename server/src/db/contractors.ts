// Dienstleister (#901) lesen und schreiben. Arbeiten, Schäden und Meldungen nennen den Namen als Text; ein neuer Name zieht
// dort mit, im selben Schreibvorgang, damit die Angaben weiter gefunden werden. Der Rechnungssteller an der Kostenposition
// bleibt, wie er auf der Rechnung steht: An ihm hängt die Prüfung auf doppelte Rechnungen.
import { and, eq, isNotNull } from 'drizzle-orm'
import { compareName } from '../../../shared/compareName.ts'
import {
  CONTRACTOR_BATCH_MAX, CONTRACTOR_FIELDS, contractorBatchTitle, contractorKey, contractorNamed, contractorNameText, contractorProblem, contractorSimilarKey,
  type ContractorBatchResult, type ContractorField, type ContractorInput,
} from '../../../shared/contractors.ts'
import { hasInvisible, REPORT_VIEW_NAME_INVISIBLE } from '../../../shared/reportViews.ts'
import type { Contractor, ContractorList } from '../../../shared/types.ts'
import type { Database, Executor } from './client.ts'
import { DamageError } from './damages.ts'
import { retitleCurrentGroup } from './journal.ts'
import { requireUnchanged } from './repository.ts'
import { assessments, contractors, costItems, damages, workCostItems, works } from './schema.ts'

export const NO_CONTRACTOR = 'Diesen Dienstleister gibt es nicht (mehr). Bitte laden Sie die Seite neu.'

type Body = Record<string, unknown>

export const listContractors = async (db: Executor): Promise<Contractor[]> => (await db.select().from(contractors)).sort((a, b) => compareName(a.name, b.name))

export async function readContractorList(db: Executor): Promise<ContractorList> {
  const list = await listContractors(db)
  const used = [
    ...await db.selectDistinct({ name: works.contractor }).from(works).where(isNotNull(works.contractor)),
    ...await db.selectDistinct({ name: damages.contractor }).from(damages).where(isNotNull(damages.contractor)),
  ]
  const billed = await db.selectDistinct({ name: costItems.vendor }).from(costItems).where(isNotNull(costItems.vendor))
  const known = new Set(list.map((c) => contractorKey(c.name)))
  // Was sich nicht anlegen ließe (zu lang, unsichtbare Zeichen), wird nicht vorgeschlagen
  const fresh = (rows: readonly { name: string | null }[]): string[] => rows.flatMap(({ name }) => {
    const text = contractorNameText(name ?? '')
    const key = contractorKey(text)
    if (key === '' || known.has(key) || contractorProblem('name', text) !== null || hasInvisible(text)) return []
    known.add(key)
    return [text]
  }).sort(compareName)
  return { contractors: list, suggestions: fresh(used), vendors: fresh(billed) }
}

// Die Nummern der E-Rechnungen, die über ihre Kosten an der Arbeit hängen (#1228, Platzhalter `{Rechnung}`).
export async function invoiceNumbersOfWork(db: Executor, workId: string): Promise<string[]> {
  const rows = await db.selectDistinct({ number: assessments.invoiceNumber }).from(workCostItems)
    .innerJoin(costItems, eq(workCostItems.costItemId, costItems.id)).innerJoin(assessments, eq(assessments.file, costItems.invoiceFile))
    .where(and(eq(workCostItems.workId, workId), isNotNull(assessments.invoiceNumber)))
  return rows.flatMap((r) => (r.number ? [r.number] : [])).sort(compareName)
}

// Prüft und bereinigt die Felder ohne Blick in den Bestand; auch die Vorschau beim Einlesen fragt sie (contractorImport.ts)
export function contractorFieldsOf(body: Body, current: Contractor | null): ContractorInput {
  const value = (id: keyof ContractorInput): string | null => {
    const raw = Object.hasOwn(body, id) ? body[id] : current?.[id]
    if (raw === null || raw === undefined) return null
    const label = CONTRACTOR_FIELDS.find((f) => f.id === id)?.label ?? id
    if (typeof raw !== 'string') throw new DamageError(400, `${label}: Die Angabe ist kein Text.`)
    const problem = contractorProblem(id, raw)
    if (problem) throw new DamageError(400, `${label}: ${problem}`)
    return raw.trim() === '' ? null : raw.trim()
  }
  const name = contractorNameText(value('name') ?? '')
  if (name === '') throw new DamageError(400, 'Name: Bitte geben Sie den Namen an.')
  if (hasInvisible(name)) throw new DamageError(400, REPORT_VIEW_NAME_INVISIBLE)
  return {
    name, trade: value('trade'), contactPerson: value('contactPerson'), address: value('address'), phone: value('phone'),
    emergencyPhone: value('emergencyPhone'), email: value('email'), customerNumber: value('customerNumber'), note: value('note'),
  }
}

async function prepare(db: Executor, body: Body, current: Contractor | null): Promise<ContractorInput> {
  const fields = contractorFieldsOf(body, current)
  const taken = contractorNamed((await listContractors(db)).filter((c) => c.id !== current?.id), fields.name)
  if (taken) throw new DamageError(400, `Den Dienstleister „${taken.name}“ gibt es schon. Bitte ergänzen Sie dort, was fehlt.`)
  return fields
}

export async function insertContractor(db: Executor, id: string, body: Body): Promise<Contractor> {
  const row = { id, ...(await prepare(db, body, null)) }
  await db.insert(contractors).values(row)
  return row
}

export async function updateContractor(db: Executor, id: string, body: Body): Promise<Contractor | null> {
  const [current] = await db.select().from(contractors).where(eq(contractors.id, id))
  if (!current) return null
  const next = { id, ...(await prepare(db, body, current)) }
  requireUnchanged('Der Dienstleister', current, next, body)
  await db.update(contractors).set(next).where(eq(contractors.id, id))
  if (next.name !== current.name) {
    const key = contractorKey(current.name)
    for (const table of [works, damages] as const) {
      const rows = await db.select({ id: table.id, name: table.contractor }).from(table).where(isNotNull(table.contractor))
      for (const r of rows) if (contractorKey(r.name ?? '') === key) await db.update(table).set({ contractor: next.name }).where(eq(table.id, r.id))
    }
  }
  return next
}

export async function removeContractor(db: Executor, id: string): Promise<boolean> {
  return (await db.delete(contractors).where(eq(contractors.id, id)).returning({ id: contractors.id })).length > 0
}

const isBody = (x: unknown): x is Body => x !== null && typeof x === 'object' && !Array.isArray(x)
const NOTHING_SAVED = 'Gespeichert wurde nichts.'
const INSERT_CHUNK = 200

// Mehrere auf einmal (#1277), ganz oder gar nicht und ein Schritt im Verlauf. Alles wird vor dem ersten Schreiben geprüft.
// **Eine Angabe, die schon dasteht, wird nie überschrieben**: Ergänzt wird nur ein leeres Feld, sonst 409. Ein möglicher
// Doppeleintrag wird ohne `despiteSimilar` abgelehnt, auch zwischen zwei neuen, damit keiner still entsteht.
// `title`: ein eigener Satz im Verlauf (Einlesen aus einer Tabelle).
export async function writeContractorBatch(db: Database, body: Body, newId: () => string, title?: string): Promise<ContractorBatchResult> {
  const create = body.create ?? []
  const fill = body.fill ?? []
  if (!Array.isArray(create) || !Array.isArray(fill) || ![...create, ...fill].every(isBody)) throw new DamageError(400, 'Die Liste ist nicht lesbar. Bitte laden Sie die Seite neu.')
  if (create.length + fill.length === 0) throw new DamageError(400, 'Bitte wählen Sie mindestens einen Dienstleister.')
  if (create.length + fill.length > CONTRACTOR_BATCH_MAX) throw new DamageError(400, `Höchstens ${CONTRACTOR_BATCH_MAX.toLocaleString('de-DE')} Dienstleister auf einmal. ${NOTHING_SAVED}`)
  const list = await listContractors(db)
  const byKey = new Map(list.map((c) => [contractorKey(c.name), c]))
  const byId = new Map(list.map((c) => [c.id, c]))
  const similar = new Map<string, string>()
  for (const c of list) similar.set(contractorSimilarKey(c.name), c.name)

  const inserts: Contractor[] = []
  const added = new Set<string>()
  for (const entry of create as Body[]) {
    let row: ContractorInput
    try {
      row = contractorFieldsOf(entry, null)
    } catch (e) {
      if (e instanceof DamageError) throw new DamageError(e.status, `${typeof entry.name === 'string' && entry.name.trim() !== '' ? `„${entry.name.trim().slice(0, 60)}“: ` : ''}${e.message} ${NOTHING_SAVED}`)
      throw e
    }
    const key = contractorKey(row.name)
    const taken = byKey.get(key)
    if (taken) throw new DamageError(409, `Den Dienstleister „${taken.name}“ gibt es schon. ${NOTHING_SAVED} Bitte prüfen Sie die Liste noch einmal.`)
    if (added.has(key)) throw new DamageError(400, `„${row.name}“ steht zweimal in der Liste. ${NOTHING_SAVED}`)
    const near = similar.get(contractorSimilarKey(row.name))
    if (near !== undefined && entry.despiteSimilar !== true) throw new DamageError(409, `„${row.name}“ heißt ähnlich wie „${near}“. Bitte entscheiden Sie, ob beides dieselbe Firma ist. ${NOTHING_SAVED}`)
    added.add(key)
    similar.set(contractorSimilarKey(row.name), row.name)
    inserts.push({ id: newId(), ...row })
  }

  const fills = new Map<string, Partial<ContractorInput>>()
  for (const entry of fill as Body[]) {
    const current = typeof entry.id === 'string' ? byId.get(entry.id) : undefined
    if (!current) throw new DamageError(404, `${NO_CONTRACTOR} ${NOTHING_SAVED}`)
    const values = isBody(entry.values) ? entry.values : {}
    if (Object.hasOwn(values, 'name')) throw new DamageError(400, `Der Name lässt sich so nicht ändern. ${NOTHING_SAVED}`)
    const next = contractorFieldsOf(values, current)
    const change = fills.get(current.id) ?? {}
    for (const { id, label } of CONTRACTOR_FIELDS) {
      if (id === 'name' || !Object.hasOwn(values, id) || next[id] === null) continue
      if (current[id] !== null || change[id] !== undefined) throw new DamageError(409, `Bei „${current.name}“ steht unter „${label}“ schon etwas; das ändert Mietfuchs nicht. ${NOTHING_SAVED} Bitte prüfen Sie die Liste noch einmal.`)
      const field: Exclude<ContractorField, 'name'> = id
      change[field] = next[field]
    }
    if (Object.keys(change).length > 0) fills.set(current.id, change)
  }
  if (inserts.length + fills.size === 0) throw new DamageError(400, 'Es gibt nichts zu speichern.')

  const sentence = title ?? contractorBatchTitle(inserts.length, fills.size)
  await db.transaction(async (tx) => {
    for (let i = 0; i < inserts.length; i += INSERT_CHUNK) await tx.insert(contractors).values(inserts.slice(i, i + INSERT_CHUNK))
    for (const [id, change] of fills) await tx.update(contractors).set(change).where(eq(contractors.id, id))
    await retitleCurrentGroup(tx, sentence)
  })
  return { created: inserts.length, filled: fills.size, sentence: `${sentence}.` }
}
