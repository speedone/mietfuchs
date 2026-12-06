// Art der Einheit über die Routen (Umsatzsteuer Stufe 1, Plan Task S1-1.2): speichern, lesen, Staffel ab Tag, Rücksprung,
// Backup, und ein Bestand aus der Zeit vor der Spalte. Ohne Wahl fehlt das Feld (`null` heißt nicht gewählt).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Settlement, Tenancy, Unit } from '../../shared/types.ts'
import { errorFrom, restore, startServer, type Server } from '../testing/api.ts'
import { journalOf, revert } from '../testing/revert.ts'
import { finishChain, migrateUpTo } from '../testing/migrateUpTo.ts'
import { loadMigrations } from '../src/db/client.ts'
import { readStock } from '../src/db/read.ts'
import { openDatabase } from '../src/db/open.ts'

const json = (body: unknown) => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const put = (s: Server, route: string, body: unknown) => fetch(`${s.base}${route}`, { method: 'PUT', ...json(body) })
const unit = (s: Server, name: string, extra: object = {}) => s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name, areaM2: 20, participates: true, ...extra }) })
const listed = async (s: Server, id: string): Promise<Unit> => (await s.api<Unit[]>('/api/units')).find((u) => u.id === id) ?? assert.fail(`Einheit ${id} fehlt`)

test('Art: neue Einheit ohne Wahl ist null, das Feld fehlt', async () => {
  const s = await startServer()
  try {
    const u = await unit(s, 'Garage 1', { areaM2: 0 })
    assert.equal(u.kind, undefined)
    assert.equal((await listed(s, u.id)).kind, undefined)
    assert.equal((await listed(s, u.id)).kindChanges, undefined)
  } finally { s.stop() }
})

test('Art: PUT mit Gewerbe speichert, GET liefert es, null setzt zurück', async () => {
  const s = await startServer()
  try {
    const u = await unit(s, 'Laden')
    const saved = await s.api<Unit>(`/api/units/${u.id}`, { method: 'PUT', body: JSON.stringify({ kind: 'gewerbe' }) })
    assert.equal(saved.kind, 'gewerbe')
    assert.equal((await listed(s, u.id)).kind, 'gewerbe')
    // Ein Teilrumpf ohne `kind` lässt die Art stehen.
    await s.api<Unit>(`/api/units/${u.id}`, { method: 'PUT', body: JSON.stringify({ name: 'Laden EG' }) })
    assert.equal((await listed(s, u.id)).kind, 'gewerbe')
    await s.api<Unit>(`/api/units/${u.id}`, { method: 'PUT', body: JSON.stringify({ kind: null }) })
    assert.equal((await listed(s, u.id)).kind, undefined)
  } finally { s.stop() }
})

test('Art: Umbau ab Tag als Staffel, am selben Tag der letzte', async () => {
  const s = await startServer()
  try {
    const u = await unit(s, 'EG', { kind: 'gewerbe', kindChanges: [{ from: '2026-09-01', kind: 'lager' }, { from: '2026-09-01', kind: 'wohnung' }] })
    assert.deepEqual((await listed(s, u.id)).kindChanges, [{ from: '2026-09-01', kind: 'wohnung' }])
    await s.api<Unit>(`/api/units/${u.id}`, { method: 'PUT', body: JSON.stringify({ kindChanges: null }) })
    assert.equal((await listed(s, u.id)).kindChanges, undefined)
  } finally { s.stop() }
})

test('Art: unbekannter Wert ist eine 400 mit Satz, nichts gespeichert', async () => {
  const s = await startServer()
  try {
    const u = await unit(s, 'EG', { kind: 'wohnung' })
    const r = await put(s, `/api/units/${u.id}`, { kind: 'buero' })
    assert.equal(r.status, 400)
    assert.match(await errorFrom(r), /Art der Einheit/)
    const r2 = await put(s, `/api/units/${u.id}`, { kindChanges: [{ from: 'morgen', kind: 'gewerbe' }] })
    assert.equal(r2.status, 400)
    assert.match(await errorFrom(r2), /Wechsel der Art/)
    assert.equal((await listed(s, u.id)).kind, 'wohnung')
  } finally { s.stop() }
})

test('Art: Rücksprung im Verlauf entfernt sie, Backup bringt sie zurück', async () => {
  const s = await startServer()
  try {
    const u = await unit(s, 'Laden')
    await s.api<Unit>(`/api/units/${u.id}`, { method: 'PUT', body: JSON.stringify({ kind: 'gewerbe', kindChanges: [{ from: '2027-01-01', kind: 'wohnung' }] }) })
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const [entry] = await journalOf(s, '?limit=1')
    assert.ok(entry, 'ein Eintrag im Verlauf')
    await revert(s, entry.id)
    assert.equal((await listed(s, u.id)).kind, undefined)
    assert.equal((await listed(s, u.id)).kindChanges, undefined)
    await restore(s, zip)
    assert.equal((await listed(s, u.id)).kind, 'gewerbe')
    assert.deepEqual((await listed(s, u.id)).kindChanges, [{ from: '2027-01-01', kind: 'wohnung' }])
  } finally { s.stop() }
})

test('Art: ein Bestand aus der Zeit vor der Spalte liest sich ohne Art', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-art-'))
  try {
    const c = await migrateUpTo(dir, '0126_einheit_art')
    try {
      c.exec(`INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('g', 'objekt-1', 'Garage 1', 0, 1)`)
      // Der Schritt der Art und alle späteren (die Zahl wächst mit jeder neuen Migration).
      const migrations = await loadMigrations()
      const at = migrations.findIndex((m) => m.tag === '0126_einheit_art')
      if (at < 0) assert.fail('Schritt 0126_einheit_art fehlt')
      assert.equal(await finishChain(c), migrations.length - at, 'nur der Schritt der Art und die späteren fehlten')
    } finally { c.close() }
    const opened = await openDatabase({ dataDir: dir })
    try {
      const stock = await opened.read(readStock)
      const g = stock.units.find((u) => u.id === 'g') ?? assert.fail('Einheit fehlt')
      assert.equal(g.kind, undefined)
      assert.equal(g.kindChanges, undefined)
    } finally { opened.close() }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Art: die Abrechnung über die Route trägt sie am Statement, ohne Wahl fehlt sie', async () => {
  const s = await startServer()
  try {
    const shop = await unit(s, 'Laden', { areaM2: 100, kind: 'gewerbe' })
    const flat = await unit(s, 'EG', { areaM2: 60 })
    const tenancy = (u: Unit) => s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: u.id, tenantName: u.name, persons: 1, personHistory: [], start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {} }) })
    const ts = await tenancy(shop)
    const tf = await tenancy(flat)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 16000, key: 'area' }) })
    const settlement = await s.api<Settlement>('/api/settlement/2025-01')
    assert.equal(settlement.statements.find((st) => st.tenancyId === ts.id)?.unitKind, 'gewerbe')
    assert.equal('unitKind' in (settlement.statements.find((st) => st.tenancyId === tf.id) ?? assert.fail('Statement fehlt')), false)
  } finally { s.stop() }
})

test('Kostenart „nur Gewerbe laut Vertrag“: nur mit Fläche, Einheiten, Personen, direkt oder vereinbarten Anteilen, sonst 400', async () => {
  const s = await startServer()
  try {
    const post = (body: object) => fetch(`${s.base}/api/costItems`, { method: 'POST', ...json({ period: '2025-01', category: 'Sonstige, nur Gewerbe laut Vertrag', description: 'Verwaltung', amountCents: 119000, ...body }) })
    const bad = await post({ key: 'meter', meterType: 'strom' })
    assert.equal(bad.status, 400)
    assert.match(await errorFrom(bad), /nur Gewerbe laut Vertrag.*Fläche/)
    assert.equal((await post({ key: 'area' })).status, 201)
  } finally { s.stop() }
})
