// @vitest-environment jsdom
// Die Nachbildung von `<dialog>` und Popover (testing/dialog.ts) sendet `close` als eigene Aufgabe nach `close()`
// (#942). Läuft der Zeitgeber erst nach dem Abbau von jsdom am Ende einer Testdatei, ist das globale `Event` (und
// mit ihm `document.defaultView.Event`, unter vitest dasselbe Objekt) wieder das von Node; jsdom warf dann
// „parameter 1 is not of type 'Event'“, und vitest brach den ganzen Lauf mit einem Unhandled Error ab.
import { afterEach, expect, test, vi } from 'vitest'
import { endDialogEvents } from './dialog'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

test('close() sendet `close` weiter asynchron, wie der Browser', () => {
  vi.useFakeTimers()
  const dialog = document.createElement('dialog')
  document.body.append(dialog)
  dialog.showModal()
  const closed = vi.fn()
  dialog.addEventListener('close', closed)
  dialog.close()
  expect(dialog.open).toBe(false)
  expect(closed).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(closed).toHaveBeenCalledTimes(1)
})

test('ein verspätetes `close` wirft nicht, wenn das globale `Event` nicht mehr zum Fenster gehört', () => {
  vi.useFakeTimers()
  const dialog = document.createElement('dialog')
  document.body.append(dialog)
  dialog.showModal()
  const closed = vi.fn()
  dialog.addEventListener('close', closed)
  dialog.close()
  // So sieht es nach dem Abbau von jsdom aus: `Event` ist wieder das von Node.
  vi.stubGlobal('Event', class ForeignEvent {})
  expect(() => vi.runAllTimers()).not.toThrow()
  expect(closed).toHaveBeenCalledTimes(1)
})

test('nach dem Ende der Datei sendet kein Dialog mehr `close`', () => {
  vi.useFakeTimers()
  const dialog = document.createElement('dialog')
  document.body.append(dialog)
  dialog.showModal()
  const closed = vi.fn()
  dialog.addEventListener('close', closed)
  dialog.close()
  endDialogEvents()
  vi.runAllTimers()
  expect(closed).not.toHaveBeenCalled()
})

test('Popover senden `toggle` auch mit fremdem globalem `Event`', async () => {
  const popover = document.createElement('div')
  popover.setAttribute('popover', 'auto')
  document.body.append(popover)
  const toggles: string[] = []
  popover.addEventListener('toggle', (e) => toggles.push((e as Event & { newState: string }).newState))
  vi.stubGlobal('Event', class ForeignEvent {})
  expect(() => popover.showPopover()).not.toThrow()
  expect(() => popover.hidePopover()).not.toThrow()
  await Promise.resolve()
  expect(toggles).toEqual(['open', 'closed'])
})
