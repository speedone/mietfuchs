// Erledigte Arbeiten lesen und schreiben (#801, PR 5, Entwurf 2026-12-04-wartung-design.md, 6). Eine Arbeit gehört zu
// einem Objekt, wahlweise zu einer Wohnung oder einem Gerät darin; ein Gerät einer Wohnung bestimmt die Wohnung.
//
// **Keine zweite Wahrheit** (Entwurf 6.2, E4): Betrag, Beleg, Zahlungsdatum und Steuerjahr stehen an der Kostenposition.
// Die Arbeit verweist nur auf Positionen desselben Objekts (`work_cost_items`); gebucht wird über die vorhandenen Wege
// (Kosten, Belegbuchung). Eine Prüfung oder Wartung an einem Gerät kann eine seiner Prüfpflichten erledigen
// (`dutyKey`): Sie setzt deren letzte Prüfung (Entwurf 6.4, `workDoneOf`), gelöscht gilt wieder die vorige.
//
// Dokumente verweisen ohne Fremdschlüssel auf Gerät und Arbeit (Schritt 0120, schema.ts); `detachDocuments` leert den
// Verweis, wenn Gerät, Arbeit oder Wohnung wegfallen.
//
// **Sammelerledigung** (Praxisrunde A, Schritt 0123): Eine Prüfung oder Wartung am Haus erledigt ihre Pflicht für jedes
// Gerät in `dutyEquipmentIds` (Tabelle `work_equipment`); die Wartungsfirma prüft alle Rauchwarnmelder an einem Tag. Ein
// einziges Gerät steht weiter in `equipmentId`. Die Arbeit steht an der Wohnung, wenn alle Geräte in derselben hängen,
// sonst am Haus.
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { markDamageDone, requireDamageDone } from './damages.ts'
import { costItems, damages, documents, equipment, properties, units, workCostItems, workEquipment, works } from './schema.ts'
import { isFullDay } from '../../../shared/equipment.ts'
import { kindSpec } from '../../../shared/maintenance/catalog.ts'
import type { WorkDone } from '../duties.ts'
import { isWorkKind, mayFulfilDuty, WORK_KIND_LABELS, WORK_CONTRACTOR_MAX, WORK_DESCRIPTION_MAX, WORK_NOTE_MAX } from '../../../shared/works.ts'
import type { Work, WorkEntry } from '../../../shared/types.ts'
import { requireUnchanged } from './repository.ts'
import { followSubjects } from './documents.ts'

export class WorkError extends Error {
  status: 400 | 404
  constructor(status: 400 | 404, message: string) {
    super(message)
    this.status = status
  }
}

export const NO_WORK = 'Diese Arbeit gibt es nicht (mehr). Bitte laden Sie die Seite neu.'

// ---------- Lesen ----------

type Row = typeof works.$inferSelect
const toWork = (row: Row): Work => ({ ...row })

async function linksOf(db: Executor, ids: readonly string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  if (ids.length === 0) return out
  const rows = await db.select({ workId: workCostItems.workId, costItemId: workCostItems.costItemId }).from(workCostItems)
    .where(inArray(workCostItems.workId, [...ids])).orderBy(sql`rowid`)
  for (const r of rows) out.set(r.workId, [...(out.get(r.workId) ?? []), r.costItemId])
  return out
}

async function equipmentLinksOf(db: Executor, ids: readonly string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  if (ids.length === 0) return out
  const rows = await db.select({ workId: workEquipment.workId, equipmentId: workEquipment.equipmentId }).from(workEquipment)
    .where(inArray(workEquipment.workId, [...ids])).orderBy(sql`rowid`)
  for (const r of rows) out.set(r.workId, [...(out.get(r.workId) ?? []), r.equipmentId])
  return out
}

export async function readWork(db: Executor, id: string): Promise<WorkEntry | null> {
  const [row] = await db.select().from(works).where(eq(works.id, id))
  if (!row) return null
  return { ...toWork(row), costItemIds: (await linksOf(db, [id])).get(id) ?? [], dutyEquipmentIds: (await equipmentLinksOf(db, [id])).get(id) ?? [] }
}

// Die Arbeiten eines Objekts, neueste zuerst (bei gleichem Tag die zuletzt angelegte).
export async function listWorks(db: Executor, propertyId: string): Promise<WorkEntry[]> {
  const rows = await db.select().from(works).where(eq(works.propertyId, propertyId)).orderBy(sql`"done_on" DESC, rowid DESC`)
  const links = await linksOf(db, rows.map((r) => r.id))
  const devices = await equipmentLinksOf(db, rows.map((r) => r.id))
  return rows.map((r) => ({ ...toWork(r), costItemIds: links.get(r.id) ?? [], dutyEquipmentIds: devices.get(r.id) ?? [] }))
}

// Die jüngste erledigte Prüfung oder Wartung je Gerät und Pflicht (Entwurf 6.4), für `propertyDuties` neben der Angabe
// aus den Einstellungen: Es gilt der spätere Tag (`mergeDone` in duties.ts). Eine Sammelerledigung zählt für jedes ihrer
// Geräte.
export async function workDoneOf(db: Executor, equipmentIds: readonly string[]): Promise<WorkDone[]> {
  if (equipmentIds.length === 0) return []
  const single = await db.select({ equipmentId: works.equipmentId, dutyKey: works.dutyKey, doneOn: works.doneOn }).from(works)
    .where(and(inArray(works.equipmentId, [...equipmentIds]), isNotNull(works.dutyKey)))
  const many = await db.select({ equipmentId: workEquipment.equipmentId, dutyKey: works.dutyKey, doneOn: works.doneOn }).from(workEquipment)
    .innerJoin(works, eq(workEquipment.workId, works.id))
    .where(and(inArray(workEquipment.equipmentId, [...equipmentIds]), isNotNull(works.dutyKey)))
  const latest = new Map<string, WorkDone>()
  for (const r of [...single, ...many]) {
    if (r.equipmentId === null || r.dutyKey === null) continue
    const key = `${r.equipmentId}:${r.dutyKey}`
    const seen = latest.get(key)
    if (!seen || r.doneOn > seen.doneOn) latest.set(key, { equipmentId: r.equipmentId, dutyKey: r.dutyKey, doneOn: r.doneOn })
  }
  return [...latest.values()]
}

// ---------- Prüfen ----------

type Body = Record<string, unknown>
const given = (body: Body, key: string): boolean => Object.hasOwn(body, key)
const optionalId = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

function textOf(value: unknown, max: number, what: string): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new WorkError(400, `${what} ist kein Text.`)
  const t = value.trim()
  if (t.length > max) throw new WorkError(400, `${what} ist zu lang (höchstens ${max.toLocaleString('de-DE')} Zeichen).`)
  return t === '' ? null : t
}
function dayOf(value: unknown, today: string): string {
  if (typeof value !== 'string' || !isFullDay(value)) throw new WorkError(400, 'Das Datum der Arbeit fehlt oder ist kein Tag in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.')
  if (value > today) throw new WorkError(400, 'Das Datum der Arbeit liegt in der Zukunft. Eingetragen werden erledigte Arbeiten; für einen künftigen Termin legen Sie bitte im Reiter „Anstehend“ einen eigenen Termin an.')
  return value
}
function boolOf(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (typeof value !== 'boolean') throw new WorkError(400, '„Durch die Gemeinschaft“ ist ja oder nein.')
  return value
}
function idsOf(value: unknown, what = 'Die Kostenpositionen'): string[] {
  if (value === null || value === undefined) return []
  if (!Array.isArray(value) || value.some((x) => typeof x !== 'string' || x === '')) throw new WorkError(400, `${what} sind keine Liste von Kennungen.`)
  return [...new Set(value as string[])]
}

async function prepare(db: Executor, wantedProperty: string | null, body: Body, current: WorkEntry | null, today: string): Promise<Omit<WorkEntry, 'id'>> {
  let propertyId: string
  if (current) {
    propertyId = current.propertyId
  } else {
    if (wantedProperty === null) throw new WorkError(400, 'Zu welchem Objekt gehört die Arbeit? Bitte wählen Sie ein Objekt.')
    const [p] = await db.select({ id: properties.id }).from(properties).where(eq(properties.id, wantedProperty))
    if (!p) throw new WorkError(400, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    propertyId = wantedProperty
  }

  const kindValue = given(body, 'kind') || !current ? body.kind : current.kind
  if (!isWorkKind(kindValue)) throw new WorkError(400, 'Bitte wählen Sie die Art der Arbeit aus der Liste.')
  const kind = kindValue

  let unitId = given(body, 'unitId') ? optionalId(body.unitId) : current?.unitId ?? null
  // Sammelerledigung: Eine neue Liste der Geräte ersetzt ein einzelnes Gerät, das der Rumpf nicht nennt; beides zugleich
  // ist ein Widerspruch. Ein einziges Gerät der Liste wird zur Arbeit an diesem Gerät, wie bisher.
  let dutyEquipmentIds = given(body, 'dutyEquipmentIds') ? idsOf(body.dutyEquipmentIds, 'Die Geräte') : current?.dutyEquipmentIds ?? []
  const listGiven = given(body, 'dutyEquipmentIds') && dutyEquipmentIds.length > 0
  if (listGiven && given(body, 'equipmentId') && optionalId(body.equipmentId) !== null) {
    throw new WorkError(400, 'Die Arbeit gilt entweder für ein Gerät oder für mehrere. Bitte laden Sie die Seite neu.')
  }
  let equipmentId = listGiven ? null : given(body, 'equipmentId') ? optionalId(body.equipmentId) : current?.equipmentId ?? null
  if (equipmentId !== null) dutyEquipmentIds = []
  if (dutyEquipmentIds.length === 1) {
    equipmentId = dutyEquipmentIds[0] ?? null
    dutyEquipmentIds = []
  }
  let equipmentKind: string | null = null
  if (equipmentId !== null) {
    const [e] = await db.select({ propertyId: equipment.propertyId, unitId: equipment.unitId, kind: equipment.kind }).from(equipment).where(eq(equipment.id, equipmentId))
    if (!e || e.propertyId !== propertyId) throw new WorkError(400, 'Diese Ausstattung gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
    // Das Gerät bestimmt den Ort: an einer Wohnung deren Wohnung, am Haus keine.
    if (given(body, 'unitId') && unitId !== null && unitId !== e.unitId) throw new WorkError(400, 'Diese Ausstattung gehört zu einer anderen Wohnung. Bitte wählen Sie die Wohnung des Geräts.')
    unitId = e.unitId
    equipmentKind = e.kind
  }
  if (unitId !== null) {
    const [u] = await db.select({ propertyId: units.propertyId }).from(units).where(eq(units.id, unitId))
    if (!u || u.propertyId !== propertyId) throw new WorkError(400, 'Diese Wohnung gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
  }

  // Die Pflicht: nur Prüfung und Wartung, nur an einem Gerät, und nur eine Pflicht seiner Art. Wechselt die Art oder das
  // Gerät und nennt der Rumpf keine Pflicht, fällt sie weg statt eine falsche stehen zu lassen.
  let dutyKey = given(body, 'dutyKey') ? optionalId(body.dutyKey) : current?.dutyKey ?? null
  if (!given(body, 'dutyKey') && current && (kind !== current.kind || equipmentId !== current.equipmentId) && (!mayFulfilDuty(kind) || equipmentId !== current.equipmentId)) dutyKey = null
  // Ohne Pflicht keine Liste: Fällt die Pflicht weg, gehen die Geräte mit, außer der Rumpf nennt sie (dann 400).
  if (dutyKey === null && !listGiven) dutyEquipmentIds = []
  if (dutyEquipmentIds.length > 0) {
    if (dutyKey === null) throw new WorkError(400, 'Mehrere Geräte gehören zu einer Prüfpflicht. Bitte wählen Sie die Prüfung, die die Arbeit erledigt.')
    if (!mayFulfilDuty(kind)) throw new WorkError(400, 'Eine Prüfpflicht erledigt nur eine Prüfung oder Wartung. Bitte wählen Sie diese Art oder lassen Sie die Prüfung leer.')
    const found = await db.select({ id: equipment.id, propertyId: equipment.propertyId, unitId: equipment.unitId, kind: equipment.kind }).from(equipment)
      .where(inArray(equipment.id, dutyEquipmentIds))
    if (found.length !== dutyEquipmentIds.length || found.some((e) => e.propertyId !== propertyId)) {
      throw new WorkError(400, 'Eines der Geräte gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
    }
    const key = dutyKey
    if (found.some((e) => !(kindSpec(e.kind).duties as readonly string[]).includes(key))) throw new WorkError(400, 'Diese Prüfung gibt es für diese Ausstattung nicht. Bitte wählen Sie nur Geräte dieser Art.')
    const unitsOf = new Set(found.map((e) => e.unitId))
    unitId = unitsOf.size === 1 ? [...unitsOf][0] ?? null : null
  } else if (dutyKey !== null) {
    if (!mayFulfilDuty(kind)) throw new WorkError(400, 'Eine Prüfpflicht erledigt nur eine Prüfung oder Wartung. Bitte wählen Sie diese Art oder lassen Sie die Prüfung leer.')
    if (equipmentKind === null) throw new WorkError(400, 'Eine Prüfpflicht gehört zu einem Gerät. Bitte wählen Sie das Gerät.')
    if (!(kindSpec(equipmentKind).duties as readonly string[]).includes(dutyKey)) throw new WorkError(400, 'Diese Prüfung gibt es für diese Ausstattung nicht. Bitte laden Sie die Seite neu.')
  }

  const costItemIds = given(body, 'costItemIds') ? idsOf(body.costItemIds) : current?.costItemIds ?? []
  if (costItemIds.length > 0) {
    const found = await db.select({ id: costItems.id, propertyId: costItems.propertyId }).from(costItems).where(inArray(costItems.id, costItemIds))
    if (found.length !== costItemIds.length) throw new WorkError(400, 'Eine der gewählten Kostenpositionen gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    if (found.some((c) => c.propertyId !== propertyId)) throw new WorkError(400, 'Eine der gewählten Kostenpositionen gehört zu einem anderen Objekt. Geändert wurde nichts.')
  }

  // Der Schaden (#801, PR 7): nur einer desselben Objekts; der Ort der Arbeit bleibt frei (eine Reparatur am Dach nach
  // einem Wasserschaden in der Wohnung).
  const damageId = given(body, 'damageId') ? optionalId(body.damageId) : current?.damageId ?? null
  if (damageId !== null && damageId !== current?.damageId) {
    const [d] = await db.select({ propertyId: damages.propertyId }).from(damages).where(eq(damages.id, damageId))
    if (!d || d.propertyId !== propertyId) throw new WorkError(400, 'Diesen Schaden gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
  }

  return {
    propertyId,
    unitId,
    equipmentId,
    dutyKey,
    damageId,
    kind,
    doneOn: given(body, 'doneOn') || !current ? dayOf(body.doneOn, today) : current.doneOn,
    contractor: given(body, 'contractor') ? textOf(body.contractor, WORK_CONTRACTOR_MAX, 'Der Ausführende') : current?.contractor ?? null,
    byCommunity: given(body, 'byCommunity') ? boolOf(body.byCommunity) : current?.byCommunity ?? false,
    description: given(body, 'description') ? textOf(body.description, WORK_DESCRIPTION_MAX, 'Die Beschreibung') : current?.description ?? null,
    note: given(body, 'note') ? textOf(body.note, WORK_NOTE_MAX, 'Die Notiz') : current?.note ?? null,
    costItemIds,
    dutyEquipmentIds,
  }
}

async function writeLinks(db: Executor, workId: string, before: readonly string[], after: readonly string[]): Promise<void> {
  const gone = before.filter((id) => !after.includes(id))
  const added = after.filter((id) => !before.includes(id))
  if (gone.length > 0) await db.delete(workCostItems).where(and(eq(workCostItems.workId, workId), inArray(workCostItems.costItemId, gone)))
  if (added.length > 0) await db.insert(workCostItems).values(added.map((costItemId) => ({ workId, costItemId })))
}

async function writeEquipmentLinks(db: Executor, workId: string, before: readonly string[], after: readonly string[]): Promise<void> {
  const gone = before.filter((id) => !after.includes(id))
  const added = after.filter((id) => !before.includes(id))
  if (gone.length > 0) await db.delete(workEquipment).where(and(eq(workEquipment.workId, workId), inArray(workEquipment.equipmentId, gone)))
  if (added.length > 0) await db.insert(workEquipment).values(added.map((equipmentId) => ({ workId, equipmentId })))
}

// ---------- Schreiben ----------

// „Damit erledigt“ (#893, E4): `damageDone: true` erledigt den verknüpften Schaden bzw. die Meldung mit dem Tag der
// Arbeit. Gehört zu keiner Spalte der Arbeit; ohne Verknüpfung übergangen.
function damageDoneOf(body: Body): boolean {
  if (!given(body, 'damageDone') || body.damageDone === null || body.damageDone === undefined) return false
  if (typeof body.damageDone !== 'boolean') throw new WorkError(400, '„Damit erledigt“ ist weder ja noch nein. Bitte laden Sie die Seite neu.')
  return body.damageDone
}

export async function insertWork(db: Executor, id: string, wantedProperty: string | null, body: Body, today: string): Promise<WorkEntry> {
  const finishes = damageDoneOf(body)
  const { costItemIds, dutyEquipmentIds, ...values } = await prepare(db, wantedProperty, body, null, today)
  if (finishes && values.damageId !== null) await requireDamageDone(db, values.damageId, values.doneOn)
  await db.insert(works).values({ id, ...values })
  await writeLinks(db, id, [], costItemIds)
  await writeEquipmentLinks(db, id, [], dutyEquipmentIds)
  if (finishes && values.damageId !== null) await markDamageDone(db, values.damageId, values.doneOn)
  return readWork(db, id) as Promise<WorkEntry>
}

// Ergänzt nach Anwesenheit des Schlüssels; mit `ifUnchanged` nur auf dem gesehenen Stand (Entwurf 12.2).
export async function updateWork(db: Executor, id: string, body: Body, today: string): Promise<WorkEntry | null> {
  const current = await readWork(db, id)
  if (!current) return null
  const finishes = damageDoneOf(body)
  const next = await prepare(db, null, body, current, today)
  requireUnchanged('Die Arbeit', current, { id, ...next }, body)
  const { costItemIds, dutyEquipmentIds, ...values } = next
  if (finishes && values.damageId !== null) await requireDamageDone(db, values.damageId, values.doneOn)
  await db.update(works).set(values).where(eq(works.id, id))
  await writeLinks(db, id, current.costItemIds, costItemIds)
  await writeEquipmentLinks(db, id, current.dutyEquipmentIds, dutyEquipmentIds)
  if (finishes && values.damageId !== null) await markDamageDone(db, values.damageId, values.doneOn)
  // Anderes Gerät, andere Wohnung oder ein anderer Tag: Die Dokumente der Arbeit ziehen mit (Bezug in Worten nennt ihn).
  if (values.equipmentId !== current.equipmentId || values.unitId !== current.unitId || values.kind !== current.kind || values.doneOn !== current.doneOn) {
    await followSubjects(db, [], [id])
  }
  return readWork(db, id)
}

// Löschen nimmt nur die Verweise auf Positionen mit (CASCADE), nie die Positionen selbst; Dokumente der Arbeit bleiben
// am Gerät, an der Wohnung bzw. am Objekt.
export async function removeWork(db: Executor, id: string): Promise<boolean> {
  const current = await readWork(db, id)
  if (!current) return false
  await db.update(documents).set({ workId: null }).where(eq(documents.workId, id))
  await db.delete(works).where(eq(works.id, id))
  return true
}

// Ein Gerät hängt in eine andere Wohnung um (#801, PR 5): Seine Arbeiten und die Dokumente an Gerät und Arbeiten
// ziehen mit. Sonst nähme das Löschen der alten Wohnung die Arbeiten mit (CASCADE), und das der neuen nicht.
// Eine Sammelerledigung mit diesem Gerät steht danach an der gemeinsamen Wohnung ihrer Geräte, sonst am Haus.
export async function followEquipment(db: Executor, equipmentId: string, unitId: string | null): Promise<void> {
  await db.update(works).set({ unitId }).where(eq(works.equipmentId, equipmentId))
  const workIds = (await db.select({ id: works.id }).from(works).where(eq(works.equipmentId, equipmentId))).map((r) => r.id)
  const shared = (await db.select({ workId: workEquipment.workId }).from(workEquipment).where(eq(workEquipment.equipmentId, equipmentId))).map((r) => r.workId)
  for (const workId of shared) {
    const placed = await db.select({ unitId: equipment.unitId }).from(workEquipment).innerJoin(equipment, eq(workEquipment.equipmentId, equipment.id))
      .where(eq(workEquipment.workId, workId))
    const unitsOf = new Set(placed.map((p) => p.unitId))
    await db.update(works).set({ unitId: unitsOf.size === 1 ? [...unitsOf][0] ?? null : null }).where(eq(works.id, workId))
  }
  await followSubjects(db, [equipmentId], [...workIds, ...shared])
}

// Dokumente, die auf ein wegfallendes Gerät oder die Arbeiten einer wegfallenden Wohnung zeigen, verlieren den Verweis
// (ohne Fremdschlüssel, Schritt 0120). `equipmentIds`/`workIds` sind die Kennungen, die gleich gelöscht werden.
export async function detachDocuments(db: Executor, equipmentIds: readonly string[], workIds: readonly string[]): Promise<void> {
  if (equipmentIds.length > 0) await db.update(documents).set({ equipmentId: null }).where(inArray(documents.equipmentId, [...equipmentIds]))
  if (workIds.length > 0) await db.update(documents).set({ workId: null }).where(inArray(documents.workId, [...workIds]))
}

// Vor dem Löschen einer Wohnung: Ihre Geräte und Arbeiten fallen per CASCADE, die Dokumente bleiben am Objekt.
export async function detachDocumentsOfUnit(db: Executor, unitId: string): Promise<void> {
  const eqIds = (await db.select({ id: equipment.id }).from(equipment).where(eq(equipment.unitId, unitId))).map((r) => r.id)
  const workIds = (await db.select({ id: works.id }).from(works).where(eq(works.unitId, unitId))).map((r) => r.id)
  await detachDocuments(db, eqIds, workIds)
}

// ---------- Zählen und Sicherheitsnetz ----------

export async function countWorksOf(db: Executor, propertyId: string): Promise<number> {
  return (await db.select({ id: works.id }).from(works).where(eq(works.propertyId, propertyId))).length
}
// Die Arbeiten, mit denen eine Kostenposition verknüpft ist, als Satzteil („der Arbeit vom 01.12.2026 (Reparatur)“),
// für die Ablehnung, wenn die Position das Objekt wechseln soll; leer ohne Verknüpfung.
export async function worksOfCostItemText(db: Executor, costItemId: string): Promise<string> {
  const rows = await db.select({ doneOn: works.doneOn, kind: works.kind }).from(workCostItems)
    .innerJoin(works, eq(workCostItems.workId, works.id)).where(eq(workCostItems.costItemId, costItemId)).orderBy(works.doneOn)
  const one = (r: { doneOn: string, kind: string }) => `vom ${r.doneOn.split('-').reverse().join('.')} (${isWorkKind(r.kind) ? WORK_KIND_LABELS[r.kind] : r.kind})`
  if (rows.length === 0) return ''
  return `${rows.length === 1 ? 'der Arbeit' : 'den Arbeiten'} ${rows.map(one).join(', ')}`
}

export async function countWorksOfUnit(db: Executor, unitId: string): Promise<number> {
  return (await db.select({ id: works.id }).from(works).where(eq(works.unitId, unitId))).length
}

// Eine Arbeit mit Wohnung, Gerät oder Kostenposition eines anderen Objekts (Wiederherstellen, Rücksprung). Ein Gerät,
// das inzwischen in einer anderen Wohnung desselben Objekts steht, ist kein Verstoß.
export async function workViolations(db: Executor): Promise<string[]> {
  const rows = await db.select({
    id: works.id, doneOn: works.doneOn, propertyId: works.propertyId, unitProperty: units.propertyId, equipmentProperty: equipment.propertyId,
  }).from(works)
    .leftJoin(units, eq(works.unitId, units.id))
    .leftJoin(equipment, eq(works.equipmentId, equipment.id))
  const out: string[] = []
  const day = (iso: string) => iso.split('-').reverse().join('.')
  for (const r of rows) {
    if ((r.unitProperty !== null && r.unitProperty !== r.propertyId) || (r.equipmentProperty !== null && r.equipmentProperty !== r.propertyId)) {
      out.push(`Die Arbeit vom ${day(r.doneOn)} verweist auf eine Wohnung oder Ausstattung eines anderen Objekts.`)
    }
  }
  const links = await db.select({ doneOn: works.doneOn, workProperty: works.propertyId, itemProperty: costItems.propertyId }).from(workCostItems)
    .innerJoin(works, eq(workCostItems.workId, works.id)).innerJoin(costItems, eq(workCostItems.costItemId, costItems.id))
  for (const l of links) {
    if (l.workProperty !== l.itemProperty) out.push(`Die Arbeit vom ${day(l.doneOn)} verweist auf eine Kostenposition eines anderen Objekts.`)
  }
  const devices = await db.select({ doneOn: works.doneOn, workProperty: works.propertyId, equipmentProperty: equipment.propertyId }).from(workEquipment)
    .innerJoin(works, eq(workEquipment.workId, works.id)).innerJoin(equipment, eq(workEquipment.equipmentId, equipment.id))
  for (const d of devices) {
    if (d.workProperty !== d.equipmentProperty) out.push(`Die Arbeit vom ${day(d.doneOn)} gilt für ein Gerät eines anderen Objekts.`)
  }
  return out
}
