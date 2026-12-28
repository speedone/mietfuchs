// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import EstimateCard from './EstimateCard'
import { OpenFormScope, hasOpenForm } from '../testing/openForm'
import { UIProvider } from './feedback'
import type { HeatingPeriodView, HeatingPlant, SelfEstimateOption, SelfHeatingStatement } from '../types'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const proposals = (avg: number): SelfEstimateOption['proposals'] => [
  { method: 'buildingAverage', value: avg, perM2: avg / 60, why: 'ok' },
  { method: 'previousPeriod', value: null, perM2: null, why: 'noPrevious' },
  { method: 'comparableUnit', value: null, perM2: null, why: 'ok' },
]
const self = {
  ok: false, heatPump: null, changeSplit: 'degreeDays', areaBasisHeat: 'area', hotWater: 'none', alpha: null, shares: null,
  pots: [{ pot: 'heating', costCents: 0, consumptionPct: 70, byAreaOnly: false, areaM2: 200, consumption: 28000, consumptionUnit: 'kWh', baseCentsPerM2: 0, consumptionCentsPerUnit: null, overThreshold: false, estimatedAreaM2: 60 }],
  units: [], threshold: 25,
  estimates: [{ plantId: 'hp-alt', unitId: 'a', unitName: 'A', part: 'heat', value: 9000, method: 'comparableUnit', reason: 'Zähler defekt', confirmed: true, cause: 'deviceFailure', capture: 'heatMeter', valueUnit: 'kWh', users: 1, kept: 0, complete: false }],
  estimateOptions: [
    { unitId: 'a', unitName: 'A', part: 'heat', areaM2: 60, why: null, boundary: null, estimated: true, proposals: proposals(9500), comparable: [{ unitId: 'b', unitName: 'B', perM2: 150, value: 9000 }] },
    { unitId: 'c', unitName: 'C', part: 'heat', areaM2: 60, why: 'noReading', boundary: '2025-12-31', estimated: false, proposals: proposals(12000), comparable: [{ unitId: 'b', unitName: 'B', perM2: 150, value: 9000 }] },
    { unitId: 'd', unitName: 'D', part: 'heat', areaM2: 20, why: null, boundary: null, estimated: false, proposals: proposals(4000), comparable: [] },
  ],
} as SelfHeatingStatement
const plant = { id: 'hp', method: 'self', hotWater: 'none' } as HeatingPlant
const view = { period: '2025-01', label: '2025', from: '2025-01-01', closed: false } as HeatingPeriodView
const mockFetch = () => {
  const calls: [string, string | undefined, string | undefined][] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    calls.push([String(url), init?.method, typeof init?.body === 'string' ? init.body : undefined])
    return new Response(JSON.stringify({}), { status: 200 })
  })
  return calls
}
// Nach einem abgelehnten Speichern gibt useSaving den Knopf erst nach dem laufenden Aufruf wieder frei.
const saveReady = (name: string) => waitFor(() => expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(false))

// Systemprüfung: Heizkostenverteiler gewählt, kein Gerät angelegt. „Für keine Wohnung fehlt ein Wert“ stimmte dann nicht.
test('ohne angelegtes Gerät sagt die Karte, dass erst Geräte anzulegen sind', () => {
  const option = { unitId: 'a', unitName: 'A', part: 'heat', areaM2: 60, why: null, boundary: null, estimated: false, proposals: proposals(0), comparable: [] } as SelfEstimateOption
  const ohne = { ...self, capture: 'hca', estimates: [], estimateOptions: [option], pots: self.pots.map((p) => ({ ...p, byAreaOnly: true, noDevices: true as const })) } as SelfHeatingStatement
  render(<EstimateCard plant={plant} view={view} self={ohne} onChanged={() => {}} />)
  expect(screen.queryByText('Für keine Wohnung fehlt ein Wert.')).toBeNull()
  expect(screen.getByText('Solange kein Gerät angelegt ist, nimmt Mietfuchs keine Schätzung an.')).toBeTruthy()
  cleanup()
  render(<EstimateCard plant={plant} view={view} self={{ ...ohne, pots: self.pots }} onChanged={() => {}} />)
  expect(screen.getByText('Für keine Wohnung fehlt ein Wert.')).toBeTruthy()
})

test('die Auswahlfelder zeigen den gespeicherten Weg und die gewählte Wohnung', () => {
  render(<EstimateCard plant={plant} view={view} self={self} onChanged={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten: Schätzung von A' }))
  const weg = screen.getByLabelText('Weg nach § 9a Abs. 1') as HTMLSelectElement
  expect(weg.value).toBe('comparableUnit')
  const wohnung = screen.getByLabelText('Vergleichbare Wohnung') as HTMLSelectElement
  expect(wohnung.value).toBe('')
  fireEvent.change(wohnung, { target: { value: 'b' } })
  expect((screen.getByLabelText('Vergleichbare Wohnung') as HTMLSelectElement).value).toBe('b')
  expect((screen.getByLabelText(/Geschätzter Verbrauch/) as HTMLInputElement).value).toBe('9000')
  fireEvent.change(weg, { target: { value: 'buildingAverage' } })
  expect((screen.getByLabelText('Weg nach § 9a Abs. 1') as HTMLSelectElement).value).toBe('buildingAverage')
  expect((screen.getByLabelText(/Geschätzter Verbrauch/) as HTMLInputElement).value).toBe('9500')
})

test('fehlender Endstand: Dialog mit Vorschlag und Flächenanteil, Speichern geht an den Server', async () => {
  const calls = mockFetch()
  const onChanged = vi.fn()
  render(<EstimateCard plant={plant} view={view} self={self} onChanged={onChanged} />)
  expect(screen.getByText(/C, Heizung: Stand fehlt zum 31\.12\.2025/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Schätzung anlegen: C' }))
  expect((screen.getByLabelText(/Geschätzter Verbrauch in kWh/) as HTMLInputElement).value).toBe('12000')
  // A ist schon geschätzt (60 m²), mit C sind es 120 von 200 m².
  expect(screen.getByText(/120 von 200 m², also 60 %/)).toBeTruthy()
  expect(screen.getByText(/überschreitet 25 %/)).toBeTruthy()
  // Die Vorperiode hat keinen Vorschlag: Der Wert bleibt, und die Karte sagt warum.
  fireEvent.change(screen.getByLabelText('Weg nach § 9a Abs. 1'), { target: { value: 'previousPeriod' } })
  expect((screen.getByLabelText(/Geschätzter Verbrauch/) as HTMLInputElement).value).toBe('12000')
  expect(screen.getByText(/keinen vollständig abgelesenen Verbrauch dieser Wohnung.*selbst ein/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Weg nach § 9a Abs. 1'), { target: { value: 'buildingAverage' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  expect(within(screen.getByRole('alert')).getByText(/Begründung/)).toBeTruthy()
  expect(calls).toEqual([])
  await saveReady('Anlegen')
  fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'Wärmezähler defekt' } })
  fireEvent.click(screen.getByLabelText(/Der Verbrauch ließ sich nicht ordnungsgemäß erfassen/))
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
  expect(calls).toEqual([['/api/heating-plants/hp/periods/2025-01/estimates/c/heat', 'PUT', JSON.stringify({ value: 12000, method: 'buildingAverage', reason: 'Wärmezähler defekt', confirmed: true, cause: 'deviceFailure' })]])
})

test('Entfernen geht an die Anlage, an der die Schätzung steht (Kesseltausch), und die vollständige Wohnung ist unter „Gerät zeigt falsch an“', async () => {
  const calls = mockFetch()
  const onChanged = vi.fn()
  render(<UIProvider><EstimateCard plant={plant} view={view} self={self} onChanged={onChanged} /></UIProvider>)
  expect(screen.getByText(/A, Heizung: geschätzt 9\.000 kWh \(bestätigt; Begründung: „Zähler defekt“\)/)).toBeTruthy()
  expect(screen.getByText('Gerät zeigt falsch an, obwohl alle Stände eingetragen sind')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Schätzung anlegen: D' })).toBeTruthy()
  // Gelöscht wird im Fenster „Schätzung bearbeiten“ (Rückmeldung zu #991), mit Rückfrage
  expect(screen.queryByRole('button', { name: /^Löschen/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten: Schätzung von A' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Schätzung bearbeiten' })).getByRole('button', { name: 'Löschen …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Schätzung löschen?' })).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Schätzung bearbeiten' })).toBeNull())
  expect(calls).toEqual([['/api/heating-plants/hp-alt/periods/2025-01/estimates/a/heat', 'DELETE', undefined]])
})

test('abgeschlossene Heizperiode: nur anzeigen; ohne Angaben (Abrechnung vor Heizung PR 13) keine Karte', () => {
  render(<EstimateCard plant={plant} view={{ ...view, closed: true }} self={self} onChanged={() => {}} />)
  expect(screen.getByText(/A, Heizung: geschätzt/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Schätzung anlegen|Bearbeiten|Löschen/ })).toBeNull()
  cleanup()
  const { container } = render(<EstimateCard plant={plant} view={view} self={{ ...self, estimates: undefined, estimateOptions: undefined }} onChanged={() => {}} />)
  expect(container.textContent).toBe('')
})

// ---------- Durchsicht von #242 (Recht: R-I1, R-I3, R-M1, R-M2, R-M3, R-M10; Geld: G-I1) ----------

test('R-I1/R-I3/R-M3: Wortlaut des § 9a, Grund als Auswahl, Hinweis zur Begründung, Feld für die ganze Heizperiode', () => {
  const { container } = render(<EstimateCard plant={plant} view={view} self={self} onChanged={() => {}} />)
  expect(container.textContent).toMatch(/nicht ordnungsgemäß erfasst/)
  expect(container.textContent).not.toMatch(/nicht mehr ablesen|ließ sich nicht mehr ablesen/)
  fireEvent.click(screen.getByRole('button', { name: 'Schätzung anlegen: C' }))
  const grund = screen.getByLabelText('Grund nach § 9a Abs. 1') as HTMLSelectElement
  expect(grund.value).toBe('deviceFailure')
  expect([...grund.options].map((o) => o.textContent)).toEqual(['Gerät ausgefallen', 'Gerät zeigt falsch an', 'Ablesung nicht möglich', 'anderer zwingender Grund'])
  expect(screen.getByText('Erscheint so auf der Abrechnung des Mieters dieser Wohnung.')).toBeTruthy()
  expect(screen.getByLabelText(/Geschätzter Verbrauch in kWh für die ganze Heizperiode der Wohnung/)).toBeTruthy()
  expect(screen.getByLabelText(/Der Verbrauch ließ sich nicht ordnungsgemäß erfassen/)).toBeTruthy()
  // Die Zeilen stehen auf einer Linie mit ihren Knöpfen (R-M10).
  expect(container.querySelectorAll('.row.center').length).toBeGreaterThan(0)
})

test('R-I1: unter „Gerät zeigt falsch an“ ist dieser Grund vorgewählt; bei Heizkostenverteilern heißt das Feld „bewertete Einheiten“', () => {
  render(<EstimateCard plant={plant} view={view} self={{ ...self, pots: [{ ...self.pots[0]!, consumptionUnit: 'Einheiten' }] }} onChanged={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Schätzung anlegen: D' }))
  expect((screen.getByLabelText('Grund nach § 9a Abs. 1') as HTMLSelectElement).value).toBe('wrongReading')
  expect(screen.getByLabelText(/Geschätzter Verbrauch in bewerteten Einheiten \(Ablesewert × Bewertungsfaktor\)/)).toBeTruthy()
})

test('R-M1: die vergleichbare Wohnung nennt die Einheit je m²', () => {
  render(<EstimateCard plant={plant} view={view} self={self} onChanged={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Schätzung anlegen: C' }))
  fireEvent.change(screen.getByLabelText('Weg nach § 9a Abs. 1'), { target: { value: 'comparableUnit' } })
  expect(screen.getByRole('option', { name: 'B (150 kWh je m²)' })).toBeTruthy()
})

test('R-M2: ohne Bestätigung gespeichert sagt die Meldung das', async () => {
  mockFetch()
  render(<UIProvider><EstimateCard plant={plant} view={view} self={self} onChanged={() => {}} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Schätzung anlegen: C' }))
  fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'Wärmezähler defekt' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(screen.getByText(/Gespeichert, aber noch nicht bestätigt; die Abrechnung meldet das/)).toBeTruthy())
})

test('G-I1: eine Schätzung, die nicht zur Erfassung passt, steht mit „✎ Bearbeiten“ da und wird mit dem Vorschlag neu eingetragen', () => {
  const stale = { ...self, estimates: [{ plantId: 'hp', unitId: 'c', unitName: 'C', part: 'heat' as const, value: 12000, method: 'buildingAverage' as const, reason: 'Zähler defekt', confirmed: true, cause: 'deviceFailure' as const, capture: 'hca' as const, valueUnit: 'Einheiten' as const, users: 0, kept: 0, complete: false, stale: true }] }
  render(<EstimateCard plant={plant} view={view} self={stale} onChanged={() => {}} />)
  expect(screen.getByText(/C, Heizung: Schätzung in Einheiten passt nicht mehr zur Erfassung/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten: Schätzung von C' }))
  expect((screen.getByLabelText(/Geschätzter Verbrauch/) as HTMLInputElement).value).toBe('12000')
  expect((screen.getByLabelText('Begründung') as HTMLInputElement).value).toBe('Zähler defekt')
  expect((screen.getByLabelText(/Der Verbrauch ließ sich nicht ordnungsgemäß erfassen/) as HTMLInputElement).checked).toBe(false)
})

// ---------- Durchsicht von #242 Runde 2 (N-I1, N-I2, N-M3) ----------

const staleD = { plantId: 'hp', unitId: 'd', unitName: 'D', part: 'heat' as const, value: 4000, method: 'buildingAverage' as const, reason: 'Zähler zeigt falsch an', confirmed: true, cause: 'wrongReading' as const, capture: 'heatMeter' as const, valueUnit: 'kWh' as const, users: 0, kept: 0, complete: false, stale: true }

test('N-I1: eine veraltete Schätzung neben vollständiger Ablesung steht sichtbar da, mit „✎ Bearbeiten“ und darin „Löschen …“', async () => {
  const calls = mockFetch()
  const onChanged = vi.fn()
  render(<UIProvider><EstimateCard plant={plant} view={view} self={{ ...self, estimates: [...(self.estimates ?? []), staleD] }} onChanged={onChanged} /></UIProvider>)
  const row = screen.getByText(/D, Heizung: Schätzung in kWh passt nicht mehr/)
  expect(row.closest('details')).toBeNull()
  expect(screen.getByRole('button', { name: '✎ Bearbeiten: Schätzung von D' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten: Schätzung von D' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Schätzung bearbeiten' })).getByRole('button', { name: 'Löschen …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Schätzung löschen?' })).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
  expect(calls).toEqual([['/api/heating-plants/hp/periods/2025-01/estimates/d/heat', 'DELETE', undefined]])
})

test('N-I2: die Karte sagt nur bei einem ersetzten gemessenen Teilstück, dass abgelesene Zeiten ersetzt werden', () => {
  const mit = { ...self, estimates: [{ ...(self.estimates?.[0] ?? staleD), replacesMeasured: true }] }
  const { container } = render(<EstimateCard plant={plant} view={view} self={mit} onChanged={() => {}} />)
  expect(screen.getByText(/A, Heizung: geschätzt .*ersetzt auch abgelesene Zeiten/)).toBeTruthy()
  cleanup()
  render(<EstimateCard plant={plant} view={view} self={self} onChanged={() => {}} />)
  expect(screen.queryByText(/ersetzt auch abgelesene Zeiten/)).toBeNull()
  expect(container).toBeTruthy()
})

// Runde 3, N2-M1: Die Lage baut der Ausweis so, wie die Berechnung ihn liefert: `capture` der Heizperiode, ohne
// `serviceValues`, wenn der Ablesedienst keinen Wert hat; mit Werten fragt der Server die Einheit nicht und die Karte auch nicht.
test('N-M3/N2-M1: beim Ablesedienst ohne Werte ist die Einheit eine Pflichtauswahl; mit Werten keine Auswahl, der Server nimmt ihre Einheit', async () => {
  const calls = mockFetch()
  const { serviceValues: _none, ...base } = { ...self, serviceValues: undefined }
  const dienst = { ...base, capture: 'serviceValues' as const, pots: [{ ...self.pots[0]!, consumptionUnit: 'Einheiten' as const }] } as SelfHeatingStatement
  render(<EstimateCard plant={plant} view={view} self={dienst} onChanged={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Schätzung anlegen: C' }))
  const einheit = screen.getByLabelText('Einheit der Schätzung') as HTMLSelectElement
  expect(einheit.value).toBe('')
  fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'Werte fehlen' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  expect(within(screen.getByRole('alert')).getByText(/Einheit/)).toBeTruthy()
  expect(calls).toEqual([])
  await saveReady('Anlegen')
  fireEvent.change(einheit, { target: { value: 'kWh' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(calls.length).toBe(1))
  expect(JSON.parse(calls[0]?.[2] ?? '{}').valueUnit).toBe('kWh')
  cleanup()
  const mitWerten = { ...dienst, pots: [{ ...self.pots[0]!, consumptionUnit: 'kWh' as const }], serviceValues: [{ plantId: 'hp', period: '2025-01', unitId: 'a', from: '2025-01-01', to: '2025-12-31', heatValue: 12000, waterValue: null, heatUnit: 'kWh' as const }] } as unknown as SelfHeatingStatement
  render(<EstimateCard plant={plant} view={view} self={mitWerten} onChanged={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Schätzung anlegen: C' }))
  expect(screen.queryByLabelText('Einheit der Schätzung')).toBeNull()
  expect(screen.getByLabelText(/Geschätzter Verbrauch in kWh, wie der Ablesedienst die Heizung nennt/)).toBeTruthy()
})

// #346, Schritt 7a, seit #341 M18 im Seitenfenster: Erst eine Änderung meldet das Fenster an; „Abbrechen“ fragt dann
// nach, „Verwerfen“ und Speichern nehmen die Marke weg.
test('7a: das geänderte Seitenfenster meldet sich an, Verwerfen und Speichern nehmen die Marke weg', async () => {
  mockFetch()
  const onChanged = vi.fn()
  render(<OpenFormScope><UIProvider><EstimateCard plant={plant} view={view} self={self} onChanged={onChanged} /></UIProvider></OpenFormScope>)
  fireEvent.click(screen.getByRole('button', { name: 'Schätzung anlegen: C' }))
  expect(hasOpenForm()).toBe(false)
  fireEvent.change(screen.getByLabelText(/Geschätzter Verbrauch in kWh/), { target: { value: '11000' } })
  expect(hasOpenForm()).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Verwerfen' }))
  await waitFor(() => expect(hasOpenForm()).toBe(false))
  expect(screen.queryByRole('dialog', { name: 'Schätzung anlegen' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Schätzung anlegen: C' }))
  fireEvent.change(screen.getByLabelText(/Geschätzter Verbrauch in kWh/), { target: { value: '11000' } })
  fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'Zähler defekt' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
  expect(screen.queryByRole('dialog', { name: 'Schätzung anlegen' })).toBeNull()
  expect(hasOpenForm()).toBe(false)
})

// #341 M18: Schätzen und Ändern öffnen ein Seitenfenster mit „Anlegen“ bzw. „Speichern“ und „Abbrechen“ aus dem Baustein.
test('M18: Schätzen öffnet „Schätzung anlegen“, Ändern „Schätzung bearbeiten“ mit „Speichern“ an die Anlage der Schätzung', async () => {
  const calls = mockFetch()
  const onChanged = vi.fn()
  render(<UIProvider><EstimateCard plant={plant} view={view} self={self} onChanged={onChanged} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Schätzung anlegen: C' }))
  const neu = screen.getByRole('dialog', { name: 'Schätzung anlegen' })
  expect(within(neu).getByText('C, Heizung')).toBeTruthy()
  expect(within(neu).getByRole('button', { name: 'Anlegen' })).toBeTruthy()
  expect(within(neu).queryByRole('button', { name: 'Speichern' })).toBeNull()
  // Ohne Änderung schließt „Abbrechen“ sofort, ohne Rückfrage.
  fireEvent.click(within(neu).getByRole('button', { name: 'Abbrechen' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.queryByRole('dialog', { name: 'Schätzung anlegen' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten: Schätzung von A' }))
  const edit = screen.getByRole('dialog', { name: 'Schätzung bearbeiten' })
  expect(within(edit).getByText('A, Heizung')).toBeTruthy()
  fireEvent.click(within(edit).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
  expect(calls).toEqual([['/api/heating-plants/hp-alt/periods/2025-01/estimates/a/heat', 'PUT', JSON.stringify({ value: 9000, method: 'comparableUnit', reason: 'Zähler defekt', confirmed: true, cause: 'deviceFailure' })]])
  expect(screen.queryByRole('dialog', { name: 'Schätzung bearbeiten' })).toBeNull()
})

// Ein Fehler beim Speichern steht im Fuß des Fensters, das offen bleibt; die Karte zeigt ihn nicht doppelt.
test('M18: ein Fehler beim Speichern steht im Seitenfenster, die Eingaben bleiben', () => {
  const calls = mockFetch()
  render(<UIProvider><EstimateCard plant={plant} view={view} self={self} onChanged={() => {}} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Schätzung anlegen: C' }))
  fireEvent.change(screen.getByLabelText(/Geschätzter Verbrauch in kWh/), { target: { value: '11000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  const drawer = screen.getByRole('dialog', { name: 'Schätzung anlegen' })
  expect(within(drawer).getByRole('alert').textContent).toMatch(/Begründung/)
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect((screen.getByLabelText(/Geschätzter Verbrauch in kWh/) as HTMLInputElement).value).toBe('11000')
  expect(calls).toEqual([])
})

// #1492: Über der Grenze des § 9a Abs. 2 geht der Topf nur nach Fläche; eine Wohnung ohne Endstand hat nicht „alle Stände eingetragen“.
test('über der Grenze bietet die Karte keine weitere Schätzung an und verlangt keine', () => {
  render(<EstimateCard plant={plant} view={view} self={{ ...self, ok: true, pots: self.pots.map((p) => ({ ...p, overThreshold: true })) }} onChanged={() => {}} />)
  expect(screen.queryByText('Gerät zeigt falsch an, obwohl alle Stände eingetragen sind')).toBeNull()
  expect(screen.getByText(/hier braucht die Verteilung keine weitere Schätzung/)).toBeTruthy()
  expect(screen.queryByText(/verteilt Mietfuchs die Anlage nicht/)).toBeNull()
})
