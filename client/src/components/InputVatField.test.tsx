// @vitest-environment jsdom
// Enthaltene Umsatzsteuer (#316, Plan S1-4.3): Jedes Auswahlfeld zeigt den gespeicherten Wert, auch einen Satz, den die
// Knöpfe heute nicht nennen (16 % aus 2020 bei einem Rechnungsdatum in 2026).
import { afterEach, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { inputVatFormOf, INPUT_VAT_LABEL } from '../inputVatForm'
import InputVatField from './InputVatField'

afterEach(cleanup)

const show = (stored: Parameters<typeof inputVatFormOf>[0], category = 'Hauswart') =>
  render(<InputVatField form={inputVatFormOf(stored)} onChange={() => {}} category={category} costKey="area" serviceTo={null} periodTo="2026-12-31" />)

function everySelectShowsItsValue() {
  for (const s of screen.getAllByRole('combobox') as HTMLSelectElement[]) {
    expect([...s.options].some((o) => o.value === s.value), `Auswahl ${s.name || s.id}`).toBe(true)
  }
}

test('Auswahl des Satzes zeigt das Gespeicherte', () => {
  show({ inputVatCents: 32828, inputVatByRate: [{ rate: 16, included: true, netCents: 205172, vatCents: 32828 }], invoiceDate: '2026-03-01' })
  expect((screen.getByLabelText(INPUT_VAT_LABEL) as HTMLSelectElement).value).toBe('rate')
  expect((screen.getByLabelText('Satz') as HTMLSelectElement).value).toBe('16')
  everySelectShowsItsValue()
})

test('Teilbeträge: jeder Satz steht in seiner Auswahl', () => {
  show({ inputVatCents: 9200, inputVatByRate: [{ rate: 7, included: false, netCents: 50000, vatCents: 3500 }, { rate: 19, included: false, netCents: 30000, vatCents: 5700 }] }, 'Wasser/Abwasser')
  expect((screen.getByLabelText(INPUT_VAT_LABEL) as HTMLSelectElement).value).toBe('parts')
  expect((screen.getAllByLabelText('Satz') as HTMLSelectElement[]).map((s) => s.value)).toEqual(['7', '19'])
  everySelectShowsItsValue()
})

test('nicht angegeben und keine', () => {
  show({})
  expect((screen.getByLabelText(INPUT_VAT_LABEL) as HTMLSelectElement).value).toBe('')
  cleanup()
  show({ inputVatCents: 0 })
  expect((screen.getByLabelText(INPUT_VAT_LABEL) as HTMLSelectElement).value).toBe('none')
})
