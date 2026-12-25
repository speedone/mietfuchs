// Ein Datum, das es nicht gibt, kommt durch keine Eingabe, und ein schon gespeichertes hält nichts auf (#1363).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getTableConfig, SQLiteTable, type SQLiteColumn } from 'drizzle-orm/sqlite-core'
import * as schema from '../src/db/schema.ts'
import { connect } from '../src/db/client.ts'
import { databaseFile } from '../src/db/open.ts'
import { DAY_COLUMNS } from '../src/db/calendarDays.ts'
import { impossibleDaysIn, isDayField } from '../src/dayGuard.ts'
import { ROUTE_SENTENCES } from '../src/journalRoutes.ts'
import { toExtraction } from '../src/extract.ts'
import { isCalendarDay } from '../../shared/calendarDay.ts'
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
  // Monate
  'base_rents.from', 'flat_rates.from', 'heating_prepayments.from', 'parking_rents.from', 'prepayments.from', 'properties.rent_elsewhere_from', 'rent_increases.effective_from',
  'tenancy_caretaker_fees.from', 'tenancy_caretaker_tasks.from', 'tenancy_caretaker_tasks.until', 'tenancy_direct_charges.from', 'tenancy_prepayment_invoiced.from',
  'unit_local_rents.from', 'unit_vacancy_rents.from',
])
const NAMED = /(^|_)(date|on|from|to|until|since|start|end|at|day|override|use|for)$/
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
  assert.deepEqual(inSchema.map((c) => c.key).filter((k) => !NOT_ENTERED.has(k)).sort(), listed.sort(), 'neue Spalte mit einem Tag: in DAY_COLUMNS (db/calendarDays.ts) eintragen')
  assert.deepEqual(inSchema.filter((c) => !NOT_ENTERED.has(c.key) && !isDayField(c.property)).map((c) => c.property), [], 'Feldname in dayGuard.ts unbekannt')
})

test('impossibleDaysIn: Tage in jeder Tiefe, kein Text und keine Nummer', () => {
  assert.deepEqual(impossibleDaysIn({ start: BAD, personHistory: [{ from: '2025-13-01', persons: 1 }], end: '2024-02-29', note: BAD, meterNumber: '1234-56-78', from: '2025-02' }), [{ day: BAD, field: 'start' }, { day: '2025-13-01', field: 'from' }])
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
