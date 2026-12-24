// Schnittstelle, Thema Fristen, Hinweise und Berichte (#1244): dieselben Einträge und Beträge wie die Routen der Oberfläche,
// die Objektgrenze bei Einträgen für mehrere Objekte, und was der gemeinsame Namenstest nicht hat (Geräte).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flowOf, incomeOf, costsOf } from '../../shared/cashFlow.ts'
import type { PropertyReturn } from '../../shared/propertyReturn.ts'
import type { Equipment, Meter, Property, Settlement, Tenancy, Unit, UpcomingDeadlines } from '../../shared/types.ts'
import type { VacancyReport } from '../../shared/vacancy.ts'
import { besideServer, withEnv, type Server } from '../testing/api.ts'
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

test('Schnittstelle, Fristen: dieselben Einträge wie „Demnächst fällig“, ohne Namen und mit der Einheit', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await twoHouses(s)
    const { key } = await createKey(s)
    const internal = await s.api<UpcomingDeadlines>(`/api/upcoming?property=${h.a}`)
    const { body, text } = await call(s, key, `/properties/${h.a}/deadlines`)
    assert.ok(!text.includes('Geheim'), text)
    assert.deepEqual([body.asOf, body.until], [internal.today, internal.until])
    assert.deepEqual(body.deadlines.map((d: any) => d.id).sort(), internal.items.map((i) => i.id).sort())
    const of = (kind: string) => body.deadlines.find((d: any) => d.kind === kind) ?? assert.fail(`${kind} fehlt: ${text}`)
    assert.deepEqual([of('settlement').date, of('settlement').dateMeaning, of('settlement').stage, of('settlement').periodKey], ['2026-12-31', 'due', 'notClosed', '2025-01'])
    assert.deepEqual([of('deposit').heldCents, of('deposit').tenancyId, of('deposit').unitId, of('deposit').date, of('deposit').dateMeaning], [120000, h.out.id, h.og.id, '2026-06-30', 'since'])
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

test('Schnittstelle, Fristen: Bezeichnungen nur mit Namensrecht, über mehrere Objekte nur für einen Zugang zu allen', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await twoHouses(s)
    const permissions = ['read', 'names'] as const
    const { key: all } = await createKey(s, { name: 'alle', permissions: [...permissions] })
    const { key: one } = await createKey(s, { permissions: [...permissions], properties: [h.a] })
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
    const { key: named } = await createKey(s, { name: 'mit Namen', permissions: ['read', 'names'] })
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
        assert.ok(list.every((n: any) => n.finding === undefined && n.todo === undefined && n.reason === undefined))
        assert.ok((await call(s, named, path)).body.notices.every((n: any) => n.finding.length > 0))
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
    for (const path of ['deadlines', 'settlements/2025/notices', 'cash-flow', 'vacancy/2026']) {
      const res = await call(s, key, `/properties/${h.a}/${path}`)
      assert.ok(!res.text.includes('Geheim'), res.text)
      if (res.status !== 200) assert.deepEqual([res.status, /Tag des Einzugs/.test(res.body.error)], [409, true], `${path}: ${res.text}`)
    }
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
