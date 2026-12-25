// Schnittstelle, Thema Fristen, Hinweise und Berichte (#1244): dieselben Einträge und Beträge wie die Routen der Oberfläche,
// die Objektgrenze bei Einträgen für mehrere Objekte, und was der gemeinsame Namenstest nicht hat (Geräte).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flowOf, incomeOf, costsOf } from '../../shared/cashFlow.ts'
import type { PropertyReturn } from '../../shared/propertyReturn.ts'
import type { Equipment, Meter, Property, Settlement, Tenancy, Unit, UpcomingDeadlines } from '../../shared/types.ts'
import type { VacancyReport } from '../../shared/vacancy.ts'
import { besideServer, withEnv, type Server } from '../testing/api.ts'
import type { Caller, Source } from '../src/api/action.ts'
import { REPORT_ACTIONS } from '../src/api/reports.ts'
import { call, createKey, startFixture } from '../testing/apiV1.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const TODAY = '2026-11-20'

async function twoHouses(s: Server) {
  const [first] = await s.api<Property[]>('/api/properties')
  const a = first?.id ?? assert.fail('Objekt fehlt')
  const { id: b } = await post<Property>(s, '/api/properties', { name: 'Geheimweg 3' })
  const eg = await post<Unit>(s, `/api/units?property=${a}`, { name: 'Geheim-EG', areaM2: 80, participates: true })
  const og = await post<Unit>(s, `/api/units?property=${a}`, { name: 'Geheim-OG', areaM2: 60, participates: true })
  const base = { persons: 1, prepaymentOverrides: {}, prepayments: [{ from: '2025-01', monthlyCents: 15000 }] }
  const t = await post<Tenancy>(s, `/api/tenancies?property=${a}`, { ...base, unitId: eg.id, tenantName: 'Geheim-Weber', start: '2025-01-01', end: null, baseRents: [{ from: '2025-01', monthlyCents: 80000 }] })
  const out = await post<Tenancy>(s, `/api/tenancies?property=${a}`, { ...base, unitId: og.id, tenantName: 'Geheim-Kurz', start: '2025-01-01', end: '2026-06-30', baseRents: [{ from: '2025-01', monthlyCents: 60000 }] })
  await post(s, `/api/deposit-entries?property=${a}`, { tenancyId: out.id, date: '2025-01-05', kind: 'received', amountCents: 120000 })
  await post(s, `/api/costItems?property=${a}`, { period: '2025-01', category: 'Grundsteuer', description: 'Geheim-Bescheid', amountCents: 60000, key: 'area' })
  await post(s, `/api/payments?property=${a}`, { tenancyId: t.id, date: '2025-02-03', amountCents: 95000 })
  const meter = await post<Meter>(s, `/api/meters?property=${a}`, { name: 'Geheim-Zähler', unitId: eg.id, type: 'kaltwasser', unit: 'm³', calibratedUntil: 2026 })
  const alarm = await post<Equipment>(s, `/api/equipment?property=${a}`, { unitId: eg.id, kind: 'smokeAlarm', label: 'Geheim-Melder', quantity: 1, installedOn: '2017-01-10' })
  await post(s, `/api/custom-reminders?property=${a}`, { title: 'Geheim-Termin', dueOn: '2026-12-01', unitId: og.id, note: 'Geheim-Notiz' })
  await post(s, '/api/custom-reminders', { title: 'Geheim-Alle', dueOn: '2026-12-02', allProperties: true })
  await post(s, '/api/loans', {
    label: 'Geheim-Kredit', amountCents: 20_000_000, paidOutOn: '2024-01-01', terms: [{ validFrom: null, rateMilli: null, paymentCents: null, repaymentKind: null, fixedUntil: '2027-06-30' }],
    splits: [{ validFrom: null, parts: [{ propertyId: a, unitId: null, amountCents: 10_000_000 }, { propertyId: b, unitId: null, amountCents: 10_000_000 }] }],
  })
  return { a, b, eg, og, t, out, meter, alarm }
}

test('Schnittstelle, Fristen: dieselben Einträge wie „Demnächst fällig“, mit Mieter und Einheit', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await twoHouses(s)
    const { key } = await createKey(s)
    const internal = await s.api<UpcomingDeadlines>(`/api/upcoming?property=${h.a}`)
    const { body, text } = await call(s, key, `/properties/${h.a}/deadlines`)
    assert.ok(!text.includes('Geheim-Notiz'), text)
    assert.deepEqual([body.asOf, body.until], [internal.today, internal.until])
    assert.deepEqual(body.deadlines.map((d: any) => d.id).sort(), internal.items.map((i) => i.id).sort())
    const of = (kind: string) => body.deadlines.find((d: any) => d.kind === kind) ?? assert.fail(`${kind} fehlt: ${text}`)
    assert.deepEqual([of('settlement').date, of('settlement').dateMeaning, of('settlement').stage, of('settlement').periodKey], ['2026-12-31', 'due', 'notClosed', '2025-01'])
    assert.deepEqual([of('deposit').heldCents, of('deposit').tenancyId, of('deposit').unitId, of('deposit').date, of('deposit').dateMeaning], [120000, h.out.id, h.og.id, '2026-06-30', 'since'])
    assert.deepEqual([of('deposit').tenantName, of('deposit').unitName], ['Geheim-Kurz', 'Geheim-OG'])
    assert.deepEqual([of('calibration').meterId, of('calibration').unitId], [h.meter.id, h.eg.id])
    assert.deepEqual([of('loanFixedRate').date, of('loanFixedRate').unitId], ['2027-06-30', null])
    const duty = internal.items.find((i) => i.kind === 'duty') ?? assert.fail('Prüfung fehlt')
    assert.deepEqual([of('duty').title, of('duty').date, of('duty').unitId], [duty.kind === 'duty' && duty.title, duty.date, h.eg.id])
    assert.equal(body.deadlines.find((d: any) => d.date === '2026-12-01').unitId, h.og.id)

    // Zwei Jahre voraus: alles aus der kurzen Liste und die Frist des laufenden Zeitraums
    const far = (await call(s, key, `/properties/${h.a}/deadlines?days=730`)).body
    const ids = far.deadlines.map((d: any) => d.id)
    assert.equal(new Set(ids).size, ids.length)
    for (const i of internal.items) assert.ok(ids.includes(i.id), i.id)
    assert.ok(ids.includes('settlement:2026-01'))
    assert.equal((await call(s, key, `/properties/${h.a}/deadlines?days=91`)).status, 400)
  })
})

test('Schnittstelle, Fristen: Bezeichnungen über mehrere Objekte nur für einen Zugang zu allen', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await twoHouses(s)
    const { key: all } = await createKey(s, { name: 'alle' })
    const { key: one } = await createKey(s, { properties: [h.a] })
    const subjects = async (key: string) => (await call(s, key, `/properties/${h.a}/deadlines`)).body.deadlines.flatMap((d: any) => (d.subject === undefined ? [] : [d.subject])).sort()
    const own = [h.alarm.label, 'Geheim-Termin', 'Geheim-Zähler']
    assert.deepEqual([...new Set(await subjects(all))], [...own, 'Geheim-Alle', 'Geheim-Kredit'].sort())
    assert.deepEqual([...new Set(await subjects(one))], own.sort())
    const text = (await call(s, one, `/properties/${h.a}/deadlines`)).text + (await call(s, one, `/properties/${h.a}/cash-flow`)).text
    assert.ok(!text.includes(h.b) && !text.includes('Geheim-Notiz') && !text.includes('Geheimweg'), text)
  })
})

test('Schnittstelle, Leerstand und Geldfluss: auf den Cent wie die Berichte', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await twoHouses(s)
    const { key } = await createKey(s)
    const internal = await s.api<VacancyReport>(`/api/vacancy/2026?property=${h.a}`)
    const { body } = await call(s, key, `/properties/${h.a}/vacancy/2026`)
    assert.ok(internal.totals.lostRentCents > 0)
    assert.equal(body.lostRentCents, internal.totals.lostRentCents)
    assert.deepEqual(body.counted, internal.window)
    assert.deepEqual(body.units.map((u: any) => [u.unitId, u.rentedDays, u.selfUsedDays, u.vacantDays, u.vacantSpans, u.lostRentCents]), internal.units.map((u) => [u.unitId, u.rentedDays, u.selfDays, u.vacantDays, u.spans, u.lostRentCents]))
    assert.deepEqual(body.units.map((u: any) => [u.unitId, u.stateToday]), [[h.eg.id, 'rented'], [h.og.id, 'free']])
    assert.equal((await call(s, key, `/properties/${h.a}/vacancy/2027`)).status, 400)

    const flow = (await call(s, key, `/properties/${h.a}/cash-flow`)).body.years
    const y2025 = flow.find((y: any) => y.year === 2025)
    assert.deepEqual([y2025.incomeCents, y2025.expensesCents, y2025.resultCents], [95000, 60000, 35000])
    assert.deepEqual([y2025.financing.interestCents, y2025.financing.leftCents], [null, null], 'fehlender Wert der Bank ist nicht 0')
    assert.equal(y2025.tenanciesWithoutPayment, 1)
    const y2026 = flow.find((y: any) => y.year === 2026)
    assert.deepEqual([y2026.running, y2026.incomeCents, y2026.resultCents], [true, null, null], 'ohne Zahlung unbekannt, nicht 0')
  })
})

test('Schnittstelle, Berichte und Hinweise: gleich den internen Routen, Bestand einer veröffentlichten Version', async () => {
  const s = await startFixture('0.28.0+heizung', { NKA_TEST_TODAY: TODAY })
  try {
    const { key } = await createKey(s)
    let years = 0
    let notices = 0
    for (const p of (await call(s, key, '/properties')).body.properties) {
      const { cash } = await s.api<PropertyReturn>(`/api/property-return?property=${p.id}`)
      const flow = (await call(s, key, `/properties/${p.id}/cash-flow`)).body.years
      assert.deepEqual(flow.map((y: any) => y.year), cash.map((y) => y.year))
      for (const [i, y] of cash.entries()) {
        if (!y.ok) { assert.equal(flow[i].available, false); continue }
        years++
        assert.equal(flow[i].expensesCents, costsOf(y.lines))
        assert.deepEqual([flow[i].incomeCents, flow[i].resultCents], y.gap ? [null, null] : [incomeOf(y.lines), flowOf(y.lines)])
        const total = (list: { amountCents: number }[]) => list.reduce((a, l) => a + l.amountCents, 0)
        assert.deepEqual([total(flow[i].income), total(flow[i].expenses)], [incomeOf(y.lines), costsOf(y.lines)])
      }
      for (const year of [2024, 2025]) {
        const internal = await s.api<Settlement>(`/api/settlement/${year}-01?property=${p.id}`)
        const path = `/properties/${p.id}/settlements/${year}-01/notices`
        const list = (await call(s, key, path)).body.notices
        assert.deepEqual(list.map((n: any) => [n.code, n.level, n.subjectId]), (internal.notices ?? []).map((n) => [n.code, n.level, n.subject?.id || null]))
        assert.ok(list.every((n: any) => n.finding.length > 0))
        notices += list.length
      }
    }
    assert.ok(years > 1 && notices > 0, `${years} Jahre, ${notices} Hinweise`)
  } finally {
    await s.stop()
  }
})

test('Schnittstelle, Fristen und Berichte: Fehlt ein Einzugstag, nennt der Satz keinen Mieter', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await twoHouses(s)
    const c = await besideServer(s.dataDir)
    try {
      c.exec(`UPDATE tenancies SET start = '' WHERE id = '${h.t.id}'`)
    } finally {
      c.close()
    }
    const { key } = await createKey(s)
    // Jeder lesende Weg der Schnittstelle unter einem Objekt, aus ihrer eigenen Beschreibung (eine neue Abfrage ist von
    // selbst dabei), mit jedem unlesbaren Einzug (#1374): Entweder hängt die Antwort nicht am Einzug (dieselbe wie mit
    // lesbarem), oder sie lehnt mit dem Satz ab, ohne den Mieter zu nennen. Still ohne den Mieter weiterrechnen gilt nicht.
    const document = (await call(s, key, '/openapi.json')).body as { paths: Record<string, { get?: unknown }> }
    const paths = Object.entries(document.paths).filter(([p, v]) => v.get && p.startsWith('/properties/{propertyId}')).map(([p]) => p)
    assert.ok(paths.length > 15, `nur ${paths.length} Wege`)
    const urlOf = (p: string): string | null => {
      const url = p.replace('{propertyId}', h.a).replace('{year}', '2025').replace('{period}', '2025').replace('{tenancyId}', h.t.id)
      return url.includes('{') ? null : url
    }
    const good = new Map<string, string>()
    const refusing: string[] = []
    const wrong: string[] = []
    for (const start of ['2025-01-01', '', 'unbekannt', '2025-13-01', '99.99.2025']) {
      const c2 = await besideServer(s.dataDir)
      try {
        c2.exec(`UPDATE tenancies SET start = '${start}' WHERE id = '${h.t.id}'`)
      } finally {
        c2.close()
      }
      for (const p of paths) {
        const url = urlOf(p)
        if (url === null) continue
        const res = await call(s, key, url)
        const text = res.text.replaceAll(start === '' ? '\u0000' : start, '<Einzug>').replaceAll('2025-01-01', '<Einzug>')
        if (start === '2025-01-01') {
          good.set(p, text)
          continue
        }
        if (res.status === 409 && /fehlt der Einzug/.test(String(res.body.error)) && !res.text.includes('Geheim')) refusing.push(p)
        // Die Stammdaten zeigen das Mietverhältnis, wie es gespeichert ist
        else if (res.status === 200 && (text === good.get(p) || p === '/properties/{propertyId}/tenancies')) continue
        else wrong.push(`${p} mit Einzug „${start}“: ${res.status} ${res.text.slice(0, 100)}`)
      }
    }
    assert.deepEqual(wrong, [])
    for (const p of ['deadlines', 'vacancy/{year}', 'settlements/{period}']) assert.ok(refusing.includes(`/properties/{propertyId}/${p}`), `${p} lehnt nicht ab`)
    assert.equal((await call(s, key, `/properties/${h.a}/deadlines`)).status, 409)
  })
})

test('Schnittstelle, Fristen: Die nächste Stufe einer Staffelmiete sagt, ob sie netto oder brutto ist', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [property] = await s.api<Property[]>('/api/properties')
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ vatStatus: [{ from: '2025-01-01', status: 'regular' }] }) })
    const base = { persons: 1, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, rentKind: 'staggered', baseRents: [{ from: '2025-01', monthlyCents: 100000 }, { from: '2027-01', monthlyCents: 110000 }] }
    const [shop, flat] = [await post<Unit>(s, '/api/units', { name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }), await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true, kind: 'wohnung' })]
    const net = await post<Tenancy>(s, '/api/tenancies', { ...base, unitId: shop.id, tenantName: 'Laden', vat: [{ from: '2025-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }], vatEnteredNet: true })
    const none = await post<Tenancy>(s, '/api/tenancies', { ...base, unitId: flat.id, tenantName: 'Wohnung' })
    const { key } = await createKey(s)
    const steps = (await call(s, key, `/properties/${property?.id}/deadlines`)).body.deadlines.filter((d: any) => d.kind === 'rentStep')
    const of = (id: string) => { const d = steps.find((x: any) => x.tenancyId === id); return [d?.date, d?.newRentCents, d?.newRentBasis] }
    assert.deepEqual([of(net.id), of(none.id)], [['2027-01-01', 110000, 'net'], ['2027-01-01', 110000, null]])
  })
})

// Eine getrennte Heizkostenabrechnung mit Umsatzsteuer ist in keinem Bestand; der Eintrag kommt deshalb unmittelbar
test('Schnittstelle, Fristen: Die Rechnung zur Heizperiode nennt den Zeitraum, unter dem get_heating_settlements sie zeigt', async () => {
  const property = { id: 'o', name: 'Haus', kind: 'mfh', periodRules: { startMonth: 7, changes: [] } }
  const plant = { id: 'p1', propertyId: 'o', periodStartMonth: 5, periodChanges: [] }
  const entry = { kind: 'invoiceDue', date: '2026-10-31', label: '', tenancyId: 'x', tenantName: 'x', warning: false }
  const items = [{ ...entry, id: 'a', period: '2025-05', plantId: 'p1' }, { ...entry, id: 'b', period: '2025-07' }, { ...entry, id: 'c', period: '2025-05', plantId: 'fort' }]
  const source = {
    today: () => TODAY, stock: async () => ({ properties: [property], units: [], tenancies: [], meters: [], heatingPlants: [plant], settings: {} }),
    reports: { deadlines: async () => ({ today: TODAY, until: TODAY, items, unitOf: new Map() }) },
  } as unknown as Source
  const run = REPORT_ACTIONS.find((a) => a.spec.name === 'list_deadlines')?.run ?? assert.fail('Aktion fehlt')
  const { deadlines } = await run({ propertyId: 'o' }, { properties: 'all', granted: new Set(['read']) } as unknown as Caller, source) as { deadlines: any[] }
  assert.deepEqual(deadlines.map((d) => [d.id, d.periodKey, d.heatingPeriodKey, d.heatingPlantId]), [['a', '2025-07', '2025-05', 'p1'], ['b', '2025-07', null, null], ['c', null, '2025-05', 'fort']])
})

test('Schnittstelle, Leerstand: Ohne Miete zum Schätzen ist die entgangene Miete nicht bekannt', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await twoHouses(s)
    const cellar = await post<Unit>(s, `/api/units?property=${h.a}`, { name: 'Keller', areaM2: 20, participates: true })
    const only = await post<Unit>(s, `/api/units?property=${h.b}`, { name: 'Leer', areaM2: 20, participates: true })
    const { key } = await createKey(s)
    const at = async (id: string) => (await call(s, key, `/properties/${id}/vacancy/2025`)).body
    const a = await at(h.a)
    assert.deepEqual(a.units.map((u: any) => [u.unitId, u.vacantDays, u.lostRentCents, u.daysWithoutEstimate]), [[h.eg.id, 0, 0, 0], [h.og.id, 0, 0, 0], [cellar.id, 365, null, 365]])
    assert.equal(a.lostRentCents, null, 'nichts davon ließ sich schätzen')
    const b = await at(h.b)
    assert.deepEqual([b.units.find((u: any) => u.unitId === only.id).lostRentCents, b.lostRentCents], [null, null])
    // Ein Teil ist geschätzt: Die Summe nennt ihn
    assert.ok((await call(s, key, `/properties/${h.a}/vacancy/2026`)).body.lostRentCents > 0)
  })
})

test('Schnittstelle: Eine unlesbare Ablesung gibt den Satz dazu, keinen Fehler 500', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await twoHouses(s)
    for (const [date, value] of [['2024-12-31', 1], ['2025-12-31', 9]] as const) await post(s, `/api/readings?property=${h.a}`, { meterId: h.meter.id, date, value })
    const c = await besideServer(s.dataDir)
    try {
      c.exec("UPDATE readings SET value = 'Geheim-Stand' WHERE date = '2025-12-31'")
    } finally {
      c.close()
    }
    const { key } = await createKey(s)
    let refused = 0
    for (const path of ['consumption/2025', 'readings?from=2020-01-01', 'meters']) {
      const res = await call(s, key, `/properties/${h.a}/${path}`)
      assert.ok(res.status === 200 || (res.status === 409 && /Ablesung/.test(res.body.error)), `${path}: ${res.status} ${res.text}`)
      assert.ok(!res.text.includes('Geheim'), res.text)
      if (res.status === 409) refused++
    }
    assert.ok(refused > 0)
  })
})

// Über die App entsteht das nicht; ein geänderter Bestand oder Stand gibt trotzdem nichts Fremdes heraus
test('Schnittstelle: Verweise auf ein anderes Objekt und unbekannte Werte eines festgeschriebenen Stands gehen nicht hinaus', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await twoHouses(s)
    const foreign = await post<Unit>(s, `/api/units?property=${h.b}`, { name: 'Fremd', areaM2: 50, participates: true })
    const far = await post<Meter>(s, `/api/meters?property=${h.b}`, { name: 'Fremd', unitId: null, type: 'kaltwasser', unit: 'm³' })
    const { key } = await createKey(s)
    const [item] = await s.api<{ id: string }[]>(`/api/costItems?property=${h.a}`)
    const costs = async () => { const res = await call(s, key, `/properties/${h.a}/costs/2025`); return res.body.costs?.find((c: any) => c.id === item?.id)?.unitIds ?? assert.fail(res.text) }
    await s.api(`/api/costItems/${item?.id}?property=${h.a}`, { method: 'PUT', body: JSON.stringify({ ...item, participantUnitIds: [h.eg.id] }) })
    assert.deepEqual(await costs(), [h.eg.id])
    const water = await post<{ id: string }>(s, `/api/costItems?property=${h.a}`, {
      period: '2025-01', category: 'Wasserversorgung', description: 'Wasser', amountCents: 10000, key: 'meter', meterType: 'kaltwasser',
      meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord', unitIds: null, subMeters: [] },
    })
    const c = await besideServer(s.dataDir)
    try {
      for (const [table, column] of c.rows("SELECT m.name, p.name FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name LIKE 'cost_item%' AND p.name = 'unit_id'")) c.exec(`UPDATE ${table} SET ${column} = '${foreign.id}' WHERE ${column} = '${h.eg.id}'`)
      const changed = c.rows(`UPDATE cost_item_meter_rest SET behind_all = 0, reference_meter_id = '${far.id}' WHERE cost_item_id = '${water.id}' RETURNING cost_item_id`)
      assert.equal(changed.length, 1)
    } finally {
      c.close()
    }
    assert.deepEqual(await costs(), [])
    const res = await call(s, key, `/properties/${h.a}/consumption/2025`)
    assert.equal(res.status, 200, res.text)
    assert.deepEqual(res.body.subMeters, [])
    for (const path of ['costs/2025', 'consumption/2025']) assert.ok(!(await call(s, key, `/properties/${h.a}/${path}`)).text.includes(foreign.id))
  })
  const notice = (code: string, subject: object) => ({ code, level: 'info', title: 'x', text: 'x', subject })
  const answer = {
    statements: [], landlord: { totalCents: 0, rows: [] }, totalCostsCents: 0, deadline: '2026-12-31', closed: { closedAt: '2026-01-01T00:00:00Z' }, period: {},
    notices: [notice('Geheim-Code', { kind: 'unit', id: 'Geheim-Stelle' }), notice('meter.calibration-overdue', { kind: 'unit', id: 'u' })],
  }
  const source = { today: () => TODAY, stock: async () => ({ properties: [{ id: 'o', name: 'Haus' }], units: [{ id: 'u', propertyId: 'o', name: 'EG' }], tenancies: [], meters: [], costItems: [], heatingPlants: [], settings: {} }), settlement: async () => answer } as unknown as Source
  const run = REPORT_ACTIONS.find((a) => a.spec.name === 'list_notices')?.run ?? assert.fail('Aktion fehlt')
  const got = await run({ propertyId: 'o', period: '2025-01' }, { properties: 'all', granted: new Set(['read']) } as unknown as Caller, source) as { notices: any[] }
  assert.deepEqual(got.notices.map((n) => [n.code, n.subjectId]), [['unknown', null], ['meter.calibration-overdue', 'u']])
})
