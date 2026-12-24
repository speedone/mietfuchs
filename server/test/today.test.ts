// Der heutige Tag nach der Ortszeit des Rechners, nicht nach UTC: Kurz nach Mitternacht hielt der Server sonst den Vortag für heute.
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { dayOfStamp, daysBetween, localDay } from '../../shared/today.ts'
import { serverDay, serverNow } from '../src/testToday.ts'
import { withEnv } from '../testing/api.ts'
import { house, json, ok, post } from '../testing/dispatchHouse.ts'
import type { SettlementClaims, Tenancy, Unit } from '../../shared/types.ts'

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

test('dayOfStamp: der örtliche Tag eines Zeitpunkts; reine Tage und Unlesbares bleiben', () => {
  process.env.TZ = 'Europe/Berlin'
  assert.equal(dayOfStamp('2026-01-01T23:30:00.000Z'), '2026-01-02')
  assert.equal(dayOfStamp('2026-01-02T09:00:00.000Z'), '2026-01-02')
  assert.equal(dayOfStamp('2026-01-02'), '2026-01-02')
  assert.equal(dayOfStamp('2026-02-31Tkaputt'), '2026-02-31')
  assert.equal(dayOfStamp('2026-02-30T10:00:00.000Z'), '2026-02-30')
})

test('daysBetween: Kalendertage, auch über Zeitumstellung und Jahreswechsel', () => {
  assert.equal(daysBetween('2026-12-31', '2026-12-31'), 0)
  assert.equal(daysBetween('2027-01-01', '2026-12-31'), -1)
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2)
})

test('serverDay: die Ortszeit, sonst der Testgriff NKA_TEST_TODAY', () => {
  process.env.TZ = 'Europe/Berlin'
  const now = new Date('2026-12-23T23:30:00Z')
  assert.equal(serverDay(now, undefined), '2026-12-24')
  assert.equal(serverDay(now, '2026-01-02'), '2026-01-02')
  assert.equal(serverNow(now, '2026-01-02').toISOString(), '2026-01-01T23:30:00.000Z', 'dieselbe örtliche Uhrzeit am festen Tag')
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

// Mietkonto, Abschluss mit gezahlten Vorauszahlungen und offener Posten, einmal vormittags und einmal um 0:30 Uhr desselben Tages.
async function closedAtClock(clock: string) {
  const out: Record<string, unknown> = {}
  await withEnv({ TZ: 'Europe/Berlin', NKA_TEST_CLOCK: clock, NODE_OPTIONS: `--import=${new URL('../testing/clock.ts', import.meta.url).href}` }, async (s) => {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { unitId: u.id, tenantName: 'Adler', persons: 1, start: '2025-01-01', end: null, prepayments: [{ from: '2025-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] })
    for (let m = 1; m <= 10; m++) await post(s, '/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 80000 })
    await ok(await json(s, 'POST', '/api/payments', { tenancyId: t.id, date: '2026-01-02', amountCents: 10000 }), 201)
    await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area' })
    const asked = await (await json(s, 'POST', '/api/settlement/2025-01/close', {})).json() as { prepaymentToken?: string }
    assert.ok(asked.prepaymentToken, `Rückfrage erwartet: ${JSON.stringify(asked).slice(0, 300)}`)
    await ok(await json(s, 'POST', '/api/settlement/2025-01/close', { prepaymentChoice: { token: asked.prepaymentToken, choices: { [t.id]: 'paid' } } }), 201)
    const settlement = async () => s.api<{ closed: { closedAt: string } | null; statements: { balanceCents: number }[] }>('/api/settlement/2025-01')
    const before = await settlement()
    const claim = (await s.api<SettlementClaims>('/api/settlement-claims')).claims[0]
    const ledger = async (year: number) => (await s.api<{ rows: { arrearsCents: number }[] }>(`/api/rentledger/${year}`)).rows[0]?.arrearsCents
    out.view = { balance: before.statements[0]?.balanceCents, closedOn: claim?.closedOn, due: claim?.dueCents, open: claim?.openCents, later: claim?.laterPrepaymentCents, arrears: [await ledger(2025), await ledger(2026)] }
    out.closedAt = before.closed?.closedAt
  })
  return out
}
test('Abschluss um 0:30 Uhr: Beträge, Posten und Mietkonto wie vormittags; gespeichert bleibt der Zeitpunkt in UTC', async () => {
  const day = await closedAtClock('2026-01-02T09:00:00Z')
  const night = await closedAtClock('2026-01-01T23:30:00Z')
  assert.deepEqual(night.view, day.view)
  assert.equal((night.view as { closedOn: string }).closedOn, '2026-01-02')
  assert.match(String(night.closedAt), /^2026-01-01T23:3/)
})
