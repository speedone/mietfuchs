// Übergabe der Kaution an den Erwerber (#1169): eigene Art der Kautionsbuchung, keine Rückzahlung. Nur bei einem verkauften
// oder übertragenen Objekt (§ 566a BGB; BGH VIII ZR 219/06,
// Leitsatz a). Dazu Rückfrage beim Archivieren, „Demnächst fällig“, Verlauf, Backup, Bankabgleich und die
// Migration mit Bestand. Jeder Server auf einem Wegwerf-Ordner (startServerIn setzt CI, NKA_UPDATE_URL und NKA_HOST).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ArchiveOpenItem } from '../../shared/archive.ts'
import type { DepositEntry, Payment, Property, Tenancy, Unit, UpcomingDeadlines } from '../../shared/types.ts'
import { errorFrom, restore, startServerIn, type Server } from '../testing/api.ts'
import { newest, revert } from '../testing/revert.ts'

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const entries = (s: Server) => s.api<DepositEntry[]>('/api/deposit-entries')

async function setup(today = '2026-07-15', end: string | null = null): Promise<{ s: Server; p: Property; t: Tenancy; handOver: Record<string, unknown> }> {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: today })
  const p = (await s.api<Property[]>('/api/properties'))[0] ?? assert.fail('kein Objekt')
  const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
  const t = await post<Tenancy>(s, '/api/tenancies', { unitId: u.id, tenantName: 'Schulz', persons: 1, start: '2024-01-01', end, depositCents: 150000, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 60000 }] })
  await post(s, '/api/deposit-entries', { tenancyId: t.id, date: '2024-01-01', kind: 'received', amountCents: 150000 })
  return { s, p, t, handOver: { tenancyId: t.id, date: '2026-07-01', kind: 'handedOver', amountCents: 150000 } }
}
const archive = async (s: Server, p: Property, body: unknown) => assert.equal((await send(s, 'PUT', `/api/properties/${p.id}/archive`, body)).status, 200)
const SOLD = { archivedOn: '2026-06-30', reason: 'verkauft' }

test('Übergabe: nur bei verkauftem oder übertragenem Objekt; eine gebuchte bleibt änderbar, auch nach dem Wiederherstellen', async () => {
  const { s, p, handOver } = await setup()
  try {
    const refused = async (text: RegExp) => {
      const res = await send(s, 'POST', '/api/deposit-entries', handOver)
      assert.equal(res.status, 400)
      assert.match(await errorFrom(res), text)
    }
    await refused(/verkauft oder übertragen/)
    await archive(s, p, { archivedOn: '2026-06-30', reason: 'selbstgenutzt' })
    await refused(/verkauft oder übertragen/)
    await archive(s, p, { archivedOn: null })
    await archive(s, p, { archivedOn: '2026-06-30', reason: 'uebertragen' })
    const created = await post<DepositEntry>(s, '/api/deposit-entries', handOver)
    assert.equal(created.kind, 'handedOver')
    // Mehr als da ist, geht nicht
    assert.equal((await send(s, 'POST', '/api/deposit-entries', { ...handOver, amountCents: 1 })).status, 400)
    await archive(s, p, { archivedOn: null })
    assert.equal((await send(s, 'PUT', `/api/deposit-entries/${created.id}`, { note: 'mit Protokoll' })).status, 200)
    assert.equal((await send(s, 'PUT', `/api/deposit-entries/${created.id}`, { kind: 'refunded' })).status, 200)
    // Umgekehrt ist es eine neue Übergabe, und das Objekt ist nicht mehr verkauft
    const back = await send(s, 'PUT', `/api/deposit-entries/${created.id}`, { kind: 'handedOver' })
    assert.equal(back.status, 400)
    // Früher als Rückzahlung gebucht: lässt sich bei verkauftem Objekt umstellen
    await archive(s, p, SOLD)
    assert.equal((await send(s, 'PUT', `/api/deposit-entries/${created.id}`, { kind: 'handedOver' })).status, 200)
  } finally {
    s.stop()
  }
})

// Ob der Mieter bei der Eintragung noch in der Wohnung war, weiß Mietfuchs nicht (BGH VIII ZR 219/06, Rn. 8 und 9): Die Oberfläche
// fragt nach (`handOverQuestion`), der Server sperrt nicht.
test('Übergabe: nach einem Mietende vor dem Übergang keine Sperre', async () => {
  const { s, p, handOver } = await setup('2026-07-15', '2026-06-29')
  try {
    await archive(s, p, SOLD)
    const option = (await s.api<{ mayHandOver?: true; handOverQuestion?: string }[]>('/api/bank/tenancies'))[0]
    assert.equal(option?.mayHandOver, true)
    assert.match(option?.handOverQuestion ?? '', /29\.06\.2026.*vor dem Übergang.*Grundbuch/)
    assert.equal((await send(s, 'POST', '/api/deposit-entries', handOver)).status, 201)
  } finally {
    s.stop()
  }
})

test('Übergabe: danach fragt nichts mehr nach der Kaution; keine Zahlung entsteht; Rücksprung und Backup', async () => {
  const { s, p, t, handOver } = await setup('2026-07-15', '2026-06-30')
  try {
    await archive(s, p, SOLD)
    const check = async () => (await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check`)).items.filter((i) => i.kind === 'deposit').length
    const upcoming = async () => (await s.api<UpcomingDeadlines>(`/api/upcoming?property=${p.id}`)).items.filter((i) => i.kind === 'deposit').length
    assert.deepEqual([await check(), await upcoming()], [1, 1])
    const before = await s.api<unknown>('/api/rentledger/2026')
    await post(s, '/api/deposit-entries', handOver)
    assert.deepEqual([await check(), await upcoming()], [0, 0])
    assert.deepEqual(await s.api<Payment[]>('/api/payments'), [])
    assert.deepEqual(await s.api<unknown>('/api/rentledger/2026'), before)

    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const held = await entries(s)
    await revert(s, (await newest(s)).id)
    assert.deepEqual((await entries(s)).map((e) => e.kind), ['received'])
    assert.deepEqual([await check(), await upcoming()], [1, 1])
    assert.equal((await restore(s, zip)).status, 200)
    assert.deepEqual(await entries(s), held)
    assert.equal(held[1]?.tenancyId, t.id)
  } finally {
    s.stop()
  }
})

// ---------- Bankabgleich ----------

const OWN = 'DE89370400440532013000'
type TxView = { id: string; amountCents: number; suggestion: { tenancyId: string; target: unknown; light: string; reason: string } | null; links: { id: string; depositEntryId: string | null }[] }
async function importOutflow(s: Server): Promise<void> {
  // Der Auszug mit der Rücklastschrift, umgeschrieben zu einer Überweisung an den Erwerber (erfunden)
  const xml = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'camt', 'kontoauszug-juli.xml'), 'utf8')
    .replace('<RvslInd>true</RvslInd>', '').replaceAll('2025-', '2026-').replace('Ruecklastschrift Nachzahlung Miete Juni', 'Kaution Schulz')
    .replaceAll('Dbtr>', 'Cdtr>').replaceAll('DbtrAcct>', 'CdtrAcct>').replace('DE02120300000000202051', 'DE75512108001245126199')
  const form = (fields: Record<string, string>) => {
    const f = new FormData()
    f.append('statement', new Blob([xml]), 'juli.xml')
    for (const [k, v] of Object.entries(fields)) f.append(k, v)
    return f
  }
  const decisions = JSON.stringify([{ type: 'account', iban: OWN, accept: true, rental: true }])
  const preview = await (await fetch(`${s.base}/api/bank/import/plan`, { method: 'POST', body: form({ decisions }) })).json() as { token: string; ready: boolean }
  assert.equal(preview.ready, true, JSON.stringify(preview))
  assert.equal((await fetch(`${s.base}/api/bank/import`, { method: 'POST', body: form({ decisions, token: preview.token }) })).status, 200)
}
async function plan(s: Server, decisions: unknown) {
  return s.api<{ problems: { message: string }[]; token: string }>('/api/bank/links/plan', { method: 'POST', body: JSON.stringify({ decisions }) })
}

test('Bankabgleich: Überweisung an den Erwerber als Übergabe, vorgeschlagen und gebucht; Art bleibt Geldabfluss', async () => {
  const { s, p, t } = await setup()
  try {
    const received = (await entries(s))[0] ?? assert.fail('kein Eingang')
    await s.api(`/api/deposit-entries/${received.id}`, { method: 'PUT', body: JSON.stringify({ amountCents: 85000 }) })
    await importOutflow(s)
    const open = async () => (await s.api<TxView[]>('/api/bank/transactions'))[0] ?? assert.fail('kein Umsatz')
    const options = async () => s.api<{ id: string; mayHandOver?: true }[]>('/api/bank/tenancies')
    const tx = await open()
    const decision = [{ transactionId: tx.id, parts: [{ tenancyId: t.id, amountCents: -85000, target: { type: 'deposit', kind: 'handedOver' } }] }]
    // Nicht verkauft: kein Vorschlag, keine Auswahl, und die Vorschau sagt es
    assert.equal(tx.suggestion, null)
    assert.equal((await options())[0]?.mayHandOver, undefined)
    assert.match((await plan(s, decision)).problems[0]?.message ?? '', /verkauft oder übertragen/)
    await archive(s, p, SOLD)
    assert.equal((await options())[0]?.mayHandOver, true)
    const suggested = (await open()).suggestion
    assert.deepEqual([suggested?.tenancyId, suggested?.target, suggested?.light], [t.id, { type: 'deposit', kind: 'handedOver' }, 'yellow'])
    const preview = await plan(s, decision)
    assert.deepEqual(preview.problems, [])
    assert.equal((await send(s, 'POST', '/api/bank/links', { decisions: decision, token: preview.token })).status, 200)
    const booked = (await entries(s)).find((e) => e.kind === 'handedOver') ?? assert.fail('keine Übergabe')
    assert.deepEqual([booked.date, booked.amountCents, booked.note], ['2026-07-04', 85000, 'Kaution Schulz'])
    // Rückzahlung und Übergabe sind beide Geldabfluss; eine Verrechnung ist es nicht
    assert.equal((await send(s, 'PUT', `/api/deposit-entries/${booked.id}`, { kind: 'refunded' })).status, 200)
    assert.equal((await send(s, 'PUT', `/api/deposit-entries/${booked.id}`, { kind: 'handedOver' })).status, 200)
    assert.equal((await send(s, 'PUT', `/api/deposit-entries/${booked.id}`, { kind: 'applied', purpose: 'damage' })).status, 409)
  } finally {
    s.stop()
  }
})

test('Bankabgleich: eine schon gebuchte Übergabe wird vorgeschlagen und verknüpft, nicht doppelt gebucht', async () => {
  const { s, p, t, handOver } = await setup()
  try {
    await archive(s, p, SOLD)
    const booked = await post<DepositEntry>(s, '/api/deposit-entries', { ...handOver, amountCents: 85000 })
    await importOutflow(s)
    const tx = (await s.api<TxView[]>('/api/bank/transactions'))[0] ?? assert.fail('kein Umsatz')
    assert.deepEqual(tx.suggestion?.target, { type: 'existingDeposit', depositEntryId: booked.id })
    const decisions = [{ transactionId: tx.id, parts: [{ tenancyId: t.id, amountCents: -85000, target: tx.suggestion?.target }] }]
    const preview = await plan(s, decisions)
    assert.deepEqual(preview.problems, [])
    assert.equal((await send(s, 'POST', '/api/bank/links', { decisions, token: preview.token })).status, 200)
    assert.equal((await entries(s)).length, 2)
    assert.equal((await s.api<TxView[]>('/api/bank/transactions?state=done'))[0]?.links[0]?.depositEntryId, booked.id)
  } finally {
    s.stop()
  }
})
