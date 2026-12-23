// @vitest-environment jsdom
// Auswahl der Art von Arbeitskosten (#698): Angezeigt wird, was gilt; ein Vorschlag wird genannt, aber nie still gewählt.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Labor35aKindField from './Labor35aKindField'

afterEach(cleanup)

test('ohne Angabe steht „Nicht angegeben“, der Vorschlag gilt erst auf Klick', () => {
  const onChange = vi.fn()
  render(<Labor35aKindField value="" suggested="handwerk" onChange={onChange} />)
  const select = screen.getByRole('combobox', { name: 'Art der Arbeitskosten' })
  expect(select).toHaveProperty('value', '')
  expect(screen.getByText(/Vorschlag: Handwerkerleistung/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Übernehmen/ }))
  expect(onChange).toHaveBeenCalledWith('handwerk')
  fireEvent.change(select, { target: { value: 'beschaeftigung' } })
  expect(onChange).toHaveBeenLastCalledWith('beschaeftigung')
})

test('mit Angabe kein Vorschlag; in der Tabelle trägt das Feld denselben Namen', () => {
  render(<Labor35aKindField compact value="dienstleistung" suggested="handwerk" onChange={() => {}} />)
  expect(screen.getByRole('combobox', { name: 'Art der Arbeitskosten' })).toHaveProperty('value', 'dienstleistung')
  expect(screen.queryByRole('button')).toBeNull()
})
