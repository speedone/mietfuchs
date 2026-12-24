// Prüfungen der Schnittstelle, Thema Mietkonto und Kautionen (#1244); benutzt von `crawl` und der Namenssuche
import type { ThemeCheck } from './theme.ts'

const BASE = '/properties/{propertyId}'
export const ledgerCheck: ThemeCheck = {
  crawl: async (get, propertyId, years) => {
    const out = []
    for (const name of ['open-items', 'installment-plans', 'deposits']) out.push(await get(`/properties/${propertyId}/${name}`, `${BASE}/${name}`))
    const { tenancies } = (await get(`/properties/${propertyId}/tenancies`, `${BASE}/tenancies`)).body
    for (const t of tenancies) {
      for (const year of years) out.push(await get(`/properties/${propertyId}/tenancies/${t.id}/rent-account/${year}`, `${BASE}/tenancies/{tenancyId}/rent-account/{year}`))
    }
    return out
  },
  // Zu jeder Tabelle, aus der das Thema liest, Zeilen mit Freitext. `reason` hält die Suche für ein Auswahlfeld, das Merkwort steht
  // deshalb schon hier.
  seed: (c) => {
    for (const [i, row] of c.rows('SELECT id FROM tenancies').entries()) {
      const t = String(row[0]).replaceAll("'", "''")
      c.exec(`
        UPDATE tenancies SET deposit_cents = 90000, deposit_form = 'account', deposit_hold_cents = 100, deposit_hold_note = 'x' WHERE id = '${t}';
        INSERT INTO tenant_claims (id, tenancy_id, kind, date, amount_cents, reason, note) VALUES ('tc${i}', '${t}', 'damage', '2025-03-0${i + 1}', 20000, 'Merkwort-tenant_claims-reason-${i}', 'x');
        INSERT INTO claim_numbers (tenancy_id, designation, number) VALUES ('${t}', 'forderung:tc${i}', 'x');
        INSERT INTO payments (id, tenancy_id, date, amount_cents, note, kind, designated_claim) VALUES ('tp${i}', '${t}', '2025-04-01', 5000, 'x', 'tenantClaim', 'forderung:tc${i}');
        INSERT INTO deposit_entries (id, tenancy_id, date, kind, amount_cents, note) VALUES ('td${i}', '${t}', '2025-02-01', 'received', 30000, 'x');
        INSERT INTO installment_plans (id, tenancy_id, subject, designation, agreed_on, created_on, total_cents, note) VALUES ('ti${i}', '${t}', 'claim', 'forderung:tc${i}', '2025-04-02', '2025-04-02', 15000, 'x');
        INSERT INTO installment_plan_rates (plan_id, position, due_on, cents) VALUES ('ti${i}', 0, '2025-05-01', 15000);`)
    }
  },
  marked: ['payments.note', 'deposit_entries.note', 'tenant_claims.note', 'installment_plans.note', 'claim_numbers.number', 'tenancies.deposit_hold_note'],
  names: ['tenant_claims.reason'],
}
