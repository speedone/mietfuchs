// „Demnächst fällig“, Kalenderdatei und Abo nennen die Frist der getrennten Heizkostenabrechnung (#1233), je Heizperiode einmal.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withEnv, type Server } from '../testing/api.ts'
import { house, json, ok, separatePlant } from '../testing/dispatchHouse.ts'
import type { UpcomingDeadline, UpcomingDeadlines } from '../../shared/types.ts'

type SettlementItem = Extract<UpcomingDeadline, { kind: 'settlement' }>
const itemsOf = async (s: Server) => (await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i): i is SettlementItem => i.kind === 'settlement')
const heatingOf = async (s: Server) => (await itemsOf(s)).filter((i) => i.id.startsWith('settlement:heating:'))

test('Frist der Heizperiode Mai bis April: einmal, mit ihrem Zeitraum, bis sie an jeden Mieter versandt ist', () => withEnv({ NKA_TEST_TODAY: '2027-03-15' }, async (s) => {
  const { b, propertyId } = await house(s)
  const plant = await separatePlant(s)
  const url = `/api/heating-settlement/${plant.id}/2025-05`
  const item = { kind: 'settlement', id: `settlement:heating:${plant.id}:2025-05`, date: '2027-04-30', period: '2026-01', label: '2025/2026', heating: `${plant.id}|2025-05` }
  assert.deepEqual(await heatingOf(s), [{ ...item, closed: false }])
  // Die Abrechnung des Objekts bleibt daneben stehen
  assert.deepEqual((await itemsOf(s)).filter((i) => i.heating === undefined).map((i) => i.id), ['settlement:2025-01'])
  await ok(await json(s, 'POST', `${url}/close`, {}), 201)
  assert.deepEqual(await heatingOf(s), [{ ...item, closed: true }])
  await ok(await json(s, 'PUT', `${url}/close`, { sentAt: '2027-03-01' }))
  assert.deepEqual(await heatingOf(s), [])
  await ok(await json(s, 'PUT', `${url}/dispatch/${b.id}`, { ownDate: true, sentAt: null }))
  assert.deepEqual(await heatingOf(s), [{ ...item, closed: true, missing: ['Berger'] }])
  // Beim Archivieren steht der fehlende Versand ebenfalls nur einmal; Nachzahlungen aus ihr sind eigene Posten
  const { items } = await s.api<{ items: { kind: string; text: string }[] }>(`/api/properties/${propertyId}/archive-check?archivedOn=2027-03-15&reason=verkauft`)
  assert.deepEqual(items.filter((i) => i.kind === 'settlement' && i.text.includes('2025/2026')).map((i) => i.text), ['Heizkostenabrechnung 2025/2026 ist an Berger noch nicht versandt (Frist bis 30.04.2027).'])
}))

test('Außerhalb der 90 Tage noch nicht, nach Ablauf weiter', async () => {
  for (const [day, count] of [['2027-01-29', 0], ['2027-01-30', 1], ['2027-05-20', 1]] as const) {
    await withEnv({ NKA_TEST_TODAY: day }, async (s) => {
      await house(s)
      await separatePlant(s)
      assert.equal((await heatingOf(s)).length, count, day)
    })
  }
})

test('Kalenderdatei und Abo: ein Termin je Heizperiode, auch der laufenden; Mieter nur mit Namen', () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  const { b } = await house(s)
  const plant = await separatePlant(s)
  const url = `/api/heating-settlement/${plant.id}/2025-05`
  await ok(await json(s, 'POST', `${url}/close`, { sentAt: '2026-06-20' }), 201)
  await ok(await json(s, 'PUT', `${url}/dispatch/${b.id}`, { ownDate: true, sentAt: null }))
  const text = async (path: string) => (await (await fetch(path.startsWith('http') ? path : `${s.base}${path}`)).text()).replace(/\r\n /g, '')
  const titles = (t: string) => t.split('\r\n').filter((l) => l.startsWith('SUMMARY') && l.includes('Heizkostenabrechnung')).map((l) => l.replace(/^.*?(?=Heizkostenabrechnung)/, ''))
  const plain = await text('/api/calendar.ics')
  assert.deepEqual(titles(plain), ['Heizkostenabrechnung 2025/2026 versenden (Frist)', 'Heizkostenabrechnung 2026/2027 versenden (Frist)'])
  assert.ok(plain.includes(`settlement:heating:${plant.id}:2025-05:2027-04-30@mietfuchs`))
  assert.doesNotMatch(plain, /Berger/)
  assert.match(await text('/api/calendar.ics?names=1'), /Noch nicht versendet an: Berger/)
  const feed = await (await json(s, 'POST', '/api/calendar-feed')).json() as Record<string, unknown>
  const address = Object.values(feed).find((v): v is string => typeof v === 'string' && v.includes('/')) ?? assert.fail(JSON.stringify(feed))
  const subscribed = await text(address.replace(/^(webcal|https?):\/\/[^/]+/, ''))
  assert.deepEqual(titles(subscribed), titles(plain))
  assert.doesNotMatch(subscribed, /Berger/)
}))
