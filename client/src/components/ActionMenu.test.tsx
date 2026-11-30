// @vitest-environment jsdom
// Das Menü für seltene Aktionen (#765, Punkt 6): Knopf mit aria-haspopup, Popover mit role="menu", Einträge als
// menuitem, Pfeiltasten, Esc und Fokus zurück, gesperrte Einträge mit Grund im Namen.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ActionMenu } from './ActionMenu'

afterEach(cleanup)

const ITEMS = [
  { id: 'a', label: 'Mieterwechsel', reason: null },
  { id: 'b', label: 'Mieterhöhung', reason: 'Nach dem Auszug ist keine Mieterhöhung mehr möglich.' },
  { id: 'c', label: 'Löschen …', reason: null, danger: true },
]

function show() {
  const onSelect = vi.fn()
  render(<ActionMenu context="Anna Becker" items={ITEMS} onSelect={onSelect} />)
  const trigger = screen.getByRole('button', { name: 'Mehr zu Anna Becker' })
  return { onSelect, trigger }
}

test('der Knopf nennt das Mietverhältnis für Vorleser und sagt, dass ein Menü folgt', () => {
  const { trigger } = show()
  expect(trigger.textContent).toBe('Mehr zu Anna Becker')
  expect(trigger.querySelector('.sr-only')?.textContent).toBe('zu Anna Becker')
  expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
})

test('geöffnet: ein Menü mit Einträgen, der Fokus auf dem ersten', async () => {
  const { trigger } = show()
  fireEvent.click(trigger)
  const menu = await screen.findByRole('menu', { name: 'Aktionen zu Anna Becker' })
  const items = screen.getAllByRole('menuitem')
  expect(items.map((i) => i.textContent)).toEqual(['Mieterwechsel', 'MieterhöhungNach dem Auszug ist keine Mieterhöhung mehr möglich.', 'Löschen …'])
  expect(menu.contains(document.activeElement)).toBe(true)
  expect(document.activeElement).toBe(items[0])
})

test('Pfeiltasten, Pos1 und Ende bewegen den Fokus, rundum', async () => {
  const { trigger } = show()
  fireEvent.click(trigger)
  const items = await screen.findAllByRole('menuitem')
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(items[1])
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'End' })
  expect(document.activeElement).toBe(items[2])
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(items[0])
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowUp' })
  expect(document.activeElement).toBe(items[2])
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Home' })
  expect(document.activeElement).toBe(items[0])
})

test('ein gesperrter Eintrag ist erreichbar, nennt seinen Grund und tut nichts', async () => {
  const { trigger, onSelect } = show()
  fireEvent.click(trigger)
  const item = (await screen.findAllByRole('menuitem'))[1]
  if (!item) return expect.fail('kein zweiter Eintrag')
  expect(item.getAttribute('aria-disabled')).toBe('true')
  expect(item.hasAttribute('disabled')).toBe(false)
  fireEvent.click(item)
  expect(onSelect).not.toHaveBeenCalled()
  expect(screen.getByRole('menu')).toBeTruthy()
})

test('ein Eintrag schließt das Menü, gibt den Fokus an den Knopf und meldet die Wahl', async () => {
  const { trigger, onSelect } = show()
  fireEvent.click(trigger)
  fireEvent.click((await screen.findAllByRole('menuitem'))[0] ?? expect.fail('kein Eintrag'))
  await waitFor(() => expect(onSelect).toHaveBeenCalledWith('a'))
  await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(trigger))
})

test('Esc schließt und gibt den Fokus an den Knopf', async () => {
  const { trigger } = show()
  fireEvent.click(trigger)
  await screen.findAllByRole('menuitem')
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(trigger))
})

// Nacharbeit aus der Bedienprüfung (#765): Menümuster der ARIA-Praxis, gesperrt sichtbar, Gefahr abgesetzt.
test('Einträge sind kein Halt der Tabulatortaste; Tab verlässt das Menü und gibt den Fokus an „Mehr“', async () => {
  const { trigger } = show()
  fireEvent.click(trigger)
  const items = await screen.findAllByRole('menuitem')
  expect(items.map((i) => i.getAttribute('tabindex'))).toEqual(['-1', '-1', '-1'])
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' })
  await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(trigger))
})

test('ein gefährlicher Eintrag steht hinter einem Trennstrich und trägt die Gefahr in der Gestaltung, nicht nur beim Überfahren', async () => {
  const { trigger } = show()
  fireEvent.click(trigger)
  const items = await screen.findAllByRole('menuitem')
  const danger = items[2] ?? expect.fail('kein dritter Eintrag')
  expect(danger.previousElementSibling?.getAttribute('role')).toBe('separator')
  expect(danger.classList.contains('menu-danger')).toBe(true)
  expect(items[1]?.classList.contains('menu-item')).toBe(true)
})

test('am Handy steht der Name des Mietverhältnisses über den Einträgen (für Vorleser nennt ihn der Name des Menüs)', async () => {
  const { trigger } = show()
  fireEvent.click(trigger)
  const menu = await screen.findByRole('menu')
  const title = menu.querySelector('[data-menu-title]') ?? expect.fail('keine Überschrift')
  expect(title.textContent).toBe('Anna Becker')
  expect(title.getAttribute('aria-hidden')).toBe('true')
  expect(title.className).toContain('sm:hidden')
})
