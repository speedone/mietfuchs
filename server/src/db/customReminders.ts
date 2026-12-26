// Eigene Termine lesen und schreiben (#801, PR 4, Entwurf 9.2). Ein Termin gehört zu einem Objekt (wahlweise zu einer
// Wohnung oder einem Gerät darin) oder zu allen Objekten (`property_id` NULL, dann ohne Wohnung und Gerät). Ob er für
// alle Objekte gilt, steht beim Anlegen fest; ändern lassen sich Titel, Termin, Wiederholung, Notiz, Wohnung, Gerät und die
// Meldung bzw. der Schaden, für den er steht (`damageId`, #1224; gleiches Objekt). Erledigen ändert daran nichts.
//
// „Erledigt“ (`completeReminder`): Mit Wiederholung rückt der Termin um sie weiter, bis er nach dem Tag des Erledigens
// liegt (ein überfälliger Jahrestermin springt nicht in die Vergangenheit), auf den Tag des ersten Termins bzw. den
// Monatsletzten (`nextReminderDue`). Ohne Wiederholung bekommt er `done_on` und verschwindet aus „Demnächst fällig“.
// Ein anderer Termin von Hand setzt den Tag des Ankers neu; derselbe Tag im Rumpf ändert nichts.
import { eq, isNull, or, sql } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { customReminders, damages, equipment, properties, units } from './schema.ts'
import { isFullDay } from '../../../shared/equipment.ts'
import { anchorDayOf, nextReminderDue, REMINDER_NOTE_MAX, REMINDER_REPEAT_MAX, REMINDER_TITLE_MAX } from '../../../shared/reminders.ts'
import { readDay } from '../../../shared/readDay.ts'
import type { CustomReminder } from '../../../shared/types.ts'
import { requireUnchanged } from './repository.ts'

export class ReminderError extends Error {
  status: 400 | 404
  constructor(status: 400 | 404, message: string) {
    super(message)
    this.status = status
  }
}

export const NO_REMINDER = 'Diesen Termin gibt es nicht (mehr). Bitte laden Sie die Seite neu.'

type Row = typeof customReminders.$inferSelect
const toReminder = (row: Row): CustomReminder => ({ ...row })

export async function readReminder(db: Executor, id: string): Promise<CustomReminder | null> {
  const [row] = await db.select().from(customReminders).where(eq(customReminders.id, id))
  return row ? toReminder(row) : null
}

// Die Termine eines Objekts samt denen für alle Objekte, in der Reihenfolge des Anlegens.
export async function listReminders(db: Executor, propertyId: string): Promise<CustomReminder[]> {
  return (await db.select().from(customReminders)
    .where(or(eq(customReminders.propertyId, propertyId), isNull(customReminders.propertyId))).orderBy(sql`rowid`)).map(toReminder)
}

type Body = Record<string, unknown>
const given = (body: Body, key: string): boolean => Object.hasOwn(body, key)
const optionalId = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

function titleOf(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') throw new ReminderError(400, 'Bitte geben Sie dem Termin einen Titel.')
  const t = value.trim()
  if (t.length > REMINDER_TITLE_MAX) throw new ReminderError(400, `Der Titel ist zu lang (höchstens ${REMINDER_TITLE_MAX} Zeichen).`)
  return t
}
function dueOf(value: unknown): string {
  if (typeof value !== 'string' || !isFullDay(value)) throw new ReminderError(400, 'Der Termin ist kein Tag in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.')
  return value
}
function repeatOf(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > REMINDER_REPEAT_MAX) {
    throw new ReminderError(400, `Die Wiederholung muss eine ganze Zahl von 1 bis ${REMINDER_REPEAT_MAX} Monaten sein.`)
  }
  return value
}
function noteOf(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new ReminderError(400, 'Die Notiz ist kein Text.')
  const t = value.trim()
  if (t.length > REMINDER_NOTE_MAX) throw new ReminderError(400, `Die Notiz ist zu lang (höchstens ${REMINDER_NOTE_MAX.toLocaleString('de-DE')} Zeichen).`)
  return t === '' ? null : t
}

async function prepare(db: Executor, wantedProperty: string | null, body: Body, current: CustomReminder | null): Promise<Omit<CustomReminder, 'id'>> {
  let propertyId: string | null
  if (current) {
    if (given(body, 'allProperties') && (body.allProperties === true) !== (current.propertyId === null)) {
      throw new ReminderError(400, 'Ob ein Termin für alle Objekte gilt, lässt sich nicht nachträglich ändern. Legen Sie ihn bitte neu an.')
    }
    propertyId = current.propertyId
  } else if (body.allProperties === true) {
    propertyId = null
  } else {
    if (wantedProperty === null) throw new ReminderError(400, 'Zu welchem Objekt gehört der Termin? Bitte wählen Sie ein Objekt.')
    const [p] = await db.select({ id: properties.id }).from(properties).where(eq(properties.id, wantedProperty))
    if (!p) throw new ReminderError(400, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    propertyId = wantedProperty
  }

  let unitId = given(body, 'unitId') ? optionalId(body.unitId) : current?.unitId ?? null
  let equipmentId = given(body, 'equipmentId') ? optionalId(body.equipmentId) : current?.equipmentId ?? null
  if (propertyId === null && (unitId !== null || equipmentId !== null)) {
    throw new ReminderError(400, 'Ein Termin für alle Objekte gehört zu keiner Wohnung und keinem Gerät.')
  }
  if (unitId !== null) {
    const [u] = await db.select({ propertyId: units.propertyId }).from(units).where(eq(units.id, unitId))
    if (!u || u.propertyId !== propertyId) throw new ReminderError(400, 'Diese Wohnung gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
  }
  if (equipmentId !== null) {
    const [e] = await db.select({ propertyId: equipment.propertyId, unitId: equipment.unitId }).from(equipment).where(eq(equipment.id, equipmentId))
    if (!e || e.propertyId !== propertyId) throw new ReminderError(400, 'Diese Ausstattung gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
    // Ein Gerät einer Wohnung nennt die Wohnung mit; ein Gerät am Haus lässt die Wahl.
    if (e.unitId !== null) {
      if (unitId !== null && unitId !== e.unitId) throw new ReminderError(400, 'Diese Ausstattung gehört zu einer anderen Wohnung. Bitte wählen Sie die Wohnung des Geräts.')
      unitId = e.unitId
    }
  }
  if (!given(body, 'equipmentId') && current?.equipmentId && unitId !== current.unitId) equipmentId = null

  const damageId = given(body, 'damageId') ? optionalId(body.damageId) : current?.damageId ?? null
  if (damageId !== null) {
    if (propertyId === null) throw new ReminderError(400, 'Ein Termin für alle Objekte gehört zu keiner Meldung und keinem Schaden.')
    const [d] = await db.select({ propertyId: damages.propertyId }).from(damages).where(eq(damages.id, damageId))
    if (!d || d.propertyId !== propertyId) throw new ReminderError(400, 'Diese Meldung oder diesen Schaden gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
  }

  const dueOn = given(body, 'dueOn') ? dueOf(body.dueOn) : current ? current.dueOn : dueOf(undefined)
  const repeatMonths = given(body, 'repeatMonths') ? repeatOf(body.repeatMonths) : current?.repeatMonths ?? null
  return {
    propertyId,
    unitId,
    equipmentId,
    title: given(body, 'title') || !current ? titleOf(body.title) : current.title,
    dueOn,
    // Das Fenster schickt den Tag immer mit; nur ein anderer Tag setzt den Anker neu (Durchsicht M1).
    anchorDay: current && dueOn === current.dueOn ? current.anchorDay : anchorDayOf(dueOn),
    repeatMonths,
    note: given(body, 'note') ? noteOf(body.note) : current?.note ?? null,
    // Wer einem erledigten Termin eine Wiederholung oder einen anderen Tag gibt, öffnet ihn wieder; Titel oder Notiz
    // allein nicht (Durchsicht M2).
    doneOn: current && current.doneOn !== null && dueOn === current.dueOn && repeatMonths === null ? current.doneOn : null,
    damageId,
  }
}

export async function insertReminder(db: Executor, id: string, wantedProperty: string | null, body: Body): Promise<CustomReminder> {
  const values = await prepare(db, wantedProperty, body, null)
  await db.insert(customReminders).values({ id, ...values })
  return readReminder(db, id) as Promise<CustomReminder>
}

export async function updateReminder(db: Executor, id: string, body: Body): Promise<CustomReminder | null> {
  const current = await readReminder(db, id)
  if (!current) return null
  const values = await prepare(db, null, body, current)
  requireUnchanged('Der Termin', current, { id, ...values }, body)
  await db.update(customReminders).set(values).where(eq(customReminders.id, id))
  return readReminder(db, id)
}

export async function removeReminder(db: Executor, id: string): Promise<boolean> {
  const current = await readReminder(db, id)
  if (!current) return false
  await db.delete(customReminders).where(eq(customReminders.id, id))
  return true
}

// „Erledigt“ am Tag `on` (Vorgabe heute, nicht in der Zukunft). Mit `ifUnchanged` nur auf dem gesehenen Stand: Ein
// zweiter Tab rückt einen Termin sonst ein zweites Mal weiter (Durchsicht K5).
export async function completeReminder(db: Executor, id: string, body: Body, today: string): Promise<CustomReminder | null> {
  const current = await readReminder(db, id)
  if (!current) return null
  requireUnchanged('Der Termin', current, null, body)
  const on = body.on === undefined || body.on === null || body.on === '' ? today : dueOf(body.on)
  if (on > today) throw new ReminderError(400, 'Der Tag des Erledigens liegt in der Zukunft. Bitte tragen Sie den Tag ein, an dem es erledigt wurde.')
  if (current.repeatMonths === null) {
    if (current.doneOn !== null) return current
    await db.update(customReminders).set({ doneOn: on }).where(eq(customReminders.id, id))
  } else {
    // Ohne lesbaren Tag gibt es keinen nächsten (#1395)
    const due = readDay(current.dueOn)
    if (due === null) throw new ReminderError(400, `Der gespeicherte Tag dieses Termins („${current.dueOn}“) steht nicht im Kalender, deshalb lässt sich der nächste nicht berechnen. Tragen Sie den Tag bei „Am“ neu ein.`)
    let next = nextReminderDue(due, current.anchorDay, current.repeatMonths)
    while (next <= on) next = nextReminderDue(next, current.anchorDay, current.repeatMonths)
    await db.update(customReminders).set({ dueOn: next }).where(eq(customReminders.id, id))
  }
  return readReminder(db, id)
}

// Ein Gerät hängt in eine andere Wohnung oder ans Haus um (#1238): Seine Termine ziehen mit. Sonst stünden sie weiter in
// der Akte der alten Wohnung, und deren Löschen nähme sie mit (CASCADE).
export async function followEquipmentReminders(db: Executor, equipmentId: string, unitId: string | null): Promise<void> {
  await db.update(customReminders).set({ unitId }).where(eq(customReminders.equipmentId, equipmentId))
}

// ---------- Zählen und Sicherheitsnetz ----------

export async function countRemindersOf(db: Executor, propertyId: string): Promise<number> {
  return (await db.select({ id: customReminders.id }).from(customReminders).where(eq(customReminders.propertyId, propertyId))).length
}
export async function countRemindersOfUnit(db: Executor, unitId: string): Promise<number> {
  return (await db.select({ id: customReminders.id }).from(customReminders).where(eq(customReminders.unitId, unitId))).length
}

// Ein Termin mit Wohnung oder Gerät eines anderen Objekts (Wiederherstellen, Rücksprung). Dass ein Gerät inzwischen in
// einer anderen Wohnung desselben Objekts steht als der Termin, ist kein Verstoß: Das Gerät darf die Wohnung wechseln.
export async function reminderViolations(db: Executor): Promise<string[]> {
  const rows = await db.select({
    title: customReminders.title, propertyId: customReminders.propertyId,
    unitProperty: units.propertyId, equipmentProperty: equipment.propertyId, damageProperty: damages.propertyId,
  }).from(customReminders)
    .leftJoin(units, eq(customReminders.unitId, units.id))
    .leftJoin(equipment, eq(customReminders.equipmentId, equipment.id))
    .leftJoin(damages, eq(customReminders.damageId, damages.id))
  const out: string[] = []
  for (const r of rows) {
    if ((r.unitProperty !== null && r.unitProperty !== r.propertyId) || (r.equipmentProperty !== null && r.equipmentProperty !== r.propertyId)) {
      out.push(`Der Termin „${r.title}“ verweist auf eine Wohnung oder Ausstattung eines anderen Objekts.`)
    }
    if (r.damageProperty !== null && r.damageProperty !== r.propertyId) out.push(`Der Termin „${r.title}“ verweist auf eine Meldung oder einen Schaden eines anderen Objekts.`)
  }
  return out
}
