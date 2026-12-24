// Integrationstests: Globale Suche `GET /api/search` (#1060). Über alle Objekte ohne `?property=`, mit `?property=` nur
// eines; neu Gespeichertes ist sofort zu finden (der Index hängt an der Marke des Bestands); Grenzen der Anfrage.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Damage, Property, StoredDocument, Tenancy, Unit } from '../../shared/types.ts'
import type { SearchResponse } from '../../shared/search.ts'
import { startServer } from '../testing/api.ts'

const RENT = { personHistory: [], end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }] }

test('Suche über alle Objekte: Mieter, Dokument, Schaden; nur ein Objekt mit ?only=, das gewählte zuerst; Neues sofort', async () => {
  const s = await startServer()
  try {
    const post = <T>(url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
    const second = await post<Property>('/api/properties', { name: 'Am Bach 3', kind: 'mfh' })
    const u1 = await post<Unit>('/api/units?property=objekt-1', { name: 'Wohnung 3', areaM2: 60, participates: true })
    const u2 = await post<Unit>(`/api/units?property=${second.id}`, { name: 'EG', areaM2: 50, participates: true })
    const t1 = await post<Tenancy>('/api/tenancies?property=objekt-1', { ...RENT, unitId: u1.id, tenantName: 'Jürgen Müller', persons: 1, start: '2024-04-01' })
    await post<Tenancy>(`/api/tenancies?property=${second.id}`, { ...RENT, unitId: u2.id, tenantName: 'Petra Müller', persons: 1, start: '2025-01-01' })
    const doc = await post<StoredDocument>('/api/documents?property=objekt-1', { kind: 'notiz', date: '2025-06-01', unitId: u1.id, title: 'Absprache Fenster', text: 'zugiges Fenster' })
    const all = await s.api<SearchResponse>(`/api/search?q=${encodeURIComponent('mueller')}`)
    const tenancies = all.groups.find((g) => g.kind === 'tenancy') ?? assert.fail('keine Mietverhältnisse')
    assert.equal(tenancies.total, 2)
    assert.deepEqual(new Set(tenancies.hits.map((h) => h.propertyId)), new Set(['objekt-1', second.id]))
    assert.equal(tenancies.hits.find((h) => h.id === t1.id)?.detail, 'Wohnung 3 · seit 04/2024')
    const only = await s.api<SearchResponse>(`/api/search?q=mueller&only=${second.id}`)
    assert.deepEqual(only.groups.flatMap((g) => g.hits.map((h) => h.propertyId)), [second.id])
    const preferred = await s.api<SearchResponse>(`/api/search?q=mueller&prefer=${second.id}`)
    assert.equal(preferred.groups[0]?.hits[0]?.propertyId, second.id, 'das gewählte Objekt zuerst')
    const found = (await s.api<SearchResponse>('/api/search?q=zugig')).groups.find((g) => g.kind === 'document')?.hits[0] ?? assert.fail('kein Dokument')
    assert.equal(found.id, doc.id)
    // Eine Position nennt ihren Zeitraum (Sprung in Kosten › Positionen dieses Zeitraums)
    await post('/api/costItems?property=objekt-1', { period: '2025-01', category: 'Grundsteuer', description: 'Bescheid', amountCents: 41200, key: 'area' })
    const cost = (await s.api<SearchResponse>('/api/search?q=412')).groups.find((g) => g.kind === 'costItem')?.hits[0] ?? assert.fail('keine Position')
    assert.equal(cost.period, '2025-01')
    // Neu angelegt: sofort zu finden, ohne Neustart
    await post<Damage>('/api/damages?property=objekt-1', { unitId: u1.id, title: 'Wasserschaden Bad', noticedOn: '2025-11-02' })
    const damage = await s.api<SearchResponse>('/api/search?q=wasserschaden')
    assert.deepEqual(damage.groups.map((g) => g.kind), ['damage'])
  } finally {
    s.stop()
  }
})

test('Suche: unter zwei Zeichen leer, über 200 Zeichen abgelehnt, ohne Anfrage leer', async () => {
  const s = await startServer()
  try {
    assert.deepEqual((await s.api<SearchResponse>('/api/search?q=a')).groups, [])
    assert.deepEqual((await s.api<SearchResponse>('/api/search')).groups, [])
    const long = await fetch(`${s.base}/api/search?q=${'x'.repeat(201)}`)
    assert.equal(long.status, 400)
    assert.match(((await long.json()) as { error: string }).error, /zu lang/)
  } finally {
    s.stop()
  }
})

test('#1250 Suche: eine Forderung nach Nummer, Grund und Betrag, mit dem Jahr für das Mietkonto', async () => {
  const s = await startServer()
  try {
    const post = <T>(url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
    const u = await post<Unit>('/api/units', { name: 'EG', areaM2: 60, participates: true })
    const t = await post<Tenancy>('/api/tenancies', { ...RENT, unitId: u.id, tenantName: 'Becker', persons: 1, start: '2024-04-01' })
    const claim = await post<{ id: string }>('/api/tenant-claims', { tenancyId: t.id, kind: 'other', date: '2025-05-10', amountCents: 4321, reason: 'Teppichreinigung', number: 'F-20250510-101112' })
    for (const q of ['F-20250510-101112', 'teppich', '43,21']) {
      const hit = (await s.api<SearchResponse>(`/api/search?q=${encodeURIComponent(q)}`)).groups.find((g) => g.kind === 'claim')?.hits[0] ?? assert.fail(q)
      assert.deepEqual([hit.id, hit.title, hit.detail, hit.amountCents, hit.date], [`${t.id}|forderung:${claim.id}`, 'Sonstiges: Teppichreinigung vom 10.05.2025', 'EG · Becker · Nummer F-20250510-101112', 4321, '2025-05-10'])
    }
    await s.api(`/api/tenant-claims/${claim.id}`, { method: 'PUT', body: JSON.stringify({ number: '77-A', previousNumber: 'F-20250510-101112' }) })
    assert.equal((await s.api<SearchResponse>('/api/search?q=77-A')).groups[0]?.kind, 'claim', 'eine geänderte Nummer ist sofort zu finden')
  } finally {
    s.stop()
  }
})
