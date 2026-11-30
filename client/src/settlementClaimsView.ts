// Ergebnis der abgeschlossenen Abrechnungen als offener Posten (#763): Texte und Auswahl für Mietkonto und Cockpit, ohne
// DOM (settlementClaimsView.test.ts). Was offen ist, rechnet nur der Server (server/src/settlementClaims.ts); hier wird
// nichts neu hergeleitet, nur gewählt und beschrieben.
import { fmtDate, fmtEuro } from './api'
import type { PaymentForm } from './paymentForm'
import type { PeriodKey, SettlementClaim, SettlementClaims, UnassignedSettlementPayment } from './types'

// Ab wann der Posten zählt: ab dem Versand, ohne Versanddatum ab dem Abschluss (wie der Vorschlag im Kontoauszug).
export const issuedOn = (c: Pick<SettlementClaim, 'sentAt' | 'closedOn'>): string => c.sentAt ?? c.closedOn

// Welche Posten das Mietkonto eines Kalenderjahrs zeigt: die Abrechnungen, deren Zeitraum in diesem Jahr endet (das Jahr,
// das die Seitenleiste nach dem Abschluss meist noch zeigt), die in diesem Jahr versandten (bzw. abgeschlossenen), die in
// diesem Jahr bezahlt wurden, und, bis zum laufenden Jahr, jeden früheren, der heute noch offen ist. So steht ein
// ausgezogener Mieter im Folgejahr da, in dem seine Nachzahlung fällig wird; wer nichts offen hat, sieht nichts Neues.
export function claimsForYear(claims: readonly SettlementClaim[], year: number, currentYear: number): SettlementClaim[] {
  const y = String(year)
  return claims.filter((c) => {
    const issued = issuedOn(c).slice(0, 4)
    if (issued === y || c.periodTo.startsWith(`${y}-`)) return true
    if (c.payments.some((p) => p.date.startsWith(`${y}-`))) return true
    return c.openCents !== 0 && issued < y && year <= currentYear
  })
}

export const unassignedForYear = (list: readonly UnassignedSettlementPayment[], year: number): UnassignedSettlementPayment[] =>
  list.filter((u) => u.date.startsWith(`${year}-`))

export type ClaimView = {
  kind: 'backPayment' | 'credit'
  // „Nachzahlung 300,00 €“ bzw. „Guthaben 120,00 €“
  result: string
  // „gezahlt 100,00 € (10.03.2026)“, „erstattet …“; leer ohne Zahlung
  paid: string | null
  // Abzeichen: offen (rot) oder beglichen (grün)
  badge: { text: string; tone: 'red' | 'green' | 'neutral' }
  // „versandt am …“ bzw. „abgeschlossen am …, ohne Versanddatum“, dazu „ausgezogen am …“
  meta: string
}

const datesOf = (c: SettlementClaim) => c.payments.map((p) => fmtDate(p.date)).join(', ')

export function claimView(c: SettlementClaim): ClaimView {
  const credit = c.dueCents < 0
  const paidCents = Math.abs(c.dueCents - c.openCents)
  const open = Math.abs(c.openCents)
  const paid = paidCents === 0 ? null : `${credit ? 'erstattet oder verrechnet' : 'gezahlt'} ${fmtEuro(paidCents)} (${datesOf(c)})`
  const badge: ClaimView['badge'] = open === 0
    ? { text: credit ? 'erstattet' : 'beglichen', tone: 'green' }
    : credit
      ? { text: `${fmtEuro(open)} zu erstatten`, tone: 'neutral' }
      : { text: `${fmtEuro(open)} offen`, tone: 'red' }
  const sent = c.sentAt ? `versandt am ${fmtDate(c.sentAt)}` : `abgeschlossen am ${fmtDate(c.closedOn)}, ohne Versanddatum`
  const ended = c.tenancyEnd !== null && c.tenancyEnd < issuedOn(c) ? `, ausgezogen am ${fmtDate(c.tenancyEnd)}` : ''
  return {
    kind: credit ? 'credit' : 'backPayment',
    result: `${credit ? 'Guthaben' : 'Nachzahlung'} ${fmtEuro(Math.abs(c.dueCents))}`,
    paid,
    badge,
    meta: `${c.label}, ${sent}${ended}`,
  }
}

// Das Formular „Zahlung erfassen“, vorbelegt mit dem offenen Rest: Art „Abrechnung“, ein Guthaben mit Minus (wie der Satz
// unter dem Betrag es verlangt), Notiz mit der Abrechnung. Ohne offenen Rest kein Formular. `date`: heute; ein Tag bis zum
// Ende des Zeitraums zählte nicht für diese Abrechnung (settlementClaims.ts), deshalb dann der Tag danach.
const dayAfter = (iso: string): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

export function claimPaymentForm(c: SettlementClaim, date: string): PaymentForm | null {
  if (c.openCents === 0) return null
  return {
    tenancyId: c.tenancyId,
    date: date > c.periodTo ? date : dayAfter(c.periodTo),
    amount: (c.openCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    note: c.label,
    kind: 'settlement',
    designatedMonth: '',
    // § 366 Abs. 1 BGB: Wer in der Zeile dieser Abrechnung erfasst, meint diese (#763, Durchsicht M1).
    designatedSettlement: c.designation,
  }
}

export const unassignedText = (u: UnassignedSettlementPayment, claims: readonly SettlementClaim[] = []): string => {
  // Bestimmt für eine Abrechnung und mehr als dort offen (#763): Der Rest geht nicht still an eine andere.
  const own = u.designatedSettlement ? claims.find((c) => c.designation === u.designatedSettlement && c.tenancyId === u.tenancyId) : undefined
  if (own) {
    return `${u.tenantName}: Von der Zahlung vom ${fmtDate(u.date)} sind ${fmtEuro(u.cents)} mehr, als für die ${own.label} offen war. ` +
      'Mietfuchs rechnet sie keiner anderen Abrechnung an. Gilt der Betrag einer anderen, wählen Sie bei der Zahlung unter „Für Abrechnung“ keine Abrechnung oder teilen Sie sie auf zwei Zahlungen auf.'
  }
  return unassignedPlain(u)
}
const unassignedPlain = (u: UnassignedSettlementPayment): string =>
  `${u.tenantName}: ${fmtEuro(u.cents)} vom ${fmtDate(u.date)} gehören zu keiner abgeschlossenen Abrechnung. ` +
  'Das ist so, wenn die Abrechnung wieder geöffnet ist (nach dem erneuten Abschluss zählt der Betrag wieder), der Mieter mehr gezahlt hat als offen war oder die Abrechnung vor Mietfuchs lag.'

// Cockpit: der Stand je Mieter einer abgeschlossenen Abrechnung des Objekts (nicht der Heizkostenabrechnung nach Weg d,
// die eine eigene Seite hat). `null`, wenn es keinen Posten gibt (Ergebnis 0 oder noch nicht geladen).
export function cockpitClaimText(claims: SettlementClaims | null, period: PeriodKey, tenancyId: string): string | null {
  const c = claims?.claims.find((x) => x.tenancyId === tenancyId && x.source.kind === 'property' && x.source.period === period)
  if (!c) return null
  const v = claimView(c)
  return v.badge.text
}

// K5 der Durchsicht (#763): Hat ein Mieter zugleich ein Guthaben und eine Nachzahlung offen (etwa Betriebskosten und
// getrennte Heizkosten) und zahlt er nur die Differenz, sind es zwei Zahlungen der Art „Abrechnung“, je für ihre
// Abrechnung. Je Mieter ein Satz mit den Beträgen aus den Posten; ohne beides keiner.
export function offsetHints(claims: readonly SettlementClaim[]): string[] {
  const byTenancy = new Map<string, SettlementClaim[]>()
  for (const c of claims) if (c.openCents !== 0) byTenancy.set(c.tenancyId, [...(byTenancy.get(c.tenancyId) ?? []), c])
  return [...byTenancy.values()].flatMap((list) => {
    const back = list.find((c) => c.openCents > 0)
    const credit = list.find((c) => c.openCents < 0)
    if (!back || !credit) return []
    const diff = back.openCents + credit.openCents
    const pays = diff > 0 ? `Zahlt ${back.tenantName} nur die Differenz von ${fmtEuro(diff)}` : `Erstatten Sie nur die Differenz von ${fmtEuro(-diff)}`
    return [`Bei ${back.tenantName} sind eine Nachzahlung von ${fmtEuro(back.openCents)} (${back.label}) und ein Guthaben von ${fmtEuro(-credit.openCents)} (${credit.label}) offen. ` +
      `${pays}, erfassen Sie zwei Zahlungen der Art „Abrechnung“: ${fmtEuro(back.openCents)} für die ${back.label} und ${fmtEuro(credit.openCents)} für die ${credit.label}.`]
  })
}
