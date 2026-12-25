// @vitest-environment jsdom
// Zählerstände im Eingang (#149): gelesen wie jede Menge, „1.234“ ist 1234. Und der
// Wert des Modells wird so ins Feld geschrieben, dass er danach wieder derselbe ist: 1,234 m³ darf
// nicht als „1.234“ dastehen und als 1234 gespeichert werden.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Meter, MeterReadingExtraction, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import Belege from './Belege'
import { uploadAnswer } from '../testing/storedUpload'

const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const METERS: Meter[] = [{ id: 'm1', propertyId: 'objekt-1', name: 'Wasser EG', unitId: 'u1', type: 'kaltwasser', unit: 'm³', meterNumber: '4711' }]

let reading: MeterReadingExtraction
let posted: Record<string, unknown>[]
let metersServed: boolean
let meters: Meter[]

beforeEach(() => {
  posted = []
  metersServed = false
  meters = METERS
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/upload') return uploadAnswer(init)
    const method = init?.method ?? 'GET'
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url === '/api/intake') return json({ file: 'foto.jpg', kind: 'zaehler', reading })
    if (method === 'POST' && url.startsWith('/api/readings')) posted.push(JSON.parse(String(init?.body)))
    const path = url.split('?')[0]
    if (method === 'GET' && path === '/api/meters') {
      metersServed = true
      return json(meters)
    }
    return json(method === 'GET' ? [] : { ok: true })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function evaluate() {
  const { container } = render(
    <PeriodProvider>
      <PropertyProvider>
        <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} />
      </PropertyProvider>
    </PeriodProvider>,
  )
  const input = await waitFor(() => {
    const found = container.querySelector('input[type="file"][multiple]')
    if (!(found instanceof HTMLInputElement)) throw new Error('das Dateifeld ist noch nicht da')
    return found
  })
  // Die Zähler müssen da sein, bevor ausgewertet wird, sonst gibt es keine Zuordnung.
  await waitFor(() => expect(metersServed).toBe(true), { timeout: 5000 })
  await new Promise((resolve) => setTimeout(resolve, 20))
  fireEvent.change(input, { target: { files: [new File(['JPEG'], 'foto.jpg', { type: 'image/jpeg' })] } })
  await screen.findByRole('button', { name: /Ablesung übernehmen/ }, { timeout: 5000 })
}

const valueField = () => screen.getByLabelText(/^Stand/) as HTMLInputElement

test('„1.234“ im Feld wird als 1234 übernommen', async () => {
  reading = { meterNumber: '4711', value: 1000, dateOnImage: '2025-12-31' }
  await evaluate()
  fireEvent.change(valueField(), { target: { value: '1.234' } })
  fireEvent.click(screen.getByRole('button', { name: /Ablesung übernehmen/ }))
  await waitFor(() => expect(posted).toHaveLength(1))
  expect(posted[0]).toMatchObject({ meterId: 'm1', value: 1234 })
})

test('der Wert des Modells steht in deutscher Schreibweise da und bleibt derselbe', async () => {
  reading = { meterNumber: '4711', value: 1.234, dateOnImage: '2025-12-31' }
  await evaluate()
  expect(valueField().value).toBe('1,234')
  fireEvent.click(screen.getByRole('button', { name: /Ablesung übernehmen/ }))
  await waitFor(() => expect(posted).toHaveLength(1))
  expect(posted[0]).toMatchObject({ value: 1.234 })
})

// Doppelklick-Sperre und ehrliches „übernommen“ (Durchsicht zu #170)
test('doppelt auf „Ablesung übernehmen“ legt die Ablesung einmal an', async () => {
  reading = { meterNumber: '4711', value: 1000, dateOnImage: '2025-12-31' }
  await evaluate()
  const button = screen.getByRole('button', { name: /Ablesung übernehmen/ })
  fireEvent.click(button)
  fireEvent.click(button)
  await screen.findByText('✓ übernommen', {}, { timeout: 5000 })
  expect(posted).toHaveLength(1)
})

test('doppelt auf „Alle grünen übernehmen“ legt die Ablesung einmal an', async () => {
  reading = { meterNumber: '4711', value: 1000, dateOnImage: '2025-12-31' }
  await evaluate()
  const button = await screen.findByRole('button', { name: /Alle grünen übernehmen/ })
  fireEvent.click(button)
  fireEvent.click(button)
  await screen.findByText('✓ übernommen', {}, { timeout: 5000 })
  expect(posted).toHaveLength(1)
})

test('was nicht gesendet wurde, steht nicht als übernommen da', async () => {
  reading = { meterNumber: '4711', value: 1000, dateOnImage: '2025-12-31' }
  await evaluate()
  // Zählerwechsel ohne Endstand des alten Zählers: Die Ablesung lässt sich so nicht anlegen.
  fireEvent.click(screen.getByLabelText(/Zählerwechsel/))
  fireEvent.click(screen.getByRole('button', { name: /Ablesung übernehmen/ }))
  expect(await screen.findByText(/Nicht übernommen/, {}, { timeout: 5000 })).toBeTruthy()
  expect(posted).toHaveLength(0)
  expect(screen.queryByText('✓ übernommen')).toBeNull()
})

// #1023: Vom Foto liest die KI einen Stand. Der zweite ist Pflicht, und hinaus geht die Summe mit dem Teil NT.
test('Zähler mit zwei Tarifen: erst mit Stand NT lässt sich die Ablesung übernehmen', async () => {
  meters = [{ id: 'm1', propertyId: 'objekt-1', name: 'Strom EG', unitId: 'u1', type: 'strom', unit: 'kWh', meterNumber: '4711', twoTariffs: true }]
  reading = { meterNumber: '4711', value: 1400, dateOnImage: '2025-12-31' }
  await evaluate()
  const adopt = () => screen.getByRole<HTMLButtonElement>('button', { name: /Ablesung übernehmen/ })
  expect(screen.getByLabelText<HTMLInputElement>('Stand HT').value).toBe('1400')
  expect(adopt().disabled).toBe(true)
  expect(screen.getByText(/Stand HT und Stand NT eintragen/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Stand NT'), { target: { value: '700,5' } })
  await waitFor(() => expect(adopt().disabled).toBe(false))
  fireEvent.click(adopt())
  await waitFor(() => expect(posted).toEqual([{ meterId: 'm1', date: '2025-12-31', value: 2100.5, lowValue: 700.5 }]))
})
