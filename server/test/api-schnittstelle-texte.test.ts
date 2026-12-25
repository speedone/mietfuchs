// Was die Schnittstelle an Texten herausgibt (#1244). Kontakt- und Bankdaten stehen nur mit ihrem Recht in einer Antwort, Notizen
// nie, und Texte eines Objekts nie bei einem Zugang für ein anderes. Beide Netze gelten von selbst für jede neue Aktion:
//
// - **Am Schema**: Ein Feld, das nach E-Mail, Telefon, abweichender Anschrift, IBAN oder Marktlokation heißt, trägt `only('bank', …)`.
// - **Am Bestand**: Jede Spalte mit Freitext trägt ein eindeutiges Merkwort, leere Tabellen bekommen dafür eine Zeile. Welche
//   Spalten hinausgehen, steht in `FREED` und in den Themen; jede andere ist ein Fehler. Was sich nicht füllen lässt, steht
//   ausdrücklich in `WITHOUT_MARK`; ausgenommen sind Kennungen, Tage und Auswahlwerte.
import * as z from 'zod'
import { neededFor, only } from '../src/api/define.ts'
import { ACTIONS } from '../src/api/actions.ts'
import { WRITES } from '../src/api/writes.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { besideServer, rawRequest, type Server } from '../testing/api.ts'
import { bearer, call, crawl, createKey, startFixture, THEMES, type Answer } from '../testing/apiV1.ts'

// ---------- Am Schema ----------
// Jedes Textfeld einer Antwort mit dem Recht, das es verlangt. Eine Art, die hier nicht steht, ist ein Fehler: Was `z.unknown()`
// oder `z.record()` heraus lässt, sieht niemand.
type TextField = { at: string, need: string | undefined }
function textsOf(schema: z.core.$ZodType, at: string, above?: string): TextField[] {
  const need = neededFor(schema) ?? above
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return textsOf(schema.unwrap(), at, need)
  if (schema instanceof z.ZodArray) return textsOf(schema.element, at, need)
  if (schema instanceof z.ZodObject) return Object.entries(schema.shape).flatMap(([k, field]) => textsOf(field as z.core.$ZodType, `${at}.${k}`, need))
  if (schema instanceof z.ZodString) return [{ at, need }]
  if (schema instanceof z.ZodEnum || schema instanceof z.ZodNumber || schema instanceof z.ZodBoolean || schema instanceof z.ZodLiteral || schema instanceof z.ZodISODate) return []
  return assert.fail(`${at}: Art ${schema._zod.def.type} kennt die Prüfung nicht`)
}
const CONTACT = /\.(?:\w*(?:iban|mail|phone|marketlocation|contact|correspondence)\w*)$/i
test('Schema: Kontakt- und Bankdaten tragen ihr Recht, sonst nichts', () => {
  const fields = ACTIONS.flatMap((a) => textsOf(a.spec.output, a.spec.name))
  assert.deepEqual(fields.filter((x) => (x.need === 'bank') !== CONTACT.test(x.at)), [])
  assert.deepEqual(fields.filter((x) => x.need !== undefined).map((x) => x.at).sort(), [
    'list_meters.meters.marketLocation', 'list_properties.properties.iban', 'list_tenancies.tenancies.correspondenceAddress', 'list_tenancies.tenancies.email', 'list_tenancies.tenancies.iban',
    'list_tenancies.tenancies.phone', 'search_records.hits.contact', 'search_records.hits.iban',
  ])
})
test('Schema: Die Prüfung findet eine IBAN ohne Recht, in Listen und verschachtelt', () => {
  const tenancy = z.object({ iban: z.string().nullable(), email: only('bank', z.string(), 'E-Mail') })
  assert.deepEqual(textsOf(z.object({ tenancies: z.array(tenancy) }), 'x'), [{ at: 'x.tenancies.iban', need: undefined }, { at: 'x.tenancies.email', need: 'bank' }])
  assert.throws(() => textsOf(z.object({ rest: z.unknown() }), 'x'), /x\.rest/)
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
  'report_views.report', 'equipment_duty_settings.duty_key', 'equipment_duty_settings.due_override', 'uploads.file', 'assessments.file', 'assessment_lines.input_vat_by_rate',
])
// Freitext, der in keinem der beiden Bestände ein Merkwort bekommt (`*`: die ganze Tabelle). Wer etwas davon über die
// Schnittstelle herausgibt, legt es in `ROWS` oder `SPECIAL` an und streicht es hier.
const WITHOUT_MARK = new Set<string>(['cost_items.operating_power_basis'])
// Was `fill` und die Merkworte nicht von selbst treffen, als SQL; `null` lässt die Spalte weg
const mark = (what: string) => `'${MARK}-${what}-1'`
const SUPPLEMENT_STAND = `'{"title":"${MARK}-titel","categories":["${MARK}-kostenart"],"receivedOn":null,"limit":"2025-12-31","statements":[],"letters":{}}'`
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
  supplementary_settlements: { settlement: SUPPLEMENT_STAND },
  law_overrides: { value_json: "'{}'" },
  report_views: { settings: "'{}'" },
  api_sendings: { answer: "'{}'" },
  unit_local_rents: { from: "'2025-01'" },
  fuel_deliveries: { invoice_from: null, invoice_to: null },
}
const JSON_MARK = (column: string) => `'{"x":"${MARK}-${column}"}'`
const SPECIAL: Record<string, string> = {
  'supplementary_settlements.settlement': `UPDATE supplementary_settlements SET settlement = ${SUPPLEMENT_STAND}`,
  'filed_letters.content': `UPDATE filed_letters SET content = ${JSON_MARK('filed_letters')}`,
  'rent_increases.basis': `UPDATE rent_increases SET basis = ${JSON_MARK('rent_increases')}`,
  'issued_invoices.model': `UPDATE issued_invoices SET model = ${JSON_MARK('issued_invoices')}`,
  'equipment.answers': `UPDATE equipment SET answers = ${JSON_MARK('equipment')}`,
  'report_views.settings': `UPDATE report_views SET settings = ${JSON_MARK('report_views')}`,
  'assessments.e_invoice_notes': `UPDATE assessments SET e_invoice_notes = '["${MARK}-e_invoice_notes"]'`,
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
    for (const theme of THEMES) theme.seed?.(c, s.dataDir)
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

// Spalten, deren Text mit „Daten lesen“ hinausgeht; dazu die der Themen (`THEMES[].texts`)
const FREED = [
  'tenancies.tenant_name', 'tenancies.tenant_number', 'units.name', 'units.floor', 'units.address', 'properties.name', 'properties.address', 'properties.landlord_name',
  'cost_items.description', 'cost_items.category', 'tenancy_parking.label',
]
// Nur in Hinweisen, die nicht jeder Bestand auslöst
const IN_NOTICES = ['fuel_deliveries.label']
const BANK = ['properties.iban', 'tenancies.iban', 'tenancies.email', 'tenancies.phone', 'tenancies.correspondence_address', 'meters.market_location']
const wordOf = (column: string): string => column.replace('.', '-')
// Der Text einer Spalte und die Zeile, aus der er kommt
const wordsIn = (answers: readonly Answer[]) => answers.flatMap((a) => [...a.text.matchAll(new RegExp(`${MARK}-([a-z_]+-[a-z_]+)-(\\d+)`, 'g'))].map((m) => ({ word: m[1] ?? '', row: Number(m[2]), at: a.path })))

for (const fixture of ['0.28.0', '0.28.0+heizung']) {
  test(`Texte: Kontakt- und Bankdaten nur mit Recht, Notizen nie, nichts aus einem anderen Objekt, Bestand der Version ${fixture}`, async () => {
    const s = await startFixture(fixture)
    try {
      const marked = await poison(s)
      const needed = [...FREED, ...BANK.slice(0, 5), 'tenancies.letter_salutation', 'tenancies.notes', 'tenancies.deposit_hold_note', 'units.notes', 'cost_items.note', 'settings.landlord_name', 'settings.iban']
      for (const column of [...needed, ...(fixture.includes('heizung') ? ['heating_plants.name'] : ['meters.name', 'readings.note']), ...THEMES.flatMap((t) => t.marked ?? [])]) assert.ok(marked.has(column), `${column} trägt kein Merkwort`)
      const texts = [...new Set([...FREED, ...THEMES.flatMap((t) => t.texts ?? [])])].map(wordOf)

      const { key } = await createKey(s, { name: 'nur lesen' })
      const plain = await everything(s, key)
      const words = wordsIn(plain)
      assert.deepEqual(words.filter((x) => ![...texts, ...IN_NOTICES.map(wordOf)].includes(x.word)), [], 'Neuer Text: in FREED oder beim Thema eintragen, wenn er hinausgehen soll')
      for (const word of texts) assert.ok(words.some((x) => x.word === word), word)
      assert.ok(plain.some((a) => a.text.includes(`${MARK}-stand`)), 'Text aus einem festgeschriebenen Stand')
      for (const a of plain) if (a.path !== '/openapi.json') assert.doesNotMatch(a.text, /"(?:iban|email|phone|marketLocation|contact|correspondenceAddress)":/, a.path)
      for (const urlPath of ['/api/v1/properties', '/api/v1/unbekannt']) {
        const { headers } = await rawRequest(s.base, { urlPath, headers: bearer(key) })
        assert.ok(!JSON.stringify(headers).includes(MARK))
      }

      const { key: bank } = await createKey(s, { name: 'Bank', permissions: ['read', 'bank'] })
      const more = new Set(wordsIn(await everything(s, bank)).map((x) => x.word))
      assert.deepEqual([...more].filter((x) => ![...texts, ...IN_NOTICES.map(wordOf)].includes(x)).sort(), BANK.map(wordOf).sort())

      // Ein Zugang für das eine Objekt nennt keinen Text aus dem anderen
      const c = await besideServer(s.dataDir)
      const [own, ...others] = c.rows('SELECT id FROM properties ORDER BY rowid').map(([id]) => String(id))
      assert.ok(own !== undefined && others.length > 0)
      const at = `property_id <> '${own}'`
      const foreign = new Map([['properties', `id <> '${own}'`], ['units', at], ['cost_items', at], ['meters', at], ['heating_plants', at], ['tenancies', `unit_id IN (SELECT id FROM units WHERE ${at})`]]
        .map(([table, where]) => [table, new Set(c.rows(`SELECT rowid FROM ${table} WHERE ${where}`).map(([id]) => Number(id)))] as const))
      c.close()
      const { key: one } = await createKey(s, { name: 'ein Objekt', permissions: ['read', 'bank'], properties: [own] })
      const seen = wordsIn(await everything(s, one))
      assert.ok(seen.length > 0 && wordsIn(plain).some((x) => foreign.get(x.word.split('-')[0] ?? '')?.has(x.row)))
      assert.deepEqual(seen.filter((x) => foreign.get(x.word.split('-')[0] ?? '')?.has(x.row)), [])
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

// Stände, wie frühere Versionen sie schrieben: Hier stehen die echten (erfundenen) Angaben des Bestands
for (const fixture of ['0.13.1', '0.19.0+heizung', '0.24.0']) {
  test(`Texte: E-Mail, Telefon und IBAN nur mit Recht, Bestand der Version ${fixture}`, async () => {
    const s = await startFixture(fixture)
    try {
      const c = await besideServer(s.dataDir)
      const values = ['tenancies.email', 'tenancies.phone', 'tenancies.iban', 'properties.iban', 'settings.iban']
        .flatMap((x) => { const [t, col] = x.split('.'); return c.rows(`SELECT DISTINCT ${col} FROM ${t}`).map((r) => r[0]) })
        .filter((v): v is string => typeof v === 'string' && v.length > 3)
      c.close()
      assert.ok(values.length > 0)
      const { key } = await createKey(s)
      const text = (await crawl(s, key, YEARS)).map((a) => a.text).join('\n')
      assert.deepEqual(values.filter((v) => text.includes(v)), [])
      const { key: bank } = await createKey(s, { name: 'Bank', permissions: ['bank'] })
      const all = (await crawl(s, bank, YEARS)).map((a) => a.text).join('\n')
      assert.ok(values.some((v) => all.includes(v)))
    } finally {
      await s.stop()
    }
  })
}
