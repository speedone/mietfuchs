// Einwendungen gegen eine Abrechnung (#1016), rein: je Fassung (der geltende Abschluss und die früheren) die Mieter, der
// Versand an jeden und das Ende seiner Einwendungsfrist. Regeln zu Satz 5 und 6 in shared/objection.ts.
import { compareText } from './calc.ts'
import { objectionDeadline } from '../../shared/period.ts'
import { OBJECTION_NOTE_MAX } from '../../shared/objection.ts'
import { tenantSentAt } from '../../shared/sentAt.ts'
import type { SettlementDispatch, SettlementObjection, SettlementObjections } from '../../shared/types.ts'
import type { ClosingTarget } from './db/settlementDispatches.ts'
import type { ObjectionValues, StoredObjection } from './db/settlementObjections.ts'
import { settledTenantsIn } from './settlementDispatch.ts'

// Die Fassungen einer Abrechnung, die geltende zuerst, dann die früheren, die zuletzt geöffnete zuerst
export type Version = { closing: ClosingTarget; sentAt: string | null; dispatches?: SettlementDispatch[]; settlement: unknown }

const sameClosing = (a: ClosingTarget, b: ClosingTarget): boolean => a.kind === b.kind && a.id === b.id
const isEarlier = (c: ClosingTarget): boolean => c.kind === 'history' || c.kind === 'heatingHistory'

export type NonResidential = (tenancyId: string) => boolean
const deadlineOf = (sentAt: string | null, tenancyId: string, nonResidential: NonResidential): string | null =>
  sentAt === null || nonResidential(tenancyId) ? null : objectionDeadline(sentAt)

export function objectionView(o: StoredObjection, v: Version, nonResidential: NonResidential): SettlementObjection {
  const sentAt = tenantSentAt(v, o.tenancyId)
  return { id: o.id, tenancyId: o.tenancyId, tenantName: o.tenantName, receivedOn: o.receivedOn, status: o.status, note: o.note, sentAt, deadline: deadlineOf(sentAt, o.tenancyId, nonResidential), earlier: isEarlier(o.closing) }
}

export type Recipient = SettlementObjections['tenants'][number] & { closing: ClosingTarget }
// Je Mieter die jüngste Fassung, die er bekommen hat: Ist die Abrechnung wieder geöffnet oder die berichtigte noch nicht
// versendet, richtet sich die Einwendung gegen die frühere.
export function recipientsOf(versions: readonly Version[], nonResidential: NonResidential): Recipient[] {
  const out = new Map<string, Recipient>()
  for (const v of versions) {
    for (const t of settledTenantsIn(v.settlement)) {
      const sentAt = tenantSentAt(v, t.tenancyId)
      if (sentAt === null || out.has(t.tenancyId)) continue
      out.set(t.tenancyId, { ...t, sentAt, deadline: deadlineOf(sentAt, t.tenancyId, nonResidential), earlier: isEarlier(v.closing), closing: v.closing })
    }
  }
  return [...out.values()]
}

export function objectionsView(all: readonly StoredObjection[], versions: readonly Version[], nonResidential: NonResidential): SettlementObjections {
  const objections = all.flatMap((o) => {
    const v = versions.find((x) => sameClosing(x.closing, o.closing))
    return v ? [objectionView(o, v, nonResidential)] : []
  })
  return { objections, tenants: recipientsOf(versions, nonResidential).map(({ closing: _closing, ...t }) => t) }
}

// Die Angaben aus dem Fenster, sonst ein Satz. `sentAt`: Vor dem Versand kann niemand einwenden. `latest`: heute, mit dem
// Spielraum der Zeitzone, den der Aufrufer dazugibt.
export function objectionValues(body: Record<string, unknown>, sentAt: string | null, latest: string, isDay: (s: string) => boolean): ObjectionValues | string {
  const { receivedOn, status } = body
  const note: unknown = body.note ?? null
  if (typeof receivedOn !== 'string' || !isDay(receivedOn)) return 'Bitte geben Sie an, wann die Einwendung bei Ihnen eingegangen ist.'
  if (compareText(receivedOn, latest) > 0) return 'Der Tag des Eingangs liegt nach heute. Tragen Sie den Tag ein, an dem die Einwendung bei Ihnen ankam.'
  if (sentAt !== null && compareText(receivedOn, sentAt) < 0) return `Der Tag des Eingangs liegt vor dem Versand der Abrechnung am ${sentAt.split('-').reverse().join('.')}. Prüfen Sie den Tag oder das Versanddatum.`
  if (status !== 'open' && status !== 'done') return 'Eine Einwendung ist offen oder erledigt. Bitte laden Sie die Seite neu.'
  if (note !== null && typeof note !== 'string') return 'Die Notiz ist kein Text.'
  const text = (note ?? '').trim()
  if (text.length > OBJECTION_NOTE_MAX) return `Die Notiz ist zu lang (höchstens ${OBJECTION_NOTE_MAX.toLocaleString('de-DE')} Zeichen).`
  return { receivedOn, status, note: text === '' ? null : text }
}
