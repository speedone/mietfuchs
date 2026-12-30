// Kontoumsätze zuordnen und buchen (#188, Teil 2) über die Routen: Vorschlag, Buchen mit Marke, Lösen, Mietkonto und
// Steuer wie bei Handeingabe, Wächter an verknüpften Zahlungen, Verlauf und Rücksprung. Auszüge erfunden
// (fixtures/camt/kontoauszug-juni.xml, -juli.xml).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import type { DepositEntry, Payment, RentLedger, RentLedgerRow, RentStatementView, TaxReport, Tenancy, Unit } from '../../shared/types.ts'
import { eq } from 'drizzle-orm'
import { bankDays, bankTransactions } from '../src/db/schema.ts'
import { besideServer, errorFrom, restore, startServer, withEnv, type Server } from '../testing/api.ts'
import { journalOf, newest, revert } from '../testing/revert.ts'

const OWN = 'DE89370400440532013000'
const TENANT = 'DE02120300000000202051'
const fixture = (name: string) => fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'camt', name))

type Target = { type: 'newPayment'; kind: 'rent' | 'settlement'; designatedMonth?: string; designatedSettlement?: string } | { type: 'existingPayment'; paymentId: string } | { type: 'deposit'; kind: 'received' | 'refunded' }
type Suggestion = { tenancyId: string; target: Target; light: 'green' | 'yellow'; reason: string; parts?: { amountCents: number; target: Target; tenancyId?: string }[] }
type NoSuggestion = { reason: 'noIban' } | { reason: 'unknownIban' } | { reason: 'ambiguous' | 'unreadableStart'; tenancyIds: string[] }
type TxView = { noSuggestion?: NoSuggestion; id: string; bookingDate: string; amountCents: number; purpose: string; openCents: number; suggestion: Suggestion | null; links: { id: string; paymentId: string | null; depositEntryId: string | null; created: boolean }[] }
type LinkPreview = { problems: { transactionId: string; message: string }[]; sentence: string; token: string }

async function withServer(work: (s: Server) => Promise<void>): Promise<void> {
  const s = await startServer()
  try {
    await work(s)
  } finally {
    s.child.kill()
    await new Promise((resolve) => s.child.once('exit', resolve))
    fs.rmSync(s.dataDir, { recursive: true, force: true })
  }
}

const json = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

async function tenancy(s: Server, name = 'EG', iban: string | null = TENANT, over: Record<string, unknown> = {}): Promise<Tenancy> {
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name, areaM2: 80, participates: true }) })
  return s.api<Tenancy>('/api/tenancies', {
    method: 'POST',
    body: JSON.stringify({ unitId: unit.id, tenantName: `Mieter ${name}`, persons: 1, start: '2025-01-01', end: null, ...(iban ? { iban } : {}),
      prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }], ...over }),
  })
}

async function importFile(s: Server, file: Buffer, name: string): Promise<void> {
  const form = (fields: Record<string, string>) => {
    const fd = new FormData()
    fd.append('statement', new Blob([file]), name)
    for (const [k, v] of Object.entries(fields)) fd.append(k, v)
    return fd
  }
  const decisions = JSON.stringify([{ type: 'account', iban: OWN, accept: true }])
  const preview = await (await fetch(`${s.base}/api/bank/import/plan`, { method: 'POST', body: form({ decisions }) })).json() as { token: string; ready: boolean }
  assert.equal(preview.ready, true)
  const res = await fetch(`${s.base}/api/bank/import`, { method: 'POST', body: form({ decisions, token: preview.token }) })
  assert.equal(res.status, 200, await res.clone().text())
}
// Wie importFile, aber das Konto gilt von Anfang an als reines Mietkonto: Alles wird gespeichert, auch ohne bekanntes Mietverhältnis.
async function importRental(s: Server, file: Buffer, name: string): Promise<void> {
  const fd = (fields: Record<string, string>) => {
    const f = new FormData()
    f.append('statement', new Blob([file]), name)
    for (const [k, v] of Object.entries(fields)) f.append(k, v)
    return f
  }
  const decisions = JSON.stringify([{ type: 'account', iban: OWN, accept: true, rental: true }])
  const preview = await (await fetch(`${s.base}/api/bank/import/plan`, { method: 'POST', body: fd({ decisions }) })).json() as { token: string; ready: boolean }
  assert.equal(preview.ready, true)
  const res = await fetch(`${s.base}/api/bank/import`, { method: 'POST', body: fd({ decisions, token: preview.token }) })
  assert.equal(res.status, 200, await res.clone().text())
}
const importJune = (s: Server) => importFile(s, fixture('kontoauszug-juni.xml'), 'juni.xml')

const transactions = (s: Server, state: 'open' | 'done' = 'open') => s.api<TxView[]>(`/api/bank/transactions?state=${state}`)

// Je Umsatz der Vorschlag als Entscheidung, wie „alle grünen übernehmen“.
const asSuggested = (txs: readonly TxView[]) => txs.map((t) => {
  const sg = t.suggestion ?? assert.fail(`kein Vorschlag für ${t.purpose}`)
  return { transactionId: t.id, parts: [{ tenancyId: sg.tenancyId, amountCents: t.openCents, target: sg.target }] }
})

async function planLinks(s: Server, decisions: unknown): Promise<LinkPreview> {
  const res = await json(s, 'POST', '/api/bank/links/plan', { decisions })
  assert.equal(res.status, 200, await res.clone().text())
  return res.json() as Promise<LinkPreview>
}
const bookRaw = (s: Server, decisions: unknown, token: string) => json(s, 'POST', '/api/bank/links', { decisions, token })
async function book(s: Server, decisions: unknown): Promise<{ ok: boolean; sentence: string }> {
  const res = await bookRaw(s, decisions, (await planLinks(s, decisions)).token)
  assert.equal(res.status, 200, await res.clone().text())
  return res.json() as Promise<{ ok: boolean; sentence: string }>
}

const payments = (s: Server) => s.api<(Payment & { fromBank?: true })[]>('/api/payments')
// Listen von Kennungen (`paymentIds` eines Monats, #1004) zählen nur mit ihrer Länge: Die Zahlungen beider Wege haben
// verschiedene Kennungen, aber gleich viele tilgen jeden Monat.
const withoutIds = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, x: unknown) => (k === 'id' || k === 'tenancyId' || k === 'paymentId' || k.endsWith('Id') ? undefined : k.endsWith('Ids') && Array.isArray(x) ? x.length : x)))

// #693: „Miete Juni Whg EG“ nennt den Monat. Er ändert hier nichts an der Tilgung (die erste Zahlung des Objekts, nichts
// davor offen), deshalb bleibt der Vorschlag grün und ohne Monat.
test('Zuordnen: Vorschlag grün, gebucht wie von Hand erfasst; Mietkonto und Steuer gleich', async () => {
  let ledgerA: RentLedger | null = null
  let taxA: TaxReport | null = null
  await withServer(async (s) => {
    await tenancy(s)
    await importJune(s)
    const open = await transactions(s)
    assert.deepEqual(open.map((t) => [t.bookingDate, t.openCents, t.suggestion?.light]), [['2025-06-02', 85000, 'green'], ['2025-06-03', 85000, 'green']])
    assert.deepEqual(open.map((t) => t.suggestion?.target), [{ type: 'newPayment', kind: 'rent' }, { type: 'newPayment', kind: 'rent' }])
    assert.deepEqual(await book(s, asSuggested(open)), { ok: true, sentence: '2 Zahlungen gebucht.' })
    assert.deepEqual(await transactions(s), [])
    assert.equal((await transactions(s, 'done')).length, 2)
    const list = await payments(s)
    assert.deepEqual(list.map((p) => [p.date, p.amountCents, p.note, p.designatedMonth, p.fromBank]), [['2025-06-02', 85000, 'Miete Juni Whg EG', undefined, true], ['2025-06-03', 85000, 'Nachzahlung Miete Juni', undefined, true]])
    assert.equal((await newest(s)).description, '2 Umsätze aus dem Kontoauszug gebucht')
    ledgerA = await s.api<RentLedger>('/api/rentledger/2025')
    taxA = await s.api<TaxReport>('/api/taxreport/2025')
  })
  await withServer(async (s) => {
    const t = await tenancy(s)
    for (const [date, note] of [['2025-06-02', 'Miete Juni Whg EG'], ['2025-06-03', 'Nachzahlung Miete Juni']]) {
      await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date, amountCents: 85000, note }) })
    }
    assert.deepStrictEqual(withoutIds(await s.api<RentLedger>('/api/rentledger/2025')), withoutIds(ledgerA))
    assert.deepStrictEqual(withoutIds(await s.api<TaxReport>('/api/taxreport/2025')), withoutIds(taxA))
  })
})

test('Zuordnen: eine schon erfasste Zahlung wird verknüpft, nicht doppelt gebucht', () => withServer(async (s) => {
  const t = await tenancy(s)
  const hand = await s.api<Payment>('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2025-06-01', amountCents: 85000 }) })
  await importJune(s)
  const [first] = await transactions(s)
  assert.deepEqual(first?.suggestion?.target, { type: 'existingPayment', paymentId: hand.id })
  assert.equal((await book(s, asSuggested(first ? [first] : []))).sentence, '1 Umsatz mit erfasster Zahlung verknüpft.')
  assert.equal((await payments(s)).length, 1)
  assert.equal((await transactions(s)).length, 1)
}))

test('Zuordnen: Rücklastschrift ist eine negative Mietzahlung; das Mietkonto ist um sie wieder offen', () => withServer(async (s) => {
  await tenancy(s)
  await importJune(s)
  await book(s, asSuggested(await transactions(s)))
  const before = await s.api<RentLedger>('/api/rentledger/2025')
  await importFile(s, fixture('kontoauszug-juli.xml'), 'juli.xml')
  const [reversal] = await transactions(s)
  assert.equal(reversal?.amountCents, -85000)
  assert.deepEqual(reversal?.suggestion?.target, { type: 'newPayment', kind: 'rent' })
  await book(s, asSuggested(reversal ? [reversal] : []))
  const after = await s.api<RentLedger>('/api/rentledger/2025')
  assert.equal(after.rows[0]?.closingBalanceCents, (before.rows[0]?.closingBalanceCents ?? 0) - 85000)
}))

test('Zuordnen: eine Kaution wird Kautionsbuchung, keine Zahlung', () => withServer(async (s) => {
  const t = await tenancy(s)
  await importJune(s)
  const [first] = await transactions(s)
  assert.ok(first)
  await book(s, [{ transactionId: first.id, parts: [{ tenancyId: t.id, amountCents: 85000, target: { type: 'deposit', kind: 'received' } }] }])
  assert.deepEqual(await payments(s), [])
  const entries = await s.api<DepositEntry[]>('/api/deposit-entries')
  assert.deepEqual(entries.map((e) => [e.kind, e.amountCents, e.date]), [['received', 85000, '2025-06-02']])
}))

test('Zuordnen: aufteilen auf zwei Wohnungen; ein Cent zu viel ist 400', () => withServer(async (s) => {
  const a = await tenancy(s)
  const b = await tenancy(s, 'OG', null)
  await importJune(s)
  const [first] = await transactions(s)
  assert.ok(first)
  const split = (cents: number) => [{ transactionId: first.id, parts: [
    { tenancyId: a.id, amountCents: 50000, target: { type: 'newPayment', kind: 'rent' } },
    { tenancyId: b.id, amountCents: cents, target: { type: 'newPayment', kind: 'rent' } },
  ] }]
  const tooMuch = await planLinks(s, split(35001))
  assert.deepEqual(tooMuch.problems.map((p) => p.message), ['Die Teile ergeben mehr als den Umsatz (850,01 € statt 850,00 €).'])
  const refused = await bookRaw(s, split(35001), tooMuch.token)
  assert.equal(refused.status, 400)
  assert.equal(await errorFrom(refused), 'Die Teile ergeben mehr als den Umsatz (850,01 € statt 850,00 €).')
  await book(s, split(35000))
  assert.deepEqual((await payments(s)).map((p) => [p.tenancyId, p.amountCents]).sort(), [[a.id, 50000], [b.id, 35000]].sort())
}))

test('Zuordnen: veraltete Marke ergibt 409, nichts wird gebucht', () => withServer(async (s) => {
  await tenancy(s)
  await importJune(s)
  const decisions = asSuggested(await transactions(s))
  const stale = await planLinks(s, decisions)
  await book(s, decisions)
  const res = await bookRaw(s, decisions, stale.token)
  assert.equal(res.status, 409)
  assert.equal((await payments(s)).length, 2)
}))

const OWN_PAYMENT = 'Diese Zahlung stand schon im Mietkonto, als Sie den Umsatz mit ihr verknüpft haben. Löschen Sie sie bitte im Mietkonto unter „Zahlungen“.'
test('Zuordnen: Lösen behält die Zahlung oder löscht sie; eine selbst erfasste wird nicht gelöscht', () => withServer(async (s) => {
  const t = await tenancy(s)
  const hand = await s.api<Payment>('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2025-06-01', amountCents: 85000 }) })
  await importJune(s)
  await book(s, asSuggested(await transactions(s)))
  const done = await transactions(s, 'done')
  const linkOf = (paymentId: string) => done.flatMap((d) => d.links).find((l) => l.paymentId === paymentId) ?? assert.fail('kein Link')
  const own = linkOf(hand.id)
  const refused = await json(s, 'DELETE', `/api/bank/links/${own.id}?payment=delete`)
  assert.equal(refused.status, 400)
  assert.equal(await errorFrom(refused), OWN_PAYMENT)
  assert.equal((await json(s, 'DELETE', `/api/bank/links/${own.id}`)).status, 200)
  assert.equal((await newest(s)).description, 'Zuordnung gelöst')
  assert.equal((await payments(s)).length, 2, 'mit keep bleibt die Zahlung')
  const created = done.flatMap((d) => d.links).find((l) => l.paymentId !== hand.id) ?? assert.fail('kein Link')
  assert.equal((await json(s, 'DELETE', `/api/bank/links/${created.id}?payment=delete`)).status, 200)
  assert.deepEqual((await payments(s)).map((p) => p.id), [hand.id])
  assert.equal((await transactions(s)).length, 2, 'beide Umsätze wieder offen')
  assert.equal((await json(s, 'DELETE', `/api/bank/links/${created.id}`)).status, 404)
}))

test('Zuordnen: eine im Mietkonto gelöschte Zahlung öffnet den Umsatz mit seinem Vorschlag', () => withServer(async (s) => {
  await tenancy(s)
  await importJune(s)
  await book(s, asSuggested(await transactions(s)))
  const [p] = await payments(s)
  assert.equal((await json(s, 'DELETE', `/api/payments/${p?.id}`)).status, 200)
  const open = await transactions(s)
  assert.equal(open.length, 1)
  assert.deepEqual([open[0]?.purpose, open[0]?.suggestion?.light], ['Miete Juni Whg EG', 'green'])
}))

test('Zuordnen: eine verknüpfte Zahlung ändert weder Betrag noch Datum noch Mietverhältnis, die Notiz schon (#764)', () => withServer(async (s) => {
  await tenancy(s)
  const other = await tenancy(s, 'OG', null)
  await importJune(s)
  await book(s, asSuggested(await transactions(s)))
  const [p] = await payments(s)
  assert.ok(p)
  const refusal = 'Diese Zahlung ist einem Kontoumsatz über 850,00 € zugeordnet. Lösen Sie zuerst die Zuordnung im Mietkonto im Reiter „Kontoauszug“.'
  for (const change of [{ amountCents: 70000 }, { amountCents: 90000 }, { date: '2025-06-20' }, { tenancyId: other.id }]) {
    const refused = await json(s, 'PUT', `/api/payments/${p.id}`, { ...p, ...change })
    assert.equal(refused.status, 409, JSON.stringify(change))
    assert.equal(await errorFrom(refused), refusal)
  }
  const noted = await json(s, 'PUT', `/api/payments/${p.id}`, { ...p, note: 'Dauerauftrag' })
  assert.equal(noted.status, 200, await noted.clone().text())
  const now = (await payments(s)).find((x) => x.id === p.id)
  assert.deepEqual([now?.amountCents, now?.date, now?.note], [p.amountCents, p.date, 'Dauerauftrag'])
}))

test('Zuordnen: beiseitelegen und zurückholen', () => withServer(async (s) => {
  await tenancy(s)
  await importJune(s)
  const [first] = await transactions(s)
  assert.ok(first)
  assert.equal((await book(s, [{ transactionId: first.id, setAside: 'other' }])).sentence, '1 beiseitegelegt.')
  assert.equal((await transactions(s)).length, 1)
  const back = await json(s, 'PUT', `/api/bank/transactions/${first.id}`, { setAside: null })
  assert.equal(back.status, 200)
  assert.equal((await newest(s)).description, 'Umsatz zurückgeholt')
  assert.equal((await transactions(s)).length, 2)
}))

test('Zuordnen: ein Eintrag im Verlauf je Buchungslauf; der Rücksprung nimmt Zahlungen, Kautionsbuchungen und Links gemeinsam zurück', () => withServer(async (s) => {
  const t = await tenancy(s)
  await importJune(s)
  const [a, b] = await transactions(s)
  assert.ok(a && b)
  const groups = (await journalOf(s)).length
  await book(s, [
    { transactionId: a.id, parts: [{ tenancyId: t.id, amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } }] },
    { transactionId: b.id, parts: [{ tenancyId: t.id, amountCents: 85000, target: { type: 'deposit', kind: 'received' } }] },
  ])
  assert.equal((await journalOf(s)).length, groups + 1)
  await revert(s, (await newest(s)).id)
  assert.deepEqual(await payments(s), [])
  assert.deepEqual(await s.api<DepositEntry[]>('/api/deposit-entries'), [])
  assert.equal((await transactions(s)).length, 2)
}))

// ---------- Befunde der Durchsicht (Teil 2) ----------

test('Durchsicht C1: eine Verrechnung aus der Kaution ist keine erfasste Zahlung für den Umsatz', () => withServer(async (s) => {
  const t = await tenancy(s)
  await s.api('/api/deposit-entries', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2025-01-05', kind: 'received', amountCents: 170000 }) })
  await s.api('/api/deposit-entries', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2025-06-01', kind: 'applied', purpose: 'rent', amountCents: 85000 }) })
  const bound = (await payments(s))[0] ?? assert.fail('keine gebundene Zahlung')
  await importJune(s)
  const open = await transactions(s)
  assert.ok(open.every((t) => t.suggestion?.target.type !== 'existingPayment'), JSON.stringify(open.map((o) => o.suggestion)))
  const first = open[0] ?? assert.fail('kein Umsatz')
  const p = await planLinks(s, [{ transactionId: first.id, parts: [{ tenancyId: t.id, amountCents: 85000, target: { type: 'existingPayment', paymentId: bound.id } }] }])
  assert.equal(p.problems.length, 1)
}))

// #1013, Durchsicht M2: Eine Buchung der Aufrechnung im Anschreiben ist kein Geldeingang (wie die Verrechnung der Kaution, C1).
test('#1013 M2: eine Buchung der Aufrechnung ist keine erfasste Zahlung für den Umsatz, weder im Vorschlag noch von Hand', () => withEnv({ NKA_TEST_TODAY: '2025-06-05' }, async (s) => {
  // Seit 2024, 850 € Grundmiete; 2024 ergibt 900 € Guthaben, der Mai 2025 ist offen und wird am 02.06. aufgerechnet.
  const t = await tenancy(s, 'EG', TENANT, { start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 15000 }], baseRents: [{ from: '2024-01', monthlyCents: 85000 }] })
  for (let m = 1; m <= 4; m++) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: `2025-0${m}-02`, amountCents: 100000 }) })
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2024-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 90000, key: 'area' }) })
  assert.equal((await json(s, 'PUT', `/api/settlement/2024/letters/${t.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
  assert.equal((await json(s, 'POST', '/api/settlement/2024/close', { sentAt: '2025-06-02' })).status, 201)
  const bound = (await s.api<(Payment & { fromOffset?: true })[]>('/api/payments')).find((p) => p.fromOffset === true && p.kind === 'rent') ?? assert.fail('keine Aufrechnung gebucht')
  assert.equal(bound.amountCents, 85000)
  await importJune(s)
  const open = await transactions(s)
  assert.ok(open.every((o) => !(o.suggestion?.target.type === 'existingPayment' && o.suggestion.target.paymentId === bound.id)), JSON.stringify(open.map((o) => o.suggestion)))
  const tx = open.find((o) => o.amountCents === 85000) ?? assert.fail('kein Umsatz über 850 €')
  const p = await planLinks(s, [{ transactionId: tx.id, parts: [{ tenancyId: t.id, amountCents: 85000, target: { type: 'existingPayment', paymentId: bound.id } }] }])
  assert.equal(p.problems.length, 1)
}))

test('Durchsicht C2: „Ist das die Kaution?“ hängt die Zuordnung auf die neue Kautionsbuchung um', () => withServer(async (s) => {
  await tenancy(s)
  await importJune(s)
  const [first] = await transactions(s)
  assert.ok(first)
  await book(s, asSuggested([first]))
  const [p] = await payments(s)
  assert.equal((await json(s, 'POST', `/api/deposit-entries/from-payment/${p?.id}`)).status, 201)
  const open = await transactions(s)
  assert.ok(!open.some((o) => o.id === first.id), 'der Umsatz bleibt erledigt')
  const done = (await transactions(s, 'done')).find((d) => d.id === first.id)
  assert.equal(done?.links.length, 1)
  assert.ok(done?.links[0]?.depositEntryId)
  assert.equal(done?.links[0]?.created, true)
}))

test('Durchsicht I1: eine verknüpfte Kautionsbuchung wechselt ihre Art nicht', () => withServer(async (s) => {
  const t = await tenancy(s)
  await s.api('/api/deposit-entries', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2025-01-05', kind: 'received', amountCents: 240000 }) })
  await importJune(s)
  await importFile(s, fixture('kontoauszug-juli.xml'), 'juli.xml')
  const open = await transactions(s)
  const inflow = open.find((o) => o.amountCents > 0) ?? assert.fail('kein Eingang')
  const outflow = open.find((o) => o.amountCents < 0) ?? assert.fail('kein Ausgang')
  await book(s, [
    { transactionId: inflow.id, parts: [{ tenancyId: t.id, amountCents: 85000, target: { type: 'deposit', kind: 'received' } }] },
    { transactionId: outflow.id, parts: [{ tenancyId: t.id, amountCents: -85000, target: { type: 'deposit', kind: 'refunded' } }] },
  ])
  const entries = await s.api<DepositEntry[]>('/api/deposit-entries')
  const refunded = entries.find((e) => e.kind === 'refunded') ?? assert.fail('keine Rückzahlung')
  const res = await json(s, 'PUT', `/api/deposit-entries/${refunded.id}`, { kind: 'applied', purpose: 'rent' })
  assert.equal(res.status, 409)
  assert.match(await errorFrom(res), /einem Kontoumsatz über 850,00 € zugeordnet/)
  assert.deepEqual(await payments(s), [], 'keine gebundene Zahlung entstanden')
  const received = entries.find((e) => e.kind === 'received' && e.date === inflow.bookingDate) ?? assert.fail('kein Eingang')
  assert.equal((await json(s, 'PUT', `/api/deposit-entries/${received.id}`, { kind: 'interest' })).status, 200, 'Eingang und Ertrag sind beide Zufluss')
}))

test('Seite: GET /api/bank/tenancies nennt alle Mietverhältnisse mit Wohnung und Objekt', () => withServer(async (s) => {
  const t = await tenancy(s)
  const list = await s.api<{ id: string; label: string }[]>('/api/bank/tenancies')
  assert.equal(list.length, 1)
  assert.equal(list[0]?.id, t.id)
  assert.equal(list[0]?.label, 'Mieter EG, EG')
}))

test('Cockpit: GET /api/bank/open-count zählt die offenen Umsätze', () => withServer(async (s) => {
  assert.deepEqual(await s.api('/api/bank/open-count'), { count: 0 })
  await tenancy(s)
  await importJune(s)
  assert.deepEqual(await s.api('/api/bank/open-count'), { count: 2 })
}))


// ---------- #308: Nachzahlung und Guthaben aus der abgeschlossenen Abrechnung am Betrag ----------
// Auszüge im Test gebaut. Der Abschluss trägt die wirkliche Uhrzeit (`closedAt`), der Server rechnet mit NKA_TEST_TODAY;
// deshalb setzt jeder Abschluss ein Versanddatum vor den Umsätzen.
const SECOND = 'DE44500105175407324931'
type Entry = { date: string; cents: number; purpose?: string; iban?: string }
const camtOf = (entries: readonly Entry[]) => {
  const first = entries[0]?.date ?? '2026-01-01'
  const ntry = entries.map((e, i) => {
    const amount = (Math.abs(e.cents) / 100).toFixed(2)
    const party = e.cents > 0
      ? `<Dbtr><Pty><Nm>Erika Beispiel</Nm></Pty></Dbtr><DbtrAcct><Id><IBAN>${e.iban ?? TENANT}</IBAN></Id></DbtrAcct>`
      : `<Cdtr><Pty><Nm>Erika Beispiel</Nm></Pty></Cdtr><CdtrAcct><Id><IBAN>${e.iban ?? TENANT}</IBAN></Id></CdtrAcct>`
    return `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>${e.cents > 0 ? 'CRDT' : 'DBIT'}</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
      <BookgDt><Dt>${e.date}</Dt></BookgDt><ValDt><Dt>${e.date}</Dt></ValDt><AcctSvcrRef>REF-${e.date}-${i}</AcctSvcrRef>
      <NtryDtls><TxDtls><RltdPties>${party}</RltdPties><RmtInf><Ustrd>${e.purpose ?? 'Ueberweisung'}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`
  }).join('\n')
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt>
  <GrpHdr><MsgId>MSG-${first}</MsgId><CreDtTm>${first}T18:00:00+01:00</CreDtTm></GrpHdr>
  <Stmt><Id>${first}</Id><CreDtTm>${first}T18:00:00+01:00</CreDtTm><Acct><Id><IBAN>${OWN}</IBAN></Id></Acct>
${ntry}
  </Stmt></BkToCstmrStmt></Document>`)
}
const importEntries = (s: Server, entries: readonly Entry[]) => importFile(s, camtOf(entries), 'auszug.xml')

// Je Monat von `from` bis `to` (je einschließlich) eine Miete von 850 € am Ersten, außer in `skip`.
async function payRent(s: Server, tenancyId: string, from: string, to: string, skip: readonly string[] = []): Promise<Payment[]> {
  const out: Payment[] = []
  for (let m = from; m <= to; m = m.endsWith('-12') ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 5)}${String(Number(m.slice(5)) + 1).padStart(2, '0')}`) {
    if (skip.includes(m)) continue
    out.push(await s.api<Payment>('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId, date: `${m}-01`, amountCents: 85000 }) }))
  }
  return out
}
// Grundsteuer des Kalenderjahrs anlegen, abschließen und das Versanddatum setzen. Mit 1.800 € Vorauszahlung im Jahr
// ergeben 2.100 € eine Nachzahlung von 300 €, 1.680 € ein Guthaben von 120 €.
async function settle(s: Server, year: number, amountCents: number, sentAt: string): Promise<void> {
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: `${year}-01`, category: 'Grundsteuer', description: `Grundsteuer ${year}`, amountCents, key: 'area' }) })
  const closed = await json(s, 'POST', `/api/settlement/${year}-01/close`, {})
  assert.equal(closed.status, 201, await closed.clone().text())
  const sent = await json(s, 'PUT', `/api/settlement/${year}-01/close`, { sentAt })
  assert.equal(sent.status, 200, await sent.clone().text())
}
const suggestions = async (s: Server) => (await transactions(s)).map((t) => [t.bookingDate, t.openCents, t.suggestion?.target, t.suggestion?.parts])
const RENT_TARGET = { type: 'newPayment', kind: 'rent' }
// #763: Der Vorschlag am Betrag bestimmt die Abrechnung 2025 des (einzigen) Objekts.
const SETTLEMENT_TARGET = { type: 'newPayment', kind: 'settlement', designatedSettlement: 'objekt:objekt-1|2025-01' }

test('#308: Nachzahlung am Betrag nur aus der abgeschlossenen Abrechnung; wieder geöffnet zählt sie nicht', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-04')
  await importEntries(s, [{ date: '2026-03-10', cents: 30000 }])
  const suggestion = async () => (await transactions(s))[0]?.suggestion
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 210000, key: 'area' }) })
  assert.deepEqual((await suggestion())?.target, RENT_TARGET, 'nur Live-Berechnung')

  assert.equal((await json(s, 'POST', '/api/settlement/2025-01/close', {})).status, 201)
  assert.deepEqual((await suggestion())?.target, RENT_TARGET, 'abgeschlossen erst nach dem Umsatz, ohne Versanddatum (Durchsicht PR #654, 1)')
  assert.equal((await json(s, 'PUT', '/api/settlement/2025-01/close', { sentAt: '2026-02-20' })).status, 200)
  const closed = await suggestion()
  assert.deepEqual([closed?.target, closed?.light, closed?.reason], [SETTLEMENT_TARGET, 'yellow', 'Betrag wie die offene Nachzahlung aus der Abrechnung 2025; das Mietkonto ist sonst ausgeglichen'])

  assert.equal((await json(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
  assert.deepEqual((await suggestion())?.target, RENT_TARGET, 'wieder geöffnet')

  assert.equal((await json(s, 'POST', '/api/settlement/2025-01/close', {})).status, 201)
  assert.equal((await json(s, 'PUT', '/api/settlement/2025-01/close', { sentAt: '2026-02-20' })).status, 200)
  await book(s, asSuggested(await transactions(s)))
  assert.deepEqual((await payments(s)).filter((p) => p.kind === 'settlement').map((p) => [p.date, p.amountCents]), [['2026-03-10', 30000]])
}))

// Durchsicht PR #654, 2: Der erste passende Umsatz in Datumsfolge nimmt die Nachzahlung, wie eine erfasste Zahlung.
test('#308 Durchsicht: zwei Umsätze in Höhe derselben Nachzahlung, nur der erste bekommt den Vorschlag', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-04')
  await settle(s, 2025, 210000, '2026-02-20')
  await importEntries(s, [{ date: '2026-03-10', cents: 30000 }, { date: '2026-03-12', cents: 30000 }])
  assert.deepEqual((await suggestions(s)).map(([d, , target]) => [d, target]), [['2026-03-10', SETTLEMENT_TARGET], ['2026-03-12', RENT_TARGET]])
}))

// (a) Miete + Nachzahlung in einer Überweisung, der Buchungsmonat schon im Rückstand; gebucht werden beide Teile.
test('#308 Durchsicht: Miete und Nachzahlung in einer Überweisung, Buchungsmonat überfällig', () => withEnv({ NKA_TEST_TODAY: '2026-03-25' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-02')
  await settle(s, 2025, 210000, '2026-02-20')
  await importEntries(s, [{ date: '2026-03-03', cents: 115000 }])
  const [row] = await transactions(s)
  const sg = row?.suggestion ?? assert.fail('kein Vorschlag')
  assert.deepEqual([sg.light, sg.parts], ['yellow', [{ amountCents: 85000, target: RENT_TARGET }, { amountCents: 30000, target: SETTLEMENT_TARGET }]])
  await book(s, [{ transactionId: row.id, parts: (sg.parts ?? []).map((p) => ({ tenancyId: sg.tenancyId, ...p })) }])
  assert.deepEqual((await payments(s)).filter((p) => p.date === '2026-03-03').map((p) => [p.kind, p.amountCents]), [['rent', 85000], ['settlement', 30000]])
  const ledger = await s.api<RentLedger>('/api/rentledger/2026')
  assert.equal(ledger.rows[0]?.months[2]?.status, 'paid', 'März bezahlt')
}))

// (b) Die erteilte Abrechnung rechnet die Vorauszahlung Dezember an, die nie gezahlt wurde: kein Vorschlag.
test('#308 Durchsicht: unbezahlte, angerechnete Vorauszahlung: kein Vorschlag', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-04', ['2025-12'])
  await settle(s, 2025, 210000, '2026-02-20')
  await importEntries(s, [{ date: '2026-03-10', cents: 30000 }])
  assert.deepEqual((await suggestions(s))[0]?.[2], RENT_TARGET)
}))

// (c) Umsatz im Vorjahr, heute im Folgejahr: Ob das Mietkonto ausgeglichen ist, sagt die Ansicht des laufenden Jahres.
test('#308 Durchsicht: Buchung im Vorjahr, Rückstand im laufenden Jahr zählt', () => withEnv({ NKA_TEST_TODAY: '2027-02-15' }, async (s) => {
  const t = await tenancy(s)
  const paid = await payRent(s, t.id, '2025-01', '2027-02')
  await settle(s, 2025, 210000, '2026-02-20')
  await importEntries(s, [{ date: '2026-03-10', cents: 30000 }])
  assert.deepEqual((await suggestions(s))[0]?.[2], SETTLEMENT_TARGET, 'alles bezahlt')
  const january = paid.find((p) => p.date === '2027-01-01') ?? assert.fail('keine Januarmiete')
  assert.equal((await json(s, 'DELETE', `/api/payments/${january.id}`)).status, 200)
  assert.deepEqual((await suggestions(s))[0]?.[2], RENT_TARGET, 'Rückstand 2027')
}))

// (d) Ausgezogen: ohne Rückstand ausgeglichen, mit Übertrag (`carriedOnly`) nicht.
test('#308 Durchsicht: Ausgezogener ohne und mit Rückstand', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { end: '2025-12-31' })
  const paid = await payRent(s, t.id, '2025-01', '2025-12')
  await settle(s, 2025, 210000, '2026-02-20')
  await importEntries(s, [{ date: '2026-03-10', cents: 30000 }])
  assert.deepEqual((await suggestions(s))[0]?.[2], SETTLEMENT_TARGET, 'nichts offen')
  const december = paid.find((p) => p.date === '2025-12-01') ?? assert.fail('keine Dezembermiete')
  assert.equal((await json(s, 'DELETE', `/api/payments/${december.id}`)).status, 200)
  assert.deepEqual((await suggestions(s))[0]?.[2], RENT_TARGET, 'Übertrag aus 2025')
}))

// Durchsicht PR #654, 4: Endete das Mietverhältnis vor dem Beginn der Erfassung, weiß das Mietkonto nichts über es; das
// ist nicht „ausgeglichen“.
test('#308 Durchsicht: Mietverhältnis vor dem Beginn der Erfassung: unbekannt, kein Vorschlag', () => withEnv({ NKA_TEST_TODAY: '2025-04-15' }, async (s) => {
  await tenancy(s, 'EG', TENANT, { start: '2024-01-01', end: '2024-12-31', baseRents: [{ from: '2024-01', monthlyCents: 70000 }], prepayments: [{ from: '2024-01', monthlyCents: 15000 }] })
  const next = await tenancy(s, 'OG', SECOND)
  await payRent(s, next.id, '2025-01', '2025-04')
  // Zwei gleich große Wohnungen, 2024 nur EG vermietet: 4.200 € je zur Hälfte, 2.100 € gegen 1.800 €.
  await settle(s, 2024, 420000, '2025-02-20')
  await importEntries(s, [{ date: '2025-03-10', cents: 30000 }])
  assert.deepEqual((await suggestions(s))[0]?.[2], RENT_TARGET)
}))

// (f) Guthaben 2024 und Nachzahlung 2025 zugleich offen; auch die Auszahlung reserviert (Durchsicht PR #654, 2).
test('#308 Durchsicht: Guthaben und Nachzahlung zugleich offen; zwei gleiche Auszahlungen, nur die erste', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { start: '2024-01-01', baseRents: [{ from: '2024-01', monthlyCents: 70000 }], prepayments: [{ from: '2024-01', monthlyCents: 15000 }] })
  await payRent(s, t.id, '2024-01', '2026-04')
  await settle(s, 2024, 168000, '2025-02-20')
  await settle(s, 2025, 210000, '2026-02-20')
  await importEntries(s, [{ date: '2026-03-05', cents: -12000 }, { date: '2026-03-06', cents: -12000 }, { date: '2026-03-10', cents: 30000 }])
  const rows = await transactions(s)
  assert.deepEqual(rows.map((r) => [r.bookingDate, r.suggestion?.reason]), [
    ['2026-03-05', 'Betrag wie das offene Guthaben aus der Abrechnung 2024'],
    ['2026-03-06', 'Auszahlung an den Mieter, etwa ein Guthaben aus der Abrechnung'],
    ['2026-03-10', 'Betrag wie die offene Nachzahlung aus der Abrechnung 2025; das Mietkonto ist sonst ausgeglichen'],
  ])
}))

// ---------- #693: Monat laut Verwendungszweck ----------
type Month = { month: number; status: string; paidCents: number }
const monthsOf = async (s: Server, year: number, tenancyId: string): Promise<Month[]> =>
  (await s.api<RentLedger>(`/api/rentledger/${year}`)).rows.find((r) => r.tenancyId === tenancyId)?.months ?? assert.fail('keine Zeile im Mietkonto')
const paidOf = (months: readonly Month[], month: number) => months.find((m) => m.month === month)?.paidCents

test('#693: Rückstand im Januar, „Miete November“ im November: ohne Monat tilgt die Zahlung den Januar, mit bestätigtem Monat den November', () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { start: '2026-01-01', prepayments: [{ from: '2026-01', monthlyCents: 15000 }], baseRents: [{ from: '2026-01', monthlyCents: 70000 }] })
  // Im Januar kommt nur die Vorauszahlung (damit beginnt die Erfassung im Januar), 700 € Kaltmiete bleiben offen. Februar
  // bis Oktober sind mit ihrem Monat erfasst, sonst wanderte der Rückstand mit jeder Zahlung einen Monat weiter.
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-01-02', amountCents: 15000 }) })
  for (let m = 2; m <= 10; m++) {
    const month = `2026-${String(m).padStart(2, '0')}`
    await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: `${month}-01`, amountCents: 85000, designatedMonth: month }) })
  }
  await importEntries(s, [{ date: '2026-11-03', cents: 85000, purpose: 'Miete November' }])
  const [open] = await transactions(s)
  assert.deepEqual(open?.suggestion, {
    tenancyId: t.id, target: { type: 'newPayment', kind: 'rent', designatedMonth: '2026-11' }, light: 'yellow',
    reason: 'Der Verwendungszweck nennt November 2026. Bitte prüfen Sie den Monat.',
  })
  // Wie bisher, wenn der Vermieter den Monat herausnimmt: Nach der Vorauszahlung des Novembers tilgt die Zahlung die
  // offene Kaltmiete des Januars; im November bleiben 700 € offen.
  const plain = [{ transactionId: open?.id, parts: [{ tenancyId: t.id, amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } }] }]
  await book(s, plain)
  let months = await monthsOf(s, 2026, t.id)
  assert.deepEqual([paidOf(months, 1), paidOf(months, 11)], [85000, 15000])
  const [link] = (await transactions(s, 'done'))[0]?.links ?? []
  assert.equal((await json(s, 'DELETE', `/api/bank/links/${link?.id}?payment=delete`)).status, 200)
  // Mit dem bestätigten Vorschlag: November bezahlt, im Januar bleiben die 700 € offen; die Summe des Rückstands ist dieselbe.
  await book(s, asSuggested(await transactions(s)))
  months = await monthsOf(s, 2026, t.id)
  assert.deepEqual([paidOf(months, 1), paidOf(months, 11)], [15000, 85000])
  assert.deepEqual((await payments(s)).filter((p) => p.fromBank).map((p) => [p.date, p.designatedMonth, p.note]), [['2026-11-03', '2026-11', 'Miete November']])
}))

test('#693: ein Monat außerhalb des Mietverhältnisses ist schon in der Vorschau ein Problem, gebucht wird nichts', () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { start: '2026-03-01', prepayments: [{ from: '2026-03', monthlyCents: 15000 }], baseRents: [{ from: '2026-03', monthlyCents: 70000 }] })
  await importEntries(s, [{ date: '2026-11-03', cents: 85000, purpose: 'Miete' }])
  const [open] = await transactions(s)
  assert.deepEqual(open?.suggestion?.target, RENT_TARGET)
  const decisions = [{ transactionId: open?.id, parts: [{ tenancyId: t.id, amountCents: 85000, target: { type: 'newPayment', kind: 'rent', designatedMonth: '2026-02' } }] }]
  const preview = await planLinks(s, decisions)
  assert.deepEqual(preview.problems.map((p) => p.message), ['Der Monat laut Verwendungszweck liegt außerhalb des Mietverhältnisses. Das Mietverhältnis besteht seit 01.03.2026.'])
  assert.equal((await bookRaw(s, decisions, preview.token)).status, 400)
  assert.deepEqual(await payments(s), [])
}))

// Durchsicht: Wer nichts schuldet und jeden Monat den Monat nennt, bleibt grün; die Zahlung tilgt ohne Monat dasselbe.
test('#693: alles bezahlt, „Miete 11/2026“: grün ohne Monat; mit Rückstand im April gelb mit Monat; ein Name wie ein Monat: kein Monat', () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { start: '2026-01-01', prepayments: [{ from: '2026-01', monthlyCents: 15000 }], baseRents: [{ from: '2026-01', monthlyCents: 70000 }] })
  const late = await tenancy(s, 'OG', SECOND, { start: '2026-01-01', prepayments: [{ from: '2026-01', monthlyCents: 15000 }], baseRents: [{ from: '2026-01', monthlyCents: 70000 }] })
  for (let m = 1; m <= 10; m++) {
    const month = `2026-${String(m).padStart(2, '0')}`
    await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: `${month}-01`, amountCents: 85000, designatedMonth: month }) })
    if (m !== 4) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: late.id, date: `${month}-01`, amountCents: 85000, designatedMonth: month }) })
  }
  await importEntries(s, [
    { date: '2026-11-03', cents: 85000, purpose: 'Miete 11/2026' },
    { date: '2026-11-03', cents: 85000, purpose: 'Miete 11/2026', iban: SECOND },
    { date: '2026-11-04', cents: 85000, purpose: 'Miete Jan Mueller' },
  ])
  const open = await transactions(s)
  assert.deepEqual(open.map((o) => [o.purpose, o.suggestion?.tenancyId === t.id ? 'EG' : 'OG', o.suggestion?.light, o.suggestion?.target]), [
    ['Miete 11/2026', 'EG', 'green', RENT_TARGET],
    ['Miete 11/2026', 'OG', 'yellow', { type: 'newPayment', kind: 'rent', designatedMonth: '2026-11' }],
    ['Miete Jan Mueller', 'EG', 'green', RENT_TARGET],
  ])
}))

// Durchsicht: Das Soll kannte nur Jahre mit Umsätzen und das laufende; ein Monat im Nachbarjahr bekam keinen Vorschlag.
for (const [today, entries, expected] of [
  ['2026-12-30', [{ date: '2026-12-28', cents: 85000, purpose: 'Miete Januar' }, { date: '2026-12-29', cents: 85000, purpose: 'Miete 01/2027' }], ['2027-01', '2027-01']],
  ['2027-01-10', [{ date: '2027-01-04', cents: 85000, purpose: 'Miete Dezember' }], ['2026-12']],
] as const) {
  test(`#693 Jahreswechsel, heute ${today}: der Monat im Nachbarjahr wird vorgeschlagen`, () => withEnv({ NKA_TEST_TODAY: today }, async (s) => {
    const t = await tenancy(s, 'EG', TENANT, { start: '2026-01-01', prepayments: [{ from: '2026-01', monthlyCents: 15000 }], baseRents: [{ from: '2026-01', monthlyCents: 70000 }] })
    // Nur der Januar 2026 ist bezahlt: Davor ist viel offen, der Monat ändert also die Tilgung.
    await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-01-02', amountCents: 85000 }) })
    await importEntries(s, entries)
    assert.deepEqual((await transactions(s)).map((o) => [o.suggestion?.light, o.suggestion?.target]), expected.map((month) => ['yellow', { type: 'newPayment', kind: 'rent', designatedMonth: month }]))
  }))
}

// Zurücknehmen und Backup: Der Monat steht nur an der Zahlung. Der Rücksprung im Verlauf, das Lösen mit Löschen und ein
// Backup von vorher bringen die Tilgung ohne die Buchung zurück und den Umsatz mit seinem gelben Vorschlag; ein Backup
// mit der Buchung trägt den Monat.
test('#693: Zurücknehmen und Backup einer Buchung mit Monat: der Monat geht mit der Zahlung', () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { start: '2026-01-01', prepayments: [{ from: '2026-01', monthlyCents: 15000 }], baseRents: [{ from: '2026-01', monthlyCents: 70000 }] })
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-01-02', amountCents: 15000 }) })
  for (let m = 2; m <= 10; m++) {
    const month = `2026-${String(m).padStart(2, '0')}`
    await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: `${month}-01`, amountCents: 85000, designatedMonth: month }) })
  }
  await importEntries(s, [{ date: '2026-11-03', cents: 85000, purpose: 'Miete November' }])
  const state = async () => {
    const months = await monthsOf(s, 2026, t.id)
    return {
      jan: paidOf(months, 1), nov: paidOf(months, 11), paid: months.reduce((a, m) => a + m.paidCents, 0),
      open: (await transactions(s)).map((o) => [o.suggestion?.light, o.suggestion?.target]),
      fromBank: (await payments(s)).filter((p) => p.fromBank).map((p) => [p.date, p.designatedMonth]),
    }
  }
  const unbooked = await state()
  assert.deepEqual([unbooked.jan, unbooked.nov, unbooked.open, unbooked.fromBank], [15000, 0, [['yellow', { type: 'newPayment', kind: 'rent', designatedMonth: '2026-11' }]], []])
  const booked = { ...unbooked, nov: 85000, paid: unbooked.paid + 85000, open: [], fromBank: [['2026-11-03', '2026-11']] }
  const backupBefore = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())

  // Rücksprung im Verlauf über die Buchung.
  await book(s, asSuggested(await transactions(s)))
  assert.deepEqual(await state(), booked)
  await revert(s, (await newest(s)).id)
  assert.deepEqual(await state(), unbooked)

  // Lösen mit Löschen der angelegten Zahlung.
  await book(s, asSuggested(await transactions(s)))
  const backupBooked = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
  const [link] = (await transactions(s, 'done'))[0]?.links ?? []
  assert.equal((await json(s, 'DELETE', `/api/bank/links/${link?.id}?payment=delete`)).status, 200)
  assert.deepEqual(await state(), unbooked)

  // Ein Backup mit der Buchung trägt den Monat an der Zahlung, eines von vorher nimmt beides wieder heraus.
  assert.equal((await restore(s, backupBooked)).status, 200)
  assert.deepEqual(await state(), booked)
  assert.equal((await restore(s, backupBefore)).status, 200)
  assert.deepEqual(await state(), unbooked)
}))

// Durchsicht: `monthChangesNothing` rechnete nur gegen gebuchte Zahlungen. Offene Umsätze desselben Mietverhältnisses
// bis zum selben Tag werden im selben Lauf gebucht: Ein ganzes Jahr „Miete MM/2026“ auf einmal bleibt grün, denn jeder
// Eingang tilgt ohne Monat ohnehin seinen Monat. Öffnet eine offene Rücklastschrift davor den Oktober wieder, tilgte
// „Miete November“ ohne Monat den Oktober: gelb mit Monat.
test('#693: offene Umsätze im selben Auszug: ein ganzes Jahr bleibt grün, eine Rücklastschrift davor macht den Monat gelb', () => withEnv({ NKA_TEST_TODAY: '2026-12-20' }, async (s) => {
  await tenancy(s, 'EG', TENANT, { start: '2026-01-01', prepayments: [{ from: '2026-01', monthlyCents: 15000 }], baseRents: [{ from: '2026-01', monthlyCents: 70000 }] })
  const t = await tenancy(s, 'OG', SECOND, { start: '2026-01-01', prepayments: [{ from: '2026-01', monthlyCents: 15000 }], baseRents: [{ from: '2026-01', monthlyCents: 70000 }] })
  for (let m = 1; m <= 10; m++) {
    const month = `2026-${String(m).padStart(2, '0')}`
    await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: `${month}-01`, amountCents: 85000, designatedMonth: month }) })
  }
  const year = Array.from({ length: 12 }, (_, i) => ({ date: `2026-${String(i + 1).padStart(2, '0')}-03`, cents: 85000, purpose: `Miete ${String(i + 1).padStart(2, '0')}/2026` }))
  await importEntries(s, [
    ...year,
    { date: '2026-10-20', cents: -85000, purpose: 'Ruecklastschrift', iban: SECOND },
    { date: '2026-11-03', cents: 85000, purpose: 'Miete November', iban: SECOND },
  ])
  const open = await transactions(s)
  assert.deepEqual(open.filter((o) => o.suggestion?.tenancyId !== t.id).map((o) => [o.purpose, o.suggestion?.light, o.suggestion?.target]), year.map((e) => [e.purpose, 'green', RENT_TARGET]))
  assert.deepEqual(open.find((o) => o.purpose === 'Miete November')?.suggestion?.target, { type: 'newPayment', kind: 'rent', designatedMonth: '2026-11' })
  assert.equal(open.find((o) => o.purpose === 'Miete November')?.suggestion?.light, 'yellow')
}))

// Nachprüfung: In die Rechnung gehen nur offene Umsätze, deren eigener Vorschlag eine Mietzahlung ohne Monat ist. Ein
// grüner Umsatz, der eine erfasste Zahlung verknüpft, steht schon in den Zahlungen; doppelt gezählt wurde „Miete 04/2026“
// grün ohne Monat und tilgte nach „Alle grünen übernehmen“ März und April je teilweise.
test('#693: ein offener Umsatz mit erfasster Zahlung davor zählt nicht doppelt: „Miete 04/2026“ gelb mit Monat', () => withEnv({ NKA_TEST_TODAY: '2026-04-20' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { start: '2026-01-01', prepayments: [{ from: '2026-01', monthlyCents: 15000 }], baseRents: [{ from: '2026-01', monthlyCents: 70000 }] })
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-01-05', amountCents: 85000, designatedMonth: '2026-02' }) })
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-03-03', amountCents: 85000 }) })
  await importEntries(s, [
    { date: '2026-03-03', cents: 85000, purpose: 'Miete Januar' },
    { date: '2026-04-03', cents: 85000, purpose: 'Miete 04/2026' },
  ])
  const open = await transactions(s)
  assert.deepEqual(open.map((o) => [o.purpose, o.suggestion?.light, o.suggestion?.target.type]), [['Miete Januar', 'green', 'existingPayment'], ['Miete 04/2026', 'yellow', 'newPayment']])
  assert.deepEqual(open[1]?.suggestion?.target, { type: 'newPayment', kind: 'rent', designatedMonth: '2026-04' })
}))

// Ebenso eine offene Kaution davor: Sie ist keine Mietzahlung, der Monat gilt als wirksam.
test('#693: eine offene Kaution desselben Mietverhältnisses davor macht den Monat wirksam', () => withEnv({ NKA_TEST_TODAY: '2026-04-20' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { start: '2026-02-01', depositCents: 240000, prepayments: [{ from: '2026-02', monthlyCents: 15000 }], baseRents: [{ from: '2026-02', monthlyCents: 70000 }] })
  for (const m of ['02', '03']) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: `2026-${m}-01`, amountCents: 85000, designatedMonth: `2026-${m}` }) })
  await importEntries(s, [
    { date: '2026-04-01', cents: 80000, purpose: 'Kaution' },
    { date: '2026-04-03', cents: 85000, purpose: 'Miete 04/2026' },
  ])
  const open = await transactions(s)
  assert.deepEqual(open.map((o) => [o.purpose, o.suggestion?.target.type]), [['Kaution', 'deposit'], ['Miete 04/2026', 'newPayment']])
  assert.deepEqual([open[1]?.suggestion?.light, open[1]?.suggestion?.target], ['yellow', { type: 'newPayment', kind: 'rent', designatedMonth: '2026-04' }])
}))

// #769: Der Melder las den Auszug ein und legte DANACH das Mietverhältnis mit der IBAN an. Die Vorschläge werden bei jedem
// Lesen neu gebildet, also trägt der offene Umsatz ihn nachträglich; vorher nennt er den Grund.
test('Zuordnen: Mietverhältnis nach dem Einlesen angelegt, die offenen Umsätze tragen danach den Vorschlag (#769)', () => withServer(async (s) => {
  await importRental(s, fixture('kontoauszug-juni.xml'), 'juni.xml')
  const before = (await transactions(s)).filter((t) => t.amountCents > 0)
  assert.equal(before.length, 2)
  assert.deepEqual(before.map((t) => [t.suggestion, t.noSuggestion]), [[null, { reason: 'unknownIban' }], [null, { reason: 'unknownIban' }]])
  await tenancy(s)
  const after = (await transactions(s)).filter((t) => t.amountCents > 0)
  assert.deepEqual(after.map((t) => [t.suggestion?.light, t.suggestion?.reason, t.noSuggestion]), [['green', 'IBAN bekannt, Betrag wie Monatsmiete', undefined], ['green', 'IBAN bekannt, Betrag wie Monatsmiete', undefined]])
}))

test('Zuordnen: dieselbe IBAN an Wohnung und Garage, der Betrag entscheidet grün, sonst der Grund „mehrdeutig“ (#769)', () => withServer(async (s) => {
  await importRental(s, fixture('kontoauszug-juni.xml'), 'juni.xml')
  const flat = await tenancy(s, 'EG')
  // Garage: Miete 9,50 €, die Wohnung zahlt 850 € (700 Miete + 150 Vorauszahlung).
  const garage = await tenancy(s, 'Garage', TENANT, { prepayments: [{ from: '2025-01', monthlyCents: 0 }], baseRents: [{ from: '2025-01', monthlyCents: 950 }] })
  const rents = (await transactions(s)).filter((t) => t.amountCents > 0)
  assert.deepEqual(rents.map((t) => [t.suggestion?.tenancyId, t.suggestion?.light]), [[flat.id, 'green'], [flat.id, 'green']])
  assert.match(rents[0]?.suggestion?.reason ?? '', /IBAN steht bei mehreren Mietverhältnissen, der Betrag passt nur zu diesem Mietverhältnis/)
  // Zweite Wohnung zum selben Soll: der Betrag entscheidet nicht mehr, der Umsatz nennt beide.
  const twin = await tenancy(s, 'OG')
  const open = (await transactions(s)).filter((t) => t.amountCents > 0)
  assert.deepEqual(open.map((t) => t.suggestion), [null, null])
  for (const t of open) {
    const why = t.noSuggestion ?? assert.fail('Grund fehlt')
    assert.equal(why.reason, 'ambiguous')
    assert.deepEqual(why.reason === 'ambiguous' ? [...why.tenancyIds].sort() : [], [flat.id, garage.id, twin.id].sort())
  }
}))

// #769, Fall des Melders: Wohnung (850 €) und Stellplatz (59,50 €) derselben Mieterin mit derselben IBAN. Juli einzeln und ein
// Betrag ohne passende Miete (9,50 €), August beide Mieten in einer Überweisung und wieder 9,50 €.
const stellplatzFall = async (s: Server) => {
  const flat = await tenancy(s, 'Wohnung')
  const parking = await tenancy(s, 'Stellplatz', TENANT, { prepayments: [{ from: '2025-01', monthlyCents: 0 }], baseRents: [{ from: '2025-01', monthlyCents: 5950 }] })
  await importFile(s, fixture('kontoauszug-stellplatz-juli.xml'), 'juli.xml')
  await importFile(s, fixture('kontoauszug-stellplatz-august.xml'), 'august.xml')
  return { flat, parking }
}
const byAmount = (txs: readonly TxView[], amountCents: number, month: string): TxView =>
  txs.find((t) => t.amountCents === amountCents && t.bookingDate.startsWith(month)) ?? assert.fail(`kein Umsatz über ${amountCents} im ${month}`)

test('Stellplatz (#769, Stufe 1): Eingang in Höhe der Stellplatzmiete und der Wohnungsmiete grün; „alle grünen übernehmen“ bucht beide', () => withServer(async (s) => {
  const { flat, parking } = await stellplatzFall(s)
  const open = await transactions(s)
  const green = open.filter((t) => t.suggestion?.light === 'green')
  assert.deepEqual(green.map((t) => [t.bookingDate, t.amountCents, t.suggestion?.tenancyId]).sort(), [['2025-07-01', 5950, parking.id], ['2025-07-01', 85000, flat.id]].sort())
  assert.equal(byAmount(open, 5950, '2025-07').suggestion?.reason, 'IBAN bekannt, Betrag wie Monatsmiete; die IBAN steht bei mehreren Mietverhältnissen, der Betrag passt nur zu diesem Mietverhältnis')
  assert.deepEqual(await book(s, asSuggested(green)), { ok: true, sentence: '2 Zahlungen gebucht.' })
  const list = await payments(s)
  assert.deepEqual(list.map((p) => [p.tenancyId, p.amountCents]).sort(), [[flat.id, 85000], [parking.id, 5950]].sort())
}))

test('Stellplatz (#769, Stufe 2): beide Mieten in einer Überweisung, gelb mit zwei Teilen; gebucht stehen zwei Zahlungen an den richtigen Mietverhältnissen', () => withServer(async (s) => {
  const { flat, parking } = await stellplatzFall(s)
  const both = byAmount(await transactions(s), 90950, '2025-08')
  const sg = both.suggestion ?? assert.fail('kein Vorschlag zur Sammelüberweisung')
  assert.equal(sg.light, 'yellow')
  assert.deepEqual(sg.parts, [
    { tenancyId: flat.id, amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } },
    { tenancyId: parking.id, amountCents: 5950, target: { type: 'newPayment', kind: 'rent' } },
  ])
  const parts = (sg.parts ?? []).map((p) => ({ tenancyId: p.tenancyId ?? sg.tenancyId, amountCents: p.amountCents, target: p.target }))
  assert.deepEqual(await book(s, [{ transactionId: both.id, parts }]), { ok: true, sentence: '2 Zahlungen gebucht.' })
  assert.equal((await transactions(s)).some((t) => t.id === both.id), false, 'der Umsatz ist erledigt')
  assert.deepEqual((await payments(s)).map((p) => [p.tenancyId, p.date, p.amountCents, p.fromBank]).sort(), [[flat.id, '2025-08-01', 85000, true], [parking.id, '2025-08-01', 5950, true]].sort())
  const ledger = await s.api<RentLedger>('/api/rentledger/2025')
  const paid = (row: RentLedgerRow | undefined) => (row ?? assert.fail('Zeile fehlt')).months.reduce((a, m) => a + m.paidCents, 0)
  assert.equal(paid(ledger.rows.find((r) => r.tenancyId === flat.id)), 85000)
  assert.equal(paid(ledger.rows.find((r) => r.tenancyId === parking.id)), 5950)
}))

test('Stellplatz (#769, Stufe 3): 9,50 € erst ohne Vorschlag, nach einmaligem Buchen von Hand beim nächsten gleichen Betrag gelb mit dem Stellplatz; gelöst oder gelöscht wieder ohne', () => withServer(async (s) => {
  const { parking } = await stellplatzFall(s)
  const small = async (month: string) => byAmount(await transactions(s), 950, month)
  for (const month of ['2025-07', '2025-08']) {
    const t = await small(month)
    assert.equal(t.suggestion, null, month)
    assert.equal(t.noSuggestion?.reason, 'ambiguous', month)
  }
  const rentToParking = (t: TxView) => [{ transactionId: t.id, parts: [{ tenancyId: parking.id, amountCents: 950, target: { type: 'newPayment', kind: 'rent' } }] }]
  await book(s, rentToParking(await small('2025-07')))
  const august = await small('2025-08')
  assert.deepEqual(august.suggestion, {
    tenancyId: parking.id, target: { type: 'newPayment', kind: 'rent' }, light: 'yellow',
    reason: 'Die IBAN steht bei mehreren Mietverhältnissen; einen Eingang über diesen Betrag haben Sie zuletzt am 01.07.2025 so zugeordnet. Bitte prüfen Sie.',
  })
  // Lösen (Zahlung behalten): Der Juli ist wieder offen, nichts ist mehr gemerkt.
  const linkOf = async () => (await transactions(s, 'done')).flatMap((d) => d.links).find((l) => l.paymentId !== null) ?? assert.fail('kein Link')
  assert.equal((await json(s, 'DELETE', `/api/bank/links/${(await linkOf()).id}`)).status, 200)
  assert.equal((await small('2025-08')).suggestion, null, 'nach dem Lösen')
  // Wieder gebucht und dann die Zahlung im Mietkonto gelöscht: ebenso.
  await book(s, rentToParking(await small('2025-07')))
  assert.equal((await small('2025-08')).suggestion?.tenancyId, parking.id)
  const paymentId = (await linkOf()).paymentId ?? assert.fail('keine Zahlung')
  assert.equal((await json(s, 'DELETE', `/api/payments/${paymentId}`)).status, 200)
  assert.equal((await small('2025-08')).suggestion, null, 'nach dem Löschen der Zahlung')
}))

// #763: Was im Einlesefenster zu einem Eingang unbekannter Herkunft beantwortet wurde, steht danach unter „Offene Umsätze“
// als gelber Vorschlag (vorher „ohne Vorschlag“), ohne den Zahler zu merken.
test('#763: die Antwort beim Einlesen bleibt als Vorschlag erhalten, auch ohne „Zahler merken“', () => withServer(async (s) => {
  const t = await tenancy(s)
  const file = camtOf([{ date: '2025-06-02', cents: 85000, iban: SECOND, purpose: 'Miete Juni' }])
  const form = (fields: Record<string, string>) => {
    const fd = new FormData()
    fd.append('statement', new Blob([file]), 'auszug.xml')
    for (const [k, v] of Object.entries(fields)) fd.append(k, v)
    return fd
  }
  const account = { type: 'account', iban: OWN, accept: true }
  const first = await (await fetch(`${s.base}/api/bank/import/plan`, { method: 'POST', body: form({ decisions: JSON.stringify([account]) }) })).json() as { questions: { type: string; key?: string }[] }
  const question = first.questions.find((q) => q.type === 'entry') ?? assert.fail('keine Rückfrage zum Eingang')
  const decisions = JSON.stringify([account, { type: 'entry', key: question.key, as: 'rent', tenancyId: t.id }])
  const preview = await (await fetch(`${s.base}/api/bank/import/plan`, { method: 'POST', body: form({ decisions }) })).json() as { token: string; ready: boolean }
  assert.equal(preview.ready, true)
  assert.equal((await fetch(`${s.base}/api/bank/import`, { method: 'POST', body: form({ decisions, token: preview.token }) })).status, 200)
  const [open] = await transactions(s)
  assert.equal(open?.noSuggestion, undefined)
  assert.deepEqual([open?.suggestion?.tenancyId, open?.suggestion?.target, open?.suggestion?.light], [t.id, { type: 'newPayment', kind: 'rent' }, 'yellow'])
  assert.deepEqual(await s.api('/api/bank/payers'), [], 'kein gemerkter Zahler')
  // #1524: Die IBAN steht bei keinem Mietverhältnis, und die Antwort kann ein nur bestätigter Vorschlag gewesen sein
  assert.equal(open?.suggestion?.reason, 'Aus der Rückfrage beim Einlesen. Betrag wie Monatsmiete. Bitte prüfen Sie.')
  // Gebucht wie vorgeschlagen.
  await book(s, asSuggested(await transactions(s)))
  assert.deepEqual((await payments(s)).map((p) => [p.tenancyId, p.amountCents, p.kind]), [[t.id, 85000, 'rent']])
}))

// Durchsicht M1 (#763): Der Mieter zahlt 50 € mit dem verlangten Verwendungszweck für die Abrechnung 2025; offen sind 2024
// noch 100 € und 2025 genau 50 €. Die Zahlung tilgt 2025 (§ 366 Abs. 1 BGB), über den Kontoauszug wie über „Zahlung anlegen“.
test('#763 M1: eine für 2025 bestimmte Zahlung tilgt 2025 und nicht die ältere 2024, Kontoauszug und Zahlung anlegen', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 15000 }], baseRents: [{ from: '2024-01', monthlyCents: 70000 }] })
  await payRent(s, t.id, '2024-01', '2026-04')
  // 1.800 € Vorauszahlung im Jahr: 1.900 € ergeben 100 € Nachzahlung, 1.850 € 50 €.
  await settle(s, 2024, 190000, '2025-02-20')
  await settle(s, 2025, 185000, '2026-02-20')
  type Claims = { claims: { label: string; openCents: number; designation: string; payments: { cents: number }[] }[] }
  const claims = async () => (await s.api<Claims>('/api/settlement-claims')).claims
  const openOf = async () => Object.fromEntries((await claims()).map((c) => [c.label, c.openCents]))
  assert.deepEqual(await openOf(), { 'Abrechnung 2024': 10000, 'Abrechnung 2025': 5000 })
  await importEntries(s, [{ date: '2026-03-10', cents: 5000, purpose: 'Abrechnung 2025, EG' }])
  const [tx] = await transactions(s)
  const d2025 = (await claims()).find((c) => c.label === 'Abrechnung 2025')?.designation ?? assert.fail('Posten 2025 fehlt')
  assert.deepEqual(tx?.suggestion?.target, { type: 'newPayment', kind: 'settlement', designatedSettlement: d2025 })
  await book(s, asSuggested(await transactions(s)))
  assert.deepEqual(await openOf(), { 'Abrechnung 2024': 10000, 'Abrechnung 2025': 0 }, 'gebucht wie vorgeschlagen: 2025 beglichen, 2024 unverändert')
  assert.deepEqual((await payments(s)).filter((p) => p.kind === 'settlement').map((p) => p.designatedSettlement), [d2025])

  // „Zahlung anlegen“ in der Zeile 2024 schickt die Bestimmung mit.
  const d2024 = (await claims()).find((c) => c.label === 'Abrechnung 2024')?.designation ?? assert.fail('Posten 2024 fehlt')
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-04-01', amountCents: 4000, kind: 'settlement', designatedSettlement: d2024 }) })
  assert.deepEqual(await openOf(), { 'Abrechnung 2024': 6000, 'Abrechnung 2025': 0 })
  // Eine Bestimmung an einer Miete oder für eine nicht abgeschlossene Abrechnung lehnt der Server ab.
  const rent = await json(s, 'POST', '/api/payments', { tenancyId: t.id, date: '2026-04-02', amountCents: 100, kind: 'rent', designatedSettlement: d2024 })
  assert.equal(rent.status, 400)
  const none = await json(s, 'POST', '/api/payments', { tenancyId: t.id, date: '2026-04-02', amountCents: 100, kind: 'settlement', designatedSettlement: 'objekt:x|2023-01' })
  assert.equal(none.status, 400)
  // Wieder geöffnet: Die Bestimmung bleibt gespeichert, gilt aber als unbestimmt, und die Antwort nennt die Zahlung.
  assert.equal((await json(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
  const after = await s.api<{ claims: { label: string; openCents: number }[]; staleDesignations: { designatedSettlement: string }[] }>('/api/settlement-claims')
  assert.deepEqual(after.staleDesignations.map((x) => x.designatedSettlement), [d2025])
  assert.deepEqual(after.claims.map((c) => [c.label, c.openCents]), [['Abrechnung 2024', 1000]], 'unbestimmt nach der gesetzlichen Reihenfolge: auf 2024')
}))

// K1 der Durchsicht: Teilzahlung auf die offene Nachzahlung bei bezahlter Miete wird „Abrechnung“, nicht Miete.
test('#763 K1: 100 € bei offenen 180 € Nachzahlung und bezahlter Miete: Vorschlag Abrechnung (Teilzahlung), gelb', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-04')
  await settle(s, 2025, 198000, '2026-02-20')
  await importEntries(s, [{ date: '2026-03-10', cents: 10000, purpose: 'Nachzahlung Nebenkosten 2025' }])
  const [tx] = await transactions(s)
  assert.equal(tx?.suggestion?.light, 'yellow')
  assert.equal(tx?.suggestion?.target.type === 'newPayment' && tx.suggestion.target.kind, 'settlement')
  assert.match(tx?.suggestion?.reason ?? '', /^Teilzahlung auf die offene Nachzahlung aus der Abrechnung 2025/)
}))

// #791: Eine Bestimmung für eine Abrechnung, die es nicht gibt, wurde in der Vorschau nur auf ihre Form geprüft. Die
// Vorschau nennt sie jetzt als Problem des Umsatzes, mit dem Satz, den auch das Buchen gibt.
test('#791: eine Bestimmung für eine nicht abgeschlossene Abrechnung ist schon in der Vorschau ein Problem', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-04')
  await importEntries(s, [{ date: '2026-03-10', cents: 30000 }])
  const tx = (await transactions(s))[0] ?? assert.fail('Umsatz fehlt')
  const decisions = [{ transactionId: tx.id, parts: [{ tenancyId: t.id, amountCents: 30000, target: { type: 'newPayment', kind: 'settlement', designatedSettlement: 'objekt:objekt-1|2024-01' } }] }]
  const preview = await planLinks(s, decisions)
  assert.deepEqual(preview.problems.map((p) => p.transactionId), [tx.id])
  assert.match(preview.problems[0]?.message ?? '', /nicht \(mehr\) abgeschlossen/)
  assert.equal((await bookRaw(s, decisions, preview.token)).status, 400)
  assert.deepEqual(await payments(s).then((ps) => ps.filter((p) => p.kind === 'settlement')), [])
  // Eine bestehende Abrechnung ohne Ergebnis für das Mietverhältnis ebenso.
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 210000, key: 'area' }) })
  assert.equal((await json(s, 'POST', '/api/settlement/2025-01/close', {})).status, 201)
  const ok = await planLinks(s, [{ ...decisions[0], parts: [{ ...decisions[0]?.parts[0], target: SETTLEMENT_TARGET }] }])
  assert.deepEqual(ok.problems, [])
}))

// #830, Durchsicht S2: Mit der Vergütung für Hauswarttätigkeiten verrechnet überweist der Mieter nur den Rest. Der Vorschlag
// am Betrag vergleicht deshalb mit dem Soll abzüglich der Verrechnung des Monats: 850 € Soll, 50 € verrechnet, 800 € kommen.
test('Zuordnen: bei zwei Mietverhältnissen mit derselben IBAN trifft der Betrag das Soll abzüglich der Hauswartvergütung', () => withServer(async (s) => {
  const eg = await tenancy(s, 'EG', TENANT, { caretakerFees: [{ from: '2025-01', monthlyCents: 5000 }] })
  await tenancy(s, 'OG', TENANT, { baseRents: [{ from: '2025-01', monthlyCents: 75000 }] })
  // Eine erfasste Zahlung beginnt die Erfassung; erst ab dann verrechnet das Mietkonto die Vergütung.
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: eg.id, date: '2025-05-05', amountCents: 12345, kind: 'rent' }) })
  const file = fixture('kontoauszug-juni.xml').toString('utf8')
    .replace('<Amt Ccy="EUR">850.00</Amt>', '<Amt Ccy="EUR">800.00</Amt>')
    .replace('<Amt Ccy="EUR">2650.01</Amt>', '<Amt Ccy="EUR">2600.01</Amt>')
  await importFile(s, Buffer.from(file, 'utf8'), 'juni.xml')
  const tx = (await transactions(s)).find((t) => t.bookingDate === '2025-06-02') ?? assert.fail('kein Umsatz vom 02.06.')
  assert.equal(tx.openCents, 80000)
  assert.equal(tx.suggestion?.tenancyId, eg.id, JSON.stringify(tx.suggestion))
}))

// #829 und #830 zusammen: Der Stellplatz als eigener Posten gehört zum Soll. 850 € Miete und 50 € Stellplatz, 100 €
// verrechnet, 800 € kommen. Ohne den Stellplatz wären es 750 €, genau das Soll von OG.
test('Zuordnen: mit Stellplatz als eigenem Posten trifft der Betrag das Soll samt Stellplatz abzüglich der Hauswartvergütung', () => withServer(async (s) => {
  const eg = await tenancy(s, 'EG', TENANT, { parking: 'separate', parkingRents: [{ from: '2025-01', monthlyCents: 5000 }], caretakerFees: [{ from: '2025-01', monthlyCents: 10000 }] })
  await tenancy(s, 'OG', TENANT, { baseRents: [{ from: '2025-01', monthlyCents: 75000 }] })
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: eg.id, date: '2025-05-05', amountCents: 12345, kind: 'rent' }) })
  const file = fixture('kontoauszug-juni.xml').toString('utf8')
    .replace('<Amt Ccy="EUR">850.00</Amt>', '<Amt Ccy="EUR">800.00</Amt>')
    .replace('<Amt Ccy="EUR">2650.01</Amt>', '<Amt Ccy="EUR">2600.01</Amt>')
  await importFile(s, Buffer.from(file, 'utf8'), 'juni.xml')
  const tx = (await transactions(s)).find((t) => t.bookingDate === '2025-06-02') ?? assert.fail('kein Umsatz vom 02.06.')
  assert.equal(tx.suggestion?.tenancyId, eg.id, JSON.stringify(tx.suggestion))
}))

// Durchsicht des Zweigs, B1: Guthaben 119 € ausgezahlt und der Abrechnung zugeordnet, nach dem Wiederöffnen Guthaben 50 €.
// Der Posten verlangt 69 € zurück; die Rückzahlung des Mieters erkennt der Kontoauszug am Betrag, bestimmt sie für die
// Abrechnung 2025, und danach ist alles beglichen.
test('B1: Kontoauszug erkennt die Rückzahlung eines zu viel ausgezahlten Guthabens am Betrag', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-04')
  await settle(s, 2025, 168100, '2026-02-20')
  const claims = () => s.api<{ claims: { openCents: number; dueCents: number; designation: string }[]; unassigned: unknown[] }>('/api/settlement-claims')
  const before = (await claims()).claims[0] ?? assert.fail('Posten fehlt')
  assert.equal(before.dueCents, -11900)
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-03-01', amountCents: -11900, kind: 'settlement', designatedSettlement: before.designation }) })
  assert.equal((await json(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Müllabfuhr', description: 'Müll', amountCents: 6900, key: 'area' }) })
  assert.equal((await json(s, 'POST', '/api/settlement/2025-01/close', {})).status, 201)
  assert.equal((await json(s, 'PUT', '/api/settlement/2025-01/close', { sentAt: '2026-02-20' })).status, 200)
  assert.deepEqual((await claims()).claims.map((c) => [c.dueCents, c.openCents]), [[-5000, 6900]])
  await importEntries(s, [{ date: '2026-04-10', cents: 6900 }])
  assert.deepEqual((await suggestions(s)).map(([d, , target]) => [d, target]), [['2026-04-10', SETTLEMENT_TARGET]])
  assert.equal((await transactions(s))[0]?.suggestion?.reason, 'Betrag wie der zurückzuzahlende Betrag aus der Abrechnung 2025 (Guthaben zu viel ausgezahlt); das Mietkonto ist sonst ausgeglichen')
  await book(s, asSuggested(await transactions(s)))
  const done = await claims()
  assert.deepEqual([done.claims.map((c) => c.openCents), done.unassigned], [[0], []])
}))

// B4 und zweite Durchsicht 1: Ergebnis 0 nach dem Wiederöffnen, das Guthaben von vorher war ausgezahlt und zugeordnet;
// aus 2024 ist eine Nachzahlung offen. Die Rückzahlung erkennt der Kontoauszug am Betrag und bestimmt sie für 2025 (eine
// Zahlung zeigt schon auf den Posten); ohne Bestimmung tilgte sie die ältere Nachzahlung aus 2024.
test('B4: Rückzahlung bei Ergebnis 0 wird für diese Abrechnung vorgeschlagen, die Nachzahlung 2024 bleibt offen', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 15000 }], baseRents: [{ from: '2024-01', monthlyCents: 70000 }] })
  await payRent(s, t.id, '2024-01', '2026-04')
  await settle(s, 2024, 190000, '2025-02-20')
  await settle(s, 2025, 168100, '2026-02-20')
  const claims = () => s.api<{ claims: { label: string; openCents: number; dueCents: number; designation: string }[]; unassigned: unknown[] }>('/api/settlement-claims')
  const before = (await claims()).claims.find((c) => c.label === 'Abrechnung 2025') ?? assert.fail('Posten fehlt')
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-03-01', amountCents: -11900, kind: 'settlement', designatedSettlement: before.designation }) })
  assert.equal((await json(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Müllabfuhr', description: 'Müll', amountCents: 11900, key: 'area' }) })
  assert.equal((await json(s, 'POST', '/api/settlement/2025-01/close', {})).status, 201)
  assert.equal((await json(s, 'PUT', '/api/settlement/2025-01/close', { sentAt: '2026-02-20' })).status, 200)
  assert.deepEqual((await claims()).claims.map((c) => [c.label, c.dueCents, c.openCents]), [['Abrechnung 2025', 0, 11900], ['Abrechnung 2024', 10000, 10000]])
  await importEntries(s, [{ date: '2026-04-10', cents: 11900 }])
  const tx = (await transactions(s))[0]
  assert.deepEqual([tx?.suggestion?.target, tx?.suggestion?.reason], [SETTLEMENT_TARGET, 'Betrag wie der zurückzuzahlende Betrag aus der Abrechnung 2025 (zu viel ausgezahlt); das Mietkonto ist sonst ausgeglichen'])
  await book(s, asSuggested(await transactions(s)))
  const done = await claims()
  assert.deepEqual([done.claims.map((c) => [c.label, c.openCents]), done.unassigned], [[['Abrechnung 2025', 0], ['Abrechnung 2024', 10000]], []])
}))

// B1 spiegelbildlich: Nachzahlung 300 € gezahlt (zugeordnet), nach dem Wiederöffnen Nachzahlung 100 €. Die Erstattung von
// 200 € erkennt der Kontoauszug am Betrag und nennt sie so, nicht „Guthaben“.
test('B1: Kontoauszug erkennt die Erstattung einer zu viel gezahlten Nachzahlung am Betrag', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-04')
  await settle(s, 2025, 210000, '2026-02-20')
  const claims = () => s.api<{ claims: { openCents: number; dueCents: number; designation: string }[]; unassigned: unknown[] }>('/api/settlement-claims')
  const before = (await claims()).claims[0] ?? assert.fail('Posten fehlt')
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-03-01', amountCents: 30000, kind: 'settlement', designatedSettlement: before.designation }) })
  assert.equal((await json(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Müllabfuhr', description: 'Gutschrift', amountCents: -20000, key: 'area' }) })
  assert.equal((await json(s, 'POST', '/api/settlement/2025-01/close', {})).status, 201)
  assert.equal((await json(s, 'PUT', '/api/settlement/2025-01/close', { sentAt: '2026-02-20' })).status, 200)
  assert.deepEqual((await claims()).claims.map((c) => [c.dueCents, c.openCents]), [[10000, -20000]])
  await importEntries(s, [{ date: '2026-04-10', cents: -20000 }])
  const tx = (await transactions(s))[0]
  assert.deepEqual([tx?.suggestion?.target, tx?.suggestion?.reason], [SETTLEMENT_TARGET, 'Betrag wie der zu erstattende Betrag aus der Abrechnung 2025 (Nachzahlung zu viel gezahlt)'])
  await book(s, asSuggested(await transactions(s)))
  const done = await claims()
  assert.deepEqual([done.claims.map((c) => c.openCents), done.unassigned], [[0], []])
}))

// #890: Büro mit Stellplätzen als eigenem Posten am selben Mietverhältnis, Umsatzsteuer kommt hinzu. Der Mieter überweist
// Büro und Stellplätze getrennt. Netto Kaltmiete 599,99 € und Vorauszahlung 114,29 € sind brutto 713,99 € und 136,01 €,
// zusammen 850,00 € wie die beiden Eingänge im Juni; der Stellplatz netto 160,00 € ist brutto 190,40 €. Der Teil ohne
// Stellplatz stimmt also nur mit dem Stellplatz brutto (netto gerechnet wären es 880,40 €).
test('Stellplatz als eigener Posten (#890): eine Überweisung in Höhe der Miete ohne Stellplatz ist grün, auch mit Umsatzsteuer', () => withServer(async (s) => {
  await importRental(s, fixture('kontoauszug-juni.xml'), 'juni.xml')
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'Büro', areaM2: 120, participates: true, kind: 'gewerbe' }) })
  const office = await s.api<Tenancy>('/api/tenancies', {
    method: 'POST',
    body: JSON.stringify({ unitId: unit.id, tenantName: 'Kanzlei Beispiel', persons: 1, start: '2025-01-01', end: null, iban: TENANT,
      prepayments: [{ from: '2025-01', monthlyCents: 11429 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 59999 }],
      parking: 'separate', parkingRents: [{ from: '2025-01', monthlyCents: 16000 }],
      vat: [{ from: '2025-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }], vatEnteredNet: true }),
  })
  const rents = (await transactions(s)).filter((t) => t.amountCents > 0)
  assert.equal(rents.length, 2)
  for (const t of rents) {
    assert.deepEqual(t.suggestion, { tenancyId: office.id, target: { type: 'newPayment', kind: 'rent' }, light: 'green', reason: 'IBAN bekannt, Betrag wie Monatsmiete ohne Stellplatz' })
  }
  // Gebucht wie jede Miete: zwei Zahlungen, sie tilgen das Mietkonto.
  assert.deepEqual(await book(s, asSuggested(rents)), { ok: true, sentence: '2 Zahlungen gebucht.' })
  assert.deepEqual((await payments(s)).map((p) => [p.tenancyId, p.amountCents, p.kind]), [[office.id, 85000, 'rent'], [office.id, 85000, 'rent']])
}))

test('Stellplatz als eigener Posten (#890): ohne passenden Teil bleibt der Eingang gelb mit dem ganzen Soll', () => withServer(async (s) => {
  await importRental(s, fixture('kontoauszug-juni.xml'), 'juni.xml')
  // Kaltmiete 710 €, Vorauszahlung 150 €, Stellplatz 40 €: Soll 900 €, ohne Stellplatz 860 €; 850 € ist keines davon.
  await tenancy(s, 'Büro', TENANT, { baseRents: [{ from: '2025-01', monthlyCents: 71000 }], parking: 'separate', parkingRents: [{ from: '2025-01', monthlyCents: 4000 }] })
  const rents = (await transactions(s)).filter((t) => t.amountCents > 0)
  assert.deepEqual(rents.map((t) => [t.suggestion?.light, t.suggestion?.reason]), [['yellow', 'Betrag weicht vom Soll ab (900,00 €)'], ['yellow', 'Betrag weicht vom Soll ab (900,00 €)']])
}))

// #1035 (Durchsicht S1): Wie bei der Nachzahlung nimmt der erste Umsatz in Höhe einer offenen Forderung sie; ein zweiter
// gleicher Höhe bekommt keinen Vorschlag auf dieselbe Forderung, sonst stünde sie nach „Buchen“ doppelt bezahlt da.
test('#1035 Durchsicht: zwei Umsätze in Höhe derselben offenen Kleinreparatur, nur der erste bekommt sie', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { smallRepair: { perRepairCents: 10000, yearCents: 30000 } })
  await payRent(s, t.id, '2025-01', '2026-04')
  const unitId = t.unitId
  const item = await s.api<{ id: string }>('/api/costItems', { method: 'POST', body: JSON.stringify({
    year: 2026, category: 'Nicht umlagefähig', description: 'Hahn', amountCents: 8000, key: 'direct', directUnitId: unitId, paidOn: '2026-03-01',
    smallRepair: { tenancyId: t.id, repairedOn: '2026-03-01' },
  }) })
  await importEntries(s, [{ date: '2026-03-10', cents: 8000 }, { date: '2026-03-12', cents: 8000 }])
  const claim = { type: 'newPayment', kind: 'tenantClaim', designatedClaim: `kleinreparatur:${item.id}` }
  const targets = (await suggestions(s)).map(([d, , target]) => [d, target])
  assert.deepEqual(targets[0], ['2026-03-10', claim])
  assert.notDeepEqual(targets[1]?.[1], claim)
}))

// Integrationsdurchsicht 0.27.0, S1 (#1086): Die Erstattung einer zu viel gezahlten Kleinreparatur ist ein Ausgang an den
// Mieter. Er wird als Forderung vorgeschlagen und so gebucht; danach ist die Forderung beglichen. Ist die Erstattung schon
// von Hand erfasst („Erstattung anlegen“), schlägt der Ausgang sie vor, nie „Abrechnung“, sonst stünde sie doppelt da.
test('Integrationsdurchsicht S1: Erstattung einer zu viel gezahlten Forderung im Kontoauszug', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { smallRepair: { perRepairCents: 10000, yearCents: 30000 } })
  await payRent(s, t.id, '2025-01', '2026-04')
  const item = await s.api<{ id: string }>('/api/costItems', { method: 'POST', body: JSON.stringify({
    year: 2026, category: 'Nicht umlagefähig', description: 'Hahn', amountCents: 8000, key: 'direct', directUnitId: t.unitId, paidOn: '2026-03-01',
    smallRepair: { tenancyId: t.id, repairedOn: '2026-03-01' },
  }) })
  const designatedClaim = `kleinreparatur:${item.id}`
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-03-05', amountCents: 11000, kind: 'tenantClaim', designatedClaim }) })
  const claim = { type: 'newPayment', kind: 'tenantClaim', designatedClaim }
  const overpaid = async () => (await s.api<{ designation: string; openCents: number }[]>('/api/bank/tenant-claims')).find((c) => c.designation === designatedClaim)?.openCents
  assert.equal(await overpaid(), -3000)

  await importEntries(s, [{ date: '2026-03-20', cents: -3000 }])
  const [tx] = await transactions(s)
  assert.deepEqual(tx?.suggestion?.target, claim)
  assert.equal(await book(s, asSuggested([tx ?? assert.fail('Umsatz fehlt')])).then((r) => r.ok), true)
  assert.equal(await overpaid(), 0, 'erstattet')
  assert.deepEqual((await payments(s)).filter((p) => p.kind === 'tenantClaim').map((p) => p.amountCents).sort((a, b) => a - b), [-3000, 11000])
}))

test('Integrationsdurchsicht S1: eine von Hand erfasste Erstattung wird nicht als Abrechnung vorgeschlagen', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { smallRepair: { perRepairCents: 10000, yearCents: 30000 } })
  await payRent(s, t.id, '2025-01', '2026-04')
  const item = await s.api<{ id: string }>('/api/costItems', { method: 'POST', body: JSON.stringify({
    year: 2026, category: 'Nicht umlagefähig', description: 'Hahn', amountCents: 8000, key: 'direct', directUnitId: t.unitId, paidOn: '2026-03-01',
    smallRepair: { tenancyId: t.id, repairedOn: '2026-03-01' },
  }) })
  const designatedClaim = `kleinreparatur:${item.id}`
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-03-05', amountCents: 11000, kind: 'tenantClaim', designatedClaim }) })
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-03-06', amountCents: -3000, kind: 'tenantClaim', designatedClaim }) })
  await importEntries(s, [{ date: '2026-03-18', cents: -3000 }])
  const [tx] = await transactions(s)
  const refund = (await payments(s)).find((p) => p.amountCents === -3000) ?? assert.fail('Erstattung fehlt')
  assert.deepEqual(tx?.suggestion?.target, { type: 'existingPayment', paymentId: refund.id })
  assert.match(tx?.suggestion?.reason ?? '', /^Am 06\.03\.2026 ist die Erstattung über denselben Betrag schon erfasst/)
  // Durchsicht S-a: wie vorgeschlagen gebucht, verknüpft es die erfasste; die Forderung bleibt beglichen.
  assert.equal((await book(s, asSuggested([tx ?? assert.fail('Umsatz fehlt')]))).ok, true)
  assert.equal((await s.api<{ designation: string; openCents: number }[]>('/api/bank/tenant-claims')).find((c) => c.designation === designatedClaim)?.openCents, 0)
  assert.equal((await payments(s)).filter((p) => p.kind === 'tenantClaim').length, 2)
}))

// Der Rat der Aufstellung zur Kaution (depositSettlement.ts): Geht die Erstattung mit der Kaution in einer Überweisung,
// wird der Ausgang in zwei Teilen gebucht, Kaution zurückgezahlt und Forderung (Erstattung).
test('Integrationsdurchsicht S1: Kaution und Erstattung in einer Überweisung, in zwei Teilen gebucht', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s, 'EG', TENANT, { smallRepair: { perRepairCents: 10000, yearCents: 30000 }, depositCents: 240000 })
  await payRent(s, t.id, '2025-01', '2026-03')
  await s.api(`/api/tenancies/${t.id}`, { method: 'PUT', body: JSON.stringify({ end: '2026-03-31' }) })
  await s.api('/api/deposit-entries', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2025-01-05', kind: 'received', amountCents: 240000 }) })
  const item = await s.api<{ id: string }>('/api/costItems', { method: 'POST', body: JSON.stringify({
    year: 2026, category: 'Nicht umlagefähig', description: 'Hahn', amountCents: 8000, key: 'direct', directUnitId: t.unitId, paidOn: '2026-03-01',
    smallRepair: { tenancyId: t.id, repairedOn: '2026-03-01' },
  }) })
  const designatedClaim = `kleinreparatur:${item.id}`
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-03-05', amountCents: 11000, kind: 'tenantClaim', designatedClaim }) })
  await importEntries(s, [{ date: '2026-04-10', cents: -243000, purpose: 'Rueckzahlung Kaution und Erstattung' }])
  const [tx] = await transactions(s)
  const id = tx?.id ?? assert.fail('Umsatz fehlt')
  assert.equal((await book(s, [{ transactionId: id, parts: [
    { tenancyId: t.id, amountCents: -240000, target: { type: 'deposit', kind: 'refunded' } },
    { tenancyId: t.id, amountCents: -3000, target: { type: 'newPayment', kind: 'tenantClaim', designatedClaim } },
  ] }])).ok, true)
  assert.equal((await s.api<{ designation: string; openCents: number }[]>('/api/bank/tenant-claims')).find((c) => c.designation === designatedClaim)?.openCents, 0)
  assert.deepEqual((await s.api<DepositEntry[]>('/api/deposit-entries')).filter((e) => e.tenancyId === t.id).map((e) => [e.kind, e.amountCents]), [['received', 240000], ['refunded', 240000]])
}))

// #1220: Der Zweck aus dem Schreiben zur Forderung (client/src/claimLetter.ts) führt zu ihr, auch wenn der Betrag der Miete
// gleicht und der Grund einen Monat nennt; nach dem Buchen ist sie beglichen.
test('#1220: Zahlung mit dem Zweck des Schreibens geht an die genannte Forderung, nicht an die Miete des Monats', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-02')
  const claim = async (reason: string) => {
    const r = await json(s, 'POST', '/api/tenant-claims', { tenancyId: t.id, kind: 'other', reason, date: '2026-03-02', amountCents: 85000, taxable: true, note: null, damageId: null })
    assert.equal(r.status, 201, await r.clone().text())
  }
  await claim('Miete März 2026')
  await claim('Reinigung')
  await importEntries(s, [{ date: '2026-03-10', cents: 85000, purpose: 'Sonstiges: Miete März 2026 vom 02.03.2026, EG' }])
  await book(s, asSuggested(await transactions(s)))
  const { claims } = await s.api<{ claims: { reason?: string; openCents: number }[] }>('/api/tenant-claims')
  assert.deepEqual(claims.map((c) => [c.reason, c.openCents]).sort(), [['Miete März 2026', 0], ['Reinigung', 85000]])
}))

test('#1220: zwei Raten einer Forderung in einem Auszug gehen beide an sie; bezahlt nennt der Zweck sie weiter, und eine dritte Zahlung geht nicht darauf', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-04')
  const r = await json(s, 'POST', '/api/tenant-claims', { tenancyId: t.id, kind: 'damage', reason: 'Brandfleck', date: '2026-03-02', amountCents: 20000, taxable: false, note: null, damageId: null })
  assert.equal(r.status, 201, await r.clone().text())
  const purpose = 'Schaden: Brandfleck vom 02.03.2026, EG'
  await importEntries(s, ['2026-03-10', '2026-03-20', '2026-03-30'].map((date) => ({ date, cents: 10000, purpose })))
  const targets = (await transactions(s)).sort((a, b) => (a.bookingDate < b.bookingDate ? -1 : 1)).map((x) => x.suggestion?.target)
  const [open] = await s.api<{ designation: string }[]>('/api/bank/tenant-claims')
  const claim = { type: 'newPayment', kind: 'tenantClaim', designatedClaim: open?.designation }
  assert.deepEqual(targets, [claim, claim, { type: 'newPayment', kind: 'tenantClaim' }])
  await book(s, asSuggested((await transactions(s)).filter((x) => x.bookingDate < '2026-03-30')))
  const { claims } = await s.api<{ claims: { openCents: number }[] }>('/api/tenant-claims')
  assert.deepEqual(claims.map((c) => c.openCents), [0])
  assert.deepEqual((await transactions(s)).find((x) => x.bookingDate === '2026-03-30')?.suggestion?.target, { type: 'newPayment', kind: 'tenantClaim' })
}))

// Nachzügler 0.29.0: Eine ältere offene Zahlung über denselben Betrag belegt die Forderung nur, wenn keine spätere sie nennt.
test('#1220: Wer die Forderung nennt, bekommt sie vor einer älteren Zahlung gleichen Betrags; nennen beide sie, sagt die zweite, dass sie vergeben ist', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-04')
  const r = await json(s, 'POST', '/api/tenant-claims', { tenancyId: t.id, kind: 'damage', reason: 'Brandfleck', date: '2026-03-02', amountCents: 20000, taxable: false, note: null, damageId: null })
  assert.equal(r.status, 201, await r.clone().text())
  const purpose = 'Schaden: Brandfleck vom 02.03.2026, EG'
  const [open] = await s.api<{ designation: string }[]>('/api/bank/tenant-claims')
  const claim = { type: 'newPayment', kind: 'tenantClaim', designatedClaim: open?.designation }
  const seen = async () => (await transactions(s)).sort((a, b) => (a.bookingDate < b.bookingDate ? -1 : 1)).map((x) => x.suggestion)

  await importEntries(s, [{ date: '2026-03-10', cents: 20000, purpose: 'Überweisung' }])
  assert.deepEqual((await seen())[0]?.target, claim)
  await importEntries(s, [{ date: '2026-03-20', cents: 20000, purpose }])
  const [older, naming] = await seen()
  assert.deepEqual(naming?.target, claim)
  assert.match(naming?.reason ?? '', /nennt die Forderung .* und der Betrag passt/)
  assert.notDeepEqual(older?.target, claim)

  await importEntries(s, [{ date: '2026-03-25', cents: 20000, purpose }])
  const third = (await seen())[2]
  assert.deepEqual(third?.target, { type: 'newPayment', kind: 'tenantClaim' })
  assert.match(third?.reason ?? '', /dafür ist schon eine andere Zahlung vorgeschlagen/)
  await book(s, asSuggested((await transactions(s)).filter((x) => x.bookingDate === '2026-03-20')))
  const left = (await transactions(s)).find((x) => x.bookingDate === '2026-03-25')
  assert.match(left?.suggestion?.reason ?? '', /auf die nichts mehr offen ist/)
}))

// Durchsicht #1260: Der Vorlauf der genannten Forderungen hält kein Geld für einen Umsatz frei, der mit einer erfassten Zahlung verknüpft wird.
test('Belegt eine Zahlung die Forderung am Ende nicht, bekommt sie die nächste, die sie nennt', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-04')
  assert.equal((await json(s, 'POST', '/api/tenant-claims', { tenancyId: t.id, kind: 'damage', reason: 'Brandfleck', date: '2026-03-02', amountCents: 40000, taxable: false, note: null, damageId: null })).status, 201)
  const [claim] = await s.api<{ designation: string }[]>('/api/bank/tenant-claims')
  for (const date of ['2026-03-10', '2026-03-12']) {
    const r = await json(s, 'POST', '/api/payments', { tenancyId: t.id, date, amountCents: 10000, kind: 'tenantClaim', designatedClaim: claim?.designation })
    assert.ok(r.ok, await r.clone().text())
  }
  const purpose = 'Schaden: Brandfleck vom 02.03.2026, EG'
  await importEntries(s, [{ date: '2026-03-10', cents: 10000, purpose }, { date: '2026-03-11', cents: 10000, purpose }, { date: '2026-03-20', cents: 20000, purpose }])
  const seen = await transactions(s)
  assert.deepEqual(seen.map((x) => x.suggestion?.target.type), ['existingPayment', 'existingPayment', 'newPayment'])
  assert.deepEqual(seen[2]?.suggestion?.target, { type: 'newPayment', kind: 'tenantClaim', designatedClaim: claim?.designation })
}))

// #1250: Die Nummer aus „Nächste Nummer“ nennt die Forderung auch allein und geht im Vorlauf ebenso vor; eine fremde Nummer nie.
test('#1250: Wer nur die Nummer der Forderung nennt, bekommt sie vor einer älteren Zahlung gleichen Betrags', () => withEnv({ NKA_TEST_TODAY: '2026-04-15' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2026-04')
  const r = await json(s, 'POST', '/api/tenant-claims', { tenancyId: t.id, kind: 'damage', reason: 'Brandfleck', date: '2026-03-02', amountCents: 20000, taxable: false, note: null, damageId: null, number: 'F-20260302-101500' })
  assert.equal(r.status, 201, await r.clone().text())
  const created = await r.json() as { id: string }
  const [open] = await s.api<{ designation: string }[]>('/api/bank/tenant-claims')
  const claim = { type: 'newPayment', kind: 'tenantClaim', designatedClaim: open?.designation }
  await importEntries(s, [{ date: '2026-03-10', cents: 20000, purpose: 'Überweisung' }, { date: '2026-03-20', cents: 20000, purpose: 'F-20260302-101500' }])
  const targets = async () => (await transactions(s)).sort((a, b) => (a.bookingDate < b.bookingDate ? -1 : 1)).map((x) => x.suggestion?.target)
  const [older, naming] = await targets()
  assert.deepEqual(naming, claim)
  assert.notDeepEqual(older, claim)
  // Dieselbe Zahlung ohne passende Nummer an der Forderung: Nun trifft die ältere am Betrag
  assert.ok((await json(s, 'PUT', `/api/tenant-claims/${created.id}`, { number: '12', previousNumber: 'F-20260302-101500' })).ok)
  assert.deepEqual((await targets())[0], claim)
}))

// Nachzug zu #1384: Der Hinweis „Umsätze weichen von den Salden ab“ nennt einen Weg. Er darf keine Zuordnung und keine Zahlung
// kosten: erneut einlesen ändert nichts, zurücknehmen geht erst nach dem Lösen, und wer mit „Zahlung behalten“ löst, bekommt
// nach dem neuen Einlesen die vorhandene Zahlung vorgeschlagen.
test('#1384: der Weg des Hinweises behält Zahlungen und Zuordnungen', () => withServer(async (s) => {
  type Coverage = { from: string; to: string } | { unbalanced: { differenceCents: number; candidate?: { bookingDate: string; count: number } } }
  const account = async () => (await s.api<{ coverage: Coverage; imports: { id: string }[] }[]>('/api/bank/accounts'))[0] ?? assert.fail('kein Konto')
  await tenancy(s)
  await importJune(s)
  await book(s, asSuggested(await transactions(s)))
  const paid = (await payments(s)).map((p) => ({ id: p.id, date: p.date, amountCents: p.amountCents }))
  assert.equal(paid.length, 2)
  const linked = async () => (await transactions(s, 'done')).flatMap((d) => d.links.map((l) => l.paymentId)).sort()
  const links = await linked()
  // Ein Umsatz steht doppelt da (ein Bestand, den die Meldung zu #1324 nicht erklärt)
  const { db, close } = await besideServer(s.dataDir)
  try {
    const [rent] = await db.select().from(bankTransactions).where(eq(bankTransactions.bookingDate, '2025-06-03'))
    await db.insert(bankTransactions).values({ ...(rent ?? assert.fail('kein Umsatz')), id: 'doppelt' })
    const [sum] = await db.select().from(bankDays).where(eq(bankDays.date, '2025-06-03'))
    await db.update(bankDays).set({ entryCount: (sum?.entryCount ?? 0) + 1, creditCents: (sum?.creditCents ?? 0) + (rent?.amountCents ?? 0) }).where(eq(bankDays.date, '2025-06-03'))
  } finally { close() }
  // Kein Anhaltspunkt: Über 850,00 € stehen zwei verschiedene Eingänge im Auszug
  assert.deepEqual((await account()).coverage, { unbalanced: { fromDate: '2025-06-01', toDate: '2025-06-30', fileName: 'juni.xml', differenceCents: 85000 }, chain: { from: '2025-06-01', to: '2025-06-30' } })
  // Schritt 1: noch einmal einlesen ändert nichts an Zahlungen und Zuordnungen
  await importJune(s)
  assert.deepEqual(await linked(), links)
  assert.ok('unbalanced' in (await account()).coverage)
  // Zurücknehmen geht erst, wenn nichts mehr gebucht ist
  const importId = (await account()).imports[0]?.id ?? assert.fail('kein Import')
  const refused = await json(s, 'DELETE', `/api/bank/imports/${importId}`)
  assert.equal(refused.status, 409)
  assert.equal(await errorFrom(refused), 'Zu diesem Auszug sind schon Zahlungen gebucht. Lösen Sie zuerst die Zuordnungen.')
  // Schritt 2: lösen und die Zahlung behalten, zurücknehmen, neu einlesen, die vorhandene Zahlung verknüpfen
  for (const l of (await transactions(s, 'done')).flatMap((d) => d.links)) assert.equal((await json(s, 'DELETE', `/api/bank/links/${l.id}`)).status, 200)
  assert.equal((await json(s, 'DELETE', `/api/bank/imports/${importId}`)).status, 200)
  await importJune(s)
  const open = await transactions(s)
  assert.deepEqual(open.map((t) => t.suggestion?.target.type), ['existingPayment', 'existingPayment'], JSON.stringify(open.map((t) => t.suggestion)))
  await book(s, asSuggested(open))
  assert.deepEqual((await payments(s)).map((p) => ({ id: p.id, date: p.date, amountCents: p.amountCents })), paid, 'jede Zahlung noch einmal da, keine doppelt')
  assert.deepEqual(await linked(), links)
  assert.deepEqual((await account()).coverage, { from: '2025-06-01', to: '2025-06-30' })
}))

// Nachzug zu #1374: Ein Mietverhältnis mit unlesbarem Einzug sperrt nur sein Objekt. Die Umsätze aller Objekte bleiben
// sichtbar und buchbar, die Vorschläge der gesunden bleiben; die Auswahl der Mietverhältnisse trägt den Satz mit Weg.
// Kein falscher Vorschlag, weil ein Mieter fehlt: Trägt das Mietverhältnis ohne Einzug dieselbe IBAN, gibt es keinen.
test('#1374: ein unlesbarer Einzug in einem Objekt sperrt den Kontoauszug der anderen nicht und führt zu keinem falschen Vorschlag', () => withServer(async (s) => {
  const healthy = await tenancy(s)
  const other = await s.api<{ id: string }>('/api/properties', { method: 'POST', body: JSON.stringify({ name: 'Zweites Haus' }) })
  const unit = await s.api<Unit>(`/api/units?property=${other.id}`, { method: 'POST', body: JSON.stringify({ name: 'OG', areaM2: 60, participates: true, propertyId: other.id }) })
  const broken = await s.api<Tenancy>(`/api/tenancies?property=${other.id}`, { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Familie Krumm', persons: 1, start: '2025-01-01', end: null, iban: 'DE75512108001245126199',
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] }) })
  const directly = async (sql: string): Promise<void> => { const c = await besideServer(s.dataDir); try { c.exec(sql) } finally { c.close() } }
  await directly(`UPDATE tenancies SET start = '2025-13-01' WHERE id = '${broken.id}'`)
  // Einlesen, ansehen, Vorschau und Buchen gehen weiter
  await importJune(s)
  // Der mittlere Umsatz kommt von der IBAN des Mietverhältnisses ohne Einzug: kein Vorschlag, mit dem Grund
  const none = { reason: 'unreadableStart', tenancyIds: [broken.id] }
  const open = await transactions(s)
  assert.deepEqual(open.map((t) => [t.suggestion?.tenancyId, t.suggestion?.light, t.noSuggestion]), [[healthy.id, 'green', undefined], [undefined, undefined, none], [healthy.id, 'green', undefined]], JSON.stringify(open.map((t) => t.suggestion)))
  // Alles, was die Seite sonst lädt, antwortet weiter
  for (const route of ['/api/bank/accounts', '/api/bank/payers', '/api/bank/tenant-claims', '/api/bank/open-count', '/api/bank/transactions?state=done']) assert.equal((await fetch(`${s.base}${route}`)).status, 200, route)
  const options = await s.api<{ id: string; problem?: string }[]>('/api/bank/tenancies')
  assert.deepEqual(options.map((o) => [o.id, o.problem]).sort(), [[broken.id, 'Beim Mietverhältnis „Familie Krumm“ (Wohnung „OG“) fehlt der Einzug oder er ist kein Datum. Tragen Sie ihn in den Stammdaten ein; bis dahin lässt sich für dieses Objekt nichts berechnen.'], [healthy.id, undefined]].sort())
  // Dieselbe IBAN am Mietverhältnis ohne Einzug: Der Umsatz könnte ihm gehören, also kein Vorschlag für das andere
  await directly(`UPDATE tenancies SET iban = '${TENANT}' WHERE id = '${broken.id}'`)
  assert.deepEqual((await transactions(s)).map((t) => [t.suggestion, t.noSuggestion]), [[null, none], [null, { reason: 'unknownIban' }], [null, none]])
  // Ebenso ein gemerkter Zahler dieses Mietverhältnisses
  await directly(`UPDATE tenancies SET iban = 'DE75512108001245126199' WHERE id = '${broken.id}'; INSERT INTO tenancy_payers (id, tenancy_id, iban, name) VALUES ('z1', '${broken.id}', '${TENANT}', 'Zahler')`)
  assert.deepEqual((await transactions(s)).map((t) => [t.suggestion, t.noSuggestion]), [[null, none], [null, none], [null, none]])
  await directly(`DELETE FROM tenancy_payers WHERE id = 'z1'`)
  assert.equal((await book(s, asSuggested((await transactions(s)).filter((t) => t.suggestion !== null)))).ok, true)
  const first = (await s.api<{ id: string }[]>('/api/properties')).find((p) => p.id !== other.id) ?? assert.fail('kein Objekt')
  assert.deepEqual((await s.api<Payment[]>(`/api/payments?property=${first.id}`)).map((p) => p.tenancyId), [healthy.id, healthy.id])
  assert.equal((await transactions(s, 'done')).length, 2)
}))

// Nachzug zu #1374, über die Route: gleicher Name und gleiche Miete in zwei Häusern, Einzug im zweiten unlesbar. Die
// Rückfrage beim Einlesen belegt dann nicht das erste vor, als wäre es eindeutig.
test('#1374: die Rückfrage beim Einlesen belegt kein anderes Mietverhältnis vor, wenn das passende wegen seines Einzugs fehlt', () => withServer(async (s) => {
  await tenancy(s, 'W1', null, { tenantName: 'Erika Schmidt' })
  const other = await s.api<{ id: string }>('/api/properties', { method: 'POST', body: JSON.stringify({ name: 'Zweites Haus' }) })
  const unit = await s.api<Unit>(`/api/units?property=${other.id}`, { method: 'POST', body: JSON.stringify({ name: 'W1', areaM2: 60, participates: true, propertyId: other.id }) })
  const second = await s.api<Tenancy>(`/api/tenancies?property=${other.id}`, { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Erika Schmidt', persons: 1, start: '2025-01-01', end: null,
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] }) })
  const c = await besideServer(s.dataDir)
  try { c.exec(`UPDATE tenancies SET start = '2025-13-01' WHERE id = '${second.id}'`) } finally { c.close() }
  const xml = fixture('kontoauszug-juni.xml').toString('utf8').replaceAll(TENANT, 'DE27100777770209299700').replaceAll('Erika Beispiel', 'Erika Schmidt')
  const fd = new FormData()
  fd.append('statement', new Blob([xml]), 'juni.xml')
  fd.append('decisions', JSON.stringify([{ type: 'account', iban: OWN, accept: true }]))
  const preview = await (await fetch(`${s.base}/api/bank/import/plan`, { method: 'POST', body: fd })).json() as { questions: { type: string; amountCents?: number; counterpartyName?: string; suggestion?: unknown }[] }
  const asked = preview.questions.filter((q) => q.type === 'entry' && q.counterpartyName === 'Erika Schmidt' && q.amountCents === 85000)
  assert.ok(asked.length > 0, JSON.stringify(preview.questions))
  assert.deepEqual(asked.map((q) => q.suggestion), asked.map(() => undefined))
}))

// #1512: Miete, Rücklastschrift und neue Zahlung in einem Auszug, wie vorgeschlagen gebucht.
test('#1512: Rücklastschrift nur am Zweck: der Juni ist danach genau einmal bezahlt; lösen und neu buchen ergibt dasselbe', () => withEnv({ NKA_TEST_TODAY: '2025-06-25' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2025-05')
  const file = [
    { date: '2025-06-02', cents: 85000, purpose: 'Miete Juni' }, { date: '2025-06-04', cents: -85350, purpose: 'Ruecklastschrift Miete Juni' }, { date: '2025-06-20', cents: 85000, purpose: 'Miete Juni zweiter Versuch' },
  ]
  await importEntries(s, file)
  const bookAll = async () => {
    const open = (await transactions(s)).filter((x) => x.suggestion)
    await book(s, open.map((x) => ({ transactionId: x.id, parts: (x.suggestion?.parts ?? [{ amountCents: x.openCents, target: x.suggestion?.target }]).map((p) => ({ tenancyId: t.id, ...p })) })))
  }
  await bookAll()
  const state = async () => {
    const row = (await s.api<RentLedger>('/api/rentledger/2025')).rows[0]
    return [row?.months.slice(4, 7).map((m) => m.paidCents), (await payments(s)).filter((p) => p.date >= '2025-06').map((p) => [p.date, p.amountCents, p.kind]).sort()]
  }
  const expected = [[85000, 85000, 0], [['2025-06-02', 85000, 'rent'], ['2025-06-04', -85000, 'rent'], ['2025-06-20', 85000, 'rent']]]
  assert.deepEqual(await state(), expected)
  const [rest, ...others] = await transactions(s)
  assert.deepEqual([rest?.openCents, rest?.suggestion, rest?.noSuggestion, others], [-350, null, { reason: 'returned', tenancyIds: [t.id], rest: true }, []])

  // Rücklastschrift lösen, die Zahlung löschen: der Vorschlag kommt wieder
  const res = await json(s, 'DELETE', `/api/bank/links/${rest?.links[0]?.id}?payment=delete`)
  assert.equal(res.status, 200, await res.clone().text())
  await bookAll()
  assert.deepEqual(await state(), expected)

  // Rest beiseitelegen, denselben Auszug noch einmal einlesen: nichts Neues, nichts wieder offen
  await book(s, [{ transactionId: rest?.id, setAside: 'other' }])
  await importEntries(s, file)
  assert.deepEqual([await transactions(s), await state()], [[], expected])

  // Zuordnungen lösen, Auszug zurücknehmen und neu einlesen: Die Zahlungen bleiben und werden wieder verknüpft, keine entsteht doppelt
  for (const l of (await transactions(s, 'done')).flatMap((x) => x.links)) assert.equal((await json(s, 'DELETE', `/api/bank/links/${l.id}`)).status, 200)
  const [account] = await s.api<{ imports: { id: string }[] }[]>('/api/bank/accounts')
  for (const i of account?.imports ?? []) assert.equal((await json(s, 'DELETE', `/api/bank/imports/${i.id}`)).status, 200)
  await importEntries(s, file)
  assert.equal((await transactions(s)).length, 3)
  await bookAll()
  assert.deepEqual(await state(), expected)
  await book(s, [{ transactionId: (await transactions(s))[0]?.id, setAside: 'other' }])
  assert.deepEqual([await transactions(s), await state()], [[], expected])
}))

// #1517: Kaution 850 € wie die Monatsmiete. Beispiel aus dem Issue, einmal mit und einmal ohne das Wort im Zweck.
for (const [purpose, expected] of [
  ['Kaution', [[{ type: 'deposit', kind: 'received' }, 'yellow'], [RENT_TARGET, 'green']]],
  ['Ueberweisung', [[RENT_TARGET, 'yellow'], [RENT_TARGET, 'yellow']]],
] as const) test(`#1517: Kaution in Höhe der Monatsmiete, Zweck „${purpose}“: nie grün als Miete, die nächste Miete bleibt grün`, () => withServer(async (s) => {
  const t = await tenancy(s)
  const changed = await json(s, 'PUT', `/api/tenancies/${t.id}`, { ...t, depositCents: 85000, depositForm: 'cash' })
  assert.equal(changed.status, 200, await changed.clone().text())
  const { start } = t
  const on = (day: string) => `${start.slice(0, 7)}-${day}`
  const later = new Date(Date.parse(`${start}T00:00:00Z`) + 32 * 86_400_000).toISOString().slice(0, 7)
  await importEntries(s, [{ date: on('02'), cents: 85000, purpose }, { date: on('03'), cents: 85000, purpose: 'Miete' }, { date: `${later}-02`, cents: 85000, purpose: 'Miete' }])
  assert.deepEqual((await transactions(s)).map((x) => [x.suggestion?.target, x.suggestion?.light]).sort(), [...expected, [RENT_TARGET, 'green']].sort())
}))

// #1522: Eine Zahlung aus dem Auszug, gelöst, behalten und wieder verknüpft, hat niemand „selbst erfasst“.
test('#1522: nach Lösen und erneutem Verknüpfen stimmt der Satz beim Löschen, und die Zahlung bleibt', () => withServer(async (s) => {
  await tenancy(s)
  await importJune(s)
  await book(s, asSuggested(await transactions(s)))
  const linkOf = async () => (await transactions(s, 'done')).flatMap((d) => d.links).find((l) => l.paymentId !== null) ?? assert.fail('kein Link')
  const first = await linkOf()
  const before = (await payments(s)).map((p) => p.id).sort()
  assert.equal((await json(s, 'DELETE', `/api/bank/links/${first.id}`)).status, 200)
  await book(s, asSuggested((await transactions(s)).filter((x) => x.suggestion)))
  const again = (await transactions(s, 'done')).flatMap((d) => d.links).find((l) => l.paymentId === first.paymentId) ?? assert.fail('nicht wieder verknüpft')
  const refused = await json(s, 'DELETE', `/api/bank/links/${again.id}?payment=delete`)
  assert.deepEqual([refused.status, await errorFrom(refused)], [400, OWN_PAYMENT])
  assert.deepEqual((await payments(s)).map((p) => p.id).sort(), before)
}))

// Fachliche Durchsicht zu #1512: Der Satz nennt die Miete desselben Tages, auch wenn sie in der Datei danach steht.
// #1532: Die Rückgabe nennt den Monat ihrer Miete, und das Mietkonto nimmt genau ihn zurück: offen ist der Juni, nicht der Mai.
const paidByMonth = async (s: Server) => (await s.api<RentLedger>('/api/rentledger/2025')).rows[0]?.months.slice(0, 7).map((m) => m.paidCents)
for (const order of [[0, 1], [1, 0]] as const) test(`#1512, #1532: Miete und Rückgabe am selben Tag, ${order[0] === 0 ? 'Miete' : 'Rückgabe'} zuerst in der Datei: genannt ist diese Miete, offen bleibt ihr Monat`, () => withEnv({ NKA_TEST_TODAY: '2025-06-25' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2025-05')
  const both = [{ date: '2025-06-02', cents: 85000, purpose: 'Miete Juni' }, { date: '2025-06-02', cents: -85000, purpose: 'Ruecklastschrift Miete Juni' }] as const
  await importEntries(s, order.map((i) => both[i]))
  const open = await transactions(s)
  const back = open.find((x) => x.amountCents < 0)?.suggestion
  assert.equal(back?.reason, 'Rückgabe der Miete vom 02.06.2025 (Juni 2025): Diese Zahlung zählt danach im Mietkonto nicht mehr, der Betrag ist wieder offen. Bitte prüfen Sie.')
  assert.deepEqual(back?.target, { type: 'newPayment', kind: 'rent', designatedMonth: '2025-06' })
  await book(s, asSuggested(open))
  assert.deepEqual(await paidByMonth(s), [85000, 85000, 85000, 85000, 85000, 0, 0])
}))

// #1532, das Beispiel des Issues: Die Junimiete trägt ihren Monat (von Hand erfasst), die Rückgabe kommt am selben Tag mit dem
// Kontoauszug. Vorher war danach der Mai offen und der Juni bezahlt.
test('#1532: Miete mit Monat erfasst, Rückgabe am selben Tag aus dem Kontoauszug: offen ist der Juni, der Mai bleibt bezahlt', () => withEnv({ NKA_TEST_TODAY: '2025-06-25' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2025-05')
  assert.equal((await json(s, 'POST', '/api/payments', { tenancyId: t.id, date: '2025-06-02', amountCents: 85000, kind: 'rent', designatedMonth: '2025-06' })).status, 201)
  await importEntries(s, [{ date: '2025-06-02', cents: -85000, purpose: 'Ruecklastschrift, Lastschrift vom 02.06.2025' }])
  await book(s, asSuggested(await transactions(s)))
  assert.deepEqual((await payments(s)).filter((p) => p.amountCents < 0).map((p) => p.designatedMonth), ['2025-06'])
  assert.deepEqual(await paidByMonth(s), [85000, 85000, 85000, 85000, 85000, 0, 0])
}))

// #1532: Der Zweck der Rückgabe nennt den Juni. Die Julimiete tilgt dann 150 € Vorauszahlung Juni und Juli und 550 € Kaltmiete Juni.
test('#1532: Rückgabe der Junimiete nach der Julimiete, beide ohne Monat: wie eine Junimiete, die nie kam', () => withEnv({ NKA_TEST_TODAY: '2025-07-25' }, async (s) => {
  const t = await tenancy(s)
  await payRent(s, t.id, '2025-01', '2025-07')
  await importEntries(s, [{ date: '2025-07-08', cents: -85000, purpose: 'Ruecklastschrift Miete Juni' }])
  await book(s, asSuggested(await transactions(s)))
  assert.deepEqual(await paidByMonth(s), [85000, 85000, 85000, 85000, 85000, 70000, 15000])
}))

test('#1517: zwei Eingänge nennen die Kaution: Kaution und Miete je 850 €, zusammen nie 1.700 € Kaution', () => withServer(async (s) => {
  const t = await tenancy(s)
  assert.equal((await json(s, 'PUT', `/api/tenancies/${t.id}`, { ...t, depositCents: 85000, depositForm: 'cash' })).status, 200)
  const on = (day: string) => `${t.start.slice(0, 7)}-${day}`
  await importEntries(s, [{ date: on('02'), cents: 85000, purpose: 'Miete Januar, Kaution folgt' }, { date: on('03'), cents: 85000, purpose: 'Kaution' }, { date: on('04'), cents: 85000, purpose: 'Kaution' }])
  assert.deepEqual((await transactions(s)).map((x) => [x.bookingDate, x.suggestion?.target, x.suggestion?.light]).sort(), [[on('02'), RENT_TARGET, 'yellow'], [on('03'), { type: 'deposit', kind: 'received' }, 'yellow'], [on('04'), RENT_TARGET, 'yellow']])
}))

test('#1517: Miete und Kaution in einer Überweisung werden wie vorgeschlagen als beides gebucht', () => withServer(async (s) => {
  const t = await tenancy(s)
  assert.equal((await json(s, 'PUT', `/api/tenancies/${t.id}`, { ...t, depositCents: 85000, depositForm: 'cash' })).status, 200)
  await importEntries(s, [{ date: `${t.start.slice(0, 7)}-02`, cents: 170000, purpose: 'Miete und Kaution' }])
  const [x] = await transactions(s)
  assert.ok(x?.suggestion?.parts)
  await book(s, [{ transactionId: x.id, parts: x.suggestion.parts.map((p) => ({ tenancyId: t.id, ...p })) }])
  assert.deepEqual((await payments(s)).map((p) => [p.amountCents, p.kind]), [[85000, 'rent']])
  assert.deepEqual((await s.api<{ amountCents: number; kind: string }[]>('/api/deposit-entries')).map((d) => [d.amountCents, d.kind]), [[85000, 'received']])
}))

// Im Jahr fehlt der Oktober, dann wird es abgeschlossen. Die Dezembermiete geht im Februar danach zurück: Der Auszug zeigt beim
// Oktober einen Teil mit Plus an einem Tag, an dem nichts einging. Der Abschluss trägt den wirklichen Tag, daher das laufende Jahr.
test('Auszug: Ein Teil mit Plus aus einer Rückgabe mit Monat ist als neu verrechnet gekennzeichnet (#1532)', () => {
  const year = new Date().getUTCFullYear()
  return withEnv({ NKA_TEST_TODAY: `${year + 1}-02-20` }, async (s) => {
    const t = await tenancy(s, 'EG', TENANT, { start: `${year}-01-01`, prepayments: [{ from: `${year}-01`, monthlyCents: 15000 }], baseRents: [{ from: `${year}-01`, monthlyCents: 70000 }], prepaymentOverrides: { [`${year}-01`]: 165000 } })
    const pay = async (date: string, amountCents: number, designatedMonth?: string): Promise<string> =>
      (await s.api<Payment>('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date, amountCents, kind: 'rent', ...(designatedMonth ? { designatedMonth } : {}) }) })).id
    for (let m = 1; m <= 12; m++) if (m !== 10) await pay(`${year}-${String(m).padStart(2, '0')}-03`, 85000, `${year}-${String(m).padStart(2, '0')}`)
    await settle(s, year, 210000, `${year + 1}-01-15`)
    await pay(`${year + 1}-02-10`, 150000)
    const back = await pay(`${year + 1}-02-15`, -85000, `${year}-12`)
    const months = (await Promise.all([year, year + 1].map((y) => s.api<RentStatementView>(`/api/rentledger/${y}/statement/${t.id}`)))).flatMap((v) => v.statement.months)
    const parts = months.flatMap((m) => [...m.payments, ...m.laterPayments])
    assert.ok(parts.some((p) => p.paymentId === back && p.cents > 0), JSON.stringify(parts.filter((p) => p.paymentId === back)))
    for (const p of parts) assert.equal(p.rebooked, p.paymentId === back && p.cents > 0 ? true : undefined, `${p.date}: ${p.cents}`)
  })
})
