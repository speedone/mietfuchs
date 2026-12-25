// Ein Datum, das es nicht gibt, kommt durch keine Eingabe, und ein schon gespeichertes hält nichts auf (#1363).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { getTableConfig, SQLiteSyncDialect, SQLiteTable, type SQLiteColumn } from 'drizzle-orm/sqlite-core'
import * as schema from '../src/db/schema.ts'
import { connect } from '../src/db/client.ts'
import { databaseFile } from '../src/db/open.ts'
import { ANY_TEXT, DAY_COLUMNS, impossibleDays, MONTHS } from '../src/db/calendarDays.ts'
import { impossibleDaysIn, isDayField } from '../src/dayGuard.ts'
import { ROUTE_SENTENCES } from '../src/journalRoutes.ts'
import { toExtraction } from '../src/extract.ts'
import { isCalendarDay } from '../../shared/calendarDay.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { usageChangesOf } from '../../shared/unitUsage.ts'
import type { BackupStatus, Tenancy, Unit } from '../../shared/types.ts'
import { restore, startServer, startServerIn, waitForExit, type Server } from '../testing/api.ts'

const BAD = '2025-02-30'

// Spalten, deren Name nach einem Tag klingt, die aber einen Monat, einen Zeitpunkt des Servers oder einen von ihm selbst gebildeten Tag tragen.
const NOT_ENTERED = new Set([
  'ai_slots.consent_date', 'api_sendings.at', 'assessments.created_at', 'bank_accounts.rental_confirmed_at', 'bank_imports.imported_at', 'change_groups.at',
  'closed_heating_settlement_history.closed_at', 'closed_heating_settlement_history.reopened_at', 'closed_heating_settlements.closed_at',
  'closed_settlement_history.closed_at', 'closed_settlement_history.reopened_at', 'closed_settlements.closed_at',
  'document_folders.created_at', 'documents.created_at', 'documents.locked_until', 'fetched_documents.fetched_at', 'issued_invoices.issued_at', 'issued_invoices.locked_until',
  'installment_plans.created_on', 'law_overrides.entered_at', 'rent_increase_rounds.created_on', 'supplementary_settlements.created_at', 'uploads.uploaded_at',
])
// Monate, deren Form die Datenbank prüft; eine Spalte ohne diese Prüfung gehört in DAY_COLUMNS und MONTHS (db/calendarDays.ts)
const CHECKED_MONTHS = new Set([
  'base_rents.index_month', 'degree_day_values.month', 'equipment_duty_settings.last_due_month', 'heating_monthly_info.month', 'heating_period_changes.from_month', 'heating_prepayment_overrides.from_month',
  'heating_prepayment_overrides.to_month', 'heating_separate_spans.from_month', 'installment_plan_months.month', 'payments.designated_month', 'period_changes.from_month', 'tenancy_letter_adjustments.from_month',
  'tenancy_letter_taken_steps.from_month', 'heating_prepayments.from', 'parking_rents.from', 'rent_increases.effective_from',
  'tenancy_caretaker_fees.from', 'tenancy_caretaker_tasks.from', 'tenancy_caretaker_tasks.until', 'tenancy_direct_charges.from', 'tenancy_prepayment_invoiced.from', 'tenancy_vat.from',
  'unit_local_rents.from', 'unit_vacancy_rents.from',
])
const NAMED = /(^|_)(date|on|from|to|until|since|start|end|at|day|month|override|use|for)$/
const dayColumns = (): { key: string; property: string }[] => Object.values(schema).flatMap((t) => {
  if (!(t instanceof SQLiteTable)) return []
  const { name } = getTableConfig(t)
  return Object.entries(t as unknown as Record<string, SQLiteColumn>).flatMap(([property, c]) =>
    (typeof c?.getSQLType === 'function' && c.getSQLType() === 'text' && !c.enumValues?.length && NAMED.test(c.name) ? [{ key: `${name}.${c.name}`, property }] : []))
})

test('jede Spalte mit einem eingegebenen Tag ist bekannt und jedes Feld dazu geprüft', () => {
  const listed = Object.entries(DAY_COLUMNS).flatMap(([t, { columns }]) => Object.keys(columns).map((c) => `${t}.${c}`))
  const inSchema = dayColumns()
  assert.ok(inSchema.length > 90, `nur ${inSchema.length} Spalten gefunden`)
  assert.deepEqual(inSchema.map((c) => c.key).filter((k) => !NOT_ENTERED.has(k) && !CHECKED_MONTHS.has(k)).sort(), listed.sort(), 'neue Spalte mit einem Tag: in DAY_COLUMNS (db/calendarDays.ts) eintragen')
  assert.deepEqual(inSchema.filter((c) => !NOT_ENTERED.has(c.key) && !isDayField(c.property)).map((c) => c.property), [], 'Feldname in dayGuard.ts unbekannt')
})

// Ohne Prüfung der Form in der Datenbank kann in der Spalte jeder Text stehen (#1374): Dann muss die Liste in den Einstellungen ihn nennen.
test('jede Tagesspalte ohne Prüfung der Form steht in ANY_TEXT', () => {
  const free = Object.values(schema).flatMap((t) => {
    if (!(t instanceof SQLiteTable)) return []
    const { name, checks } = getTableConfig(t)
    const conditions = checks.map((c) => new SQLiteSyncDialect().sqlToQuery(c.value).sql).join('\n')
    // Prüft die Datenbank eine Form, dann die eines Tages: Ein Monat unter den Tagen fiele beim Lesen als unlesbar weg
    for (const c of [...CHECKED_MONTHS].flatMap((k) => (k.startsWith(`${name}.`) ? [k.slice(name.length + 1)] : []))) {
      assert.ok(conditions.includes(`"${c}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'`), `${name}.${c}: Die Datenbank prüft den Monat nicht, also in DAY_COLUMNS und MONTHS eintragen`)
    }
    const columns = Object.keys(DAY_COLUMNS[name]?.columns ?? {})
    for (const c of columns.filter((x) => conditions.includes(`"${x}" GLOB`))) assert.ok([`-[0-9][0-9]-[0-9][0-9]'`, `-01-01'`].some((end) => conditions.includes(`"${c}" GLOB '[0-9][0-9][0-9][0-9]${end}`)), `${name}.${c} trägt keinen Tag`)
    return columns.filter((c) => !conditions.includes(`"${c}" GLOB`)).map((c) => `${name}.${c}`)
  })
  assert.deepEqual(free.sort(), [...ANY_TEXT].sort())
  assert.deepEqual([...MONTHS].filter((k) => !ANY_TEXT.has(k)), [])
})

test('eine einzige Prüfung für Kalendertage im Code: isDay aus shared/time', () => {
  const root = path.resolve(import.meta.dirname, '../..')
  const own = ['server/src', 'shared', 'client/src'].flatMap((dir) => fs.readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' })
    .map((f) => path.join(dir, f).replaceAll('\\', '/')).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|^shared\/time\/|^server\/src\/legacy\//.test(f)))
    .filter((f) => /toISOString\(\)\.slice\(0, 10\) [!=]==|getUTCDate\(\) [!=]==/.test(fs.readFileSync(path.join(root, f), 'utf8')))
  assert.deepEqual(own, [], 'isDay aus shared/time/day.ts nehmen')
})

test('impossibleDaysIn: Tage in jeder Tiefe, kein Text und keine Nummer', () => {
  assert.deepEqual(impossibleDaysIn({ start: BAD, personHistory: [{ from: '2025-13-01', persons: 1 }], end: '2024-02-29', note: BAD, meterNumber: '1234-56-78', from: '2025-02' }).map((d) => [d.day, d.field, d.list]), [[BAD, 'start', ''], ['2025-13-01', 'from', 'personHistory']])
  for (const [v, ok] of [['2024-02-29', true], ['2025-02-29', false], ['2025-13-01', false], ['2025-1-1', false], [null, false], ['', false]] as const) assert.equal(isCalendarDay(v), ok, String(v))
  assert.deepEqual(usageChangesOf({ usageChanges: [{ from: '2025-13-01', usage: 'eigen' }] }), [])
  assert.deepEqual([toExtraction({ invoiceDate: BAD, periodStart: '2025-01-01' })].map((x) => [x.invoiceDate, x.periodStart]), [[undefined, '2025-01-01']])
})

test('Schnittstelle: jede schreibende Route und jedes Datumsfeld lehnt einen Tag ab, den es nicht gibt', async () => {
  const s = await startServer()
  try {
    const send = async (method: string, route: string, body: unknown): Promise<string> => {
      const res = await fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      return `${res.status} ${await res.text()}`
    }
    let routes = 0
    for (const key of Object.keys(ROUTE_SENTENCES)) {
      const [method = '', route = ''] = key.split(' ')
      if (!['POST', 'PUT'].includes(method) || route.startsWith('/api/v1/')) continue
      routes++
      assert.match(await send(method, route.replace(/:\w+/g, 'x'), { date: BAD }), /^400 .*30\.02\.2025 ist kein Datum/, key)
    }
    assert.ok(routes > 100, `nur ${routes} Routen`)
    for (const { key, property } of dayColumns()) if (!NOT_ENTERED.has(key)) assert.match(await send('POST', '/api/tenancies', { list: [{ [property]: BAD }] }), /^400 .*30\.02\.2025/, key)
    assert.match(await send('POST', '/api/tenancies', { start: '2025-13-01' }), /^400 .*Einzug: Der 01\.13\.2025 ist kein Datum/)
    // Ein Monat, den es nicht gibt (#1374)
    assert.match(await send('POST', '/api/tenancies', { heatingPrepayments: [{ from: '2025-13' }] }), /^400 .*Der 13\.2025 ist kein Monat/)
    // Der Tag im Pfad
    assert.match(await send('PUT', `/api/units/x/interim-gaps/${BAD}`, { status: 'notDone' }), /^400 .*kein Datum/)
  } finally { s.stop() }
})

test('ein schon gespeicherter Tag: Mietfuchs läuft, nennt ihn, und nach dem Berichtigen ist der Hinweis weg; ein Backup damit geht', async () => {
  const s = await startServer()
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
  const t = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Muster', persons: 2, start: '2025-02-28' }) })
  s.child.kill()
  await waitForExit(s.child)
  const db = await connect(databaseFile(s.dataDir))
  db.exec(`UPDATE tenancies SET start = '${BAD}'`)
  db.close()
  const again: Server = await startServerIn(s.dataDir)
  const other = await startServer()
  try {
    const status = (x: Server) => x.api<BackupStatus>('/api/backup/status?files=1')
    const item = { day: BAD, field: 'Einzug', subject: 'Mietverhältnis „Muster“', page: 'Stammdaten' }
    assert.deepEqual((await status(again)).days, { count: 1, items: [item] })
    const codes = async (): Promise<string[]> => (await again.api<{ notices: { code: string }[] }>('/api/settlement/2025')).notices.map((n) => n.code).filter((c) => c.startsWith('stock.'))
    assert.deepEqual(await codes(), ['stock.day-read'])
    // Unverändert mitgeschickt hält er das Speichern nicht auf
    const saved = await again.api<Tenancy>(`/api/tenancies/${t.id}`, { method: 'PUT', body: JSON.stringify({ ...t, start: BAD, phone: '0123' }) })
    assert.equal(saved.phone, '0123')

    const backup = Buffer.from(await (await fetch(`${again.base}/api/backup`)).arrayBuffer())
    const restored = await restore(other, backup)
    assert.equal(restored.status, 200, JSON.stringify(restored.body))
    assert.match(String((restored.body as { notes?: string[] }).notes), /Ein Datum im Backup stimmt nicht: Mietverhältnis „Muster“, Einzug: 30\.02\.2025 \(Seite „Stammdaten“\)/)
    assert.equal((await status(other)).days?.count, 1)

    await other.api(`/api/tenancies/${t.id}`, { method: 'PUT', body: JSON.stringify({ start: '2025-02-28' }) })
    assert.equal((await status(other)).days, undefined)

    // Ein krumm geschriebener Einzug aus altem Bestand: gerechnet wird mit dem Tag, genannt wird er wörtlich
    const old = await connect(databaseFile(again.dataDir))
    old.exec(`UPDATE tenancies SET start = '2020-1-5'`)
    old.close()
    assert.deepEqual((await status(again)).days, { count: 1, items: [{ ...item, day: '2020-1-5' }] })
  } finally { again.stop(); other.stop() }
})

test('ein altes Backup mit db.json und einem solchen Datum wird übernommen, mit Hinweis', async () => {
  const s = await startServer()
  try {
    const db = {
      settings: {}, units: [{ id: 'u1', name: 'EG', areaM2: 80, participates: true }], costItems: [], meters: [], readings: [],
      tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Muster', persons: 1, start: BAD, end: null, prepayments: [{ from: '2025-03', monthlyCents: 10000 }] }],
      payments: [{ id: 'p1', tenancyId: 't1', date: '2025-04-31', amountCents: 5000 }],
    }
    const { default: AdmZip } = await import('adm-zip')
    const zip = new AdmZip()
    zip.addFile('db.json', Buffer.from(JSON.stringify(db)))
    const restored = await restore(s, zip.toBuffer())
    assert.equal(restored.status, 200, JSON.stringify(restored.body))
    assert.match(String((restored.body as { notes?: string[] }).notes), /3 Daten im Backup stimmen nicht: .*30\.02\.2025.*31\.04\.2025/)
  } finally { s.stop() }
})

test('Personenstaffel: nur Tage, die es gibt; ein gespeicherter krummer gilt nur für dasselbe Feld desselben Eintrags', async () => {
  const s = await startServer()
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
  const send = async (x: Server, method: string, route: string, body: unknown): Promise<string> => {
    const res = await fetch(`${x.base}${route}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return `${res.status} ${await res.text()}`
  }
  const tenancy = (tenantName: string, start: string, from: string) => ({ unitId: unit.id, tenantName, persons: 2, start, end: null, personHistory: [{ from, persons: 2 }] })
  for (const from of ['', BAD, 'unbekannt', '2025-2-30', null]) assert.match(await send(s, 'POST', '/api/tenancies', tenancy('X', '2020-01-01', from as string)), /^400 .*(fehlt|kein Datum)/, String(from))
  const a = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ ...tenancy('A', '2020-01-01', '2020-01-01'), end: '2022-12-31' }) })
  const b = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify(tenancy('B', '2023-01-01', '2023-01-01')) })
  s.child.kill()
  await waitForExit(s.child)
  const db = await connect(databaseFile(s.dataDir))
  db.exec(`UPDATE tenancies SET contract_date = '${BAD}' WHERE id = '${a.id}'`)
  db.exec(`UPDATE person_history SET "from" = 'Sommer' WHERE tenancy_id = '${a.id}'`)
  db.close()
  const again = await startServerIn(s.dataDir)
  try {
    const put = (id: string, body: unknown) => send(again, 'PUT', `/api/tenancies/${id}`, body)
    // Dasselbe Feld desselben Eintrags hält das Speichern nicht auf
    assert.match(await put(a.id, { contractDate: BAD, personHistory: [{ from: 'Sommer', persons: 2 }], phone: '1' }), /^200/)
    // Ein anderes Feld, ein anderer Eintrag, eine andere Liste
    assert.match(await put(a.id, { returnedOn: BAD }), /^400 .*30\.02\.2025/)
    assert.match(await put(a.id, { personHistory: [{ from: BAD, persons: 2 }] }), /^400 .*30\.02\.2025/)
    assert.match(await put(b.id, { contractDate: BAD }), /^400 .*30\.02\.2025/)
    assert.match(await put(b.id, { personHistory: [{ from: 'Sommer', persons: 2 }] }), /^400 .*Personenzahl/)
    assert.match(await send(again, 'POST', '/api/tenancies', { ...tenancy('C', '2020-01-01', '2020-01-01'), contractDate: BAD }), /^400 .*30\.02\.2025/)
  } finally { again.stop() }
})

test('Geldstaffeln: nur Monate, die es gibt; ein gespeicherter krummer darf unverändert mitkommen und wird genannt (#1374)', async () => {
  const s = await startServer()
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
  const send = async (x: Server, method: string, route: string, body: unknown): Promise<string> => {
    const res = await fetch(`${x.base}${route}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return `${res.status} ${await res.text()}`
  }
  const base = { unitId: unit.id, tenantName: 'Muster', persons: 2, start: '2020-01-01', end: null }
  for (const list of ['prepayments', 'heatingPrepayments', 'flatRates', 'baseRents']) {
    for (const from of ['', '2025-7', '2025-13', '2025-07-01', 'unbekannt', null]) assert.match(await send(s, 'POST', '/api/tenancies', { ...base, [list]: [{ from, monthlyCents: 100 }] }), /^400 .*Monat/, `${list} ${from}`)
  }
  const steps = (from: string) => [{ from: '2020-01', monthlyCents: 10000 }, { from, monthlyCents: 20000 }]
  const t = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ ...base, prepayments: steps('2025-07'), baseRents: steps('2025-07') }) })
  s.child.kill()
  await waitForExit(s.child)
  const db = await connect(databaseFile(s.dataDir))
  db.exec(`UPDATE prepayments SET "from" = '2025-7' WHERE "from" = '2025-07'`)
  db.exec(`UPDATE properties SET rent_elsewhere_from = '2027-1'`)
  db.close()
  const again = await startServerIn(s.dataDir)
  try {
    const result = await again.api<{ statements: { prepaymentCents: number }[]; notices: { code: string }[] }>('/api/settlement/2025')
    assert.equal(result.statements[0]?.prepaymentCents, 180000)
    assert.deepEqual(result.notices.map((n) => n.code).filter((c) => c.startsWith('stock.')), ['stock.day-read', 'stock.day-read'])
    const days = async () => (await again.api<BackupStatus>('/api/backup/status?files=1')).days?.items
    assert.deepEqual((await days())?.map((d) => [d.field, d.day]), [['Vorauszahlung gültig ab', '2025-7'], ['Mieteinzug in einem anderen Programm ab', '2027-1']])
    // Das Objekt trägt nach außen den gelesenen Monat, und eine andere Angabe zu speichern ändert den gespeicherten nicht
    const [property] = await again.api<{ id: string; rentElsewhereFrom?: string }[]>('/api/properties')
    assert.equal(property?.rentElsewhereFrom, '2027-01')
    assert.match(await send(again, 'PUT', `/api/properties/${property?.id}`, { address: 'Musterweg 1' }), /^200/)
    assert.equal((await days())?.length, 2)
    assert.match(await send(again, 'PUT', `/api/tenancies/${t.id}`, { prepayments: steps('2025-7'), phone: '1' }), /^200/)
    assert.match(await send(again, 'PUT', `/api/tenancies/${t.id}`, { baseRents: steps('2025-7') }), /^400 .*Kaltmiete/)
    assert.match(await send(again, 'PUT', `/api/tenancies/${t.id}`, { prepayments: steps('2025-07') }), /^200/)
    assert.equal((await days())?.length, 1)
  } finally { again.stop() }
})

// Jede Spalte ohne Prüfung der Form krumm (#1374): Nichts bricht ab, die Liste in den Einstellungen nennt jeden Wert, und die
// Auswertungen ohne Schnappschuss rechnen wie mit dem richtigen Tag.
test('krumme Tage im ganzen Bestand: jede Übersicht antwortet, mit denselben Zahlen wie beim richtigen Tag', async () => {
  const s = await startServer()
  const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
  const [property] = await s.api<{ id: string }[]>('/api/properties')
  const unit = await post<Unit>('/api/units', { name: 'EG', areaM2: 80, participates: true })
  await post('/api/tenancies', { unitId: unit.id, tenantName: 'Alt', persons: 1, start: '2024-01-01', end: '2025-03-31', returnedOn: '2025-03-31', baseRents: [{ from: '2024-01', monthlyCents: 50000 }] })
  const t = await post<Tenancy>('/api/tenancies', { unitId: unit.id, tenantName: 'Muster', persons: 2, start: '2025-07-01', end: null, baseRents: [{ from: '2025-07', monthlyCents: 50000 }] })
  await post('/api/costItems', { period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 36500, key: 'area' })
  const m = await post<{ id: string }>('/api/meters', { unitId: unit.id, type: 'kaltwasser', name: 'KW', installedOn: '2024-05-01' })
  for (const [date, value] of [['2024-12-31', 0], ['2025-06-30', 5], ['2025-12-31', 9]] as const) await post('/api/readings', { meterId: m.id, date, value })
  await post('/api/payments', { tenancyId: t.id, date: '2025-07-03', amountCents: 50000 })
  await post(`/api/settlement/2024/close`, {})
  s.child.kill()
  await waitForExit(s.child)
  const edit = async (...lines: string[]): Promise<void> => {
    const db = await connect(databaseFile(s.dataDir))
    for (const line of lines) db.exec(line)
    db.close()
  }
  const ROUTES = ['settlement/2025', 'settlement/2024', 'settlement-overview', 'settlement/2025/letters', 'settlement/2024/objections', 'result-history', 'consumption/2025', 'unit-consumption/2025', 'rentledger/2025', 'rentledger/2024', `rentledger/2025/statement/${t.id}`,
    'vacancy/2025', 'installment-plans', 'installment-plans/options', 'settlement-claims', 'taxreport/2025', 'tax/overview?year=2025', 'costs-by-unit?year=2025', 'cost-per-area', 'maintenance-history', 'tenant-claims', 'small-repairs', 'waste-report?year=2025', 'rent-history', 'property-return?year=2025',
    `properties/${property?.id}/archive-check`, `properties/${property?.id}/removal`, `units/${unit.id}/dependents`, `tenancies/${t.id}/dependents`, `tenancies/${t.id}/rent-increases`, 'rent-increase-overview', 'rent-increases', 'archive', 'archive/discardable', 'duties', 'upcoming', 'search?q=Muster',
    'item-financing', 'deposit-entries', 'deposit-entries/statements', 'bank/tenancies', 'letters/tenant-names', 'equipment', 'loans', 'receipts/tax/2025', 'backup/status?files=1', 'properties', 'units', 'tenancies', 'meters', 'readings', 'payments', 'costItems'].map((r) => `/api/${r}`)
  const answers = async (x: Server): Promise<Map<string, { status: number; body: unknown }>> => new Map(await Promise.all(ROUTES.map(async (r) => {
    const res = await fetch(`${x.base}${r}`)
    return [r, { status: res.status, body: await res.json().catch(() => null) as unknown }] as const
  })))
  const COMPARED = ['vacancy/2025', 'rentledger/2025', 'consumption/2025', 'unit-consumption/2025', 'taxreport/2025', 'tax/overview?year=2025', 'costs-by-unit?year=2025', 'waste-report?year=2025', 'rent-history', 'result-history', 'property-return?year=2025', 'archive/discardable'].map((r) => `/api/${r}`)
  await edit(`UPDATE properties SET archived_on = '2025-09-30', sale_contract_on = '2025-08-01'`, `UPDATE closed_settlements SET sent_at = '2025-02-01'`)
  let x = await startServerIn(s.dataDir)
  const right = await answers(x)
  x.child.kill()
  await waitForExit(x.child)
  assert.equal(property === undefined, false)
  await edit(`UPDATE properties SET archived_on = '2025-9-30', sale_contract_on = '2025-8-1'`, `UPDATE closed_settlements SET sent_at = '2025-2-1'`, `UPDATE tenancies SET start = '2025-7-1', "end" = '' WHERE tenant_name = 'Muster'`,
    `UPDATE tenancies SET "end" = '2025-3-31', returned_on = '2025-3-31' WHERE tenant_name = 'Alt'`, `UPDATE meters SET installed_on = '2024-5-1'`, `UPDATE readings SET date = '2025-6-30', interim_for = '2025-6-30' WHERE date = '2025-06-30'`, `UPDATE payments SET date = '2025-7-3'`)
  x = await startServerIn(s.dataDir)
  try {
    const found = await answers(x)
    for (const [route, { status }] of right) assert.equal(found.get(route)?.status, status, `${route}: ${JSON.stringify(found.get(route)?.body)?.slice(0, 300)}`)
    for (const route of COMPARED) assert.deepEqual(found.get(route), right.get(route), route)
    const notices = (route: string) => (found.get(route)?.body as { notices: { code: string; text: string }[] }).notices.filter((n) => n.code.startsWith('stock.')).map((n) => n.text.split(':')[0])
    assert.deepEqual(notices('/api/settlement/2025').sort(), ['Abgeschlossene Abrechnung, Versanddatum', 'Mietverhältnis „Alt“, Auszug', 'Mietverhältnis „Alt“, Rückgabe der Wohnung', 'Mietverhältnis „Muster“, Einzug', 'Mietverhältnis „Muster“, Zahlung über 500,00 €',
      'Objekt, Archiviert zum', 'Objekt, Kaufvertrag des Verkaufs', 'Zähler „KW“, Ablesung mit Stand 5', 'Zähler „KW“, Ablesung zum Mieterwechsel mit Stand 5', 'Zähler „KW“, Einbau'].sort())
    const db = await connect(databaseFile(s.dataDir))
    const listed = await impossibleDays(db.db)
    db.close()
    assert.deepEqual(listed.map((d) => d.field).sort(), ['Ablesung', 'Ablesung zum Mieterwechsel', 'Archiviert zum', 'Auszug', 'Einbau', 'Einzug', 'Kaufvertrag des Verkaufs', 'Rückgabe der Wohnung', 'Versanddatum', 'Zahlung'])
    assert.equal((found.get('/api/backup/status?files=1')?.body as BackupStatus).days?.count, listed.length)
    // Die Formulare zeigen den gespeicherten Wert
    assert.equal((found.get('/api/tenancies')?.body as Tenancy[]).find((y) => y.id === t.id)?.start, '2025-7-1')
  } finally { x.stop() }
})
