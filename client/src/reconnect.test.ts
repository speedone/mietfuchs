// @vitest-environment jsdom
// #758 a): Bei dauerhaft nicht erreichbarem Mietfuchs fragte die Seite endlos alle 2 s, auch im verborgenen Tab. Jetzt
// wächst der Abstand bis 30 s, im verborgenen Tab ruht die Frage, und beim Sichtbarwerden fragt sie sofort einmal.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { RECONNECT_FIRST_MS, RECONNECT_MAX_MS, watchReconnect } from './reconnect'

let hidden = false
beforeEach(() => {
  vi.useFakeTimers()
  hidden = false
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
})
afterEach(() => {
  vi.useRealTimers()
})

const setHidden = (value: boolean) => {
  hidden = value
  document.dispatchEvent(new Event('visibilitychange'))
}

test('der Abstand wächst 2, 4, 8, 16 und bleibt bei 30 Sekunden', async () => {
  const ask = vi.fn(async () => null)
  const stop = watchReconnect(ask, () => {})
  const times: number[] = []
  let last = 0
  ask.mockImplementation(async () => { times.push(Date.now() - last); last = Date.now(); return null })
  last = Date.now()
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  stop()
  expect(times.slice(0, 6)).toEqual([2000, 4000, 8000, 16000, 30000, 30000])
  expect(RECONNECT_FIRST_MS).toBe(2000)
  expect(RECONNECT_MAX_MS).toBe(30000)
  // In fünf Minuten höchstens 13 Fragen statt 150
  expect(times.length).toBeLessThanOrEqual(13)
})

test('im verborgenen Tab ruht die Frage, beim Sichtbarwerden fragt die Seite sofort einmal', async () => {
  const ask = vi.fn(async () => null)
  const stop = watchReconnect(ask, () => {})
  await vi.advanceTimersByTimeAsync(2000)
  expect(ask).toHaveBeenCalledTimes(1)
  setHidden(true)
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  expect(ask).toHaveBeenCalledTimes(1)
  setHidden(false)
  await vi.advanceTimersByTimeAsync(0)
  expect(ask).toHaveBeenCalledTimes(2)
  stop()
})

test('antwortet Mietfuchs, meldet es sich einmal mit der Antwort und fragt nicht weiter', async () => {
  const answers: (string | null)[] = [null, null, 'da']
  const ask = vi.fn(async () => answers.shift() ?? null)
  const back = vi.fn()
  watchReconnect(ask, back)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(back).toHaveBeenCalledTimes(1)
  expect(back).toHaveBeenCalledWith('da')
  expect(ask).toHaveBeenCalledTimes(3)
})

test('beendet, fragt es nicht mehr und hört nicht mehr auf die Sichtbarkeit', async () => {
  const ask = vi.fn(async () => null)
  const stop = watchReconnect(ask, () => {})
  stop()
  await vi.advanceTimersByTimeAsync(60_000)
  setHidden(true)
  setHidden(false)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(ask).not.toHaveBeenCalled()
})
