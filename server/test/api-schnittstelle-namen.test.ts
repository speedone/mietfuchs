// Ohne das Recht auf Namen und Kontaktdaten verlässt kein Name, keine Anschrift, keine IBAN und kein Freitext Mietfuchs
// (#1244). Der Bestand trägt dafür in **jeder** Textspalte, die Freitext aufnimmt, ein eindeutiges Merkwort: Ausgenommen ist
// nur, was in `STRUCTURAL` steht. Eine neue Textspalte ist damit von selbst dabei.
import { ACTIONS } from '../src/api/handlers.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { besideServer, rawRequest, type Server } from '../testing/api.ts'
import { bearer, call, crawl, createKey, startFixture, type Answer } from '../testing/apiV1.ts'

const YEARS = [2022, 2023, 2024, 2025, 2026]
const MARK = 'Merkwort'
// Kennungen, Tage, Auswahlwerte und Dateinamen im Belegordner; mit einem Merkwort läse Mietfuchs den Bestand nicht mehr
const STRUCTURAL = /(^|_)(id|on|date|at|for|from|to|start|end|period|sha256|mime_type|file|reason|method|component|with|rate|later|dismissed)$|^(ai_|ollama_|open_with|labor_|preset$|url$|model$|consent_|generated_ref|service_|climate_|info_|consumer_|state$)/
const SKIPPED_TABLES = /^(__|sqlite_|change_|closed_|ai_slots)/

// Freitext im festgeschriebenen Stand: jedes Blatt unter diesen Feldern
const FROZEN_TEXT = new Set(['tenantName', 'unitName', 'description', 'text', 'finding', 'todo', 'name', 'prepaymentNote', 'parkingLabel'])
function poisonStand(value: unknown, inText = false): unknown {
  if (typeof value === 'string') return inText ? `${MARK}-stand ${value}` : value
  if (Array.isArray(value)) return value.map((x) => poisonStand(x, inText))
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, poisonStand(v, inText || FROZEN_TEXT.has(k) || k === 'letters' || k === 'warnings')]))
}

async function poison(s: Server): Promise<{ marked: string[], refused: string[] }> {
  const c = await besideServer(s.dataDir)
  const marked: string[] = []
  const refused: string[] = []
  const quote = (x: string) => `"${x}"`
  try {
    for (const [table] of c.rows("SELECT name FROM sqlite_master WHERE type = 'table'")) {
      if (typeof table !== 'string' || SKIPPED_TABLES.test(table) || c.rows(`SELECT 1 FROM ${quote(table)} LIMIT 1`).length === 0) continue
      for (const [, column, type] of c.rows(`PRAGMA table_info(${quote(table)})`)) {
        if (typeof column !== 'string' || !/TEXT/i.test(String(type)) || STRUCTURAL.test(column)) continue
        // Die Kostenart steuert die Berechnung: ein Merkwort nur an einer Position
        const where = column === 'category' ? ` WHERE rowid = (SELECT max(rowid) FROM ${quote(table)} WHERE category = 'Grundsteuer')` : ''
        try {
          c.exec(`UPDATE ${quote(table)} SET ${quote(column)} = '${MARK}-${table}-${column}-' || rowid${where}`)
          marked.push(`${table}.${column}`)
        } catch {
          // eine Auswahl mit festen Werten (CHECK)
          refused.push(`${table}.${column}`)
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
  return { marked, refused }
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
      const { marked, refused } = await poison(s)
      const needed = ['tenancies.tenant_name', 'tenancies.email', 'tenancies.phone', 'tenancies.correspondence_address', 'tenancies.letter_salutation', 'tenancies.iban', 'tenancies.notes', 'tenancies.tenant_number', 'tenancies.deposit_hold_note',
        'units.name', 'units.floor', 'units.address', 'units.notes', 'properties.name', 'properties.address', 'properties.landlord_name', 'properties.iban', 'cost_items.description', 'cost_items.vendor', 'cost_items.note', 'cost_items.category', 'settings.landlord_name', 'settings.iban']
      for (const column of [...needed, ...(fixture.includes('heizung') ? ['heating_plants.name'] : ['meters.name', 'readings.note'])]) assert.ok(marked.includes(column), `${column} trägt kein Merkwort (abgelehnt: ${refused.join(', ')})`)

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
      const withNames = (await everything(s, named)).map((a) => a.text).join('\n')
      for (const word of ['tenancies-tenant_name', 'tenancies-email', 'tenancies-phone', 'tenancies-correspondence_address', 'units-name', 'units-floor', 'properties-name', 'properties-address', 'cost_items-description', 'stand']) assert.ok(withNames.includes(`${MARK}-${word}`), word)
      assert.ok(!/iban/i.test(withNames.replaceAll(/"description":"[^"]*nur mit dem Recht[^"]*"/g, '').replaceAll(/"iban":\{/g, '')), 'keine IBAN')
      for (const word of ['notes', 'hold_note', 'vendor', '_note-']) assert.ok(!withNames.includes(word), word)

      // Bankdaten sind für sich zu vergeben und bringen keine Namen mit
      const { key: bank } = await createKey(s, { name: 'Bank', permissions: ['read', 'bank'] })
      const words = new Set((await everything(s, bank)).flatMap((a) => [...a.text.matchAll(new RegExp(`${MARK}-([a-z_]+-[a-z_]+)`, 'g'))].map((m) => m[1])))
      assert.deepEqual([...words].sort(), ['properties-iban', 'tenancies-iban'])
    } finally {
      await s.stop()
    }
  })
}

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
