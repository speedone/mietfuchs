// Die Karte „Sonstige Forderungen“ im Mietkonto (#1035, #900): was der Mieter außer Miete und Abrechnung schuldet
// (Kleinreparatur, Schaden …), mit Zahlungen und offenem Rest. Gerechnet hat der Server (server/src/tenantClaims.ts); hier
// stehen Auswahl, Texte und das vorbelegte Formular. Die Seite rendert nur.
import { everyClaim, takesPayment } from '../../shared/claims.ts'
import { monthSpanText } from '../../shared/heatingPeriod.ts'
import { demandCents } from './claimLetter'
import { fmtDate, fmtEuro } from './api'
import { installmentText } from './settlementClaimsView'
import type { PaymentForm } from './paymentForm'
import type { ClaimLimitation, DepositPurpose, TenantClaimView, TenantClaims } from './types'

// Gezeigt wird jede Forderung mit offenem oder zu viel gezahltem Rest, dazu jede, die im gezeigten Jahr entstand oder dort
// eine Zahlung hat. Eine längst beglichene aus früheren Jahren fehlt; sie steht in den Jahren, in denen sich etwas tat.
export function otherClaimsForYear(claims: readonly TenantClaimView[], year: number): TenantClaimView[] {
  const inYear = (d: string): boolean => d.startsWith(`${year}-`)
  return claims.filter((c) => c.openCents !== 0 || c.dateUnreadable || inYear(c.date) || c.payments.some((p) => inYear(p.date)))
}

export const UNCOUNTED_TEXT = 'Deshalb zählt der Rückstand in keiner Summe mit und nimmt keine Zahlung an: Vielleicht enthält ihn das Mietkonto schon, dann stünde er doppelt da.'
// #1395: Der gespeicherte Tag steht nicht im Kalender. Verjährung und Schreiben brauchen ihn; ein Mietrückstand aus einem anderen
// Programm zählt ohne ihn nicht mit (`uncounted`). Der Weg gilt auch in den Unterlagen.
export const unreadableClaimText = (c: Pick<TenantClaimView, 'date' | 'dateUnreadable' | 'uncounted'>): string | null => (!c.dateUnreadable ? null
  : `Als Datum ist „${c.date}“ gespeichert, und diesen Tag gibt es nicht. ${c.uncounted ? UNCOUNTED_TEXT : 'Mietfuchs kann deshalb nicht sagen, wann die Forderung verjährt, und kein Schreiben dazu drucken.'} Tragen Sie das Datum im Mietkonto über „✎ Bearbeiten“ neu ein.`)

// `installment` (#1036): die Forderung ist in Raten vereinbart, mit dem überfälligen Teil (wie an der Nachzahlung).
export type ClaimRowView = { amount: string; paid: string | null; badge: { text: string; tone: 'red' | 'green' | 'neutral' }; installment?: string }

export function claimRowView(c: Pick<TenantClaimView, 'amountCents' | 'paidCents' | 'openCents' | 'payments'> & Partial<Pick<TenantClaimView, 'superseded' | 'uncounted' | 'installmentPlanId' | 'installmentOverdueCents'>>): ClaimRowView {
  // #1083: Eine Verrechnung mit der Kaution heißt so, nicht „gezahlt“.
  const paid = c.payments.length === 0 ? null
    : c.payments.map((p, i) => {
      const word = p.fromDeposit ? 'mit der Kaution verrechnet' : 'gezahlt'
      // Das Wort nur, wo es wechselt: „gezahlt 50 € am …, 30 € am …“ wie bisher.
      const same = i > 0 && (c.payments[i - 1]?.fromDeposit ?? false) === (p.fromDeposit ?? false)
      return `${same ? '' : `${word} `}${fmtEuro(p.cents)} am ${fmtDate(p.date)}`
    }).join(', ')
  const fromDeposit = c.payments.filter((p) => p.fromDeposit).reduce((s, p) => s + p.cents, 0)
  const byTenant = c.payments.some((p) => !p.fromDeposit && p.cents !== 0)
  // Ein abgelöster Mietrückstand (#900, Durchsicht S1) ist nicht bezahlt: Er zählt nur nicht mehr. Zu viel gezahlt
  // (Integrationsdurchsicht 0.27, etwa eine Kleinreparatur, deren Anteil durch eine später erfasste frühere sank) schuldet
  // der Vermieter zurück.
  const settled = fromDeposit > 0 ? (byTenant ? 'beglichen, teils mit der Kaution verrechnet' : 'mit der Kaution verrechnet') : 'beglichen'
  const badge = c.superseded ? { text: 'abgelöst', tone: 'neutral' as const } : c.uncounted ? { text: 'zählt nicht mit', tone: 'neutral' as const } : c.openCents > 0
    ? { text: `offen ${fmtEuro(c.openCents)}`, tone: 'red' as const }
    : c.openCents < 0 ? { text: `zu viel gezahlt, zu erstatten ${fmtEuro(-c.openCents)}`, tone: 'neutral' as const } : { text: settled, tone: 'green' as const }
  const installment = c.installmentPlanId !== undefined && c.openCents > 0 ? { installment: installmentText(c.installmentOverdueCents ?? 0) } : {}
  return { amount: fmtEuro(c.amountCents), paid, badge, ...installment }
}

// „Zahlung anlegen“ in der Zeile: Art „Forderung“, diese Forderung, der offene Rest, heute. Ohne offenen Rest keins.
// Zu viel gezahlt (Integrationsdurchsicht 0.27) heißt die Zeile „Erstattung anlegen“: dieselbe Art mit negativem Betrag,
// wie die Rückzahlung im Entwurf (Abschnitt 3). Gebucht wird erst, wenn der Vermieter speichert.
// Auf einen Mietrückstand aus einem anderen Programm nur mit der Angabe am Objekt (`takesPayment`, #1119).
export function claimPaymentFormOf(c: Pick<TenantClaimView, 'tenancyId' | 'designation' | 'label' | 'openCents'> & Partial<Pick<TenantClaimView, 'kind' | 'payable' | 'installmentSuggestedCents'>>, today: string): PaymentForm | null {
  if (c.openCents === 0 || !takesPayment(c)) return null
  // In Raten vereinbart (#1036): was fällig ist, sonst die nächste Rate, wie an der Nachzahlung.
  const cents = c.openCents > 0 && c.installmentSuggestedCents ? Math.min(c.openCents, c.installmentSuggestedCents) : c.openCents
  return {
    tenancyId: c.tenancyId, date: today, amount: (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    note: c.openCents < 0 ? `Erstattung: ${c.label}` : c.label, kind: 'tenantClaim', designatedMonth: '', designatedClaim: c.designation,
  }
}

// Zahlungen der Art „Forderung“, deren Forderung es so nicht mehr gibt (Position gelöscht, Zuordnung entfernt): Sie
// bleiben gebucht und zählen in der Steuer; die Karte sagt, was zu tun ist.
export const STALE_CLAIM_TEXT = 'Diese Zahlung gilt einer Forderung, die es so nicht mehr gibt (etwa eine gelöschte Kleinreparatur). Sie bleibt gebucht und zählt in der Steuer als Einnahme; ordnen Sie sie unter „Bearbeiten“ einer anderen Forderung zu oder löschen Sie sie.'

export const OTHER_CLAIMS_INTRO = 'Was der Mieter außer Miete und Abrechnung schuldet: der Anteil an einer Kleinreparatur, ein Schaden, ein verlorener Schlüssel. Zahlungen darauf erfassen Sie mit der Art „Forderung“; sie zählen nicht als Miete und nicht als Vorauszahlung.'
// Durchsicht K5: Mit einem Mietrückstand aus einem anderen Programm stimmt „außer Miete“ nicht.
const hasArrears = (claims: readonly Pick<TenantClaimView, 'kind'>[]): boolean => claims.some((c) => c.kind === 'arrears')
export const otherClaimsIntro = (claims: readonly Pick<TenantClaimView, 'kind'>[]): string => (!hasArrears(claims) ? OTHER_CLAIMS_INTRO
  : 'Was der Mieter neben dem Mietkonto und den Abrechnungen schuldet: ein Mietrückstand aus einem anderen Programm, der Anteil an einer Kleinreparatur, ein Schaden, ein verlorener Schlüssel. Zahlungen darauf erfassen Sie mit der Art „Forderung“; das Mietkonto verteilt sie nicht auf die Monate, und Vorauszahlungen darin zählt die Abrechnung nicht von selbst.')
// Die Gruppe „Forderungen“ im Ordner des Mieters in den Unterlagen (#1083): ein Satz unter dem Titel (S37), der Weg zum
// Bearbeiten und Ablegen unter der Tabelle.
export const CLAIMS_FOLDER_INTRO = 'Was der Mieter außer Miete und Abrechnung schuldet, mit Stand.'
export const claimsFolderIntro = (claims: readonly Pick<TenantClaimView, 'kind'>[]): string =>
  (hasArrears(claims) ? 'Was der Mieter neben dem Mietkonto und den Abrechnungen schuldet, mit Stand.' : CLAIMS_FOLDER_INTRO)
export const claimsFolderText = (tenancy: string): string =>
  `Anlegen, Zahlungen erfassen und mit der Kaution verrechnen können Sie im Mietkonto. Schreiben, Rechnungen und Fotos zu einer Forderung legen Sie im Ordner „${tenancy}“ ab.`
// Das Jahr, in dem „Im Mietkonto öffnen“ die Karte „Sonstige Forderungen“ zeigt (Durchsicht #1083 S1): das späteste Jahr,
// in dem eine Forderung entstand oder bezahlt wurde. Offene stehen in jedem Jahr dort, beglichene nur in diesen Jahren
// (`otherClaimsForYear`).
export function claimsLedgerYear(claims: readonly (Pick<TenantClaimView, 'date' | 'payments'> & Partial<Pick<TenantClaimView, 'dateUnreadable'>>)[]): number | null {
  const days = claims.flatMap((c) => [...(c.dateUnreadable ? [] : [c.date]), ...c.payments.map((p) => p.date)]).sort()
  const last = days.at(-1)
  return last === undefined ? null : Number(last.slice(0, 4))
}
// Was der Mieter über alle Forderungen noch schuldet (#1083, Bedienprüfung), ohne abgelöste Mietrückstände; was er zu
// viel gezahlt hat, steht getrennt daneben (der Vermieter schuldet es zurück, verrechnet wird hier nichts).
export function claimsTotalText(claims: readonly Pick<TenantClaimView, 'openCents' | 'superseded'>[]): string | null {
  const live = claims.filter((c) => !c.superseded)
  const open = live.reduce((s, c) => s + Math.max(c.openCents, 0), 0)
  const over = live.reduce((s, c) => s + Math.max(-c.openCents, 0), 0)
  const parts = [...(open > 0 ? [`Noch offen: ${fmtEuro(open)}`] : []), ...(over > 0 ? [`Zu viel gezahlt, zu erstatten: ${fmtEuro(over)}`] : [])]
  return parts.length > 0 ? parts.join('. ') : null
}
// Ohne erfasste Miete (#900, Durchsicht S7): Die Karte steht trotzdem da, der Rückstand der Miete fehlt in ihr.
// #1119: Führt ein anderes Programm die Mieten erst ab einem Monat, gilt die Art nur für Rückstände ab dort.
export const noLedgerText = (from: string | undefined): string => (from === undefined ? NO_LEDGER_TEXT
  : `Die Mieten ab ${monthSpanText([from])} führen Sie in einem anderen Programm. Einen Rückstand daraus sehen Sie hier nur, wenn Sie ihn als Forderung der Art „Mietrückstand aus einem anderen Programm“ anlegen.`)
export const NO_LEDGER_TEXT = 'Sie erfassen in diesem Objekt keine Mieten. Einen Mietrückstand sehen Sie hier deshalb nur, wenn Sie ihn als Forderung der Art „Mietrückstand aus einem anderen Programm“ anlegen.'

// Die Beschriftung der bestimmten Forderung an einer Zahlung, oder `null`, wenn es sie nicht (mehr) gibt.
export function claimLabelOf(claims: TenantClaims | null, p: { tenancyId: string; designatedClaim?: string | null }): string | null {
  if (!p.designatedClaim) return null
  return claims && everyClaim(claims).find((c) => c.designation === p.designatedClaim && c.tenancyId === p.tenancyId)?.label || null
}

// Was in der Spalte „Für Monat“ einer Zahlung der Art „Forderung“ steht. Ohne geladene Forderungen (Route gescheitert,
// #1035 K1) neutral, denn ob es die Forderung noch gibt, ist dann nicht bekannt.
export function claimTargetText(claims: TenantClaims | null, p: { tenancyId: string; designatedClaim?: string | null }): string {
  if (claims === null) return 'für eine Forderung'
  const label = claimLabelOf(claims, p)
  return label !== null ? `für ${label}` : 'für eine Forderung, die es so nicht mehr gibt'
}

// Die Antwort der Route, nur wenn sie die erwartete Form hat; sonst fehlt die Karte (wie bei den Posten aus Abrechnungen).
export function tenantClaimsOf(c: TenantClaims | null | undefined): TenantClaims | null {
  return c && Array.isArray(c.claims) && Array.isArray(c.stale) ? c : null
}

// Verrechnung der Kaution mit „Mietrückstand“, während ein Mietrückstand aus einem anderen Programm steht (Durchsicht M1):
// Ohne gewählte Forderung wird die Verrechnung eine Mietzahlung und mindert die Forderung nicht. Mit der Angabe am Objekt
// (#1119) lässt sie sich wählen; ohne sie zieht der Vermieter den Stand der Forderung nach.
export function arrearsOffsetHint(claims: readonly (Pick<TenantClaimView, 'tenancyId' | 'kind' | 'superseded' | 'openCents'> & Partial<Pick<TenantClaimView, 'payable'>>)[], tenancyId: string, selected = ''): string | null {
  const open = claims.filter((c) => c.tenancyId === tenancyId && c.kind === 'arrears' && !c.superseded && c.openCents > 0)
  if (open.length === 0 || selected !== '') return null
  if (open.some(takesPayment)) return 'Für diesen Mieter steht ein Mietrückstand aus einem anderen Programm. Soll die Verrechnung ihn mindern, wählen Sie ihn bei „Für Forderung“; sonst wird sie eine Mietzahlung auf die Monate im Mietkonto.'
  return  'Für diesen Mieter steht ein Mietrückstand aus einem anderen Programm. Diese Verrechnung wird eine Mietzahlung im Mietkonto und mindert ihn nicht; ziehen Sie danach den Stand der Forderung im Mietkonto mit „✎ Bearbeiten“ nach.'
}

// „Für Forderung“ an einer Verrechnung der Kaution (#900): leer (keine) und die Forderungen des Mietverhältnisses mit
// offenem Rest, die zum Zweck passen: bei „Mietrückstand“ nur die Mietrückstände aus einem anderen Programm, die Zahlungen
// annehmen (#1119), sonst alle übrigen; die gewählte steht immer darin, damit das Sichtbare dem
// Gespeicherten entspricht.
export function depositClaimOptions(claims: readonly (Pick<TenantClaimView, 'tenancyId' | 'designation' | 'label' | 'openCents' | 'kind'> & Partial<Pick<TenantClaimView, 'payable' | 'installmentPlanId' | 'installmentOverdueCents'>>)[], tenancyId: string, selected: string, purpose: DepositPurpose = 'damage'): { value: string; label: string }[] {
  const own = claims.filter((c) => c.tenancyId === tenancyId && (c.designation === selected || (c.openCents > 0 && takesPayment(c) && (c.kind === 'arrears') === (purpose === 'rent'))))
    .map((c) => ({ value: c.designation, label: c.openCents > 0 ? `${c.label} (offen ${fmtEuro(c.openCents)}${demandCents(c) < c.openCents ? `, davon fällig ${fmtEuro(demandCents(c))}` : ''})` : c.label }))
  const missing = selected !== '' && !own.some((o) => o.value === selected) ? [{ value: selected, label: 'eine Forderung, die es so nicht mehr gibt' }] : []
  return [{ value: '', label: 'keine Forderung' }, ...own, ...missing]
}

// #1071: Verjährung an der Forderung, wie der Server sie rechnet (shared/claimLimitation.ts). Nur das Gesetz: Hemmung und
// Neubeginn (§§ 203, 204, 212 BGB) kennt Mietfuchs nicht, deshalb heißt ein verstrichenes Ende „abgelaufen, sofern nicht
// gehemmt“. `soon`: in den nächsten 90 Tagen oder vorbei, die Zeile hebt es hervor.
export const LIMITATION_SOON_DAYS = 90
export function limitationText(l: ClaimLimitation | undefined, today: string): { text: string; soon: boolean } | null {
  if (!l) return null
  if (l.rule === 'regular') return { text: 'Verjährt je Monat drei Jahre nach Ende des Jahres, in dem die Miete fällig war (§§ 195, 199 BGB).', soon: false }
  const until = l.returnUntil
  const soon = until !== null && daysBetween(today, until) <= LIMITATION_SOON_DAYS
  const passed = until !== null && until < today
  // Liegt das Mietende noch vor uns, ist es nur der voraussichtliche Beginn: Die Frist läuft erst ab der Rückgabe.
  const ahead = l.returnBasis === 'end' && l.returnFrom !== null && l.returnFrom > today
  const basis = l.returnBasis === 'returned' ? `der Rückgabe der Wohnung am ${fmtDate(l.returnFrom ?? '')}`
    : `dem Mietende am ${fmtDate(l.returnFrom ?? '')}${ahead ? ', wenn die Wohnung dann zurückgegeben wird' : ''}`
  const elsewhere = l.returnBasis === 'end' ? ' Ist die Wohnung an einem anderen Tag zurückgegeben worden, tragen Sie ihn am Mietverhältnis ein.' : ''
  const regular = l.regularUntil ? `, sonst mit Ablauf des ${fmtDate(l.regularUntil)} (§§ 195, 199 BGB)` : ', sonst später (§§ 195, 199 BGB)'
  if (l.rule === 'either') {
    if (until === null) return { text: `Betrifft die Forderung den Zustand der Wohnung, verjährt sie sechs Monate nach der Rückgabe (§ 548 Abs. 1 BGB)${regular}.`, soon: false }
    return { text: `Betrifft die Forderung den Zustand der Wohnung, verjährt sie ${ahead ? 'voraussichtlich ' : ''}mit Ablauf des ${fmtDate(until)} (§ 548 Abs. 1 BGB)${regular}. Gerechnet ab ${basis}.${elsewhere}`, soon }
  }
  if (until === null) return { text: 'Verjährt sechs Monate nach der Rückgabe der Wohnung (§ 548 Abs. 1 BGB); die Frist beginnt erst mit der Rückgabe.', soon: false }
  if (passed) return { text: `Verjährungsfrist am ${fmtDate(until)} abgelaufen, sofern sie nicht gehemmt war (§§ 203, 204 BGB); gerechnet ab ${basis}.${elsewhere}`, soon: true }
  return { text: `Verjährt ${ahead ? 'voraussichtlich ' : ''}mit Ablauf des ${fmtDate(until)}: sechs Monate nach ${basis} (§ 548 Abs. 1 BGB).${elsewhere}`, soon }
}

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)
