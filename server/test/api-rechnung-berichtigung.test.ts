// Berichtigung, Rücknahme, Wegfall (#316, Plan S1-7.2; Spezifikation 5.6, 6.3 Nr. 2, 15.16, Plan E10): Das Archiv
// entscheidet, nicht der Verlauf. Laden aus Fall C (2025) mit Option ab 2024 und zwei Wohnungen, über die Routen gebaut.
import { test } from 'node:test'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import type { CostItem, Property, Settlement, Statement, StatementCharge, StatementLetter, Tenancy, TenancyVatStep, Unit, VatConfirmation } from '../../shared/types.ts'
import { correctionParagraph } from '../../shared/letter.ts'
import { type Server, inDatabase, jsonOf, removeDataDir, startServerIn } from '../testing/api.ts'
import { documents, issuedInvoices } from '../src/db/schema.ts'
import { documentPath } from '../src/documents.ts'
import { readModel } from '../src/eInvoice/read.ts'
import { PRIOR_DIR, priorVersionName } from '../src/db/priorVersions.ts'
import { restoreSnapshot } from '../testing/revert.ts'

const TODAY = '2027-10-01'
type Pending = { tenancyId: string; notices: { code: string; level: string; text: string }[] }
type Closed = Settlement & { invoicePending?: Pending[] }
type CloseBody = { invoices: { issued: string[]; pending: Pending[] } }

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const OPTED: TenancyVatStep = { from: '2024-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }

async function withServer(fn: (s: Server) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-berichtigung-'))
  const s = await startServerIn(dir, { NKA_TEST_TODAY: TODAY })
  try { await fn(s) } finally { s.stop(); removeDataDir(dir) }
}

type CaseC = { shop: Tenancy; w1: Tenancy; hauswart: CostItem }
// Fall C1 (Spezifikation 3): Laden 100 m², W1 80 m², W2 70 m²; Laden netto 2.300,00, Steuer 437,00.
async function caseC1(s: Server): Promise<CaseC> {
  const settings = { vatStatus: [{ from: '2024-01-01', status: 'regular' }], landlordName: 'Erna Eigen', landlordAddress: 'Lindenweg 2, 12345 Musterstadt', taxNumber: '12/345/67890' }
  assert.equal((await send(s, 'PUT', '/api/settings', settings)).status, 200)
  const [property] = await s.api<Property[]>('/api/properties')
  assert.equal((await send(s, 'PUT', `/api/properties/${property.id}`, { ...property, address: 'Hauptstr. 5, 12345 Musterstadt' })).status, 200)
  const unit = (name: string, areaM2: number, kind: string) => s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name, areaM2, participates: true, kind }) })
  const laden = await unit('Laden', 100, 'gewerbe')
  const u1 = await unit('W1', 80, 'wohnung')
  const u2 = await unit('W2', 70, 'wohnung')
  const shop = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
    unitId: laden.id, tenantName: 'Bäckerei Korn GmbH', persons: 0, start: '2024-01-01', end: null,
    prepayments: [{ from: '2024-01', monthlyCents: 23800 }], prepaymentOverrides: {}, baseRents: [], vat: [OPTED],
    prepaymentInvoiced: [{ from: '2024-01', answer: 'yes' }],
  }) })
  assert.equal((await send(s, 'PUT', `/api/tenancies/${shop.id}/vat-convert`, { from: '2024-01' })).status, 200)
  const flat = (unitId: string, tenantName: string, persons: number, monthlyCents: number) => s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
    unitId, tenantName, persons, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents }], prepaymentOverrides: {}, baseRents: [],
  }) })
  const w1 = await flat(u1.id, 'W1 Muster', 2, 15000)
  await flat(u2.id, 'W2 Muster', 1, 14000)
  const item = (category: string, amountCents: number, key: string, inputVatCents: number, over: Record<string, unknown> = {}) =>
    s.api<CostItem>('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category, description: category, amountCents, key, inputVatCents, ...over }) })
  await item('Grundsteuer', 125000, 'area', 0)
  await item('Sach- und Haftpflichtversicherung', 100000, 'area', 0)
  const hauswart = await item('Hauswart', 238000, 'area', 38000)
  await item('Wasser/Abwasser', 53500, 'area', 3500)
  await item('Müllabfuhr', 60000, 'units', 0)
  await item('Sonstige Betriebskosten', 23800, 'direct', 3800, { directUnitId: laden.id })
  return { shop, w1, hauswart }
}
// Mit Mietkonto fragt der Abschluss bei offenen Vorauszahlungen nach (#790); die Tests nehmen die vereinbarten, beim
// Mieter mit Rechnung die gezahlten (nur sie sind dort wählbar, Integrationsdurchsicht Geld S1-10, M2).
const close = async (s: Server): Promise<CloseBody> => {
  let res = await send(s, 'POST', '/api/settlement/2025/close', {})
  if (res.status === 409) {
    const q = await res.clone().json() as { prepaymentArrears?: { tenancyId: string; vatInvoice?: boolean }[]; prepaymentToken?: string }
    if (q.prepaymentArrears) res = await send(s, 'POST', '/api/settlement/2025/close', { prepaymentChoice: { token: q.prepaymentToken, choices: Object.fromEntries(q.prepaymentArrears.map((a) => [a.tenancyId, a.vatInvoice ? 'paid' : 'agreed'])) } })
  }
  assert.equal(res.status, 201, await res.clone().text())
  return jsonOf<CloseBody>(res)
}
const reopen = async (s: Server): Promise<void> => {
  const res = await send(s, 'DELETE', '/api/settlement/2025/close')
  assert.equal(res.status, 200, await res.clone().text())
}
const statementOf = (st: Settlement, id: string): Statement => st.statements.find((x) => x.tenancyId === id) ?? assert.fail(`Statement ${id} fehlt`)
const archive = (s: Server) => inDatabase(s, (db) => db.select().from(issuedInvoices))
const setVat = async (s: Server, t: Tenancy, vat: TenancyVatStep[], vatConfirmations?: VatConfirmation[]) => {
  const res = await send(s, 'PUT', `/api/tenancies/${t.id}`, { vat, ...(vatConfirmations ? { vatConfirmations } : {}) })
  assert.equal(res.status, 200, await res.clone().text())
}
const withdrawn = (consentOn: string | null): TenancyVatStep[] =>
  [{ ...OPTED, amountsBasis: 'net' }, { from: '2025-01', treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: 'withdrawn', consentOn }]

test('C1 über die Routen: Laden 2.737,00 mit 437,00 Steuer, Rechnung B', async () => {
  await withServer(async (s) => {
    const { shop } = await caseC1(s)
    const [number] = (await close(s)).invoices.issued
    const st = statementOf(await s.api<Settlement>('/api/settlement/2025'), shop.id)
    assert.deepEqual([st.charge?.costsCents, st.charge?.outputVatCents, st.invoice?.number, st.invoice?.kind], [273700, 43700, number, 'B'])
  })
})

test('Wiederöffnen und Abschließen ist Berichtigung: zweite Archivzeile K mit corrects, XML 384 mit vorheriger Rechnung', async () => {
  await withServer(async (s) => {
    const { shop, hauswart } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    await reopen(s)
    // ohne Änderung bleibt die Rechnung, eine zweite entsteht nicht
    assert.deepEqual((await close(s)).invoices.issued, [])
    assert.equal((await archive(s)).length, 1)
    await reopen(s)
    assert.equal((await send(s, 'PUT', `/api/costItems/${hauswart.id}`, { amountCents: 250000, inputVatCents: 39916 })).status, 200)
    const body = await close(s)
    assert.equal(body.invoices.issued.length, 1)
    const [k] = body.invoices.issued
    assert.match(k, /^[A-Z2-9]{4}-K-2025-[A-Z2-9]{4}-\d{14}$/)
    const rows = await archive(s)
    assert.equal(rows.length, 2)
    const row = rows.find((r) => r.number === k) ?? assert.fail('K fehlt')
    const firstRow = rows.find((r) => r.number === first) ?? assert.fail('B fehlt')
    assert.deepEqual([row.kind, row.corrects, row.reason, row.tenancyId], ['K', first, 'reopen', shop.id])
    const st = statementOf(await s.api<Settlement>('/api/settlement/2025'), shop.id)
    assert.deepEqual([st.invoice?.number, st.invoice?.kind, st.invoice?.corrects], [k, 'K', first])
    const doc = (await inDatabase(s, (db) => db.select().from(documents))).find((d) => d.issuedInvoiceNumber === k && d.kind === 'e-rechnung') ?? assert.fail('E-Rechnung fehlt')
    const back = readModel(fs.readFileSync(documentPath(s.dataDir, doc.file ?? '') ?? assert.fail('Pfad'), 'utf8'), 'cii')
    assert.equal(back.typeCode, '384')
    assert.deepEqual(back.precedingInvoice, { number: first, date: (JSON.parse(firstRow.model) as { issuedOn: string }).issuedOn })
  })
})

test('Rücksprung über den Abschluss (Sicherung von vorher), dann Abschluss: wieder Berichtigung; die Vorschau nennt das Archiv', async () => {
  await withServer(async (s) => {
    const { shop, hauswart } = await caseC1(s)
    const name = priorVersionName(new Date(Date.now() - 24 * 60 * 60 * 1000))
    fs.mkdirSync(path.join(s.dataDir, PRIOR_DIR), { recursive: true })
    const target = path.join(s.dataDir, PRIOR_DIR, name)
    await inDatabase(s, (db) => db.run(sql.raw(`VACUUM INTO '${target.replaceAll("'", "''")}'`)))
    const [first] = (await close(s)).invoices.issued
    const { preview } = await restoreSnapshot(s, name)
    assert.ok(preview.notes.some((n) => n.includes('Rechnung ausgestellt') && n.includes('§ 14b UStG') && n.includes('Berichtigung')), preview.notes.join(' | '))
    assert.equal((await s.api<Closed>('/api/settlement/2025')).closed, null, 'der Abschluss ist mit der Sicherung weg')
    assert.deepEqual((await archive(s)).map((r) => r.number), [first], 'das Archiv nicht')
    // dieselben Zahlen: die Rechnung des Archivs gilt
    assert.deepEqual((await close(s)).invoices.issued, [])
    assert.equal(statementOf(await s.api<Settlement>('/api/settlement/2025'), shop.id).invoice?.number, first)
    await reopen(s)
    assert.equal((await send(s, 'PUT', `/api/costItems/${hauswart.id}`, { amountCents: 250000, inputVatCents: 39916 })).status, 200)
    const [k] = (await close(s)).invoices.issued
    assert.equal((await archive(s)).find((r) => r.number === k)?.corrects, first)
  })
})

test('G4 Rücknahme der Option: Warnung am Stand, Wiederöffnen erlaubt, W1 korrigierbar, keine K für den Laden; nach Zustimmung K ohne Steuer', async () => {
  await withServer(async (s) => {
    const { shop, w1, hauswart } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    await setVat(s, shop, withdrawn(null))
    const closed = await s.api<Closed>('/api/settlement/2025')
    const warn = closed.invoicePending?.find((p) => p.tenancyId === shop.id)?.notices[0] ?? assert.fail('keine Warnung')
    assert.equal(warn.code, 'vat.option-withdrawn')
    assert.match(warn.text, /437,00 €/)
    // Wiederöffnen geht (E10); W1 korrigieren
    await reopen(s)
    const open = await s.api<Closed>('/api/settlement/2025')
    assert.equal(open.invoicePending?.find((p) => p.tenancyId === shop.id)?.notices[0]?.code, 'vat.option-withdrawn', 'schon vor dem Abschluss zu sehen')
    assert.equal((await send(s, 'PUT', `/api/costItems/${hauswart.id}`, { amountCents: 250000, inputVatCents: 39916 })).status, 200)
    const body = await close(s)
    assert.deepEqual(body.invoices.issued, [], 'für den Laden keine Zeile K')
    assert.equal(body.invoices.pending.find((p) => p.tenancyId === shop.id)?.notices[0]?.code, 'vat.option-withdrawn')
    assert.deepEqual((await archive(s)).map((r) => r.number), [first], 'Archiv unverändert')
    const after = await s.api<Closed>('/api/settlement/2025')
    // R2: Der Stand weicht ab (ohne Steuer), trägt also nicht die Nummer; die alte Rechnung bleibt maßgeblich.
    assert.equal(statementOf(after, shop.id).invoice, undefined)
    assert.equal(statementOf(after, shop.id).invoiceStanding?.number, first, 'die alte Rechnung bleibt maßgeblich')
    assert.notEqual(statementOf(after, w1.id).totalShareCents, 0)
    assert.equal(after.invoicePending?.find((p) => p.tenancyId === shop.id)?.notices[0]?.code, 'vat.option-withdrawn')
    // Zustimmung eingetragen, neu abgeschlossen: Berichtigung ohne Steuer
    await setVat(s, shop, withdrawn('2027-09-01'))
    await reopen(s)
    const [k] = (await close(s)).invoices.issued
    assert.ok(k, 'Berichtigung ausgestellt')
    const row = (await archive(s)).find((r) => r.number === k) ?? assert.fail('K fehlt')
    assert.deepEqual([row.kind, row.corrects, row.reason], ['K', first, 'withdrawn'])
    const model = JSON.parse(row.model) as { charge: { costsCents: number; outputVatCents: number; prepayment: { vatCents: number } }; prepaymentVatRefundCents?: number }
    assert.deepEqual([model.charge.costsCents, model.charge.outputVatCents], [250400 + 4800, 0])
    // V2: Die Steuer aus den Vorauszahlungen der Rechnung B geht zurück; die XML nennt sie in BT-22.
    const prevModel = JSON.parse((await archive(s)).find((r) => r.number === first)?.model ?? assert.fail('B fehlt')) as { charge: { prepayment: { vatCents: number } } }
    assert.ok(prevModel.charge.prepayment.vatCents > 0, 'B setzt Steuer aus den Vorauszahlungen ab')
    assert.deepEqual([model.charge.prepayment.vatCents, model.prepaymentVatRefundCents], [0, prevModel.charge.prepayment.vatCents])
    const doc = (await inDatabase(s, (db) => db.select().from(documents))).find((d) => d.issuedInvoiceNumber === k && d.kind === 'e-rechnung') ?? assert.fail('E-Rechnung fehlt')
    const back = readModel(fs.readFileSync(documentPath(s.dataDir, doc.file ?? '') ?? assert.fail('Pfad'), 'utf8'), 'cii')
    const euros = (prevModel.charge.prepayment.vatCents / 100).toFixed(2).replace('.', ',')
    assert.ok(back.notes.some((n) => n.includes(`Umsatzsteuer von ${euros} €`) && n.includes('erstattet bzw. im Mietkonto gutgeschrieben')), back.notes.join(' | '))
  })
})

// Das Anschreiben zur Berichtigung (Fall G4): Der Mieter bekam mit B ein Guthaben von 119,00 €; nach der Rücknahme mit
// Zustimmung verlangt die K eine Nachzahlung von 104,00 €, und die 456,00 € Steuer aus den Vorauszahlungen gehen zurück.
// Ohne einen Satz dazu nennt der Brief nur „Nachzahlung 104,00 €“. Der Absatz steht im Anschreiben (aus dem Archiv gelesen,
// wie `{Rechnungsnummer}`), nur bei der Berichtigung; die Wohnung und der Stand vor der K tragen keinen.
test('G4 Anschreiben der Berichtigung: Absatz mit berichtigter Rechnung, Grund, bisher 119,00 € Guthaben, jetzt 104,00 € Nachzahlung, 456,00 € im Mietkonto', async () => {
  await withServer(async (s) => {
    const { shop, w1 } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    type WithLetters = Settlement & { letters?: Record<string, StatementLetter> }
    const before = await s.api<WithLetters>('/api/settlement/2025')
    assert.equal(before.letters?.[shop.id]?.correction, undefined, 'die Rechnung B ist keine Berichtigung')
    await setVat(s, shop, withdrawn('2027-09-01'))
    await reopen(s)
    const [k] = (await close(s)).invoices.issued
    const prev = (await archive(s)).find((r) => r.number === first) ?? assert.fail('B fehlt')
    const issuedOn = (JSON.parse(prev.model) as { issuedOn: string }).issuedOn
    const after = await s.api<WithLetters>('/api/settlement/2025')
    const letter = after.letters?.[shop.id] ?? assert.fail('Anschreiben fehlt')
    const kOn = (JSON.parse(((await archive(s)).find((r) => r.number === k) ?? assert.fail('K fehlt')).model) as { issuedOn: string }).issuedOn
    // Durchsicht F3: der Tag der K, damit das Anschreiben nicht vor ihr datiert (letterDateOf im Client).
    assert.deepEqual(letter.correction, { number: k, corrects: first, correctsOn: issuedOn, reason: 'withdrawn', previousBalanceCents: 11900, prepaymentVatRefundCents: 45600, issuedOn: kOn })
    assert.equal(statementOf(after, shop.id).balanceCents, -10400)
    const day = `${issuedOn.slice(8, 10)}.${issuedOn.slice(5, 7)}.${issuedOn.slice(0, 4)}`
    assert.equal(correctionParagraph(letter.correction ?? assert.fail('kein Absatz'), -10400),
      `Diese Abrechnung (Rechnung Nr. ${k}) berichtigt die Rechnung Nr. ${first} vom ${day}, weil die Option zur Umsatzsteuer zurückgenommen ist und das Finanzamt der Berichtigung zugestimmt hat. ` +
      'Die bisherige Rechnung wies ein Guthaben von 119,00\u00a0€ aus, jetzt ergibt sich eine Nachzahlung von 104,00\u00a0€. ' +
      'Ihre Vorauszahlungen sind deshalb ohne Umsatzsteuer abgesetzt; die darin gezahlte Umsatzsteuer von 456,00\u00a0€ wird Ihnen erstattet bzw. im Mietkonto gutgeschrieben.')
    assert.equal(after.letters?.[w1.id]?.correction, undefined, 'Wohnung ohne Rechnung: kein Absatz')
  })
})

// Durchsicht 8: Rücknahme ab Juli über die Routen: Das Anschreiben nennt die Monate der Erstattung (`letterCorrectionOf`).
test('Rücknahme ab Juli über die Routen: Anschreiben der K nennt die Vorauszahlungen ab Juli 2025', async () => {
  await withServer(async (s) => {
    const { shop } = await caseC1(s)
    await close(s)
    await setVat(s, shop, [{ ...OPTED, amountsBasis: 'net' }, { from: '2025-07', treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: 'withdrawn', consentOn: '2027-09-01' }])
    await reopen(s)
    const [k] = (await close(s)).invoices.issued
    assert.match(k ?? '', /-K-/)
    const after = await s.api<Settlement & { letters?: Record<string, StatementLetter> }>('/api/settlement/2025')
    const correction = after.letters?.[shop.id]?.correction ?? assert.fail('kein Absatz')
    assert.equal(correction.prepaymentVatRefundSpan, 'ab Juli 2025')
    assert.match(correctionParagraph(correction, statementOf(after, shop.id).balanceCents), /Ihre Vorauszahlungen ab Juli 2025 sind deshalb ohne Umsatzsteuer abgesetzt; die darin gezahlte Umsatzsteuer von 228,00\u00a0€/)
  })
})

test('G4b Wegfall beim Mieter: Antwort „Nein“, Berichtigung sofort angeboten und beim neuen Abschluss ausgestellt (usageLeft)', async () => {
  await withServer(async (s) => {
    const { shop } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    await setVat(s, shop, [OPTED], [{ year: 2025, answer: 'no', areaM2: null, confirmedOn: '2027-05-02' }])
    const offer = (await s.api<Closed>('/api/settlement/2025')).invoicePending?.find((p) => p.tenancyId === shop.id)?.notices[0] ?? assert.fail('kein Angebot')
    assert.equal(offer.code, 'vat.option-refused')
    assert.match(offer.text, /§ 14c Abs\. 1 Satz 2/)
    await reopen(s)
    const [k] = (await close(s)).invoices.issued
    const row = (await archive(s)).find((r) => r.number === k) ?? assert.fail('K fehlt')
    assert.deepEqual([row.kind, row.corrects, row.reason], ['K', first, 'usageLeft'])
    assert.equal((JSON.parse(row.model) as { charge: { costsCents: number } }).charge.costsCents, 250400)
    assert.deepEqual((await s.api<Closed>('/api/settlement/2025')).invoicePending ?? [], [])
  })
})

test('Guthaben nach Abschluss ist keine Berichtigung: die Zahlung ändert nichts am Archiv', async () => {
  await withServer(async (s) => {
    const { shop } = await caseC1(s)
    await close(s)
    const res = await send(s, 'POST', '/api/payments', { tenancyId: shop.id, date: '2027-04-01', amountCents: -11900, kind: 'settlement', note: 'Guthaben ausgezahlt' })
    assert.equal(res.status, 201, await res.clone().text())
    assert.deepEqual((await s.api<Closed>('/api/settlement/2025')).invoicePending ?? [], [])
    const again = await send(s, 'POST', '/api/settlement/2025/invoices')
    assert.equal(again.status, 200)
    assert.deepEqual((await jsonOf<{ issued: string[] }>(again)).issued, [])
    assert.equal((await archive(s)).length, 1)
  })
})

// Durchsicht Recht S1-7, R1: Die Oberfläche speichert das Ende der Option ohne Grund. Ohne Grund ist offen, ob eine
// Rücknahme (Zustimmung nötig, § 14c Abs. 1 Satz 3, Abs. 2 Sätze 3 bis 5 UStG) oder ein Wegfall vorliegt; berichtigt wird
// dann nicht, die Rechnung bleibt maßgeblich, und der Hinweis fragt nach dem Grund.
for (const [name, vat] of [
  ['Stufe steuerfrei ab 2025-01 ohne Grund', [{ ...OPTED, amountsBasis: 'net' }, { from: '2025-01', treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }]],
  ['Steuerstaffel ganz entfernt', null],
] as const) {
  test(`R1 ${name}: keine Berichtigung auf 0 €, Sperre mit Frage nach dem Grund`, async () => {
    await withServer(async (s) => {
      const { shop } = await caseC1(s)
      const [first] = (await close(s)).invoices.issued
      const res = await send(s, 'PUT', `/api/tenancies/${shop.id}`, { vat })
      assert.equal(res.status, 200, await res.clone().text())
      await reopen(s)
      const open = await s.api<Closed>('/api/settlement/2025')
      assert.equal(open.invoicePending?.find((p) => p.tenancyId === shop.id)?.notices[0]?.code, 'vat.option-end-reason', 'schon vor dem Abschluss zu sehen')
      const body = await close(s)
      assert.deepEqual(body.invoices.issued, [], 'keine Berichtigung ohne Grund')
      const notice = body.invoices.pending.find((p) => p.tenancyId === shop.id)?.notices[0] ?? assert.fail('kein Hinweis')
      assert.equal(notice.code, 'vat.option-end-reason')
      assert.match(notice.text, new RegExp(`Nr\\. ${first.replace(/[-]/g, '\\-')}`))
      assert.match(notice.text, /437,00 €/)
      assert.match(notice.text, /§ 14c Abs\. 1 Satz 3/)
      assert.deepEqual((await archive(s)).map((r) => r.number), [first], 'Archiv unverändert')
    })
  })
}

// Durchsicht nach R1-D6, N1: Die Sperre hängt an den Monaten, nicht an der Summe. Endet die Option ab 07/2025 ohne Grund
// und steigen zugleich die Kosten, steigt die Steuer insgesamt; trotzdem verlieren Monate der Rechnung ihre Steuer.
test('N1 Ende ohne Grund und höhere Kosten: Steuer insgesamt höher, trotzdem keine Berichtigung, Sperre mit Frage nach dem Grund', async () => {
  await withServer(async (s) => {
    const { shop, hauswart } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    await setVat(s, shop, [{ ...OPTED, amountsBasis: 'net' }, { from: '2025-07', treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }])
    await reopen(s)
    assert.equal((await send(s, 'PUT', `/api/costItems/${hauswart.id}`, { amountCents: 1200000, inputVatCents: 191597 })).status, 200)
    const open = statementOf(await s.api<Settlement>('/api/settlement/2025'), shop.id)
    assert.ok((open.charge?.outputVatCents ?? 0) > 43700, `Steuer steigt insgesamt: ${open.charge?.outputVatCents}`)
    const body = await close(s)
    assert.deepEqual(body.invoices.issued, [], 'keine Berichtigung, die Monate steuerfrei stellt, ohne Grund')
    assert.equal(body.invoices.pending.find((p) => p.tenancyId === shop.id)?.notices[0]?.code, 'vat.option-end-reason')
    assert.deepEqual((await archive(s)).map((r) => r.number), [first], 'Archiv unverändert')
  })
})

test('N1 Rücknahme ab 07/2025 ohne Zustimmung und höhere Kosten: keine Berichtigung, Sperre mit vat.option-withdrawn', async () => {
  await withServer(async (s) => {
    const { shop, hauswart } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    await setVat(s, shop, [{ ...OPTED, amountsBasis: 'net' }, { from: '2025-07', treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: 'withdrawn', consentOn: null }])
    await reopen(s)
    assert.equal((await send(s, 'PUT', `/api/costItems/${hauswart.id}`, { amountCents: 1200000, inputVatCents: 191597 })).status, 200)
    const body = await close(s)
    assert.deepEqual(body.invoices.issued, [])
    assert.equal(body.invoices.pending.find((p) => p.tenancyId === shop.id)?.notices[0]?.code, 'vat.option-withdrawn')
    assert.deepEqual((await archive(s)).map((r) => r.number), [first])
  })
})

test('N1 nur höhere Kosten, dieselben Monate mit Steuer: Berichtigung wie bisher (reopen)', async () => {
  await withServer(async (s) => {
    const { hauswart } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    await reopen(s)
    assert.equal((await send(s, 'PUT', `/api/costItems/${hauswart.id}`, { amountCents: 1200000, inputVatCents: 191597 })).status, 200)
    const [k] = (await close(s)).invoices.issued
    const row = (await archive(s)).find((r) => r.number === k) ?? assert.fail('K fehlt')
    assert.deepEqual([row.kind, row.corrects, row.reason], ['K', first, 'reopen'])
  })
})

test('R1 mit Grund „Nutzung ohne Vorsteuerabzug“ berichtigt wie bisher (usageLeft)', async () => {
  await withServer(async (s) => {
    const { shop } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    await setVat(s, shop, [{ ...OPTED, amountsBasis: 'net' }, { from: '2025-01', treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: 'usageLeft', consentOn: null }])
    await reopen(s)
    const [k] = (await close(s)).invoices.issued
    const row = (await archive(s)).find((r) => r.number === k) ?? assert.fail('K fehlt')
    assert.deepEqual([row.kind, row.corrects, row.reason], ['K', first, 'usageLeft'])
  })
})

test('R1 GET /api/tenancies/:id/invoices nennt die geltenden Rechnungen mit Zeitraum und Steuer (Frage 11 in den Stammdaten)', async () => {
  await withServer(async (s) => {
    const { shop, w1 } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    const list = await s.api<{ number: string; kind: string; periodStart: string; periodEnd: string; outputVatCents: number }[]>(`/api/tenancies/${shop.id}/invoices`)
    const months = Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`)
    assert.deepEqual(list, [{ number: first, kind: 'B', periodStart: '2025-01-01', periodEnd: '2025-12-31', outputVatCents: 43700, taxMonths: months }])
    assert.deepEqual(await s.api(`/api/tenancies/${w1.id}/invoices`), [])
  })
})

// Durchsicht nach R1-D6, N2: Der Beginn der Option rückt auf 07/2025 (Januar bis Juni falsch eingetragen). Ohne Grund
// sperrt der Abschluss; der Grund steht an einer Stufe „steuerfrei“ vor der Option. Eine ausgewiesene Steuer gilt als
// Option (UStAE 9.1 Abs. 3 Sätze 6, 7), ihre Berichtigung ist deren Rücknahme: erst mit Zustimmung des Finanzamts (§ 14c
// Abs. 1 Satz 3 UStG, UStAE 9.1 Abs. 4 Satz 2, 14c.1 Abs. 11).
const misentered = (consentOn: string | null): TenancyVatStep[] => [
  { from: '2024-01', treatment: 'exempt', onTop: 'no', amountsBasis: 'gross', optedAreaM2: null, endReason: 'misentered', consentOn },
  { ...OPTED, from: '2025-07', amountsBasis: 'net' },
]
test('N2 Beginn auf 07/2025 verschoben: ohne Grund Sperre; „falsch eingetragen“ ohne Zustimmung Sperre, mit Zustimmung K (misentered)', async () => {
  await withServer(async (s) => {
    const { shop } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    await setVat(s, shop, [{ ...OPTED, from: '2025-07', amountsBasis: 'net' }])
    await reopen(s)
    let body = await close(s)
    assert.deepEqual(body.invoices.issued, [])
    assert.equal(body.invoices.pending.find((p) => p.tenancyId === shop.id)?.notices[0]?.code, 'vat.option-end-reason')
    await reopen(s)
    await setVat(s, shop, misentered(null))
    body = await close(s)
    assert.deepEqual(body.invoices.issued, [], 'ohne Zustimmung keine Berichtigung')
    const notice = body.invoices.pending.find((p) => p.tenancyId === shop.id)?.notices[0] ?? assert.fail('kein Hinweis')
    assert.equal(notice.code, 'vat.option-withdrawn')
    assert.match(notice.text, /UStAE 9\.1 Abs\. 3/)
    await reopen(s)
    await setVat(s, shop, misentered('2027-09-15'))
    const [k] = (await close(s)).invoices.issued
    const row = (await archive(s)).find((r) => r.number === k) ?? assert.fail('K fehlt')
    assert.deepEqual([row.kind, row.corrects, row.reason], ['K', first, 'misentered'])
    const model = JSON.parse(row.model) as { prepaymentVatRefundCents?: number; charge: StatementCharge }
    assert.ok((model.prepaymentVatRefundCents ?? 0) > 0, 'Steuer aus den Vorauszahlungen Januar bis Juni wird berichtigt')
    const doc = (await inDatabase(s, (db) => db.select().from(documents))).find((d) => d.issuedInvoiceNumber === k && d.kind === 'e-rechnung') ?? assert.fail('E-Rechnung fehlt')
    const xml = fs.readFileSync(documentPath(s.dataDir, doc.file ?? '') ?? assert.fail('Pfad'), 'utf8')
    assert.match(xml, /§ 14c Abs\. 1 Satz 3/)
    assert.match(xml, /UStAE 14c\.1 Abs\. 5 Satz 4/)
  })
})

test('R1 Ende ohne Grund stand schon in der Rechnung: eine geänderte Position berichtigt wie bisher (reopen)', async () => {
  await withServer(async (s) => {
    const { shop, hauswart } = await caseC1(s)
    await setVat(s, shop, [{ ...OPTED, amountsBasis: 'net' }, { from: '2025-07', treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }])
    const [first] = (await close(s)).invoices.issued
    await reopen(s)
    assert.equal((await send(s, 'PUT', `/api/costItems/${hauswart.id}`, { amountCents: 200000, inputVatCents: 31933 })).status, 200)
    const [k] = (await close(s)).invoices.issued
    const row = (await archive(s)).find((r) => r.number === k) ?? assert.fail('K fehlt')
    assert.deepEqual([row.kind, row.corrects, row.reason], ['K', first, 'reopen'])
  })
})

// Durchsicht Recht S1-7, R2 (Probe 3): Rücknahme ab 07/2025 ohne Zustimmung; neu abgeschlossen ergibt der Stand 2.620,50 €
// mit 218,50 € Steuer, die Rechnung B 2.737,00 € mit 437,00 €. Der Stand trägt dann nicht die Nummer von B.
test('R2 Stand weicht von der geltenden Rechnung ab: kein `invoice`, Vermerk mit der maßgeblichen Rechnung', async () => {
  await withServer(async (s) => {
    const { shop } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    await setVat(s, shop, [{ ...OPTED, amountsBasis: 'net' }, { from: '2025-07', treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: 'withdrawn', consentOn: null }])
    await reopen(s)
    assert.deepEqual((await close(s)).invoices.issued, [])
    const st = statementOf(await s.api<Settlement>('/api/settlement/2025'), shop.id)
    assert.deepEqual([st.charge?.costsCents, st.charge?.outputVatCents], [262050, 21850])
    assert.equal(st.invoice, undefined, 'keine Rechnungsnummer am abweichenden Stand')
    assert.equal(st.invoiceStanding?.number, first)
    const b = (await archive(s)).find((r) => r.number === first) ?? assert.fail('B fehlt')
    assert.deepEqual([(JSON.parse(b.model) as { charge: { costsCents: number; outputVatCents: number } }).charge.costsCents, (JSON.parse(b.model) as { charge: { outputVatCents: number } }).charge.outputVatCents], [273700, 43700])
  })
})

// Durchsicht nach R1-D6, N4: Die offenen Posten (Zahlungserinnerung, Mietkonto, Kontoauszug) nennen die geltende Rechnung
// aus dem Archiv, nicht die Nummer im eingefrorenen Stand, und nur bei gleichen Beträgen (N3). Hier trägt der Stand nach
// dem Abschluss ohne Zustimmung den Vermerk zu B; nach der Zustimmung stellt „Rechnung ausstellen“ die K aus, die zum
// Stand passt. Der Stand selbst wird dabei nicht neu eingefroren.
test('N4 offene Posten nennen die geltende Rechnung des Archivs (K nach „Rechnung ausstellen“), nicht die Nummer des Stands', async () => {
  await withServer(async (s) => {
    const { shop } = await caseC1(s)
    const [first] = (await close(s)).invoices.issued
    type Claims = { claims: { tenancyId: string; invoiceNumber?: string }[] }
    const claimOf = async () => (await s.api<Claims>('/api/settlement-claims')).claims.find((c) => c.tenancyId === shop.id)
    assert.equal((await claimOf())?.invoiceNumber, first, 'B am Posten')
    await setVat(s, shop, withdrawn(null))
    await reopen(s)
    assert.deepEqual((await close(s)).invoices.issued, [])
    assert.equal((await claimOf())?.invoiceNumber, undefined, 'der Stand ist nicht B (R2), der Posten nennt keine Nummer')
    await setVat(s, shop, withdrawn('2027-09-15'))
    const res = await send(s, 'POST', '/api/settlement/2025/invoices', {})
    assert.equal(res.status, 201, await res.clone().text())
    const { issued } = await jsonOf<{ issued: string[] }>(res)
    assert.equal(issued.length, 1)
    assert.equal(statementOf(await s.api<Settlement>('/api/settlement/2025'), shop.id).invoice?.number, issued[0], 'die Abrechnung nennt die K')
    assert.equal((await claimOf())?.invoiceNumber, issued[0], 'der Posten nennt die K wie die Abrechnung')
  })
})

// Durchsicht Recht S1-7, R3 (Probe 2): Eine Zahlung nach dem Ausstellen ist keine Berichtigung (UStAE 14.11 Abs. 4); die
// Endrechnung setzt die vor ihr vereinnahmten Teilentgelte ab (§ 14 Abs. 5 Satz 2 UStG). Seit Integrationsdurchsicht Geld
// S1-10, M2 ist beim Mieter mit Rechnung nur „Gezahlte ansetzen“ wählbar; die Jahreskorrektur daraus bleibt beim
// Wiederöffnen stehen, solange eine Rechnung des Zeitraums im Archiv liegt (sie nennt genau diesen Betrag). Die spätere
// Zahlung ändert die Abrechnung deshalb nicht (das Mietkonto rechnet sie an, § 366 BGB). Ändert sich sonst etwas, setzt
// die Berichtigung dieselben Vorauszahlungen ab wie B.
const payShop = async (s: Server, shop: Tenancy, date: string) => {
  const r = await send(s, 'POST', '/api/payments', { tenancyId: shop.id, date, amountCents: 23800, kind: 'rent' })
  assert.equal(r.status, 201, await r.clone().text())
}
const modelPrepayment = (row: { model: string }) => (JSON.parse(row.model) as { charge: StatementCharge }).charge.prepayment
for (const changed of [false, true]) {
  test(`R3 Zahlung nach dem Ausstellen${changed ? ', dazu geänderte Kosten: K mit den Vorauszahlungen von B' : ': keine Berichtigung, B bleibt am Stand'}`, async () => {
    // B am 01.10.2027, die Zahlung am 10.10.2027, Wiederöffnen und Abschluss am 15.10.2027 (Server neu gestartet).
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-berichtigung-'))
    let s = await startServerIn(dir, { NKA_TEST_TODAY: TODAY })
    try {
      const { shop, hauswart } = await caseC1(s)
      for (let m = 1; m <= 11; m++) await payShop(s, shop, `2025-${String(m).padStart(2, '0')}-02`)
      const [first] = (await close(s)).invoices.issued
      // `stop` räumte den Ordner, deshalb nur den Prozess beenden.
      const exited = once(s.child, 'exit')
      s.child.kill()
      await exited
      s = await startServerIn(dir, { NKA_TEST_TODAY: '2027-10-15' })
      await payShop(s, shop, '2027-10-10')
      if (changed) assert.equal((await send(s, 'PUT', `/api/costItems/${hauswart.id}`, { ...hauswart, amountCents: 200000, inputVatCents: 31933 })).status, 200)
      await reopen(s)
      const issued = (await close(s)).invoices.issued
      const st = statementOf(await s.api<Settlement>('/api/settlement/2025'), shop.id)
      assert.deepEqual([st.charge?.prepayment.grossCents, st.charge?.prepayment.openGrossCents], [261800, 0], 'die Jahreskorrektur aus „Gezahlte ansetzen“ bleibt')
      if (!changed) {
        assert.deepEqual(issued, [])
        assert.equal(st.invoice?.number, first, 'B bleibt am Stand')
        return
      }
      assert.equal(issued.length, 1)
      const k = (await archive(s)).find((r) => r.number === issued[0]) ?? assert.fail('K fehlt')
      assert.equal(k.kind, 'K')
      assert.deepEqual([modelPrepayment(k).grossCents, modelPrepayment(k).openGrossCents], [261800, 0])
      assert.equal(st.invoice?.number, issued[0])
    } finally { s.stop(); removeDataDir(dir) }
  })
}

test('D5: Sicherung von vor dem Ausstellen: Berichtigung behält die Kurzzeichen der Rechnung', async () => {
  await withServer(async (s) => {
    const { hauswart } = await caseC1(s)
    const name = priorVersionName(new Date(Date.now() - 24 * 60 * 60 * 1000))
    fs.mkdirSync(path.join(s.dataDir, PRIOR_DIR), { recursive: true })
    const target = path.join(s.dataDir, PRIOR_DIR, name)
    await inDatabase(s, (db) => db.run(sql.raw(`VACUUM INTO '${target.replaceAll("'", "''")}'`)))
    const [first] = (await close(s)).invoices.issued
    await restoreSnapshot(s, name)
    assert.equal((await send(s, 'PUT', `/api/costItems/${hauswart.id}`, { amountCents: 250000, inputVatCents: 39916 })).status, 200)
    const [k] = (await close(s)).invoices.issued
    const codes = (n: string) => { const p = n.split('-'); return [p[0], p[p.length - 2]] }
    assert.ok(k)
    assert.deepEqual(codes(k), codes(first), `${k} gegen ${first}`)
  })
})

// Integrationsdurchsicht Geld S1-10, M2: Für einen Mieter mit Rechnung über die Umsatzsteuer bietet der Abschluss bei
// offenem Soll nur „Gezahlte ansetzen“; BT-113 darf nur Gezahltes als gezahlt ausweisen. „agreed“ lehnt der Server mit
// Satz ab, für Wohnungsmieter ohne Rechnung bleibt die Wahl. Danach passen Abrechnung, Rechnung, Mietkonto und offene
// Posten zusammen, auch nach dem Versand.
test('M2 offenes Soll beim Mieter mit Rechnung: nur „Gezahlte ansetzen“, Rechnung, Mietkonto und offene Posten mit der gezahlten Steuer', async () => {
  await withServer(async (s) => {
    const { shop, w1 } = await caseC1(s)
    for (let m = 1; m <= 11; m++) await payShop(s, shop, `2025-${String(m).padStart(2, '0')}-02`)
    const asked = await send(s, 'POST', '/api/settlement/2025/close', {})
    assert.equal(asked.status, 409)
    type Arrear = { tenancyId: string; vatInvoice?: boolean; paidCents: number }
    const q = await jsonOf<{ prepaymentArrears?: Arrear[]; prepaymentToken?: string; error: string }>(asked)
    const arrears = q.prepaymentArrears ?? assert.fail('keine Rückfrage zu den Vorauszahlungen')
    assert.equal(arrears.find((a) => a.tenancyId === shop.id)?.vatInvoice, true, 'der Laden bekommt eine Rechnung')
    assert.equal(arrears.find((a) => a.tenancyId === w1.id)?.vatInvoice, undefined, 'die Wohnung nicht')
    assert.match(q.error, /Bäckerei Korn GmbH[^.]*nur die gezahlten/)
    const choose = (shopChoice: 'paid' | 'agreed') => send(s, 'POST', '/api/settlement/2025/close', { prepaymentChoice: { token: q.prepaymentToken,
      choices: Object.fromEntries(arrears.map((a) => [a.tenancyId, a.tenancyId === shop.id ? shopChoice : 'agreed'])) } })
    const refused = await choose('agreed')
    assert.equal(refused.status, 400)
    assert.match((await jsonOf<{ error: string }>(refused)).error, /Bäckerei Korn GmbH.*nur die gezahlten Vorauszahlungen.*Rechnung mit Umsatzsteuer.*Abgeschlossen wurde nichts/)
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed ?? null, null, 'nicht abgeschlossen')
    assert.equal((await archive(s)).length, 0, 'keine Rechnung')
    const res = await choose('paid')
    assert.equal(res.status, 201, await res.clone().text())
    assert.equal((await send(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2027-09-30' })).status, 200)
    const st = statementOf(await s.api<Settlement>('/api/settlement/2025'), shop.id)
    const charge = st.charge ?? assert.fail('charge fehlt')
    assert.deepEqual([charge.prepayment.grossCents, charge.prepayment.openGrossCents, charge.prepayment.openVatCents], [261800, 0, 0])
    const ledger = await s.api<{ rows: { tenancyId: string; paidYearCents: number; paidVatCents?: number }[] }>('/api/rentledger/2025')
    const row = ledger.rows.find((r) => r.tenancyId === shop.id) ?? assert.fail('Zeile fehlt')
    assert.deepEqual([charge.prepayment.grossCents, charge.prepayment.vatCents], [row.paidYearCents, row.paidVatCents], 'gleich dem Gezahlten im Mietkonto')
    const [invoiceRow] = await archive(s)
    assert.deepEqual([modelPrepayment(invoiceRow).grossCents, modelPrepayment(invoiceRow).vatCents], [261800, row.paidVatCents], 'BT-113 nur Gezahltes')
    type Claims = { claims: { tenancyId: string; dueCents: number; dueVatCents?: number; openCents: number; openVatCents?: number; invoiceNumber?: string }[] }
    const claim = (await s.api<Claims>('/api/settlement-claims')).claims.find((c) => c.tenancyId === shop.id) ?? assert.fail('kein Posten')
    assert.equal(Math.abs(claim.dueCents), Math.abs(charge.balance.grossCents))
    assert.deepEqual([Math.abs(claim.dueCents), Math.abs(claim.dueVatCents ?? NaN)], [273700 - 261800, 43700 - (row.paidVatCents ?? NaN)])
    assert.deepEqual([claim.openCents, claim.openVatCents], [claim.dueCents, claim.dueVatCents])
    assert.equal(claim.invoiceNumber, invoiceRow.number)
  })
})
