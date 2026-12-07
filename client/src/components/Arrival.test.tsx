// @vitest-environment jsdom
// Ankunft nach dem Einspielen (Durchsicht S2): Hinweise des Servers, die über das Neuladen gereist sind, stehen in der
// Bestätigung und werden danach vergessen.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import Arrival from './Arrival'
import { keepArrivalNotes, peekArrivalNotes } from '../relocation'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

test('die Ankunft nach dem Backup nennt die mitgereisten Hinweise und vergisst sie danach', async () => {
  vi.stubGlobal('fetch', async () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }))
  keepArrivalNotes(['Das Konto „Mietkonto“ gilt nach dem Einspielen als Mischkonto.'])
  render(<UIProvider><PeriodProvider><PropertyProvider><Arrival arrival="backup" onClose={() => {}} /></PropertyProvider></PeriodProvider></UIProvider>)
  await screen.findByText('Ihr Backup ist eingespielt')
  await screen.findByText('Das Konto „Mietkonto“ gilt nach dem Einspielen als Mischkonto.')
  expect(peekArrivalNotes()).toEqual([])
})
