// Integrationstests: Zahlungsweg je Mietverhältnis (#945). „Überweisung“ ist die Voreinstellung (das Feld fehlt), „Lastschrift“
// wird gespeichert: anlegen, als Teilrumpf stehen lassen, mit 'ueberweisung' oder null zurücksetzen, Unbekanntes als
// Überweisung; im Backup erhalten, ein Backup aus einer db.json kommt ohne an. Der Nachmieter beginnt ohne (neues Mandat).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Tenancy, Unit } from '../../shared/types.ts'
import { archive, restore, startServer, type Server } from '../testing/api.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = (s: Server, id: string, body: unknown) =>
  fetch(`${s.base}/api/tenancies/${id}?property=objekt-1`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const EMPTY = { personHistory: [], end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }] }

test('Zahlungsweg: Lastschrift gespeichert, Teilrumpf lässt stehen, Überweisung oder null setzt zurück', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u.id, tenantName: 'Becker', persons: 1, start: '2025-01-01', paymentMethod: 'lastschrift' })
    assert.equal(t.paymentMethod, 'lastschrift')
    const plain = await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u.id, tenantName: 'Ohne', persons: 1, start: '2024-01-01', end: '2024-12-31' })
    assert.equal('paymentMethod' in plain, false, 'ohne Angabe Überweisung, das Feld fehlt')
    const read = async () => (await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id) ?? assert.fail('Mietverhältnis fehlt')
    assert.equal((await put(s, t.id, { tenantName: 'Becker-Neu' })).status, 200)
    assert.equal((await read()).paymentMethod, 'lastschrift', 'ein Teilrumpf ohne das Feld lässt es stehen')
    assert.equal((await put(s, t.id, { paymentMethod: 'ueberweisung' })).status, 200)
    assert.equal('paymentMethod' in await read(), false, 'Überweisung ist die Voreinstellung')
    assert.equal((await put(s, t.id, { paymentMethod: 'lastschrift' })).status, 200)
    assert.equal((await put(s, t.id, { paymentMethod: null })).status, 200)
    assert.equal('paymentMethod' in await read(), false, 'null heißt Überweisung')
    assert.equal((await put(s, t.id, { paymentMethod: 'bar' })).status, 200)
    assert.equal('paymentMethod' in await read(), false, 'Unbekanntes heißt Überweisung')
  } finally {
    s.stop()
  }
})

test('Zahlungsweg: im Backup erhalten; aus einer db.json Überweisung; der Nachmieter beginnt mit Überweisung', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u.id, tenantName: 'Becker', persons: 1, start: '2025-01-01', paymentMethod: 'lastschrift' })
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal((await put(s, t.id, { paymentMethod: null })).status, 200)
    const back = await restore(s, backup)
    assert.equal(back.status, 200, JSON.stringify(back.body))
    assert.equal((await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id)?.paymentMethod, 'lastschrift')

    const change = await fetch(`${s.base}/api/tenancies/${t.id}/change?property=objekt-1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ end: '2025-06-30', readings: [], newTenancy: { tenantName: 'Neu', persons: 1, personHistory: [], start: '2025-07-01', baseRents: [{ from: '2025-07', monthlyCents: 50000 }], prepayments: [], prepaymentOverrides: {} } }) })
    assert.equal(change.status, 200, await change.clone().text())
    const all = await s.api<Tenancy[]>('/api/tenancies')
    assert.equal(all.find((x) => x.tenantName === 'Becker')?.paymentMethod, 'lastschrift')
    assert.equal('paymentMethod' in (all.find((x) => x.tenantName === 'Neu') ?? assert.fail('kein Nachmieter')), false, 'ein neues Mandat erteilt der Nachmieter selbst')

    const json = archive({}, { units: [{ id: 'u1', name: 'EG', areaM2: 50, participates: true }], tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Alt', persons: 1, personHistory: [], start: '1999-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }], costItems: [], meters: [], readings: [], payments: [], settings: {} })
    const fromJson = await restore(s, json)
    assert.equal(fromJson.status, 200, JSON.stringify(fromJson.body))
    const [alt] = await s.api<Tenancy[]>('/api/tenancies')
    assert.equal('paymentMethod' in (alt ?? {}), false)
  } finally {
    s.stop()
  }
})
