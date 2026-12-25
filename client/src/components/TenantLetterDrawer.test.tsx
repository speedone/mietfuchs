// @vitest-environment jsdom
// „Brief schreiben“ (#1226): Vorlage, Vorschau, Ablage vor dem Druck, Rückfrage beim Schließen, abgelegter Brief.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { FreeLetterContent, FreeLetterTemplate, StoredDocument } from '../../../shared/types.ts'
import type { Property, Settings, Tenancy, Unit } from '../types'
import DocumentList from './DocumentList'
import { UIProvider } from './feedback'
import TenantLetterDrawer from './TenantLetterDrawer'

vi.setConfig({ testTimeout: 20000 })
const TENANCY = { id: 't', unitId: 'u', tenantName: 'Erika Mustermann', start: '2020-01-01', end: null } as unknown as Tenancy
const UNITS = [{ id: 'u', propertyId: 'h', name: 'EG links' }] as unknown as Unit[]
const PROPERTY = { id: 'h', name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' } as unknown as Property
const SETTINGS = { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '', iban: '', paymentDeadlineDays: 30 } as unknown as Settings
const FILED = { id: 'd1', title: 'Brief: Klingel', date: '2026-11-01', kind: 'schreiben', generatedRef: 'schreiben:t:x#brief', tenancyId: 't', propertyId: 'h', file: null, text: null, createdAt: '2026-11-01', subjectLabel: 'Mietverhältnis' } as unknown as StoredDocument
const CONTENT: FreeLetterContent = {
  head: { sender: 'Petra Vermieterin', senderAddress: '', returnLine: '', recipient: ['Erika Mustermann', 'Lindenweg 12'], info: [] },
  subject: 'Klingel', salutation: 'Guten Tag Erika Mustermann,', body: 'die Klingel geht wieder.', greeting: 'Viele Grüße', signature: 'Petra Vermieterin',
}
let templates: FreeLetterTemplate[]
let calls: { method: string; url: string; body: unknown }[]
let refuse: boolean
let filedTexts: unknown
let filedBefore: boolean
const print = vi.fn()
beforeEach(() => {
  templates = [{ id: 'v1', audience: 'tenant', name: 'Schornsteinfeger', subject: 'Schornsteinfeger', salutation: '{Anrede}', body: 'er kommt in {Wohnung}.', greeting: 'Viele Grüße' }]
  calls = []
  refuse = false
  filedTexts = { subject: 'Klingel', salutation: '{Anrede}', body: 'die Klingel in {Wohnung} geht wieder.', greeting: 'Viele Grüße' }
  filedBefore = false
  print.mockClear()
  vi.stubGlobal('print', print)
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (init?.method && init.method !== 'GET') {
      const body = init.body ? JSON.parse(String(init.body)) : null
      calls.push({ method: init.method, url, body })
      if (refuse) return reply({ error: 'Der Speicher ist voll.' }, 507)
      if (url === '/api/letter-templates') { const row = { id: 'v2', ...body }; templates = [...templates, row]; return reply(row, 201) }
      if (filedBefore && !body.same) return reply({ error: 'Ein Brief mit diesem Betreff liegt schon da.', question: 'sameLetter' }, 409)
      return reply({ documents: ['d2'] }, 201)
    }
    if (url === '/api/letter-templates') return reply(templates)
    if (url.endsWith('/letter')) return reply({ ...CONTENT, texts: filedTexts })
    if (url === '/api/letters/tenant-names') return reply(['Erika Mustermann', 'Anna Becker'])
    if (url === '/api/letters?tenancy=t') return reply([FILED])
    return reply(url.startsWith('/api/letter-design') ? { global: { logo: null, paper: null }, own: null } : {})
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.className = '' })

const onClose = vi.fn()
const open = async (units = UNITS) => {
  onClose.mockClear()
  render(<UIProvider><TenantLetterDrawer tenancy={TENANCY} units={units} property={PROPERTY} settings={SETTINGS} onClose={onClose} /></UIProvider>)
  const dialog = await screen.findByRole('dialog')
  await waitFor(() => expect((within(dialog).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(false))
  return dialog
}
const field = (d: HTMLElement, name: string) => within(d).getByRole('textbox', { name: new RegExp(`^${name}`), hidden: true })
const type = (d: HTMLElement, name: string, value: string) => fireEvent.change(field(d, name), { target: { value } })
const preview = (d: HTMLElement) => within(d).getByRole('region', { name: 'Vorschau' }).textContent ?? ''

test('#1226 leerer Brief: Anschrift, Anrede und Gruß stehen schon da; ohne Betreff und Text wird nicht gedruckt', async () => {
  const d = await open()
  expect(preview(d)).toBe('VorschauErika MustermannLindenweg 1212345 MusterstadtGuten Tag Erika Mustermann,Mit freundlichen GrüßenPetra Vermieterin')
  expect(d.textContent).toContain('§ 568 Abs. 1 BGB')
  expect(d.textContent).toContain('Mietfuchs prüft den Inhalt Ihres Briefs nicht.')
  fireEvent.click(within(d).getByRole('button', { name: 'Drucken' }))
  expect((await within(d).findAllByText(/Bitte schreiben Sie einen Text/)).length).toBeGreaterThan(0)
  expect(calls).toEqual([])
  expect(print).not.toHaveBeenCalled()
})

test('#1226 Druck: erst in den Unterlagen abgelegt, dann gedruckt; scheitert die Ablage, druckt nichts', async () => {
  const d = await open()
  type(d, 'Betreff', 'Müll')
  type(d, 'Text', 'bitte trennen Sie in {Wohnung}.')
  refuse = true
  fireEvent.click(within(d).getByRole('button', { name: 'Drucken' }))
  await within(d).findByText(/Nicht abgelegt und nicht gedruckt: Der Speicher ist voll/)
  expect(document.querySelector('.rent-letter-print')).toBeNull()
  refuse = false
  fireEvent.click(within(d).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  expect(calls.at(-1)).toMatchObject({ url: '/api/letters', body: { letters: [{ tenancyId: 't', content: { subject: 'Müll', body: 'bitte trennen Sie in EG links.', head: { recipient: ['Erika Mustermann', 'Lindenweg 12', '12345 Musterstadt'] } } }] } })
  expect(document.querySelector('.rent-letter-print')?.textContent).toContain('bitte trennen Sie in EG links.')
})

test('#1226 ohne Haken wird nichts abgelegt', async () => {
  const d = await open()
  type(d, 'Betreff', 'Müll')
  type(d, 'Text', 'bitte trennen.')
  fireEvent.click(within(d).getByRole('checkbox', { name: /In den Unterlagen des Mieters ablegen/ }))
  fireEvent.click(within(d).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  expect(calls).toEqual([])
})

test('#1226 Vorlage wählen, als neue speichern; ein eigener Text geht nicht ungefragt verloren', async () => {
  const d = await open()
  const from = within(d).getByRole('combobox', { name: /Womit beginnen/ })
  fireEvent.change(from, { target: { value: 't:v1' } })
  await waitFor(() => expect(preview(d)).toContain('er kommt in EG links.'))
  type(d, 'Text', 'er kommt am Montag in {Wohnung}.')
  type(d, 'Name der Vorlage', 'Montag')
  fireEvent.click(within(d).getByRole('button', { name: 'Als neue Vorlage speichern', hidden: true }))
  await waitFor(() => expect((from as HTMLSelectElement).value).toBe('t:v2'))
  expect(calls[0]).toMatchObject({ method: 'POST', body: { audience: 'tenant', name: 'Montag', body: 'er kommt am Montag in {Wohnung}.' } })
  type(d, 'Text', 'ganz anders')
  fireEvent.change(from, { target: { value: '' } })
  const ask = await screen.findByRole('alertdialog')
  fireEvent.click(within(ask).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect((field(d, 'Text') as HTMLTextAreaElement).value).toBe('ganz anders')
})

test('#1226 ein abgelegter Brief ist Ausgangstext; geändert fragt das Schließen nach', async () => {
  const d = await open()
  const from = within(d).getByRole('combobox', { name: /Womit beginnen/ })
  await within(d).findByRole('option', { name: '01.11.2026: Brief: Klingel' })
  fireEvent.change(from, { target: { value: 'd:d1' } })
  await waitFor(() => expect(preview(d)).toContain('die Klingel in EG links geht wieder.'))
  type(d, 'Text', 'die Klingel ist wieder kaputt.')
  fireEvent.click(within(d).getAllByRole('button', { name: 'Schließen' })[0] as HTMLElement)
  await screen.findByRole('alertdialog')
  expect(onClose).not.toHaveBeenCalled()
})

test('#1226 in den Dokumenten öffnet „Brief öffnen“ den Brief, wie er gedruckt wurde', async () => {
  render(<UIProvider><DocumentList docs={[FILED]} today="2026-12-24" propertyId="h" subjects={[]} onChanged={() => {}} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Brief öffnen: Brief: Klingel' }))
  const d = await screen.findByRole('dialog')
  await within(d).findByText('die Klingel geht wieder.')
  const button = within(d).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled).toBe(false))
  fireEvent.click(button)
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
})

const chooseFiled = async (d: HTMLElement) => {
  await within(d).findByRole('option', { name: /Klingel/ })
  fireEvent.change(within(d).getByRole('combobox', { name: /Womit beginnen/ }), { target: { value: 'd:d1' } })
}

test('#1226 eine Vorlage aus einem abgelegten Brief behält die Platzhalter und nennt keinen Mieter', async () => {
  const d = await open()
  await chooseFiled(d)
  await waitFor(() => expect((field(d, 'Betreff') as HTMLInputElement).value).toBe('Klingel'))
  type(d, 'Name der Vorlage', 'Klingel')
  fireEvent.click(within(d).getByRole('button', { name: 'Als neue Vorlage speichern', hidden: true }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]?.body).toMatchObject({ salutation: '{Anrede}', body: 'die Klingel in {Wohnung} geht wieder.' })
  expect(JSON.stringify(calls[0]?.body)).not.toContain('Mustermann')
})

test('#1226 fehlt der Text mit Platzhaltern, beginnt aus dem abgelegten Brief nichts', async () => {
  filedTexts = null
  const d = await open()
  await chooseFiled(d)
  await within(d).findByText(/fehlt der Text mit Platzhaltern/)
  expect((field(d, 'Text') as HTMLTextAreaElement).value).toBe('')
})

test('#1226 steht der Name eines anderen Mieters im Text, warnt das Fenster; als Vorlage auch bei dem des Empfängers', async () => {
  const d = await open()
  type(d, 'Text', 'liebe Frau Mustermann, die Klingel geht.')
  await waitFor(() => expect(d.textContent).toContain('In der Vorlage stünde er in jedem Brief'))
  expect(d.textContent).not.toContain('Name eines Mieters im Brief')
  type(d, 'Text', 'liebe Frau Becker, die Klingel geht.')
  expect(d.textContent).toContain('Im Text steht „Becker“. So heißt ein Mieter, aber nicht der Empfänger.')
})

test('#1226 Korrektur am selben Tag: ersetzen, dazulegen oder abbrechen; nach Druck und Ablage schließt das Fenster ohne Rückfrage', async () => {
  filedBefore = true
  const d = await open()
  type(d, 'Betreff', 'Müll')
  type(d, 'Text', 'bitte trennen.')
  for (const [answer, same] of [['Abbrechen', undefined], ['Zusätzlich ablegen', 'add'], ['Ersetzen', 'replace']] as const) {
    calls = []
    print.mockClear()
    fireEvent.click(within(d).getByRole('button', { name: 'Drucken' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: answer }))
    if (same === undefined) {
      await waitFor(() => expect((within(d).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(false))
      expect(print).not.toHaveBeenCalled()
      continue
    }
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
    expect(calls.map((c) => (c.body as { same?: string }).same)).toEqual([undefined, same])
    expect(calls[1]?.body).toMatchObject({ texts: { salutation: '{Anrede}' } })
    // Aufgeräumt wird bei der nächsten Bedienung (printJob.ts)
    window.dispatchEvent(new Event('afterprint'))
    fireEvent.pointerDown(document.body)
    await waitFor(() => expect((within(d).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(false))
  }
  fireEvent.click(within(d).getAllByRole('button', { name: 'Schließen' })[0] as HTMLElement)
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

test('#1226 trägt die Wohnung den Namen eines anderen Mieters, warnt das Fenster, sobald {Wohnung} im Text steht', async () => {
  const d = await open([{ id: 'u', propertyId: 'h', name: 'EG Becker' }] as unknown as Unit[])
  type(d, 'Text', 'die Klingel geht.')
  expect(d.textContent).not.toContain('Name eines Mieters im Brief')
  type(d, 'Text', 'die Klingel in {Wohnung} geht.')
  await waitFor(() => expect(d.textContent).toContain('{Wohnung} setzt „EG Becker“ ein'))
})

test('#1309 „Vorlagen verwalten“ führt zur Liste in den Einstellungen', async () => {
  const manage = vi.fn()
  render(<UIProvider><TenantLetterDrawer tenancy={TENANCY} units={UNITS} property={PROPERTY} settings={SETTINGS} onManageTemplates={manage} onClose={() => {}} /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: /Vorlagen verwalten/ }))
  expect(manage).toHaveBeenCalledTimes(1)
})
