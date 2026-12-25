// Einwendungen des Mieters (#1016) über die Routen: Sie hängen an der Fassung, die er bekommen hat, gelten ab dem Ende
// seiner Frist als verspätet (§ 556 Abs. 3 Satz 5 und 6 BGB) und werden nie deshalb abgelehnt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Settlement, SettlementObjections, UpcomingDeadline, UpcomingDeadlines } from '../../shared/types.ts'
import { errorFrom, inDatabase, withEnv, type Server } from '../testing/api.ts'
import { house, json, ok, post, separatePlant } from '../testing/dispatchHouse.ts'
import { objectionLastDay } from '../../shared/objection.ts'
import { closedSettlementHistory, settlementObjections } from '../src/db/schema.ts'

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
  assert.deepEqual((await read(s)).tenants, [{ tenancyId: a.id, tenantName: 'Adler', versions: [{ sentAt: '2026-01-20', deadline: '2027-01-31', lastDay: '2027-02-01', earlier: false }] }])
  assert.match(await errorFrom(await add(s, { tenancyId: b.id, receivedOn: '2026-03-01', status: 'open' })), /kein Versand/)
  const before = await s.api<Settlement>('/api/settlement/2025')

  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-01', status: 'open', note: ' Schlüssel der Grundsteuer ' }), 201)
  const [o] = (await read(s)).objections
  assert.ok(o)
  assert.deepEqual({ ...o, id: 'x' }, { id: 'x', tenancyId: a.id, tenantName: 'Adler', receivedOn: '2026-03-01', status: 'open', note: 'Schlüssel der Grundsteuer', sentAt: '2026-01-20', deadline: '2027-01-31', lastDay: '2027-02-01', earlier: false })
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
    [{ receivedOn: '2026-02-31' }, /31\.02\.2026 ist kein Datum/], [{ receivedOn: '2026-05-01' }, /nach heute/], [{ receivedOn: '2026-01-19' }, /vor dem Versand/],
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
  // Der 31.01.2027 ist ein Sonntag: Der Montag zählt noch (§ 193 BGB), erst der Dienstag nicht mehr.
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2027-02-02', status: 'open' }), 201)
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
  assert.deepEqual((await read(s)).tenants.map((t) => t.versions.map((v) => v.earlier)), [[true], [true]])
  await ok(await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-03-20' }))
  assert.deepEqual((await read(s)).tenants.map((t) => t.versions.map((v) => [v.sentAt, v.earlier])), [[['2026-03-20', false], ['2026-01-20', true]], [['2026-03-20', false], ['2026-01-20', true]]])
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

test('#1016: Fristende an Wochenende und Feiertag, nach dem Land des Objekts, im Zweifel zugunsten des Mieters', () => {
  assert.equal(objectionLastDay('2027-01-31', 'BE'), '2027-02-01', 'Sonntag')
  assert.equal(objectionLastDay('2026-02-28', 'BE'), '2026-03-02', 'Sonnabend')
  assert.equal(objectionLastDay('2026-06-30', null), '2026-06-30', 'Werktag in jedem Land')
  // Reformationstag 31.10.2028 (Dienstag): Feiertag nur in einigen Ländern; Allerheiligen am Tag danach in anderen
  assert.equal(objectionLastDay('2028-10-31', 'BE'), '2028-10-31')
  assert.equal(objectionLastDay('2028-10-31', 'HH'), '2028-11-01')
  assert.equal(objectionLastDay('2028-10-31', null), '2028-11-01', 'ohne Land der späteste Tag')
  assert.equal(objectionLastDay(null, 'BE'), null)
})

test('#1016: Montag nach dem Fristende am Sonntag ist nicht verspätet, der Dienstag schon', () => withEnv({ NKA_TEST_TODAY: '2027-02-10' }, async (s) => {
  const { a } = await house(s)
  await close(s, '2026-01-20')
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2027-02-01', status: 'open' }), 201)
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2027-02-02', status: 'open' }), 201)
  assert.deepEqual((await open(s)).map((i) => [i.date, i.late]), [['2027-02-01', false], ['2027-02-02', true]])
}))

test('#1016: Einwendung gegen die alte Fassung auch nach dem Versand der Berichtigung; sie zählt zu der, die am Tag des Eingangs versendet war', () => withEnv({ NKA_TEST_TODAY: '2026-04-01' }, async (s) => {
  const { a } = await house(s)
  await close(s, '2026-01-20')
  await ok(await json(s, 'DELETE', '/api/settlement/2025/close'))
  await close(s, '2026-03-20')
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-01', status: 'done' }), 201)
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-20', status: 'done' }), 201)
  assert.deepEqual((await read(s)).objections.map((o) => [o.receivedOn, o.sentAt, o.earlier]), [['2026-03-01', '2026-01-20', true], ['2026-03-20', '2026-03-20', false]])
  assert.match(await errorFrom(await add(s, { tenancyId: a.id, receivedOn: '2026-01-19', status: 'open' })), /vor dem Versand der Abrechnung am 20\.01\.2026/)
}))

test('#1016: Ein geänderter Tag des Eingangs führt zu der Fassung, die an ihm schon versendet war', () => withEnv({ NKA_TEST_TODAY: '2026-04-01' }, async (s) => {
  const { a } = await house(s)
  await close(s, '2026-01-20')
  await ok(await json(s, 'DELETE', '/api/settlement/2025/close'))
  await close(s, '2026-03-20')
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-25', status: 'open' }), 201)
  const o = (await read(s)).objections[0] ?? assert.fail('fehlt')
  const to = async (receivedOn: string) => {
    await ok(await json(s, 'PUT', `${URL_2025}/${o.id}`, { receivedOn }))
    return (await read(s)).objections.map((x) => [x.id, x.receivedOn, x.sentAt, x.earlier])
  }
  assert.deepEqual(await to('2026-03-01'), [[o.id, '2026-03-01', '2026-01-20', true]])
  assert.deepEqual(await to('2026-03-30'), [[o.id, '2026-03-30', '2026-03-20', false]])
  assert.match(await errorFrom(await json(s, 'PUT', `${URL_2025}/${o.id}`, { receivedOn: '2026-01-19' })), /vor dem Versand der Abrechnung am 20\.01\.2026/)
  // Rückgängig nimmt auch den Wechsel der Fassung zurück.
  const top = (await s.api<{ id: number }[]>('/api/journal'))[0] ?? assert.fail('Verlauf leer')
  const { token } = await post<{ token?: string }>(s, `/api/journal/${top.id}/revert/preview`, { mode: 'including' })
  await ok(await json(s, 'POST', `/api/journal/${top.id}/revert`, { mode: 'including', token }))
  assert.deepEqual((await read(s)).objections.map((x) => [x.receivedOn, x.sentAt]), [['2026-03-01', '2026-01-20']])
  // Ist an den Mieter kein Versand mehr eingetragen, bleibt sie an ihrer Fassung.
  await ok(await json(s, 'DELETE', `${URL_2025}/${o.id}`))
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-25', status: 'open' }), 201)
  const late = (await read(s)).objections[0] ?? assert.fail('fehlt')
  await inDatabase(s, (db) => db.update(closedSettlementHistory).set({ sentAt: null }))
  await ok(await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: null }))
  await ok(await json(s, 'PUT', `${URL_2025}/${late.id}`, { receivedOn: '2026-03-26' }))
  assert.deepEqual((await read(s)).objections.map((x) => [x.receivedOn, x.sentAt, x.earlier]), [['2026-03-26', null, false]])
}))

test('#1016: „Erledigt“ geht auch, wenn das Versanddatum inzwischen nach dem Eingang liegt; ein neuer Tag wird geprüft', () => withEnv({ NKA_TEST_TODAY: '2026-04-01' }, async (s) => {
  const { a } = await house(s)
  await close(s, '2026-01-20')
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-01', status: 'open', note: 'wichtig' }), 201)
  const o = (await read(s)).objections[0] ?? assert.fail('fehlt')
  await ok(await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-03-10' }))
  assert.equal((await json(s, 'PUT', `${URL_2025}/${o.id}`, { receivedOn: '2026-03-02' })).status, 400)
  // Was der Rumpf nicht nennt, bleibt; ausdrücklich leer löscht
  await ok(await json(s, 'PUT', `${URL_2025}/${o.id}`, { status: 'done' }))
  const now = async () => (await read(s)).objections.map((x) => [x.receivedOn, x.status, x.note])
  assert.deepEqual(await now(), [['2026-03-01', 'done', 'wichtig']])
  await ok(await json(s, 'PUT', `${URL_2025}/${o.id}`, { note: null }))
  assert.deepEqual(await now(), [['2026-03-01', 'done', null]])
}))

test('#1016: Ein anderer Abrechnungsrhythmus nach dem Wiederöffnen lässt der offenen Einwendung ihren Zeitraum', () => withEnv({ NKA_TEST_TODAY: '2026-04-01' }, async (s) => {
  const { a, propertyId } = await house(s)
  await close(s, '2026-01-20')
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-01', status: 'open' }), 201)
  await ok(await json(s, 'DELETE', '/api/settlement/2025/close'))
  const rules = { startMonth: 7, changes: [] }
  const { token } = await post<{ token: string }>(s, `/api/properties/${propertyId}/period/preview`, { rules })
  // Der Verlauf hält den Zeitraum fest: Der Wechsel, nach dem die Einwendung nirgends mehr stünde, wird abgelehnt.
  assert.equal((await json(s, 'PUT', `/api/properties/${propertyId}/period`, { rules, answers: { understood: true, token } })).status, 409)
  assert.deepEqual((await open(s)).map((i) => i.period), ['2025-01'])
}))

test('#1016: Ein archiviertes Objekt behält die offene Einwendung, sie lässt sich dort erledigen', () => withEnv({ NKA_TEST_TODAY: '2026-04-01' }, async (s) => {
  const { a, propertyId } = await house(s)
  await close(s, '2026-01-20')
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-01', status: 'open' }), 201)
  await post(s, '/api/properties', { name: 'Haus 2' })
  await ok(await json(s, 'PUT', `/api/properties/${propertyId}/archive`, { archivedOn: '2026-02-01', reason: 'verkauft' }))
  const at = `?property=${propertyId}`
  const items = async () => (await s.api<UpcomingDeadlines>(`/api/upcoming${at}`)).items.filter((i) => i.kind === 'openObjection')
  assert.equal((await items()).length, 1)
  const o = (await read(s, `${URL_2025}${at}`)).objections[0] ?? assert.fail('fehlt')
  await ok(await json(s, 'PUT', `${URL_2025}/${o.id}${at}`, { status: 'done' }))
  assert.deepEqual(await items(), [])
}))

test('#699, #1016: Der Verlauf nennt Mieter und Zeitraum', () => withEnv({ NKA_TEST_TODAY: '2026-04-01' }, async (s) => {
  const { a, b } = await house(s)
  await close(s, '2026-01-20')
  const top = async () => (await s.api<{ title: string }[]>('/api/journal'))[0]?.title
  await ok(await json(s, 'PUT', `/api/settlement/2025/dispatch/${b.id}`, { ownDate: true, sentAt: '2026-02-01' }))
  assert.match(String(await top()), /: Berger, 2025$/)
  // Auch beim zweiten Mal eine Änderung derselben Zeile
  await ok(await json(s, 'PUT', `/api/settlement/2025/dispatch/${b.id}`, { ownDate: true, sentAt: '2026-02-02' }))
  assert.match(String(await top()), /: Berger, 2025$/)
  await ok(await add(s, { tenancyId: a.id, receivedOn: '2026-03-01', status: 'open' }), 201)
  assert.match(String(await top()), /: Adler, 2025$/)
}))

test('#699: Ein Versand je Mieter lässt sich zurücknehmen, das gemeinsame Datum nicht, und die Meldung sagt warum', () => withEnv({ NKA_TEST_TODAY: '2026-04-01' }, async (s) => {
  const { b } = await house(s)
  await close(s, '2026-01-20')
  const revertTop = async () => {
    const top = (await s.api<{ id: number }[]>('/api/journal'))[0] ?? assert.fail('Verlauf leer')
    const p = await post<{ token?: string; refusals?: string[] }>(s, `/api/journal/${top.id}/revert/preview`, { mode: 'including' })
    return { refusals: p.refusals ?? [], status: (await json(s, 'POST', `/api/journal/${top.id}/revert`, { mode: 'including', token: p.token })).status }
  }
  await ok(await json(s, 'PUT', `/api/settlement/2025/dispatch/${b.id}`, { ownDate: true, sentAt: null }))
  assert.deepEqual(await revertTop(), { refusals: [], status: 200 })
  assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed?.dispatches, undefined)
  await ok(await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-01-21' }))
  assert.match((await revertTop()).refusals.join(' '), /gemeinsame Versanddatum.*Seite Abrechnung/)
}))
