// @vitest-environment jsdom
// „Merkmale verwalten“ (#1156): wie oft benutzt, umbenennen, zusammenführen nach Rückfrage, löschen mit Zahl, danach
// „Rückgängig …“ für genau diesen Schritt.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import UnitFeaturesDrawer from './UnitFeaturesDrawer'

let sent: { url: string; body: unknown }[] = []
let answers: { status: number; body: unknown }[] = []
const changed = vi.fn()
beforeEach(() => {
  sent = []
  answers = []
  changed.mockClear()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (init?.method !== 'POST') return json([])
    sent.push({ url, body: JSON.parse(String(init.body)) as unknown })
    const a = answers.shift() ?? { status: 200, body: { name: 'x', units: 1, merged: false, groupId: 7 } }
    return json(a.body, a.status)
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const features = [{ name: 'Balkon', units: 3 }, { name: 'Wanne', units: 1 }]
const open = async () => {
  render(<PropertyProvider><UIProvider><UnitFeaturesDrawer features={features} onClose={() => {}} onChanged={changed} /></UIProvider></PropertyProvider>)
  await screen.findByRole('dialog', { name: 'Merkmale verwalten' })
}
const row = (name: string) => within(screen.getAllByRole('listitem').find((li) => li.textContent?.startsWith(name)) ?? expect.fail(name))
const ask = () => within(screen.getByRole('alertdialog'))

test('zeigt jeden Begriff mit der Zahl seiner Einheiten und sagt, dass es alle Objekte betrifft', async () => {
  await open()
  expect(await screen.findByText(/aller Objekte/)).toBeTruthy()
  expect(row('Balkon').getByText('3 Einheiten')).toBeTruthy()
  expect(row('Wanne').getByText('1 Einheit')).toBeTruthy()
})

test('umbenennen: Feld mit dem Namen, gespeichert erst mit dem Knopf, danach Rückgängig', async () => {
  answers = [{ status: 200, body: { name: 'Loggia', units: 3, merged: false, groupId: 42 } }]
  await open()
  fireEvent.click(row('Balkon').getByRole('button', { name: /^Umbenennen/ }))
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: /Neuer Name/ })
  expect(field.value).toBe('Balkon')
  expect(document.activeElement).toBe(field)
  fireEvent.change(field, { target: { value: 'Loggia' } })
  expect(sent).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(changed).toHaveBeenCalled())
  expect(sent).toEqual([{ url: expect.stringContaining('/api/unit-features/rename'), body: { from: 'Balkon', to: 'Loggia' } }])
  expect(await screen.findByText(/„Balkon“ heißt jetzt „Loggia“ \(3 Einheiten\)/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Rückgängig …' })).toBeTruthy()
  expect(screen.queryByRole('textbox')).toBeNull()
})

test('auf einen vorhandenen Begriff: Der Satz des Servers steht in der Rückfrage, erst „Zusammenführen“ schreibt', async () => {
  answers = [{ status: 409, body: { error: 'Das Merkmal „Balkon“ gibt es schon, an 3 Einheiten.', question: 'mergeFeature' } }, { status: 200, body: { name: 'Balkon', units: 1, merged: true, groupId: 43 } }]
  await open()
  fireEvent.click(row('Wanne').getByRole('button', { name: /^Umbenennen/ }))
  fireEvent.change(screen.getByRole('textbox', { name: /Neuer Name/ }), { target: { value: 'balkon' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  expect(await screen.findByText(/gibt es schon, an 3 Einheiten/)).toBeTruthy()
  expect(sent).toHaveLength(1)
  fireEvent.click(ask().getByRole('button', { name: 'Zusammenführen' }))
  expect(await screen.findByText(/„Wanne“ ist mit „Balkon“ zusammengeführt/)).toBeTruthy()
  expect(sent[1]?.body).toEqual({ from: 'Wanne', to: 'balkon', merge: true })
})

test('ein ungültiger Name ist ein Fehler am Feld, nichts geht hinaus', async () => {
  await open()
  fireEvent.click(row('Wanne').getByRole('button', { name: /^Umbenennen/ }))
  fireEvent.change(screen.getByRole('textbox', { name: /Neuer Name/ }), { target: { value: 'a, b' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  expect((await screen.findAllByText(/kein Komma/)).length).toBeGreaterThan(0)
  expect(sent).toEqual([])
})

test('löschen fragt mit der Zahl der Einheiten und mit Gefahr', async () => {
  answers = [{ status: 200, body: { name: 'Balkon', units: 3, merged: false, groupId: 44 } }]
  await open()
  fireEvent.click(row('Balkon').getByRole('button', { name: /^Löschen/ }))
  expect(await screen.findByText(/an 3 Einheiten/)).toBeTruthy()
  expect(sent).toEqual([])
  fireEvent.click(ask().getByRole('button', { name: 'Löschen' }))
  expect(await screen.findByText(/„Balkon“ ist gelöscht \(3 Einheiten\)/)).toBeTruthy()
  expect(sent).toEqual([{ url: expect.stringContaining('/api/unit-features/delete'), body: { name: 'Balkon' } }])
})
