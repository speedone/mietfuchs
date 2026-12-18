// Integrationstests gegen den echten Server: Vorwegabzug für Gewerbe (#1015, Schritt 0147). Speichern und Lesen als Betrag
// oder Prozentsatz, die Prüfungen des Repositorys (400 mit Satz), das Wegfallen beim Wechsel auf einen Schlüssel ohne
// Vorwegabzug, die Abrechnung, Rücksprung und Backup.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, Settlement, Tenancy, Unit } from '../../shared/types.ts'
import { type Server, errorFrom, restore, startServer } from '../testing/api.ts'
import { journalOf, revert } from '../testing/revert.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'PUT', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const items = (s: Server) => s.api<CostItem[]>('/api/costItems')

async function refused(res: Response, pattern: RegExp): Promise<void> {
  assert.equal(res.status, 400, await res.clone().text())
  assert.match(await errorFrom(res), pattern)
}

// Ein Laden und zwei Wohnungen mit je 50 m².
async function house(s: Server): Promise<{ shop: Tenancy, a: Tenancy, b: Tenancy }> {
  const rent = async (name: string, kind?: 'gewerbe') => {
    const u = await post<Unit>(s, '/api/units', { name, areaM2: 50, participates: true, ...(kind ? { kind } : {}) })
    return post<Tenancy>(s, '/api/tenancies', {
      unitId: u.id, tenantName: `Mieter ${name}`, persons: 1, start: '2020-01-01', end: null,
      prepayments: [{ from: '2020-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }],
    })
  }
  return { shop: await rent('Laden', 'gewerbe'), a: await rent('A'), b: await rent('B') }
}
const shareOf = (st: Settlement, tenancyId: string) => st.statements.find((x) => x.tenancyId === tenancyId)?.rows.reduce((sum, r) => sum + r.shareCents, 0)
const base = { year: 2025, category: 'Müllbeseitigung', description: 'Müllabfuhr', amountCents: 100000, key: 'area' }

test('Vorwegabzug: speichern, lesen, abrechnen; ein Teilrumpf lässt ihn stehen, null nimmt ihn heraus', async () => {
  const s = await startServer()
  try {
    const { shop, a, b } = await house(s)
    const item = await post<CostItem>(s, '/api/costItems', { ...base, commercialShare: { mode: 'percent', basisPoints: 3000 } })
    assert.deepEqual(item.commercialShare, { mode: 'percent', basisPoints: 3000 })
    assert.deepEqual((await items(s)).find((c) => c.id === item.id)?.commercialShare, { mode: 'percent', basisPoints: 3000 }, 'gelesen wie gespeichert')
    const st = await s.api<Settlement>('/api/settlement/2025')
    assert.equal(shareOf(st, shop.id), 30000)
    assert.equal(shareOf(st, a.id), 35000)
    assert.equal(shareOf(st, b.id), 35000)
    assert.equal((await put<CostItem>(s, `/api/costItems/${item.id}`, { description: 'Müll' })).commercialShare?.mode, 'percent')
    const amount = await put<CostItem>(s, `/api/costItems/${item.id}`, { commercialShare: { mode: 'amount', amountCents: 25000 } })
    assert.deepEqual(amount.commercialShare, { mode: 'amount', amountCents: 25000 })
    assert.equal(shareOf(await s.api<Settlement>('/api/settlement/2025'), shop.id), 25000)
    const off = await put<CostItem>(s, `/api/costItems/${item.id}`, { commercialShare: null })
    assert.equal(off.commercialShare, undefined)
    assert.equal((await items(s)).find((c) => c.id === item.id)?.commercialShare, undefined)
  } finally {
    s.stop()
  }
})

test('Vorwegabzug: abgelehnt bei Heizkosten, nicht umlagefähig, falschem Schlüssel, Vorzeichen, Höhe und Form', async () => {
  const s = await startServer()
  try {
    await house(s)
    const pct = { commercialShare: { mode: 'percent', basisPoints: 3000 } }
    await refused(await send(s, 'POST', '/api/costItems', { ...base, ...pct, category: 'Heizung und Warmwasser' }), /Heizkostenverordnung/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, ...pct, category: 'Nicht umlagefähig' }), /umlagefähigen/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, ...pct, key: 'direct' }), /nach Fläche, Personen, Einheiten/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'percent', basisPoints: 0 } }), /über 0/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'percent', basisPoints: 10001 } }), /höchstens bei 100/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'amount', amountCents: -500 } }), /Vorzeichen/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'amount', amountCents: 100001 } }), /höher als der Rechnungsbetrag/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'amount', amountCents: 12.5 } }), /ganzen Cent/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'meter' } }), /ganzen Cent/)
    assert.deepEqual(await items(s), [], 'nichts gespeichert')
  } finally {
    s.stop()
  }
})

test('Vorwegabzug: fällt beim Wechsel auf einen Schlüssel ohne Vorwegabzug weg; ausdrücklich genannt 400', async () => {
  const s = await startServer()
  try {
    await house(s)
    const item = await post<CostItem>(s, '/api/costItems', { ...base, commercialShare: { mode: 'percent', basisPoints: 3000 } })
    // Wechsel zwischen Schlüsseln mit Vorwegabzug lässt ihn stehen.
    assert.deepEqual((await put<CostItem>(s, `/api/costItems/${item.id}`, { key: 'persons' })).commercialShare, { mode: 'percent', basisPoints: 3000 })
    const direct = await put<CostItem>(s, `/api/costItems/${item.id}`, { key: 'direct', directUnitId: null })
    assert.equal(direct.commercialShare, undefined)
    await refused(await send(s, 'PUT', `/api/costItems/${item.id}`, { key: 'direct', commercialShare: { mode: 'percent', basisPoints: 3000 } }), /nach Fläche, Personen, Einheiten/)
  } finally {
    s.stop()
  }
})

test('Vorwegabzug: Rücksprung und Backup bringen ihn zurück', async () => {
  const s = await startServer()
  try {
    await house(s)
    const item = await post<CostItem>(s, '/api/costItems', { ...base, commercialShare: { mode: 'amount', amountCents: 25000 } })
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    await put<CostItem>(s, `/api/costItems/${item.id}`, { commercialShare: null })
    const [entry] = await journalOf(s, '?limit=1')
    await revert(s, entry.id)
    assert.deepEqual((await items(s)).find((c) => c.id === item.id)?.commercialShare, { mode: 'amount', amountCents: 25000 })
    await put<CostItem>(s, `/api/costItems/${item.id}`, { commercialShare: { mode: 'percent', basisPoints: 1000 } })
    await restore(s, zip)
    assert.deepEqual((await items(s)).find((c) => c.id === item.id)?.commercialShare, { mode: 'amount', amountCents: 25000 })
  } finally {
    s.stop()
  }
})
