// Einwendungen des Mieters (#1016) über die Routen: Sie hängen an der Fassung, die er bekommen hat, gelten ab dem Ende
// seiner Frist als verspätet (§ 556 Abs. 3 Satz 5 und 6 BGB) und werden nie deshalb abgelehnt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Settlement, SettlementObjections, UpcomingDeadline, UpcomingDeadlines } from '../../shared/types.ts'
import { errorFrom, inDatabase, withEnv, type Server } from '../testing/api.ts'
import { house, json, ok, post, separatePlant } from '../testing/dispatchHouse.ts'
import { settlementObjections } from '../src/db/schema.ts'

const URL_2025 = '/api/settlement/2025/objections'
const read = (s: Server, url = URL_2025) => s.api<SettlementObjections>(url)
const add = (s: Server, body: unknown, url = URL_2025) => json(s, 'POST', url, body)
const open = async (s: Server) => (await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i): i is Extract<UpcomingDeadline, { kind: 'openObjection' }> => i.kind === 'openObjection')
const close = async (s: Server, sentAt: string | null) => ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt }), 201)

test('#1016: eintragen, sehen, erledigen, löschen', () => withEnv({ NKA_TEST_TODAY: '2026-04-01' }, async (s) => {
  const { a, b } = await house(s)
  assert.deepEqual(await read(s), { objections: [], tenants: [] })
  assert.equal((await add(s, { tenancyId: a.id, receivedOn: '2026-03-01', status: 'open' })).status, 409, 'ohne Abrechnung keine Einwendung')
  await close(s, '2026-01-20')
  await ok(await json(s, 'PUT', `/api/settlement/2025/dispatch/${b.id}`, { ownDate: true, sentAt: null }))
  assert.deepEqual((await read(s)).tenants, [{ tenancyId: a.id, tenantName: 'Adler', sentAt: '2026-01-20', deadline: '2027-01-31', earlier: false }])
  assert.match(await errorFrom(await add(s, { tenancyId: b.id, receivedOn: '2026-03-01', status: 'open' })), /kein Versand/)
  const before = await s.api<Settlement>('/api/settlement/2025')

  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-01', status: 'open', note: ' Schlüssel der Grundsteuer ' }), 201)
  const [o] = (await read(s)).objections
  assert.ok(o)
  assert.deepEqual({ ...o, id: 'x' }, { id: 'x', tenancyId: a.id, tenantName: 'Adler', receivedOn: '2026-03-01', status: 'open', note: 'Schlüssel der Grundsteuer', sentAt: '2026-01-20', deadline: '2027-01-31', earlier: false })
  assert.deepEqual(await open(s), [{ kind: 'openObjection', id: `openObjection:${o.id}`, date: '2026-03-01', period: '2025-01', label: '2025', tenancyId: a.id, tenantName: 'Adler', late: false }])
  // Kein Termin im Kalender, kein Betrag geändert
  assert.doesNotMatch(await (await fetch(`${s.base}/api/calendar.ics?names=1`)).text(), /Einwendung eingegangen|Einwendung von/)
  assert.deepEqual((await s.api<Settlement>('/api/settlement/2025')).statements, before.statements)

  // Zwei Fenster: der ältere Stand überschreibt nicht
  const seen = { receivedOn: o.receivedOn, status: o.status, note: o.note }
  await ok(await json(s, 'PUT', `${URL_2025}/${o.id}`, { receivedOn: '2026-03-02', status: 'done', note: null, ifUnchanged: seen }))
  assert.equal((await json(s, 'PUT', `${URL_2025}/${o.id}`, { receivedOn: '2026-03-05', status: 'open', note: null, ifUnchanged: seen })).status, 409)
  assert.deepEqual((await read(s)).objections.map((x) => [x.receivedOn, x.status, x.note]), [['2026-03-02', 'done', null]])
  assert.deepEqual(await open(s), [])

  // Nur über ihre Abrechnung erreichbar
  assert.equal((await json(s, 'DELETE', `/api/settlement/2024/objections/${o.id}`)).status, 404)
  await ok(await json(s, 'DELETE', `${URL_2025}/${o.id}`))
  assert.equal((await json(s, 'DELETE', `${URL_2025}/${o.id}`)).status, 404)
  assert.deepEqual((await read(s)).objections, [])
}))

test('#1016: Eingaben werden geprüft', () => withEnv({ NKA_TEST_TODAY: '2026-04-01' }, async (s) => {
  const { a } = await house(s)
  await close(s, '2026-01-20')
  const good = { tenancyId: a.id, receivedOn: '2026-03-01', status: 'open' }
  for (const [change, message] of [
    [{ receivedOn: '2026-02-31' }, /wann die Einwendung/], [{ receivedOn: '2026-05-01' }, /nach heute/], [{ receivedOn: '2026-01-19' }, /vor dem Versand/],
    [{ status: 'strittig' }, /offen oder erledigt/], [{ note: 5 }, /kein Text/], [{ note: 'x'.repeat(2001) }, /zu lang/],
  ] as const) {
    const res = await add(s, { ...good, ...change })
    assert.equal(res.status, 400)
    assert.match(await errorFrom(res), message)
  }
  assert.equal((await inDatabase(s, (db) => db.select().from(settlementObjections))).length, 0)
}))

test('#1016: verspätet rechnet je Mieter ab seinem Versand und lehnt nichts ab; bei Gewerbe gibt es keine Frist', () => withEnv({ NKA_TEST_TODAY: '2027-03-01' }, async (s) => {
  const { a, b, og } = await house(s)
  await close(s, '2026-01-20')
  await ok(await json(s, 'PUT', `/api/settlement/2025/dispatch/${b.id}`, { ownDate: true, sentAt: '2026-02-10' }))
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2027-02-01', status: 'open' }), 201)
  await ok(await add(s, { tenancyId: b.id, receivedOn: '2027-02-01', status: 'open' }), 201)
  const late = async () => Object.fromEntries((await open(s)).map((i) => [i.tenantName, i.late]))
  assert.deepEqual(await late(), { Adler: true, Berger: false })
  // Das Versanddatum später berichtigt: die Frist rechnet neu
  await ok(await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-03' }))
  assert.deepEqual(await late(), { Adler: false, Berger: false })
  await ok(await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-01-20' }))
  await ok(await json(s, 'PUT', `/api/units/${og.id}`, { kind: 'gewerbe' }))
  await ok(await add(s, { tenancyId: b.id, receivedOn: '2027-03-01', status: 'open' }), 201)
  assert.deepEqual((await read(s)).objections.filter((o) => o.tenancyId === b.id).map((o) => o.deadline), [null, null])
  assert.deepEqual(await late(), { Adler: true, Berger: false })
}))

test('#1016: Wieder öffnen, neu versenden und Löschen des Mietverhältnisses lassen die Einwendung stehen', () => withEnv({ NKA_TEST_TODAY: '2026-04-01' }, async (s) => {
  const { a, b } = await house(s)
  await close(s, '2026-01-20')
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-01', status: 'open' }), 201)
  await ok(await json(s, 'DELETE', '/api/settlement/2025/close'))
  assert.deepEqual((await read(s)).objections.map((o) => [o.sentAt, o.deadline, o.earlier]), [['2026-01-20', '2027-01-31', true]])
  assert.equal((await open(s)).length, 1, 'auch wieder geöffnet noch offen')
  // Gegen die frühere Fassung lässt sich weiter eintragen
  await ok(await add(s, { tenancyId: b.id, receivedOn: '2026-03-02', status: 'open' }), 201)
  // Die berichtigte ist erst mit ihrem Versand die, gegen die eingewendet wird
  await close(s, null)
  assert.deepEqual((await read(s)).tenants.map((t) => t.earlier), [true, true])
  await ok(await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-03-20' }))
  assert.deepEqual((await read(s)).tenants.map((t) => [t.sentAt, t.earlier]), [['2026-03-20', false], ['2026-03-20', false]])
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-25', status: 'open' }), 201)
  assert.deepEqual((await read(s)).objections.map((o) => [o.tenantName, o.receivedOn, o.earlier]), [['Adler', '2026-03-01', true], ['Berger', '2026-03-02', true], ['Adler', '2026-03-25', false]])
  await ok(await json(s, 'DELETE', `/api/tenancies/${b.id}`))
  assert.deepEqual((await open(s)).map((i) => i.tenantName), ['Adler', 'Berger', 'Adler'])
}))

test('#1016: getrennte Heizkostenabrechnung und zweites Objekt', () => withEnv({ NKA_TEST_TODAY: '2026-06-15' }, async (s) => {
  const { a } = await house(s)
  const plant = await separatePlant(s)
  const url = `/api/heating-settlement/${plant.id}/2025-05`
  const first = await json(s, 'POST', `${url}/close`, { sentAt: '2026-05-10' })
  if (first.status === 409) {
    const { errorToken } = await first.json() as { errorToken?: string }
    await ok(await json(s, 'POST', `${url}/close`, { sentAt: '2026-05-10', despiteErrors: errorToken }), 201)
  } else await ok(first, 201)
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-06-01', status: 'open' }, `${url}/objections`), 201)
  assert.deepEqual((await read(s, `${url}/objections`)).objections.map((o) => o.deadline), ['2027-05-31'])
  assert.deepEqual((await read(s)).objections, [], 'nicht an der Abrechnung des Objekts')
  assert.deepEqual((await open(s)).map((i) => [i.period, i.heating, i.label]), [['2026-01', `${plant.id}|2025-05`, '2025/2026']])
  const other = await post<{ id: string }>(s, '/api/properties', { name: 'Haus 2' })
  assert.deepEqual((await s.api<UpcomingDeadlines>(`/api/upcoming?property=${other.id}`)).items.filter((i) => i.kind === 'openObjection'), [])
}))
