// @vitest-environment jsdom
// Baustein Reiter (#991, Konzept 2026-12-16 Abschnitt 2).
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import Tabs, { TabPanel, useStoredTab, type TabDef } from './Tabs'
import { ViewJumpProvider, type ViewJump } from '../viewJump'

afterEach(cleanup)

const IDS = ['eins', 'zwei', 'drei'] as const
type Id = (typeof IDS)[number]
const DEFS: TabDef<Id>[] = [
  { id: 'eins', label: 'Eins' },
  { id: 'zwei', label: 'Zwei', count: 5 },
  { id: 'drei', label: 'Drei', attention: true },
]

function Page({ keepDrei = false }: { keepDrei?: boolean }) {
  const [tab, setTab] = useStoredTab<Id>('test.reiter', IDS, 'eins')
  return (
    <>
      <Tabs label="Ansicht" idPrefix="test" tabs={DEFS} value={tab} onChange={setTab} />
      <TabPanel idPrefix="test" id="eins" value={tab} keepMounted><p>Inhalt eins</p></TabPanel>
      <TabPanel idPrefix="test" id="zwei" value={tab}><input aria-label="Entwurf" /></TabPanel>
      <TabPanel idPrefix="test" id="drei" value={tab} keepMounted={keepDrei}><p>Inhalt drei</p></TabPanel>
    </>
  )
}

test('Reiter: Klick wählt, aria-selected und wandernder tabIndex folgen', () => {
  render(<Page />)
  const zwei = screen.getByRole('tab', { name: /Zwei/ })
  fireEvent.click(zwei)
  expect(zwei.getAttribute('aria-selected')).toBe('true')
  for (const t of screen.getAllByRole('tab')) expect(t.tabIndex).toBe(t === zwei ? 0 : -1)
  expect(screen.getByLabelText('Entwurf')).toBeTruthy()
  expect(document.getElementById('test-zwei')?.hidden).toBe(false)
  expect(document.getElementById('test-eins')?.hidden).toBe(true)
  expect(document.getElementById('test-zwei')?.getAttribute('aria-labelledby')).toBe('test-tab-zwei')
})

test('Reiter: Pfeil rechts wählt den nächsten und setzt den Fokus', () => {
  render(<Page />)
  const drei = screen.getByRole('tab', { name: /Drei/ })
  fireEvent.click(drei)
  drei.focus()
  fireEvent.keyDown(drei, { key: 'ArrowRight' })
  const eins = screen.getByRole('tab', { name: 'Eins' })
  expect(eins.getAttribute('aria-selected')).toBe('true')
  expect(document.activeElement).toBe(eins)
})

test('Reiter: ein Entwurf im Panel überlebt den Wechsel', () => {
  render(<Page />)
  fireEvent.click(screen.getByRole('tab', { name: /Zwei/ }))
  fireEvent.change(screen.getByLabelText('Entwurf'), { target: { value: 'abc' } })
  fireEvent.click(screen.getByRole('tab', { name: /Drei/ }))
  fireEvent.click(screen.getByRole('tab', { name: /Zwei/ }))
  expect((screen.getByLabelText('Entwurf') as HTMLInputElement).value).toBe('abc')
})

test('Reiter: ein Panel wird erst beim ersten Öffnen eingehängt, mit keepMounted sofort', () => {
  render(<Page />)
  expect(screen.queryByText('Inhalt drei')).toBeNull()
  fireEvent.click(screen.getByRole('tab', { name: /Drei/ }))
  expect(screen.queryByText('Inhalt drei')).not.toBeNull()
  fireEvent.click(screen.getByRole('tab', { name: 'Eins' }))
  expect(screen.queryByText('Inhalt drei')).not.toBeNull()
  cleanup()
  render(<Page keepDrei />)
  expect(screen.queryByText('Inhalt drei')).not.toBeNull()
})

test('Reiter: Zahl und Punkt, der Punkt mit Text für Vorleser', () => {
  render(<Page />)
  expect(screen.getByRole('tab', { name: 'Zwei 5' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Drei, etwas offen' })).toBeTruthy()
})

test('Reiter: die Wahl gilt je Sitzung', () => {
  render(<Page />)
  fireEvent.click(screen.getByRole('tab', { name: /Zwei/ }))
  expect(sessionStorage.getItem('test.reiter')).toBe('zwei')
  cleanup()
  render(<Page />)
  expect(screen.getByRole('tab', { name: /Zwei/ }).getAttribute('aria-selected')).toBe('true')
  cleanup()
  const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('gesperrt') })
  try {
    render(<Page />)
    expect(screen.getByRole('tab', { name: 'Eins' }).getAttribute('aria-selected')).toBe('true')
  } finally {
    spy.mockRestore()
  }
})

function JumpPage() {
  const [tab, setTab] = useStoredTab<Id>('test.sprung', IDS, 'eins', { page: 'wartung' })
  return <Tabs label="Ansicht" idPrefix="sprung" tabs={DEFS} value={tab} onChange={setTab} />
}

test('Reiter: ein Sprung wählt den Reiter, auch wenn die Seite schon offen ist', () => {
  const onDone = vi.fn()
  const ui = (value: ViewJump | null) => <ViewJumpProvider value={value} onDone={onDone}><JumpPage /></ViewJumpProvider>
  const { rerender } = render(ui(null))
  expect(screen.getByRole('tab', { name: 'Eins' }).getAttribute('aria-selected')).toBe('true')
  rerender(ui({ tab: 'kosten', view: 'drei', seq: 1 }))
  expect(screen.getByRole('tab', { name: 'Eins' }).getAttribute('aria-selected')).toBe('true')
  expect(onDone).not.toHaveBeenCalled()
  rerender(ui({ tab: 'wartung', view: 'drei', seq: 2 }))
  expect(screen.getByRole('tab', { name: /Drei/ }).getAttribute('aria-selected')).toBe('true')
  expect(onDone).toHaveBeenCalledTimes(1)
  expect(sessionStorage.getItem('test.sprung')).toBe('drei')
})

// Bedienprüfung #991: Am Handy rollen die Reiter seitlich; dass rechts oder links noch welche folgen, zeigt ein
// auslaufender Rand (`data-more`), sonst fand niemand „Verlauf“ in den Einstellungen.
test('Reiter: rollt die Leiste, zeigt ein Rand, auf welcher Seite noch Reiter folgen', () => {
  render(<Page />)
  const list = screen.getByRole('tablist', { name: 'Ansicht' })
  expect(list.getAttribute('data-more')).toBe(null)
  Object.defineProperty(list, 'scrollWidth', { configurable: true, value: 800 })
  Object.defineProperty(list, 'clientWidth', { configurable: true, value: 300 })
  list.scrollLeft = 0
  fireEvent.scroll(list)
  expect(list.getAttribute('data-more')).toBe('end')
  list.scrollLeft = 250
  fireEvent.scroll(list)
  expect(list.getAttribute('data-more')).toBe('both')
  list.scrollLeft = 500
  fireEvent.scroll(list)
  expect(list.getAttribute('data-more')).toBe('start')
})

// Integrationsdurchsicht, K4: Wird eine Beschriftung länger (Reiter „‹Objekt› · ‹Zeitraum›“ nach einem Wechsel), ändert sich
// die Breite des Inhalts ohne Größenänderung der Leiste; der Rand misst trotzdem neu.
test('Reiter: der Rand misst neu, wenn sich eine Beschriftung ändert', () => {
  const tabs = (label: string): TabDef<Id>[] => [{ id: 'eins', label }, { id: 'zwei', label: 'Zwei' }]
  const { rerender } = render(<Tabs label="Ansicht" idPrefix="test" tabs={tabs('Kurz')} value="eins" onChange={() => {}} />)
  const list = screen.getByRole('tablist', { name: 'Ansicht' })
  expect(list.getAttribute('data-more')).toBe(null)
  Object.defineProperty(list, 'scrollWidth', { configurable: true, value: 800 })
  Object.defineProperty(list, 'clientWidth', { configurable: true, value: 300 })
  rerender(<Tabs label="Ansicht" idPrefix="test" tabs={tabs('Eine sehr lange Beschriftung')} value="eins" onChange={() => {}} />)
  expect(list.getAttribute('data-more')).toBe('end')
})
