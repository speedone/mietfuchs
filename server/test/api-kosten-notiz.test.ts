// Notiz an der Kostenposition (Discussion #703): eine Gedächtnisstütze des Vermieters, etwa wie eine Rechnung aufgeteilt
// oder hergeleitet ist. Hier über die echten Routen: Speichern und Lesen, Leer heißt keine Notiz, ein Teilrumpf lässt sie
// stehen, was zu lang oder kein Text ist, lehnt der Server mit Satz ab, und in Abrechnung, eingefrorenem Stand, Export
// und Steuer steht sie nirgends.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorFrom, jsonOf, startServer, type Server } from '../testing/api.ts'
import { COST_NOTE_MAX } from '../../shared/costItem.ts'
import type { CostItem, Unit } from '../../shared/types.ts'

const send = (s: Server, route: string, method: string, body?: unknown) =>
  fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

const grundsteuer = { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 48000, key: 'area' }

async function only(s: Server): Promise<CostItem> {
  const [item, ...rest] = await s.api<CostItem[]>('/api/costItems')
  assert.equal(rest.length, 0, 'genau eine Position')
  return item ?? assert.fail('Die Position fehlt in der Liste')
}

test('Notiz: gespeichert und gelesen, getrimmt, ein PUT ohne sie lässt sie stehen, leer oder null entfernt sie', async () => {
  const s = await startServer()
  try {
    const r = await send(s, '/api/costItems', 'POST', { ...grundsteuer, note: '  Bescheid kommt im März; 2/3 Haus A, 1/3 Haus B.\n' })
    assert.equal(r.status, 201, await r.clone().text())
    const created = await jsonOf<CostItem>(r)
    assert.equal(created.note, 'Bescheid kommt im März; 2/3 Haus A, 1/3 Haus B.')
    assert.equal((await only(s)).note, 'Bescheid kommt im März; 2/3 Haus A, 1/3 Haus B.')

    const p = await send(s, `/api/costItems/${created.id}`, 'PUT', { amountCents: 50000 })
    assert.equal(p.status, 200, await p.clone().text())
    assert.equal((await only(s)).note, 'Bescheid kommt im März; 2/3 Haus A, 1/3 Haus B.')

    assert.equal((await send(s, `/api/costItems/${created.id}`, 'PUT', { note: '   ' })).status, 200)
    assert.equal('note' in await only(s), false, 'leer heißt keine Notiz')

    await send(s, `/api/costItems/${created.id}`, 'PUT', { note: 'wieder da' })
    assert.equal((await only(s)).note, 'wieder da')
    assert.equal((await send(s, `/api/costItems/${created.id}`, 'PUT', { note: null })).status, 200)
    assert.equal('note' in await only(s), false, 'null entfernt die Notiz')
  } finally {
    s.stop()
  }
})

test('Notiz: ohne Angabe fehlt das Feld', async () => {
  const s = await startServer()
  try {
    const created = await jsonOf<CostItem>(await send(s, '/api/costItems', 'POST', grundsteuer))
    assert.equal('note' in created, false)
    assert.equal('note' in await only(s), false)
  } finally {
    s.stop()
  }
})

test('Notiz: zu lang oder kein Text wird mit Satz abgelehnt, nichts gespeichert', async () => {
  const s = await startServer()
  try {
    const lang = await send(s, '/api/costItems', 'POST', { ...grundsteuer, note: 'x'.repeat(COST_NOTE_MAX + 1) })
    assert.equal(lang.status, 400)
    assert.match(await errorFrom(lang), /Die Notiz ist zu lang \(höchstens 2\.000 Zeichen\)\./)
    const zahl = await send(s, '/api/costItems', 'POST', { ...grundsteuer, note: 42 })
    assert.equal(zahl.status, 400)
    assert.match(await errorFrom(zahl), /Die Notiz ist kein Text\./)
    assert.deepEqual(await s.api<CostItem[]>('/api/costItems'), [])
    const genau = await send(s, '/api/costItems', 'POST', { ...grundsteuer, note: 'x'.repeat(COST_NOTE_MAX) })
    assert.equal(genau.status, 201, 'genau an der Grenze geht')
  } finally {
    s.stop()
  }
})

test('Notiz: steht nicht in Abrechnung, eingefrorenem Stand, Export, Anschreiben und Steuer', async () => {
  const s = await startServer()
  try {
    const NOTIZ = 'GEHEIM-703 Herleitung nur für mich'
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    await s.api('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'A', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }] }) })
    const created = await jsonOf<CostItem>(await send(s, '/api/costItems', 'POST', { ...grundsteuer, note: NOTIZ }))
    assert.equal(created.note, NOTIZ, 'Vorbedingung: die Notiz ist gespeichert')
    const without = async (route: string) => {
      const r = await send(s, route, 'GET')
      assert.equal(r.status, 200, `${route}: ${r.status}`)
      assert.ok(!(await r.text()).includes('GEHEIM-703'), `${route} nennt die Notiz`)
    }
    const routes = ['/api/settlement/2025', '/api/settlement/2025/export?format=json', '/api/settlement/2025/export?format=csv', '/api/settlement/2025/letters', '/api/taxreport/2025']
    for (const route of routes) await without(route)
    const closed = await send(s, '/api/settlement/2025/close', 'POST', {})
    assert.equal(closed.status, 201, await closed.clone().text())
    assert.ok(!(await closed.text()).includes('GEHEIM-703'), 'die Antwort des Abschlusses nennt die Notiz')
    for (const route of routes) await without(route)
  } finally {
    s.stop()
  }
})
