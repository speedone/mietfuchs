// #1277: Anschrift des Rechnungsstellers per KI. Was das Modell liest, gilt erst nach der Prüfung (extractVendorAddress.ts).
import test from 'node:test'
import assert from 'node:assert/strict'
import { mentions, addressKey } from '../../shared/contractorAddress.ts'
import { vendorAddressFrom } from '../src/extractVendorAddress.ts'

const issuer = { name: 'Glas Klar GmbH', street: 'Neuweg 2', postcode: '01067', city: 'Dresden' }
const recipient = { name: 'Erika Mustermann', street: 'Am Hang 3', postcode: '54321', city: 'Beispieldorf' }
const TEXT = 'Glas Klar GmbH · Neuweg 2 · 01067 Dresden\nErika Mustermann\nAm Hang 3\n54321 Beispieldorf\nLeistungsort: Hofstraße 12, 01067 Dresden'

test('#1277 KI-Anschrift: nur was im Text der Rechnung steht; Zahlen gelten ganz', () => {
  assert.deepEqual(vendorAddressFrom({ issuer, recipient }, TEXT, []), { address: 'Neuweg 2, 01067 Dresden', issuer: 'Glas Klar GmbH', image: false, reason: null })
  // Ein Modell liefert die Postleitzahl als Zahl, die führende Null fehlt
  assert.equal(vendorAddressFrom({ issuer: { ...issuer, postcode: 1067 }, recipient }, TEXT, []).address, 'Neuweg 2, 01067 Dresden')
  for (const wrong of [{ street: 'Neuweg 22' }, { street: 'Hofstraße 1' }, { postcode: '01069' }, { city: 'Leipzig' }]) {
    assert.match(vendorAddressFrom({ issuer: { ...issuer, ...wrong }, recipient }, TEXT, []).reason ?? '', /steht so nicht/, JSON.stringify(wrong))
  }
  assert.equal(mentions(addressKey('Weg 12, 01067 Ort'), 'Weg 1'), false)
})

test('#1277 KI-Anschrift: weder der Empfänger noch eine eigene Anschrift; Unvollständiges ist keine', () => {
  assert.match(vendorAddressFrom({ issuer: recipient, recipient }, TEXT, []).reason ?? '', /Empfänger/)
  assert.match(vendorAddressFrom({ issuer: { ...issuer, street: 'Hofstr. 12' }, recipient }, TEXT, ['Hofstraße 12, 01067 Dresden']).reason ?? '', /eigene Anschrift/)
  assert.match(vendorAddressFrom({ issuer: { ...issuer, street: 'Hofstr. 12' }, recipient }, TEXT, ['Hofstraße 12']).reason ?? '', /eigene Anschrift/)
  // Eigene Anschrift mit Hausnummernbereich oder in einer Zeile mit dem Namen; das Modell nennt keinen Empfänger
  for (const own of ['Am Hang 3-5, 54321 Beispieldorf', 'Erika Mustermann Am Hang 3 54321 Beispieldorf']) {
    assert.match(vendorAddressFrom({ issuer: recipient, recipient: null }, TEXT, [own]).reason ?? '', /eigene Anschrift/, own)
  }
  assert.notEqual(vendorAddressFrom({ issuer, recipient }, TEXT, ['Altneuweg 2, 01067 Dresden']).address, null, 'ein anderer Straßenname, der so endet')
  assert.notEqual(vendorAddressFrom({ issuer, recipient }, TEXT, ['Neuweg 2, 99999 Anderswo', 'Neuweg 22, 01067 Dresden']).address, null)
  for (const answer of [{}, { issuer: null }, { issuer: { ...issuer, street: null } }, { issuer: { ...issuer, postcode: 'unbekannt' } }, { issuer: 'Neuweg 2' }]) {
    assert.match(vendorAddressFrom(answer, TEXT, []).reason ?? '', /keine vollständige/, JSON.stringify(answer))
  }
})

test('#1277 KI-Anschrift: bei Foto und Scan fehlt der Vergleich, das sagt die Antwort', () => {
  assert.deepEqual(vendorAddressFrom({ issuer, recipient }, null, []), { address: 'Neuweg 2, 01067 Dresden', issuer: 'Glas Klar GmbH', image: true, reason: null })
})
