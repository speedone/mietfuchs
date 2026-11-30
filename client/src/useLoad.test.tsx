// @vitest-environment jsdom
// useLoad und LoadGate (#758): die vier Zustände, der Wechsel des Abrufs (anderes Objekt) beginnt wieder mit „lädt“, eine
// verspätete Antwort eines früheren Abrufs zählt nicht.
import { afterEach, expect, test } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useCallback, useState } from 'react'
import { combineLoads, useLoad } from './useLoad'
import LoadGate from './components/LoadGate'

afterEach(cleanup)

type Pending = { resolve: () => void, reject: (e: unknown) => void }
const open: Pending[] = []
const slow = (): Promise<void> => new Promise((resolve, reject) => { open.push({ resolve, reject }) })

function Probe() {
  const [which, setWhich] = useState('A')
  const load = useCallback(() => slow(), [which])
  const { state, retry } = useLoad(load)
  return (
    <div>
      <button type="button" onClick={() => setWhich(which === 'A' ? 'B' : 'A')}>wechseln</button>
      <LoadGate state={state} retry={retry} what="die Probe"><p>Inhalt {which}</p></LoadGate>
    </div>
  )
}

test('lädt, dann Inhalt; Fehler mit dem Satz und „Erneut versuchen“, danach Inhalt', async () => {
  open.length = 0
  render(<Probe />)
  expect(screen.getByRole('status').textContent).toContain('Lade die Probe')
  expect(screen.queryByText('Inhalt A')).toBeNull()
  await act(async () => { open[0]?.reject(new Error('Die Datenbank ist gesperrt.')) })
  expect(screen.getByText('Nicht geladen: die Probe')).toBeTruthy()
  expect(screen.getByText('Die Datenbank ist gesperrt.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  expect(screen.getByRole('status').textContent).toContain('Lade die Probe')
  await act(async () => { open[1]?.resolve() })
  expect(screen.getByText('Inhalt A')).toBeTruthy()
})

test('ein anderer Abruf innerhalb der Seite lässt den Stand stehen, scheitert er, steht der Fehler da; die späte Antwort des alten zählt nicht', async () => {
  open.length = 0
  render(<Probe />)
  await act(async () => { open[0]?.resolve() })
  expect(screen.getByText('Inhalt A')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'wechseln' }))
  // Kein Blinken: Die Seite lädt im Hintergrund weiter
  expect(screen.getByText('Inhalt B')).toBeTruthy()
  expect(screen.queryByRole('status')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'wechseln' }))
  await act(async () => { open[1]?.reject(new Error('Der zweite Abruf kam zu spät.')) })
  // Die Antwort des zweiten Abrufs (B) kam zu spät und zählt nicht
  expect(screen.queryByText('Nicht geladen: die Probe')).toBeNull()
  await act(async () => { open[2]?.reject(new Error('Gesperrt.')) })
  expect(screen.getByText('Nicht geladen: die Probe')).toBeTruthy()
  expect(screen.getByText('Gesperrt.')).toBeTruthy()
  // Nach einem Fehler wechselt die Seite beim Wiederholen wieder auf „Lade …“
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  expect(screen.getByRole('status').textContent).toContain('Lade die Probe')
})

test('combineLoads: ein Fehler gewinnt, dann „lädt“, sonst fertig', () => {
  const failed = { phase: 'failed', message: 'x' } as const
  expect(combineLoads({ phase: 'ready' }, { phase: 'loading' }).phase).toBe('loading')
  expect(combineLoads({ phase: 'loading' }, failed).phase).toBe('failed')
  expect(combineLoads({ phase: 'ready' }, { phase: 'ready' }).phase).toBe('ready')
})
