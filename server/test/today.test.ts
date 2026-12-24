// Der heutige Tag nach der Ortszeit des Rechners, nicht nach UTC: Kurz nach Mitternacht hielt der Server sonst den Vortag für heute.
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { localDay, localStamp } from '../../shared/today.ts'
import { serverDay } from '../src/testToday.ts'
import { withEnv } from '../testing/api.ts'
import { house, json, ok } from '../testing/dispatchHouse.ts'

const zone = process.env.TZ
afterEach(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone })

test('localDay: der Kalendertag der Ortszeit, im Winter, im Sommer und zum Jahreswechsel', () => {
  process.env.TZ = 'Europe/Berlin'
  assert.equal(localDay(new Date('2026-12-23T22:59:59Z')), '2026-12-23')
  assert.equal(localDay(new Date('2026-12-23T23:00:00Z')), '2026-12-24')
  assert.equal(localDay(new Date('2026-07-01T21:59:59Z')), '2026-07-01')
  assert.equal(localDay(new Date('2026-07-01T22:00:00Z')), '2026-07-02')
  assert.equal(localDay(new Date('2026-12-31T23:30:00Z')), '2027-01-01')
  process.env.TZ = 'UTC'
  assert.equal(localDay(new Date('2026-12-31T23:30:00Z')), '2026-12-31')
})

test('localStamp: Tag und Uhrzeit aus derselben Uhr, damit spätere Rechnungen später stehen', () => {
  process.env.TZ = 'Europe/Berlin'
  assert.equal(localStamp(new Date('2026-12-23T23:30:05.007Z')), '2026-12-24T00:30:05.007Z')
  assert.ok(localStamp(new Date('2026-12-23T23:30:00Z')) < localStamp(new Date('2026-12-24T09:00:00Z')))
})

test('serverDay: die Ortszeit, sonst der Testgriff NKA_TEST_TODAY', () => {
  process.env.TZ = 'Europe/Berlin'
  const now = new Date('2026-12-23T23:30:00Z')
  assert.equal(serverDay(now, undefined), '2026-12-24')
  assert.equal(serverDay(now, '2026-01-02'), '2026-01-02')
})

// Je nach Uhrzeit eine Zeitzone, deren Tag gerade ein anderer ist als in UTC: 14 Stunden voraus oder 12 zurück.
const farZone = (now: Date): string => (now.getUTCHours() >= 10 ? 'Etc/GMT-14' : 'Etc/GMT+12')

test('Der Server nimmt den Tag seiner Ortszeit und die an ihm erledigte Arbeit an', async () => {
  const TZ = farZone(new Date())
  await withEnv({ TZ }, async (s) => {
    process.env.TZ = TZ
    const now = new Date()
    const day = localDay(now)
    assert.notEqual(day, now.toISOString().slice(0, 10))
    assert.equal((await s.api<{ today: string }>('/api/upcoming')).today, day)
    const { eg } = await house(s)
    await ok(await json(s, 'POST', '/api/works', { unitId: eg.id, kind: 'repair', doneOn: day, description: 'Fenster' }), 201)
    const next = localDay(new Date(now.getTime() + 86_400_000))
    assert.equal((await json(s, 'POST', '/api/works', { unitId: eg.id, kind: 'repair', doneOn: next, description: 'Morgen' })).status, 400)
  })
})
