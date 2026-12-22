// Mieteinzug in einem anderen Programm (#1119) über die echten Routen: Häkchen am Objekt mit Rückfrage, Mietkonto, übernommener
// Rückstand, Abrechnung, Backup und Zurücknehmen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorFrom, startServer, type Server } from '../testing/api.ts'
import type { Property, RentLedger, Settlement, TaxReport, TenantClaims, Unit } from '../../shared/types.ts'

const send = (s: Server, route: string, method: string, body?: unknown) =>
  fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const make = async <T,>(s: Server, route: string, body: unknown): Promise<T> => {
  const r = await send(s, route, 'POST', body)
  assert.equal(r.status, 201, `${route}: ${await r.clone().text()}`)
  return await r.json() as T
}
const YEAR = new Date().getUTCFullYear() - 1
async function setUp(s: Server, months: number[]): Promise<{ id: string; tenancyId: string }> {
  const [property] = await s.api<Property[]>('/api/properties')
  const unit = await make<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
  const t = await make<{ id: string }>(s, '/api/tenancies', {
    unitId: unit.id, tenantName: 'Mia Muster', persons: 1, start: `${YEAR}-01-01`, end: null, prepayments: [{ from: `${YEAR}-01`, monthlyCents: 20000 }], baseRents: [{ from: `${YEAR}-01`, monthlyCents: 80000 }],
  })
  for (const m of months) await make(s, '/api/payments', { tenancyId: t.id, date: `${YEAR}-${String(m).padStart(2, '0')}-02`, amountCents: 100000, kind: 'rent' })
  return { id: property?.id ?? assert.fail('kein Objekt'), tenancyId: t.id }
}
const open = async (s: Server) => (await s.api<RentLedger>(`/api/rentledger/${YEAR}`)).totals.openCents
const arrears = (tenancyId: string, date: string) => ({ tenancyId, kind: 'arrears', date, amountCents: 50000, reason: 'Stand Vorgänger' })

test('Häkchen am Objekt: Rückfrage nennt Mieter, Zahlung und Betrag; danach endet das Mietkonto mit dem letzten gezahlten Monat', async () => {
  const s = await startServer()
  try {
    const { id, tenancyId } = await setUp(s, [1, 2, 3])
    assert.equal(await open(s), 900000)
    const invalid = await send(s, `/api/properties/${id}`, 'PUT', { rentElsewhere: 'ja' })
    assert.equal(invalid.status, 400)
    assert.doesNotMatch(await errorFrom(invalid), /Die Anfrage ist fehlgeschlagen/)
    const asked = await send(s, `/api/properties/${id}`, 'PUT', { name: 'Neu', rentElsewhere: true })
    assert.equal(asked.status, 409)
    const body = await asked.json() as { question: string; error: string }
    assert.equal(body.question, 'rentElsewhere')
    assert.match(body.error, new RegExp(`März ${YEAR} von Mia Muster, gezahlt am 02\\.03\\.${YEAR}.*danach 0,00 € \\(bisher`))
    assert.equal(await open(s), 900000, 'ohne Bestätigung nichts gespeichert')
    const done = await send(s, `/api/properties/${id}`, 'PUT', { name: 'Neu', rentElsewhere: true, confirmRentElsewhere: true })
    assert.equal((await done.json() as Property).rentElsewhereFrom, `${YEAR}-04`)
    assert.equal(await open(s), 0)
    // Ein Speichern ohne Änderung am Häkchen fragt nicht und lässt den Monat, ein Monat aus dem Rumpf wird nicht übernommen
    const again = await send(s, `/api/properties/${id}`, 'PUT', { name: 'Weg 1', rentElsewhere: true, rentElsewhereFrom: '2020-01' })
    assert.equal((await again.json() as Property).rentElsewhereFrom, `${YEAR}-04`)

    // Übernommener Rückstand: nur ab dem Monat (Gegenprüfung M2); die Abrechnung weist darauf hin (S1)
    const refused = await send(s, '/api/tenant-claims', 'POST', arrears(tenancyId, `${YEAR}-02-28`))
    assert.equal(refused.status, 409)
    assert.match(await errorFrom(refused), new RegExp(`nur Rückstände ab April ${YEAR}`))
    await make(s, '/api/tenant-claims', arrears(tenancyId, `${YEAR}-06-30`))
    const [claim] = (await s.api<TenantClaims>('/api/tenant-claims')).claims
    assert.equal(claim?.openCents, 50000)
    const settlement = await s.api<Settlement>(`/api/settlement/${YEAR}`)
    assert.ok(settlement.notices?.some((n) => n.code === 'prepayment.elsewhere-arrears'))
    assert.ok(!settlement.notices?.some((n) => n.code === 'prepayment.arrears'))
    assert.deepEqual((await s.api<TaxReport>(`/api/taxreport/${YEAR}`)).rentElsewhere, { from: `${YEAR}-04`, sollCents: 900000 })

    // Backup und Wiederherstellen
    const backup = await fetch(`${s.base}/api/backup`)
    assert.equal(backup.status, 200)
    const form = new FormData()
    form.append('file', new Blob([await backup.arrayBuffer()]), 'backup.zip')

    const off = await send(s, `/api/properties/${id}`, 'PUT', { rentElsewhere: false })
    assert.equal(off.status, 409)
    assert.match(await errorFrom(off), /beträgt danach .*9\.000,00 €|beträgt danach/)
    const without = await send(s, `/api/properties/${id}`, 'PUT', { rentElsewhere: false, confirmRentElsewhere: true })
    assert.equal('rentElsewhereFrom' in (await without.json() as Property), false)
    assert.equal(await open(s), 900000)
    const restored = await fetch(`${s.base}/api/restore`, { method: 'POST', body: form })
    assert.equal(restored.status, 200, await restored.clone().text())
    assert.equal((await s.api<Property[]>('/api/properties'))[0]?.rentElsewhereFrom, `${YEAR}-04`)
  } finally {
    s.stop()
  }
})

test('Ohne erfasste Miete: kein Monat geführt, ein früherer Rückstand zählt; ein neues Objekt fragt nicht', async () => {
  const s = await startServer()
  try {
    const { id, tenancyId } = await setUp(s, [])
    assert.equal((await send(s, `/api/properties/${id}`, 'PUT', { rentElsewhere: true, confirmRentElsewhere: true })).status, 200)
    assert.equal(await open(s), 0)
    await make(s, '/api/tenant-claims', arrears(tenancyId, `${YEAR}-01-31`))
    assert.equal((await s.api<TenantClaims>('/api/tenant-claims')).claims[0]?.openCents, 50000)
    assert.equal((await send(s, '/api/properties', 'POST', { name: 'Haus X', kind: 'mfh', rentElsewhere: 'ja' })).status, 400)
    assert.equal((await s.api<Property[]>('/api/properties')).length, 1)
    const fresh = await make<Property>(s, '/api/properties', { name: 'Haus 2', kind: 'mfh', rentElsewhere: true })
    assert.match(fresh.rentElsewhereFrom ?? '', /^\d{4}-\d{2}$/)
  } finally {
    s.stop()
  }
})

test('Wohnung in ein Objekt mit anderer Angabe verschieben: Rückfrage mit den Beträgen, erst bestätigt gespeichert', async () => {
  const s = await startServer()
  try {
    const { id, tenancyId } = await setUp(s, [1, 2, 3])
    assert.equal((await send(s, `/api/properties/${id}`, 'PUT', { rentElsewhere: true, confirmRentElsewhere: true })).status, 200)
    const other = await make<Property>(s, '/api/properties', { name: 'Haus 2', kind: 'mfh' })
    const [unit] = await s.api<Unit[]>(`/api/units?property=${id}`)
    const move = (extra: object = {}) => send(s, `/api/units/${unit?.id}?property=${id}`, 'PUT', { propertyId: other.id, ...extra })
    const asked = await move()
    assert.equal(asked.status, 409)
    const body = await asked.json() as { question: string; error: string }
    assert.equal(body.question, 'rentElsewhere')
    assert.match(body.error, /\(bisher 0,00 €\), Mia Muster: [\d.]+,00 € \(April /)
    assert.equal((await s.api<Unit[]>(`/api/units?property=${id}`))[0]?.propertyId, id, 'ohne Bestätigung nicht verschoben')
    assert.equal((await move({ confirmRentElsewhere: true })).status, 200)
    assert.ok(tenancyId)
    // Ohne Unterschied keine Frage
    const third = await make<Property>(s, '/api/properties', { name: 'Haus 3', kind: 'mfh' })
    assert.equal((await send(s, `/api/units/${unit?.id}?property=${other.id}`, 'PUT', { propertyId: third.id })).status, 200)
  } finally {
    s.stop()
  }
})
