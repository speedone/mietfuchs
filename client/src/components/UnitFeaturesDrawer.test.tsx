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

const rename = (from: string, to: string) => {
  fireEvent.click(row(from).getByRole('button', { name: /^Umbenennen/ }))
  fireEvent.change(screen.getByRole('textbox', { name: /Neuer Name/ }), { target: { value: to } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
}

test('derselbe Name: Das Feld geht zu, nichts geht hinaus, kein „Rückgängig“; der Fokus steht wieder am Knopf', async () => {
  await open()
  rename('Balkon', ' Balkon ')
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  expect(sent).toEqual([])
  expect(screen.queryByRole('button', { name: 'Rückgängig …' })).toBeNull()
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Umbenennen: Balkon' })))
})

test('hat der Server nichts geändert, gibt es kein „Rückgängig“', async () => {
  answers = [{ status: 200, body: { name: 'Loggia', units: 3, merged: false, groupId: null } }]
  await open()
  rename('Balkon', 'Loggia')
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  expect(changed).toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Rückgängig …' })).toBeNull()
})

test('nach „Rückgängig“ und nach „Schließen“ der Meldung bleibt der Fokus im Fenster, der Name geht zurück', async () => {
  answers = [
    { status: 200, body: { name: 'Loggia', units: 3, merged: false, groupId: 42 } },
    { status: 200, body: { kind: 'journal', mode: 'including', startId: 42, token: 't', entry: { id: 42, firstId: 42, at: '2026-01-01T00:00:00.000Z', title: 'Merkmal' }, entries: [{ id: 42, firstId: 42, at: '2026-01-01T00:00:00.000Z', title: 'Merkmal', changes: 1 }], changes: 1, refusals: [], files: { restore: 0, trash: 0 }, notes: [], frozen: [] } },
    { status: 200, body: {} },
    { status: 200, body: { name: 'Kamin', units: 1, merged: false, groupId: 43 } },
  ]
  await open()
  const list = screen.getByRole('group', { name: 'Benutzte Merkmale' })
  rename('Balkon', 'Loggia')
  fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig …' }))
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getAllByRole('button').find((b) => /ückgängig|zurück/i.test(b.textContent ?? '')) ?? expect.fail('Knopf'))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Rückgängig …' })).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(list))
  expect(changed.mock.calls).toEqual([[{ from: 'Balkon', to: 'Loggia' }], [{ from: 'Loggia', to: 'Balkon' }]])
  rename('Wanne', 'Kamin')
  const note = (await screen.findByText(/heißt jetzt „Kamin“/)).closest<HTMLElement>('[role="status"]') ?? expect.fail('Meldung')
  fireEvent.click(within(note).getByRole('button', { name: 'Schließen' }))
  await waitFor(() => expect(document.activeElement).toBe(list))
})

test('gibt es den Begriff nicht mehr, lädt die Liste neu und der Satz sagt es', async () => {
  answers = [{ status: 404, body: { error: 'Dieses Merkmal gibt es nicht (mehr).' } }]
  await open()
  rename('Balkon', 'Loggia')
  expect(await screen.findByText(/„Balkon“ gibt es nicht mehr/)).toBeTruthy()
  expect(changed).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('textbox')).toBeNull()
})

test('„Strg+S speichert“ steht nur da, solange ein Name bearbeitet wird; archivierte Objekte sind genannt', async () => {
  await open()
  expect(screen.queryByText(/Strg\+S/)).toBeNull()
  expect(screen.getByText(/aller Objekte, auch archivierter/)).toBeTruthy()
  fireEvent.click(row('Balkon').getByRole('button', { name: /^Umbenennen/ }))
  expect(screen.getByText(/Strg\+S/)).toBeTruthy()
})

test('„Schließen“ im selben Augenblick, in dem die Meldung erscheint: der Fokus bleibt im Fenster', async () => {
  answers = [{ status: 200, body: { name: 'Kamin', units: 1, merged: false, groupId: 43 } }]
  await open()
  const list = screen.getByRole('group', { name: 'Benutzte Merkmale' })
  // Klickt, sobald die Meldung im Dokument steht, noch vor den Effekten ihres Durchlaufs
  let clicked = false
  const watch = new MutationObserver(() => {
    const button = screen.queryByText(/heißt jetzt „Kamin“/)?.closest<HTMLElement>('[role="status"]')?.querySelectorAll('button')
    const close = [...(button ?? [])].find((b) => b.textContent === 'Schließen' || b.getAttribute('aria-label') === 'Schließen')
    if (clicked || !close) return
    clicked = true
    close.click()
  })
  watch.observe(document.body, { childList: true, subtree: true })
  rename('Wanne', 'Kamin')
  await waitFor(() => expect(clicked).toBe(true))
  await waitFor(() => expect(screen.queryByText(/heißt jetzt „Kamin“/)).toBeNull())
  watch.disconnect()
  await waitFor(() => expect(document.activeElement).toBe(list))
})

// #1196: Der Abschluss eines noch laufenden „Rückgängig“ schloss sonst die Meldung des neueren Schritts und nahm den Fokus.
test('eine neuere Umbenennung während „Rückgängig“: ihre Meldung bleibt stehen, ein offenes Feld behält den Fokus', async () => {
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  const answer = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const r = await answer(url, init)
    if (url === '/api/journal/42/revert') await held
    return r
  })
  const preview = { kind: 'journal', mode: 'including', startId: 42, token: 't', entry: { id: 42, firstId: 42, at: '2026-01-01T00:00:00.000Z', title: 'Merkmal' }, entries: [{ id: 42, firstId: 42, at: '2026-01-01T00:00:00.000Z', title: 'Merkmal', changes: 1 }], changes: 1, refusals: [], files: { restore: 0, trash: 0 }, notes: [], frozen: [] }
  answers = [
    { status: 200, body: { name: 'Loggia', units: 3, merged: false, groupId: 42 } }, { status: 200, body: preview }, { status: 200, body: {} },
    { status: 200, body: { name: 'Kamin', units: 1, merged: false, groupId: 43 } },
  ]
  await open()
  rename('Balkon', 'Loggia')
  fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig …' }))
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getAllByRole('button').find((b) => /ückgängig|zurück/i.test(b.textContent ?? '')) ?? expect.fail('Knopf'))
  await waitFor(() => expect(sent.at(-1)?.url).toBe('/api/journal/42/revert'))
  rename('Wanne', 'Kamin')
  await screen.findByText(/heißt jetzt „Kamin“/)
  fireEvent.click(row('Balkon').getByRole('button', { name: /^Umbenennen/ }))
  const field = screen.getByRole('textbox')
  await waitFor(() => expect(document.activeElement).toBe(field))
  release()
  await waitFor(() => expect(changed).toHaveBeenCalledTimes(3))
  expect(changed).toHaveBeenLastCalledWith({ from: 'Loggia', to: 'Balkon' })
  expect(screen.getByText(/heißt jetzt „Kamin“/)).toBeTruthy()
  expect(document.activeElement).toBe(field)
})

test('ein offenes Feld behält den Fokus, wenn das „Rückgängig“ davor fertig wird', async () => {
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  const answer = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const r = await answer(url, init)
    if (url === '/api/journal/42/revert') await held
    return r
  })
  const preview = { kind: 'journal', mode: 'including', startId: 42, token: 't', entry: { id: 42, firstId: 42, at: '2026-01-01T00:00:00.000Z', title: 'Merkmal' }, entries: [{ id: 42, firstId: 42, at: '2026-01-01T00:00:00.000Z', title: 'Merkmal', changes: 1 }], changes: 1, refusals: [], files: { restore: 0, trash: 0 }, notes: [], frozen: [] }
  answers = [{ status: 200, body: { name: 'Loggia', units: 3, merged: false, groupId: 42 } }, { status: 200, body: preview }, { status: 200, body: {} }]
  await open()
  rename('Balkon', 'Loggia')
  fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig …' }))
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getAllByRole('button').find((b) => /ückgängig|zurück/i.test(b.textContent ?? '')) ?? expect.fail('Knopf'))
  await waitFor(() => expect(sent.at(-1)?.url).toBe('/api/journal/42/revert'))
  fireEvent.click(row('Wanne').getByRole('button', { name: /^Umbenennen/ }))
  const field = screen.getByRole('textbox')
  release()
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Rückgängig …' })).toBeNull())
  expect(document.activeElement).toBe(field)
})
