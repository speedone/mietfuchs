// @vitest-environment jsdom
// Das Feld „Merkmale“ (#1156): tippen, Vorschlag mit Tastatur oder Klick, neuer Begriff mit Enter oder Komma, Marken
// abwählen. Combobox nach dem Muster der APG, Ansage über `role="status"`.
import { useState } from 'react'
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import FeatureField from './FeatureField'

const used = [{ name: 'Balkon', units: 3 }, { name: 'Kamin', units: 1 }]
let last = { features: [] as string[], text: '' }
function Demo({ start = [] }: { start?: string[] }) {
  const [value, setValue] = useState({ features: start, text: '' })
  last = value
  return <FeatureField value={value} used={used} onChange={setValue} />
}
afterEach(cleanup)
const box = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Merkmale' })
const options = () => within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent)
const type = (value: string) => fireEvent.change(box(), { target: { value } })
const key = (k: string) => fireEvent.keyDown(box(), { key: k })

test('zu Beginn zu; Klick öffnet die Vorschläge, die benutzten zuerst mit ihrer Zahl', () => {
  render(<Demo />)
  expect(box().getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(box())
  expect(box().getAttribute('aria-expanded')).toBe('true')
  expect(box().getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id)
  expect(options().slice(0, 3)).toEqual(['Balkon 3 Einheiten', 'Kamin 1 Einheit', 'Dusche Vorschlag'])
})

test('Pfeiltaste und Enter übernehmen einen Vorschlag, die Liste bleibt offen, die Ansage nennt ihn', () => {
  render(<Demo />)
  key('ArrowDown')
  const active = box().getAttribute('aria-activedescendant') ?? ''
  expect(document.getElementById(active)?.textContent).toContain('Balkon')
  expect(document.getElementById(active)?.getAttribute('aria-selected')).toBe('true')
  // Enter gehört dem Feld und löst sonst nichts aus
  expect(key('Enter')).toBe(false)
  expect(last.features).toEqual(['Balkon'])
  expect(screen.getByRole('status').textContent).toBe('„Balkon“ hinzugefügt, 1 Merkmal.')
  expect(box().getAttribute('aria-expanded')).toBe('true')
  expect(options()[0]).toContain('Kamin')
})

test('Klick auf einen Vorschlag; tippen grenzt ein; ein neuer Begriff steht als eigener Eintrag da', () => {
  render(<Demo />)
  type('kam')
  expect(options()).toEqual(['Kamin 1 Einheit', '„kam“ neu anlegen'])
  fireEvent.click(screen.getByRole('option', { name: /^Kamin/ }))
  expect(last).toEqual({ features: ['Kamin'], text: '' })
})

test('Enter und Komma legen einen neuen Begriff an, bekannte in ihrer Schreibweise, Einfügen mit Kommas auch', () => {
  render(<Demo />)
  type('Fußbodenheizung')
  key('Enter')
  type('balkon,')
  type('Sauna, Pool, Kell')
  expect(last).toEqual({ features: ['Fußbodenheizung', 'Balkon', 'Sauna', 'Pool'], text: 'Kell' })
  // Enter ohne Text tut nichts
  type('')
  expect(key('Enter')).toBe(false)
  expect(last.features).toHaveLength(4)
})

test('Enter während einer Eingabe über ein Eingabesystem übernimmt nichts', () => {
  render(<Demo />)
  type('Sauna')
  fireEvent.keyDown(box(), { key: 'Enter', isComposing: true })
  expect(last.features).toEqual([])
})

test('schon Eingetragenes sagt das Feld und nimmt es nicht doppelt; zu lang ist ein Fehler am Feld, der Text bleibt', () => {
  render(<Demo start={['Balkon']} />)
  type('BALKON')
  key('Enter')
  expect(last).toEqual({ features: ['Balkon'], text: '' })
  expect(screen.getByRole('status').textContent).toBe('„Balkon“ steht schon da.')
  type('x'.repeat(41))
  key('Enter')
  expect(last.text).toHaveLength(41)
  expect(box().getAttribute('aria-invalid')).toBe('true')
  expect(screen.getByText(/höchstens 40 Zeichen/)).toBeTruthy()
  type('x')
  expect(box().getAttribute('aria-invalid')).toBeNull()
})

test('Marken lassen sich entfernen, der Fokus geht an die nächste, zuletzt ins Feld', () => {
  render(<Demo start={['Balkon', 'Kamin']} />)
  const remove = (name: string) => screen.getByRole('button', { name: `${name}: Merkmal entfernen` })
  fireEvent.click(remove('Balkon'))
  expect(last.features).toEqual(['Kamin'])
  expect(document.activeElement).toBe(remove('Kamin'))
  expect(screen.getByRole('status').textContent).toBe('„Balkon“ entfernt, 1 Merkmal.')
  fireEvent.click(remove('Kamin'))
  expect(document.activeElement).toBe(box())
  expect(last.features).toEqual([])
})

test('Esc schließt nur die offene Liste, danach gehört es dem Seitenfenster; Verlassen schließt sie auch', () => {
  render(<Demo />)
  fireEvent.click(box())
  expect(key('Escape')).toBe(false)
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(key('Escape')).toBe(true)
  fireEvent.click(box())
  fireEvent.blur(box())
  expect(screen.queryByRole('listbox')).toBeNull()
})

test('Einfügen: Zeilenumbruch, Tab und Semikolon trennen wie ein Komma, ersetzt wird nur das Markierte', () => {
  render(<Demo />)
  const paste = (text: string) => fireEvent.paste(box(), { clipboardData: { getData: () => text } })
  // `false`: Das Feld fügt selbst ein. Eine kopierte Spalte endet mit einem Zeilenumbruch
  expect(paste('Garten\r\nTerrasse\tKeller\n')).toBe(false)
  expect(last).toEqual({ features: ['Garten', 'Terrasse', 'Keller'], text: '' })
  type('Kaminalt')
  box().setSelectionRange(5, 8)
  paste('; Sauna; Whirl')
  expect(last).toEqual({ features: ['Garten', 'Terrasse', 'Keller', 'Kamin', 'Sauna'], text: 'Whirl' })
  // Ohne Trennzeichen fügt der Browser ein wie immer
  expect(paste('pool')).toBe(true)
})
