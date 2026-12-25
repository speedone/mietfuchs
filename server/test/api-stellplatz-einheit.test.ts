// Der angelegte Stellplatz am Mietverhältnis über die Routen (#1313): zuordnen, Doppelbelegung von beiden Seiten, Art, Verschieben,
// Löschen, Verlauf und Schnittstelle.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { and, eq } from 'drizzle-orm'
import type { Property, Tenancy, Unit, UnitDependents } from '../../shared/types.ts'
import { crossPropertyViolations } from '../src/db/repository.ts'
import { parkingRents, tenancies, tenancyParkingUnits } from '../src/db/schema.ts'
import { inDatabase, restore, startServer } from '../testing/api.ts'

type Server = Awaited<ReturnType<typeof startServer>>
const setup = async (s: Server) => {
  const send = (method: string) => <T>(route: string, body?: unknown) => s.api<T>(route, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const [post, put, del] = [send('POST'), send('PUT'), send('DELETE')]
  const [haus] = await s.api<Property[]>('/api/properties')
  if (!haus) assert.fail('kein Objekt')
  const flat = (name: string) => post<Unit>('/api/units', { name, areaM2: 60, participates: true })
  const [eg, og] = [await flat('EG'), await flat('OG')]
  const g = await post<Unit>('/api/units', { name: 'Garage 1', areaM2: 0, participates: true, kind: 'stellplatz' })
  const tenancy = (unitId: string, tenantName: string, start: string, end: string | null, extra: object = {}) => post<Tenancy>('/api/tenancies', {
    unitId, tenantName, persons: 1, start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: start.slice(0, 7), monthlyCents: 50000 }], ...extra,
  })
  // Eine Ablehnung mit ihrem Satz
  const refused = async (method: string, route: string, body: object, pattern: RegExp): Promise<void> => {
    const res = await fetch(`${s.base}${route}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const text = await res.text()
    assert.ok(res.status >= 400 && res.status < 500, `${method} ${route} → ${res.status} ${text}`)
    assert.match(String(JSON.parse(text).error), pattern)
  }
  const refusedTenancy = (unitId: string, tenantName: string, start: string, end: string | null, extra: object, pattern: RegExp) =>
    refused('POST', '/api/tenancies', { unitId, tenantName, persons: 1, start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...extra }, pattern)
  return { post, put, del, haus, eg, og, g, tenancy, refused, refusedTenancy }
}

test('#1313: zuordnen, Teilrumpf, lösen; Doppelbelegung mit Name und Zeitraum von beiden Seiten', async () => {
  const s = await startServer()
  try {
    const { put, eg, og, g, tenancy, refused, refusedTenancy } = await setup(s)
    const link = { parking: 'included', parkingUnitId: g.id }
    const a = await tenancy(eg.id, 'Meier', '2024-01-01', '2025-06-30', link)
    assert.equal(a.parkingUnitId, g.id)
    assert.equal((await put<Tenancy>(`/api/tenancies/${a.id}`, { notes: 'x' })).parkingUnitId, g.id, 'ein Teilrumpf lässt sie stehen')
    // Andere Zuordnung in derselben Zeit; danach geht sie
    await refusedTenancy(og.id, 'Kaya', '2025-06-01', null, link, /schon vergeben: Er ist dem Mietverhältnis von „Meier“ zugeordnet \(01\.01\.2024 bis 30\.06\.2025\)/)
    const b = await tenancy(og.id, 'Kaya', '2025-07-01', '2025-12-31', link)
    await refused('PUT', `/api/tenancies/${a.id}`, { end: null }, /„Kaya“ zugeordnet \(01\.07\.2025 bis 31\.12\.2025\)/)
    // Eigenes Mietverhältnis des Stellplatzes, beim Anlegen und beim Verlängern
    await refusedTenancy(g.id, 'Weber', '2025-12-01', null, {}, /„Garage 1“ ist in dieser Zeit schon vergeben: als Stellplatz am Mietverhältnis von „Kaya“ \(01\.07\.2025 bis 31\.12\.2025\)/)
    const own = await tenancy(g.id, 'Weber', '2026-01-01', null)
    await refused('PUT', `/api/tenancies/${own.id}`, { start: '2025-12-15' }, /als Stellplatz am Mietverhältnis von „Kaya“/)
    await refused('PUT', `/api/tenancies/${b.id}`, { end: null }, /schon vermietet: eigenes Mietverhältnis von „Weber“ \(seit 01\.01\.2026\)/)
    // Bei 0 € zurückgegeben, ist der Platz davor frei zu geben
    const back = await put<Tenancy>(`/api/tenancies/${b.id}`, { end: null, parking: 'separate', parkingRents: [{ from: '2025-07', monthlyCents: 5000 }, { from: '2026-01', monthlyCents: 0 }] })
    assert.equal(back.parkingUnitId, g.id)
    assert.equal('parkingUnitId' in await put<Tenancy>(`/api/tenancies/${b.id}`, { parkingUnitId: null }), false)
    assert.equal('parkingUnitId' in await put<Tenancy>(`/api/tenancies/${a.id}`, { parking: null }), false, 'ohne Stellplatz keine Zuordnung')
  } finally {
    await s.stop()
  }
})

test('#1313: nur ein Stellplatz desselben Objekts, nicht die eigene Einheit; Art und Objekt bleiben, solange er zugeordnet ist', async () => {
  const s = await startServer()
  try {
    const { post, put, haus, eg, og, g, tenancy, refused, refusedTenancy } = await setup(s)
    const other = await post<Property>('/api/properties', { name: 'Haus B' })
    const far = await post<Unit>(`/api/units?property=${other.id}`, { propertyId: other.id, name: 'Garage B', areaM2: 0, participates: true, kind: 'stellplatz' })
    const link = (id: string) => ({ parking: 'included', parkingUnitId: id })
    await refusedTenancy(eg.id, 'Meier', '2024-01-01', null, link(og.id), /„OG“ hat am 01\.01\.2024 nicht die Art „Stellplatz oder Garage“/)
    await refusedTenancy(eg.id, 'Meier', '2024-01-01', null, link(far.id), /Stellplatz/)
    await refusedTenancy(eg.id, 'Meier', '2024-01-01', null, link('fehlt'), /Stellplatz/)
    await refusedTenancy(g.id, 'Meier', '2024-01-01', null, link(g.id), /schon die Einheit dieses Mietverhältnisses/)
    const t = await tenancy(eg.id, 'Meier', '2024-01-01', null, link(g.id))
    await refused('PUT', `/api/units/${g.id}`, { kind: 'lager' }, /„Meier“ als Stellplatz zugeordnet/)
    await refused('PUT', `/api/units/${g.id}`, { kindChanges: [{ from: '2026-01-01', kind: 'lager' }] }, /„Meier“ als Stellplatz zugeordnet/)
    await put(`/api/units/${g.id}`, { name: 'Garage 1a' })
    await refused('PUT', `/api/units/${g.id}?property=${haus.id}`, { propertyId: other.id }, /Stellplatz/)
    await refused('PUT', `/api/units/${eg.id}?property=${haus.id}`, { propertyId: other.id }, /Stellplätze/)
    assert.equal((await s.api<Tenancy[]>(`/api/tenancies?property=${haus.id}`)).find((x) => x.id === t.id)?.parkingUnitId, g.id)
    // Ein Bestand mit einem Verweis über die Objektgrenze (Backup) fällt der Prüfung auf
    assert.deepEqual(await inDatabase(s, crossPropertyViolations), [])
    await inDatabase(s, (db) => db.update(tenancyParkingUnits).set({ unitId: far.id }))
    assert.deepEqual(await inDatabase(s, crossPropertyViolations), ['Dem Mietverhältnis „Meier“ ist der Stellplatz „Garage B“ eines anderen Objekts zugeordnet.'])
  } finally {
    await s.stop()
  }
})

test('#1313: Löschen der Einheit nimmt nur die Zuordnung, die Rückfrage nennt sie, der Verlauf holt beides zurück', async () => {
  const s = await startServer()
  try {
    const { post, del, eg, g, tenancy } = await setup(s)
    const t = await tenancy(eg.id, 'Meier', '2024-01-01', null, { parking: 'separate', parkingLabel: 'Garage 1', parkingUnitId: g.id, parkingRents: [{ from: '2024-01', monthlyCents: 5000 }] })
    assert.equal((await s.api<UnitDependents>(`/api/units/${g.id}/dependents`)).parkingLinks, 1)
    assert.equal('parkingLinks' in await s.api<UnitDependents>(`/api/units/${eg.id}/dependents`), false)
    await del(`/api/units/${g.id}`)
    const after = (await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id)
    assert.deepEqual([after?.parking, after?.parkingLabel, after?.parkingRents?.length, after && 'parkingUnitId' in after], ['separate', 'Garage 1', 1, false])
    const [top] = await s.api<{ id: number }[]>('/api/journal')
    const { token } = await post<{ token?: string }>(`/api/journal/${top?.id}/revert/preview`, { mode: 'including' })
    await post(`/api/journal/${top?.id}/revert`, { mode: 'including', token })
    assert.equal((await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id)?.parkingUnitId, g.id)
  } finally {
    await s.stop()
  }
})

test('#1313: Backup mit Zuordnung: sichern, ändern, einspielen, danach zeichengleich; ein doppelt vergebener Stellplatz wird abgelehnt', async () => {
  const s = await startServer()
  try {
    const { put, del, eg, og, g, tenancy } = await setup(s)
    const link = { parking: 'separate', parkingLabel: 'Garage 1', parkingUnitId: g.id, parkingRents: [{ from: '2024-01', monthlyCents: 5000 }] }
    const a = await tenancy(eg.id, 'Meier', '2024-01-01', null, link)
    const b = await tenancy(og.id, 'Kaya', '2024-01-01', null, { parking: 'included' })
    const own = await tenancy(g.id, 'Weber', '2023-01-01', '2023-12-31')
    const backup = async () => Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const stock = async () => [await (await fetch(`${s.base}/api/tenancies`)).text(), await (await fetch(`${s.base}/api/units`)).text()]
    const before = await stock()
    assert.match(before[0] ?? '', new RegExp(`"parkingUnitId":"${g.id}"`))
    const good = await backup()
    await put(`/api/tenancies/${a.id}`, { parkingUnitId: null })
    await del(`/api/units/${g.id}`)
    assert.notDeepEqual(await stock(), before)
    const back = await restore(s, good)
    assert.equal(back.status, 200, JSON.stringify(back.body))
    assert.deepEqual(await stock(), before)

    // Von Hand bearbeitet: erst eine zweite Zuordnung, dann ein eigenes Mietverhältnis in derselben Zeit
    await inDatabase(s, (db) => db.insert(tenancyParkingUnits).values({ tenancyId: b.id, unitId: g.id }))
    const twice = await backup()
    await inDatabase(s, (db) => db.delete(tenancyParkingUnits).where(eq(tenancyParkingUnits.tenancyId, b.id)))
    await inDatabase(s, (db) => db.update(tenancies).set({ end: null }).where(eq(tenancies.id, own.id)))
    const beside = await backup()
    assert.equal((await restore(s, good)).status, 200)
    for (const [bad, pattern] of [
      [twice, /„Garage 1“ ist in derselben Zeit doppelt vergeben: zugeordnet dem Mietverhältnis von „(Meier|Kaya)“ \(seit 01\.01\.2024\) und zugeordnet dem Mietverhältnis von „(Meier|Kaya)“/],
      [beside, /zugeordnet dem Mietverhältnis von „Meier“ \(seit 01\.01\.2024\) und eigenes Mietverhältnis von „Weber“ \(seit 01\.01\.2023\)/],
    ] as const) {
      const res = await restore(s, bad)
      assert.equal(res.status, 400, JSON.stringify(res.body))
      assert.match(String(res.body.error), pattern)
      assert.match(String(res.body.error), /enthält doppelt vergebene Stellplätze, deshalb wurde nichts davon übernommen/)
      assert.deepEqual(await stock(), before)
    }
  } finally {
    await s.stop()
  }
})

test('#1313: Zurückgegeben und wieder gemietet: In der Lücke ist er frei zu vergeben, eine nachgetragene Stufe wird dann abgelehnt', async () => {
  const s = await startServer()
  try {
    const { put, eg, og, g, tenancy, refused, refusedTenancy, haus } = await setup(s)
    const steps = (...list: [string, number][]) => ({ parking: 'separate', parkingUnitId: g.id, parkingRents: list.map(([from, monthlyCents]) => ({ from, monthlyCents })) })
    const a = await tenancy(eg.id, 'Meier', '2024-01-01', null, steps(['2025-01', 5000], ['2025-07', 0], ['2026-01', 6000]))
    // Je Seite einmal: eigenes Mietverhältnis und Zuordnung, davor und danach abgelehnt mit dem Abschnitt, der im Weg ist
    await refusedTenancy(g.id, 'Weber', '2025-06-30', '2025-12-31', {}, /„Meier“ \(01\.01\.2025 bis 30\.06\.2025\)/)
    await refusedTenancy(g.id, 'Weber', '2025-07-01', null, {}, /„Meier“ \(seit 01\.01\.2026\)/)
    await refusedTenancy(og.id, 'Kaya', '2025-07-01', null, steps(['2025-07', 7000]), /„Meier“ zugeordnet \(seit 01\.01\.2026\)/)
    await tenancy(g.id, 'Weber', '2025-07-01', '2025-09-30')
    await tenancy(og.id, 'Kaya', '2025-07-01', null, steps(['2025-07', 0], ['2025-10', 7000], ['2026-01', 0]))
    await tenancy(g.id, 'Davor', '2024-01-01', '2024-12-31')
    assert.deepEqual(await inDatabase(s, crossPropertyViolations), [])
    // Meier trägt nach, er habe ihn schon ab September wieder
    await refused('PUT', `/api/tenancies/${a.id}`, steps(['2025-01', 5000], ['2025-07', 0], ['2025-09', 6000]), /eigenes Mietverhältnis von „Weber“ \(01\.07\.2025 bis 30\.09\.2025\)/)
    await refused('PUT', `/api/tenancies/${a.id}`, steps(['2025-01', 5000], ['2025-07', 0], ['2025-11', 6000]), /„Kaya“ zugeordnet \(01\.10\.2025 bis 31\.12\.2025\)/)
    await put(`/api/tenancies/${a.id}`, steps(['2025-01', 5000], ['2025-07', 0], ['2026-02', 6000]))
    const v = await s.api<{ units: { unitId: string, rentedDays: number, vacantDays: number }[] }>(`/api/vacancy/2025?property=${haus.id}`)
    assert.deepEqual(v.units.filter((u) => u.unitId === g.id).map((u) => [u.rentedDays, u.vacantDays]), [[365, 0]])
    // Ein Backup, in dem jemand die Lücke mit einer Stufe überschrieben hat
    await inDatabase(s, (db) => db.update(parkingRents).set({ monthlyCents: 6000 }).where(and(eq(parkingRents.tenancyId, a.id), eq(parkingRents.from, '2025-07'))))
    const found = await inDatabase(s, crossPropertyViolations)
    assert.equal(found.length, 2, found.join('\n'))
  } finally {
    await s.stop()
  }
})

test('#1313: Eine Zuordnung als eigener Posten braucht eine Miete über 0 €, sonst Ablehnung mit dem Weg „enthalten“; ohne Zuordnung bleibt 0 € möglich', async () => {
  const s = await startServer()
  try {
    const { put, eg, og, g, tenancy, refused, refusedTenancy } = await setup(s)
    const steps = (parkingUnitId: string | null, ...list: [string, number][]) => ({ parking: 'separate', parkingUnitId, parkingRents: list.map(([from, monthlyCents]) => ({ from, monthlyCents })) })
    const pattern = /„Meier“.*keine Miete über 0 €.*„vermietet, in der Kaltmiete enthalten“.*Gespeichert wurde nichts/
    await refusedTenancy(eg.id, 'Meier', '2024-01-01', null, steps(g.id, ['2024-01', 0]), pattern)
    await refusedTenancy(eg.id, 'Meier', '2024-01-01', null, steps(g.id), /Ein eigener Posten braucht die Miete/)
    // Nur eingetragen, ohne Zuordnung, wie bisher; erst das Zuordnen und das Streichen der Miete werden abgelehnt
    const a = await tenancy(eg.id, 'Meier', '2024-01-01', '2025-12-31', steps(null, ['2024-01', 0]))
    await refused('PUT', `/api/tenancies/${a.id}`, { parkingUnitId: g.id }, pattern)
    await put(`/api/tenancies/${a.id}`, steps(g.id, ['2024-01', 0], ['2025-01', 5000]))
    await refused('PUT', `/api/tenancies/${a.id}`, steps(g.id, ['2024-01', 0]), pattern)
    // Auch wenn die Miete erst nach dem Auszug gälte, der Platz also schon jetzt nie belegt ist
    await put(`/api/tenancies/${a.id}`, steps(g.id, ['2024-01', 0], ['2026-01', 5000]))
    await refused('PUT', `/api/tenancies/${a.id}`, steps(g.id, ['2024-01', 0], ['2026-01', 0]), pattern)
    await tenancy(og.id, 'Kaya', '2024-01-01', '2025-12-31', { parking: 'included', parkingUnitId: g.id })
    // Backup, von Hand bearbeitet
    const backup = async () => Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.deepEqual(await inDatabase(s, crossPropertyViolations), [])
    await inDatabase(s, (db) => db.update(parkingRents).set({ monthlyCents: 0 }).where(eq(parkingRents.tenancyId, a.id)))
    const res = await restore(s, await backup())
    assert.equal(res.status, 400, JSON.stringify(res.body))
    assert.match(String(res.body.error), /enthält zugeordnete Stellplätze ohne Miete, deshalb wurde nichts davon übernommen.*„Meier“.*„Garage 1“/)
  } finally {
    await s.stop()
  }
})
