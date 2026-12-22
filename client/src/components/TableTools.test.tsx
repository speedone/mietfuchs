// @vitest-environment jsdom
// Der Baustein der Tabellen (#1051): Kopf mit Sortierknopf und aria-sort, Werkzeugzeile mit Suche, Chips, Sortierfeld für
// schmale Fenster und Stand der Auswahl; gemerkt je Seite in localStorage, die Suche nicht.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Table from './Table'
import TableTools, { SortHeader } from './TableTools'
import { useTableView } from '../useTableView'
import type { TableSpec } from '../tableView'

type Row = { id: string; name: string; area: number; free: boolean }
const spec: TableSpec<Row> = {
  key: (r) => r.id,
  text: (r) => r.name,
  columns: [
    { id: 'name', label: 'Wohnung', value: (r) => r.name },
    { id: 'area', label: 'Wohnfläche', value: (r) => r.area },
  ],
  filters: [
    { id: 'free', label: 'Frei', group: 'Stand', test: (r) => r.free },
    { id: 'rented', label: 'Vermietet', group: 'Stand', test: (r) => !r.free },
  ],
}
const make = (n: number): Row[] => Array.from({ length: n }, (_, i) => ({ id: `u${i + 1}`, name: `Wohnung ${i + 1}`, area: 100 - i, free: i % 3 === 0 }))

function Demo({ rows, id = 'demo', search = true, sortAlways = false, sortFew = false }: { rows: Row[]; id?: string; search?: boolean; sortAlways?: boolean; sortFew?: boolean }) {
  const view = useTableView({ id, rows, spec })
  return (
    <div className="card">
      <h2>Wohnungen</h2>
      {search
        ? <TableTools view={view} noun={{ one: 'Wohnung', many: 'Wohnungen', none: 'Keine Wohnung' }} searchIn="Wohnung" sortAlways={sortAlways} />
        : <TableTools view={view} noun={{ one: 'Wohnung', many: 'Wohnungen', none: 'Keine Wohnung' }} search={false} sortAlways={sortAlways} sortFew={sortFew} />}
      <div hidden={view.noMatch}>
        <Table className="stacked">
          <thead>
            <tr>
              <SortHeader view={view} column="name">Wohnung</SortHeader>
              <SortHeader view={view} column="area" className="num">Wohnfläche</SortHeader>
            </tr>
          </thead>
          <tbody>
            {view.rows.map((r) => (
              <tr key={r.id} {...view.rowProps(r.id)}><td data-label="Wohnung">{r.name}</td><td className="num" data-label="Wohnfläche">{r.area}</td></tr>
            ))}
          </tbody>
        </Table>
      </div>
    </div>
  )
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const openFilter = () => fireEvent.click(screen.getByRole('button', { name: /^Filter( \(\d+\))?$/ }))
const visibleNames = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]?.textContent)

test('der Kopf sortiert per Knopf: aufsteigend, absteigend, ursprünglich; aria-sort nur an der sortierten Spalte', () => {
  render(<Demo rows={make(3)} />)
  const area = screen.getByRole('button', { name: 'Wohnfläche' })
  const th = area.closest('th')
  expect(th?.hasAttribute('aria-sort')).toBe(false)
  fireEvent.click(area)
  expect(th?.getAttribute('aria-sort')).toBe('ascending')
  expect(visibleNames()).toEqual(['Wohnung 3', 'Wohnung 2', 'Wohnung 1'])
  fireEvent.click(area)
  expect(th?.getAttribute('aria-sort')).toBe('descending')
  expect(visibleNames()).toEqual(['Wohnung 1', 'Wohnung 2', 'Wohnung 3'])
  expect(screen.getByRole('button', { name: 'Wohnung' }).closest('th')?.hasAttribute('aria-sort')).toBe(false)
  fireEvent.click(area)
  expect(th?.hasAttribute('aria-sort')).toBe(false)
})

test('der Sortierknopf ist ein echter Knopf, also per Tastatur erreichbar', () => {
  render(<Demo rows={make(3)} />)
  const area = screen.getByRole('button', { name: 'Wohnfläche' })
  expect(area.tagName).toBe('BUTTON')
  expect(area.getAttribute('type')).toBe('button')
})

test('unter zehn Zeilen keine Suche und keine Chips: die Tabelle sieht aus wie vorher', () => {
  render(<Demo rows={make(9)} />)
  expect(screen.queryByRole('searchbox')).toBeNull()
  expect(screen.queryByRole('button', { name: /Frei/ })).toBeNull()
  expect(screen.queryByRole('search')).toBeNull()
})

test('ab zehn Zeilen: Suche blendet aus, nennt den Stand und setzt zurück', async () => {
  render(<Demo rows={make(12)} />)
  const search = screen.getByRole('searchbox', { name: 'Suchen' })
  fireEvent.change(search, { target: { value: 'wohnung 1' } })
  // Wohnung 1, 10, 11, 12
  // Der Stand kommt erst nach einer Pause im Tippen, die Region steht von Anfang an da
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('4 von 12 Wohnungen'))
  expect(visibleNames()).toEqual(['Wohnung 1', 'Wohnung 10', 'Wohnung 11', 'Wohnung 12'])
  // Nur gesucht: Das Feld steht da, eine Marke gibt es nicht
  expect(screen.queryByRole('group', { name: 'Gesetzte Filter' })).toBeNull()
  fireEvent.change(search, { target: { value: '' } })
  expect((search as HTMLInputElement).value).toBe('')
  expect(visibleNames()).toHaveLength(12)
})

test('Chips mit aria-pressed und Zahl; nichts passt: Satz statt Tabelle, der Knopf nur einmal', async () => {
  render(<Demo rows={make(12)} />)
  openFilter()
  const free = screen.getByRole('button', { name: /^Frei \(/ })
  expect(free.textContent).toContain('4')
  expect(free.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(free)
  expect(free.getAttribute('aria-pressed')).toBe('true')
  expect(visibleNames()).toEqual(['Wohnung 1', 'Wohnung 4', 'Wohnung 7', 'Wohnung 10'])
  fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'gibtsnicht' } })
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Keine Wohnung passt zu Suche und Filter.'))
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getAllByRole('button', { name: 'Alle zurücksetzen' })).toHaveLength(1)
})

test('gemerkt werden Sortierung und Filter, die Suche nicht; ein gemerkter Filter zeigt die Werkzeuge auch bei wenigen Zeilen', () => {
  const first = render(<Demo rows={make(12)} />)
  fireEvent.click(screen.getByRole('button', { name: 'Wohnfläche' }))
  openFilter()
  fireEvent.click(screen.getByRole('button', { name: /^Frei \(/ }))
  fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'wohnung' } })
  first.unmount()
  render(<Demo rows={make(4)} />)
  expect(screen.getByRole('button', { name: 'Wohnfläche' }).closest('th')?.getAttribute('aria-sort')).toBe('ascending')
  // Gemerktes steht als Marke da, ohne dass der Bereich offen ist
  expect(screen.getByRole('button', { name: 'Filter (1)' }).getAttribute('aria-expanded')).toBe('false')
  expect(screen.getByRole('button', { name: 'Frei: Filter entfernen' })).toBeTruthy()
  expect((screen.getByRole('searchbox', { name: 'Suchen' }) as HTMLInputElement).value).toBe('')
})

test('das Feld „Sortieren nach“ zeigt die gemerkte Sortierung und setzt sie', () => {
  localStorage.setItem('mietfuchs.tabelle.demo', JSON.stringify({ v: 1, sort: { column: 'area', dir: 'desc' }, filters: [] }))
  render(<Demo rows={make(12)} />)
  openFilter()
  const select = screen.getByRole('combobox', { name: 'Sortieren nach' }) as HTMLSelectElement
  expect(select.value).toBe('area:desc')
  expect(select.selectedOptions[0]?.textContent).toBe('Wohnfläche absteigend')
  fireEvent.change(select, { target: { value: 'name:asc' } })
  expect(screen.getByRole('button', { name: 'Wohnung' }).closest('th')?.getAttribute('aria-sort')).toBe('ascending')
})

test('ein kaputter Speicher stört nicht', () => {
  localStorage.setItem('mietfuchs.tabelle.demo', '{kaputt')
  render(<Demo rows={make(3)} />)
  expect(visibleNames()).toEqual(['Wohnung 1', 'Wohnung 2', 'Wohnung 3'])
})

test('reveal nimmt Suche und Filter zurück, die Sortierung bleibt', () => {
  let reveal: (() => void) | null = null
  function WithReveal() {
    const view = useTableView({ id: 'demo', rows: make(12), spec })
    reveal = view.reveal
    return <TableTools view={view} noun={{ one: 'Wohnung', many: 'Wohnungen', none: 'Keine Wohnung' }} searchIn="Wohnung" />
  }
  render(<WithReveal />)
  openFilter()
  fireEvent.click(screen.getByRole('button', { name: /^Frei \(/ }))
  fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'x' } })
  act(() => reveal?.())
  expect(screen.getByRole('button', { name: /^Frei \(/ }).getAttribute('aria-pressed')).toBe('false')
  expect((screen.getByRole('searchbox', { name: 'Suchen' }) as HTMLInputElement).value).toBe('')
})

test('im Druck steht, dass die Liste eingegrenzt ist', () => {
  const { container } = render(<Demo rows={make(12)} />)
  openFilter()
  fireEvent.click(screen.getByRole('button', { name: /^Frei \(/ }))
  const note = container.querySelector('.print-only')
  expect(note?.textContent).toBe('Gezeigt: 4 von 12 Wohnungen (Filter: Frei)')
  fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'wohnung 1' } })
  expect(container.querySelector('.print-only')?.textContent).toBe('Gezeigt: 2 von 12 Wohnungen (Suche „wohnung 1“, Filter: Frei)')
  expect(container.querySelector('[role="search"]')?.classList.contains('no-print')).toBe(true)
})

test('ohne Eingrenzung ist die Statusregion leer, aber da', () => {
  render(<Demo rows={make(3)} />)
  expect(screen.getByRole('status').textContent).toBe('')
})

test('pin hält eine eben gespeicherte Zeile sichtbar, bis Suche oder Filter sich ändern', () => {
  let pin: ((key: string) => void) | null = null
  function WithPin() {
    const view = useTableView({ id: 'demo', rows: make(12), spec })
    pin = view.pin
    return (
      <>
        <TableTools view={view} noun={{ one: 'Wohnung', many: 'Wohnungen', none: 'Keine Wohnung' }} searchIn="Wohnung" />
        <ul>{view.rows.map((r) => <li key={r.id} {...view.rowProps(r.id)}>{r.name}</li>)}</ul>
      </>
    )
  }
  render(<WithPin />)
  openFilter()
  fireEvent.click(screen.getByRole('button', { name: /^Frei \(/ }))
  const two = () => screen.getByText('Wohnung 2').hidden
  expect(two()).toBe(true)
  act(() => pin?.('u2'))
  expect(two()).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: /^Vermietet \(/ }))
  fireEvent.click(screen.getByRole('button', { name: /^Vermietet \(/ }))
  expect(two()).toBe(true)
})

// Durchsicht M1: Passt außer der festgehaltenen Zeile nichts, bleibt die Tabelle mit ihr stehen; sonst fiele der Fokus
// nach dem Speichern in einen ausgeblendeten Bereich.
test('pin: die festgehaltene Zeile bleibt zu sehen, auch wenn sonst nichts passt', async () => {
  let view: ReturnType<typeof useTableView<Row>> | null = null
  function WithPin() {
    const v = useTableView({ id: 'demo', rows: make(12), spec })
    view = v
    return (
      <>
        <TableTools view={v} noun={{ one: 'Wohnung', many: 'Wohnungen', none: 'Keine Wohnung' }} searchIn="Wohnung" />
        <div hidden={v.noMatch} data-testid="box"><ul>{v.rows.map((r) => <li key={r.id} {...v.rowProps(r.id)}>{r.name}</li>)}</ul></div>
      </>
    )
  }
  render(<WithPin />)
  fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'Wohnung 2' } })
  await waitFor(() => expect(screen.getByText('Wohnung 2').hidden).toBe(false))
  act(() => view?.pin('u2'))
  // Die Zeile heißt jetzt anders und passt nicht mehr zur Suche
  act(() => view?.setQuery('Wohnung 2x'))
  act(() => view?.pin('u2'))
  await waitFor(() => expect(view?.result.matching).toBe(0))
  expect(screen.getByTestId('box').hidden).toBe(false)
  expect(screen.getByText('Wohnung 2').hidden).toBe(false)
})

// Durchsicht K2: Die Tabelle verschwindet sofort; der Satz an ihrer Stelle muss ebenso sofort stehen, nur die Ansage für
// Vorleser wartet die Pause im Tippen ab.
test('nichts passt: der Satz steht sofort da, nicht erst nach der Pause', async () => {
  render(<Demo rows={make(12)} />)
  fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'gibtsnicht' } })
  await screen.findByText('Keine Wohnung passt zu Suche und Filter.', { selector: 'p:not([role=status])' }, { timeout: 250 })
})

// Integrationsdurchsicht S2: „n von m“ und der Druckvermerk zählen, was zu sehen ist, festgehaltene Zeilen eingeschlossen.
test('festgehaltene Zeile zählt in „n von m“ und im Druckvermerk mit', async () => {
  let view: ReturnType<typeof useTableView<Row>> | null = null
  function WithPin() {
    const v = useTableView({ id: 'demo', rows: make(12), spec })
    view = v
    return (
      <>
        <TableTools view={v} noun={{ one: 'Wohnung', many: 'Wohnungen', none: 'Keine Wohnung' }} searchIn="Wohnung" />
        <ul>{v.rows.map((r) => <li key={r.id} {...v.rowProps(r.id)}>{r.name}</li>)}</ul>
      </>
    )
  }
  render(<WithPin />)
  openFilter()
  fireEvent.click(screen.getByRole('button', { name: /^Frei \(/ }))
  act(() => view?.pin('u2'))
  expect(screen.getByText('Wohnung 2').hidden).toBe(false)
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('5 von 12 Wohnungen'))
  expect(document.querySelector('.print-only')?.textContent).toMatch(/^Gezeigt: 5 von 12 Wohnungen/)
})

// #1139: „Sucht in: …“ als Hinweis über dem Feld machte die Zeile höher; jetzt Platzhalter und Beschreibung für Vorleser.
test('Suchfeld: worin gesucht wird, steht im Platzhalter und als Beschreibung', () => {
  render(<Demo rows={make(12)} />)
  const input = screen.getByRole('searchbox', { name: 'Suchen' })
  expect(input.getAttribute('placeholder')).toBe('Wohnung')
  const ids = (input.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
  expect(ids.map((id) => document.getElementById(id)?.textContent).join(' ')).toBe('Sucht in: Wohnung')
})

// Unterlagen (#1051, Schritt 3): Die Seite hat ihre Suche schon (über alle Ordner); die Tabellen darunter bekommen keine
// zweite, nur Sortierung, Chips und den Stand. Der Knopf und der Satz sprechen dann nur vom Filter.
test('ohne eigene Suche: kein Suchfeld, Chips wirken, Knopf und Satz nennen nur den Filter', async () => {
  render(<Demo rows={make(12)} search={false} />)
  expect(screen.queryByRole('searchbox')).toBeNull()
  openFilter()
  fireEvent.click(screen.getByRole('button', { name: /^Frei \(/ }))
  expect(visibleNames()).toHaveLength(4)
  expect(screen.getByRole('button', { name: 'Alle zurücksetzen' })).toBeTruthy()
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('4 von 12 Wohnungen'))
})

// Eingang (#1051, Schritt 3): Karten statt Tabelle haben keine Köpfe; „Sortieren nach“ steht dann bei jeder Breite.
test('sortAlways: „Sortieren nach“ ohne die Klasse für schmale Fenster', () => {
  const { unmount } = render(<Demo rows={make(12)} />)
  expect(screen.queryByRole('combobox', { name: 'Sortieren nach' })).toBeNull()
  openFilter()
  expect(screen.getByRole('combobox', { name: 'Sortieren nach' }).closest('.table-sort-narrow')).not.toBeNull()
  unmount()
  render(<Demo rows={make(12)} sortAlways />)
  expect(screen.getByRole('combobox', { name: 'Sortieren nach' }).closest('.table-sort-narrow')).toBeNull()
})

// Durchsicht Schritt 3, S1: Die Unterlagen hatten ein Feld „Sortieren“ bei jeder Größe; am Handy sind die Köpfe versteckt.
// `sortFew` zeigt dort „Sortieren nach“ auch unter zehn Zeilen, am breiten Bildschirm bleibt es bei den Köpfen.
test('sortFew: unter zehn Zeilen nur „Sortieren nach“ für schmale Fenster, sonst nichts', () => {
  const { unmount } = render(<Demo rows={make(3)} search={false} />)
  expect(screen.queryByRole('combobox', { name: 'Sortieren nach' })).toBeNull()
  unmount()
  render(<Demo rows={make(3)} search={false} sortFew />)
  expect(screen.getByRole('combobox', { name: 'Sortieren nach' }).closest('.table-sort-narrow')).not.toBeNull()
  expect(screen.queryByRole('button', { name: /^Frei \(/ })).toBeNull()
})
