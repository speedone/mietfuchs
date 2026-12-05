// Kalender (#801, PR 8): Adressen und Sätze der Karten „Termine im Kalender“ und „Termine im Kalender abonnieren“.
import { expect, test } from 'vitest'
import { CALENDAR_OWN_TEXT } from '../../shared/calendarTexts.ts'
import { calendarFileHref, feedAddress, feedReachText, FEED_SECRET_TEXT, FILE_SHARE_TEXT, isLoopbackOrigin } from './calendarView'

test('Datei: ab Werk alle Objekte ohne Namen, mit Objekt und mit Namen auf Wunsch', () => {
  expect(calendarFileHref(null, false)).toBe('/api/calendar.ics')
  expect(calendarFileHref('p 1', false)).toBe('/api/calendar.ics?property=p+1')
  expect(calendarFileHref('p1', true)).toBe('/api/calendar.ics?property=p1&names=1')
  expect(calendarFileHref(null, true)).toBe('/api/calendar.ics?names=1')
})

test('Abo: Adresse aus dem Ursprung der Seite und dem Pfad des Servers', () => {
  expect(feedAddress('http://127.0.0.1:17517', `/api/calendar/${'a'.repeat(64)}.ics`)).toBe(`http://127.0.0.1:17517/api/calendar/${'a'.repeat(64)}.ics`)
})

test('Abo: wer die Adresse erreicht, ohne Fachwörter', () => {
  const local = feedReachText({ reachable: 'local', window: false, loopback: true, secure: false })
  expect(local).toContain('nur auf diesem Rechner')
  expect(local).toContain('nicht auf dem Handy')
  const windowLocal = feedReachText({ reachable: 'local', window: true, loopback: true, secure: false })
  expect(windowLocal).toContain('„Zugriff aus dem Heimnetz“')
  const network = feedReachText({ reachable: 'network', window: false, loopback: false, secure: false })
  expect(network).toContain('Heimnetz')
  expect(network).not.toContain('ersetzen')
  // Im Netz erreichbar, aber die Seite selbst über diesen Rechner geöffnet: die Adresse nennt ihn
  expect(feedReachText({ reachable: 'network', window: true, loopback: true, secure: false })).toContain('ersetzen')
  for (const text of [local, windowLocal, network, FEED_SECRET_TEXT, FILE_SHARE_TEXT]) {
    for (const word of ['NKA_', '127.0.0.1', 'localhost', 'Port', 'Server', 'URL', 'ICS', 'iCal']) expect(text).not.toContain(word)
  }
  expect(FEED_SECRET_TEXT).toContain('Wer die Adresse kennt, sieht Ihre Termine')
})

test('Abo: Adresse des eigenen Rechners erkannt', () => {
  expect(isLoopbackOrigin('http://127.0.0.1:17517')).toBe(true)
  expect(isLoopbackOrigin('http://localhost:3001')).toBe(true)
  expect(isLoopbackOrigin('http://[::1]:3001')).toBe(true)
  expect(isLoopbackOrigin('https://192.168.1.20:17517')).toBe(false)
})

// Durchsicht S3, S4, S5: freie Texte, Wechsel der Adresse im Programmfenster, Kalender im Internet, eigenes Zertifikat.
test('Abo und Datei: ehrlich über freie Texte, Programmfenster, Kalender im Internet und Zertifikat', () => {
  expect(FILE_SHARE_TEXT).toContain(CALENDAR_OWN_TEXT)
  expect(FEED_SECRET_TEXT).toContain(CALENDAR_OWN_TEXT)
  const plain = { reachable: 'network' as const, window: false, loopback: false, secure: false }
  for (const reach of [plain, { ...plain, reachable: 'local' as const }]) {
    expect(feedReachText(reach)).toContain('Tragen Sie das Abo im Kalender des Geräts selbst ein; ein Kalender, der im Internet abonniert, erreicht die Adresse nicht.')
  }
  expect(feedReachText(plain)).not.toContain('Neustart')
  const inWindow = feedReachText({ ...plain, window: true })
  expect(inWindow).toContain('Neustart')
  expect(feedReachText(plain)).not.toContain('Zertifikat')
  const secure = feedReachText({ ...plain, secure: true })
  expect(secure).toContain('Zertifikat')
  for (const text of [inWindow, secure]) {
    for (const word of ['NKA_', '127.0.0.1', 'localhost', 'Port', 'Server', 'URL', 'ICS', 'iCal']) expect(text).not.toContain(word)
  }
})
