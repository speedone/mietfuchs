// Versand je Mieter (#699), ohne DOM prüfbar (dispatchView.test.ts): wie die Oberfläche den Versand einer abgeschlossenen
// Abrechnung nennt und was das Fenster „Versand“ speichert. Das gemeinsame Versanddatum bleibt der normale Weg; Abweichungen
// stehen nur dort, wo es sie gibt. Wer welches Datum hat, entscheidet shared/sentAt.ts.
import { fmtDate } from './api'
import { sentAtRefusal } from './sentAtStep'
import { andList } from '../../shared/wording.ts'
import { dispatchOverview, tenantSentAt, type DispatchOverview, type SentSource } from '../../shared/sentAt.ts'
import { isNonResidential } from '../../shared/unitKind.ts'
import type { ClosedInfo, SettlementDispatch, UnitKind } from './types'

// `unitKind`: die Art der Einheit aus dem eingefrorenen Stand; für Gewerbe, Stellplatz und Lager gilt § 556 BGB nicht
export type DispatchTenant = { tenancyId: string; tenantName: string; unitKind?: UnitKind | null }
export type TenantDispatch = DispatchOverview<DispatchTenant>

// Der Versand der gezeigten Abrechnung über ihre Mieter; `null`, solange sie offen ist.
export const settlementDispatch = (s: { closed?: ClosedInfo | null; statements?: readonly DispatchTenant[] } | null | undefined): TenantDispatch | null =>
  s?.closed ? dispatchOverview(s.closed, s.statements ?? []) : null

// Ob von diesen Mietern keiner die Frist des § 556 Abs. 3 BGB hat; ohne Angabe gilt sie.
export const allCommercial = (list: readonly DispatchTenant[]): boolean => list.length > 0 && list.every((t) => isNonResidential(t.unitKind ?? null))

export const namesOf = (list: readonly { tenantName: string }[]): string => andList(list.map((t) => t.tenantName))

// Der Stand des Versands in Worten, nach „abgeschlossen am …, “.
export function dispatchText(o: Pick<TenantDispatch, 'complete' | 'partly' | 'missing' | 'last' | 'groups'>): string {
  if (o.partly) return `noch nicht versendet an ${namesOf(o.missing)}`
  if (!o.complete || o.last === null) return 'noch nicht versendet'
  return `${o.groups.length > 1 ? 'zuletzt versendet' : 'versendet'} am ${fmtDate(o.last)}`
}

// Wer die Abrechnung wann bekommen hat: „Adler am 20.01.2026, Berger am 10.02.2026“.
export const groupsText = (o: Pick<TenantDispatch, 'groups'>): string =>
  o.groups.map((g) => `${namesOf(g.tenants)} am ${fmtDate(g.sentAt)}`).join(', ')

// Die Zeile beim Mieter in „Abrechnungen je Mieter“, nur wenn etwas eingetragen ist.
export function tenantDispatchLine(closed: SentSource | null | undefined, tenancyId: string): string | null {
  const own = closed?.dispatches?.find((d) => d.tenancyId === tenancyId)
  if (!closed || !own) return null
  const sentAt = tenantSentAt(closed, tenancyId)
  const parts = [
    ...(own.ownDate ? [sentAt ? `versendet am ${fmtDate(sentAt)}` : 'noch nicht versendet'] : []),
    ...(own.delivery ? [`Zustellung: ${own.delivery}`] : []),
  ]
  return parts.length > 0 ? parts.join('; ') : null
}

// ---------- Das Fenster „Versand“ eines Mieters ----------

export type DispatchMode = 'common' | 'own' | 'none'
export type DispatchForm = { mode: DispatchMode; sentAt: string; delivery: string }
export type DispatchField = 'sentAt' | 'delivery'
// Wie am Server (`DELIVERY_MAX`)
export const DELIVERY_MAX = 200

export function dispatchFormOf(own: SettlementDispatch | undefined): DispatchForm {
  return { mode: !own?.ownDate ? 'common' : own.sentAt ? 'own' : 'none', sentAt: own?.sentAt ?? '', delivery: own?.delivery ?? '' }
}

// Die Beschriftung der ersten Wahl nennt das gemeinsame Datum, damit klar ist, was dann gilt.
export const commonLabel = (sentAt: string | null): string =>
  sentAt ? `Wie die übrigen: am ${fmtDate(sentAt)}` : 'Wie die übrigen: noch kein Versanddatum eingetragen'

export type DispatchBody = { ownDate: boolean; sentAt: string | null; delivery: string | null }
export function dispatchBody(form: DispatchForm, periodTo: string, today: string): { body: DispatchBody } | { problems: { field: DispatchField; text: string }[] } {
  const problems: { field: DispatchField; text: string }[] = []
  if (form.mode === 'own') {
    const refusal = form.sentAt === '' ? 'Tragen Sie den Tag ein, an dem die Abrechnung an diesen Mieter ging, oder wählen Sie „Noch nicht versendet“.' : sentAtRefusal(form.sentAt, periodTo, today)
    if (refusal) problems.push({ field: 'sentAt', text: refusal })
  }
  // Was nicht versendet ist, ist auch nicht zugestellt (das Feld steht dann nicht da).
  const delivery = form.mode === 'none' ? '' : form.delivery.trim()
  if (delivery.length > DELIVERY_MAX) problems.push({ field: 'delivery', text: `Höchstens ${DELIVERY_MAX} Zeichen.` })
  if (problems.length > 0) return { problems }
  return { body: { ownDate: form.mode !== 'common', sentAt: form.mode === 'own' ? form.sentAt : null, delivery: delivery || null } }
}

export function dispatchSavedText(body: DispatchBody, tenantName: string): string {
  if (!body.ownDate) return `Versand an ${tenantName} gespeichert.`
  return body.sentAt ? `Versand an ${tenantName} am ${fmtDate(body.sentAt)} gespeichert.` : `Gespeichert: Abrechnung an ${tenantName} noch nicht versendet.`
}
