// @vitest-environment jsdom
// „Brief an mehrere Mieter“ (#1227): Auswahl, fehlende Angaben, ein Druck mit je einem Brief ab neuer Seite, Ablage je Mieter,
// im Programmfenster je Mieter eine PDF.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { Settings } from '../types'
import { UIProvider } from './feedback'
import TenantsLetterDrawer from './TenantsLetterDrawer'

const PROPERTIES = [{ id: 'h', name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }, { id: 'k', name: 'Haus Kiefer', address: '' }]
vi.mock('../property', async (original) => ({ ...(await original<object>()), useProperty: () => ({ properties: PROPERTIES, property: PROPERTIES[0] }) }))
vi.setConfig({ testTimeout: 20000 })
const SETTINGS = { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '', iban: '', paymentDeadlineDays: 30 } as unknown as Settings
const UNITS: Record<string, unknown[]> = { h: [{ id: 'u1', name: 'EG' }, { id: 'u2', name: 'OG' }, { id: 'g', name: 'Garage', kind: 'stellplatz' }], k: [{ id: 'k1', name: 'DG' }] }
const TENANCIES: Record<string, unknown[]> = {
  h: [{ id: 't1', unitId: 'u1', tenantName: 'Anna', start: '2020-01-01', end: null }, { id: 't2', unitId: 'u2', tenantName: 'Bernd', start: '2020-01-01', end: null }, { id: 't3', unitId: 'g', tenantName: 'Anna', start: '2020-01-01', end: null }],
  k: [{ id: 't4', unitId: 'k1', tenantName: 'Carla', start: '2020-01-01', end: null }],
}
let posts: { letters: { tenancyId: string; content: { body: string } }[] }[]
const print = vi.fn()
beforeEach(() => {
  posts = []
  print.mockClear()
  vi.stubGlobal('print', print)
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (init?.method === 'POST') { posts.push(JSON.parse(String(init.body))); return reply({ documents: [] }) }
    const id = /property=(\w+)/.exec(url)?.[1] ?? ''
    if (url.startsWith('/api/tenancies')) return reply(TENANCIES[id])
    if (url.startsWith('/api/units')) return reply(UNITS[id])
    if (url === '/api/letter-templates') return reply([])
    return reply({ global: { logo: null, paper: null }, own: null })
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.className = ''; Reflect.deleteProperty(window, 'mietfuchsDesktop') })
const wrap = (node: ReactNode) => render(<UIProvider>{node}</UIProvider>)
const onClose = vi.fn()
const open = async () => {
  onClose.mockClear()
  wrap(<TenantsLetterDrawer settings={SETTINGS} onClose={onClose} />)
  const d = await screen.findByRole('dialog')
  const button = await within(d).findByRole('button', { name: '2 Briefe drucken' }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled).toBe(false))
  fireEvent.change(within(d).getByRole('textbox', { name: /^Betreff/ }), { target: { value: 'Müll' } })
  fireEvent.change(within(d).getByRole('textbox', { name: /^Text/ }), { target: { value: 'Hallo {Name} in {Wohnung}.' } })
  return d
}

test('#1227 vorgewählt ist das ganze Objekt ohne die Garage; gedruckt und abgelegt wird je Mieter ein Brief', async () => {
  const d = await open()
  expect((within(d).getByRole('checkbox', { name: /Ganzes Objekt: Haus Birke/ }) as HTMLInputElement).checked).toBe(true)
  expect((within(d).getByRole('checkbox', { name: /Garage/ }) as HTMLInputElement).checked).toBe(false)
  fireEvent.click(within(d).getByRole('button', { name: '2 Briefe drucken' }))
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  expect(posts[0]?.letters.map((l) => [l.tenancyId, l.content.body])).toEqual([['t1', 'Hallo Anna in EG.'], ['t2', 'Hallo Bernd in OG.']])
  const items = [...document.querySelectorAll('.rent-letter-print-item')].map((x) => x.textContent ?? '')
  expect(items).toHaveLength(2)
  expect(items[0]).not.toContain('Bernd')
  expect(items[1]).not.toContain('Anna')
})

test('#1227 vor dem Druck steht, bei wem Angaben fehlen; die Vorschau zeigt jeden Brief', async () => {
  const d = await open()
  fireEvent.click(within(d).getByRole('checkbox', { name: /Ganzes Objekt: Haus Kiefer/, hidden: true }))
  await within(d).findByRole('button', { name: '3 Briefe drucken' })
  const box = await within(d).findByText('Bei 1 von 3 Empfängern fehlen Angaben')
  expect(box.closest('.notice, [role="note"], div')?.textContent).toBeTruthy()
  expect(d.textContent).toContain('Carla (DG): Es ist keine Anschrift eingetragen')
  fireEvent.change(within(d).getByRole('combobox', { name: 'Brief an' }), { target: { value: 't4' } })
  expect(within(d).getByRole('region', { name: 'Vorschau' }).textContent).toContain('Hallo Carla in DG.')
})

test('#1227 ohne Empfänger kein Druck', async () => {
  const d = await open()
  fireEvent.click(within(d).getByRole('checkbox', { name: /Ganzes Objekt: Haus Birke/ }))
  await within(d).findByText('Wählen Sie mindestens einen Empfänger.')
  expect((within(d).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(true)
})

test('#1227 im Programmfenster: je Mieter eine Datei, auf dem Blatt immer nur sein Brief', async () => {
  const sheets: string[] = []
  const pdf = {
    begin: vi.fn(async ({ names }: { names: string[] }) => ({ run: 'r', files: names.map((name) => ({ name, skip: false })) })),
    write: vi.fn(async () => { sheets.push(document.querySelector('body > .rent-letter-print')?.textContent ?? '') }), end: vi.fn(async () => {}),
  }
  Object.assign(window, { mietfuchsDesktop: { pdf } })
  const d = await open()
  fireEvent.click(within(d).getByRole('button', { name: /^2 als PDF speichern/ }))
  await waitFor(() => expect(pdf.end).toHaveBeenCalled())
  const { mode, names } = pdf.begin.mock.calls[0]?.[0] as { mode?: string; names: string[] }
  expect(mode).toBe('folder')
  expect(names.map((n) => n.replace(/^\d{4}-\d\d-\d\d_/, ''))).toEqual(['Brief_EG_Anna.pdf', 'Brief_OG_Bernd.pdf'])
  expect(sheets.map((s) => [s.includes('Hallo Anna'), s.includes('Hallo Bernd')])).toEqual([[true, false], [false, true]])
})

test('#1227 andere Auswahl: nach Druck und Ablage schließt das Fenster ohne Rückfrage, vorher nicht', async () => {
  const d = await open()
  fireEvent.click(within(d).getByRole('checkbox', { name: /^Bernd/ }))
  fireEvent.click(await within(d).findByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  window.dispatchEvent(new Event('afterprint'))
  await waitFor(() => expect((within(d).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(within(d).getAllByRole('button', { name: 'Schließen' })[0] as HTMLElement)
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  fireEvent.click(within(d).getByRole('checkbox', { name: /^Garage|Anna, Garage/ }))
  fireEvent.click(within(d).getAllByRole('button', { name: 'Schließen' })[0] as HTMLElement)
  await screen.findByRole('alertdialog')
  expect(onClose).toHaveBeenCalledTimes(1)
})
