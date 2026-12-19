// Sonstige Forderungen gegen den Mieter (#1035, #900): die Form der Bestimmung einer Zahlung der Art „Forderung“
// (`Payment.designatedClaim`), für Server und Oberfläche. Die Kleinreparatur ist eine abgeleitete Forderung (der Anteil
// des Mieters an einer zugeordneten Position), die übrigen stehen in `tenant_claims`. Entwurf:
// docs/superpowers/specs/2026-12-19-forderungen-design.md.

export const SMALL_REPAIR_CLAIM_PREFIX = 'kleinreparatur:'
export const STORED_CLAIM_PREFIX = 'forderung:'

export const smallRepairDesignation = (costItemId: string): string => `${SMALL_REPAIR_CLAIM_PREFIX}${costItemId}`
export const storedClaimDesignation = (claimId: string): string => `${STORED_CLAIM_PREFIX}${claimId}`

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
