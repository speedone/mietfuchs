// „Demnächst fällig“, Kalenderdatei und Abo nennen die Frist der getrennten Heizkostenabrechnung (#1233), je Heizperiode einmal.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withEnv, type Server } from '../testing/api.ts'
import { house, json, ok, post, separatePlant } from '../testing/dispatchHouse.ts'
import type { Property, Tenancy, UpcomingDeadline, UpcomingDeadlines } from '../../shared/types.ts'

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

// ---------- Wer eine Abrechnung bekommt (Durchsicht #1233) ----------

const DAY = { NKA_TEST_TODAY: '2027-03-15' }
type Model = Partial<Pick<Tenancy, 'costModel' | 'heatingModel' | 'heatingPrepayments' | 'prepayments' | 'end'>> & { flatRates?: { from: string; monthlyCents: number }[] }
const FLAT = [{ from: '2025-01', monthlyCents: 9000 }]
const change = async (s: Server, id: string, over: Model) => {
  const t = (await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === id) ?? assert.fail('kein Mietverhältnis')
  await ok(await json(s, 'PUT', `/api/tenancies/${id}`, { ...t, ...over }))
}
const namesIn = async (s: Server, path: string) => (await s.api<{ statements: { tenantName: string }[] }>(path)).statements.map((x) => x.tenantName).sort()
const archiveTexts = async (s: Server, propertyId: string, day = '2027-03-15') =>
  (await s.api<{ items: { kind: string; text: string }[] }>(`/api/properties/${propertyId}/archive-check?archivedOn=${day}&reason=verkauft`)).items.filter((i) => i.kind === 'settlement').map((i) => i.text)

for (const heatingModel of ['inclusive', 'flatRate', 'selfSupply'] as const) {
  test(`Heizmodell ${heatingModel}: Frist der Heizkostenabrechnung nur, wenn jemand sie bekommt`, () => withEnv(DAY, async (s) => {
    const { a, b, propertyId } = await house(s)
    const plant = await separatePlant(s)
    for (const t of [a, b]) await change(s, t.id, { heatingModel, heatingPrepayments: [], flatRates: heatingModel === 'flatRate' ? FLAT : [] })
    const names = await namesIn(s, `/api/heating-settlement/${plant.id}/2025-05`)
    assert.deepEqual(names, heatingModel === 'selfSupply' ? ['Adler', 'Berger'] : [])
    assert.equal((await heatingOf(s)).length, names.length > 0 ? 1 : 0)
    assert.equal((await archiveTexts(s, propertyId)).filter((t) => t.startsWith('Heizkostenabrechnung')).length, names.length > 0 ? 1 : 0)
  }))
}

test('Heizkostenabrechnung nur für das Gewerbe: Anhalt statt § 556 Abs. 3 BGB', () => withEnv(DAY, async (s) => {
  const { a, og } = await house(s)
  const plant = await separatePlant(s)
  await change(s, a.id, { heatingModel: 'inclusive', heatingPrepayments: [] })
  await ok(await json(s, 'PUT', `/api/units/${og.id}`, { ...og, kind: 'gewerbe' }))
  assert.deepEqual(await namesIn(s, `/api/heating-settlement/${plant.id}/2025-05`), ['Berger'])
  assert.deepEqual((await heatingOf(s)).map((i) => i.nonResidential), [true])
}))

test('Zwei Anlagen: je Anlage eine Frist mit ihrem Namen; ein zweites Objekt nennt keine davon', () => withEnv(DAY, async (s) => {
  const { eg, og } = await house(s)
  const north = await separatePlant(s, { name: 'Kessel Nord', buildingWith: 'own', units: [{ unitId: eg.id, heatedAreaM2: 50 }] })
  const south = await separatePlant(s, { name: 'Kessel Süd', buildingWith: 'own', units: [{ unitId: og.id, heatedAreaM2: 50 }] })
  assert.deepEqual((await heatingOf(s)).map((i) => [i.heating, i.label]).sort(), [[`${north.id}|2025-05`, '2025/2026 (Kessel Nord)'], [`${south.id}|2025-05`, '2025/2026 (Kessel Süd)']].sort())
  const other = await post<Property>(s, '/api/properties', { name: 'Zweites Haus', kind: 'mehrfamilienhaus', address: '' })
  assert.deepEqual((await s.api<UpcomingDeadlines>(`/api/upcoming?property=${other.id}`)).items.filter((i) => i.kind === 'settlement'), [])
}))

test('Getrennte Abrechnung beendet: die letzte getrennte Heizperiode behält ihre Frist, die nächste hat keine eigene', () => withEnv({ NKA_TEST_TODAY: '2027-06-15' }, async (s) => {
  const { propertyId } = await house(s)
  const plant = await separatePlant(s)
  const url = `/api/heating-plants/${plant.id}/separate`
  const preview = await post<{ token: string; month: string }>(s, `${url}/preview`, { separate: false, until: '2026-05' })
  await ok(await json(s, 'PUT', url, { separate: false, until: '2026-05', answers: { merge: true, understood: true, token: preview.token } }))
  assert.deepEqual((await heatingOf(s)).map((i) => i.label), ['2025/2026'])
  assert.deepEqual((await archiveTexts(s, propertyId, '2027-06-15')).filter((t) => t.startsWith('Heizkostenabrechnung')), ['Heizkostenabrechnung 2025/2026 ist noch nicht versandt (Frist bis 30.04.2027).'])
}))

test('Archivieren mitten in der Heizperiode: nur die davor beendete Heizkostenabrechnung bleibt offen', () => withEnv({ NKA_TEST_TODAY: '2027-06-15' }, async (s) => {
  const { propertyId } = await house(s)
  await separatePlant(s)
  const heating = async (day: string) => (await archiveTexts(s, propertyId, day)).filter((t) => t.startsWith('Heizkostenabrechnung')).map((t) => t.slice(21, 30))
  assert.deepEqual(await heating('2026-04-29'), [])
  assert.deepEqual(await heating('2026-10-15'), ['2025/2026'])
  assert.deepEqual(await heating('2027-04-30'), ['2025/2026', '2026/2027'])
}))
