// @vitest-environment jsdom
// Gruppen, von/bis, Drucken und CSV der gemeinsamen Werkzeugzeile (#1139, #1140, Entwurf Schritt 4).
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Table from './Table'
import TableTools, { groupedRows, SortHeader } from './TableTools'
import { UIProvider } from './feedback'
import { useTableView } from '../useTableView'
import type { TableSpec } from '../tableView'

type Row = { id: string; name: string; house: number; area: number | null }
const spec = (houses: number): TableSpec<Row> => ({
  key: (r) => r.id,
  text: (r) => r.name,
  columns: [{ id: 'name', label: 'Wohnung', value: (r) => r.name }, { id: 'area', label: 'Wohnfläche', value: (r) => r.area, format: 'area' }],
  filters: Array.from({ length: houses }, (_, i) => ({ id: `h${i}`, label: `Haus ${i}`, group: 'Objekt', test: (r) => r.house === i })),
  groupings: [{ id: 'house', label: 'Objekt', of: (r) => ({ key: String(r.house), label: `Haus ${r.house}`, order: r.house }) }],
  sums: [{ label: 'Wohnfläche', format: 'area', of: (l) => l.reduce((a, r) => a + (r.area ?? 0), 0) }],
  ranges: [{ id: 'area', label: 'Wohnfläche', unit: 'm²', kind: 'number', value: (r) => r.area }],
})
const make = (n: number, houses = 2): Row[] => Array.from({ length: n }, (_, i) => ({ id: `u${i + 1}`, name: `Wohnung ${i + 1}`, house: i % houses, area: i === 0 ? null : 40 + i }))
const SPECS = new Map([[2, spec(2)], [20, spec(20)]])

function Demo({ rows, houses = 2 }: { rows: Row[]; houses?: number }) {
  const view = useTableView({ id: 'demo', rows, spec: SPECS.get(houses) as TableSpec<Row> })
  return (
    <UIProvider>
      <TableTools view={view} noun={{ one: 'Wohnung', many: 'Wohnungen', none: 'Keine Wohnung' }} searchIn="Wohnung" list={{ title: 'Wohnungen', place: 'Lindenweg 12' }} />
      <Table className="stacked">
        <thead><tr><SortHeader view={view} column="name">Wohnung</SortHeader><SortHeader view={view} column="area">Wohnfläche</SortHeader></tr></thead>
        <tbody>{groupedRows(view, 2, (r) => <tr key={r.id} data-row={r.id} {...view.rowProps(r.id)}><td data-label="Wohnung"><input aria-label={`Entwurf ${r.id}`} /></td><td data-label="Wohnfläche">{r.area}</td></tr>)}</tbody>
      </Table>
    </UIProvider>
  )
}
let saved: { name: string; blob: Blob }[] = []
beforeEach(() => {
  saved = []
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  let last: Blob | null = null
  URL.createObjectURL = (b) => { last = b as Blob; return 'blob:x' }
  URL.revokeObjectURL = () => {}
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { if (last) saved.push({ name: this.download, blob: last }) })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  document.body.className = ''
})
const heads = () => screen.queryAllByRole('columnheader').filter((h) => h.closest('tbody')).map((h) => h.textContent)
const shownRows = () => [...document.querySelectorAll<HTMLElement>('[data-row]')].filter((r) => !r.hidden).map((r) => r.dataset.row)

test('Gruppieren: Kopfzeile je Gruppe mit Anzahl und Summe; Entwürfe in den Zeilen bleiben; gemerkt', () => {
  const first = render(<Demo rows={make(10)} />)
  expect(heads()).toEqual([])
  fireEvent.change(screen.getByLabelText('Entwurf u3'), { target: { value: 'offen' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Gruppieren nach' }), { target: { value: 'house' } })
  expect(heads()).toEqual(['Haus 0 (5) · Wohnfläche 180 m²', 'Haus 1 (5) · Wohnfläche 225 m²'])
  expect((screen.getByLabelText('Entwurf u3') as HTMLInputElement).value).toBe('offen')
  first.unmount()
  render(<Demo rows={make(4)} />)
  expect((screen.getByRole('combobox', { name: 'Gruppieren nach' }) as HTMLSelectElement).value).toBe('house')
  fireEvent.change(screen.getByRole('combobox', { name: 'Gruppieren nach' }), { target: { value: '' } })
  expect(heads()).toEqual([])
})
test('ein Filter blendet auch den Kopf einer leeren Gruppe aus', () => {
  render(<Demo rows={make(10)} />)
  fireEvent.change(screen.getByRole('combobox', { name: 'Gruppieren nach' }), { target: { value: 'house' } })
  fireEvent.click(screen.getByRole('button', { name: /^Haus 1/ }))
  expect(heads()).toEqual(['Haus 1 (5) · Wohnfläche 225 m²'])
})
test('von … bis: deutsche Eingabe, unbekannt fällt heraus, Fehler am Feld, Zurücksetzen leert', async () => {
  render(<Demo rows={make(10)} />)
  const toggle = screen.getByRole('button', { name: 'Von … bis filtern' })
  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  const from = screen.getByRole('textbox', { name: 'Wohnfläche von, in m²' }) as HTMLInputElement
  fireEvent.change(from, { target: { value: '47,5' } })
  await waitFor(() => expect(shownRows()).toEqual(['u9', 'u10']))
  fireEvent.change(screen.getByRole('textbox', { name: 'Wohnfläche bis, in m²' }), { target: { value: '20' } })
  expect(screen.getByRole('alert').textContent).toContain('kleiner als „von“')
  expect(from.getAttribute('aria-invalid')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'Suche und Filter zurücksetzen' }))
  expect(from.value).toBe('')
  await waitFor(() => expect(shownRows()).toHaveLength(10))
})
test('der Knopf für schmale Fenster nennt, wie viel darunter gewählt ist', () => {
  render(<Demo rows={make(10)} />)
  const toggle = screen.getByRole('button', { name: 'Filter und Sortierung' })
  fireEvent.click(screen.getByRole('button', { name: /^Haus 1/ }))
  expect(toggle.textContent).toBe('Filter und Sortierung (1 aktiv)')
  expect(screen.getByRole('search').hasAttribute('data-open')).toBe(false)
  fireEvent.click(toggle)
  expect(screen.getByRole('search').hasAttribute('data-open')).toBe(true)
})
test('viele Chips: die ersten acht, der Rest hinter einem Knopf, Gewähltes bleibt stehen', () => {
  render(<Demo rows={make(40, 20)} houses={20} />)
  const group = screen.getByRole('group', { name: 'Objekt' })
  const chips = () => within(group).getAllByRole('button').filter((b) => b.hasAttribute('aria-pressed')).length
  expect(chips()).toBe(8)
  fireEvent.click(within(group).getByRole('button', { name: 'Alle 20 zeigen' }))
  expect(chips()).toBe(20)
  fireEvent.click(within(group).getByRole('button', { name: /^Haus 15/ }))
  fireEvent.click(within(group).getByRole('button', { name: 'Weniger zeigen' }))
  expect(chips()).toBe(9)
})
test('CSV: auch bei wenigen Zeilen, mit Namen der Liste und des Objekts, nur Gezeigtes', async () => {
  render(<Demo rows={make(3)} />)
  expect(screen.queryByRole('searchbox')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe('Wohnungen-Lindenweg-12.csv')
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await saved[0]?.blob.arrayBuffer())
  expect(text).toBe('\ufeffWohnung;Wohnfläche (m²)\r\nWohnung 1;\r\nWohnung 2;41\r\nWohnung 3;42\r\n')
  expect(await screen.findByText(/3 Wohnungen als CSV exportiert/)).toBeTruthy()
})
test('Drucken: ein Blatt am Ende von body mit Objekt, Stand, Vermerk und Gruppen; danach weg', async () => {
  const print = vi.fn()
  vi.stubGlobal('print', print)
  render(<Demo rows={make(10)} />)
  fireEvent.click(screen.getByRole('button', { name: /^Haus 1/ }))
  fireEvent.change(screen.getByRole('combobox', { name: 'Gruppieren nach' }), { target: { value: 'house' } })
  fireEvent.click(screen.getByRole('button', { name: '🖨 Liste drucken' }))
  const sheet = document.querySelector<HTMLElement>('body > .list-print') ?? expect.fail('kein Blatt')
  expect(document.body.classList.contains('print-list')).toBe(true)
  const head = [...sheet.querySelectorAll('dl > div')].map((d) => d.textContent)
  expect(head[0]).toBe('ObjektLindenweg 12')
  expect(head.slice(1, 3)).toEqual(['Gezeigt5 von 10 Wohnungen (Filter: Haus 1)', 'Gruppiert nachObjekt'])
  expect(head[3]).toMatch(/^Stand\d\d\.\d\d\.\d{4}$/)
  expect(sheet.querySelectorAll('tbody tr')).toHaveLength(6)
  expect(sheet.textContent).toContain('Gesamt: Wohnfläche 225 m²')
  await waitFor(() => expect(print).toHaveBeenCalled())
  window.dispatchEvent(new Event('afterprint'))
  expect(document.body.classList.contains('print-list')).toBe(false)
  fireEvent.pointerDown(document.body)
  await waitFor(() => expect(document.querySelector('.list-print')).toBeNull())
})
