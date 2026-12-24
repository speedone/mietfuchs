import { expect, test } from 'vitest'
import type { Contractor, ContractorList } from '../../shared/types.ts'
import { addressesOf, addressIn, addressRows, doubtNote, doubtText, fillTargets, isDoubtful, plainKeys, sourceText, takeBody, takeRows, takeState, toggleAll } from './contractorTake'

const contractor = (id: string, name: string, over: Partial<Contractor> = {}): Contractor =>
  ({ id, name, trade: null, contactPerson: null, address: null, phone: null, emergencyPhone: null, email: null, customerNumber: null, note: null, ...over })
const list: ContractorList = { contractors: [contractor('c1', 'Müller GmbH')], suggestions: ['Dach Meier', 'Fa. Müller', 'Hans Müller'], vendors: ['Stadtwerke', 'Klar AG', 'Klar'] }

test('#1277 mögliche Doppeleinträge gegen das Verzeichnis und in der Liste; gleicher Nachname ist keiner', () => {
  const rows = takeRows(list)
  expect(rows.map((r) => [r.name, r.source, isDoubtful(r)])).toEqual([
    ['Dach Meier', 'work', false], ['Fa. Müller', 'work', true], ['Hans Müller', 'work', false], ['Stadtwerke', 'invoice', false], ['Klar AG', 'invoice', true], ['Klar', 'invoice', true],
  ])
  expect(doubtText(rows[1]!)).toBe('Im Verzeichnis steht schon „Müller GmbH“. Ankreuzen legt „Fa. Müller“ zusätzlich an.')
  expect(doubtText(rows[4]!)).toContain('Ähnlich in dieser Liste: „Klar“.')
  expect(doubtNote(rows)).toBe('3 mögliche Doppeleinträge wählen Sie einzeln.')
})

test('#1277 „Alle auswählen“ nimmt nur Zeilen ohne Zweifel; einzeln Angekreuztes bleibt und geht mit Bestätigung', () => {
  const rows = takeRows(list)
  const none = () => ''
  const plain = plainKeys(rows, none)
  expect(takeState(plain, new Set())).toBe('none')
  const some = new Set(['fa. müller'])
  expect(takeState(plain, some)).toBe('some')
  const all = toggleAll(plain, some)
  expect(takeState(plain, all)).toBe('all')
  expect(takeBody(rows, all, none, {})).toEqual({ body: { create: [{ name: 'Dach Meier' }, { name: 'Fa. Müller', despiteSimilar: true }, { name: 'Hans Müller' }, { name: 'Stadtwerke' }], fill: [] } })
  expect([...toggleAll(plain, all)]).toEqual(['fa. müller'])
  expect(takeBody(rows, new Set(), none, {})).toHaveProperty('problems')
})

test('#1277 Anschrift: Vorschlag aus XML und PDF, Getipptes geht vor; ergänzt wird nur, wo keine steht', () => {
  const invoices = [
    { key: 'fa. müller', name: 'Fa. Müller', contractorId: null, addresses: [{ address: 'Altweg 1, 11111 Ort', date: '2024-01-01', file: 'a.xml' }], pdfs: [{ file: 'b.pdf', date: '2025-01-01' }], receipt: null },
    { key: 'müller gmbh', name: 'Müller GmbH', contractorId: 'c1', addresses: [], pdfs: [], receipt: null },
    { key: 'voll', name: 'Voll', contractorId: 'c2', addresses: [], pdfs: [], receipt: null },
  ]
  const found = addressesOf(invoices, { 'b.pdf': { address: 'Neuweg 2, 22222 Ort', date: '2025-01-01', file: 'b.pdf' } })
  expect(found.get('fa. müller')).toMatchObject({ address: 'Neuweg 2, 22222 Ort', other: { address: 'Altweg 1, 11111 Ort' } })
  expect(addressIn('fa. müller', { 'fa. müller': '' }, found)).toBe('')
  const full: ContractorList = { ...list, contractors: [...list.contractors, contractor('c2', 'Voll', { address: 'Weg 1' })] }
  expect(addressRows(full, invoices).map((r) => r.name)).toEqual(['Müller GmbH'])

  const rows = takeRows(list)
  const row = rows[1]!
  const address = (key: string) => addressIn(key, {}, found)
  expect(fillTargets(row).map((c) => c.id)).toEqual(['c1'])
  expect(takeBody(rows, new Set([row.key]), address, { [row.key]: 'c1' })).toEqual({ body: { create: [], fill: [{ id: 'c1', values: { address: 'Neuweg 2, 22222 Ort' } }] } })
  // Steht dort inzwischen eine, wird nichts ergänzt, sondern neu angelegt
  const taken = takeRows({ ...list, contractors: [contractor('c1', 'Müller GmbH', { address: 'Weg 1' })] })
  expect(fillTargets(taken[1]!)).toEqual([])
  // Im Verzeichnis ohne Anschrift gäbe es nichts zu ergänzen
  const missing = addressRows(full, invoices)
  expect(plainKeys(missing, () => '')).toEqual([])
  expect(takeBody(missing, new Set(['müller gmbh']), () => ' ', {})).toHaveProperty('problems')
})

test('#1277 KI-Vorschlag: E-Rechnung geht vor; ein anderer Aussteller und ein Bild werden genannt', () => {
  const ai = { address: 'KI-Weg 1, 33333 Ort', date: null, file: 'k.pdf', other: null, ai: { issuer: 'Ganz Anders AG', image: true } }
  const xml = [{ key: 'klar', name: 'Klar', contractorId: null, addresses: [{ address: 'Neuweg 2', date: '2025-01-01', file: 'a.xml' }], pdfs: [], receipt: null }]
  expect(addressesOf(xml, {}, { klar: ai }).get('klar')?.address).toBe('Neuweg 2')
  expect(addressesOf([], {}, { klar: ai }).get('klar')).toBe(ai)
  expect(sourceText('Klar', ai)).toMatch(/bitte mit der Rechnung vergleichen\. Als Aussteller steht dort „Ganz Anders AG“\. Gelesen aus einem Bild/)
  expect(sourceText('Fa. Ganz Anders', { ...ai, ai: { issuer: 'Ganz Anders AG', image: false } })).toBe('Von der KI gelesen, bitte mit der Rechnung vergleichen.')
})

test('#1277 nennt die E-Rechnung einen anderen Aussteller, steht er dabei; derselbe in anderer Schreibweise nicht', () => {
  const a = { address: 'Nordweg 9', date: '2025-03-14', file: 'a.xml', other: null, seller: 'Messdienst Nord GmbH' }
  expect(sourceText('Hausmeister Max', a)).toBe('Aus der Rechnung vom 14.03.2025. Als Aussteller steht dort „Messdienst Nord GmbH“.')
  expect(sourceText('messdienst nord', a)).toBe('Aus der Rechnung vom 14.03.2025.')
})

test('#1277 wird nur die Anschrift ergänzt, behauptet die Zeile kein zusätzliches Anlegen', () => {
  const row = takeRows(list)[1]!
  expect(doubtText(row, contractor('c1', 'Müller GmbH'))).toBe('Im Verzeichnis steht schon „Müller GmbH“. Ergänzt wird nur dort die Anschrift.')
})
