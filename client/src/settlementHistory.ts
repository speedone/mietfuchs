// Frühere Abschlüsse eines Jahres (#56, Teil 2), ohne DOM prüfbar. Ein früherer Stand ist das
// Dokument, das der Mieter damals bekommen hat; gezeigt wird, wann er entstand, verschickt und
// wiedergeöffnet wurde, und was er je Mieter ergab. Der Inhalt stammt womöglich aus einer älteren
// Version und wird deshalb vorsichtig gelesen.

import { fmtDate, fmtEuro } from './api'
import { sentAtRefusal } from './sentAtStep'
import { COMMERCIAL_SETTLEMENT_RULE } from './upcomingView'
import { settlementTotals } from '../../shared/settlementTotals.ts'
import { dispatchOverview } from '../../shared/sentAt.ts'
import { allCommercial, groupsText, namesOf, type DispatchTenant, type TenantDispatch } from './dispatchView'
import { isUnitKind } from '../../shared/unitKind.ts'
import type { SettlementDispatch, SettlementRow } from './types'

// Eine Zeile des Vermieters aus einem älteren Stand, so weit die Kachel sie liest.
const isLandlordRow = (r: unknown): r is SettlementRow =>
  r !== null && typeof r === 'object' && typeof Reflect.get(r, 'costItemId') === 'string' && typeof Reflect.get(r, 'shareCents') === 'number'

// Der Kalendertag eines Zeitpunkts in der Zeitzone des Browsers, wie `localToday` (periodForm.ts).
const dayOf = (d: Date): string =>
  `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export type HistoryEntry = { id: string, closedAt: string, sentAt: string | null, reopenedAt: string, settlement: unknown, dispatches?: SettlementDispatch[] }

const saldo = (cents: number): string =>
  cents > 0 ? `Guthaben ${fmtEuro(cents)}` : cents < 0 ? `Nachzahlung ${fmtEuro(-cents)}` : 'ausgeglichen'

function linesOf(settlement: unknown): string[] {
  if (settlement === null || typeof settlement !== 'object') return ['Den Inhalt dieses Standes kann diese Version nicht anzeigen.']
  const lines: string[] = []
  const total = Reflect.get(settlement, 'totalCostsCents')
  // #760 (Durchsicht A2): derselbe Wert wie die Kachel „Gesamtkosten“ (Kosten des Zeitraums, shared/settlementTotals.ts);
  // ohne lesbare Zeilen des Vermieters heißt die Zahl, was sie ist: die Summe der Rechnungen.
  const landlord: unknown = Reflect.get(settlement, 'landlord')
  const rows: unknown = landlord !== null && typeof landlord === 'object' ? Reflect.get(landlord, 'rows') : undefined
  const landlordCents: unknown = landlord !== null && typeof landlord === 'object' ? Reflect.get(landlord, 'totalCents') : undefined
  if (typeof total === 'number' && Array.isArray(rows) && typeof landlordCents === 'number') {
    lines.push(`Gesamtkosten ${fmtEuro(settlementTotals({ totalCostsCents: total, landlord: { totalCents: landlordCents, rows: rows.filter(isLandlordRow) } }).totalCents)}`)
  } else if (typeof total === 'number') lines.push(`Rechnungen ${fmtEuro(total)}`)
  const statements = Reflect.get(settlement, 'statements')
  if (Array.isArray(statements)) {
    for (const st of statements) {
      if (st === null || typeof st !== 'object') continue
      const name = Reflect.get(st, 'tenantName')
      const unit = Reflect.get(st, 'unitName')
      const balance = Reflect.get(st, 'balanceCents')
      if (typeof balance !== 'number') continue
      lines.push(`${typeof name === 'string' ? name : '-'} (${typeof unit === 'string' ? unit : '-'}): ${saldo(balance)}`)
    }
  }
  return lines.length > 0 ? lines : ['Den Inhalt dieses Standes kann diese Version nicht anzeigen.']
}

// Die Frist nach § 556 Abs. 3 BGB (#142). Nach dem Wiederöffnen fehlte das Versanddatum, und die
// Seite zeigte wieder „noch 91 Tage“, als sei nie etwas verschickt worden. Für die Frist zählt
// aber der Zugang der Abrechnung, und die frühere Fassung ist zugegangen. Deshalb nennt die Seite
// den ersten Versand aus den früheren Abschlüssen, solange der gültige Stand keinen eigenen hat,
// und sagt, was für eine berichtigte Fassung gilt: Nachfordern kann sie nur, wenn auch sie bis zum
// Fristende zugeht (§ 556 Abs. 3 Satz 3 BGB). Das heutige Datum wird hineingereicht. Bezeichnung
// und Ende der Frist kommen von der Abrechnung des Servers (#208); die Seite rechnet sie nicht selbst.
export type DeadlineView = { level: 'ok' | 'notice' | 'error', text: string }

// `periodTo` (#337): Ein gespeichertes Versanddatum nach heute oder vor dem Ende des Zeitraums (aus der Zeit vor der
// Prüfung) ist kein tatsächlicher Versand; dann sagt die Zeile das, statt „rechtzeitig versendet“. Ob die Frist gewahrt ist,
// sagt sie nie: Es zählt der Zugang, und den kennt Mietfuchs nicht.
// `nonResidential` (#316, Durchsicht S2): Die Abrechnung betrifft nur Gewerbe, Stellplatz oder Lager; § 556 Abs. 3 BGB gilt
// nicht, das Datum ist ein Anhalt (BGH XII ZR 22/07). Dann nie „abgelaufen“ als Fehler und nie „ausgeschlossen“.
// `dispatch` (#699): der Versand über alle Mieter der gezeigten Abrechnung. Fehlt sie einem Mieter noch, läuft die Frist für
// ihn weiter, und die Zeile nennt ihn; eine frühere Fassung zählt für ihn nur, wenn sie auch an ihn ging. An verschiedenen
// Tagen versendet, zählt je Mieter sein Tag.
export function deadlineView(label: string, deadline: string, sentAt: string | null, history: HistoryEntry[], today: Date, periodTo?: string, nonResidential = false, dispatch: TenantDispatch | null = null): DeadlineView {
  if (dispatch?.partly) {
    // Fehlt sie nur Gewerbemietern, läuft keine Frist nach § 556 Abs. 3 BGB mehr; das Datum ist ein Anhalt.
    if (!nonResidential && allCommercial(dispatch.missing)) {
      return { level: 'notice', text: `Noch nicht versendet an ${namesOf(dispatch.missing)}. Anhalt: ${fmtDate(deadline)}. ${COMMERCIAL_SETTLEMENT_RULE}` }
    }
    const before = history.map((h) => ({ ...h, sentAt: allSentAt(h, dispatch.missing) }))
    const open = commonDeadlineView(label, deadline, null, before, today, periodTo, nonResidential)
    return { level: open.level === 'ok' ? 'notice' : open.level, text: `Noch nicht versendet an ${namesOf(dispatch.missing)}. ${open.text}` }
  }
  if (dispatch?.complete && dispatch.groups.length > 1) {
    const sent = `versendet an ${groupsText(dispatch)}`
    if (nonResidential) return { level: 'ok', text: `Abrechnung ${label} ${sent}.` }
    const late = lateTenants(dispatch, deadline)
    return {
      level: 'ok',
      text: late.length === 0
        ? `Abrechnung ${label} rechtzeitig ${sent}; für die Frist nach § 556 BGB (${fmtDate(deadline)}) zählt der Zugang.`
        : `Abrechnung ${label} ${sent} - die Frist nach § 556 BGB (${fmtDate(deadline)}) ist bei ${namesOf(late)} überschritten.`,
    }
  }
  const past = history.map((h) => (h.dispatches ? { ...h, sentAt: allSentAt(h, tenantsIn(h.settlement)) } : h))
  return commonDeadlineView(label, deadline, dispatch?.complete ? dispatch.last : sentAt, past, today, periodTo, nonResidential)
}

// Wem sie erst nach dem Ende der Frist geschickt wurde; Gewerbe, Stellplatz und Lager haben diese Frist nicht.
export const lateTenants = (dispatch: TenantDispatch, deadline: string): DispatchTenant[] =>
  dispatch.groups.filter((g) => g.sentAt > deadline).flatMap((g) => g.tenants).filter((t) => !allCommercial([t]))

// Wann eine frühere Fassung an alle genannten Mieter gegangen war: der späteste Tag, sonst `null`; auch wenn einer von ihnen
// gar nicht darin stand. Ohne lesbare Mieter zählt ihr gemeinsames Datum.
function allSentAt(h: HistoryEntry, tenants: readonly DispatchTenant[]): string | null {
  const inside = tenantsIn(h.settlement)
  if (inside.length > 0 && tenants.some((t) => !inside.some((x) => x.tenancyId === t.tenancyId))) return null
  const o = dispatchOverview(h, tenants)
  return o.complete ? o.last : null
}
function tenantsIn(settlement: unknown): DispatchTenant[] {
  const list: unknown = settlement !== null && typeof settlement === 'object' ? Reflect.get(settlement, 'statements') : null
  return (Array.isArray(list) ? list : []).flatMap((st: unknown) => {
    if (st === null || typeof st !== 'object') return []
    const tenancyId: unknown = Reflect.get(st, 'tenancyId')
    const tenantName: unknown = Reflect.get(st, 'tenantName')
    const unitKind: unknown = Reflect.get(st, 'unitKind')
    return typeof tenancyId === 'string' ? [{ tenancyId, tenantName: typeof tenantName === 'string' ? tenantName : '-', ...(isUnitKind(unitKind) ? { unitKind } : {}) }] : []
  })
}

function commonDeadlineView(label: string, deadline: string, sentAt: string | null, history: HistoryEntry[], today: Date, periodTo?: string, nonResidential = false): DeadlineView {
  const end = deadline
  const endText = fmtDate(deadline)
  const daysLeft = Math.ceil((Date.parse(`${deadline}T00:00:00Z`) - today.getTime()) / 86400000)
  const refusal = sentAt && periodTo ? sentAtRefusal(sentAt, periodTo, dayOf(today)) : null
  if (sentAt && refusal) {
    return { level: 'notice', text: `Als Versanddatum der Abrechnung ${label} ist der ${fmtDate(sentAt)} eingetragen. ${refusal}` }
  }
  if (nonResidential) {
    const sent = sentAt ?? history.map((h) => h.sentAt).filter((d): d is string => typeof d === 'string' && d !== '').sort()[0]
    if (sent) return { level: 'ok', text: `Abrechnung ${label} am ${fmtDate(sent)} versendet.` }
    return { level: daysLeft < 90 ? 'notice' : 'ok', text: `Abrechnung ${label} nur für Gewerbe, Anhalt: ${endText}. ${COMMERCIAL_SETTLEMENT_RULE}` }
  }
  if (sentAt) {
    return {
      level: 'ok',
      text: sentAt <= end
        ? `Abrechnung ${label} am ${fmtDate(sentAt)} rechtzeitig versendet; für die Frist nach § 556 BGB (${endText}) zählt der Zugang.`
        : `Abrechnung ${label} am ${fmtDate(sentAt)} versendet - die Frist nach § 556 BGB (${endText}) ist überschritten.`,
    }
  }
  const sentBefore = history.map((h) => h.sentAt).filter((d): d is string => typeof d === 'string' && d !== '').sort()
  // Auch das Datum eines früheren Abschlusses zählt nur, wenn es plausibel ist (#337); ein anderes nennt die Zeile zum Prüfen.
  const plausible = (d: string) => !periodTo || sentAtRefusal(d, periodTo, dayOf(today)) === null
  const earlier = sentBefore.find(plausible)
  const doubtful = earlier ? undefined : sentBefore[0]
  if (doubtful && periodTo) {
    const unsent = commonDeadlineView(label, deadline, null, [], today)
    return {
      level: unsent.level === 'error' ? 'error' : 'notice',
      text: `Als Versanddatum einer früheren Fassung der Abrechnung ${label} ist der ${fmtDate(doubtful)} eingetragen. ${sentAtRefusal(doubtful, periodTo, dayOf(today)) ?? ''} ${unsent.text}`,
    }
  }
  if (earlier && earlier > end) {
    // Schon die frühere Fassung ging erst nach Fristende zu: dann gilt, was ohne Versand gälte.
    const late = `Eine frühere Fassung der Abrechnung ${label} wurde am ${fmtDate(earlier)} versendet, nach dem Ende der Frist.`
    return { level: 'error', text: `${late} Die Abrechnungsfrist für ${label} ist am ${endText} abgelaufen - Nachforderungen sind in der Regel ausgeschlossen (Guthaben des Mieters bleiben fällig).` }
  }
  if (earlier) {
    const head = `Eine frühere Fassung der Abrechnung ${label} wurde am ${fmtDate(earlier)} rechtzeitig versendet (siehe „Frühere Abschlüsse dieses Jahres“); für die Frist nach § 556 BGB (${endText}) zählt der Zugang.`
    if (daysLeft >= 0) {
      return { level: daysLeft < 90 ? 'notice' : 'ok', text: `${head} Soll eine berichtigte Fassung mehr nachfordern, muss auch sie dem Mieter bis zum ${endText} zugehen - noch ${daysLeft} Tage.` }
    }
    return { level: 'notice', text: `${head} Die Frist ist abgelaufen; eine berichtigte Fassung kann in der Regel keine höhere Nachzahlung mehr fordern (Ausnahme nach § 556 Abs. 3 Satz 3 BGB: Der Vermieter hat die Verspätung nicht zu vertreten).` }
  }
  if (daysLeft >= 0) {
    return { level: daysLeft < 90 ? 'notice' : 'ok', text: `Abrechnungsfrist (§ 556 BGB): Die Abrechnung ${label} muss dem Mieter bis zum ${endText} zugehen - noch ${daysLeft} Tage.` }
  }
  return { level: 'error', text: `Die Abrechnungsfrist für ${label} ist am ${endText} abgelaufen - Nachforderungen sind in der Regel ausgeschlossen (Guthaben des Mieters bleiben fällig).` }
}

// Der Versand eines früheren Abschlusses: ein Datum für alle oder wer sie wann bekam (#699)
function sentText(e: HistoryEntry): string {
  const o = dispatchOverview(e, e.dispatches ? tenantsIn(e.settlement) : [])
  if (o.last === null) return 'nicht versandt'
  if (o.complete && o.groups.length === 1) return `versandt am ${fmtDate(o.last)}`
  return `versandt an ${groupsText(o)}${o.missing.length > 0 ? `, nicht versandt an ${namesOf(o.missing)}` : ''}`
}
export function historyView(entries: HistoryEntry[]): { id: string, head: string, lines: string[] }[] {
  return entries.map((e) => ({
    id: e.id,
    head: `Abgeschlossen am ${fmtDate(e.closedAt.slice(0, 10))}, ${sentText(e)}, wiedergeöffnet am ${fmtDate(e.reopenedAt.slice(0, 10))}`,
    lines: linesOf(e.settlement),
  }))
}
