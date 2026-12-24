// @vitest-environment jsdom
// Belege aus Paperless-ngx (#1246): verbinden, Schlagwort wählen, holen; jeder Zustand mit dem Satz, der weiterhilft.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { DocumentArchiveView } from '../../../shared/types.ts'
import type { ConnectedArchive } from '../documentArchiveView'
import { UIProvider } from './feedback'
import DocumentArchiveCard from './DocumentArchiveCard'
import { ReceiptItem } from './ReceiptParts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const connected: ConnectedArchive = {
  connected: true, url: 'http://192.168.1.20:8000', keyHint: '…abcd', unencrypted: false,
  tagId: 1, tagName: 'Mietfuchs', doneTagId: null, doneTagName: '', autoFetch: false, removed: 0, refused: [], running: null, last: null,
}
const TAGS = [{ id: 1, name: 'Mietfuchs' }, { id: 2, name: 'übernommen' }]

function setup(start: DocumentArchiveView, answer: (key: string, body: unknown) => [number, unknown] | undefined = () => undefined) {
  const calls: { key: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`
    const body: unknown = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ key, body })
    const [status, json] = answer(key, body) ?? (key === 'GET /api/document-archive' ? [200, start] : key === 'GET /api/document-archive/tags' ? [200, TAGS] : [500, { error: `unerwartet: ${key}` }])
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } })
  })
  render(<UIProvider><DocumentArchiveCard /></UIProvider>)
  return calls
}

test('ohne Verbindung: Adresse und Schlüssel; der Grund der Ablehnung steht da, die Eingabe bleibt', async () => {
  let ok = false
  const calls = setup({ connected: false }, (key) => key.startsWith('PUT') ? (ok ? [200, { ...connected, tagId: null, tagName: '' }] : [502, { error: 'Paperless-ngx kennt diesen Schlüssel nicht.' }]) : undefined)
  // Ohne Paperless-ngx soll niemand Felder sehen, die nach einer Eingabe verlangen (S6)
  fireEvent.click(await screen.findByRole('button', { name: 'Verbinden …' }))
  const url = await screen.findByLabelText<HTMLInputElement>('Adresse von Paperless-ngx')
  fireEvent.change(url, { target: { value: 'http://192.168.1.20:8000' } })
  fireEvent.change(screen.getByLabelText('Schlüssel'), { target: { value: 'geheim' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verbinden' }))
  expect(await screen.findByText(/kennt diesen Schlüssel nicht/)).toBeTruthy()
  expect(url.value).toBe('http://192.168.1.20:8000')
  ok = true
  fireEvent.click(screen.getByRole('button', { name: 'Verbinden' }))
  // Verbunden, aber noch ohne Schlagwort: „Jetzt holen“ ist gesperrt und sagt, warum
  const now = await screen.findByRole<HTMLButtonElement>('button', { name: 'Jetzt holen' })
  expect(now.disabled).toBe(true)
  expect(screen.getByText('Wählen Sie zuerst ein Schlagwort und speichern Sie es.')).toBeTruthy()
  expect(calls.find((c) => c.key.startsWith('PUT'))).toEqual({ key: 'PUT /api/document-archive/connection', body: { url: 'http://192.168.1.20:8000', token: 'geheim' } })
})

test('Schlagwort und regelmäßiges Holen gelten erst mit „Speichern“', async () => {
  const calls = setup({ ...connected, tagId: null, tagName: '' }, (key) => key.startsWith('PUT') ? [200, { ...connected, doneTagId: 2, doneTagName: 'übernommen', autoFetch: true }] : undefined)
  await screen.findAllByRole('option', { name: 'übernommen' })
  fireEvent.change(screen.getByLabelText('Dokumente mit diesem Schlagwort holen'), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText('Geholtes dort markieren mit'), { target: { value: '2' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /Regelmäßig holen/ }))
  expect(calls.some((c) => c.key.startsWith('PUT'))).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: /^Speichern/ }))
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Jetzt holen' }).disabled).toBe(false))
  expect(calls.find((c) => c.key.startsWith('PUT'))?.body).toEqual({ tagId: 1, doneTagId: 2, autoFetch: true })
})

test('Paperless-ngx aus: das regelmäßige Holen lässt sich abschalten; Abgelehntes steht da, auch ohne letzten Lauf', async () => {
  const calls = setup({ ...connected, autoFetch: true, doneTagId: 2, doneTagName: 'übernommen', refused: [{ title: 'Auszug März', reason: 'Das ist ein Kontoauszug.' }] },
    (key) => key.endsWith('/tags') ? [502, { error: 'aus' }] : key.startsWith('PUT') ? [200, connected] : undefined)
  expect(await screen.findByText('Auszug März: Das ist ein Kontoauszug.')).toBeTruthy()
  await screen.findByText(/Nicht geladen/)
  fireEvent.click(screen.getByRole('checkbox', { name: /Regelmäßig holen/ }))
  fireEvent.click(screen.getByRole('button', { name: /^Speichern/ }))
  await waitFor(() => expect(calls.find((c) => c.key.startsWith('PUT'))?.body).toEqual({ tagId: 1, doneTagId: 2, autoFetch: false }))
})

test('kein Schlagwort zu sehen: beide möglichen Gründe', async () => {
  setup({ ...connected, tagId: null, tagName: '' }, (key) => key.endsWith('/tags') ? [200, []] : undefined)
  expect((await screen.findByText(/sieht in Paperless-ngx kein Schlagwort/)).textContent).toMatch(/Legen Sie .* an .*gehört es einem anderen Benutzer/)
})

test('viele Belege: erst nach Rückfrage', async () => {
  const calls = setup(connected, (key) => key.includes('/waiting') ? [200, { count: 240 }] : key.startsWith('POST') ? [200, { ...connected, running: { auto: false, done: 3, total: 240 } }] : undefined)
  fireEvent.click(await screen.findByRole('button', { name: 'Jetzt holen' }))
  const question = await screen.findByRole('alertdialog')
  expect(question.textContent).toContain('warten 240 Dokumente')
  fireEvent.click(within(question).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false)
  fireEvent.click(await screen.findByRole('button', { name: 'Jetzt holen' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '240 Belege holen' }))
  expect(await screen.findByText('Mietfuchs holt Belege: 3 von 240 …')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeTruthy()
  // Während es läuft, ist nichts gesperrt, also auch kein Satz dazu
  fireEvent.click(screen.getByRole('checkbox', { name: /Regelmäßig holen/ }))
  expect(screen.queryByText('Erst speichern oder verwerfen.')).toBeNull()
})

test('Paperless-ngx nicht erreichbar: die Karte sagt es, trennen geht trotzdem', async () => {
  setup({ ...connected, last: { at: '2026-12-24T08:00:00.000Z', auto: true, taken: 0, stuck: 0, matched: 0, deleted: 0, refused: [], notes: [], cancelled: false, error: 'Paperless-ngx ist nicht erreichbar.' } },
    (key) => key.endsWith('/tags') ? [502, { error: 'Paperless-ngx ist nicht erreichbar.' }] : key.startsWith('DELETE') ? [200, { connected: false }] : undefined)
  expect((await screen.findAllByText(/ist nicht erreichbar/)).length).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole('button', { name: 'Verbindung trennen …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Trennen' }))
  expect(await screen.findByRole('button', { name: 'Verbinden …' })).toBeTruthy()
  expect(screen.queryByLabelText('Schlüssel')).toBeNull()
})

test('die Herkunft am Beleg: geholt nur der Link, von Hand hochgeladen mit dem Titel dort', () => {
  const card = (file: string, matched: boolean) => ({
    upload: { file, originalName: file, mimeType: 'application/pdf', size: 1000, uploadedAt: '2026-12-24T08:00:00.000Z', archive: { title: 'Abwasser 2025', url: 'http://192.168.1.20:8000/documents/7', matched } },
    items: [], vendor: null, amountCents: 0, propertyIds: [], years: [],
  })
  const thumb = async () => null as never
  render(<UIProvider><ul>{[card('a.pdf', false), card('b.pdf', true)].map((c) => <ReceiptItem key={c.upload.file} card={c as never} renderThumb={thumb} jumped={false} />)}</ul></UIProvider>)
  const link = screen.getByRole('link', { name: 'Aus Paperless-ngx: Abwasser 2025' })
  expect([link.textContent, link.getAttribute('href')]).toEqual(['Aus Paperless-ngx', 'http://192.168.1.20:8000/documents/7'])
  expect(screen.getByText(/^Auch in Paperless-ngx:/).textContent).toBe('Auch in Paperless-ngx: Abwasser 2025')
})
