// Die Karte „Sonstige Forderungen“ im Mietkonto (#1035, #900): was der Mieter außer Miete und Abrechnung schuldet
// (Kleinreparatur, Schaden …), mit Zahlungen und offenem Rest. Gerechnet hat der Server (server/src/tenantClaims.ts); hier
// stehen Auswahl, Texte und das vorbelegte Formular. Die Seite rendert nur.
import { fmtDate, fmtEuro } from './api'
import type { PaymentForm } from './paymentForm'
import type { TenantClaimView, TenantClaims } from './types'

// Gezeigt wird jede Forderung mit offenem oder zu viel gezahltem Rest, dazu jede, die im gezeigten Jahr entstand oder dort
// eine Zahlung hat. Eine längst beglichene aus früheren Jahren fehlt; sie steht in den Jahren, in denen sich etwas tat.
export function otherClaimsForYear(claims: readonly TenantClaimView[], year: number): TenantClaimView[] {
  const inYear = (d: string): boolean => d.startsWith(`${year}-`)
  return claims.filter((c) => c.openCents !== 0 || inYear(c.date) || c.payments.some((p) => inYear(p.date)))
}

export type ClaimRowView = { amount: string; paid: string | null; badge: { text: string; tone: 'red' | 'green' | 'neutral' } }

export function claimRowView(c: Pick<TenantClaimView, 'amountCents' | 'paidCents' | 'openCents' | 'payments'>): ClaimRowView {
  const paid = c.payments.length === 0 ? null : `gezahlt ${c.payments.map((p) => `${fmtEuro(p.cents)} am ${fmtDate(p.date)}`).join(', ')}`
  const badge = c.openCents > 0
    ? { text: `offen ${fmtEuro(c.openCents)}`, tone: 'red' as const }
    : c.openCents < 0 ? { text: `zu viel gezahlt ${fmtEuro(-c.openCents)}`, tone: 'neutral' as const } : { text: 'beglichen', tone: 'green' as const }
  return { amount: fmtEuro(c.amountCents), paid, badge }
}

// „Zahlung anlegen“ in der Zeile: Art „Forderung“, diese Forderung, der offene Rest, heute. Ohne offenen Rest keins.
export function claimPaymentFormOf(c: Pick<TenantClaimView, 'tenancyId' | 'designation' | 'label' | 'openCents'>, today: string): PaymentForm | null {
  if (c.openCents <= 0) return null
  return {
    tenancyId: c.tenancyId, date: today, amount: (c.openCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    note: c.label, kind: 'tenantClaim', designatedMonth: '', designatedClaim: c.designation,
  }
}

// Zahlungen der Art „Forderung“, deren Forderung es so nicht mehr gibt (Position gelöscht, Zuordnung entfernt): Sie
// bleiben gebucht und zählen in der Steuer; die Karte sagt, was zu tun ist.
export const STALE_CLAIM_TEXT = 'Diese Zahlung gilt einer Forderung, die es so nicht mehr gibt (etwa eine gelöschte Kleinreparatur). Sie bleibt gebucht und zählt in der Steuer als Einnahme; ordnen Sie sie unter „Bearbeiten“ einer anderen Forderung zu oder löschen Sie sie.'

export const OTHER_CLAIMS_INTRO = 'Was der Mieter außer Miete und Abrechnung schuldet, etwa der Anteil an einer Kleinreparatur. Zahlungen darauf erfassen Sie mit der Art „Forderung“; sie zählen nicht als Miete und nicht als Vorauszahlung.'

// Die Beschriftung der bestimmten Forderung an einer Zahlung, oder `null`, wenn es sie nicht (mehr) gibt.
export function claimLabelOf(claims: TenantClaims | null, p: { tenancyId: string; designatedClaim?: string | null }): string | null {
  if (!p.designatedClaim) return null
  return claims?.claims.find((c) => c.designation === p.designatedClaim && c.tenancyId === p.tenancyId)?.label ?? null
}

// Die Antwort der Route, nur wenn sie die erwartete Form hat; sonst fehlt die Karte (wie bei den Posten aus Abrechnungen).
export function tenantClaimsOf(c: TenantClaims | null | undefined): TenantClaims | null {
  return c && Array.isArray(c.claims) && Array.isArray(c.stale) ? c : null
}
