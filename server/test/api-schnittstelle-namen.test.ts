// Ohne das Recht auf Namen und Kontaktdaten verlässt kein Name, keine Anschrift, keine IBAN und kein Freitext Mietfuchs
// (#1244). Zwei Netze, beide gelten von selbst für jede neue Aktion in `ACTIONS`:
//
// - **Am Schema**: Jedes Textfeld ohne `only` steht mit Grund in `OPEN_TEXT`. Ein neues fällt hier auf, auch wenn kein Bestand
//   es füllt.
// - **Am Bestand**: Jede Spalte mit Freitext trägt ein eindeutiges Merkwort, leere Tabellen bekommen dafür eine Zeile. Was
//   sich nicht füllen lässt, steht ausdrücklich in `WITHOUT_MARK`; ausgenommen sind Kennungen, Tage und Auswahlwerte.
import * as z from 'zod'
import { neededFor, only } from '../src/api/define.ts'
import { ACTIONS } from '../src/api/actions.ts'
import { WRITES } from '../src/api/writes.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { besideServer, rawRequest, type Server } from '../testing/api.ts'
import { bearer, call, crawl, createKey, startFixture, THEMES, type Answer } from '../testing/apiV1.ts'

// ---------- Am Schema ----------
// Grund, warum ein Textfeld ohne eigenes Recht hinausgehen darf → `aktion.feld` (Listen ohne Klammern)
const OPEN_TEXT: Record<string, readonly string[]> = {
  'Kennung eines Datensatzes': [
    'get_settlement.landlord.rows.costItemId', 'get_settlement.statements.tenancyId', 'get_settlement.statements.unitId',
    'get_settlement.undistributed.costItemId', 'get_settlement.undistributed.tenancyIds', 'get_settlement.withoutSettlement.tenancyId',
    'get_statement.rows.costItemId', 'get_statement.tenancyId', 'get_statement.unitId', 'list_properties.properties.id', 'list_tenancies.tenancies.id',
    'list_tenancies.tenancies.unitId', 'list_units.units.id', 'list_units.units.parentUnitId', 'list_units.units.propertyId',
    'list_meters.meters.id', 'list_meters.meters.unitId', 'list_meters.meters.heatingPlantId', 'list_readings.readings.id', 'list_readings.readings.meterId',
    'get_consumption.rows.unitId', 'get_consumption.rows.meterIds', 'get_consumption.rows.tenants.tenancyId', 'get_consumption.meters.meterId',
    'get_consumption.subMeters.costItemId', 'get_consumption.subMeters.mainMeterId', 'get_consumption.subMeters.unitMeterIds',
    'get_consumption.subMeters.commonMeterIds', 'list_costs.costs.id', 'list_costs.costs.unitIds', 'get_heating_settlements.settlements.heatingPlantId',
    'get_heating_settlements.settlements.statements.tenancyId', 'get_heating_settlements.settlements.statements.unitId',
    'get_heating_settlements.settlements.statements.rows.costItemId', 'get_heating_settlements.settlements.landlord.rows.costItemId',
    'get_heating_settlements.settlements.undistributed.costItemId', 'get_heating_settlements.settlements.undistributed.tenancyIds',
    'get_heating_settlements.settlements.withoutSettlement.tenancyId', 'list_open_items.accounts.tenancyId', 'list_open_items.accounts.unitId',
    'list_open_items.accounts.claims.claimId', 'list_open_items.accounts.claims.heatingPlantId', 'get_rent_account.claims.heatingPlantId', 'list_open_items.accounts.claims.costItemId', 'list_open_items.accounts.claims.installmentPlanId',
    'list_open_items.accounts.claims.payments.paymentId', 'get_rent_account.tenancyId', 'get_rent_account.unitId', 'get_rent_account.months.payments.paymentId',
    'get_rent_account.payments.id', 'get_rent_account.claims.claimId', 'get_rent_account.claims.costItemId', 'get_rent_account.claims.installmentPlanId',
    'get_rent_account.claims.payments.paymentId', 'get_rent_account.unassignedPayments.paymentId', 'list_installment_plans.plans.id',
    'list_installment_plans.plans.tenancyId', 'list_installment_plans.plans.unitId', 'list_deposits.deposits.tenancyId', 'list_deposits.deposits.unitId',
    'list_deposits.deposits.entries.id', 'list_deadlines.deadlines.id', 'list_deadlines.deadlines.tenancyId', 'list_deadlines.deadlines.unitId',
    'list_deadlines.deadlines.heatingPlantId', 'list_deadlines.deadlines.meterId', 'get_vacancy.units.unitId',
    'get_vacancy.units.parentUnitId',
  ],
  'Kennung aus dem Stand, nur wenn es sie im Objekt gibt (`subjectOf`)': ['list_notices.notices.subjectId'],
  'Zeitpunkt, Monat oder Bezeichnung des Zeitraums, von Mietfuchs gebildet': [
    'get_settlement.closedAt', 'get_settlement.period.key', 'get_settlement.period.label', 'get_statement.period.key', 'get_statement.period.label',
    'list_properties.properties.currentPeriod.key', 'list_properties.properties.currentPeriod.label', 'list_properties.properties.previousPeriod.key',
    'list_properties.properties.previousPeriod.label', 'list_tenancies.tenancies.baseRents.from', 'list_tenancies.tenancies.flatRates.from',
    'list_tenancies.tenancies.heatingPrepayments.from', 'list_tenancies.tenancies.prepayments.from',
    'list_tenancies.tenancies.parkingRents.from', 'get_consumption.period.key', 'get_consumption.period.label', 'get_consumption.previousPeriod.key',
    'get_consumption.previousPeriod.label', 'list_costs.period.key', 'list_costs.period.label', 'list_costs.costs.heatingPeriod.key',
    'list_costs.costs.heatingPeriod.label', 'get_cost_comparison.current.period.key', 'get_cost_comparison.current.period.label',
    'get_cost_comparison.previous.period.key', 'get_cost_comparison.previous.period.label', 'get_heating_settlements.period.key',
    'get_heating_settlements.period.label', 'get_heating_settlements.settlements.heatingPeriod.key', 'get_heating_settlements.settlements.heatingPeriod.label',
    'get_heating_settlements.settlements.closedAt', 'list_open_items.rentElsewhereFrom', 'list_open_items.accounts.rent.arrearsMonths.month',
    'list_open_items.accounts.claims.periodKey', 'list_open_items.accounts.claims.heatingPeriodKey', 'get_rent_account.rentElsewhereFrom',
    'get_rent_account.recordedFrom', 'get_rent_account.arrearsMonths.month', 'get_rent_account.months.month', 'get_rent_account.payments.designatedMonth',
    'get_rent_account.claims.periodKey', 'get_rent_account.claims.heatingPeriodKey', 'list_installment_plans.plans.months.month',
    'list_deadlines.deadlines.periodKey', 'list_deadlines.deadlines.heatingPeriodKey', 'list_deadlines.deadlines.effectiveFrom', 'list_notices.period.key',
    'list_notices.period.label',
  ],
  'fester Wortlaut von Mietfuchs (NOTICE_KINDS, Titel der Fristen, CASH_LABELS, Fundstellen); ein code aus dem Stand nur, wenn NOTICE_KINDS ihn kennt': [
    'get_settlement.notices.code', 'get_settlement.notices.title',
    'get_consumption.meters.notices.code', 'get_consumption.meters.notices.title', 'get_heating_settlements.settlements.notices.code',
    'get_heating_settlements.settlements.notices.title', 'list_deadlines.deadlines.title', 'list_deadlines.deadlines.norm', 'list_notices.notices.code',
    'list_notices.notices.title', 'get_cash_flow.years.income.label', 'get_cash_flow.years.expenses.label',
  ],
  'Bezeichnung: ohne das Recht neutral (`naming`)': [
    'get_settlement.statements.tenantName', 'get_settlement.statements.unitName', 'get_settlement.withoutSettlement.tenantName',
    'get_statement.tenantName', 'get_statement.unitName', 'list_properties.properties.name', 'list_tenancies.tenancies.tenantName',
    'list_units.units.name',
    'list_meters.meters.unitName', 'get_consumption.rows.unitName', 'get_consumption.rows.tenants.tenantName',
    'get_heating_settlements.settlements.statements.tenantName', 'get_heating_settlements.settlements.statements.unitName',
    'get_heating_settlements.settlements.withoutSettlement.tenantName', 'list_open_items.accounts.tenantName', 'list_open_items.accounts.unitName',
    'get_rent_account.tenantName', 'get_rent_account.unitName', 'list_installment_plans.plans.tenantName', 'list_installment_plans.plans.unitName',
    'list_deposits.deposits.tenantName', 'list_deposits.deposits.unitName', 'list_deadlines.deadlines.tenantName', 'list_deadlines.deadlines.unitName',
    'get_vacancy.units.unitName',
  ],
  'ohne das Recht nur bekannte Formen (safeText.ts)': [
    'get_settlement.landlord.rows.category', 'get_statement.rows.basisText', 'get_statement.rows.category', 'get_statement.rows.keyLabel',
    'get_statement.rows.steps.label', 'get_statement.rows.steps.value',
    'list_meters.meters.unit', 'list_readings.readings.unit', 'get_consumption.rows.unit', 'get_consumption.meters.unit', 'list_costs.costs.category',
    'list_costs.costs.keyLabel', 'get_cost_comparison.categories.category', 'get_heating_settlements.settlements.statements.rows.category',
    'get_heating_settlements.settlements.statements.rows.keyLabel', 'get_heating_settlements.settlements.statements.rows.basisText',
    'get_heating_settlements.settlements.statements.rows.steps.label', 'get_heating_settlements.settlements.statements.rows.steps.value',
    'get_heating_settlements.settlements.landlord.rows.category',
  ],
}
// Jedes Textfeld einer Antwort, das nicht an ein weiteres Recht gebunden ist. Eine Art, die hier nicht steht, ist ein Fehler:
// Was `z.unknown()` oder `z.record()` heraus lässt, sieht niemand.
function openTextOf(schema: z.core.$ZodType, at: string): string[] {
  if (neededFor(schema) !== undefined) return []
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return openTextOf(schema.unwrap(), at)
  if (schema instanceof z.ZodArray) return openTextOf(schema.element, at)
  if (schema instanceof z.ZodObject) return Object.entries(schema.shape).flatMap(([k, field]) => openTextOf(field as z.core.$ZodType, `${at}.${k}`))
  if (schema instanceof z.ZodString) return [at]
  if (schema instanceof z.ZodEnum || schema instanceof z.ZodNumber || schema instanceof z.ZodBoolean || schema instanceof z.ZodLiteral || schema instanceof z.ZodISODate) return []
  return assert.fail(`${at}: Art ${schema._zod.def.type} kennt die Prüfung nicht`)
}
test('Schema: Jedes Textfeld ohne eigenes Recht steht mit Grund in der Liste', () => {
  const found = ACTIONS.flatMap((a) => openTextOf(a.spec.output, a.spec.name)).sort()
  assert.deepEqual(found, Object.values(OPEN_TEXT).flat().sort(), 'Neues Textfeld: mit `only` an ein Recht binden oder hier mit Grund eintragen')
})
test('Schema: Die Prüfung findet ein Textfeld ohne Recht, in Listen und verschachtelt, und übergeht das mit Recht', () => {
  const label = z.object({ parkingLabel: z.string().nullable(), checked: only('names', z.string(), 'Name') })
  assert.deepEqual(openTextOf(z.object({ tenancies: z.array(label) }), 'list_tenancies'), ['list_tenancies.tenancies.parkingLabel'])
  assert.throws(() => openTextOf(z.object({ rest: z.unknown() }), 'x'), /x\.rest/)
})

// Jeder Auswahlwert, der hinausgeht, ist an seiner Stelle erklärt: Ein Programm oder eine KI sieht nur den Code. `said` sind
// die Beschreibungen des Felds samt seiner Hüllen.
function unexplained(schema: z.core.$ZodType, at: string, said = ''): string[] {
  const here = `${said} ${schema instanceof z.ZodType ? schema.description ?? '' : ''}`
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return unexplained(schema.unwrap(), at, here)
  if (schema instanceof z.ZodArray) return unexplained(schema.element, at, here)
  if (schema instanceof z.ZodObject) return Object.entries(schema.shape).flatMap(([k, field]) => unexplained(field as z.core.$ZodType, `${at}.${k}`))
  if (!(schema instanceof z.ZodEnum)) return []
  // Der Code und danach ein Wort, nicht nur eine Aufzählung der Codes
  return schema.options.filter((code) => !new RegExp(`(?<![\\p{L}\\p{N}])${code}:? [\\p{L}§(]`, 'u').test(here)).map((code) => `${at}: ${code}`)
}
// Jeder Tag und jeder Betrag sagt selbst, was er bedeutet: Ohne eigenen Satz nimmt ein Modell den des Objekts darum
function silent(schema: z.core.$ZodType, at: string, said = false): string[] {
  const here = said || (schema instanceof z.ZodType && (schema.description ?? '') !== '')
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return silent(schema.unwrap(), at, here)
  if (schema instanceof z.ZodArray) return silent(schema.element, at, here)
  if (schema instanceof z.ZodObject) return Object.entries(schema.shape).flatMap(([k, field]) => silent(field as z.core.$ZodType, `${at}.${k}`))
  return !here && (schema instanceof z.ZodISODate || /Cents$/.test(at)) ? [at] : []
}
test('Schema: Jeder Tag und jeder Betrag hat eine eigene Beschreibung', () => {
  assert.deepEqual([...ACTIONS.map((a) => a.spec), ...WRITES].flatMap((a) => [...silent(a.output, a.name), ...silent(a.input, a.name)]), [])
  assert.deepEqual(silent(z.object({ list: z.array(z.object({ date: z.iso.date().nullable(), dueCents: z.int() })).describe('Liste') }), 'x'), ['x.list.date', 'x.list.dueCents'])
})
test('Schema: Jeder Auswahlwert ist beschrieben', () => {
  assert.deepEqual([...ACTIONS.map((a) => a.spec), ...WRITES].flatMap((a) => [...unexplained(a.output, a.name), ...unexplained(a.input, a.name)]), [])
  const kind = z.enum(['mfh', 'etw'])
  assert.deepEqual(unexplained(z.object({ list: z.array(z.object({ kind: kind.nullable().describe('mfh Mehrfamilienhaus, etw') })) }), 'x'), ['x.list.kind: etw'])
})

// ---------- Am Bestand ----------
const YEARS = [2022, 2023, 2024, 2025, 2026]
const MARK = 'Merkwort'
// Kennungen, Tage und Monate erkennt man am Namen der Spalte
const STRUCTURAL = /(^|_)(id|ids|on|date|at|for|from|to|start|end|until|period|month|sha256|mime_type|fingerprint)$/
// Auswahlwerte, Dateien, Adressen und verschlüsselte Angaben ohne CHECK: Mit einem Merkwort läse Mietfuchs den Bestand nicht
const FIXED_VALUES = new Set<string>([
  'heating_plants.heat_delivery_since', 'heating_plants.new_building_first_use', 'letter_design.logo_file', 'letter_design.paper_file', 'letter_design.paper_next_file',
  'property_letter_designs.logo_file', 'property_letter_designs.paper_file', 'property_letter_designs.paper_next_file', 'properties.code', 'tenancies.code', 'payments.designated_settlement',
  'payments.designated_claim', 'payments.designated_component', 'installment_plans.designation', 'equipment.kind', 'damages.kind', 'documents.lock_rule', 'documents.retain_rule', 'issued_invoices.lock_rule', 'cost_items.input_vat_by_rate', 'law_overrides.value_json',
  'report_views.report', 'equipment_duty_settings.duty_key', 'equipment_duty_settings.due_override',
])
// Freitext, der in keinem der beiden Bestände ein Merkwort bekommt (`*`: die ganze Tabelle). Wer etwas davon über die
// Schnittstelle herausgibt, legt es in `ROWS` oder `SPECIAL` an und streicht es hier.
const WITHOUT_MARK = new Set<string>(['cost_items.operating_power_basis'])
// Was `fill` und die Merkworte nicht von selbst treffen, als SQL; `null` lässt die Spalte weg
const mark = (what: string) => `'${MARK}-${what}-1'`
const ROWS: Record<string, Record<string, string | null>> = {
  damages: { kind: "'request'" },
  equipment: { answers: "'{}'", tenant_tenancy_id: null },
  rent_increases: { effective_from: "'2025-01'", basis: "'{}'", status: "'draft'", agreed_cents: null },
  issued_invoices: { kind: "'K'", model: "'{}'", fingerprint: `'${'a'.repeat(64)}'`, property_id: "'x'", tenancy_id: "'x'", period: "'2025-01'", locked_until: "'2035-12-31'" },
  filed_letters: { content: "'{}'" },
  deposit_entries: { kind: "'applied'", purpose: "'other'" },
  claim_numbers: { designation: "'forderung:1'" },
  assessment_lines: { booking: "'linked'" },
  // Beide verweisen auf genau einen Abschluss
  settlement_dispatches: { heating_closed_id: null, history_id: null, heating_history_id: null },
  settlement_objections: { heating_closed_id: null, history_id: null, heating_history_id: null },
  law_overrides: { value_json: "'{}'" },
  report_views: { settings: "'{}'" },
  api_sendings: { answer: "'{}'" },
  unit_local_rents: { from: "'2025-01'" },
  fuel_deliveries: { invoice_from: null, invoice_to: null },
}
const JSON_MARK = (column: string) => `'{"x":"${MARK}-${column}"}'`
const SPECIAL: Record<string, string> = {
  'filed_letters.content': `UPDATE filed_letters SET content = ${JSON_MARK('filed_letters')}`,
  'rent_increases.basis': `UPDATE rent_increases SET basis = ${JSON_MARK('rent_increases')}`,
  'issued_invoices.model': `UPDATE issued_invoices SET model = ${JSON_MARK('issued_invoices')}`,
  'equipment.answers': `UPDATE equipment SET answers = ${JSON_MARK('equipment')}`,
  'report_views.settings': `UPDATE report_views SET settings = ${JSON_MARK('report_views')}`,
  'api_sendings.answer': `UPDATE api_sendings SET answer = ${JSON_MARK('api_sendings')}`,
  'documents.text': `UPDATE documents SET kind = 'notiz', file = NULL, text = ${mark('documents-text')} WHERE rowid = (SELECT max(rowid) FROM documents)`,
  'readings.estimate_reason': `UPDATE readings SET estimated = 1, estimate_reason = ${mark('readings-estimate_reason')} WHERE rowid = (SELECT max(rowid) FROM readings)`,
  'properties.ground_tax_file_number': `UPDATE properties SET ground_tax_file_number = '${MARK}-ground_tax'`,
  'claim_numbers.designation': `UPDATE claim_numbers SET designation = 'forderung:${MARK}'`,
}
const SKIPPED_TABLES = /^(__|sqlite_|change_|closed_|ai_slots)/

type Column = { name: string, text: boolean, required: boolean }
type Db = Awaited<ReturnType<typeof besideServer>>
const quote = (x: string) => `"${x}"`
const columnsOf = (c: Db, table: string): Column[] => c.rows(`PRAGMA table_info(${quote(table)})`)
  .map(([, name, type, notNull, preset]) => ({ name: String(name), text: /TEXT/i.test(String(type)), required: notNull === 1 && preset === null }))
const isFree = (table: string, k: Column): boolean => k.text && !STRUCTURAL.test(k.name) && !FIXED_VALUES.has(`${table}.${k.name}`)
const sqlOf = (c: Db, table: string): string => String(c.rows(`SELECT sql FROM sqlite_master WHERE name = '${table}'`)[0]?.[0])
const choicesOf = (sql: string, column: string): string | undefined => new RegExp(`"${column}" in \\('([^']*)'`, 'i').exec(sql)?.[1]

// Eine Zeile für eine leere Tabelle: Verweise auf den ersten Datensatz, Auswahlwerte aus dem CHECK, sonst ein Merkwort
function fill(c: Db, table: string): boolean {
  const sql = sqlOf(c, table)
  const parents = new Map(c.rows(`PRAGMA foreign_key_list(${quote(table)})`).map((r) => [String(r[3]), [String(r[2]), String(r[4])] as const]))
  const values: [string, string][] = []
  for (const k of columnsOf(c, table)) {
    const own = ROWS[table]?.[k.name]
    if (own !== undefined) {
      if (own !== null) values.push([k.name, own])
      continue
    }
    const parent = parents.get(k.name)
    const choice = choicesOf(sql, k.name)
    if (parent) {
      const found = c.rows(`SELECT ${quote(parent[1])} FROM ${quote(parent[0])} LIMIT 1`)[0]?.[0]
      if (found !== undefined) values.push([k.name, `'${String(found)}'`])
      else if (k.required) return false
    } else if (choice !== undefined) { if (k.required) values.push([k.name, `'${choice}'`]) }
    else if (isFree(table, k)) values.push([k.name, `'${MARK}-${table}-${k.name}-1'`])
    else if (k.required) values.push([k.name, !k.text ? '1' : /(_|^)(month|from_month|to_month)$/.test(k.name) ? "'2025-01'" : /period/.test(k.name) ? "'2025-01'" : /(_|^)id$/.test(k.name) ? `'${table}-1'` : "'2025-01-01'"])
  }
  try {
    c.exec(`INSERT INTO ${quote(table)} (${values.map(([k]) => quote(k)).join(', ')}) VALUES (${values.map(([, v]) => v).join(', ')})`)
    return true
  } catch {
    return false
  }
}

// Freitext im festgeschriebenen Stand: jedes Blatt unter diesen Feldern
const FROZEN_TEXT = new Set(['tenantName', 'unitName', 'description', 'text', 'finding', 'todo', 'name', 'prepaymentNote', 'parkingLabel'])
function poisonStand(value: unknown, inText = false): unknown {
  if (typeof value === 'string') return inText ? `${MARK}-stand ${value}` : value
  if (Array.isArray(value)) return value.map((x) => poisonStand(x, inText))
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, poisonStand(v, inText || FROZEN_TEXT.has(k) || k === 'letters' || k === 'warnings')]))
}

// Über beide Bestände: jede Spalte mit Freitext, und welche davon ein Merkwort trug
const freeColumns = new Set<string>()
const everMarked = new Set<string>()
async function poison(s: Server): Promise<Set<string>> {
  const c = await besideServer(s.dataDir)
  const marked = new Set<string>()
  try {
    for (const theme of THEMES) theme.seed?.(c)
    const tables = c.rows("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map(([t]) => String(t)).filter((t) => !SKIPPED_TABLES.test(t))
    const isEmpty = (t: string): boolean => c.rows(`SELECT 1 FROM ${quote(t)} LIMIT 1`).length === 0
    const free = new Map(tables.map((t) => [t, columnsOf(c, t).filter((k) => isFree(t, k) && choicesOf(sqlOf(c, t), k.name) === undefined)]))
    // Mehrmals, weil eine Zeile erst geht, wenn die Tabelle da ist, auf die sie verweist
    let empty = tables.filter((t) => isEmpty(t) && (free.get(t) ?? []).length > 0 && !WITHOUT_MARK.has(`${t}.*`))
    for (let i = 0; i < 4; i++) empty = empty.filter((t) => !fill(c, t))
    for (const [table, columns] of free) {
      for (const { name } of columns) {
        const key = `${table}.${name}`
        freeColumns.add(key)
        if (isEmpty(table)) continue
        // Die Kostenart steuert die Berechnung: ein Merkwort nur an einer Position
        const where = key === 'cost_items.category' ? " WHERE rowid = (SELECT max(rowid) FROM cost_items WHERE category = 'Grundsteuer')" : ''
        try {
          c.exec(SPECIAL[key] ?? `UPDATE ${quote(table)} SET ${quote(name)} = '${MARK}-${table}-${name}-' || rowid${where}`)
          marked.add(key)
          everMarked.add(key)
        } catch {
          // Der letzte Test nennt, was in keinem Bestand gelang
        }
      }
    }
    for (const [rowid, stand] of c.rows('SELECT rowid, settlement FROM closed_settlements')) {
      const next = poisonStand(JSON.parse(String(stand))) as any
      // Freitext auch dort, wo er selten steht: Kostenart, Schlüssel, Verteilbasis, Rechenweg, Titel eines Hinweises
      const row = next.statements[0].rows[0]
      Object.assign(row, { category: `${MARK}-kostenart`, keyLabel: `${MARK}-schlüssel`, basisText: `${MARK}-basis` })
      row.steps = [...(row.steps ?? []), { label: `${MARK}-schritt`, value: '1,00 €' }, { label: 'Rechnungsbetrag', value: `${MARK}-wert` }, { label: 'Umlageschlüssel', value: `${MARK}-wert` }]
      next.landlord.rows.push({ ...row, landlordParts: [{ reason: 'rounding', cents: 0, note: `${MARK}-teil` }] })
      next.notices = [...(next.notices ?? []), { code: 'unbekannt', level: 'hint', title: `${MARK}-titel`, text: `${MARK}-text` }]
      c.exec(`UPDATE closed_settlements SET settlement = '${JSON.stringify(next).replaceAll("'", "''")}' WHERE rowid = ${String(rowid)}`)
    }
  } finally {
    c.close()
  }
  return marked
}

async function everything(s: Server, key: string): Promise<Answer[]> {
  const answers = await crawl(s, key, YEARS)
  // Eine neue Aktion, die `crawl` (testing/apiV1.ts) nicht abruft, fiele sonst still aus dieser Prüfung heraus
  assert.deepEqual([...new Set(answers.map((x) => x.template))].sort(), ACTIONS.map((x) => x.spec.path).sort(), 'crawl ruft nicht jede Aktion ab')
  for (const a of answers) assert.equal(a.status, 200, `${a.path}: ${a.text}`)
  assert.ok(answers.some((a) => a.body.closed === true) && answers.some((a) => a.body.closed === false), 'offen und abgeschlossen')
  assert.ok(answers.some((a) => a.body.rows?.length > 0), 'Zeilen mit Rechenweg')
  const first = answers[0]?.body.properties[0].id
  const failures = ['/unbekannt', '/properties/x/units', `/properties/${first}/settlements/2025-07`, `/properties/${first}/settlements/x`, `/properties/${first}/settlements/2025/statements/x`, `/properties/${first}/units?x=1`, '/openapi.json']
  for (const p of failures) answers.push(await call(s, key, p))
  return answers
}

for (const fixture of ['0.28.0', '0.28.0+heizung']) {
  test(`Ohne Namensrecht: kein Merkwort in keiner Antwort, Bestand der Version ${fixture}`, async () => {
    const s = await startFixture(fixture)
    try {
      const marked = await poison(s)
      const needed = ['tenancies.tenant_name', 'tenancies.email', 'tenancies.phone', 'tenancies.correspondence_address', 'tenancies.letter_salutation', 'tenancies.iban', 'tenancies.notes', 'tenancies.tenant_number', 'tenancies.deposit_hold_note',
        'units.name', 'units.floor', 'units.address', 'units.notes', 'properties.name', 'properties.address', 'properties.landlord_name', 'properties.iban', 'cost_items.description', 'cost_items.vendor', 'cost_items.note', 'cost_items.category', 'settings.landlord_name', 'settings.iban']
      for (const column of [...needed, ...(fixture.includes('heizung') ? ['heating_plants.name'] : ['meters.name', 'readings.note']), ...THEMES.flatMap((t) => t.marked ?? [])]) assert.ok(marked.has(column), `${column} trägt kein Merkwort`)

      const { key } = await createKey(s, { name: 'nur lesen' })
      for (const a of await everything(s, key)) {
        const found = new RegExp(`.{0,80}${MARK}.{0,80}`, 'i').exec(a.text)
        assert.equal(found, null, `${a.path}: ${found?.[0]}`)
      }
      for (const urlPath of ['/api/v1/properties', '/api/v1/unbekannt']) {
        const { headers } = await rawRequest(s.base, { urlPath, headers: bearer(key) })
        assert.ok(!JSON.stringify(headers).includes(MARK))
      }

      // Mit dem Recht sind sie da (die Suche oben greift also), Bankdaten und Notizen aber nicht
      const { key: named } = await createKey(s, { name: 'mit Namen', permissions: ['read', 'names'] })
      const freed = THEMES.flatMap((t) => t.names ?? []).map((x) => x.replace('.', '-'))
      const withNames = (await everything(s, named)).map((a) => a.text).join('\n')
      for (const word of ['tenancies-tenant_name', 'tenancies-email', 'tenancies-phone', 'tenancies-correspondence_address', 'units-name', 'units-floor', 'properties-name', 'properties-address', 'cost_items-description', 'stand', ...freed]) assert.ok(withNames.includes(`${MARK}-${word}`), word)
      assert.ok(!/iban/i.test(withNames.replaceAll(/"description":"[^"]*nur mit dem Recht[^"]*"/g, '').replaceAll(/"iban":\{/g, '')), 'keine IBAN')
      // Notizen gibt es nie, außer ein Thema nennt die Spalte ausdrücklich
      const rest = freed.reduce((text, word) => text.replaceAll(`${MARK}-${word}-`, ''), withNames)
      for (const word of ['notes', 'hold_note', 'vendor', '_note-']) assert.ok(!rest.includes(word), word)

      // Bankdaten sind für sich zu vergeben und bringen keine Namen mit
      const { key: bank } = await createKey(s, { name: 'Bank', permissions: ['read', 'bank'] })
      const words = new Set((await everything(s, bank)).flatMap((a) => [...a.text.matchAll(new RegExp(`${MARK}-([a-z_]+-[a-z_]+)`, 'g'))].map((m) => m[1])))
      assert.deepEqual([...words].sort(), [...new Set(['properties-iban', 'tenancies-iban', ...THEMES.flatMap((t) => t.bank ?? []).map((x) => x.replace('.', '-'))])].sort())
    } finally {
      await s.stop()
    }
  })
}

test('Jede Spalte mit Freitext trug in einem der Bestände ein Merkwort oder steht ausdrücklich in der Liste', () => {
  const missing = [...freeColumns].filter((k) => !everMarked.has(k))
  const listed = (k: string): boolean => WITHOUT_MARK.has(k) || WITHOUT_MARK.has(`${k.split('.')[0]}.*`)
  assert.deepEqual(missing.filter((k) => !listed(k)), [], 'Neuer Freitext ohne Merkwort: in ROWS oder SPECIAL anlegen, sonst in WITHOUT_MARK eintragen')
  assert.deepEqual([...WITHOUT_MARK].filter((x) => !missing.some((k) => k === x || `${k.split('.')[0]}.*` === x)), [], 'Eintrag in WITHOUT_MARK ohne Anlass; streichen')
})

// Stände, wie frühere Versionen sie schrieben: Hier stehen die echten (erfundenen) Namen des Bestands
for (const fixture of ['0.13.1', '0.19.0+heizung', '0.24.0']) {
  test(`Ohne Namensrecht: kein Name aus dem Bestand der Version ${fixture}`, async () => {
    const s = await startFixture(fixture)
    try {
      const c = await besideServer(s.dataDir)
      const values = ['tenancies.tenant_name', 'tenancies.email', 'tenancies.phone', 'tenancies.iban', 'units.name', 'units.notes', 'properties.address', 'properties.iban', 'cost_items.description', 'meters.name', 'meters.meter_number', 'settings.landlord_name', 'settings.address', 'settings.iban']
        .flatMap((x) => { const [t, col] = x.split('.'); return c.rows(`SELECT DISTINCT ${col} FROM ${t}`).map((r) => r[0]) })
        .filter((v): v is string => typeof v === 'string' && v.length > 3)
      c.close()
      assert.ok(values.length > 8, `nur ${values.length} Werte`)
      const { key } = await createKey(s)
      // Eine Beschreibung, die wie eine Kostenart heißt, ist keine Auskunft
      const vocabulary = JSON.stringify((await import('../../shared/categories.ts')).CATEGORIES) + JSON.stringify((await import('../src/calc.ts')).NOTICE_KINDS)
      for (const a of await everything(s, key)) {
        if (a.path === '/openapi.json') continue
        for (const v of values) if (!vocabulary.includes(v)) assert.ok(!a.text.includes(JSON.stringify(v).slice(1, -1)), `${a.path}: „${v}“`)
      }
    } finally {
      await s.stop()
    }
  })
}
