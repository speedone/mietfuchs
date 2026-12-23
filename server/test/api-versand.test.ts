// Versand je Mieter (#699) über die Routen: Das gemeinsame Datum bleibt der normale Weg; „noch nicht versendet“ hält die
// Abrechnungsfrist offen, ein eigenes Datum verschiebt die Einwendungsfrist dieses Mieters. Der eingefrorene Stand bleibt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PaymentListItem, Settlement, SettlementClaims, SettlementDispatch, UpcomingDeadline, UpcomingDeadlines } from '../../shared/types.ts'
import type { SettlementOverview } from '../../shared/tenantOverview.ts'
import { errorFrom, inDatabase, withEnv, type Server } from '../testing/api.ts'
import { house, json, ok, post, separatePlant } from '../testing/dispatchHouse.ts'
import { settlementDispatches } from '../src/db/schema.ts'

const dispatch = (s: Server, tenancyId: string, body: unknown) => json(s, 'PUT', `/api/settlement/2025/dispatch/${tenancyId}`, body)
const due = async (s: Server, kind: UpcomingDeadline['kind']) => (await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i) => i.kind === kind)
const closedOf = async (s: Server) => (await s.api<Settlement>('/api/settlement/2025')).closed ?? assert.fail('nicht abgeschlossen')

test('#699: „noch nicht versendet“ hält die Frist offen und nennt den Mieter, ein eigenes Datum erledigt sie', () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  const { a, b, propertyId } = await house(s)
  assert.equal((await dispatch(s, a.id, { ownDate: true, sentAt: null })).status, 404, 'erst nach dem Abschluss')
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-01-20' }), 201)
  assert.deepEqual(await closedOf(s).then((c) => Object.keys(c)), ['closedAt', 'sentAt'], 'ohne Angaben kein neues Feld')
  assert.deepEqual(await due(s, 'settlement'), [])
  const before = await s.api<Settlement>('/api/settlement/2025')

  await ok(await dispatch(s, b.id, { ownDate: true, sentAt: null }))
  assert.deepEqual((await closedOf(s)).dispatches, [{ tenancyId: b.id, ownDate: true, sentAt: null, delivery: null }])
  assert.deepEqual(await due(s, 'settlement'), [{ kind: 'settlement', id: 'settlement:2025-01', date: '2026-12-31', period: '2025-01', label: '2025', closed: true, missing: ['Berger'] }])
  assert.deepEqual(await due(s, 'objection'), [{ kind: 'objection', id: 'objection:2025-01', date: '2027-01-31', period: '2025-01', label: '2025', sentAt: '2026-01-20', tenants: ['Adler'] }])
  // Offene Posten: Bergers Nachzahlung gilt nicht als versendet
  const sent = async () => Object.fromEntries((await s.api<SettlementClaims>('/api/settlement-claims')).claims.map((c) => [c.tenancyId, c.sentAt]))
  assert.deepEqual(await sent(), { [a.id]: '2026-01-20', [b.id]: null })
  // Übersicht: Stand je Mieter
  const report = await s.api<SettlementOverview>(`/api/settlement-overview?scope=property&property=${propertyId}&period=2025`)
  const part = report.parts[0] ?? assert.fail('kein Teil')
  assert.equal(part.state.kind === 'closed' && part.state.notSentTo?.join(), 'Berger')
  assert.deepEqual(part.rows.map((r) => r.settled && r.state.kind), ['sent', 'closed'])
  // Kalender: der Name nur mit Namen
  assert.doesNotMatch(await (await fetch(`${s.base}/api/calendar.ics`)).text(), /Berger/)
  assert.match((await (await fetch(`${s.base}/api/calendar.ics?names=1`)).text()).replace(/\r\n /g, ''), /Noch nicht versendet an: Berger/)

  // Später doch zugestellt
  await ok(await dispatch(s, b.id, { ownDate: true, sentAt: '2026-02-10', delivery: ' Einwurf mit Zeugen ' }))
  assert.deepEqual((await closedOf(s)).dispatches, [{ tenancyId: b.id, ownDate: true, sentAt: '2026-02-10', delivery: 'Einwurf mit Zeugen' }])
  assert.deepEqual(await due(s, 'settlement'), [])
  assert.deepEqual((await sent())[b.id], '2026-02-10')
  // Das gemeinsame Datum ändert ihn nicht mehr
  await ok(await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-01-25' }))
  assert.deepEqual(await sent(), { [a.id]: '2026-01-25', [b.id]: '2026-02-10' })
  // Export: additiv; der eingefrorene Stand ist unverändert
  const exported = await s.api<{ closed: { dispatches?: SettlementDispatch[] } }>('/api/settlement/2025/export?format=json')
  assert.equal(exported.closed.dispatches?.length, 1)
  assert.deepEqual((await s.api<Settlement>('/api/settlement/2025')).statements, before.statements)

  // Zurück zum gemeinsamen Datum: keine Zeile mehr
  await ok(await dispatch(s, b.id, { ownDate: false, delivery: null }))
  assert.deepEqual(Object.keys(await closedOf(s)), ['closedAt', 'sentAt'])
}))

test('#699: verschiedene Tage ergeben je Datum eine Einwendungsfrist', () => withEnv({ NKA_TEST_TODAY: '2027-01-10' }, async (s) => {
  const { b } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-01-20' }), 201)
  await ok(await dispatch(s, b.id, { ownDate: true, sentAt: '2026-02-10' }))
  assert.deepEqual((await due(s, 'objection')).map((i) => i.kind === 'objection' && [i.id, i.date, i.tenants]), [
    ['objection:2025-01', '2027-01-31', ['Adler']], ['objection:2025-01:2026-02-10', '2027-02-28', ['Berger']],
  ])
}))

test('#699: geprüft werden Mieter, Datum und Text', () => withEnv({ NKA_TEST_TODAY: '2026-03-01' }, async (s) => {
  const { a } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: null }), 201)
  assert.equal((await dispatch(s, 'fremd', { ownDate: true, sentAt: null })).status, 404)
  assert.equal((await dispatch(s, a.id, { sentAt: '2026-02-01' })).status, 400)
  assert.equal((await dispatch(s, a.id, { ownDate: true, sentAt: '2026-02-31' })).status, 400)
  assert.match(await errorFrom(await dispatch(s, a.id, { ownDate: true, sentAt: '2025-06-01' })), /vor dem Ende/)
  assert.match(await errorFrom(await dispatch(s, a.id, { ownDate: true, sentAt: '2026-04-01' })), /nach heute/)
  assert.match(await errorFrom(await dispatch(s, a.id, { ownDate: false, delivery: 'x'.repeat(201) })), /zu lang/)
  // Nur eine Notiz: das gemeinsame Datum gilt weiter
  await ok(await dispatch(s, a.id, { ownDate: false, sentAt: '2026-02-01', delivery: 'Post' }))
  assert.deepEqual((await closedOf(s)).dispatches, [{ tenancyId: a.id, ownDate: false, sentAt: null, delivery: 'Post' }])
}))

test('#699: Wieder öffnen nimmt die Angaben in den Verlauf mit, der neue Abschluss beginnt ohne', () => withEnv({ NKA_TEST_TODAY: '2026-03-01' }, async (s) => {
  const { b } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-20' }), 201)
  await ok(await dispatch(s, b.id, { ownDate: true, sentAt: null }))
  // Auch nach dem Löschen des Mietverhältnisses gilt sie nicht still als versendet
  await ok(await json(s, 'DELETE', `/api/tenancies/${b.id}`))
  assert.equal((await closedOf(s)).dispatches?.length, 1)
  await ok(await json(s, 'DELETE', '/api/settlement/2025/close'))
  const [past] = await s.api<{ sentAt: string | null, dispatches?: SettlementDispatch[] }[]>('/api/settlement/2025/history')
  assert.deepEqual([past?.sentAt, past?.dispatches], ['2026-02-20', [{ tenancyId: b.id, ownDate: true, sentAt: null, delivery: null }]])
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-03-01' }), 201)
  assert.equal((await closedOf(s)).dispatches, undefined)
  assert.equal((await inDatabase(s, (db) => db.select().from(settlementDispatches))).length, 1)
}))

test('#699: Die Aufrechnung bucht am Versanddatum des Mieters und nur seine Buchungen neu', () => withEnv({ NKA_TEST_TODAY: '2026-02-25' }, async (s) => {
  const { a, b } = await house(s)
  // Beide mit Guthaben und offener Grundmiete Januar 2026
  const [cost] = await s.api<{ id: string }[]>('/api/costItems')
  await ok(await json(s, 'PUT', `/api/costItems/${cost?.id}`, { amountCents: 40000 }))
  await ok(await json(s, 'PUT', `/api/tenancies/${b.id}`, { end: null }))
  for (const t of [a, b]) {
    for (let m = 1; m <= 12; m++) await post(s, '/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-02`, amountCents: 55000 })
    await ok(await json(s, 'PUT', `/api/settlement/2025/letters/${t.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true }))
  }
  const booked = async () => (await s.api<PaymentListItem[]>('/api/payments')).filter((p) => p.fromOffset === true)
  const days = async (id: string) => [...new Set((await booked()).filter((p) => p.tenancyId === id).map((p) => p.date))]
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-20' }), 201)
  assert.deepEqual([await days(a.id), await days(b.id)], [['2026-02-20'], ['2026-02-20']])
  const ofA = (await booked()).filter((p) => p.tenancyId === a.id).map((p) => p.id).sort()

  await ok(await dispatch(s, b.id, { ownDate: true, sentAt: null }))
  assert.deepEqual(await days(b.id), [], 'ohne Versand keine Aufrechnung')
  await ok(await dispatch(s, b.id, { ownDate: true, sentAt: '2026-02-24' }))
  assert.deepEqual(await days(b.id), ['2026-02-24'])
  assert.deepEqual((await booked()).filter((p) => p.tenancyId === a.id).map((p) => p.id).sort(), ofA, 'Adlers Buchungen bleiben dieselben')
  await ok(await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-21' }))
  assert.deepEqual([await days(a.id), await days(b.id)], [['2026-02-21'], ['2026-02-24']])
  await ok(await json(s, 'DELETE', '/api/settlement/2025/close'))
  assert.deepEqual(await booked(), [])
}))

test('#699: getrennte Heizkostenabrechnung mit eigenem Versand je Mieter', () => withEnv({ NKA_TEST_TODAY: '2026-06-01' }, async (s) => {
  const { b, propertyId } = await house(s)
  const plant = await separatePlant(s)
  const url = `/api/heating-settlement/${plant.id}/2025-05`
  const first = await json(s, 'POST', `${url}/close`, { sentAt: '2026-05-10' })
  if (first.status === 409) {
    const { errorToken } = await first.json() as { errorToken?: string }
    await ok(await json(s, 'POST', `${url}/close`, { sentAt: '2026-05-10', despiteErrors: errorToken }), 201)
  } else await ok(first, 201)
  const info = async () => (await s.api<{ closed: unknown }[]>(`/api/heating-settlements?property=${propertyId}`))[0]?.closed as { sentAt: string, notSentTo?: string[], lastSentAt?: string, dispatches?: unknown[] }
  assert.deepEqual(Object.keys(await info()), ['closedAt', 'sentAt'])
  await ok(await json(s, 'PUT', `${url}/dispatch/${b.id}`, { ownDate: true, sentAt: null }))
  assert.deepEqual((await info()).notSentTo, ['Berger'])
  await ok(await json(s, 'PUT', `${url}/dispatch/${b.id}`, { ownDate: true, sentAt: '2026-05-20' }))
  assert.deepEqual([(await info()).notSentTo, (await info()).lastSentAt], [undefined, '2026-05-20'])
  assert.equal(((await s.api<Settlement>(url)).closed?.dispatches ?? []).length, 1)
  assert.equal((await closeless(s)), null, 'die Abrechnung des Objekts bleibt unberührt')
  await ok(await json(s, 'DELETE', `${url}/close`))
  const [past] = await s.api<{ dispatches?: SettlementDispatch[] }[]>(`${url}/history`)
  assert.equal(past?.dispatches?.[0]?.sentAt, '2026-05-20')
}))
const closeless = async (s: Server) => (await s.api<Settlement>('/api/settlement/2025')).closed

test('#699: Was der Rumpf nicht nennt, bleibt; „noch nicht versendet“ hat keine Zustellung', () => withEnv({ NKA_TEST_TODAY: '2026-03-01' }, async (s) => {
  const { a } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-01-20' }), 201)
  const row = async () => (await closedOf(s)).dispatches
  await ok(await dispatch(s, a.id, { ownDate: true, sentAt: '2026-01-22', delivery: 'Einwurf' }))
  await ok(await dispatch(s, a.id, { ownDate: true, sentAt: '2026-01-23' }))
  assert.deepEqual(await row(), [{ tenancyId: a.id, ownDate: true, sentAt: '2026-01-23', delivery: 'Einwurf' }])
  await ok(await dispatch(s, a.id, { ownDate: true, delivery: 'Post' }))
  assert.deepEqual(await row(), [{ tenancyId: a.id, ownDate: true, sentAt: '2026-01-23', delivery: 'Post' }])
  // Zwei Fenster: der ältere Stand überschreibt nicht
  assert.equal((await dispatch(s, a.id, { ownDate: true, sentAt: null, ifUnchanged: { ownDate: true, sentAt: '2026-01-23', delivery: 'Einwurf' } })).status, 409)
  await ok(await dispatch(s, a.id, { ownDate: true, sentAt: null, delivery: 'Einwurf', ifUnchanged: { ownDate: true, sentAt: '2026-01-23', delivery: 'Post' } }))
  assert.deepEqual(await row(), [{ tenancyId: a.id, ownDate: true, sentAt: null, delivery: null }])
}))

test('#699: Ein eigenes Datum ohne Angabe wird abgelehnt, solange keines gespeichert ist', () => withEnv({ NKA_TEST_TODAY: '2026-03-01' }, async (s) => {
  const { a } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-01-20' }), 201)
  const refused = async () => {
    const res = await dispatch(s, a.id, { ownDate: true, delivery: 'Post' })
    assert.equal(res.status, 400)
    assert.match(await errorFrom(res), /eigene Versanddatum/)
  }
  await refused()
  assert.equal((await closedOf(s)).dispatches, undefined)
  // Auch wenn bisher nur die Zustellung zum gemeinsamen Datum steht
  await ok(await dispatch(s, a.id, { ownDate: false, delivery: 'Einwurf' }))
  await refused()
  assert.deepEqual((await closedOf(s)).dispatches, [{ tenancyId: a.id, ownDate: false, sentAt: null, delivery: 'Einwurf' }])
}))

test('#699: Fehlt der Versand nur dem Gewerbemieter, gilt für ihn keine Frist des § 556', () => withEnv({ NKA_TEST_TODAY: '2027-01-15' }, async (s) => {
  const { a, b, og } = await house(s)
  await ok(await json(s, 'PUT', `/api/units/${og.id}`, { kind: 'gewerbe' }))
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-01-20' }), 201)
  await ok(await dispatch(s, b.id, { ownDate: true, sentAt: null }))
  const commercial = async () => (await due(s, 'settlement')).map((i) => i.kind === 'settlement' && i.nonResidential)
  assert.deepEqual(await commercial(), [true])
  await ok(await dispatch(s, a.id, { ownDate: true, sentAt: null }))
  assert.deepEqual(await commercial(), [undefined], 'fehlt auch der Wohnung')
}))
