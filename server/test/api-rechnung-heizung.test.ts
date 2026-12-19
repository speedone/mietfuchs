// Getrennte Heizkostenabrechnung als eigene Rechnung H (#316, Plan S1-7.3, E27; Spezifikation 0.2 Nr. 6, 5.6, 6.5):
// eigene Nummer, eigene E-Rechnung, Frage 10 eigens für die Heizvorauszahlung, Berichtigung K mit Bezug auf die H.
// Laden (Option) und Wohnung, Heizanlage mit Heizperiode Mai bis April, getrennt abgerechnet ab 05/2024 (Weg d).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import type { CostItem, HeatingPlant, PrepaymentInvoicedStep, PrepaymentStepPlan, Property, SeparatePreview, Settlement, StatementLetter, Tenancy, TenancyVatStep, Unit } from '../../shared/types.ts'
import { type Server, inDatabase, jsonOf, removeDataDir, startServerIn } from '../testing/api.ts'
import { documents, issuedInvoices } from '../src/db/schema.ts'
import { documentPath } from '../src/documents.ts'
import { readModel } from '../src/eInvoice/read.ts'
import { en16931Violations } from '../src/eInvoice/write.ts'
import { toCii, type InvoiceModel } from '../src/invoice.ts'

const TODAY = '2025-09-01'
type Pending = { tenancyId: string; notices: { code: string; text: string }[] }
type Closed = Settlement & { invoicePending?: Pending[] }

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const OPTED: TenancyVatStep = { from: '2024-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }

type Case = { s: Server; shop: Tenancy; flat: Tenancy; plant: HeatingPlant; gas: CostItem }
async function withCase(invoiced: PrepaymentInvoicedStep[], fn: (c: Case) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-rechnung-h-'))
  const s = await startServerIn(dir, { NKA_TEST_TODAY: TODAY })
  try {
    assert.equal((await send(s, 'PUT', '/api/settings', { vatStatus: [{ from: '2024-01-01', status: 'regular' }], landlordName: 'Erna Eigen', landlordAddress: 'Lindenweg 2, 12345 Musterstadt', taxNumber: '12/345/67890' })).status, 200)
    const [property] = await s.api<Property[]>('/api/properties')
    assert.equal((await send(s, 'PUT', `/api/properties/${property.id}`, { ...property, address: 'Hauptstr. 5, 12345 Musterstadt' })).status, 200)
    const unit = (name: string, areaM2: number, kind: string) => s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name, areaM2, participates: true, kind }) })
    const laden = await unit('Laden', 100, 'gewerbe')
    const w1 = await unit('W1', 80, 'wohnung')
    const shop = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
      unitId: laden.id, tenantName: 'Bäckerei Korn GmbH', persons: 0, start: '2024-01-01', end: null,
      prepayments: [{ from: '2024-01', monthlyCents: 35700 }], prepaymentOverrides: {}, baseRents: [], vat: [OPTED], prepaymentInvoiced: invoiced,
    }) })
    const flat = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
      unitId: w1.id, tenantName: 'W1 Muster', persons: 2, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 25000 }], prepaymentOverrides: {}, baseRents: [],
    }) })
    const { plant } = await jsonOf<{ plant: HeatingPlant }>(await send(s, 'POST', '/api/heating-plants', { energy: 'gas', method: 'service' }))
    const rules = { startMonth: 5, changes: [] }
    const pp = await jsonOf<{ token: string }>(await send(s, 'POST', `/api/heating-plants/${plant.id}/period/preview`, { rules }))
    assert.equal((await send(s, 'PUT', `/api/heating-plants/${plant.id}/period`, { rules, answers: { understood: true, token: pp.token } })).status, 200)
    const on = { separate: true, month: '2024-05' }
    const pv = await jsonOf<SeparatePreview>(await send(s, 'POST', `/api/heating-plants/${plant.id}/separate/preview`, on))
    const steps = Object.fromEntries(pv.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, st.tenancyId === shop.id ? 11900 : 8000]))]))
    const sep = await send(s, 'PUT', `/api/heating-plants/${plant.id}/separate`, { ...on, answers: { understood: true, steps, token: pv.token } })
    assert.equal(sep.status, 200, await sep.clone().text())
    const conv = await send(s, 'PUT', `/api/tenancies/${shop.id}/vat-convert`, { from: '2024-01' })
    assert.equal(conv.status, 200, await conv.clone().text())
    const gas = await s.api<CostItem>('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2024-05', category: 'Heizung und Warmwasser', key: 'area', heatingPlantId: plant.id, taxYear: 2025, description: 'Gas', amountCents: 238000, inputVatCents: 38000 }) })
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2024-01', category: 'Hauswart', description: 'Hauswart', amountCents: 119000, key: 'area', inputVatCents: 19000 }) })
    await fn({ s, shop, flat, plant, gas })
  } finally {
    s.stop()
    removeDataDir(dir)
  }
}
const closeHeating = async (c: Case) => {
  const res = await send(c.s, 'POST', `/api/heating-settlement/${c.plant.id}/2024-05/close`, {})
  assert.equal(res.status, 201, await res.clone().text())
  return jsonOf<{ invoices: { issued: string[]; pending: Pending[] } }>(res)
}
const closeOperating = async (c: Case) => {
  const res = await send(c.s, 'POST', '/api/settlement/2024/close', {})
  assert.equal(res.status, 201, await res.clone().text())
  return jsonOf<{ invoices: { issued: string[]; pending: Pending[] } }>(res)
}
const archive = (s: Server) => inDatabase(s, (db) => db.select().from(issuedInvoices))
const yesBoth: PrepaymentInvoicedStep[] = [{ from: '2024-01', answer: 'yes' }, { from: '2024-01', answer: 'yes', scope: 'heating' }]

test('Heizkostenabrechnung des Ladens ist eigene Rechnung H: Archivzeile H mit Anlage, eigene Nummer und E-Rechnung; Wohnung ohne Rechnung', async () => {
  await withCase(yesBoth, async (c) => {
    const { invoices } = await closeHeating(c)
    assert.equal(invoices.issued.length, 1, JSON.stringify(invoices))
    const [h] = invoices.issued
    assert.match(h, /^[A-Z2-9]{4}-H-2024-05-[A-Z2-9]{4}-\d{14}$/)
    const rows = await archive(c.s)
    assert.deepEqual(rows.map((r) => [r.kind, r.plantId, r.tenancyId, r.period]), [['H', c.plant.id, c.shop.id, '2024-05']])
    const model = JSON.parse(rows[0]?.model ?? '{}') as InvoiceModel
    assert.equal(model.charge.outputVatCents > 0, true)
    assert.deepEqual(en16931Violations(toCii(model)), [])
    assert.ok(toCii(model).notes.some((n) => n.includes('Umlage der Heizkosten')), 'die Leistung heißt Heizkosten')
    const doc = (await inDatabase(c.s, (db) => db.select().from(documents))).find((d) => d.issuedInvoiceNumber === h && d.kind === 'e-rechnung') ?? assert.fail('E-Rechnung fehlt')
    assert.equal(readModel(fs.readFileSync(documentPath(c.s.dataDir, doc.file ?? '') ?? assert.fail('Pfad'), 'utf8'), 'cii').typeCode, '380')
    const st = (await c.s.api<Closed>(`/api/heating-settlement/${c.plant.id}/2024-05`)).statements.find((x) => x.tenancyId === c.shop.id)
    assert.deepEqual([st?.invoice?.number, st?.invoice?.kind], [h, 'H'])
    assert.equal((await c.s.api<Closed>(`/api/heating-settlement/${c.plant.id}/2024-05`)).statements.find((x) => x.tenancyId === c.flat.id)?.invoice, undefined)
    // Die Betriebskosten des Ladens bekommen ihre eigene Rechnung B; die H zählt dort nicht als vorhanden.
    const b = await closeOperating(c)
    assert.match(b.invoices.issued[0] ?? '', /-B-2024-/)
    assert.deepEqual((await archive(c.s)).map((r) => r.kind).sort(), ['B', 'H'])
  })
})

test('Frage 10 für die Heizvorauszahlung getrennt: Betriebskosten „Ja“, Heizung „Weiß ich nicht“: B ausgestellt, H wartet', async () => {
  await withCase([{ from: '2024-01', answer: 'yes' }, { from: '2024-01', answer: 'unknown', scope: 'heating' }], async (c) => {
    assert.equal((await closeOperating(c)).invoices.issued.length, 1)
    const open = await c.s.api<Closed>(`/api/heating-settlement/${c.plant.id}/2024-05`)
    assert.equal(open.invoicePending?.find((p) => p.tenancyId === c.shop.id)?.notices[0]?.code, 'vat.prepayment-invoice-unknown', 'vor dem Abschluss angesagt')
    const { invoices } = await closeHeating(c)
    assert.deepEqual(invoices.issued, [])
    assert.equal(invoices.pending.find((p) => p.tenancyId === c.shop.id)?.notices[0]?.code, 'vat.prepayment-invoice-unknown')
    assert.deepEqual((await archive(c.s)).map((r) => r.kind), ['B'])
    // nachgetragen: „Rechnung ausstellen“ an der Heizkostenabrechnung
    assert.equal((await send(c.s, 'PUT', `/api/tenancies/${c.shop.id}`, { prepaymentInvoiced: yesBoth })).status, 200)
    const issued = await send(c.s, 'POST', `/api/heating-settlement/${c.plant.id}/2024-05/invoices`)
    assert.equal(issued.status, 201, await issued.clone().text())
    assert.match((await jsonOf<{ issued: string[] }>(issued)).issued[0] ?? '', /-H-2024-05-/)
  })
})

// Durchsicht B1: „Rechnung ausstellen“ an der Heizkostenabrechnung lief ohne Transaktion; scheiterte der Eintrag des
// Dokuments, blieb die Archivzeile H ohne Dokument und ohne Datei stehen. Jetzt rollt der Vorgang ganz zurück.
test('B1: scheitert in „Rechnung ausstellen“ der Heizkostenabrechnung das Dokument, bleibt keine Archivzeile H zurück', async () => {
  await withCase([{ from: '2024-01', answer: 'yes' }, { from: '2024-01', answer: 'unknown', scope: 'heating' }], async (c) => {
    await closeOperating(c)
    assert.deepEqual((await closeHeating(c)).invoices.issued, [])
    assert.equal((await send(c.s, 'PUT', `/api/tenancies/${c.shop.id}`, { prepaymentInvoiced: yesBoth })).status, 200)
    await inDatabase(c.s, (db) => db.run(sql.raw("CREATE TRIGGER b1_block BEFORE INSERT ON documents WHEN NEW.kind = 'e-rechnung' AND NEW.title LIKE '%-H-%' BEGIN SELECT RAISE(ABORT, 'B1-Probe'); END")))
    const res = await send(c.s, 'POST', `/api/heating-settlement/${c.plant.id}/2024-05/invoices`)
    assert.ok(res.status >= 500, `${res.status} ${await res.clone().text()}`)
    assert.deepEqual((await archive(c.s)).map((r) => r.kind), ['B'], 'keine Zeile H ohne Dokument')
    await inDatabase(c.s, (db) => db.run(sql.raw('DROP TRIGGER b1_block')))
    const again = await send(c.s, 'POST', `/api/heating-settlement/${c.plant.id}/2024-05/invoices`)
    assert.equal(again.status, 201, await again.clone().text())
    assert.deepEqual((await archive(c.s)).map((r) => r.kind).sort(), ['B', 'H'])
  })
})

test('Berichtigung bezieht sich auf H: Wiederöffnen der Heizkostenabrechnung, geänderte Kosten, K mit corrects = H und 384', async () => {
  await withCase(yesBoth, async (c) => {
    const [h] = (await closeHeating(c)).invoices.issued
    assert.equal((await send(c.s, 'DELETE', `/api/heating-settlement/${c.plant.id}/2024-05/close`)).status, 200)
    assert.deepEqual((await closeHeating(c)).invoices.issued, [], 'ohne Änderung keine Berichtigung')
    assert.equal((await send(c.s, 'DELETE', `/api/heating-settlement/${c.plant.id}/2024-05/close`)).status, 200)
    assert.equal((await send(c.s, 'PUT', `/api/costItems/${c.gas.id}`, { amountCents: 249900, inputVatCents: 39900 })).status, 200)
    const [k] = (await closeHeating(c)).invoices.issued
    assert.match(k ?? '', /-K-2024-05-/)
    const row = (await archive(c.s)).find((r) => r.number === k) ?? assert.fail('K fehlt')
    assert.deepEqual([row.kind, row.corrects, row.plantId, row.reason], ['K', h, c.plant.id, 'reopen'])
    const doc = (await inDatabase(c.s, (db) => db.select().from(documents))).find((d) => d.issuedInvoiceNumber === k && d.kind === 'e-rechnung') ?? assert.fail('E-Rechnung fehlt')
    const back = readModel(fs.readFileSync(documentPath(c.s.dataDir, doc.file ?? '') ?? assert.fail('Pfad'), 'utf8'), 'cii')
    assert.equal(back.typeCode, '384')
    assert.equal(back.precedingInvoice?.number, h)
    assert.deepEqual(en16931Violations(toCii(JSON.parse(row.model) as InvoiceModel)), [])
    // Das Anschreiben der getrennten Heizkostenabrechnung nennt die Berichtigung wie das der Abrechnung (G4).
    const view = await c.s.api<Settlement & { letters?: Record<string, StatementLetter> }>(`/api/heating-settlement/${c.plant.id}/2024-05`)
    const hModel = JSON.parse((await archive(c.s)).find((r) => r.number === h)?.model ?? assert.fail('H fehlt')) as InvoiceModel
    assert.deepEqual(view.letters?.[c.shop.id]?.correction, { number: k, corrects: h, correctsOn: hModel.issuedOn, reason: 'reopen', previousBalanceCents: hModel.charge.balance.grossCents, prepaymentVatRefundCents: 0, issuedOn: (JSON.parse(row.model) as InvoiceModel).issuedOn })
    assert.equal(view.letters?.[c.flat.id]?.correction, undefined)
  })
})

// #945 (Durchsicht K2): „Rechnung ausstellen“ an der Heizkostenabrechnung folgt dem Zahlungsweg des eingefrorenen
// Anschreibens, nicht dem heute umgestellten Mietverhältnis (`letters` an `issueForSettlement`).
test('#945: Rechnung H nach dem Abschluss: Zahlungsweg aus dem eingefrorenen Anschreiben, nicht aus dem Mietverhältnis', async () => {
  await withCase([{ from: '2024-01', answer: 'yes' }, { from: '2024-01', answer: 'unknown', scope: 'heating' }], async (c) => {
    await closeOperating(c)
    assert.deepEqual((await closeHeating(c)).invoices.issued, [])
    const frozen = await c.s.api<Settlement>(`/api/heating-settlement/${c.plant.id}/2024-05`)
    assert.equal((frozen.letters ?? {})[c.shop.id]?.debit, undefined, 'eingefroren mit Überweisung')
    assert.equal((await send(c.s, 'PUT', `/api/tenancies/${c.shop.id}`, { prepaymentInvoiced: yesBoth, paymentMethod: 'lastschrift' })).status, 200)
    const issued = await send(c.s, 'POST', `/api/heating-settlement/${c.plant.id}/2024-05/invoices`)
    assert.equal(issued.status, 201, await issued.clone().text())
    const h = (await archive(c.s)).find((r) => r.kind === 'H') ?? assert.fail('H fehlt')
    assert.equal('debit' in (JSON.parse(h.model) as InvoiceModel), false, 'Rechnung H wie der Brief mit Überweisung')
  })
})

// #1050: Die getrennte Heizkostenabrechnung nennt das Ende der folgenden Heizperiode (Rhythmus der Anlage, Mai bis April)
// für den Hinweis zum Monat der neuen Vorauszahlung, offen und abgeschlossen.
test('#1050: Heizkostenabrechnung nennt das Ende der folgenden Heizperiode', async () => {
  await withCase(yesBoth, async (c) => {
    assert.equal((await c.s.api<Closed>(`/api/heating-settlement/${c.plant.id}/2024-05`)).nextPeriodTo, '2026-04-30')
    await closeHeating(c)
    assert.equal((await c.s.api<Closed>(`/api/heating-settlement/${c.plant.id}/2024-05`)).nextPeriodTo, '2026-04-30')
  })
})

// Durchsicht #1050, Befund 5: Der Plan des Übernehmens der Heizkostenabrechnung kennt das Ende der folgenden Heizperiode.
test('#1050 Durchsicht: Plan der Heizkostenabrechnung weist auf einen Monat nach der folgenden Heizperiode hin', async () => {
  await withCase(yesBoth, async (c) => {
    assert.equal((await send(c.s, 'PUT', `/api/heating-settlement/${c.plant.id}/2024-05/letters/${c.shop.id}`, { adjustment: { mode: 'suggestion', from: '2026-12' } })).status, 200)
    await closeHeating(c)
    const plan = await jsonOf<PrepaymentStepPlan>(await send(c.s, 'POST', `/api/heating-settlement/${c.plant.id}/2024-05/prepayment-steps/plan`, { months: {} }))
    const it = plan.items.find((x) => x.tenancyId === c.shop.id) ?? assert.fail('Laden fehlt')
    assert.ok(it.notes.some((n) => /Dezember 2026 liegt nach dem Ende des folgenden Abrechnungszeitraums am 30\.04\.2026/.test(n.replace(/ /g, ' '))), JSON.stringify(it.notes))
  })
})

// #1049: Auch die getrennte Heizkostenabrechnung nennt in BT-20 den Tag des Anschreibens, wenn dessen Text der
// Nachzahlung `{Zahlungstag}` verwendet.
test('#1049: Rechnung H beim Abschluss: Anschreiben mit {Zahlungstag}, BT-20 mit dem Tag des Anschreibens', async () => {
  await withCase(yesBoth, async (c) => {
    const text = 'Es ergibt sich eine Nachzahlung von {Betrag}. Bitte überweisen Sie den Betrag bis zum {Zahlungstag} {Konto}.'
    assert.equal((await send(c.s, 'PUT', '/api/letter-texts', { texts: { backPayment: text } })).status, 200)
    // Höhere Gaskosten: Der Laden zahlt nach
    assert.equal((await send(c.s, 'PUT', `/api/costItems/${c.gas.id}`, { ...c.gas, amountCents: 1190000, inputVatCents: 190000 })).status, 200)
    await closeHeating(c)
    const st = (await c.s.api<Closed>(`/api/heating-settlement/${c.plant.id}/2024-05`)).statements.find((x) => x.tenancyId === c.shop.id) ?? assert.fail('Laden fehlt')
    assert.ok(st.balanceCents < 0, 'Nachzahlung')
    const h = (await archive(c.s)).find((r) => r.kind === 'H') ?? assert.fail('H fehlt')
    const model = JSON.parse(h.model) as InvoiceModel
    assert.equal(model.payDayDays, 30)
    assert.equal(toCii(model).paymentTerms, 'Zahlbar bis zu dem Tag, den das Anschreiben der Abrechnung nennt: 30 Tage nach dem Datum des Anschreibens.')
  })
})
