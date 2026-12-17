// @vitest-environment jsdom
// Zählerstände zu einem Stichtag (#1004): ein Fenster mit allen Zählern des Objekts und einem Datum; gespeichert wird in
// einem Aufruf, danach steht die Bestätigung mit „Rückgängig …“ für genau diesen Lauf.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Meter, Reading, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Zaehler from './Zaehler'

const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const METERS: Meter[] = [
  { id: 'm1', propertyId: 'objekt-1', name: 'Hauptzähler', unitId: null, type: 'kaltwasser', unit: 'm³' },
  { id: 'm2', propertyId: 'objekt-1', name: 'Wasser EG', unitId: 'u1', type: 'kaltwasser', unit: 'm³' },
]
let readings: Reading[]
let posted: { url: string; body: unknown }[]

beforeEach(() => {
  posted = []
  readings = [{ id: 'r0', meterId: 'm1', date: '2024-12-31', value: 100 } as Reading]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if ((init?.method ?? 'GET') !== 'GET') {
      posted.push({ url, body: JSON.parse(String(init?.body ?? '{}')) })
      if (url.startsWith('/api/readings/on-date')) return json({ ok: true, written: 2, sentence: '2 Zählerstände zum 31.12.2025 erfasst.', groupId: 7 })
      return json({})
    }
    const path = url.split('?')[0]
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === '/api/meters') return json(METERS)
    if (path === '/api/readings') return json(readings)
    return json([])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function openDrawer() {
  render(
    <UIProvider>
      <PeriodProvider>
        <PropertyProvider>
          <Zaehler units={UNITS} />
        </PropertyProvider>
      </PeriodProvider>
    </UIProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Stände zu einem Stichtag erfassen' }))
  return screen.findByRole('dialog', { name: /Stände zu einem Stichtag/ })
}

test('Stichtag: alle Zähler in einer Tabelle, ein Aufruf, danach „Rückgängig …“', async () => {
  const dialog = await openDrawer()
  fireEvent.change(within(dialog).getByLabelText(/^Datum der Ablesung/), { target: { value: '2025-12-31' } })
  // Der letzte Stand steht als Anhalt neben dem Feld.
  expect(within(dialog).getByText(/zuletzt 100 m³ am 31\.12\.2024/)).toBeTruthy()
  fireEvent.change(within(dialog).getByLabelText(/^Stand Hauptzähler/), { target: { value: '150' } })
  fireEvent.change(within(dialog).getByLabelText(/^Stand Wasser EG/), { target: { value: '12,5' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(posted).toHaveLength(1))
  expect(posted[0].url).toMatch(/^\/api\/readings\/on-date\?property=objekt-1/)
  expect(posted[0].body).toEqual({ date: '2025-12-31', readings: [{ meterId: 'm1', value: 150 }, { meterId: 'm2', value: 12.5 }] })
  const done = await screen.findByText(/2 Zählerstände zum 31\.12\.2025 angelegt\./)
  expect(within(done.closest('[role="status"]') as HTMLElement).getByRole('button', { name: 'Rückgängig …' })).toBeTruthy()
})

test('Stichtag: ein Stand unter dem vorigen fragt erst, „Abbrechen“ schickt nichts', async () => {
  const dialog = await openDrawer()
  fireEvent.change(within(dialog).getByLabelText(/^Datum der Ablesung/), { target: { value: '2025-12-31' } })
  fireEvent.change(within(dialog).getByLabelText(/^Stand Hauptzähler/), { target: { value: '90' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  const question = await screen.findByRole('alertdialog', { name: 'Zählerstände trotzdem anlegen?' })
  expect(within(question).getByText(/Hauptzähler: Der Stand 90 m³ liegt unter/)).toBeTruthy()
  fireEvent.click(within(question).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(posted).toHaveLength(0)
})

test('Stichtag: ohne Stand eine Meldung, nichts gesendet', async () => {
  const dialog = await openDrawer()
  fireEvent.change(within(dialog).getByLabelText(/^Datum der Ablesung/), { target: { value: '2025-12-31' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  expect(await within(dialog).findAllByText('Bitte tragen Sie mindestens einen Zählerstand ein.')).not.toHaveLength(0)
  expect(posted).toHaveLength(0)
})

// Durchsicht K5: Ein Feld eintippen und wieder leeren ist keine Änderung; „Abbrechen“ schließt ohne Rückfrage.
test('Stichtag: getippt und wieder geleert gilt nicht als geändert', async () => {
  const dialog = await openDrawer()
  const field = within(dialog).getByLabelText(/^Stand Hauptzähler/)
  fireEvent.change(field, { target: { value: '150' } })
  fireEvent.change(field, { target: { value: '' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: /Stände zu einem Stichtag/ })).toBeNull())
  expect(screen.queryByText('Änderungen verwerfen?')).toBeNull()
})
