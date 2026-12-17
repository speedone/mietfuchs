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
let gets: string[]
beforeEach(() => {
  puts = []
  gets = []
  const templates: RentLetterTemplates = { defaults: DEFAULT_RENT_LETTER_TEXTS, installation: { greeting: 'Viele Grüße' }, property: null }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') puts.push({ url, body: JSON.parse(String(init.body)) })
    else gets.push(url)
    return new Response(JSON.stringify(init?.method === 'PUT' ? { ok: true } : templates), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('#793 Vorlage der Mieterhöhung: gespeicherter Text im Feld, Meldung am Feld, geschickt wird nur das Geänderte', async () => {
  render(<UIProvider><RentLetterTemplateCard kind="comparison" /></UIProvider>)
  expect(await screen.findByText(/1 von 5 Texten mit eigener Vorlage/, {}, SLOW)).toBeTruthy()
  expect(screen.getByText('Schreiben zur Mieterhöhung bis zur Vergleichsmiete')).toBeTruthy()
  expect(gets).toEqual(['/api/rent-letter-texts/comparison'])
  fireEvent.click(screen.getByRole('button', { name: /^✎ Bearbeiten: Schreiben zur Mieterhöhung/ }))
  const dialog = await screen.findByRole('dialog', {}, SLOW)
  const greeting = within(dialog).getByRole('textbox', { name: 'Gruß' }) as HTMLInputElement
  expect(greeting.value).toBe('Viele Grüße')
  expect(dialog.textContent).toContain('Es gilt: Vorlage für alle Objekte')
  expect(dialog.textContent).toMatch(/§ 558a Abs\. 1 BGB/)
  fireEvent.click(within(within(dialog).getByRole('group', { name: 'Platzhalter für Gruß' })).getByRole('button', { name: /Vorgabe wiederherstellen/ }))
  expect(greeting.value).toBe('Mit freundlichen Grüßen')
  // Durchsicht S2: dieselbe Warnung wie im Fenster der Mieterhöhung, gespeichert wird trotzdem.
  const closing = within(dialog).getByRole('textbox', { name: 'Schluss' })
  fireEvent.change(closing, { target: { value: 'Die neue Miete beträgt 550 €.' } })
  expect(within(dialog).getByText(/Beträge und Monate bitte nur über \{NeueMiete\}/)).toBeTruthy()
  // Ein geleerter Absatz ist hier die Vorgabe selbst (sie lässt ihn weg): kein eigener Text, nichts zu unterscheiden.
  fireEvent.change(closing, { target: { value: '' } })
  expect(within(dialog).queryByText(/Der Absatz entfällt/)).toBeNull()
  const intro = within(dialog).getByRole('textbox', { name: 'Einleitung' })
  fireEvent.change(intro, { target: { value: 'Hallo {Name},' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(within(dialog).getAllByText(/Den Platzhalter \{Name\} gibt es nicht/).length).toBeGreaterThan(0), SLOW)
  expect(puts).toHaveLength(0)
  fireEvent.change(intro, { target: { value: 'Guten Tag {Mieter},' } })
  expect(dialog.textContent).toContain('Vorschau: Guten Tag Erika Mustermann,')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(puts).toHaveLength(1), SLOW)
  expect(puts[0]).toEqual({ url: '/api/rent-letter-texts/comparison', body: { texts: { intro: 'Guten Tag {Mieter},', greeting: null } } })
})

test('#793 Vorlage der Mieterhöhung (S1): eine eigene Karte für die Indexmiete mit ihrer Vorlage und ihren Vorschriften', async () => {
  render(<UIProvider><RentLetterTemplateCard kind="index" /></UIProvider>)
  expect(await screen.findByText('Schreiben zur Mieterhöhung bei Indexmiete', {}, SLOW)).toBeTruthy()
  await waitFor(() => expect(gets).toEqual(['/api/rent-letter-texts/index']), SLOW)
  fireEvent.click(await screen.findByRole('button', { name: /^✎ Bearbeiten: Schreiben zur Mieterhöhung/ }, SLOW))
  const dialog = await screen.findByRole('dialog', {}, SLOW)
  expect(dialog.textContent).toMatch(/§ 557b Abs\. 3 BGB/)
  expect(dialog.textContent).not.toMatch(/§ 558a/)
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Gruß' }), { target: { value: 'Freundliche Grüße' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(puts).toHaveLength(1), SLOW)
  expect(puts[0]).toEqual({ url: '/api/rent-letter-texts/index', body: { texts: { greeting: 'Freundliche Grüße' } } })
})
