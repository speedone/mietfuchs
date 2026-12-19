// Rechnung und E-Rechnung beim Abschluss (#316, Plan S1-7.1; Spezifikation 5.6, 6.3, 8): Archivzeile, Dokument der
// E-Rechnung mit Sperre, „Rechnung ausstellen“ nach dem Abschluss, lesbare Fassung als PDF, ZIP.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { sql } from 'drizzle-orm'
import type { EInvoiceView, Property, Settlement, Statement, Tenancy, TenancyVatStep, Unit } from '../../shared/types.ts'
import { type Server, inDatabase, jsonOf, removeDataDir, restore, startServerIn } from '../testing/api.ts'
import { documents, issuedInvoices } from '../src/db/schema.ts'
import { documentPath } from '../src/documents.ts'
import { readModel } from '../src/eInvoice/read.ts'
import { newest, previewOf, revertRaw } from '../testing/revert.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { transactionRemovingOnRollback } from '../src/invoice.ts'

const TODAY = '2027-01-15'
type Closed = Settlement & { invoicePending?: { tenancyId: string; notices: { code: string; text: string }[] }[] }
type CloseBody = { invoices: { issued: string[]; pending: { tenancyId: string; notices: { code: string; text: string }[] }[] } }

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const opted: TenancyVatStep = { from: '2025-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }

async function withServer(fn: (s: Server) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-rechnung-'))
  const s = await startServerIn(dir, { NKA_TEST_TODAY: TODAY })
  try { await fn(s) } finally { s.stop(); removeDataDir(dir) }
}

// Laden mit Option (Umstieg auf netto bestätigt) und eine Wohnung; Kosten `amountCents` mit 19 % enthaltener Steuer.
async function shopAndFlat(s: Server, o: { taxNumber?: string | null; answer?: 'yes' | 'no' | 'unknown' | null; amountCents?: number } = {}): Promise<{ shop: Tenancy; flat: Tenancy }> {
  const settings = { vatStatus: [{ from: '2025-01-01', status: 'regular' }], landlordName: 'Erna Eigen', landlordAddress: 'Lindenweg 2, 12345 Musterstadt', taxNumber: o.taxNumber === undefined ? '12/345/67890' : o.taxNumber }
  assert.equal((await send(s, 'PUT', '/api/settings', settings)).status, 200)
  const [property] = await s.api<Property[]>('/api/properties')
  assert.equal((await send(s, 'PUT', `/api/properties/${property.id}`, { ...property, address: 'Hauptstr. 5, 12345 Musterstadt' })).status, 200)
  const laden = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }) })
  const wohnung = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 100, participates: true, kind: 'wohnung' }) })
  const answer = o.answer === undefined ? 'yes' : o.answer
  const shop = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
    unitId: laden.id, tenantName: 'Bäckerei Korn GmbH', persons: 1, start: '2025-01-01', end: null,
    prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [], vat: [opted],
    ...(answer === null ? {} : { prepaymentInvoiced: [{ from: '2025-01', answer }] }),
  }) })
  assert.equal((await send(s, 'PUT', `/api/tenancies/${shop.id}/vat-convert`, { from: '2025-01' })).status, 200)
  const flat = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
    unitId: wohnung.id, tenantName: 'Erika Muster', persons: 2, start: '2025-01-01', end: null,
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [],
  }) })
  const amountCents = o.amountCents ?? 476000
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Hauswart', description: 'Hauswart', amountCents, key: 'area', inputVatCents: Math.round((amountCents * 19) / 119) }) })
  return { shop, flat }
}
const close = async (s: Server): Promise<CloseBody> => {
  const res = await send(s, 'POST', '/api/settlement/2025/close', {})
  assert.equal(res.status, 201, await res.clone().text())
  return jsonOf<CloseBody>(res)
}
const statementOf = (st: Settlement, id: string): Statement => st.statements.find((x) => x.tenancyId === id) ?? assert.fail(`Statement ${id} fehlt`)

test('Abschluss stellt die E-Rechnung aus: Archivzeile B, Dokument e-rechnung gesperrt bis 2035, XML zurückgelesen', async () => {
  await withServer(async (s) => {
    const { shop, flat } = await shopAndFlat(s)
    const body = await close(s)
    assert.equal(body.invoices.issued.length, 1)
    assert.deepEqual(body.invoices.pending, [])
    const [number] = body.invoices.issued
    assert.match(number, /^[A-Z2-9]{4}-B-2025-[A-Z2-9]{4}-\d{14}$/)
    const rows = await inDatabase(s, (db) => db.select().from(issuedInvoices))
    assert.equal(rows.length, 1)
    assert.deepEqual([rows[0].kind, rows[0].tenancyId, rows[0].period, rows[0].eInvoice, rows[0].lockedUntil, rows[0].corrects], ['B', shop.id, '2025-01', true, '2035-12-31', null])
    const docs = await inDatabase(s, (db) => db.select().from(documents))
    const doc = docs.find((d) => d.kind === 'e-rechnung') ?? assert.fail('Dokument e-rechnung fehlt')
    assert.deepEqual([doc.issuedInvoiceNumber, doc.lockedUntil, doc.tenancyId], [number, '2035-12-31', shop.id])
    const settlement = await s.api<Settlement>('/api/settlement/2025')
    const st = statementOf(settlement, shop.id)
    assert.equal(st.invoice?.number, number)
    assert.equal(st.invoice?.eInvoiceFile, doc.file)
    assert.equal(statementOf(settlement, flat.id).invoice, undefined, 'Wohnungsmieter bekommen keine Rechnung')
    const charge = st.charge ?? assert.fail('charge fehlt')
    const xml = fs.readFileSync(documentPath(s.dataDir, doc.file ?? '') ?? assert.fail('Pfad'), 'utf8')
    const back = readModel(xml, 'cii')
    assert.equal(back.number, number)
    assert.equal(back.totals.taxInclusive, charge.costsCents)
    assert.equal(back.totals.prepaid, charge.prepayment.grossCents)
    assert.equal(back.totals.payable, charge.costsCents - charge.prepayment.grossCents)
    assert.equal((settlement.letters ?? {})[shop.id]?.values.Rechnungsnummer, number, 'die Nummer im eingefrorenen Anschreiben')
  })
})

test('Fehlende Steuernummer: Abschluss läuft, Rechnung wartet; danach „Rechnung ausstellen“', async () => {
  await withServer(async (s) => {
    const { shop } = await shopAndFlat(s, { taxNumber: null })
    const body = await close(s)
    assert.deepEqual(body.invoices.issued, [])
    const [p] = body.invoices.pending
    assert.equal(p?.tenancyId, shop.id)
    assert.match(p.notices[0].text, /Steuernummer oder USt-IdNr\./)
    const settlement = await s.api<Closed>('/api/settlement/2025')
    assert.ok(settlement.closed)
    assert.equal(statementOf(settlement, shop.id).invoice, undefined, 'ohne Nummer druckt die Abrechnung den Vermerk')
    assert.equal(settlement.invoicePending?.[0]?.notices[0]?.code, 'vat.invoice-data-missing')
    assert.equal((await inDatabase(s, (db) => db.select().from(issuedInvoices))).length, 0)
    assert.equal((await send(s, 'PUT', '/api/settings', { taxNumber: '12/345/67890' })).status, 200)
    const res = await send(s, 'POST', '/api/settlement/2025/invoices')
    assert.equal(res.status, 201)
    const [number] = (await jsonOf<{ issued: string[] }>(res)).issued
    const after = await s.api<Closed>('/api/settlement/2025')
    assert.equal(statementOf(after, shop.id).invoice?.number, number)
    assert.deepEqual(after.invoicePending, [])
    const again = await send(s, 'POST', '/api/settlement/2025/invoices')
    assert.equal(again.status, 200, 'eine zweite Rechnung entsteht nicht')
    assert.equal((await inDatabase(s, (db) => db.select().from(issuedInvoices))).length, 1)
  })
})

test('Frage 10 „Weiß ich nicht“: keine Rechnung, mit dem Satz zum Mietvertrag', async () => {
  await withServer(async (s) => {
    const { shop } = await shopAndFlat(s, { answer: 'unknown' })
    const body = await close(s)
    assert.deepEqual(body.invoices.issued, [])
    assert.equal(body.invoices.pending[0]?.tenancyId, shop.id)
    assert.match(body.invoices.pending[0].notices[0].text, /Bitte sehen Sie im Mietvertrag nach oder fragen Sie Ihren Steuerberater\./)
  })
})

type InvoiceModelView = { number: string; eInvoice: boolean; intact: boolean; hasPdf: boolean; view: EInvoiceView; model: { charge: { costsCents: number } } }
const PDF = Buffer.from('%PDF-1.7\n%Rechnung\n')
const postPdf = (s: Server, number: string) => fetch(`${s.base}/api/invoices/${number}/pdf`, { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: PDF })
const zipNames = async (s: Server, number: string): Promise<string[]> => {
  const res = await fetch(`${s.base}/api/invoices/${number}/zip`)
  assert.equal(res.status, 200)
  return new AdmZip(Buffer.from(await res.arrayBuffer())).getEntries().map((e) => e.entryName).sort()
}

test('Kleinbetrag bis 250,00 €: keine E-Rechnung, lesbare Fassung aus dem Modell, einmal abgelegt und gesperrt', async () => {
  await withServer(async (s) => {
    await shopAndFlat(s, { amountCents: 40000 })
    const [number] = (await close(s)).invoices.issued
    assert.ok(number)
    const [row] = await inDatabase(s, (db) => db.select().from(issuedInvoices))
    assert.equal(row.eInvoice, false)
    assert.deepEqual((await inDatabase(s, (db) => db.select().from(documents))).filter((d) => d.issuedInvoiceNumber === number), [], 'das Dokument entsteht erst mit der PDF')
    const model = await s.api<InvoiceModelView>(`/api/invoices/${number}/model`)
    assert.deepEqual([model.number, model.eInvoice, model.intact, model.hasPdf], [number, false, true, false])
    assert.ok(model.model.charge.costsCents <= 25000)
    // E8: die Ansicht entsteht aus dem Modell, nicht aus einer abgelegten XML
    assert.equal(model.view.invoice.number, number)
    assert.equal(model.view.invoice.totals.taxInclusive, model.model.charge.costsCents)
    assert.equal(model.view.invoice.sellerTaxNumber, '12/345/67890')
    assert.equal((await postPdf(s, number)).status, 201)
    const pdfDoc = (await inDatabase(s, (db) => db.select().from(documents))).find((d) => d.issuedInvoiceNumber === number) ?? assert.fail('PDF fehlt')
    assert.deepEqual([pdfDoc.kind, pdfDoc.lockedUntil], ['rechnung', '2035-12-31'])
    assert.equal((await postPdf(s, number)).status, 409)
    assert.equal((await s.api<InvoiceModelView>(`/api/invoices/${number}/model`)).hasPdf, true)
    assert.deepEqual(await zipNames(s, number), [`Rechnung ${number}.pdf`])
    assert.equal((await fetch(`${s.base}/api/invoices/XXXX-B-2025-XXXX-20270101000000/model`)).status, 404)
    assert.equal((await fetch(`${s.base}/api/invoices/${number}/pdf`, { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: 'keine PDF' })).status, 400)
  })
})

test('ZIP enthält XML und PDF nach dem Ablegen der lesbaren Fassung', async () => {
  await withServer(async (s) => {
    await shopAndFlat(s)
    const [number] = (await close(s)).invoices.issued
    assert.deepEqual(await zipNames(s, number), [`E-Rechnung ${number}.xml`])
    // Die lesbare Fassung entsteht aus der zurückgelesenen XML (Plan S1-7.1)
    const model = await s.api<InvoiceModelView>(`/api/invoices/${number}/model`)
    assert.deepEqual([model.eInvoice, model.hasPdf], [true, false])
    assert.equal(model.view.invoice.number, number)
    assert.equal(model.view.refusal, null)
    assert.ok(model.view.invoice.notes.some((n) => n.includes('§ 14 Abs. 5 Satz 2 UStG')))
    assert.equal((await postPdf(s, number)).status, 201)
    assert.deepEqual(await zipNames(s, number), [`E-Rechnung ${number}.xml`, `Rechnung ${number}.pdf`])
  })
})

test('D1: lesbare Fassung nach Löschen des Mietverhältnisses: Dokument ohne Bezug (NULL), keine Datei ohne Zeile', async () => {
  await withServer(async (s) => {
    const { shop } = await shopAndFlat(s, { amountCents: 40000 })
    const [number] = (await close(s)).invoices.issued
    assert.equal((await send(s, 'DELETE', '/api/settlement/2025/close')).status, 200)
    assert.equal((await send(s, 'DELETE', `/api/tenancies/${shop.id}`)).status, 200)
    const res = await postPdf(s, number)
    assert.equal(res.status, 201, await res.clone().text())
    const doc = (await inDatabase(s, (db) => db.select().from(documents))).find((d) => d.issuedInvoiceNumber === number) ?? assert.fail('PDF fehlt')
    assert.deepEqual([doc.tenancyId, doc.unitId, doc.kind], [null, null, 'rechnung'])
    const files = fs.readdirSync(path.join(s.dataDir, 'dokumente'))
    assert.deepEqual(files, [doc.file])
  })
})

test('D1: scheitert der Eintrag der lesbaren Fassung in documents, geht die geschriebene PDF wieder weg', async () => {
  await withServer(async (s) => {
    await shopAndFlat(s, { amountCents: 40000 })
    const [number] = (await close(s)).invoices.issued
    const dir = path.join(s.dataDir, 'dokumente')
    const before = fs.existsSync(dir) ? fs.readdirSync(dir) : []
    // Gezielt ungültiger Zustand: Die Datenbank lehnt jede neue Zeile in documents ab.
    await inDatabase(s, (db) => db.run(sql.raw("CREATE TRIGGER d1_block BEFORE INSERT ON documents BEGIN SELECT RAISE(ABORT, 'D1-Probe'); END")))
    const res = await postPdf(s, number)
    assert.ok(res.status >= 500, `${res.status} ${await res.clone().text()}`)
    assert.deepEqual(fs.existsSync(dir) ? fs.readdirSync(dir) : [], before, 'keine Datei ohne Zeile')
    assert.deepEqual((await inDatabase(s, (db) => db.select().from(documents))).filter((d) => d.issuedInvoiceNumber === number), [])
    await inDatabase(s, (db) => db.run(sql.raw('DROP TRIGGER d1_block')))
    assert.equal((await postPdf(s, number)).status, 201, 'danach geht es')
    assert.equal(fs.readdirSync(dir).length, before.length + 1)
  })
})

// Durchsicht nach R1-D6, N5: Die XML der E-Rechnung entsteht im Vorgang des Abschlusses. Scheitert danach etwas im selben
// Vorgang (hier das Einfrieren), rollt die Datenbank zurück; die Datei darf dann nicht ohne Zeile liegen bleiben.
test('N5: scheitert der Abschluss nach dem Ausstellen, geht die geschriebene XML wieder weg', async () => {
  await withServer(async (s) => {
    await shopAndFlat(s)
    const dir = path.join(s.dataDir, 'dokumente')
    const before = fs.existsSync(dir) ? fs.readdirSync(dir) : []
    await inDatabase(s, (db) => db.run(sql.raw("CREATE TRIGGER d1_block BEFORE INSERT ON closed_settlements BEGIN SELECT RAISE(ABORT, 'D1-Probe'); END")))
    const res = await send(s, 'POST', '/api/settlement/2025/close', {})
    assert.ok(res.status >= 500, `${res.status} ${await res.clone().text()}`)
    assert.deepEqual(await inDatabase(s, (db) => db.select().from(issuedInvoices)), [], 'nichts im Archiv')
    assert.deepEqual(fs.existsSync(dir) ? fs.readdirSync(dir) : [], before, 'keine XML ohne Zeile')
    await inDatabase(s, (db) => db.run(sql.raw('DROP TRIGGER d1_block')))
    assert.equal((await close(s)).invoices.issued.length, 1, 'danach geht es')
    assert.equal(fs.readdirSync(dir).length, before.length + 1)
  })
})

// Durchsicht B1: „Rechnung ausstellen“ lief ohne Transaktion. Scheiterte die Rechnung des zweiten Mieters, blieb die des
// ersten im Archiv und als Dokument stehen, nur ihre XML löschte der Wrapper (eine nach § 14b UStG gesperrte Rechnung ohne
// Datei). Jetzt rollt der ganze Vorgang zurück, und nur dann gehen die geschriebenen Dateien weg.
test('B1: scheitert in „Rechnung ausstellen“ die zweite Rechnung, rollt alles zurück: keine Zeile, kein Dokument, keine Datei', async () => {
  await withServer(async (s) => {
    await shopAndFlat(s, { taxNumber: null })
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'Laden 2', areaM2: 100, participates: true, kind: 'gewerbe' }) })
    const second = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
      unitId: unit.id, tenantName: 'Blumen Rot GmbH', persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [], vat: [opted], prepaymentInvoiced: [{ from: '2025-01', answer: 'yes' }],
    }) })
    assert.equal((await send(s, 'PUT', `/api/tenancies/${second.id}/vat-convert`, { from: '2025-01' })).status, 200)
    assert.equal((await close(s)).invoices.pending.length, 2)
    assert.equal((await send(s, 'PUT', '/api/settings', { taxNumber: '12/345/67890' })).status, 200)
    const dir = path.join(s.dataDir, 'dokumente')
    const before = fs.existsSync(dir) ? fs.readdirSync(dir) : []
    await inDatabase(s, (db) => db.run(sql.raw("CREATE TRIGGER b1_block BEFORE INSERT ON issued_invoices WHEN (SELECT count(*) FROM issued_invoices) >= 1 BEGIN SELECT RAISE(ABORT, 'B1-Probe'); END")))
    const res = await send(s, 'POST', '/api/settlement/2025/invoices')
    assert.ok(res.status >= 500, `${res.status} ${await res.clone().text()}`)
    assert.deepEqual(await inDatabase(s, (db) => db.select().from(issuedInvoices)), [], 'keine Zeile der ersten Rechnung')
    assert.deepEqual((await inDatabase(s, (db) => db.select().from(documents))).filter((d) => d.kind === 'e-rechnung'), [], 'kein Dokument ohne Datei')
    assert.deepEqual(fs.existsSync(dir) ? fs.readdirSync(dir) : [], before, 'keine Datei ohne Zeile')
    await inDatabase(s, (db) => db.run(sql.raw('DROP TRIGGER b1_block')))
    const again = await send(s, 'POST', '/api/settlement/2025/invoices')
    assert.equal(again.status, 201)
    const issued = (await jsonOf<{ issued: string[] }>(again)).issued
    assert.equal(issued.length, 2)
    const docs = (await inDatabase(s, (db) => db.select().from(documents))).filter((d) => d.kind === 'e-rechnung')
    assert.equal(docs.length, 2)
    for (const d of docs) assert.ok(fs.existsSync(path.join(dir, d.file ?? '')), `Datei zu ${d.issuedInvoiceNumber}`)
  })
})

// Der Wrapper räumt nur, wenn die Transaktion zurückrollt: Scheitert erst ein Schritt nach dem COMMIT (Nummern der Belege,
// Ordner, Journal; db/open.ts), bleibt die Datei der festgeschriebenen Rechnung.
test('B1: Dateien gehen nur bei zurückgerollter Transaktion weg, nicht bei einem Fehler nach dem COMMIT', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-b1-'))
  try {
    const db = await openFreshDatabase(dir)
    const file = (name: string) => { const f = path.join(dir, name); fs.writeFileSync(f, 'x'); return f }
    const written: string[] = []
    await assert.rejects(transactionRemovingOnRollback(db.db, written, async () => { written.push(file('a.xml')); throw new Error('zurück') }), /zurück/)
    assert.equal(fs.existsSync(path.join(dir, 'a.xml')), false, 'zurückgerollt: Datei weg')
    await assert.rejects((async () => {
      await transactionRemovingOnRollback(db.db, written, async () => { written.push(file('b.xml')) })
      throw new Error('nach dem COMMIT')
    })(), /nach dem COMMIT/)
    assert.equal(fs.existsSync(path.join(dir, 'b.xml')), true, 'festgeschrieben: Datei bleibt')
    db.close()
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('D2: ZIP einer Rechnung bis 250,00 € ohne abgelegte PDF: 409 mit Satz statt leerer Datei', async () => {
  await withServer(async (s) => {
    await shopAndFlat(s, { amountCents: 40000 })
    const [number] = (await close(s)).invoices.issued
    const res = await fetch(`${s.base}/api/invoices/${number}/zip`)
    assert.equal(res.status, 409)
    const { error } = await jsonOf<{ error: string }>(res)
    assert.match(error, /lesbare Fassung/)
    assert.match(error, new RegExp(number))
    assert.equal((await postPdf(s, number)).status, 201)
    assert.deepEqual(await zipNames(s, number), [`Rechnung ${number}.pdf`])
  })
})

test('D3: nach dem Abschluss ausgestellt: Nummer im Anschreiben, im Export, in der Übersicht und in der Abweichung', async () => {
  await withServer(async (s) => {
    const { shop } = await shopAndFlat(s, { taxNumber: null })
    await close(s)
    assert.equal((await send(s, 'PUT', '/api/settings', { taxNumber: '12/345/67890' })).status, 200)
    const [number] = (await jsonOf<{ issued: string[] }>(await send(s, 'POST', '/api/settlement/2025/invoices'))).issued
    assert.ok(number)
    const st = await s.api<Closed & { letters: Record<string, { values: Record<string, string> }> }>('/api/settlement/2025')
    assert.equal(st.letters[shop.id]?.values.Rechnungsnummer, number, 'Anschreiben und Zweck des QR-Codes')
    const ex = await jsonOf<{ statements: { tenancyId: string; invoice?: { number: string } | null }[] }>(await fetch(`${s.base}/api/settlement/2025/export?format=json`))
    assert.equal(ex.statements.find((x) => x.tenancyId === shop.id)?.invoice?.number, number)
    const csv = await (await fetch(`${s.base}/api/settlement-overview?scope=property&period=2025&format=csv`)).text()
    assert.ok(csv.includes(number), 'Übersichts-CSV nennt die Nummer')
    // Abweichung: neue Kosten nach dem Abschluss; die Seite nennt die zu berichtigende Rechnung.
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Gartenpflege', description: 'Garten', amountCents: 11900, key: 'area', inputVatCents: 1900 }) })
    const later = await s.api<Closed & { deviation: { deviations: { tenancyId: string; invoiceNumber?: string }[] } }>('/api/settlement/2025')
    assert.equal(later.deviation.deviations.find((d) => d.tenancyId === shop.id)?.invoiceNumber, number)
  })
})

test('D4: Rücksprung über „Rechnung ausstellen“ abgelehnt, Archiv und Bestand unverändert', async () => {
  await withServer(async (s) => {
    await shopAndFlat(s, { taxNumber: null })
    await close(s)
    assert.equal((await send(s, 'PUT', '/api/settings', { taxNumber: '12/345/67890' })).status, 200)
    const settingsGroup = await newest(s)
    assert.equal((await send(s, 'POST', '/api/settlement/2025/invoices')).status, 201)
    const issueGroup = await newest(s)
    assert.notEqual(issueGroup.id, settingsGroup.id)
    const rowsBefore = await inDatabase(s, (db) => db.select().from(issuedInvoices))
    for (const [id, mode] of [[issueGroup.id, 'including'], [settingsGroup.id, 'after']] as const) {
      const preview = await previewOf(s, id, mode)
      assert.ok(preview.refusals.some((r) => /stellt eine Rechnung aus/.test(r) && /§ 14b UStG/.test(r)), `${mode}: ${JSON.stringify(preview.refusals)}`)
      assert.equal((await revertRaw(s, id, mode, preview.token)).status, 409)
    }
    assert.deepEqual(await inDatabase(s, (db) => db.select().from(issuedInvoices)), rowsBefore)
    assert.equal((await newest(s)).id, issueGroup.id, 'kein Rücksprung im Verlauf')
  })
})

// Integrationsdurchsicht Daten S1-10, 1: Die E-Rechnung liegt als XML in `dokumente/`. Das Wiederherstellen lehnte jedes
// XML dort ab, ein Backup mit ausgestellter Rechnung ließ sich also nicht einspielen. Erlaubt ist ein XML nur, wenn eine
// Zeile der Art „e-rechnung“ im eingespielten Stand genau diese Datei nennt; jedes andere bleibt abgelehnt.
const eInvoiceDoc = async (s: Server) => (await inDatabase(s, (db) => db.select().from(documents))).find((d) => d.kind === 'e-rechnung') ?? assert.fail('Dokument e-rechnung fehlt')
const withEntry = (zip: Buffer, name: string, data: Buffer): Buffer => {
  const z = new AdmZip(zip)
  z.addFile(name, data)
  return z.toBuffer()
}
test('Daten 1: Backup mit E-Rechnung lässt sich wiederherstellen, Datei und Zeile da, Sperre bleibt; ein fremdes XML nicht', async () => {
  await withServer(async (s) => {
    await shopAndFlat(s)
    await close(s)
    const doc = await eInvoiceDoc(s)
    const file = doc.file ?? assert.fail('ohne Datei')
    const xml = fs.readFileSync(documentPath(s.dataDir, file) ?? assert.fail('Pfad'))
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.ok(new AdmZip(backup).getEntries().some((e) => e.entryName === `dokumente/${file}`), 'die XML steht im Backup')
    const r = await restore(s, backup)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    const back = await eInvoiceDoc(s)
    assert.deepEqual([back.id, back.file, back.lockedUntil], [doc.id, file, '2035-12-31'])
    assert.deepEqual(fs.readFileSync(documentPath(s.dataDir, file) ?? assert.fail('Pfad')), xml)
    assert.equal((await inDatabase(s, (db) => db.select().from(issuedInvoices))).length, 1)
    for (const name of ['0123456789abcdef-fremd.xml', `${file.slice(0, 16)}-E-Rechnung_anders.xml`]) {
      const bad = await restore(s, withEntry(backup, `dokumente/${name}`, xml))
      assert.equal(bad.status, 400, name)
      assert.match(bad.body.error ?? '', /ungültigen Eintrag/, name)
    }
  })
})

test('Daten 1: Backup mit E-Rechnung über den Umzug (restore-backup) eingespielt', async () => {
  const sourceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-rechnung-'))
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-rechnung-home-'))
  const zip = path.join(home, 'mietfuchs-backup.zip')
  let file = ''
  const source = await startServerIn(sourceDir, { NKA_TEST_TODAY: TODAY })
  try {
    await shopAndFlat(source)
    await close(source)
    file = (await eInvoiceDoc(source)).file ?? assert.fail('ohne Datei')
    fs.writeFileSync(zip, Buffer.from(await (await fetch(`${source.base}/api/backup`)).arrayBuffer()))
  } finally { source.stop(); removeDataDir(sourceDir) }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-rechnung-'))
  const s = await startServerIn(dir, { NKA_TEST_TODAY: TODAY, NKA_RUNTIME: 'desktop', NKA_TEST_HOME: home, NKA_TEST_OLD_PORT: '9' })
  try {
    const inspected = await send(s, 'POST', '/api/relocation/inspect', { folder: zip })
    assert.equal(inspected.status, 200, await inspected.clone().text())
    const backup = (await jsonOf<{ backup?: { id: string } }>(inspected)).backup ?? assert.fail('kein Backup erkannt')
    const restored = await send(s, 'POST', '/api/relocation/restore-backup', { id: backup.id })
    assert.equal(restored.status, 200, await restored.clone().text())
    const doc = await eInvoiceDoc(s)
    assert.deepEqual([doc.file, doc.lockedUntil], [file, '2035-12-31'])
    assert.ok(fs.existsSync(documentPath(s.dataDir, file) ?? assert.fail('Pfad')), 'die XML liegt im neuen Ordner')
  } finally { s.stop(); removeDataDir(dir); fs.rmSync(home, { recursive: true, force: true }) }
})

// #945: Zahlt der Mieter per Lastschrift, fordert die E-Rechnung bei einer Nachzahlung nicht zur Überweisung auf und nennt
// keinen Tag des Einzugs (Durchsicht M1): Den nennt das Anschreiben, gerechnet vom Datum des Briefs, das nach dem
// Ausstellen noch wechselt (Versanddatum nachgetragen, Druck an einem späteren Tag). Der Zahlungsweg kommt aus dem
// Anschreiben, das mit dem Abschluss einfriert (Durchsicht S1).
const DEBIT_TERMS = 'Der Betrag wird per SEPA-Lastschrift eingezogen; den Tag des Einzugs nennt Ihnen das Anschreiben der Abrechnung.'
const eInvoiceXmlOf = async (s: Server): Promise<string> => {
  const doc = (await inDatabase(s, (db) => db.select().from(documents))).find((d) => d.kind === 'e-rechnung') ?? assert.fail('Dokument e-rechnung fehlt')
  return fs.readFileSync(documentPath(s.dataDir, doc.file ?? '') ?? assert.fail('Pfad'), 'utf8')
}
const setDebit = async (s: Server, t: Tenancy, debit: boolean) =>
  assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}`, { ...(await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id), paymentMethod: debit ? 'lastschrift' : null })).status, 200)
async function nachzahlungShop(s: Server, o: { taxNumber?: string | null; debit: boolean }): Promise<Tenancy> {
  const { shop } = await shopAndFlat(s, { amountCents: 714000, taxNumber: o.taxNumber })
  assert.equal((await send(s, 'PUT', '/api/settings', { iban: 'DE02120300000000202051' })).status, 200)
  if (o.debit) await setDebit(s, shop, true)
  return shop
}

// Fall der Durchsicht: Abschluss und Rechnung am 01.03., der Brief geht erst am 20.03. hinaus (Einzug laut Brief 19.04.).
test('#945 M1: Lastschrift: E-Rechnung ohne Überweisung, ohne IBAN des Vermieters und ohne Tag des Einzugs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-rechnung-'))
  const s = await startServerIn(dir, { NKA_TEST_TODAY: '2027-03-01' })
  try {
    const shop = await nachzahlungShop(s, { debit: true })
    assert.equal((await send(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
    const settlement = await s.api<Settlement>('/api/settlement/2025')
    assert.ok(statementOf(settlement, shop.id).balanceCents < 0, 'Nachzahlung')
    assert.equal((settlement.letters ?? {})[shop.id]?.debit, true)
    const xml = await eInvoiceXmlOf(s)
    assert.ok(!xml.includes('SpecifiedTradeSettlementPaymentMeans'), 'keine Zahlungsanweisung')
    assert.ok(!xml.includes('DE02120300000000202051'), 'keine IBAN des Vermieters')
    const back = readModel(xml, 'cii')
    assert.equal(back.iban, null)
    assert.equal(back.paymentTerms, DEBIT_TERMS)
    assert.ok(!/\d{2}\.\d{2}\.\d{4}/.test(back.paymentTerms ?? ''), 'kein Datum in BT-20')
    for (const d of ['20270315', '15.03.2027', '20270419', '19.04.2027', '20270331', '31.03.2027']) assert.ok(!xml.includes(d), `kein Tag des Einzugs (${d})`)
  } finally { s.stop(); removeDataDir(dir) }
})

test('#945 S1: Überweisung beim Abschluss, danach Lastschrift: „Rechnung ausstellen“ folgt dem eingefrorenen Anschreiben', async () => {
  await withServer(async (s) => {
    const shop = await nachzahlungShop(s, { taxNumber: null, debit: false })
    assert.equal((await send(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
    await setDebit(s, shop, true)
    assert.equal((await send(s, 'PUT', '/api/settings', { taxNumber: '12/345/67890' })).status, 200)
    assert.equal((await send(s, 'POST', '/api/settlement/2025/invoices')).status, 201)
    const settlement = await s.api<Settlement>('/api/settlement/2025')
    assert.equal((settlement.letters ?? {})[shop.id]?.debit, undefined, 'der Brief bleibt bei Überweisung')
    const back = readModel(await eInvoiceXmlOf(s), 'cii')
    assert.equal(back.iban, 'DE02120300000000202051')
    assert.equal(back.paymentTerms, 'Zahlbar innerhalb von 30 Tagen nach Zugang der Rechnung.')
  })
})

test('#945 S1: Lastschrift beim Abschluss, danach Überweisung: „Rechnung ausstellen“ kündigt weiter den Einzug an', async () => {
  await withServer(async (s) => {
    const shop = await nachzahlungShop(s, { taxNumber: null, debit: true })
    assert.equal((await send(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
    await setDebit(s, shop, false)
    assert.equal((await send(s, 'PUT', '/api/settings', { taxNumber: '12/345/67890' })).status, 200)
    assert.equal((await send(s, 'POST', '/api/settlement/2025/invoices')).status, 201)
    const back = readModel(await eInvoiceXmlOf(s), 'cii')
    assert.equal(back.iban, null)
    assert.equal(back.paymentTerms, DEBIT_TERMS)
  })
})

test('#945: Überweisung: E-Rechnung unverändert mit Zahlungsart 58, IBAN des Vermieters und Zahlungsfrist', async () => {
  await withServer(async (s) => {
    await nachzahlungShop(s, { debit: false })
    await close(s)
    const back = readModel(await eInvoiceXmlOf(s), 'cii')
    assert.equal(back.iban, 'DE02120300000000202051')
    assert.equal(back.paymentTerms, 'Zahlbar innerhalb von 30 Tagen nach Zugang der Rechnung.')
  })
})

// Durchsicht S1 des Zweigs: Wiederöffnen, Zahlungsweg umgestellt, neu abgeschlossen: Die geltende Rechnung forderte sonst
// weiter zur Überweisung auf, während der neue Brief den Einzug ankündigt (oder umgekehrt). Es entsteht die Berichtigung.
for (const [from, to] of [[false, true], [true, false]] as const) {
  test(`#945 S1: Wiederöffnen, ${from ? 'Lastschrift → Überweisung' : 'Überweisung → Lastschrift'}, neu abgeschlossen: Berichtigung K mit dem neuen Zahlungsweg`, async () => {
    await withServer(async (s) => {
      const shop = await nachzahlungShop(s, { debit: from })
      await close(s)
      assert.equal((await send(s, 'DELETE', '/api/settlement/2025/close')).status, 200)
      await setDebit(s, shop, to)
      const body = await close(s)
      assert.equal(body.invoices.issued.length, 1, JSON.stringify(body.invoices))
      const rows = await inDatabase(s, (db) => db.select().from(issuedInvoices))
      assert.deepEqual(rows.map((r) => r.kind).sort(), ['B', 'K'])
      const k = rows.find((r) => r.kind === 'K') ?? assert.fail('K fehlt')
      const doc = (await inDatabase(s, (db) => db.select().from(documents))).find((d) => d.kind === 'e-rechnung' && d.issuedInvoiceNumber === k.number) ?? assert.fail('E-Rechnung der K fehlt')
      const back = readModel(fs.readFileSync(documentPath(s.dataDir, doc.file ?? '') ?? assert.fail('Pfad'), 'utf8'), 'cii')
      assert.equal(back.iban, to ? null : 'DE02120300000000202051')
      assert.equal(back.paymentTerms, to ? DEBIT_TERMS : 'Zahlbar innerhalb von 30 Tagen nach Zugang der Rechnung.')
    })
  })
}

test('#945 S1 Gegenprobe: Wiederöffnen ohne Umstellung, neu abgeschlossen: keine Berichtigung', async () => {
  await withServer(async (s) => {
    await nachzahlungShop(s, { debit: true })
    await close(s)
    assert.equal((await send(s, 'DELETE', '/api/settlement/2025/close')).status, 200)
    assert.deepEqual((await close(s)).invoices.issued, [])
    assert.deepEqual((await inDatabase(s, (db) => db.select().from(issuedInvoices))).map((r) => r.kind), ['B'])
  })
})

test('#945 S1 Nachprüfung: Guthaben, Wiederöffnen, Zahlungsweg gewechselt, neu abgeschlossen: keine Berichtigung, kein Hinweis', async () => {
  await withServer(async (s) => {
    const { shop } = await shopAndFlat(s)
    assert.equal((await send(s, 'PUT', '/api/settings', { iban: 'DE02120300000000202051' })).status, 200)
    await close(s)
    assert.ok(statementOf(await s.api<Settlement>('/api/settlement/2025'), shop.id).balanceCents > 0, 'Guthaben')
    assert.equal((await send(s, 'DELETE', '/api/settlement/2025/close')).status, 200)
    await setDebit(s, shop, true)
    const open = await s.api<Closed>('/api/settlement/2025')
    assert.deepEqual(open.invoicePending ?? [], [], 'kein Hinweis vor dem Abschluss')
    const body = await close(s)
    assert.deepEqual(body.invoices.issued, [])
    assert.deepEqual(body.invoices.pending, [])
    assert.deepEqual((await inDatabase(s, (db) => db.select().from(issuedInvoices))).map((r) => r.kind), ['B'])
    const after = await s.api<Closed>('/api/settlement/2025')
    assert.equal((after.letters ?? {})[shop.id]?.debit, true)
    assert.deepEqual(after.invoicePending ?? [], [], 'kein Hinweis nach dem Abschluss')
  })
})

// #1049: Nennt das Anschreiben über `{Zahlungstag}` einen Tag, nennt BT-20 dasselbe Zahlungsziel: den Tag aus dem
// Anschreiben, gerechnet ab seinem Datum. Kein Datum in der Rechnung und kein BT-9 (Fälligkeitsdatum): Das Datum des
// Briefs steht beim Ausstellen nicht fest (Versanddatum nachgetragen, späterer Druck).
const PAY_DAY_TEXT = 'Es ergibt sich eine Nachzahlung von {Betrag}. Bitte überweisen Sie den Betrag bis zum {Zahlungstag} {Konto}.'
const PAY_DAY_TERMS = 'Zahlbar bis zu dem Tag, den das Anschreiben der Abrechnung nennt: 30 Tage nach dem Datum des Anschreibens.'
test('#1049: Anschreiben mit {Zahlungstag}: BT-20 nennt den Tag des Anschreibens, ohne Datum und ohne BT-9', async () => {
  await withServer(async (s) => {
    await nachzahlungShop(s, { debit: false })
    assert.equal((await send(s, 'PUT', '/api/letter-texts', { texts: { backPayment: PAY_DAY_TEXT } })).status, 200)
    await close(s)
    const xml = await eInvoiceXmlOf(s)
    const back = readModel(xml, 'cii')
    assert.equal(back.paymentTerms, PAY_DAY_TERMS)
    assert.equal(back.iban, 'DE02120300000000202051', 'Zahlungsanweisung bleibt')
    assert.ok(!xml.includes('DueDateDateTime'), 'kein Fälligkeitsdatum (BT-9)')
    assert.ok(!/\d{2}\.\d{2}\.\d{4}/.test(back.paymentTerms ?? ''), 'kein Datum in BT-20')
  })
})

test('#1049: „Rechnung ausstellen“ nach dem Abschluss folgt dem eingefrorenen Anschreiben, nicht der heutigen Vorlage', async () => {
  await withServer(async (s) => {
    await nachzahlungShop(s, { taxNumber: null, debit: false })
    assert.equal((await send(s, 'PUT', '/api/letter-texts', { texts: { backPayment: PAY_DAY_TEXT } })).status, 200)
    await close(s)
    assert.equal((await send(s, 'PUT', '/api/letter-texts', { texts: { backPayment: null } })).status, 200)
    assert.equal((await send(s, 'PUT', '/api/settings', { taxNumber: '12/345/67890' })).status, 200)
    assert.equal((await send(s, 'POST', '/api/settlement/2025/invoices')).status, 201)
    assert.equal(readModel(await eInvoiceXmlOf(s), 'cii').paymentTerms, PAY_DAY_TERMS)
  })
})

test('#1049 Gegenprobe: {Zahlungstag} bei Lastschrift ändert nichts (der Baustein der Lastschrift gilt)', async () => {
  await withServer(async (s) => {
    await nachzahlungShop(s, { debit: true })
    assert.equal((await send(s, 'PUT', '/api/letter-texts', { texts: { backPayment: PAY_DAY_TEXT } })).status, 200)
    await close(s)
    assert.equal(readModel(await eInvoiceXmlOf(s), 'cii').paymentTerms, DEBIT_TERMS)
  })
})

// Durchsicht #1049, Befund 1: die Zahlungsfrist aus dem Anschreiben (hier 14 Tage), nicht nur die Vorgabe 30.
test('#1049 Durchsicht: Zahlungsfrist 14 Tage: BT-20 nennt 14 Tage nach dem Datum des Anschreibens', async () => {
  await withServer(async (s) => {
    await nachzahlungShop(s, { debit: false })
    assert.equal((await send(s, 'PUT', '/api/settings', { paymentDeadlineDays: 14 })).status, 200)
    assert.equal((await send(s, 'PUT', '/api/letter-texts', { texts: { backPayment: PAY_DAY_TEXT } })).status, 200)
    await close(s)
    assert.equal(readModel(await eInvoiceXmlOf(s), 'cii').paymentTerms, 'Zahlbar bis zu dem Tag, den das Anschreiben der Abrechnung nennt: 14 Tage nach dem Datum des Anschreibens.')
  })
})

// Durchsicht #1049, Befund 2: Wiederöffnen. Mit geänderten Kosten trägt die Berichtigung K das Zahlungsziel des neuen
// Anschreibens; ohne geänderten Inhalt entsteht keine K, nur weil der Text jetzt {Zahlungstag} nennt (BT-20 ist keine
// Pflichtangabe nach § 14 Abs. 4 UStG).
test('#1049 Durchsicht: Wiederöffnen, Text mit {Zahlungstag}: K nur bei geändertem Inhalt, dann mit dem Tag des Anschreibens', async () => {
  await withServer(async (s) => {
    await nachzahlungShop(s, { debit: false })
    await close(s)
    assert.equal((await send(s, 'DELETE', '/api/settlement/2025/close')).status, 200)
    assert.equal((await send(s, 'PUT', '/api/letter-texts', { texts: { backPayment: PAY_DAY_TEXT } })).status, 200)
    assert.deepEqual((await close(s)).invoices.issued, [], 'nur der Text geändert: keine Berichtigung')
    assert.equal((await send(s, 'DELETE', '/api/settlement/2025/close')).status, 200)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Hauswart', description: 'Nachtrag', amountCents: 119000, key: 'area', inputVatCents: 19000 }) })
    assert.equal((await close(s)).invoices.issued.length, 1)
    const k = (await inDatabase(s, (db) => db.select().from(issuedInvoices))).find((r) => r.kind === 'K') ?? assert.fail('K fehlt')
    const doc = (await inDatabase(s, (db) => db.select().from(documents))).find((d) => d.kind === 'e-rechnung' && d.issuedInvoiceNumber === k.number) ?? assert.fail('E-Rechnung der K fehlt')
    assert.equal(readModel(fs.readFileSync(documentPath(s.dataDir, doc.file ?? '') ?? assert.fail('Pfad'), 'utf8'), 'cii').paymentTerms, PAY_DAY_TERMS)
  })
})

// Durchsicht #1049, Befund 2: Der eigene Text beim Mieter geht der Vorlage vor, auch für BT-20.
test('#1049 Durchsicht: eigener Text des Mieters mit {Zahlungstag}', async () => {
  await withServer(async (s) => {
    const shop = await nachzahlungShop(s, { debit: false })
    assert.equal((await send(s, 'PUT', `/api/settlement/2025/letters/${shop.id}`, { texts: { backPayment: PAY_DAY_TEXT } })).status, 200)
    await close(s)
    assert.equal(readModel(await eInvoiceXmlOf(s), 'cii').paymentTerms, PAY_DAY_TERMS)
  })
})
