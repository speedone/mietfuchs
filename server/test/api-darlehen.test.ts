// Integrationstests gegen den echten Server: Darlehen (#1148, Schritt 3). Beide Fälle aus dem Issue, Teilaktualisierung,
// Objektgrenze bei einem Darlehen über mehrere Objekte, Wohnung verschieben und löschen, Objekt löschen und archivieren,
// Dokumente beim Löschen, Unterlagen und Steuer-ZIP, Verlauf mit Rücksprung und das Backup hin und zurück.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import type { CostItem, Loan, Property, Settings, Unit, UnitDependents, UpcomingDeadlines, UploadEntry } from '../../shared/types.ts'
import type { SearchResponse } from '../../shared/search.ts'
import { loanYearShares, propertyCents } from '../../shared/loanShares.ts'
import { type Server, besideServer, errorFrom, restore, uploadBelegFile, withEnv } from '../testing/api.ts'
import { dumpStock, journalOf, newest, revert } from '../testing/revert.ts'

const TODAY = '2026-12-05'
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'PUT', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
async function refused(res: Response, status: number, pattern: RegExp): Promise<void> {
  assert.equal(res.status, status, await res.clone().text())
  assert.match(await errorFrom(res), pattern)
}
const IBAN = 'DE58123456780123456789'
type House = { a: string; b: string; c: string; b1: string; b2: string }
async function houses(s: Server): Promise<House> {
  const [first] = await s.api<Property[]>('/api/properties')
  if (!first) return assert.fail('kein Objekt')
  await put(s, `/api/properties/${first.id}`, { name: 'Haus A' })
  const b = await post<Property>(s, '/api/properties', { name: 'Haus B' })
  const c = await post<Property>(s, '/api/properties', { name: 'Haus C' })
  const unit = (name: string) => post<Unit>(s, `/api/units?property=${b.id}`, { propertyId: b.id, name, areaM2: 60, participates: true })
  return { a: first.id, b: b.id, c: c.id, b1: (await unit('EG')).id, b2: (await unit('OG')).id }
}
// Fall 1 des Issues: ein Darlehen für Haus A ganz und zwei Wohnungen in Haus B, 20.000 € bleiben privat.
const sharedBody = (h: House) => ({
  label: 'Kauf 2019', amountCents: 30_000_000, paidOutOn: '2019-04-01', firstPaymentOn: '2019-05-31',
  splits: [{ validFrom: null, parts: [
    { propertyId: h.a, unitId: null, amountCents: 16_000_000 }, { propertyId: h.b, unitId: h.b1, amountCents: 7_000_000 }, { propertyId: h.b, unitId: h.b2, amountCents: 5_000_000 },
  ] }],
})
const trash = (s: Server): string[] => {
  const dir = path.join(s.dataDir, 'papierkorb')
  return fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.pdf')) : []
}
const inUploads = (s: Server, file: string) => fs.existsSync(path.join(s.dataDir, 'uploads', file))

test('Darlehen: beide Fälle aus dem Issue, je Objekt gelistet, Teile und Rest ergeben das Ganze', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const loan = await post<Loan>(s, `/api/loans?property=${h.a}`, sharedBody(h))
    const updated = await put<Loan>(s, `/api/loans/${loan.id}/years/2025?property=${h.b}`, { interestCents: 600_001, principalCents: 900_001, balanceCents: 24_000_001 })
    const shares = loanYearShares(updated, 2025) ?? assert.fail('keine Anteile')
    for (const [key, total] of [['interestCents', 600_001], ['principalCents', 900_001], ['balanceCents', 24_000_001]] as const) {
      assert.equal(shares.parts.reduce((x, p) => x + (p[key] ?? 0), 0), total, key)
    }
    assert.ok(shares.parts.some((p) => p.propertyId === null && (p.interestCents ?? 0) > 0), 'der Rest ist selbst ein Teil')
    for (const p of [h.a, h.b]) assert.deepEqual((await s.api<Loan[]>(`/api/loans?property=${p}`)).map((l) => l.id), [loan.id])
    assert.deepEqual(await s.api<Loan[]>(`/api/loans?property=${h.c}`), [])

    // Fall 2: zwei Darlehen mit verschiedenen Laufzeiten an einem Haus, ohne Aufteilung
    const one = await post<Loan>(s, `/api/loans?property=${h.c}`, { label: 'Erstes', amountCents: 10_000_000, paidOutOn: '2015-01-01', terms: [{ validFrom: null, fixedUntil: '2030-12-31' }] })
    const two = await post<Loan>(s, `/api/loans?property=${h.c}`, { label: 'Zweites', amountCents: 5_000_000, paidOutOn: '2020-01-01', endsOn: '2040-01-01', iban: IBAN, lender: 'Beispielbank' })
    assert.deepEqual(one.splits, [{ validFrom: null, parts: [{ propertyId: h.c, unitId: null, amountCents: null }] }], 'ohne Aufteilung ganz zum Objekt')
    assert.equal(one.terms[0]?.fixedUntil, '2030-12-31')
    assert.deepEqual((await s.api<Loan[]>(`/api/loans?property=${h.c}`)).map((l) => l.id), [one.id, two.id])
    assert.equal(two.iban, IBAN)
  })
})

test('Darlehen: jede Angabe wird geprüft (400 mit Satz), gespeichert wird dann nichts', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const at = `/api/loans?property=${h.a}`
    const part = (propertyId: string, amountCents: number | null, unitId: string | null = null) => ({ propertyId, unitId, amountCents })
    const cases: [Record<string, unknown>, RegExp][] = [
      [{}, /Bezeichnung/],
      [{ label: 'x', amountCents: 0 }, /größer als null/],
      [{ label: 'x', iban: 'DE00123' }, /IBAN des Darlehenskontos/],
      [{ label: 'x', paidOutOn: '2020-02-30' }, /Auszahlung/],
      [{ label: 'x', firstPaymentOn: '31.05.2020' }, /ersten Rate/],
      [{ label: 'x', paidOutOn: '2020-02-01', firstPaymentOn: '2020-01-31' }, /erste Rate liegt vor der Auszahlung/],
      [{ label: 'x', paidOutOn: '2020-02-01', endsOn: '2019-01-01' }, /vor der Auszahlung/],
      [{ label: 'x', amountCents: 100, splits: [{ validFrom: null, parts: [part(h.a, 60), part(h.b, 41)] }] }, /senken Sie einen Teil um 0,01/],
      [{ label: 'x', splits: [{ validFrom: null, parts: [part(h.a, 60)] }] }, /Darlehensbetrag/],
      [{ label: 'x', amountCents: 100, splits: [{ validFrom: null, parts: [part(h.a, 60, h.b1)] }] }, /Wohnung/],
      [{ label: 'x', amountCents: 100, splits: [{ validFrom: null, parts: [part('gibt-es-nicht', 60)] }] }, /Objekt/],
      [{ label: 'x', amountCents: 100, splits: [{ validFrom: null, parts: [part(h.b, 60)] }] }, /nicht beteiligt/],
      [{ label: 'x', splits: 'alles' }, /unlesbar/],
      [{ label: 'x', terms: [{ validFrom: null, rateMilli: -1 }] }, /Sollzins/],
    ]
    for (const [body, pattern] of cases) await refused(await send(s, 'POST', at, body), 400, pattern)
    assert.deepEqual(await s.api<Loan[]>(at), [])

    const loan = await post<Loan>(s, at, { label: 'Kauf' })
    const url = (rest: string) => `/api/loans/${loan.id}${rest}?property=${h.a}`
    await refused(await send(s, 'PUT', url('/years/2027'), { interestCents: 1 }), 400, /Zukunft/)
    await refused(await send(s, 'PUT', url('/years/25'), { interestCents: 1 }), 400, /vierstellig/)
    await refused(await send(s, 'PUT', url('/years/2025'), {}), 400, /mindestens einen Wert/)
    await refused(await send(s, 'POST', url('/repayments'), { kind: 'extra', date: '2026-12-06', amountCents: 1 }), 400, /Zukunft/)
    await refused(await send(s, 'POST', url('/repayments'), { kind: 'anders', date: '2026-12-01', amountCents: 1 }), 400, /Sondertilgung/)
    await refused(await send(s, 'POST', url('/files'), { file: '../mietfuchs.sqlite', year: 2025 }), 404, /Beleg/)
    for (const [method, rest] of [['DELETE', '/years/2025'], ['DELETE', '/repayments/x'], ['PUT', '/repayments/x'], ['DELETE', '/files/x.pdf']] as const) assert.equal((await send(s, method, url(rest), {})).status, 404, rest)
    for (const method of ['PUT', 'DELETE']) assert.equal((await send(s, method, `/api/loans/weg?property=${h.a}`, { label: 'x' })).status, 404)
  })
})

test('Darlehen: Teilaktualisierung lässt den Rest stehen, fehlend ist nicht null, ein alter Stand wird abgelehnt', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const loan = await post<Loan>(s, `/api/loans?property=${h.a}`, { ...sharedBody(h), lender: 'Beispielbank', iban: IBAN, terms: [{ validFrom: null, rateMilli: 1950, paymentCents: 90_000, repaymentKind: 'annuity', fixedUntil: '2029-03-31' }] })
    const url = (rest = '') => `/api/loans/${loan.id}${rest}?property=${h.a}`
    const renamed = await put<Loan>(s, url(), { label: 'Umbenannt', ifUnchanged: loan })
    assert.deepEqual({ ...renamed, label: loan.label }, loan, 'alles außer der Bezeichnung bleibt')
    // Ein Jahreswert macht das Fenster „Darlehen bearbeiten“ nicht alt, eine andere Angabe schon.
    const y = await put<Loan>(s, url('/years/2025'), { interestCents: 0 })
    assert.deepEqual(y.years, [{ year: 2025, interestCents: 0, principalCents: null, balanceCents: null }])
    await put<Loan>(s, url(), { note: 'Vertrag im Ordner', ifUnchanged: renamed })
    await refused(await send(s, 'PUT', url(), { label: 'Alt', ifUnchanged: renamed }), 409, /geändert/)
    // Jahreswert: nur der genannte ändert sich, `null` leert, und ein neues Formular überschreibt keinen vorhandenen.
    const more = await put<Loan>(s, url('/years/2025'), { balanceCents: 20_000_000 })
    assert.deepEqual(more.years, [{ year: 2025, interestCents: 0, principalCents: null, balanceCents: 20_000_000 }])
    await refused(await send(s, 'PUT', url('/years/2025'), { interestCents: 5, ifUnchanged: { year: 2025, interestCents: null, principalCents: null, balanceCents: null } }), 409, /geändert/)
    await put(s, url('/years/2025'), { interestCents: null })
    // Sondertilgung und Tilgungszuschuss einzeln, der jüngste zuerst
    await post(s, url('/repayments'), { kind: 'extra', date: '2024-06-01', amountCents: 500_000 })
    const both = await post<Loan>(s, url('/repayments'), { kind: 'grant', date: '2025-06-01', amountCents: 100_000 })
    assert.deepEqual(both.repayments.map((r) => r.kind), ['grant', 'extra'])
    const changed = await put<Loan>(s, url(`/repayments/${both.repayments[1]?.id}`), { amountCents: 600_000 })
    assert.deepEqual(changed.repayments[1], { ...both.repayments[1], amountCents: 600_000 })
    // Erste Rate: bleibt bei jeder anderen Änderung stehen, wird gegen die gespeicherte Auszahlung geprüft, `null` leert
    assert.equal(renamed.firstPaymentOn, '2019-05-31')
    await refused(await send(s, 'PUT', url(), { firstPaymentOn: '2019-03-01' }), 400, /vor der Auszahlung/)
    await refused(await send(s, 'PUT', url(), { paidOutOn: '2019-06-01' }), 400, /vor der Auszahlung/)
    assert.equal((await put<Loan>(s, url(), { firstPaymentOn: null })).firstPaymentOn, null)
    // Ein gesenkter Darlehensbetrag darf die Teile nicht unterschreiten
    await refused(await send(s, 'PUT', url(), { amountCents: 20_000_000 }), 400, /Teile ergeben/)
  })
})

test('Darlehen: die Objektgrenze lässt jedes beteiligte Objekt schreiben und jedes andere nicht', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const loan = await post<Loan>(s, `/api/loans?property=${h.a}`, sharedBody(h))
    const before = await dumpStock(s.dataDir)
    for (const [method, rest, body] of [['PUT', '', { label: 'x' }], ['DELETE', '', undefined], ['PUT', '/years/2025', { interestCents: 1 }], ['POST', '/repayments', { kind: 'extra', date: '2025-01-01', amountCents: 1 }], ['POST', '/files', { file: 'x.pdf' }]] as const) {
      const res = await send(s, method, `/api/loans/${loan.id}${rest}?property=${h.c}`, body)
      // Ein Beleg, den es nicht gibt, darf vor der Grenze nicht auffallen
      await refused(res, 409, /„Haus A“ und „Haus B“, gewählt ist „Haus C“/)
    }
    assert.deepEqual(await dumpStock(s.dataDir), before)
    assert.equal((await put<Loan>(s, `/api/loans/${loan.id}?property=${h.b}`, { label: 'Von B aus' })).label, 'Von B aus')
    // Haus A fällt ganz heraus: Danach gehört das Darlehen dort nicht mehr hin.
    await put(s, `/api/loans/${loan.id}?property=${h.b}`, { splits: [{ validFrom: null, parts: [{ propertyId: h.b, unitId: null, amountCents: null }] }] })
    assert.deepEqual(await s.api<Loan[]>(`/api/loans?property=${h.a}`), [])
  })
})

test('Darlehen: Wohnung verschieben und Objekt löschen sind gesperrt, Wohnung löschen gibt den Teil ans Objekt', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const loan = await post<Loan>(s, `/api/loans?property=${h.a}`, sharedBody(h))
    await refused(await send(s, 'PUT', `/api/units/${h.b1}`, { propertyId: h.c }), 400, /Anteile an einem Darlehen/)
    assert.equal((await s.api<UnitDependents>(`/api/units/${h.b1}/dependents`)).loans, 1)
    await s.api(`/api/units/${h.b1}?property=${h.b}`, { method: 'DELETE' })
    await s.api(`/api/units/${h.b2}?property=${h.b}`, { method: 'DELETE' })
    const now = (await s.api<Loan[]>(`/api/loans?property=${h.b}`))[0]
    assert.deepEqual(now?.splits[0]?.parts, [{ propertyId: h.a, unitId: null, amountCents: 16_000_000 }, { propertyId: h.b, unitId: null, amountCents: 12_000_000 }])
    // Haus B ist sonst leer; das Darlehen hält es und wird genannt.
    assert.match((await s.api<{ blocked: string | null }>(`/api/properties/${h.b}/removal`)).blocked ?? '', /Darlehen/)
    await refused(await send(s, 'DELETE', `/api/properties/${h.b}`), 409, /Darlehen/)
    // Archivieren ändert am Darlehen nichts
    await put(s, `/api/properties/${h.b}/archive`, { archivedOn: '2026-06-30', reason: 'verkauft' })
    assert.deepEqual((await s.api<Loan[]>(`/api/loans?property=${h.b}`))[0], now)
    await s.api(`/api/loans/${loan.id}?property=${h.a}`, { method: 'DELETE' })
    await s.api(`/api/properties/${h.b}`, { method: 'DELETE' })
  })
})

test('Darlehen: Dokumente stehen nicht im Eingang, bleiben an der Kostenposition und gehen sonst in den Papierkorb', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const q = `?property=${h.a}`
    const loan = await post<Loan>(s, `/api/loans${q}`, sharedBody(h))
    const other = await post<Loan>(s, `/api/loans${q}`, { label: 'Anderes' })
    const upload = (name: string) => uploadBelegFile(s, `%PDF-1.4\n${name}`, `${name}.pdf`, { propertyId: h.a, year: '2025' })
    const [statement, contract, both] = [await upload('auszug'), await upload('vertrag'), await upload('beide')]
    const unlinked = async () => (await s.api<UploadEntry[]>('/api/uploads?unlinked=1')).map((u) => u.file).sort()
    assert.deepEqual(await unlinked(), [statement, contract, both].sort())
    await post(s, `/api/loans/${loan.id}/files${q}`, { file: statement, year: 2025 })
    await post(s, `/api/loans/${loan.id}/files${q}`, { file: contract, year: null })
    await post(s, `/api/loans/${loan.id}/files${q}`, { file: both, year: 2024 })
    await post(s, `/api/loans/${other.id}/files${q}`, { file: both, year: 2024 })
    // Derselbe Auszug an der Position der Zinsen, ohne zweites Hochladen
    const item = await post<CostItem>(s, `/api/costItems${q}`, { propertyId: h.a, year: 2025, category: 'Nicht umlagefähig', description: 'Schuldzinsen', amountCents: 600_000, key: 'area', invoiceFile: statement })
    assert.deepEqual(await unlinked(), [])
    const ofB = await s.api<UploadEntry[]>(`/api/uploads?property=${h.b}`)
    assert.deepEqual(ofB.map((u) => [u.file, u.atLoan]).sort(), [statement, contract, both].map((f) => [f, true]).sort(), 'auch beim zweiten beteiligten Objekt')
    assert.deepEqual((await s.api<Loan[]>(`/api/loans${q}`))[0]?.files.map((f) => [f.file, f.inUse]), [[statement, true], [contract, false], [both, true]])

    // Löschen im Eingang bzw. Ordner ist gesperrt, auch in der Mehrfachauswahl
    await refused(await send(s, 'DELETE', `/api/uploads/${contract}`), 409, /Darlehen/)
    const bulk = await post<{ deleted: string[]; inUse: string[] }>(s, '/api/uploads/delete', { files: [contract] })
    assert.deepEqual([bulk.deleted, bulk.inUse], [[], [contract]])

    const before = await dumpStock(s.dataDir)
    const removed = await s.api<{ trashed: string[] }>(`/api/loans/${loan.id}${q}`, { method: 'DELETE' })
    assert.deepEqual(removed.trashed, [contract])
    assert.deepEqual([statement, contract, both].map((f) => inUploads(s, f)), [true, false, true])
    assert.equal(trash(s).length, 1)
    assert.equal((await s.api<CostItem[]>(`/api/costItems${q}`)).find((c) => c.id === item.id)?.invoiceFile, statement)
    // Rückgängig: Darlehen, Verknüpfungen und Datei sind wieder da
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await dumpStock(s.dataDir), before)
    assert.ok(inUploads(s, contract))

    // Einzeln entfernen: am anderen Darlehen bleibt der Beleg, danach nirgends mehr
    assert.deepEqual((await s.api<{ trashed: string[] }>(`/api/loans/${loan.id}/files/${both}${q}`, { method: 'DELETE' })).trashed, [])
    assert.deepEqual((await s.api<{ trashed: string[] }>(`/api/loans/${other.id}/files/${both}${q}`, { method: 'DELETE' })).trashed, [both])
  })
})

test('Darlehen: der Jahresauszug liegt im Steuer-ZIP jedes beteiligten Objekts, einmal und nur mit Dokumenten', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const loan = await post<Loan>(s, `/api/loans?property=${h.a}`, sharedBody(h))
    const file = await uploadBelegFile(s, '%PDF-1.4\nauszug', 'auszug.pdf', { propertyId: h.a, year: '2025' })
    await post(s, `/api/loans/${loan.id}/files?property=${h.a}`, { file, year: 2025 })
    const names = async (property: string, year: number, more = '') => {
      const res = await fetch(`${s.base}/api/receipts/tax/${year}?property=${property}${more}`)
      return res.status === 200 ? new AdmZip(Buffer.from(await res.arrayBuffer())).getEntries().map((e) => e.entryName) : []
    }
    const statements = (list: string[]) => list.filter((n) => n.includes('Jahresauszug 2025'))
    for (const p of [h.a, h.b]) assert.equal(statements(await names(p, 2025)).length, 1, p)
    assert.equal(statements(await names(h.c, 2025)).length, 0)
    assert.equal(statements(await names(h.a, 2024)).length, 0)
    assert.equal(statements(await names(h.a, 2025, '&documents=0')).length, 0)
    await post(s, `/api/costItems?property=${h.a}`, { propertyId: h.a, year: 2025, category: 'Nicht umlagefähig', description: 'Schuldzinsen', amountCents: 600_000, key: 'area', invoiceFile: file })
    const all = await names(h.a, 2025)
    assert.equal(statements(all).length, 0, 'schon als Beleg der Position dabei')
    assert.equal(all.filter((n) => n.endsWith('.pdf')).length, 1)
  })
})

test('Darlehen: Verlauf nennt jeden Schritt, und Rückgängig stellt jeden Zwischenstand her', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const loan = await post<Loan>(s, `/api/loans?property=${h.a}`, sharedBody(h))
    const url = (rest = '') => `/api/loans/${loan.id}${rest}?property=${h.a}`
    const steps: (() => Promise<unknown>)[] = [
      () => put(s, url('/years/2025'), { interestCents: 1000 }),
      () => post(s, url('/repayments'), { kind: 'extra', date: '2025-02-01', amountCents: 5000 }),
      () => put(s, url(), { splits: [...loan.splits, { validFrom: '2025-07-01', parts: [{ propertyId: h.a, unitId: null, amountCents: 16_000_000 }] }], terms: [{ validFrom: null, fixedUntil: '2031-01-31' }] }),
      () => s.api(`/api/units/${h.b1}?property=${h.b}`, { method: 'DELETE' }),
      () => s.api(url('/years/2025'), { method: 'DELETE' }),
      () => s.api(url(), { method: 'DELETE' }),
    ]
    const states = [await dumpStock(s.dataDir)]
    const ids: number[] = []
    for (const step of steps) { await step(); ids.push((await newest(s)).id); states.push(await dumpStock(s.dataDir)) }
    const titles = (await journalOf(s, `?limit=${steps.length}`)).map((g) => g.title)
    assert.equal(titles.filter((t) => /Kauf 2019/.test(t)).length, 5, titles.join(' | '))
    for (let i = steps.length - 1; i >= 0; i--) {
      await revert(s, ids[i] ?? assert.fail('Schritt fehlt'))
      assert.deepEqual(await dumpStock(s.dataDir), states[i], `vor Schritt ${i + 1}`)
    }
  })
})

test('Darlehen: Ablösung mit Verweis auf das neue, geleerte Jahreswerte, Suche ohne IBAN', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const loan = await post<Loan>(s, `/api/loans?property=${h.a}`, { ...sharedBody(h), lender: 'Beispielbank', iban: IBAN })
    const next = await post<Loan>(s, `/api/loans?property=${h.a}`, { label: 'Umschuldung' })
    const url = (rest = '') => `/api/loans/${loan.id}${rest}?property=${h.a}`
    const body = { kind: 'payoff', date: '2025-06-30', amountCents: 24_000_000 }
    await refused(await send(s, 'POST', url('/repayments'), { ...body, newLoanId: loan.id }), 400, /nicht selbst/)
    await refused(await send(s, 'POST', url('/repayments'), { ...body, newLoanId: 'weg' }), 400, /gibt es nicht/)
    const paid = await post<Loan>(s, url('/repayments'), { ...body, newLoanId: next.id })
    assert.match((await newest(s)).title, /: Kauf 2019$/, 'der Verlauf nennt das abgelöste, nicht das neue Darlehen')
    const first = paid.repayments[0] ?? assert.fail('keine Ablösung')
    assert.equal(first.newLoanId, next.id)
    const extra = await put<Loan>(s, url(`/repayments/${first.id}`), { kind: 'extra' })
    assert.equal(extra.repayments[0]?.newLoanId, null, 'der Verweis gehört nur zur Ablösung')
    await put(s, url(`/repayments/${first.id}`), { kind: 'payoff', newLoanId: next.id })
    // Mit dem neuen Darlehen fällt nur der Verweis weg, Rückgängig bringt ihn zurück
    const before = await dumpStock(s.dataDir)
    await s.api(`/api/loans/${next.id}?property=${h.a}`, { method: 'DELETE' })
    assert.deepEqual((await s.api<Loan[]>(`/api/loans?property=${h.a}`))[0]?.repayments.map((r) => [r.kind, r.newLoanId]), [['payoff', null]])
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await dumpStock(s.dataDir), before)

    // Alle drei Werte geleert: das Jahr ist weg, der Auszug bleibt; ein alter Stand wird abgelehnt
    const statement = await uploadBelegFile(s, '%PDF-1.4\nauszug', 'auszug.pdf', { propertyId: h.a, year: '2025' })
    await post(s, url('/files'), { file: statement, year: 2025 })
    const year = (await put<Loan>(s, url('/years/2025'), { interestCents: 5 })).years[0] ?? assert.fail('kein Jahr')
    const empty = { interestCents: null, principalCents: null, balanceCents: null }
    await refused(await send(s, 'PUT', url('/years/2025'), { ...empty, ifUnchanged: { ...year, interestCents: 4 } }), 409, /geändert/)
    const cleared = await put<Loan>(s, url('/years/2025'), { ...empty, ifUnchanged: year })
    assert.deepEqual([cleared.years, cleared.files.map((f) => [f.file, f.year])], [[], [[statement, 2025]]])
    await refused(await send(s, 'PUT', url('/years/2024'), empty), 400, /./)

    // Der Auszug nennt sein Darlehen bei jedem beteiligten Haus und hängt an der Zinsposition beider
    for (const p of [h.a, h.b]) {
      const entry = (await s.api<UploadEntry[]>(`/api/uploads?property=${p}`)).find((u) => u.file === statement)
      assert.deepEqual(entry?.loanLinks?.map((l) => [l.label, l.year, [...l.propertyIds].sort()]), [['Kauf 2019', 2025, [h.a, h.b].sort()]])
      const item = await post<CostItem>(s, `/api/costItems?property=${p}`, { propertyId: p, year: 2025, category: 'Nicht umlagefähig', description: 'Schuldzinsen', amountCents: 100, key: 'area' })
      assert.equal((await put<CostItem>(s, `/api/costItems/${item.id}?property=${p}`, { invoiceFile: statement })).invoiceFile, statement)
    }
    // Das Jahr eines abgelegten Dokuments ändern
    assert.deepEqual((await post<Loan>(s, url('/files'), { file: statement, year: 2024 })).files.map((f) => f.year), [2024])

    const loanHits = async (q: string) => (await s.api<SearchResponse>(`/api/search?q=${encodeURIComponent(q)}`)).groups.filter((g) => g.kind === 'loan').flatMap((g) => g.hits.map((x) => x.id))
    assert.deepEqual(await loanHits('Beispielbank'), [loan.id])
    assert.deepEqual(await loanHits(IBAN), [])
    await put(s, url(), { label: 'Hauskauf Nord' })
    assert.deepEqual(await loanHits('Nord'), [loan.id], 'der Index folgt der Änderung')
  })
})

test('Darlehen: Zinsbindung in „Demnächst fällig“ und Kalender, alle Darlehen in einer Liste, „Prüfe ich später“ bleibt gespeichert', async () => {
  const upcoming = async (s: Server, id: string) => (await s.api<UpcomingDeadlines>(`/api/upcoming?property=${id}`)).items.filter((i) => i.kind === 'loanFixedRate')
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    assert.deepEqual(await s.api('/api/loans?all=1'), [])
    const terms = [{ validFrom: null, rateMilli: null, paymentCents: null, repaymentKind: null, fixedUntil: '2027-12-05' }]
    const shared = await post<Loan>(s, '/api/loans', { ...sharedBody(h), terms })
    await post<Loan>(s, `/api/loans?property=${h.c}`, { label: 'Dach', terms: [{ ...terms[0], fixedUntil: '2027-12-06' }] })
    assert.deepEqual((await s.api<Loan[]>('/api/loans?all=1')).map((l) => l.label), ['Kauf 2019', 'Dach'])
    // Genau zwölf Monate vorher ja, einen Tag früher noch nicht; bei jedem beteiligten Objekt, bei keinem anderen
    assert.deepEqual((await upcoming(s, h.a)).map((i) => [i.id, i.date]), [[`loanFixedRate:${shared.id}`, '2027-12-05']])
    assert.equal((await upcoming(s, h.b)).length, 1)
    assert.equal((await upcoming(s, h.c)).length, 0)
    const calendar = await (await fetch(`${s.base}/api/calendar.ics`)).text()
    assert.equal(calendar.split('Zinsbindung endet').length - 1, 2, 'je Darlehen einmal')
    const feed = await post<{ path: string }>(s, '/api/calendar-feed', {})
    assert.equal((await (await fetch(`${s.base}${feed.path}`)).text()).split('Zinsbindung endet').length - 1, 2)
    // Endet das Darlehen vorher, gibt es nichts zu regeln
    await put(s, `/api/loans/${shared.id}`, { endsOn: '2027-11-30' })
    assert.equal((await upcoming(s, h.a)).length, 0)

    await refused(await send(s, 'PUT', '/api/settings', { loanStatementsLater: 'bald' }), 400, /ungültig/)
    await put(s, '/api/settings', { loanStatementsLater: '2027-02-01' })
    await put(s, '/api/settings', { landlordName: 'Erika' })
    assert.equal((await s.api<Settings>('/api/settings')).loanStatementsLater, '2027-02-01')
    await put(s, '/api/settings', { loanStatementsLater: null })
    assert.equal((await s.api<Settings>('/api/settings')).loanStatementsLater, undefined)
  })
})

test('Darlehen: Ablösungen im Kreis lehnt der Server ab, auch über mehrere; einer aus einem Backup stört nicht', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const make = (label: string) => post<Loan>(s, `/api/loans?property=${h.a}`, { label })
    const [a, b, c] = [await make('Erstes'), await make('Zweites'), await make('Drittes')]
    const url = (id: string, rest = '') => `/api/loans/${id}/repayments${rest}?property=${h.a}`
    const body = (newLoanId: string | null) => ({ kind: 'payoff', date: '2025-06-30', amountCents: 100, newLoanId })
    await post(s, url(a.id), body(b.id))
    await refused(await send(s, 'POST', url(b.id), body(a.id)), 400, /„Erstes“ wurde laut Ihren Angaben selbst durch „Zweites“ abgelöst/)
    await post(s, url(b.id), body(c.id))
    const open = (await post<Loan>(s, url(c.id), body(null))).repayments[0] ?? assert.fail('keine Ablösung')
    await refused(await send(s, 'PUT', url(c.id, `/${open.id}`), { newLoanId: a.id }), 400, /über weitere Darlehen durch „Drittes“/)

    const db = await besideServer(s.dataDir)
    try { db.exec(`UPDATE loan_repayments SET new_loan_id = '${a.id}' WHERE id = '${open.id}'`) } finally { db.close() }
    const circle = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal((await restore(s, circle)).status, 200)
    assert.equal((await s.api<Loan[]>(`/api/loans?property=${h.a}`)).length, 3)
    const changed = await put<Loan>(s, url(c.id, `/${open.id}`), { amountCents: 200, newLoanId: a.id })
    assert.equal(changed.repayments[0]?.amountCents, 200)
    const fourth = await make('Viertes')
    await post(s, url(fourth.id), body(a.id))
    await s.api(`/api/loans/${b.id}?property=${h.a}`, { method: 'DELETE' })
  })
})

test('Darlehen: Backup hin und zurück ist zeilengleich, ein krummes wird abgelehnt', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const loan = await post<Loan>(s, `/api/loans?property=${h.a}`, { ...sharedBody(h), iban: IBAN, terms: [{ validFrom: null, rateMilli: 2000, fixedUntil: '2029-03-31' }] })
    await put(s, `/api/loans/${loan.id}/years/2025`, { interestCents: 7, balanceCents: 0 })
    await post(s, `/api/loans/${loan.id}/repayments`, { kind: 'grant', date: '2025-01-01', amountCents: 100 })
    const file = await uploadBelegFile(s, '%PDF-1.4\nauszug', 'auszug.pdf')
    await post(s, `/api/loans/${loan.id}/files`, { file, year: 2025 })
    const saved = await s.api<Loan[]>(`/api/loans?property=${h.a}`)
    const backup = async () => Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const good = await backup()
    await s.api(`/api/loans/${loan.id}`, { method: 'DELETE' })
    assert.equal((await restore(s, good)).status, 200)
    assert.deepEqual(await s.api<Loan[]>(`/api/loans?property=${h.a}`), saved)
    assert.ok(inUploads(s, file))

    // Teile über dem Darlehensbetrag und eine Wohnung eines fremden Objekts: beides sieht kein Fremdschlüssel.
    for (const [breakIt, repair, pattern] of [
      ['UPDATE loans SET amount_cents = 100', 'UPDATE loans SET amount_cents = 30000000', /Teile ergeben/],
      [`UPDATE loan_parts SET property_id = '${h.c}' WHERE unit_id = '${h.b1}'`, `UPDATE loan_parts SET property_id = '${h.b}' WHERE unit_id = '${h.b1}'`, /Wohnung eines anderen Objekts/],
    ] as const) {
      const c = await besideServer(s.dataDir)
      try {
        c.exec(breakIt)
        const bad = await backup()
        c.exec(repair)
        const res = await restore(s, bad)
        assert.equal(res.status, 400, JSON.stringify(res.body))
        assert.match(res.body.error ?? '', pattern)
      } finally { c.close() }
      assert.deepEqual(await s.api<Loan[]>(`/api/loans?property=${h.a}`), saved, 'der Bestand bleibt')
    }
    assert.equal(propertyCents((loanYearShares(saved[0] ?? assert.fail(), 2025)?.parts ?? []).map((p) => ({ ...p, cents: p.balanceCents ?? 0 })), h.a), 0)
  })
})

test('#1312: Ein Darlehen mit Jahreswerten, Sondertilgung und Dokument wechselt in einem Schritt das Haus, nichts geht verloren', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const h = await houses(s)
    const q = `?property=${h.a}`
    const { id } = await post<Loan>(s, `/api/loans${q}`, { label: 'Kauf', amountCents: 10_000_000 })
    await put(s, `/api/loans/${id}/years/2025${q}`, { interestCents: 300_000, principalCents: 200_000, balanceCents: 9_000_000 })
    await post(s, `/api/loans/${id}/repayments${q}`, { kind: 'extra', date: '2025-06-30', amountCents: 50_000 })
    const file = await uploadBelegFile(s, '%PDF-1.4\nvertrag', 'vertrag.pdf', { propertyId: h.a, year: '2025' })
    const before = await post<Loan>(s, `/api/loans/${id}/files${q}`, { file, year: null })
    const splits = [{ validFrom: null, parts: [{ propertyId: h.b, unitId: h.b1, amountCents: null }] }]
    const moved = await put<Loan>(s, `/api/loans/${id}${q}`, { splits, ifUnchanged: before })
    assert.deepEqual(moved, { ...before, splits })
    assert.deepEqual(await s.api<Loan[]>(`/api/loans${q}`), [])
    assert.deepEqual(await s.api<Loan[]>(`/api/loans?property=${h.b}`), [moved])
    assert.ok(inUploads(s, file))
    assert.deepEqual(loanYearShares(moved, 2025)?.parts.map((p) => [p.propertyId, p.unitId, p.interestCents]), [[h.b, h.b1, 300_000]])
  })
})
