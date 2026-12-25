// @vitest-environment jsdom
// „Eigene Vorlagen“ (#1309): Liste, Anlegen, Ändern, Kopieren und Löschen mit derselben Prüfung wie „Brief schreiben“.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { FreeLetterTemplate } from '../../../shared/types.ts'
import { UIProvider } from './feedback'
import OwnLetterTemplates from './OwnLetterTemplates'

vi.setConfig({ testTimeout: 20000 })
const TEXTS = { subject: 'Termin', salutation: '{Anrede}', body: 'er kommt in {Wohnung}.', greeting: 'Viele Grüße' }
let templates: FreeLetterTemplate[]
let calls: { method: string; url: string; body: any }[]
let refuse: string | null
beforeEach(() => {
  templates = [{ id: 'v1', audience: 'tenant', name: 'Schornsteinfeger', ...TEXTS }, { id: 'v2', audience: 'contractor', name: 'Reklamation', ...TEXTS, body: 'an {Firma}: {Arbeit}' }]
  calls = []
  refuse = null
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (init?.method && init.method !== 'GET') {
      const body = init.body ? JSON.parse(String(init.body)) : null
      calls.push({ method: init.method, url, body })
      if (refuse) return reply({ error: refuse }, 409)
      const id = url.split('/')[3]
      templates = init.method === 'DELETE' ? templates.filter((t) => t.id !== id) : id ? templates.map((t) => (t.id === id ? { id, ...body } : t)) : [...templates, { id: 'neu', ...body }]
      return reply({ id: id ?? 'neu', ...body })
    }
    return reply(url === '/api/letters/tenant-names' ? ['Anna Becker'] : templates)
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const show = () => render(<UIProvider><OwnLetterTemplates landlordName="Petra Vermieterin" /></UIProvider>)
const press = async (name: string | RegExp) => { fireEvent.click(await screen.findByRole('button', { name })); return screen.findByRole('dialog') }
const field = (d: HTMLElement, name: string) => within(d).getByRole('textbox', { name: new RegExp(`^${name}`) }) as HTMLInputElement
const type = (d: HTMLElement, name: string, value: string) => fireEvent.change(field(d, name), { target: { value } })
const save = (d: HTMLElement) => fireEvent.click(within(d).getByRole('button', { name: 'Speichern' }))
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

test('Liste mit Empfängerart; Ändern zeigt die Vorschau mit Beispielwerten und speichert dieselbe Vorlage', async () => {
  show()
  expect((await screen.findAllByRole('listitem')).map((l) => l.querySelector('p')?.textContent)).toEqual(['An Mieter · Termin', 'An Dienstleister · Termin'])
  const d = await press(/Bearbeiten: Schornsteinfeger/)
  expect(within(d).getByRole('region', { name: 'Vorschau' }).textContent).toMatch(/Guten Tag Erika Mustermann,er kommt in EG links\..*Petra Vermieterin/)
  expect(within(d).queryByRole('combobox', { name: /Für Briefe an/ })).toBeNull()
  type(d, 'Text', 'liebe Frau Becker')
  await waitFor(() => expect(d.textContent).toContain('In der Vorlage stünde er in jedem Brief'))
  type(d, 'Text', 'er kommt am Montag.')
  save(d)
  await closed()
  expect(calls).toEqual([{ method: 'PUT', url: '/api/letter-templates/v1', body: { audience: 'tenant', name: 'Schornsteinfeger', ...TEXTS, body: 'er kommt am Montag.' } }])
})

test('Anlegen: ohne Name, ohne Text und mit fremdem Platzhalter wird nicht gespeichert; Fehler des Servers bleibt im Fenster', async () => {
  show()
  const d = await press('+ Vorlage anlegen')
  save(d)
  expect((await within(d).findAllByText(/Bitte geben Sie der Vorlage einen Namen/)).length).toBeGreaterThan(0)
  expect(within(d).getAllByText(/Bitte schreiben Sie einen Text/).length).toBeGreaterThan(0)
  fireEvent.change(within(d).getByRole('combobox', { name: /Für Briefe an/ }), { target: { value: 'contractor' } })
  type(d, 'Name der Vorlage', 'Angebot')
  type(d, 'Text', 'in {Wohnung}')
  save(d)
  await within(d).findAllByText(/Den Platzhalter \{Wohnung\} gibt es nicht/)
  expect(calls).toEqual([])
  type(d, 'Text', 'an {Firma}')
  refuse = 'Eine Vorlage „Angebot“ gibt es schon.'
  save(d)
  await within(d).findByText(/Nicht gespeichert: Eine Vorlage „Angebot“ gibt es schon/)
  refuse = null
  save(d)
  await closed()
  expect(calls.at(-1)).toMatchObject({ method: 'POST', body: { audience: 'contractor', name: 'Angebot', body: 'an {Firma}' } })
  expect(await screen.findByText('Angebot')).toBeTruthy()
})

test('Das Sternchen steht an Name und Text, nicht am Betreff; der bleibt in einer Vorlage frei', async () => {
  show()
  const d = await press('+ Vorlage anlegen')
  expect(['Name der Vorlage', 'Betreff', 'Text'].map((n) => field(d, n).required)).toEqual([true, false, true])
  type(d, 'Name der Vorlage', 'Ohne Betreff')
  type(d, 'Text', 'kurz')
  save(d)
  await closed()
  expect(calls.at(-1)).toMatchObject({ method: 'POST', body: { name: 'Ohne Betreff', subject: '' } })
})

test('Kopieren schlägt einen freien Namen vor und ändert das Original nicht', async () => {
  templates.push({ id: 'v3', audience: 'tenant', name: 'schornsteinfeger (kopie)', ...TEXTS })
  show()
  const d = await press(/Kopieren.*: Schornsteinfeger$/)
  expect(field(d, 'Name der Vorlage').value).toBe('Schornsteinfeger (Kopie 2)')
  save(d)
  await closed()
  expect(calls.map((c) => [c.method, c.url, c.body.name])).toEqual([['POST', '/api/letter-templates', 'Schornsteinfeger (Kopie 2)']])
})

test('Löschen fragt und nennt den Verlauf; ohne Vorlagen steht da, wozu sie da sind', async () => {
  templates = templates.slice(0, 1)
  show()
  const d = await press(/Bearbeiten: Schornsteinfeger/)
  fireEvent.click(within(d).getByRole('button', { name: /Löschen/ }))
  const ask = await screen.findByRole('alertdialog')
  expect(ask.textContent).toContain('Über den Verlauf lässt sich die Vorlage zurückholen')
  fireEvent.click(within(ask).getByRole('button', { name: 'Löschen' }))
  await closed()
  expect(calls).toMatchObject([{ method: 'DELETE', url: '/api/letter-templates/v1' }])
  expect(await screen.findByText(/Noch keine eigene Vorlage\. .*unter „Womit beginnen\?“/)).toBeTruthy()
})
