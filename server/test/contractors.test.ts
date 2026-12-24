// Dienstleister (#1277): wann zwei Namen möglicherweise dieselbe Firma sind. Gezeigt wird das nur, entschieden vom Vermieter.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contractorSimilarKey, similarContractors } from '../../shared/contractors.ts'

const similar = (a: string, b: string) => contractorSimilarKey(a) === contractorSimilarKey(b)

test('#1277 dieselbe Firma in anderer Schreibweise ist ein möglicher Doppeleintrag', () => {
  for (const [a, b] of [
    ['Müller GmbH', 'Mueller'], ['MÜLLER  GMBH', 'müller gmbh'], ['Müller GmbH', 'Mu\u0308ller GmbH'], ['Fa. Müller', 'Müller GmbH & Co. KG'],
    ['Elektro Weiß e. K.', 'Elektro-Weiss e.K.'], ['A.B.C. Bau', 'ABC Bau UG (haftungsbeschränkt)'], ['Elektro Meier', 'ElektroMeier'],
    ['Klar & Söhne', 'Klar und Söhne OHG'], ['Dr. Dach', 'Dr.Dach'], ['Glaserei Klar, GbR', 'Glaserei Klar'],
    ['Müller GmbH & Co.KG', 'Müller GmbH & Co. KG'], ['Müller GmbH&Co.KG', 'Müller'], ['Fa.Müller', 'Müller GmbH'], ['Gebr. Klar', 'Gebrüder Klar GmbH'],
  ] as const) assert.ok(similar(a, b), `${a} / ${b}`)
})

test('#1277 Personen mit gleichem Nachnamen und Firmen mit anderem Zusatz sind keine', () => {
  for (const [a, b] of [
    ['Peter Müller', 'Hans Müller'], ['Müller', 'Peter Müller'], ['Sanitär Müller', 'Elektro Müller'], ['Stadtwerke Nord', 'Stadtwerke Süd'],
    ['GmbH', 'AG'], ['Maler 1', 'Maler 2'], ['Кран', 'Дом'], ['Monaco Bau', 'Mona Bau'], ['Sofa.Welt', 'So Welt'],
  ] as const) assert.ok(!similar(a, b), `${a} / ${b}`)
})

test('#1277 ähnlich ist nie der gleiche Name; gefunden wird jeder ähnliche', () => {
  const list = [{ id: 'a', name: 'Müller GmbH' }, { id: 'b', name: 'Mueller' }, { id: 'c', name: 'Hans Müller' }]
  assert.deepEqual(similarContractors(list, 'müller  GMBH').map((c) => c.id), ['b'])
  assert.deepEqual(similarContractors(list, 'Fa. Müller').map((c) => c.id), ['a', 'b'])
  assert.deepEqual(similarContractors(list, 'Meier'), [])
})
