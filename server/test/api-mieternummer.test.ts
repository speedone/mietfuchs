// Integrationstests: Mieternummer am Mietverhältnis (#902, Schritt 1). Ein freies Feld, das der Vermieter nach seinem
// eigenen Muster füllt (Abgleich mit Buchhaltung und eigenen Tabellen): anlegen, getrimmt lesen, als Teilrumpf stehen
// lassen, leer oder null leeren; im Backup erhalten, ein Backup aus einer db.json kommt ohne an; beim Mieterwechsel
// behält der Ausziehende sie, der Nachmieter beginnt ohne. `GET /api/tenant-numbers` nennt alle vergebenen über alle
// Objekte, damit das Formular eine doppelte Nummer ansagen kann (kein Verbot).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, Tenancy, TenantNumberEntry, Unit } from '../../shared/types.ts'
import { archive, errorFrom, restore, startServer, type Server } from '../testing/api.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = (s: Server, id: string, body: unknown, property = 'objekt-1') =>
  fetch(`${s.base}/api/tenancies/${id}?property=${property}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const EMPTY = { personHistory: [], end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }] }

test('Mieternummer: anlegen getrimmt, Teilrumpf lässt stehen, leer oder null entfernt, ohne Angabe fehlt das Feld', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u.id, tenantName: 'Becker', persons: 1, start: '2025-01-01', tenantNumber: '  M-2025/017 ' })
    assert.equal(t.tenantNumber, 'M-2025/017')
    const plain = await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u.id, tenantName: 'Ohne', persons: 1, start: '2024-01-01', end: '2024-12-31' })
    assert.equal('tenantNumber' in plain, false, 'ohne Angabe fehlt das Feld')
    const read = async () => (await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id)
    assert.equal((await read())?.tenantNumber, 'M-2025/017')
    assert.equal((await put(s, t.id, { tenantName: 'Becker-Neu' })).status, 200)
    assert.equal((await read())?.tenantNumber, 'M-2025/017', 'ein Teilrumpf ohne das Feld lässt es stehen')
    assert.equal((await put(s, t.id, { tenantNumber: '   ' })).status, 200)
    assert.equal('tenantNumber' in (await read() ?? {}), false, 'leer heißt keine Nummer')
    assert.equal((await put(s, t.id, { tenantNumber: '0815' })).status, 200)
    assert.equal((await read())?.tenantNumber, '0815')
    assert.equal((await put(s, t.id, { tenantNumber: null })).status, 200)
    assert.equal('tenantNumber' in (await read() ?? {}), false, 'null entfernt die Nummer')
    const zahl = await put(s, t.id, { tenantNumber: 42 })
    assert.equal(zahl.status, 400)
    assert.match(await errorFrom(zahl), /Die Mieternummer ist kein Text\./)
  } finally {
    s.stop()
  }
})

test('Mieternummer: im Backup erhalten; ein Backup aus einer db.json kommt ohne Nummer an', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u.id, tenantName: 'Becker', persons: 1, start: '2025-01-01', tenantNumber: 'B-1' })
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal((await put(s, t.id, { tenantNumber: null })).status, 200)
    const back = await restore(s, backup)
    assert.equal(back.status, 200, JSON.stringify(back.body))
    assert.equal((await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id)?.tenantNumber, 'B-1')

    const json = archive({}, { units: [{ id: 'u1', name: 'EG', areaM2: 50, participates: true }], tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Alt', persons: 1, personHistory: [], start: '1999-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }], costItems: [], meters: [], readings: [], payments: [], settings: {} })
    const fromJson = await restore(s, json)
    assert.equal(fromJson.status, 200, JSON.stringify(fromJson.body))
    const [alt] = await s.api<Tenancy[]>('/api/tenancies')
    assert.equal(alt?.tenantName, 'Alt')
    assert.equal('tenantNumber' in (alt ?? {}), false)
  } finally {
    s.stop()
  }
})

test('Mieternummer beim Mieterwechsel: der Ausziehende behält sie, der Nachmieter beginnt ohne oder mit seiner eigenen', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const alt = await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u.id, tenantName: 'Alt', persons: 1, start: '2025-01-01', tenantNumber: 'W1-01' })
    const change = (id: string, body: unknown) => fetch(`${s.base}/api/tenancies/${id}/change?property=objekt-1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const newBody = (over: Record<string, unknown> = {}) => ({ tenantName: 'Neu', persons: 1, personHistory: [], start: '2025-07-01', baseRents: [{ from: '2025-07', monthlyCents: 50000 }], prepayments: [], prepaymentOverrides: {}, ...over })
    const res = await change(alt.id, { end: '2025-06-30', readings: [], newTenancy: newBody() })
    assert.equal(res.status, 200, await res.clone().text())
    const all = await s.api<Tenancy[]>('/api/tenancies')
    assert.equal(all.find((t) => t.tenantName === 'Alt')?.tenantNumber, 'W1-01')
    const neu = all.find((t) => t.tenantName === 'Neu') ?? assert.fail('kein Nachmieter')
    assert.equal('tenantNumber' in neu, false, 'der Nachmieter beginnt ohne Nummer')
    const res2 = await change(neu.id, { end: '2025-12-31', readings: [], newTenancy: newBody({ tenantName: 'Danach', start: '2026-01-01', baseRents: [{ from: '2026-01', monthlyCents: 50000 }], tenantNumber: 'W1-01' }) })
    assert.equal(res2.status, 200, await res2.clone().text())
    assert.equal((await s.api<Tenancy[]>('/api/tenancies')).find((t) => t.tenantName === 'Danach')?.tenantNumber, 'W1-01', 'wer sie weiterführen will, trägt sie ein')
  } finally {
    s.stop()
  }
})

test('GET /api/tenant-numbers: alle vergebenen Nummern über alle Objekte, mit Objekt, Einheit und Mieter', async () => {
  const s = await startServer()
  try {
    assert.deepEqual(await s.api<TenantNumberEntry[]>('/api/tenant-numbers'), [])
    const u1 = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const a = await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u1.id, tenantName: 'Becker', persons: 1, start: '2025-01-01', tenantNumber: 'M-1' })
    await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u1.id, tenantName: 'Ohne', persons: 1, start: '2024-01-01', end: '2024-12-31' })
    const zwei = await post<Property>(s, '/api/properties', { name: 'Haus B' })
    const u2 = await post<Unit>(s, `/api/units?property=${zwei.id}`, { name: 'OG', areaM2: 60, participates: true })
    const b = await post<Tenancy>(s, `/api/tenancies?property=${zwei.id}`, { ...EMPTY, unitId: u2.id, tenantName: 'Schulz', persons: 1, start: '2025-01-01', tenantNumber: 'M-1' })
    const list = await s.api<TenantNumberEntry[]>('/api/tenant-numbers')
    const byId = (id: string) => list.find((e) => e.tenancyId === id)
    assert.equal(list.length, 2, 'nur Mietverhältnisse mit Nummer')
    assert.deepEqual(byId(a.id), { tenancyId: a.id, tenantNumber: 'M-1', tenantName: 'Becker', propertyId: 'objekt-1', propertyName: (await s.api<Property[]>('/api/properties')).find((p) => p.id === 'objekt-1')?.name, unitName: 'EG' })
    assert.deepEqual(byId(b.id), { tenancyId: b.id, tenantNumber: 'M-1', tenantName: 'Schulz', propertyId: zwei.id, propertyName: 'Haus B', unitName: 'OG' })
  } finally {
    s.stop()
  }
})
