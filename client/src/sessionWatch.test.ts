// @vitest-environment jsdom
// Das Ende der Sitzung im Blick (#774, sessionWatch.ts) mit einem nachgebauten Server: Die Sitzung endet `IDLE` nach der
// letzten Änderung oder Aktivitätsmeldung, `GET /api/auth` verlängert nicht (wie accessServer.ts, `touches`).
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { watchSession, type SessionWatch } from './sessionWatch'

const IDLE = 60_000
let lastTouch = 0
let pings = 0
let watch: SessionWatch | null = null

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const left = () => lastTouch + IDLE - Date.now()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-04T10:00:00Z'))
  lastTouch = Date.now()
  pings = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/auth/activity' && init?.method === 'POST') {
      if (left() <= 0) return json({ login: true }, 401)
      pings += 1
      lastTouch = Date.now()
      return json({ endsInMs: IDLE })
    }
    if (url === '/api/auth') {
      const base = { mode: 'password', required: true, reachable: 'network' }
      return json(left() <= 0 ? { ...base, signedIn: false } : { ...base, signedIn: true, session: { endsInMs: left(), idleMs: IDLE } })
    }
    throw new Error(`unerwartet: ${url}`)
  }))
})
afterEach(() => {
  watch?.stop()
  watch = null
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function start() {
  const events: string[] = []
  const begin = Date.now()
  const at = () => Math.round((Date.now() - begin) / 1000)
  watch = watchSession({ endsInMs: IDLE, idleMs: IDLE }, {
    onExpired: () => events.push(`abgemeldet nach ${at()} s`),
    onWarn: () => events.push(`gewarnt nach ${at()} s`),
    onUnwarn: () => events.push(`Warnung weg nach ${at()} s`),
  })
  return events
}

test('ohne Nutzung: Vorwarnung kurz vor dem Ende, Anmeldung zum Ende', async () => {
  const events = start()
  await vi.advanceTimersByTimeAsync(IDLE + 1_000)
  expect(events).toEqual(['gewarnt nach 50 s', 'Warnung weg nach 60 s', 'abgemeldet nach 60 s'])
  expect(pings).toBe(0)
})

// #791 (Abnahme 0.20.0): Das Fenster „Bitte melden Sie sich wieder an“ kam später als erwartet. Nachgestellt: Wer die
// Vorwarnung mit „Schließen“ (oder Esc) wegklickt, löste damit die Aktivitätsmeldung aus, und die Sitzung lief eine ganze
// Stufe weiter; „Schließen“ wirkte wie „Angemeldet bleiben“. Betroffen war also der Ablauf, nicht die Anzeige.
test('#791: „Schließen“ in der Vorwarnung verlängert die Sitzung nicht', async () => {
  const events = start()
  await vi.advanceTimersByTimeAsync(51_000)
  expect(events).toEqual(['gewarnt nach 50 s'])
  // Die Vorwarnung, wie App.tsx sie zeigt (LoginDialog.tsx), und der Klick auf „Schließen“ bzw. Esc darin
  const warning = document.createElement('dialog')
  warning.setAttribute('data-session-warning', '')
  const close = document.createElement('button')
  warning.append(close)
  document.body.append(warning)
  close.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  warning.remove()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(pings).toBe(0)
  expect(events).toEqual(['gewarnt nach 50 s', 'Warnung weg nach 60 s', 'abgemeldet nach 60 s'])
})

// #791, beim Nachstellen gefunden: Nach der Frage an den Server setzte `update` den Zeitgeber der Vorwarnung erneut auf
// „jetzt“, denn der Zeitpunkt der Vorwarnung lag schon hinter ihm. Bis zum Ende fragte die Seite `GET /api/auth` in einer
// Schleife und zeigte die Vorwarnung immer wieder, auch gleich nach „Schließen“.
test('#791: die Vorwarnung kommt einmal, und bis zum Ende fragt die Seite den Server nicht in einer Schleife', async () => {
  const events = start()
  await vi.advanceTimersByTimeAsync(55_000)
  expect(events).toEqual(['gewarnt nach 50 s'])
  expect(vi.mocked(fetch).mock.calls.length).toBeLessThanOrEqual(2)
})

// Wer die Seite mit weniger Zeit als dem Vorlauf öffnet, bekommt die Vorwarnung gleich.
test('mit weniger Zeit als dem Vorlauf kommt die Vorwarnung sofort', async () => {
  lastTouch = Date.now() - 55_000
  const events: string[] = []
  watch = watchSession({ endsInMs: 5_000, idleMs: IDLE }, { onExpired: () => events.push('abgemeldet'), onWarn: () => events.push('gewarnt'), onUnwarn: () => events.push('weg') })
  await vi.advanceTimersByTimeAsync(1_000)
  expect(events).toEqual(['gewarnt'])
  await vi.advanceTimersByTimeAsync(5_000)
  expect(events).toEqual(['gewarnt', 'weg', 'abgemeldet'])
})

test('Arbeit auf der Seite nach der Vorwarnung verlängert weiterhin', async () => {
  const events = start()
  await vi.advanceTimersByTimeAsync(51_000)
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
  await vi.advanceTimersByTimeAsync(0)
  expect(pings).toBe(1)
  expect(events).toEqual(['gewarnt nach 50 s', 'Warnung weg nach 51 s'])
})
