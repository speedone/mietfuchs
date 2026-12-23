// Kautionsbuchungen über die Routen (#228, Teil 1): anlegen, ändern, löschen; die Prüfungen vor dem Schreiben; der
// Stand fällt an keinem Tag unter null; Buchungen folgen ihrem Mietverhältnis; Verlauf und Rücksprung; Mietkonto und
// Steuer bleiben unberührt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, DepositEntry, DepositStatementInfo, HeatingPlant, PaymentListItem, RentLedger, RentStatementView, Settlement, SettlementClaims, StoredDocument, StoredTenantClaim, TaxReport, Tenancy, Unit } from '../../shared/types.ts'
import { errorFrom, startServer, withEnv, type Server } from '../testing/api.ts'
import { journalOf, newest, revert } from '../testing/revert.ts'

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

async function stock(s: Server, propertyQuery = ''): Promise<{ unit: Unit; tenancy: Tenancy }> {
  const unit = await post<Unit>(s, `/api/units${propertyQuery}`, { name: 'EG', areaM2: 80, participates: true })
  const tenancy = await post<Tenancy>(s, '/api/tenancies', {
    unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2025-01-01', end: null, depositCents: 240000,
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 80000 }],
  })
  return { unit, tenancy }
}
const entries = (s: Server, propertyQuery = '') => s.api<DepositEntry[]>(`/api/deposit-entries${propertyQuery}`)

test('Kautionsbuchung anlegen, ändern, löschen', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const res = await send(s, 'POST', '/api/deposit-entries', { tenancyId: tenancy.id, date: '2025-03-01', kind: 'received', amountCents: 240000, note: '  erste Rate  ' })
    assert.equal(res.status, 201)
    const created = await res.json() as DepositEntry
    assert.deepEqual(created, { id: created.id, tenancyId: tenancy.id, date: '2025-03-01', kind: 'received', amountCents: 240000, note: 'erste Rate' })
    assert.deepEqual(await entries(s), [created])

    const changed = await s.api<DepositEntry>(`/api/deposit-entries/${created.id}`, { method: 'PUT', body: JSON.stringify({ amountCents: 250000 }) })
    assert.equal(changed.amountCents, 250000)
    assert.equal(changed.date, '2025-03-01')
    assert.equal(changed.note, 'erste Rate')

    // Verrechnung mit Schaden: der Zweck wird gespeichert; beim Wechsel der Art fällt er weg.
    const applied = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2025-04-01', kind: 'applied', purpose: 'damage', amountCents: 5000 })
    assert.equal(applied.purpose, 'damage')
    const asRefund = await s.api<DepositEntry>(`/api/deposit-entries/${applied.id}`, { method: 'PUT', body: JSON.stringify({ kind: 'refunded' }) })
    assert.equal(asRefund.purpose, undefined)

    assert.equal((await send(s, 'DELETE', `/api/deposit-entries/${applied.id}`)).status, 200)
    assert.equal((await send(s, 'DELETE', `/api/deposit-entries/${created.id}`)).status, 200)
    assert.deepEqual(await entries(s), [])
    assert.equal((await send(s, 'DELETE', `/api/deposit-entries/${created.id}`)).status, 404)
    assert.equal((await send(s, 'PUT', `/api/deposit-entries/${created.id}`, { amountCents: 1 })).status, 404)
  } finally {
    s.stop()
  }
})

test('Kautionsbuchung: abgelehnt wird, was keine Buchung ist', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const base = { tenancyId: tenancy.id, date: '2025-03-01', kind: 'received', amountCents: 100000 }
    const refused = async (patch: Record<string, unknown>, status: number, text: RegExp) => {
      const res = await send(s, 'POST', '/api/deposit-entries', { ...base, ...patch })
      assert.equal(res.status, status, JSON.stringify(patch))
      assert.match(await errorFrom(res), text, JSON.stringify(patch))
    }
    for (const amountCents of [0, -1, 12.5, 'viel', null]) await refused({ amountCents }, 400, /^Betrag der Kautionsbuchung ist ein Betrag größer als 0\.$/)
    await refused({ date: '2025-02-30' }, 400, /Datum/)
    await refused({ date: '' }, 400, /Datum/)
    await refused({ kind: 'retained' }, 400, /Art der Kautionsbuchung/)
    await refused({ kind: 'applied' }, 400, /^Bitte geben Sie an, womit Sie verrechnen\.$/)
    await refused({ kind: 'applied', purpose: 'foo' }, 400, /^Bitte geben Sie an, womit Sie verrechnen\.$/)
    await refused({ purpose: 'damage' }, 400, /Zweck/)
    await refused({ tenancyId: 'gibt-es-nicht' }, 404, /Mietverhältnis/)
    await refused({ note: 'x'.repeat(501) }, 400, /Notiz/)
    assert.deepEqual(await entries(s), [])

    // Eine Zahlung lässt sich in Teil 1 nicht anhängen: `paymentId` im Rumpf wird nicht gelesen.
    const withPayment = await post<DepositEntry>(s, '/api/deposit-entries', { ...base, paymentId: 'irgendeine' })
    assert.equal(withPayment.paymentId, undefined)
  } finally {
    s.stop()
  }
})

test('Kautionsbuchung: der Stand fällt an keinem Tag unter null', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const received = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2025-03-01', kind: 'received', amountCents: 100000 })
    // Rückdatiert vor den Eingang: abgelehnt, obwohl die Summe am Ende aufginge.
    const early = await send(s, 'POST', '/api/deposit-entries', { tenancyId: tenancy.id, date: '2025-02-01', kind: 'refunded', amountCents: 100000 })
    assert.equal(early.status, 400)
    assert.equal(await errorFrom(early), 'Mehr als die Kaution hergibt: Am 01.02.2025 fehlten 1.000,00 €.')

    const refunded = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2025-06-01', kind: 'refunded', amountCents: 100000 })
    // Den Eingang löschen oder kürzen, nachdem zurückgezahlt ist.
    const remove = await send(s, 'DELETE', `/api/deposit-entries/${received.id}`)
    assert.equal(remove.status, 400)
    assert.equal(await errorFrom(remove), 'Mehr als die Kaution hergibt: Am 01.06.2025 fehlten 1.000,00 €.')
    const cut = await send(s, 'PUT', `/api/deposit-entries/${received.id}`, { amountCents: 50000 })
    assert.equal(cut.status, 400)
    assert.equal(await errorFrom(cut), 'Mehr als die Kaution hergibt: Am 01.06.2025 fehlten 500,00 €.')
    // Die Rückzahlung vor den Eingang ziehen.
    assert.equal((await send(s, 'PUT', `/api/deposit-entries/${refunded.id}`, { date: '2025-01-15' })).status, 400)
    assert.deepEqual((await entries(s)).map((e) => [e.id, e.date, e.amountCents]), [[received.id, '2025-03-01', 100000], [refunded.id, '2025-06-01', 100000]])

    // In der richtigen Reihenfolge geht es: erst die Rückzahlung löschen, dann den Eingang.
    assert.equal((await send(s, 'DELETE', `/api/deposit-entries/${refunded.id}`)).status, 200)
    assert.equal((await send(s, 'DELETE', `/api/deposit-entries/${received.id}`)).status, 200)
  } finally {
    s.stop()
  }
})

test('Kautionsbuchung: sie folgt ihrem Mietverhältnis, je Objekt gelistet', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const b = await post<{ id: string }>(s, '/api/properties', { name: 'Zweites Haus' })
    const other = await stock(s, `?property=${b.id}`)
    const first = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2025-03-01', kind: 'received', amountCents: 100000 })
    const second = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: other.tenancy.id, date: '2025-03-01', kind: 'received', amountCents: 70000 })
    assert.deepEqual((await entries(s, '?property=objekt-1')).map((e) => e.id), [first.id])
    assert.deepEqual((await entries(s, `?property=${b.id}`)).map((e) => e.id), [second.id])

    // Eine Buchung wandert nicht in ein anderes Objekt.
    const moved = await send(s, 'PUT', `/api/deposit-entries/${first.id}`, { tenancyId: other.tenancy.id })
    assert.equal(moved.status, 400)
    assert.match(await errorFrom(moved), /anderes Mietverhältnis/)

    // Ein Mietverhältnis, das in eine Wohnung eines anderen Objekts wechselt, nimmt seine Buchungen mit: Das alte Objekt
    // liefert sie nicht mehr (Review Focus 5).
    assert.equal((await send(s, 'PUT', `/api/tenancies/${tenancy.id}`, { unitId: other.unit.id })).status, 200)
    assert.deepEqual(await entries(s, '?property=objekt-1'), [])
    assert.deepEqual((await entries(s, `?property=${b.id}`)).map((e) => e.id), [first.id, second.id])

    // Mit dem Mietverhältnis fallen seine Buchungen weg, die des anderen bleiben.
    assert.equal((await send(s, 'DELETE', `/api/tenancies/${tenancy.id}`)).status, 200)
    assert.deepEqual((await entries(s, `?property=${b.id}`)).map((e) => e.id), [second.id])
  } finally {
    s.stop()
  }
})

test('Kautionsbuchung: Verlauf und Rücksprung', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const created = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2025-03-01', kind: 'received', amountCents: 240000 })
    const top = await newest(s)
    assert.match(top.title, /^Kautionsbuchung angelegt/)
    await s.api(`/api/deposit-entries/${created.id}`, { method: 'PUT', body: JSON.stringify({ amountCents: 250000 }) })
    assert.match((await newest(s)).title, /^Kautionsbuchung geändert/)
    await revert(s, (await newest(s)).id)
    assert.equal((await entries(s))[0]?.amountCents, 240000)
    await revert(s, top.id)
    assert.deepEqual(await entries(s), [])
    await s.api(`/api/deposit-entries`, { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2025-03-01', kind: 'received', amountCents: 1000 }) })
    const [again] = await entries(s)
    if (!again) assert.fail('Buchung fehlt')
    await s.api(`/api/deposit-entries/${again.id}`, { method: 'DELETE' })
    assert.match((await journalOf(s, '?limit=1'))[0]?.title ?? '', /^Kautionsbuchung gelöscht/)
  } finally {
    s.stop()
  }
})

test('Kautionsbuchung: Mietkonto und Steuer bleiben, wie sie sind', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    for (let m = 1; m <= 12; m++) await post(s, '/api/payments', { tenancyId: tenancy.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 95000 })
    const ledger = await s.api<RentLedger>('/api/rentledger/2025')
    const tax = await s.api<TaxReport>('/api/taxreport/2025')
    for (const body of [
      { date: '2025-01-05', kind: 'received', amountCents: 240000 },
      { date: '2025-12-31', kind: 'interest', amountCents: 1234 },
      { date: '2025-12-31', kind: 'applied', purpose: 'damage', amountCents: 30000 },
      { date: '2025-12-31', kind: 'refunded', amountCents: 211234 },
    ]) await post(s, '/api/deposit-entries', { tenancyId: tenancy.id, ...body })
    assert.equal((await entries(s)).length, 4)
    assert.deepEqual(await s.api<RentLedger>('/api/rentledger/2025'), ledger)
    assert.deepEqual(await s.api<TaxReport>('/api/taxreport/2025'), tax)
  } finally {
    s.stop()
  }
})

// ---------- Teil 2: Verrechnung mit Miete oder Abrechnung als gebundene Zahlung ----------

const BOUND = 'Diese Zahlung stammt aus der Kaution. Ändern oder löschen Sie die Verrechnung in den Stammdaten beim Mietverhältnis unter „Mehr“ bei „Kaution führen“.'

// Ausgezogen am 31.12.2025; Januar bis November je 950 € (Soll 800 € kalt + 150 € Vorauszahlung), Dezember offen;
// 2.400 € Kaution eingegangen. Der übliche Fall der Verrechnung: nach dem Auszug, mit dem letzten offenen Monat.
async function withArrears(s: Server): Promise<{ tenancy: Tenancy }> {
  const { tenancy: running } = await stock(s)
  const tenancy = await s.api<Tenancy>(`/api/tenancies/${running.id}`, { method: 'PUT', body: JSON.stringify({ end: '2025-12-31' }) })
  for (let m = 1; m <= 11; m++) await post(s, '/api/payments', { tenancyId: tenancy.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 95000 })
  await post(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2025-01-05', kind: 'received', amountCents: 240000 })
  return { tenancy }
}
const paymentsOf = (s: Server) => s.api<PaymentListItem[]>('/api/payments')

test('Verrechnung mit Mietrückstand legt eine Mietzahlung an', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await withArrears(s)
    const tax2025 = await s.api<TaxReport>('/api/taxreport/2025')
    const tax2026 = await s.api<TaxReport>('/api/taxreport/2026')
    const entry = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-02-10', kind: 'applied', purpose: 'rent', amountCents: 95000 })
    const payment = (await paymentsOf(s)).find((p) => p.id === entry.paymentId) ?? assert.fail('keine Zahlung zur Verrechnung')
    assert.deepEqual({ ...payment, id: '' }, { id: '', tenancyId: tenancy.id, date: '2026-02-10', amountCents: 95000, kind: 'rent', note: 'Aus der Kaution verrechnet', fromDeposit: true })
    const december = (await s.api<RentLedger>('/api/rentledger/2025')).rows[0]?.months[11] ?? assert.fail('kein Dezember')
    assert.equal(december.paidLaterOn, '2026-02-10')
    const after2026 = await s.api<TaxReport>('/api/taxreport/2026')
    assert.equal((after2026.income.received?.formerYearsCents ?? 0) - (tax2026.income.received?.formerYearsCents ?? 0), 95000)
    assert.equal(after2026.income.paidCents - tax2026.income.paidCents, 95000)
    assert.deepEqual(await s.api<TaxReport>('/api/taxreport/2025'), tax2025)
  } finally {
    s.stop()
  }
})

test('Verrechnung mit der Nachzahlung legt eine Abrechnungszahlung an', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await withArrears(s)
    const before = await s.api<TaxReport>('/api/taxreport/2026')
    const entry = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-03-01', kind: 'applied', purpose: 'settlement', amountCents: 18000 })
    const payment = (await paymentsOf(s)).find((p) => p.id === entry.paymentId) ?? assert.fail('keine Zahlung zur Verrechnung')
    assert.equal(payment.kind, 'settlement')
    const after = await s.api<TaxReport>('/api/taxreport/2026')
    assert.equal(after.income.settlementBackPaymentsCents - before.income.settlementBackPaymentsCents, 18000)
  } finally {
    s.stop()
  }
})

test('die gebundene Zahlung ist geschützt', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await withArrears(s)
    const entry = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-02-10', kind: 'applied', purpose: 'rent', amountCents: 95000 })
    const url = `/api/payments/${entry.paymentId}`
    for (const patch of [{ amountCents: 1 }, { date: '2026-02-11' }, { kind: 'settlement' }]) {
      const res = await send(s, 'PUT', url, patch)
      assert.equal(res.status, 409, JSON.stringify(patch))
      assert.equal(await errorFrom(res), BOUND)
    }
    const other = await post<Tenancy>(s, '/api/tenancies', { unitId: tenancy.unitId, tenantName: 'Zweiter', persons: 1, start: '2026-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
    assert.equal((await send(s, 'PUT', url, { tenancyId: other.id })).status, 409)
    assert.equal((await send(s, 'PUT', url, { note: 'Kaution verrechnet, Dezember 2025' })).status, 200)
    assert.equal((await send(s, 'PUT', url, { designatedMonth: '2025-12' })).status, 200)
    // Unverändert gesendet ist keine Änderung.
    assert.equal((await send(s, 'PUT', url, { amountCents: 95000, date: '2026-02-10', kind: 'rent' })).status, 200)
  } finally {
    s.stop()
  }
})

test('gebundene Zahlung und Verrechnung fallen gemeinsam weg, von beiden Seiten', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await withArrears(s)
    const a = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-02-10', kind: 'applied', purpose: 'rent', amountCents: 95000 })
    assert.equal((await send(s, 'DELETE', `/api/payments/${a.paymentId}`)).status, 200)
    assert.deepEqual((await entries(s)).map((e) => e.kind), ['received'])
    const b = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-02-10', kind: 'applied', purpose: 'rent', amountCents: 95000 })
    assert.equal((await send(s, 'DELETE', `/api/deposit-entries/${b.id}`)).status, 200)
    assert.equal((await paymentsOf(s)).some((p) => p.id === b.paymentId), false)
    assert.equal((await paymentsOf(s)).length, 11)
  } finally {
    s.stop()
  }
})

test('Ändern der Verrechnung zieht die Zahlung mit', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await withArrears(s)
    const entry = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-02-10', kind: 'applied', purpose: 'rent', amountCents: 95000 })
    const changed = await s.api<DepositEntry>(`/api/deposit-entries/${entry.id}`, { method: 'PUT', body: JSON.stringify({ amountCents: 50000, date: '2026-02-12' }) })
    assert.equal(changed.paymentId, entry.paymentId)
    const p = (await paymentsOf(s)).find((x) => x.id === entry.paymentId) ?? assert.fail('Zahlung fehlt')
    assert.deepEqual([p.amountCents, p.date, p.kind], [50000, '2026-02-12', 'rent'])
    // Zweck Abrechnung: dieselbe Zahlung wird zur Abrechnungszahlung.
    await s.api(`/api/deposit-entries/${entry.id}`, { method: 'PUT', body: JSON.stringify({ purpose: 'settlement' }) })
    assert.equal((await paymentsOf(s)).find((x) => x.id === entry.paymentId)?.kind, 'settlement')
    // Zweck Schaden: Die Zahlung fällt weg, die Buchung bleibt.
    const damage = await s.api<DepositEntry>(`/api/deposit-entries/${entry.id}`, { method: 'PUT', body: JSON.stringify({ purpose: 'damage' }) })
    assert.equal(damage.paymentId, undefined)
    assert.equal((await paymentsOf(s)).length, 11)
    // Zurück auf Mietrückstand: eine neue Zahlung.
    const again = await s.api<DepositEntry>(`/api/deposit-entries/${entry.id}`, { method: 'PUT', body: JSON.stringify({ purpose: 'rent' }) })
    assert.ok(again.paymentId)
    assert.equal((await paymentsOf(s)).find((x) => x.id === again.paymentId)?.amountCents, 50000)
  } finally {
    s.stop()
  }
})

// Integrationsdurchsicht 0.27: Die Verrechnung mit der Nachzahlung, deren Zahlung im Mietkonto „Für Abrechnung“ trägt,
// ließ sich nicht auf Schaden mit Forderung oder auf Mietrückstand umstellen: Die Bestimmung der Abrechnung blieb an der
// Zahlung stehen, und der Server lehnte die neue Art mit 400 ab. Jede Bestimmung, die zur neuen Art nicht passt, fällt weg.
for (const target of ['damage', 'rent'] as const) {
  test(`Verrechnung mit der Nachzahlung samt „Für Abrechnung“ wechselt zu ${target === 'damage' ? 'Schaden mit Forderung' : 'Mietrückstand'}`, async () => {
    const s = await startServer()
    try {
      const { unit, tenancy } = await stock(s)
      await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ end: '2025-12-31' }) })
      await post(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2025-01-05', kind: 'received', amountCents: 240000 })
      await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 60000, key: 'area' })
      const asked = await send(s, 'POST', '/api/settlement/2025-01/close', {})
      if (asked.status === 409) {
        const q = await asked.json() as { errorToken?: string }
        assert.equal((await send(s, 'POST', '/api/settlement/2025-01/close', { despiteErrors: q.errorToken })).status, 201)
      } else assert.equal(asked.status, 201)
      const entry = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-03-01', kind: 'applied', purpose: 'settlement', amountCents: 18000 })
      const designation = `objekt:${unit.propertyId}|2025-01`
      assert.equal((await send(s, 'PUT', `/api/payments/${entry.paymentId}`, { designatedSettlement: designation })).status, 200)
      assert.equal((await paymentsOf(s)).find((p) => p.id === entry.paymentId)?.designatedSettlement, designation)

      const body = target === 'damage'
        ? { purpose: 'damage', designatedClaim: `forderung:${(await post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId: tenancy.id, kind: 'damage', date: '2026-01-10', amountCents: 18000, reason: 'Tür ersetzt' })).id}` }
        : { purpose: 'rent' }
      const res = await send(s, 'PUT', `/api/deposit-entries/${entry.id}`, body)
      assert.equal(res.status, 200, await res.clone().text())
      const payment = (await paymentsOf(s)).find((p) => p.id === entry.paymentId) ?? assert.fail('Zahlung fehlt')
      assert.equal(payment.kind, target === 'damage' ? 'tenantClaim' : 'rent')
      assert.equal(payment.designatedSettlement, undefined)
      if (target === 'damage') assert.equal(payment.designatedClaim, body.designatedClaim)
    } finally {
      s.stop()
    }
  })
}

test('Rücksprung über eine Verrechnung nimmt Buchung und Zahlung gemeinsam', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await withArrears(s)
    const entry = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-02-10', kind: 'applied', purpose: 'rent', amountCents: 95000 })
    const top = await newest(s)
    assert.match(top.title, /^Kautionsbuchung angelegt/)
    await revert(s, top.id)
    assert.deepEqual((await entries(s)).map((e) => e.kind), ['received'])
    assert.equal((await paymentsOf(s)).some((p) => p.id === entry.paymentId), false)
    await revert(s, (await newest(s)).id)
    assert.equal((await entries(s)).find((e) => e.id === entry.id)?.paymentId, entry.paymentId)
    assert.equal((await paymentsOf(s)).some((p) => p.id === entry.paymentId), true)
  } finally {
    s.stop()
  }
})

test('eine Verrechnung mit Miete braucht Geld in der Kaution wie jede andere', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const res = await send(s, 'POST', '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-02-10', kind: 'applied', purpose: 'rent', amountCents: 95000 })
    assert.equal(res.status, 400)
    assert.deepEqual(await paymentsOf(s), [])
  } finally {
    s.stop()
  }
})

// ---------- Teil 2: als Miete gebuchte Kaution umbuchen ----------

test('Umbuchen macht aus der Mietzahlung einen Kautionseingang', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    // Die Kaution kam als Zahlung über 2.400 € am Einzug; daneben die Januarmiete.
    const deposit = await post<PaymentListItem>(s, '/api/payments', { tenancyId: tenancy.id, date: '2025-01-02', amountCents: 240000, note: 'Kaution Erika' })
    await post(s, '/api/payments', { tenancyId: tenancy.id, date: '2025-01-03', amountCents: 95000 })
    const before = await s.api<TaxReport>('/api/taxreport/2025')
    assert.deepEqual(before.income.received?.possibleDeposits.map((d) => d.paymentId), [deposit.id])
    const res = await send(s, 'POST', `/api/deposit-entries/from-payment/${deposit.id}`)
    assert.equal(res.status, 201)
    const entry = await res.json() as DepositEntry
    assert.deepEqual({ ...entry, id: '' }, { id: '', tenancyId: tenancy.id, date: '2025-01-02', kind: 'received', amountCents: 240000, note: 'Kaution Erika' })
    assert.deepEqual((await paymentsOf(s)).map((p) => p.amountCents), [95000])
    const after = await s.api<TaxReport>('/api/taxreport/2025')
    assert.equal(before.income.paidCents - after.income.paidCents, 240000)
    assert.deepEqual(after.income.received?.possibleDeposits, [])
    assert.match((await newest(s)).title, /^Mietzahlung als Kaution umgebucht/)
    // Ein Rücksprung bringt die Zahlung zurück und nimmt die Buchung weg.
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await entries(s), [])
    assert.equal((await paymentsOf(s)).length, 2)
  } finally {
    s.stop()
  }
})

test('Umbuchen geht nur mit einem Mieteingang', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await withArrears(s)
    const settlement = await post<PaymentListItem>(s, '/api/payments', { tenancyId: tenancy.id, date: '2025-06-01', amountCents: 18000, kind: 'settlement' })
    const negative = await post<PaymentListItem>(s, '/api/payments', { tenancyId: tenancy.id, date: '2025-06-02', amountCents: -95000 })
    const applied = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-02-10', kind: 'applied', purpose: 'rent', amountCents: 95000 })
    for (const id of [settlement.id, negative.id, applied.paymentId ?? '']) {
      const res = await send(s, 'POST', `/api/deposit-entries/from-payment/${id}`)
      assert.equal(res.status, 400, id)
      assert.equal(await errorFrom(res), 'Umbuchen lässt sich nur ein Mieteingang.')
    }
    const unknown = await send(s, 'POST', '/api/deposit-entries/from-payment/gibt-es-nicht')
    assert.equal(unknown.status, 404)
  } finally {
    s.stop()
  }
})

// ---------- Teil 2: Einbehalt und Auskunft für die Aufstellung zum Auszug ----------

test('Einbehalt am Mietverhältnis: Betrag nur mit Grund, größer 0, Grund begrenzt', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const url = `/api/tenancies/${tenancy.id}`
    const saved = await s.api<Tenancy>(url, { method: 'PUT', body: JSON.stringify({ depositHoldCents: 30000, depositHoldNote: '  Nebenkosten 2025  ' }) })
    assert.deepEqual([saved.depositHoldCents, saved.depositHoldNote], [30000, 'Nebenkosten 2025'])
    const noReason = await send(s, 'PUT', url, { depositHoldCents: 30000, depositHoldNote: '' })
    assert.equal(noReason.status, 400)
    assert.equal(await errorFrom(noReason), 'Bitte nennen Sie den Grund für den Einbehalt.')
    for (const depositHoldCents of [0, -1, 12.5]) assert.equal((await send(s, 'PUT', url, { depositHoldCents })).status, 400, String(depositHoldCents))
    assert.equal((await send(s, 'PUT', url, { depositHoldNote: 'x'.repeat(201) })).status, 400)
    // Leeren: beide null.
    const cleared = await s.api<Tenancy>(url, { method: 'PUT', body: JSON.stringify({ depositHoldCents: null, depositHoldNote: null }) })
    assert.deepEqual([cleared.depositHoldCents, cleared.depositHoldNote], [undefined, undefined])
    // Ein Grund ohne Betrag ist erlaubt (etwa „Schlüssel fehlt noch“).
    assert.equal((await send(s, 'PUT', url, { depositHoldNote: 'Schlüssel fehlt noch' })).status, 200)
  } finally {
    s.stop()
  }
})

test('Auskunft zur Aufstellung: letzte abgeschlossene Abrechnung des Mieters und ausstehende Zeiträume', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-01-15' }, async (s) => {
    const { tenancy } = await stock(s)
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ end: '2025-06-30' }) })
    await post(s, '/api/costItems', { period: '2024-01', category: 'Grundsteuer', description: 'Grundsteuer 2024', amountCents: 60000, key: 'area' })
    const before = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    // Ohne Abschluss: keine letzte Abrechnung; 2025 steht aus. 2024 liegt vor dem Einzug (2025-01-01) und zählt nicht.
    assert.deepEqual(before, [{ tenancyId: tenancy.id, last: null, lastHeating: null, pending: ['2025'], openRentCents: before[0]?.openRentCents ?? -1 }])
    await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 60000, key: 'area' })
    assert.equal((await send(s, 'POST', '/api/settlement/2025-01/close', {})).status, 201)
    const [after] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    assert.equal(after?.last?.label, '2025')
    assert.equal(typeof after?.last?.balanceCents, 'number')
    assert.deepEqual(after?.pending, [])
  })
})

// #791: Die Orientierungszeile nannte das volle Ergebnis der letzten Abrechnung, auch wenn ein Teil schon bezahlt war. Die
// Auskunft trägt den offenen Rest aus den offenen Posten (#763, settlementClaims.ts), im Vorzeichen des Ergebnisses.
test('#791: Auskunft zur Aufstellung nennt den offenen Rest der letzten Abrechnung', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-01-15' }, async (s) => {
    const { tenancy } = await stock(s)
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ end: '2025-06-30' }) })
    await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 60000, key: 'area' })
    assert.equal((await send(s, 'POST', '/api/settlement/2025-01/close', {})).status, 201)
    const [closed] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    const balance = closed?.last?.balanceCents ?? assert.fail('keine letzte Abrechnung')
    assert.notEqual(balance, 0)
    assert.equal(closed?.last?.openCents, balance)
    const paid = -Math.sign(balance) * 1000
    await post(s, '/api/payments', { tenancyId: tenancy.id, date: '2026-01-10', amountCents: paid, kind: 'settlement' })
    const [after] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    assert.deepEqual(after?.last, { label: '2025', balanceCents: balance, openCents: balance + paid })
    // Durchsicht: der Rest bezahlt bzw. ausgezahlt, dann ist nichts mehr offen
    await post(s, '/api/payments', { tenancyId: tenancy.id, date: '2026-01-12', amountCents: -(balance + paid), kind: 'settlement' })
    const [done] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    assert.deepEqual(done?.last, { label: '2025', balanceCents: balance, openCents: 0 })
  })
})

// Integrationsdurchsicht 0.21 S2: Die Auskunft las die offenen Posten ohne die nach dem Abschluss gezahlten
// Vorauszahlungen (#790, `withLaterPrepayments`). Angesetzt sind die damals gezahlten 1.650 €, die Dezember-Vorauszahlung
// geht im März mit Monat ein: Der Mieter hat die Nachzahlung von 350 € gezahlt, der Vermieter schuldet die nachgezahlten
// 150 €. Die Aufstellung sagte „Nachzahlung 350,00 €, erledigt“.
test('#791/#790: Auskunft zur Aufstellung nennt den offenen Rest wie die offenen Posten, auch nach dem Abschluss Nachgezahltes', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
  const t = await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Mieter EG', persons: 1, start: '2025-01-01', end: '2026-04-30', depositCents: 210000,
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: { '2025-01': 165000 }, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] })
  const rent = (date: string, month: string) => post(s, '/api/payments', { tenancyId: t.id, date, amountCents: 85000, designatedMonth: month })
  for (let m = 1; m <= 11; m++) await rent(`2025-${String(m).padStart(2, '0')}-03`, `2025-${String(m).padStart(2, '0')}`)
  await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 200000, key: 'area' })
  assert.equal((await send(s, 'POST', '/api/settlement/2025-01/close', {})).status, 201)
  assert.equal((await send(s, 'PUT', '/api/settlement/2025-01/close', { sentAt: '2026-02-20' })).status, 200)
  await rent('2026-01-03', '2026-01')
  await rent('2026-02-03', '2026-02')
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-02-25', amountCents: 35000, kind: 'settlement' })
  await rent('2026-03-03', '2025-12')
  await rent('2026-04-03', '2026-04')
  await post(s, '/api/deposit-entries', { tenancyId: t.id, kind: 'received', date: '2025-01-02', amountCents: 210000 })
  const claim = (await s.api<SettlementClaims>('/api/settlement-claims')).claims.find((c) => c.tenancyId === t.id) ?? assert.fail('Posten fehlt')
  assert.deepEqual([claim.dueCents, claim.openCents, claim.laterPrepaymentCents], [35000, -15000, 15000])
  const [info] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
  // Im Vorzeichen des Saldos (Guthaben positiv): der Vermieter schuldet 150 €.
  // Durchsicht S-b, K-d: dazu das Nachgezahlte und der Teil, der sich mit dem Rückstand im Mietkonto ausgleicht.
  assert.deepEqual(info?.last, { label: '2025', balanceCents: -35000, openCents: -claim.openCents, laterCents: 15000, offsetCents: claim.rentArrearsOffsetCents })
  assert.equal(claim.rentArrearsOffsetCents, 15000)
}))

// Integrationsdurchsicht 0.21 K2: November und Dezember 2025 unbezahlt (je 700 € Kaltmiete und 150 € Vorauszahlung),
// abgeschlossen mit der Wahl aus #790. Bei „gezahlte ansetzen“ stecken die offenen Vorauszahlungen schon in der
// Nachzahlung (`inStatement`); zur Miete gehört nur die Kaltmiete. Bei „vereinbarte ansetzen“ fehlen sie in der Abrechnung
// (`creditedAsPaid`) und bleiben offene Miete.
for (const [choice, openRent] of [['paid', 140000], ['agreed', 170000]] as const) {
  test(`#790/#228: offene Miete für die Warnung beim Verrechnen nach der Wahl „${choice}“`, () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Mieter EG', persons: 1, start: '2025-01-01', end: '2025-12-31', depositCents: 210000,
      prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] })
    for (let m = 1; m <= 10; m++) await post(s, '/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 85000 })
    await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 200000, key: 'area' })
    await post(s, '/api/deposit-entries', { tenancyId: t.id, kind: 'received', date: '2025-01-02', amountCents: 210000 })
    const asked = await send(s, 'POST', '/api/settlement/2025-01/close', {})
    assert.equal(asked.status, 409, await asked.clone().text())
    const token = ((await asked.json()) as { prepaymentToken?: string }).prepaymentToken ?? assert.fail('keine Rückfrage')
    assert.equal((await send(s, 'POST', '/api/settlement/2025-01/close', { prepaymentChoice: { token, choices: { [t.id]: choice } } })).status, 201)
    assert.equal((await send(s, 'PUT', '/api/settlement/2025-01/close', { sentAt: '2026-02-20' })).status, 200)
    const [info] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    assert.equal(info?.openRentCents, openRent)
  }))
}

// #1213: Rechnet die Abrechnung mehr als das Gezahlte an, aber weniger als vereinbart (vereinbart 1.800 €, angerechnet
// 1.600 €, gezahlt 1.500 €), stecken 200 € in der Nachzahlung und nur 100 € bleiben offene Miete, neben der Kaltmiete.
test('#1213: offene Miete für die Warnung beim Verrechnen, teils in der Abrechnung', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
  const t = await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Mieter EG', persons: 1, start: '2025-01-01', end: '2025-12-31', depositCents: 210000,
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: { '2025-01': 160000 }, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] })
  for (let m = 1; m <= 10; m++) await post(s, '/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 85000, designatedMonth: `2025-${String(m).padStart(2, '0')}` })
  await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 200000, key: 'area' })
  await post(s, '/api/deposit-entries', { tenancyId: t.id, kind: 'received', date: '2025-01-02', amountCents: 210000 })
  assert.equal((await send(s, 'POST', '/api/settlement/2025-01/close', {})).status, 201)
  assert.equal((await send(s, 'PUT', '/api/settlement/2025-01/close', { sentAt: '2026-02-20' })).status, 200)
  const [info] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
  assert.equal(info?.openRentCents, 150000)
  // Auch für vor dem Jahr Ausgezogene kommt der Teil im Auszug mit, den die Akte braucht
  const { statement } = await s.api<RentStatementView>(`/api/rentledger/2026/statement/${t.id}`)
  assert.equal(statement.row, null)
  assert.deepEqual(statement.account?.notDemandable, [{ reason: 'creditedAsPaid', label: '2025', cents: 30000, differenceCents: 10000 }])
  // #1215: Ein nach dem Abschluss angelegtes Mietverhältnis steht in keiner Abrechnung; seine Vorauszahlung bleibt Rückstand
  const og = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 80, participates: true })
  const late = await post<Tenancy>(s, '/api/tenancies', { unitId: og.id, tenantName: 'Mieter OG', persons: 1, start: '2025-01-01', end: '2025-12-31',
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] })
  const other = await s.api<RentStatementView>(`/api/rentledger/2026/statement/${late.id}`)
  assert.deepEqual(other.statement.account?.notDemandable, [])
  assert.equal(other.statement.openTotalCents, 12 * 85000)
}))

// Durchsicht W1: Ein langes Mietverhältnis, erst seit Kurzem mit Mietfuchs abgerechnet. „Steht noch aus“ nennt nur
// Zeiträume, deren Abrechnungsfrist (§ 556 Abs. 3 Satz 2 BGB) noch läuft; für ältere ist eine Nachforderung ausgeschlossen.
test('Auskunft zur Aufstellung: ausstehend nur, solange die Abrechnungsfrist läuft', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-01-15' }, async (s) => {
    const { tenancy } = await stock(s)
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ start: '2015-01-01', end: '2025-06-30', baseRents: [{ from: '2015-01', monthlyCents: 80000 }], prepayments: [{ from: '2015-01', monthlyCents: 15000 }] }) })
    const [info] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    // 2024 endet am 31.12.2024, Frist bis 31.12.2025: vorbei. 2025 läuft bis 31.12.2026.
    assert.deepEqual(info?.pending, ['2025'])
  })
})

test('Umbuchen mit langer Notiz kürzt sie auf die Länge einer Kautionsbuchung', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const p = await post<PaymentListItem>(s, '/api/payments', { tenancyId: tenancy.id, date: '2025-01-02', amountCents: 240000, note: 'K'.repeat(600) })
    const res = await send(s, 'POST', `/api/deposit-entries/from-payment/${p.id}`)
    assert.equal(res.status, 201, await res.clone().text())
    assert.equal((await res.json() as DepositEntry).note?.length, 500)
  } finally {
    s.stop()
  }
})

// Abschlussdurchsicht W1: Bei Pauschale oder Inklusivmiete für Kaltes und Heizung ist keine Abrechnung geschuldet; auf dem
// Blatt für den Mieter läse sich „steht noch aus“ wie eine offene Forderung.
test('Auskunft zur Aufstellung: nichts steht aus, wenn der Mieter keine Abrechnung bekommt', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-01-15' }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const base = { unitId: unit.id, persons: 1, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 80000 }] }
    const flat = await post<Tenancy>(s, '/api/tenancies', { ...base, tenantName: 'Pauschal', start: '2024-01-01', end: '2025-06-30', costModel: 'flatRate', heatingModel: 'flatRate', flatRates: [{ from: '2024-01', monthlyCents: 15000 }] })
    const warm = await post<Tenancy>(s, '/api/tenancies', { ...base, tenantName: 'Warm', start: '2025-07-01', end: '2025-12-31', costModel: 'inclusive', heatingModel: 'inclusive', baseRents: [{ from: '2025-07', monthlyCents: 95000 }] })
    const mixed = await post<Tenancy>(s, '/api/tenancies', { ...base, tenantName: 'Gemischt', unitId: (await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 60, participates: true })).id, start: '2025-01-01', end: '2025-12-31', costModel: 'flatRate', flatRates: [{ from: '2025-01', monthlyCents: 5000 }], prepayments: [{ from: '2025-01', monthlyCents: 9000 }] })
    const info = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    const of = (id: string) => info.find((i) => i.tenancyId === id)?.pending
    assert.deepEqual(of(flat.id), [])
    assert.deepEqual(of(warm.id), [])
    // Kaltes pauschal, Heizung abgerechnet: Die Heizkosten werden abgerechnet, also steht 2025 aus.
    assert.deepEqual(of(mixed.id), ['2025'])
  })
})

// #756: „Mieter heizt selbst“ ist für die Berechnung eine Abrechnung (Wartung und Betriebsstrom bleiben umlegbar), auch
// zusammen mit Pauschale oder Inklusivmiete für das Kalte. Im Zeitraum ohne Heizposition und ohne Vorauszahlung entfällt
// die leere Abrechnung aber (calc.ts, „Ohne Abrechnung“), und dann steht auch nichts aus.
test('Auskunft zur Aufstellung: Pauschale oder Inklusivmiete mit „Mieter heizt selbst“ braucht einen Anlass im Zeitraum', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-01-15' }, async (s) => {
    const base = { persons: 1, prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 80000 }], start: '2025-01-01', end: '2025-12-31', heatingModel: 'selfSupply', selfSupplyKind: 'perUnit' }
    const lease = async (name: string, over: Record<string, unknown>) => {
      const unit = await post<Unit>(s, '/api/units', { name, areaM2: 60, participates: true })
      return post<Tenancy>(s, '/api/tenancies', { ...base, unitId: unit.id, tenantName: name, prepayments: [], ...over })
    }
    const flat = { costModel: 'flatRate', flatRates: [{ from: '2025-01', monthlyCents: 15000 }] }
    // (a) nichts im Zeitraum: nichts steht aus
    const nothing = await lease('Leer', flat)
    const nothingIncl = await lease('LeerInklusiv', { costModel: 'inclusive' })
    // (c) mit Vorauszahlung
    const prepaid = await lease('Vorauszahlung', { ...flat, prepayments: [{ from: '2025-01', monthlyCents: 3000 }] })
    // eine Jahreskorrektur der Vorauszahlung rechnet die Berechnung an, auch ohne Staffel
    const corrected = await lease('Korrektur', { ...flat, prepaymentOverrides: { '2025-01': 30000 } })
    // (b) mit einer Heizposition im Zeitraum (der Fall des Issues)
    const withItem = await lease('Wartung', flat)
    const info1 = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    const of = (info: DepositStatementInfo[], id: string) => info.find((i) => i.tenancyId === id)?.pending
    assert.deepEqual(of(info1, nothing.id), [])
    assert.deepEqual(of(info1, nothingIncl.id), [])
    assert.deepEqual(of(info1, prepaid.id), ['2025'])
    assert.deepEqual(of(info1, corrected.id), ['2025'])
    await post(s, '/api/costItems', { period: '2025-01', category: 'Heizung und Warmwasser', description: 'Wartung Therme', amountCents: 12000, key: 'area' })
    const info2 = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    // die Heizposition gilt dem ganzen Objekt: jetzt hat jedes dieser Mietverhältnisse einen Anlass
    assert.deepEqual(of(info2, withItem.id), ['2025'])
    assert.deepEqual(of(info2, nothing.id), ['2025'])
    assert.deepEqual(of(info2, nothingIncl.id), ['2025'])
  })
})

// Nachzügler der Kaution: Heizkostenabrechnung je Anlage (Weg d) in der Auskunft zur Aufstellung.
test('Auskunft zur Aufstellung: getrennte Heizkostenabrechnung je Anlage, abgeschlossen und ausstehend', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-07-15' }, async (s) => {
    const { tenancy } = await stock(s)
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ end: '2026-06-30' }) })
    const json = async <T>(res: Response): Promise<T> => {
      assert.ok(res.ok, `${res.status} ${await res.clone().text()}`)
      return await res.json() as T
    }
    const { plant } = await json<{ plant: HeatingPlant }>(await send(s, 'POST', '/api/heating-plants', { energy: 'gas', method: 'service' }))
    const token = async (url: string, body: unknown) => (await json<{ token: string }>(await send(s, 'POST', url, body))).token
    const rules = { startMonth: 5, changes: [] }
    await json(await send(s, 'PUT', `/api/heating-plants/${plant.id}/period`, { rules, answers: { understood: true, token: await token(`/api/heating-plants/${plant.id}/period/preview`, { rules }) } }))
    const separate = { separate: true, month: '2025-05' }
    const preview = await json<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(await send(s, 'POST', `/api/heating-plants/${plant.id}/separate/preview`, separate))
    const steps = Object.fromEntries(preview.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 5000]))]))
    await json(await send(s, 'PUT', `/api/heating-plants/${plant.id}/separate`, { ...separate, answers: { understood: true, steps, token: preview.token } }))

    const [open] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    assert.deepEqual(open?.pending, ['2025', '2026', 'Heizkosten 2025/2026', 'Heizkosten 2026/2027'])
    assert.equal(open?.lastHeating, null)

    await post(s, '/api/costItems', { period: '2025-05', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 150000, key: 'area', heatingPlantId: plant.id, taxYear: 2026 })
    const url = `/api/heating-settlement/${plant.id}/2025-05`
    const live = await s.api<Settlement>(url)
    const asked = await send(s, 'POST', `${url}/close`, {})
    if (asked.status === 409) {
      const q = await asked.json() as { errorToken?: string }
      assert.equal((await send(s, 'POST', `${url}/close`, { despiteErrors: q.errorToken })).status, 201)
    } else assert.equal(asked.status, 201)
    const [closed] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    assert.deepEqual(closed?.pending, ['2025', '2026', 'Heizkosten 2026/2027'])
    const statement = live.statements.find((st) => st.tenancyId === tenancy.id) ?? assert.fail('keine Abrechnung des Mieters')
    assert.deepEqual(closed?.lastHeating, { label: '2025/2026', balanceCents: statement.balanceCents, openCents: statement.balanceCents })
    // Durchsicht #791: eine Zahlung auf diese Heizkostenabrechnung (Schlüssel `anlage:`) mindert den offenen Rest
    assert.notEqual(statement.balanceCents, 0)
    const paid = -Math.sign(statement.balanceCents) * 1000
    await post(s, '/api/payments', { tenancyId: tenancy.id, date: '2026-07-10', amountCents: paid, kind: 'settlement', designatedSettlement: `anlage:${plant.id}|2025-05` })
    const [part] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    assert.deepEqual(part?.lastHeating, { label: '2025/2026', balanceCents: statement.balanceCents, openCents: statement.balanceCents + paid })
  })
})

// #761 (Nachtrag aus der Durchsicht zu #756): Ein Mieter mit „Mieter heizt selbst“ trägt fälschlich eine Position der Anlage
// (Fehler `co2.self-supply-mixed`); die Berechnung rechnet ihn in der getrennten Heizkostenabrechnung mit. Die Aufstellung
// fragte nur `settlesHeating` und nannte diese Abrechnung nicht als ausstehend. Trifft keine Position der Anlage seine Wohnung,
// bleibt es dabei.
test('#761: Selbstversorger mit einer Position der Anlage: die getrennte Heizkostenabrechnung steht auch für ihn aus', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-07-15' }, async (s) => {
    const { tenancy } = await stock(s)
    const og = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 60, participates: true })
    const selbst = await post<Tenancy>(s, '/api/tenancies', {
      unitId: og.id, tenantName: 'Selma Selbst', persons: 1, start: '2025-01-01', end: null, prepayments: [{ from: '2025-01', monthlyCents: 10000 }],
      prepaymentOverrides: {}, baseRents: [], heatingModel: 'selfSupply', selfSupplyKind: 'central',
    })
    const json = async <T>(res: Response): Promise<T> => {
      assert.ok(res.ok, `${res.status} ${await res.clone().text()}`)
      return await res.json() as T
    }
    const { plant } = await json<{ plant: HeatingPlant }>(await send(s, 'POST', '/api/heating-plants', { energy: 'gas', method: 'service' }))
    const token = async (url: string, body: unknown) => (await json<{ token: string }>(await send(s, 'POST', url, body))).token
    const rules = { startMonth: 5, changes: [] }
    await json(await send(s, 'PUT', `/api/heating-plants/${plant.id}/period`, { rules, answers: { understood: true, token: await token(`/api/heating-plants/${plant.id}/period/preview`, { rules }) } }))
    const separate = { separate: true, month: '2025-05' }
    const preview = await json<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(await send(s, 'POST', `/api/heating-plants/${plant.id}/separate/preview`, separate))
    const steps = Object.fromEntries(preview.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, st.tenancyId === tenancy.id ? 5000 : 0]))]))
    await json(await send(s, 'PUT', `/api/heating-plants/${plant.id}/separate`, { ...separate, answers: { understood: true, steps, token: preview.token } }))
    const pending = async () => (await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')).find((i) => i.tenancyId === selbst.id)?.pending ?? assert.fail('keine Auskunft')
    // Nur eine Position der übrigen Wohnung: nichts Heizkostenbezogenes steht für den Selbstversorger aus.
    const eg = await post<CostItem>(s, '/api/costItems', { period: '2025-05', category: 'Heizung und Warmwasser', description: 'Messdienst EG', amountCents: 90000, key: 'direct', directUnitId: (await s.api<Unit[]>('/api/units')).find((u) => u.name === 'EG')?.id, heatingPlantId: plant.id, taxYear: 2026 })
    assert.ok(!(await pending()).some((p) => p.startsWith('Heizkosten')), JSON.stringify(await pending()))
    // Eine Position über alle Wohnungen: Die Berechnung rechnet ihn mit (Fehler co2.self-supply-mixed), die Aufstellung nennt sie.
    await post(s, '/api/costItems', { period: '2025-05', category: 'Heizung und Warmwasser', description: 'Wartung Kessel', amountCents: 30000, key: 'area', heatingPlantId: plant.id, taxYear: 2026 })
    const live = await s.api<Settlement>(`/api/heating-settlement/${plant.id}/2025-05`)
    assert.ok(live.statements.some((st) => st.tenancyId === selbst.id && st.totalShareCents > 0), 'die Berechnung rechnet den Selbstversorger mit')
    assert.ok((live.notices ?? []).some((n) => n.code === 'co2.self-supply-mixed'))
    assert.ok((await pending()).includes('Heizkosten 2025/2026'), JSON.stringify(await pending()))
    assert.ok(eg.id)
  })
})

// Nachzügler der Kaution (G2): Was laut Mietkonto bis zum Jahresende geschuldet ist, auch noch nicht Fälliges (Durchsicht
// W1: das Abwohnen des letzten Monats vor seinem Fälligkeitstag ist keine Überzahlung), damit das Fenster vor einer
// Verrechnung darüber hinaus warnen kann.
test('Auskunft zur Aufstellung: offen laut Mietkonto bis zum Ende, auch noch nicht Fälliges', async () => {
  await withEnv({ NKA_TEST_TODAY: '2025-03-01' }, async (s) => {
    const { tenancy } = await stock(s)
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ end: '2025-03-31' }) })
    await post(s, '/api/payments', { tenancyId: tenancy.id, date: '2025-01-02', amountCents: 95000 })
    const [info] = await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')
    // Februar und März zu je 950 €, der März am 01.03. noch nicht fällig.
    assert.equal(info?.openRentCents, 190000)
  })
})

// Nachzügler der Kaution: Eine Mietzahlung aus der Kaution ist keine „vielleicht die Kaution“.
test('Steuer: eine gebundene Zahlung steht nicht unter „Ist das die Kaution?“', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    await post(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2025-01-02', kind: 'received', amountCents: 240000 })
    await post(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2025-01-05', kind: 'applied', purpose: 'rent', amountCents: 240000 })
    const report = await s.api<TaxReport>('/api/taxreport/2025')
    assert.deepEqual(report.income.received?.possibleDeposits, [])
    // Eine gewöhnliche Mietzahlung in Höhe der Kaution steht weiter dort.
    await post(s, '/api/payments', { tenancyId: tenancy.id, date: '2025-01-06', amountCents: 240000 })
    assert.equal((await s.api<TaxReport>('/api/taxreport/2025')).income.received?.possibleDeposits.length, 1)
  } finally {
    s.stop()
  }
})

// Durchsicht zu #696: Der Auszug 2025 nennt die Verrechnung vom 10.02.2026 auf den Dezember als Zahlung nach dem 31.12.
// und kennzeichnet sie als Zahlung aus der Kaution (Vermerk des Servers, gelesen aus dem Verweis der Buchung).
test('Mietkonto-Auszug: Verrechnung aus der Kaution nach dem 31.12. steht beim Monat mit Tag und Vermerk', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await withArrears(s)
    const entry = await post<DepositEntry>(s, '/api/deposit-entries', { tenancyId: tenancy.id, date: '2026-02-10', kind: 'applied', purpose: 'rent', amountCents: 95000 })
    const view = await s.api<RentStatementView>(`/api/rentledger/2025/statement/${tenancy.id}`)
    const december = view.statement.months[11] ?? assert.fail('kein Dezember')
    assert.deepEqual(december.payments, [])
    assert.deepEqual(december.laterPayments, [{ date: '2026-02-10', cents: 95000, paymentId: entry.paymentId, fromDeposit: true }])
    const november = view.statement.months[10] ?? assert.fail('kein November')
    assert.equal(november.payments[0]?.fromDeposit, undefined)
  } finally {
    s.stop()
  }
})

// #899: Bei verpfändetem Sparbuch oder Bürgschaft legt „Als versendet markieren“ das Schreiben zur Freigabe als Eintrag
// „von Mietfuchs“ beim Mietverhältnis ab (Art `schreiben`, ohne Datei, mit Nummer, Ziel das Fenster der Kaution); Titel
// mit Einbehalt als Teilfreigabe. Abgelehnt: Barkaution, laufendes Mietverhältnis, unbekanntes Mietverhältnis.
test('Freigabe der Kaution: Vermerk legt das Schreiben als Dokument ab, nur bei Sparbuch oder Bürgschaft nach dem Ende', () => withEnv({ NKA_TEST_TODAY: '2026-01-15' }, async (s) => {
  const { tenancy } = await stock(s)
  const put = (body: Partial<Tenancy>) => s.api<Tenancy>(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify(body) })
  const release = () => send(s, 'POST', `/api/tenancies/${tenancy.id}/deposit-release`, {})
  const generated = async () => (await s.api<StoredDocument[]>(`/api/documents?tenancy=${tenancy.id}`)).filter((d) => d.generatedRef !== null)

  await put({ depositForm: 'pledged' })
  const running = await release()
  assert.equal(running.status, 409, 'Mietverhältnis läuft noch')
  assert.match(await errorFrom(running), /Ende des Mietverhältnisses/)

  await put({ end: '2025-12-31', depositForm: 'account' })
  const cash = await release()
  assert.equal(cash.status, 409, 'Barkaution')
  assert.match(await errorFrom(cash), /verpfändetem Sparbuch oder Bürgschaft/)
  assert.deepEqual(await generated(), [])

  await put({ depositForm: 'pledged' })
  const ok = await release()
  assert.equal(ok.status, 201, await ok.clone().text())
  const [doc, ...more] = await generated()
  assert.ok(doc, 'kein Eintrag')
  assert.equal(more.length, 0)
  assert.equal(doc.kind, 'schreiben')
  assert.equal(doc.title, 'Freigabe des verpfändeten Sparbuchs')
  assert.equal(doc.date, '2026-01-15')
  assert.equal(doc.file, null)
  assert.ok(doc.serial, 'mit Nummer')
  assert.match(doc.generatedRef ?? '', /^schreiben:.*#kaution$/)
  assert.match((await newest(s)).title, /^Schreiben zur Freigabe der Kaution als versendet markiert/)

  await put({ depositForm: 'guarantee', depositHoldCents: 30000, depositHoldNote: 'Nebenkosten 2025' })
  assert.equal((await release()).status, 201)
  assert.deepEqual((await generated()).map((d) => d.title).sort(), ['Bürgschaft: Begrenzung und spätere Rückgabe', 'Freigabe des verpfändeten Sparbuchs'])

  assert.equal((await send(s, 'POST', '/api/tenancies/gibt-es-nicht/deposit-release', {})).status, 404)
}))

// #899, Durchsicht K5: Der Vermerk prüft das gewählte Objekt wie jede Route unter /api/tenancies/:id (RECORD_ROUTES).
test('Freigabe der Kaution: mit einem fremden Objekt in ?property= wird nichts abgelegt', () => withEnv({ NKA_TEST_TODAY: '2026-01-15' }, async (s) => {
  const { tenancy } = await stock(s)
  await s.api<Tenancy>(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ end: '2025-12-31', depositForm: 'pledged' }) })
  const b = await post<{ id: string }>(s, '/api/properties', { name: 'Zweites Haus' })
  const res = await send(s, 'POST', `/api/tenancies/${tenancy.id}/deposit-release?property=${b.id}`, {})
  assert.equal(res.status, 409)
  assert.match(await errorFrom(res), /Zweites Haus/)
  const docs = await s.api<StoredDocument[]>(`/api/documents?tenancy=${tenancy.id}&property=objekt-1`)
  assert.deepEqual(docs.filter((d) => d.generatedRef !== null), [])
  assert.equal((await send(s, 'POST', `/api/tenancies/${tenancy.id}/deposit-release?property=objekt-1`, {})).status, 201)
}))
