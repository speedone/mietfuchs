// Einwendungen gegen eine Abrechnung (#1016), rein: je Fassung (der geltende Abschluss und die früheren) die Mieter, der
// Versand an jeden und das Ende seiner Einwendungsfrist. Regeln zu Satz 5 und 6 in shared/objection.ts.
import { compareText } from './calc.ts'
import { objectionDeadline } from '../../shared/period.ts'
import { readDay } from '../../shared/readDay.ts'
import { OBJECTION_NOTE_MAX, objectionLastDay } from '../../shared/objection.ts'
import { tenantSentAt } from '../../shared/sentAt.ts'
import type { FederalState, ObjectionTenant, ObjectionVersion, SettlementDispatch, SettlementObjection, SettlementObjections } from '../../shared/types.ts'
import type { ClosingTarget } from './db/settlementDispatches.ts'
import type { ObjectionValues, StoredObjection } from './db/settlementObjections.ts'
import { settledTenantsIn } from './settlementDispatch.ts'

// Die Fassungen einer Abrechnung, die geltende zuerst, dann die früheren, die zuletzt geöffnete zuerst.
export type Version = { closing: ClosingTarget; sentAt: string | null; dispatches?: SettlementDispatch[]; settlement: unknown }

const sameClosing = (a: ClosingTarget, b: ClosingTarget): boolean => a.kind === b.kind && a.id === b.id
const isEarlier = (c: ClosingTarget): boolean => c.kind === 'history' || c.kind === 'heatingHistory'

// Was die Frist außer dem Versand braucht: ob § 556 BGB für das Mietverhältnis gilt, und das Land für § 193 BGB.
export type ObjectionLaw = { nonResidential: (tenancyId: string) => boolean; state: FederalState | null }
// Das Versanddatum kommt, wie es gespeichert ist. Lässt es sich nicht als Tag lesen (#1374), gibt es keine Frist, auch
// keine geratene: `sentAtUnreadable` sagt es der Oberfläche, die übrigen Mieter und Einwendungen bleiben sichtbar.
function deadlinesOf(sentAt: string | null, tenancyId: string, law: ObjectionLaw): { deadline: string | null; lastDay: string | null; sentAtUnreadable?: true } {
  if (sentAt !== null && readDay(sentAt) === null) return { deadline: null, lastDay: null, sentAtUnreadable: true }
  const deadline = sentAt === null || law.nonResidential(tenancyId) ? null : objectionDeadline(sentAt)
  return { deadline, lastDay: objectionLastDay(deadline, law.state) }
}

export function objectionView(o: StoredObjection, v: Version, law: ObjectionLaw): SettlementObjection {
  const sentAt = tenantSentAt(v, o.tenancyId)
  return { id: o.id, tenancyId: o.tenancyId, tenantName: o.tenantName, receivedOn: o.receivedOn, status: o.status, note: o.note, sentAt, ...deadlinesOf(sentAt, o.tenancyId, law), earlier: isEarlier(o.closing) }
}

export type Recipient = Omit<ObjectionTenant, 'versions'> & { versions: (ObjectionVersion & { closing: ClosingTarget })[] }
// Je Mieter die Fassungen, die er bekommen hat, die jüngste zuerst (`versionFor` wählt nach dem Tag des Eingangs): Ist die
// Abrechnung wieder geöffnet oder die berichtigte noch nicht versendet, richtet sich die Einwendung gegen die frühere.
export function recipientsOf(versions: readonly Version[], law: ObjectionLaw): Recipient[] {
  const out = new Map<string, Recipient>()
  for (const v of versions) {
    for (const t of settledTenantsIn(v.settlement)) {
      const sentAt = tenantSentAt(v, t.tenancyId)
      if (sentAt === null) continue
      const got = { sentAt, ...deadlinesOf(sentAt, t.tenancyId, law), earlier: isEarlier(v.closing), closing: v.closing }
      const own = out.get(t.tenancyId)
      if (own) own.versions.push(got)
      else out.set(t.tenancyId, { ...t, versions: [got] })
    }
  }
  return [...out.values()]
}

export function objectionsView(all: readonly StoredObjection[], versions: readonly Version[], law: ObjectionLaw): SettlementObjections {
  const objections = all.flatMap((o) => {
    const v = versions.find((x) => sameClosing(x.closing, o.closing))
    return v ? [objectionView(o, v, law)] : []
  })
  return { objections, tenants: recipientsOf(versions, law).map((t) => ({ ...t, versions: t.versions.map(({ closing: _closing, ...v }) => v) })) }
}

// Die Angaben aus dem Fenster, sonst ein Satz. `stored`: Was der Rumpf nicht nennt, behält beim Ändern seinen Wert, und ein
// unveränderter Tag wird nicht neu geprüft (das Versanddatum kann inzwischen berichtigt sein). `sentAt`: Vor dem Versand kann
// niemand einwenden. `latest`: heute, mit dem Spielraum der Zeitzone, den der Aufrufer dazugibt.
export function objectionValues(body: Record<string, unknown>, stored: ObjectionValues | null, sentAt: string | null, latest: string, isDay: (s: string) => boolean): ObjectionValues | string {
  const receivedOn: unknown = body.receivedOn ?? stored?.receivedOn
  const status: unknown = body.status ?? stored?.status
  const note: unknown = (body.note === undefined ? stored?.note : body.note) ?? null
  if (typeof receivedOn !== 'string' || !isDay(receivedOn)) return 'Bitte geben Sie an, wann die Einwendung bei Ihnen eingegangen ist.'
  if (receivedOn !== stored?.receivedOn) {
    if (compareText(receivedOn, latest) > 0) return 'Der Tag des Eingangs liegt nach heute. Tragen Sie den Tag ein, an dem die Einwendung bei Ihnen ankam.'
    if (sentAt !== null && compareText(receivedOn, sentAt) < 0) return `Der Tag des Eingangs liegt vor dem Versand der Abrechnung am ${sentAt.split('-').reverse().join('.')}. Prüfen Sie den Tag oder das Versanddatum.`
  }
  if (status !== 'open' && status !== 'done') return 'Eine Einwendung ist offen oder erledigt. Bitte laden Sie die Seite neu.'
  if (note !== null && typeof note !== 'string') return 'Die Notiz ist kein Text.'
  const text = (note ?? '').trim()
  if (text.length > OBJECTION_NOTE_MAX) return `Die Notiz ist zu lang (höchstens ${OBJECTION_NOTE_MAX.toLocaleString('de-DE')} Zeichen).`
  return { receivedOn, status, note: text === '' ? null : text }
}
