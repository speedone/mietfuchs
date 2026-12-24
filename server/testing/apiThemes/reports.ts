// Prüfungen der Schnittstelle, Thema Fristen, Hinweise und Berichte (#1244); benutzt von `crawl` und der Namenssuche
import type { ThemeCheck } from './theme.ts'

const inDays = (days: number): string => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)

export const reportsCheck: ThemeCheck = {
  crawl: async (get, propertyId, years) => {
    const own = `/properties/${propertyId}`
    const out = [
      await get(`${own}/deadlines`, '/properties/{propertyId}/deadlines'),
      await get(`${own}/deadlines?days=730`, '/properties/{propertyId}/deadlines'),
      await get(`${own}/cash-flow`, '/properties/{propertyId}/cash-flow'),
    ]
    for (const year of years) {
      out.push(await get(`${own}/settlements/${year}-01/notices`, '/properties/{propertyId}/settlements/{period}/notices'))
      out.push(await get(`${own}/vacancy/${year}`, '/properties/{propertyId}/vacancy/{year}'))
    }
    return out
  },
  // Eine Zeile in jeder Tabelle, aus der Fristen und Berichte lesen; mit Terminen, die heute in der Liste stehen
  seed: (c) => {
    const one = (sql: string): string => String(c.rows(sql)[0]?.[0])
    const property = one('SELECT id FROM properties ORDER BY rowid LIMIT 1')
    const unit = one(`SELECT id FROM units WHERE property_id = '${property}' ORDER BY rowid LIMIT 1`)
    const tenancy = one(`SELECT t.id FROM tenancies t JOIN units u ON u.id = t.unit_id WHERE u.property_id = '${property}' AND t."end" IS NULL ORDER BY t.rowid LIMIT 1`)
    const closed = one('SELECT id FROM closed_settlements ORDER BY rowid LIMIT 1')
    c.exec(`INSERT INTO custom_reminders (id, property_id, title, due_on, anchor_day, note) VALUES ('seed-termin', '${property}', 'Termin', '2024-02-01', 1, 'Notiz')`)
    c.exec("INSERT INTO custom_reminders (id, title, due_on, anchor_day) VALUES ('seed-termin-alle', 'Termin für alle', '2024-02-02', 2)")
    c.exec("INSERT INTO loans (id, label, lender, paid_out_on, note) VALUES ('seed-darlehen', 'Darlehen', 'Bank', '2020-01-01', 'Notiz')")
    c.exec("INSERT INTO loan_splits (id, loan_id) VALUES ('seed-teilung', 'seed-darlehen')")
    c.exec(`INSERT INTO loan_parts (id, split_id, property_id) VALUES ('seed-teil', 'seed-teilung', '${property}')`)
    c.exec(`INSERT INTO loan_terms (id, loan_id, fixed_until) VALUES ('seed-konditionen', 'seed-darlehen', '${inDays(200)}')`)
    c.exec(`UPDATE meters SET calibrated_until = ${inDays(0).slice(0, 4)}`)
    c.exec(`INSERT INTO equipment (id, property_id, unit_id, kind, label, quantity, manufacturer, model, installed_on, note) VALUES ('seed-geraet', '${property}', '${unit}', 'smokeAlarm', 'Melder', 1, 'Hersteller', 'Modell', '2015-01-01', 'Notiz')`)
    c.exec("INSERT INTO equipment_duty_settings (equipment_id, duty_key, last_done_on) VALUES ('seed-geraet', 'smokeAlarm.inspection', '2020-01-01')")
    // Mit einem Merkwort als Art hätte das Gerät keine Prüfung mehr
    c.exec("CREATE TRIGGER seed_kind BEFORE UPDATE OF kind ON equipment BEGIN SELECT RAISE(ABORT, 'feste Werte'); END")
    c.exec("CREATE TRIGGER seed_duty BEFORE UPDATE OF duty_key ON equipment_duty_settings BEGIN SELECT RAISE(ABORT, 'feste Werte'); END")
    c.exec(`INSERT INTO works (id, property_id, equipment_id, kind, done_on, contractor, by_community, description, note) VALUES ('seed-arbeit', '${property}', 'seed-geraet', 'repair', '2020-01-01', 'Firma', 0, 'Arbeit', 'Notiz')`)
    c.exec(`INSERT INTO damages (id, property_id, unit_id, noticed_on, reported_by, title, description, cause, status, kind) VALUES ('seed-meldung', '${property}', '${unit}', '2024-03-01', 'Mieter', 'Meldung', 'Text', 'unknown', 'open', 'request')`)
    // Der Grund heißt wie eine Auswahl (reason), die Namenssuche setzt dort selbst kein Merkwort
    c.exec(`INSERT INTO tenant_claims (id, tenancy_id, kind, date, amount_cents, reason, note) VALUES ('seed-forderung', '${tenancy}', 'other', '2024-03-01', 5000, 'Merkwort-tenant_claims-reason-1', 'Notiz')`)
    c.exec(`INSERT INTO installment_plans (id, tenancy_id, subject, designation, agreed_on, created_on, total_cents, note) VALUES ('seed-raten', '${tenancy}', 'claim', 'forderung:seed-forderung', '2024-03-02', '2024-03-02', 5000, 'Notiz')`)
    c.exec("INSERT INTO installment_plan_rates (plan_id, position, due_on, cents) VALUES ('seed-raten', 0, '2024-04-01', 5000)")
    c.exec("CREATE TRIGGER seed_plan BEFORE UPDATE OF designation ON installment_plans BEGIN SELECT RAISE(ABORT, 'Verweis'); END")
    c.exec(`INSERT INTO deposit_entries (id, tenancy_id, date, kind, amount_cents, note) VALUES ('seed-kaution', '${tenancy}', '2024-03-01', 'received', 5000, 'Notiz')`)
    c.exec(`INSERT INTO rent_increases (id, tenancy_id, kind, created_on, received_on, effective_from, from_cents, to_cents, basis, status) VALUES ('seed-erhoehung', '${tenancy}', 'comparison', '${inDays(-10)}', '${inDays(-9)}', '${inDays(80).slice(0, 7)}', 50000, 51000, '{"note":"Merkwort-erhoehung"}', 'sent')`)
    c.exec(`INSERT INTO settlement_objections (id, closed_id, tenancy_id, tenant_name, received_on, status, note) VALUES ('seed-einwendung', '${closed}', '${tenancy}', 'Mieter', '2024-03-01', 'open', 'Notiz')`)
  },
  marked: [
    'custom_reminders.title', 'custom_reminders.note', 'loans.label', 'loans.lender', 'loans.note', 'equipment.label', 'equipment.note', 'works.description',
    'damages.title', 'damages.description', 'damages.reported_by', 'tenant_claims.note', 'installment_plans.note', 'deposit_entries.note', 'settlement_objections.tenant_name',
  ],
  names: ['custom_reminders.title', 'loans.label', 'equipment.label', 'tenant_claims.reason'],
}
