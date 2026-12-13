// Umsatzsteuer in den Stammdaten (#316, Plan S1-4.2): Die Option setzt den Status des Vermieters (E6), beim
// Kleinunternehmer fragt der Server nach (§ 19 Abs. 1 Satz 2 UStG), und ein Wechsel des Status, der Mietverhältnisse
// mit Umsatzsteuer berührt, fragt mit Liste nach (Spezifikation Abschnitt 4, „Beim Vermieter“).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, RentLedger, Tenancy, TenancyVatStep, Unit } from '../../shared/types.ts'
import { type ClientSettings, type Server, startServer } from '../testing/api.ts'

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

const option = (from: string): TenancyVatStep => ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null })

async function shopUnit(s: Server): Promise<Unit> {
  return post<Unit>(s, '/api/units', { name: 'Laden', areaM2: 120, participates: true, kind: 'gewerbe' })
}
const tenancyBody = (unitId: string, vat?: TenancyVatStep[]) => ({
  unitId, tenantName: 'Bäckerei Korn', persons: 1, start: '2026-01-01', end: null,
  prepayments: [{ from: '2026-01', monthlyCents: 30000 }], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 200000 }],
  ...(vat === undefined ? {} : { vat }),
})

test('E6: eine Option setzt den Status regelbesteuert ab dem Ersten ihres Monats', async () => {
  const s = await startServer()
  try {
    const unit = await shopUnit(s)
    await post<Tenancy>(s, '/api/tenancies', tenancyBody(unit.id, [option('2026-07')]))
    const settings = await s.api<ClientSettings>('/api/settings')
    assert.deepEqual(settings.vatStatus, [{ from: '2026-07-01', status: 'regular' }])
    // Eine zweite Option später ändert nichts, der Status gilt schon.
    const t = (await s.api<Tenancy[]>('/api/tenancies'))[0] ?? assert.fail('Mietverhältnis fehlt')
    await s.api(`/api/tenancies/${t.id}`, { method: 'PUT', body: JSON.stringify({ vat: [option('2026-07'), { ...option('2027-01'), onTop: 'no' }] }) })
    assert.deepEqual((await s.api<ClientSettings>('/api/settings')).vatStatus, [{ from: '2026-07-01', status: 'regular' }])
  } finally {
    s.stop()
  }
})

test('E6: im Objekt mit eigenen Angaben entsteht der Status am Objekt, nicht in den Einstellungen', async () => {
  const s = await startServer()
  try {
    await s.api('/api/properties/objekt-1', { method: 'PUT', body: JSON.stringify({ ownVatEntity: true }) })
    const unit = await shopUnit(s)
    await post<Tenancy>(s, '/api/tenancies', tenancyBody(unit.id, [option('2026-03')]))
    const property = (await s.api<Property[]>('/api/properties')).find((p) => p.id === 'objekt-1') ?? assert.fail('Objekt fehlt')
    assert.deepEqual(property.vatStatus, [{ from: '2026-03-01', status: 'regular' }])
    assert.equal((await s.api<ClientSettings>('/api/settings')).vatStatus, undefined)
  } finally {
    s.stop()
  }
})

test('E6: Option bei Kleinunternehmer fragt mit dem Satz zu § 19 Abs. 1 Satz 2 UStG nach, der Verzicht setzt regelbesteuert', async () => {
  const s = await startServer()
  try {
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ vatStatus: [{ from: '2025-01-01', status: 'smallBusiness' }] }) })
    const unit = await shopUnit(s)
    const res = await send(s, 'POST', '/api/tenancies', tenancyBody(unit.id, [option('2026-07')]))
    assert.equal(res.status, 409)
    const body = await res.json() as { error: string, smallBusiness?: boolean }
    assert.match(body.error, /§ 19 Abs\. 1 Satz 2 UStG/)
    assert.equal(body.smallBusiness, true)
    assert.deepEqual(await s.api<Tenancy[]>('/api/tenancies'), [], 'gespeichert wurde nichts')
    await post<Tenancy>(s, '/api/tenancies', { ...tenancyBody(unit.id, [option('2026-07')]), waiveSmallBusiness: true })
    assert.deepEqual((await s.api<ClientSettings>('/api/settings')).vatStatus, [{ from: '2025-01-01', status: 'smallBusiness' }, { from: '2026-07-01', status: 'regular' }])
  } finally {
    s.stop()
  }
})

test('Statuswechsel, der Mietverhältnisse mit Umsatzsteuer berührt, fragt mit Liste nach', async () => {
  const s = await startServer()
  try {
    const unit = await shopUnit(s)
    const t = await post<Tenancy>(s, '/api/tenancies', tenancyBody(unit.id, [option('2026-07')]))
    // Vor der Option ändert sich nichts für sie: ohne Rückfrage.
    const early = await send(s, 'PUT', '/api/settings', { vatStatus: [{ from: '2024-01-01', status: 'none' }, { from: '2026-07-01', status: 'regular' }] })
    assert.equal(early.status, 200)
    const res = await send(s, 'PUT', '/api/settings', { vatStatus: [{ from: '2026-07-01', status: 'smallBusiness' }] })
    assert.equal(res.status, 409)
    const body = await res.json() as { error: string, vatStatusTouches?: { tenancyId: string, tenantName: string }[] }
    assert.deepEqual(body.vatStatusTouches, [{ tenancyId: t.id, tenantName: 'Bäckerei Korn' }])
    assert.match(body.error, /Bäckerei Korn/)
    assert.deepEqual((await s.api<ClientSettings>('/api/settings')).vatStatus, [{ from: '2024-01-01', status: 'none' }, { from: '2026-07-01', status: 'regular' }])
    const ok = await send(s, 'PUT', '/api/settings', { vatStatus: [{ from: '2026-07-01', status: 'smallBusiness' }], confirmVatStatus: true })
    assert.equal(ok.status, 200)
    assert.deepEqual((await s.api<ClientSettings>('/api/settings')).vatStatus, [{ from: '2026-07-01', status: 'smallBusiness' }])
  } finally {
    s.stop()
  }
})

test('Statuswechsel am Objekt (eigene Angaben ein) fragt mit Liste nach', async () => {
  const s = await startServer()
  try {
    const unit = await shopUnit(s)
    await post<Tenancy>(s, '/api/tenancies', tenancyBody(unit.id, [option('2026-07')]))
    const res = await send(s, 'PUT', '/api/properties/objekt-1', { ownVatEntity: true })
    assert.equal(res.status, 409)
    const body = await res.json() as { vatStatusTouches?: unknown[] }
    assert.equal(body.vatStatusTouches?.length, 1)
    const ok = await send(s, 'PUT', '/api/properties/objekt-1', { ownVatEntity: true, vatStatus: [{ from: '2026-01-01', status: 'regular' }] })
    assert.equal(ok.status, 200, 'derselbe Status am Objekt berührt niemanden')
  } finally {
    s.stop()
  }
})

test('Einstellungen: ein unlesbarer Status und eine zu lange Steuernummer werden abgelehnt', async () => {
  const s = await startServer()
  try {
    assert.equal((await send(s, 'PUT', '/api/settings', { vatStatus: [{ from: '1.1.2026', status: 'regular' }] })).status, 400)
    assert.equal((await send(s, 'PUT', '/api/settings', { taxNumber: 'x'.repeat(41) })).status, 400)
    const saved = await s.api<ClientSettings>('/api/settings', { method: 'PUT', body: JSON.stringify({ taxNumber: ' 21/815/08150 ', vatId: '' }) })
    assert.equal(saved.taxNumber, '21/815/08150')
    assert.equal(saved.vatId ?? null, null)
  } finally {
    s.stop()
  }
})

// #890: Ein Stellplatz mit Umsatzsteuer (Stufe `parking`) ist kraft Gesetzes steuerpflichtig (§ 4 Nr. 12 Satz 2 UStG), beim
// Kleinunternehmer aber steuerfrei (§ 19 UStG). Anders als die Option setzt er deshalb keinen Status still: Ohne Status
// fragt der Server „Kleinunternehmer oder regelbesteuert?“ (409 mit `parkingStatus`), die Antwort kommt als
// `vatStatusAnswer` und wird ab dem Ersten des Monats gespeichert.
const parkingStep = (from: string): TenancyVatStep => ({ from, treatment: 'parking', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null })
async function parkingTenancy(s: Server, extra: Record<string, unknown> = {}): Promise<Response> {
  const unit = await post<Unit>(s, '/api/units', { name: 'Stellplatz 4', areaM2: 0, participates: false, kind: 'stellplatz' })
  return send(s, 'POST', '/api/tenancies', {
    unitId: unit.id, tenantName: 'Nachbar Lenz', persons: 1, start: '2026-01-01', end: null,
    prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 5000 }],
    vat: [parkingStep('2026-03')], vatEnteredNet: true, ...extra,
  })
}
const sollOf = async (s: Server): Promise<number[]> => {
  const ledger = await s.api<RentLedger>('/api/rentledger/2026')
  const row = ledger.rows[0] ?? assert.fail('Zeile des Mietkontos fehlt')
  return row.months.slice(0, 4).map((m) => m.sollCents)
}

test('#890: Stellplatz mit Umsatzsteuer ohne Status fragt „Kleinunternehmer oder regelbesteuert?“, gespeichert wird nichts', async () => {
  const s = await startServer()
  try {
    const res = await parkingTenancy(s)
    assert.equal(res.status, 409)
    const body = await res.json() as { error: string, parkingStatus?: boolean }
    assert.equal(body.parkingStatus, true)
    assert.match(body.error, /01\.03\.2026/)
    assert.match(body.error, /Kleinunternehmer/)
    assert.match(body.error, /regelbesteuert/)
    assert.match(body.error, /Gespeichert wurde nichts/)
    assert.deepEqual(await s.api<Tenancy[]>('/api/tenancies'), [])
    assert.equal((await s.api<ClientSettings>('/api/settings')).vatStatus, undefined)
  } finally {
    s.stop()
  }
})

test('#890: Antwort Kleinunternehmer: Status ab dem Monat, keine Umsatzsteuer im Soll', async () => {
  const s = await startServer()
  try {
    assert.equal((await parkingTenancy(s, { vatStatusAnswer: 'smallBusiness' })).status, 201)
    assert.deepEqual((await s.api<ClientSettings>('/api/settings')).vatStatus, [{ from: '2026-03-01', status: 'smallBusiness' }])
    const t = (await s.api<Tenancy[]>('/api/tenancies'))[0] ?? assert.fail('Mietverhältnis fehlt')
    assert.deepEqual(t.vat?.map((v) => [v.from, v.treatment, v.amountsBasis]), [['2026-03', 'parking', 'net']])
    assert.deepEqual(await sollOf(s), [5000, 5000, 5000, 5000])
  } finally {
    s.stop()
  }
})

test('#890: Antwort regelbesteuert: 19 % ab dem Monat der Stufe', async () => {
  const s = await startServer()
  try {
    assert.equal((await parkingTenancy(s, { vatStatusAnswer: 'regular' })).status, 201)
    assert.deepEqual((await s.api<ClientSettings>('/api/settings')).vatStatus, [{ from: '2026-03-01', status: 'regular' }])
    assert.deepEqual(await sollOf(s), [5000, 5000, 5950, 5950])
  } finally {
    s.stop()
  }
})

test('#890: mit eingetragenem Status keine Rückfrage, auch beim Kleinunternehmer; der Status bleibt', async () => {
  for (const status of ['smallBusiness', 'regular'] as const) {
    const s = await startServer()
    try {
      // Durchsicht S3: Ohne Status fragt derselbe Aufruf; erst der eingetragene Status macht die Rückfrage überflüssig.
      const asked = await parkingTenancy(s)
      assert.equal(asked.status, 409, status)
      const { error } = await asked.json() as { error: string }
      assert.match(error, /Kleinunternehmer/)
      assert.match(error, /regelbesteuert/)
      await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ vatStatus: [{ from: '2025-01-01', status }] }) })
      assert.equal((await parkingTenancy(s)).status, 201, status)
      assert.deepEqual((await s.api<ClientSettings>('/api/settings')).vatStatus, [{ from: '2025-01-01', status }])
    } finally {
      s.stop()
    }
  }
})

test('#890: eine unbekannte Antwort auf die Rückfrage wird abgelehnt', async () => {
  const s = await startServer()
  try {
    const res = await parkingTenancy(s, { vatStatusAnswer: 'none' })
    assert.equal(res.status, 400)
    assert.match((await res.json() as { error: string }).error, /„Kleinunternehmer“ oder „regelbesteuert“/)
    assert.deepEqual(await s.api<Tenancy[]>('/api/tenancies'), [])
  } finally {
    s.stop()
  }
})
