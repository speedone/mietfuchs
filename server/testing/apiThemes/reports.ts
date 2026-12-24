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
  // Einträge, die heute als Frist in der Liste stehen; alles Übrige füllt die Namenssuche selbst
  seed: (c) => {
    const one = (sql: string): string => String(c.rows(sql)[0]?.[0])
    const property = one('SELECT id FROM properties ORDER BY rowid LIMIT 1')
    const unit = one(`SELECT id FROM units WHERE property_id = '${property}' ORDER BY rowid LIMIT 1`)
    const tenancy = one(`SELECT t.id FROM tenancies t JOIN units u ON u.id = t.unit_id WHERE u.property_id = '${property}' AND t."end" IS NULL ORDER BY t.rowid LIMIT 1`)
    c.exec(`INSERT INTO custom_reminders (id, property_id, title, due_on, anchor_day, note) VALUES ('seed-termin', '${property}', 'Termin', '2024-02-01', 1, 'Notiz')`)
    c.exec("INSERT INTO custom_reminders (id, title, due_on, anchor_day) VALUES ('seed-termin-alle', 'Termin für alle', '2024-02-02', 2)")
    c.exec("INSERT INTO loans (id, label, lender, paid_out_on, note) VALUES ('seed-darlehen', 'Darlehen', 'Bank', '2020-01-01', 'Notiz')")
    c.exec("INSERT INTO loan_splits (id, loan_id) VALUES ('seed-teilung', 'seed-darlehen')")
    c.exec(`INSERT INTO loan_parts (id, split_id, property_id) VALUES ('seed-teil', 'seed-teilung', '${property}')`)
    c.exec(`INSERT INTO loan_terms (id, loan_id, fixed_until) VALUES ('seed-konditionen', 'seed-darlehen', '${inDays(200)}')`)
    c.exec(`UPDATE meters SET calibrated_until = ${inDays(0).slice(0, 4)}`)
    c.exec(`INSERT INTO equipment (id, property_id, unit_id, kind, label, quantity, manufacturer, model, installed_on, note) VALUES ('seed-geraet', '${property}', '${unit}', 'smokeAlarm', 'Melder', 1, 'Hersteller', 'Modell', '2015-01-01', 'Notiz')`)
    c.exec("INSERT INTO equipment_duty_settings (equipment_id, duty_key, last_done_on) VALUES ('seed-geraet', 'smokeAlarm.inspection', '2020-01-01')")
    c.exec(`INSERT INTO rent_increases (id, tenancy_id, kind, created_on, received_on, effective_from, from_cents, to_cents, basis, status) VALUES ('seed-erhoehung', '${tenancy}', 'comparison', '${inDays(-10)}', '${inDays(-9)}', '${inDays(80).slice(0, 7)}', 50000, 51000, '{"note":"Merkwort-erhoehung"}', 'sent')`)
  },
  marked: [
    'custom_reminders.title', 'custom_reminders.note', 'loans.label', 'loans.lender', 'loans.note', 'equipment.label', 'equipment.note', 'works.description',
    'damages.title', 'damages.description', 'damages.reported_by', 'tenant_claims.note', 'installment_plans.note', 'deposit_entries.note', 'settlement_objections.tenant_name',
  ],
  names: ['custom_reminders.title', 'loans.label', 'equipment.label', 'tenant_claims.reason'],
}
