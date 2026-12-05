// Reiter „Prüfungen“ der Seite „Ausstattung & Wartung“ (#801, PR 4, Entwurf 2026-12-04-wartung-design.md, 5.3): die
// Pflichten aus `GET /api/duties` in Gruppen und mit Texten, ohne React. Welche Pflicht gilt, wie oft und mit welcher
// Fundstelle, rechnet der Server (`dutiesOf`); hier wird nur sortiert und beschriftet.
//
// - **Keine gelbe Zeile ohne Grund**: Gelb (offen) ist eine gesetzliche Pflicht im Fenster von 90 Tagen, rot eine
//   abgelaufene. Eine Empfehlung bleibt zur Information, bis ihr spätester Tag verstrichen ist; eine reine Information
//   ist nie farbig.
// - **Eine Empfehlung sagt ausdrücklich, dass sie keine gesetzliche Pflicht ist**, und nennt ihre Grundlage (Norm).
// - Die Eichfrist eines Zählers steht mit da (Entwurf E14), wird aber auf der Seite Zähler gepflegt.
import { fmtDate } from './api'
import { RESPONSIBLE_LABELS } from '../../shared/equipment.ts'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { CustomReminder } from '../../shared/types.ts'
import { addDays } from '../../shared/holidays.ts'

// Wie das Fenster von „Demnächst fällig“ (UPCOMING_HORIZON_DAYS in server/src/upcomingDeadlines.ts).
export const DUTY_SOON_DAYS = 90

export type DutyGroupKey = 'overdue' | 'soon' | 'later' | 'noDate' | 'unknown' | 'community' | 'tenant' | 'info' | 'off'
export type DutyLevel = 'overdue' | 'open' | 'info' | 'neutral'

export const DUTY_GROUP_TITLES: Readonly<Record<DutyGroupKey, string>> = {
  overdue: 'Überfällig',
  soon: `Jetzt oder in den nächsten ${DUTY_SOON_DAYS} Tagen`,
  later: 'Später',
  noDate: 'Ohne Termin',
  unknown: 'Trifft das zu?',
  community: 'Durch die Gemeinschaft',
  tenant: 'Durch den Mieter',
  info: 'Zur Information',
  off: 'Ausgeschaltet oder trifft nicht zu',
}
const ORDER: readonly DutyGroupKey[] = ['overdue', 'soon', 'later', 'noDate', 'unknown', 'community', 'tenant', 'info', 'off']

export const DUTY_LEVEL_TEXT: Readonly<Record<DutyLevel, string>> = { overdue: 'abgelaufen', open: 'offen', info: 'zur Information', neutral: '' }

export type DutyRow = {
  id: string
  title: string
  where: string
  basis: string
  when: string
  note: string | null
  level: DutyLevel
  // Einstellen nur bei Pflichten eines Geräts; die Eichfrist pflegt die Seite Zähler.
  settable: boolean
  item: DutyListItem
}
export type DutyGroup = { key: DutyGroupKey; title: string; rows: DutyRow[] }

// Die Grundlage in Worten: gesetzlich oder Empfehlung, immer mit Norm, wo es eine gibt.
export function dutyBasis(item: Pick<DutyListItem, 'rank' | 'norm'>): string {
  const norm = item.norm ? ` (${item.norm})` : ''
  switch (item.rank) {
    case 'due': return `Gesetzlich vorgeschrieben${norm}.`
    // Das Gesetz verlangt die Wartung, nennt aber keinen Abstand (§ 60 Abs. 1 GModG); der Termin ist eine Empfehlung
    // (Durchsicht M3).
    case 'dutyNoInterval': return `Wartung gesetzlich verlangt${norm}, ohne festen Abstand; der Termin folgt einer Empfehlung, keine gesetzliche Frist.`
    case 'recommended': return `Empfohlen${norm}, keine gesetzliche Pflicht.`
    case 'info': return `Zur Information${norm}.`
  }
}

const interval = (item: DutyListItem): string => {
  if (item.intervalMonths === null) return ''
  const m = item.intervalMonths
  const text = m % 12 === 0 ? (m === 12 ? 'jährlich' : `alle ${m / 12} Jahre`) : m === 1 ? 'monatlich' : `alle ${m} Monate`
  return item.calendarYears ? `${text} (bis Jahresende)` : text
}

/**
 * **Die eine Regel für die Farbe einer Pflicht des Vermieters mit Termin** (Durchsicht S6), für den Reiter und für
 * „Demnächst fällig“ (upcomingView.ts): Eine gesetzliche Frist ist im Fenster offen, danach abgelaufen. Eine Pflicht ohne
 * festen Abstand (Termin aus einer Empfehlung) ist im Fenster zur Information, danach offen, nie rot (M3). Eine Empfehlung
 * ist zur Information und erst nach ihrem spätesten Tag offen; ohne spätesten Tag nie. Später als das Fenster: neutral.
 */
export function dutyLevelAt(d: { rank: 'due' | 'dutyNoInterval' | 'recommended'; nextDue: string; latestDue: string | null }, today: string): DutyLevel {
  const soon = d.nextDue <= addDays(today, DUTY_SOON_DAYS)
  const past = d.nextDue < today
  switch (d.rank) {
    case 'due': return past ? 'overdue' : soon ? 'open' : 'neutral'
    case 'dutyNoInterval': return past ? 'open' : soon ? 'info' : 'neutral'
    case 'recommended': return d.latestDue !== null && d.latestDue < today ? 'open' : soon ? 'info' : 'neutral'
  }
}

function groupOf(item: DutyListItem, today: string): DutyGroupKey {
  if (item.applies === 'no') return 'off'
  if (item.rank === 'info') return 'info'
  if (item.applies === 'unknown') return 'unknown'
  if (item.responsible === 'community') return 'community'
  // Beim Mieter (etwa die Wartung der Gastherme laut Vertrag): eigene Gruppe, nie farbig (Durchsicht S6).
  if (item.responsible === 'tenant') return 'tenant'
  if (item.nextDue === null) return 'noDate'
  const level = dutyLevelAt({ rank: item.rank, nextDue: item.nextDue, latestDue: item.latestDue }, today)
  if (level === 'overdue' || (level === 'open' && item.nextDue < today)) return 'overdue'
  return level === 'neutral' ? 'later' : 'soon'
}

function levelOf(item: DutyListItem, group: DutyGroupKey, today: string): DutyLevel {
  if ((group !== 'overdue' && group !== 'soon') || item.rank === 'info' || item.nextDue === null) return 'neutral'
  return dutyLevelAt({ rank: item.rank, nextDue: item.nextDue, latestDue: item.latestDue }, today)
}

function whenOf(item: DutyListItem, group: DutyGroupKey, today: string): string {
  const every = interval(item)
  const last = item.lastDoneOn ? `zuletzt ${fmtDate(item.lastDoneOn)}` : 'noch nicht eingetragen'
  const parts: string[] = []
  if (group === 'off') return item.lastDoneOn ? last : ''
  if (item.nextDue) {
    const due = fmtDate(item.nextDue)
    const word = item.rank === 'dutyNoInterval' ? 'empfohlen' : 'fällig'
    parts.push(item.nextDue < today ? `seit ${due} ${word}` : `${word} am ${due}`)
    if (item.rank === 'recommended' && item.latestDue && item.latestDue !== item.nextDue) parts.push(`spätestens bis ${fmtDate(item.latestDue)}`)
  }
  if (every) parts.push(every)
  parts.push(last)
  return parts.join(', ')
}

export function dutyRow(item: DutyListItem, today: string): DutyRow & { group: DutyGroupKey } {
  const group = groupOf(item, today)
  const where = [item.equipmentLabel, item.unitName].filter(Boolean).join(', ')
  const notes = [
    group === 'community' ? `Zuständig: ${RESPONSIBLE_LABELS.community}. Fordern Sie den Nachweis bei der Verwaltung an.` : null,
    group === 'tenant' ? `Zuständig: ${RESPONSIBLE_LABELS.tenant}.` : null,
    group === 'noDate' && item.applies === 'yes' && !item.lastDoneOn ? 'Tragen Sie die letzte Prüfung ein, dann rechnet Mietfuchs den nächsten Termin.' : null,
    item.meterId ? 'Die Eichfrist pflegen Sie am Zähler auf der Seite Zähler.' : null,
    item.note,
  ].filter((s): s is string => !!s)
  return {
    id: item.id,
    title: item.title,
    where,
    basis: dutyBasis(item),
    when: whenOf(item, group, today),
    note: notes.length ? notes.join(' ') : null,
    level: levelOf(item, group, today),
    settable: item.equipmentId !== null,
    item,
    group,
  }
}

// Die Gruppen in fester Reihenfolge, leere fallen weg; innerhalb einer Gruppe die Reihenfolge des Servers (nach Termin).
export function dutyGroups(items: readonly DutyListItem[], today: string): DutyGroup[] {
  const rows = items.map((i) => dutyRow(i, today))
  return ORDER.map((key) => ({ key, title: DUTY_GROUP_TITLES[key], rows: rows.filter((r) => r.group === key).map(({ group: _g, ...r }) => r) }))
    .filter((g) => g.rows.length > 0)
}

// ---------- Eigene Termine ----------

export type ReminderRow = { id: string; title: string; when: string; detail: string; level: DutyLevel; done: boolean; reminder: CustomReminder }

export function reminderRow(r: CustomReminder, today: string, places: { units: ReadonlyMap<string, string>; equipment: ReadonlyMap<string, string> }): ReminderRow {
  const done = r.doneOn !== null
  const where = [
    r.propertyId === null ? 'für alle Objekte' : null,
    r.equipmentId ? places.equipment.get(r.equipmentId) ?? null : null,
    r.unitId ? places.units.get(r.unitId) ?? null : null,
  ].filter((s): s is string => !!s)
  const repeat = r.repeatMonths ? (r.repeatMonths === 1 ? 'jeden Monat' : r.repeatMonths % 12 === 0 && r.repeatMonths > 12 ? `alle ${r.repeatMonths / 12} Jahre` : r.repeatMonths === 12 ? 'jährlich' : `alle ${r.repeatMonths} Monate`) : 'einmalig'
  const due = fmtDate(r.dueOn)
  return {
    id: r.id,
    title: r.title,
    when: done ? `erledigt am ${fmtDate(r.doneOn ?? r.dueOn)}` : r.dueOn < today ? `seit ${due} fällig` : `am ${due}`,
    detail: [repeat, ...where].join(', '),
    level: done ? 'neutral' : r.dueOn < today ? 'overdue' : r.dueOn <= addDays(today, DUTY_SOON_DAYS) ? 'open' : 'neutral',
    done,
    reminder: r,
  }
}

// Offene zuerst nach Termin, erledigte danach (jüngste zuerst).
export function reminderRows(list: readonly CustomReminder[], today: string, places: { units: ReadonlyMap<string, string>; equipment: ReadonlyMap<string, string> }): ReminderRow[] {
  const rows = list.map((r) => reminderRow(r, today, places))
  const open = rows.filter((r) => !r.done).sort((a, b) => (a.reminder.dueOn < b.reminder.dueOn ? -1 : a.reminder.dueOn > b.reminder.dueOn ? 1 : 0))
  const done = rows.filter((r) => r.done).sort((a, b) => ((a.reminder.doneOn ?? '') > (b.reminder.doneOn ?? '') ? -1 : 1))
  return [...open, ...done]
}
