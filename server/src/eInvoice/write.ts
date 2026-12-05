// Eine E-Rechnung schreiben (#316, Spezifikation docs/superpowers/specs/2026-11-29-umsatzsteuer-design.md, Abschnitt 8):
// die Betriebskostenabrechnung an einen Mieter mit Option als Rechnung im Kernformat der EN 16931 in der Syntax CII
// (Spezifikationskennung `urn:cen.eu:en16931:2017`), keine nationale Ausprägung mit eigenen Pflichtfeldern.
//
// Stufe 0: eine reine Funktion ohne Aufrufer. Das Rechnungsmodell baut erst Stufe 1 aus der Abrechnung; hier wird nur
// geschrieben, was hereinkommt, und vorher gegen die Geschäftsregeln geprüft, die eine solche Rechnung verletzen kann.
// Gegenprobe ist der eigene Leser (read.ts, `readModel`): Was geschrieben ist, muss er Feld für Feld so zurücklesen
// (test/e-invoice-write.test.ts).
//
// - **Reihenfolge der Elemente nach dem Schema der CII** (D16B), auch wo der eigene Leser sie nicht braucht: Ein fremdes
//   Prüfprogramm liest streng.
// - **Beträge mit zwei Nachkommastellen, Satz als `19.00`.** Eine negative Position steht mit Menge −1 und positivem
//   Preis da, denn der Nettopreis (BT-146) darf nicht negativ sein (BR-27).
// - **Text wird maskiert** (`&`, `<`, `>`, `"`), Namen und Bemerkungen sind Angaben des Vermieters.
// - Eine Anschrift hat in CII höchstens drei Zeilen (BT-35, 36, 162); weitere schreibt Mietfuchs nicht.

import type { EInvoiceAddress } from './model.ts'

export type CiiVatCategory = 'S' | 'E'
export type CiiLine = { id: string; name: string; netCents: number; vat: { category: CiiVatCategory; rateBasisPoints: number } }
// Eine Zeile der Aufschlüsselung (BG-23). `exemptionReason` (BT-120) nur bei E, etwa „Steuerfrei nach § 4 Nr. 12 UStG“.
export type CiiVatGroup = { category: CiiVatCategory; rateBasisPoints: number; basisCents: number; taxCents: number; exemptionReason: string | null }
export type CiiInvoice = {
  typeCode: '380' | '381' | '384'            // BT-3: Rechnung, Gutschrift, Berichtigung
  number: string                             // BT-1
  issueDate: string                          // BT-2, JJJJ-MM-TT
  // BT-29 Kennung des Verkäufers, BT-31 USt-IdNr., BT-32 Steuernummer. BR-CO-26 verlangt BT-29 oder BT-31: Wer nur eine
  // Steuernummer hat, braucht eine Kennung.
  seller: { name: string; address: EInvoiceAddress; id: string | null; vatId: string | null; taxNumber: string | null }
  buyer: { name: string; address: EInvoiceAddress }
  periodStart: string                        // BT-73
  periodEnd: string                          // BT-74
  precedingInvoice: { number: string; date: string } | null   // BT-25, BT-26
  dueDate: string | null                     // BT-9
  paymentTerms: string | null                // BT-20
  notes: string[]                            // BT-22
  lines: CiiLine[]
  vatGroups: CiiVatGroup[]
  // BT-106, BT-109, BT-110, BT-112, BT-113, BT-115; ohne Zu- und Abschläge auf Dokumentebene und ohne Rundungsbetrag.
  totals: { lineNet: number; taxExclusive: number; tax: number; taxInclusive: number; prepaid: number; payable: number }
  iban: string | null                        // BT-84, Überweisung (Zahlungsart 58)
}

export const EN16931_SPEC_ID = 'urn:cen.eu:en16931:2017'

const NS = {
  rsm: 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
  ram: 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
  udt: 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
  qdt: 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100',
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
// Kaufmännisch gerundet, eine Gutschrift spiegelbildlich: 0,095 → 0,10 und −0,095 → −0,10.
const roundHalfAway = (x: number) => Math.sign(x) * Math.round(Math.abs(x))
const filled = (s: string | null | undefined): s is string => s !== null && s !== undefined && s.trim() !== ''

// Die Geschäftsregeln der EN 16931, die eine Rechnung dieser Gestalt verletzen kann, als Kennungen in fester Reihenfolge.
// Leer heißt: keine verletzt. Summen gelten centgenau, ohne Spielraum.
export function en16931Violations(inv: CiiInvoice): string[] {
  const out: string[] = []
  const t = inv.totals
  const ofCategory = (c: CiiVatCategory) => inv.lines.filter((l) => l.vat.category === c)
  const groupsOf = (c: CiiVatCategory) => inv.vatGroups.filter((g) => g.category === c)
  // Anschrift mit Land (BT-40, BT-55).
  if (!filled(inv.seller.address.country)) out.push('BR-09')
  if (!filled(inv.buyer.address.country)) out.push('BR-11')
  // Mindestens eine Position.
  if (inv.lines.length === 0) out.push('BR-16')
  // Summen: Positionen (BT-106), ohne Steuer (BT-109), Steuer (BT-110), mit Steuer (BT-112), Zahlbetrag (BT-115).
  if (t.lineNet !== sum(inv.lines.map((l) => l.netCents))) out.push('BR-CO-10')
  if (t.taxExclusive !== t.lineNet) out.push('BR-CO-13')
  if (t.tax !== sum(inv.vatGroups.map((g) => g.taxCents))) out.push('BR-CO-14')
  if (t.taxInclusive !== t.taxExclusive + t.tax) out.push('BR-CO-15')
  if (t.payable !== t.taxInclusive - t.prepaid) out.push('BR-CO-16')
  // Mindestens eine Steuergruppe.
  if (inv.vatGroups.length === 0) out.push('BR-CO-18')
  // Ist ein Betrag zu zahlen, ein Fälligkeitsdatum oder Zahlungsbedingungen.
  if (t.payable > 0 && !filled(inv.dueDate) && !filled(inv.paymentTerms)) out.push('BR-CO-25')
  // Kennung des Verkäufers (BT-29) oder USt-IdNr. (BT-31); die Steuernummer genügt hier nicht.
  if (!filled(inv.seller.id) && !filled(inv.seller.vatId)) out.push('BR-CO-26')
  const taxRegistered = filled(inv.seller.vatId) || filled(inv.seller.taxNumber)
  // Kategorie S: USt-IdNr. oder Steuernummer; je Satz Grundlage = Summe der Positionen und Steuer = Grundlage × Satz. Eine
  // Position, deren Satz keine Gruppe hat, zählt als Gruppe mit Grundlage 0; ohne jede Gruppe meldet das BR-CO-18.
  if (ofCategory('S').length > 0 && !taxRegistered) out.push('BR-S-02')
  if (inv.vatGroups.length > 0) {
    const rates = new Set([...ofCategory('S').map((l) => l.vat.rateBasisPoints), ...groupsOf('S').map((g) => g.rateBasisPoints)])
    const basisOf = (rate: number) => sum(groupsOf('S').filter((g) => g.rateBasisPoints === rate).map((g) => g.basisCents))
    if ([...rates].some((rate) => basisOf(rate) !== sum(ofCategory('S').filter((l) => l.vat.rateBasisPoints === rate).map((l) => l.netCents)))) out.push('BR-S-08')
  }
  if (groupsOf('S').some((g) => g.taxCents !== roundHalfAway((g.basisCents * g.rateBasisPoints) / 10000))) out.push('BR-S-09')
  // Kategorie E: USt-IdNr. oder Steuernummer; Grundlage = Summe der Positionen, Steuer 0, Befreiungsgrund.
  if (ofCategory('E').length > 0 && !taxRegistered) out.push('BR-E-02')
  if (inv.vatGroups.length > 0 && (ofCategory('E').length > 0 || groupsOf('E').length > 0)) {
    if (sum(groupsOf('E').map((g) => g.basisCents)) !== sum(ofCategory('E').map((l) => l.netCents))) out.push('BR-E-08')
  }
  if (groupsOf('E').some((g) => g.taxCents !== 0)) out.push('BR-E-09')
  if (groupsOf('E').some((g) => !filled(g.exemptionReason))) out.push('BR-E-10')
  return out
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const money = (cents: number) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`
const d102 = (iso: string) => iso.replace(/-/g, '')
const el = (tag: string, content: string) => `<ram:${tag}>${content}</ram:${tag}>`
const dateTime = (tag: string, iso: string) => el(tag, `<udt:DateTimeString format="102">${d102(iso)}</udt:DateTimeString>`)

function address(a: EInvoiceAddress): string {
  const lineTags = ['LineOne', 'LineTwo', 'LineThree']
  return el('PostalTradeAddress', [
    filled(a.postcode) ? el('PostcodeCode', esc(a.postcode)) : '',
    ...a.lines.slice(0, 3).map((l, i) => el(lineTags[i], esc(l))),
    filled(a.city) ? el('CityName', esc(a.city)) : '',
    filled(a.country) ? el('CountryID', esc(a.country)) : '',
  ].join(''))
}

function lineItem(l: CiiLine): string {
  const negative = l.netCents < 0
  return el('IncludedSupplyChainTradeLineItem', [
    el('AssociatedDocumentLineDocument', el('LineID', esc(l.id))),
    el('SpecifiedTradeProduct', el('Name', esc(l.name))),
    el('SpecifiedLineTradeAgreement', el('NetPriceProductTradePrice', el('ChargeAmount', money(Math.abs(l.netCents))))),
    el('SpecifiedLineTradeDelivery', `<ram:BilledQuantity unitCode="C62">${negative ? '-1' : '1'}</ram:BilledQuantity>`),
    el('SpecifiedLineTradeSettlement', [
      el('ApplicableTradeTax', el('TypeCode', 'VAT') + el('CategoryCode', l.vat.category) + el('RateApplicablePercent', money(l.vat.rateBasisPoints))),
      el('SpecifiedTradeSettlementLineMonetarySummation', el('LineTotalAmount', money(l.netCents))),
    ].join('')),
  ].join(''))
}

// Das XML der Rechnung. Wirft, wenn sie eine der Geschäftsregeln verletzt (`en16931Violations`): Eine Rechnung, die ein
// Prüfprogramm des Mieters ablehnt, schreibt Mietfuchs nicht.
export function writeCii(inv: CiiInvoice): string {
  const violations = en16931Violations(inv)
  if (violations.length > 0) throw new Error(`E-Rechnung verletzt die Geschäftsregeln der EN 16931: ${violations.join(', ')}`)
  const t = inv.totals
  const seller = el('SellerTradeParty', [
    filled(inv.seller.id) ? el('ID', esc(inv.seller.id)) : '',
    el('Name', esc(inv.seller.name)),
    address(inv.seller.address),
    filled(inv.seller.vatId) ? el('SpecifiedTaxRegistration', `<ram:ID schemeID="VA">${esc(inv.seller.vatId)}</ram:ID>`) : '',
    filled(inv.seller.taxNumber) ? el('SpecifiedTaxRegistration', `<ram:ID schemeID="FC">${esc(inv.seller.taxNumber)}</ram:ID>`) : '',
  ].join(''))
  const buyer = el('BuyerTradeParty', el('Name', esc(inv.buyer.name)) + address(inv.buyer.address))
  const groups = inv.vatGroups.map((g) => el('ApplicableTradeTax', [
    el('CalculatedAmount', money(g.taxCents)),
    el('TypeCode', 'VAT'),
    filled(g.exemptionReason) ? el('ExemptionReason', esc(g.exemptionReason)) : '',
    el('BasisAmount', money(g.basisCents)),
    el('CategoryCode', g.category),
    el('RateApplicablePercent', money(g.rateBasisPoints)),
  ].join('')))
  const terms = filled(inv.dueDate) || filled(inv.paymentTerms)
    ? el('SpecifiedTradePaymentTerms', (filled(inv.paymentTerms) ? el('Description', esc(inv.paymentTerms)) : '') + (filled(inv.dueDate) ? dateTime('DueDateDateTime', inv.dueDate) : ''))
    : ''
  const settlement = el('ApplicableHeaderTradeSettlement', [
    el('InvoiceCurrencyCode', 'EUR'),
    filled(inv.iban) ? el('SpecifiedTradeSettlementPaymentMeans', el('TypeCode', '58') + el('PayeePartyCreditorFinancialAccount', el('IBANID', esc(inv.iban)))) : '',
    ...groups,
    el('BillingSpecifiedPeriod', dateTime('StartDateTime', inv.periodStart) + dateTime('EndDateTime', inv.periodEnd)),
    terms,
    el('SpecifiedTradeSettlementHeaderMonetarySummation', [
      el('LineTotalAmount', money(t.lineNet)),
      el('TaxBasisTotalAmount', money(t.taxExclusive)),
      `<ram:TaxTotalAmount currencyID="EUR">${money(t.tax)}</ram:TaxTotalAmount>`,
      el('GrandTotalAmount', money(t.taxInclusive)),
      t.prepaid !== 0 ? el('TotalPrepaidAmount', money(t.prepaid)) : '',
      el('DuePayableAmount', money(t.payable)),
    ].join('')),
    inv.precedingInvoice
      ? el('InvoiceReferencedDocument', el('IssuerAssignedID', esc(inv.precedingInvoice.number)) + el('FormattedIssueDateTime', `<qdt:DateTimeString format="102">${d102(inv.precedingInvoice.date)}</qdt:DateTimeString>`))
      : '',
  ].join('\n'))
  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="${NS.rsm}" xmlns:ram="${NS.ram}" xmlns:udt="${NS.udt}" xmlns:qdt="${NS.qdt}">
<rsm:ExchangedDocumentContext>${el('GuidelineSpecifiedDocumentContextParameter', el('ID', EN16931_SPEC_ID))}</rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument>${el('ID', esc(inv.number))}${el('TypeCode', inv.typeCode)}${dateTime('IssueDateTime', inv.issueDate)}${inv.notes.map((n) => el('IncludedNote', el('Content', esc(n)))).join('')}</rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>
${inv.lines.map(lineItem).join('\n')}
${el('ApplicableHeaderTradeAgreement', seller + buyer)}
<ram:ApplicableHeaderTradeDelivery></ram:ApplicableHeaderTradeDelivery>
${settlement}
</rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`
}
