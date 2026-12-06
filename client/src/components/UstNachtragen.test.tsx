// @vitest-environment jsdom
// Umsatzsteuer nachtragen (#316, Plan S1-4.3): ein Rumpf für alle Positionen, nur Geändertes; jede Auswahl zeigt das
// Gespeicherte bzw. das Vorbelegte.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { CostItem } from '../types'
import { nachtragenRows, INPUT_VAT_LABEL } from '../inputVatForm'
import { UIProvider } from './feedback'
import UstNachtragen from './UstNachtragen'

vi.setConfig({ testTimeout: 30000 })
let sent: { url: string; method: string; body: unknown }[] = []
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push({ url, method: init?.method ?? 'GET', body: JSON.parse(String(init?.body ?? 'null')) })
    return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const at = (category: string, over: Partial<CostItem> = {}): CostItem => ({ id: category, propertyId: 'p', period: '2026' as CostItem['period'], category, description: category, amountCents: 238000, key: 'area', ...over })

test('Speichern in einem Schritt: ein Rumpf mit den vorbelegten und geänderten Positionen', async () => {
  const rows = nachtragenRows([at('Grundsteuer'), at('Hauswart'), at('Gartenpflege', { inputVatCents: 0 })], () => true, { key: '2026', from: '2026-01-01', to: '2026-12-31' })
  const onSaved = vi.fn(async () => {})
  render(<UIProvider><UstNachtragen rows={rows} propertyId="objekt-1" periodTo="2026-12-31" onClose={() => {}} onSaved={onSaved} /></UIProvider>)
  const dialog = await screen.findByRole('dialog')
  const choices = within(dialog).getAllByLabelText(INPUT_VAT_LABEL) as HTMLSelectElement[]
  expect(choices.map((s) => s.value)).toEqual(['none', '', 'none'])
  for (const s of within(dialog).getAllByRole('combobox') as HTMLSelectElement[]) expect([...s.options].some((o) => o.value === s.value)).toBe(true)
  fireEvent.change(choices[1] ?? document.body, { target: { value: 'rate' } })
  fireEvent.change(within(dialog).getByLabelText('Satz'), { target: { value: '19' } })
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ url: '/api/cost-items/input-vat?property=objekt-1', method: 'PUT', body: { items: [
    { id: 'Grundsteuer', inputVatCents: 0 }, { id: 'Hauswart', inputVatCents: 38000 },
  ] } })
})
