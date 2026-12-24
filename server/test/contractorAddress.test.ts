// #1277: Anschriften aus Rechnungen vorschlagen (shared/contractorAddress.ts, server/src/contractorInvoices.ts).
import test from 'node:test'
import assert from 'node:assert/strict'
import { addressKey, suggestedAddress, suggestionText } from '../../shared/contractorAddress.ts'
import { eInvoiceAddressText, sellerAddressOf } from '../src/contractorInvoices.ts'
import { invoice, xmlOf } from '../testing/eInvoiceXml.ts'

test('#1277 die jüngste Rechnung zählt; eine andere Anschrift in einer älteren wird genannt', () => {
  const s = suggestedAddress([
    { address: 'Altweg 1, 11111 Ort', date: '2023-05-01', file: 'a.xml' },
    { address: 'Neuweg 2, 22222 Ort', date: '2025-02-03', file: 'b.xml' },
    { address: 'Ohne Datum 3', date: null, file: 'c.xml' },
  ])
  assert.equal(s?.address, 'Neuweg 2, 22222 Ort')
  assert.equal(suggestionText('Klar', s!), 'Aus der Rechnung vom 03.02.2025. Die Rechnungen nennen verschiedene Anschriften, vorgeschlagen ist die jüngste; in der Rechnung vom 01.05.2023 steht „Altweg 1, 11111 Ort“.')
  assert.equal(suggestedAddress([]), null)
})

test('#1277 dieselbe Anschrift in anderer Schreibweise ist keine andere', () => {
  for (const same of ['Hauptstr. 7, 12345 Köln', 'Hauptstrasse 7 12345 KÖLN', 'Hauptstr 7, 12345 Koeln']) assert.equal(addressKey(same), addressKey('Hauptstraße 7, 12345 Köln'), same)
  assert.notEqual(addressKey('Hauptstraße 7, 12345 Köln'), addressKey('Hauptstraße 17, 12345 Köln'))
  const s = suggestedAddress([{ address: 'Hauptstr. 7', date: '2024-01-01', file: 'a' }, { address: 'Hauptstraße 7', date: '2025-01-01', file: 'b' }])
  assert.equal(s?.other, null)
})

test('#1277 Verkäufer, nie Käufer; Land nur im Ausland; nur ein Land oder zu langer Text ist keine Anschrift', () => {
  assert.deepEqual(sellerAddressOf(Buffer.from(xmlOf(invoice()))), { address: 'Werkstraße 7, 12345 Musterstadt', date: '2025-03-14', seller: invoice().seller })
  assert.equal(sellerAddressOf(Buffer.from(xmlOf(invoice({ sellerAddress: null })))), null)
  assert.equal(sellerAddressOf(Buffer.from('<notiz/>')), null)
  assert.equal(eInvoiceAddressText({ lines: ['Ring 1'], postcode: '1010', city: 'Wien', country: 'AT' }), 'Ring 1, 1010 Wien, AT')
  assert.equal(eInvoiceAddressText({ lines: [], postcode: null, city: null, country: 'DE' }), null)
  assert.equal(eInvoiceAddressText({ lines: ['x'.repeat(301)], postcode: null, city: null, country: null }), null)
})
