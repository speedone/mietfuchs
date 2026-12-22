// @vitest-environment jsdom
// Laden je Objekt (#1144): höchstens sechs zugleich, erst vollständig gezeigt, nur Neues und Gescheitertes nachgeladen.
import { afterEach, expect, test } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { PARALLEL_LOADS, useReportParts } from './useReportParts'

afterEach(cleanup)
const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Haus ${i}` }))
const tick = () => act(async () => { await new Promise((ok) => setTimeout(ok, 0)) })

test('höchstens sechs zugleich; bis alles da ist, keine Teile, nur der Fortschritt; Reihenfolge der Auswahl', async () => {
  let running = 0
  let peak = 0
  const open: (() => void)[] = []
  const { result } = renderHook(() => useReportParts(many(9), '2025', async (id) => {
    running += 1
    peak = Math.max(peak, running)
    await new Promise<void>((ok) => open.push(ok))
    running -= 1
    return id.toUpperCase()
  }))
  await tick()
  expect(running).toBe(PARALLEL_LOADS)
  open.splice(0).reverse().forEach((ok) => ok())
  await tick()
  expect(result.current).toMatchObject({ parts: [], fresh: false, progress: '6 von 9 Objekten geladen' })
  open.splice(0).forEach((ok) => ok())
  await waitFor(() => expect(result.current.fresh).toBe(true))
  expect(result.current.parts.map((p) => p.data)).toEqual(many(9).map((p) => p.id.toUpperCase()))
  expect(result.current.progress).toBeNull()
  expect(peak).toBe(PARALLEL_LOADS)
})

test('ein anderes Jahr lädt neu und verwirft die verspätete Antwort des alten', async () => {
  const open = new Map<string, (v: string) => void>()
  const { result, rerender } = renderHook(({ year }) => useReportParts(many(1), year, () => new Promise<string>((ok) => open.set(year, ok))), { initialProps: { year: '2024' } })
  await tick()
  rerender({ year: '2025' })
  await tick()
  await act(async () => { open.get('2025')?.('neu') })
  await act(async () => { open.get('2024')?.('alt') })
  expect(result.current.parts.map((p) => p.data)).toEqual(['neu'])
})

test('scheitern alle, scheitert der Bericht; scheitert eines, steht es in failed und wird allein neu geholt', async () => {
  let bad = new Set(['p0', 'p1'])
  const asked: string[] = []
  const { result } = renderHook(() => useReportParts(many(2), 'x', async (id) => { asked.push(id); if (bad.has(id)) throw new Error(`${id} geht nicht`); return id }))
  await waitFor(() => expect(result.current.state).toMatchObject({ phase: 'failed', message: 'p0 geht nicht' }))
  bad = new Set(['p1'])
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.fresh).toBe(true))
  expect(result.current.failed).toEqual([{ id: 'p1', name: 'Haus 1', error: 'p1 geht nicht' }])
  asked.length = 0
  bad = new Set()
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.parts).toHaveLength(2))
  expect(asked).toEqual(['p1'])
})

test('ein Objekt ohne Namen heißt „Ohne Namen“, geladen und gescheitert', async () => {
  const { result } = renderHook(() => useReportParts([{ id: 'a', name: '' }, { id: 'b', name: ' ' }], 'x', async (id) => { if (id === 'b') throw new Error('kaputt'); return id }))
  await waitFor(() => expect(result.current.fresh).toBe(true))
  expect([result.current.parts[0]?.name, result.current.failed[0]?.name]).toEqual(['Ohne Namen', 'Ohne Namen'])
})
