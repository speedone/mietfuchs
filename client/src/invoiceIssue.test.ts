// Lesbare Fassung einer ausgestellten Rechnung (#316, Plan S1-7.1, E8): aus der zurückgelesenen XML bzw. bei der Rechnung
// bis 250,00 € aus dem Modell, gesetzt im Browser und einmal abgelegt. Gelesen mit echtem pdf.js.
import { expect, test } from 'vitest'
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { EInvoiceView } from './types'
import { invoicePdf, invoicePdfFooter, storeInvoicePdf, type InvoiceModelResponse } from './invoiceIssue'
import { pageText } from './pdfIntake'

const NUMBER = 'HS4K-B-2025-M7K3-20270115093012'
const view: EInvoiceView = {
  invoice: {
    syntax: 'cii', typeCode: '380', number: NUMBER, issueDate: '2027-01-15', currency: 'EUR',
    seller: 'Erna Eigen', sellerAddress: { lines: ['Lindenweg 2'], postcode: '12345', city: 'Musterstadt', country: 'DE' }, sellerVatId: null,
    sellerTaxNumber: '12/345/67890',
    buyer: 'Laden GmbH', buyerAddress: { lines: ['Hauptstr. 5'], postcode: '12345', city: 'Musterstadt', country: 'DE' },
    periodStart: '2025-01-01', periodEnd: '2025-12-31', deliveryDate: null, dueDate: null, paymentTerms: 'Guthaben von 119,00 € zu Ihren Gunsten.',
    iban: null, precedingInvoice: null,
    notes: ['Abgesetzt sind die vereinnahmten Vorauszahlungen (§ 14 Abs. 5 Satz 2 UStG): Vorauszahlungen netto 2.400,00 €, Umsatzsteuer 456,00 €, brutto 2.856,00 €.'],
    specificationId: null,
    lines: [{ id: '1', name: 'Hauswart', description: null, netCents: 230000, unitCode: null, vat: { category: 'S', rateBasisPoints: 1900 }, quantity: null, unitPrice: null }],
    charges: [],
    vatGroups: [{ vat: { category: 'S', rateBasisPoints: 1900 }, basisCents: 230000, taxCents: 43700, exemptionReason: null }],
    totals: { lineNet: 230000, allowances: null, charges: null, taxExclusive: 230000, tax: 43700, taxInclusive: 273700, prepaid: 285600, rounding: null, payable: -11900 },
    unreadable: [],
  },
  notes: [],
  refusal: null,
}
const response = (more: Partial<InvoiceModelResponse> = {}): InvoiceModelResponse => ({ number: NUMBER, eInvoice: true, intact: true, hasPdf: false, view, ...more })

async function textOf(bytes: Uint8Array): Promise<string> {
  const doc = await getDocument({ data: bytes, verbosity: VerbosityLevel.ERRORS }).promise
  const text: string[] = []
  for (let n = 1; n <= doc.numPages; n++) text.push(pageText((await (await doc.getPage(n)).getTextContent()).items))
  // Zeilen eines umbrochenen Satzes zusammen, Leerraum einfach
  return text.join(' ').replace(/\s+/g, ' ')
}

test('PDF aus dem zurückgelesenen XML, Fußzeile „Lesbare Darstellung der E-Rechnung Nr. …; maßgeblich ist die XML-Datei.“', async () => {
  expect(invoicePdfFooter(response())).toBe(`Lesbare Darstellung der E-Rechnung Nr. ${NUMBER}; maßgeblich ist die XML-Datei.`)
  const all = await textOf(await invoicePdf(response()))
  for (const s of [`Rechnung Nr. ${NUMBER}`, 'Steuernummer 12/345/67890', 'Vorauszahlungen netto 2.400,00 €, Umsatzsteuer 456,00 €', '2.737,00 €', 'Lesbare Darstellung der E-Rechnung Nr.', 'maßgeblich ist die XML-Datei.']) {
    expect(all).toContain(s)
  }
  expect(all).not.toContain('durch Mietfuchs. Maßgeblich')
})

test('Rechnung bis 250,00 € ohne E-Rechnung: das PDF ist die Rechnung, keine Fußzeile zur XML', async () => {
  const small = response({ eInvoice: false })
  expect(invoicePdfFooter(small)).toBe(`Rechnung Nr. ${NUMBER}`)
  const all = await textOf(await invoicePdf(small))
  expect(all).toContain(`Rechnung Nr. ${NUMBER}`)
  expect(all).not.toContain('XML')
})

test('Ablegen: einmal je Rechnung, nicht bei vorhandener PDF, nicht bei geändertem Modell', async () => {
  const posted: string[] = []
  const deps = (r: InvoiceModelResponse) => ({
    load: async () => r,
    upload: async (number: string, pdf: Uint8Array) => { posted.push(number); expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-') },
  })
  expect(await storeInvoicePdf(NUMBER, deps(response()))).toBe('stored')
  expect(await storeInvoicePdf(NUMBER, deps(response({ hasPdf: true })))).toBe('present')
  expect(await storeInvoicePdf(NUMBER, deps(response({ intact: false })))).toBe('changed')
  expect(posted).toEqual([NUMBER])
})
