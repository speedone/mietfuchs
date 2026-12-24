// Rechnung und E-Rechnung aus der Abrechnung (#316, Plan S1-7.1): Modell, CII, Sperren, Anschrift.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { caseCOption, VAT_CASE_YEAR, type OptionVariant } from '../testing/vatCases.ts'
import { en16931Violations, writeCii } from '../src/eInvoice/write.ts'
import { readModel } from '../src/eInvoice/read.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { appendIssuedInvoice, readIssuedInvoices, type NewIssuedInvoice } from '../src/db/issuedInvoices.ts'
import { archivedInvoices, codesOfNumber, correctionPlan, invoiceBlockers, invoiceModelOf, issueInvoice, parkingIn, PREPAYMENT_UNKNOWN_SENTENCE, splitAddress, toCii, type InvoiceContext } from '../src/invoice.ts'
import type { Statement, TenancyVatStep } from '../../shared/types.ts'
import { sql } from 'drizzle-orm'
import { tenancies, units } from '../src/db/schema.ts'
import { documentsDir } from '../src/documents.ts'
import { CODE_ALPHABET } from '../../shared/invoiceNumber.ts'

const settleOption = (o: OptionVariant = {}) => computeSettlement(snapshotOf(caseCOption(o), o.year ?? VAT_CASE_YEAR))
const shopOf = (o: OptionVariant = {}): Statement => settleOption(o).statements.find((st) => st.tenancyId === 't-laden') ?? assert.fail('Laden fehlt')
const optedFrom = (from: string): TenancyVatStep[] =>
  [{ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }]

const ctxOf = (over: Partial<InvoiceContext> = {}, landlord: Partial<InvoiceContext['landlord']> = {}): InvoiceContext => ({
  landlord: { name: 'Erna Eigen', address: 'Lindenweg 2, 12345 Musterstadt', taxNumber: '12/345/67890', vatId: null, iban: 'DE02120300000000202051', smallBusiness: false, paymentDeadlineDays: 30, ...landlord },
  buyer: { name: 'Laden GmbH', address: 'Hauptstr. 5, 12345 Musterstadt' },
  premises: 'Laden, Hauptstr. 5, 12345 Musterstadt',
  periodStart: `${VAT_CASE_YEAR}-01-01`, periodEnd: `${VAT_CASE_YEAR}-12-31`,
  prepaymentAnswer: 'yes', propertyCode: 'HS4K', parking: false,
  ...over,
})
const modelOf = (st: Statement, ctx = ctxOf()) => invoiceModelOf(st, ctx, 'HS4K-B-2025-M7K3-20260115093012', '2026-01-15', null)

test('C1: E-Rechnung zurückgelesen mit 2.737,00, Vorauszahlung 2.856,00, Guthaben 119,00 und BT-22 mit netto und Steuer', () => {
  const m = modelOf(shopOf())
  assert.equal(m.eInvoice, true)
  const cii = toCii(m)
  assert.deepEqual(en16931Violations(cii), [])
  const back = readModel(writeCii(cii), 'cii')
  assert.equal(back.totals.taxInclusive, 273700)
  assert.equal(back.totals.prepaid, 285600)
  assert.equal(back.totals.payable, -11900)
  assert.ok(cii.notes.some((n) => n.includes('Vorauszahlungen netto 2.400,00 €, Umsatzsteuer 456,00 €')), cii.notes.join(' | '))
  assert.equal(cii.typeCode, '380')
})

test('C1b: BT-22 ohne Steuer der Vorauszahlungen, BG-23 mit 437,00', () => {
  const cii = toCii(modelOf(shopOf({ invoiced: false }), ctxOf({ prepaymentAnswer: 'no' })))
  assert.deepEqual(en16931Violations(cii), [])
  assert.equal(cii.vatGroups.reduce((a, g) => a + g.taxCents, 0), 43700)
  assert.ok(cii.notes.every((n) => !n.includes('Umsatzsteuer 456,00')))
  assert.ok(cii.notes.some((n) => n.includes('2.856,00 €')))
})

test('Ja führt zur Endrechnung, nie zur Restrechnung (E17): voller Betrag, Vorauszahlungen abgesetzt', () => {
  const cii = toCii(modelOf(shopOf()))
  assert.equal(cii.totals.taxInclusive, 273700, 'die ganze Leistung, nicht nur der Unterschied')
  assert.equal(cii.totals.tax, 43700)
  assert.equal(cii.totals.prepaid, 285600)
})

test('Geschäftsregeln aus echten Fällen: G1 (steuerfrei und steuerpflichtig) und G3 (zwei Sätze)', () => {
  const g1 = toCii(modelOf(shopOf({ vat: optedFrom('2025-07') })))
  assert.deepEqual(en16931Violations(g1), [])
  assert.deepEqual(g1.vatGroups.map((g) => [g.category, g.rateBasisPoints, g.basisCents, g.taxCents]), [['S', 1900, 115000, 21850], ['E', 0, 125200, 0]])
  assert.equal(g1.vatGroups[1].exemptionReason, 'Steuerfrei nach § 4 Nr. 12 UStG')
  assert.equal(g1.totals.taxInclusive, 262050)
  const g3 = toCii(modelOf(shopOf({ year: 2020 }), ctxOf({ periodStart: '2020-01-01', periodEnd: '2020-12-31' })))
  assert.deepEqual(en16931Violations(g3), [])
  assert.deepEqual(g3.vatGroups.map((g) => [g.rateBasisPoints, g.basisCents, g.taxCents]), [[1600, 115000, 18400], [1900, 115000, 21850]])
})

test('Rechnung nur mit Steuernummer: seller.id ist die Steuernummer, keine Verletzung (E28)', () => {
  const cii = toCii(modelOf(shopOf()))
  assert.equal(cii.seller.id, '12/345/67890')
  assert.equal(cii.seller.taxNumber, '12/345/67890')
  assert.equal(cii.seller.vatId, null)
  assert.deepEqual(en16931Violations(cii), [])
  const withVatId = toCii(modelOf(shopOf(), ctxOf({}, { taxNumber: null, vatId: 'DE123456789' })))
  assert.equal(withVatId.seller.vatId, 'DE123456789')
  assert.deepEqual(en16931Violations(withVatId), [])
})

test('Anschrift zerlegt', () => {
  assert.deepEqual(splitAddress('Hauptstr. 5, 12345 Musterstadt'), { lines: ['Hauptstr. 5'], postcode: '12345', city: 'Musterstadt', country: 'DE' })
  assert.deepEqual(splitAddress('Firma X\nHof 2\n01234 Ort an der Elbe'), { lines: ['Firma X', 'Hof 2'], postcode: '01234', city: 'Ort an der Elbe', country: 'DE' })
})

// Praxistest 0.22: Im einzeiligen Feld ging der Zeilenumbruch beim Einfügen verloren; ohne Komma galt die Anschrift als
// unvollständig, und der Hinweis sagte nicht, was fehlt.
test('Anschrift ohne Komma erkannt; der Hinweis nennt, was an der Anschrift fehlt', () => {
  assert.deepEqual(splitAddress('Lindenweg 2 12345 Musterstadt'), { lines: ['Lindenweg 2'], postcode: '12345', city: 'Musterstadt', country: 'DE' })
  assert.deepEqual(invoiceBlockers(shopOf(), ctxOf({}, { address: 'Lindenweg 2 12345 Musterstadt' })), [])
  const [noCity] = invoiceBlockers(shopOf(), ctxOf({}, { address: 'Lindenweg 2' }))
  assert.match(noCity?.text ?? '', /Anschrift als Vermieter: Postleitzahl und Ort fehlen/)
  const [noStreet] = invoiceBlockers(shopOf(), ctxOf({}, { address: '12345 Musterstadt' }))
  assert.match(noStreet?.text ?? '', /Anschrift als Vermieter: Straße und Hausnummer fehlen/)
  const [none] = invoiceBlockers(shopOf(), ctxOf({}, { address: '' }))
  assert.match(none?.text ?? '', /Ihre Anschrift als Vermieter \(Straße, Postleitzahl und Ort\)/)
})

// #964, Durchsicht K2: Die Anschrift des Mieters kann aus der Anschrift des Eingangs an der Wohnung kommen; der Hinweis nennt
// alle drei Stellen, an denen sie zu ergänzen ist.
test('Anschrift des Mieters fehlt: der Hinweis nennt Objekt, Anschrift des Eingangs und abweichende Anschrift', () => {
  const [gap] = invoiceBlockers(shopOf(), ctxOf({ buyer: { name: 'Laden GmbH', address: 'Hauptstr. 5' } }))
  assert.match(gap?.text ?? '', /die vollständige Anschrift des Mieters \(Anschrift des Objekts, Anschrift des Eingangs an der Wohnung oder abweichende Anschrift am Mietverhältnis\)/)
})

test('fehlende Steuernummer: Rechnung wartet, der Hinweis nennt sie', () => {
  const st = shopOf()
  const [n, ...more] = invoiceBlockers(st, ctxOf({}, { taxNumber: null, vatId: null }))
  assert.equal(more.length, 0)
  assert.equal(n.code, 'vat.invoice-data-missing')
  assert.match(n.text, /Steuernummer oder USt-IdNr\./)
  assert.match(n.text, /Rechnung noch nicht ausgestellt/)
  assert.deepEqual(invoiceBlockers(st, ctxOf()), [])
})

test('Frage 10 „Weiß ich nicht“ oder ohne Antwort: keine Rechnung, mit dem Satz zum Mietvertrag', () => {
  for (const answer of ['unknown', null] as const) {
    const [n] = invoiceBlockers(shopOf(), ctxOf({ prepaymentAnswer: answer }))
    assert.equal(n?.code, 'vat.prepayment-invoice-unknown')
    assert.ok(n.text.includes(PREPAYMENT_UNKNOWN_SENTENCE))
    assert.equal(PREPAYMENT_UNKNOWN_SENTENCE, 'Bitte sehen Sie im Mietvertrag nach oder fragen Sie Ihren Steuerberater.')
  }
  assert.deepEqual(invoiceBlockers(shopOf({ invoiced: false }), ctxOf({ prepaymentAnswer: 'no' })), [])
})

test('R5: Stellplatz mit Umsatzsteuer: keine Rechnung, bis Frage 4 klärt, ob der Mieter Unternehmer ist', () => {
  const [n, ...more] = invoiceBlockers(shopOf(), ctxOf({ parking: true }))
  assert.equal(more.length, 0)
  assert.equal(n?.code, 'vat.invoice-parking')
  assert.match(n.text, /Rechnung noch nicht ausgestellt/)
  assert.match(n.text, /§ 14 Abs\. 2 Satz 2/)
  assert.match(n.text, /§ 14 Abs\. 4 Satz 1 Nr\. 9 UStG/)
  // Auch eine Berichtigung nicht: Form und Hinweis hängen an derselben Frage.
  assert.equal(invoiceBlockers(shopOf(), ctxOf({ parking: true }), true)[0]?.code, 'vat.invoice-parking')
  assert.deepEqual(invoiceBlockers(shopOf(), ctxOf()), [])
})

test('R5: parkingIn: Stufe Stellplatz an einem Tag des Zeitraums', () => {
  const step = (from: string, treatment: TenancyVatStep['treatment']): TenancyVatStep => ({ from, treatment, onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null })
  assert.equal(parkingIn([step('2025-03', 'parking')], '2025-01-01', '2025-12-31'), true)
  assert.equal(parkingIn([step('2026-01', 'parking')], '2025-01-01', '2025-12-31'), false)
  assert.equal(parkingIn([step('2024-01', 'parking'), step('2025-01', 'opted')], '2025-01-01', '2025-12-31'), false)
  assert.equal(parkingIn([step('2024-01', 'parking'), step('2025-02', 'opted')], '2025-01-01', '2025-12-31'), true)
  assert.equal(parkingIn(optedFrom('2025-01'), '2025-01-01', '2025-12-31'), false)
  assert.equal(parkingIn(undefined, '2025-01-01', '2025-12-31'), false)
})

test('Wohnungsmieter bekommen keine Rechnung', () => {
  const w1 = settleOption().statements.find((st) => st.tenancyId === 't-w1') ?? assert.fail('W1 fehlt')
  assert.deepEqual(invoiceBlockers(w1, ctxOf({}, { taxNumber: null })), [])
})

test('Kleinbetrag bis 250,00 € ohne E-Rechnung, darüber mit', () => {
  const st = shopOf()
  const small = { ...st, charge: { ...(st.charge ?? assert.fail('charge')), costsCents: 25000 } }
  assert.equal(modelOf(small).eInvoice, false)
  assert.equal(modelOf({ ...small, charge: { ...small.charge, costsCents: 25001 } }).eInvoice, true)
  assert.equal(modelOf(st, ctxOf({}, { smallBusiness: true })).eInvoice, false)
})

test('Steuerfreier Teil: Hinweis auf die Steuerbefreiung auch in den Bemerkungen, für die Rechnung ohne E-Rechnung', () => {
  const g1 = toCii(modelOf(shopOf({ vat: optedFrom('2025-07') })))
  assert.ok(g1.notes.some((n) => n.includes('steuerfrei nach § 4 Nr. 12 UStG')), g1.notes.join(' | '))
  assert.ok(toCii(modelOf(shopOf())).notes.every((n) => !n.includes('§ 4 Nr. 12')), 'ohne steuerfreien Teil kein Satz')
})

// Durchsicht Recht S1-7, R4: Die Antwort auf Frage 10 für alle Vorauszahlungen gilt auch für die Heizvorauszahlung der
// getrennten Heizkostenabrechnung, solange es keine eigene Stufe für sie gibt (E27).
import { prepaymentAnswerAt } from '../src/invoice.ts'
import type { PrepaymentInvoicedStep } from '../../shared/types.ts'
test('R4: Frage 10 „alle“ gilt für die Heizung ohne eigene Stufe; eine eigene geht vor', () => {
  const all: PrepaymentInvoicedStep[] = [{ from: '2024-01', answer: 'yes' }]
  assert.equal(prepaymentAnswerAt(all, '2025-12-31', 'heating'), 'yes')
  assert.equal(prepaymentAnswerAt([{ from: '2024-01', answer: 'yes', scope: 'all' }], '2025-12-31', 'heating'), 'yes')
  assert.equal(prepaymentAnswerAt([...all, { from: '2025-01', answer: 'no', scope: 'heating' }], '2025-12-31', 'heating'), 'no')
  assert.equal(prepaymentAnswerAt([...all, { from: '2025-01', answer: 'no', scope: 'heating' }], '2025-12-31'), 'yes', 'die Betriebskosten bleiben bei „alle“')
  assert.equal(prepaymentAnswerAt([{ from: '2025-01', answer: 'no', scope: 'heating' }], '2025-12-31'), null)
})

test('D5: codesOfNumber liest Objekt und Mietverhältnis, auch mit Bindestrich im Zeitraum', () => {
  assert.deepEqual(codesOfNumber('HS4K-B-2025-M7K3-20260315093012'), { propertyCode: 'HS4K', tenancyCode: 'M7K3' })
  assert.deepEqual(codesOfNumber('HS4K-K-2025-04-M7K3-20260315093012'), { propertyCode: 'HS4K', tenancyCode: 'M7K3' })
  assert.equal(codesOfNumber('kaputt'), null)
})

test('D6: geltend ist die Rechnung, die keine andere berichtigt, nicht die mit dem spätesten Zeitpunkt (Uhr zurückgestellt)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-d6-'))
  try {
    const opened = await openFreshDatabase(dir)
    try {
      const row = (number: string, kind: 'B' | 'K', issuedAt: string, corrects: string | null): NewIssuedInvoice => ({
        number, kind, propertyId: 'objekt-1', tenancyId: 't1', period: '2025-01', plantId: null, issuedAt, issuedOn: issuedAt.slice(0, 10), corrects,
        reason: corrects === null ? null : 'reopen', fingerprint: 'a'.repeat(64), model: JSON.stringify({ issuedOn: issuedAt.slice(0, 10) }), eInvoice: false,
      })
      await opened.write(async (db) => {
        await appendIssuedInvoice(db, row('AAAA-B-2025-TTTT-20260310120000', 'B', '2026-03-10T12:00:00.000Z', null))
        // Die Berichtigung entstand nach dem Zurückstellen der Uhr: früherer Zeitpunkt als die berichtigte Rechnung
        await appendIssuedInvoice(db, row('AAAA-K-2025-TTTT-20260301120000', 'K', '2026-03-01T12:00:00.000Z', 'AAAA-B-2025-TTTT-20260310120000'))
      })
      const archive = await opened.read((db) => archivedInvoices(db, 'objekt-1', '2025-01'))
      assert.equal(archive.get('t1')?.invoice.number, 'AAAA-K-2025-TTTT-20260301120000')
    } finally {
      opened.close()
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// Ein frischer Bestand mit dem Laden aus Fall C (`t-laden` in `objekt-1`), ohne Kurzzeichen; dazu im Archiv eine
// Rechnung eines anderen Objekts und Mietverhältnisses mit den Kurzzeichen AAAA und CCCC (aus einer späteren Sicherung).
async function withShopStock(work: (opened: Awaited<ReturnType<typeof openFreshDatabase>>, dir: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-ausstellen-'))
  const opened = await openFreshDatabase(dir)
  try {
    await opened.write(async (db) => {
      await db.insert(units).values({ propertyId: 'objekt-1', id: 'laden', name: 'Laden', areaM2: 100, participates: true })
      await db.insert(tenancies).values({ id: 't-laden', unitId: 'laden', tenantName: 't-laden', persons: 0, start: '2020-01-01' })
      await appendIssuedInvoice(db, {
        number: 'AAAA-B-2025-CCCC-20260310120000', kind: 'B', propertyId: 'objekt-weg', tenancyId: 't-weg', period: '2025-01', plantId: null,
        issuedAt: '2026-03-10T12:00:00.000Z', issuedOn: '2026-03-10', corrects: null, reason: null, fingerprint: 'a'.repeat(64), model: JSON.stringify({ issuedOn: '2026-03-10' }), eInvoice: false,
      })
    })
    await work(opened, dir)
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
const issueShop = (dir: string, random: () => number, newId = () => 'dok-1') => ({
  statement: shopOf(), ctx: ctxOf(), at: '2026-03-15T09:30:12.000Z', issuedOn: '2026-03-15', propertyId: 'objekt-1',
  periodKey: '2025-01', calendar: true, dataDir: dir, newId, random,
})

test('D5: ein neues Kurzzeichen nimmt keines aus dem Archiv (issued_invoices), auch wenn kein Datensatz es mehr trägt', async () => {
  await withShopStock(async (opened, dir) => {
    // Je vier Ziehungen ein Zeichen: zuerst AAAA (Objekt im Archiv), dann BBBB; fürs Mietverhältnis CCCC (Archiv), dann DDDD.
    let draws = 0
    const random = () => CODE_ALPHABET.indexOf('ABCD'[Math.min(3, Math.floor(draws++ / 4))] ?? 'A') / CODE_ALPHABET.length
    const result = await opened.write((db) => issueInvoice(db, issueShop(dir, random)))
    if (!('number' in result)) return assert.fail(JSON.stringify(result.blockers))
    assert.deepEqual(codesOfNumber(result.number), { propertyCode: 'BBBB', tenancyCode: 'DDDD' })
    assert.equal(draws, 16, 'je Kurzzeichen ein verworfener Versuch')
  })
})

test('D1: scheitert der Eintrag der E-Rechnung in documents, geht die geschriebene XML wieder weg', async () => {
  await withShopStock(async (opened, dir) => {
    await opened.write((db) => db.run(sql.raw("CREATE TRIGGER d1_block BEFORE INSERT ON documents BEGIN SELECT RAISE(ABORT, 'D1-Probe'); END")))
    await assert.rejects(opened.write((db) => issueInvoice(db, issueShop(dir, () => 0.5))), /insert into "documents"/)
    const files = fs.existsSync(documentsDir(dir)) ? fs.readdirSync(documentsDir(dir)) : []
    assert.deepEqual(files, [], 'keine Datei ohne Zeile')
    // Ohne die Sperre wird ausgestellt, mit genau einer Datei.
    await opened.write((db) => db.run(sql.raw('DROP TRIGGER d1_block')))
    const result = await opened.write((db) => issueInvoice(db, issueShop(dir, () => 0.5)))
    assert.ok('number' in result && result.invoice.eInvoiceFile !== null, JSON.stringify(result))
    assert.equal(fs.readdirSync(documentsDir(dir)).length, 1)
  })
})

test('V1: Guthaben ohne Zahlungsanweisung (BG-16) und ohne IBAN, BT-20 sagt Erstattung bzw. Verrechnung', () => {
  const cii = toCii(modelOf(shopOf()))
  assert.equal(cii.totals.payable, -11900)
  assert.deepEqual(en16931Violations(cii), [])
  const xml = writeCii(cii)
  assert.ok(!xml.includes('SpecifiedTradeSettlementPaymentMeans'), 'keine Zahlungsanweisung bei einem Guthaben')
  const back = readModel(xml, 'cii')
  assert.equal(back.iban, null)
  assert.equal(back.paymentTerms, 'Guthaben von 119,00 € zu Ihren Gunsten; es wird Ihnen erstattet bzw. verrechnet.')
  // Mit Nachzahlung bleibt alles wie bisher (dieselbe Rechnung, nur ohne vereinnahmte Vorauszahlung)
  const m = modelOf(shopOf())
  const due = toCii({ ...m, charge: { ...m.charge, prepayment: { ...m.charge.prepayment, grossCents: 0 } } })
  assert.equal(due.totals.payable, 273700)
  assert.equal(readModel(writeCii(due), 'cii').iban, 'DE02120300000000202051')
  assert.match(due.paymentTerms ?? '', /^Zahlbar innerhalb von 30 Tagen/)
})

// #945: Zahlt der Mieter per Lastschrift, fordert die E-Rechnung nicht zur Überweisung auf: keine Zahlungsanweisung (BG-16,
// Zahlungsart 58 mit der IBAN des Vermieters). Durchsicht M1: Sie nennt keinen Tag des Einzugs, den nennt allein das
// Anschreiben (Vorabankündigung, `debitDateOf` vom Datum des Briefs, das sich nach dem Ausstellen noch ändert). Ohne
// Lastschrift fehlt der Merker im Modell, alte Modelle bleiben gleich.
const DEBIT_TERMS = 'Der Betrag wird per SEPA-Lastschrift eingezogen; den Tag des Einzugs nennt Ihnen das Anschreiben der Abrechnung.'
const SEE_LETTER_TERMS = 'Zur Zahlung beachten Sie bitte das Anschreiben der Abrechnung.'
// Offene Vorauszahlungen (I4b) am Stand: 2.000,00 gezahlt, der Rest des Solls offen; Brief weiter mit Guthaben.
const openPrepayments = (st: Statement): Statement => {
  const c = st.charge ?? assert.fail('charge fehlt')
  return { ...st, charge: { ...c, prepayment: { ...c.prepayment, grossCents: 200000, openGrossCents: c.prepayment.grossCents + c.prepayment.openGrossCents - 200000 } } }
}
// Nachzahlung im Brief und in der Rechnung: keine Vorauszahlung im Soll.
const owing = (st: Statement): Statement => {
  const c = st.charge ?? assert.fail('charge fehlt')
  return { ...st, charge: { ...c, prepayment: { ...c.prepayment, grossCents: 0, openGrossCents: 0 }, balance: { ...c.balance, grossCents: -c.costsCents } } }
}
const nachzahlung = (m: ReturnType<typeof modelOf>) => ({ ...m, charge: { ...m.charge, prepayment: { ...m.charge.prepayment, grossCents: 0 }, balance: { ...m.charge.balance, grossCents: -m.charge.costsCents } } })
test('#945: Nachzahlung bei Lastschrift: keine Zahlungsanweisung, keine IBAN des Vermieters, BT-20 ohne Tag des Einzugs', () => {
  const plain = modelOf(shopOf())
  assert.equal('debit' in plain, false, 'Überweisung: kein Merker im Modell')
  const m = modelOf(shopOf(), ctxOf({ debit: true }))
  assert.equal(m.debit, true)
  assert.equal('debitOn' in m, false)
  const due = toCii(nachzahlung(m))
  assert.equal(due.totals.payable, 273700)
  assert.deepEqual(en16931Violations(due), [])
  assert.equal(due.iban, null)
  assert.equal(due.paymentTerms, DEBIT_TERMS)
  const xml = writeCii(due)
  assert.ok(!xml.includes('SpecifiedTradeSettlementPaymentMeans'), 'keine Zahlungsanweisung')
  assert.ok(!xml.includes('DE02120300000000202051'), 'keine IBAN des Vermieters')
  assert.ok(!xml.includes('DueDateDateTime'), 'kein Fälligkeitstag')
  const back = readModel(xml, 'cii')
  assert.equal(back.iban, null)
  assert.equal(back.paymentTerms, DEBIT_TERMS)
  // Guthaben bei Lastschrift: derselbe Satz wie bei Überweisung, keine Zahlungsanweisung
  assert.deepEqual(toCii(m), toCii(plain))
  // Überweisung unverändert
  assert.equal(toCii(nachzahlung(plain)).iban, 'DE02120300000000202051')
})

// Durchsicht S2: Offene Vorauszahlungen (I4b): Die Rechnung setzt nur die gezahlten ab und weist einen Zahlbetrag aus, der
// Brief rechnet mit dem Soll und nennt ein Guthaben. Bei Lastschrift kündigt die E-Rechnung dann keinen Einzug an und
// fordert nicht zur Überweisung auf; bei Überweisung bleibt sie, wie sie war.
test('#945 S2: Lastschrift, Zahlbetrag mit offenen Vorauszahlungen, Brief mit Guthaben: kein Einzug, keine Zahlungsanweisung', () => {
  const m = modelOf(openPrepayments(shopOf()), ctxOf({ debit: true }))
  assert.ok(m.charge.balance.grossCents > 0, 'der Brief nennt ein Guthaben')
  const cii = toCii(m)
  assert.equal(cii.totals.payable, 73700)
  assert.deepEqual(en16931Violations(cii), [])
  assert.equal(cii.iban, null)
  assert.equal(cii.paymentTerms, SEE_LETTER_TERMS)
  assert.ok(!writeCii(cii).includes('SpecifiedTradeSettlementPaymentMeans'))
})

// #966: Dasselbe bei Überweisung. Die Rechnung setzt nur die gezahlten Vorauszahlungen ab (§ 14 Abs. 5 Satz 2 UStG) und
// weist einen Zahlbetrag aus (BT-115 bleibt), der Brief rechnet mit dem Soll und nennt ein Guthaben: Die E-Rechnung fordert
// dann nicht zur Zahlung auf, sondern verweist auf das Anschreiben. Der Merker `paymentPerLetter` entsteht nur so beim
// Ausstellen; ein älteres Modell ohne ihn ergibt dieselbe XML wie bisher (die lesbare Fassung einer Rechnung ohne
// E-Rechnung entsteht bei jedem Abruf aus dem Modell).
test('#966: Überweisung, Zahlbetrag mit offenen Vorauszahlungen, Brief mit Guthaben: Verweis auf das Anschreiben', () => {
  const m = modelOf(openPrepayments(shopOf()))
  assert.ok(m.charge.balance.grossCents > 0, 'der Brief nennt ein Guthaben')
  assert.equal(m.paymentPerLetter, true)
  const cii = toCii(m)
  assert.equal(cii.totals.payable, 73700, 'BT-115 unverändert')
  assert.deepEqual(en16931Violations(cii), [])
  assert.equal(cii.iban, null)
  assert.equal(cii.paymentTerms, SEE_LETTER_TERMS)
  const xml = writeCii(cii)
  assert.ok(!xml.includes('SpecifiedTradeSettlementPaymentMeans'), 'keine Zahlungsanweisung')
  assert.ok(!xml.includes('DE02120300000000202051'), 'keine IBAN des Vermieters')
  assert.match(xml, /<ram:DuePayableAmount>737\.00<\/ram:DuePayableAmount>/)
  // Älteres Modell ohne Merker: wie bisher, Zahlungsart 58 mit IBAN und Zahlungsfrist
  const { paymentPerLetter: _merker, ...old } = m
  const before = toCii(old)
  assert.equal(before.iban, 'DE02120300000000202051')
  assert.equal(before.paymentTerms, 'Zahlbar innerhalb von 30 Tagen nach Zugang der Rechnung.')
  assert.match(writeCii(before), /<ram:TypeCode>58<\/ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE02120300000000202051<\/ram:IBANID>/)
})

test('#966 Gegenprobe: gewöhnliche Nachzahlung und Guthaben bei Überweisung ohne Merker, XML wie bisher', () => {
  const due = modelOf(owing(shopOf()))
  assert.ok(due.charge.balance.grossCents < 0, 'Nachzahlung im Brief')
  assert.equal('paymentPerLetter' in due, false)
  const cii = toCii(due)
  assert.equal(cii.iban, 'DE02120300000000202051')
  assert.equal(cii.paymentTerms, 'Zahlbar innerhalb von 30 Tagen nach Zugang der Rechnung.')
  assert.match(writeCii(cii), /<ram:TypeCode>58<\/ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE02120300000000202051<\/ram:IBANID>/)
  assert.equal('paymentPerLetter' in modelOf(shopOf()), false, 'Guthaben in Rechnung und Brief: kein Merker')
})

// Durchsicht S2 des Zweigs: Den Einzug kündigt BT-20 nur an, wenn der Zahlbetrag der Nachzahlung im Brief entspricht. Mit
// offenen Vorauszahlungen ist BT-115 höher (hier 1.381,00 statt 381,00), die Vorabankündigung im Brief nennt aber nur die
// Nachzahlung; dann verweist BT-20 auf das Anschreiben. Bei Überweisung bleibt der Fall wie bisher: Der Rechnungsteil des
// Briefs nennt die 1.381,00 selbst (`invoiceNotes`: „zusammen mit der Nachzahlung sind … zu zahlen“).
const owingWithOpen = (st: Statement): Statement => {
  const c = st.charge ?? assert.fail('charge fehlt')
  const paid = c.costsCents - 138100
  return { ...st, charge: { ...c, prepayment: { ...c.prepayment, grossCents: paid, openGrossCents: 100000 }, balance: { ...c.balance, grossCents: -38100 } } }
}
test('S2: Lastschrift, Nachzahlung 381,00 im Brief, Zahlbetrag 1.381,00: Verweis auf das Anschreiben, keine Zahlungsanweisung', () => {
  const cii = toCii(modelOf(owingWithOpen(shopOf()), ctxOf({ debit: true })))
  assert.equal(cii.totals.payable, 138100)
  assert.deepEqual(en16931Violations(cii), [])
  assert.equal(cii.iban, null)
  assert.equal(cii.paymentTerms, SEE_LETTER_TERMS)
  assert.ok(!writeCii(cii).includes('SpecifiedTradeSettlementPaymentMeans'))
  // Überweisung: wie bisher, ohne Merker
  const plainModel = modelOf(owingWithOpen(shopOf()))
  assert.equal('paymentPerLetter' in plainModel, false)
  const plain = toCii(plainModel)
  assert.equal(plain.iban, 'DE02120300000000202051')
  assert.equal(plain.paymentTerms, 'Zahlbar innerhalb von 30 Tagen nach Zugang der Rechnung.')
})

// Durchsicht S1 des Zweigs: Ein anderer Zahlungsweg als in der geltenden Rechnung ist eine Änderung ihres Inhalts (die
// Rechnung fordert sonst zur Überweisung auf, während der neue Brief den Einzug ankündigt). `paymentPerLetter` zählt nicht.
test('S1: correctionPlan berichtigt bei geändertem Zahlungsweg, sonst keep; altes Modell ohne Merker bei Überweisung keep', () => {
  const st = owing(shopOf())
  const transfer = modelOf(st)
  const debit = modelOf(st, ctxOf({ debit: true }))
  assert.equal(correctionPlan(transfer, st, null, undefined, true).action, 'issue', 'Überweisung → Lastschrift')
  assert.equal(correctionPlan(debit, st, null, undefined, false).action, 'issue', 'Lastschrift → Überweisung')
  assert.equal(correctionPlan(transfer, st, null, undefined, false).action, 'keep')
  assert.equal(correctionPlan(debit, st, null, undefined, true).action, 'keep')
  assert.equal(correctionPlan(transfer, st, null).action, 'keep', 'ohne Angabe wie bisher')
  // `paymentPerLetter` steht nicht im Vergleich: ein Modell mit und eines ohne den Merker, sonst gleich
  const open = openPrepayments(shopOf())
  const withMark = modelOf(open)
  assert.equal(withMark.paymentPerLetter, true)
  const { paymentPerLetter: _m, ...older } = withMark
  assert.equal(correctionPlan(older, open, null, undefined, false).action, 'keep')
})

// Nachprüfung: Berichtigt wird nur, wenn sich die Zahlungsangabe der Rechnung ändert (BG-16, BT-20). Bei einem Guthaben
// oder ohne Zahlbetrag schreibt die Rechnung für beide Wege dasselbe; dann keine K mit neuer Nummer und gleichem Inhalt.
test('S1: Guthaben oder Zahlbetrag 0, Zahlungsweg gewechselt: keep, die Rechnung bliebe gleich', () => {
  const credit = shopOf()
  assert.ok((credit.charge?.balance.grossCents ?? 0) > 0, 'Guthaben')
  assert.equal(correctionPlan(modelOf(credit), credit, null, undefined, true).action, 'keep', 'Überweisung → Lastschrift')
  assert.equal(correctionPlan(modelOf(credit, ctxOf({ debit: true })), credit, null, undefined, false).action, 'keep', 'Lastschrift → Überweisung')
  const c = credit.charge ?? assert.fail('charge fehlt')
  const even: Statement = { ...credit, charge: { ...c, prepayment: { ...c.prepayment, grossCents: c.costsCents, openGrossCents: 0 }, balance: { ...c.balance, grossCents: 0 } } }
  assert.equal(correctionPlan(modelOf(even), even, null, undefined, true).action, 'keep', 'Zahlbetrag 0')
})

// Durchsicht fix/praxis-ui K1/K2: Ein Komma am Zeilenende wird beim Einfügen nicht doppelt; ohne Komma wird nur zerlegt,
// wenn hinter der fünfstelligen Zahl ein Ort ohne Ziffern folgt.
test('Durchsicht K1/K2: Einfügen ohne doppeltes Komma, kein Zerlegen vor „Halle 3“', async () => {
  const { pastedAsLine } = await import('../../shared/invoiceAddress.ts')
  assert.equal(pastedAsLine('Hauptstr. 5,\n12345 Musterstadt'), 'Hauptstr. 5, 12345 Musterstadt')
  assert.equal(pastedAsLine('Hauptstr. 5\r\n12345 Musterstadt\n'), 'Hauptstr. 5, 12345 Musterstadt')
  assert.equal(splitAddress('Gewerbepark 12345 Halle 3').postcode, '')
  assert.deepEqual(splitAddress('Gewerbepark 12345 Halle 3 99999 Ort'), { lines: ['Gewerbepark 12345 Halle 3'], postcode: '99999', city: 'Ort', country: 'DE' })
  assert.deepEqual(splitAddress('Hauptstr. 5 12345 Frankfurt am Main'), { lines: ['Hauptstr. 5'], postcode: '12345', city: 'Frankfurt am Main', country: 'DE' })
})

// #1049: Nennt das Anschreiben `{Zahlungstag}`, trägt das Modell die Tage (`payDayDays`) und BT-20 sagt dasselbe
// Zahlungsziel wie der Brief, ohne Datum und ohne BT-9. Ohne den Platzhalter fehlt der Merker, die XML bleibt gleich.
test('#1049: Zahlungstag im Anschreiben: BT-20 mit den Tagen ab dem Datum des Anschreibens, kein BT-9', () => {
  const m = modelOf(owing(shopOf()), ctxOf({ payDayDays: 21 }))
  assert.equal(m.payDayDays, 21)
  const cii = toCii(m)
  assert.deepEqual(en16931Violations(cii), [])
  assert.equal(cii.paymentTerms, 'Zahlbar bis zu dem Tag, den das Anschreiben der Abrechnung nennt: 21 Tage nach dem Datum des Anschreibens.')
  assert.equal(cii.dueDate, null)
  assert.equal(cii.iban, 'DE02120300000000202051')
  assert.equal(readModel(writeCii(cii), 'cii').paymentTerms, cii.paymentTerms)
  // ohne Platzhalter: kein Merker, XML wie bisher
  const plain = modelOf(owing(shopOf()))
  assert.equal('payDayDays' in plain, false)
  assert.equal(toCii(plain).paymentTerms, 'Zahlbar innerhalb von 30 Tagen nach Zugang der Rechnung.')
  // Lastschrift und Verweis auf das Anschreiben gehen vor; ein Guthaben bleibt beim Satz zur Erstattung
  assert.equal(toCii(modelOf(owing(shopOf()), ctxOf({ payDayDays: 21, debit: true }))).paymentTerms, DEBIT_TERMS)
  assert.equal('payDayDays' in modelOf(owing(shopOf()), ctxOf({ payDayDays: 21, debit: true })), false)
  assert.equal(toCii(modelOf(openPrepayments(shopOf()), ctxOf({ payDayDays: 21 }))).paymentTerms, SEE_LETTER_TERMS)
  assert.match(toCii(modelOf(shopOf(), ctxOf({ payDayDays: 21 }))).paymentTerms ?? '', /^Guthaben von/)
})

test('#1231: kurz nach Mitternacht tragen Nummer, Rechnungsdatum und Sperre den örtlichen Tag, der Zeitpunkt bleibt UTC', async () => {
  const zone = process.env.TZ
  process.env.TZ = 'Europe/Berlin'
  try {
    await withShopStock(async (opened, dir) => {
      let n = 0
      const result = await opened.write((db) => issueInvoice(db, { ...issueShop(dir, () => (n++ % 31) / 31), at: '2026-12-31T23:30:05.000Z', issuedOn: '2027-01-01' }))
      if (!('number' in result)) return assert.fail(JSON.stringify(result.blockers))
      assert.match(result.number, /-20270101003005$/)
      assert.equal(result.model.issuedOn, '2027-01-01')
      const row = (await opened.read((db) => readIssuedInvoices(db))).find((r) => r.number === result.number) ?? assert.fail('Zeile fehlt')
      assert.equal(row.issuedAt, '2026-12-31T23:30:05.000Z')
      assert.equal(row.lockedUntil, '2035-12-31')
    })
  } finally {
    if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone
  }
})
