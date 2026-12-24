// @vitest-environment jsdom
// Die eigene Frage beim Verlassen (#1244): nur, solange nichts anderes offen ist
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import { UIProvider } from './components/feedback'
import { PropertyProvider, useLeaveQuestion, useOpenForm } from './property'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const LEAVE = { title: 'Schlüssel schon kopiert?', confirmLabel: 'Trotzdem weiter' }

test('Schlüssel offen: eigene Frage; dazu ein Formular oder nichts offen: die übliche', async () => {
  vi.stubGlobal('fetch', async () => new Response('[]', { headers: { 'content-type': 'application/json' } }))
  let ask: () => { title: string } | null = () => null
  function Probe({ shown, form }: { shown: boolean; form: boolean }) {
    useOpenForm(shown, LEAVE)
    useOpenForm(form)
    ask = useLeaveQuestion()
    return null
  }
  const page = (shown: boolean, form: boolean) => <UIProvider><PropertyProvider><Probe shown={shown} form={form} /></PropertyProvider></UIProvider>
  const { rerender } = render(page(true, false))
  await waitFor(() => expect(ask()?.title).toBe(LEAVE.title))
  rerender(page(true, true))
  expect(ask()).toBeNull()
  rerender(page(false, false))
  expect(ask()).toBeNull()
})
