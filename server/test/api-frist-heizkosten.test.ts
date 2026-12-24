// „Demnächst fällig“, Kalenderdatei und Abo nennen die Frist der getrennten Heizkostenabrechnung (#1233), je Heizperiode einmal.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withEnv, type Server } from '../testing/api.ts'
import { house, json, ok, post, separatePlant } from '../testing/dispatchHouse.ts'
import type { CostItem, DepositStatementInfo, HeatingPlant, Meter, Property, Tenancy, Unit, UpcomingDeadline, UpcomingDeadlines } from '../../shared/types.ts'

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
  // Dazwischen die Einwendungsfrist (#1234): Adler hat sie schon bekommen
  assert.deepEqual(titles(plain), ['Heizkostenabrechnung 2025/2026 versenden (Frist)', 'Heizkostenabrechnung 2025/2026', 'Heizkostenabrechnung 2026/2027 versenden (Frist)'])
  assert.match(plain, /Einwendungsfrist der Mieter endet etwa\\, Heizkostenabrechnung 2025\/2026/)
  assert.ok(plain.includes(`settlement:heating:${plant.id}:2025-05:2027-04-30@mietfuchs`))
  assert.doesNotMatch(plain, /Adler|Berger/)
  assert.match(await text('/api/calendar.ics?names=1'), /Noch nicht versendet an: Berger/)
  const feed = await (await json(s, 'POST', '/api/calendar-feed')).json() as Record<string, unknown>
  const address = Object.values(feed).find((v): v is string => typeof v === 'string' && v.includes('/')) ?? assert.fail(JSON.stringify(feed))
  const subscribed = await text(address.replace(/^(webcal|https?):\/\/[^/]+/, ''))
  assert.deepEqual(titles(subscribed), titles(plain))
  assert.doesNotMatch(subscribed, /Berger/)
}))

// ---------- Wer eine Abrechnung bekommt (Durchsicht #1233, #1239) ----------

const DAY = { NKA_TEST_TODAY: '2027-03-15' }
type Model = Partial<Pick<Tenancy, 'costModel' | 'heatingModel' | 'heatingPrepayments' | 'prepayments' | 'start' | 'end'>> & { flatRates?: { from: string; monthlyCents: number }[] }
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

// #1239: Kaltes pauschal, Heizung getrennt
test('Betriebskosten pauschal, Heizung getrennt: keine Frist für eine Abrechnung des Objekts, die niemand bekommt', () => withEnv(DAY, async (s) => {
  const { a, b, propertyId } = await house(s)
  await separatePlant(s)
  const objectOf = async () => (await itemsOf(s)).filter((i) => i.heating === undefined).map((i) => i.label)
  const flat: Model = { costModel: 'flatRate', heatingModel: 'settlement', prepayments: [], flatRates: FLAT }
  await change(s, a.id, flat)
  assert.deepEqual(await objectOf(), ['2025'], 'gemischt: Berger bekommt sie noch')
  await change(s, b.id, flat)
  assert.deepEqual(await namesIn(s, '/api/settlement/2025-01'), [])
  assert.deepEqual(await objectOf(), [])
  assert.deepEqual((await archiveTexts(s, propertyId)).filter((t) => t.startsWith('Abrechnung')), [])
  assert.equal((await heatingOf(s)).length, 1)
  // Heizvorauszahlung vor der Umstellung: Die Monate Januar bis April 2025 rechnet die Abrechnung des Objekts an.
  await change(s, a.id, { heatingPrepayments: [{ from: '2025-01', monthlyCents: 2000 }] })
  assert.deepEqual(await namesIn(s, '/api/settlement/2025-01'), ['Adler'])
  assert.deepEqual(await objectOf(), ['2025'])
}))

test('Abgeschlossen, nicht versandt, danach auf Pauschale umgestellt: Beide Fristen laufen weiter', () => withEnv(DAY, async (s) => {
  const { a, b, propertyId } = await house(s)
  const plant = await separatePlant(s)
  await ok(await json(s, 'POST', '/api/settlement/2025-01/close', {}), 201)
  await ok(await json(s, 'POST', `/api/heating-settlement/${plant.id}/2025-05/close`, {}), 201)
  for (const t of [a, b]) await change(s, t.id, { costModel: 'flatRate', heatingModel: 'flatRate', prepayments: [], heatingPrepayments: [], flatRates: FLAT })
  assert.deepEqual((await itemsOf(s)).map((i) => [i.label, i.closed]).sort(), [['2025', true], ['2025/2026', true]])
  assert.deepEqual((await archiveTexts(s, propertyId)).map((t) => t.split(' ist ')[0]).sort(), ['Abrechnung 2025', 'Heizkostenabrechnung 2025/2026'])
}))

// Gegenprobe: Cockpit, Archivieren und Berechnung sagen über zufällige Bestände dasselbe.
test('Invariante: eine Frist steht genau dann da, wenn die Abrechnung mindestens einen Mieter hat', () => withEnv(DAY, async (s) => {
  let seed = 1239
  const r = (n: number) => { seed = (seed * 48271) % 2147483647; return Math.floor((seed / 2147483647) * n) }
  const pick = <T>(list: readonly [T, ...T[]]): T => list[r(list.length)] as T
  const { a, b, eg, og, propertyId } = await house(s)
  const dg = await post<Unit>(s, '/api/units', { name: 'DG', areaM2: 50, participates: true })
  const c = await post<Tenancy>(s, '/api/tenancies', { ...a, id: undefined, unitId: dg.id, tenantName: 'Conrad' })
  const plants: [HeatingPlant, HeatingPlant] = [
    await separatePlant(s, { name: 'Vorderhaus', buildingWith: 'own', units: [eg, og].map((u) => ({ unitId: u.id, heatedAreaM2: 50 })) }),
    await separatePlant(s, { name: 'Hinterhaus', buildingWith: 'own', units: [{ unitId: dg.id, heatedAreaM2: 50 }] }),
  ]
  await post(s, '/api/costItems', { period: '2026-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 200000, key: 'area' })
  let joint: string | null = null
  const seen = { object: { no: 0, yes: 0 }, heating: { no: 0, yes: 0 } }
  for (let n = 0; n < 60; n++) {
    for (const t of [a, b, c]) {
      const costModel = pick(['settlement', 'flatRate', 'flatRate', 'inclusive'] as const)
      const heatingModel = pick(['settlement', 'settlement', 'flatRate', 'inclusive', 'selfSupply'] as const)
      await change(s, t.id, {
        costModel, heatingModel, end: pick<string | null>([null, '2025-03-31', '2025-12-31', '2026-02-28']),
        prepayments: costModel === 'settlement' || r(4) === 0 ? [{ from: '2025-01', monthlyCents: 5000 }] : [],
        heatingPrepayments: heatingModel === 'settlement' ? pick<Tenancy['prepayments']>([[], [{ from: '2025-05', monthlyCents: 2000 }], [{ from: '2025-01', monthlyCents: 2000 }]]) : [],
        flatRates: costModel === 'flatRate' || heatingModel === 'flatRate' ? FLAT : [],
      })
    }
    // Heizkosten der letzten gemeinsam abgerechneten Heizperiode (Mai 2024 bis April 2025), mal erfasst, mal nicht
    if (joint !== null) { await ok(await json(s, 'DELETE', `/api/costItems/${joint}`)); joint = null }
    const jointPlant = pick(plants)
    if (r(3) === 0) joint = (await post<{ id: string }>(s, '/api/costItems', { period: '2024-05', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 90000, key: 'area', heatingPlantId: jointPlant.id, participantUnitIds: (jointPlant.units ?? []).map((u) => u.unitId), taxYear: 2025 })).id

    const items = await itemsOf(s)
    const archive = await archiveTexts(s, propertyId)
    const context = async () => `Fall ${n}: ${JSON.stringify((await s.api<Tenancy[]>('/api/tenancies')).map((t) => [t.tenantName, t.costModel, t.heatingModel, t.end, t.prepayments, t.heatingPrepayments]))}, gemeinsam ${joint !== null}`
    for (const year of ['2025', '2026']) {
      const wanted = (await namesIn(s, `/api/settlement/${year}-01`)).length > 0
      seen.object[wanted ? 'yes' : 'no']++
      if (year === '2025') assert.equal(items.some((i) => i.heating === undefined && i.label === year), wanted, `Cockpit ${year}, ${await context()}`)
      assert.equal(archive.some((t) => t.startsWith(`Abrechnung ${year} `)), wanted, `Archivieren ${year}, ${await context()}`)
    }
    for (const p of plants) {
      const wanted = (await namesIn(s, `/api/heating-settlement/${p.id}/2025-05`)).length > 0
      seen.heating[wanted ? 'yes' : 'no']++
      assert.equal(items.some((i) => i.heating === `${p.id}|2025-05`), wanted, `Cockpit ${p.name}, ${await context()}`)
      assert.equal(archive.some((t) => t.startsWith(`Heizkostenabrechnung 2025/2026 (${p.name})`)), wanted, `Archivieren ${p.name}, ${await context()}`)
    }
  }
  // Beide Seiten der Regel kommen vor
  for (const { no, yes } of [seen.object, seen.heating]) assert.ok(no > 5 && yes > 5, JSON.stringify(seen))
}))

// ---------- Heizkosten, die trotz getrennter Abrechnung in der des Objekts stehen (Nachprüfung #1239) ----------

const FLAT_COLD: Model = { costModel: 'flatRate', heatingModel: 'settlement', prepayments: [], flatRates: FLAT }
const delivery = async (s: Server, plantId: string, body: object) => (await post<{ id: string }>(s, `/api/heating-plants/${plantId}/deliveries`, body)).id
const calendarNames = async (s: Server, year: string) =>
  new RegExp(`(?<!Heizkosten)Abrechnung ${year} versenden`).test((await (await fetch(`${s.base}/api/calendar.ics`)).text()).replace(/\r\n /g, ''))
// Vor Ablauf der Frist 2025: Cockpit, Archivieren, Kalender und die Aufstellung zur Kaution nennen die Abrechnung des Objekts.
const EARLY = { NKA_TEST_TODAY: '2026-11-20' }
async function assertObjectDeadline(s: Server, propertyId: string, year: string, tenancyIds: string[]) {
  assert.ok((await namesIn(s, `/api/settlement/${year}-01`)).length > 0, 'die Abrechnung hat Empfänger')
  const pending = (await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')).filter((i) => tenancyIds.includes(i.tenancyId)).map((i) => i.pending.includes(year))
  assert.deepEqual({
    cockpit: (await itemsOf(s)).some((i) => i.id === `settlement:${year}-01`),
    archive: (await archiveTexts(s, propertyId, (await s.api<UpcomingDeadlines>('/api/upcoming')).today)).some((t) => t.startsWith(`Abrechnung ${year} `)),
    calendar: await calendarNames(s, year), pending,
  }, { cockpit: true, archive: true, calendar: true, pending: tenancyIds.map(() => true) })
}

test('Gas mit freien Schlüsseln: Der Teil einer Rechnung für die gemeinsame Heizperiode löst die Frist des Objekts aus', () => withEnv(EARLY, async (s) => {
  const { a, b, propertyId } = await house(s)
  const plant = await separatePlant(s, { method: 'manual' })
  for (const t of [a, b]) await change(s, t.id, FLAT_COLD)
  const id = await delivery(s, plant.id, { label: 'Gas', invoiceFrom: '2025-01-01', invoiceTo: '2025-12-31' })
  await post(s, '/api/costItems', { period: '2025-05', category: 'Heizung und Warmwasser', description: 'Gas', amountCents: 240000, key: 'area', heatingPlantId: plant.id, heatingPart: 'fuel', fuelDeliveryId: id, taxYear: 2025 })
  await assertObjectDeadline(s, propertyId, '2025', [a.id, b.id])
}))

test('Heizposition einer anderen Anlage trifft die Wohnung: Frist des Objekts', () => withEnv(EARLY, async (s) => {
  const { a, b, eg, og, propertyId } = await house(s)
  const dg = await post<Unit>(s, '/api/units', { name: 'DG', areaM2: 50, participates: true })
  await separatePlant(s, { name: 'Nord', buildingWith: 'own', units: [eg, og].map((u) => ({ unitId: u.id, heatedAreaM2: 50 })) })
  const { plant } = await post<{ plant: HeatingPlant }>(s, '/api/heating-plants', { energy: 'gas', method: 'service', name: 'Süd', buildingWith: 'own', units: [{ unitId: dg.id, heatedAreaM2: 50 }] })
  for (const t of [a, b]) await change(s, t.id, FLAT_COLD)
  await post(s, '/api/costItems', { period: '2025-01', category: 'Heizung und Warmwasser', description: 'Heizkörper EG', amountCents: 90000, key: 'direct', directUnitId: eg.id, heatingPlantId: plant.id, taxYear: 2025 })
  await assertObjectDeadline(s, propertyId, '2025', [a.id])
}))

test('Position der getrennt abgerechneten Anlage an einer fremden Wohnung: Frist der Heizkostenabrechnung, auch zur Kaution', () => withEnv(DAY, async (s) => {
  const { a, b, eg, og } = await house(s)
  const dg = await post<Unit>(s, '/api/units', { name: 'DG', areaM2: 50, participates: true })
  const plant = await separatePlant(s, { name: 'Süd', buildingWith: 'own', units: [{ unitId: dg.id, heatedAreaM2: 50 }] })
  await change(s, b.id, { heatingModel: 'inclusive', heatingPrepayments: [] })
  assert.deepEqual([await namesIn(s, `/api/heating-settlement/${plant.id}/2025-05`), (await heatingOf(s)).length, og.id !== eg.id], [[], 0, true])
  await post(s, '/api/costItems', { period: '2025-05', category: 'Heizung und Warmwasser', description: 'Heizkörper EG', amountCents: 90000, key: 'direct', directUnitId: eg.id, heatingPlantId: plant.id, taxYear: 2026 })
  assert.deepEqual(await namesIn(s, `/api/heating-settlement/${plant.id}/2025-05`), ['Adler'])
  assert.equal((await heatingOf(s)).length, 1)
  const info = (await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')).find((i) => i.tenancyId === a.id)
  assert.ok(info?.pending.includes('Heizkosten 2025/2026'), JSON.stringify(info))
}))

// ---------- Nach dem Auszug: eine Abrechnung nur mit Heizkosten (#1241) ----------

// Heizperiode Mai bis April, mit der Abrechnung des Objekts abgerechnet
async function jointPlant(s: Server, over: object = {}): Promise<HeatingPlant> {
  const { plant } = await post<{ plant: HeatingPlant }>(s, '/api/heating-plants', { energy: 'gas', method: 'service', ...over })
  const url = `/api/heating-plants/${plant.id}/period`
  const rules = { startMonth: 5, changes: [] }
  const { token } = await post<{ token: string }>(s, `${url}/preview`, { rules })
  await ok(await json(s, 'PUT', url, { rules, answers: { understood: true, token } }))
  return plant
}
const HEATING = { category: 'Heizung und Warmwasser', description: 'Heizkosten', amountCents: 90000 }

test('Nur der Ausgezogene bekommt noch Heizkosten: Die Frist des Folgejahres steht da, auch zur Kaution', () => withEnv({ NKA_TEST_TODAY: '2027-11-20' }, async (s) => {
  const { a, b, propertyId } = await house(s)
  const plant = await jointPlant(s)
  await change(s, a.id, { costModel: 'inclusive', heatingModel: 'inclusive', prepayments: [], heatingPrepayments: [] })
  const pendingOf = async (id: string) => (await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')).find((i) => i.tenancyId === id)?.pending ?? []
  assert.deepEqual([await namesIn(s, '/api/settlement/2026-01'), (await itemsOf(s)).map((i) => i.label), await pendingOf(b.id)], [[], ['2025'], []])
  await post(s, '/api/costItems', { ...HEATING, period: '2025-05', key: 'area', heatingPlantId: plant.id, taxYear: 2026 })
  assert.deepEqual(await namesIn(s, '/api/settlement/2026-01'), ['Berger'])
  await assertObjectDeadline(s, propertyId, '2026', [b.id])
  assert.deepEqual(await pendingOf(a.id), [])
}))

// Gegenprobe in der Richtung, die zählt: Wer in der Berechnung steht, löst die Frist aus, in jeder Bauart der Heizung und an
// jeder Stelle. Eine Frist zu viel ist hier erlaubt (freie Schlüssel buchen Brennstoff ohne eigene Position), nur einig sein
// müssen sich die Stellen auch dann.
const areas = (units: Unit[]) => units.map((u) => ({ unitId: u.id, heatedAreaM2: 50 }))
type Build = (s: Server, front: Unit[], back: Unit) => Promise<HeatingPlant[]>
const selfSetup = async (s: Server, plant: HeatingPlant) => {
  await ok(await json(s, 'PUT', `/api/heating-plants/${plant.id}/self`, { period: '2025-05', heatConsumptionPct: 70, waterConsumptionPct: 70, insulationRule: 'notApplies', hotWater: 'none', capture: 'heatMeter', dhwHeatMeter: false, totalHeatMeter: false, items: [] }))
  // Ohne Ablesungen verteilt die eigene Abrechnung nichts
  const meters = (await s.api<Meter[]>('/api/meters')).filter((m) => m.type === 'waerme' && m.unitId !== null)
  assert.equal(meters.length, 3)
  for (const m of meters) for (const [n, date] of ['2025-04-30', '2026-04-30', '2027-04-30'].entries()) await post(s, '/api/readings', { meterId: m.id, date, value: 1000 * (n + 1) })
  return { ...plant, method: 'self' as const }
}
const BUILDS: Record<string, Build> = {
  'Gas mit freien Schlüsseln, getrennt': async (s) => [await separatePlant(s, { method: 'manual' })],
  'eigene Heizkostenabrechnung, gemeinsam': async (s) => [await selfSetup(s, await jointPlant(s, { method: 'manual' }))],
  'Ölvorrat, gemeinsam': async (s) => {
    const plant = await jointPlant(s, { energy: 'oil', method: 'manual' })
    await ok(await json(s, 'PUT', `/api/heating-plants/${plant.id}/periods/2024-05/stock`, { stockUnit: 'l', openingQuantity: 0, openingCostCents: 0, openingEmissionsKg: 0, openingCo2Cents: 0, openingInvoicedBefore2023: false, closingQuantity: 1500, closingMeasuredOn: '2025-04-30' }))
    await ok(await json(s, 'PUT', `/api/heating-plants/${plant.id}/periods/2025-05/stock`, { stockUnit: 'l', closingQuantity: 500, closingMeasuredOn: '2026-04-30' }))
    return [plant]
  },
  'zwei Anlagen, eine getrennt, eine mit freien Schlüsseln': async (s, front, back) =>
    [await separatePlant(s, { name: 'Nord', buildingWith: 'own', units: areas(front) }), await jointPlant(s, { name: 'Süd', method: 'manual', buildingWith: 'own', units: areas([back]) })],
  'zwei Anlagen in einem Gebäude, beide vom Messdienst': async (s, front, back) => {
    const north = await separatePlant(s, { name: 'Nord', buildingWith: 'own', units: areas(front) })
    return [north, await jointPlant(s, { name: 'Süd', buildingWith: north.id, units: areas([back]) })]
  },
}
let start = 1241
for (const [name, build] of Object.entries(BUILDS)) {
  const seed0 = start += 1000
  test(`Invariante: Wer abgerechnet wird, löst die Frist aus (${name})`, () => withEnv({ NKA_TEST_TODAY: '2027-11-20' }, async (s) => {
    let seed = seed0
    const r = (n: number) => { seed = (seed * 48271) % 2147483647; return Math.floor((seed / 2147483647) * n) }
    const pick = <T>(list: readonly [T, ...T[]]): T => list[r(list.length)] as T
    const { a, b, eg, og, propertyId } = await house(s)
    const dg = await post<Unit>(s, '/api/units', { name: 'DG', areaM2: 50, participates: true })
    const c = await post<Tenancy>(s, '/api/tenancies', { ...a, id: undefined, unitId: dg.id, tenantName: 'Conrad' })
    const plants = await build(s, [eg, og], dg)
    const flats: [Unit, Unit, Unit] = [eg, og, dg]
    const seen = { recipients: 0, none: 0, movedOut: 0, items: 0 }
    let extra: string[] = []
    let deliveries: string[] = []
    for (let n = 0; n < 25; n++) {
      for (const t of [a, b, c]) {
        const costModel = pick(['settlement', 'flatRate', 'flatRate', 'inclusive', 'inclusive'] as const)
        const heatingModel = pick(['settlement', 'settlement', 'settlement', 'inclusive', 'selfSupply'] as const)
        await change(s, t.id, {
          costModel, heatingModel, end: pick<string | null>([null, '2025-03-31', '2025-11-30', '2025-12-31', '2026-02-28']),
          prepayments: r(4) === 0 ? [{ from: '2025-01', monthlyCents: 5000 }] : [],
          heatingPrepayments: heatingModel === 'settlement' ? pick<Tenancy['prepayments']>([[], [{ from: '2025-05', monthlyCents: 2000 }]]) : [],
          flatRates: costModel === 'flatRate' ? FLAT : [],
        })
      }
      for (const id of extra) await ok(await json(s, 'DELETE', `/api/costItems/${id}`))
      for (const id of deliveries) await ok(await json(s, 'DELETE', `/api/fuel-deliveries/${id}`))
      extra = []
      deliveries = []
      for (let k = r(4); k > 0; k--) {
        const plant = plants[r(plants.length)] ?? assert.fail('keine Anlage')
        const period = pick(['2024-05', '2025-05', '2026-05'])
        let link = {}
        if (plant.method !== 'service' && r(3) > 0) {
          // Die Position gehört in die Heizperiode, in der die Rechnung endet; den Teil davor bucht Mietfuchs hinüber.
          const year = period.slice(0, 4)
          const id = await delivery(s, plant.id, plant.energy === 'oil'
            ? { label: 'Öl', deliveredAt: `${year}-09-15`, quantity: 3000, quantityUnit: 'l' }
            : { label: 'Gas', invoiceFrom: `${year}-01-01`, invoiceTo: `${year}-12-31` })
          deliveries.push(id)
          link = { fuelDeliveryId: id }
        }
        // Die eigene Heizkostenabrechnung (ab Mai 2025) bestimmt den Schlüssel, sonst auch einmal eine Wohnung ohne Anschluss
        const key = pick(['area', 'units', 'direct'] as const)
        const share = plant.method === 'self' && period !== '2024-05' ? { key: 'heatingSystem', heatingTarget: 'heating' }
          : key === 'direct' ? { key, directUnitId: pick(flats).id } : { key, participantUnitIds: pick([undefined, [eg.id], [dg.id], [og.id, dg.id]] as const) }
        const res = await json(s, 'POST', '/api/costItems', { ...HEATING, period, heatingPlantId: plant.id, taxYear: 2026, ...(plant.method === 'service' ? {} : { heatingPart: 'fuel' }), ...share, ...link })
        if (res.ok) { extra.push(((await res.json()) as { id: string }).id); seen.items++ } else assert.fail(`Fall ${n}: ${await res.text()}`)
      }

      const items = await itemsOf(s)
      const archive = await archiveTexts(s, propertyId, '2027-11-20')
      const infos = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
      const all = await s.api<Tenancy[]>('/api/tenancies')
      const context = `Fall ${n}: ${JSON.stringify(all.map((t) => [t.tenantName, t.costModel, t.heatingModel, t.end, t.prepayments, t.heatingPrepayments]))} ${JSON.stringify((await s.api<CostItem[]>('/api/costItems')).filter((i) => extra.includes(i.id)).map((i) => [i.period, i.key, i.directUnitId, i.participantUnitIds, i.fuelDeliveryId]))}`
      for (const year of ['2025', '2026']) {
        const names = await namesIn(s, `/api/settlement/${year}-01`)
        const says = { cockpit: items.some((i) => i.id === `settlement:${year}-01`), archive: archive.some((t) => t.startsWith(`Abrechnung ${year} `)), calendar: await calendarNames(s, year) }
        seen[names.length > 0 ? 'recipients' : 'none']++
        const wanted = names.length > 0 || says.archive
        assert.deepEqual(says, { cockpit: wanted, archive: wanted, calendar: wanted }, `${year}, ${names.join()}, ${context}`)
        if (year !== '2026') continue
        for (const t of all.filter((x) => names.includes(x.tenantName))) {
          if (t.end !== null && t.end < '2026-01-01') seen.movedOut++
          assert.ok(infos.find((i) => i.tenancyId === t.id)?.pending.includes(year), `Kaution ${t.tenantName}, ${context}`)
        }
      }
      for (const plant of plants.filter((p) => p === plants[0] && !name.endsWith('gemeinsam'))) {
        const names = await namesIn(s, `/api/heating-settlement/${plant.id}/2025-05`)
        if (names.length > 0) assert.ok(items.some((i) => i.heating === `${plant.id}|2025-05`), `Heizkosten ${names.join()}, ${context}`)
      }
    }
    assert.ok(seen.recipients > 5 && seen.none > 0 && seen.items > 10 && (name.endsWith('getrennt') || seen.movedOut > 0), JSON.stringify(seen))
  }))
}

// Getrennte Heizperiode 2025/2026 ohne eigene Position: Die Gasrechnung 2026 steht unter 2026/2027 und reicht hinein.
async function carriedOnly(s: Server) {
  const h = await house(s)
  const plant = await separatePlant(s, { method: 'manual' })
  for (const c of (await s.api<CostItem[]>('/api/costItems')).filter((x) => x.heatingPlantId === plant.id)) await ok(await json(s, 'DELETE', `/api/costItems/${c.id}`))
  const id = await delivery(s, plant.id, { label: 'Gas', invoiceFrom: '2026-01-01', invoiceTo: '2026-12-31' })
  await post(s, '/api/costItems', { ...HEATING, period: '2026-05', key: 'area', heatingPlantId: plant.id, heatingPart: 'fuel', fuelDeliveryId: id, taxYear: 2026 })
  const carried = async () => (await s.api<{ statements: { tenantName: string; rows: { kind?: string }[] }[] }>(`/api/heating-settlement/${plant.id}/2025-05`)).statements
    .filter((x) => x.rows.some((r) => r.kind === 'fuelCarry')).map((x) => x.tenantName).sort()
  return { ...h, plant, carried }
}
for (const [day, when] of [['2027-04-15', 'vor'], ['2027-05-20', 'nach']] as const) {
  test(`Heizkosten nur aus der Rechnung der Nachbarperiode: Die Frist der Heizkostenabrechnung steht ${when} ihrem Ablauf da`, () => withEnv({ NKA_TEST_TODAY: day }, async (s) => {
    const { plant, carried } = await carriedOnly(s)
    assert.deepEqual(await carried(), ['Adler', 'Berger'])
    assert.equal((await heatingOf(s)).filter((i) => i.id === `settlement:heating:${plant.id}:2025-05`).length, 1)
  }))
}
test('Mieter heizt selbst, trägt aber den Teil einer Nachbarrechnung: Die Heizkostenabrechnung steht zur Kaution aus', () => withEnv({ NKA_TEST_TODAY: '2027-04-15' }, async (s) => {
  const { a, carried } = await carriedOnly(s)
  await change(s, a.id, { heatingModel: 'selfSupply', heatingPrepayments: [] })
  assert.ok((await carried()).includes('Adler'))
  const info = (await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')).find((i) => i.tenancyId === a.id)
  assert.ok(info?.pending.includes('Heizkosten 2025/2026'), JSON.stringify(info))
}))

// ---------- Jahre, zu denen nichts erfasst ist (#1255) ----------

// Lange vermietet, spät erfasst: ohne Kosten, die Mieter seit 2020
const LATE = { NKA_TEST_TODAY: '2028-12-24' }
async function lateHouse(s: Server, build: (s: Server) => Promise<HeatingPlant>) {
  const h = await house(s)
  const plant = await build(s)
  for (const c of await s.api<CostItem[]>('/api/costItems')) await ok(await json(s, 'DELETE', `/api/costItems/${c.id}`))
  for (const t of [h.a, h.b]) await change(s, t.id, { start: '2020-01-01', end: null, prepayments: [{ from: '2020-01', monthlyCents: 5000 }], heatingPrepayments: [] })
  return { ...h, plant }
}
type Range = { from: string; to: string }
const bill = async (s: Server, plant: HeatingPlant, period: string, range: Range, over: object = {}) => {
  const id = await delivery(s, plant.id, plant.energy === 'oil' ? { label: 'Öl', deliveredAt: range.from, invoiceDate: range.from, quantity: 3000, quantityUnit: 'l', emissionsKg: 8000, co2CostCents: 44000 } : { label: 'Gas', invoiceFrom: range.from, invoiceTo: range.to })
  const item = await post<{ id: string }>(s, '/api/costItems', { ...HEATING, period, key: 'area', heatingPlantId: plant.id, heatingPart: 'fuel', fuelDeliveryId: id, taxYear: 2026, ...over })
  return { id, itemId: item.id }
}
const stockRow = async (s: Server, plant: HeatingPlant, key: string, body: object) =>
  ok(await json(s, 'PUT', `/api/heating-plants/${plant.id}/periods/${key}/stock`, { stockUnit: 'l', ...body }))
const EMPTY_STOCK = { openingQuantity: 0, openingCostCents: 0, openingEmissionsKg: 0, openingCo2Cents: 0, openingInvoicedBefore2023: false }
// Wo die abgelaufenen Fristen stehen: Zeiträume des Objekts und Heizperioden, an allen drei Stellen
async function overdue(s: Server, propertyId: string) {
  const items = (await itemsOf(s)).filter((i) => i.date < '2028-12-24')
  const archive = await archiveTexts(s, propertyId, '2028-12-24')
  const calendar = (await (await fetch(`${s.base}/api/calendar.ics`)).text()).replace(/\r\n /g, '')
  for (const i of items) {
    assert.ok(archive.some((t) => t.includes(i.label)), `Archivieren: ${i.label}`)
    assert.ok(calendar.includes(i.label), `Kalender: ${i.label}`)
  }
  const expired = archive.filter((t) => (/Frist bis (\d\d)\.(\d\d)\.(\d{4})/.exec(t)?.slice(1).reverse().join('-') ?? '') < '2028-12-24')
  assert.equal(expired.length, items.length, archive.join(' | '))
  return items.map((i) => i.id.replace(/heating:.*:/, 'heating:')).sort()
}
const joint = async (s: Server, energy: string) => (await post<{ plant: HeatingPlant }>(s, '/api/heating-plants', { energy, method: 'manual' })).plant

for (const energy of ['gas', 'oil']) {
  test(`Rechnung nur über 2026 (${energy}): Das leere Vorjahr ist nicht überfällig`, () => withEnv(LATE, async (s) => {
    const { plant, propertyId } = await lateHouse(s, (x) => joint(x, energy))
    await bill(s, plant, '2026-01', { from: '2026-01-01', to: '2026-12-31' })
    assert.deepEqual(await overdue(s, propertyId), ['settlement:2026-01'])
  }))

  test(`Getrennte Heizkostenabrechnung, Rechnung nur über 2026/2027 (${energy}): Die leere Heizperiode davor ist nicht überfällig`, () => withEnv(LATE, async (s) => {
    const { plant, propertyId } = await lateHouse(s, (x) => separatePlant(x, { energy, method: 'manual' }))
    await bill(s, plant, '2026-05', { from: '2026-05-01', to: '2027-04-30' })
    assert.deepEqual(await overdue(s, propertyId), ['settlement:heating:2026-05'])
  }))
}

test('Rechnung reicht ins Vorjahr hinein: Es ist überfällig, denn sein Teil wird dort verteilt', () => withEnv(LATE, async (s) => {
  const { plant, propertyId } = await lateHouse(s, (x) => joint(x, 'gas'))
  await bill(s, plant, '2026-01', { from: '2025-10-01', to: '2026-09-30' })
  assert.deepEqual(await overdue(s, propertyId), ['settlement:2025-01', 'settlement:2026-01'])
}))

test('Leistungszeitraum ohne Lieferung reicht ins Vorjahr: nicht überfällig, denn verteilt wird nur 2026', () => withEnv(LATE, async (s) => {
  const { propertyId } = await lateHouse(s, (x) => joint(x, 'gas'))
  await post(s, '/api/costItems', { ...HEATING, period: '2026-01', key: 'area', serviceFrom: '2025-12-15', serviceTo: '2026-12-14', taxYear: 2026 })
  assert.deepEqual(await overdue(s, propertyId), ['settlement:2026-01'])
}))

test('Öl aus dem Vorjahr verheizt: Das Jahr des Verbrauchs ist überfällig, auch ohne eigene Rechnung', () => withEnv(LATE, async (s) => {
  const { plant, propertyId } = await lateHouse(s, (x) => joint(x, 'oil'))
  await bill(s, plant, '2025-01', { from: '2025-09-15', to: '2025-09-15' })
  await stockRow(s, plant, '2025-01', { ...EMPTY_STOCK, closingQuantity: 1500, closingMeasuredOn: '2025-12-31' })
  assert.deepEqual(await overdue(s, propertyId), ['settlement:2025-01'])
  await stockRow(s, plant, '2026-01', { closingQuantity: 200, closingMeasuredOn: '2026-12-31' })
  assert.deepEqual(await overdue(s, propertyId), ['settlement:2025-01', 'settlement:2026-01'])
}))

// Beide Richtungen an der Abrechnung gemessen: überfällig genau dann, wenn sie Empfänger hat und zu dem Zeitraum etwas erfasst
// ist, nämlich eine Position mit seinem Schlüssel oder Brennstoff, den sie hineinbucht (ihre Gegenbuchung beim Vermieter).
const LATE_BUILDS: Record<string, { build: (s: Server) => Promise<HeatingPlant>; keys: [string, string, string]; month: string; separate?: true }> = {
  'Gas, gemeinsam': { build: (s) => joint(s, 'gas'), keys: ['2025-01', '2026-01', '2027-01'], month: '01' },
  'Öl, gemeinsam': { build: (s) => joint(s, 'oil'), keys: ['2025-01', '2026-01', '2027-01'], month: '01' },
  'Gas, Heizperiode Mai bis April, gemeinsam': { build: (s) => jointPlant(s, { energy: 'gas', method: 'manual' }), keys: ['2024-05', '2025-05', '2026-05'], month: '05' },
  'Gas, getrennt': { build: (s) => separatePlant(s, { method: 'manual' }), keys: ['2025-05', '2026-05', '2027-05'], month: '05', separate: true },
  'Öl, getrennt': { build: (s) => separatePlant(s, { energy: 'oil', method: 'manual' }), keys: ['2025-05', '2026-05', '2027-05'], month: '05', separate: true },
}
let lateSeed = 1255
for (const [name, { build, keys, month, separate }] of Object.entries(LATE_BUILDS)) {
  let seed = lateSeed += 1000
  test(`Invariante: überfällig genau, was erfasst ist (${name})`, () => withEnv(LATE, async (s) => {
    const r = (n: number) => { seed = (seed * 48271) % 2147483647; return Math.floor((seed / 2147483647) * n) }
    const { plant, propertyId } = await lateHouse(s, build)
    const day = (key: string, months: number, end = false) => new Date(Date.UTC(Number(key.slice(0, 4)), Number(month) - 1 + months, end ? 0 : 1)).toISOString().slice(0, 10)
    const seen = { empty: 0, booked: 0, own: 0 }
    let made: { id: string; itemId: string }[] = []
    for (let n = 0; n < 20; n++) {
      for (const m of made) {
        await ok(await json(s, 'DELETE', `/api/costItems/${m.itemId}`))
        await ok(await json(s, 'DELETE', `/api/fuel-deliveries/${m.id}`))
      }
      made = []
      const used = keys.filter(() => r(2) === 0)
      const log: unknown[] = []
      for (const key of used) {
        // Die Rechnung endet in der Heizperiode der Position und reicht manchmal in die davor zurück
        const range = plant.energy === 'oil' ? { from: day(key, 4), to: day(key, 4) } : { from: day(key, r(2) === 0 ? 0 : -1 - r(9)), to: day(key, 1 + r(12), true) }
        log.push([key, range])
        made.push(await bill(s, plant, key, range))
      }
      if (plant.energy === 'oil') {
        for (const [k, key] of keys.entries()) {
          // Einen eigenen Anfangsbestand gibt es nur in der ersten Heizperiode, später ist er der Endbestand der vorigen
          const row = { closingQuantity: r(5) === 0 ? null : (3 - k) * 400, closingMeasuredOn: null, ...(k === 0 ? EMPTY_STOCK : {}) }
          log.push([key, row])
          await stockRow(s, plant, key, row)
        }
      }
      const got = await overdue(s, propertyId)
      for (const key of separate ? keys.slice(0, 2) : ['2025-01', '2026-01']) {
        const x = await s.api<{ statements: unknown[]; landlord: { rows: { costItemId: string; shareCents: number }[] } }>(separate ? `/api/heating-settlement/${plant.id}/${key}` : `/api/settlement/${key}`)
        const booked = x.landlord.rows.some((row) => /^(fuel|stock):/.test(row.costItemId))
        const own = used.some((u) => u === key || (!separate && month === '05' && Number(u.slice(0, 4)) + 1 === Number(key.slice(0, 4))))
        const id = separate ? `settlement:heating:${key}` : `settlement:${key}`
        if (own || booked) assert.ok(x.statements.length > 0, `Fall ${n}, ${id}: niemand bekommt sie`)
        assert.equal(got.includes(id), own || booked, `Fall ${n}, ${id}: eigene ${own}, gebucht ${booked}, ${JSON.stringify(log)}`)
        seen[own ? 'own' : booked ? 'booked' : 'empty']++
      }
    }
    assert.ok(seen.empty > 3 && seen.booked > 0 && seen.own > 3, JSON.stringify(seen))
  }))
}

// ---------- Einwendungsfrist der getrennten Heizkostenabrechnung (#1234) ----------

const objectionsOf = async (s: Server) => (await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i) => i.kind === 'objection')
const objectionEvents = async (s: Server, query = '') =>
  (await (await fetch(`${s.base}/api/calendar.ics${query}`)).text()).replace(/\r\n /g, '').split('\r\n').filter((l) => l.startsWith('SUMMARY:') && l.includes('Einwendung')).map((l) => l.replace(/^SUMMARY:.*?Einwendung/, 'Einwendung').replaceAll('\\,', ','))

test('Einwendungsfrist der Heizkostenabrechnung nach dem Versand, neben der des Objekts, im Cockpit und im Kalender', () => withEnv({ NKA_TEST_TODAY: '2027-04-20' }, async (s) => {
  const { b } = await house(s)
  const plant = await separatePlant(s)
  const url = `/api/heating-settlement/${plant.id}/2025-05`
  await ok(await json(s, 'POST', `${url}/close`, {}), 201)
  assert.deepEqual(await objectionsOf(s), [])
  await ok(await json(s, 'PUT', `${url}/close`, { sentAt: '2026-06-10' }))
  await ok(await json(s, 'POST', '/api/settlement/2025-01/close', { sentAt: '2026-05-05' }), 201)
  const item = { kind: 'objection', id: `objection:heating:${plant.id}:2025-05`, date: '2027-06-30', period: '2026-01', label: '2025/2026', sentAt: '2026-06-10', heating: `${plant.id}|2025-05` }
  assert.deepEqual((await objectionsOf(s)).filter((i) => i.heating !== undefined), [item])
  assert.deepEqual((await objectionsOf(s)).map((i) => i.id), ['objection:2025-01', item.id])
  assert.deepEqual((await objectionEvents(s)).sort(), ['Einwendungsfrist der Mieter endet etwa, Abrechnung 2025', 'Einwendungsfrist der Mieter endet etwa, Heizkostenabrechnung 2025/2026'])
  // #699: Berger bekam sie an einem anderen Tag; je Datum ein Eintrag mit seinen Mietern
  await ok(await json(s, 'PUT', `${url}/dispatch/${b.id}`, { ownDate: true, sentAt: '2026-05-20' }))
  assert.deepEqual((await objectionsOf(s)).filter((i) => i.heating !== undefined), [
    { ...item, id: `${item.id}:2026-05-20`, date: '2027-05-31', sentAt: '2026-05-20', tenants: ['Berger'] }, { ...item, tenants: ['Adler'] },
  ])
  // Ein zweites Objekt nennt sie nicht
  const other = await post<{ id: string }>(s, '/api/properties', { name: 'Haus 2' })
  assert.deepEqual((await s.api<UpcomingDeadlines>(`/api/upcoming?property=${other.id}`)).items.filter((i) => i.kind === 'objection'), [])
}))

test('Heizkostenabrechnung nur an das Gewerbe versandt: kein Verweis auf § 556 BGB bei der Einwendungsfrist', () => withEnv({ NKA_TEST_TODAY: '2027-04-20' }, async (s) => {
  const { b, eg } = await house(s)
  const plant = await separatePlant(s)
  await ok(await json(s, 'PUT', `/api/units/${eg.id}`, { ...eg, kind: 'gewerbe' }))
  await change(s, b.id, { heatingModel: 'inclusive', heatingPrepayments: [] })
  assert.deepEqual(await namesIn(s, `/api/heating-settlement/${plant.id}/2025-05`), ['Adler'])
  await ok(await json(s, 'POST', `/api/heating-settlement/${plant.id}/2025-05/close`, { sentAt: '2026-06-10' }), 201)
  assert.deepEqual((await objectionsOf(s)).map((i) => [i.heating, i.nonResidential]), [[`${plant.id}|2025-05`, true]])
}))

for (const heating of [true, false]) {
  test(`Mieter der Wohnung danach gelöscht, daneben Gewerbe: Die Einwendungsfrist gilt weiter (${heating ? 'Heizkostenabrechnung' : 'Abrechnung des Objekts'})`, () => withEnv({ NKA_TEST_TODAY: '2027-04-20' }, async (s) => {
    const { b, eg } = await house(s)
    const plant = await separatePlant(s)
    await ok(await json(s, 'PUT', `/api/units/${eg.id}`, { ...eg, kind: 'gewerbe' }))
    await ok(await json(s, 'POST', heating ? `/api/heating-settlement/${plant.id}/2025-05/close` : '/api/settlement/2025-01/close', { sentAt: '2026-06-10' }), 201)
    const flags = async () => (await objectionsOf(s)).map((i) => i.nonResidential === true)
    assert.deepEqual(await flags(), [false])
    await ok(await json(s, 'DELETE', `/api/tenancies/${b.id}`))
    assert.deepEqual(await flags(), [false])
  }))
}
