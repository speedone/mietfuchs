// Prüfungen der Schnittstelle, Thema Kosten und Heizkostenabrechnung (#1244); benutzt von `crawl` und der Namenssuche
import type { ThemeCheck } from './theme.ts'

const MARK = 'Merkwort-heizstand'
const FROZEN_TEXT = new Set(['tenantName', 'unitName', 'plantName', 'description', 'text', 'finding', 'todo', 'name', 'prepaymentNote', 'letters', 'warnings', 'category', 'keyLabel', 'basisText', 'label'])
const marked = (value: unknown, inText = false): unknown =>
  typeof value === 'string' ? (inText ? `${MARK} ${value}` : value)
    : Array.isArray(value) ? value.map((x) => marked(x, inText))
      : value === null || typeof value !== 'object' ? value
        : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, marked(v, inText || FROZEN_TEXT.has(k))]))

export const costsCheck: ThemeCheck = {
  crawl: async (get, propertyId, years) => {
    const out = []
    for (const year of years) {
      out.push(await get(`/properties/${propertyId}/costs/${year}-01`, '/properties/{propertyId}/costs/{period}'))
      out.push(await get(`/properties/${propertyId}/cost-comparison/${year}-01`, '/properties/{propertyId}/cost-comparison/{period}'))
      const path = `/properties/${propertyId}/heating-settlements/${year}-01`
      const template = '/properties/{propertyId}/heating-settlements/{period}'
      const heating = await get(path, template)
      out.push(heating)
      const tenancyIds = new Set<string>((heating.body.settlements ?? []).flatMap((h: any) => h.statements.map((st: any) => st.tenancyId)))
      for (const id of tenancyIds) out.push(await get(`${path}?tenancyId=${id}`, template))
    }
    return out
  },
  // Jede Tabelle, aus der das Thema liest, hat eine Zeile; die Merkwörter setzt danach die gemeinsame Suche. Nur die Stände der
  // Heizkostenabrechnung füllt sie nicht, deshalb hier.
  seed: (c) => {
    const text = (value: unknown) => `'${String(value).replaceAll("'", "''")}'`
    const one = (sql: string): string => String(c.rows(sql)[0]?.[0])
    if (c.rows('SELECT 1 FROM closed_heating_settlements').length === 0) {
      c.exec(`INSERT INTO heating_plants (id, property_id, energy, method, period_start_month) VALUES ('seed-plant', 'objekt-1', 'gas', 'service', 5)`)
      c.exec(`INSERT INTO heating_separate_spans (plant_id, from_month) VALUES ('seed-plant', '2023-05')`)
      for (const period of ['2023-05', '2024-05']) c.exec(`INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key, heating_plant_id) VALUES ('seed-${period}', 'objekt-1', '${period}', 'Heizung und Warmwasser', 'Messdienst', 120000, 'area', 'seed-plant')`)
      c.exec(`INSERT INTO closed_heating_settlements (id, plant_id, period, closed_at, settlement) VALUES ('seed-closed', 'seed-plant', '2024-05', '2025-08-01T10:00:00.000Z', ${text(one("SELECT settlement FROM closed_settlements WHERE property_id = 'objekt-1' LIMIT 1"))})`)
    }
    if (c.rows('SELECT 1 FROM uploads').length === 0) c.exec(`INSERT INTO uploads (file, original_name, mime_type, size_bytes, sha256, uploaded_at) VALUES ('seed.pdf', 'Rechnung', 'application/pdf', 1, '', '2025-01-01T00:00:00.000Z')`)
    if (c.rows('SELECT 1 FROM assessments').length === 0) c.exec(`INSERT INTO assessments (id, file, year, created_at) VALUES ('seed-assessment', 'seed.pdf', 2025, '2025-01-01T00:00:00.000Z')`)
    c.exec(`INSERT INTO assessment_lines (assessment_id, idx, description, category, booking, cost_item_id) SELECT id, 90, 'Zeile', 'Hauswart', 'linked', ${text(one('SELECT id FROM cost_items LIMIT 1'))} FROM assessments LIMIT 1`)
    for (const [rowid, stand] of c.rows('SELECT rowid, settlement FROM closed_heating_settlements')) {
      c.exec(`UPDATE closed_heating_settlements SET settlement = ${text(JSON.stringify(marked(JSON.parse(String(stand)))))} WHERE rowid = ${String(rowid)}`)
    }
  },
  marked: ['cost_items.vendor', 'cost_items.description', 'heating_plants.name', 'uploads.original_name', 'assessments.vendor', 'assessments.invoice_number', 'assessment_lines.description'],
  names: ['cost_items.vendor', 'cost_items.description', 'heating_plants.name'],
}
