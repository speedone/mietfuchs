// E-Rechnung schreiben (#316, Spezifikation Abschnitt 8): Mietfuchs stellt die Abrechnung an einen Mieter mit Option als
// E-Rechnung im Kernformat der EN 16931 in CII aus. Der Schreiber ist eine reine Funktion; geprüft wird er mit dem
// eigenen Leser (Gegenprobe) und mit den Geschäftsregeln einzeln. Kein Netz: Die Prüfung mit dem öffentlichen
// Prüfwerkzeug gehört in die Durchsicht, nicht in die Tests.
//
// Alle Rechnungen hier sind erfunden.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readModel } from '../src/eInvoice/read.ts'
import { checkEInvoice } from '../src/eInvoice/check.ts'
import { readEInvoice } from '../src/eInvoice/index.ts'
import { en16931Violations, EN16931_SPEC_ID, writeCii, type CiiInvoice, type CiiLine } from '../src/eInvoice/write.ts'
import type { EInvoice } from '../src/eInvoice/model.ts'

const S19 = { category: 'S', rateBasisPoints: 1900 } as const
const sLine = (id: string, name: string, netCents: number): CiiLine => ({ id, name, netCents, vat: S19 })

// Fall C1 (Spezifikation Abschnitt 3): Laden mit Option, je Kostenposition der Nettoanteil zu 19 % (Ausgangssteuer mit
// dem Satz der Miete, Plan E15), Vorauszahlungen brutto 2.856,00 €, Guthaben 119,00 €.
function c1(): CiiInvoice {
  return {
    typeCode: '380',
    number: 'HS4K-B-2026-M7K3-20270115093012',
    issueDate: '2027-01-15',
    seller: {
      name: 'Erika Beispiel',
      address: { lines: ['Lindenweg 4'], postcode: '12345', city: 'Musterstadt', country: 'DE' },
      id: 'HS4K',
      vatId: null,
      taxNumber: '123/456/78901',
    },
    buyer: { name: 'Feinkost Muster GmbH', address: { lines: ['Lindenweg 4', 'Laden EG'], postcode: '12345', city: 'Musterstadt', country: 'DE' } },
    periodStart: '2026-01-01',
    periodEnd: '2026-12-31',
    precedingInvoice: null,
    dueDate: null,
    paymentTerms: null,
    notes: ['Abgesetzt sind die Vorauszahlungen 2026: netto 2.400,00 €, Umsatzsteuer 456,00 €.'],
    lines: [
      sLine('1', 'Grundsteuer', 50000),
      sLine('2', 'Gebäudeversicherung', 40000),
      sLine('3', 'Hauswart', 80000),
      sLine('4', 'Wasser', 20000),
      sLine('5', 'Müll', 20000),
      sLine('6', 'Wartung Fettabscheider', 20000),
    ],
    vatGroups: [{ category: 'S', rateBasisPoints: 1900, basisCents: 230000, taxCents: 43700, exemptionReason: null }],
    totals: { lineNet: 230000, taxExclusive: 230000, tax: 43700, taxInclusive: 273700, prepaid: 285600, payable: -11900 },
    iban: 'DE02120300000000202051',
  }
}

// Was der Leser aus der geschriebenen Datei machen muss: jedes Feld der Rechnung, nichts verloren.
function expectedModel(x: CiiInvoice): Omit<EInvoice, 'deliveryDate'> {
  return {
    syntax: 'cii',
    typeCode: x.typeCode,
    number: x.number,
    issueDate: x.issueDate,
    currency: 'EUR',
    seller: x.seller.name,
    sellerAddress: x.seller.address,
    sellerVatId: x.seller.vatId,
    sellerTaxNumber: x.seller.taxNumber,
    buyer: x.buyer.name,
    buyerAddress: x.buyer.address,
    periodStart: x.periodStart,
    periodEnd: x.periodEnd,
    dueDate: x.dueDate,
    paymentTerms: x.paymentTerms,
    iban: x.iban,
    precedingInvoice: x.precedingInvoice,
    notes: x.notes,
    specificationId: EN16931_SPEC_ID,
    lines: x.lines.map((l) => ({
      id: l.id, name: l.name, description: null, netCents: l.netCents, unitCode: 'C62', vat: l.vat,
      quantity: l.netCents < 0 ? '-1' : '1', unitPrice: euroText(Math.abs(l.netCents)),
    })),
    charges: [],
    vatGroups: x.vatGroups.map((g) => ({ vat: { category: g.category, rateBasisPoints: g.rateBasisPoints }, basisCents: g.basisCents, taxCents: g.taxCents, exemptionReason: g.exemptionReason })),
    totals: { ...x.totals, prepaid: x.totals.prepaid === 0 ? null : x.totals.prepaid, allowances: null, charges: null, rounding: null },
    unreadable: [],
  }
}
const euroText = (cents: number) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`

function roundTrip(x: CiiInvoice): EInvoice {
  const read = readModel(writeCii(x), 'cii')
  const { deliveryDate, ...rest } = read
  assert.equal(deliveryDate, null)
  assert.deepEqual(rest, expectedModel(x))
  return read
}

test('E-Rechnung schreiben: Gegenprobe mit dem eigenen Leser (Fall C1)', () => {
  const read = roundTrip(c1())
  assert.equal(read.number, 'HS4K-B-2026-M7K3-20270115093012')
  assert.equal(read.typeCode, '380')
  assert.equal(read.sellerTaxNumber, '123/456/78901')
  assert.equal(read.specificationId, EN16931_SPEC_ID)
  assert.equal(read.totals.taxInclusive, 273700)
  assert.equal(read.totals.prepaid, 285600)
  assert.equal(read.totals.payable, -11900)
  assert.ok(!('refused' in checkEInvoice(read)), JSON.stringify(checkEInvoice(read)))
  // Auch der Eingang für Belege erkennt die Datei als E-Rechnung und übernimmt sie.
  const viaIntake = readEInvoice(Buffer.from(writeCii(c1()), 'utf8'))
  assert.equal(viaIntake.kind, 'read')
})

test('E-Rechnung schreiben: Kopf nach EN 16931 in CII', () => {
  const xml = writeCii(c1())
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/)
  assert.ok(xml.includes(`<ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>${EN16931_SPEC_ID}</ram:ID>`))
  assert.ok(xml.includes('<ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>'))
  assert.ok(xml.includes('<ram:TaxTotalAmount currencyID="EUR">437.00</ram:TaxTotalAmount>'))
  assert.ok(xml.includes('<ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>'))
  assert.ok(xml.includes('<ram:ID schemeID="FC">123/456/78901</ram:ID>'))
})

test('E-Rechnung schreiben: steuerfreier Teil mit Befreiungsgrund (Fall G1)', () => {
  const x: CiiInvoice = {
    ...c1(),
    lines: [sLine('1', 'Hauswart, steuerpflichtiger Teil', 40000), { id: '2', name: 'Hauswart, steuerfreier Teil', netCents: 47600, vat: { category: 'E', rateBasisPoints: 0 } }],
    vatGroups: [
      { category: 'S', rateBasisPoints: 1900, basisCents: 40000, taxCents: 7600, exemptionReason: null },
      { category: 'E', rateBasisPoints: 0, basisCents: 47600, taxCents: 0, exemptionReason: 'Steuerfrei nach § 4 Nr. 12 UStG' },
    ],
    totals: { lineNet: 87600, taxExclusive: 87600, tax: 7600, taxInclusive: 95200, prepaid: 0, payable: 95200 },
    dueDate: '2027-02-15',
  }
  const read = roundTrip(x)
  assert.equal(read.vatGroups[1].exemptionReason, 'Steuerfrei nach § 4 Nr. 12 UStG')
})

test('E-Rechnung schreiben: Berichtigung 384 mit Bezug', () => {
  const x: CiiInvoice = { ...c1(), typeCode: '384', number: 'HS4K-K-2026-M7K3-20270301101500', issueDate: '2027-03-01', precedingInvoice: { number: 'HS4K-B-2026-M7K3-20270115093012', date: '2027-01-15' } }
  const read = roundTrip(x)
  assert.deepEqual(read.precedingInvoice, { number: 'HS4K-B-2026-M7K3-20270115093012', date: '2027-01-15' })
})

test('E-Rechnung schreiben: Sonderzeichen im Namen übersteht die Gegenprobe', () => {
  const x = c1()
  x.buyer = { ...x.buyer, name: 'Müller & Söhne <Feinkost> "Ecke"' }
  x.seller = { ...x.seller, name: 'Jörg Weiß & Co.' }
  x.lines = x.lines.map((l, i) => (i === 0 ? { ...l, name: 'Grundsteuer < 2026 & Straße' } : l))
  x.notes = ['Hinweis mit Ä, ß & <Klammern>']
  roundTrip(x)
})

test('E-Rechnung schreiben: negative Position mit Menge -1 und positivem Preis', () => {
  const x = c1()
  x.lines = [...x.lines.slice(0, 5), sLine('6', 'Gutschrift Versicherung', -10000), sLine('7', 'Wartung Fettabscheider', 30000)]
  roundTrip(x)
})

test('E-Rechnung schreiben: Verstöße gegen die Geschäftsregeln werfen statt eine Datei zu schreiben', () => {
  const x = c1()
  x.totals = { ...x.totals, payable: 0 }
  assert.throws(() => writeCii(x), /BR-CO-16/)
})

// Je Regel eine verfälschte Kopie der Rechnung aus C1; gemeldet wird genau diese Regel.
// Ein Fall nennt die Regel, die er verletzt; wo eine Verletzung zwangsläufig eine zweite nach sich zieht, beide.
type Broken = [string | string[], (x: CiiInvoice) => void]
const E0 = { category: 'E', rateBasisPoints: 0 } as const
const exemptGroup = (basisCents: number) => ({ category: 'E' as const, rateBasisPoints: 0, basisCents, taxCents: 0, exemptionReason: 'Steuerfrei nach § 4 Nr. 12 UStG' })
const broken: Broken[] = [
  ['BR-02', (x) => { x.number = ' ' }],
  ['BR-06', (x) => { x.seller.name = '' }],
  ['BR-07', (x) => { x.buyer.name = '  ' }],
  ['BR-25', (x) => { x.lines[0] = { ...x.lines[0], name: '' } }],
  // Eine Kategorie, die der Typ nicht kennt, etwa aus einem älteren Stand: Die Position steht in keiner Gruppe.
  [['BR-CO-04', 'BR-S-08'], (x) => { x.lines[0] = { ...x.lines[0], vat: { category: '' as CiiLine['vat']['category'], rateBasisPoints: 1900 } } }],
  ['BR-09', (x) => { x.seller.address = { ...x.seller.address, country: null } }],
  ['BR-11', (x) => { x.buyer.address = { ...x.buyer.address, country: null } }],
  ['BR-16', (x) => { x.lines = []; x.vatGroups = [{ ...x.vatGroups[0], basisCents: 0, taxCents: 0 }]; x.totals = { lineNet: 0, taxExclusive: 0, tax: 0, taxInclusive: 0, prepaid: 0, payable: 0 } }],
  ['BR-CO-10', (x) => { x.lines[0] = { ...x.lines[0], netCents: 50001 }; x.vatGroups[0] = { ...x.vatGroups[0], basisCents: 230001 } }],
  ['BR-CO-13', (x) => { x.totals = { ...x.totals, taxExclusive: 230001, taxInclusive: 273701, payable: -11899 } }],
  ['BR-CO-14', (x) => { x.totals = { ...x.totals, tax: 43701, taxInclusive: 273701, payable: -11899 } }],
  ['BR-CO-15', (x) => { x.totals = { ...x.totals, taxInclusive: 273701, payable: -11899 } }],
  ['BR-CO-16', (x) => { x.totals = { ...x.totals, payable: -11800 } }],
  [['BR-CO-18', 'BR-S-01'], (x) => { x.vatGroups = []; x.totals = { ...x.totals, tax: 0, taxInclusive: 230000, payable: -55600 } }],
  // Auch bei einer Nettosumme von 0 fehlt die Gruppe.
  [['BR-CO-18', 'BR-S-01'], (x) => { x.lines = [sLine('1', 'Ausgleich', 0)]; x.vatGroups = []; x.totals = { lineNet: 0, taxExclusive: 0, tax: 0, taxInclusive: 0, prepaid: 0, payable: 0 } }],
  ['BR-S-01', (x) => {
    x.lines = [sLine('1', 'Ausgleich', 0), { id: '2', name: 'Hauswart, steuerfreier Teil', netCents: 47600, vat: E0 }]
    x.vatGroups = [exemptGroup(47600)]
    x.totals = { lineNet: 47600, taxExclusive: 47600, tax: 0, taxInclusive: 47600, prepaid: 285600, payable: -238000 }
  }],
  ['BR-S-05', (x) => {
    x.lines = x.lines.map((l) => ({ ...l, vat: { category: 'S', rateBasisPoints: 0 } }))
    x.vatGroups = [{ ...x.vatGroups[0], rateBasisPoints: 0, taxCents: 0 }]
    x.totals = { ...x.totals, tax: 0, taxInclusive: 230000, payable: -55600 }
  }],
  // Zwei Gruppen desselben Satzes: Jede muss für sich die Summe der Positionen tragen.
  ['BR-S-08', (x) => { x.vatGroups = [{ ...x.vatGroups[0], basisCents: 115000, taxCents: 21850 }, { ...x.vatGroups[0], basisCents: 115000, taxCents: 21850 }] }],
  // Eine Gruppe E ohne Position E, auch mit Grundlage 0.
  ['BR-E-01', (x) => { x.vatGroups = [...x.vatGroups, exemptGroup(0)] }],
  ['BR-CO-25', (x) => { x.totals = { ...x.totals, prepaid: 200000, payable: 73700 } }],
  ['BR-CO-26', (x) => { x.seller = { ...x.seller, id: null } }],
  ['BR-S-02', (x) => { x.seller = { ...x.seller, taxNumber: null } }],
  ['BR-S-08', (x) => { x.vatGroups[0] = { ...x.vatGroups[0], basisCents: 229000, taxCents: 43510 }; x.totals = { ...x.totals, tax: 43510, taxInclusive: 273510, payable: -12090 } }],
  ['BR-S-09', (x) => { x.vatGroups[0] = { ...x.vatGroups[0], taxCents: 43701 }; x.totals = { ...x.totals, tax: 43701, taxInclusive: 273701, payable: -11899 } }],
]

// Ein steuerfreier Teil wie in G1, an dem sich die Regeln der Kategorie E verletzen lassen.
function g1(): CiiInvoice {
  return {
    ...c1(),
    lines: [{ id: '1', name: 'Hauswart, steuerfreier Teil', netCents: 47600, vat: { category: 'E', rateBasisPoints: 0 } }],
    vatGroups: [{ category: 'E', rateBasisPoints: 0, basisCents: 47600, taxCents: 0, exemptionReason: 'Steuerfrei nach § 4 Nr. 12 UStG' }],
    totals: { lineNet: 47600, taxExclusive: 47600, tax: 0, taxInclusive: 47600, prepaid: 50000, payable: -2400 },
  }
}
const brokenExempt: Broken[] = [
  [['BR-E-01', 'BR-E-08'], (x) => { x.vatGroups = [exemptGroup(23800), exemptGroup(23800)] }],
  ['BR-E-05', (x) => { x.lines[0] = { ...x.lines[0], vat: { category: 'E', rateBasisPoints: 700 } } }],
  ['BR-CO-17', (x) => { x.vatGroups[0] = { ...x.vatGroups[0], rateBasisPoints: 700 } }],
  ['BR-E-02', (x) => { x.seller = { ...x.seller, taxNumber: null } }],
  ['BR-E-08', (x) => { x.vatGroups[0] = { ...x.vatGroups[0], basisCents: 47500 } }],
  ['BR-E-09', (x) => { x.vatGroups[0] = { ...x.vatGroups[0], taxCents: 100 }; x.totals = { ...x.totals, tax: 100, taxInclusive: 47700, payable: -2300 } }],
  ['BR-E-10', (x) => { x.vatGroups[0] = { ...x.vatGroups[0], exemptionReason: null } }],
]

test('Geschäftsregeln: die Rechnungen aus C1 und G1 verletzen keine', () => {
  assert.deepEqual(en16931Violations(c1()), [])
  assert.deepEqual(en16931Violations(g1()), [])
})

for (const [base, cases] of [[c1, broken], [g1, brokenExempt]] as const) {
  for (const [i, [rule, spoil]] of cases.entries()) {
    test(`Geschäftsregeln: ${[rule].flat().join(' und ')} verletzt (${base.name}, Fall ${i + 1})`, () => {
      const x = structuredClone(base())
      spoil(x)
      assert.deepEqual(en16931Violations(x), [rule].flat())
    })
  }
}

test('Geschäftsregeln: USt-IdNr. genügt für BR-CO-26 und BR-S-02', () => {
  const x = c1()
  x.seller = { ...x.seller, id: null, taxNumber: null, vatId: 'DE123456789' }
  assert.deepEqual(en16931Violations(x), [])
  const read = roundTrip(x)
  assert.equal(read.sellerVatId, 'DE123456789')
})

test('Geschäftsregeln: Steuer der Gruppe kaufmännisch gerundet, auch bei negativer Position und Grundlage', () => {
  // 0,50 € netto zu 19 % = 0,095 € → 0,10 €; gespiegelt −0,10 €.
  for (const sign of [1, -1]) {
    const x: CiiInvoice = {
      ...c1(),
      lines: [sLine('1', 'Rest', 50 * sign)],
      vatGroups: [{ category: 'S', rateBasisPoints: 1900, basisCents: 50 * sign, taxCents: 10 * sign, exemptionReason: null }],
      totals: { lineNet: 50 * sign, taxExclusive: 50 * sign, tax: 10 * sign, taxInclusive: 60 * sign, prepaid: 0, payable: 60 * sign },
      dueDate: '2027-02-15',
    }
    assert.deepEqual(en16931Violations(x), [], String(sign))
  }
})

test('E-Rechnung schreiben: Steuerzeichen, die XML verbietet, fallen weg', () => {
  const x = c1()
  x.buyer = { ...x.buyer, name: 'Feinkost\u0001 Muster\u001F GmbH' }
  x.notes = ['Zeile\u000Bmit\u0000Steuerzeichen']
  const xml = writeCii(x)
  assert.doesNotMatch(xml, /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/)
  const read = readModel(xml, 'cii')
  assert.deepEqual(read.unreadable, [])
  assert.equal(read.buyer, 'Feinkost Muster GmbH')
  assert.deepEqual(read.notes, ['ZeilemitSteuerzeichen'])
})

test('E-Rechnung schreiben: ein Betrag, der kein ganzer Cent ist, wird abgelehnt', () => {
  const x = c1()
  x.lines[0] = { ...x.lines[0], netCents: 50000.5 }
  assert.throws(() => writeCii(x), /ganze Cent/)
  const y = c1()
  y.vatGroups[0] = { ...y.vatGroups[0], rateBasisPoints: 1900.5 }
  assert.throws(() => writeCii(y), /ganze Cent/)
})
