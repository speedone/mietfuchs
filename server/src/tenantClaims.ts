// Sonstige Forderungen gegen den Mieter (#1035, #900), die eine Stelle: je Forderung Betrag, Zahlungen der Art
// „Forderung“ mit ihrer Bestimmung und der offene Rest. Rein, liest nur den Bestand. Es lesen das Mietkonto, der
// Kontoauszug und die Aufstellung zum Auszug (GET /api/tenant-claims). Entwurf:
// docs/superpowers/specs/2026-12-19-forderungen-design.md.
//
// Die Kleinreparatur (#1035) ist eine abgeleitete Forderung: der Anteil des Mieters an einer ihm zugeordneten Reparatur
// (shared/smallRepair.ts, `tenantCents`). Er kann sich nachträglich verschieben, wenn eine früher erledigte Reparatur
// desselben Jahres dazukommt; der offene Rest folgt. Eine Zahlung auf eine Reparatur, die es so nicht mehr gibt
// (Position gelöscht, Zuordnung entfernt), steht unter `stale` und bleibt gebucht.
import { compareText } from '../../shared/apportion.ts'
import { compareName } from '../../shared/compareName.ts'
import { claimTargetOf, smallRepairDesignation } from '../../shared/claims.ts'
import { smallRepairCommercialOn, smallRepairPaid, smallRepairYear, yearOfRepair, type SmallRepairPaid, type SmallRepairYear } from '../../shared/smallRepair.ts'
import type { CostItem, Payment, Tenancy, TenantClaims, TenantClaimView, Unit } from '../../shared/types.ts'

export type ClaimStock = {
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  costItems: readonly CostItem[]
  claimPayments: readonly Payment[]
}

const germanDay = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

// Das Jahr der Kleinreparaturen eines Mietverhältnisses, wie die Übersicht GET /api/small-repairs es rechnet: Gewerbe am
// Tag der Reparatur nach dem Vertrag (Durchsicht S1 zu #982), bezahlt aus den Zahlungen im Mietkonto.
export function smallRepairYearIn(
  units: readonly Unit[], t: Tenancy, items: readonly CostItem[], year: number, paid: ReadonlyMap<string, SmallRepairPaid>,
): SmallRepairYear {
  const unit = units.find((u) => u.id === t.unitId)
  const parent = unit?.parentUnitId ? units.find((u) => u.id === unit.parentUnitId) : undefined
  return smallRepairYear(t, items, year, { commercialOn: (day) => unit !== undefined && smallRepairCommercialOn(t, unit, parent, day), paid })
}

export function tenantClaimsView(stock: ClaimStock, propertyId: string): TenantClaims {
  const unitName = new Map(stock.units.filter((u) => u.propertyId === propertyId).map((u) => [u.id, u.name]))
  const tenancies = stock.tenancies.filter((t) => unitName.has(t.unitId))
  const own = new Set(tenancies.map((t) => t.id))
  const items = stock.costItems.filter((c) => c.propertyId === propertyId)
  const payments = stock.claimPayments.filter((p) => own.has(p.tenancyId))
  const paid = smallRepairPaid(items, payments)
  const claims: TenantClaimView[] = []
  for (const t of tenancies) {
    const years = [...new Set(items.flatMap((c) => (c.smallRepair?.tenancyId === t.id ? [yearOfRepair(c.smallRepair.repairedOn)] : [])))].sort((a, b) => a - b)
    for (const year of years) {
      for (const line of smallRepairYearIn(stock.units, t, items, year, paid).lines) {
        // Ohne Anteil und ohne Zahlung gibt es nichts zu fordern (über der Grenze, Gutschrift, keine Klausel).
        if (line.tenantCents === 0 && line.paidCents === null) continue
        const designation = smallRepairDesignation(line.costItemId)
        const own = payments.filter((p) => p.tenancyId === t.id && p.designatedClaim === designation)
        const paidCents = own.reduce((s, p) => s + p.amountCents, 0)
        claims.push({
          designation, tenancyId: t.id, tenantName: t.tenantName, unitName: unitName.get(t.unitId) ?? '',
          kind: 'smallRepair', label: `Kleinreparatur: ${line.description || 'Reparatur'} vom ${germanDay(line.repairedOn)}`,
          date: line.repairedOn, amountCents: line.tenantCents, paidCents, openCents: line.tenantCents - paidCents,
          payments: own.map((p) => ({ paymentId: p.id, date: p.date, cents: p.amountCents })),
          costItemId: line.costItemId,
        })
      }
    }
  }
  const known = new Set(claims.map((c) => `${c.tenancyId}|${c.designation}`))
  const stale = payments
    .filter((p) => p.designatedClaim === undefined || p.designatedClaim === null || claimTargetOf(p.designatedClaim) === null || !known.has(`${p.tenancyId}|${p.designatedClaim}`))
    .map((p) => ({ paymentId: p.id, tenancyId: p.tenancyId, date: p.date, cents: p.amountCents, designatedClaim: p.designatedClaim ?? '' }))
  claims.sort((a, b) => compareName(a.unitName, b.unitName) || compareName(a.tenantName, b.tenantName) || compareText(a.date, b.date) || compareText(a.designation, b.designation))
  return { claims, stale }
}
