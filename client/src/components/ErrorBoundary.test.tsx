// @vitest-environment jsdom
// #1134: Wirft ein Teil beim Zeichnen, bleibt der Rest stehen, und es steht da, was zu tun ist.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { AppErrorBoundary, PageErrorBoundary, WindowErrorBoundary } from './ErrorBoundary'
import Drawer from './Drawer'
import { UIProvider } from './feedback'
import { OpenFormScope, hasOpenForm } from '../testing/openForm'

let broken: unknown = null
function Part() {
  if (broken) throw broken
  return <><h1>Kosten</h1><button type="button">Speichern</button></>
}
beforeEach(() => {
  broken = null
  // React meldet den gefangenen Fehler zusätzlich auf der Konsole
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

test('die Seite: ein Satz in Laienworten, Neu laden, Meldung mit Version; nur der Text ist die Ansage', () => {
  broken = new TypeError('x is undefined')
  const reload = vi.fn()
  render(<PageErrorBoundary resetKey="kosten" place="Kosten" reloadPage={reload}><Part /></PageErrorBoundary>)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Diese Seite lässt sich gerade nicht anzeigen')
  const alert = screen.getByRole('alert')
  expect(alert.textContent).toMatch(/gespeicherten Daten sind davon nicht betroffen/)
  expect(alert.textContent).toMatch(/noch nicht gespeichert/)
  expect(alert.textContent).not.toMatch(/undefined/)
  const report = screen.getByTestId('crash-report').textContent ?? ''
  expect(report).toMatch(/^Mietfuchs \d+\.\d+\.\d+/)
  expect(report).toMatch(/Seite: Kosten/)
  expect(report).toMatch(/TypeError: x is undefined/)
  expect(screen.getByText(/lesen Sie sie vorher durch/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Neu laden' }))
  expect(reload).toHaveBeenCalledTimes(1)
})

test('der Fokus geht an den Titel, wenn er mit der Seite verloren ging, sonst bleibt er', () => {
  broken = new Error('x')
  const first = render(<PageErrorBoundary resetKey="a"><Part /></PageErrorBoundary>)
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }))
  first.unmount()
  const tree = (show: boolean) => <><button type="button">Menü</button><PageErrorBoundary resetKey="a">{show && <Part />}</PageErrorBoundary></>
  const { rerender } = render(tree(false))
  screen.getByRole('button', { name: 'Menü' }).focus()
  rerender(tree(true))
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Menü' }))
})

test('„Erneut versuchen“ zeichnet die Seite neu; scheitert es wieder, steht das da', () => {
  broken = new Error('x')
  const onRetry = vi.fn()
  render(<PageErrorBoundary resetKey="a" onRetry={onRetry}><Part /></PageErrorBoundary>)
  expect(screen.queryByText(/erneute Versuch/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  expect(screen.getByRole('alert').textContent).toMatch(/Auch der erneute Versuch ist gescheitert/)
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }))
  broken = null
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Kosten')
  expect(onRetry).toHaveBeenCalledTimes(2)
})

test('ein anderer Schlüssel setzt zurück, derselbe nicht', () => {
  broken = new Error('x')
  const { rerender } = render(<PageErrorBoundary resetKey="a"><Part /></PageErrorBoundary>)
  broken = null
  rerender(<PageErrorBoundary resetKey="a"><Part /></PageErrorBoundary>)
  expect(screen.queryByRole('alert')).toBeTruthy()
  rerender(<PageErrorBoundary resetKey="b"><Part /></PageErrorBoundary>)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Kosten')
})

test('ein fehlender Programmteil: aktualisiert, neu laden, kein erneuter Versuch', () => {
  broken = new TypeError('Failed to fetch dynamically imported module: http://x/assets/a.js')
  render(<PageErrorBoundary resetKey="a"><Part /></PageErrorBoundary>)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Bitte laden Sie Mietfuchs neu')
  expect(screen.getByRole('alert').textContent).toMatch(/aktualisiert/)
  expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).toBeNull()
})

test('kopieren: Erfolg und Misserfolg stehen neben dem Knopf, auch ohne Mitteilungen der App', async () => {
  broken = new Error('x')
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { userAgent: 'Testbrowser', clipboard: { writeText } })
  try {
    render(<AppErrorBoundary><Part /></AppErrorBoundary>)
    fireEvent.click(screen.getByRole('button', { name: 'Fehlermeldung kopieren' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Kopiert.'))
    expect(writeText).toHaveBeenCalledWith(screen.getByTestId('crash-report').textContent)
    writeText.mockRejectedValue(new Error('nein'))
    fireEvent.click(screen.getByRole('button', { name: 'Fehlermeldung kopieren' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/von Hand/))
  } finally {
    vi.unstubAllGlobals()
  }
})

test('die äußere Grenze zeichnet einen eigenen Hauptbereich', () => {
  broken = new Error('x')
  render(<AppErrorBoundary><Part /></AppErrorBoundary>)
  expect(screen.getByRole('main')).toBeTruthy()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Mietfuchs lässt sich gerade nicht anzeigen')
})

// Ein Seitenfenster mit geändertem Formular und laufendem Druck, dessen Inhalt beim Tippen wirft
function PageWithWindow() {
  const [text, setText] = useState('')
  useEffect(() => {
    document.body.classList.add('print-list')
    return () => document.body.classList.remove('print-list')
  }, [])
  return <Drawer open title="Zahlung anlegen" value={text} onClose={() => {}}><label>Betrag <input value={text} onChange={(e) => setText(e.target.value)} /></label>{text === 'xx' && <Part />}</Drawer>
}
test('ein Fehler in einem Seitenfenster lässt weder Sperre noch offenes Formular noch Druckklasse zurück', () => {
  render(<UIProvider><OpenFormScope><PageErrorBoundary resetKey="a"><PageWithWindow /></PageErrorBoundary></OpenFormScope></UIProvider>)
  fireEvent.input(screen.getByLabelText('Betrag'), { target: { value: 'x' } })
  expect(document.body.style.overflow).toBe('hidden')
  expect(hasOpenForm()).toBe(true)
  broken = new Error('x')
  act(() => { fireEvent.input(screen.getByLabelText('Betrag'), { target: { value: 'xx' } }) })
  expect(screen.getByRole('heading', { level: 1 })).toBeTruthy()
  expect(document.querySelector('dialog')).toBeNull()
  expect(document.body.style.overflow).toBe('')
  expect(document.body.classList.contains('print-list')).toBe(false)
  expect(hasOpenForm()).toBe(false)
})

test('ein Fenster der Schale: der Fehler steht in einem Fenster, die App dahinter bleibt, Schließen meldet sich', () => {
  broken = new Error('x')
  const onClose = vi.fn()
  const { rerender } = render(<UIProvider><p>App</p><WindowErrorBoundary open onClose={onClose}><Part /></WindowErrorBoundary></UIProvider>)
  expect(screen.getByText('App')).toBeTruthy()
  expect(screen.getByRole('dialog', { name: 'Dieses Fenster lässt sich gerade nicht anzeigen' })).toBeTruthy()
  fireEvent.click(screen.getAllByRole('button', { name: 'Schließen' })[0]!)
  expect(onClose).toHaveBeenCalled()
  broken = null
  rerender(<UIProvider><p>App</p><WindowErrorBoundary open={false} onClose={onClose}><Part /></WindowErrorBoundary></UIProvider>)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Kosten')
})
