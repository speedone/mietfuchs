// @vitest-environment jsdom
// Rückgängig in „Merkmale verwalten“, während schon das nächste Feld offen ist (#1196).
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import UnitFeaturesDrawer from './UnitFeaturesDrawer'
vi.setConfig({ testTimeout: 20000 })

test('#1196: Feld am eben umbenannten Begriff offen, Rückgängig wird fertig: Eingabe und Feld bleiben, am alten Namen', async () => {
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  const preview = { kind: 'journal', mode: 'including', startId: 42, token: 't', entry: { id: 42, firstId: 42, at: '2026-01-01T00:00:00.000Z', title: 'Merkmal' }, entries: [{ id: 42, firstId: 42, at: '2026-01-01T00:00:00.000Z', title: 'Merkmal', changes: 1 }], changes: 1, refusals: [], files: { restore: 0, trash: 0 }, notes: [], frozen: [] }
  let server = 'Balkon'
  const sent: string[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } })
    if (init?.method !== 'POST') return json([])
    sent.push(url)
    if (url.endsWith('/preview')) return json(preview)
    if (url.endsWith('/revert')) { await held; server = 'Balkon'; return json({}) }
    server = 'Loggia'; return json({ name: 'Loggia', units: 3, merged: false, groupId: 42 })
  })
  function Host() {
    const [f, setF] = useState([{ name: 'Balkon', units: 3 }])
    return <UnitFeaturesDrawer features={f} onClose={() => {}} onChanged={() => setF([{ name: server, units: 3 }])} />
  }
  render(<PropertyProvider><UIProvider><Host /></UIProvider></PropertyProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Umbenennen: Balkon' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Loggia' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Rückgängig machen' }))
  await waitFor(() => expect(sent.at(-1)).toMatch(/revert$/))
  fireEvent.click(screen.getByRole('button', { name: 'Umbenennen: Loggia' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Loggia Süd' } })
  release()
  const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Neuer Name für „Balkon“' })
  expect(field.value).toBe('Loggia Süd')
  await waitFor(() => expect(document.activeElement).toBe(field))
})
