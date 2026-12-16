// @vitest-environment jsdom
// Die Karte „CO₂: Angaben zum Gebäude“ (Heizung PR 7): Die Auswahl zu § 9 zeigt den gespeicherten Wert,
// Speichern schickt die Angaben an die Anlage, die Frage zum Emissionshandel nur bei Fernwärme.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import Co2FactsCard from './Co2FactsCard'
import { OpenFormScope, hasOpenForm } from '../testing/openForm'
import { periodKey } from '../../../shared/period.ts'
import type { HeatingPeriodView } from '../types'
import { noInfoView } from '../testing/heatingView'

const view: HeatingPeriodView = {
  plantId: 'hp', period: periodKey('2025-05'), label: '2025/2026', from: '2025-05-01', to: '2026-04-30', short: false, closed: false,
  ...noInfoView(), hotWater: { dhwMethod: null, dhwUnmeasurable: null, dhwHeatKwh: null, totalHeatKwh: null, dhwVolumeM3: null, dhwTempC: null }, hotWaterBasis: { volumeFromMetersM3: null, volumeMissing: null, running: null, suppliedAreaM2: 0 }, co2: null, items: [], stock: null,
}
const SAVE = 'Speichern (Angaben zum Gebäude)'
const facts = { id: 'hp', energy: 'gas', method: 'manual', nonResidential: false, restriction: 'supply', districtEtsNew: false } as const

let sent: { url: string; method: string; body: Record<string, unknown> }[]
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push({ url, method: init?.method ?? 'GET', body: JSON.parse(String(init?.body ?? '{}')) })
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('Die Auswahl zu § 9 zeigt den gespeicherten Wert; Speichern schickt die Angaben an die Anlage', async () => {
  render(<Co2FactsCard plant={facts} view={view} servedAreaM2={600} onSaved={() => {}} />)
  const el = screen.getByLabelText('Beschränkungen (§ 9 CO2KostAufG)')
  if (!(el instanceof HTMLSelectElement)) throw new Error('keine Auswahl')
  expect(el.value).toBe('supply')
  expect(screen.queryByLabelText(/Emissionshandel/)).toBeNull()
  // Ohne Änderung gibt es kein „Speichern“ (eine Karte, ein Speichern, nur bei einer Änderung; #346 Schritt 7).
  expect(screen.queryByRole('button', { name: SAVE })).toBeNull()
  fireEvent.click(screen.getByLabelText('Das Gebäude dient überwiegend nicht dem Wohnen (§ 8 CO2KostAufG)'))
  fireEvent.click(screen.getByRole('button', { name: SAVE }))
  await waitFor(() => expect(sent).toEqual([{ url: '/api/heating-plants/hp', method: 'PUT', body: { nonResidential: true, restriction: 'supply', districtEtsNew: false } }]))
})

test('Fernwärme: die Frage zum ersten Anschluss nach dem Stichtag aus dem Register', () => {
  render(<Co2FactsCard plant={{ ...facts, energy: 'districtHeating' }} view={view} servedAreaM2={600} onSaved={() => {}} />)
  expect(screen.getByLabelText(/erstmals nach dem 01\.01\.2023 an ein Wärmenetz/)).toBeTruthy()
})

test('Bei freien Schlüsseln die Fläche der Einstufung; leer gilt die Wohnfläche der versorgten Wohnungen', async () => {
  render(<Co2FactsCard plant={facts} view={view} servedAreaM2={600} onSaved={() => {}} />)
  expect(screen.getByText(/Ohne Angabe: 600 m²/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Fläche der Einstufung (m²)'), { target: { value: '612,5' } })
  fireEvent.click(screen.getByRole('button', { name: SAVE }))
  // Nur die Fläche hat sich geändert: nur ihre Anfrage, mit demselben Rumpf wie vorher „Fläche speichern“.
  await waitFor(() => expect(sent).toEqual([{ url: '/api/heating-plants/hp/periods/2025-05/co2', method: 'PUT', body: { method: 'self', areaM2: 612.5 } }]))
})

test('Durchsicht: Die Angaben zum Gebäude gelten für alle Heizperioden und bleiben auch bei einer abgeschlossenen änderbar', () => {
  render(<Co2FactsCard plant={facts} view={{ ...view, closed: true }} servedAreaM2={600} onSaved={() => {}} />)
  const box = screen.getByLabelText('Das Gebäude dient überwiegend nicht dem Wohnen (§ 8 CO2KostAufG)')
  if (!(box instanceof HTMLInputElement)) throw new Error('kein Kästchen')
  expect(box.disabled).toBe(false)
  fireEvent.click(box)
  expect(screen.getByRole('button', { name: SAVE })).toBeTruthy()
  expect(screen.getByText(/Gilt für alle noch nicht abgeschlossenen Heizperioden dieser Anlage/)).toBeTruthy()
})

// #346, Schritt 7a und 7: Angaben und Fläche speichern zusammen mit einem „Speichern“; danach ist die Marke weg.
test('7a: Ändern meldet die Karte an, ein Speichern schickt beide Teile wie vorher und nimmt die Marke weg', async () => {
  const saved = vi.fn()
  render(<OpenFormScope><Co2FactsCard plant={facts} view={view} servedAreaM2={600} onSaved={saved} /></OpenFormScope>)
  expect(hasOpenForm()).toBe(false)
  fireEvent.click(screen.getByLabelText('Das Gebäude dient überwiegend nicht dem Wohnen (§ 8 CO2KostAufG)'))
  fireEvent.change(screen.getByLabelText('Fläche der Einstufung (m²)'), { target: { value: '612,5' } })
  expect(hasOpenForm()).toBe(true)
  expect(screen.getAllByRole('button', { name: /^Speichern/ })).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: SAVE }))
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
  expect(sent).toEqual([
    { url: '/api/heating-plants/hp', method: 'PUT', body: { nonResidential: true, restriction: 'supply', districtEtsNew: false } },
    { url: '/api/heating-plants/hp/periods/2025-05/co2', method: 'PUT', body: { method: 'self', areaM2: 612.5 } },
  ])
  expect(hasOpenForm()).toBe(false)
})

test('Eine ungültige Fläche: Meldung oben in der Karte, nichts gesendet, der Entwurf bleibt', async () => {
  render(<Co2FactsCard plant={facts} view={view} servedAreaM2={600} onSaved={() => {}} />)
  fireEvent.change(screen.getByLabelText('Fläche der Einstufung (m²)'), { target: { value: '0' } })
  fireEvent.click(screen.getByRole('button', { name: SAVE }))
  expect(await screen.findByText('Die Fläche ist eine Zahl über 0.')).toBeTruthy()
  expect(sent).toEqual([])
  expect((screen.getByLabelText('Fläche der Einstufung (m²)') as HTMLInputElement).value).toBe('0')
})

// Durchsicht S4: Scheiterte nur die Fläche, waren die Angaben zum Gebäude schon gespeichert, die Seite zeigte aber den alten
// Stand, und „Verwerfen“ stellte die alten Merkmale her. Jetzt sagt die Meldung, was gespeichert ist, die Seite lädt neu,
// und „Verwerfen“ zeigt den gespeicherten Stand.
test('S4: scheitert nur die Fläche, sagt die Karte, was gespeichert ist, und Verwerfen zeigt den echten Stand', async () => {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push({ url, method: init?.method ?? 'GET', body: JSON.parse(String(init?.body ?? '{}')) })
    const fail = url.endsWith('/co2')
    return new Response(JSON.stringify(fail ? { error: 'Die Heizperiode ist abgeschlossen.' } : { ok: true }), { status: fail ? 409 : 200, headers: { 'content-type': 'application/json' } })
  })
  const onSaved = vi.fn()
  const { rerender } = render(<Co2FactsCard plant={facts} view={view} servedAreaM2={600} onSaved={onSaved} />)
  fireEvent.click(screen.getByLabelText('Das Gebäude dient überwiegend nicht dem Wohnen (§ 8 CO2KostAufG)'))
  fireEvent.change(screen.getByLabelText('Fläche der Einstufung (m²)'), { target: { value: '612,5' } })
  fireEvent.click(screen.getByRole('button', { name: SAVE }))
  expect(await screen.findByText('Die Angaben zum Gebäude sind gespeichert, die Fläche nicht: Die Heizperiode ist abgeschlossen.')).toBeTruthy()
  expect(onSaved).toHaveBeenCalledTimes(1)
  // Die Seite lädt neu: die Anlage trägt jetzt § 8.
  rerender(<Co2FactsCard plant={{ ...facts, nonResidential: true }} view={view} servedAreaM2={600} onSaved={onSaved} />)
  fireEvent.click(screen.getByRole('button', { name: 'Verwerfen (Angaben zum Gebäude)' }))
  expect((screen.getByLabelText('Das Gebäude dient überwiegend nicht dem Wohnen (§ 8 CO2KostAufG)') as HTMLInputElement).checked).toBe(true)
  expect((screen.getByLabelText('Fläche der Einstufung (m²)') as HTMLInputElement).value).toBe('')
})
