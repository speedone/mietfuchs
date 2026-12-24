// @vitest-environment jsdom
// useLoad und LoadGate (#758): die Zustände; die letzte ANTWORT zählt (ein überholter Abruf wird abgebrochen und setzt
// nichts); bei anderer Auswahl steht der alte Inhalt nicht bedienbar da, nach dem Speichern derselben Auswahl bedienbar;
// „Lade …“ erst nach 200 ms.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useCallback, useState } from 'react'
import { combineLoads, READY, useLoad } from './useLoad'
import LoadGate from './components/LoadGate'

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: false }) })
afterEach(() => { cleanup(); vi.useRealTimers() })

type Pending = { signal: AbortSignal, resolve: (data: string) => void, reject: (e: unknown) => void }
const open: Pending[] = []

// Eine Seite, wie die Seiten sie schreiben: Der Abruf setzt den Zustand nur, solange sein Signal gilt
function Probe({ onReload }: { onReload?: (reload: () => Promise<void>) => void }) {
  const [which, setWhich] = useState('A')
  const [data, setData] = useState('')
  const load = useCallback((signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    open.push({
      signal,
      resolve: (d) => { if (!signal.aborted) setData(`${which}:${d}`); resolve() },
      reject,
    })
  }), [which])
  const { state, retry, reload } = useLoad(load)
  onReload?.(reload)
  return (
    <div>
      <button type="button" onClick={() => setWhich(which === 'A' ? 'B' : 'A')}>wechseln</button>
      <LoadGate state={state} retry={retry} what="die Probe"><p>Inhalt {data}</p><button type="button">Bedienen</button></LoadGate>
    </div>
  )
}

const settle = async (i: number, data = 'x') => { await act(async () => { open[i]?.resolve(data) }) }

test('lädt, dann Inhalt; Fehler mit dem Satz und „Erneut versuchen“, danach Inhalt', async () => {
  open.length = 0
  render(<Probe />)
  expect(screen.queryByText('Inhalt A:x')).toBeNull()
  expect(document.querySelector('[data-load-state="loading"]')?.hasAttribute('data-load-first')).toBe(true)
  await act(async () => { open[0]?.reject(new Error('Die Datenbank ist gesperrt.')) })
  expect(screen.getByText('Nicht geladen: die Probe')).toBeTruthy()
  expect(screen.getByText('Die Datenbank ist gesperrt.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  expect(document.querySelector('[data-load-state="loading"]')).toBeTruthy()
  // Nach einem Fehler hat der Nutzer die Seite schon bedient: Ein Bericht blendet dann nichts mehr aus (#1273, tables.css)
  expect(document.querySelector('[data-load-first]')).toBeNull()
  await settle(1)
  expect(screen.getByText('Inhalt A:x')).toBeTruthy()
})

test('die letzte Antwort gewinnt: zwei Abrufe, die beide Daten liefern, in falscher Reihenfolge', async () => {
  open.length = 0
  render(<Probe />)
  await settle(0)
  fireEvent.click(screen.getByRole('button', { name: 'wechseln' })) // B, Abruf 1
  fireEvent.click(screen.getByRole('button', { name: 'wechseln' })) // A, Abruf 2
  expect(open[1]?.signal.aborted).toBe(true)
  // Abruf 2 (die letzte Anfrage) antwortet zuerst, Abruf 1 danach mit Daten: sie dürfen nichts setzen
  await settle(2, 'neu')
  await settle(1, 'alt')
  expect(screen.getByText('Inhalt A:neu')).toBeTruthy()
  expect(screen.queryByText(/B:alt/)).toBeNull()
})

test('bei anderer Auswahl steht der alte Inhalt nicht bedienbar da, nach der Antwort bedienbar', async () => {
  open.length = 0
  render(<Probe />)
  await settle(0)
  const area = () => screen.getByText('Bedienen').closest('[inert]')
  expect(area()).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'wechseln' }))
  // inert sofort, „Lade …“ erst nach 200 ms
  expect(area()).toBeTruthy()
  const line = () => document.querySelector<HTMLElement>('[data-load-state="refreshing"]')
  expect(line()?.style.visibility).toBe('hidden')
  await act(async () => { vi.advanceTimersByTime(250) })
  expect(line()?.style.visibility).toBe('')
  expect(area()?.getAttribute('aria-busy')).toBe('true')
  await settle(1, 'B')
  expect(area()).toBeNull()
  expect(line()).toBeNull()
  expect(screen.getByText('Inhalt B:B')).toBeTruthy()
})

test('ein schnelles Laden blinkt nicht: vor 200 ms keine sichtbare Zeile', async () => {
  open.length = 0
  render(<Probe />)
  const first = document.querySelector<HTMLElement>('[data-load-state="loading"]')
  expect(first?.style.visibility).toBe('hidden')
  await act(async () => { vi.advanceTimersByTime(150) })
  expect(first?.style.visibility).toBe('hidden')
  await act(async () => { vi.advanceTimersByTime(100) })
  expect(document.querySelector<HTMLElement>('[data-load-state="loading"]')?.style.visibility).toBe('')
})

test('reload (nach dem Speichern, dieselbe Auswahl) lässt den Inhalt bedienbar', async () => {
  open.length = 0
  let reload: () => Promise<void> = async () => {}
  render(<Probe onReload={(r) => { reload = r }} />)
  await settle(0)
  await act(async () => { void reload() })
  expect(screen.getByText('Bedienen').closest('[inert]')).toBeNull()
  expect(document.querySelector('[data-load-state]')).toBeNull()
  await settle(1, 'frisch')
  expect(screen.getByText('Inhalt A:frisch')).toBeTruthy()
})

test('ein Reload überholt einen laufenden Abruf, und dessen Antwort zählt nicht', async () => {
  open.length = 0
  let reload: () => Promise<void> = async () => {}
  render(<Probe onReload={(r) => { reload = r }} />)
  await settle(0)
  fireEvent.click(screen.getByRole('button', { name: 'wechseln' })) // B lädt (Abruf 1)
  await act(async () => { void reload() }) // Reload (Abruf 2) überholt ihn
  expect(open[1]?.signal.aborted).toBe(true)
  await settle(2, 'jetzt')
  await settle(1, 'veraltet')
  expect(screen.getByText('Inhalt B:jetzt')).toBeTruthy()
  expect(screen.getByText('Bedienen').closest('[inert]')).toBeNull()
})

test('scheitert das Auffrischen, bleibt der alte Inhalt (nicht bedienbar) mit dem Fehler und „Erneut versuchen“', async () => {
  open.length = 0
  render(<Probe />)
  await settle(0)
  fireEvent.click(screen.getByRole('button', { name: 'wechseln' }))
  await act(async () => { open[1]?.reject(new Error('Gesperrt.')) })
  expect(screen.getByText('Inhalt A:x')).toBeTruthy()
  expect(screen.getByText('Bedienen').closest('[inert]')).toBeTruthy()
  expect(screen.getByText(/Nicht aktualisiert: die Probe/)).toBeTruthy()
  expect(screen.getByText(/Gesperrt\./)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  await settle(2, 'B')
  expect(screen.getByText('Inhalt B:B')).toBeTruthy()
  expect(screen.queryByText(/Nicht aktualisiert/)).toBeNull()
})

test('der Fehler wird angesagt (role="alert") und nur einmal', async () => {
  open.length = 0
  render(<Probe />)
  await act(async () => { open[0]?.reject(new Error('Kaputt.')) })
  expect(screen.getAllByRole('alert')).toHaveLength(1)
})

test('combineLoads: ein Fehler gewinnt, dann „lädt“, sonst fertig; inert und Fehler setzen sich durch', () => {
  const failed = { phase: 'failed', message: 'x' } as const
  expect(combineLoads(READY, { phase: 'loading' }).phase).toBe('loading')
  expect(combineLoads({ phase: 'loading' }, failed).phase).toBe('failed')
  expect(combineLoads(READY, READY)).toEqual(READY)
  const stale = { phase: 'ready', inert: true, loading: false, error: 'e' } as const
  expect(combineLoads(READY, stale)).toEqual(stale)
})
