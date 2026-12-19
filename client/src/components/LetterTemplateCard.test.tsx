// @vitest-environment jsdom
// Die Vorlage des Anschreibens in den Einstellungen (#415): Vorgabe der Anpassung, eigener Text,
// „Auf Vorgabe zurücksetzen“ und die Vorschau mit Beispielwerten.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { LetterTemplates } from '../types'
import { DEFAULT_LETTER_TEXTS, LETTER_BLOCK_IDS, printFieldValues } from '../../../shared/letter.ts'
import { localToday } from '../periodForm'
import { UIProvider } from './feedback'
import LetterTemplateCard from './LetterTemplateCard'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
let puts: unknown[]
beforeEach(() => {
  puts = []
  const templates: LetterTemplates = { defaults: DEFAULT_LETTER_TEXTS, installation: { closing: 'Danke.' }, property: null, adjustDefault: 'suggestion' }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') puts.push({ url, body: JSON.parse(String(init.body)) })
    return new Response(JSON.stringify(init?.method === 'PUT' ? { ok: true } : templates), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('Vorlage: Vorgabe der Anpassung, eigener Text, zurücksetzen und Vorschau mit Beispielwerten', async () => {
  const reload = vi.fn(async () => {})
  render(<UIProvider><LetterTemplateCard reload={reload} /></UIProvider>)
  // Die Zahl aus der Liste der Bausteine, nicht fest (#691 brachte einen dazu)
  expect(await screen.findByText(new RegExp(`1 von ${LETTER_BLOCK_IDS.length} Bausteinen mit eigenem Text`), {}, SLOW)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten: Anschreiben zur Abrechnung' }))
  const dialog = await screen.findByRole('dialog', {}, SLOW)
  // Siebte Durchsicht (#991): wie die Schwesterzeilen „Vorlage: {Zeile}“
  expect(dialog.getAttribute('aria-label') ?? dialog.querySelector('h2')?.textContent).toBe('Vorlage: Anschreiben zur Abrechnung')
  // Ohne eigenen Betrag: den gibt es nur je Mieter.
  expect(within(dialog).queryByRole('radio', { name: /Eigenen Betrag/ })).toBeNull()
  fireEvent.click(within(dialog).getByRole('radio', { name: /Keine Anpassung/ }))
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Anrede' }), { target: { value: 'Hallo {Name},' } })
  expect(dialog.textContent).toContain('Vorschau: Hallo Erika Mustermann,')
  fireEvent.click(within(within(dialog).getByRole('group', { name: 'Platzhalter für Schluss' })).getByRole('button', { name: /Auf Vorgabe zurücksetzen/ }))
  expect((within(dialog).getByRole('textbox', { name: 'Schluss' }) as HTMLTextAreaElement).value).toBe(DEFAULT_LETTER_TEXTS.closing)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(puts).toHaveLength(1), SLOW)
  expect(puts[0]).toEqual({ url: '/api/letter-texts', body: { texts: { salutation: 'Hallo {Name},', closing: null }, adjustDefault: 'none' } })
  await waitFor(() => expect(reload).toHaveBeenCalled(), SLOW)
})

test('Teil 2: „Anschreiben mitdrucken“ als Vorgabe der Installation, gesendet nur, wenn geändert', async () => {
  render(<UIProvider><LetterTemplateCard reload={async () => {}} /></UIProvider>)
  expect(await screen.findByText(/Anschreiben wird mitgedruckt/, {}, SLOW)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten: Anschreiben zur Abrechnung' }))
  const dialog = await screen.findByRole('dialog', {}, SLOW)
  const box = within(dialog).getByRole('checkbox', { name: /Anschreiben mitdrucken/ }) as HTMLInputElement
  expect(box.checked).toBe(true)
  fireEvent.click(box)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(puts).toHaveLength(1), SLOW)
  expect(puts[0]).toEqual({ url: '/api/letter-texts', body: { texts: {}, printLetter: false } })
})

// #947, Durchsicht K5: Ohne eigene Texte sagt die Karte, dass die Texte die von Mietfuchs sind, ohne den eigenen Vorgaben zu
// widersprechen, die daneben stehen.
test('#947, K5: die Karte trennt Texte und Vorgaben der Anpassung', async () => {
  const templates: LetterTemplates = { defaults: DEFAULT_LETTER_TEXTS, installation: {}, property: null, adjustDefault: 'suggestion', adjustRules: { installation: { raise: false }, property: null, effective: { raise: false, lower: true, raiseMinCents: 0, lowerMinCents: 0, stepCents: 500 } } }
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(templates), { status: 200, headers: { 'content-type': 'application/json' } }))
  render(<UIProvider><LetterTemplateCard reload={async () => {}} /></UIProvider>)
  const text = (await screen.findByText(/Die Texte sind die von Mietfuchs\./, {}, SLOW)).textContent?.replace(/ /g, ' ') ?? ''
  expect(text).toContain('keine Erhöhungen, jede Senkung, gerundet auf 5,00 €')
  expect(screen.queryByText(/Es gelten die Vorgaben von Mietfuchs/)).toBeNull()
})

// #1038: Termine der Vorlage; gesendet nur bei Änderung, ein Einzug unter 14 Tagen ist eine Meldung am Feld.
test('#1038: Termine im Anschreiben', async () => {
  render(<UIProvider><LetterTemplateCard reload={async () => {}} /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten: Anschreiben zur Abrechnung' }, SLOW))
  const dialog = await screen.findByRole('dialog', {}, SLOW)
  const month = within(dialog).getByRole('combobox', { name: /Neue Vorauszahlung ab/ }) as HTMLSelectElement
  // Der angezeigte Wert ist der gespeicherte: ohne Angabe die Vorgabe
  expect(month.value).toBe('2')
  expect(month.selectedOptions[0]?.textContent).toBe('Übernächster Monat nach dem Monat des Briefs (Vorgabe)')
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Einzug per Lastschrift nach Tagen/ }), { target: { value: '7' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  expect(await within(dialog).findAllByText(/14 Kalendertage/, {}, SLOW)).not.toHaveLength(0)
  expect(puts).toHaveLength(0)
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Einzug per Lastschrift nach Tagen/ }), { target: { value: '21' } })
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Erstattung nach Tagen/ }), { target: { value: '10' } })
  fireEvent.change(month, { target: { value: '1' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(puts).toHaveLength(1), SLOW)
  expect(puts[0]).toEqual({ url: '/api/letter-texts', body: { texts: {}, letterDates: { creditDays: 10, debitDays: 21, adjustFromMonths: 1 } } })
})

// #1038, Durchsicht Soll 1: Die Vorschau der Vorlage rechnet mit der Zahlungsfrist der Einstellungen, nicht mit 30 Tagen
// der Beispielwerte; bei 10 Tagen und {Zahlungstag} erscheint der Hinweis zur kurzen Frist.
test('#1038: Vorlage mit der Zahlungsfrist der Einstellungen', async () => {
  const templates: LetterTemplates = { defaults: DEFAULT_LETTER_TEXTS, installation: { backPayment: 'Bitte zahlen Sie bis zum {Zahlungstag}.' }, property: null, adjustDefault: 'suggestion' }
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(templates), { status: 200, headers: { 'content-type': 'application/json' } }))
  render(<UIProvider><LetterTemplateCard reload={async () => {}} paymentDeadlineDays={10} /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten: Anschreiben zur Abrechnung' }, SLOW))
  const dialog = await screen.findByRole('dialog', {}, SLOW)
  const day = printFieldValues(localToday(), { deadlineDays: 10 }).Zahlungstag
  expect(dialog.textContent).toContain(`Vorschau: Bitte zahlen Sie bis zum ${day}.`)
  expect(dialog.textContent).toMatch(/Ihre Zahlungsfrist beträgt 10 Tage/)
})

// #1038, Durchsicht K3: Der Select „Neue Vorauszahlung ab“ zeigt den gespeicherten Wert der Vorlage.
test('#1038: „Neue Vorauszahlung ab“ zeigt den gespeicherten Monat der Vorlage', async () => {
  const templates: LetterTemplates = { defaults: DEFAULT_LETTER_TEXTS, installation: {}, property: null, adjustDefault: 'suggestion',
    letterDates: { installation: { adjustFromMonths: 3 }, property: null, effective: { creditDays: null, debitDays: null, adjustFromMonths: 3 } } }
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(templates), { status: 200, headers: { 'content-type': 'application/json' } }))
  render(<UIProvider><LetterTemplateCard reload={async () => {}} /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten: Anschreiben zur Abrechnung' }, SLOW))
  const dialog = await screen.findByRole('dialog', {}, SLOW)
  const month = within(dialog).getByRole('combobox', { name: /Neue Vorauszahlung ab/ }) as HTMLSelectElement
  expect(month.value).toBe('3')
  expect(month.selectedOptions[0]?.textContent).toBe('3. Monat nach dem Monat des Briefs')
})
