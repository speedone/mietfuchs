// @vitest-environment jsdom
// #758 c): Der Satz zum Netzfehler steht an einer Stelle und verschwindet, sobald Mietfuchs wieder antwortet. Vorher stand er im
// Seitenfenster (Formular) und zugleich als Mitteilung da und blieb im Formular stehen, auch nachdem Speichern wieder ging.
import { afterEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { appFetch, OFFLINE_TEXT } from './access'
import { errorText } from './api'
import { ErrorSummary, useFormError } from './components/ErrorSummary'
import { UIProvider, useToast } from './components/feedback'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function Maske({ withToast = true }: { withToast?: boolean }) {
  const errors = useFormError()
  const toast = useToast()
  const save = async () => {
    try {
      await appFetch('/api/units', { method: 'POST' })
      errors.clear()
    } catch (e) {
      // So fangen es die Seiten: der Satz im Formular und, wo es keins gibt, als Mitteilung
      if (withToast) toast(errorText(e), 'error')
      errors.show(errorText(e))
    }
  }
  return (
    <div>
      <ErrorSummary errors={errors} />
      <button type="button" onClick={() => void save()}>Speichern</button>
    </div>
  )
}

const count = () => document.body.textContent?.split(OFFLINE_TEXT).length ?? 1

test('der Netzfehler steht einmal da, auch wenn Formular und Mitteilung ihn melden', async () => {
  vi.stubGlobal('fetch', vi.fn(async (): Promise<Response> => { throw new TypeError('Failed to fetch') }))
  render(<UIProvider><Maske /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await screen.findAllByText(OFFLINE_TEXT)
  await waitFor(() => expect(count() - 1).toBe(1))
  // und bleibt es, auch nachdem die Mitteilung ausgelaufen wäre
  await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
  expect(count() - 1).toBe(1)
})

test('sobald Mietfuchs wieder antwortet, verschwindet der Satz im Formular von selbst', async () => {
  const fetchMock = vi.fn(async (): Promise<Response> => { throw new TypeError('Failed to fetch') })
  vi.stubGlobal('fetch', fetchMock)
  render(<UIProvider><Maske withToast={false} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await screen.findByText(OFFLINE_TEXT)
  // Irgendein Abruf kommt wieder durch (die Wiederverbindung der Schale oder ein Hintergrundabruf)
  fetchMock.mockImplementation(async () => new Response('[]', { status: 200 }))
  await act(async () => { await appFetch('/api/auth') })
  expect(screen.queryByText(OFFLINE_TEXT)).toBeNull()
})

test('ein anderer Fehler im Formular bleibt, wenn die Verbindung zurückkommt', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Der Name fehlt.' }), { status: 400, headers: { 'content-type': 'application/json' } })))
  function Anders() {
    const errors = useFormError()
    return <div><ErrorSummary errors={errors} /><button type="button" onClick={() => errors.show('Der Name fehlt.')}>Melden</button></div>
  }
  render(<UIProvider><Anders /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Melden' }))
  await act(async () => { await appFetch('/api/x') })
  expect(screen.getByText('Der Name fehlt.')).toBeTruthy()
})
