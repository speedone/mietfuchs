// Schnittstelle, Thema Zähler und Ablesungen (#1244): dieselben Zahlen wie die internen Routen, was fehlt, was geschätzt oder
// gerechnet ist, Grenzen der Liste. Namen und OpenAPI prüfen die gemeinsamen Tests über testing/apiThemes/meters.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, Meter, Property, Reading, Tenancy, Unit, UnitConsumptionReport } from '../../shared/types.ts'
import { besideServer, errorFrom, startServerIn, type Server } from '../testing/api.ts'
import { call, createKey, newDir, startFixture } from '../testing/apiV1.ts'
import type { ConsumptionOverviewRow } from '../src/calc.ts'

const TODAY = { NKA_TEST_TODAY: '2026-12-05' }
const start = (): Promise<Server> => startServerIn(newDir(), TODAY)
const poster = (s: Server) => <T>(path: string, body: unknown, method = 'POST') => s.api<T>(path, { method, body: JSON.stringify(body) })
const round = (n: number | null, places: number): number | null => (n === null ? null : Number(n.toFixed(places)))

for (const fixture of ['0.13.1', '0.28.0', '0.28.0+heizung']) {
  test(`Zähler: Verbrauch, Lücken und Stände gleichen den internen Routen, Bestand der Version ${fixture}`, async () => {
    const s = await startFixture(fixture, TODAY)
    try {
      const { key } = await createKey(s)
      let compared = 0
      for (const p of (await call(s, key, '/properties')).body.properties) {
        const meters = await s.api<Meter[]>(`/api/meters?property=${p.id}`)
        const listed = (await call(s, key, `/properties/${p.id}/meters`)).body.meters
        assert.deepEqual(listed.map((m: any) => [m.id, m.type, m.unitId]), meters.map((m) => [m.id, m.type, m.unitId]))
        const readings = await s.api<Reading[]>(`/api/readings?property=${p.id}`)
        const got = (await call(s, key, `/properties/${p.id}/readings?from=2000-01-01`)).body
        assert.equal(got.total, readings.length)
        assert.deepEqual(new Map(got.readings.map((r: any) => [r.id, `${r.meterId} ${r.date} ${r.value}`])), new Map(readings.map((r) => [r.id, `${r.meterId} ${r.date} ${r.value}`])))
        for (const year of [2024, 2025, 2026]) {
          const { body } = await call(s, key, `/properties/${p.id}/consumption/${year}`)
          const page = await s.api<ConsumptionOverviewRow[]>(`/api/consumption/${year}?property=${p.id}`)
          const report = await s.api<UnitConsumptionReport>(`/api/unit-consumption/${year}?property=${p.id}`)
          assert.deepEqual(body.meters.map((m: any) => [m.meterId, m.consumption ?? 0, m.missing, m.tolerated, m.lastReadingOn, m.notices.map((n: any) => n.code)]),
            page.map((c) => [c.meterId, c.consumption, c.periodGap, c.periodSlack, c.lastReadingOn, c.notices.map((n) => n.code)]))
          const placesOf = (r: { rated: boolean }): number => (r.rated ? 3 : 2)
          assert.deepEqual(body.rows.map((r: any) => [r.unitId, r.type, r.unit, r.meterIds, r.current.value, r.current.complete, r.previous.value, r.tenants.map((t: any) => [t.tenancyId, t.value])]),
            report.rows.map((r) => [r.unitId, r.type, r.unit || null, r.meters.map((m) => m.id), round(r.current.value, placesOf(r)), r.current.full, round(r.previous.value, placesOf(r)), r.tenants.map((t) => [t.tenancyId, round(t.value, placesOf(r))])]))
          compared += report.rows.filter((r) => r.current.value !== null).length
        }
      }
      assert.ok(compared > 2, `nur ${compared} Zeilen verglichen`)
    } finally {
      await s.stop()
    }
  })
}

test('Zähler: abgelesen, geschätzt, gerechnet, fehlend, Zählerwechsel, Haupt- und Unterzähler', async () => {
  const s = await start()
  try {
    const post = poster(s)
    const unit = await post<Unit>('/api/units', { name: 'EG', areaM2: 60, participates: true })
    await post<Tenancy>('/api/tenancies', { unitId: unit.id, tenantName: 'Weber', persons: 1, start: '2021-01-01', end: null, prepayments: [] })
    const meter = (over: Partial<Meter>) => post<Meter>('/api/meters', { name: 'Zähler', unitId: null, type: 'kaltwasser', unit: 'm³', ...over })
    const read = (m: Meter, date: string, value: number, over: Partial<Reading> = {}) => post<Reading>('/api/readings', { meterId: m.id, date, value, ...over })

    const main = await meter({ name: 'Haus', meterNumber: 'HW-1', calibratedUntil: 2024 })
    await read(main, '2024-12-31', 100)
    await read(main, '2025-12-31', 300)
    const water = await meter({ name: 'Bad Weber', unitId: unit.id })
    await read(water, '2024-12-31', 10)
    await read(water, '2025-06-30', 0, { replacement: true, oldEndValue: 40 })
    await read(water, '2025-12-31', 25, { estimated: true, estimateReason: 'Weber nicht da' })
    const power = await meter({ name: 'Strom Weber', unitId: unit.id, type: 'strom', unit: 'kWh', marketLocation: '41373559241' })
    await read(power, '2024-10-01', 0)
    await read(power, '2026-03-31', 546)
    const garden = await meter({ name: 'Garten', scope: 'common' })
    await read(garden, '2024-12-31', 5)
    await read(garden, '2025-09-30', 9)
    const never = await meter({ name: 'Gas', unitId: unit.id, type: 'sonstig', unit: 'Flaschen Weber' })
    const item = await post<CostItem>('/api/costItems', {
      period: '2025-01', category: 'Wasserversorgung', description: 'Wasser', amountCents: 10000, key: 'meter', meterType: 'kaltwasser',
      meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord', unitIds: null, subMeters: [{ meterId: garden.id, target: 'landlord' }] },
    })
    const [p] = await s.api<Property[]>('/api/properties')
    const at = `/properties/${p?.id}`
    const { key } = await createKey(s)
    const { key: contact } = await createKey(s, { name: 'mit Kontakt- und Bankdaten', permissions: ['read', 'bank'] })

    const listed = async (k: string) => new Map<string, any>((await call(s, k, `${at}/meters`)).body.meters.map((m: any) => [m.id, m]))
    const plain = await listed(key)
    assert.deepEqual([main, water, garden, never].map((m) => plain.get(m.id).place), ['house', 'unit', 'common', 'unit'])
    assert.deepEqual([plain.get(water.id).unitName, plain.get(main.id).calibratedUntil, plain.get(never.id).unit, plain.get(never.id).lastReading], [unit.name, 2024, 'Flaschen Weber', null])
    assert.deepEqual(plain.get(water.id).replacements, [{ on: '2025-06-30', oldEndValue: 40, newStartValue: 0, oldEndLowValue: null, newStartLowValue: null, tariffSwitch: false }])
    assert.deepEqual(plain.get(water.id).lastReading, { date: '2025-12-31', value: 25, estimated: true, lowValue: null })
    assert.deepEqual([plain.get(main.id).meterNumber, plain.get(water.id).name], ['HW-1', 'Bad Weber'])
    for (const m of plain.values()) assert.ok(!('marketLocation' in m))
    assert.equal((await listed(contact)).get(power.id).marketLocation, '41373559241')

    const { body, text } = await call(s, key, `${at}/consumption/2025`)
    assert.ok(!text.includes('41373559241'))
    const row = (m: Meter) => body.rows.find((r: any) => r.meterIds.includes(m.id))
    const check = (m: Meter) => body.meters.find((x: any) => x.meterId === m.id)
    assert.deepEqual([row(main).current.value, row(main).current.quality, row(main).current.complete], [200, 'read', true])
    assert.deepEqual([row(water).current.value, row(water).current.quality, row(water).current.estimatedOn], [55, 'estimated', ['2025-12-31']])
    assert.deepEqual([row(power).current.quality, row(power).current.interpolated[0]], ['interpolated', { day: '2024-12-31', before: '2024-10-01', after: '2026-03-31' }])
    assert.deepEqual([row(water).tenants[0].tenantName, row(water).tenants[0].value], ['Weber', 55])
    assert.deepEqual([check(garden).missing, row(garden).current.complete], [{ from: '2025-10-01', to: '2025-12-31' }, false])
    // Nie abgelesen heißt null, nicht 0
    assert.deepEqual([check(never).consumption, check(never).missing, check(never).lastReadingOn, check(never).usedByCosts, row(never).current.quality], [null, { from: '2025-01-01', to: '2025-12-31' }, null, false, 'none'])
    // Ohne Verbrauch gibt es nichts zu teilen
    assert.deepEqual([row(never).tenants[0].value, row(never).tenants[0].measured, row(water).tenants[0].measured], [null, null, true])
    assert.equal(check(water).usedByCosts, true)
    assert.equal(body.running, false)
    const running = (await call(s, key, `${at}/consumption/2026`)).body
    assert.equal(running.running, true)
    assert.deepEqual([running.rows.find((r: any) => r.meterIds.includes(main.id)).current.value, running.rows.find((r: any) => r.meterIds.includes(power.id)).current.complete], [null, false])
    assert.ok(check(main).notices.some((n: any) => n.code === 'meter.calibration-overdue' && n.text.length > 0))
    assert.deepEqual(body.subMeters, [{ costItemId: item.id, mainMeterId: null, type: 'kaltwasser', unitMeterIds: null, commonMeterIds: [garden.id] }])

    // Die Kennung hängt am Zähler, nicht an Name, Nummer oder Reihenfolge
    await post(`/api/meters/${water.id}`, { ...water, name: 'Küche', meterNumber: 'NEU-7' }, 'PUT')
    assert.equal((await listed(key)).get(water.id).name, 'Küche')
  } finally {
    await s.stop()
  }
})

test('Ablesungen: Vorgabe des Zeitraums, Blättern ohne Lücke, Eingabefehler, Zähler eines anderen Objekts', async () => {
  const s = await start()
  try {
    const post = poster(s)
    const m = await post<Meter>('/api/meters', { name: 'Haus', unitId: null, type: 'strom', unit: 'kWh' })
    const other = await post<Property>('/api/properties', { name: 'Zweites Haus' })
    const foreign = await post<Meter>(`/api/meters?property=${other.id}`, { name: 'Fremd', unitId: null, type: 'strom', unit: 'kWh' })
    const c = await besideServer(s.dataDir)
    // 1201 Tage ab 2023-01-01, rückwärts eingetragen
    const days = Array.from({ length: 1201 }, (_, i) => `('r${i}', '${m.id}', '${new Date(Date.UTC(2023, 0, 1 + i)).toISOString().slice(0, 10)}', ${i})`)
    c.exec(`INSERT INTO readings (id, meter_id, date, value) VALUES ${days.reverse().join(', ')}`)
    c.exec(`INSERT INTO readings (id, meter_id, date, value) VALUES ('krumm', '${m.id}', 'bei Weber', 1)`)
    c.close()
    const at = `/properties/${m.propertyId}/readings`
    const { key } = await createKey(s)
    const first = (await call(s, key, at)).body
    assert.deepEqual([first.from, first.to, first.readings[0].date, first.limit, first.nextOffset], ['2024-12-31', null, '2024-12-31', 500, null])
    assert.equal((await call(s, key, `/properties/${m.propertyId}/meters`)).body.meters[0].lastReading.date, '2026-04-15')
    const seen: number[] = []
    for (let offset: number | null = 0; offset !== null;) {
      const { body } = await call(s, key, `${at}?from=2023-01-01&meterId=${m.id}&offset=${offset}`)
      assert.deepEqual([body.total, body.withoutDate], [1201, 1])
      assert.ok(body.readings.length <= 500)
      seen.push(...body.readings.map((r: any) => r.value))
      offset = body.nextOffset
    }
    assert.deepEqual(seen, Array.from({ length: 1201 }, (_, i) => i))
    assert.deepEqual((await call(s, key, `${at}?from=2024-02-01&to=2024-02-29`)).body.total, 29)
    for (const [query, status, pattern] of [
      ['from=2025-02-30', 400, /from .*JJJJ-MM-TT/], ['to=Weber', 400, /to .*JJJJ-MM-TT/], ['from=2025-02-01&to=2025-01-01', 400, /nach dem Tag to/], ['offset=-1', 400, /offset/],
      ['from=2025-01-01&from=2025-01-02', 400, /from/], [`meterId=${foreign.id}`, 404, /Zähler gibt es in diesem Objekt nicht/], ['meterId=Weber', 404, /Zähler gibt es in diesem Objekt nicht/],
    ] as const) {
      const res = await fetch(`${s.base}/api/v1${at}?${query}`, { headers: { authorization: `Bearer ${key}` } })
      assert.equal(res.status, status, query)
      const error = await errorFrom(res)
      assert.match(error, pattern)
      assert.ok(!error.includes('Weber'))
    }
  } finally {
    await s.stop()
  }
})

// #1343: Die Übersicht der Schnittstelle fragt die Tagesabdeckung mit dem gelesenen Bestand, wie die Seite „Zähler“. Ein
// krumm gespeicherter, aber lesbarer Tag (31.12.2025 in deutscher Schreibweise) zählt als dieser Tag; vorher fiel die
// Ablesung hier heraus, und der Zähler galt als nicht gemessen, obwohl die Abrechnung mit ihr rechnet.
test('Verbrauch über die Schnittstelle: eine krumm gespeicherte, lesbare Ablesung zählt wie auf der Seite Zähler, eine unlesbare ergibt 409', async () => {
  const s = await start()
  try {
    const post = poster(s)
    const m = await post<Meter>('/api/meters', { name: 'Haus', unitId: null, type: 'strom', unit: 'kWh' })
    await post<Reading>('/api/readings', { meterId: m.id, date: '2024-12-31', value: 100 })
    await post<Reading>('/api/readings', { meterId: m.id, date: '2025-12-31', value: 400 })
    const c = await besideServer(s.dataDir)
    c.exec(`UPDATE readings SET date = '31.12.2025' WHERE date = '2025-12-31'`)
    c.close()
    const { key } = await createKey(s)
    const { status, body } = await call(s, key, `/properties/${m.propertyId}/consumption/2025`)
    const page = await s.api<ConsumptionOverviewRow[]>(`/api/consumption/2025?property=${m.propertyId}`)
    assert.equal(status, 200)
    assert.deepEqual([body.meters[0].consumption, body.meters[0].missing], [page[0]?.consumption, page[0]?.periodGap])
    assert.equal(body.meters[0].consumption, 300)
    // Eine unlesbare Ablesung fällt nicht still weg: 409 mit Satz, wie es an `API_SOURCE` steht.
    const again = await besideServer(s.dataDir)
    again.exec(`INSERT INTO readings (id, meter_id, date, value) VALUES ('krumm', '${m.id}', 'bei Weber', 1)`)
    again.close()
    const bad = await call(s, key, `/properties/${m.propertyId}/consumption/2025`)
    assert.equal(bad.status, 409)
    assert.match(bad.text, /Eine Ablesung dieses Objekts trägt keinen lesbaren Tag oder Stand/)
  } finally {
    await s.stop()
  }
})
