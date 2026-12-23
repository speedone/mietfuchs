// Einwendungen des Mieters gegen die Abrechnung (#1016), ohne DOM prüfbar (objectionView.test.ts): die Karte „Einwendungen“
// der Seite Abrechnung und ihr Fenster. § 556 Abs. 3 Satz 5 und 6 BGB, wie in shared/objection.ts; ob eine Einwendung
// berechtigt ist, sagt Mietfuchs nicht, und an den Beträgen ändert sie nichts.
import { fmtDate } from './api'
import { OBJECTION_NOTE_MAX, objectionLate } from '../../shared/objection.ts'
import type { ObjectionStatus, ObjectionTenant, SettlementObjection, SettlementObjections } from './types'

export const NO_OBJECTIONS: SettlementObjections = { objections: [], tenants: [] }
// Eine Antwort ohne die beiden Listen (älterer Server) heißt „keine“, die Seite bleibt benutzbar.
export const asObjections = (x: Partial<SettlementObjections> | null | undefined): SettlementObjections =>
  x && Array.isArray(x.objections) && Array.isArray(x.tenants) ? { objections: x.objections, tenants: x.tenants } : NO_OBJECTIONS
export const OBJECTIONS_INTRO = 'Was Mieter gegen diese Abrechnung eingewendet haben. An den Beträgen ändert ein Eintrag nichts; ist etwas zu berichtigen, öffnen Sie die Abrechnung wieder.'
export const STATUS_LABEL: Record<ObjectionStatus, string> = { open: 'Offen', done: 'Erledigt' }

// Satz 5: die Frist, gerechnet ab dem Versand; ohne Frist (Gewerbe, kein Versanddatum) kein Satz.
export const deadlineText = (o: Pick<SettlementObjection, 'sentAt' | 'deadline'>): string | null =>
  o.sentAt && o.deadline ? `Einwendungsfrist bis ${fmtDate(o.deadline)}, gerechnet ab dem Versand am ${fmtDate(o.sentAt)}.` : null

export const LATE_RULE = 'Eine verspätete Einwendung ist ausgeschlossen, außer der Mieter hat die Verspätung nicht zu vertreten (§ 556 Abs. 3 Satz 6 BGB). Die Frist beginnt mit dem Zugang beim Mieter; kam die Abrechnung erst im Monat nach dem Versand an, endet sie einen Monat später.'
// `null`, solange der Tag fehlt oder in der Frist liegt
export const lateText = (receivedOn: string, deadline: string | null): string | null =>
  receivedOn !== '' && objectionLate(receivedOn, deadline) && deadline ? `Eingegangen nach dem Ende der Einwendungsfrist am ${fmtDate(deadline)}. ${LATE_RULE}` : null

// ---------- Das Fenster ----------

export type ObjectionForm = { tenancyId: string; receivedOn: string; status: ObjectionStatus; note: string }
export type ObjectionField = 'tenancyId' | 'receivedOn' | 'note'

export function objectionFormOf(o: SettlementObjection | null, tenants: readonly ObjectionTenant[], tenancyId = ''): ObjectionForm {
  if (o) return { tenancyId: o.tenancyId, receivedOn: o.receivedOn, status: o.status, note: o.note ?? '' }
  // Nur ein Mieter: Da gibt es nichts zu wählen.
  return { tenancyId: tenancyId || (tenants.length === 1 ? tenants[0]?.tenancyId ?? '' : ''), receivedOn: '', status: 'open', note: '' }
}

export type ObjectionBody = { tenancyId: string; receivedOn: string; status: ObjectionStatus; note: string | null }
export function objectionBody(form: ObjectionForm, sentAt: string | null, today: string): { body: ObjectionBody } | { problems: { field: ObjectionField; text: string }[] } {
  const problems: { field: ObjectionField; text: string }[] = []
  if (form.tenancyId === '') problems.push({ field: 'tenancyId', text: 'Wählen Sie den Mieter, der die Einwendung erhoben hat.' })
  if (form.receivedOn === '') problems.push({ field: 'receivedOn', text: 'Tragen Sie den Tag ein, an dem die Einwendung bei Ihnen einging.' })
  else if (form.receivedOn > today) problems.push({ field: 'receivedOn', text: 'Der Tag des Eingangs liegt nach heute.' })
  else if (sentAt !== null && form.receivedOn < sentAt) problems.push({ field: 'receivedOn', text: `Der Tag liegt vor dem Versand der Abrechnung am ${fmtDate(sentAt)}. Prüfen Sie ihn oder das Versanddatum.` })
  const note = form.note.trim()
  if (note.length > OBJECTION_NOTE_MAX) problems.push({ field: 'note', text: `Höchstens ${OBJECTION_NOTE_MAX.toLocaleString('de-DE')} Zeichen.` })
  if (problems.length > 0) return { problems }
  return { body: { tenancyId: form.tenancyId, receivedOn: form.receivedOn, status: form.status, note: note || null } }
}
