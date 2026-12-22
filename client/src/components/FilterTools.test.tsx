// @vitest-environment jsdom
// Filterbereich und Marken als eigene Bausteine (#1139): Zustand hinein, Änderung heraus, ohne useTableView. Die Berichte
// (#1144) nutzen sie mit gemeinsamem Zustand, auch unter zehn Zeilen.
import { afterEach, expect, test, vi } from 'vitest'
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { FilterButton, FilterMarks, FilterPanel, useFilterPanel } from './FilterTools'
import { filterMarks, type FilterRange, type FilterValue } from '../filterView'
import type { FilterGroup } from '../tableView'

const RANGES: FilterRange[] = [{ id: 'area', label: 'Wohnfläche', unit: 'm²', kind: 'number', hint: 'Zimmer zählen mit.' }]
const groupsOf = (value: FilterValue, houses: number): FilterGroup[] => [
  { group: 'Stand', chips: [{ id: 'free', label: 'Frei', count: 3, pressed: value.filters.includes('free') }, { id: 'rented', label: 'Vermietet', count: 2, pressed: value.filters.includes('rented') }] },
  { group: 'Objekt', chips: Array.from({ length: houses }, (_, i) => ({ id: `h${i}`, label: `Haus ${i}`, count: 1, pressed: value.filters.includes(`h${i}`) })) },
]
let last: FilterValue = { filters: [] }
function Demo({ houses = 2, start = { filters: [] } }: { houses?: number; start?: FilterValue }) {
  const [value, setValue] = useState<FilterValue>(start)
  last = value
  const panel = useFilterPanel()
  const groups = groupsOf(value, houses)
  const marks = filterMarks(groups, RANGES, value)
  return (
    <div onKeyDown={panel.onKeyDown}>
      <FilterButton panel={panel} count={marks.length} />
      <FilterPanel panel={panel} groups={groups} ranges={RANGES} value={value} onChange={setValue} />
      <FilterMarks panel={panel} marks={marks} value={value} onChange={setValue} onReset={() => setValue({ filters: [] })} />
    </div>
  )
}
afterEach(() => { cleanup(); vi.useRealTimers() })
const button = () => screen.getByRole('button', { name: /^Filter/ })

test('zu Beginn zu; Klick öffnet und schließt, Esc schließt und gibt den Fokus an den Knopf', () => {
  render(<Demo />)
  expect(button().getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByRole('button', { name: /^Frei/ })).toBeNull()
  fireEvent.click(button())
  expect(button().getAttribute('aria-expanded')).toBe('true')
  const chip = screen.getByRole('button', { name: /^Frei/ })
  chip.focus()
  const esc = fireEvent.keyDown(chip, { key: 'Escape' })
  // Verhindert, damit ein Seitenfenster darum herum nicht mit zugeht
  expect(esc).toBe(false)
  expect(button().getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(button())
  // Zu gilt Esc nicht mehr dem Filter
  expect(fireEvent.keyDown(button(), { key: 'Escape' })).toBe(true)
  fireEvent.click(button())
  fireEvent.click(button())
  expect(button().getAttribute('aria-expanded')).toBe('false')
})
test('der Knopf nennt die Zahl der gesetzten; Marken stehen auch bei geschlossenem Bereich und lassen sich abwählen', () => {
  render(<Demo start={{ filters: ['free', 'h1'], ranges: { area: { from: '50', to: '' } } }} />)
  expect(button().textContent).toBe('Filter (3)')
  const marks = screen.getByRole('group', { name: 'Gesetzte Filter' })
  expect(within(marks).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Frei: Filter entfernen', 'Haus 1: Filter entfernen', 'Wohnfläche ab 50 m²: Filter entfernen', 'Alle zurücksetzen'])
  fireEvent.click(within(marks).getByRole('button', { name: 'Haus 1: Filter entfernen' }))
  expect(last.filters).toEqual(['free'])
  // Der Fokus geht an die nächste Marke, nicht ins Leere
  expect(document.activeElement?.textContent).toContain('Wohnfläche ab 50 m²')
  fireEvent.click(within(marks).getByRole('button', { name: /^Wohnfläche/ }))
  fireEvent.click(within(marks).getByRole('button', { name: /^Frei/ }))
  expect(last).toEqual({ filters: [] })
  expect(screen.queryByRole('group', { name: 'Gesetzte Filter' })).toBeNull()
  expect(document.activeElement).toBe(button())
})
test('„Alle zurücksetzen“ leert und gibt den Fokus an den Knopf „Filter“', () => {
  render(<Demo start={{ filters: ['free'] }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Alle zurücksetzen' }))
  expect(last).toEqual({ filters: [] })
  expect(document.activeElement).toBe(button())
})
test('über neun Werte: Auswahlfeld mit Suche und Mehrfachauswahl statt Chips', () => {
  render(<Demo houses={50} />)
  fireEvent.click(button())
  const group = screen.getByRole('group', { name: 'Objekt' })
  expect(within(group).queryAllByRole('button')).toHaveLength(0)
  expect(within(group).getAllByRole('checkbox')).toHaveLength(50)
  fireEvent.change(within(group).getByRole('searchbox', { name: 'Objekt suchen' }), { target: { value: 'haus 4' } })
  expect(within(group).getAllByRole('checkbox')).toHaveLength(11)
  fireEvent.click(within(group).getByRole('checkbox', { name: /^Haus 41/ }))
  fireEvent.click(within(group).getByRole('checkbox', { name: /^Haus 42/ }))
  expect(last.filters).toEqual(['h41', 'h42'])
  fireEvent.change(within(group).getByRole('searchbox'), { target: { value: 'nirgends' } })
  expect(within(group).getByText('Kein Eintrag passt.')).toBeTruthy()
})
test('von/bis: „8,“ gilt als 8; der Fehler kommt erst nach einer Pause oder beim Verlassen; der Hinweis steht am Feld', () => {
  vi.useFakeTimers()
  render(<Demo />)
  fireEvent.click(button())
  const from = screen.getByRole('textbox', { name: 'Wohnfläche von, in m²' })
  expect((from.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent)).toContain('Zimmer zählen mit.')
  fireEvent.change(from, { target: { value: '8,' } })
  act(() => { vi.advanceTimersByTime(1000) })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('button', { name: 'Wohnfläche ab 8 m²: Filter entfernen' })).toBeTruthy()
  fireEvent.change(from, { target: { value: '8x' } })
  expect(screen.queryByRole('alert')).toBeNull()
  act(() => { vi.advanceTimersByTime(500) })
  expect(screen.getByRole('alert').textContent).toContain('Bitte eine Zahl')
  fireEvent.change(from, { target: { value: '80' } })
  const to = screen.getByRole('textbox', { name: 'Wohnfläche bis, in m²' })
  fireEvent.change(to, { target: { value: '60' } })
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.blur(to)
  expect(screen.getByRole('alert').textContent).toContain('kleiner als „von“')
  // Vertauschte Grenzen filtern nicht, also auch keine Marke
  expect(screen.queryByRole('button', { name: /^Wohnfläche .*entfernen/ })).toBeNull()
})

test('solange die abgewählte Marke noch dasteht, bleibt der Fokus, wo die Seite ihn hingesetzt hat', () => {
  const mark = (id: string) => ({ kind: 'filter' as const, id, label: id })
  function Marks({ ids }: { ids: string[] }) {
    const panel = useFilterPanel()
    return <><h1 tabIndex={-1}>Titel</h1><FilterMarks panel={panel} marks={ids.map(mark)} value={{ filters: ids }} onChange={() => screen.getByRole('heading').focus()} onReset={() => {}} /></>
  }
  const { rerender } = render(<Marks ids={['a', 'b']} />)
  fireEvent.click(screen.getByRole('button', { name: 'a: Filter entfernen' }))
  // Ein Rendern mit dem alten Stand, wie ein noch ausstehender Effekt es sieht
  rerender(<Marks ids={['a', 'b']} />)
  expect(document.activeElement).toBe(screen.getByRole('heading'))
  rerender(<Marks ids={['b']} />)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'b: Filter entfernen' }))
})
