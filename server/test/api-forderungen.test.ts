// Sonstige Forderungen über die Routen (#900): Schaden, Schlüssel, Sonstiges und der Mietrückstand aus einem anderen
// Programm. Gespeichert unter `/api/tenant-claims`, angezeigt im selben Überblick wie die Kleinreparatur (#1035), bezahlt
// mit Zahlungen der Art „Forderung“ oder durch Verrechnen mit der Kaution; die Steuer zählt die Zahlungen nach `taxable`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Damage, DepositEntry, Payment, Property, StoredTenantClaim, TaxOverview, TaxReport, Tenancy, TenantClaims, TenantClaimView, Unit } from '../../shared/types.ts'
import type { TakenClaimNumber } from '../../shared/claimNumber.ts'
import { archive, jsonOf, restore, startServer } from '../testing/api.ts'

type Server = Awaited<ReturnType<typeof startServer>>
const post = <T>(s: Server, route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
const put = <T>(s: Server, route: string, body: unknown) => s.api<T>(route, { method: 'PUT', body: JSON.stringify(body) })
const raw = (s: Server, method: string, route: string, body?: unknown) =>
  fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const errorText = async (res: Response): Promise<string> => (await jsonOf<{ error?: string }>(res)).error ?? ''

async function tenancyIn(s: Server, start = '2025-01-01'): Promise<{ unit: Unit; tenancy: Tenancy }> {
  const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
  const tenancy = await post<Tenancy>(s, '/api/tenancies', {
    unitId: unit.id, tenantName: 'Becker', persons: 1, start, end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }],
  })
  return { unit, tenancy }
}
const viewOf = async (s: Server, claimId: string): Promise<TenantClaimView> =>
  (await s.api<TenantClaims>('/api/tenant-claims')).claims.find((c) => c.claimId === claimId) ?? assert.fail(`Forderung ${claimId} fehlt im Überblick`)

test('Forderung: anlegen, prüfen, ändern, löschen; Zahlung darauf mindert den offenen Betrag', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await tenancyIn(s)
    const damage = await post<Damage>(s, '/api/damages', { unitId: unit.id, tenancyId: tenancy.id, title: 'Brandfleck', noticedOn: '2026-05-02' })
    for (const [body, text] of [
      [{ tenancyId: tenancy.id, kind: 'damage', date: '2026-05-10', amountCents: 0, reason: 'x' }, /Betrag/],
      [{ tenancyId: tenancy.id, kind: 'erfunden', date: '2026-05-10', amountCents: 100, reason: 'x' }, /Art/],
      [{ tenancyId: tenancy.id, kind: 'damage', date: '2026-05-10', amountCents: 100, reason: '  ' }, /Grund/],
      [{ tenancyId: tenancy.id, kind: 'damage', date: '10.05.2026', amountCents: 100, reason: 'x' }, /Tag|Datum/],
      [{ tenancyId: tenancy.id, kind: 'damage', date: '2026-05-10', amountCents: 100, reason: 'x', damageId: 'gibt-es-nicht' }, /Schaden/],
    ] as const) {
      const res = await raw(s, 'POST', '/api/tenant-claims', body)
      assert.equal(res.status, 400, JSON.stringify(body))
      assert.match(await errorText(res), text)
    }

    const claim = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'damage', date: '2026-05-10', amountCents: 25000, reason: 'Brandfleck im Parkett', damageId: damage.id })
    assert.equal(claim.taxable, true, 'ohne Angabe zählt die Zahlung als Einnahme')
    const view = await viewOf(s, claim.id)
    assert.equal(view.designation, `forderung:${claim.id}`)
    assert.equal(view.openCents, 25000)
    assert.match(view.label, /^Schaden: Brandfleck im Parkett vom 10\.05\.2026$/)

    const paid = await post<Payment>(s, '/api/payments', { tenancyId: tenancy.id, date: '2026-06-01', amountCents: 10000, kind: 'tenantClaim', designatedClaim: view.designation })
    assert.equal((await viewOf(s, claim.id)).openCents, 15000, 'Teilzahlung mindert, was offen ist')
    const ledger = await s.api<{ rows: { tenancyId: string; paidCents: number }[] }>('/api/rentledger/2026')
    assert.equal(ledger.rows.find((r) => r.tenancyId === tenancy.id)?.paidCents ?? 0, 0, 'eine Zahlung auf eine Forderung ist keine Miete')

    const changed = await put<StoredTenantClaim>(s, `/api/tenant-claims/${claim.id}`, { amountCents: 20000 })
    assert.equal(changed.amountCents, 20000)
    assert.equal(changed.reason, 'Brandfleck im Parkett', 'ein Teilrumpf lässt den Rest stehen')
    assert.equal((await viewOf(s, claim.id)).openCents, 10000)
    const moved = await raw(s, 'PUT', `/api/tenant-claims/${claim.id}`, { tenancyId: 'anderes' })
    assert.equal(moved.status, 400, 'das Mietverhältnis einer Forderung bleibt')

    const blocked = await raw(s, 'DELETE', `/api/tenant-claims/${claim.id}`)
    assert.equal(blocked.status, 409, 'mit Zahlungen nicht zu löschen')
    await raw(s, 'DELETE', `/api/payments/${paid.id}`)
    assert.equal((await raw(s, 'DELETE', `/api/tenant-claims/${claim.id}`)).status, 200)
    assert.equal((await raw(s, 'DELETE', `/api/tenant-claims/${claim.id}`)).status, 404)
    assert.equal((await raw(s, 'PUT', `/api/tenant-claims/${claim.id}`, { amountCents: 1 })).status, 404)
  } finally {
    await s.stop()
  }
})

test('Forderung: Mietrückstand aus einem anderen Programm nur ohne Mietkonto, ohne Zahlungen, und abgelöst, sobald Mieten erfasst werden', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await tenancyIn(s)
    const arrears = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'arrears', date: '2026-04-30', amountCents: 100000, reason: 'Stand laut Tabelle' })
    const view = await viewOf(s, arrears.id)
    assert.equal(view.openCents, 100000)
    assert.equal(view.superseded, undefined)
    const pay = await raw(s, 'POST', '/api/payments', { tenancyId: tenancy.id, date: '2026-05-01', amountCents: 100, kind: 'tenantClaim', designatedClaim: view.designation })
    assert.equal(pay.status, 400, 'auf einen Mietrückstand aus einem anderen Programm wird hier nicht gezahlt')
    const bank = await s.api<TenantClaimView[] | { claims: TenantClaimView[] }>('/api/bank/tenant-claims')
    const bankClaims = Array.isArray(bank) ? bank : bank.claims
    assert.ok(!bankClaims.some((c) => c.designation === view.designation), 'kein Ziel im Kontoauszug')

    // Sobald das Objekt ein Mietkonto führt, kommt der Rückstand von dort: die Forderung zählt nicht mehr.
    await post<Payment>(s, '/api/payments', { tenancyId: tenancy.id, date: '2026-05-03', amountCents: 50000, kind: 'rent' })
    const after = await viewOf(s, arrears.id)
    assert.equal(after.superseded, true)
    assert.equal(after.openCents, 0, 'nicht doppelt zum Mietkonto')
    const again = await raw(s, 'POST', '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'arrears', date: '2026-05-31', amountCents: 5000, reason: 'neu' })
    assert.equal(again.status, 409)
    assert.match(await errorText(again), /Mietkonto/)
    const other = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'key', date: '2026-05-31', amountCents: 9000, reason: 'Haustürschlüssel verloren' })
    assert.equal((await raw(s, 'PUT', `/api/tenant-claims/${other.id}`, { kind: 'arrears' })).status, 409, 'auch nicht durch Ändern der Art')
  } finally {
    await s.stop()
  }
})

test('Forderung: Verrechnung mit der Kaution tilgt sie und zählt in der Steuer immer; nicht steuerbar nur eine Zahlung des Mieters', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await tenancyIn(s, '2024-01-01')
    await put<Tenancy>(s, `/api/tenancies/${tenancy.id}`, { end: '2026-03-31', depositCents: 150000 })
    await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2024-01-02', kind: 'received', amountCents: 150000 })
    const repair = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'damage', date: '2026-04-10', amountCents: 40000, reason: 'Tür ersetzt' })
    const loss = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'other', date: '2026-04-10', amountCents: 7000, reason: 'Wertminderung Arbeitsplatte', taxable: false })

    const wrong = await raw(s, 'POST', '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-05-01', kind: 'applied', purpose: 'rent', amountCents: 100, designatedClaim: `forderung:${repair.id}` })
    assert.equal(wrong.status, 400, 'eine Forderung nur bei Schaden oder Sonstigem')
    const applied = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-05-01', kind: 'applied', purpose: 'damage', amountCents: 40000, designatedClaim: `forderung:${repair.id}` })
    assert.equal(applied.designatedClaim, `forderung:${repair.id}`)
    assert.ok(applied.paymentId, 'die Verrechnung legt eine gebundene Zahlung an')
    assert.equal((await viewOf(s, repair.id)).openCents, 0, 'beglichen')
    await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-05-01', kind: 'applied', purpose: 'other', amountCents: 5000, designatedClaim: `forderung:${loss.id}` })
    await post<Payment>(s, '/api/payments', { tenancyId: tenancy.id, date: '2026-05-20', amountCents: 2000, kind: 'tenantClaim', designatedClaim: `forderung:${loss.id}` })
    assert.equal((await viewOf(s, loss.id)).openCents, 0)
    // Eine Verrechnung ohne Forderung bleibt, wie sie war: keine Zahlung.
    const plain = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-05-01', kind: 'applied', purpose: 'damage', amountCents: 1000 })
    assert.equal(plain.paymentId, undefined)

    const tax = await s.api<TaxReport>('/api/taxreport/2026')
    // Die einbehaltene Kaution ist Einnahme, ohne Bedingung (BFH IX R 48/96, Leitsatz 2), auch bei nicht steuerbar markierter
    // Forderung; nur die Zahlung des Mieters auf sie steht als Hinweis.
    assert.equal(tax.income.received?.claimCents, 45000, 'jede Verrechnung der Kaution zählt (BFH IX R 48/96)')
    assert.equal(tax.income.received?.claimsNotTaxedCents, 2000, 'Ersatz eines Wertverlusts, bar gezahlt, nur als Hinweis')
    // K6: der Hinweis auch in der Übersicht über alle Objekte.
    const overview = await s.api<TaxOverview>('/api/tax/overview?year=2026')
    assert.equal(overview.totals.claimsNotTaxedCents, 2000)

    // Ändern der Verrechnung zieht die Zahlung mit; ohne Forderung entfällt sie.
    const less = await put<DepositEntry>(s, `/api/deposit-entries/${applied.id}`, { amountCents: 30000 })
    assert.equal(less.designatedClaim, `forderung:${repair.id}`)
    assert.equal((await viewOf(s, repair.id)).openCents, 10000)
    assert.equal((await raw(s, 'DELETE', `/api/tenant-claims/${repair.id}`)).status, 409, 'mit Verrechnung nicht zu löschen')
  } finally {
    await s.stop()
  }
})

test('Forderung: der Schaden gehört zum Objekt; ein Mietverhältnis mit verknüpfter Forderung zieht nicht in ein anderes Objekt', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await tenancyIn(s)
    const a = (await s.api<Property[]>('/api/properties'))[0] ?? assert.fail('kein Objekt')
    const b = await post<Property>(s, '/api/properties', { name: 'Gartenweg 3', kind: 'mfh' })
    const inA = (route: string) => `${route}?property=${a.id}`
    const inB = (route: string) => `${route}?property=${b.id}`
    const fremd = await post<Damage>(s, inB('/api/damages'), { title: 'Riss', noticedOn: '2026-05-01' })
    const res = await raw(s, 'POST', inA('/api/tenant-claims'), { tenancyId: tenancy.id, kind: 'damage', date: '2026-05-10', amountCents: 100, reason: 'x', damageId: fremd.id })
    assert.equal(res.status, 400, 'ein Schaden aus einem anderen Objekt')
    assert.match(await errorText(res), /Schaden/)
    const eigener = await post<Damage>(s, inA('/api/damages'), { unitId: unit.id, title: 'Brandfleck', noticedOn: '2026-05-02' })
    await post<StoredTenantClaim>(s, inA('/api/tenant-claims'), { tenancyId: tenancy.id, kind: 'damage', date: '2026-05-10', amountCents: 100, reason: 'x', damageId: eigener.id })
    // Wohnung verschieben (#180): Die Forderung verweist auf einen Schaden des bisherigen Objekts und hält sie dort fest.
    const move = await raw(s, 'PUT', inA(`/api/units/${unit.id}`), { propertyId: b.id })
    assert.equal(move.status, 400, 'abgelehnt wie die übrigen Verweise ins bisherige Objekt')
    assert.match(await errorText(move), /Forderungen ihrer Mietverhältnisse mit einem Schaden/)
    assert.equal((await s.api<Unit[]>(inA('/api/units'))).find((u) => u.id === unit.id)?.propertyId, a.id, 'die Wohnung bleibt')
  } finally {
    await s.stop()
  }
})

test('Forderung (Durchsicht M1): eine Verrechnung der Kaution mit Mietrückstand hebt den Rückstand aus einem anderen Programm nicht auf', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await tenancyIn(s, '2024-01-01')
    await put<Tenancy>(s, `/api/tenancies/${tenancy.id}`, { end: '2026-03-31', depositCents: 80000 })
    await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2024-01-02', kind: 'received', amountCents: 80000 })
    const arrears = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'arrears', date: '2026-03-31', amountCents: 120000, reason: 'Stand laut Tabelle' })
    await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-04-15', kind: 'applied', purpose: 'rent', amountCents: 80000 })
    const view = await viewOf(s, arrears.id)
    assert.equal(view.superseded, undefined, 'eine Verrechnung beginnt kein Mietkonto')
    assert.equal(view.openCents, 120000)
    // Ein weiterer Rückstand lässt sich weiter eintragen; erst eine echte Mietzahlung beginnt das Mietkonto.
    assert.equal((await raw(s, 'PUT', `/api/tenant-claims/${arrears.id}`, { amountCents: 40000 })).status, 200)
    assert.equal((await raw(s, 'POST', '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'arrears', date: '2026-04-30', amountCents: 100, reason: 'Nachtrag' })).status, 201)
  } finally {
    await s.stop()
  }
})

test('Forderung (Durchsicht S2, S5): kein Schaden am Mietrückstand, keine Meldung als Schaden', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await tenancyIn(s)
    const damage = await post<Damage>(s, '/api/damages', { unitId: unit.id, title: 'Brandfleck', noticedOn: '2026-05-02' })
    const request = await post<Damage>(s, '/api/damages', { kind: 'request', unitId: unit.id, title: 'Nachschlüssel', noticedOn: '2026-05-03' })
    const viaRequest = await raw(s, 'POST', '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'key', date: '2026-05-10', amountCents: 100, reason: 'x', damageId: request.id })
    assert.equal(viaRequest.status, 400)
    assert.match(await errorText(viaRequest), /Meldung/)
    const arrears = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'arrears', date: '2026-05-10', amountCents: 100, reason: 'x', damageId: damage.id })
    assert.equal(arrears.damageId, undefined, 'beim Rückstand fällt der Schaden weg')
    const claim = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'damage', date: '2026-05-10', amountCents: 100, reason: 'x', damageId: damage.id })
    assert.equal((await put<StoredTenantClaim>(s, `/api/tenant-claims/${claim.id}`, { kind: 'arrears' })).damageId, undefined, 'auch beim Wechsel der Art')
  } finally {
    await s.stop()
  }
})

test('Forderung (Durchsicht S4): Verrechnung der Kaution wechselt den Zweck, verliert und gewinnt die Forderung; fremde und Rückstand abgelehnt', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await tenancyIn(s, '2024-01-01')
    await put<Tenancy>(s, `/api/tenancies/${tenancy.id}`, { end: '2026-03-31', depositCents: 150000 })
    await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2024-01-02', kind: 'received', amountCents: 150000 })
    const claim = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'damage', date: '2026-04-10', amountCents: 40000, reason: 'Tür' })
    const designation = `forderung:${claim.id}`
    const entry = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-05-01', kind: 'applied', purpose: 'damage', amountCents: 40000, designatedClaim: designation })
    const toRent = await put<DepositEntry>(s, `/api/deposit-entries/${entry.id}`, { purpose: 'rent', designatedClaim: null })
    assert.equal(toRent.designatedClaim, undefined)
    assert.equal((await viewOf(s, claim.id)).openCents, 40000, 'als Miete verrechnet mindert sie die Forderung nicht mehr')
    const back = await put<DepositEntry>(s, `/api/deposit-entries/${entry.id}`, { purpose: 'other', designatedClaim: designation })
    assert.equal(back.designatedClaim, designation)
    assert.equal((await viewOf(s, claim.id)).openCents, 0)
    const without = await put<DepositEntry>(s, `/api/deposit-entries/${entry.id}`, { designatedClaim: null })
    assert.equal(without.paymentId, undefined, 'ohne Forderung keine Zahlung')
    assert.equal((await viewOf(s, claim.id)).openCents, 40000)

    const other = await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Kunz', persons: 1, start: '2026-04-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
    const foreign = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: other.id, kind: 'key', date: '2026-04-10', amountCents: 5000, reason: 'Schlüssel' })
    assert.equal((await raw(s, 'POST', '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-05-02', kind: 'applied', purpose: 'damage', amountCents: 100, designatedClaim: `forderung:${foreign.id}` })).status, 400)
    const arrears = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'arrears', date: '2026-03-31', amountCents: 5000, reason: 'Stand' })
    assert.equal((await raw(s, 'POST', '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-05-02', kind: 'applied', purpose: 'other', amountCents: 100, designatedClaim: `forderung:${arrears.id}` })).status, 400)
  } finally {
    await s.stop()
  }
})

test('Kleinreparatur aus der Kaution bezahlt (#900, K7): die Sperre nennt die Kaution, nicht das Mietkonto', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await tenancyIn(s, '2024-01-01')
    await put<Tenancy>(s, `/api/tenancies/${tenancy.id}`, { end: '2026-03-31', depositCents: 50000, smallRepair: { perRepairCents: 10000, yearPercentTenths: 80 } })
    await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2024-01-02', kind: 'received', amountCents: 50000 })
    const item = await post<{ id: string }>(s, '/api/costItems', { year: 2026, category: 'Nicht umlagefähig', description: 'Hahn', amountCents: 8000, key: 'direct', directUnitId: unit.id, smallRepair: { tenancyId: tenancy.id, repairedOn: '2026-03-01' } })
    await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-04-15', kind: 'applied', purpose: 'other', amountCents: 8000, designatedClaim: `kleinreparatur:${item.id}` })
    const del = await raw(s, 'DELETE', `/api/costItems/${item.id}`)
    assert.equal(del.status, 409)
    assert.match(await errorText(del), /Kaution führen/)
    const change = await raw(s, 'PUT', `/api/costItems/${item.id}`, { category: 'Hausmeister' })
    assert.equal(change.status, 409)
    assert.match(await errorText(change), /Kaution führen/)
  } finally {
    await s.stop()
  }
})

test('Zahlungsliste (#1035, K2): Zahlungen auf Forderungen stehen in der Reihenfolge der Erfassung zwischen den anderen', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await tenancyIn(s, '2026-01-01')
    const claim = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'key', date: '2026-02-01', amountCents: 5000, reason: 'Schlüssel verloren' })
    const first = await post<Payment>(s, '/api/payments', { tenancyId: tenancy.id, date: '2026-02-03', amountCents: 50000, kind: 'rent', designatedMonth: '2026-02' })
    const onClaim = await post<Payment>(s, '/api/payments', { tenancyId: tenancy.id, date: '2026-02-10', amountCents: 5000, kind: 'tenantClaim', designatedClaim: `forderung:${claim.id}` })
    const last = await post<Payment>(s, '/api/payments', { tenancyId: tenancy.id, date: '2026-03-03', amountCents: 50000, kind: 'rent', designatedMonth: '2026-03' })
    const list = await s.api<Payment[]>('/api/payments')
    assert.deepEqual(list.map((p) => p.id), [first.id, onClaim.id, last.id])
  } finally {
    await s.stop()
  }
})

// #1083: Die Unterlagen zeigen die Forderungen im Ordner des Mieters. GET /api/archive liefert sie mit dem Stand aus derselben
// Stelle wie das Mietkonto, über alle Objekte; eine Verrechnung aus der Kaution ist an der Zahlung gekennzeichnet.
test('Unterlagen (#1083): GET /api/archive liefert die Forderungen aller Objekte mit Stand und Herkunft der Zahlung', async () => {
  const s = await startServer()
  try {
    const before = await s.api<{ claims?: TenantClaimView[] }>('/api/archive')
    assert.deepEqual(before.claims, [], 'ohne Forderung keine')
    const { unit, tenancy } = await tenancyIn(s)
    await put<Tenancy>(s, `/api/tenancies/${tenancy.id}`, { end: '2026-03-31', depositCents: 50000 })
    await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2024-01-02', kind: 'received', amountCents: 50000 })
    const damage = await post<Damage>(s, '/api/damages', { unitId: unit.id, tenancyId: tenancy.id, title: 'Brandfleck', noticedOn: '2026-04-02' })
    const claim = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'damage', date: '2026-04-10', amountCents: 30000, reason: 'Parkett', damageId: damage.id })
    await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-05-01', kind: 'applied', purpose: 'damage', amountCents: 20000, designatedClaim: `forderung:${claim.id}` })
    await post<Payment>(s, '/api/payments', { tenancyId: tenancy.id, date: '2026-05-03', amountCents: 10000, kind: 'tenantClaim', designatedClaim: `forderung:${claim.id}` })

    // Ein zweites Objekt: Die Unterlagen gelten allen Objekten.
    const other = await post<Property>(s, '/api/properties', { name: 'Zweites Haus', kind: 'mehrfamilienhaus', address: '' })
    const otherUnit = await post<Unit>(s, `/api/units?property=${other.id}`, { name: 'OG', areaM2: 40, participates: true })
    const otherTenancy = await post<Tenancy>(s, `/api/tenancies?property=${other.id}`, { unitId: otherUnit.id, tenantName: 'Lang', persons: 1, start: '2025-01-01', end: null, prepayments: [] })
    await post<StoredTenantClaim>(s, `/api/tenant-claims?property=${other.id}`, { tenancyId: otherTenancy.id, kind: 'key', date: '2026-06-01', amountCents: 4500, reason: 'Haustürschlüssel' })

    const archive = await s.api<{ claims?: TenantClaimView[] }>('/api/archive')
    const claims = archive.claims ?? assert.fail('Forderungen fehlen')
    assert.deepEqual(claims.map((c) => [c.tenancyId, c.kind]).sort(), [[otherTenancy.id, 'key'], [tenancy.id, 'damage']].sort())
    const mine = claims.find((c) => c.claimId === claim.id) ?? assert.fail('Forderung fehlt')
    assert.deepEqual([mine.amountCents, mine.paidCents, mine.openCents, mine.damageId], [30000, 30000, 0, damage.id])
    assert.deepEqual(mine.payments.map((p) => [p.date, p.cents, p.fromDeposit ?? false]), [['2026-05-01', 20000, true], ['2026-05-03', 10000, false]])
    // Dieselbe Zahl wie im Mietkonto.
    const [first] = await s.api<Property[]>('/api/properties')
    const ledgerView = (await s.api<TenantClaims>(`/api/tenant-claims?property=${first?.id ?? assert.fail('Objekt fehlt')}`)).claims.find((c) => c.claimId === claim.id)
    assert.deepEqual(mine, ledgerView)
  } finally {
    await s.stop()
  }
})

test('Verjährung (#1071): § 548 BGB ab dem Tag der Rückgabe, sonst ab dem Mietende; nur solange offen', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await tenancyIn(s)
    const claim = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'damage', date: '2026-05-10', amountCents: 25000, reason: 'Brandfleck' })
    const running = await viewOf(s, claim.id)
    assert.equal(running.limitation?.rule, 'return')
    assert.equal(running.limitation?.returnUntil, null, 'vor der Rückgabe beginnt die Frist nicht')

    await put<Tenancy>(s, `/api/tenancies/${tenancy.id}`, { end: '2026-06-30' })
    assert.equal((await viewOf(s, claim.id)).limitation?.returnUntil, '2026-12-30', 'ohne Tag der Rückgabe ab dem Mietende')
    const returned = await put<Tenancy>(s, `/api/tenancies/${tenancy.id}`, { returnedOn: '2026-06-20' })
    assert.equal(returned.returnedOn, '2026-06-20')
    const view = await viewOf(s, claim.id)
    assert.equal(view.limitation?.returnBasis, 'returned')
    assert.equal(view.limitation?.returnUntil, '2026-12-20')

    for (const [value, text] of [['20.06.2026', /Rückgabe/], ['2024-12-31', /Rückgabe.*vor dem Einzug|Einzug/]] as const) {
      const res = await raw(s, 'PUT', `/api/tenancies/${tenancy.id}`, { returnedOn: value })
      assert.equal(res.status, 400, value)
      assert.match(await errorText(res), text)
    }
    const cleared = await put<Tenancy>(s, `/api/tenancies/${tenancy.id}`, { returnedOn: null })
    assert.equal(cleared.returnedOn, undefined, 'leer heißt keine Angabe')

    await post<Payment>(s, '/api/payments', { tenancyId: tenancy.id, date: '2026-07-01', amountCents: 25000, kind: 'tenantClaim', designatedClaim: view.designation })
    assert.equal((await viewOf(s, claim.id)).limitation, undefined, 'beglichen: keine Verjährung mehr zu nennen')
  } finally {
    await s.stop()
  }
})

test('Tag der Rückgabe (#1071): im Backup erhalten; ein Backup aus einer db.json kommt ohne an', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await tenancyIn(s)
    await put<Tenancy>(s, `/api/tenancies/${tenancy.id}`, { end: '2026-06-30', returnedOn: '2026-06-20' })
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    await put<Tenancy>(s, `/api/tenancies/${tenancy.id}`, { returnedOn: null })
    const back = await restore(s, backup)
    assert.equal(back.status, 200, JSON.stringify(back.body))
    assert.equal((await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === tenancy.id)?.returnedOn, '2026-06-20')

    const json = archive({}, { units: [{ id: 'u1', name: 'EG', areaM2: 50, participates: true }], tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Alt', persons: 1, personHistory: [], start: '1999-01-01', end: '2000-01-31', prepayments: [], prepaymentOverrides: {}, baseRents: [] }], costItems: [], meters: [], readings: [], payments: [], settings: {} })
    const fromJson = await restore(s, json)
    assert.equal(fromJson.status, 200, JSON.stringify(fromJson.body))
    const [alt] = await s.api<Tenancy[]>('/api/tenancies')
    assert.equal(alt?.tenantName, 'Alt')
    assert.equal('returnedOn' in (alt ?? {}), false)
  } finally {
    await s.stop()
  }
})

// ---------- Nummer der Forderung (#1250) ----------

test('#1250 Nummer: mit der Forderung gespeichert, frei änderbar, ein Teilrumpf lässt sie stehen, leer entfernt sie', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await tenancyIn(s)
    const body = { tenancyId: tenancy.id, kind: 'other', date: '2026-05-10', amountCents: 4000, reason: 'Reinigung' }
    const without = await post<StoredTenantClaim>(s, '/api/tenant-claims', body)
    assert.equal(Object.hasOwn(await viewOf(s, without.id), 'number'), false, 'ohne Nummer fehlt das Feld')
    const claim = await post<StoredTenantClaim>(s, '/api/tenant-claims', { ...body, number: '  RE  12 ' })
    assert.equal((await viewOf(s, claim.id)).number, 'RE 12')
    await put(s, `/api/tenant-claims/${claim.id}`, { amountCents: 5000 })
    assert.equal((await viewOf(s, claim.id)).number, 'RE 12', 'ohne Angabe bleibt sie')
    for (const [number, text] of [['x'.repeat(41), /40 Zeichen/], ['a\u200bb', /nicht zu sehen/], [12, /Text/]] as const) {
      const res = await raw(s, 'PUT', `/api/tenant-claims/${claim.id}`, { amountCents: 9900, number })
      assert.equal(res.status, 400)
      assert.match(await errorText(res), text)
    }
    assert.equal((await viewOf(s, claim.id)).amountCents, 5000, 'mit falscher Nummer wird nichts gespeichert')
    await put(s, `/api/tenant-claims/${claim.id}`, { number: null, previousNumber: 'RE 12' })
    assert.equal((await viewOf(s, claim.id)).number, undefined)
  } finally {
    await s.stop()
  }
})

test('#1250 Nummer aus dem Druckfenster: auch an der Kleinreparatur, mit bisherigem Stand; eine geänderte wird nicht überschrieben', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await tenancyIn(s)
    await put(s, `/api/tenancies/${tenancy.id}`, { smallRepair: { perRepairCents: 10000, yearPercentTenths: 60 } })
    const item = await post<{ id: string }>(s, '/api/costItems', { year: 2026, category: 'Nicht umlagefähig', description: 'Wasserhahn', amountCents: 8000, key: 'direct', directUnitId: unit.id, smallRepair: { tenancyId: tenancy.id, repairedOn: '2026-03-01' } })
    const claim = await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'other', date: '2026-05-10', amountCents: 4000, reason: 'Reinigung' })
    const [repair, stored] = [`kleinreparatur:${item.id}`, `forderung:${claim.id}`]
    await put(s, '/api/claim-numbers', { tenancyId: tenancy.id, numbers: [{ designation: repair, number: 'F-1', previous: null }, { designation: stored, number: 'F-2', previous: null }] })
    const numbers = async () => new Map((await s.api<TenantClaims>('/api/tenant-claims')).claims.map((c) => [c.designation, c.number]))
    assert.deepEqual([(await numbers()).get(repair), (await numbers()).get(stored)], ['F-1', 'F-2'])
    // Inzwischen in einem anderen Fenster geändert: nichts davon wird gespeichert.
    const stale = await raw(s, 'PUT', '/api/claim-numbers', { tenancyId: tenancy.id, numbers: [{ designation: stored, number: 'F-3', previous: 'F-2' }, { designation: repair, number: 'F-4', previous: null }] })
    assert.equal(stale.status, 409)
    assert.match(await errorText(stale), /inzwischen/)
    assert.deepEqual([(await numbers()).get(repair), (await numbers()).get(stored)], ['F-1', 'F-2'])
    assert.equal((await raw(s, 'PUT', '/api/claim-numbers', { tenancyId: tenancy.id, numbers: [{ designation: 'forderung:gibt-es-nicht', number: 'F-3', previous: null }] })).status, 404)
    assert.equal((await raw(s, 'PUT', '/api/claim-numbers', { tenancyId: tenancy.id, numbers: 'x' })).status, 400)
    // Die Kleinreparatur geht an ein anderes Mietverhältnis: Dessen Forderung hat die Nummer nicht.
    const other = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 50, participates: true })
    const second = await post<Tenancy>(s, '/api/tenancies', { unitId: other.id, tenantName: 'Weiß', persons: 1, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }], smallRepair: { perRepairCents: 10000, yearPercentTenths: 60 } })
    await put(s, `/api/costItems/${item.id}`, { directUnitId: other.id, smallRepair: { tenancyId: second.id, repairedOn: '2026-03-01' } })
    assert.equal((await numbers()).get(repair), undefined)
    const b = await post<Property>(s, '/api/properties', { name: 'Gartenweg 3', kind: 'mfh' })
    assert.notEqual((await raw(s, 'PUT', `/api/claim-numbers?property=${b.id}`, { tenancyId: tenancy.id, numbers: [{ designation: stored, number: 'F-3', previous: 'F-2' }] })).status, 200, 'nur im eigenen Objekt')
  } finally {
    await s.stop()
  }
})

test('#1250 das Fenster der Forderung überschreibt keine inzwischen gedruckte Nummer', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await tenancyIn(s)
    const form = { tenancyId: tenancy.id, kind: 'other', date: '2026-05-10', amountCents: 4000, reason: 'Reinigung', number: null }
    const claim = await post<StoredTenantClaim>(s, '/api/tenant-claims', form)
    await put(s, '/api/claim-numbers', { tenancyId: tenancy.id, numbers: [{ designation: `forderung:${claim.id}`, number: 'F-1', previous: null }] })
    for (const body of [{ ...form, amountCents: 5000 }, { ...form, amountCents: 5000, number: 'F-2', previousNumber: null }]) {
      const res = await raw(s, 'PUT', `/api/tenant-claims/${claim.id}`, body)
      assert.equal(res.status, 409)
      assert.match(await errorText(res), /inzwischen/)
    }
    assert.deepEqual([(await viewOf(s, claim.id)).number, (await viewOf(s, claim.id)).amountCents], ['F-1', 4000], 'nichts gespeichert, auch der Betrag nicht')
    await put(s, `/api/tenant-claims/${claim.id}`, { ...form, amountCents: 5000, number: 'F-2', previousNumber: 'F-1' })
    assert.deepEqual([(await viewOf(s, claim.id)).number, (await viewOf(s, claim.id)).amountCents], ['F-2', 5000])
  } finally {
    await s.stop()
  }
})

test('#1250 vergebene Nummern über alle Objekte: eine doppelte ist erlaubt, eine gelöschte Forderung behält ihre', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await tenancyIn(s)
    const body = { tenancyId: tenancy.id, kind: 'other', date: '2026-05-10', amountCents: 4000, reason: 'Reinigung', number: 'RE 12' }
    const one = await post<StoredTenantClaim>(s, '/api/tenant-claims', body)
    const two = await post<StoredTenantClaim>(s, '/api/tenant-claims', body)
    const b = await post<Property>(s, '/api/properties', { name: 'Gartenweg 3', kind: 'mfh' })
    const taken = async () => s.api<TakenClaimNumber[]>(`/api/claim-numbers?property=${b.id}`)
    assert.deepEqual((await taken()).map((n) => [n.designation, n.number, n.tenantName, n.unitName, n.label]).sort(), [one, two].map((c) => [`forderung:${c.id}`, 'RE 12', 'Becker', 'EG', 'Sonstiges: Reinigung vom 10.05.2026']).sort())
    await s.api(`/api/tenant-claims/${one.id}`, { method: 'DELETE' })
    assert.deepEqual((await taken()).find((n) => n.designation === `forderung:${one.id}`), { tenancyId: tenancy.id, designation: `forderung:${one.id}`, number: 'RE 12', tenantName: 'Becker', unitName: 'EG', propertyName: (await s.api<Property[]>('/api/properties')).find((p) => p.id !== b.id)?.name, label: null })
  } finally {
    await s.stop()
  }
})
