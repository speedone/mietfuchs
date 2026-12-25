// Verjährung einer Forderung gegen den Mieter (#1071), rein und ohne Uhr: gerechnet am Server (server/src/tenantClaims.ts,
// `TenantClaimView.limitation`), angezeigt im Mietkonto, in den Unterlagen, in „Demnächst fällig“ und im Kalender.
//
// - **§ 548 Abs. 1 BGB**: Ersatzansprüche des Vermieters wegen Veränderungen oder Verschlechterungen der Mietsache
//   verjähren in sechs Monaten (`bgb.return-claims-months`); die Verjährung beginnt mit dem Zeitpunkt, in dem er die
//   Mietsache zurückerhält (Satz 2), auch vor dem Ende des Vertrags. Gerechnet ab dem eingetragenen Tag der Rückgabe
//   (`Tenancy.returnedOn`), ohne ihn ab dem Mietende. Der Tag der Rückgabe zählt nicht mit (§ 187 Abs. 1 BGB), das Ende ist
//   der Tag, der ihm durch seine Zahl entspricht, fehlt er, der Monatsletzte (§ 188 Abs. 2 und 3 BGB, `eventPeriodEnd`).
//   Schaden und Schlüssel sind solche Ansprüche (der Schlüssel gehört zur Mietsache).
// - **§§ 195, 199 Abs. 1 BGB**: andere Forderungen in drei Jahren ab Schluss des Jahres, in dem sie entstanden
//   (`bgb.regular-limitation-years`; Kenntnis des Vermieters vorausgesetzt, gerechnet ab dem Tag der Forderung).
// - Kleinreparatur und Sonstiges: Ob die Forderung den Zustand der Wohnung betrifft, entscheidet der Einzelfall; beide
//   Daten stehen da, das frühere zählt für Erinnerungen.
// - Mietrückstand aus einem anderen Programm: jeder Monat verjährt für sich (§ 199 Abs. 1 BGB, Jahr seiner Fälligkeit);
//   welche Monate darin stecken, weiß Mietfuchs nicht, deshalb kein Datum, nur der Satz.
//
// Bewusst ohne Hemmung und Neubeginn (§§ 203, 204, 212 BGB): Klage, Mahnbescheid, Verhandlungen oder ein Anerkenntnis
// (auch eine Abschlagszahlung) schieben das Ende hinaus; Mietfuchs kennt sie nicht, das genannte Datum ist also das
// früheste, sofern der Tag der Rückgabe stimmt. Ohne eingetragene Rückgabe gilt das Mietende; war die Wohnung früher
// zurück, endet die Frist früher (das sagt der Satz an der Forderung), liegt es noch vor uns, ist es nur voraussichtlich. Ohne Verschiebung nach § 193 BGB (früher ist sicher, wie die Abrechnungsfrist in „Demnächst fällig“).
import { readDay } from './readDay.ts'
import { bgbRegularLimitationYears, bgbReturnClaimsMonths } from './law/bgb-betrkv.ts'
import { eventPeriodEnd, valueAt, yearEnd } from './law/register.ts'
import type { ClaimLimitation, Tenancy, TenantClaimKind } from './types.ts'

// Auszug, Rückgabe und Tag der Forderung kommen, wie sie gespeichert sind: gelesen wie an der Grenze (#1374). Die Form
// allein genügt nicht, „2025-13-01“ hat sie und ist kein Tag.
const day = (v: string | null | undefined): string | null => readDay(v)

export function claimLimitation(kind: TenantClaimKind, date: string, t: Pick<Tenancy, 'end'> & Partial<Pick<Tenancy, 'returnedOn'>>): ClaimLimitation {
  const rule: ClaimLimitation['rule'] = kind === 'damage' || kind === 'key' ? 'return' : kind === 'arrears' ? 'regular' : 'either'
  const returned = day(t.returnedOn)
  const end = day(t.end)
  const returnFrom = rule === 'regular' ? null : returned ?? end
  const returnBasis: ClaimLimitation['returnBasis'] = returnFrom === null ? null : returned !== null ? 'returned' : 'end'
  const returnUntil = returnFrom === null ? null : eventPeriodEnd(returnFrom, valueAt(bgbReturnClaimsMonths, returnFrom))
  const dated = day(date)
  const regularUntil = rule === 'either' && dated !== null ? yearEnd(Number(dated.slice(0, 4)) + valueAt(bgbRegularLimitationYears, dated)) : null
  return { rule, returnFrom, returnBasis, returnUntil, regularUntil }
}

// Der Tag, an den Mietfuchs erinnert (Cockpit, Kalender): das Ende nach § 548 BGB, wo es gilt oder gelten kann.
export const limitationReminderDay = (l: ClaimLimitation): string | null => (l.rule === 'regular' ? null : l.returnUntil)
