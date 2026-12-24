// @vitest-environment jsdom
// Die Leiste eines Berichts rückt beim Laden nicht (#1273): Der Platz für den Grund ist immer da, und Drucken und CSV bleiben stehen.
// Die Pixel misst nur ein Browser; hier steht, was dafür im Baum bleiben muss.
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import ReportBar, { WAIT_TEXT } from './ReportBar'
import { UIProvider } from './feedback'
import { EMPTY_REPORT_FILTER, type ReportFilter } from '../reportFilter'
import { selectionOf } from '../reportFilterState'
import { REPORT_SOURCES } from '../reportSources'
import type { Property } from '../../../shared/types.ts'

afterEach(cleanup)
const house = (id: string): Property => ({ id, name: `Haus ${id}`, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const HOUSES = [house('a'), house('b')]
const list = () => ({ title: 'Muster', facts: [], columns: [], rows: [] })

function bar({ wait, filled = true, rows = 3, filter = EMPTY_REPORT_FILTER }: { wait: boolean; filled?: boolean; rows?: number; filter?: ReportFilter }) {
  const sel = selectionOf('costsByUnit', REPORT_SOURCES.costsByUnit, { filter, setFilter: () => {} }, HOUSES, HOUSES[0] ?? null, null)
  return <UIProvider><ReportBar sel={sel} groups={[]} ranges={[]} rows={rows} print={filled ? list : null} csv={filled ? () => {} : null} wait={wait ? WAIT_TEXT : null} /></UIProvider>
}
const lines = () => document.querySelectorAll('.table-tools p').length
const button = (name: string) => screen.queryByRole<HTMLButtonElement>('button', { name })

test('der Platz für den Grund ist vor, während und nach dem Laden derselbe; vorgelesen wird er nur beim Laden', () => {
  const { rerender } = render(bar({ wait: false }))
  const count = lines()
  expect(screen.getByText(WAIT_TEXT).getAttribute('aria-hidden')).toBe('true')
  rerender(bar({ wait: true }))
  expect(lines()).toBe(count)
  expect(screen.getByText(WAIT_TEXT).getAttribute('aria-hidden')).toBeNull()
  expect(button('Drucken')?.getAttribute('aria-describedby')).toBe(screen.getByText(WAIT_TEXT).id)
  rerender(bar({ wait: false }))
  expect(lines()).toBe(count)
  expect(button('Drucken')?.getAttribute('aria-describedby')).toBeNull()
})

test('vor dem ersten Laden steht kein gesperrter Knopf da; lädt eine andere Auswahl, stehen Drucken und CSV von Anfang an gesperrt da', () => {
  const { rerender } = render(bar({ wait: true, filled: false }))
  expect(button('Drucken')).toBeNull()
  // Diese Auswahl hat nichts auszugeben
  rerender(bar({ wait: false, filled: false }))
  expect(button('Drucken')).toBeNull()
  rerender(bar({ wait: true, filled: false }))
  expect(button('Drucken')?.disabled).toBe(true)
  expect(button('Als CSV exportieren')?.disabled).toBe(true)
  rerender(bar({ wait: false }))
  expect(button('Drucken')?.disabled).toBe(false)
  // Fertig geladen und nichts auszugeben: Auch der Platz ist weg, am Handy bliebe sonst eine leere Zeile
  rerender(bar({ wait: false, filled: false }))
  expect(document.querySelectorAll('.table-list-actions button')).toHaveLength(0)
})

test('wer beim ersten Laden Objekte wählt, hat den Bereich offen vor sich; Drucken und CSV stehen dann schon da und schieben ihn später nicht', () => {
  render(bar({ wait: true, filled: false, rows: 0, filter: { ...EMPTY_REPORT_FILTER, properties: { kind: 'some', ids: ['a'] } } }))
  expect(button('Drucken')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
  expect(screen.getByRole('group', { name: 'Objekte' })).toBeTruthy()
  expect(button('Drucken')?.disabled).toBe(true)
})

test('Esc schließt den Bereich beim ersten Laden: Die Leiste bleibt eingeblendet, der Fokus auf „Filter“', () => {
  render(bar({ wait: true, filled: false, rows: 0, filter: { ...EMPTY_REPORT_FILTER, properties: { kind: 'some', ids: ['a'] } } }))
  // Ohne dieses Merkmal blendet tables.css die Knöpfe bis zur ersten Antwort aus, und der Fokus ginge verloren
  const kept = () => document.querySelector('.table-tools')?.hasAttribute('data-filter-opened')
  expect(kept()).toBe(false)
  const filter = screen.getByRole('button', { name: /^Filter/ })
  fireEvent.click(filter)
  expect(kept()).toBe(true)
  fireEvent.keyDown(screen.getByRole('button', { name: 'Haus b' }), { key: 'Escape' })
  expect(document.querySelector('[data-filter-panel]')).toBeNull()
  expect(document.activeElement).toBe(filter)
  expect(kept()).toBe(true)
  expect(button('Drucken')?.disabled).toBe(true)
})

test('hat dasselbe Objekt in einem anderen Jahr weniger Zeilen, bleibt „Gruppieren nach“ stehen; mit anderen Objekten zählt neu', () => {
  const grouping = () => screen.queryByRole('combobox', { name: 'Gruppieren nach' })
  const { rerender } = render(bar({ wait: false, rows: 12 }))
  expect(grouping()).not.toBeNull()
  rerender(bar({ wait: true, rows: 12 }))
  rerender(bar({ wait: false, rows: 3 }))
  expect(grouping()).not.toBeNull()
  cleanup()
  render(bar({ wait: false, rows: 3 }))
  expect(grouping()).toBeNull()
})

test('was sich filtern lässt, weiß erst die Antwort: Beim Nachladen steht „Filter“ schon da, und ohne Merkmale bleibt nur sein Platz', () => {
  const both = { ...EMPTY_REPORT_FILTER, properties: { kind: 'all' as const } }
  const { rerender } = render(bar({ wait: false, filled: false, rows: 0 }))
  expect(button('Filter')).toBeNull()
  rerender(bar({ wait: true, filled: false, rows: 0, filter: both }))
  expect(button('Filter')).not.toBeNull()
  rerender(bar({ wait: false, filter: both }))
  expect(button('Filter')).toBeNull()
  expect(document.querySelectorAll('.table-bar .disclosure')).toHaveLength(1)
})
