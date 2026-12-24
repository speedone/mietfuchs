// „Demnächst fällig“, Kalenderdatei und Abo nennen die Frist der getrennten Heizkostenabrechnung (#1233), je Heizperiode einmal.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withEnv, type Server } from '../testing/api.ts'
import { house, json, ok, post, separatePlant } from '../testing/dispatchHouse.ts'
import type { DepositStatementInfo, HeatingPlant, Property, Tenancy, Unit, UpcomingDeadline, UpcomingDeadlines } from '../../shared/types.ts'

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

// ---------- Wer eine Abrechnung bekommt (Durchsicht #1233, #1239) ----------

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
