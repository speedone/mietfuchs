// @vitest-environment jsdom
// Das Suchfenster (#1060): Combobox mit einer Liste in Gruppen, Pfeiltasten und Enter (über das Formular), Bereich
// „Allen Objekten“/„Nur …“, Trefferzahl, Fuß „Öffnet: …“, Leerzustand, Enter vor der Antwort und „Alle … anzeigen“.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { SearchHit, SearchResponse } from '../../../shared/search.ts'
import SearchDialog from './SearchDialog'
import type { SearchItem } from '../globalSearch'

const hit = (over: Partial<SearchHit> & Pick<SearchHit, 'kind' | 'id' | 'title'>): SearchHit => ({ propertyId: 'p1', propertyName: 'Lindenweg 12', detail: '', tier: 1, ...over })
const MUELLER: SearchResponse = {
  query: 'mueller',
  groups: [
    { kind: 'tenancy', total: 2, hits: [
      hit({ kind: 'tenancy', id: 't1', title: 'Jürgen Müller', detail: 'Wohnung 3 · seit 04/2024' }),
      hit({ kind: 'tenancy', id: 't2', title: 'Petra Müller', detail: 'EG · seit 01/2025', propertyId: 'p2', propertyName: 'Am Bach 3' }),
    ] },
    { kind: 'costItem', total: 7, hits: Array.from({ length: 7 }, (_, i) => hit({ kind: 'costItem', id: `c${i}`, title: `Müllabfuhr ${i}`, detail: 'Stadt · 2026', period: '2026-01', amountCents: 41200 + i })) },
  ],
}

let calls: string[]
let reply: (url: string) => Promise<SearchResponse>
beforeEach(() => {
  calls = []
  reply = async (url) => (url.includes('q=mueller') ? MUELLER : { query: '', groups: [] })
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url)
    return new Response(JSON.stringify(await reply(url)), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const open = (onOpen = vi.fn<(item: SearchItem) => void>(), onClose = vi.fn()) => {
  render(<SearchDialog open property={{ id: 'p1', name: 'Lindenweg 12' }} multiProperty hasHeatingPlant={false}
    periodLabelOf={(_p, key) => key} onOpen={onOpen} onClose={onClose} />)
  const box = screen.getByRole('combobox', { name: 'Suchen' })
  return { box, onOpen, onClose, submit: () => fireEvent.submit(box.closest('form') ?? expect.fail('kein Formular')) }
}

test('Treffer in Gruppen mit Kontext, Zahl und „Öffnet: …“; das gewählte Objekt geht mit', async () => {
  const { box } = open()
  expect(screen.getByRole('dialog', { name: 'Suchen' })).toBeTruthy()
  expect(box.getAttribute('placeholder')).toBe('Mieter, Wohnung, Rechnung, Betrag …')
  fireEvent.change(box, { target: { value: 'mueller' } })
  await screen.findByRole('option', { name: /Jürgen Müller/ })
  const list = screen.getByRole('listbox', { name: 'Treffer' })
  expect(calls.at(-1)).toBe('/api/search?q=mueller&prefer=p1')
  const groups = within(list).getAllByRole('group').map((g) => g.getAttribute('aria-label'))
  expect(groups.slice(0, 2)).toEqual(['Mietverhältnisse', 'Kostenpositionen'])
  const first = within(list).getAllByRole('option')[0] ?? expect.fail('keine Option')
  expect(first.textContent).toContain('Jürgen Müller')
  expect(first.textContent).toContain('Wohnung 3 · Lindenweg 12 · seit 04/2024')
  expect(first.getAttribute('aria-selected')).toBe('true')
  expect(within(list).getAllByRole('option')[2]?.textContent).toMatch(/412,00\s€$/)
  // 9 vom Server, dazu Seiten und Lexikon
  expect(Number(/^(\d+) Treffer$/.exec(screen.getByRole('status').textContent ?? '')?.[1])).toBeGreaterThanOrEqual(9)
  expect(screen.getByText('Öffnet: Stammdaten › Mietverhältnisse · Lindenweg 12')).toBeTruthy()
  expect(box.getAttribute('aria-expanded')).toBe('true')
  expect(box.getAttribute('aria-activedescendant')).toBeNull()
})

test('Pfeil runter wählt, Enter öffnet; der Fuß folgt der Wahl', async () => {
  const { box, onOpen, onClose, submit } = open()
  fireEvent.change(box, { target: { value: 'mueller' } })
  await screen.findByRole('option', { name: /Jürgen Müller/ })
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  const active = box.getAttribute('aria-activedescendant') ?? expect.fail('kein aktiver Eintrag')
  expect(document.getElementById(active)?.textContent).toContain('Petra Müller')
  expect(screen.getByText('Öffnet: Stammdaten › Mietverhältnisse · Am Bach 3')).toBeTruthy()
  fireEvent.keyDown(box, { key: 'ArrowUp' })
  fireEvent.keyDown(box, { key: 'ArrowUp' })
  expect(document.getElementById(box.getAttribute('aria-activedescendant') ?? '')?.textContent).not.toContain('Petra Müller')
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  submit()
  expect(onClose).toHaveBeenCalled()
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'tenancy', id: 't2' }))
})

test('„Alle … anzeigen“ klappt die Gruppe auf, der erste neue Eintrag wird aktiv', async () => {
  const { box, submit } = open()
  fireEvent.change(box, { target: { value: 'mueller' } })
  await screen.findByRole('option', { name: /Jürgen Müller/ })
  const list = screen.getByRole('listbox', { name: 'Treffer' })
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  submit()
  await waitFor(() => expect(within(list).queryByText('Alle 7 Kostenpositionen anzeigen')).toBeNull())
  expect(document.getElementById(box.getAttribute('aria-activedescendant') ?? '')?.textContent).toContain('Müllabfuhr 5')
})

test('Bereich „Nur …“ fragt nur das gewählte Objekt', async () => {
  const { box } = open()
  const all = screen.getByRole('button', { name: 'Allen Objekten' })
  const only = screen.getByRole('button', { name: 'Nur Lindenweg 12' })
  expect(all.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(only)
  expect(only.getAttribute('aria-pressed')).toBe('true')
  fireEvent.change(box, { target: { value: 'mueller' } })
  await screen.findByRole('option', { name: /Jürgen Müller/ })
  expect(calls.at(-1)).toBe('/api/search?q=mueller&only=p1')
})

test('Leerzustand nennt, worin gesucht wird', async () => {
  const { box } = open()
  fireEvent.change(box, { target: { value: 'qqqq' } })
  expect(await screen.findByText('Nichts gefunden. Gesucht wird in Namen, Wohnungen, Rechnungen, Beträgen, Daten, Dokumenten, Anleitungen und im Lexikon.')).toBeTruthy()
  expect(box.getAttribute('aria-expanded')).toBe('false')
})

test('Enter vor der Antwort öffnet den ersten Treffer der aktuellen Anfrage, nicht einer alten', async () => {
  let release: () => void = () => {}
  reply = (url) => new Promise((resolve) => { release = () => resolve(url.includes('q=mueller') ? MUELLER : { query: '', groups: [] }) })
  const { box, onOpen, submit } = open()
  fireEvent.change(box, { target: { value: 'mueller' } })
  submit()
  expect(onOpen).not.toHaveBeenCalled()
  await waitFor(() => expect(calls.length).toBe(1))
  release()
  await waitFor(() => expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' })))
})

test('„Esc“ schließt', () => {
  const { onClose } = open()
  fireEvent.click(screen.getByRole('button', { name: /^Esc/ }))
  expect(onClose).toHaveBeenCalled()
})

// Durchsicht des Zweigs: Ein neues, gleiches Objekt beim Neuzeichnen der App bricht die laufende Anfrage nicht ab.
test('gleiches Objekt bei neuem Zeichnen fragt nicht erneut', async () => {
  let release: () => void = () => {}
  reply = () => new Promise((resolve) => { release = () => resolve(MUELLER) })
  const props = { open: true, multiProperty: true, hasHeatingPlant: false, periodLabelOf: (_p: string | null, k: string) => k, onOpen: vi.fn(), onClose: vi.fn() }
  const { rerender } = render(<SearchDialog {...props} property={{ id: 'p1', name: 'Lindenweg 12' }} />)
  fireEvent.change(screen.getByRole('combobox', { name: 'Suchen' }), { target: { value: 'mueller' } })
  await waitFor(() => expect(calls).toHaveLength(1))
  rerender(<SearchDialog {...props} property={{ id: 'p1', name: 'Lindenweg 12' }} />)
  release()
  await screen.findByRole('option', { name: /Jürgen Müller/ })
  await new Promise((r) => setTimeout(r, 250))
  expect(calls).toHaveLength(1)
})

// Durchsicht des Zweigs: Wer im Feld Text markiert und die Maus außerhalb loslässt, schließt das Fenster nicht.
test('Klick daneben schließt nur, wenn er daneben begann', () => {
  const { box, onClose } = open()
  const d = screen.getByRole('dialog', { name: 'Suchen' })
  fireEvent.mouseDown(box)
  fireEvent.click(d)
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.mouseDown(d)
  fireEvent.click(d)
  expect(onClose).toHaveBeenCalled()
})

// Durchsicht des Zweigs: `type="search"` leert in Chromium und WebKit beim ersten Esc das Feld, statt zu schließen.
test('das Feld ist kein Suchfeld des Browsers, Esc schließt beim ersten Druck', () => {
  const { box } = open()
  expect(box.getAttribute('type')).toBe('text')
})

// Durchsicht des Zweigs: ein alter Fehler steht nicht über der neuen Anfrage.
test('ein Fehler verschwindet beim Weitertippen', async () => {
  reply = async () => { throw new Error('weg') }
  vi.stubGlobal('fetch', async (url: string) => { calls.push(url); return new Response(JSON.stringify({ error: 'Server nicht erreichbar' }), { status: 500, headers: { 'content-type': 'application/json' } }) })
  const { box } = open()
  fireEvent.change(box, { target: { value: 'qqqq' } })
  await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Server nicht erreichbar/))
  fireEvent.change(box, { target: { value: 'qqqqx' } })
  expect(screen.getByRole('status').textContent).not.toMatch(/Server nicht erreichbar/)
})

// Durchsicht des Zweigs: In der listbox stehen nur Gruppen und Optionen, der Satz über 50 Treffern steht darunter.
test('„Die ersten 50 von …“ steht außerhalb der Liste', async () => {
  reply = async () => ({ query: 'zahl', groups: [{ kind: 'payment', total: 120, hits: Array.from({ length: 50 }, (_, i) => hit({ kind: 'payment', id: `z${i}`, title: `Zahlung ${i}` })) }] })
  const { box, submit } = open()
  fireEvent.change(box, { target: { value: 'zahlx' } })
  await screen.findByRole('option', { name: /Zahlung 0/ })
  for (let i = 0; i < 5; i++) fireEvent.keyDown(box, { key: 'ArrowDown' })
  submit()
  const note = await screen.findByText('Zahlungen: Die ersten 50 von 120. Suchen Sie genauer.')
  expect(note.closest('[role="listbox"]')).toBeNull()
})
