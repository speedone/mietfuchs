// Kaufpreis am Objekt (#1148, Schritt 1) über die echten Routen: Speichern, Teilrumpf, Grenzen, Verlauf und Rückgängig, Backup hin
// und zurück, der Bericht `GET /api/property-return`; und keine bisherige Zahl ändert sich dadurch.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, RentLedger, Unit } from '../../shared/types.ts'
import { costsOf, flowOf, incomeOf } from '../../shared/cashFlow.ts'
import { returnRows, type PropertyReturn } from '../../shared/propertyReturn.ts'
import { errorFrom, putJson, restore, startServer, withEnv, type Server } from '../testing/api.ts'
import { newest, revert } from '../testing/revert.ts'

const TODAY = '2026-12-23'
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const first = async (s: Server): Promise<Property> => (await s.api<Property[]>('/api/properties'))[0] ?? assert.fail('kein Objekt')
const PRICES = { purchasePriceCents: 40_000_000, purchaseCostsCents: 4_200_000, rentedPurchasePriceCents: 30_000_000 }
const pricesOf = (p: Property) => ({ purchasePriceCents: p.purchasePriceCents, purchaseCostsCents: p.purchaseCostsCents, rentedPurchasePriceCents: p.rentedPurchasePriceCents })
async function tenantAt(s: Server, propertyId: string): Promise<void> {
  const unit = await post<Unit>(s, '/api/units', { propertyId, name: 'EG', areaM2: 80, participates: true })
  await post(s, '/api/tenancies', { unitId: unit.id, tenantName: 'A', persons: 1, start: '2024-01-15', end: null, baseRents: [{ from: '2024-01', monthlyCents: 220000 }], prepayments: [{ from: '2024-01', monthlyCents: 20000 }], parking: 'separate', parkingRents: [{ from: '2025-03', monthlyCents: 5000 }] })
}

test('#1148 Kaufpreis: gespeichert, ein Teilrumpf lässt ihn stehen, null entfernt ihn, Unsinn wird abgelehnt', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const p = await first(s)
    for (const key of Object.keys(PRICES)) assert.equal(key in p, false, `ohne Angabe fehlt ${key}`)
    const put = (body: unknown) => putJson(s, `/api/properties/${p.id}`, body)
    assert.equal((await put(PRICES)).status, 200)
    assert.deepEqual(pricesOf(await first(s)), PRICES)
    assert.equal((await put({ name: 'Haus Linde' })).status, 200)
    assert.deepEqual(pricesOf(await first(s)), PRICES)
    assert.equal((await put({ purchaseCostsCents: 0 })).status, 200)
    assert.equal((await first(s)).purchaseCostsCents, 0, 'keine Nebenkosten sind eine Angabe')
    for (const body of [{ purchasePriceCents: 0 }, { purchasePriceCents: 1.5 }, { purchasePriceCents: '400000' }, { purchaseCostsCents: -1 }, { rentedPurchasePriceCents: 0 }, { purchasePriceCents: 1e13 }]) {
      const res = await put(body)
      assert.equal(res.status, 400, JSON.stringify(body))
    }
    const more = await put({ rentedPurchasePriceCents: 40_000_001 })
    assert.equal(more.status, 400)
    assert.match(await errorFrom(more), /vermieteten Teils.*höher/)
    assert.equal((await put({ purchasePriceCents: null, purchaseCostsCents: null, rentedPurchasePriceCents: null })).status, 200)
    for (const key of Object.keys(PRICES)) assert.equal(key in (await first(s)), false, `geleert fehlt ${key}`)
  })
})

test('#1148 Kaufpreis: Verlauf nennt ihn, Rückgängig nimmt ihn zurück', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const p = await first(s)
    await putJson(s, `/api/properties/${p.id}`, PRICES)
    await revert(s, (await newest(s)).id)
    assert.equal('purchasePriceCents' in (await first(s)), false)
  })
})

test('#1148 Kaufpreis: ein Backup bringt alle drei Angaben zurück', async () => {
  const a = await startServer()
  const b = await startServer()
  try {
    await putJson(a, `/api/properties/${(await first(a)).id}`, PRICES)
    const zip = Buffer.from(await (await fetch(`${a.base}/api/backup`)).arrayBuffer())
    await restore(b, zip)
    assert.deepEqual(pricesOf(await first(b)), PRICES)
  } finally {
    a.stop()
    b.stop()
  }
})

test('#1148 Bericht: Kaltmiete je Jahr gleich dem Soll des Mietkontos; mit Kaufpreis ändert sich keine andere Zahl', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const p = await first(s)
    await tenantAt(s, p.id)
    const urls = ['/api/taxreport/2025', '/api/settlement/2025', '/api/rentledger/2025', '/api/tax/overview/years', '/api/rent-history']
    const all = () => Promise.all(urls.map((u) => s.api<unknown>(u)))
    const before = await all()
    await putJson(s, `/api/properties/${p.id}`, PRICES)
    assert.deepEqual(await all(), before)
    const r = await s.api<PropertyReturn>(`/api/property-return?property=${p.id}`)
    assert.deepEqual(r.years.map((y) => y.year), [2024, 2025, 2026])
    for (const y of r.years) {
      const ledger = await s.api<RentLedger>(`/api/rentledger/${y.year}`)
      assert.equal(y.rentCents, ledger.rows.reduce((a, x) => a + x.baseRentYearCents + (x.parkingRentYearCents ?? 0), 0), `${y.year}`)
      assert.equal(y.priceCents, 40_000_000, 'ohne Eigennutzung der ganze Kaufpreis')
    }
    assert.equal((await fetch(`${s.base}/api/property-return?property=gibt-es-nicht`)).status, 404)
  })
})

test('#1148 Geldfluss: Einnahmen gleich den Zahlungen des Mietkontos, Kosten gleich der Steuerübersicht, Rendite nach Kosten 5,18 %', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const p = await first(s)
    await putJson(s, `/api/properties/${p.id}`, { purchasePriceCents: 40_000_000, purchaseCostsCents: 4_000_000 })
    const unit = await post<Unit>(s, '/api/units', { propertyId: p.id, name: 'EG', areaM2: 80, participates: true })
    const tenancy = await post<{ id: string }>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'A', persons: 1, start: '2025-01-01', end: null, baseRents: [{ from: '2025-01', monthlyCents: 220000 }], prepayments: [] })
    for (let m = 1; m <= 12; m++) await post(s, '/api/payments', { tenancyId: tenancy.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 220000 })
    const cost = (description: string, amountCents: number) => post<{ id: string }>(s, '/api/costitems', { propertyId: p.id, period: '2025-01', category: 'Nicht umlagefähig', description, amountCents, key: 'area' })
    await cost('Reparatur Dach', 360_000)
    const interest = await cost('Darlehenszinsen', 900_000)
    const r = await s.api<PropertyReturn>(`/api/property-return?property=${p.id}`)
    const y = r.cash.find((c) => c.year === 2025)
    if (!y?.ok) assert.fail('2025 fehlt')
    const tax = await s.api<{ income: { paidCents: number }; expenses: { totalCents: number } }>('/api/taxreport/2025')
    assert.deepEqual([y.lines.rent, y.lines.taxCosts], [tax.income.paidCents, tax.expenses.totalCents])
    assert.deepEqual([incomeOf(y.lines), costsOf(y.lines), flowOf(y.lines)], [2_640_000, 360_000, 2_280_000])
    assert.deepEqual(y.financing.map((f) => f.costItemId), [interest.id])
    assert.equal(returnRows([r]).find((x) => x.year === 2025)?.netHundredths, 518)
  })
})
