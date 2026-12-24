// Zahlungen aus einer Tabelle über die Routen (#1024): Vorschau schreibt nichts, Einlesen nur mit ihrer Marke, Mieten und Kaution in
// einem Schritt des Verlaufs, und jede Zahlung ist dieselbe, die das Formular anlegte.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { jsonOf, startServer, type Server } from '../testing/api.ts'
import { dumpStock, journalOf, revert } from '../testing/revert.ts'
import type { PaymentImportDecisions, PaymentImportPreview } from '../../shared/paymentImport.ts'
import type { ImportResult } from '../../shared/tableImport.ts'
import type { DepositEntry, Payment, Property, Tenancy, Unit } from '../../shared/types.ts'

const post = <T>(s: Server, path: string, body: unknown) => s.api<T>(path, { method: 'POST', body: JSON.stringify(body) })
const send = (s: Server, path: string, csv: string, decisions?: PaymentImportDecisions, token?: string) => {
  const fd = new FormData()
  fd.append('table', new Blob([csv], { type: 'text/csv' }), 'zahlungen.csv')
  if (decisions) fd.append('decisions', JSON.stringify(decisions))
  if (token !== undefined) fd.append('token', token)
  return fetch(`${s.base}/api/import/payments${path}`, { method: 'POST', body: fd })
}
const planOf = async (s: Server, csv: string, query = '', decisions?: PaymentImportDecisions) => {
  const res = await send(s, `/plan${query}`, csv, decisions)
  assert.equal(res.status, 200, await res.clone().text())
  return jsonOf<PaymentImportPreview>(res)
}
const importIt = async (s: Server, csv: string, query = '') => {
  const res = await send(s, query, csv, undefined, (await planOf(s, csv, query)).token)
  assert.equal(res.status, 200, await res.clone().text())
  return jsonOf<ImportResult>(res)
}
const withServer = async (run: (s: Server) => Promise<void>) => { const s = await startServer(); try { await run(s) } finally { s.stop() } }
const tenant = async (s: Server, tenantName: string, query = '') => {
  const unit = await post<Unit>(s, `/api/units${query}`, { name: `Wohnung ${tenantName}`, areaM2: 60, participates: true })
  return post<Tenancy>(s, `/api/tenancies${query}`, { unitId: unit.id, tenantName, start: '2020-01-01', end: null, persons: 1, prepayments: [{ from: '2020-01', monthlyCents: 10000 }] })
}
const HEAD = 'Datum;Mieter;Betrag;Zahlungsart;Für Monat;Verwendungszweck\r\n'

test('#1024 Zahlungen: Vorschau schreibt nichts, ein Schritt mit Rückgängig, zweimal nichts Neues, Gründe in der Meldung', () => withServer(async (s) => {
  const t = await tenant(s, 'Erika Muster')
  const csv = `${HEAD}03.01.2025;Erika Muster;850;Miete;01/2025;Miete Januar\r\n01.02.2025;Erika Muster;-1.500,00;Kaution;;Rückzahlung\r\n02.01.2020;Erika Muster;1.500,00;Kaution;;\r\n15.03.2025;Erika Muster;-42,30;Abrechnung;;Guthaben\r\n32.03.2025;Erika Muster;850;Miete;;\r\n03.03.2025;Erika Muster;850;Miete;12/2019;\r\n`
  const before = await dumpStock(s.dataDir)
  const preview = await planOf(s, csv)
  assert.deepEqual([preview.ready, preview.summary.create, preview.summary.rejected, 'payments' in preview, 'deposits' in preview], [true, 4, 2, false, false])
  assert.deepEqual(await dumpStock(s.dataDir), before)
  assert.equal((await send(s, '', csv)).status, 400, 'ohne Marke')
  const stale = await send(s, '', csv, undefined, 'x')
  assert.equal(stale.status, 409)
  assert.equal((await jsonOf<{ preview: PaymentImportPreview }>(stale)).preview.token, preview.token)
  const steps = (await journalOf(s)).length
  const done = await importIt(s, csv)
  assert.match(done.sentence, /^4 Zahlungen aus einer Tabelle eingelesen: eine Miete, 2 Kautionsbuchungen und eine Zahlung/)
  assert.match(done.rejected ?? '', /^2 Zeilen lassen sich nicht einlesen\. Zeile 6: Das Datum „32\.03\.2025“ .*Zeile 7: Der Monat laut Verwendungszweck liegt außerhalb/)
  const [rent] = await s.api<Payment[]>('/api/payments')
  const typed = await post<Payment>(s, '/api/payments', { tenancyId: t.id, date: '2025-01-03', amountCents: 85000, kind: 'rent', designatedMonth: '2025-01', note: 'Miete Januar' })
  assert.deepEqual({ ...rent, id: '' }, { ...typed, id: '' })
  await s.api(`/api/payments/${typed.id}`, { method: 'DELETE' })
  assert.deepEqual((await s.api<DepositEntry[]>('/api/deposit-entries')).map((d) => [d.kind, d.amountCents]).sort(), [['received', 150000], ['refunded', 150000]])
  const again = await planOf(s, csv)
  assert.deepEqual([again.rows.map((r) => r.kind), again.ready], [['known', 'known', 'known', 'known', 'rejected', 'rejected'], false])
  const journal = await journalOf(s)
  assert.equal(journal.length, steps + 3)
  const [step] = journal.filter((j) => /^4 Zahlungen aus einer Tabelle/.test(j.description))
  await revert(s, step!.id)
  assert.deepEqual([await s.api<Payment[]>('/api/payments'), await s.api<DepositEntry[]>('/api/deposit-entries')], [[], []])
  assert.match(await (await fetch(`${s.base}/api/import/payments/template`)).text(), /Verwendungszweck/)
}))

test('#1024 Zahlungen: das Objekt kommt aus der Auswahl; anderes Programm und gleicher Name im anderen Haus fragen', () => withServer(async (s) => {
  const [home] = await s.api<Property[]>('/api/properties')
  const own = `?property=${home!.id}`
  await tenant(s, 'Erika Muster', own)
  const second = await post<Property>(s, '/api/properties', { name: 'Hauptstr. 1' })
  const query = `?property=${second.id}`
  assert.match((await planOf(s, `${HEAD}03.01.2025;Erika Muster;850;Miete;;\r\n`, query)).problem ?? '', /noch kein Mietverhältnis/)
  await tenant(s, 'Erika Muster', query)
  assert.equal((await planOf(s, `${HEAD}03.01.2025;Erika Muster;850;Miete;;\r\n`, query)).questions[0]?.field, 'tenancy')
  await importIt(s, 'Objekt;Datum;Mieter;Betrag;Zahlungsart\r\nHauptstr. 1;03.01.2025;Erika Muster;850;Miete\r\n', query)
  assert.deepEqual([(await s.api<Payment[]>(`/api/payments${query}`)).length, (await s.api<Payment[]>(`/api/payments${own}`)).length], [1, 0])
  const { rentElsewhereFrom } = await s.api<Property>(`/api/properties/${second.id}`, { method: 'PUT', body: JSON.stringify({ rentElsewhere: true, confirmRentElsewhere: true }) })
  const p = await planOf(s, `Objekt;Datum;Mieter;Betrag;Zahlungsart;Für Monat\r\nHauptstr. 1;03.07.2025;Erika Muster;850;Miete;${rentElsewhereFrom}\r\n`, query)
  assert.deepEqual([p.rows[0]?.kind, p.rows[0]?.notes.length], ['doubt', 1])
  assert.match(p.rows[0]!.notes[0]!, /anderen Programm/)
}))

test('#1024 geteilt gebuchter Umsatz aus einem wirklich eingelesenen Kontoauszug wird erkannt, ein offener genannt', () => withServer(async (s) => {
  const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
  const t = await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Mieter EG', persons: 1, start: '2025-01-01', end: null, iban: 'DE02120300000000202051', prepayments: [{ from: '2025-01', monthlyCents: 15000 }], baseRents: [{ from: '2025-01', monthlyCents: 70000 }] })
  const file = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'camt', 'kontoauszug-juni.xml'))
  const bank = async (url: string, fields: Record<string, string>) => {
    const fd = new FormData()
    fd.append('statement', new Blob([file]), 'juni.xml')
    for (const [k, v] of Object.entries(fields)) fd.append(k, v)
    const res = await fetch(`${s.base}${url}`, { method: 'POST', body: fd })
    assert.equal(res.status, 200, await res.clone().text())
    return jsonOf<{ token: string }>(res)
  }
  const decisions = JSON.stringify([{ type: 'account', iban: 'DE89370400440532013000', accept: true }])
  await bank('/api/bank/import', { decisions, token: (await bank('/api/bank/import/plan', { decisions })).token })
  const [tx] = (await s.api<{ id: string; bookingDate: string; amountCents: number }[]>('/api/bank/transactions?state=open')).filter((x) => x.amountCents === 85000)
  assert.ok(tx)
  const [y, m, d] = tx.bookingDate.split('-')
  const csv = `${HEAD}${d}.${m}.${y};Mieter EG;850;Miete;;\r\n`
  const open = await planOf(s, csv)
  assert.deepEqual([open.rows[0]?.kind, /wartet im Kontoauszug/.test(open.rows[0]?.notes.join() ?? '')], ['new', true])
  const links = [{ transactionId: tx.id, parts: [
    { tenancyId: t.id, amountCents: 70000, target: { type: 'newPayment', kind: 'rent' } },
    { tenancyId: t.id, amountCents: 15000, target: { type: 'deposit', kind: 'received' } },
  ] }]
  const { token } = await post<{ token: string }>(s, '/api/bank/links/plan', { decisions: links })
  await post(s, '/api/bank/links', { decisions: links, token })
  const booked = await planOf(s, csv)
  assert.deepEqual([booked.rows[0]?.kind, booked.ready], ['similar', false])
  assert.match(booked.rows[0]?.notes[0] ?? '', /Kaution .*aus dem Kontoauszug/)
}))

test('#1024 1.000 Zahlungen in vertretbarer Zeit', () => withServer(async (s) => {
  await tenant(s, 'Erika Muster')
  const csv = `${HEAD}${Array.from({ length: 1000 }, (_, i) => `${String(1 + (i % 28)).padStart(2, '0')}.0${1 + (i % 9)}.${2021 + (i % 4)};Erika Muster;${i + 1},00;Miete;;`).join('\r\n')}\r\n`
  const start = performance.now()
  assert.equal((await importIt(s, csv)).created, 1000)
  assert.ok(performance.now() - start < 30_000, `${Math.round(performance.now() - start)} ms`)
}))
