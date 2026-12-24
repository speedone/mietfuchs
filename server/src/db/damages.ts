// Schäden lesen und schreiben (#801, PR 7, Entwurf 2026-12-04-wartung-design.md, 8). Ein Schaden gehört zu einem
// Objekt, wahlweise zu einer Wohnung, einem Gerät (das Gerät bestimmt die Wohnung) und einem Mietverhältnis der Wohnung
// (das Mietverhältnis bestimmt die Wohnung, wenn keine genannt ist).
//
// **Kein Geld am Schaden** (E4, E30): Kosten sind die Positionen der Arbeiten mit `damageId`, eine Erstattung der
// Versicherung eine Gutschrift auf demselben Weg (Kosten, Belegbuchung). Die Ursache liest nur der Hinweis zur
// 15-%-Grenze (taxAcquisition.ts); Abrechnung, Mietkonto, Kaution und die Zahlen der Steuer lesen nichts davon.
//
// Arbeiten, Dokumente und eigene Termine (#1224) verweisen ohne Fremdschlüssel auf den Schaden (schema.ts); `detachDamages`
// leert sie, wenn Schäden wegfallen (Löschen des Schadens, Löschen der Wohnung).
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { customReminders, damages, documents, equipment, properties, tenancies, units, works } from './schema.ts'
import { isFullDay } from '../../../shared/equipment.ts'
import {
  DAMAGE_DESCRIPTION_MAX, DAMAGE_REPORTED_BY_MAX, DAMAGE_TITLE_MAX, isDamageCause, isDamageClosed, isDamageInsurance, isDamageKind, isDamageStatus,
} from '../../../shared/damages.ts'
import type { Damage } from '../../../shared/types.ts'
import { WORK_CONTRACTOR_MAX } from '../../../shared/works.ts'
import { requireUnchanged } from './repository.ts'
import { followDamageDocuments } from './documents.ts'

export class DamageError extends Error {
  status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

export const NO_DAMAGE = 'Diesen Schaden gibt es nicht (mehr). Bitte laden Sie die Seite neu.'

// ---------- Lesen ----------

// Die Art nur als `request` oder `null` (Durchsicht des Entwurfs, K2).
const toDamage = (row: typeof damages.$inferSelect): Damage => ({ ...row, kind: row.kind === 'request' ? 'request' : null })

export async function readDamage(db: Executor, id: string): Promise<Damage | null> {
  const [row] = await db.select().from(damages).where(eq(damages.id, id))
  return row ? toDamage(row) : null
}

// Die Schäden eines Objekts, neueste zuerst (bei gleichem Tag der zuletzt angelegte).
export async function listDamages(db: Executor, propertyId: string): Promise<Damage[]> {
  const rows = await db.select().from(damages).where(eq(damages.propertyId, propertyId)).orderBy(sql`"noticed_on" DESC, rowid DESC`)
  return rows.map(toDamage)
}

// Alle Schäden aller Objekte, für die globale Suche (#1060); liest nur die Tabelle `damages` (searchIndex.ts).
export async function listDamagesOfAll(db: Executor): Promise<Damage[]> {
  return (await db.select().from(damages).orderBy(sql`"noticed_on" DESC, rowid DESC`)).map(toDamage)
}

// ---------- Prüfen ----------

type Body = Record<string, unknown>
const given = (body: Body, key: string): boolean => Object.hasOwn(body, key)
const optionalId = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

function textOf(value: unknown, max: number, what: string): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new DamageError(400, `${what} ist kein Text.`)
  const t = value.trim()
  if (t.length > max) throw new DamageError(400, `${what} ist zu lang (höchstens ${max.toLocaleString('de-DE')} Zeichen).`)
  return t === '' ? null : t
}
function dayOf(value: unknown, today: string, what: string): string {
  if (typeof value !== 'string' || !isFullDay(value)) throw new DamageError(400, `${what} fehlt oder ist kein Tag in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.`)
  if (value > today) throw new DamageError(400, `${what} liegt in der Zukunft. Bitte prüfen Sie den Tag.`)
  return value
}

async function prepare(db: Executor, wantedProperty: string | null, body: Body, current: Damage | null, today: string): Promise<Omit<Damage, 'id'>> {
  let propertyId: string
  if (current) {
    propertyId = current.propertyId
  } else {
    if (wantedProperty === null) throw new DamageError(400, 'Zu welchem Objekt gehört der Schaden? Bitte wählen Sie ein Objekt.')
    const [p] = await db.select({ id: properties.id }).from(properties).where(eq(properties.id, wantedProperty))
    if (!p) throw new DamageError(400, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    propertyId = wantedProperty
  }

  // Meldung oder Schaden (#893, E1): `request` oder `null`; ein Rumpf ohne `kind` lässt die Art stehen.
  const kindValue = given(body, 'kind') ? body.kind : current?.kind ?? null
  if (kindValue !== null && kindValue !== undefined && kindValue !== '' && !isDamageKind(kindValue)) throw new DamageError(400, 'Bitte wählen Sie bei der Art „Meldung“ oder „Schaden“.')
  const kind = isDamageKind(kindValue) ? kindValue : null

  const title = given(body, 'title') || !current ? textOf(body.title, DAMAGE_TITLE_MAX, 'Der Titel') : current.title
  if (title === null) {
    throw new DamageError(400, kind === 'request'
      ? 'Bitte sagen Sie im Titel, was gemeldet wurde, etwa „Abfluss im Bad verstopft“.'
      : 'Bitte geben Sie dem Schaden einen Titel, etwa „Balkontür beschädigt“.')
  }

  // Der Ort: Ein Gerät bestimmt die Wohnung. Ein Mietverhältnis bestimmt sie nicht (Durchsicht S3): Am Haus oder an einem
  // Gerät des Hauses darf jedes Mietverhältnis des Objekts als Verursacher stehen (Haustür, Treppenhaus), der Ort bleibt
  // das Haus, so wie das Fenster ihn zeigt. An einer Wohnung nur eines dieser Wohnung; wechselt sie, ohne dass der Rumpf
  // das Mietverhältnis nennt, fällt es weg, statt auf eine andere Wohnung zu zeigen.
  let unitId = given(body, 'unitId') ? optionalId(body.unitId) : current?.unitId ?? null
  const equipmentId = given(body, 'equipmentId') ? optionalId(body.equipmentId) : current?.equipmentId ?? null
  let tenancyId = given(body, 'tenancyId') ? optionalId(body.tenancyId) : current?.tenancyId ?? null
  if (equipmentId !== null) {
    const [e] = await db.select({ propertyId: equipment.propertyId, unitId: equipment.unitId }).from(equipment).where(eq(equipment.id, equipmentId))
    if (!e || e.propertyId !== propertyId) throw new DamageError(400, 'Diese Ausstattung gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
    if (given(body, 'unitId') && unitId !== null && unitId !== e.unitId) throw new DamageError(400, 'Diese Ausstattung gehört zu einer anderen Wohnung. Bitte wählen Sie die Wohnung des Geräts.')
    unitId = e.unitId
  }
  if (tenancyId !== null) {
    const [t] = await db.select({ unitId: tenancies.unitId, propertyId: units.propertyId }).from(tenancies).innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(tenancies.id, tenancyId))
    if (!t || t.propertyId !== propertyId) throw new DamageError(400, 'Dieses Mietverhältnis gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
    if (unitId !== null && unitId !== t.unitId) {
      if (given(body, 'tenancyId')) throw new DamageError(400, 'Das Mietverhältnis gehört zu einer anderen Wohnung. Bitte wählen Sie ein Mietverhältnis der Wohnung des Schadens.')
      tenancyId = null
    }
  }
  if (unitId !== null) {
    const [u] = await db.select({ propertyId: units.propertyId }).from(units).where(eq(units.id, unitId))
    if (!u || u.propertyId !== propertyId) throw new DamageError(400, 'Diese Wohnung gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
  }

  const causeValue = given(body, 'cause') ? body.cause : current?.cause ?? 'unknown'
  const cause = causeValue === null || causeValue === undefined || causeValue === '' ? 'unknown' : causeValue
  if (!isDamageCause(cause)) throw new DamageError(400, 'Bitte wählen Sie die Ursache aus der Liste.')
  const insuranceValue = given(body, 'insurance') ? body.insurance : current?.insurance ?? null
  const insurance = insuranceValue === '' || insuranceValue === undefined ? null : insuranceValue
  if (insurance !== null && !isDamageInsurance(insurance)) throw new DamageError(400, 'Bitte wählen Sie bei der Versicherung einen Eintrag aus der Liste.')
  // Eine Meldung hat keine Ursache und keine Versicherung (E2); wer sie festhalten will, führt sie als Schaden.
  if (kind === 'request' && cause !== 'unknown') {
    throw new DamageError(400, given(body, 'cause')
      ? 'Eine Meldung hat keine Ursache. Wollen Sie die Ursache festhalten, wählen Sie bei der Art „Schaden“.'
      : 'Dieser Schaden hat eine Ursache und lässt sich deshalb nicht als Meldung führen. Setzen Sie die Ursache vorher auf „unbekannt“.')
  }
  if (kind === 'request' && insurance !== null) {
    throw new DamageError(400, given(body, 'insurance')
      ? 'Eine Meldung hat keine Angabe zur Versicherung. Wollen Sie sie festhalten, wählen Sie bei der Art „Schaden“.'
      : 'Dieser Schaden hat eine Angabe zur Versicherung und lässt sich deshalb nicht als Meldung führen. Leeren Sie die Angabe vorher.')
  }
  const statusValue = given(body, 'status') ? body.status : current?.status ?? 'open'
  if (!isDamageStatus(statusValue)) throw new DamageError(400, 'Bitte wählen Sie den Stand aus der Liste.')
  const status = statusValue
  // „abgelehnt oder zurückgezogen“ nur bei der Meldung (Nachgang #893); ein Schaden aus älteren Daten behält ihn.
  if (status === 'declined' && kind !== 'request' && !(current && current.status === 'declined' && current.kind !== 'request')) {
    throw new DamageError(400, 'Den Stand „abgelehnt oder zurückgezogen“ gibt es nur bei einer Meldung. Bitte wählen Sie einen anderen Stand.')
  }

  const noticedOn = given(body, 'noticedOn') || !current
    ? dayOf(body.noticedOn, today, kind === 'request' ? 'Der Tag der Meldung' : 'Der Tag, an dem der Schaden bemerkt wurde,')
    : current.noticedOn
  // „Erledigt am“ nur beim Stand „erledigt“; ein anderer Stand nimmt den Tag mit (Bedingung damages_done_valid).
  let doneOn = given(body, 'doneOn') ? (body.doneOn === null || body.doneOn === '' ? null : dayOf(body.doneOn, today, kind === 'request' ? 'Der Tag, an dem die Meldung erledigt wurde,' : 'Der Tag, an dem der Schaden erledigt wurde,')) : current?.doneOn ?? null
  if (status !== 'done') {
    if (given(body, 'doneOn') && doneOn !== null) throw new DamageError(400, '„Erledigt am“ gehört nur zum Stand „erledigt“. Bitte wählen Sie diesen Stand oder leeren Sie den Tag.')
    doneOn = null
  }
  if (doneOn !== null && doneOn < noticedOn) {
    throw new DamageError(400, kind === 'request'
      ? '„Erledigt am“ liegt vor dem Tag der Meldung. Bitte prüfen Sie beide Tage.'
      : '„Erledigt am“ liegt vor dem Tag, an dem der Schaden bemerkt wurde. Bitte prüfen Sie beide Tage.')
  }

  return {
    propertyId,
    unitId,
    equipmentId,
    tenancyId,
    noticedOn,
    reportedBy: given(body, 'reportedBy') ? textOf(body.reportedBy, DAMAGE_REPORTED_BY_MAX, '„Gemeldet von“') : current?.reportedBy ?? null,
    title,
    description: given(body, 'description') ? textOf(body.description, DAMAGE_DESCRIPTION_MAX, 'Die Beschreibung') : current?.description ?? null,
    cause,
    insurance,
    status,
    doneOn,
    kind,
    contractor: given(body, 'contractor') ? textOf(body.contractor, WORK_CONTRACTOR_MAX, '„Beauftragt“') : current?.contractor ?? null,
  }
}

// ---------- Schreiben ----------

export async function insertDamage(db: Executor, id: string, wantedProperty: string | null, body: Body, today: string): Promise<Damage> {
  const values = await prepare(db, wantedProperty, body, null, today)
  await db.insert(damages).values({ id, ...values })
  return readDamage(db, id) as Promise<Damage>
}

// Ergänzt nach Anwesenheit des Schlüssels; mit `ifUnchanged` nur auf dem gesehenen Stand (Entwurf 12.2).
export async function updateDamage(db: Executor, id: string, body: Body, today: string): Promise<Damage | null> {
  const current = await readDamage(db, id)
  if (!current) return null
  const next = await prepare(db, null, body, current, today)
  requireUnchanged('Der Schaden', current, { id, ...next }, body)
  await db.update(damages).set(next).where(eq(damages.id, id))
  // Andere Wohnung, anderes Gerät, ein anderer Titel oder eine andere Art (Meldung/Schaden, #893): Die Dokumente des Schadens ziehen mit (Bezug in Worten).
  if (next.unitId !== current.unitId || next.title !== current.title || next.kind !== current.kind) await followDamageDocuments(db, [id])
  return readDamage(db, id)
}

// „Damit erledigt“ an der Arbeit (#893, E4): Ein Schaden oder eine Meldung, die noch nicht erledigt ist, wird mit dem Tag
// der Arbeit erledigt, im selben Schreibvorgang. Ein schon erledigter behält seinen Tag.
// `requireDamageDone` prüft vor jedem Schreiben (die Arbeit stünde sonst schon da), `markDamageDone` schreibt danach.
export async function requireDamageDone(db: Executor, id: string, doneOn: string): Promise<void> {
  const current = await readDamage(db, id)
  if (!current || isDamageClosed(current.status)) return
  if (doneOn < current.noticedOn) {
    throw new DamageError(400, current.kind === 'request'
      ? 'Die Arbeit liegt vor dem Tag der Meldung und kann sie deshalb nicht erledigen. Bitte prüfen Sie beide Tage.'
      : 'Die Arbeit liegt vor dem Tag, an dem der Schaden bemerkt wurde, und kann ihn deshalb nicht erledigen. Bitte prüfen Sie beide Tage.')
  }
}
export async function markDamageDone(db: Executor, id: string, doneOn: string): Promise<void> {
  await requireDamageDone(db, id, doneOn)
  const current = await readDamage(db, id)
  if (!current || isDamageClosed(current.status)) return
  await db.update(damages).set({ status: 'done', doneOn }).where(eq(damages.id, id))
}

// Löschen lässt Arbeiten, Dokumente und Termine des Schadens stehen; sie verlieren nur den Verweis.
export async function removeDamage(db: Executor, id: string): Promise<boolean> {
  const current = await readDamage(db, id)
  if (!current) return false
  await detachDamages(db, [id])
  await db.delete(damages).where(eq(damages.id, id))
  return true
}

// Arbeiten, Dokumente und Termine, die auf wegfallende Schäden zeigen, verlieren den Verweis (ohne Fremdschlüssel, Schritt 0122).
export async function detachDamages(db: Executor, damageIds: readonly string[]): Promise<void> {
  if (damageIds.length === 0) return
  await db.update(works).set({ damageId: null }).where(inArray(works.damageId, [...damageIds]))
  await db.update(documents).set({ damageId: null }).where(inArray(documents.damageId, [...damageIds]))
  await db.update(customReminders).set({ damageId: null }).where(inArray(customReminders.damageId, [...damageIds]))
}

// Vor dem Löschen einer Wohnung: Ihre Schäden fallen per CASCADE, Arbeiten anderswo und Dokumente bleiben ohne Verweis.
export async function detachDamagesOfUnit(db: Executor, unitId: string): Promise<void> {
  const ids = (await db.select({ id: damages.id }).from(damages).where(eq(damages.unitId, unitId))).map((r) => r.id)
  await detachDamages(db, ids)
}

// Ein Gerät hängt in eine andere Wohnung um: Seine Schäden ziehen mit (ein Mietverhältnis der alten Wohnung fällt weg),
// ebenso die Dokumente daran.
export async function followEquipmentDamages(db: Executor, equipmentId: string, unitId: string | null): Promise<void> {
  const rows = await db.select({ id: damages.id, unitId: damages.unitId }).from(damages).where(eq(damages.equipmentId, equipmentId))
  const moved = rows.filter((r) => r.unitId !== unitId).map((r) => r.id)
  if (moved.length === 0) return
  await db.update(damages).set({ unitId, tenancyId: null }).where(inArray(damages.id, moved))
  await followDamageDocuments(db, moved)
}

// ---------- Zählen und Sicherheitsnetz ----------

export async function countDamagesOf(db: Executor, propertyId: string): Promise<number> {
  return (await db.select({ id: damages.id }).from(damages).where(eq(damages.propertyId, propertyId))).length
}
// Meldungen (#893) und Schäden getrennt, für Sätze, die sie beim Namen nennen.
export async function countDamagesByKind(db: Executor, propertyId: string): Promise<{ damages: number; requests: number }> {
  const rows = await db.select({ kind: damages.kind }).from(damages).where(eq(damages.propertyId, propertyId))
  const requests = rows.filter((r) => r.kind === 'request').length
  return { damages: rows.length - requests, requests }
}
export async function countDamagesOfUnit(db: Executor, unitId: string): Promise<number> {
  return (await db.select({ id: damages.id }).from(damages).where(eq(damages.unitId, unitId))).length
}
// Schäden, die auf ein Mietverhältnis der Wohnung zeigen, selbst aber woanders stehen (ein Stand ohne Mitziehen). Sie
// hingen beim Verschieben der Wohnung an einem Mietverhältnis eines anderen Objekts.
export async function countDamagesOfTenanciesElsewhere(db: Executor, unitId: string): Promise<number> {
  const rows = await db.select({ id: damages.id, unitId: damages.unitId }).from(damages)
    .innerJoin(tenancies, eq(damages.tenancyId, tenancies.id)).where(and(eq(tenancies.unitId, unitId), isNotNull(damages.tenancyId)))
  return rows.filter((r) => r.unitId !== unitId).length
}

// Ein Schaden mit Wohnung, Gerät oder Mietverhältnis eines anderen Objekts, oder eine Arbeit an einem Schaden eines
// anderen Objekts (Wiederherstellen, Rücksprung).
export async function damageViolations(db: Executor): Promise<string[]> {
  const day = (iso: string) => iso.split('-').reverse().join('.')
  const rows = await db.select({
    title: damages.title, propertyId: damages.propertyId, unitProperty: units.propertyId, equipmentProperty: equipment.propertyId,
  }).from(damages)
    .leftJoin(units, eq(damages.unitId, units.id))
    .leftJoin(equipment, eq(damages.equipmentId, equipment.id))
  const out: string[] = []
  for (const r of rows) {
    if ((r.unitProperty !== null && r.unitProperty !== r.propertyId) || (r.equipmentProperty !== null && r.equipmentProperty !== r.propertyId)) {
      out.push(`Der Schaden „${r.title}“ verweist auf eine Wohnung oder Ausstattung eines anderen Objekts.`)
    }
  }
  const viaTenancy = await db.select({ title: damages.title, propertyId: damages.propertyId, tenancyProperty: units.propertyId }).from(damages)
    .innerJoin(tenancies, eq(damages.tenancyId, tenancies.id)).innerJoin(units, eq(tenancies.unitId, units.id))
  for (const r of viaTenancy) if (r.tenancyProperty !== r.propertyId) out.push(`Der Schaden „${r.title}“ verweist auf ein Mietverhältnis eines anderen Objekts.`)
  const viaWork = await db.select({ doneOn: works.doneOn, workProperty: works.propertyId, damageProperty: damages.propertyId }).from(works)
    .innerJoin(damages, eq(works.damageId, damages.id))
  for (const r of viaWork) if (r.workProperty !== r.damageProperty) out.push(`Die Arbeit vom ${day(r.doneOn)} gehört zu einem Schaden eines anderen Objekts.`)
  return out
}
