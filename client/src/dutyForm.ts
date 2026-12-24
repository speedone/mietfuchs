// Formulare des Reiters „Anstehend“ (#801, PR 4): „Prüfung einstellen“ (Abweichung je Pflicht, Entwurf 5.2, E3, E18,
// E25) und „Eigener Termin“ (Entwurf 9.2). Ohne React; dieselben Grenzen wie der Server (shared/dutySettings.ts,
// shared/reminders.ts). Ob ein eigener Abstand gilt (bei gesetzlicher Frist nur kürzer), entscheidet der Server mit
// `dutiesOf`; das Fenster sagt die Regel vorher.
import type { Checked, Problem } from './formProblems'
import { DUTY_INTERVAL_MAX, DUTY_KEYS_WITH_DUE_MONTH, DUTY_KEYS_WITH_OPTIMIZATION, DUTY_REASON_MAX, OWN_INTERVAL_REFUSED } from '../../shared/dutySettings.ts'
import { isFullDay } from '../../shared/equipment.ts'
import type { DutyKey } from '../../shared/maintenance/catalog.ts'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import { REMINDER_NOTE_MAX, REMINDER_REPEAT_MAX, REMINDER_TITLE_MAX } from '../../shared/reminders.ts'
import { damageNoun } from '../../shared/damages.ts'
import { fmtDate } from './api'
import { placeOfDamage } from './damageForm'
import type { CustomReminder, Damage, Tenancy } from '../../shared/types.ts'

// ---------- Prüfung einstellen ----------

export type DutySettingsForm = {
  lastDoneOn: string
  intervalMonths: string
  dueOverride: string
  disabled: boolean
  disabledReason: string
  lastDueMonth: string
  optimizationNeeded: '' | 'yes' | 'no'
}
export type DutySettingsField = 'lastDoneOn' | 'intervalMonths' | 'dueOverride' | 'disabledReason' | 'lastDueMonth'
export type DutySettingsBody = {
  lastDoneOn: string | null
  intervalMonths: number | null
  dueOverride: string | null
  disabledReason: string | null
  lastDueMonth: string | null
  optimizationNeeded: boolean | null
}

const has = (list: readonly DutyKey[], key: string): boolean => list.some((k) => k === key)
export const asksDueMonth = (item: Pick<DutyListItem, 'dutyKey'>): boolean => has(DUTY_KEYS_WITH_DUE_MONTH, item.dutyKey)
export const asksOptimization = (item: Pick<DutyListItem, 'dutyKey'>): boolean => has(DUTY_KEYS_WITH_OPTIMIZATION, item.dutyKey)

// Ein eigener Abstand nur, wo `dutiesOf` ihn rechnet: bei einer Empfehlung und einer Pflicht ohne festen Abstand frei
// (dort ist der Abstand eine Herstellerangabe, die Angabe am Gerät geht vor, Durchsicht S2), bei einer gesetzlichen Frist
// nur kürzer; eine Information und eine Pflicht aus `OWN_INTERVAL_REFUSED` haben keinen.
export function intervalRule(item: Pick<DutyListItem, 'dutyKey' | 'rank' | 'intervalMonths' | 'calendarYears' | 'setting'>): 'free' | 'shorter' | null {
  if (Object.hasOwn(OWN_INTERVAL_REFUSED, item.dutyKey)) return null
  if (item.rank === 'recommended' || item.rank === 'dutyNoInterval') return 'free'
  // Auch eine Frist in Kalenderjahren nimmt einen kürzeren Abstand (Abgasmessung, Durchsicht K4).
  if (item.rank === 'due' && (item.intervalMonths !== null || item.calendarYears || item.setting?.intervalMonths != null)) return 'shorter'
  return null
}

export const INTERVAL_HINTS = {
  free: 'Leer lassen für den empfohlenen Abstand.',
  shorter: 'Bei einer gesetzlichen Frist nur kürzer als die Frist. Leer lassen für die gesetzliche Frist.',
} as const

// Der Satz am Feld „Eigener Abstand“; `null` ohne Feld.
export function intervalHint(item: Pick<DutyListItem, 'dutyKey' | 'rank' | 'intervalMonths' | 'calendarYears' | 'setting'>): string | null {
  const rule = intervalRule(item)
  if (rule === null) return null
  if (item.rank === 'dutyNoInterval') return 'Leer lassen für den üblichen Abstand. Nennt der Hersteller für dieses Gerät einen kürzeren, tragen Sie ihn hier ein.'
  return INTERVAL_HINTS[rule]
}

export function dutySettingsFormOf(item: DutyListItem): DutySettingsForm {
  const s = item.setting
  return {
    lastDoneOn: s?.lastDoneOn ?? '',
    intervalMonths: s?.intervalMonths != null ? String(s.intervalMonths) : '',
    dueOverride: s?.dueOverride ?? '',
    disabled: !!s?.disabledReason,
    disabledReason: s?.disabledReason ?? '',
    lastDueMonth: s?.lastDueMonth ?? '',
    optimizationNeeded: s?.optimizationNeeded == null ? '' : s.optimizationNeeded ? 'yes' : 'no',
  }
}

const trimmed = (s: string): string | null => (s.trim() === '' ? null : s.trim())

export function dutySettingsBody(form: DutySettingsForm, item: DutyListItem, today: string): Checked<DutySettingsBody, DutySettingsField> {
  const problems: Problem<DutySettingsField>[] = []
  const what = item.title
  const lastDoneOn = trimmed(form.lastDoneOn)
  if (lastDoneOn !== null && !isFullDay(lastDoneOn)) problems.push({ field: 'lastDoneOn', short: 'Kein Tag', text: `${what}: Wählen Sie den Tag der letzten Prüfung im Kalender.` })
  else if (lastDoneOn !== null && lastDoneOn > today) problems.push({ field: 'lastDoneOn', short: 'Liegt in der Zukunft', text: `${what}: Die letzte Prüfung liegt in der Zukunft. Tragen Sie den Tag ein, an dem sie stattfand.` })

  let intervalMonths: number | null = null
  const rawInterval = form.intervalMonths.trim()
  if (rawInterval !== '' && intervalRule(item) !== null) {
    const n = Number(rawInterval)
    if (!Number.isInteger(n) || n < 1 || n > DUTY_INTERVAL_MAX) {
      problems.push({ field: 'intervalMonths', short: 'Ungültig', text: `${what}: Der eigene Abstand ist eine ganze Zahl von 1 bis ${DUTY_INTERVAL_MAX} Monaten.` })
    } else intervalMonths = n
  }

  const dueOverride = trimmed(form.dueOverride)
  if (dueOverride !== null && !isFullDay(dueOverride)) problems.push({ field: 'dueOverride', short: 'Kein Tag', text: `${what}: Wählen Sie den Termin laut Bescheid im Kalender.` })

  let disabledReason: string | null = null
  if (form.disabled) {
    disabledReason = trimmed(form.disabledReason)
    if (disabledReason === null) problems.push({ field: 'disabledReason', short: 'Grund fehlt', text: `${what}: Nennen Sie den Grund, warum die Prüfung nicht anfällt.` })
    else if (disabledReason.length > DUTY_REASON_MAX) problems.push({ field: 'disabledReason', short: 'Zu lang', text: `${what}: Der Grund ist zu lang (höchstens ${DUTY_REASON_MAX} Zeichen).` })
  }

  const lastDueMonth = asksDueMonth(item) ? trimmed(form.lastDueMonth) : null
  if (lastDueMonth !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(lastDueMonth)) problems.push({ field: 'lastDueMonth', short: 'Kein Monat', text: `${what}: Der Fälligkeitsmonat laut Prüfbuch ist kein Monat.` })
  const optimizationNeeded = asksOptimization(item) && form.optimizationNeeded !== '' ? form.optimizationNeeded === 'yes' : null
  if ((lastDueMonth !== null || optimizationNeeded !== null) && lastDoneOn === null) {
    problems.push({ field: 'lastDoneOn', short: 'Tag fehlt', text: `${what}: ${lastDueMonth !== null ? 'Der Fälligkeitsmonat' : 'Der Optimierungsbedarf'} gehört zu einer Prüfung. Tragen Sie den Tag der letzten Prüfung ein.` })
  }
  if (problems.length > 0) return { problems }
  return { body: { lastDoneOn, intervalMonths, dueOverride, disabledReason, lastDueMonth, optimizationNeeded } }
}

// ---------- Eigener Termin ----------

export type ReminderForm = {
  title: string
  dueOn: string
  repeatMonths: string
  note: string
  // '' = Objekt, `unit:<id>`, `equipment:<id>`
  place: string
  allProperties: boolean
  // Meldung oder Schaden, für den der Termin steht (#1224), '' keiner
  damageId: string
}
export type ReminderField = 'title' | 'dueOn' | 'repeatMonths' | 'note'
export type ReminderBody = {
  title: string
  dueOn: string
  repeatMonths: number | null
  note: string | null
  unitId: string | null
  equipmentId: string | null
  damageId: string | null
  allProperties?: boolean
}

export const REPEAT_OPTIONS: readonly { value: string; label: string }[] = [
  { value: '', label: 'Einmalig' },
  { value: '1', label: 'Jeden Monat' },
  { value: '3', label: 'Alle 3 Monate' },
  { value: '6', label: 'Alle 6 Monate' },
  { value: '12', label: 'Jährlich' },
  { value: '24', label: 'Alle 2 Jahre' },
  { value: '60', label: 'Alle 5 Jahre' },
]
// Die Optionen der Wiederholung, mit einem gespeicherten Wert, der in der Liste fehlt.
export function repeatOptions(current: string): { value: string; label: string }[] {
  if (REPEAT_OPTIONS.some((o) => o.value === current)) return [...REPEAT_OPTIONS]
  return [...REPEAT_OPTIONS, { value: current, label: `Alle ${current} Monate` }]
}

export const placeOfReminder = (r: Pick<CustomReminder, 'unitId' | 'equipmentId'>): string =>
  r.equipmentId ? `equipment:${r.equipmentId}` : r.unitId ? `unit:${r.unitId}` : ''

// „Termin anlegen“ an einer Meldung oder einem Schaden (#1224): Titel und Ort vorbelegt. Der Titel steht im Kalender, und
// der nennt nie den Mieter: Kommt im Titel ein Name eines Mieters oder dessen vor, der gemeldet hat, steht statt seiner nur Art und Tag.
export type ReminderPreset = { title: string; place: string; damageId: string }
const words = (text: string): string[] => text.toLocaleLowerCase('de').split(/[^\p{L}]+/u).filter((w) => w.length >= 3)
const NOT_NAMES = new Set(['herr', 'frau', 'familie', 'und', 'von', 'der', 'die', 'das', 'den', 'dem'])
export function reminderPresetOf(d: Pick<Damage, 'id' | 'title' | 'kind' | 'noticedOn' | 'reportedBy' | 'unitId' | 'equipmentId'>, tenancies: readonly Pick<Tenancy, 'tenantName'>[]): ReminderPreset {
  const names = new Set([...tenancies.map((t) => t.tenantName), d.reportedBy ?? ''].flatMap(words).filter((w) => !NOT_NAMES.has(w)))
  // Auch „Müllers Dusche“ nennt den Namen
  const named = words(d.title).some((w) => names.has(w) || (w.endsWith('s') && names.has(w.slice(0, -1))))
  return { title: named ? `${damageNoun(d)} vom ${fmtDate(d.noticedOn)}` : d.title, place: placeOfDamage(d), damageId: d.id }
}

export function reminderFormOf(r: CustomReminder | null, preset: ReminderPreset | null = null): ReminderForm {
  if (!r) return { title: preset?.title ?? '', dueOn: '', repeatMonths: '', note: '', place: preset?.place ?? '', allProperties: false, damageId: preset?.damageId ?? '' }
  return {
    title: r.title,
    dueOn: r.dueOn,
    repeatMonths: r.repeatMonths === null ? '' : String(r.repeatMonths),
    note: r.note ?? '',
    place: placeOfReminder(r),
    allProperties: r.propertyId === null,
    damageId: r.damageId ?? '',
  }
}

export function reminderBody(form: ReminderForm, creating: boolean): Checked<ReminderBody, ReminderField> {
  const problems: Problem<ReminderField>[] = []
  const title = form.title.trim()
  if (title === '') problems.push({ field: 'title', short: 'Titel fehlt', text: 'Termin: Geben Sie dem Termin einen Titel.' })
  else if (title.length > REMINDER_TITLE_MAX) problems.push({ field: 'title', short: 'Zu lang', text: `Termin: Der Titel ist zu lang (höchstens ${REMINDER_TITLE_MAX} Zeichen).` })
  if (!isFullDay(form.dueOn)) problems.push({ field: 'dueOn', short: 'Tag fehlt', text: 'Termin: Wählen Sie den Tag im Kalender.' })
  let repeatMonths: number | null = null
  if (form.repeatMonths.trim() !== '') {
    const n = Number(form.repeatMonths)
    if (!Number.isInteger(n) || n < 1 || n > REMINDER_REPEAT_MAX) problems.push({ field: 'repeatMonths', short: 'Ungültig', text: `Termin: Die Wiederholung ist eine ganze Zahl von 1 bis ${REMINDER_REPEAT_MAX} Monaten.` })
    else repeatMonths = n
  }
  const note = form.note.trim()
  if (note.length > REMINDER_NOTE_MAX) problems.push({ field: 'note', short: 'Zu lang', text: `Termin: Die Notiz ist zu lang (höchstens ${REMINDER_NOTE_MAX.toLocaleString('de-DE')} Zeichen).` })
  if (problems.length > 0) return { problems }
  const all = creating && form.allProperties
  const [kind, id] = form.place.split(':')
  const body: ReminderBody = {
    title,
    dueOn: form.dueOn,
    repeatMonths,
    note: note === '' ? null : note,
    unitId: !all && kind === 'unit' && id ? id : null,
    equipmentId: !all && kind === 'equipment' && id ? id : null,
    damageId: !all && form.damageId !== '' ? form.damageId : null,
  }
  // Ein Gerät einer Wohnung nennt der Server mit seiner Wohnung; geschickt wird nur das Gerät.
  if (creating) body.allProperties = all
  return { body }
}

export const REMINDER_ALL_HINT = 'Ein Termin für alle Objekte steht in „Demnächst fällig“ jedes Objekts und gehört zu keiner Wohnung und keinem Gerät. Das lässt sich später nicht ändern.'
