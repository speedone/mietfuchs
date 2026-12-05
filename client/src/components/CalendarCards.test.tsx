// @vitest-environment jsdom
// Kalender (#801, PR 8): Abo einschalten zeigt die Adresse einmal, „Neue Adresse erzeugen …“ und „Abo ausschalten …“
// fragen zurück; die Datei ist ab Werk ohne Namen und für alle Objekte.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AccessContext, type AccessInfo } from '../access'
import { UIProvider } from './feedback'
import { CalendarFeedCard, CalendarFileCard } from './CalendarCards'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const info: AccessInfo = { mode: 'none', required: false, signedIn: false, window: false, device: false, reachable: 'local', envFixed: false, minLength: 15, runtime: 'node' }
const SECRET_PATH = `/api/calendar/${'b'.repeat(64)}.ics`

function setup(enabled: boolean) {
  const calls: { url: string; method: string }[] = []
  let on = enabled
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method })
    if (method === 'POST') on = true
    if (method === 'DELETE') on = false
    const body = method === 'POST' ? { enabled: true, path: SECRET_PATH } : { enabled: on }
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

test('Datei: ab Werk alle Objekte ohne Namen, die Wahl ändert nur den Link', () => {
  render(<UIProvider><CalendarFileCard propertyId="p1" multipleProperties /></UIProvider>)
  const link = () => screen.getByRole('link', { name: 'Kalenderdatei herunterladen' }).getAttribute('href')
  expect(link()).toBe('/api/calendar.ics')
  fireEvent.change(screen.getByLabelText('Welche Objekte?'), { target: { value: 'property' } })
  fireEvent.click(screen.getByLabelText('Namen der Mieter und Notizen aufnehmen'))
  expect(link()).toBe('/api/calendar.ics?property=p1&names=1')
  expect(screen.getByText(/kann die Datei an einen Dienst im Internet weitergeben/)).toBeTruthy()
})
