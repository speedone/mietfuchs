// Integrationstests: `persons` am Mietverhältnis folgt der Personen-Staffel (letzte Stufe, `personsOf` in schedule.ts),
// gleich was der Aufrufer schickt: anlegen, ändern, Mieterwechsel, Einlesen. Ohne Staffel gilt die geschickte Zahl. Dazu die
// Vergleichswohnungen, die eine Garage an 0 m² und 0 Personen erkennen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { RentComparableOffer, Tenancy, TenancyImportPreview, Unit } from '../../shared/types.ts'
import { errorFrom, startServer, type Server } from '../testing/api.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'PUT', body: JSON.stringify(body) })
const EMPTY = { end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }
const listed = async (s: Server, id: string) => (await s.api<Tenancy[]>('/api/tenancies')).find((t) => t.id === id) ?? assert.fail('Mietverhältnis fehlt')

test('Personenzahl folgt der Staffel: anlegen, ändern und widersprechende Angaben', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u.id, tenantName: 'A', start: '2024-01-01', personHistory: [{ from: '2025-03-01', persons: 4 }, { from: '2024-01-01', persons: 2 }] })
    assert.equal(t.persons, 4, 'die letzte Stufe nach Tag, nicht nach Reihenfolge')
    assert.equal((await listed(s, t.id)).persons, 4)
    const url = `/api/tenancies/${t.id}?property=objekt-1`
    assert.equal((await put<Tenancy>(s, url, { personHistory: [{ from: '2024-01-01', persons: 0 }] })).persons, 0)
    assert.equal((await put<Tenancy>(s, url, { persons: 5, personHistory: [{ from: '2024-01-01', persons: 3 }] })).persons, 3)
    assert.equal((await put<Tenancy>(s, url, { persons: 7 })).persons, 3, 'mit Staffel ändert die Zahl allein nichts')
    assert.deepEqual((await listed(s, t.id)).personHistory, [{ from: '2024-01-01', persons: 3 }])
  } finally {
    s.stop()
  }
})

test('Personenzahl ohne Staffel: die geschickte Zahl gilt, ohne Angabe 1', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u.id, tenantName: 'A', start: '2024-01-01', end: '2024-12-31', persons: 3 })
    assert.deepEqual([t.persons, t.personHistory], [3, []])
    assert.equal((await put<Tenancy>(s, `/api/tenancies/${t.id}?property=objekt-1`, { persons: 2 })).persons, 2)
    assert.equal((await listed(s, t.id)).persons, 2)
    assert.equal((await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u.id, tenantName: 'B', start: '2025-01-01' })).persons, 1)
  } finally {
    s.stop()
  }
})

test('Personenzahl folgt der Staffel: Nachmieter beim Mieterwechsel und eingelesene Tabelle', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 50, participates: true })
    const old = await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: u.id, tenantName: 'Alt', start: '2024-01-01', personHistory: [{ from: '2024-01-01', persons: 2 }] })
    const newTenancy = { ...EMPTY, tenantName: 'Neu', start: '2025-07-01', personHistory: [{ from: '2025-07-01', persons: 3 }] }
    await post(s, `/api/tenancies/${old.id}/change?property=objekt-1`, { end: '2025-06-30', readings: [], newTenancy })
    const csv = 'Wohnung;Mieter;Einzug;Auszug;Personen;Kaltmiete;Vorauszahlung;Gilt ab\r\nOG;Tabelle;01.03.2024;;2;;;\r\nOG;Tabelle;01.03.2024;;5;;;01.2025\r\n'
    const form = (token?: string): FormData => {
      const fd = new FormData()
      fd.append('table', new Blob([csv], { type: 'text/csv' }), 'mieter.csv')
      if (token !== undefined) fd.append('token', token)
      return fd
    }
    const preview = await (await fetch(`${s.base}/api/import/tenancies/plan`, { method: 'POST', body: form() })).json() as TenancyImportPreview
    const done = await fetch(`${s.base}/api/import/tenancies`, { method: 'POST', body: form(preview.token) })
    assert.ok(done.ok, done.ok ? '' : await errorFrom(done))
    const all = await s.api<Tenancy[]>('/api/tenancies')
    assert.deepEqual(all.map((t) => [t.tenantName, t.persons]).sort(), [['Alt', 2], ['Neu', 3], ['Tabelle', 5]])
  } finally {
    s.stop()
  }
})

test('Vergleichswohnungen: eine nur mit Staffel angelegte Garage steht weder zur Auswahl noch unter den weggelassenen', async () => {
  const s = await startServer()
  try {
    const flat = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const garage = await post<Unit>(s, '/api/units', { name: 'Garage 1', areaM2: 0, participates: true })
    const rent = { ...EMPTY, start: '2024-01-01', baseRents: [{ from: '2024-01', monthlyCents: 6000 }] }
    const t = await post<Tenancy>(s, '/api/tenancies', { ...rent, unitId: flat.id, tenantName: 'A', personHistory: [{ from: '2024-01-01', persons: 2 }] })
    await post<Tenancy>(s, '/api/tenancies', { ...rent, unitId: garage.id, tenantName: 'B', personHistory: [{ from: '2024-01-01', persons: 0 }] })
    const offer = await s.api<RentComparableOffer>(`/api/tenancies/${t.id}/rent-increase/comparables?property=objekt-1`)
    assert.deepEqual([offer.candidates, offer.skipped], [[], []])

    // Durchsicht: Wer bis zu einer künftigen Stufe 0 dort wohnt, wohnt in einer Wohnung mit vergessener Fläche
    const og = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 0, participates: true })
    await post<Tenancy>(s, '/api/tenancies', { ...rent, unitId: og.id, tenantName: 'C', personHistory: [{ from: '2024-01-01', persons: 2 }, { from: '2099-01-01', persons: 0 }] })
    const later = await s.api<RentComparableOffer>(`/api/tenancies/${t.id}/rent-increase/comparables?property=objekt-1`)
    assert.deepEqual(later.skipped.map((x) => x.unitId), [og.id])
  } finally {
    s.stop()
  }
})
