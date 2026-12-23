// Integrationstests: Anschrift der Wohnung und Müllmeldung (#964). Das Feld an der Einheit (anlegen getrimmt, Teilrumpf
// lässt stehen, leer oder null entfernt, im Backup erhalten), die Route `GET /api/waste-report` als JSON und CSV mit Zähltag
// und Selbstnutzung, und die Briefanschrift im Anschreiben der Abrechnung (abweichende Anschrift, sonst Wohnung, sonst Objekt).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Tenancy, Unit } from '../../shared/types.ts'
import type { WasteReport } from '../../shared/wasteReport.ts'
import { errorFrom, restore, startServer, type Server } from '../testing/api.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const putUnit = (s: Server, id: string, body: unknown) =>
  fetch(`${s.base}/api/units/${id}?property=objekt-1`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const EMPTY = { end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }

test('Anschrift der Wohnung: anlegen getrimmt, Teilrumpf lässt stehen, leer oder null entfernt, im Backup erhalten', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true, address: '  Lindenweg 12a ' })
    assert.equal(u.address, 'Lindenweg 12a')
    const plain = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 50, participates: true })
    assert.equal('address' in plain, false, 'ohne Angabe fehlt das Feld')
    const read = async () => (await s.api<Unit[]>('/api/units')).find((x) => x.id === u.id)
    assert.equal((await putUnit(s, u.id, { name: 'EG links' })).status, 200)
    assert.equal((await read())?.address, 'Lindenweg 12a', 'ein Teilrumpf ohne das Feld lässt es stehen')
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal((await putUnit(s, u.id, { address: '   ' })).status, 200)
    assert.equal('address' in (await read() ?? {}), false, 'leer heißt keine Anschrift')
    assert.equal((await putUnit(s, u.id, { address: 'Lindenweg 12b' })).status, 200)
    assert.equal((await putUnit(s, u.id, { address: null })).status, 200)
    assert.equal('address' in (await read() ?? {}), false, 'null entfernt die Anschrift')
    const zahl = await putUnit(s, u.id, { address: 12 })
    assert.equal(zahl.status, 400)
    assert.match(await errorFrom(zahl), /Anschrift/)
    const back = await restore(s, backup)
    assert.equal(back.status, 200, JSON.stringify(back.body))
    assert.equal((await read())?.address, 'Lindenweg 12a')
  } finally {
    s.stop()
  }
})

test('GET /api/waste-report: Personen je Einheit und Monat, Eingänge nach der Anschrift der Wohnung, Zähltag, Selbstnutzung und CSV', async () => {
  const s = await startServer()
  try {
    await s.api('/api/properties/objekt-1', { method: 'PUT', body: JSON.stringify({ address: 'Hofweg 1, 12345 Musterstadt' }) })
    const a = await post<Unit>(s, '/api/units', { name: 'A', areaM2: 50, participates: true, address: 'Hofweg 1a' })
    const b = await post<Unit>(s, '/api/units', { name: 'B', areaM2: 50, participates: true })
    await post<Unit>(s, '/api/units', { name: 'Eigen', areaM2: 50, participates: false, selfUsed: true, selfPersons: 2 })
    await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: a.id, tenantName: 'Becker', persons: 3, start: '2025-01-01', personHistory: [{ from: '2025-01-01', persons: 2 }, { from: '2025-03-10', persons: 3 }] })
    await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: b.id, tenantName: 'Weg', persons: 1, start: '2024-01-01', end: '2025-04-30', personHistory: [{ from: '2024-01-01', persons: 1 }] })

    const r = await s.api<WasteReport>('/api/waste-report?property=objekt-1&year=2025')
    assert.equal(r.countDay, 1)
    assert.equal(r.includeSelf, true)
    assert.deepEqual(r.groups.map((g) => g.address), ['Hofweg 1a, 12345 Musterstadt', 'Hofweg 1, 12345 Musterstadt'])
    assert.deepEqual(r.groups[0]?.sums.slice(0, 4), [2, 2, 2, 3])
    assert.deepEqual(r.groups[1]?.sums.slice(0, 6), [3, 3, 3, 3, 2, 2])
    assert.deepEqual(r.sums.slice(3, 5), [6, 5])

    const mid = await s.api<WasteReport>('/api/waste-report?property=objekt-1&year=2025&day=15&self=0')
    assert.equal(mid.countDay, 15)
    assert.deepEqual(mid.groups[0]?.sums.slice(0, 4), [2, 2, 3, 3], 'am 15. zählt die Änderung vom 10.03. schon im März')
    assert.deepEqual(mid.groups[1]?.sums.slice(0, 6), [1, 1, 1, 1, 0, 0], 'Selbstnutzung abgeschaltet')

    const csv = await fetch(`${s.base}/api/waste-report?property=objekt-1&year=2025&format=csv`)
    assert.equal(csv.status, 200)
    assert.match(csv.headers.get('content-type') ?? '', /text\/csv/)
    assert.match(csv.headers.get('content-disposition') ?? '', /^attachment; filename="?muellmeldung-[\w-]+-2025\.csv/, 'Durchsicht K3: wie im Fenster, ohne Leer- und Sonderzeichen')
    const bytes = Buffer.from(await csv.arrayBuffer())
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'mit BOM, damit die Tabellenkalkulation UTF-8 liest')
    const text = bytes.subarray(3).toString('utf8')
    assert.match(text, /^Eingang;Einheit;01\.2025;/)
    assert.match(text, /\r\nAlle Eingänge;Summe gesamt;5;5;5;6;5;5;5;5;5;5;5;5;61;\r\n$/)

    for (const bad of ['year=25', 'year=2025&day=0', 'year=2025&day=32', 'year=2025&self=vielleicht', 'year=2025&format=pdf']) {
      const res = await fetch(`${s.base}/api/waste-report?property=objekt-1&${bad}`)
      assert.equal(res.status, 400, bad)
    }
  } finally {
    s.stop()
  }
})

test('Briefanschrift im Anschreiben der Abrechnung: abweichende Anschrift, sonst die der Wohnung, sonst die des Objekts', async () => {
  const s = await startServer()
  try {
    await s.api('/api/properties/objekt-1', { method: 'PUT', body: JSON.stringify({ address: 'Hofweg 1, 12345 Musterstadt' }) })
    const a = await post<Unit>(s, '/api/units', { name: 'A', areaM2: 50, participates: true, address: 'Hofweg 1a' })
    const b = await post<Unit>(s, '/api/units', { name: 'B', areaM2: 50, participates: true })
    const c = await post<Unit>(s, '/api/units', { name: 'C', areaM2: 50, participates: true, address: 'Hofweg 1b' })
    const base = { ...EMPTY, persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', prepayments: [{ from: '2025-01', monthlyCents: 10000 }] }
    const ta = await post<Tenancy>(s, '/api/tenancies', { ...base, unitId: a.id, tenantName: 'Becker' })
    const tb = await post<Tenancy>(s, '/api/tenancies', { ...base, unitId: b.id, tenantName: 'Schulz' })
    const tc = await post<Tenancy>(s, '/api/tenancies', { ...base, unitId: c.id, tenantName: 'Weber', correspondenceAddress: 'Fernweg 9, 99999 Fernstadt' })
    await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 30000, key: 'area' })
    const st = await s.api<{ letters?: Record<string, { recipient: string[]; premises?: { address: string } }> }>('/api/settlement/2025?property=objekt-1')
    const letters = st.letters ?? assert.fail('kein Anschreiben')
    assert.deepEqual(letters[ta.id]?.recipient, ['Becker', 'Hofweg 1a', '12345 Musterstadt'])
    assert.equal(letters[ta.id]?.premises?.address, 'Hofweg 1a, 12345 Musterstadt', 'die Mietsache nennt den Eingang')
    assert.deepEqual(letters[tb.id]?.recipient, ['Schulz', 'Hofweg 1', '12345 Musterstadt'])
    assert.deepEqual(letters[tc.id]?.recipient, ['Weber', 'Fernweg 9', '99999 Fernstadt'])
  } finally {
    s.stop()
  }
})

test('GET /api/waste-report: eine vermietete Garage ohne gewählte Art fehlt als JSON und CSV (#1204)', async () => {
  const s = await startServer()
  try {
    const flat = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const garage = await post<Unit>(s, '/api/units', { name: 'Garage 1', areaM2: 0, participates: true })
    await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: flat.id, tenantName: 'Becker', start: '2025-01-01', personHistory: [{ from: '2025-01-01', persons: 2 }] })
    await post<Tenancy>(s, '/api/tenancies', { ...EMPTY, unitId: garage.id, tenantName: 'Klein', start: '2022-01-01', personHistory: [{ from: '2022-01-01', persons: 0 }] })
    const r = await s.api<WasteReport>('/api/waste-report?property=objekt-1&year=2025')
    assert.deepEqual(r.groups.flatMap((g) => g.rows.map((x) => x.unitName)), ['EG'])
    const csv = await (await fetch(`${s.base}/api/waste-report?property=objekt-1&year=2025&format=csv`)).text()
    assert.doesNotMatch(csv, /Garage|Personenzahl fehlt/)
  } finally {
    s.stop()
  }
})
