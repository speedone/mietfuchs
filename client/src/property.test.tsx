// @vitest-environment jsdom
// Das gewählte Objekt (#92): Auswahl, Adresse der Abrufe und der Umschalter, der bei einem
// einzigen Objekt gar nicht erscheint. Wer ein Haus vermietet, soll von den Objekten nichts sehen.
import { useLayoutEffect } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Property } from './types'
import { chooseProperty, PropertyProvider, PropertySwitcher, useOpenForm, useProperty, withProperty } from './property'

const objekt = (id: string, name: string): Property => ({
  id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null,
})
const A = objekt('objekt-1', 'Lindenstraße 7')
const B = objekt('objekt-2', 'Gartenweg 3')

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  try { localStorage.clear() } catch { /* ohne Speicher nichts zu räumen */ }
})

test('die gemerkte Wahl gilt, eine unbekannte fällt auf das erste Objekt zurück', () => {
  expect(chooseProperty([A, B], 'objekt-2')).toBe(B)
  expect(chooseProperty([A, B], 'gelöscht')).toBe(A)
  expect(chooseProperty([A, B], null)).toBe(A)
  expect(chooseProperty([], 'objekt-1')).toBeNull()
})

test('die Adresse eines Abrufs bekommt das Objekt angehängt, mit ? oder &', () => {
  expect(withProperty('/api/units', 'objekt-2')).toBe('/api/units?property=objekt-2')
  expect(withProperty('/api/units?x=1', 'objekt-2')).toBe('/api/units?x=1&property=objekt-2')
  expect(withProperty('/api/units', null)).toBe('/api/units')
})

test('bei einem Objekt gibt es keinen Umschalter, bei zweien schon', () => {
  const { rerender } = render(<PropertySwitcher properties={[A]} value="objekt-1" onChange={() => {}} />)
  expect(screen.queryByLabelText('Objekt wählen')).toBeNull()
  const onChange = vi.fn()
  rerender(<PropertySwitcher properties={[A, B]} value="objekt-1" onChange={onChange} />)
  fireEvent.change(screen.getByLabelText('Objekt wählen'), { target: { value: 'objekt-2' } })
  expect(onChange).toHaveBeenCalledWith('objekt-2')
})

// #180: Ein Auswahlfeld kann seinen Text nicht umbrechen und schnitt lange Namen in der schmalen
// Seitenleiste ab. Der Name des gewählten Objekts steht deshalb ganz als Text da (die Regel zum
// Umbrechen steht in der Utility switcher in tw.css), das Auswahlfeld liegt bedienbar darüber und trägt den Tooltip.
test('der Umschalter zeigt den ganzen Namen des gewählten Objekts als Text, mit Tooltip', () => {
  const lang = objekt('objekt-3', 'Mehrfamilienhaus Am Alten Bahnhof 12–14, Hinterhaus')
  const onChange = vi.fn()
  const { container, rerender } = render(<PropertySwitcher properties={[A, lang]} value="objekt-3" onChange={onChange} />)
  const shown = container.querySelector('.switcher > span:last-child > span')
  expect(shown?.textContent).toBe(lang.name)
  const select = screen.getByLabelText('Objekt wählen')
  expect(select.getAttribute('title')).toBe(lang.name)
  fireEvent.change(select, { target: { value: 'objekt-1' } })
  expect(onChange).toHaveBeenCalledWith('objekt-1')
  rerender(<PropertySwitcher properties={[A, objekt('objekt-3', '')]} value="objekt-3" onChange={onChange} />)
  expect(container.querySelector('.switcher > span:last-child > span')?.textContent).toBe('Ohne Namen')
})

function Zeige() {
  const { property, setPropertyId } = useProperty()
  return (
    <>
      <span data-testid="gewaehlt">{property?.name ?? 'keins'}</span>
      <button onClick={() => setPropertyId('objekt-2')}>wechseln</button>
    </>
  )
}

test('der Provider lädt die Objekte, merkt sich die Wahl und fällt nach dem Löschen zurück', async () => {
  let liste = [A, B]
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(liste), { status: 200, headers: { 'content-type': 'application/json' } }))
  const { unmount } = render(<PropertyProvider><Zeige /></PropertyProvider>)
  await waitFor(() => expect(screen.getByTestId('gewaehlt').textContent).toBe('Lindenstraße 7'))
  fireEvent.click(screen.getByText('wechseln'))
  await waitFor(() => expect(screen.getByTestId('gewaehlt').textContent).toBe('Gartenweg 3'))
  unmount()

  // Ein neuer Tab erinnert sich an die Wahl …
  render(<PropertyProvider><Zeige /></PropertyProvider>)
  await waitFor(() => expect(screen.getByTestId('gewaehlt').textContent).toBe('Gartenweg 3'))
  cleanup()

  // … und ist das gewählte Objekt inzwischen gelöscht, gilt das erste.
  liste = [A]
  render(<PropertyProvider><Zeige /></PropertyProvider>)
  await waitFor(() => expect(screen.getByTestId('gewaehlt').textContent).toBe('Lindenstraße 7'))
})

// Ob ein Formular offen ist, muss zu dem passen, was gerade zu sehen ist (#145, Durchsicht zu
// #170). Stand die Meldung in einem nachgelagerten Effekt, galt eine eben fertig ausgewertete
// Rechnung noch kurz als offen, und ein Jahreswechsel in dieser Lücke fragte nach. Der
// Layout-Effekt fragt genau dort: nach dem Einfügen, vor den nachgelagerten Effekten.
function Offen({ open }: { open: boolean }) {
  useOpenForm(open)
  return null
}
function Frage({ seen }: { seen: boolean[] }) {
  const { hasOpenForm } = useProperty()
  useLayoutEffect(() => { seen.push(hasOpenForm()) })
  return null
}

test('ein offenes Formular gilt ab dem Zeichnen als offen und danach sofort nicht mehr', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify([A]), { status: 200, headers: { 'content-type': 'application/json' } }))
  const seen: boolean[] = []
  const { rerender } = render(<PropertyProvider><Offen open /><Frage seen={seen} /></PropertyProvider>)
  await waitFor(() => expect(seen.length).toBeGreaterThan(0))
  rerender(<PropertyProvider><Offen open={false} /><Frage seen={seen} /></PropertyProvider>)
  expect(seen).toEqual([true, false])
})

test('Objekt archiviert (#802): ohne Haken nicht in der Auswahl, gewählt doch und so angezeigt; der Haken zeigt alle', async () => {
  localStorage.removeItem('mietfuchs.archived.show')
  const archived = { ...objekt('objekt-9', 'Ahornweg'), archivedOn: '2026-06-30', archiveReason: 'verkauft' as const }
  const { rerender } = render(<PropertySwitcher properties={[A, archived]} value="objekt-1" onChange={() => {}} />)
  const select = screen.getByLabelText('Objekt wählen') as HTMLSelectElement
  expect([...select.options].map((o) => o.value)).toEqual(['objekt-1'])
  rerender(<PropertySwitcher properties={[A, archived]} value="objekt-9" onChange={() => {}} />)
  expect(select.value).toBe('objekt-9')
  expect(select.selectedOptions[0]?.textContent).toBe('Ahornweg (archiviert)')
  rerender(<PropertySwitcher properties={[A, archived]} value="objekt-1" onChange={() => {}} />)
  fireEvent.click(screen.getByLabelText('Archivierte anzeigen'))
  expect([...select.options].map((o) => o.value)).toEqual(['objekt-1', 'objekt-9'])
  expect(localStorage.getItem('mietfuchs.archived.show')).toBe('1')
})
