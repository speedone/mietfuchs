// Umsatzsteuer, Datenmodell (#316, Plan S1-4.1): Tabellen und Felder, Lesen und Schreiben über die Routen, der
// Schnappschuss mit der Behandlung je Monat, das Archiv der ausgestellten Rechnungen (nur anfügbar, gesperrt nach
// § 14b UStG) über Rücksprung, Backup und Vorversion, Mieterwechsel und Validator.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq, sql } from 'drizzle-orm'
import type { CostItem, MonthVat, Property, Tenancy, TenancyVatStep, Unit } from '../../shared/types.ts'
import type { LegacyCostItem, LegacyUnit, Db } from '../src/store.ts'
import { type Server, besideServer, inDatabase, restore, startServer, startServerIn, storedDb } from '../testing/api.ts'
import { beginGroup, endGroup, ensureJournal } from '../src/db/journal.ts'
import { journalOf, previewOf, restoreSnapshot, revert, revertRaw } from '../testing/revert.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { appendIssuedInvoice, readIssuedInvoices, type NewIssuedInvoice } from '../src/db/issuedInvoices.ts'
import { issuedInvoices, propertyVatStatus, vatStatus } from '../src/db/schema.ts'
import { keepLockedRows, LOCKED_PENDING_FILE, LOCKED_TABLES, lockedRows, readLockedPending } from '../src/retention.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { PRIOR_DIR, priorVersionName } from '../src/db/priorVersions.ts'
import { validateDb } from '../src/legacy/validate.ts'
import { CALENDAR_RULES, periodKey, periodOfKey } from '../../shared/period.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

const option = (from: string): TenancyVatStep => ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null })

async function shop(s: Server, vat?: TenancyVatStep[]): Promise<{ unit: Unit, tenancy: Tenancy }> {
  const unit = await post<Unit>(s, '/api/units', { name: 'Laden', areaM2: 120, participates: true, kind: 'gewerbe' })
  const tenancy = await post<Tenancy>(s, '/api/tenancies', {
    unitId: unit.id, tenantName: 'Bäckerei Korn', persons: 1, start: '2026-01-01', end: null,
    prepayments: [{ from: '2026-01', monthlyCents: 30000 }], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 200000 }],
    ...(vat === undefined ? {} : { vat }),
  })
  return { unit, tenancy }
}

const invoice = (number: string, over: Partial<NewIssuedInvoice> = {}): NewIssuedInvoice => ({
  number, kind: 'B', propertyId: 'objekt-1', tenancyId: 't-weg', period: '2026-01', plantId: null,
  issuedAt: '2026-03-01T10:00:00.000Z', issuedOn: '2026-03-01', corrects: null, reason: null, fingerprint: 'a'.repeat(64),
  model: '{"total":100}', eInvoice: false, ...over,
})
const addInvoice = (s: Server, number: string) => inDatabase(s, (db) => appendIssuedInvoice(db, invoice(number)))
const invoicesOf = (s: Server) => inDatabase(s, (db) => readIssuedInvoices(db))

test('Datenmodell: Steuerstaffel, Bestätigung und Frage 10 am Mietverhältnis werden gespeichert und gelesen', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await shop(s, [option('2026-07')])
    const saved = await s.api<Tenancy>(`/api/tenancies/${tenancy.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        vatConfirmations: [{ year: 2026, answer: 'yes', confirmedOn: '2026-07-01' }],
        prepaymentInvoiced: [{ from: '2026-07', answer: 'no' }, { from: '2026-07', answer: 'yes', scope: 'heating' }],
      }),
    })
    assert.deepEqual(saved.vat, [option('2026-07')])
    assert.deepEqual(saved.vatConfirmations, [{ year: 2026, answer: 'yes', areaM2: null, confirmedOn: '2026-07-01' }])
    assert.deepEqual(saved.prepaymentInvoiced, [{ from: '2026-07', answer: 'no' }, { from: '2026-07', answer: 'yes', scope: 'heating' }])
    // Ohne Angabe fehlen die Felder ganz, ein Bestand ohne Umsatzsteuer liest sich wie vorher.
    const plain = await post<Tenancy>(s, '/api/tenancies', { ...tenancy, id: undefined, vat: undefined, vatConfirmations: undefined, prepaymentInvoiced: undefined, tenantName: 'Ohne', start: '2027-01-01' })
    for (const key of ['vat', 'vatConfirmations', 'prepaymentInvoiced', 'code']) assert.equal(key in plain, false, key)
  } finally {
    s.stop()
  }
})

test('Datenmodell: „nur ein Teil der Räume“ wird noch nicht angenommen (E4), eine unbekannte Behandlung auch nicht', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await shop(s)
    const partial = await send(s, 'PUT', `/api/tenancies/${tenancy.id}`, { vatConfirmations: [{ year: 2026, answer: 'partial', confirmedOn: '2026-07-01' }] })
    assert.equal(partial.status, 400)
    assert.match(((await partial.json()) as { error: string }).error, /Teil der Räume/)
    const unknown = await send(s, 'PUT', `/api/tenancies/${tenancy.id}`, { vat: [{ ...option('2026-07'), treatment: 'halb' }] })
    assert.equal(unknown.status, 400)
    const consent = await send(s, 'PUT', `/api/tenancies/${tenancy.id}`, { vat: [{ ...option('2026-07'), consentOn: '2026-07-01' }] })
    assert.equal(consent.status, 400, 'die Zustimmung des Finanzamts gehört nur zur Rücknahme')
    const stored = (await s.api<Tenancy[]>('/api/tenancies')).find((t) => t.id === tenancy.id) ?? assert.fail('Mietverhältnis fehlt')
    assert.equal('vat' in stored, false)
  } finally {
    s.stop()
  }
})

test('Datenmodell: Schnappschuss löst die Staffeln auf (Juni steuerfrei, Juli mit Option)', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await shop(s, [option('2026-07')])
    // Die Option schreibt den Status selbst (E6, S1-4.2).
    const stock = await storedDb(s)
    assert.deepEqual(stock.landlordVatStatus, [{ from: '2026-07-01', status: 'regular' }])
    const period = periodOfKey(CALENDAR_RULES, periodKey('2026-01')) ?? assert.fail('kein Zeitraum 2026')
    const snap = snapshotFor(stock, 'objekt-1', period)
    const t = snap.tenancies.find((x) => x.id === tenancy.id) ?? assert.fail('Mietverhältnis fehlt im Schnappschuss')
    const months = t.vatMonths ?? assert.fail('keine Behandlung je Monat')
    // Die Monate des Zeitraums und darüber hinaus (S1-5: die Tilgung des Mietkontos läuft über die Jahre).
    assert.deepEqual(months.slice(0, 12).map((m) => m.month), ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) => `2026-${m}`))
    const at = (m: string): MonthVat => months.find((x) => x.month === m) ?? assert.fail(`Monat ${m} fehlt`)
    assert.equal(at('2026-06').taxable, false)
    assert.equal(at('2026-07').taxable, true)
    assert.equal(at('2026-07').rate, 19)
  } finally {
    s.stop()
  }
})

test('Datenmodell: Objekt mit eigenem Status schreibt den Status am Objekt, der Schnappschuss nimmt ihn (E6)', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await shop(s, [option('2026-01')])
    // Die Option hat in den Einstellungen regelbesteuert gesetzt (E6); hier gilt dort Kleinunternehmer.
    await inDatabase(s, async (db) => {
      await db.delete(vatStatus)
      await db.insert(vatStatus).values({ from: '2026-01-01', status: 'smallBusiness' })
    })
    // Der Wechsel berührt das Mietverhältnis mit Option: bestätigt (S1-4.2).
    const saved = await s.api<Property>('/api/properties/objekt-1', {
      method: 'PUT', body: JSON.stringify({ ownVatEntity: true, vatStatus: [{ from: '2026-01-01', status: 'regular' }], taxNumber: ' 21/815/08150 ', confirmVatStatus: true }),
    })
    assert.equal(saved.ownVatEntity, true)
    assert.deepEqual(saved.vatStatus, [{ from: '2026-01-01', status: 'regular' }])
    assert.equal(saved.taxNumber, '21/815/08150')
    assert.deepEqual(await inDatabase(s, (db) => db.select().from(propertyVatStatus)), [{ propertyId: 'objekt-1', from: '2026-01-01', status: 'regular' }])
    const period = periodOfKey(CALENDAR_RULES, periodKey('2026-01')) ?? assert.fail('kein Zeitraum 2026')
    const t = snapshotFor(await storedDb(s), 'objekt-1', period).tenancies.find((x) => x.id === tenancy.id) ?? assert.fail('Mietverhältnis fehlt')
    assert.equal(t.vatMonths?.[0]?.taxable, true, 'regelbesteuert am Objekt geht vor dem Kleinunternehmer der Einstellungen')
  } finally {
    s.stop()
  }
})

test('Datenmodell: zwei Statusstufen der Einstellungen am selben Tag lehnt die Datenbank ab (E23)', async () => {
  const s = await startServer()
  try {
    await assert.rejects(inDatabase(s, (db) => db.insert(vatStatus).values([{ from: '2026-01-01', status: 'regular' }, { from: '2026-01-01', status: 'none' }])))
    // Die Datenbank prüft die Form des Tages (wie überall im Schema), den Kalendertag das Repository.
    await assert.rejects(inDatabase(s, (db) => db.insert(vatStatus).values({ from: '1.1.2026', status: 'regular' })), 'kein Tag JJJJ-MM-TT')
  } finally {
    s.stop()
  }
})

test('Datenmodell: enthaltene Steuer größer als der Betrag wird abgelehnt, im Repository und in der Datenbank', async () => {
  const s = await startServer()
  try {
    const base = { period: '2026-01', category: 'Hauswart', description: 'Hauswart', amountCents: 238000, key: 'area' }
    const tooMuch = await send(s, 'POST', '/api/costItems?property=objekt-1', { ...base, inputVatCents: 238001 })
    assert.equal(tooMuch.status, 400)
    const mismatch = await send(s, 'POST', '/api/costItems?property=objekt-1', {
      ...base, inputVatCents: 38000, inputVatByRate: [{ rate: 19, included: true, netCents: 200000, vatCents: 37999 }],
    })
    assert.equal(mismatch.status, 400)
    const ok = await post<CostItem>(s, '/api/costItems?property=objekt-1', {
      ...base, inputVatCents: 38000, inputVatByRate: [{ rate: 19, included: true, netCents: 200000, vatCents: 38000 }], invoiceDate: '2026-02-03',
    })
    assert.equal(ok.inputVatCents, 38000)
    assert.deepEqual(ok.inputVatByRate, [{ rate: 19, included: true, netCents: 200000, vatCents: 38000 }])
    assert.equal(ok.invoiceDate, '2026-02-03')
    await assert.rejects(inDatabase(s, (db) => db.run(sql`UPDATE cost_items SET input_vat_cents = 238001 WHERE id = ${ok.id}`)))
    // Gutschrift: spiegelbildlich.
    const credit = await post<CostItem>(s, '/api/costItems?property=objekt-1', { ...base, amountCents: -11900, inputVatCents: -1900 })
    assert.equal(credit.inputVatCents, -1900)
    const plain = await post<CostItem>(s, '/api/costItems?property=objekt-1', base)
    for (const key of ['inputVatCents', 'inputVatByRate', 'invoiceDate']) assert.equal(key in plain, false, key)
  } finally {
    s.stop()
  }
})

test('Datenmodell: Mieterwechsel übernimmt keine Steuerangaben (Stelle 58)', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await shop(s, [option('2026-01')])
    const res = await send(s, 'POST', `/api/tenancies/${tenancy.id}/change`, {
      end: '2026-06-30', readings: [],
      newTenancy: { tenantName: 'Café Mohn', persons: 1, start: '2026-07-01', vat: [option('2026-07')], vatConfirmations: [{ year: 2026, answer: 'yes', confirmedOn: '2026-07-01' }], prepaymentInvoiced: [{ from: '2026-07', answer: 'yes' }] },
    })
    assert.equal(res.status, 200, await res.clone().text())
    const next = (await s.api<Tenancy[]>('/api/tenancies')).find((t) => t.tenantName === 'Café Mohn') ?? assert.fail('Nachmieter fehlt')
    for (const key of ['vat', 'vatConfirmations', 'prepaymentInvoiced']) assert.equal(key in next, false, key)
    const before = (await s.api<Tenancy[]>('/api/tenancies')).find((t) => t.id === tenancy.id) ?? assert.fail('Vormieter fehlt')
    assert.deepEqual(before.vat, [option('2026-01')], 'der Vormieter behält seine Angaben')
  } finally {
    s.stop()
  }
})

// ---------- Archiv der ausgestellten Rechnungen ----------

test('Archiv: nur anfügbar, die Sperre rechnet sich aus der Ausstellung, LOCKED_TABLES kennt die Tabelle', async () => {
  assert.deepEqual([...LOCKED_TABLES], ['documents', 'issued_invoices'])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-vat-model-'))
  const opened = await openFreshDatabase(dir)
  try {
    const row = await opened.write((db) => appendIssuedInvoice(db, invoice('R-2026-0001')))
    assert.equal(row.lockedUntil, '2034-12-31')
    assert.equal(row.lockRule, 'ustg.invoice-retention-years')
    await assert.rejects(opened.write((db) => appendIssuedInvoice(db, invoice('R-2026-0001'))), 'eine Nummer kommt nicht wieder')
    await assert.rejects(opened.write((db) => appendIssuedInvoice(db, invoice('R-2026-0002', { kind: 'K' }))), 'eine Berichtigung nennt die berichtigte Rechnung')
    // Gelöscht und geändert (wie ein Rücksprung oder ein älterer Stand es täte): beides kommt zurück, wie es war.
    await opened.write((db) => appendIssuedInvoice(db, invoice('R-2026-0003')))
    const locked = await opened.read((db) => lockedRows(db, '2026-12-06'))
    assert.deepEqual(locked.issued_invoices.map((r) => r.number), ['R-2026-0001', 'R-2026-0003'])
    await opened.write(async (db) => {
      await db.delete(issuedInvoices).where(eq(issuedInvoices.number, 'R-2026-0001'))
      await db.update(issuedInvoices).set({ fingerprint: 'b'.repeat(64) }).where(eq(issuedInvoices.number, 'R-2026-0003'))
    })
    const kept = await opened.write((db) => keepLockedRows(db, locked))
    assert.deepEqual(kept, { documents: 0, invoices: 2 })
    assert.deepEqual(await opened.read((db) => readIssuedInvoices(db)), locked.issued_invoices)
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Archiv: eine Sperrliste aus 0.22 (reine Liste der Dokumente) wird weiter gelesen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-vat-model-'))
  try {
    fs.writeFileSync(path.join(dir, LOCKED_PENDING_FILE), JSON.stringify([{ id: 'd1' }]))
    const pending = readLockedPending(dir)
    assert.deepEqual(pending.documents.map((d) => d.id), ['d1'])
    assert.deepEqual(pending.issued_invoices, [])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// Die Rechnung entsteht in einer erfassten Gruppe des Verlaufs, und genau diese Gruppe wird zurückgenommen (Durchsicht
// S1-4): Ohne die Sperre (`keepLockedRows` in retention.ts) nähme der Rücksprung die Zeile weg.
async function addInvoiceJournaled(s: Server, number: string): Promise<void> {
  const connection = await besideServer(s.dataDir)
  try {
    ensureJournal(connection)
    const steps = Number(connection.rows('SELECT count(*) FROM __drizzle_migrations')[0]?.[0] ?? 0)
    const group = await beginGroup(connection.db, { method: 'POST', route: '/test/rechnung', description: 'Rechnung ausgestellt', subjectTable: 'issued_invoices', scope: {}, requestId: 'test-rechnung' }, steps, new Date())
    await appendIssuedInvoice(connection.db, invoice(number))
    await endGroup(connection.db, group)
  } finally {
    connection.close()
  }
}

// D4 (#316): Über das Ausstellen führt kein Rücksprung mehr; die Zeile bleibt so oder so.
test('Archiv: kein Rücksprung über das Ausstellen, die Rechnung bleibt stehen', async () => {
  const s = await startServer()
  try {
    await shop(s)
    await addInvoiceJournaled(s, 'R-2026-0001')
    const [entry] = await journalOf(s, '?limit=1')
    if (entry === undefined) return assert.fail('Gruppe der Rechnung fehlt')
    assert.equal(entry.description, 'Rechnung ausgestellt')
    const preview = await previewOf(s, entry.id)
    assert.ok(preview.refusals.some((r) => r.includes('stellt eine Rechnung aus')), JSON.stringify(preview.refusals))
    assert.equal((await revertRaw(s, entry.id, 'including', preview.token)).status, 409)
    assert.deepEqual((await invoicesOf(s)).map((r) => r.number), ['R-2026-0001'])
  } finally {
    s.stop()
  }
})

test('Archiv: ein Backup ohne die Rechnung bringt sie nicht weg, gesperrte Zeilen kommen mit', async () => {
  const s = await startServer()
  try {
    await shop(s)
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const row = await addInvoice(s, 'R-2026-0001')
    const r = await restore(s, backup)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.ok(JSON.stringify(r.body).includes('Eine ausgestellte Rechnung in der Aufbewahrungsfrist bleibt erhalten.'), JSON.stringify(r.body))
    assert.deepEqual(await invoicesOf(s), [row])
  } finally {
    s.stop()
  }
})

test('Archiv: eine Vorversion von vor der Rechnung behält die Archivzeilen', async () => {
  const s = await startServer()
  try {
    await shop(s)
    const name = priorVersionName(new Date(Date.now() - 24 * 60 * 60 * 1000))
    fs.mkdirSync(path.join(s.dataDir, PRIOR_DIR), { recursive: true })
    const target = path.join(s.dataDir, PRIOR_DIR, name)
    await inDatabase(s, (db) => db.run(sql.raw(`VACUUM INTO '${target.replaceAll("'", "''")}'`)))
    const row = await addInvoice(s, 'R-2026-0001')
    await restoreSnapshot(s, name)
    assert.deepEqual(await invoicesOf(s), [row])
  } finally {
    s.stop()
  }
})

test('Archiv: Einspielen in einen leeren Datenordner bringt das Archiv vollständig mit', async () => {
  const s = await startServer()
  let backup: Buffer
  let rows: Awaited<ReturnType<typeof invoicesOf>>
  try {
    await shop(s)
    await addInvoice(s, 'R-2026-0001')
    await addInvoice(s, 'R-2026-0002')
    rows = await invoicesOf(s)
    backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
  } finally {
    s.stop()
  }
  const fresh = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')))
  try {
    const r = await restore(fresh, backup)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.deepEqual(await invoicesOf(fresh), rows)
  } finally {
    fresh.stop()
  }
})

// Mit einer geltenden Rechnung (B, H, K) lehnt der Wechsel seit der Integrationsdurchsicht Daten S1-10, 2 ab
// (db-wohnung-verschieben.test.ts); eine Zeile der Art D hält ihn nicht an und bleibt hier der Fall.
test('Archiv: eine verschobene Wohnung macht Archivzeilen nicht zur Verletzung über Objekte', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await shop(s)
    await inDatabase(s, (db) => appendIssuedInvoice(db, invoice('R-2026-0001', { tenancyId: tenancy.id, kind: 'D' })))
    const other = await post<Property>(s, '/api/properties', { name: 'Gartenweg 3', kind: 'mfh', address: 'Gartenweg 3' })
    const moved = await send(s, 'PUT', `/api/units/${unit.id}`, { propertyId: other.id })
    assert.equal(moved.status, 200, await moved.clone().text())
    assert.equal((await invoicesOf(s))[0]?.propertyId, 'objekt-1', 'die ausgestellte Rechnung bleibt, wie sie ausgestellt wurde')
  } finally {
    s.stop()
  }
})

// ---------- Validator ----------

const legacyDb = (tenancyExtra: Record<string, unknown> = {}, costExtra: Record<string, unknown> = {}): unknown => {
  const unit: LegacyUnit = { id: 'u1', name: 'Laden', areaM2: 80, participates: true }
  const cost: LegacyCostItem = { id: 'c1', year: 2026, category: 'Hauswart', description: 'Hauswart', amountCents: 238000, key: 'area' }
  const tenancy: Tenancy = {
    id: 't1', unitId: 'u1', tenantName: 'Korn', persons: 1, personHistory: [{ from: '2026-01-01', persons: 1 }], start: '2026-01-01', end: null,
    prepayments: [{ from: '2026-01', monthlyCents: 30000 }], prepaymentOverrides: {}, baseRents: [],
  }
  const db: Db = {
    settings: { houseName: 'Haus', address: 'Weg 1', landlordName: 'V', iban: '', paymentDeadlineDays: 30, ollamaUrl: 'http://localhost:11434', ollamaModel: '' },
    units: [unit], tenancies: [tenancy], costItems: [cost], meters: [], readings: [], payments: [], closedSettlements: [],
  }
  return { ...db, tenancies: [{ ...tenancy, ...tenancyExtra }], costItems: [{ ...cost, ...costExtra }] }
}

test('Validator: ein alter Bestand ohne die Felder wird hingenommen', () => {
  assert.deepEqual(validateDb(legacyDb()).problems, [])
  assert.deepEqual(validateDb(legacyDb({ vat: [option('2026-01')] }, { inputVatCents: 38000, inputVatByRate: [{ rate: 19, included: true, netCents: 200000, vatCents: 38000 }] })).problems, [])
})

test('Validator: unbekannte Behandlung wird abgelehnt', () => {
  const { problems } = validateDb(legacyDb({ vat: [{ ...option('2026-01'), treatment: 'halb' }] }))
  assert.equal(problems.length, 1)
  assert.match(problems[0]?.reason ?? '', /keine bekannte Behandlung/)
})

test('Validator: Umsatzsteuer je Satz, die nicht die Summe ergibt, wird abgelehnt', () => {
  const { problems } = validateDb(legacyDb({}, { inputVatCents: 38000, inputVatByRate: [{ rate: 19, included: true, netCents: 200000, vatCents: 37999 }] }))
  assert.equal(problems.length, 1)
  assert.match(problems[0]?.reason ?? '', /ergibt zusammen nicht/)
})
