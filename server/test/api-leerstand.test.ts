// Leerstand und Mietausfall über die echte Route (#1108): `GET /api/vacancy/:year?property=`. Der Rückstand laut Mietkonto
// gleicht centgenau dem Mietkonto des Jahres (`GET /api/rentledger/:year`, dieselbe Regel wie das Cockpit), der Leerstand
// folgt der Belegung, die Datei hat Kopfzeile, BOM, Semikolon und CRLF.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startServer } from '../testing/api.ts'
import type { Property, RentLedger, Tenancy, Unit } from '../../shared/types.ts'
import type { VacancyReport } from '../../shared/vacancy.ts'
import { ledgerArrears } from '../../shared/rentArrears.ts'
import { VACANCY_CSV_HEADER } from '../src/vacancy.ts'

test('Leerstand je Einheit, Schätzung zur zuletzt vereinbarten Miete, Rückstand wie das Mietkonto, CSV, 400 für ein künftiges Jahr', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const [haus] = await s.api<Property[]>('/api/properties')
    if (!haus) assert.fail('kein Objekt')
    const eg = await post<Unit>('/api/units', { propertyId: haus.id, name: 'EG', areaM2: 80, participates: true })
    const og = await post<Unit>('/api/units', { propertyId: haus.id, name: 'OG', areaM2: 60, participates: true })
    const meier = await post<Tenancy>(`/api/tenancies?property=${haus.id}`, {
      unitId: eg.id, tenantName: 'Meier', persons: 1, start: '2025-01-01', end: null, personHistory: [],
      prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }],
    })
    await post<Tenancy>(`/api/tenancies?property=${haus.id}`, {
      unitId: og.id, tenantName: 'Kaya', persons: 1, start: '2024-01-01', end: '2025-06-30', personHistory: [],
      prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 40000 }],
    })
    // Meier zahlt Januar bis Oktober, November und Dezember bleiben offen
    for (let m = 1; m <= 10; m++) await post(`/api/payments?property=${haus.id}`, { tenancyId: meier.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 50000 })

    const report = await s.api<VacancyReport>(`/api/vacancy/2025?property=${haus.id}`)
    assert.deepEqual(report.window, { from: '2025-01-01', to: '2025-12-31' })
    const byName = new Map(report.units.map((u) => [u.name, u]))
    assert.deepEqual([byName.get('EG')?.vacantDays, byName.get('EG')?.lostRentCents], [0, 0])
    const o = byName.get('OG') ?? assert.fail('OG fehlt')
    assert.deepEqual([o.vacantDays, o.rentedDays, o.lostRentCents], [184, 181, 6 * 40000])
    assert.deepEqual(o.spans, [{ from: '2025-07-01', to: '2025-12-31' }])
    assert.equal(report.totals.lostRentCents, 240000)

    // Rückstand laut Mietkonto des Jahres: dasselbe Mietkonto, dieselbe Regel wie das Cockpit, centgenau
    const ledger = await s.api<RentLedger>(`/api/rentledger/2025?property=${haus.id}`)
    assert.deepEqual(report.arrears, ledgerArrears(ledger))
    assert.ok(report.totals.arrearsCents > 0, 'Rückstand erwartet')
    assert.equal(report.totals.arrearsCents, ledger.totals.openCents)
    assert.equal(report.arrearsError, null)
    assert.equal(report.arrearsAsOf, ledger.asOf)

    const res = await fetch(`${s.base}/api/vacancy/2025?property=${haus.id}&format=csv`)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-disposition') ?? '', /attachment/)
    // Dateiname wie die übrigen klein mit Bindestrichen (Integrationsdurchsicht 0.28)
    assert.match(res.headers.get('content-disposition') ?? '', /filename="?leerstand-und-mietausfall-objekt-2025\.csv"?$/)
    const bytes = Buffer.from(await res.arrayBuffer())
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'Byte-Order-Mark')
    const csv = bytes.toString('utf8')
    assert.ok(csv.endsWith('\r\n'))
    const lines = csv.replace(/^\ufeff/, '').trimEnd().split('\r\n')
    assert.equal(lines[0], VACANCY_CSV_HEADER)
    assert.ok(lines.some((l) => l.startsWith('2025;') && l.includes(';Leerstand;OG;;184;6,0;01.07.2025 bis 31.12.2025;400,00;2400,00;;')), lines.join('\n'))
    assert.ok(lines.some((l) => l.includes(';Rückstand;EG;Meier;')))
    assert.match(lines.at(-1) ?? '', /;Summe;.*;2400,00;\d+,\d\d;Rückstand laut Mietkonto 2025, Stand \d\d\.\d\d\.\d{4};$/)

    const gone = await fetch(`${s.base}/api/vacancy/2025?property=weg`)
    assert.equal(gone.status, 404)
    assert.equal(((await gone.json()) as { error: string }).error, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    for (const bad of ['/api/vacancy/2999', '/api/vacancy/abc', `/api/vacancy/2025?property=${haus.id}&format=pdf`]) {
      assert.equal((await fetch(`${s.base}${bad}`)).status, 400, bad)
    }
  } finally {
    await s.stop()
  }
})

test('Leerstandsmiete (#1199): speichern, Teilrumpf, Ablehnung, Bericht, CSV, Entfernen; Mietkonto und Steuer bleiben gleich', async () => {
  const s = await startServer()
  try {
    const send = <T>(method: string, route: string, body: unknown) => s.api<T>(route, { method, body: JSON.stringify(body) })
    const [haus] = await s.api<Property[]>('/api/properties')
    if (!haus) assert.fail('kein Objekt')
    const og = await send<Unit>('POST', '/api/units', { propertyId: haus.id, name: 'OG', areaM2: 60, participates: true })
    assert.equal('vacancyRents' in og, false)
    await send<Tenancy>('POST', `/api/tenancies?property=${haus.id}`, {
      unitId: og.id, tenantName: 'Kaya', persons: 1, start: '2024-01-01', end: '2025-06-30', personHistory: [],
      prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 40000 }],
    })
    const others = async () => [await s.api<RentLedger>(`/api/rentledger/2025?property=${haus.id}`), await s.api<unknown>(`/api/taxreport/2025?property=${haus.id}`)]
    const before = await others()
    const put = (body: unknown) => send<Unit>('PUT', `/api/units/${og.id}`, body)
    const rents = [{ from: '2025-07', monthlyCents: 60000 }, { from: '2025-10', monthlyCents: 65000 }]
    assert.deepEqual((await put({ vacancyRents: [...rents].reverse() })).vacancyRents, rents)
    assert.deepEqual((await put({ notes: 'Teilrumpf' })).vacancyRents, rents, 'ein Teilrumpf lässt die Angabe stehen')
    for (const bad of [[{ from: '2025', monthlyCents: 1 }], [{ from: '2025-01', monthlyCents: 0 }], [{ from: '2025-01', monthlyCents: 1.5 }], 'x']) {
      const res = await fetch(`${s.base}/api/units/${og.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ vacancyRents: bad }) })
      assert.equal(res.status, 400)
      assert.match(String(((await res.json()) as { error: string }).error), /Leerstandsmiete/)
    }
    const report = async () => (await s.api<VacancyReport>(`/api/vacancy/2025?property=${haus.id}`)).totals.lostRentCents
    assert.equal(await report(), 3 * 60000 + 3 * 65000)
    const csv = await (await fetch(`${s.base}/api/vacancy/2025?property=${haus.id}&format=csv`)).text()
    const cells = csv.split('\r\n')[1]?.split(';') ?? []
    assert.deepEqual([cells.length, cells[8], cells.at(-1)], [VACANCY_CSV_HEADER.split(';').length, '', '600,00 / 650,00'])
    assert.deepEqual(await others(), before)
    assert.equal('vacancyRents' in (await put({ vacancyRents: null })), false)
    assert.equal(await report(), 6 * 40000)
  } finally {
    await s.stop()
  }
})
