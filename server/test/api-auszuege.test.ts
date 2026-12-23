// Alle Auszüge eines Objekts in einer Antwort (#1168): genau dieselben wie einzeln, `?unit=` nur die einer Einheit samt ihren
// Zimmern, nichts aus einem anderen Objekt; dazu die Mieterhöhungen des Objekts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Payment, Property, RentIncrease, RentStatementView, Tenancy, Unit } from '../../shared/types.ts'
import { type Server, withEnv } from '../testing/api.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

test('Auszüge eines Objekts: wie einzeln, je Einheit mit Zimmern, ohne fremde Objekte', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-12-05' }, async (s) => {
    const [home] = await s.api<Property[]>('/api/properties')
    const p = home?.id ?? assert.fail('kein Objekt')
    const other = await post<Property>(s, '/api/properties', { name: 'Zweites Haus' })
    const unit = (name: string, body: Record<string, unknown> = {}, at = p) => post<Unit>(s, `/api/units?property=${at}`, { name, areaM2: 50, participates: true, ...body })
    const flat = await unit('EG'), top = await unit('OG'), far = await unit('Fern', {}, other.id)
    const room = await unit('Zimmer 1', { parentUnitId: flat.id })
    const tenancy = (unitId: string, tenantName: string, at = p, end: string | null = null) => post<Tenancy>(s, `/api/tenancies?property=${at}`,
      { unitId, tenantName, persons: 1, start: '2024-01-01', end, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 50000 }] })
    const inRoom = await tenancy(room.id, 'Zimmer'), gone = await tenancy(top.id, 'Weg', p, '2025-06-30'), foreign = await tenancy(far.id, 'Fremd', other.id)
    for (const [t, date] of [[inRoom, '2024-01-03'], [gone, '2024-01-03'], [inRoom, '2026-11-03']] as const) {
      await post<Payment>(s, `/api/payments?property=${p}`, { tenancyId: t.id, date, amountCents: 50000, kind: 'rent' })
    }
    for (const year of [2025, 2026]) {
      const all = await s.api<RentStatementView[]>(`/api/rentledger/${year}/statements?property=${p}`)
      assert.deepEqual(all.map((v) => v.statement.tenancyId).sort(), [inRoom.id, gone.id].sort())
      for (const v of all) assert.deepEqual(v, await s.api(`/api/rentledger/${year}/statement/${v.statement.tenancyId}?property=${p}`))
    }
    const ofFlat = await s.api<RentStatementView[]>(`/api/rentledger/2026/statements?property=${p}&unit=${flat.id}`)
    assert.deepEqual(ofFlat.map((v) => v.statement.tenancyId), [inRoom.id])
    assert.ok((ofFlat[0]?.statement.openTotalCents ?? 0) > 0, 'mit Rückstand, sonst prüft der Vergleich nichts')
    const far26 = await s.api<RentStatementView[]>(`/api/rentledger/2026/statements?property=${other.id}`)
    assert.deepEqual(far26.map((v) => v.statement.tenancyId), [foreign.id])
    assert.deepEqual(await s.api<RentIncrease[]>(`/api/rent-increases?property=${p}`), [])
  })
})

test('Dokumente einer Wohnung: samt denen ihrer Zimmer und an einem Schaden am Haus, der ihren Mieter betrifft', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-12-05' }, async (s) => {
    const unit = (name: string, body: Record<string, unknown> = {}) => post<Unit>(s, '/api/units', { name, areaM2: 50, participates: true, ...body })
    const flat = await unit('EG'), top = await unit('OG')
    const room = await unit('Zimmer 1', { parentUnitId: flat.id })
    const t = await post<Tenancy>(s, '/api/tenancies', { unitId: room.id, tenantName: 'Vogt', persons: 1, start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
    const damage = await post<{ id: string }>(s, '/api/damages', { title: 'Haustür', noticedOn: '2026-03-01', unitId: null, tenancyId: t.id })
    const note = (title: string, body: Record<string, unknown>) => post<{ id: string }>(s, '/api/documents', { kind: 'notiz', date: '2026-04-01', title, text: 'x', ...body })
    await note('Wohnung', { unitId: flat.id }); await note('Zimmer', { unitId: room.id }); await note('Mieter', { tenancyId: t.id }); await note('Tür', { damageId: damage.id }); await note('Oben', { unitId: top.id }); await note('Haus', {})
    const titles = async (id: string) => (await s.api<{ title: string }[]>(`/api/documents?unit=${id}`)).map((d) => d.title).sort()
    assert.deepEqual(await titles(flat.id), ['Mieter', 'Tür', 'Wohnung', 'Zimmer'])
    assert.deepEqual(await titles(room.id), ['Mieter', 'Tür', 'Zimmer'])
    assert.deepEqual(await titles(top.id), ['Oben'])
  })
})
