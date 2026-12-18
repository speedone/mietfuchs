// @vitest-environment jsdom
// Die Musterseite (#346 Schritt 12): alle Bausteine, ohne Anfrage an den Server, damit Bildschirmfotos und
// Browserlauf sie ohne Bestand zeigen können.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import Muster from './Muster'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('die Musterseite zeigt jeden Baustein und fragt den Server nicht', () => {
  const fetch = vi.fn(async () => new Response('[]', { headers: { 'content-type': 'application/json' } }))
  vi.stubGlobal('fetch', fetch)
  render(<UIProvider><Muster /></UIProvider>)
  expect(screen.getByRole('heading', { name: 'Musterseite', level: 1 })).toBeTruthy()
  for (const title of ['Knöpfe', 'Felder in Stufen', 'Seitenfenster', 'Entwurf am Feld', 'Hinweise', 'Tabelle', 'Grafik', 'Umschalter und Leerzustand']) {
    expect(screen.getByRole('heading', { name: title, level: 2 })).toBeTruthy()
  }
  // Je Stufe ein Hinweis, die Sammelmeldung mit der Meldung am Feld
  for (const level of ['Fehler', 'Warnung', 'Hinweis']) expect(screen.getAllByText(level).length).toBeGreaterThan(0)
  expect(screen.getByText(/Bitte prüfen Sie 1 Angabe/)).toBeTruthy()
  expect(fetch).not.toHaveBeenCalled()
})

test('#624: das Anschreiben der Musterseite zeigt den Zahlungs-QR-Code nach dem Satz zur Nachzahlung', () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { headers: { 'content-type': 'application/json' } })))
  render(<UIProvider><Muster /></UIProvider>)
  const img = screen.getByRole('img', { name: /QR-Code für die Überweisung von 40,00/ })
  const sentence = [...document.querySelectorAll('.letter p')].find((p) => p.textContent?.startsWith('Es ergibt sich eine Nachzahlung')) ?? null
  if (!sentence) throw new Error('kein Satz zur Nachzahlung')
  expect(sentence.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('#988: die Musterseite zeigt die Ratenvereinbarung, Liste mit überfälliger Rate und Formular, ohne Server', () => {
  const fetch = vi.fn(async () => new Response('[]', { headers: { 'content-type': 'application/json' } }))
  vi.stubGlobal('fetch', fetch)
  render(<UIProvider><Muster /></UIProvider>)
  expect(screen.getByRole('heading', { name: 'Ratenvereinbarung', level: 2 })).toBeTruthy()
  expect(screen.getByRole('table', { name: /^Raten: Mietrückstand/ })).toBeTruthy()
  expect(screen.getAllByText('überfällig').length).toBeGreaterThan(0)
  expect(screen.getByRole('checkbox', { name: 'Verfallklausel in den Ausdruck aufnehmen' })).toBeTruthy()
  expect((screen.getByLabelText(/^2\. Rate €/) as HTMLInputElement).value).toBe('400,00')
  expect(fetch).not.toHaveBeenCalled()
})
