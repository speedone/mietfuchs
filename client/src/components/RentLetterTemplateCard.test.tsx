// @vitest-environment jsdom
// Die Vorlage der freien Texte im Schreiben zur Mieterhöhung (#793) in den Einstellungen: das Feld zeigt den gespeicherten
// Text, „Vorgabe wiederherstellen“, ein unbekannter Platzhalter ist eine Meldung, geschickt wird nur das Geänderte.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { RentLetterTemplates } from '../types'
import { DEFAULT_RENT_LETTER_TEXTS } from '../../../shared/rentLetterTexts.ts'
import { UIProvider } from './feedback'
import RentLetterTemplateCard from './RentLetterTemplateCard'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
let puts: unknown[]
beforeEach(() => {
  puts = []
  const templates: RentLetterTemplates = { defaults: DEFAULT_RENT_LETTER_TEXTS, installation: { greeting: 'Viele Grüße' }, property: null }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') puts.push({ url, body: JSON.parse(String(init.body)) })
    return new Response(JSON.stringify(init?.method === 'PUT' ? { ok: true } : templates), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('#793 Vorlage der Mieterhöhung: gespeicherter Text im Feld, Meldung am Feld, geschickt wird nur das Geänderte', async () => {
  render(<UIProvider><RentLetterTemplateCard /></UIProvider>)
  expect(await screen.findByText(/1 von 5 Texten mit eigener Vorlage/, {}, SLOW)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Vorlage bearbeiten' }))
  const dialog = await screen.findByRole('dialog', {}, SLOW)
  const greeting = within(dialog).getByRole('textbox', { name: 'Gruß' }) as HTMLInputElement
  expect(greeting.value).toBe('Viele Grüße')
  expect(dialog.textContent).toContain('Es gilt: Vorlage für alle Objekte')
  expect(dialog.textContent).toMatch(/§ 558a Abs\. 1 BGB/)
  fireEvent.click(within(within(dialog).getByRole('group', { name: 'Platzhalter für Gruß' })).getByRole('button', { name: /Vorgabe wiederherstellen/ }))
  expect(greeting.value).toBe('Mit freundlichen Grüßen')
  const intro = within(dialog).getByRole('textbox', { name: 'Einleitung' })
  fireEvent.change(intro, { target: { value: 'Hallo {Name},' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(within(dialog).getAllByText(/Den Platzhalter \{Name\} gibt es nicht/).length).toBeGreaterThan(0), SLOW)
  expect(puts).toHaveLength(0)
  fireEvent.change(intro, { target: { value: 'Guten Tag {Mieter},' } })
  expect(dialog.textContent).toContain('Vorschau: Guten Tag Erika Mustermann,')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(puts).toHaveLength(1), SLOW)
  expect(puts[0]).toEqual({ url: '/api/rent-letter-texts', body: { texts: { intro: 'Guten Tag {Mieter},', greeting: null } } })
})
