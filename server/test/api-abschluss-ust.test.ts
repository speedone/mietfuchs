// Sperre des Abschlusses bei der Umsatzsteuer (#316, Plan S1-6a.3, Spezifikation 6.3): Was die Zahlen eines Mieters mit
// Umsatzsteuer falsch einfröre, sperrt den Abschluss des Zeitraums an beiden Routen (Objekt und getrennte
// Heizkostenabrechnung), und „trotzdem“ hebt das nicht auf. Was nur die Rechnung betrifft (Steuernummer), sperrt nicht;
// Wiederöffnen bleibt nach einer Rücknahme der Option möglich (E10).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { HeatingPlant, Notice, Settlement, Tenancy, TenancyVatStep, Unit } from '../../shared/types.ts'
import { type Server, jsonOf, startServer } from '../testing/api.ts'
import { errorToken } from '../src/closeQuestion.ts'

type Question = { error: string; errorNotices?: Notice[]; errorToken?: string; vatBlocked?: Notice[] }

const sender = (s: Server) => (url: string, method: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const opted = (from: string, over: Partial<TenancyVatStep> = {}): TenancyVatStep =>
  ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null, ...over })

// Ein Laden mit Option ab 2025 (Vermieter führt Umsatzsteuer ab; Beträge brutto erfasst, wie vor dem Umstieg) und eine
// Wohnung ohne.
async function shopAndFlat(s: Server, vat: TenancyVatStep[] = [opted('2025-01')]): Promise<{ shop: Tenancy, flat: Tenancy }> {
  const send = sender(s)
  assert.equal((await send('/api/settings', 'PUT', { vatStatus: [{ from: '2025-01-01', status: 'regular' }] })).status, 200)
  const laden = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }) })
  const wohnung = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true, kind: 'wohnung' }) })
  const shop = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
    unitId: laden.id, tenantName: 'Bäckerei Korn', persons: 1, start: '2025-01-01', end: null,
    prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [], vat,
  }) })
  const flat = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
    unitId: wohnung.id, tenantName: 'Erika Muster', persons: 2, start: '2025-01-01', end: null,
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [],
  }) })
  return { shop, flat }
}
const item = (over: Record<string, unknown>) =>
  ({ period: '2025-01', category: 'Allgemeinstrom', description: 'Allgemeinstrom', amountCents: 50000, key: 'area', ...over })

test('Position ohne Steuerangabe sperrt den Abschluss für alle: 409 nennt Position und Mieter, nichts eingefroren', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({})) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.ok((live.notices ?? []).some((n) => n.code === 'vat.input-unknown'), 'Vorbedingung: Fehler vat.input-unknown')
    const res = await send('/api/settlement/2025/close', 'POST', {})
    assert.equal(res.status, 409)
    const body = await jsonOf<Question>(res)
    assert.deepEqual((body.vatBlocked ?? []).map((n) => n.code), ['vat.input-unknown'])
    assert.equal(body.errorToken, undefined, 'keine Marke: nichts zu bestätigen')
    assert.match(body.error, /„Allgemeinstrom“/)
    assert.match(body.error, /Bäckerei Korn/)
    assert.doesNotMatch(body.error, /Trotzdem abschließen/)
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null)
  } finally {
    s.stop()
  }
})

test('„Trotzdem abschließen“ hebt die Steuersperre nicht auf (Stelle 65)', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({})) })
    const errors = ((await s.api<Settlement>('/api/settlement/2025')).notices ?? []).filter((n) => n.level === 'error')
    const res = await send('/api/settlement/2025/close', 'POST', { despiteErrors: errorToken(errors) })
    assert.equal(res.status, 409)
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null)
  } finally {
    s.stop()
  }
})

test('Status zur Umsatzsteuer fehlt bei einer Option: Abschluss gesperrt, auch mit Angabe zur enthaltenen Steuer', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s)
    // Der Status fällt nach dem Anlegen weg (Rückfrage beim Wechsel bestätigt; ebenso aus einem älteren Backup).
    assert.equal((await send('/api/settings', 'PUT', { vatStatus: [{ from: '2024-01-01', status: 'none' }], confirmVatStatus: true })).status, 200)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({ inputVatCents: 7983 })) })
    const res = await send('/api/settlement/2025/close', 'POST', {})
    assert.equal(res.status, 409)
    const body = await jsonOf<Question>(res)
    assert.deepEqual((body.vatBlocked ?? []).map((n) => n.code), ['vat.status-missing'])
  } finally {
    s.stop()
  }
})

test('fehlende Steuernummer sperrt nicht den Abschluss (6.3 Nr. 2)', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({ inputVatCents: 7983 })) })
    const res = await send('/api/settlement/2025/close', 'POST', {})
    assert.equal(res.status, 201, await res.text())
    assert.notEqual((await s.api<Settlement>('/api/settlement/2025')).closed, null)
  } finally {
    s.stop()
  }
})

test('gleiche Sperre bei der getrennten Heizkostenabrechnung (Weg d)', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s)
    const { plant } = await jsonOf<{ plant: HeatingPlant }>(await send('/api/heating-plants', 'POST', { energy: 'gas', method: 'service' }))
    const marke = async (url: string, body: unknown) => (await jsonOf<{ token: string }>(await send(url, 'POST', body))).token
    const regeln = { startMonth: 5, changes: [] }
    await send(`/api/heating-plants/${plant.id}/period`, 'PUT', { rules: regeln, answers: { understood: true, token: await marke(`/api/heating-plants/${plant.id}/period/preview`, { rules: regeln }) } })
    const getrennt = { separate: true, month: '2025-05' }
    const vorschau = await jsonOf<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(await send(`/api/heating-plants/${plant.id}/separate/preview`, 'POST', getrennt))
    const stufen = Object.fromEntries(vorschau.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 5000]))]))
    assert.equal((await send(`/api/heating-plants/${plant.id}/separate`, 'PUT', { ...getrennt, answers: { understood: true, steps: stufen, token: vorschau.token } })).status, 200)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({ period: '2025-05', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 150000, heatingPlantId: plant.id, taxYear: 2026 })) })
    const url = `/api/heating-settlement/${plant.id}/2025-05`
    const live = await s.api<Settlement>(url)
    assert.ok((live.notices ?? []).some((n) => n.code === 'vat.input-unknown'), `Vorbedingung: ${JSON.stringify((live.notices ?? []).map((n) => n.code))}`)
    const errors = (live.notices ?? []).filter((n) => n.level === 'error')
    const res = await send(`${url}/close`, 'POST', { despiteErrors: errorToken(errors) })
    assert.equal(res.status, 409)
    const body = await jsonOf<Question>(res)
    assert.deepEqual((body.vatBlocked ?? []).map((n) => n.code), ['vat.input-unknown'])
    assert.match(body.error, /„Messdienst“/)
    assert.equal((await s.api<Settlement>(url)).closed, null)
  } finally {
    s.stop()
  }
})

test('E10: Wiederöffnen nach Rücknahme der Option ohne Datum der Zustimmung ist erlaubt (200)', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s, [opted('2025-01'), opted('2025-07', { treatment: 'exempt', onTop: 'no', endReason: 'withdrawn' })])
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({ inputVatCents: 7983 })) })
    assert.equal((await send('/api/settlement/2025/close', 'POST', {})).status, 201)
    const reopened = await send('/api/settlement/2025/close', 'DELETE')
    assert.equal(reopened.status, 200, await reopened.text())
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null)
  } finally {
    s.stop()
  }
})
