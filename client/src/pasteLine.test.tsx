// @vitest-environment jsdom
// Praxistest 0.22: Eine mehrzeilig eingefügte Anschrift verlor im einzeiligen Feld ihren Umbruch; jetzt wird er ein Komma,
// und die Anschrift gilt für die Rechnung als vollständig.
import { afterEach, expect, test } from 'vitest'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { pasteAsLine } from './pasteLine'
import { addressFieldGap, addressGap, pastedAsLine } from '../../shared/invoiceAddress.ts'

afterEach(cleanup)

function Probe() {
  const [v, setV] = useState('')
  return <input aria-label="Anschrift" value={v} onChange={(e) => setV(e.target.value)} onPaste={pasteAsLine(setV)} />
}

test('Umbrüche beim Einfügen werden Kommas', () => {
  render(<Probe />)
  const input = screen.getByLabelText('Anschrift') as HTMLInputElement
  fireEvent.paste(input, { clipboardData: { getData: () => 'Lindenweg 2\r\n12345 Musterstadt\n' } })
  expect(input.value).toBe('Lindenweg 2, 12345 Musterstadt')
  expect(addressGap(input.value)).toBeNull()
})

test('was an der Anschrift fehlt', () => {
  expect(pastedAsLine('A\n\nB')).toBe('A, B')
  expect(addressGap('')).toBeNull()
  expect(addressGap('Lindenweg 2')).toMatch(/Postleitzahl und Ort fehlen/)
  expect(addressGap('12345 Musterstadt')).toBe('Straße und Hausnummer fehlen')
  expect(addressGap('Lindenweg 2 12345 Musterstadt')).toBeNull()
})

test('Hinweis am Feld nur mit Umsatzsteuer', () => {
  expect(addressFieldGap('Lindenweg 2', false)).toBeUndefined()
  expect(addressFieldGap('Lindenweg 2', true)).toMatch(/^Für eine Rechnung unvollständig: Postleitzahl und Ort fehlen/)
  expect(addressFieldGap('Lindenweg 2, 12345 Musterstadt', true)).toBeUndefined()
})
