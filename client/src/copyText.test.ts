// @vitest-environment jsdom
// Kopieren in die Zwischenablage (#528, Rückmeldung zur Kopplung): Über http im Heimnetz oder mit einem Zertifikat,
// dem der Browser nicht traut, fehlt navigator.clipboard (nur in sicherem Kontext). Dann kopiert ein verstecktes
// Textfeld mit execCommand('copy').
import { afterEach, expect, test, vi } from 'vitest'
import { copyText } from './copyText'

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })

function stubExec(result: boolean) {
  const seen: string[] = []
  const exec = vi.fn((cmd: string) => {
    const field = document.querySelector('textarea')
    seen.push(`${cmd}:${field?.value ?? ''}:${document.activeElement === field}`)
    return result
  })
  Object.defineProperty(document, 'execCommand', { value: exec, configurable: true })
  return seen
}

test('mit Zwischenablage des Browsers: writeText', async () => {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const seen = stubExec(true)
  expect(await copyText('ABCD-EFGH')).toBe(true)
  expect(writeText).toHaveBeenCalledWith('ABCD-EFGH')
  expect(seen).toEqual([])
})

test('ohne Zwischenablage (http im Heimnetz): verstecktes Textfeld, danach wieder weg', async () => {
  vi.stubGlobal('navigator', {})
  const seen = stubExec(true)
  const button = document.createElement('button')
  document.body.append(button)
  button.focus()
  expect(await copyText('ABCD-EFGH')).toBe(true)
  expect(seen).toEqual(['copy:ABCD-EFGH:true'])
  expect(document.querySelector('textarea')).toBeNull()
  // der Fokus kehrt zum Knopf zurück
  expect(document.activeElement).toBe(button)
})

test('writeText abgelehnt: ebenfalls das Textfeld', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => { throw new Error('NotAllowedError') }) } })
  const seen = stubExec(true)
  expect(await copyText('x')).toBe(true)
  expect(seen).toEqual(['copy:x:true'])
})

test('geht beides nicht: false', async () => {
  vi.stubGlobal('navigator', {})
  stubExec(false)
  expect(await copyText('x')).toBe(false)
  Object.defineProperty(document, 'execCommand', { value: () => { throw new Error('nein') }, configurable: true })
  expect(await copyText('x')).toBe(false)
  expect(document.querySelector('textarea')).toBeNull()
})

// Durchsicht: iOS Safari markiert mit select() allein nichts, dann kopiert execCommand nichts (iPhone über http im Heimnetz)
test('markiert den ganzen Text auch mit setSelectionRange', async () => {
  vi.stubGlobal('navigator', {})
  const ranges: [number | null, number | null][] = []
  const original = HTMLTextAreaElement.prototype.setSelectionRange
  HTMLTextAreaElement.prototype.setSelectionRange = function (start: number | null, end: number | null) { ranges.push([start, end]); return original.call(this, start, end) }
  try {
    stubExec(true)
    expect(await copyText('ABCD-EFGH')).toBe(true)
  } finally {
    HTMLTextAreaElement.prototype.setSelectionRange = original
  }
  expect(ranges).toContainEqual([0, 9])
})

// #1134, Durchsicht: Ein offener modaler Dialog macht alles außerhalb inert. Das Hilfsfeld hing an body, bekam keinen Fokus,
// und execCommand meldete trotzdem Erfolg. jsdom kennt inert nicht, hier nachgestellt; echt prüft es browser-check.mjs.
test('im modalen Dialog steht das Textfeld im Dialog; ohne Fokus kein Erfolg', async () => {
  vi.stubGlobal('navigator', {})
  stubExec(true)
  document.body.innerHTML = '<dialog><button>Kopieren</button></dialog>'
  const dialog = document.querySelector('dialog')!
  dialog.showModal()
  ;(document.activeElement as HTMLElement | null)?.blur()
  const focus = HTMLElement.prototype.focus
  let blocked = false
  HTMLElement.prototype.focus = function (o?: FocusOptions) { if (!blocked && dialog.contains(this)) focus.call(this, o) }
  try {
    // Safari gibt einem angeklickten Knopf keinen Fokus: Auch dann zählt der offene Dialog
    expect(await copyText('x')).toBe(true)
    dialog.querySelector('button')!.focus()
    expect(await copyText('x')).toBe(true)
    expect(document.activeElement?.textContent).toBe('Kopieren')
    blocked = true
    expect(await copyText('x')).toBe(false)
  } finally {
    HTMLElement.prototype.focus = focus
  }
  expect(document.querySelector('textarea')).toBeNull()
})
