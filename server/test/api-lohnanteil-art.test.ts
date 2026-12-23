// Art der Arbeitskosten nach § 35a EStG (#698) über die echten Routen: Speichern und Lesen, ein Teilrumpf lässt sie
// stehen, Abrechnung und beide Exporte nennen sie, ein Abschluss ohne Art bleibt, wie er war.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jsonOf, restore, startServer, type Server } from '../testing/api.ts'
import type { CostItem, Settlement, Unit } from '../../shared/types.ts'
import type { SettlementExport } from '../src/settlementExport.ts'

const send = (s: Server, route: string, method: string, body?: unknown) =>
  fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const hauswart = { period: '2025-01', category: 'Hauswart', description: 'Hausmeister', amountCents: 120000, labor35aCents: 100000, key: 'area' }

async function only(s: Server): Promise<CostItem> {
  const items = await s.api<CostItem[]>('/api/costItems')
  assert.equal(items.length, 1)
  return items[0] ?? assert.fail()
}

test('#698 Art: gespeichert und gelesen, ein PUT ohne sie lässt sie stehen, null oder Unbekanntes entfernt sie', async () => {
  const s = await startServer()
  try {
    const created = await jsonOf<CostItem>(await send(s, '/api/costItems', 'POST', { ...hauswart, labor35aKind: 'beschaeftigung' }))
    assert.equal((await only(s)).labor35aKind, 'beschaeftigung')
    await send(s, `/api/costItems/${created.id}`, 'PUT', { amountCents: 130000 })
    assert.equal((await only(s)).labor35aKind, 'beschaeftigung')
    await send(s, `/api/costItems/${created.id}`, 'PUT', { labor35aKind: null })
    assert.equal('labor35aKind' in await only(s), false)
    await send(s, `/api/costItems/${created.id}`, 'PUT', { labor35aKind: 'handwerk' })
    assert.equal((await only(s)).labor35aKind, 'handwerk')
    await send(s, `/api/costItems/${created.id}`, 'PUT', { labor35aKind: 'irgendwas' })
    assert.equal('labor35aKind' in await only(s), false)
  } finally {
    s.stop()
  }
})

test('#698 Art: eine aufgeteilte Rechnung trägt sie an jedem Teil', async () => {
  const s = await startServer()
  try {
    const r = await send(s, '/api/costItems/split', 'POST', { ...hauswart, serviceFrom: '2025-07-01', serviceTo: '2026-06-30', labor35aKind: 'dienstleistung' })
    assert.equal(r.ok, true, await r.clone().text())
    const items = await s.api<CostItem[]>('/api/costItems')
    assert.equal(items.length, 2)
    assert.deepEqual(items.map((i) => i.labor35aKind), ['dienstleistung', 'dienstleistung'])
  } finally {
    s.stop()
  }
})

test('#698 Art: Abrechnung und Exporte trennen, ein Abschluss ohne Art bleibt beim Nachtragen, wie er war', async () => {
  const s = await startServer()
  try {
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    await s.api('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'A', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }] }) })
    const first = await jsonOf<CostItem>(await send(s, '/api/costItems', 'POST', hauswart))
    await send(s, '/api/costItems', 'POST', { ...hauswart, category: 'Gartenpflege', description: 'Garten', amountCents: 50000, labor35aCents: 40000 })
    const csv = async () => (await send(s, '/api/settlement/2025/export?format=csv', 'GET')).text()
    assert.equal((await csv()).includes('Art nach § 35a'), false, 'ohne jede Art die bisherige Kopfzeile')

    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    await send(s, `/api/costItems/${first.id}`, 'PUT', { labor35aKind: 'beschaeftigung' })
    const closed = await s.api<Settlement>('/api/settlement/2025')
    assert.notEqual(closed.closed, null)
    assert.equal('total35aByKind' in (closed.statements[0] ?? {}), false, 'der Abschluss zeigt, was er immer zeigte')
    assert.equal(closed.deviation?.deviations.length ?? 0, 0, 'die Art allein ist keine Abweichung')

    assert.equal((await send(s, '/api/settlement/2025/close', 'DELETE')).ok, true)
    const open = await s.api<Settlement>('/api/settlement/2025')
    assert.deepEqual(open.statements[0]?.total35aByKind, { beschaeftigung: 100000, ohneAngabe: 40000 })
    const json = await s.api<SettlementExport>('/api/settlement/2025/export?format=json')
    assert.equal(json.version, 2)
    assert.deepEqual(json.statements[0]?.total35aByKind, { beschaeftigung: 100000, ohneAngabe: 40000 })
    assert.deepEqual(json.statements[0]?.rows.map((r) => r.labor35aKind), ['beschaeftigung', undefined])
    const lines = (await csv()).replace(/^\uFEFF/, '').split('\r\n')
    assert.match(lines[0] ?? '', /;davon Lohnanteil § 35a;Art nach § 35a$/)
    assert.match(lines[1] ?? '', /;1000,00;Sozialversicherungspflichtige Beschäftigung$/)
    assert.match(lines[2] ?? '', /;400,00;Art nicht angegeben$/)
    assert.ok(lines.filter((l) => l !== '').every((l) => l.split(';').length === 13), 'jede Zeile hat dieselbe Zahl Spalten')
  } finally {
    s.stop()
  }
})

test('#698 Art: Backup und Rücksprung bringen sie zurück, die CSV-Spalte steht hinter der Mieternummer', async () => {
  const s = await startServer()
  try {
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    await s.api('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'A', tenantNumber: 'M-1', persons: 1, start: '2024-01-01', end: null, prepayments: [] }) })
    const item = await jsonOf<CostItem>(await send(s, '/api/costItems', 'POST', { ...hauswart, labor35aKind: 'handwerk' }))
    const kind = async () => (await only(s)).labor35aKind
    const head = (await (await send(s, '/api/settlement/2025/export?format=csv', 'GET')).text()).split('\r\n')[0] ?? ''
    assert.match(head, /;davon Lohnanteil § 35a;Mieternummer;Art nach § 35a$/)
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())

    await send(s, `/api/costItems/${item.id}`, 'PUT', { labor35aKind: 'dienstleistung' })
    assert.equal(await kind(), 'dienstleistung')
    const entries = await s.api<{ id: number }[]>('/api/journal')
    const last = Math.max(...entries.map((e) => e.id))
    const preview = await jsonOf<{ token: string }>(await send(s, `/api/journal/${last}/revert/preview`, 'POST', { mode: 'including' }))
    const back = await send(s, `/api/journal/${last}/revert`, 'POST', { mode: 'including', token: preview.token })
    assert.equal(back.status, 200, await back.clone().text())
    assert.equal(await kind(), 'handwerk')

    await send(s, `/api/costItems/${item.id}`, 'PUT', { labor35aKind: null })
    assert.equal(await kind(), undefined)
    assert.equal((await restore(s, backup)).status, 200)
    assert.equal(await kind(), 'handwerk')
  } finally {
    s.stop()
  }
})
