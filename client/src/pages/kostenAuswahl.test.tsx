// @vitest-environment jsdom
// Mehrere Kostenpositionen auswählen und gemeinsam bearbeiten (#1012, Entwurf 2026-12-19-kosten-mehrfachauswahl-design.md):
// Kästchen ab zwei Positionen, „Alle auswählen“ nimmt nur Gezeigtes, Ausgeblendetes fällt aus der Auswahl, eine Anfrage
// für alle. Die Regeln prüft costSelection.test.ts.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { CostItem, Unit } from '../types'
import { PeriodProvider } from '../period'
import { calendarPeriod } from '../../../shared/period.ts'
import { costItemMark } from '../../../shared/costBulk.ts'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import { fmtEuro } from '../api'
import Kosten from './Kosten'

vi.setConfig({ testTimeout: 20000 })
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const PERIOD = calendarPeriod(new Date().getFullYear() - 1)
let costItems: CostItem[] = []
let calls: { path: string; method: string; body: unknown }[] = []
let reply: { status: number; body: unknown } | null = null
let closedPeriod = false
const item = (id: string, patch: Partial<CostItem> = {}): CostItem => ({ id, propertyId: 'objekt-1', period: PERIOD, category: 'Gartenpflege', description: id, amountCents: 10000, key: 'area', ...patch })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  calls = []
  reply = null
  closedPeriod = false
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    const method = init?.method ?? 'GET'
    if (path.startsWith('/api/cost-items/')) {
      const body = JSON.parse(String(init?.body)) as { items: { id: string }[]; change?: { key?: CostItem['key'] } }
      calls.push({ path, method, body })
      if (reply) return json(reply.body, reply.status)
      const ids = new Set(body.items.map((r) => r.id))
      if (path === '/api/cost-items/delete') {
        costItems = costItems.filter((c) => !ids.has(c.id))
        return json({ deleted: ids.size })
      }
      const key = body.change?.key
      costItems = costItems.map((c) => (ids.has(c.id) && key ? { ...c, key } : c))
      return json(costItems.filter((c) => ids.has(c.id)))
    }
    if (/^\/api\/settlement\/[^/]+$/.test(path)) return json({ closed: closedPeriod ? { closedAt: '2026-01-10' } : null })
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '' }],
      '/api/costItems': costItems,
    }
    return json(responses[path] ?? [])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = () => render(<PeriodProvider><PropertyProvider><UIProvider><Kosten units={UNITS} settings={null} /></UIProvider></PropertyProvider></PeriodProvider>)
const card = async () => (await screen.findByRole('heading', { name: /^Kostenpositionen/ }, { timeout: 5000 })).closest('section') as HTMLElement
const bar = () => screen.queryByRole('group', { name: 'Aktionen für die ausgewählten Positionen' })
const box = (section: HTMLElement, id: string) => within(section).getByRole('checkbox', { name: `${id} (${fmtEuro(costItems.find((c) => c.id === id)?.amountCents ?? 0)}) auswählen` }) as HTMLInputElement

test('eine Position: keine Kästchen; ab zwei Kästchen und „Alle auswählen“, die Leiste erst bei Auswahl', async () => {
  costItems = [item('a')]
  const { unmount } = page()
  let section = await card()
  await within(section).findByText('a')
  expect(within(section).queryByRole('checkbox')).toBeNull()
  unmount()
  costItems = [item('a'), item('b')]
  page()
  section = await card()
  const all = await within(section).findByRole('checkbox', { name: 'Alle auswählen (2)' })
  expect(bar()).toBeNull()
  fireEvent.click(box(section, 'a'))
  expect((all as HTMLInputElement).indeterminate).toBe(true)
  expect(within(bar() ?? expect.fail('keine Leiste')).getByText('1 Position ausgewählt')).toBeTruthy()
  fireEvent.click(all)
  expect(within(bar() ?? expect.fail('keine Leiste')).getByText('2 Positionen ausgewählt')).toBeTruthy()
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Auswahl aufheben' }))
  expect(bar()).toBeNull()
})

test('Löschen: eine Rückfrage, eine Anfrage mit Stand je Position, danach leer', async () => {
  costItems = [item('a', { amountCents: 1000 }), item('b'), item('c')]
  page()
  const section = await card()
  await within(section).findByRole('checkbox', { name: 'Alle auswählen (3)' })
  const [a, b] = costItems
  fireEvent.click(box(section, 'a'))
  fireEvent.click(box(section, 'b'))
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Löschen …' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(within(dialog).getByText('2 Kostenpositionen löschen?')).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toEqual({ path: '/api/cost-items/delete', method: 'POST', body: { items: [{ id: 'a', mark: costItemMark(a) }, { id: 'b', mark: costItemMark(b) }] } })
  await waitFor(() => expect(section.querySelectorAll('tr[data-item]')).toHaveLength(1))
  expect(bar()).toBeNull()
})

test('Suche blendet aus: Ausgeblendetes fällt aus der Auswahl, „Alle auswählen“ zählt nur Gezeigtes', async () => {
  costItems = Array.from({ length: 11 }, (_, n) => item(`p${n}`, { description: n === 0 ? 'Rasen' : `p${n}` }))
  page()
  const section = await card()
  fireEvent.click(await within(section).findByRole('checkbox', { name: 'Alle auswählen (11)' }))
  expect(within(bar() ?? expect.fail('keine Leiste')).getByText('11 Positionen ausgewählt')).toBeTruthy()
  fireEvent.change(within(section).getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'Rasen' } })
  await within(section).findByRole('checkbox', { name: 'Alle auswählen (1)' })
  await waitFor(() => expect(within(bar() ?? expect.fail('keine Leiste')).getByText('1 Position ausgewählt')).toBeTruthy())
})

test('Umlageschlüssel: nennt, was außen vor bleibt, und schickt nur Passendes', async () => {
  costItems = [item('a'), item('b', { key: 'direct', directUnitId: 'u1', description: 'Wasser EG' }), item('c', { key: 'units' })]
  page()
  const section = await card()
  fireEvent.click(await within(section).findByRole('checkbox', { name: 'Alle auswählen (3)' }))
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Umlageschlüssel ändern …' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ausgewählte Positionen ändern' })
  fireEvent.change(within(drawer).getByLabelText('Umlageschlüssel'), { target: { value: 'persons' } })
  expect(within(drawer).getByText(/1 Position bleibt außen vor: „Wasser EG“/)).toBeTruthy()
  expect(within(drawer).getByText('Geändert werden 2 Positionen.')).toBeTruthy()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]?.path).toBe('/api/cost-items/bulk')
  expect(calls[0]?.method).toBe('PUT')
  expect((calls[0]?.body as { items: { id: string }[] }).items.map((r) => r.id)).toEqual(['a', 'c'])
  expect((calls[0]?.body as { change: unknown }).change).toEqual({ key: 'persons' })
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ausgewählte Positionen ändern' })).toBeNull())
  expect(bar()).toBeNull()
})

test('abgelehnt: der Satz des Servers steht da, die Auswahl bleibt', async () => {
  costItems = [item('a'), item('b')]
  page()
  const section = await card()
  fireEvent.click(await within(section).findByRole('checkbox', { name: 'Alle auswählen (2)' }))
  reply = { status: 409, body: { error: 'Die Abrechnung ist abgeschlossen für „a“, „b“; sie bleibt, wie sie verschickt wurde.' } }
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Löschen …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
  expect(await screen.findByText(/Die Abrechnung ist abgeschlossen für „a“, „b“/)).toBeTruthy()
  expect(within(bar() ?? expect.fail('keine Leiste')).getByText('2 Positionen ausgewählt')).toBeTruthy()
})

// Durchsicht vor dem PR (#1012)
test('M1: eine Ablehnung beim Ändern steht im offenen Fenster', async () => {
  costItems = [item('a'), item('b')]
  page()
  const section = await card()
  fireEvent.click(await within(section).findByRole('checkbox', { name: 'Alle auswählen (2)' }))
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Umlageschlüssel ändern …' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ausgewählte Positionen ändern' })
  fireEvent.change(within(drawer).getByLabelText('Umlageschlüssel'), { target: { value: 'persons' } })
  reply = { status: 400, body: { error: '„a“ verstößt gegen die Umlagevereinbarung.' } }
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  expect(await within(drawer).findByText(/verstößt gegen die Umlagevereinbarung/)).toBeTruthy()
})

test('S2: „Auswahl aufheben“ gibt den Fokus an „Alle auswählen“', async () => {
  costItems = [item('a'), item('b')]
  page()
  const section = await card()
  const all = await within(section).findByRole('checkbox', { name: 'Alle auswählen (2)' })
  fireEvent.click(all)
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Auswahl aufheben' }))
  await waitFor(() => expect(document.activeElement).toBe(all))
})

test('S3: das Kästchen steht in der ersten Zelle (am Handy der Titel der Karte), keine Zelle mehr', async () => {
  costItems = [item('a'), item('b')]
  page()
  const section = await card()
  await within(section).findByRole('checkbox', { name: 'Alle auswählen (2)' })
  const row = section.querySelector('tr[data-item="a"]') as HTMLElement
  const first = row.querySelector('td') as HTMLElement
  expect(first.dataset.label).toBe('Kostenart')
  expect(within(first).getByRole('checkbox')).toBeTruthy()
  expect(row.querySelectorAll('td')).toHaveLength(5)
})

test('S5: Abrechnung des Zeitraums abgeschlossen: Aktionen gesperrt, mit Grund', async () => {
  closedPeriod = true
  costItems = [item('a'), item('b')]
  page()
  const section = await card()
  fireEvent.click(await within(section).findByRole('checkbox', { name: 'Alle auswählen (2)' }))
  const group = bar() ?? expect.fail('keine Leiste')
  await waitFor(() => expect((within(group).getByRole('button', { name: 'Löschen …' }) as HTMLButtonElement).disabled).toBe(true))
  expect((within(group).getByRole('button', { name: 'Umlageschlüssel ändern …' }) as HTMLButtonElement).disabled).toBe(true)
  expect(within(group).getByText(/abgeschlossen/)).toBeTruthy()
})

test('S6: eine Ablehnung beim Löschen wird angesagt (alert)', async () => {
  costItems = [item('a'), item('b')]
  page()
  const section = await card()
  fireEvent.click(await within(section).findByRole('checkbox', { name: 'Alle auswählen (2)' }))
  reply = { status: 400, body: { error: 'Zu dieser Position gehört der Abzug „x“.' } }
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Löschen …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(within(section).getByRole('alert').textContent).toMatch(/Zu dieser Position gehört der Abzug/))
})

test('K9: was den Schlüssel schon trägt, zählt nicht als Änderung', async () => {
  costItems = [item('a', { key: 'persons' }), item('b')]
  page()
  const section = await card()
  fireEvent.click(await within(section).findByRole('checkbox', { name: 'Alle auswählen (2)' }))
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Umlageschlüssel ändern …' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ausgewählte Positionen ändern' })
  fireEvent.change(within(drawer).getByLabelText('Umlageschlüssel'), { target: { value: 'persons' } })
  expect(within(drawer).getByText('Geändert wird 1 Position.')).toBeTruthy()
  expect(within(drawer).getByText(/„a“ \(sie hat diesen Wert schon\)/)).toBeTruthy()
})
