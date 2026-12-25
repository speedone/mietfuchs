// E-Rechnungen lesen (#189): XRechnung (UBL, CII) und das XML aus ZUGFeRD/Factur-X.
//
// Alle Rechnungen hier sind erfunden. Die Dateien unter fixtures/e-invoice/ stammen aus der
// Testsuite der KoSIT (Apache-2.0, siehe HERKUNFT.md dort) und sind ebenfalls keine echten
// Rechnungen. Echte Rechnungen gehören nie ins Repo.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { signedDecimalToCents } from '../src/xml.ts'
import { detectEInvoice } from '../src/eInvoice/detect.ts'
import { readModel } from '../src/eInvoice/read.ts'
import { checkEInvoice } from '../src/eInvoice/check.ts'
import { inputVatFromEInvoice, toRawExtraction } from '../src/eInvoice/toRaw.ts'
import { isEInvoiceDocument, readEInvoice, type EInvoiceResult } from '../src/eInvoice/index.ts'
import { normalizeAmounts } from '../src/invoiceAmounts.ts'
import { toExtraction } from '../src/extract.ts'
import { informsOnly } from '../../shared/assessment.ts'
import type { EInvoice, EInvoiceSyntax } from '../src/eInvoice/model.ts'
import { ciiOf, consistent, docCharge, invoice, line, S7, ublOf, vat, xmlOf } from '../testing/eInvoiceXml.ts'

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'e-invoice')
const fixture = (name: string) => fs.readFileSync(path.join(FIXTURES, name), 'utf8')

const UBL_NS = 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2'
const UBL_CN_NS = 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2'
const CII_NS = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100'
const XRECHNUNG = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0'

const ciiWithGuideline = (id: string) => `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="${CII_NS}" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100">
  <rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>${id}</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>
</rsm:CrossIndustryInvoice>`

// ---------- Erkennen ----------

test('E-Rechnung erkennen: UBL-Rechnung mit Vorgabe-Namensraum und mit Präfix', () => {
  const plain = `<Invoice xmlns="${UBL_NS}" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"><cbc:CustomizationID>${XRECHNUNG}</cbc:CustomizationID></Invoice>`
  assert.deepEqual(detectEInvoice(plain), { syntax: 'ubl-invoice', profile: XRECHNUNG })
  const prefixed = `<ubl:Invoice xmlns:ubl="${UBL_NS}"/>`
  assert.deepEqual(detectEInvoice(prefixed), { syntax: 'ubl-invoice', profile: null })
})

test('E-Rechnung erkennen: UBL-Gutschrift', () => {
  assert.deepEqual(detectEInvoice(`<CreditNote xmlns="${UBL_CN_NS}"/>`), { syntax: 'ubl-credit-note', profile: null })
})

test('E-Rechnung erkennen: CII mit Präfix und als Vorgabe-Namensraum, Profil aus der Guideline', () => {
  assert.deepEqual(detectEInvoice(ciiWithGuideline(XRECHNUNG)), { syntax: 'cii', profile: XRECHNUNG })
  assert.deepEqual(detectEInvoice(`<CrossIndustryInvoice xmlns="${CII_NS}"/>`), { syntax: 'cii', profile: null })
})

test('E-Rechnung erkennen: anderes XML ist keine E-Rechnung', () => {
  assert.equal(detectEInvoice('<Invoice xmlns="urn:example"/>'), null)
  assert.equal(detectEInvoice('<Invoice/>'), null)
  assert.equal(detectEInvoice('<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"/>'), null)
})

test('E-Rechnung erkennen: Profile MINIMUM und BASIC WL tragen keine Positionen', () => {
  for (const id of ['urn:factur-x.eu:1p0:minimum', 'urn:factur-x.eu:1p0:basicwl']) {
    const found = detectEInvoice(ciiWithGuideline(id))
    assert.ok(found && 'refused' in found, id)
    assert.match(found.refused, /keine Positionen/)
  }
})

test('E-Rechnung erkennen: ZUGFeRD 1.0 wird nicht übernommen', () => {
  const found = detectEInvoice('<rsm:CrossIndustryDocument xmlns:rsm="urn:ferd:CrossIndustryDocument:invoice:1p0"/>')
  assert.ok(found && 'refused' in found)
  assert.match(found.refused, /ZUGFeRD 1\.0/)
})

test('E-Rechnung erkennen: Dokumenttyp-Erklärung und abgeschnittenes XML werden abgelehnt', () => {
  const doctype = detectEInvoice(`<!DOCTYPE Invoice [<!ENTITY a "b">]><Invoice xmlns="${UBL_NS}"/>`)
  assert.ok(doctype && 'refused' in doctype)
  const cut = detectEInvoice(`<Invoice xmlns="${UBL_NS}"><cbc:ID>1`)
  assert.ok(cut && 'refused' in cut)
})

// ---------- Lesen: KoSIT-Testsuite (Werte von Hand aus dem XML abgeschrieben) ----------

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

for (const [file, syntax] of [['03.06a-INVOICE_ubl.xml', 'ubl-invoice'], ['03.06a-INVOICE_uncefact.xml', 'cii']] as const) {
  test(`E-Rechnung lesen: KoSIT 03.06a (${syntax}), negative Position und Gruppe Z`, () => {
    const inv = readModel(fixture(file), syntax)
    assert.deepEqual(inv.unreadable, [])
    assert.equal(inv.typeCode, '380')
    assert.equal(inv.number, '112233')
    assert.equal(inv.issueDate, '2021-04-23')
    assert.equal(inv.dueDate, '2021-04-28')
    assert.equal(inv.deliveryDate, '2020-11-23')
    assert.equal(inv.currency, 'EUR')
    assert.equal(inv.seller, 'Testverkäufer')
    assert.equal(inv.buyer, 'Testkäufer')
    assert.equal(inv.iban, 'DE79000000001234567890')
    assert.equal(inv.precedingInvoice, null)
    assert.deepEqual(inv.lines.map((l) => [l.id, l.name, l.netCents, l.unitCode, l.vat.category, l.vat.rateBasisPoints]), [
      ['1', 'Neumotor', 100000, 'C62', 'S', 1900],
      ['2', 'Bemessungsgrundlage und Umsatzsteuer auf Altteil', 10000, 'C62', 'S', 1900],
      ['3', 'Korrektur/Stornierung Bemessungsgrundlage der Umsatzsteuer auf Altteil', -10000, 'C62', 'Z', 0],
      ['4', 'Montage', 50000, 'HUR', 'S', 1900],
    ])
    assert.deepEqual(inv.charges, [])
    assert.deepEqual(inv.vatGroups, [
      { vat: { category: 'S', rateBasisPoints: 1900 }, basisCents: 160000, taxCents: 30400, exemptionReason: null },
      { vat: { category: 'Z', rateBasisPoints: 0 }, basisCents: -10000, taxCents: 0, exemptionReason: null },
    ])
    assert.deepEqual(inv.totals, { lineNet: 150000, allowances: null, charges: null, taxExclusive: 150000, tax: 30400, taxInclusive: 180400, prepaid: null, rounding: null, payable: 180400 })
  })

  test(`E-Rechnung lesen: KoSIT 03.06a (${syntax}), Angaben der Rechnungsansicht`, () => {
    const inv = readModel(fixture(file), syntax)
    // In der UBL-Datei der KoSIT stehen Ort und PLZ vertauscht (CityName 12345); gelesen wird, was dasteht.
    const address = syntax === 'cii'
      ? { lines: ['Teststraße'], postcode: '12345', city: 'Testhausen', country: 'DE' }
      : { lines: ['Teststraße'], postcode: 'Testhausen', city: '12345', country: 'DE' }
    assert.deepEqual(inv.sellerAddress, address)
    assert.deepEqual(inv.buyerAddress, address)
    assert.equal(inv.sellerVatId, 'DE12345464867')
    assert.deepEqual(inv.lines.map((l) => [l.quantity, l.unitPrice]), [['1.00', '1000.00'], ['1.00', '100.00'], ['-1.00', '100.00'], ['1.00', '500.00']])
  })
}

test('E-Rechnung lesen: Zahlungsbedingungen (BT-20) in UBL und CII', () => {
  const inv = invoice({ paymentTerms: 'Zahlbar innerhalb von 14 Tagen ohne Abzug.' })
  assert.equal(readModel(ublOf(inv), 'ubl-invoice').paymentTerms, 'Zahlbar innerhalb von 14 Tagen ohne Abzug.')
  assert.equal(readModel(ciiOf({ ...inv, syntax: 'cii' }), 'cii').paymentTerms, 'Zahlbar innerhalb von 14 Tagen ohne Abzug.')
})

for (const [file, syntax] of [['03.01a-INVOICE_ubl.xml', 'ubl-invoice'], ['03.01a-INVOICE_uncefact.xml', 'cii']] as const) {
  test(`E-Rechnung lesen: KoSIT 03.01a (${syntax}), Versorger mit Abschlägen und Lastschrift`, () => {
    const inv = readModel(fixture(file), syntax)
    assert.deepEqual(inv.unreadable, [])
    assert.equal(inv.number, '123456789')
    assert.equal(inv.issueDate, '2019-02-28')
    assert.equal(inv.dueDate, '2019-03-14')
    assert.equal(inv.periodStart, '2018-05-01')
    assert.equal(inv.periodEnd, '2019-01-31')
    assert.equal(inv.seller, '[Seller name]')
    // Lastschrift (59): Die Kontoverbindung ist die des Käufers, keine IBAN des Empfängers.
    assert.equal(inv.iban, null)
    assert.equal(inv.lines.length, 14)
    assert.deepEqual([inv.lines[0].id, inv.lines[0].name, inv.lines[0].netCents, inv.lines[0].unitCode], ['1.1', 'Arbeitspreis Strom', 20430, 'KWH'])
    assert.equal(inv.lines[2].unitCode, 'DAY')
    // Unabhängig vom Kopf: Die Summe der gelesenen Positionen ergibt BT-106 aus der Datei.
    assert.equal(sum(inv.lines.map((l) => l.netCents)), 68728)
    assert.deepEqual(inv.vatGroups, [
      { vat: { category: 'S', rateBasisPoints: 1900 }, basisCents: 57889, taxCents: 10999, exemptionReason: null },
      { vat: { category: 'S', rateBasisPoints: 700 }, basisCents: 10839, taxCents: 759, exemptionReason: null },
    ])
    assert.deepEqual(inv.totals, { lineNet: 68728, allowances: null, charges: null, taxExclusive: 68728, tax: 11758, taxInclusive: 80486, prepaid: 103000, rounding: null, payable: -22514 })
  })
}

// Für die eigene E-Rechnung (#316) liest Mietfuchs zusätzlich Bemerkungen (BT-22), Spezifikationskennung (BT-24),
// Steuernummer des Verkäufers (BT-32) und den Befreiungsgrund einer Steuergruppe (BT-120). Die UBL-Bemerkung trägt ihren
// Betreffcode vorn („#ADU#“), wie sie dasteht; CII führt ihn getrennt.
for (const [file, syntax, note] of [
  ['03.06a-INVOICE_ubl.xml', 'ubl-invoice', '#ADU#Rechnung enthält 100 EUR (Umsatz)Steuer auf Altteile gem. Abschn. 10.5 Abs. 3 UStAE'],
  ['03.06a-INVOICE_uncefact.xml', 'cii', 'Rechnung enthält 100 EUR (Umsatz)Steuer auf Altteile gem. Abschn. 10.5 Abs. 3 UStAE'],
] as const) {
  test(`E-Rechnung lesen: KoSIT 03.06a (${syntax}), Bemerkung, Spezifikation und Steuernummer`, () => {
    const inv = readModel(fixture(file), syntax)
    assert.deepEqual(inv.notes, [note])
    assert.equal(inv.specificationId, XRECHNUNG)
    assert.equal(inv.sellerTaxNumber, '1121081508150')
    assert.equal(inv.sellerVatId, 'DE12345464867')
    assert.deepEqual(inv.vatGroups.map((g) => g.exemptionReason), [null, null])
  })
}

test('E-Rechnung lesen: KoSIT 02.03a, Steuernummer neben fremder USt-IdNr., Bemerkung nur aus dem Kopf', () => {
  const inv = readModel(fixture('02.03a-INVOICE_ubl.xml'), 'ubl-invoice')
  assert.equal(inv.sellerTaxNumber, '123/456/789')
  assert.deepEqual(inv.notes, ['#AAC#Invoice Note Description'])
})

test('E-Rechnung lesen: KoSIT 03.01a (cii), Bemerkungen der Positionen zählen nicht zum Kopf', () => {
  const inv = readModel(fixture('03.01a-INVOICE_uncefact.xml'), 'cii')
  assert.ok(!inv.notes.includes('Arbeitspreis Strom'), inv.notes.join(' | '))
  assert.equal(inv.specificationId, XRECHNUNG)
})

test('E-Rechnung lesen: Befreiungsgrund einer Steuergruppe (BT-120) in UBL und CII', () => {
  const exempt = '<cbc:TaxExemptionReason>Steuerfrei nach § 4 Nr. 12 UStG</cbc:TaxExemptionReason>'
  const base = invoice({ syntax: 'ubl-invoice', lines: [line(10000, 'Miete', { vat: vat('E', 0) })] })
  const ubl = ublOf(base).replace('<cbc:ID>E</cbc:ID><cbc:Percent>0.00</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>', `<cbc:ID>E</cbc:ID><cbc:Percent>0.00</cbc:Percent>${exempt}<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`)
  assert.notEqual(ubl, ublOf(base))
  assert.equal(readModel(ubl, 'ubl-invoice').vatGroups[0].exemptionReason, 'Steuerfrei nach § 4 Nr. 12 UStG')
  const cii = ciiOf({ ...base, syntax: 'cii' }).replace('<ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>', '<ram:TypeCode>VAT</ram:TypeCode><ram:ExemptionReason>Steuerfrei nach § 4 Nr. 12 UStG</ram:ExemptionReason><ram:BasisAmount>')
  assert.equal(readModel(cii, 'cii').vatGroups[0].exemptionReason, 'Steuerfrei nach § 4 Nr. 12 UStG')
})

test('E-Rechnung lesen: KoSIT 02.03a, Zu- und Abschlag auf Dokumentebene, BT-110 nur in Rechnungswährung', () => {
  const inv = readModel(fixture('02.03a-INVOICE_ubl.xml'), 'ubl-invoice')
  assert.deepEqual(inv.unreadable, [])
  assert.equal(inv.number, '1234567')
  assert.equal(inv.issueDate, '2018-04-13')
  assert.equal(inv.seller, '[Seller name]')
  assert.equal(inv.iban, 'DE79000000001234567890')
  assert.deepEqual(inv.charges, [
    { charge: true, cents: 0, reason: 'Testing', vat: { category: 'E', rateBasisPoints: 0 } },
    { charge: false, cents: 0, reason: 'Fixed long term', vat: { category: 'E', rateBasisPoints: 0 } },
  ])
  assert.equal(inv.totals.tax, 204844)
  assert.equal(inv.totals.taxInclusive, 1282969)
  assert.equal(inv.totals.prepaid, 1282969)
  assert.equal(inv.totals.payable, 0)
  assert.equal(inv.totals.allowances, 0)
  assert.equal(inv.totals.charges, 0)
  assert.equal(sum(inv.lines.map((l) => l.netCents)), 1078125)
  assert.equal(inv.lines[0].name, 'Beratung')
})

test('E-Rechnung lesen: KoSIT 01.18a, korrigierte Rechnung mit Bezug auf die Vorgängerrechnung', () => {
  const inv = readModel(fixture('01.18a-INVOICE_ubl.xml'), 'ubl-invoice')
  assert.equal(inv.typeCode, '384')
  assert.equal(inv.number, 'PRG1502112')
  assert.deepEqual(inv.precedingInvoice, { number: 'PRG1502168', date: null })
  assert.equal(inv.totals.taxInclusive, 1055530)
})

// ---------- Lesen: Rundlauf über den Testbauer ----------

function roundTrip(inv: EInvoice, xml: string, syntax: EInvoiceSyntax) {
  assert.deepEqual(readModel(xml, syntax), inv)
}

const SAMPLES: [string, EInvoice][] = [
  ['zwei Steuersätze', invoice({ lines: [line(10000, 'Wartung', { id: '1' }), line(5000, 'Ersatzteil ermäßigt', { id: '2', vat: S7 })] })],
  ['Zu- und Abschlag auf Dokumentebene', invoice({ charges: [docCharge(true, 2000, 'Entsorgung'), docCharge(false, 500, 'Rabatt')] })],
  ['negative Position', invoice({ lines: [line(10000, 'Leistung', { id: '1' }), line(-2500, 'Gutschrift Altteil', { id: '2' })] })],
  ['bereits bezahlte Abschläge', invoice({ totals: { lineNet: null, allowances: null, charges: null, taxExclusive: null, tax: null, taxInclusive: null, prepaid: 5000, rounding: null, payable: null } })],
  ['Vorgängerrechnung und Zeitraum', invoice({ typeCode: '384', precedingInvoice: { number: 'R-2025-0041', date: '2025-02-01' }, periodStart: '2025-01-01', periodEnd: '2025-12-31' })],
  ['Lastschrift ohne IBAN', invoice({ iban: null })],
  ['Beschreibung und Einheit', invoice({ lines: [line(11000, 'Arbeitszeit', { description: 'Monteur, 2 Stunden', unitCode: 'HUR' })] })],
]

for (const [name, inv0] of SAMPLES) {
  // Die Vorausgezahlten stehen erst nach `consistent` in den Summen; `invoice` mit `totals` rechnet nicht nach.
  const inv = inv0.totals.lineNet === null ? consistent(inv0) : inv0
  test(`E-Rechnung lesen: Rundlauf UBL, ${name}`, () => roundTrip(inv, ublOf(inv), 'ubl-invoice'))
  test(`E-Rechnung lesen: Rundlauf CII, ${name}`, () => roundTrip({ ...inv, syntax: 'cii' }, ciiOf({ ...inv, syntax: 'cii' }), 'cii'))
}

test('E-Rechnung lesen: Rundlauf UBL-Gutschrift, Beträge stehen positiv', () => {
  const inv = invoice({ syntax: 'ubl-credit-note', typeCode: '381' })
  roundTrip(inv, ublOf(inv), 'ubl-credit-note')
  assert.ok(inv.lines[0].netCents > 0)
})

test('E-Rechnung lesen: ein zweites BT-110 in fremder Währung zählt nicht', () => {
  const inv = invoice()
  assert.equal(readModel(ublOf(inv, { foreignTaxTotal: true }), 'ubl-invoice').totals.tax, inv.totals.tax)
})

test('E-Rechnung lesen: ein Betrag mit drei Nachkommastellen ist unlesbar, nicht gerundet', () => {
  const xml = ublOf(invoice()).replace('<cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount><cac:Item>', '<cbc:LineExtensionAmount currencyID="EUR">100.005</cbc:LineExtensionAmount><cac:Item>')
  const inv = readModel(xml, 'ubl-invoice')
  assert.deepEqual(inv.unreadable, ['BT-131 Position 1'])
})

test('E-Rechnung lesen: ein CII-Datum in fremdem Format ist unlesbar', () => {
  const xml = ciiOf({ ...invoice(), syntax: 'cii' }).replace('<udt:DateTimeString format="102">20250314</udt:DateTimeString>', '<udt:DateTimeString format="610">202503</udt:DateTimeString>')
  const inv = readModel(xml, 'cii')
  assert.equal(inv.issueDate, null)
  assert.deepEqual(inv.unreadable, ['BT-2'])
})

test('E-Rechnung lesen: Umlaute aus ISO-8859-1 über decodeXml', async () => {
  const { decodeXml } = await import('../src/xml.ts')
  const xml = ublOf(invoice({ seller: 'Müller Sanitär' })).replace('encoding="UTF-8"', 'encoding="ISO-8859-1"')
  const decoded = decodeXml(Buffer.from(xml, 'latin1'))
  assert.ok('xml' in decoded)
  assert.equal(readModel(decoded.xml, 'ubl-invoice').seller, 'Müller Sanitär')
})

// ---------- Prüfen ----------

const notesOf = (inv: EInvoice): string[] => {
  const r = checkEInvoice(inv)
  if ('refused' in r) return assert.fail(`abgelehnt: ${r.refused}`)
  return r.notes
}
const refusalOf = (inv: EInvoice): string => {
  const r = checkEInvoice(inv)
  if (!('refused' in r)) return assert.fail('nicht abgelehnt')
  return r.refused
}

test('E-Rechnung prüfen: Rechnung, Gutschrift und Schlussrechnung ohne Notiz', () => {
  for (const typeCode of ['380', '381', '875', '876', '877']) assert.deepEqual(notesOf(invoice({ typeCode })), [], typeCode)
})

test('E-Rechnung prüfen: Abschlags- und Teilrechnungen werden nicht übernommen (sonst zählte die Schlussrechnung doppelt)', () => {
  for (const typeCode of ['386', '326']) assert.match(refusalOf(invoice({ typeCode })), /Schlussrechnung doppelt/, typeCode)
})

test('E-Rechnung prüfen: andere Rechnungsarten werden mit ihrer Nummer abgelehnt', () => {
  assert.match(refusalOf(invoice({ typeCode: '389' })), /389/)
  assert.match(refusalOf(invoice({ typeCode: null })), /Rechnungsart/)
})

test('E-Rechnung prüfen: korrigierte Rechnung nennt die ersetzte', () => {
  const notes = notesOf(invoice({ typeCode: '384', precedingInvoice: { number: 'R-2025-0041', date: '2025-02-01' } }))
  assert.equal(notes.length, 1)
  assert.match(notes[0], /korrigiert die Rechnung R-2025-0041 vom 01\.02\.2025/)
  assert.match(notes[0], /nicht zusätzlich gebucht/)
})

test('E-Rechnung prüfen: fremde Währung wird abgelehnt', () => {
  assert.match(refusalOf(invoice({ currency: 'CHF' })), /CHF/)
})

test('E-Rechnung prüfen: Unlesbares, fehlendes Datum, fehlender Gesamtbetrag, keine Position', () => {
  assert.match(refusalOf({ ...invoice(), unreadable: ['BT-131 Position 1'] }), /BT-131 Position 1/)
  assert.match(refusalOf(invoice({ issueDate: null })), /Rechnungsdatum/)
  const noTotal = invoice()
  assert.match(refusalOf({ ...noTotal, totals: { ...noTotal.totals, taxInclusive: null } }), /Gesamtbetrag/)
  assert.match(refusalOf(invoice({ lines: [] })), /keine Positionen/)
})

test('E-Rechnung prüfen: bereits bezahlte Abschläge werden genannt, der Gesamtbetrag zählt', () => {
  const inv = consistent(invoice({ totals: { ...invoice().totals, prepaid: 5000 } }))
  const notes = notesOf(inv)
  assert.equal(notes.length, 1)
  assert.match(notes[0], /Abschläge über 50,00\s€ sind bereits bezahlt; als Kosten zählt der Gesamtbetrag von 119,00\s€/)
})

// Systemprüfung: Welche Notiz nur informiert, erkennt die Ansicht am Satz (shared/assessment.ts, `informsOnly`), denn
// gespeichert sind nur die Sätze. Dieser Test hält Satz und Erkennung zusammen; alle anderen Notizen bleiben Zweifel.
test('E-Rechnung prüfen: nur die Notiz zu bezahlten Abschlägen informiert, jede andere stellt die Rechnung in Frage', () => {
  const prepaid = notesOf(consistent(invoice({ totals: { ...invoice().totals, prepaid: 5000 } })))
  assert.deepEqual(prepaid.map(informsOnly), [true])
  const fixture = readOf(readEInvoice(fs.readFileSync(path.join(FIXTURES, '03.01a-INVOICE_uncefact.xml'))))
  assert.deepEqual(fixture.notes.map(informsOnly), [true], fixture.notes.join(' | '))
  const corrected = readOf(readEInvoice(fs.readFileSync(path.join(FIXTURES, '01.18a-INVOICE_ubl.xml'))))
  assert.ok(corrected.notes.length > 0 && corrected.notes.every((n) => !informsOnly(n)), corrected.notes.join(' | '))
  const inv = invoice()
  const off = notesOf({ ...inv, totals: { ...inv.totals, lineNet: (inv.totals.lineNet ?? 0) + 500 } })
  assert.ok(off.length > 0 && off.every((n) => !informsOnly(n)), off.join(' | '))
})

test('E-Rechnung prüfen: Summenregeln BR-CO mit einem Cent Spielraum', () => {
  const inv = invoice()
  const total = inv.totals.taxInclusive ?? assert.fail('BT-112 fehlt')
  assert.deepEqual(notesOf({ ...inv, totals: { ...inv.totals, taxInclusive: total + 1 } }), [])
  const off = notesOf({ ...inv, totals: { ...inv.totals, taxInclusive: total + 2 } })
  assert.equal(off.length, 1)
  assert.match(off[0], /Gesamtbetrag/)
  assert.equal(notesOf({ ...inv, lines: [{ ...inv.lines[0], netCents: 9000 }] }).filter((n) => /Positionen/.test(n)).length, 1)
  assert.equal(notesOf({ ...inv, totals: { ...inv.totals, taxExclusive: 5000 } }).length >= 1, true)
  assert.equal(notesOf({ ...inv, vatGroups: [{ ...inv.vatGroups[0], taxCents: 1000 }] }).filter((n) => /Steuer/.test(n)).length, 1)
})

test('E-Rechnung prüfen: Abzug mit Bezug auf eine Vorgängerrechnung', () => {
  const byText = notesOf(invoice({ lines: [line(100000, 'Jahresverbrauch', { id: '1' }), line(-60000, 'abzüglich geleisteter Abschlag', { id: '2' })] }))
  assert.equal(byText.length, 1)
  assert.match(byText[0], /zieht 600,00\s€ für „abzüglich geleisteter Abschlag“ ab/)
  const byReference = notesOf(invoice({ typeCode: '875', precedingInvoice: { number: 'A-1', date: null }, charges: [docCharge(false, 20000, 'Verrechnung')] }))
  assert.ok(byReference.some((n) => /zieht 200,00\s€ für „Verrechnung“ ab/.test(n)))
  // Eine negative Position ohne Abschlagstext und ohne Bezug ist nur eine Gutschriftzeile.
  assert.deepEqual(notesOf(invoice({ lines: [line(10000, 'Leistung', { id: '1' }), line(-2500, 'Altteil', { id: '2' })] })), [])
})

// ---------- Abbilden: Brutto je Position ----------

type Pos = { description: string, amountEur: number, labor35aEur: number | null }
const isPos = (p: unknown): p is Pos => typeof p === 'object' && p !== null && typeof (p as Record<string, unknown>).description === 'string'
  && typeof (p as Record<string, unknown>).amountEur === 'number'
const positionsOf = (inv: EInvoice): Pos[] => {
  const { raw } = toRawExtraction(inv)
  if (!Array.isArray(raw.positions)) return assert.fail('keine Positionen')
  return raw.positions.map((p) => (isPos(p) ? p : assert.fail(`keine Position: ${JSON.stringify(p)}`)))
}
const positionsOfRaw = (raw: { positions?: unknown }): Pos[] => (Array.isArray(raw.positions) ? raw.positions.filter(isPos) : assert.fail('keine Positionen'))
const centsOf = (inv: EInvoice) => positionsOf(inv).map((p) => Math.round(p.amountEur * 100))
const totalOf = (inv: EInvoice) => inv.totals.taxInclusive ?? assert.fail('BT-112 fehlt')

test('E-Rechnung abbilden: Kopf und eine Position 100,00 netto zu 19 %', () => {
  const inv = invoice({ periodStart: '2025-01-01', periodEnd: '2025-12-31' })
  const { raw } = toRawExtraction(inv)
  assert.deepEqual(raw, {
    vendor: 'Haustechnik Beispiel GmbH', invoiceDate: '2025-03-14', periodStart: '2025-01-01', periodEnd: '2025-12-31',
    totalGrossEur: 119, positions: [{ description: 'Wartung Heizung', amountEur: 119, labor35aEur: null }],
  })
})

test('E-Rechnung abbilden: ohne Rechnungszeitraum gilt das Lieferdatum als Zeitraum', () => {
  const { raw } = toRawExtraction(invoice())
  assert.equal(raw.periodStart, '2025-03-10')
  assert.equal(raw.periodEnd, '2025-03-10')
  const { raw: none } = toRawExtraction(invoice({ deliveryDate: null }))
  assert.equal(none.periodStart, null)
  assert.equal(none.periodEnd, null)
})

test('E-Rechnung abbilden: Beschreibung aus Name und abweichender Beschreibung', () => {
  assert.equal(positionsOf(invoice({ lines: [line(10000, 'Wartung', { description: 'Gastherme, jährlich' })] }))[0].description, 'Wartung - Gastherme, jährlich')
  assert.equal(positionsOf(invoice({ lines: [line(10000, 'Wartung', { description: 'Wartung' })] }))[0].description, 'Wartung')
  assert.equal(positionsOf(invoice({ lines: [line(10000, 'x'.repeat(300))] }))[0].description.length, 200)
})

test('E-Rechnung abbilden: zwei Steuersätze, Zuschlag nur in seiner Gruppe', () => {
  const inv = invoice({
    lines: [line(10000, 'Wartung', { id: '1' }), line(5000, 'Streusalz', { id: '2', vat: S7 })],
    charges: [docCharge(true, 1000, 'Anfahrt pauschal')],
  })
  assert.deepEqual(centsOf(inv), [13090, 5350])
  assert.equal(centsOf(inv).reduce((a, b) => a + b, 0), totalOf(inv))
})

test('E-Rechnung abbilden: eine Gruppe nur aus einem Zuschlag wird eine eigene Position', () => {
  const inv = invoice({ charges: [docCharge(true, 1000, 'Verpackung', S7)] })
  const ps = positionsOf(inv)
  assert.deepEqual(ps.map((p) => [p.description, p.amountEur]), [['Wartung Heizung', 119], ['Verpackung', 10.7]])
  assert.equal(Math.round(ps.reduce((a, p) => a + p.amountEur * 100, 0)), totalOf(inv))
})

test('E-Rechnung abbilden: Gutschrift in UBL und CII mit negativen Beträgen', () => {
  for (const syntax of ['ubl-credit-note', 'cii'] as const) {
    const inv = invoice({ syntax, typeCode: '381' })
    const { raw } = toRawExtraction(inv)
    assert.equal(raw.totalGrossEur, -119, syntax)
    assert.deepEqual(centsOf(inv), [-11900], syntax)
  }
})

test('E-Rechnung abbilden: KoSIT 03.06a, negative Position bleibt negativ, Summe stimmt', () => {
  const inv = readModel(fixture('03.06a-INVOICE_ubl.xml'), 'ubl-invoice')
  assert.deepEqual(centsOf(inv), [119000, 11900, -10000, 59500])
})

test('E-Rechnung abbilden: normalizeAmounts verändert nichts, toExtraction behält jede Position', () => {
  const inv = invoice({ lines: [line(10000, 'Arbeitszeit', { id: '1', unitCode: 'HUR' }), line(5000, 'Material', { id: '2' })] })
  const { raw } = toRawExtraction(inv)
  const normalized = normalizeAmounts(raw, '2025-06-01')
  assert.deepEqual(normalized, raw)
  assert.equal(normalized.amountsAdjusted, undefined)
  assert.equal(normalized.laborFromTotal, undefined)
  assert.equal(toExtraction(normalized).positions?.length, 2)
})

// ---------- Abbilden: §35a-Lohnanteil, nie geschätzt ----------

const laborOf = (inv: EInvoice) => {
  const { laborGuessed } = toRawExtraction(inv)
  return positionsOf(inv).map((p, i) => [p.labor35aEur, laborGuessed[i]])
}

test('E-Rechnung Lohnanteil: Stunden zu 19 % als Vorschlag, brutto', () => {
  assert.deepEqual(laborOf(invoice({ lines: [line(11000, 'Fehlersuche', { unitCode: 'HUR' })] })), [[130.9, true]])
  assert.deepEqual(laborOf(invoice({ lines: [line(3000, 'Kleinreparatur', { unitCode: 'MIN' })] })), [[35.7, true]])
})

test('E-Rechnung Lohnanteil: ein Zuschlag auf Dokumentebene fließt nicht ein', () => {
  const inv = invoice({ lines: [line(11000, 'Fehlersuche', { unitCode: 'HUR' })], charges: [docCharge(true, 2000, 'Entsorgung')] })
  assert.deepEqual(laborOf(inv), [[130.9, true]])
  assert.equal(positionsOf(inv)[0].amountEur, 154.7)
})

test('E-Rechnung Lohnanteil: ein Abschlag auf Dokumentebene mindert ihn anteilig', () => {
  const inv = invoice({
    lines: [line(10000, 'Arbeitszeit', { id: '1', unitCode: 'HUR' }), line(10000, 'Thermostatkopf', { id: '2' })],
    charges: [docCharge(false, 2000, 'Rabatt')],
  })
  // Abschlag 20,00 netto auf 200,00: der Arbeit fallen 10,00 netto zu, brutto 11,90.
  assert.deepEqual(laborOf(inv), [[107.1, true], [null, false]])
})

test('E-Rechnung Lohnanteil: Bezeichnungen, die Arbeit nennen, und solche, die es nicht tun', () => {
  const one = (name: string, unitCode: string | null = 'C62') => laborOf(invoice({ lines: [line(5000, name, { unitCode })] }))[0][1]
  assert.equal(one('Anfahrtspauschale'), true)
  assert.equal(one('Fahrtkosten'), true)
  assert.equal(one('Arbeitslohn Geselle'), true)
  assert.equal(one('Monteurstunde'), true)
  assert.equal(one('Maschinenstunde Hubsteiger'), true)
  assert.equal(one('Stundensatz inkl. Material', 'HUR'), false)
  assert.equal(one('Gutachten Feuchteschaden', 'HUR'), false)
  assert.equal(one('Gerätemiete', 'HUR'), false)
  assert.equal(one('Kupferrohr 15 mm', 'MTR'), false)
  assert.equal(one('Arbeitspreis Strom', 'KWH'), false)
  // Versorger rechnen den Grundpreis in Tagen ab (KoSIT 03.01a); ein Tag ist keine Arbeitszeit.
  assert.equal(one('Grundpreis Strom', 'DAY'), false)
})

test('E-Rechnung Lohnanteil: keine Vorschläge für negative Positionen und Gutschriften', () => {
  assert.deepEqual(laborOf(invoice({ lines: [line(10000, 'Leistung', { id: '1' }), line(-5000, 'Arbeitszeit Gutschrift', { id: '2', unitCode: 'HUR' })] }))[1], [null, false])
  assert.deepEqual(laborOf(invoice({ syntax: 'ubl-credit-note', typeCode: '381', lines: [line(5000, 'Arbeitszeit', { unitCode: 'HUR' })] })), [[null, false]])
})

test('E-Rechnung Lohnanteil: KoSIT 03.01a schlägt beim Versorger nichts vor', () => {
  const inv = readModel(fixture('03.01a-INVOICE_ubl.xml'), 'ubl-invoice')
  assert.deepEqual(toRawExtraction(inv).laborGuessed.filter(Boolean), [])
})

// ---------- Invariante über zufällige Rechnungen ----------

// mulberry32 wie in period.test.ts: klein, mit festem Startwert reproduzierbar.
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randomInvoice(seed: number): EInvoice {
  const r = rng(seed)
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1))
  const rates = [vat('S', 19), vat('S', 7), vat('Z', 0)]
  const names = ['Arbeitszeit', 'Material', 'Anfahrt', 'Wartung', 'Ersatzteil', 'Entsorgung']
  const lines = Array.from({ length: int(1, 8) }, (_, i) => line(
    r() < 0.15 ? -int(1, 50000) : int(1, 500000),
    names[int(0, names.length - 1)],
    { id: String(i + 1), unitCode: r() < 0.3 ? 'HUR' : 'C62', vat: rates[int(0, 2)] },
  ))
  // Ein Abschlag bleibt unter einem Zehntel des Nettos seiner Gruppe; größer kehrte er das
  // Vorzeichen der Gruppe um, und keine Verteilung könnte dann jedes Vorzeichen halten.
  const netByGroup = (v: typeof rates[number]) => lines.filter((l) => l.vat === v).reduce((s, l) => s + l.netCents, 0)
  const charges = Array.from({ length: int(0, 2) }, () => {
    const v = rates[int(0, 2)]
    const room = Math.floor(netByGroup(v) / 20)
    const hasLines = lines.some((l) => l.vat === v)
    if (hasLines && netByGroup(v) <= 0) return null
    return r() < 0.5 || room < 1 ? docCharge(true, int(1, 10000), 'Zuschlag', v) : docCharge(false, int(1, room), 'Rabatt', v)
  }).filter((c) => c !== null)
  return invoice({ syntax: r() < 0.2 ? 'ubl-credit-note' : r() < 0.5 ? 'cii' : 'ubl-invoice', typeCode: '380', lines, charges })
}

test('E-Rechnung Invariante: Summe = BT-112, kein Vorzeichenwechsel, Lohn in [0, Betrag] (Startwerte 1 bis 300)', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const inv0 = randomInvoice(seed)
    const inv = inv0.syntax === 'ubl-credit-note' ? { ...inv0, typeCode: '381' } : inv0
    const sign = inv.syntax === 'ubl-credit-note' || inv.typeCode === '381' ? -1 : 1
    const ps = positionsOf(inv)
    const cents = ps.map((p) => Math.round(p.amountEur * 100))
    assert.equal(cents.reduce((a, b) => a + b, 0), sign * totalOf(inv), `Startwert ${seed}: Summe`)
    inv.lines.forEach((l, i) => {
      if (l.netCents !== 0) assert.ok(Math.sign(cents[i]) === sign * Math.sign(l.netCents) || cents[i] === 0, `Startwert ${seed}: Vorzeichen Position ${i + 1}`)
    })
    ps.forEach((p, i) => {
      if (p.labor35aEur !== null) assert.ok(p.labor35aEur >= 0 && Math.round(p.labor35aEur * 100) <= cents[i], `Startwert ${seed}: Lohn Position ${i + 1}: ${p.labor35aEur} zu ${cents[i]}`)
    })
    assert.equal(toExtraction(normalizeAmounts(toRawExtraction(inv).raw, '2025-06-01')).positions?.length, ps.length, `Startwert ${seed}: Positionen`)
  }
})

// ---------- Eingang ----------

const readOf = (r: EInvoiceResult) => (r.kind === 'read' ? r : assert.fail(`nicht gelesen: ${JSON.stringify(r)}`))

test('E-Rechnung Eingang: jede KoSIT-Datei wird gelesen, Positionen ergeben BT-112', () => {
  for (const [file, total] of [['03.06a-INVOICE_ubl.xml', 180400], ['03.06a-INVOICE_uncefact.xml', 180400], ['03.01a-INVOICE_ubl.xml', 80486], ['03.01a-INVOICE_uncefact.xml', 80486], ['02.03a-INVOICE_ubl.xml', 1282969], ['01.18a-INVOICE_ubl.xml', 1055530]] as const) {
    const r = readOf(readEInvoice(fs.readFileSync(path.join(FIXTURES, file))))
    const ps = Array.isArray(r.raw.positions) ? r.raw.positions.filter(isPos) : assert.fail('keine Positionen')
    assert.equal(Math.round(ps.reduce((a, p) => a + p.amountEur * 100, 0)), total, file)
    assert.equal(r.laborGuessed.length, ps.length, file)
  }
})

test('E-Rechnung Eingang: Rechnungsnummer und Notizen kommen mit', () => {
  const r = readOf(readEInvoice(fs.readFileSync(path.join(FIXTURES, '03.01a-INVOICE_ubl.xml'))))
  assert.equal(r.invoiceNumber, '123456789')
  assert.equal(r.notes.length, 1)
  assert.match(r.notes[0], /Abschläge über 1\.030,00\s€ sind bereits bezahlt/)
  assert.match(readOf(readEInvoice(fs.readFileSync(path.join(FIXTURES, '01.18a-INVOICE_ubl.xml')))).notes[0], /korrigiert die Rechnung PRG1502168/)
})

test('E-Rechnung Eingang: anderes XML ist keine E-Rechnung', () => {
  assert.deepEqual(readEInvoice(fs.readFileSync(path.join(path.dirname(FIXTURES), 'camt', fs.readdirSync(path.join(path.dirname(FIXTURES), 'camt')).find((f) => f.endsWith('.xml')) ?? assert.fail('kein camt-Beispiel')))), { kind: 'none' })
  assert.deepEqual(readEInvoice(Buffer.from('kein XML')), { kind: 'none' })
})

test('E-Rechnung Eingang: abgelehnt werden MINIMUM, Abschlagsrechnung und Übergröße', () => {
  const minimum = Buffer.from(ciiOf({ ...invoice(), syntax: 'cii' }).replace(/<ram:ID>urn:cen\.eu[^<]*<\/ram:ID>/, '<ram:ID>urn:factur-x.eu:1p0:minimum</ram:ID>'))
  assert.equal(readEInvoice(minimum).kind, 'refused')
  assert.equal(readEInvoice(Buffer.from(xmlOf(invoice({ typeCode: '386' })))).kind, 'refused')
  const big = Buffer.concat([Buffer.from(xmlOf(invoice())), Buffer.alloc(25 * 1024 * 1024, 0x20)])
  const r = readEInvoice(big)
  assert.ok(r.kind === 'refused' && /25 MB/.test(r.reason))
})

// ---------- Durchsicht: Befunde ----------

test('E-Rechnung Eingang: feindliches XML wird abgelehnt statt zu werfen (Verschachtelung, __proto__)', () => {
  const deep = `<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">${'<a>'.repeat(200000)}${'</a>'.repeat(200000)}</Invoice>`
  assert.equal(readEInvoice(Buffer.from(deep)).kind, 'refused')
  const proto = '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"><__proto__>1</__proto__></Invoice>'
  assert.equal(readEInvoice(Buffer.from(proto)).kind, 'refused')
  assert.ok('refused' in (detectEInvoice('<__proto__ xmlns="urn:x"/>') ?? { refused: 'null ist auch recht' }))
})

test('E-Rechnung abbilden: Arbeit und Abzug, die sich aufheben, bleiben als Positionen sichtbar', () => {
  const inv = invoice({ typeCode: '875', lines: [line(100000, 'Arbeitszeit', { id: '1', unitCode: 'HUR' }), line(-100000, 'abzgl. Abschlagsrechnung 1', { id: '2' })] })
  assert.equal(totalOf(inv), 0)
  assert.deepEqual(centsOf(inv), [119000, -119000])
  assert.deepEqual(laborOf(inv)[0], [1190, true])
})

test('E-Rechnung abbilden: Zuschlag in einer Gruppe, deren Positionen sich aufheben, wird eigene Position', () => {
  const inv = invoice({ lines: [line(5000, 'Leistung', { id: '1' }), line(-5000, 'Storno Leistung', { id: '2' })], charges: [docCharge(true, 1000, 'Verpackung')] })
  assert.deepEqual(positionsOf(inv).map((p) => [p.description, Math.round(p.amountEur * 100)]), [['Leistung', 5950], ['Storno Leistung', -5950], ['Verpackung', 1190]])
})

test('E-Rechnung prüfen: ein gewöhnlicher Nachlass ist kein Abzug einer Abschlagsrechnung', () => {
  assert.deepEqual(notesOf(invoice({ charges: [docCharge(false, 500, null)] })), [])
  assert.deepEqual(notesOf(invoice({ charges: [docCharge(false, 500, 'Mengenabschlag')] })), [])
  assert.deepEqual(notesOf(invoice({ lines: [line(10000, 'Leistung', { id: '1' }), line(-500, 'Preisabschlag', { id: '2' })] })), [])
  assert.equal(notesOf(invoice({ charges: [docCharge(false, 500, 'Abschlagszahlung vom 01.03.')] })).length, 1)
  assert.equal(notesOf(invoice({ lines: [line(10000, 'Leistung', { id: '1' }), line(-500, 'Anzahlung', { id: '2' })] })).length, 1)
})

// Durchsicht der Systemprüfung: Seit die Notiz zu BT-113 nicht mehr rot macht, muss der Abzug einer früheren Rechnung an
// seinem Text erkannt werden, in jeder üblichen Benennung.
test('E-Rechnung prüfen: ein Abzug heißt auch Teilrechnung, Teilzahlung, Akonto, Vorauskasse oder Vorschuss', () => {
  for (const name of ['abzgl. 1. Teilrechnung TR-17 Hauswart', 'abzüglich Teilzahlung vom 01.03.', 'Akontozahlung', 'a conto erhalten', 'Abschläge laut Zahlungsplan',
    'Abschlagsrechnung Nr. 4', 'Vorauszahlung', 'Anzahlung', 'Vorauskasse', 'Vorschuss', 'bereits geleistete Zahlungen', 'bereits erhalten', 'abzgl. 2. Abschlag']) {
    const byLine = notesOf(invoice({ lines: [line(100000, 'Hauswart Jahresleistung', { id: '1' }), line(-40000, name, { id: '2' })], totals: { ...invoice().totals, prepaid: 10000 } }))
    assert.equal(byLine.filter((n) => /zieht 400,00\s€/.test(n)).length, 1, name)
    assert.ok(byLine.some((n) => !informsOnly(n)), `${name}: die Auswertung bleibt rot`)
    assert.equal(notesOf(invoice({ charges: [docCharge(false, 500, name)] })).length, 1, `${name} als Abschlag auf Dokumentebene`)
  }
  for (const name of ['Teilleistung Winterdienst', 'Rabatt', 'Skonto', 'Mengenabschlag', 'Pfand zurück', 'Vorschussfreie Lieferung']) {
    assert.deepEqual(notesOf(invoice({ lines: [line(100000, 'Leistung', { id: '1' }), line(-500, name, { id: '2' })] })), [], name)
  }
})

// ---------- Kleine Punkte der Durchsicht ----------

test('E-Rechnung Lohnanteil: „Mieter“ in der Bezeichnung ist keine Miete', () => {
  assert.equal(laborOf(invoice({ lines: [line(5000, 'Monteurstunden Wohnung Mieter Müller', { unitCode: 'HUR' })] }))[0][1], true)
  assert.equal(laborOf(invoice({ lines: [line(5000, 'Gerätemiete', { unitCode: 'HUR' })] }))[0][1], false)
})

test('E-Rechnung abbilden: steht nur ein Ende des Zeitraums da, wird es nicht mit dem Lieferdatum gemischt', () => {
  const { raw } = toRawExtraction(invoice({ periodStart: '2025-01-01', periodEnd: null, deliveryDate: '2024-12-15' }))
  assert.equal(raw.periodStart, '2025-01-01')
  assert.equal(raw.periodEnd, null)
})

test('E-Rechnung erkennen: auch die Kennungen aus ZUGFeRD 2.0 für MINIMUM und BASIC WL', () => {
  for (const id of ['urn:zugferd.de:2p0:minimum', 'urn:zugferd.de:2p0:basicwl']) {
    const found = detectEInvoice(ciiWithGuideline(id))
    assert.ok(found && 'refused' in found, id)
    assert.match(found.refused, /keine Positionen/)
  }
})

test('E-Rechnung Eingang: eine XRechnung mit großem eingebettetem Anhang wird gelesen (bis zur Upload-Grenze)', () => {
  const xml = fixture('03.01a-INVOICE_ubl.xml')
  const blob = />([A-Za-z0-9+/=]{1000,})</.exec(xml)?.[1] ?? assert.fail('kein Anhang im Beispiel')
  const big = xml.replace(blob, blob.repeat(Math.ceil(12e6 / blob.length)))
  assert.ok(big.length > 12e6)
  const r = readOf(readEInvoice(Buffer.from(big)))
  assert.equal(r.invoiceNumber, '123456789')
})

test('E-Rechnung Eingang: über 25 MB wird abgelehnt', () => {
  const r = readEInvoice(Buffer.concat([Buffer.from(xmlOf(invoice())), Buffer.alloc(25 * 1024 * 1024, 0x20)]))
  assert.ok(r.kind === 'refused' && /25 MB/.test(r.reason))
})

test('E-Rechnung Eingang: ISO-8859-1 mit Umlauten über den ganzen Eingang', () => {
  const xml = ublOf(invoice({ seller: 'Müller Sanitär', lines: [line(10000, 'Wärmepumpe prüfen')] })).replace('encoding="UTF-8"', 'encoding="ISO-8859-1"')
  const r = readOf(readEInvoice(Buffer.from(xml, 'latin1')))
  assert.equal(r.raw.vendor, 'Müller Sanitär')
  assert.equal(positionsOfRaw(r.raw)[0].description, 'Wärmepumpe prüfen')
})

// Umsatzsteuer (#316, Plan S1-4.3): Die E-Rechnung belegt die enthaltene Steuer der Kostenposition vor, aus der
// Aufschlüsselung (BG-23) ohne Hochrechnen; je ausgewählter Position anteilig nach deren Netto in ihrer Gruppe.
test('E-Rechnung belegt die Steuer vor: KoSIT 03.01a (cii), Summe und je Satz', () => {
  const inv = readModel(fixture('03.01a-INVOICE_uncefact.xml'), 'cii')
  const all = inputVatFromEInvoice(inv)
  assert.equal(all.inputVatCents, 10999 + 759)
  assert.deepEqual(all.inputVatByRate, [
    { rate: 7, included: false, netCents: 10839, vatCents: 759 },
    { rate: 19, included: false, netCents: 57889, vatCents: 10999 },
  ])
  // Je Teil: zusammen ergeben alle Positionen wieder die ganze Steuer.
  const ids = inv.lines.map((l) => l.id)
  const half = ids.slice(0, 5)
  const a = inputVatFromEInvoice(inv, half)
  const b = inputVatFromEInvoice(inv, ids.slice(5))
  assert.equal(a.inputVatCents + b.inputVatCents, all.inputVatCents)
  assert.equal(a.inputVatByRate.reduce((s, r) => s + r.vatCents, 0), a.inputVatCents)
})

test('E-Rechnung belegt die Steuer vor: Gutschrift mit Vorzeichen, steuerfreie Gruppe ohne Satz', () => {
  const credit = invoice({ typeCode: '381', lines: [line(10000, 'Gutschrift', { vat: S7 })], vatGroups: [{ vat: S7, basisCents: 10000, taxCents: 700, exemptionReason: null }, { vat: vat('E', 0), basisCents: 500, taxCents: 0, exemptionReason: 'frei' }] })
  assert.deepEqual(inputVatFromEInvoice(credit), { inputVatCents: -700, inputVatByRate: [{ rate: 7, included: false, netCents: -10000, vatCents: -700 }] })
})

// Je Zeile der Auswertung (#316): Die Steuer der Positionen ergibt die der Rechnung, ein Zuschlag auf Dokumentebene als
// eigene Zeile hat keine bekannte Steuer, und keine Zeile trägt mehr Steuer als ihren Betrag.
test('E-Rechnung je Zeile: Steuer der Positionen, Zuschlag ohne Angabe, steuerfrei ist 0', () => {
  const inv = consistent(invoice({
    lines: [line(200000, 'Hausmeister', { id: '1' }), line(50000, 'Wasser', { id: '1', vat: S7 }), line(3000, 'Gebühr', { id: '3', vat: vat('E', 0) })],
    charges: [docCharge(true, 1000, 'Porto', vat('S', 16))],
  }))
  const { raw, inputVat } = toRawExtraction(inv)
  const cents = positionsOfRaw(raw).map((p) => Math.round((p.amountEur ?? 0) * 100))
  assert.equal(inputVat.length, cents.length)
  // Gleiche Kennung zweimal: gezählt wird nach der Stelle, nicht nach der Kennung.
  assert.deepEqual(inputVat.slice(0, 3), [
    { inputVatCents: 38000, inputVatByRate: [{ rate: 19, included: false, netCents: 200000, vatCents: 38000 }] },
    { inputVatCents: 3500, inputVatByRate: [{ rate: 7, included: false, netCents: 50000, vatCents: 3500 }] },
    { inputVatCents: 0, inputVatByRate: null },
  ])
  assert.equal(inputVat[3], null, 'der Zuschlag als eigene Zeile hat keine bekannte Steuer')
  inputVat.forEach((v, i) => { if (v !== null) assert.ok(v.inputVatCents >= 0 && v.inputVatCents <= (cents[i] ?? 0)) })
})

// Solange der Parser liest, antwortet der ganze Server nicht; ein Programm kann so etwas in einer Schleife schicken (#1247)
test('Eine Datei aus sehr vielen Elementen oder offenen Anfängen wird schnell abgelehnt, eine lange Rechnung mit großem Anhang nicht', () => {
  const root = '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">'
  const line = '<InvoiceLine><ID>1</ID><InvoicedQuantity unitCode="H87">1</InvoicedQuantity><LineExtensionAmount currencyID="EUR">10.00</LineExtensionAmount><Item><Name>Wartung</Name></Item></InvoiceLine>'
  const attachment = `<EmbeddedDocumentBinaryObject mimeCode="application/pdf">${'QUJD'.repeat(3_000_000)}</EmbeddedDocumentBinaryObject>`
  assert.equal(isEInvoiceDocument(Buffer.from(`${root}${attachment}${line.repeat(2000)}</Invoice>`)), true)
  for (const [name, xml] of [
    ['verschachtelt', `${root}${'<a>'.repeat(3_000_000)}${'</a>'.repeat(3_000_000)}</Invoice>`],
    ['nebeneinander', `${root}${'<a></a>'.repeat(3_000_000)}</Invoice>`],
    // Leerraum vor der Wurzel (`/^\s*…\s*</` lief quadratisch: 100 KB 11 s) und ein Betrag aus lauter Nullen
    ['nur Leerzeichen', ' '.repeat(5_000_000)],
    ['nie geschlossen', `${root}${'<AttachmentBinaryObject '.repeat(40_000)}`],
  ] as const) {
    const start = performance.now()
    assert.equal(isEInvoiceDocument(Buffer.from(xml)), false, name)
    // Vorher 3 bis 40 Sekunden, jetzt unter 0,1; großzügig wegen langsamer Rechner
    assert.ok(performance.now() - start < 1500, `${name}: ${Math.round(performance.now() - start)} ms`)
  }
})

test('Ein großer Anhang in CDATA zählt nicht mit, eine Dokumenttyp-Erklärung darin bleibt ein Ablehnungsgrund', () => {
  const xml = xmlOf(consistent(invoice()))
  const withAttachment = (content: string) => xml.replace(/<cac:LegalMonetaryTotal>/, `<cac:AdditionalDocumentReference><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="application/pdf">${content}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>$&`)
  const plain = readEInvoice(Buffer.from(xml))
  assert.equal(plain.kind, 'read')
  const big = withAttachment(` <![CDATA[${'QUJD'.repeat(1_000_000)}]]>\n<![CDATA[${'QUJD'.repeat(1_000_000)}]]> `)
  assert.notEqual(big, xml)
  assert.equal(isEInvoiceDocument(Buffer.from(big)), true)
  assert.deepEqual(readEInvoice(Buffer.from(big)), plain)
  assert.equal(readEInvoice(Buffer.from(withAttachment('<![CDATA[<!DOCTYPE x>]]>'))).kind, 'refused')
})

// Alles hier läuft, während der Server für niemanden sonst antwortet; die Datei kommt von außen (#1247)
test('E-Rechnung mit Tausenden Positionen, lauter eigenen Steuersätzen oder unsinnigen Beträgen: zügig gelesen', () => {
  const fast = (name: string, run: () => void) => {
    const start = performance.now()
    run()
    // Vorher 6 s bis Minuten, jetzt unter 0,3 s; großzügig wegen langsamer Rechner
    assert.ok(performance.now() - start < 2500, `${name}: ${Math.round(performance.now() - start)} ms`)
  }
  const lines = Array.from({ length: 5000 }, (_, i) => line(1000 + (i % 7) * 13, `Arbeitszeit ${i}`, { id: String(i + 1), unitCode: 'HUR' }))
  const inv = consistent(invoice({ lines }))
  fast('Positionen', () => {
    const { raw, inputVat } = toRawExtraction(inv)
    assert.equal(positionsOfRaw(raw).reduce((a, p) => a + Math.round(Number(p.amountEur) * 100), 0), inv.totals.taxInclusive)
    assert.equal(inputVat.reduce((a, v) => a + (v?.inputVatCents ?? 0), 0), inv.totals.tax)
  })
  const odd = lines.slice(0, 2000).map((l, i) => ({ ...l, vat: { category: 'S', rateBasisPoints: 100 + i } }))
  fast('Steuersätze', () => void toRawExtraction({ ...inv, lines: odd, charges: odd.map((l) => ({ charge: true, cents: 1, reason: null, vat: l.vat })), vatGroups: odd.map((l) => ({ vat: l.vat, basisCents: l.netCents, taxCents: 10, exemptionReason: null })) }))
  // Netto hebt sich fast auf, die Gruppe nennt Billionen: Der Rest wurde Cent für Cent verteilt
  const wild = consistent(invoice({ lines: [line(1e12, 'Arbeit'), line(-1e12 + 1, 'Abzug')] }))
  fast('Beträge', () => void toRawExtraction({ ...wild, vatGroups: wild.vatGroups.map((g) => ({ ...g, basisCents: 1e14, taxCents: 0 })) }))
  fast('Nullen', () => assert.equal(signedDecimalToCents(`1.${'0'.repeat(200_000)}1`), null))
  assert.deepEqual(['1.50', '1.5000', '1.', '1', '1.505', '1.0050', '-2.10'].map(signedDecimalToCents), [150, 150, 100, 100, null, null, -210])
})

// ---------- Leistungszeitraum je Position (#1033) ----------

for (const syntax of ['ubl-invoice', 'cii', 'ubl-credit-note'] as const) {
  test(`E-Rechnung: Leistungszeitraum je Position (BT-134, BT-135) aus ${syntax}`, () => {
    const inv = invoice({
      syntax, periodStart: '2025-01-01', periodEnd: '2025-12-31',
      lines: [
        line(10000, 'erstes Halbjahr', { periodStart: '2025-01-01', periodEnd: '2025-06-30' }),
        line(10000, 'ab Juli', { periodStart: '2025-07-01' }),
        line(10000, 'bis März', { periodEnd: '2025-03-31' }),
        line(10000, 'ohne Angabe'),
        line(10000, 'wie die Rechnung', { periodStart: '2025-01-01', periodEnd: '2025-12-31' }),
        line(10000, 'Nachberechnung', { periodStart: '2024-10-01', periodEnd: '2024-12-31' }),
        // Die andere Seite ist unbekannt, denn der Tag liegt außerhalb der Rechnung; sie bleibt offen, damit die Ampel es sagt
        line(10000, 'seit 2024', { periodStart: '2024-10-01' }),
        line(10000, 'verdreht', { periodStart: '2025-06-30', periodEnd: '2025-01-01' }),
      ],
    })
    const model = readModel(xmlOf(inv), syntax)
    assert.deepEqual(model.lines.map((l) => [l.periodStart, l.periodEnd]), inv.lines.map((l) => [l.periodStart, l.periodEnd]))
    const read = readEInvoice(Buffer.from(xmlOf(inv)))
    assert.equal(read.kind, 'read')
    assert.deepEqual(read.kind === 'read' && read.service, [
      { from: '2025-01-01', to: '2025-06-30' }, { from: '2025-07-01', to: '2025-12-31' }, { from: '2025-01-01', to: '2025-03-31' },
      null, null, { from: '2024-10-01', to: '2024-12-31' }, { from: '2024-10-01', to: null }, { from: '2025-06-30', to: '2025-01-01' },
    ])
  })
}

test('E-Rechnung: ein Zuschlag, der eine eigene Position wird, hat keinen eigenen Leistungszeitraum (#1033)', () => {
  const inv = invoice({ periodStart: '2025-01-01', periodEnd: '2025-12-31', lines: [line(10000, 'Wartung', { periodStart: '2025-01-01', periodEnd: '2025-06-30' })], charges: [docCharge(true, 1000, 'Fracht', S7)] })
  const { raw, service } = toRawExtraction(inv)
  assert.deepEqual([(raw.positions as unknown[]).length, service], [2, [{ from: '2025-01-01', to: '2025-06-30' }, null]])
})

test('E-Rechnung: ein unlesbarer Tag an einer Position macht die Rechnung nicht unlesbar (#1033)', () => {
  const xml = ublOf(invoice({ lines: [line(10000, 'Wartung', { periodStart: '01.01.2025', periodEnd: '2025-06-30' })] }))
  const read = readEInvoice(Buffer.from(xml))
  assert.deepEqual(read.kind === 'read' && read.service, [{ from: null, to: '2025-06-30' }])
})

test('E-Rechnung lesen: ein Rechnungsdatum, das es nicht gibt, ist unlesbar (#1363)', () => {
  const xml = ciiOf({ ...invoice(), syntax: 'cii' }).replace('<udt:DateTimeString format="102">20250314</udt:DateTimeString>', '<udt:DateTimeString format="102">20250230</udt:DateTimeString>')
  const ubl = ublOf(invoice()).replace('<cbc:IssueDate>2025-03-14<', '<cbc:IssueDate>2025-02-30<')
  for (const inv of [readModel(xml, 'cii'), readModel(ubl, 'ubl-invoice')]) assert.deepEqual([inv.issueDate, inv.unreadable], [null, ['BT-2']])
})
