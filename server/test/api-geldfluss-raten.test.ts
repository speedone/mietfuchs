// Zuordnung einer Kostenposition zur Finanzierung (#1148, Schritt 4) über die Schnittstelle: das Leitbeispiel bis zum Bericht,
// unveränderte Steuer, Belege in beide Richtungen, Löschen auf beiden Seiten, Verlauf mit Rücksprung und Backup.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cashRows } from '../../shared/cashFlow.ts'
import type { PropertyReturn } from '../../shared/propertyReturn.ts'
import type { CostItem, ItemFinancing, Loan, Property, Tenancy, Unit } from '../../shared/types.ts'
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
    assert.deepEqual([r.flowCents, r.after?.leftCents, r.after?.coverageHundredths], [2_280_000, 93_354, 10_427])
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
