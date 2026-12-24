// „Was offen bleibt“ beim Archivieren (#1230): Versand je Mieter (#699) und Einwendungen (#1016).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withEnv, type Server } from '../testing/api.ts'
import { house, json, ok, post, separatePlant } from '../testing/dispatchHouse.ts'

const itemsOf = async (s: Server, propertyId: string) =>
  (await s.api<{ items: { kind: string; text: string }[] }>(`/api/properties/${propertyId}/archive-check?archivedOn=2026-11-20&reason=verkauft`)).items

test('Archivieren: fehlt der Versand nur an einen Mieter, nennt die Liste ihn; fehlt er allen, keinen', () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  const { b, propertyId } = await house(s)
  const line = async () => (await itemsOf(s, propertyId)).find((i) => i.kind === 'settlement')?.text
  assert.equal(await line(), 'Abrechnung 2025 ist noch nicht versandt (Frist bis 31.12.2026).')
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-01-20' }), 201)
  assert.equal(await line(), undefined)
  await ok(await json(s, 'PUT', `/api/settlement/2025/dispatch/${b.id}`, { ownDate: true, sentAt: null }))
  assert.equal(await line(), 'Abrechnung 2025 ist an Berger noch nicht versandt (Frist bis 31.12.2026).')
}))

test('Archivieren: offene Einwendungen stehen in der Liste, auch nach dem Wiederöffnen; erledigte nicht', () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  const { a, propertyId } = await house(s)
  const lines = async () => (await itemsOf(s, propertyId)).filter((i) => i.kind === 'objection').map((i) => i.text)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-01-20' }), 201)
  const { objections } = await post<{ objections: { id: string }[] }>(s, '/api/settlement/2025/objections', { tenancyId: a.id, receivedOn: '2026-03-01', status: 'open', note: 'Müll' })
  const text = 'Offene Einwendung von Adler gegen die Abrechnung 2025, eingegangen am 01.03.2026.'
  assert.deepEqual(await lines(), [text])
  await ok(await json(s, 'DELETE', '/api/settlement/2025/close'))
  assert.deepEqual(await lines(), [text])
  await ok(await json(s, 'PUT', `/api/settlement/2025/objections/${objections[0]?.id}`, { status: 'done' }))
  assert.deepEqual(await lines(), [])
}))

test('Archivieren: Eine Einwendung gegen die getrennte Heizkostenabrechnung nennt diese', () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  const { a, propertyId } = await house(s)
  const plant = await separatePlant(s)
  const url = `/api/heating-settlement/${plant.id}/2025-05`
  await ok(await json(s, 'POST', `${url}/close`, { sentAt: '2026-06-20' }), 201)
  await ok(await json(s, 'POST', `${url}/objections`, { tenancyId: a.id, receivedOn: '2026-07-01', status: 'open', note: null }), 201)
  assert.match((await itemsOf(s, propertyId)).filter((i) => i.kind === 'objection').map((i) => i.text).join('\n'), /^Offene Einwendung von Adler gegen die Heizkostenabrechnung .*2025.*, eingegangen am 01\.07\.2026\.$/)
}))

test('Archivieren: eine noch nicht versandte getrennte Heizkostenabrechnung steht in der Liste, auch wenn sie nur einem fehlt', () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  const { b, propertyId } = await house(s)
  const plant = await separatePlant(s)
  const url = `/api/heating-settlement/${plant.id}/2025-05`
  const line = async () => (await itemsOf(s, propertyId)).filter((i) => i.kind === 'settlement' && i.text.startsWith('Heizkosten')).map((i) => i.text)
  assert.match((await line()).join('\n'), /^Heizkostenabrechnung .*2025.* ist noch nicht versandt \(Frist bis 30\.04\.2027\)\.$/)
  await ok(await json(s, 'POST', `${url}/close`, { sentAt: '2026-06-20' }), 201)
  assert.deepEqual(await line(), [])
  await ok(await json(s, 'PUT', `${url}/dispatch/${b.id}`, { ownDate: true, sentAt: null }))
  assert.match((await line()).join('\n'), /^Heizkostenabrechnung .* ist an Berger noch nicht versandt/)
  // Ein Übergang vor dem Ende der Heizperiode: Sache des Kaufvertrags
  const early = await s.api<{ items: { text: string }[] }>(`/api/properties/${propertyId}/archive-check?archivedOn=2026-03-31&reason=verkauft`)
  assert.ok(!early.items.some((i) => i.text.startsWith('Heizkostenabrechnung')))
}))

test('Einwendungen eines Mieters für seine Akte: offene und erledigte, fremde nicht', () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  const { a, b } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-01-20' }), 201)
  await ok(await json(s, 'POST', '/api/settlement/2025/objections', { tenancyId: a.id, receivedOn: '2026-03-01', status: 'done', note: null }), 201)
  await ok(await json(s, 'POST', '/api/settlement/2025/objections', { tenancyId: b.id, receivedOn: '2026-03-02', status: 'open', note: null }), 201)
  const of = async (id: string) => (await s.api<{ date: string; period: string; label: string; status: string }[]>(`/api/tenancies/${id}/objections`)).map(({ date, period, label, status }) => ({ date, period, label, status }))
  assert.deepEqual(await of(a.id), [{ date: '2026-03-01', period: '2025-01', label: '2025', status: 'done' }])
  assert.deepEqual(await of(b.id), [{ date: '2026-03-02', period: '2025-01', label: '2025', status: 'open' }])
  assert.equal((await json(s, 'GET', '/api/tenancies/fehlt/objections')).status, 404)
}))
