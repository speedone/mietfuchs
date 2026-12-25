// @vitest-environment jsdom
// Die Einstellungen in Reitern (#991, Schritt 2): sechs Reiter, der Verlauf ist einer davon, und ein Sprung auf eine
// Karte öffnet zuerst ihren Reiter.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { LetterTemplates, Settings } from '../types'
import { DEFAULT_LETTER_TEXTS } from '../../../shared/letter.ts'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import { BACKUP_TARGET, LANDLORD_SETTINGS_TARGET, LETTER_TEMPLATES_TARGET } from '../jumpTargets'
import type { JumpTarget } from '../focus'
import Einstellungen from './Einstellungen'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const TEMPLATES: LetterTemplates = { defaults: DEFAULT_LETTER_TEXTS, installation: {}, property: null, adjustDefault: 'suggestion' }
const SETTINGS: Settings = { houseName: '', address: '', landlordName: '', iban: '', paymentDeadlineDays: 30, ollamaUrl: '', ollamaModel: '' }

let fetched: string[] = []
function open(focus: JumpTarget | null = null) {
  fetched = []
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url)
    const body = url.startsWith('/api/letter-texts') ? TEMPLATES : url.startsWith('/api/properties') ? [{ id: 'p1', name: 'Lindenweg 12' }] : []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  let done = 0
  render(
    <PropertyProvider>
      <UIProvider><Einstellungen settings={SETTINGS} reload={async () => {}} update={{ status: null, checking: false, checkNow: async () => {} }} focus={focus} onFocusDone={() => { done++ }} /></UIProvider>
    </PropertyProvider>,
  )
  return { done: () => done }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('Einstellungen: sechs Reiter, Vermieter & Briefe zuerst', async () => {
  open()
  const tabs = await screen.findAllByRole('tab', {}, SLOW)
  expect(tabs.map((t) => t.textContent)).toEqual(['Vermieter & Briefe', 'KI-Belegauswertung', 'Daten & Sicherung', 'Verlauf', 'Zugang & Geräte', 'Über Mietfuchs'])
  expect(tabs[0].getAttribute('aria-selected')).toBe('true')
  expect(screen.getByRole('heading', { name: 'Vermieter & Zahlung' })).toBeTruthy()
  // Die übrigen Reiter hängen erst beim Öffnen ein: Der Verlauf lädt nichts, solange niemand ihn öffnet.
  expect(screen.queryByRole('heading', { name: 'Über Mietfuchs' })).toBeNull()
  expect(fetched.some((u) => u.startsWith('/api/journal'))).toBe(false)
})

test('Sprung auf die Karte Backup öffnet den Reiter Daten & Sicherung', async () => {
  const { done } = open(BACKUP_TARGET)
  const tab = await screen.findByRole('tab', { name: 'Daten & Sicherung' }, SLOW)
  await waitFor(() => expect(tab.getAttribute('aria-selected')).toBe('true'), SLOW)
  const card = document.querySelector('[data-jump="backup"]')
  await waitFor(() => expect(card?.classList.contains('focus-target')).toBe(true), SLOW)
  expect(card?.closest('[role="tabpanel"]')?.hasAttribute('hidden')).toBe(false)
  expect(done()).toBe(1)
})

test('Sprung auf Vermieter und Bankverbindung aus einem anderen gemerkten Reiter', async () => {
  sessionStorage.setItem('mietfuchs.einstellungen.reiter', 'ueber')
  open(LANDLORD_SETTINGS_TARGET)
  const tab = await screen.findByRole('tab', { name: 'Vermieter & Briefe' }, SLOW)
  await waitFor(() => expect(tab.getAttribute('aria-selected')).toBe('true'), SLOW)
  await waitFor(() => expect(document.querySelector('[data-jump="landlord"]')?.classList.contains('focus-target')).toBe(true), SLOW)
})

test('#1309 „Vorlagen verwalten“ führt auf die Karte „Vorlagen für Schreiben“ mit den eigenen Vorlagen', async () => {
  sessionStorage.setItem('mietfuchs.einstellungen.reiter', 'ueber')
  open(LETTER_TEMPLATES_TARGET)
  const own = await screen.findByRole('region', { name: 'Eigene Vorlagen' }, SLOW)
  const card = own.closest('.card')
  await waitFor(() => expect(card?.classList.contains('focus-target')).toBe(true), SLOW)
  expect(card?.querySelector('h2')?.textContent).toBe('Vorlagen für Schreiben')
})

test('Entwurf unter Vermieter & Zahlung überlebt den Reiterwechsel', async () => {
  open()
  const name = await screen.findByRole('textbox', { name: 'Name des Vermieters' }, SLOW)
  fireEvent.change(name, { target: { value: 'Erika Muster' } })
  fireEvent.click(screen.getByRole('tab', { name: 'Über Mietfuchs' }))
  await screen.findByRole('heading', { name: 'Über Mietfuchs' }, SLOW)
  fireEvent.click(screen.getByRole('tab', { name: 'Vermieter & Briefe' }))
  expect((screen.getByRole('textbox', { name: 'Name des Vermieters' }) as HTMLInputElement).value).toBe('Erika Muster')
})

test('Reiter Verlauf: Kontextzeile mit Objekt, ohne zweite Seitenüberschrift', async () => {
  open()
  const context = () => document.querySelector('main .page-context, .page-context')?.textContent ?? null
  await screen.findAllByRole('tab', {}, SLOW)
  expect(context()).toBeNull()
  fireEvent.click(screen.getByRole('tab', { name: 'Verlauf' }))
  await screen.findByText(/Was in Mietfuchs wann geändert wurde/, {}, SLOW)
  await waitFor(() => expect(context()).toMatch(/Lindenweg 12/), SLOW)
  expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Einstellungen'])
  expect(fetched.some((u) => u.startsWith('/api/journal'))).toBe(true)
})

test('Der Satz „im Verlauf“ wechselt in den Reiter', async () => {
  sessionStorage.setItem('mietfuchs.einstellungen.reiter', 'daten')
  open()
  const link = await screen.findByRole('link', { name: 'im Verlauf' }, SLOW)
  fireEvent.click(link)
  expect(screen.getByRole('tab', { name: 'Verlauf' }).getAttribute('aria-selected')).toBe('true')
})

// Spec #991, Abschnitt 3: eine Liste „Vorlagen für Schreiben“ statt vier Karten, je mit Stand und „Bearbeiten“; die
// Erklärung steht im Fenster, nicht davor auf der Seite.
test('Vorlagen für Schreiben: eine Karte mit einer Zeile je Schreiben, die Erklärung im Fenster', async () => {
  open()
  const heading = await screen.findByRole('heading', { name: 'Vorlagen für Schreiben' }, SLOW)
  const card = heading.closest('section')
  if (!(card instanceof HTMLElement)) throw new Error('Karte fehlt')
  const rows = await waitFor(() => {
    const items = [...card.querySelectorAll('li')]
    expect(items).toHaveLength(8)
    return items
  }, SLOW)
  expect(rows.map((r) => r.querySelector('strong')?.textContent)).toEqual(['Anschreiben zur Abrechnung', 'Schreiben zur Mieterhöhung bis zur Vergleichsmiete', 'Schreiben zur Mieterhöhung bei Indexmiete', 'Zahlungserinnerung zur Miete', 'Zahlungserinnerung zur Nachzahlung', 'Schreiben zur Forderung', 'Zahlungserinnerung zur Forderung', 'Logo und Briefpapier'])
  expect(screen.queryByRole('heading', { name: 'Anschreiben zur Abrechnung' })).toBeNull()
  expect(card.textContent).not.toMatch(/Jede Abrechnung beginnt mit einem Brief/)
  const edit = await screen.findByRole('button', { name: '✎ Bearbeiten: Anschreiben zur Abrechnung' }, SLOW)
  fireEvent.click(edit)
  expect((await screen.findByRole('dialog', {}, SLOW)).textContent).toMatch(/Jede Abrechnung beginnt mit einem Brief/)
})
