// Dienstleister (#901) lesen und schreiben. Arbeiten, Schäden und Meldungen nennen den Namen als Text; ein neuer Name zieht
// dort mit, im selben Schreibvorgang, damit die Angaben weiter gefunden werden. Der Rechnungssteller an der Kostenposition
// bleibt, wie er auf der Rechnung steht: An ihm hängt die Prüfung auf doppelte Rechnungen.
import { and, eq, isNotNull } from 'drizzle-orm'
import { compareName } from '../../../shared/compareName.ts'
import { CONTRACTOR_FIELDS, contractorKey, contractorNamed, contractorNameText, contractorProblem, type ContractorInput } from '../../../shared/contractors.ts'
import { hasInvisible, REPORT_VIEW_NAME_INVISIBLE } from '../../../shared/reportViews.ts'
import type { Contractor, ContractorList } from '../../../shared/types.ts'
import type { Executor } from './client.ts'
import { DamageError } from './damages.ts'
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

async function prepare(db: Executor, body: Body, current: Contractor | null): Promise<ContractorInput> {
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
  const taken = contractorNamed((await listContractors(db)).filter((c) => c.id !== current?.id), name)
  if (taken) throw new DamageError(400, `Den Dienstleister „${taken.name}“ gibt es schon. Bitte ergänzen Sie dort, was fehlt.`)
  return {
    name, trade: value('trade'), contactPerson: value('contactPerson'), address: value('address'), phone: value('phone'),
    emergencyPhone: value('emergencyPhone'), email: value('email'), customerNumber: value('customerNumber'), note: value('note'),
  }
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
