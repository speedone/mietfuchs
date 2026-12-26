// Sonstige Forderungen gegen den Mieter (#1035, #900): die Form der Bestimmung einer Zahlung der Art „Forderung“
// (`Payment.designatedClaim`), für Server und Oberfläche. Die Kleinreparatur ist eine abgeleitete Forderung (der Anteil
// des Mieters an einer zugeordneten Position), die übrigen stehen in `tenant_claims`. Entwurf:
// docs/superpowers/specs/2026-12-19-forderungen-design.md.

import type { TenantClaims, TenantClaimView } from './types.ts'

export const SMALL_REPAIR_CLAIM_PREFIX = 'kleinreparatur:'
export const STORED_CLAIM_PREFIX = 'forderung:'

export const smallRepairDesignation = (costItemId: string): string => `${SMALL_REPAIR_CLAIM_PREFIX}${costItemId}`
export const storedClaimDesignation = (claimId: string): string => `${STORED_CLAIM_PREFIX}${claimId}`

// Nimmt die Forderung hier eine Zahlung, eine Ratenvereinbarung oder eine Verrechnung an? Ein Mietrückstand aus einem anderen
// Programm nur, wenn der Server es sagt (`payable`, server/src/tenantClaims.ts): mit der Angabe am Objekt (#1119).
export const takesPayment = (c: { kind?: string; payable?: true }): boolean => c.kind !== 'arrears' || c.payable === true

// Alle Forderungen, auch die mit einem gespeicherten Tag, den es nicht gibt (#1395): wo es darum geht, ob es eine Forderung gibt
// und was offen ist, nicht wann sie entstand. Wer den Tag liest, fragt `dateUnreadable`.
export const everyClaim = (view: Pick<TenantClaims, 'claims' | 'unreadable'>): TenantClaimView[] => [...view.claims, ...(view.unreadable ?? [])]

export type ClaimTarget = { kind: 'smallRepair'; costItemId: string } | { kind: 'stored'; claimId: string }

// Die Bestimmung gelesen, oder null bei anderer Form (die Datenbank lässt nur diese beiden zu).
export function claimTargetOf(designation: string): ClaimTarget | null {
  if (designation.startsWith(SMALL_REPAIR_CLAIM_PREFIX) && designation.length > SMALL_REPAIR_CLAIM_PREFIX.length) {
    return { kind: 'smallRepair', costItemId: designation.slice(SMALL_REPAIR_CLAIM_PREFIX.length) }
  }
  if (designation.startsWith(STORED_CLAIM_PREFIX) && designation.length > STORED_CLAIM_PREFIX.length) {
    return { kind: 'stored', claimId: designation.slice(STORED_CLAIM_PREFIX.length) }
  }
  return null
}

// Die Einnahmen eines Jahres aus Zahlungen auf Forderungen (#1035, #900; Durchsicht M3: jede Zahlung in genau einem Topf,
// nach der Form ihrer Bestimmung). Nur Zahlungen der genannten Mietverhältnisse, im Jahr ihres Datums (§ 11 Abs. 1 EStG):
// - `kleinreparatur:` immer Einnahme (Erstattung abgezogener Werbungskosten), auch wenn die Position fehlt;
// - `forderung:` aus der Kaution verrechnet (`fromDeposit`, gebundene Zahlung) immer Einnahme: „Die Einbehaltung einer
//   Mieterkaution führt zu einer Einnahme“ (BFH, Urteil vom 11.07.2000, IX R 48/96, Leitsatz 2), ohne Bedingung, und gleich,
//   ob sie für die Reparatur verwendet wird (Rn. 15);
// - `forderung:` sonst Einnahme, wenn die Forderung steuerbar ist oder fehlt (im Zweifel zählt sie, Steuerberatung
//   entscheidet), bei nicht steuerbar markierter nur als Hinweis (`notTaxedCents`: Ersatz eines nicht beseitigten
//   Wertverlusts ohne Absetzung für außergewöhnliche Abnutzung; Entwurf docs/superpowers/specs/2026-12-19-forderungen-design.md);
// - ein Mietrückstand aus einem anderen Programm (#1119) in einen eigenen Topf (`arrears`), immer Einnahme und je Zahlung mit dem
//   Monat der Forderung: Es ist Miete, und die Steuerseite warnt, dass das andere Programm sie auch führen kann.
export type ClaimIncome = { smallRepairCents: number; claimCents: number; notTaxedCents: number; arrears?: { tenancyId: string; month: string; cents: number }[] }
export function claimIncome(
  tenancyIds: ReadonlySet<string>,
  claimPayments: readonly { id?: string; tenancyId: string; date: string; amountCents: number; designatedClaim?: string | null }[],
  storedClaims: readonly { id: string; taxable: boolean; kind?: string; date?: string }[],
  year: number,
  fromDeposit: ReadonlySet<string> = new Set(),
): ClaimIncome {
  const taxable = new Map(storedClaims.map((c) => [c.id, c.taxable]))
  const arrears = new Map(storedClaims.flatMap((c) => (c.kind === 'arrears' ? [[c.id, (c.date ?? '').slice(0, 7)] as const] : [])))
  const out: ClaimIncome = { smallRepairCents: 0, claimCents: 0, notTaxedCents: 0 }
  for (const p of claimPayments) {
    if (!tenancyIds.has(p.tenancyId) || Number(p.date.slice(0, 4)) !== year) continue
    const target = p.designatedClaim ? claimTargetOf(p.designatedClaim) : null
    if (target?.kind === 'smallRepair') out.smallRepairCents += p.amountCents
    else if (target?.kind === 'stored' && arrears.has(target.claimId)) (out.arrears ??= []).push({ tenancyId: p.tenancyId, month: arrears.get(target.claimId) ?? '', cents: p.amountCents })
    else if (target?.kind === 'stored' && taxable.get(target.claimId) === false && !(p.id !== undefined && fromDeposit.has(p.id))) out.notTaxedCents += p.amountCents
    else out.claimCents += p.amountCents
  }
  return out
}
