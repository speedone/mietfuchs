// @vitest-environment jsdom
// Karte „Zugänge für andere Programme“ (#1244)
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { AccessKeyInfo, AccessKeyList } from '../../../shared/accessKeys.ts'
import { EMPTY_TEXT } from '../accessKeysView'
import AccessKeysCard from './AccessKeysCard'
import { UIProvider } from './feedback'
import { PropertyProvider } from '../property'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const entry = (over: Partial<AccessKeyInfo> = {}): AccessKeyInfo => ({ id: 'k1', name: 'Tabelle', kind: 'program', permissions: ['read'], properties: 'all', expiresOn: null, expired: false, createdAt: '2026-12-01T10:00:00.000Z', lastUsedAt: null, ...over })
const KEY = 'mietfuchs_GEHEIM'

function setup({ keys = [], problem = null, createRefusal = null, fail = {}, version = '0.30.0' }: Partial<AccessKeyList> & { version?: string | null; fail?: Record<string, { status: number; error: string }> } = {}) {
  const calls: { url: string; method: string; body: any }[] = []
  let stored = [...keys]
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, method, body })
    const f = fail[`${method} ${url}`]
    if (f) return json({ error: f.error }, f.status)
    if (url === '/api/properties') return json([{ id: 'a', name: 'Lindenweg 12' }, { id: 'b', name: 'Birkenhof 3' }])
    if (url === '/api/access-keys' && method === 'POST') {
      const created = entry({ id: 'neu', ...body })
      stored = [...stored, created]
      return json({ key: KEY, entry: created }, 201)
    }
    if (url.startsWith('/api/units?')) return json([])
    if (url.startsWith('/api/meters?')) return json(url !== '/api/meters?property=a' ? [] : [{ id: 'zaehler-1', propertyId: 'a', name: 'Wasser', unitId: null, type: 'kaltwasser', unit: 'm³' }])
    if (method === 'DELETE') { stored = stored.filter((k) => !url.endsWith(k.id)); return json({ ok: true }) }
    return json({ keys: stored, problem, createRefusal })
  })
  render(<UIProvider><PropertyProvider><AccessKeysCard version={version} /></PropertyProvider></UIProvider>)
  return { calls }
}
const openDrawer = async () => {
  fireEvent.click(await screen.findByRole('button', { name: '+ Zugang anlegen' }))
  return screen.findByRole('dialog')
}

const kindOf = (drawer: HTMLElement) => within(drawer).getByLabelText(/^Wer benutzt den Zugang\?/) as HTMLSelectElement
const chooseKind = (drawer: HTMLElement, value: string) => fireEvent.change(kindOf(drawer), { target: { value } })

test('Leer: ein Satz und ein Knopf; anlegen zeigt den Schlüssel bis „Fertig“ und nie wieder', async () => {
  const { calls } = setup()
  expect(await screen.findByText(EMPTY_TEXT)).toBeTruthy()
  const drawer = await openDrawer()
  const boxes = within(drawer).getAllByRole('checkbox') as HTMLInputElement[]
  expect(boxes.map((b) => b.checked)).toEqual([true, false, false, false])
  fireEvent.change(within(drawer).getByRole('textbox', { name: /Name/ }), { target: { value: 'Tabelle' } })
  chooseKind(drawer, 'program')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  expect(await screen.findByText(KEY)).toBeTruthy()
  expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Tabelle', kind: 'program', permissions: ['read'], properties: 'all', expiresOn: null })
  await waitFor(() => expect(document.activeElement).toBe(document.querySelector('[data-new-key]')))
  fireEvent.click(screen.getByRole('button', { name: 'Fertig' }))
  expect(document.body.textContent).not.toContain(KEY)
  // Der Fokus fällt nicht auf die Seite zurück
  await waitFor(() => expect(document.activeElement).not.toBe(document.body))
  expect(screen.getByRole('button', { name: 'Widerrufen …: Tabelle' })).toBeTruthy()
})

test('Ein Zugang nur für Ablesungen: angelegt ohne Lesen, danach stehen die Kennungen der Zähler zum Kopieren da (#1247)', async () => {
  const { calls } = setup()
  const drawer = await openDrawer()
  fireEvent.change(within(drawer).getByRole('textbox', { name: /Name/ }), { target: { value: 'Hausautomation' } })
  chooseKind(drawer, 'program')
  fireEvent.click(within(drawer).getByRole('checkbox', { name: /^Daten lesen/ }))
  expect(within(drawer).queryByRole('checkbox', { name: /Bankdaten/ })).toBeNull()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  expect(within(drawer).getAllByText('Bitte wählen Sie, was der Zugang darf.').length).toBeGreaterThan(0)
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  fireEvent.click(within(drawer).getByRole('checkbox', { name: /^Ablesungen schreiben/ }))
  expect(drawer.textContent).toContain('nur über HTTPS')
  expect(drawer.textContent).toContain('Rechtsregeln und Lexikon')
  // Der abgelehnte erste Versuch läuft noch einen Takt
  await waitFor(() => expect((within(drawer).getByRole('button', { name: 'Anlegen' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  expect(await screen.findByText('Kennungen der Zähler')).toBeTruthy()
  expect(calls.find((c) => c.method === 'POST')?.body.permissions).toEqual(['writeReadings'])
  expect(await screen.findByText('zaehler-1')).toBeTruthy()
  expect(screen.getByRole('button', { name: /^Kennung kopieren: Wasser/, hidden: true })).toBeTruthy()
})

test('Scheitert das Neuladen nach dem Anlegen oder Widerrufen, stimmt die Liste trotzdem, und die Meldung sagt es', async () => {
  const fail: Record<string, { status: number; error: string }> = {}
  setup({ keys: [entry()], fail })
  await screen.findByRole('button', { name: 'Widerrufen …: Tabelle' })
  fail['GET /api/access-keys'] = { status: 500, error: 'kaputt' }
  const drawer = await openDrawer()
  fireEvent.change(within(drawer).getByRole('textbox', { name: /Name/ }), { target: { value: 'Neu' } })
  chooseKind(drawer, 'program')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  expect(await screen.findByRole('button', { name: 'Widerrufen …: Neu' })).toBeTruthy()
  expect(await screen.findByText(/Die Liste ließ sich nicht neu laden/)).toBeTruthy()
  expect(screen.getAllByRole('button', { name: /^Widerrufen …:/ }).map((b) => b.textContent)).toEqual(['Widerrufen …: Neu', 'Widerrufen …: Tabelle'])
  fireEvent.click(screen.getByRole('button', { name: 'Fertig' }))
  fireEvent.click(screen.getByRole('button', { name: 'Widerrufen …: Tabelle' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Widerrufen' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Widerrufen …: Tabelle' })).toBeNull())
  expect(screen.getByRole('button', { name: 'Widerrufen …: Neu' })).toBeTruthy()
  await waitFor(() => expect(document.activeElement).not.toBe(document.body))
})

test('Nur lesende Zugänge holen keine Zähler', async () => {
  const { calls } = setup({ keys: [entry()] })
  await screen.findByRole('button', { name: 'Widerrufen …: Tabelle' })
  expect(calls.some((c) => c.url.startsWith('/api/meters'))).toBe(false)
  expect(screen.queryByText('Kennungen der Zähler')).toBeNull()
})

test('Bei einer KI steht der Hinweis auf die Weitergabe, beim Programm nicht', async () => {
  setup()
  const drawer = await openDrawer()
  expect(drawer.textContent).not.toContain('an das Modell')
  expect(kindOf(drawer).value).toBe('')
  chooseKind(drawer, 'ai')
  expect(drawer.textContent).toContain('geht an das Modell, das Sie in dem KI-Programm gewählt haben')
})

const create = async (kind: string) => {
  const drawer = await openDrawer()
  fireEvent.change(within(drawer).getByRole('textbox', { name: /Name/ }), { target: { value: 'Neu' } })
  chooseKind(drawer, kind)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await screen.findByText(KEY)
}

test('Nach dem Anlegen für eine KI stehen Paket und Anleitung neben dem Schlüssel, in neuem Tab, bis „Fertig“', async () => {
  setup()
  await create('ai')
  const box = within(document.querySelector<HTMLElement>('[data-new-key]')!)
  const load = box.getByRole('link', { name: 'Paket für KI-Programme herunterladen' })
  // Dieselbe Fassung wie Mietfuchs; im selben Tab käme erst die Rückfrage wegen des Schlüssels
  expect(load.getAttribute('href')).toBe('https://github.com/speedone/mietfuchs/releases/download/v0.30.0/mietfuchs-ki.mcpb')
  expect(load.getAttribute('target')).toBe('_blank')
  expect(box.getByRole('link', { name: 'Anleitung: KI-Programm verbinden' }).getAttribute('href')).toContain('docs/ki-programm.md')
  fireEvent.click(screen.getByRole('button', { name: 'Fertig' }))
  expect(screen.queryByRole('link', { name: /KI-Programm/ })).toBeNull()
})

test('Beim Zugang für ein anderes Programm steht kein Paket', async () => {
  setup()
  await create('program')
  expect(screen.queryByRole('link', { name: /KI-Programm/ })).toBeNull()
})

test('Ohne Release mit Paket oder ohne bekannte Version bleibt nur die Anleitung, kein Link ins Leere', async () => {
  for (const version of ['0.29.0', null]) {
    setup({ version })
    await create('ai')
    expect(screen.queryByRole('link', { name: /herunterladen/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Anleitung: KI-Programm verbinden' })).toBeTruthy()
    cleanup()
  }
})

test('Fehlende Angaben stehen am Feld, die Ablehnung des Servers im Fenster', async () => {
  const { calls } = setup({ fail: { 'POST /api/access-keys': { status: 409, error: 'Einen Zugang mit diesem Namen gibt es schon.' } } })
  const drawer = await openDrawer()
  fireEvent.change(within(drawer).getByLabelText('Welche Objekte?'), { target: { value: 'some' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  expect(within(drawer).getByText('Name fehlt')).toBeTruthy()
  expect(within(drawer).getByText('Auswahl fehlt')).toBeTruthy()
  expect(within(drawer).getByText('Objekt fehlt')).toBeTruthy()
  chooseKind(drawer, 'program')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  fireEvent.change(within(drawer).getByRole('textbox', { name: /Name/ }), { target: { value: 'Tabelle' } })
  fireEvent.click(await within(drawer).findByRole('checkbox', { name: 'Birkenhof 3' }))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  expect(await within(drawer).findByText('Einen Zugang mit diesem Namen gibt es schon.')).toBeTruthy()
  expect(calls.find((c) => c.method === 'POST')?.body.properties).toEqual(['b'])
})

test('Widerrufen fragt nach', async () => {
  const { calls } = setup({ keys: [entry()] })
  fireEvent.click(await screen.findByRole('button', { name: 'Widerrufen …: Tabelle' }))
  const ask = await screen.findByRole('dialog', { name: /widerrufen/ }).catch(() => screen.findByRole('alertdialog'))
  expect(ask.textContent).toContain('sofort nichts mehr lesen')
  fireEvent.click(within(ask).getByRole('button', { name: 'Abbrechen' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Widerrufen …: Tabelle' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Widerrufen' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/access-keys/k1')).toBe(true))
  expect(await screen.findByText(EMPTY_TEXT)).toBeTruthy()
})

test('Wer nicht anlegen darf, sieht den Grund und keinen Knopf; eine kaputte Datei wird genannt', async () => {
  setup({ keys: [entry({ expired: true, expiresOn: '2026-12-02' })], problem: 'Die gespeicherten Zugänge sind beschädigt.', createRefusal: 'Zugänge legen Sie nur am Rechner an.' })
  expect(await screen.findByText('Zugänge legen Sie nur am Rechner an.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: '+ Zugang anlegen' })).toBeNull()
  expect(document.body.textContent).toContain('beschädigt')
  expect(screen.getByText('abgelaufen')).toBeTruthy()
  cleanup()
  setup({ problem: 'Die gespeicherten Zugänge sind beschädigt.' })
  expect(await screen.findByText('Die gespeicherten Zugänge sind beschädigt.')).toBeTruthy()
  expect(document.body.textContent).not.toContain(EMPTY_TEXT)
})

test('Lässt sich die Liste nicht laden, steht der Fehler da und kein leerer Zustand', async () => {
  setup({ fail: { 'GET /api/access-keys': { status: 500, error: 'kaputt' } } })
  await waitFor(() => expect(document.body.textContent).toContain('kaputt'))
  expect(document.body.textContent).not.toContain(EMPTY_TEXT)
})

test('Die Adresse steht über der Liste, solange es einen Zugang gibt; der neueste steht oben', async () => {
  setup({ keys: [entry(), entry({ id: 'k2', name: 'Neuer' })] })
  expect((await screen.findAllByRole('listitem')).map((li) => li.querySelector('strong')?.textContent)).toEqual(['Neuer', 'Tabelle'])
  expect(screen.getByText(`${window.location.origin}/api/v1`)).toBeTruthy()
  expect(document.body.textContent).toContain('solange Mietfuchs läuft')
})

test('Ein vergebener Name steht am Feld, ohne Anfrage', async () => {
  const { calls } = setup({ keys: [entry()] })
  const drawer = await openDrawer()
  chooseKind(drawer, 'program')
  fireEvent.change(within(drawer).getByRole('textbox', { name: /Name/ }), { target: { value: 'tabelle' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  expect(within(drawer).getByText('Name schon vergeben')).toBeTruthy()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
