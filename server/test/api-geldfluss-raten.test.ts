// Zuordnung einer Kostenposition zur Finanzierung (#1148, Schritt 4) über die Schnittstelle: das Leitbeispiel bis zum Bericht,
// unveränderte Steuer, Belege in beide Richtungen, Löschen auf beiden Seiten, Verlauf mit Rücksprung und Backup.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { cashRows } from '../../shared/cashFlow.ts'
import type { PropertyReturn } from '../../shared/propertyReturn.ts'
import type { CostItem, ItemFinancing, Loan, Property, Tenancy, Unit } from '../../shared/types.ts'
import { databaseFile } from '../src/db/open.ts'
import { type Server, restore, storedDb, uploadBelegFile, withEnv } from '../testing/api.ts'
import { newest, revert } from '../testing/revert.ts'

const send = <T>(s: Server, method: string, url: string, body?: unknown) => s.api<T>(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const status = async (s: Server, method: string, url: string, body: unknown): Promise<number> =>
  (await fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status
const NOW = { NKA_TEST_TODAY: '2027-02-05' }
const upload = (s: Server, name: string) => uploadBelegFile(s, `%PDF-1.4\n${name}`, `${name}.pdf`)

async function setup(s: Server) {
  const [property] = await s.api<Property[]>('/api/properties')
  if (!property) return assert.fail('kein Objekt')
  const unit = await send<Unit>(s, 'POST', '/api/units', { name: 'EG', areaM2: 80, participates: true })
  const tenancy = await send<Tenancy>(s, 'POST', '/api/tenancies', { unitId: unit.id, tenantName: 'Muster', persons: 2, start: '2026-01-01', end: null, baseRents: [{ from: '2026-01', monthlyCents: 220_000 }], prepayments: [], prepaymentOverrides: {} })
  await send(s, 'POST', '/api/payments', { tenancyId: tenancy.id, date: '2026-01-03', amountCents: 2_640_000 })
  const cost = (description: string, amountCents: number, more: Record<string, unknown> = {}) => send<CostItem>(s, 'POST', '/api/costItems', { year: 2026, category: 'Nicht umlagefähig', description, amountCents, key: 'area', ...more })
  await cost('Reparatur', 360_000)
  const interest = await cost('Zinsen Haus', 1_093_684)
  const bank = await send<Loan>(s, 'POST', '/api/loans', { label: 'Bankdarlehen', amountCents: 30_000_000, paidOutOn: '2025-12-30' })
  const kfw = await send<Loan>(s, 'POST', '/api/loans', { label: 'Förderdarlehen', amountCents: 10_000_000, paidOutOn: '2025-12-30' })
  await send(s, 'PUT', `/api/loans/${bank.id}/years/2026`, { interestCents: 1_093_684, principalCents: 646_316 })
  await send(s, 'PUT', `/api/loans/${kfw.id}/years/2026`, { interestCents: 213_432, principalCents: 233_214 })
  await send(s, 'POST', `/api/loans/${kfw.id}/repayments`, { kind: 'grant', date: '2026-06-30', amountCents: 500_000 })
  const row = async () => cashRows([{ name: 'Haus', years: (await s.api<PropertyReturn>('/api/property-return')).cash }]).find((r) => r.year === 2026) ?? assert.fail('2026 fehlt')
  const decide = (id: string, body: unknown) => send<ItemFinancing>(s, 'PUT', `/api/costItems/${id}/financing`, body)
  const list = () => s.api<ItemFinancing[]>('/api/item-financing')
  return { property, cost, interest, bank, kfw, row, decide, list }
}

test('Leitbeispiel über die Schnittstelle: 933,54 €, Zinsposition einmal, Steuer und Bestand unverändert', async () => {
  await withEnv(NOW, async (s) => {
    const { interest, bank, row, decide, list } = await setup(s)
    const tax = async () => (await fetch(`${s.base}/api/taxreport/2026`)).text()
    const before = { tax: await tax(), stock: await storedDb(s) }
    assert.deepEqual(await decide(interest.id, { decision: 'interest', loanId: bank.id }), { costItemId: interest.id, decision: 'interest', loanId: bank.id })
    const r = await row()
    assert.deepEqual([r.flowCents, r.after?.leftCents, r.after?.coverageHundredths], [2_280_000, 93_354, 10_426])
    assert.deepEqual({ tax: await tax(), stock: await storedDb(s) }, before)
    // Bearbeiten der Position lässt die Zuordnung stehen, auch wenn der Text sie nicht mehr verrät
    await send(s, 'PUT', `/api/costItems/${interest.id}`, { description: 'Lastschrift' })
    assert.equal((await list()).length, 1)
    assert.equal((await row()).after?.leftCents, 93_354)
    await send(s, 'DELETE', `/api/costItems/${interest.id}/financing`)
    assert.deepEqual(await list(), [])
    assert.equal((await row()).flowCents, 2_280_000 - 1_093_684, 'ohne Zuordnung und ohne Hinweis im Text sind es Kosten')
  })
})

test('Prüfungen: Darlehen Pflicht bei Zinsen, vorhanden und beteiligt; Rücklage nicht; Objektgrenze; veralteter Stand', async () => {
  await withEnv(NOW, async (s) => {
    const { property, interest, bank, cost } = await setup(s)
    const reserve = await cost('Rücklage', 10_000, { category: 'Zuführung Erhaltungsrücklage' })
    const other = await send<Property>(s, 'POST', '/api/properties', { name: 'Haus B' })
    const foreign = await send<Loan>(s, 'POST', `/api/loans?property=${other.id}`, { label: 'Fremd' })
    const url = `/api/costItems/${interest.id}/financing`
    for (const [name, u, body, code] of [
      ['ohne Darlehen', url, { decision: 'interest', loanId: null }, 400], ['gelöschtes Darlehen', url, { decision: 'interest', loanId: 'weg' }, 400],
      ['nicht beteiligt', url, { decision: 'interest', loanId: foreign.id }, 400], ['unbekannt', url, { decision: 'falsch' }, 400],
      ['Position fehlt', '/api/costItems/weg/financing', { decision: 'none' }, 404], ['Rücklage', `/api/costItems/${reserve.id}/financing`, { decision: 'other' }, 400],
      ['anderes Objekt', `${url}?property=${other.id}`, { decision: 'none' }, 409], ['keine Finanzierung', `${url}?property=${property.id}`, { decision: 'none', loanId: bank.id }, 200],
      ['veraltet', url, { decision: 'other', ifUnchanged: { costItemId: interest.id, decision: 'interest', loanId: bank.id } }, 409],
    ] as const) assert.equal(await status(s, 'PUT', u, body), code, name)
    assert.deepEqual(await s.api(`/api/item-financing?property=${property.id}`), [{ costItemId: interest.id, decision: 'none', loanId: null }], 'keine Finanzierung hat kein Darlehen')
    assert.equal(await status(s, 'DELETE', '/api/costItems/weg/financing', {}), 404)
  })
})

test('Beleg in beide Richtungen: Auszug an die Position, Beleg der Position als Auszug; Vorhandenes bleibt', async () => {
  await withEnv(NOW, async (s) => {
    const { interest, bank, kfw, cost, decide } = await setup(s)
    const statement = await upload(s, 'auszug')
    await send(s, 'POST', `/api/loans/${bank.id}/files`, { file: statement, year: 2026 })
    await decide(interest.id, { decision: 'interest', loanId: bank.id, statementFile: statement })
    const saved = (await s.api<CostItem[]>('/api/costItems')).find((c) => c.id === interest.id)
    assert.deepEqual([saved?.invoiceFile, saved?.category], [statement, 'Nicht umlagefähig'])
    // Die Position hat schon einen: Er wird nicht ersetzt
    const second = await upload(s, 'zweiter')
    await send(s, 'POST', `/api/loans/${bank.id}/files`, { file: second, year: 2026 })
    assert.equal(await status(s, 'PUT', `/api/costItems/${interest.id}/financing`, { decision: 'interest', loanId: bank.id, statementFile: second }), 409)
    // Eine Datei, die nicht an diesem Darlehen liegt, ebenso wenig
    const plain = await cost('Zinsen Förderbank', 213_432)
    assert.equal(await status(s, 'PUT', `/api/costItems/${plain.id}/financing`, { decision: 'interest', loanId: kfw.id, statementFile: second }), 400)
    // Umgekehrt
    const receipt = await upload(s, 'beleg')
    const other = await cost('Zinsen Förderbank II', 1, { invoiceFile: receipt })
    await decide(other.id, { decision: 'interest', loanId: kfw.id, receiptYear: 2026 })
    assert.deepEqual((await s.api<Loan[]>('/api/loans')).find((l) => l.id === kfw.id)?.files.map((f) => [f.file, f.year]), [[receipt, 2026]])
    assert.equal(await status(s, 'PUT', `/api/costItems/${plain.id}/financing`, { decision: 'interest', loanId: kfw.id, receiptYear: 2026 }), 400, 'ohne Beleg an der Position')
  })
})

test('Löschen auf beiden Seiten, Rücksprung und Backup', async () => {
  await withEnv(NOW, async (s) => {
    const { interest, bank, cost, decide, list, row } = await setup(s)
    const fee = await cost('Vorfälligkeitsentschädigung', 50_000)
    await decide(interest.id, { decision: 'interest', loanId: bank.id })
    await decide(fee.id, { decision: 'other', loanId: bank.id })
    assert.match((await newest(s)).title, /^Zuordnung zur Finanzierung gespeichert: Vorfälligkeitsentschädigung/)
    const full = await list()
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    await send(s, 'DELETE', `/api/loans/${bank.id}`)
    assert.deepEqual(await list(), [{ costItemId: fee.id, decision: 'other', loanId: null }], 'andere Finanzierungskosten bleiben zugeordnet')
    const r = await row()
    assert.deepEqual([r.lines?.financing, r.after?.otherCents], [-1_093_684, 50_000], 'die Zinsposition ist wieder nur vermutet')
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await list(), full, 'der Verlauf holt beide zurück')
    await send(s, 'DELETE', `/api/costItems/${fee.id}`)
    assert.deepEqual((await list()).map((x) => x.costItemId), [interest.id])
    assert.equal((await restore(s, zip)).status, 200)
    assert.deepEqual(await list(), full)
    assert.equal((await row()).after?.leftCents, 43_354)
  })
})

test('Beleg der Position liegt schon als Auszug 2025 am Darlehen: die Übernahme für 2026 nimmt 2025 nichts weg', async () => {
  await withEnv(NOW, async (s) => {
    const { bank, cost, decide } = await setup(s)
    const pdf = await upload(s, 'auszug-2025-und-2026')
    await send(s, 'POST', `/api/loans/${bank.id}/files`, { file: pdf, year: 2025 })
    const item = await cost('Schuldzinsen', 1_093_684, { invoiceFile: pdf })
    await decide(item.id, { decision: 'interest', loanId: bank.id, receiptYear: 2026 })
    assert.deepEqual((await s.api<Loan[]>('/api/loans')).find((l) => l.id === bank.id)?.files.map((f) => f.year), [2025])
  })
})
test('Darlehen einem anderen Haus zugeteilt: Bericht nennt die Zinsposition und zählt sie als Finanzierungskosten', async () => {
  await withEnv(NOW, async (s) => {
    const { property, interest, bank, kfw, decide } = await setup(s)
    const row = async () => cashRows([{ name: 'Haus', years: (await s.api<PropertyReturn>(`/api/property-return?property=${property.id}`)).cash }]).find((r) => r.year === 2026) ?? assert.fail('2026 fehlt')
    await decide(interest.id, { decision: 'interest', loanId: bank.id })
    await send(s, 'DELETE', `/api/loans/${kfw.id}`)
    const b = await send<Property>(s, 'POST', '/api/properties', { name: 'Haus B' })
    await send(s, 'PUT', `/api/loans/${bank.id}?property=${property.id}`, { splits: [{ validFrom: null, parts: [{ propertyId: b.id, unitId: null, amountCents: null }] }] })
    const r = await row()
    assert.equal(r.lines?.loanInterest, -1_093_684)
    assert.match(r.notes.join(' '), /10\.936,84/, JSON.stringify([r.withLoans, r.notes]))
    assert.equal(r.after?.otherCents, 1_093_684)
  })
})
test('Aus dem Vorjahr übernehmen: Zuordnung geht mit, solange das Darlehen läuft und das Objekt beteiligt ist', async () => {
  await withEnv(NOW, async (s) => {
    const { interest, bank, kfw, cost, decide, list } = await setup(s)
    const next = (from: string, year = 2027) => cost('Lastschrift', 1_000_000, { year, financingFrom: from })
    const of = async (id: string) => (await list()).find((x) => x.costItemId === id) ?? null
    await decide(interest.id, { decision: 'interest', loanId: bank.id })
    const carried = await next(interest.id)
    assert.deepEqual(await of(carried.id), { costItemId: carried.id, decision: 'interest', loanId: bank.id })
    assert.equal('financingFrom' in carried, false)
    const plain = await cost('Reparatur 2', 5_000)
    assert.equal(await of((await next(plain.id)).id), null, 'ohne Zuordnung der Vorlage entsteht keine')
    const fee = await cost('Gebühr', 5_000)
    await decide(fee.id, { decision: 'other', loanId: null })
    assert.equal((await of((await next(fee.id)).id))?.decision, 'other', 'ohne Darlehen gilt sie weiter')
    const second = await cost('Zinsen Förderdarlehen', 213_432)
    await decide(second.id, { decision: 'interest', loanId: kfw.id })
    await send(s, 'PUT', `/api/loans/${kfw.id}`, { endsOn: '2026-12-31' })
    assert.equal(await of((await next(second.id)).id), null, 'das Darlehen ist zu Ende')
  })
})
test('Abrechnung und Mietkonto sind mit und ohne Darlehen wortgleich', async () => {
  await withEnv(NOW, async (s) => {
    const { interest, bank, kfw, decide } = await setup(s)
    const answers = async () => Promise.all(['/api/settlement/2026', '/api/rentledger/2026', '/api/taxreport/2026'].map(async (u) => { const r = await fetch(`${s.base}${u}`); assert.equal(r.status, 200, u); return r.text() }))
    await decide(interest.id, { decision: 'interest', loanId: bank.id })
    const withLoans = await answers()
    for (const l of [bank, kfw]) await send(s, 'DELETE', `/api/loans/${l.id}`)
    assert.deepEqual(await answers(), withLoans)
  })
})
test('Backup aus 0.27.0: Bericht je Objekt ohne eine Zeile zu Darlehen, keine Zuordnung', async () => {
  await withEnv(NOW, async (s) => {
    assert.equal((await restore(s, fs.readFileSync(path.join(import.meta.dirname, 'fixtures/releases/0.27.0/backup.zip')))).status, 200)
    const properties = await s.api<Property[]>('/api/properties')
    assert.ok(properties.length > 0)
    for (const p of properties) {
      const { cash } = await s.api<PropertyReturn>(`/api/property-return?property=${p.id}`)
      for (const y of cash) assert.equal(y.ok && (y.loans !== undefined || y.decided !== undefined || y.financingCosts !== undefined), false, `${p.name} ${y.year}`)
      assert.equal(cashRows([{ name: p.name, years: cash }]).some((r) => r.withLoans), false)
      assert.deepEqual(await s.api(`/api/item-financing?property=${p.id}`), [])
    }
  })
})
test('zwei Fenster: Wer auf einem alten Stand zuordnet, überschreibt nichts', async () => {
  await withEnv(NOW, async (s) => {
    const { interest, bank, kfw, decide, list } = await setup(s)
    const url = `/api/costItems/${interest.id}/financing`
    await decide(interest.id, { decision: 'interest', loanId: bank.id, ifUnchanged: {} })
    assert.equal(await status(s, 'PUT', url, { decision: 'interest', loanId: kfw.id, ifUnchanged: {} }), 409, 'beide sahen noch keine Zuordnung')
    assert.deepEqual(await list(), [{ costItemId: interest.id, decision: 'interest', loanId: bank.id }])
    await send(s, 'DELETE', url)
    assert.equal(await status(s, 'PUT', url, { decision: 'other', loanId: null, ifUnchanged: { costItemId: interest.id, decision: 'interest', loanId: bank.id } }), 409, 'inzwischen entfernt')
    assert.deepEqual(await list(), [])
  })
})
test('Darlehen eines anderen Hauses löschen lässt dort keine verwaiste Zuordnung zurück', async () => {
  await withEnv(NOW, async (s) => {
    const { bank } = await setup(s)
    const b = await send<Property>(s, 'POST', '/api/properties', { name: 'Haus B' })
    await send(s, 'PUT', `/api/loans/${bank.id}`, { splits: [{ validFrom: null, parts: [{ propertyId: b.id, unitId: null, amountCents: null }] }] })
    const c = await send<CostItem>(s, 'POST', `/api/costItems?property=${b.id}`, { propertyId: b.id, year: 2026, category: 'Nicht umlagefähig', description: 'Zinsen', amountCents: 100, key: 'area' })
    const d = await fetch(`${s.base}/api/costItems/${c.id}/financing?property=${b.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'interest', loanId: bank.id }) })
    assert.equal(d.status, 200)
    await send(s, 'DELETE', `/api/loans/${bank.id}?property=${b.id}`)
    assert.deepEqual(await s.api(`/api/item-financing?property=${b.id}`), [])
  })
})

test('#1394: Konditionen ab „2025-13-01“: Der Bericht antwortet und nennt den Tag statt einer Schätzung', () => withEnv(NOW, async (s) => {
  await setup(s)
  const terms = [{ validFrom: null, rateMilli: 3800, paymentCents: 145_000, repaymentKind: 'annuity', fixedUntil: null }, { validFrom: '2025-12-31', rateMilli: 4000, paymentCents: 145_000, repaymentKind: 'annuity', fixedUntil: null }]
  await send(s, 'POST', '/api/loans', { label: 'Anbau', amountCents: 5_000_000, paidOutOn: '2025-01-01', terms })
  const db = new DatabaseSync(databaseFile(s.dataDir))
  try { db.prepare("UPDATE loan_terms SET valid_from = '2025-13-01' WHERE valid_from IS NOT NULL").run() } finally { db.close() }
  const row = cashRows([{ name: 'Haus', years: (await s.api<PropertyReturn>('/api/property-return')).cash }], false, true).find((r) => r.year === 2026) ?? assert.fail('2026 fehlt')
  assert.ok(row.notes.some((n) => n.startsWith('Keine Schätzung möglich für „Anbau“: Beim Darlehen steht unter „Gilt ab“ (Konditionen) „2025-13-01“')), row.notes.join('\n'))
  assert.ok(row.missingLoans.some((l) => l.label === 'Anbau'))
}))
