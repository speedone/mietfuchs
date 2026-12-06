// Umsatzsteuer nachtragen (#316, Plan S1-4.3, Spezifikation Stelle 68): `PUT /api/cost-items/input-vat` setzt die
// enthaltene Umsatzsteuer vieler Positionen in einem Schritt, als **eine** Gruppe im Verlauf; ein Rücksprung nimmt alle
// zurück. Eine falsche Angabe lehnt alles ab, und nur die drei Angaben ändern sich.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, Property } from '../../shared/types.ts'
import { startServer, type Server } from '../testing/api.ts'
import { journalOf, newest, revert } from '../testing/revert.ts'

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

async function items(s: Server): Promise<CostItem[]> {
  await post(s, '/api/units', { name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' })
  const out: CostItem[] = []
  for (const [category, amountCents] of [['Hauswart', 238000], ['Wasser/Abwasser', 53500], ['Grundsteuer', 80000]] as const) {
    out.push(await post<CostItem>(s, '/api/costItems', { period: '2026-01', category, description: category, amountCents, key: 'area' }))
  }
  return out
}

test('Speichern in einem Schritt: ein Eintrag im Verlauf, Rücksprung nimmt alle zurück', async () => {
  const s = await startServer()
  try {
    const [caretaker, water, groundTax] = await items(s)
    if (!caretaker || !water || !groundTax) assert.fail('Positionen fehlen')
    const before = (await journalOf(s, '?limit=50')).length
    const res = await send(s, 'PUT', '/api/cost-items/input-vat', { items: [
      { id: caretaker.id, inputVatCents: 38000, inputVatByRate: null, invoiceDate: '2026-03-01' },
      { id: water.id, inputVatCents: 3500, inputVatByRate: [{ rate: 7, included: false, netCents: 50000, vatCents: 3500 }], invoiceDate: null },
      { id: groundTax.id, inputVatCents: 0, inputVatByRate: null, invoiceDate: null },
    ] })
    assert.equal(res.status, 200, await res.clone().text())
    const saved = new Map((await s.api<CostItem[]>('/api/costItems')).map((c) => [c.id, c]))
    assert.equal(saved.get(caretaker.id)?.inputVatCents, 38000)
    assert.equal(saved.get(caretaker.id)?.invoiceDate, '2026-03-01')
    assert.deepEqual(saved.get(water.id)?.inputVatByRate, [{ rate: 7, included: false, netCents: 50000, vatCents: 3500 }])
    assert.equal(saved.get(groundTax.id)?.inputVatCents, 0)
    assert.equal(saved.get(caretaker.id)?.amountCents, 238000, 'der Betrag bleibt')
    const after = await journalOf(s, '?limit=50')
    assert.equal(after.length, before + 1, `eine Gruppe im Verlauf: ${JSON.stringify(after.map((g) => [g.id, g.title]))}`)
    const top = await newest(s)
    await revert(s, top.id, 'including')
    const back = await s.api<CostItem[]>('/api/costItems')
    assert.deepEqual(back.map((c) => c.inputVatCents ?? null), [null, null, null])
  } finally {
    s.stop()
  }
})

test('eine falsche Angabe lehnt alles ab, nichts gespeichert', async () => {
  const s = await startServer()
  try {
    const [caretaker, water] = await items(s)
    if (!caretaker || !water) assert.fail('Positionen fehlen')
    const res = await send(s, 'PUT', '/api/cost-items/input-vat', { items: [
      { id: caretaker.id, inputVatCents: 38000, inputVatByRate: null, invoiceDate: null },
      { id: water.id, inputVatCents: 99999, inputVatByRate: null, invoiceDate: null },
    ] })
    assert.equal(res.status, 400)
    assert.match(((await res.json()) as { error: string }).error, /Wasser\/Abwasser.*zwischen 0 € und dem Betrag/)
    assert.deepEqual((await s.api<CostItem[]>('/api/costItems')).map((c) => c.inputVatCents ?? null), [null, null, null])
    const gone = await send(s, 'PUT', '/api/cost-items/input-vat', { items: [{ id: 'gibt-es-nicht', inputVatCents: 0, inputVatByRate: null, invoiceDate: null }] })
    assert.equal(gone.status, 404)
    const empty = await send(s, 'PUT', '/api/cost-items/input-vat', { items: [] })
    assert.equal(empty.status, 400)
  } finally {
    s.stop()
  }
})

// Durchsicht S1-4: Wie beim Ändern einer Position prüft der Server jede Position gegen `?property=` (`requireInProperty`).
// Eine Position eines anderen Objekts lehnt alles ab, gespeichert wird nichts.
test('eine Position eines anderen Objekts: 409, nichts gespeichert', async () => {
  const s = await startServer()
  try {
    const [caretaker, water] = await items(s)
    if (!caretaker || !water) assert.fail('Positionen fehlen')
    const other = await post<Property>(s, '/api/properties', { name: 'Gartenweg 3', kind: 'mfh' })
    const res = await send(s, 'PUT', `/api/cost-items/input-vat?property=${other.id}`, { items: [
      { id: caretaker.id, inputVatCents: 38000, inputVatByRate: null, invoiceDate: null },
    ] })
    assert.equal(res.status, 409, await res.clone().text())
    assert.match(String((await res.json() as { error?: string }).error), /Gartenweg 3/)
    const mine = await send(s, 'PUT', `/api/cost-items/input-vat?property=${caretaker.propertyId}`, { items: [
      { id: water.id, inputVatCents: 3500, inputVatByRate: null, invoiceDate: null },
    ] })
    assert.equal(mine.status, 200, await mine.clone().text())
    const saved = new Map((await s.api<CostItem[]>(`/api/costItems?property=${caretaker.propertyId}`)).map((c) => [c.id, c]))
    assert.equal(saved.get(caretaker.id)?.inputVatCents ?? null, null)
    assert.equal(saved.get(water.id)?.inputVatCents, 3500)
  } finally {
    s.stop()
  }
})
