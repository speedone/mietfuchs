// Einwendungen des Mieters gegen die Abrechnung (#1016), ohne DOM prüfbar (objectionView.test.ts): die Karte „Einwendungen“
// der Seite Abrechnung und ihr Fenster. § 556 Abs. 3 Satz 5 und 6 BGB, wie in shared/objection.ts; ob eine Einwendung
// berechtigt ist, sagt Mietfuchs nicht, und an den Beträgen ändert sie nichts.
import { isCalendarDay } from '../../shared/calendarDay.ts'
import { fmtDate } from './api'
import { OBJECTION_NOTE_MAX, objectionLate, versionFor } from '../../shared/objection.ts'
import type { ObjectionStatus, ObjectionTenant, ObjectionVersion, SettlementObjection, SettlementObjections } from './types'

export const NO_OBJECTIONS: SettlementObjections = { objections: [], tenants: [] }
// Eine Antwort ohne die beiden Listen (älterer Server) heißt „keine“, die Seite bleibt benutzbar.
export const asObjections = (x: Partial<SettlementObjections> | null | undefined): SettlementObjections =>
  x && Array.isArray(x.objections) && Array.isArray(x.tenants) ? { objections: x.objections, tenants: x.tenants } : NO_OBJECTIONS
export const OBJECTIONS_INTRO = 'Was Mieter gegen diese Abrechnung eingewendet haben. An den Beträgen ändert ein Eintrag nichts; ist etwas zu berichtigen, öffnen Sie die Abrechnung wieder.'
export const STATUS_LABEL: Record<ObjectionStatus, string> = { open: 'Offen', done: 'Erledigt' }

// Satz 5: die Frist, gerechnet ab dem Versand; ohne Frist (Gewerbe, kein Versanddatum) kein Satz.
export const deadlineText = (o: Pick<SettlementObjection, 'sentAt' | 'deadline' | 'sentAtUnreadable'> & Partial<Pick<SettlementObjection, 'earlier'>>): string | null =>
  o.sentAtUnreadable ? unreadableSentText(o.sentAt, o.earlier === true)
    : o.sentAt && o.deadline ? `Einwendungsfrist bis etwa ${fmtDate(o.deadline)}, gerechnet ab dem Versand am ${fmtDate(o.sentAt)}.` : null
// Das gespeicherte Versanddatum ist kein Tag (#1374): kein Datum raten, sagen, wo es zu berichtigen ist. Eine frühere
// Fassung (`earlier`) lässt sich nicht mehr ändern; dort nur der Wert und die Folge, ohne Aufforderung.
export const unreadableSentText = (sentAt: string | null, earlier = false): string =>
  `Das Versanddatum dieser ${earlier ? 'früheren Fassung' : 'Abrechnung'}${sentAt ? ` („${sentAt}“)` : ''} lässt sich nicht als Datum lesen. Deshalb nennt Mietfuchs keine Einwendungsfrist.${earlier ? '' : ' Tragen Sie das Versanddatum an der Abrechnung neu ein.'}`
// Ein Versanddatum für einen Satz: als Datum, oder wörtlich, wenn es keines ist.
export const sentDayText = (sentAt: string): string => (isCalendarDay(sentAt) ? fmtDate(sentAt) : `„${sentAt}“`)

export const LATE_RULE = 'Eine verspätete Einwendung ist ausgeschlossen, außer der Mieter hat die Verspätung nicht zu vertreten (§ 556 Abs. 3 Satz 6 BGB). Die Frist beginnt mit dem Zugang beim Mieter; kam die Abrechnung erst im Monat nach dem Versand an, endet sie einen Monat später.'
const WORKDAY_RULE = 'Weil das Ende auf ein Wochenende oder einen Feiertag fiel, rechnet Mietfuchs zugunsten des Mieters bis zum nächsten Werktag (§ 193 BGB); ob das für Einwendungen gilt, ist hier an keiner Entscheidung geprüft.'
// `null`, solange der Tag fehlt oder noch nicht als verspätet gilt (`lastDay`)
export const lateText = (receivedOn: string, o: Pick<ObjectionVersion, 'deadline' | 'lastDay'>): string | null =>
  receivedOn !== '' && o.deadline && objectionLate(receivedOn, o.lastDay)
    ? `Vermutlich verspätet: Die Einwendungsfrist lief bis etwa ${fmtDate(o.deadline)}, gerechnet ab dem Versand. ${LATE_RULE}${o.lastDay === o.deadline ? '' : ` ${WORKDAY_RULE}`}`
    : null

// ---------- Das Fenster ----------

export type ObjectionForm = { tenancyId: string; receivedOn: string; status: ObjectionStatus; note: string }
export type ObjectionField = 'tenancyId' | 'receivedOn' | 'note'

export function objectionFormOf(o: SettlementObjection | null, tenants: readonly ObjectionTenant[], tenancyId = ''): ObjectionForm {
  if (o) return { tenancyId: o.tenancyId, receivedOn: o.receivedOn, status: o.status, note: o.note ?? '' }
  // Nur ein Mieter: Da gibt es nichts zu wählen.
  return { tenancyId: tenancyId || (tenants.length === 1 ? tenants[0]?.tenancyId ?? '' : ''), receivedOn: '', status: 'open', note: '' }
}

// Die Fassung, gegen die sich die Einwendung im Fenster richtet, wie der Server sie bestimmt: Eine gespeicherte behält ihre,
// solange der Tag des Eingangs gleich (oder leer) ist oder kein Versand mehr eingetragen ist.
export function objectionVersion(o: SettlementObjection | null, tenants: readonly ObjectionTenant[], form: Pick<ObjectionForm, 'tenancyId' | 'receivedOn'>): SettlementObjection | ObjectionVersion | null {
  if (o && (form.receivedOn === '' || form.receivedOn === o.receivedOn)) return o
  return versionFor(tenants.find((t) => t.tenancyId === form.tenancyId)?.versions ?? [], form.receivedOn) ?? o
}

export type ObjectionBody = { tenancyId: string; receivedOn: string; status: ObjectionStatus; note: string | null }
// `stored`: der gespeicherte Tag; unverändert wird er nicht neu geprüft, das Versanddatum kann inzwischen berichtigt sein.
export function objectionBody(form: ObjectionForm, sentAt: string | null, today: string, stored: string | null = null): { body: ObjectionBody } | { problems: { field: ObjectionField; text: string }[] } {
  const problems: { field: ObjectionField; text: string }[] = []
  if (form.tenancyId === '') problems.push({ field: 'tenancyId', text: 'Wählen Sie den Mieter, der die Einwendung erhoben hat.' })
  if (form.receivedOn === '') problems.push({ field: 'receivedOn', text: 'Tragen Sie den Tag ein, an dem die Einwendung bei Ihnen einging.' })
  else if (form.receivedOn === stored) { /* unverändert */ }
  else if (form.receivedOn > today) problems.push({ field: 'receivedOn', text: 'Der Tag des Eingangs liegt nach heute.' })
  else if (sentAt !== null && form.receivedOn < sentAt) problems.push({ field: 'receivedOn', text: `Der Tag liegt vor dem Versand der Abrechnung am ${sentDayText(sentAt)}. Prüfen Sie ihn oder das Versanddatum.` })
  const note = form.note.trim()
  if (note.length > OBJECTION_NOTE_MAX) problems.push({ field: 'note', text: `Höchstens ${OBJECTION_NOTE_MAX.toLocaleString('de-DE')} Zeichen.` })
  if (problems.length > 0) return { problems }
  return { body: { tenancyId: form.tenancyId, receivedOn: form.receivedOn, status: form.status, note: note || null } }
}
