// @vitest-environment jsdom
// Nach einer Rücknahme im Reiter „Verlauf“ laden die Karten neu, die ihren Stand selbst halten (#1309): Sonst fehlte eine
// zurückgeholte Vorlage in der Liste, und ein Fenster aus altem Stand überschriebe die Rücknahme.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { FreeLetterTemplate, LetterTemplates, Settings } from '../types'
import { DEFAULT_LETTER_TEXTS } from '../../../shared/letter.ts'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import OwnLetterTemplates from '../components/OwnLetterTemplates'
import RentLetterTemplateCard from '../components/RentLetterTemplateCard'
import { RevertCount } from '../revertReload'
import type { JournalGroup } from '../journalView'
import type { RevertPreview } from '../journalRevert'
import Einstellungen from './Einstellungen'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const SETTINGS: Settings = { houseName: '', address: '', landlordName: '', iban: '', paymentDeadlineDays: 30, ollamaUrl: '', ollamaModel: '' }
const LETTER: LetterTemplates = { defaults: DEFAULT_LETTER_TEXTS, installation: {}, property: null, adjustDefault: 'suggestion' }
const own = (body: string): FreeLetterTemplate => ({ id: 'v1', audience: 'tenant', name: 'Schornsteinfeger', subject: 'Termin', salutation: '{Anrede}', body, greeting: 'Viele Grüße' })
const GROUP: JournalGroup = {
  id: 9, firstId: 9, method: 'PUT', route: '/api/letter-templates/:id', description: 'Briefvorlage geändert', propertyIds: [], at: '2026-12-25T08:15:00.000Z', title: 'Briefvorlage geändert: Schornsteinfeger', installationWide: true, rows: 1, revertedBy: null, barrier: null, readOnly: false, newest: true,
}
const PREVIEW: RevertPreview = {
  kind: 'journal', mode: 'including', entry: { id: 9, firstId: 9, at: GROUP.at, title: GROUP.title }, startId: 9, entries: [{ id: 9, at: GROUP.at, title: GROUP.title, rows: 1, reverted: false }], changes: 1,
  refusals: [], files: { restore: 0, trash: 0 }, notes: [], frozen: [], token: 'm',
}

let reverted: boolean
let got: string[]
beforeEach(() => {
  reverted = false
  got = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if ((init?.method ?? 'GET') === 'GET') got.push(url)
    if (url.endsWith('/revert/preview')) return reply(PREVIEW)
    if (url.endsWith('/revert')) { reverted = true; return reply({ ok: true }) }
    if (/^\/api\/journal\/\d+$/.test(url)) return reply({ ...GROUP, changes: [] })
    if (url.startsWith('/api/journal')) return reply([GROUP])
    if (url === '/api/letter-templates') return reply([own(reverted ? 'alter Text' : 'neuer Text')])
    if (url.startsWith('/api/rent-letter-texts')) return reply({ installation: reverted ? {} : { subject: 'Mein Betreff' }, property: null })
    if (url.startsWith('/api/letter-texts')) return reply(LETTER)
    return reply(url.startsWith('/api/properties') ? [{ id: 'p1', name: 'Lindenweg 12' }] : [])
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear() })

const count = (url: string) => got.filter((u) => u === url).length
const SELF_LOADED = ['/api/letter-templates', '/api/letter-texts', '/api/rent-letter-texts/comparison', '/api/rent-letter-texts/index', '/api/demand-letter-texts/rentReminder', '/api/letter-design', '/api/law-overrides']
const text = () => (within(screen.getByRole('dialog')).getByRole('textbox', { name: /^Text/ }) as HTMLTextAreaElement)
const edit = async () => fireEvent.click(await screen.findByRole('button', { name: /Bearbeiten: Schornsteinfeger/ }, SLOW))

test('Rücknahme im Verlauf: jede Karte mit eigenem Stand lädt neu, die Vorlage öffnet mit dem zurückgeholten Text', async () => {
  render(<PropertyProvider><UIProvider><Einstellungen settings={SETTINGS} reload={async () => {}} update={{ status: null, checking: false, checkNow: async () => {} }} /></UIProvider></PropertyProvider>)
  expect((await screen.findAllByText(/1 von \d+ Texten mit eigener Vorlage/, {}, SLOW)).length).toBe(2)
  const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }))
  tab('Daten & Sicherung')
  await waitFor(() => expect(SELF_LOADED.map(count)).toEqual(SELF_LOADED.map(() => 1)), SLOW)
  tab('Verlauf')
  const details = (await screen.findByText(new RegExp(GROUP.title), {}, SLOW)).closest('details') as HTMLDetailsElement
  details.open = true
  fireEvent(details, new Event('toggle'))
  fireEvent.click(await within(details).findByRole('button', { name: 'Rückgängig …' }, SLOW))
  fireEvent.click(within(await screen.findByRole('alertdialog', {}, SLOW)).getByRole('button', { name: 'Rückgängig machen' }))
  await waitFor(() => expect(SELF_LOADED.map(count)).toEqual(SELF_LOADED.map(() => 2)), SLOW)
  tab('Vermieter & Briefe')
  expect(screen.queryByText(/Texten mit eigener Vorlage/)).toBeNull()
  await edit()
  expect(text().value).toBe('alter Text')
})

test('Ein offenes Fenster behält den ungespeicherten Text; die Texte eines Schreibens laden erst nach dem Schließen neu', async () => {
  const at = (n: number) => <UIProvider><RevertCount.Provider value={n}><OwnLetterTemplates landlordName="" /><RentLetterTemplateCard kind="index" /></RevertCount.Provider></UIProvider>
  const { rerender } = render(at(0))
  await edit()
  fireEvent.change(text(), { target: { value: 'ungespeichert' } })
  reverted = true
  rerender(at(1))
  await waitFor(() => expect(count('/api/letter-templates')).toBe(2), SLOW)
  expect(text().value).toBe('ungespeichert')
  cleanup()

  reverted = false
  got = []
  const second = render(at(0))
  fireEvent.click(await screen.findByRole('button', { name: /Bearbeiten: Schreiben zur Mieterhöhung/ }, SLOW))
  const dialog = await screen.findByRole('dialog')
  second.rerender(at(1))
  await waitFor(() => expect(count('/api/letter-templates')).toBe(2), SLOW)
  expect(count('/api/rent-letter-texts/index')).toBe(1)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(count('/api/rent-letter-texts/index')).toBe(2), SLOW)
})
