// Mehrere Kostenpositionen gemeinsam ändern und löschen (#1012, Entwurf 2026-12-19-kosten-mehrfachauswahl-design.md):
// `PUT /api/cost-items/bulk` und `POST /api/cost-items/delete`, ganz oder gar nicht, ein Eintrag im Verlauf.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, Property, Unit } from '../../shared/types.ts'
import { costItemMark } from '../../shared/costBulk.ts'
import { startServer, type Server } from '../testing/api.ts'
import { journalOf, newest, revert } from '../testing/revert.ts'

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const errorOf = async (r: Response): Promise<string> => String(((await r.json()) as { error?: string }).error)
const seen = (list: readonly CostItem[]) => list.map((c) => ({ id: c.id, mark: costItemMark(c) }))
const listed = (s: Server) => s.api<CostItem[]>('/api/costItems')
const byId = async (s: Server) => new Map((await listed(s)).map((c) => [c.id, c]))

async function stock(s: Server): Promise<{ unit: Unit; items: CostItem[] }> {
  const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
  await post(s, '/api/tenancies', { unitId: unit.id, tenantName: 'A', persons: 2, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }] })
  const items: CostItem[] = []
  for (const [category, key] of [['Hauswart', 'area'], ['Gartenpflege', 'units'], ['Gebäudereinigung', 'area']] as const) {
    items.push(await post<CostItem>(s, '/api/costItems', { period: '2025-01', category, description: category, amountCents: 30000, key }))
  }
  return { unit, items }
}

test('Umlageschlüssel für alle in einem Schritt: ein Eintrag im Verlauf, Rücksprung nimmt alle zurück', async () => {
  const s = await startServer()
  try {
    const { items } = await stock(s)
    const before = (await journalOf(s, '?limit=50')).length
    const res = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen(items), change: { key: 'persons' } })
    assert.equal(res.status, 200, await res.clone().text())
    assert.equal(((await res.json()) as CostItem[]).length, 3)
    assert.deepEqual((await listed(s)).map((c) => c.key), ['persons', 'persons', 'persons'])
    assert.deepEqual((await listed(s)).map((c) => c.amountCents), [30000, 30000, 30000], 'Beträge bleiben')
    const after = await journalOf(s, '?limit=50')
    assert.equal(after.length, before + 1, 'eine Gruppe im Verlauf')
    assert.match((await newest(s)).title, /gemeinsam geändert/)
    await revert(s, (await newest(s)).id, 'including')
    assert.deepEqual((await listed(s)).map((c) => c.key), ['area', 'units', 'area'])
  } finally {
    s.stop()
  }
})

test('eine Position, für die die Änderung nicht gilt, lehnt alles ab', async () => {
  const s = await startServer()
  try {
    const { unit, items } = await stock(s)
    const direct = await post<CostItem>(s, '/api/costItems', { period: '2025-01', category: 'Wasser/Abwasser', description: 'Wasser EG', amountCents: 5000, key: 'direct', directUnitId: unit.id })
    const res = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen([...items, direct]), change: { key: 'units' } })
    assert.equal(res.status, 400)
    assert.match(await errorOf(res), /„Wasser EG“.*eigene Angaben.*Gespeichert wurde nichts/)
    assert.deepEqual((await listed(s)).map((c) => c.key), ['area', 'units', 'area', 'direct'], 'nichts geändert')
    assert.equal((await byId(s)).get(direct.id)?.directUnitId, unit.id)
    const heating = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen(items), change: { key: 'direct' } })
    assert.equal(heating.status, 400, 'nur Fläche, Personen, Einheiten')
    assert.equal((await send(s, 'PUT', '/api/cost-items/bulk', { items: [], change: { key: 'area' } })).status, 400)
    assert.equal((await send(s, 'PUT', '/api/cost-items/bulk', { items: seen(items), change: {} })).status, 400)
    const twice = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen([items[0] ?? assert.fail(), items[0] ?? assert.fail()]), change: { key: 'units' } })
    assert.equal(twice.status, 400, 'doppelte Kennung')
  } finally {
    s.stop()
  }
})

test('abgeschlossener Zeitraum: Ändern und Löschen lehnen ab, nichts geschrieben', async () => {
  const s = await startServer()
  try {
    const { items } = await stock(s)
    const open = await post<CostItem>(s, '/api/costItems', { period: '2026-01', category: 'Hauswart', description: 'Hauswart 2026', amountCents: 30000, key: 'area' })
    const closed = await send(s, 'POST', '/api/settlement/2025/close', {})
    assert.equal(closed.status, 201, await closed.clone().text())
    const change = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen([open, ...items]), change: { key: 'persons' } })
    assert.equal(change.status, 409)
    assert.match(await errorOf(change), /abgeschlossen.*Hauswart.*einzeln/s)
    const del = await send(s, 'POST', '/api/cost-items/delete', { items: seen([open, ...items]) })
    assert.equal(del.status, 409)
    const now = await listed(s)
    assert.equal(now.length, 4, 'nichts gelöscht')
    assert.deepEqual(now.map((c) => c.key), ['area', 'units', 'area', 'area'], 'nichts geändert')
  } finally {
    s.stop()
  }
})

test('veralteter Stand: 409 stale, nichts geschrieben', async () => {
  const s = await startServer()
  try {
    const { items } = await stock(s)
    const [first, second] = items
    if (!first || !second) assert.fail('Positionen fehlen')
    await s.api(`/api/costItems/${second.id}`, { method: 'PUT', body: JSON.stringify({ description: 'anderswo geändert' }) })
    const res = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen([first, second]), change: { key: 'persons' } })
    assert.equal(res.status, 409)
    assert.equal(((await res.json()) as { stale?: boolean }).stale, true)
    assert.equal((await byId(s)).get(first.id)?.key, 'area')
    const del = await send(s, 'POST', '/api/cost-items/delete', { items: seen([first, second]) })
    assert.equal(del.status, 409)
    assert.equal((await listed(s)).length, 3)
    const gone = await send(s, 'POST', '/api/cost-items/delete', { items: [{ id: 'gibt-es-nicht', mark: costItemMark(first) }] })
    assert.equal(gone.status, 404)
    // Gegenprüfung S3: ohne Stand keine Änderung
    const blind = await send(s, 'PUT', '/api/cost-items/bulk', { items: [{ id: first.id }], change: { key: 'persons' } })
    assert.equal(blind.status, 400)
    assert.equal((await byId(s)).get(first.id)?.key, 'area')
  } finally {
    s.stop()
  }
})

test('Position eines anderen Objekts: 409, nichts geschrieben', async () => {
  const s = await startServer()
  try {
    const { items } = await stock(s)
    const other = await post<Property>(s, '/api/properties', { name: 'Gartenweg 3', kind: 'mfh' })
    const res = await send(s, 'PUT', `/api/cost-items/bulk?property=${other.id}`, { items: seen(items), change: { key: 'persons' } })
    assert.equal(res.status, 409, await res.clone().text())
    assert.match(await errorOf(res), /Gartenweg 3/)
    const del = await send(s, 'POST', `/api/cost-items/delete?property=${other.id}`, { items: seen(items) })
    assert.equal(del.status, 409)
    assert.equal((await s.api<CostItem[]>(`/api/costItems?property=${items[0]?.propertyId ?? ''}`)).length, 3)
  } finally {
    s.stop()
  }
})

test('Löschen in einem Schritt: ein Eintrag im Verlauf, Rücksprung holt alle zurück', async () => {
  const s = await startServer()
  try {
    const { items } = await stock(s)
    const before = (await journalOf(s, '?limit=50')).length
    const res = await send(s, 'POST', '/api/cost-items/delete', { items: seen(items.slice(0, 2)) })
    assert.equal(res.status, 200, await res.clone().text())
    assert.deepEqual(await res.json(), { deleted: 2 })
    assert.deepEqual((await listed(s)).map((c) => c.description), ['Gebäudereinigung'])
    assert.equal((await journalOf(s, '?limit=50')).length, before + 1)
    assert.match((await newest(s)).title, /gelöscht/)
    await revert(s, (await newest(s)).id, 'including')
    assert.equal((await listed(s)).length, 3)
  } finally {
    s.stop()
  }
})

test('Löschen mit Abzug beim Betriebsstrom: Abzug zuerst, sonst lehnt die Stromrechnung ab', async () => {
  const s = await startServer()
  try {
    const { items } = await stock(s)
    // Die Stromrechnung, aus der ein Abzug gerechnet wurde, lässt sich nicht vor dem Abzug löschen (costItemCollection.remove)
    const general = await post<CostItem>(s, '/api/costItems', { period: '2025-01', category: 'Beleuchtung/Allgemeinstrom', description: 'Strom', amountCents: 40000, key: 'area' })
    const deduction = await post<CostItem>(s, '/api/costItems', { period: '2025-01', category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug Betriebsstrom', amountCents: -5000, key: 'area', operatingPower: 'deduction', operatingPowerGeneralId: general.id, operatingPowerBasis: 'Pumpe 45 W' })
    assert.equal(deduction.operatingPower, 'deduction', 'Vorbedingung: Abzug angelegt')
    const alone = await send(s, 'POST', '/api/cost-items/delete', { items: seen([...items, general]) })
    assert.equal(alone.status, 400, await alone.clone().text())
    assert.match(await errorOf(alone), /Abzug/)
    assert.equal((await listed(s)).length, 5, 'nichts gelöscht')
    // Gegenprüfung M4: beide ausgewählt, die Rechnung vorn in der Liste
    const both = await send(s, 'POST', '/api/cost-items/delete', { items: seen([general, deduction]) })
    assert.equal(both.status, 200, await both.clone().text())
    assert.equal((await listed(s)).length, 3)
  } finally {
    s.stop()
  }
})

test('Umlageschlüssel: Stromrechnung mit Abzug bleibt außen vor', async () => {
  const s = await startServer()
  try {
    await stock(s)
    const general = await post<CostItem>(s, '/api/costItems', { period: '2025-01', category: 'Beleuchtung/Allgemeinstrom', description: 'Strom', amountCents: 40000, key: 'area' })
    await post<CostItem>(s, '/api/costItems', { period: '2025-01', category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug Betriebsstrom', amountCents: -5000, key: 'area', operatingPower: 'deduction', operatingPowerGeneralId: general.id, operatingPowerBasis: 'Pumpe 45 W' })
    const res = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen([general]), change: { key: 'persons' } })
    assert.equal(res.status, 400)
    assert.match(await errorOf(res), /„Strom“.*Abzug/)
  } finally {
    s.stop()
  }
})

test('Jahr der Zahlung für alle eines Zeitraums über zwei Kalenderjahre', async () => {
  const s = await startServer()
  try {
    const [property] = await s.api<{ id: string }[]>('/api/properties')
    const id = property?.id ?? assert.fail('kein Objekt')
    const rules = { startMonth: 7, changes: [] }
    const preview = await s.api<{ token: string }>(`/api/properties/${id}/period/preview`, { method: 'POST', body: JSON.stringify({ rules }) })
    await s.api(`/api/properties/${id}/period`, { method: 'PUT', body: JSON.stringify({ rules, answers: { understood: true, token: preview.token } }) })
    const a = await post<CostItem>(s, '/api/costItems', { period: '2025-07', category: 'Hauswart', description: 'Hauswart', amountCents: 30000, key: 'area', taxYear: 2025 })
    const b = await post<CostItem>(s, '/api/costItems', { period: '2025-07', category: 'Gartenpflege', description: 'Garten', amountCents: 20000, key: 'area', taxYear: 2025 })
    const res = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen([a, b]), change: { taxYear: 2026 } })
    assert.equal(res.status, 200, await res.clone().text())
    assert.deepEqual((await listed(s)).map((c) => c.taxYear), [2026, 2026])
    const outside = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen(await listed(s)), change: { taxYear: 2024 } })
    assert.equal(outside.status, 400)
    assert.deepEqual((await listed(s)).map((c) => c.taxYear), [2026, 2026])
    const paid = await s.api<CostItem>(`/api/costItems/${a.id}`, { method: 'PUT', body: JSON.stringify({ paidOn: '2025-08-01', confirmPaidOn: true }) })
    const withPaid = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen([paid, ...(await listed(s)).filter((c) => c.id !== a.id)]), change: { taxYear: 2025 } })
    assert.equal(withPaid.status, 400)
    assert.match(await errorOf(withPaid), /Zahlungsdatum/)
  } finally {
    s.stop()
  }
})

test('Jahr der Zahlung im Kalenderjahr: abgelehnt', async () => {
  const s = await startServer()
  try {
    const { items } = await stock(s)
    const res = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen(items), change: { taxYear: 2025 } })
    assert.equal(res.status, 400)
    assert.match(await errorOf(res), /Kalenderjahr/)
  } finally {
    s.stop()
  }
})

// Durchsicht vor dem PR, K8: die Obergrenze, bevor eine Kennung nachgeschlagen wird
test('mehr als 1000 Positionen: 400 mit Satz', async () => {
  const s = await startServer()
  try {
    const { items } = await stock(s)
    const many = Array.from({ length: 1001 }, (_, n) => ({ id: `x${n}`, mark: 'm' }))
    const res = await send(s, 'POST', `/api/cost-items/delete?property=${items[0]?.propertyId ?? ''}`, { items: many })
    assert.equal(res.status, 400)
    assert.match(await errorOf(res), /höchstens 1000/)
  } finally {
    s.stop()
  }
})

test('der Stand ist ein kurzer Prüfwert, auch bei langer Notiz', async () => {
  const s = await startServer()
  try {
    const { items } = await stock(s)
    const [first] = items
    if (!first) assert.fail('Position fehlt')
    const noted = await s.api<CostItem>(`/api/costItems/${first.id}`, { method: 'PUT', body: JSON.stringify({ note: 'x'.repeat(2000) }) })
    const [row] = seen([noted])
    assert.ok((row?.mark.length ?? 99) <= 16)
    const res = await send(s, 'PUT', '/api/cost-items/bulk', { items: seen([noted]), change: { key: 'persons' } })
    assert.equal(res.status, 200, await res.clone().text())
  } finally {
    s.stop()
  }
})
