// Abweichungen je Prüfpflicht lesen und schreiben (#801, PR 4, Entwurf 5.2, E3, E18, E25). Gespeichert wird nur, was der
// Vermieter abweichend angibt; die Pflichten selbst rechnet `dutiesOf` (shared/maintenance/duties.ts). Die Prüfungen
// stehen hier, vor jedem Schreiben, je mit einem Satz (400):
//
// - Die Pflicht gehört zur Art des Geräts (der Schlüssel hat keine Bedingung, Entwurf E2).
// - **Eigener Abstand**: Angenommen wird er nur, wenn `dutiesOf` ihn auch rechnet. So gilt dieselbe Regel wie in der
//   Rechnung: bei einer Empfehlung frei, bei einer gesetzlichen Frist nur kürzer, bei einer Pflicht ohne Abstand oder
//   mit festem Termin gar nicht. Ohne letzte Prüfung und Einbau wird zur Probe heute als Bezugstag angenommen.
// - Letzte Prüfung nicht in der Zukunft; Fälligkeitsmonat nur beim Aufzug, Optimierungsbedarf nur bei den Prüfungen
//   nach § 60a und § 60b GModG, beide nur mit letzter Prüfung.
//
// `PUT` ersetzt die ganze Zeile (das Fenster „Einstellen“ schickt alle Angaben); ohne jede Angabe wird sie gelöscht.
// Mit `ifUnchanged` (der Stand, den das Fenster gezeigt hat) lehnt es ab, wenn ein anderes Fenster inzwischen gespeichert
// hat (Durchsicht S1); verglichen werden nur die Angaben, ohne Zeile gilt der Stand als leer (`settingState`).
import { and, eq } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { readEquipment } from './equipment.ts'
import { equipmentDutySettings, properties, units } from './schema.ts'
import { isFullDay } from '../../../shared/equipment.ts'
import { DUTY_INTERVAL_MAX, DUTY_KEYS_WITH_DUE_MONTH, DUTY_KEYS_WITH_OPTIMIZATION, DUTY_KEYS_DATED_BY_NOTICE, DUTY_REASON_MAX, OWN_INTERVAL_REFUSED } from '../../../shared/dutySettings.ts'
import { kindSpec, type DutyKey } from '../../../shared/maintenance/catalog.ts'
import { dutiesOf, type Duty } from '../../../shared/maintenance/duties.ts'
import type { EquipmentDutySetting, EquipmentKind } from '../../../shared/types.ts'
import { dutyInputsOf, isDutyKey, unitCountOf } from '../duties.ts'
import { requireUnchanged } from './repository.ts'

export class DutySettingError extends Error {
  status: 400 | 404
  constructor(status: 400 | 404, message: string) {
    super(message)
    this.status = status
  }
}

type Row = typeof equipmentDutySettings.$inferSelect
const toSetting = (row: Row): EquipmentDutySetting => ({ ...row })

export async function listDutySettings(db: Executor, equipmentIds: readonly string[]): Promise<EquipmentDutySetting[]> {
  if (equipmentIds.length === 0) return []
  const wanted = new Set(equipmentIds)
  return (await db.select().from(equipmentDutySettings)).filter((r) => wanted.has(r.equipmentId)).map(toSetting)
}

export async function readDutySetting(db: Executor, equipmentId: string, dutyKey: string): Promise<EquipmentDutySetting | null> {
  const [row] = await db.select().from(equipmentDutySettings)
    .where(and(eq(equipmentDutySettings.equipmentId, equipmentId), eq(equipmentDutySettings.dutyKey, dutyKey)))
  return row ? toSetting(row) : null
}

type Body = Record<string, unknown>

function dayOf(value: unknown, what: string): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' || !isFullDay(value)) throw new DutySettingError(400, `${what} ist kein Tag in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.`)
  return value
}
function monthOf(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new DutySettingError(400, 'Der Fälligkeitsmonat laut Prüfbuch ist kein Monat in der Form JJJJ-MM.')
  return value
}
function intervalOf(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > DUTY_INTERVAL_MAX) {
    throw new DutySettingError(400, `Der eigene Abstand muss eine ganze Zahl von 1 bis ${DUTY_INTERVAL_MAX} Monaten sein.`)
  }
  return value
}
function reasonOf(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new DutySettingError(400, 'Der Grund ist kein Text.')
  const t = value.trim()
  if (t.length > DUTY_REASON_MAX) throw new DutySettingError(400, `Der Grund ist zu lang (höchstens ${DUTY_REASON_MAX} Zeichen).`)
  return t === '' ? null : t
}
function boolOf(value: unknown): boolean | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'boolean') throw new DutySettingError(400, '„Optimierungsbedarf festgestellt“ ist ja oder nein.')
  return value
}

// Die Angaben einer Einstellung, ohne Zeile leer; so vergleicht `requireUnchanged` gesehenen und gespeicherten Stand.
const SETTING_FIELDS = ['intervalMonths', 'dueOverride', 'disabledReason', 'lastDoneOn', 'lastDueMonth', 'optimizationNeeded'] as const
function settingState(s: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (s === null || typeof s !== 'object') return out
  for (const key of SETTING_FIELDS) {
    const value = (s as Record<string, unknown>)[key]
    if (value !== null && value !== undefined) out[key] = value
  }
  return out
}

const isEmpty = (s: EquipmentDutySetting): boolean =>
  s.intervalMonths == null && s.dueOverride == null && s.disabledReason == null && s.lastDoneOn == null && s.lastDueMonth == null && s.optimizationNeeded == null

// Speichert die Einstellung einer Pflicht (`null`: Gerät fehlt). Ergebnis die gespeicherte Zeile oder `null`, wenn sie
// ohne Angabe wegfiel.
export async function saveDutySetting(db: Executor, equipmentId: string, dutyKey: string, body: Body, today: string): Promise<{ setting: EquipmentDutySetting | null } | null> {
  const eq0 = await readEquipment(db, equipmentId)
  if (!eq0) return null
  if (!isDutyKey(dutyKey) || !kindSpec(eq0.kind).duties.includes(dutyKey)) {
    throw new DutySettingError(400, 'Diese Prüfung gibt es für diese Ausstattung nicht. Bitte laden Sie die Seite neu.')
  }
  const key: DutyKey = dutyKey
  const setting: EquipmentDutySetting = {
    equipmentId,
    dutyKey: key,
    intervalMonths: intervalOf(body.intervalMonths),
    dueOverride: dayOf(body.dueOverride, 'Der Termin laut Bescheid'),
    disabledReason: reasonOf(body.disabledReason),
    lastDoneOn: dayOf(body.lastDoneOn, 'Die letzte Prüfung'),
    lastDueMonth: monthOf(body.lastDueMonth),
    optimizationNeeded: boolOf(body.optimizationNeeded),
  }
  if (setting.lastDoneOn && setting.lastDoneOn > today) throw new DutySettingError(400, 'Die letzte Prüfung liegt in der Zukunft. Bitte tragen Sie den Tag ein, an dem sie stattfand.')
  if (setting.lastDueMonth && !DUTY_KEYS_WITH_DUE_MONTH.includes(key)) throw new DutySettingError(400, 'Einen Fälligkeitsmonat laut Prüfbuch gibt es nur bei der Hauptprüfung des Aufzugs.')
  if (setting.optimizationNeeded !== null && !DUTY_KEYS_WITH_OPTIMIZATION.includes(key)) throw new DutySettingError(400, 'Optimierungsbedarf gibt es nur bei der Prüfung der Heizung oder der Wärmepumpe.')
  if ((setting.lastDueMonth || setting.optimizationNeeded !== null) && !setting.lastDoneOn) {
    throw new DutySettingError(400, 'Fälligkeitsmonat und Optimierungsbedarf gehören zu einer Prüfung. Bitte tragen Sie den Tag der letzten Prüfung ein.')
  }
  if (setting.intervalMonths !== null && setting.intervalMonths !== undefined) await requireIntervalApplies(db, eq0, key, setting, today)
  if (setting.dueOverride) await requireOverrideWithinLaw(db, eq0, key, setting)

  const where = and(eq(equipmentDutySettings.equipmentId, equipmentId), eq(equipmentDutySettings.dutyKey, key))
  const current = await readDutySetting(db, equipmentId, key)
  if (Object.hasOwn(body, 'ifUnchanged')) {
    requireUnchanged('Die Einstellung dieser Prüfung', settingState(current), settingState(setting), { ifUnchanged: settingState(body.ifUnchanged) })
  }
  if (isEmpty(setting)) {
    await db.delete(equipmentDutySettings).where(where)
    return { setting: null }
  }
  const row = {
    equipmentId, dutyKey: key,
    intervalMonths: setting.intervalMonths ?? null, dueOverride: setting.dueOverride ?? null, disabledReason: setting.disabledReason ?? null,
    lastDoneOn: setting.lastDoneOn ?? null, lastDueMonth: setting.lastDueMonth ?? null, optimizationNeeded: setting.optimizationNeeded ?? null,
  }
  if (current) {
    const { equipmentId: _e, dutyKey: _k, ...rest } = row
    await db.update(equipmentDutySettings).set(rest).where(where)
  } else {
    await db.insert(equipmentDutySettings).values(row)
  }
  return { setting: await readDutySetting(db, equipmentId, key) }
}

type StoredEquipment = NonNullable<Awaited<ReturnType<typeof readEquipment>>>

// Die letzte Prüfung bzw. Wartung beim Anlegen (Praxisrunde A): `lastDone` im Rumpf von `POST /api/equipment` und
// `/api/equipment/smoke-alarms`, je Pflicht ein Tag (`{ 'heating.maintenance': '2026-10-01' }`); eine fehlende oder leere
// Angabe heißt „weiß ich nicht“. Eingetragen wird nur, was genannt ist (Durchsicht M1: ein Tag für alle setzte mit der
// Wartung auch die Abgasmessung, mit der Zwischenprüfung des Aufzugs die Hauptprüfung). Vor dem Anlegen geprüft
// (`lastDoneOfBody`: Pflicht der Art, Tag, nicht in der Zukunft), danach im selben Vorgang eingetragen (`recordLastDone`).
export type LastDoneByDuty = Partial<Record<DutyKey, string>>
export function lastDoneOfBody(body: Body, kind: EquipmentKind | null, today: string): LastDoneByDuty {
  const raw = body.lastDone
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new DutySettingError(400, 'Die letzte Prüfung ist nicht lesbar. Bitte nennen Sie je Prüfung einen Tag.')
  const out: LastDoneByDuty = {}
  for (const [key, value] of Object.entries(raw)) {
    const day = dayOf(value, 'Die letzte Prüfung')
    if (day === null) continue
    if (!isDutyKey(key) || (kind !== null && !kindSpec(kind).duties.includes(key))) {
      throw new DutySettingError(400, 'Diese Prüfung gibt es bei dieser Art von Gerät nicht. Bitte wählen Sie den Tag bei einer Prüfung des Geräts.')
    }
    if (day > today) throw new DutySettingError(400, 'Die letzte Prüfung liegt in der Zukunft. Bitte tragen Sie den Tag ein, an dem sie stattfand.')
    out[key] = day
  }
  return out
}
export async function recordLastDone(db: Executor, equipmentId: string, lastDone: LastDoneByDuty): Promise<void> {
  for (const [dutyKey, lastDoneOn] of Object.entries(lastDone)) {
    if (!lastDoneOn) continue
    await db.insert(equipmentDutySettings).values({
      equipmentId, dutyKey, intervalMonths: null, dueOverride: null, disabledReason: null, lastDoneOn, lastDueMonth: null, optimizationNeeded: null,
    })
  }
}

// Die Pflicht, wie `dutiesOf` sie mit dieser Einstellung rechnet (`assumeDone`: Bezugstag, wenn keiner bekannt ist).
async function dutyWith(db: Executor, eq0: StoredEquipment, key: DutyKey, setting: EquipmentDutySetting, assumeDone: string | null): Promise<Duty | undefined> {
  const [property] = await db.select({ kind: properties.kind, state: properties.state }).from(properties).where(eq(properties.id, eq0.propertyId))
  const unitRows = await db.select({ id: units.id, name: units.name, parentUnitId: units.parentUnitId }).from(units).where(eq(units.propertyId, eq0.propertyId))
  const inputs = dutyInputsOf([setting])
  const done = inputs.done[key] || eq0.installedOn || assumeDone === null ? inputs.done : { ...inputs.done, [key]: { on: assumeDone } }
  const ctx = { property: { kind: property?.kind ?? 'mfh', state: property?.state ?? null }, unitCount: unitCountOf(unitRows), done, settings: inputs.settings }
  return dutiesOf(eq0, ctx).find((d) => d.dutyKey === key)
}

const dayDe = (iso: string): string => iso.split('-').reverse().join('.')

// Ein Termin laut Bescheid oder Prüfbuch verlängert keine gesetzliche Frist (Durchsicht S4): später als der errechnete
// späteste Tag nur, wo der Feuerstättenbescheid den Termin festlegt. Ohne Bezugstag gibt es nichts zu vergleichen.
async function requireOverrideWithinLaw(db: Executor, eq0: StoredEquipment, key: DutyKey, setting: EquipmentDutySetting): Promise<void> {
  if (DUTY_KEYS_DATED_BY_NOTICE.includes(key) || !setting.dueOverride) return
  const duty = await dutyWith(db, eq0, key, { ...setting, dueOverride: null, disabledReason: null }, null)
  if (!duty || duty.rank !== 'due' || duty.applies === 'no') return
  const limit = duty.latestDue ?? duty.nextDue
  if (limit === null || setting.dueOverride <= limit) return
  throw new DutySettingError(400, `Der Termin laut Bescheid oder Prüfbuch liegt nach der gesetzlichen Frist (spätestens ${dayDe(limit)}). Ein eigener Termin verlängert sie nicht; tragen Sie bitte einen Termin bis dahin ein oder lassen Sie das Feld leer.`)
}

// Gilt der eigene Abstand? Gerechnet mit `dutiesOf` selbst, damit Fenster, Liste und Prüfung dieselbe Regel haben.
async function requireIntervalApplies(db: Executor, eq0: StoredEquipment, key: DutyKey, setting: EquipmentDutySetting, today: string): Promise<void> {
  // Folgt der Termin nicht aus einem Abstand, sagt die Ablehnung den wahren Grund (Durchsicht S3).
  const refused = OWN_INTERVAL_REFUSED[key]
  if (refused) throw new DutySettingError(400, refused)
  // Ohne Bezugstag rechnet `dutiesOf` keinen Termin; zur Probe gilt heute.
  const own = setting.intervalMonths
  const duty = await dutyWith(db, eq0, key, setting, today)
  if (duty && duty.intervalMonths === own) return
  throw new DutySettingError(400, duty?.rank === 'due'
    ? 'Ein eigener Abstand ist bei einer gesetzlichen Frist nur kürzer als die Frist möglich.'
    : 'Für diese Prüfung lässt sich kein eigener Abstand einstellen.')
}
