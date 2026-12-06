// Umsatzsteuer in der Heizung (#316, Plan S1-6d, Spezifikation 6.5): Messdienst je Nutzer, Brennstoff und Vorrat,
// abgeleitete Zeilen. Ohne Mieter mit Umsatzsteuer ändert sich keine Zahl (vat-neutral, Heiz-Golden).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, HeatingPlant, Settlement, Tenancy, TenancyVatStep, Unit } from '../../shared/types.ts'
import { type Server, jsonOf, startServer } from '../testing/api.ts'

const sender = (s: Server) => (url: string, method: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const opted = (from: string): TenancyVatStep =>
  ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null })

// Ein Laden mit Option (Beträge brutto erfasst, ohne Umstieg) und eine Wohnung, beide an einer Anlage mit Messdienst.
async function shopFlatPlant(s: Server, vat: TenancyVatStep[] = [opted('2025-01')]): Promise<{ shop: Tenancy, flat: Tenancy, plant: HeatingPlant }> {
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
  const { plant } = await jsonOf<{ plant: HeatingPlant }>(await send('/api/heating-plants', 'POST', { energy: 'gas', method: 'service' }))
  return { shop, flat, plant }
}
const messdienst = (plantId: string, shop: Tenancy, flat: Tenancy, over: Record<string, unknown> = {}) => ({
  period: '2025-01', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 90000, key: 'amounts',
  heatingPlantId: plantId, tenancyAmounts: { [shop.id]: 48790, [flat.id]: 41210 }, ...over,
})
const rowOf = (st: Settlement, tenancyId: string, description: string) =>
  st.statements.find((x) => x.tenancyId === tenancyId)?.rows.find((r) => r.description === description) ?? assert.fail(`keine Zeile ${description}`)

// Spezifikation 6.5: Weist die Abrechnung des Messdienstes je Nutzer netto und Steuer aus, trägt der Vermieter für den
// Mieter mit Umsatzsteuer dessen Betrag und die Steuer ein. Laden 410,00 netto + 77,90 Steuer = 487,90.
test('Messdienst je Nutzer netto und Steuer: Laden 410,00 + 77,90 aus tenancyAmountsVat', async () => {
  const s = await startServer()
  try {
    const { shop, flat, plant } = await shopFlatPlant(s)
    const created = await s.api<CostItem>('/api/costItems', { method: 'POST', body: JSON.stringify(messdienst(plant.id, shop, flat, { tenancyAmountsVat: { [shop.id]: 7790 } })) })
    assert.deepEqual(created.tenancyAmountsVat, { [shop.id]: 7790 })
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.deepEqual((live.notices ?? []).filter((n) => n.code === 'vat.input-unknown').map((n) => n.code), [], 'Angabe je Nutzer genügt')
    const row = rowOf(live, shop.id, 'Messdienst')
    assert.equal(row.shareCents, 48790)
    assert.equal(row.inputVatCents, 7790)
    const c = live.statements.find((x) => x.tenancyId === shop.id)?.charge ?? assert.fail('kein charge')
    assert.equal(c.netCents, 41000)
    assert.equal(c.outputVatCents, 7790)
  } finally {
    s.stop()
  }
})

test('Messdienst ohne Angabe je Nutzer: Steuer der Position anteilig nach Beträgen', async () => {
  const s = await startServer()
  try {
    const { shop, flat, plant } = await shopFlatPlant(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(messdienst(plant.id, shop, flat, { inputVatCents: 14370 })) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    // 14.370 × 48.790 / 90.000 = 7.790,1 → 7.790
    assert.equal(rowOf(live, shop.id, 'Messdienst').inputVatCents, 7790)
  } finally {
    s.stop()
  }
})

test('Messdienst ohne jede Angabe sperrt nur mit Mieter mit Umsatzsteuer an der Anlage', async () => {
  const s = await startServer()
  try {
    const { shop, flat, plant } = await shopFlatPlant(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(messdienst(plant.id, shop, flat)) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.ok((live.notices ?? []).some((n) => n.code === 'vat.input-unknown'))
  } finally {
    s.stop()
  }
  const t = await startServer()
  try {
    const { shop, flat, plant } = await shopFlatPlant(t, [])
    await t.api('/api/costItems', { method: 'POST', body: JSON.stringify(messdienst(plant.id, shop, flat)) })
    const live = await t.api<Settlement>('/api/settlement/2025')
    assert.deepEqual((live.notices ?? []).filter((n) => n.code.startsWith('vat.')), [])
  } finally {
    t.stop()
  }
})
