// #1134: was nach einem Fehler beim Zeichnen zum Kopieren dasteht, und welcher Fall es ist.
import { describe, expect, test } from 'vitest'
import { version } from '../package.json'
import { crashKind, crashReport, isChunkError } from './crashReport'
import { errorText } from './api'
import { OFFLINE_TEXT } from './access'

// Über eine Variable wie in uiRules.test.ts: Der Client kennt die Typen von Node nicht
const fsModule = 'node:fs'
const fs = await import(/* @vite-ignore */ fsModule) as { readFileSync(file: URL, encoding: 'utf8'): string }

const CHUNK = [
  'Failed to fetch dynamically imported module: http://192.168.1.20:3001/assets/pdf-abc.js',
  'error loading dynamically imported module: http://192.168.1.20:3001/assets/pdf-abc.js',
  'Importing a module script failed.',
  'Unable to preload CSS for /assets/index-abc.css',
]

describe('Art des Fehlers', () => {
  test('ein fehlender Programmteil wird in allen drei Browsern erkannt', () => {
    for (const m of CHUNK) expect(isChunkError(new TypeError(m)), m).toBe(true)
    expect(crashKind(new TypeError(CHUNK[0]))).toBe('chunk')
    expect(isChunkError(new TypeError('Failed to fetch'))).toBe(false)
    expect(isChunkError('Importing a module script failed.')).toBe(false)
  })
  test('ein von außen veränderter Seiteninhalt (Übersetzung) ist ein eigener Fall', () => {
    const e = new DOMException("Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.", 'NotFoundError')
    expect(crashKind(e)).toBe('foreignDom')
    expect(crashKind(new DOMException('Ein Eintrag fehlt', 'NotFoundError'))).toBe('render')
    expect(crashKind(new Error('x'))).toBe('render')
  })
  test('in einer Meldung heißt der fehlende Programmteil nicht „nicht erreichbar“', () => {
    for (const m of CHUNK) {
      expect(errorText(new TypeError(m))).toMatch(/Laden Sie die Seite neu/)
      expect(errorText(new TypeError(m))).not.toBe(OFFLINE_TEXT)
    }
    expect(errorText(new TypeError('Failed to fetch'))).toBe(OFFLINE_TEXT)
  })
})

describe('Bericht zum Kopieren', () => {
  const error = (message: string, stack: string) => Object.assign(new TypeError(message), { stack })
  test('nennt Version, Seite, Browser, Meldung und Stellen im Programm', () => {
    const text = crashReport(error('x is undefined', 'TypeError: x is undefined\n    at Zl (http://192.168.1.20:3001/assets/index-abc.js:12:345)\n    at ee (http://192.168.1.20:3001/assets/index-abc.js:1:2)'), { place: 'Kosten', userAgent: 'Testbrowser' })
    expect(text.split('\n')).toEqual([`Mietfuchs ${version}`, 'Seite: Kosten', 'Browser: Testbrowser', 'TypeError: x is undefined', 'at Zl (/assets/index-abc.js:12:345)', 'at ee (/assets/index-abc.js:1:2)'])
  })
  test('auch der Aufbau von Firefox und Safari', () => {
    expect(crashReport(error('x', 'Zl@https://haus.example:3001/assets/index-abc.js:12:345\n'), { userAgent: '' })).toBe(`Mietfuchs ${version}\nTypeError: x\nZl@/assets/index-abc.js:12:345`)
  })
  test('ohne Adresse des Rechners, ohne Anfrageteil, gekürzt', () => {
    const text = crashReport(error(`Fehler bei https://haus.example:3001/uploads/a.pdf?property=geheim ${'z'.repeat(2000)}`, Array.from({ length: 40 }, (_, i) => `at f${i} (http://haus.example/a.js?t=1:1:${i})`).join('\n')), { userAgent: '' })
    expect(text).not.toMatch(/haus\.example|geheim|\?t=/)
    expect(text.length).toBeLessThan(1200)
    expect(text.split('\n').length).toBeLessThanOrEqual(10)
  })
  test('was kein Error ist, steht als Text da und wirft nicht', () => {
    expect(crashReport('kaputt', { userAgent: '' })).toContain('kaputt')
    expect(crashReport(null, { userAgent: '' })).toContain('null')
    expect(crashReport(Object.create(null), { userAgent: '' })).toContain('Unbekannter Fehler')
  })
})

test('index.html: Hinweis vor dem Start ohne eingebettetes Skript (CSP), Übersetzung aus', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  expect(html).toMatch(/<html[^>]*translate="no"/)
  expect(html.match(/<script/g)).toHaveLength(1)
  expect(html).toMatch(/<div id="root">[\s\S]*noch nicht gestartet[\s\S]*<\/div>/)
})
