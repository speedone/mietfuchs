// Die Ausstattung lesen und schreiben (#801, PR 3, Entwurf 4 und 12). Eine Zeile ist ein Gerät oder Bauteil am Haus
// (`unit_id` NULL) oder an einer Wohnung. Die Prüfungen stehen hier, vor jedem Schreiben, je mit einem Satz (400): Art
// aus dem Katalog (die Spalte hat keine Bedingung, Entwurf E2), Ort nach dem Katalog, Anzahl, „Eingebaut seit“ als Jahr,
// Monat oder Tag, Antworten nur auf Fragen der Art, Angaben zum Mieter nur bei „vom Mieter eingebaut“ und nur mit einem
// Mietverhältnis derselben Wohnung, Heizanlage nur an Heizung, Gastherme und Wärmepumpe desselben Objekts.
//
// Erneuern (10.2): Die bisherige Zeile endet am Tag vor dem Einbau der neuen, die neue verweist über `replaces_id` auf
// sie. So bleibt die Geschichte eines Geräts lesbar, ohne eine Zeile zu überschreiben.
import { and, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { requireUnchanged } from './repository.ts'
import { equipment, equipmentUnits, heatingPlants, properties, tenancies, units } from './schema.ts'
import { detachDocuments, followEquipment } from './works.ts'
import { followEquipmentDamages } from './damages.ts'
import { followEquipmentReminders } from './customReminders.ts'
import {
  answersOf, dayBefore, endOf, startOf, EQUIPMENT_LABEL_MAX, EQUIPMENT_NOTE_MAX, EQUIPMENT_QUANTITY_MAX, EQUIPMENT_TEXT_MAX,
  CONDITION_LABELS, isEquipmentKind, isFullDay, isPartialDate, OWNERSHIP_LABELS, RESPONSIBLE_LABELS,
} from '../../../shared/equipment.ts'
import { kindSpec } from '../../../shared/maintenance/catalog.ts'
import type { Equipment, EquipmentAnswers, EquipmentCondition, EquipmentKind, EquipmentOwnership, EquipmentResponsible, UnitCertificate } from '../../../shared/types.ts'

export class EquipmentError extends Error {
  status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

export const NO_EQUIPMENT = 'Diese Ausstattung gibt es nicht (mehr). Bitte laden Sie die Seite neu.'

// ---------- Lesen ----------

type Row = typeof equipment.$inferSelect

function answersFrom(text: string | null): EquipmentAnswers {
  if (text === null) return {}
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as EquipmentAnswers : {}
  } catch {
    return {}
  }
}

// Eine unbekannte Art (Datenbank aus einer späteren Fassung) liest sich als „Sonstiges“ (Entwurf 4.2).
// `forUnitIds` steht nur da, wenn der Ausweis auf Wohnungen beschränkt ist (#1074).
const toEquipment = ({ unitsLimited, ...row }: Row, forUnitIds: readonly string[]): Equipment => ({
  ...row,
  kind: isEquipmentKind(row.kind) ? row.kind : 'other',
  answers: answersFrom(row.answers),
  ...(unitsLimited ? { forUnitIds: [...forUnitIds] } : {}),
})

// Mit den Wohnungen, für die sie gelten, in der Reihenfolge der Wohnungen (gleich, in welcher sie gewählt wurden).
async function withUnits(db: Executor, rows: readonly Row[]): Promise<Equipment[]> {
  const limited = rows.filter((r) => r.unitsLimited).map((r) => r.id)
  const links = limited.length === 0 ? [] : await db.select({ equipmentId: equipmentUnits.equipmentId, unitId: equipmentUnits.unitId })
    .from(equipmentUnits).innerJoin(units, eq(equipmentUnits.unitId, units.id)).where(inArray(equipmentUnits.equipmentId, limited)).orderBy(sql`${units}.rowid`)
  return rows.map((r) => toEquipment(r, links.filter((l) => l.equipmentId === r.id).map((l) => l.unitId)))
}

export async function readEquipment(db: Executor, id: string): Promise<Equipment | null> {
  const [row] = await db.select().from(equipment).where(eq(equipment.id, id))
  return row ? (await withUnits(db, [row]))[0] ?? null : null
}

// Die Ausstattung eines Objekts, in der Reihenfolge des Anlegens.
export async function listEquipment(db: Executor, propertyId: string): Promise<Equipment[]> {
  return withUnits(db, await db.select().from(equipment).where(eq(equipment.propertyId, propertyId)).orderBy(sql`rowid`))
}

// ---------- Prüfen ----------

type Body = Record<string, unknown>
const given = (body: Body, key: string): boolean => Object.hasOwn(body, key)

function textOf(value: unknown, what: string, max: number): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new EquipmentError(400, `${what} ist kein Text.`)
  const t = value.trim()
  if (t.length > max) throw new EquipmentError(400, `${what} ist zu lang (höchstens ${max.toLocaleString('de-DE')} Zeichen).`)
  return t === '' ? null : t
}
function quantityOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > EQUIPMENT_QUANTITY_MAX) {
    throw new EquipmentError(400, `Die Anzahl muss eine ganze Zahl von 1 bis ${EQUIPMENT_QUANTITY_MAX} sein.`)
  }
  return value
}
function partialDateOf(value: unknown, what: string): string | null {
  if (value === null || value === undefined || value === '') return null
  if (!isPartialDate(value)) throw new EquipmentError(400, `Für „${what}“ ist ein Jahr (etwa 2019), ein Monat (2019-05) oder ein Tag (2019-05-14) zulässig.`)
  return value
}
function oneOfOf<T extends string>(value: unknown, labels: Readonly<Record<T, string>>, what: string): T | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' || !Object.hasOwn(labels, value)) throw new EquipmentError(400, `Für ${what} ist ein Wert angekommen, den Mietfuchs nicht kennt. Bitte wählen Sie einen aus der Liste.`)
  return value as T
}
function kindOf(value: unknown): EquipmentKind {
  if (!isEquipmentKind(value)) throw new EquipmentError(400, 'Diese Art der Ausstattung kennt Mietfuchs nicht. Bitte wählen Sie die Art aus der Liste.')
  return value
}
function optionalBool(value: unknown, what: string): boolean | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'boolean') throw new EquipmentError(400, `${what} ist ja oder nein.`)
  return value
}
const optionalId = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

// Anfang und Ende eines Jahres, Monats oder Tages, für den Vergleich von „Eingebaut seit“ und „Ausgebaut am“.

const HEATING_KINDS: readonly EquipmentKind[] = ['heating', 'gasHeater', 'heatPump']

type Values = Omit<Equipment, 'id' | 'answers'> & { answers: EquipmentAnswers }

// Für welche Wohnungen ein Energieausweis gilt (#1074): null für das ganze Objekt. Er wird je Gebäude ausgestellt, für
// Teile eines Gebäudes nur nach § 106 (§ 79 Abs. 2 GModG).
async function forUnitsOf(db: Executor, body: Body, current: Equipment | null, kind: EquipmentKind, propertyId: string): Promise<string[] | null> {
  if (kind !== 'energyCertificate') {
    if (given(body, 'forUnitIds') && body.forUnitIds !== null) throw new EquipmentError(400, '„Nur diese Wohnungen“ gibt es nur beim Energieausweis.')
    return null
  }
  if (!given(body, 'forUnitIds')) return current?.forUnitIds ?? null
  const raw = body.forUnitIds
  if (raw === null) return null
  if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string')) throw new EquipmentError(400, 'Die Wohnungen des Energieausweises sind unlesbar. Bitte laden Sie die Seite neu.')
  const own = await db.select({ id: units.id }).from(units).where(eq(units.propertyId, propertyId)).orderBy(sql`rowid`)
  if (raw.some((id) => !own.some((u) => u.id === id))) throw new EquipmentError(400, 'Eine gewählte Wohnung gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
  if (raw.length === 0) throw new EquipmentError(400, 'Wählen Sie mindestens eine Wohnung, für die der Energieausweis gilt, oder „Ganzes Objekt“.')
  return own.filter((u) => raw.includes(u.id)).map((u) => u.id)
}

// Aus Rumpf und bisherigem Stand die neue Zeile. `PUT` ergänzt nach Anwesenheit des Schlüssels (db/CLAUDE.md).
async function prepare(db: Executor, wantedProperty: string | null, body: Body, current: Equipment | null): Promise<Values> {
  const kind = given(body, 'kind') ? kindOf(body.kind) : current ? current.kind : kindOf(undefined)
  const spec = kindSpec(kind)

  let unitId = current ? current.unitId : null
  let propertyId = current ? current.propertyId : wantedProperty
  if (given(body, 'unitId')) {
    unitId = optionalId(body.unitId)
    if (unitId !== null) {
      const [u] = await db.select({ propertyId: units.propertyId }).from(units).where(eq(units.id, unitId))
      if (!u) throw new EquipmentError(400, 'Diese Wohnung gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
      if (current && u.propertyId !== current.propertyId) throw new EquipmentError(400, 'Ausstattung wechselt nicht in eine Wohnung eines anderen Objekts. Legen Sie sie dort bitte neu an.')
      if (!current && wantedProperty !== null && u.propertyId !== wantedProperty) throw new EquipmentError(400, 'Diese Wohnung gehört zu einem anderen Objekt als dem gewählten. Bitte laden Sie die Seite neu.')
      propertyId = u.propertyId
    }
  }
  if (propertyId === null) throw new EquipmentError(400, 'Zu welchem Objekt gehört die Ausstattung? Bitte wählen Sie ein Objekt.')
  if (!current) {
    const [p] = await db.select({ id: properties.id }).from(properties).where(eq(properties.id, propertyId))
    if (!p) throw new EquipmentError(400, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
  }
  if (spec.place === 'unit' && unitId === null) throw new EquipmentError(400, `${spec.label}: Das gehört zu einer Wohnung. Bitte wählen Sie die Wohnung.`)
  if (spec.place === 'property' && unitId !== null) throw new EquipmentError(400, `${spec.label}: Das gehört zum Haus, nicht zu einer Wohnung.`)

  const labelText = given(body, 'label') ? textOf(body.label, 'Die Bezeichnung', EQUIPMENT_LABEL_MAX) : current ? current.label : null
  const label = labelText ?? spec.label
  const quantity = given(body, 'quantity') ? quantityOf(body.quantity) : current ? current.quantity : 1

  const installedOn = given(body, 'installedOn') ? partialDateOf(body.installedOn, 'Eingebaut seit') : current?.installedOn ?? null
  const removedOn = given(body, 'removedOn') ? partialDateOf(body.removedOn, 'Ausgebaut am') : current?.removedOn ?? null
  if (installedOn !== null && removedOn !== null && endOf(removedOn) < startOf(installedOn)) {
    throw new EquipmentError(400, '„Ausgebaut am“ liegt vor „Eingebaut seit“. Bitte prüfen Sie beide Angaben.')
  }

  const ownership = given(body, 'ownership') ? oneOfOf<EquipmentOwnership>(body.ownership, OWNERSHIP_LABELS, 'das Eigentum') : current?.ownership ?? null
  let tenantTenancyId = given(body, 'tenantTenancyId') ? optionalId(body.tenantTenancyId) : current?.tenantTenancyId ?? null
  let tenantReimbursed = given(body, 'tenantReimbursed') ? optionalBool(body.tenantReimbursed, '„Erstattet“') : current?.tenantReimbursed ?? null
  if (ownership !== 'tenant') {
    const asked = (given(body, 'tenantTenancyId') && tenantTenancyId !== null) || (given(body, 'tenantReimbursed') && tenantReimbursed !== null)
    if (asked) throw new EquipmentError(400, 'Angaben zum Mieter gibt es nur bei Ausstattung, die der Mieter eingebaut hat.')
    tenantTenancyId = null
    tenantReimbursed = null
  }
  if (tenantTenancyId !== null) {
    const [t] = await db.select({ unitId: tenancies.unitId, propertyId: units.propertyId }).from(tenancies).innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(tenancies.id, tenantTenancyId))
    if (!t) throw new EquipmentError(400, 'Dieses Mietverhältnis gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    if (unitId !== null ? t.unitId !== unitId : t.propertyId !== propertyId) {
      throw new EquipmentError(400, 'Das gewählte Mietverhältnis gehört nicht zu dieser Wohnung. Bitte wählen Sie den Mieter, der eingebaut hat.')
    }
  }

  const responsible = given(body, 'responsible') ? oneOfOf<EquipmentResponsible>(body.responsible, RESPONSIBLE_LABELS, 'die Zuständigkeit') : current?.responsible ?? null
  const condition = given(body, 'condition') ? oneOfOf<EquipmentCondition>(body.condition, CONDITION_LABELS, 'den Zustand') : current?.condition ?? null

  const heatingPlantId = given(body, 'heatingPlantId') ? optionalId(body.heatingPlantId) : current?.heatingPlantId ?? null
  if (heatingPlantId !== null) {
    if (!HEATING_KINDS.includes(kind)) throw new EquipmentError(400, 'Eine Heizanlage lässt sich nur einer Heizung, Gastherme oder Wärmepumpe zuordnen.')
    const [plant] = await db.select({ propertyId: heatingPlants.propertyId }).from(heatingPlants).where(eq(heatingPlants.id, heatingPlantId))
    if (!plant || plant.propertyId !== propertyId) throw new EquipmentError(400, 'Diese Heizanlage gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
  }

  let answers: EquipmentAnswers
  if (given(body, 'answers')) {
    const result = answersOf(kind, body.answers)
    if ('problem' in result) throw new EquipmentError(400, result.problem)
    answers = result.answers
  } else {
    // Wechselt die Art, fallen Antworten auf Fragen weg, die sie nicht stellt.
    const allowed = spec.questions as readonly string[]
    answers = Object.fromEntries(Object.entries(current?.answers ?? {}).filter(([k]) => allowed.includes(k))) as EquipmentAnswers
  }

  return {
    propertyId,
    unitId,
    kind,
    label,
    quantity,
    manufacturer: given(body, 'manufacturer') ? textOf(body.manufacturer, 'Der Hersteller', EQUIPMENT_TEXT_MAX) : current?.manufacturer ?? null,
    model: given(body, 'model') ? textOf(body.model, 'Das Modell', EQUIPMENT_TEXT_MAX) : current?.model ?? null,
    installedOn,
    removedOn,
    replacesId: current?.replacesId ?? null,
    ownership,
    tenantTenancyId,
    tenantReimbursed,
    responsible,
    condition,
    heatingPlantId,
    answers,
    note: given(body, 'note') ? textOf(body.note, 'Die Notiz', EQUIPMENT_NOTE_MAX) : current?.note ?? null,
    forUnitIds: await forUnitsOf(db, body, current, kind, propertyId),
  }
}

const rowOf = (id: string, { forUnitIds, ...v }: Values): typeof equipment.$inferInsert => ({
  ...v,
  id,
  unitsLimited: Array.isArray(forUnitIds),
  manufacturer: v.manufacturer ?? null,
  model: v.model ?? null,
  installedOn: v.installedOn ?? null,
  removedOn: v.removedOn ?? null,
  replacesId: v.replacesId ?? null,
  ownership: v.ownership ?? null,
  tenantTenancyId: v.tenantTenancyId ?? null,
  tenantReimbursed: v.tenantReimbursed ?? null,
  responsible: v.responsible ?? null,
  condition: v.condition ?? null,
  heatingPlantId: v.heatingPlantId ?? null,
  note: v.note ?? null,
  answers: Object.keys(v.answers).length === 0 ? null : JSON.stringify(v.answers),
})

// ---------- Schreiben ----------

async function writeUnits(db: Executor, id: string, forUnitIds: readonly string[] | null | undefined): Promise<void> {
  await db.delete(equipmentUnits).where(eq(equipmentUnits.equipmentId, id))
  if (forUnitIds && forUnitIds.length > 0) await db.insert(equipmentUnits).values(forUnitIds.map((unitId) => ({ equipmentId: id, unitId })))
}

export async function insertEquipment(db: Executor, id: string, wantedProperty: string | null, body: Body): Promise<Equipment> {
  const values = await prepare(db, wantedProperty, body, null)
  await db.insert(equipment).values(rowOf(id, values))
  await writeUnits(db, id, values.forUnitIds)
  return readEquipment(db, id) as Promise<Equipment>
}

// Trägt der Rumpf `ifUnchanged`, muss die Zeile dem gesehenen Stand gleichen (`requireUnchanged`).
export async function updateEquipment(db: Executor, id: string, body: Body): Promise<Equipment | null> {
  const current = await readEquipment(db, id)
  if (!current) return null
  const values = await prepare(db, null, body, current)
  const next = toEquipment(rowOf(id, values) as Row, values.forUnitIds ?? [])
  requireUnchanged('Die Ausstattung', current, next, body)
  await requireNoOverlap(db, id, values)
  const { id: _id, ...row } = rowOf(id, values)
  await db.update(equipment).set(row).where(eq(equipment.id, id))
  if (JSON.stringify(values.forUnitIds ?? null) !== JSON.stringify(current.forUnitIds ?? null)) await writeUnits(db, id, values.forUnitIds)
  if (row.unitId !== current.unitId) {
    await followEquipment(db, id, row.unitId ?? null)
    await followEquipmentDamages(db, id, row.unitId ?? null)
    await followEquipmentReminders(db, id, row.unitId ?? null)
  }
  return readEquipment(db, id)
}

// Eine Kette des Erneuerns überlappt nie (Entwurf 4.1, Durchsicht S1): Die abgelöste Zeile endet vor dem Einbau der
// neuen, sonst zählen ihre Geräte doppelt. Ein Ausbau zählt bis zum Letzten, ein Einbau ab dem Ersten; fehlt eines der
// beiden, lässt sich die Überlappung nicht ausschließen.
const OVERLAP = 'Die abgelöste und die neue Ausstattung überschneiden sich: Die alte muss vor dem Einbau der neuen ausgebaut sein. Bitte prüfen Sie „Ausgebaut am“ der alten und „Eingebaut seit“ der neuen Zeile.'
const overlaps = (removedOn: string | null | undefined, installedOn: string | null | undefined): boolean =>
  !removedOn || !installedOn || endOf(removedOn) >= startOf(installedOn)

async function requireNoOverlap(db: Executor, id: string, values: Values): Promise<void> {
  if (values.replacesId) {
    const before = await readEquipment(db, values.replacesId)
    if (before && overlaps(before.removedOn, values.installedOn)) throw new EquipmentError(400, OVERLAP)
  }
  const [after] = await db.select({ installedOn: equipment.installedOn }).from(equipment).where(eq(equipment.replacesId, id))
  if (after && overlaps(values.removedOn, after.installedOn)) throw new EquipmentError(400, OVERLAP)
}

export async function removeEquipment(db: Executor, id: string): Promise<boolean> {
  const current = await readEquipment(db, id)
  if (!current) return false
  // #801, PR 5: Dokumente des Geräts bleiben an Wohnung bzw. Objekt (Verweis ohne Fremdschlüssel, Schritt 0120).
  await detachDocuments(db, [id], [])
  await db.delete(equipment).where(eq(equipment.id, id))
  return true
}

// Erneuern (Entwurf 10.2): Tag des Einbaus (ganzer Tag, denn die alte Zeile endet am Vortag), neue Anzahl, neuer
// Hersteller und Modell. Zuständigkeit, Heizanlage und Antworten gehen mit (beim Energieausweis nicht, #1052; er
// behält seine Wohnungen und ersetzt nur seinen Vorgänger, nie den Ausweis eines anderen Gebäudes, #1074); Zustand
// und Notiz nicht. Das Eigentum geht mit,
// außer der Rumpf nennt es (das Fenster belegt „gekauft“ vor, Durchsicht K7); ohne `tenant` fallen die Angaben zum Mieter weg.
export async function renewEquipment(db: Executor, id: string, newId: string, body: Body): Promise<{ old: Equipment, renewed: Equipment } | null> {
  const current = await readEquipment(db, id)
  if (!current) return null
  const [successor] = await db.select({ id: equipment.id }).from(equipment).where(eq(equipment.replacesId, id))
  if (current.removedOn || successor) throw new EquipmentError(409, 'Diese Ausstattung ist schon ausgebaut oder erneuert. Erneuern Sie bitte die Zeile, die heute eingebaut ist.')
  if (!isFullDay(body.installedOn as string | null | undefined)) {
    throw new EquipmentError(400, 'Für das Erneuern braucht Mietfuchs den Tag des Einbaus (Tag, Monat und Jahr), denn die bisherige Zeile endet am Tag davor.')
  }
  const day = body.installedOn as string
  if (current.installedOn && day <= endOf(current.installedOn)) {
    throw new EquipmentError(400, 'Der Einbau der neuen Ausstattung muss nach dem Einbau der bisherigen liegen.')
  }
  const renewedValues = await prepare(db, null, {
    ...(given(body, 'quantity') ? { quantity: body.quantity } : {}),
    manufacturer: given(body, 'manufacturer') ? body.manufacturer : null,
    model: given(body, 'model') ? body.model : null,
    ...(given(body, 'ownership') ? { ownership: body.ownership } : {}),
    // #1052, Durchsicht M1: Ein neuer Energieausweis hat eigene Werte; die des alten gehen nicht mit.
    ...(given(body, 'answers') ? { answers: body.answers } : current.kind === 'energyCertificate' ? { answers: {} } : {}),
    installedOn: day,
  }, { ...current, removedOn: null, condition: null, note: null })
  await db.update(equipment).set({ removedOn: dayBefore(day) }).where(eq(equipment.id, id))
  await db.insert(equipment).values({ ...rowOf(newId, renewedValues), replacesId: id })
  await writeUnits(db, newId, renewedValues.forUnitIds)
  return { old: await readEquipment(db, id) as Equipment, renewed: await readEquipment(db, newId) as Equipment }
}

// Rauchwarnmelder für alle Wohnungen (Entwurf 10.2): je Wohnung eine Anzahl, leer heißt keine; gemeinsames Jahr und
// Eigentum. Eine Zeile je Wohnung, in einem Vorgang.
export async function insertSmokeAlarms(db: Executor, propertyId: string, body: Body, newId: () => string): Promise<Equipment[]> {
  const entries = Array.isArray(body.units) ? body.units : []
  const wanted: { unitId: string, quantity: number }[] = []
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object') throw new EquipmentError(400, 'Die Angaben je Wohnung sind unlesbar. Bitte laden Sie die Seite neu.')
    const { unitId, quantity } = entry as Record<string, unknown>
    if (quantity === null || quantity === undefined || quantity === '') continue
    if (typeof unitId !== 'string') throw new EquipmentError(400, 'Die Angaben je Wohnung sind unlesbar. Bitte laden Sie die Seite neu.')
    wanted.push({ unitId, quantity: quantityOf(quantity) })
  }
  if (wanted.length === 0) throw new EquipmentError(400, 'Bitte tragen Sie für mindestens eine Wohnung eine Anzahl ein.')
  const created: Equipment[] = []
  for (const w of wanted) {
    const id = newId()
    created.push(await insertEquipment(db, id, propertyId, {
      unitId: w.unitId, kind: 'smokeAlarm', quantity: w.quantity,
      installedOn: body.installedOn ?? null, ownership: body.ownership ?? null,
    }))
  }
  return created
}

// ---------- Zählen und Sicherheitsnetz ----------

export async function countEquipmentOf(db: Executor, propertyId: string): Promise<number> {
  return (await db.select({ id: equipment.id }).from(equipment).where(eq(equipment.propertyId, propertyId))).length
}
export async function countEquipmentOfUnit(db: Executor, unitId: string): Promise<number> {
  return (await db.select({ id: equipment.id }).from(equipment).where(eq(equipment.unitId, unitId))).length
}

// Energieausweise, die diese Wohnung unter „Gilt für“ nennen (#1074), auch ersetzte. Zwei heißen oft gleich („Energieausweis“),
// deshalb gehört das Ausstellungsdatum zum Namen. `sole`: Der Ausweis nennt nur diese Wohnung.
export async function certificatesOfUnit(db: Executor, unitId: string): Promise<(UnitCertificate & { replaced: boolean })[]> {
  const rows = await db.select({ id: equipment.id, label: equipment.label, installedOn: equipment.installedOn, removedOn: equipment.removedOn })
    .from(equipmentUnits).innerJoin(equipment, eq(equipmentUnits.equipmentId, equipment.id)).where(eq(equipmentUnits.unitId, unitId)).orderBy(sql`${equipment}.rowid`)
  const all = rows.length === 0 ? [] : await db.select({ id: equipmentUnits.equipmentId }).from(equipmentUnits).where(inArray(equipmentUnits.equipmentId, rows.map((r) => r.id)))
  return rows.map((r) => {
    const facts = [...(r.installedOn ? [`ausgestellt ${r.installedOn.split('-').reverse().join('.')}`] : []), ...(r.removedOn ? ['ersetzt'] : [])]
    return { name: `„${r.label}“${facts.length > 0 ? ` (${facts.join(', ')})` : ''}`, sole: all.filter((x) => x.id === r.id).length === 1, replaced: r.removedOn !== null }
  })
}

// Ausstattung am Haus (ohne Wohnung), die ein Mieter dieser Mietverhältnisse eingebaut hat (Durchsicht K2): Sie bleibt
// beim Verschieben der Wohnung im bisherigen Objekt, ihr Mietverhältnis ginge mit.
export async function countHouseEquipmentOfTenancies(db: Executor, tenancyIds: readonly string[]): Promise<number> {
  if (tenancyIds.length === 0) return 0
  return (await db.select({ id: equipment.id }).from(equipment)
    .where(and(isNull(equipment.unitId), inArray(equipment.tenantTenancyId, [...tenancyIds])))).length
}

// Verweise über Objektgrenzen (Sicherheitsnetz des Rücksprungs und des Einspielens, `crossPropertyViolations`).
export async function equipmentViolations(db: Executor): Promise<string[]> {
  const viaUnit = await db.select({ label: equipment.label }).from(equipment).innerJoin(units, eq(equipment.unitId, units.id))
    .where(ne(equipment.propertyId, units.propertyId))
  const viaTenancy = await db.select({ label: equipment.label }).from(equipment).innerJoin(tenancies, eq(equipment.tenantTenancyId, tenancies.id)).innerJoin(units, eq(tenancies.unitId, units.id))
    .where(ne(equipment.propertyId, units.propertyId))
  const viaPlant = await db.select({ label: equipment.label }).from(equipment).innerJoin(heatingPlants, eq(equipment.heatingPlantId, heatingPlants.id))
    .where(ne(equipment.propertyId, heatingPlants.propertyId))
  const viaCertificate = await db.select({ label: equipment.label }).from(equipmentUnits)
    .innerJoin(equipment, eq(equipmentUnits.equipmentId, equipment.id)).innerJoin(units, eq(equipmentUnits.unitId, units.id))
    .where(ne(equipment.propertyId, units.propertyId))
  const withPredecessor = await db.select({ label: equipment.label, propertyId: equipment.propertyId, unitId: equipment.unitId, replacesId: equipment.replacesId })
    .from(equipment).where(isNotNull(equipment.replacesId))
  const predecessors = withPredecessor.length === 0 ? [] : await db.select({ id: equipment.id, propertyId: equipment.propertyId, unitId: equipment.unitId })
    .from(equipment).where(inArray(equipment.id, withPredecessor.map((e) => e.replacesId as string)))
  const viaPredecessor = withPredecessor.filter((e) => {
    const p = predecessors.find((x) => x.id === e.replacesId)
    return p !== undefined && (p.propertyId !== e.propertyId || p.unitId !== e.unitId)
  })
  return [
    ...viaUnit.map((e) => `Die Ausstattung „${e.label}“ hängt an einer Wohnung eines anderen Objekts.`),
    ...viaTenancy.map((e) => `Die Ausstattung „${e.label}“ nennt ein Mietverhältnis eines anderen Objekts.`),
    ...viaPlant.map((e) => `Die Ausstattung „${e.label}“ nennt eine Heizanlage eines anderen Objekts.`),
    ...viaCertificate.map((e) => `Der Energieausweis „${e.label}“ gilt für eine Wohnung eines anderen Objekts.`),
    ...viaPredecessor.map((e) => `Die Ausstattung „${e.label}“ ersetzt eine Ausstattung an einem anderen Ort.`),
  ]
}
