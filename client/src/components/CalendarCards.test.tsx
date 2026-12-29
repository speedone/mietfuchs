// @vitest-environment jsdom
// Kalender (#801, PR 8): Abo einschalten zeigt die Adresse einmal, „Neue Adresse erzeugen …“ und „Abo ausschalten …“
// fragen zurück; die Datei ist ab Werk ohne Namen und für alle Objekte.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AccessContext, type AccessInfo } from '../access'
import { UIProvider } from './feedback'
import { CalendarFeedCard, CalendarFileCard } from './CalendarCards'
import { FEED_TO_FILE_TEXT, FILE_TO_FEED_TEXT } from '../calendarView'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const info: AccessInfo = { mode: 'none', required: false, signedIn: false, window: false, device: false, reachable: 'local', envFixed: false, minLength: 15, runtime: 'node' }
const SECRET_PATH = `/api/calendar/${'b'.repeat(64)}.ics`

function setup(enabled: boolean, createRefusal?: string) {
  const calls: { url: string; method: string }[] = []
  let on = enabled
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method })
    if (method === 'POST') on = true
    if (method === 'DELETE') on = false
    const body = method === 'POST' ? { enabled: true, path: SECRET_PATH } : { enabled: on, createRefusal }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  render(<UIProvider><AccessContext.Provider value={{ info, reload: async () => {}, setupCode: '', clearSetupCode: () => {} }}><CalendarFeedCard /></AccessContext.Provider></UIProvider>)
  return calls
}

test('Abo einschalten zeigt die Adresse und den Satz zur Reichweite', async () => {
  const calls = setup(false)
  fireEvent.click(await screen.findByRole('button', { name: 'Abo einschalten' }))
  expect((await screen.findByText((_, el) => el?.tagName === 'CODE' && (el.textContent ?? '').endsWith(SECRET_PATH))).textContent).toContain(SECRET_PATH)
  expect(screen.getByRole('button', { name: 'Adresse kopieren' })).toBeTruthy()
  expect(screen.getByText(/Wer die Adresse kennt, sieht Ihre Termine/)).toBeTruthy()
  expect(screen.getByText(/nur auf diesem Rechner erreichbar/)).toBeTruthy()
  expect(calls.filter((c) => c.method === 'POST')).toEqual([{ url: '/api/calendar-feed', method: 'POST' }])
})

test('eingeschaltet ohne Adresse: erneuern und ausschalten nur nach Rückfrage', async () => {
  const calls = setup(true)
  fireEvent.click(await screen.findByRole('button', { name: 'Neue Adresse erzeugen …' }))
  const question = await screen.findByRole('alertdialog')
  expect(question.textContent).toContain('Die bisherige Adresse gilt danach nicht mehr')
  fireEvent.click(within(question).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(calls.some((c) => c.method === 'POST')).toBe(false)

  fireEvent.click(screen.getByRole('button', { name: 'Abo ausschalten …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Ausschalten' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
  expect(await screen.findByRole('button', { name: 'Abo einschalten' })).toBeTruthy()
})

test('gibt es hier keine neue Adresse, steht der Grund da statt der Knöpfe; ausschalten geht', async () => {
  setup(false, 'Unter diesem Namen nicht.')
  expect(await screen.findByText('Unter diesem Namen nicht.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Abo einschalten' })).toBeNull()
  cleanup()
  setup(true, 'Unter diesem Namen nicht.')
  expect(await screen.findByRole('button', { name: 'Abo ausschalten …' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Neue Adresse erzeugen …' })).toBeNull()
})

// Die Datei wird geholt, nicht über einen Link gespeichert (Durchsicht M1): Sonst landete eine Ablehnung als .ics.
function stubDownload(answer: { status: number; body: string; headers?: Record<string, string> }) {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    urls.push(url)
    return new Response(answer.body, { status: answer.status, headers: { 'content-type': answer.status === 200 ? 'text/calendar' : 'application/json', ...answer.headers } })
  })
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
  return urls
}

test('Datei: ab Werk alle Objekte ohne Namen, die Wahl ändert nur die Anfrage; „Nur …“ nennt das Objekt', async () => {
  const urls = stubDownload({ status: 200, body: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n' })
  render(<UIProvider><CalendarFileCard propertyId="p1" propertyName="Lindenstraße 5" multipleProperties /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Kalenderdatei herunterladen' }))
  await waitFor(() => expect(urls).toEqual(['/api/calendar.ics']))
  expect(screen.getByRole('option', { name: 'Nur „Lindenstraße 5“' })).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Welche Objekte?'), { target: { value: 'property' } })
  fireEvent.click(screen.getByLabelText('Namen der Mieter und Notizen aufnehmen'))
  fireEvent.click(screen.getByRole('button', { name: 'Kalenderdatei herunterladen' }))
  await waitFor(() => expect(urls.at(-1)).toBe('/api/calendar.ics?property=p1&names=1'))
  expect(screen.getByText(/kann die Datei an einen Dienst im Internet weitergeben/)).toBeTruthy()
})

test('Datei: eine Ablehnung steht als Satz da, ein ausgelassenes Objekt wird genannt', async () => {
  stubDownload({ status: 409, body: JSON.stringify({ error: 'Die Termine von „Kaputtweg 1“ lassen sich gerade nicht berechnen.' }) })
  render(<UIProvider><CalendarFileCard propertyId="p1" propertyName="Kaputtweg 1" multipleProperties={false} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Kalenderdatei herunterladen' }))
  expect((await screen.findAllByText(/lassen sich gerade nicht berechnen/)).length).toBeGreaterThan(0)
  cleanup()
  stubDownload({ status: 200, body: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', headers: { 'x-mietfuchs-skipped': encodeURIComponent(JSON.stringify(['Kaputtweg 1'])) } })
  render(<UIProvider><CalendarFileCard propertyId="p1" propertyName="Heilweg 2" multipleProperties /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Kalenderdatei herunterladen' }))
  expect((await screen.findAllByText(/„Kaputtweg 1“ fehlt in der Datei/)).length).toBeGreaterThan(0)
})

// #999: Datei und Abo stehen auf verschiedenen Seiten; jede Karte nennt den anderen Weg sichtbar, nicht nur hinter ⓘ.
test('Datei und Abo verweisen sichtbar aufeinander', async () => {
  render(<UIProvider><CalendarFileCard propertyId="p1" propertyName="Lindenstraße 5" multipleProperties={false} /></UIProvider>)
  expect(screen.getByText(FILE_TO_FEED_TEXT)).toBeTruthy()
  cleanup()
  setup(false)
  expect(await screen.findByText(FEED_TO_FILE_TEXT)).toBeTruthy()
})
