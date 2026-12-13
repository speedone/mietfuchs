// @vitest-environment jsdom
// Die Karte „Betriebsstrom“ auf der Seite Heizkosten (Heizung PR 15, #212).
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import OperatingPowerCard from './OperatingPowerCard'
import { OpenFormScope, hasOpenForm } from '../testing/openForm'
import { CALENDAR_RULES, periodKey } from '../../../shared/period.ts'
import type { CostItem, OperatingPowerEstimateView } from '../types'

afterEach(cleanup)

const strom: CostItem = { id: 'strom', propertyId: 'o', period: periodKey('2025-01'), category: 'Beleuchtung/Allgemeinstrom', description: 'Hausstrom 2025', amountCents: 105000, key: 'area' }
const view = { period: periodKey('2025-01'), label: '2025', from: '2025-01-01', to: '2025-12-31', closed: false }
const plant = { id: 'hp', method: 'manual' as const, energy: 'gas' as const }

test('Die Auswahl der Stromrechnung zeigt den gewählten Wert (CLAUDE.md, angezeigter = gespeicherter Wert)', () => {
  render(<OperatingPowerCard plant={plant} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={vi.fn()} />)
  const select = screen.getByLabelText(/Stromrechnung des Hauses/) as HTMLSelectElement
  expect(select.value).toBe('')
  fireEvent.change(select, { target: { value: 'strom' } })
  expect(select.value).toBe('strom')
})

// P-K1: Die Rechtsaussage der Karte trägt ihre Norm; P-W1: der Satz zum Aufbewahren.
test('Karte: Norm an der Rechtsaussage, Hinweis auf die Darlegungslast, drei Wege', () => {
  render(<OperatingPowerCard plant={plant} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={vi.fn()} />)
  expect(screen.getByText(/§ 7 Abs\. 2, § 8 Abs\. 2 HeizkostenV; BGH, Urteil vom 03\.06\.2016, V ZR 166\/15/)).toBeTruthy()
  expect(screen.getByText(/BGH, Versäumnisurteil vom 20\.02\.2008, VIII ZR 27\/07, Leitsatz c/)).toBeTruthy()
  expect(screen.getByLabelText(/geschätzt nach Leistung und Heiztagen/)).toBeTruthy()
  expect(screen.getByLabelText(/gemessen mit Zwischenzähler/)).toBeTruthy()
  fireEvent.click(screen.getByLabelText(/Betrag selbst geschätzt/))
  expect(screen.getByText(/einen Bruchteil der Brennstoffkosten/)).toBeTruthy()
  expect(screen.getByLabelText(/Grundlage der Schätzung/)).toBeTruthy()
})

// P-W5 mit R2-W1: Bei Wärmepumpe und Stromheizung keine Hilfe, nur der Satz; er nennt den Weg für Pumpen
// und Regelung über das Kostenformular.
test('Karte bei Wärmepumpe und Stromheizung: Satz zum Brennstoff, keine Eingaben; bei Gas die Hilfe', () => {
  for (const energy of ['heatPump', 'electric'] as const) {
    const { unmount } = render(<OperatingPowerCard plant={{ ...plant, energy }} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={vi.fn()} />)
    expect(screen.getByText(/zur Wärmeerzeugung verbraucht, zu den Heiz- und Warmwasserkosten, und zwar nicht als Betriebsstrom/)).toBeTruthy()
    expect(screen.getByText(/Umwälzpumpen oder Regelung/)).toBeTruthy()
    expect(screen.queryByLabelText(/Stromrechnung des Hauses/)).toBeNull()
    unmount()
  }
  render(<OperatingPowerCard plant={plant} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={vi.fn()} />)
  expect(screen.queryByText(/nicht als Betriebsstrom/)).toBeNull()
})

test('Anlegen: schickt den Rumpf an die Route und meldet beim Messdienst, dass der Betrag zu melden ist', async () => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({}), { status: 201, headers: { 'content-type': 'application/json' } }))
  vi.stubGlobal('fetch', fetchMock)
  const onBooked = vi.fn()
  try {
    render(<OperatingPowerCard plant={{ ...plant, method: 'service' }} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={onBooked} />)
    fireEvent.change(screen.getByLabelText(/Stromrechnung des Hauses/), { target: { value: 'strom' } })
    fireEvent.change(screen.getByLabelText(/kWh laut Stromrechnung/), { target: { value: '3.000' } })
    fireEvent.change(screen.getByLabelText(/Leistung \(W\)/), { target: { value: '45' } })
    fireEvent.change(screen.getByLabelText(/Stunden je Tag/), { target: { value: '24' } })
    fireEvent.change(screen.getByLabelText(/^Heiztage/), { target: { value: '220' } })
    const button = screen.getByRole('button', { name: /83,16\s€ als Abzug anlegen/ })
    fireEvent.click(button)
    await vi.waitFor(() => expect(onBooked).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0] ?? ['', undefined]
    expect(url).toBe('/api/heating-plants/hp/operating-power')
    expect(JSON.parse(String(init?.body))).toMatchObject({ period: '2025-01', generalItemId: 'strom', billKwh: 3000, heatingDays: 220 })
  } finally {
    vi.unstubAllGlobals()
  }
})

// Durchsicht von #252, G-W1: Die Karte zeigt, was zu Anlage und Heizperiode schon gebucht ist, und fragt bei
// einer zweiten Buchung zurück, statt still doppelt anzulegen.
test('G-W1: schon gebuchter Betriebsstrom und Abzug stehen auf der Karte; eine 409 fragt mit „Trotzdem anlegen“ zurück', async () => {
  const bs: CostItem = { id: 'bs', propertyId: 'o', period: periodKey('2025-01'), category: 'Heizung und Warmwasser', description: 'Betriebsstrom Heizung (geschätzt)', amountCents: 8316, key: 'area', heatingPlantId: 'hp', operatingPower: 'included' }
  const ab: CostItem = { ...strom, id: 'ab', description: 'Abzug Betriebsstrom Heizung (geschätzt)', amountCents: -8316, operatingPower: 'deduction', operatingPowerItemId: 'bs', operatingPowerGeneralId: 'strom' }
  const fremd: CostItem = { ...bs, id: 'fremd', heatingPlantId: 'andere', description: 'Betriebsstrom andere Anlage' }
  let calls = 0
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
    calls++
    return calls === 1
      ? new Response(JSON.stringify({ error: 'Für diese Heizperiode oder diese Stromrechnung ist schon gebucht: „Betriebsstrom Heizung (geschätzt)“.', question: 'despiteExisting' }), { status: 409, headers: { 'content-type': 'application/json' } })
      : new Response(JSON.stringify({}), { status: 201, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  const onBooked = vi.fn()
  try {
    render(<OperatingPowerCard plant={plant} view={view} rules={CALENDAR_RULES} items={[strom, bs, ab, fremd]} onBooked={onBooked} />)
    const gebucht = screen.getByText(/Schon gebucht/).closest('.notice-item') ?? assert_fail()
    expect(gebucht.textContent).toMatch(/Betriebsstrom Heizung \(geschätzt\)/)
    expect(gebucht.textContent).toMatch(/Abzug Betriebsstrom Heizung \(geschätzt\)/)
    expect(gebucht.textContent).not.toMatch(/andere Anlage/)
    fireEvent.change(screen.getByLabelText(/Stromrechnung des Hauses/), { target: { value: 'strom' } })
    fireEvent.click(screen.getByLabelText(/Betrag selbst geschätzt/))
    fireEvent.change(screen.getByLabelText(/geschätzter Betrag/), { target: { value: '83,16' } })
    fireEvent.change(screen.getByLabelText(/^Grundlage der Schätzung/), { target: { value: 'neuer Kessel' } })
    fireEvent.click(screen.getByRole('button', { name: /als Betriebsstrom und Abzug anlegen/ }))
    const nochmal = await screen.findByRole('button', { name: /Trotzdem anlegen/ })
    expect(screen.getByText(/ist schon gebucht/)).toBeTruthy()
    expect(onBooked).not.toHaveBeenCalled()
    fireEvent.click(nochmal)
    await vi.waitFor(() => expect(onBooked).toHaveBeenCalled())
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({ despiteExisting: true, ownCents: 8316 })
  } finally {
    vi.unstubAllGlobals()
  }
})
const assert_fail = (): never => { throw new Error('keine Liste „Schon gebucht“') }

// Durchsicht von #252, R-K5: Fernwärme hat keinen Brenner; die Kosten der Hausanlage stehen in § 7 Abs. 4.
// R-K2: Der Bruchteil der Brennstoffkosten ist für Wohnungseigentümer entschieden.
test('R-K5, R-K2: Fernwärme mit Hausanlage und Abs. 4; der Bruchteil als Auslegung für Vermieter', () => {
  render(<OperatingPowerCard plant={{ ...plant, energy: 'districtHeating' }} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={vi.fn()} />)
  expect(screen.getByText(/Umwälzpumpen und Regelung der Hausanlage, also der Heizung hinter dem Fernwärmeanschluss/)).toBeTruthy()
  // R2-H-A: Für die Hausanlage hinter dem Fernwärmeanschluss ist das Urteil eine Übertragung.
  expect(screen.getByText(/§ 7 Abs\. 2 und 4, § 8 Abs\. 2 und 4 HeizkostenV; vgl\. BGH, Urteil vom 03\.06\.2016, V ZR 166\/15/)).toBeTruthy()
  expect(screen.queryByText(/Brenner/)).toBeNull()
  fireEvent.click(screen.getByLabelText(/Betrag selbst geschätzt/))
  expect(screen.getByText(/Für Wohnungseigentümer lässt der Bundesgerichtshof .*Bruchteil der Brennstoffkosten.*Auslegung von Mietfuchs/)).toBeTruthy()
})

// Nachprüfung von #252, G2-H1: „Trotzdem anlegen“ nur bei der Rückfrage wegen vorhandener Buchung; jede andere
// 409 ist eine Meldung. Wechselt die Stromrechnung, gilt die Rückfrage nicht mehr.
test('G2-H1: andere 409 ohne „Trotzdem anlegen“; die Rückfrage verschwindet beim Wechsel der Stromrechnung', async () => {
  const zweite: CostItem = { ...strom, id: 'strom2', description: 'Hausstrom Hinterhaus' }
  const antwort = (body: Record<string, unknown>) => new Response(JSON.stringify(body), { status: 409, headers: { 'content-type': 'application/json' } })
  let next = antwort({ error: 'Der Allgemeinstrom „Hausstrom 2025“ steht in einer abgeschlossenen Abrechnung.' })
  vi.stubGlobal('fetch', vi.fn(async () => next))
  try {
    render(<OperatingPowerCard plant={plant} view={view} rules={CALENDAR_RULES} items={[strom, zweite]} onBooked={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/Stromrechnung des Hauses/), { target: { value: 'strom' } })
    fireEvent.click(screen.getByLabelText(/Betrag selbst geschätzt/))
    fireEvent.change(screen.getByLabelText(/geschätzter Betrag/), { target: { value: '83,16' } })
    fireEvent.change(screen.getByLabelText(/^Grundlage der Schätzung/), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: /als Betriebsstrom und Abzug anlegen/ }))
    await vi.waitFor(() => expect(screen.getByRole('button', { name: /als Betriebsstrom und Abzug anlegen/ }).hasAttribute('disabled')).toBe(false))
    expect(screen.queryByRole('button', { name: /Trotzdem anlegen/ })).toBeNull()
    next = antwort({ error: 'Für diese Heizperiode oder diese Stromrechnung ist schon gebucht: „X“.', question: 'despiteExisting' })
    fireEvent.click(screen.getByRole('button', { name: /als Betriebsstrom und Abzug anlegen/ }))
    await screen.findByRole('button', { name: /Trotzdem anlegen/ })
    fireEvent.change(screen.getByLabelText(/Stromrechnung des Hauses/), { target: { value: 'strom2' } })
    expect(screen.queryByRole('button', { name: /Trotzdem anlegen/ })).toBeNull()
  } finally {
    vi.unstubAllGlobals()
  }
})

// Durchsicht von #272, S4: Wer den Strom des Kessels bezahlt, ist eine Frage des Vertrags; wie im Lexikon „in der Regel“.
test('Karte bei Contracting: der Lieferant bezahlt den Strom des Kessels in der Regel, die Wärmepumpe des Lieferanten ohne Sperrsatz', () => {
  for (const energy of ['gas', 'heatPump'] as const) {
    const { unmount } = render(<OperatingPowerCard plant={{ ...plant, energy, contracting: true }} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={vi.fn()} />)
    expect(screen.getByText(/Den Strom für Brenner und Kessel bezahlt bei Contracting in der Regel der Lieferant; er steckt dann im Wärmepreis\./)).toBeTruthy()
    unmount()
  }
})

// #346, Schritt 7a: Eine angefangene Schätzung zählt als offenes Formular; wer alles zurückstellt, nicht.
test('7a: Ändern meldet die Karte an, Zurückstellen nimmt die Marke weg', () => {
  render(<OpenFormScope><OperatingPowerCard plant={plant} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={vi.fn()} /></OpenFormScope>)
  expect(hasOpenForm()).toBe(false)
  fireEvent.click(screen.getByLabelText(/gemessen mit Zwischenzähler/))
  expect(hasOpenForm()).toBe(true)
  fireEvent.click(screen.getByLabelText(/geschätzt nach Leistung und Heiztagen/))
  expect(hasOpenForm()).toBe(false)
})

// #891 a: Eine hinzugefügte Gerätezeile lässt sich wieder entfernen; die Summe rechnet ohne sie.
test('#891: Gerätezeile entfernen, die Vorschau rechnet ohne sie; die einzige Zeile hat keinen Knopf', () => {
  render(<OperatingPowerCard plant={plant} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={() => {}} />)
  expect(screen.queryByRole('button', { name: /entfernen/i })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '+ weiteres Gerät' }))
  const labels = screen.getAllByLabelText('Gerät')
  expect(labels).toHaveLength(2)
  fireEvent.change(labels[1]!, { target: { value: 'Warmwasserpumpe' } })
  fireEvent.change(screen.getAllByLabelText(/Leistung \(W\)/)[1]!, { target: { value: '45' } })
  fireEvent.change(screen.getAllByLabelText(/Stunden je Tag/)[1]!, { target: { value: '24' } })
  fireEvent.click(screen.getByRole('button', { name: 'Gerät Warmwasserpumpe entfernen' }))
  expect(screen.getAllByLabelText('Gerät')).toHaveLength(1)
  expect(screen.getByLabelText('Gerät')).toHaveProperty('value', 'Umwälzpumpe')
  expect(screen.queryByRole('button', { name: /entfernen/i })).toBeNull()
})

test('#891 Durchsicht: drei Zeilen A, B, C, B entfernen: A und C bleiben mit ihren Werten', () => {
  render(<OperatingPowerCard plant={plant} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={() => {}} />)
  const add = screen.getByRole('button', { name: '+ weiteres Gerät' })
  fireEvent.click(add)
  fireEvent.click(add)
  const fill = (i: number, l: string, w: string) => {
    fireEvent.change(screen.getAllByLabelText('Gerät')[i]!, { target: { value: l } })
    fireEvent.change(screen.getAllByLabelText(/Leistung \(W\)/)[i]!, { target: { value: w } })
  }
  fill(0, 'A', '10'); fill(1, 'B', '20'); fill(2, 'C', '30')
  fireEvent.click(screen.getByRole('button', { name: 'Gerät B entfernen' }))
  expect(screen.getAllByLabelText('Gerät').map((e) => (e as HTMLInputElement).value)).toEqual(['A', 'C'])
  expect(screen.getAllByLabelText(/Leistung \(W\)/).map((e) => (e as HTMLInputElement).value)).toEqual(['10', '30'])
})

test('#891 Durchsicht: nach dem Entfernen steht der Fokus auf „+ weiteres Gerät“, nicht auf der Seite', () => {
  render(<OperatingPowerCard plant={plant} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={() => {}} />)
  const add = screen.getByRole('button', { name: '+ weiteres Gerät' })
  fireEvent.click(add)
  const remove = screen.getByRole('button', { name: 'Gerät 2 entfernen' })
  remove.focus()
  fireEvent.click(remove)
  expect(document.activeElement).toBe(add)
})

// #891 b und c: Die gebuchte Schätzung öffnet wieder; erneut gebucht ändert sie Betriebsstrom und Abzug.
const geraete = [{ label: 'Brenner', watts: 120, hoursPerDay: 6, days: null }, { label: 'Umwälzpumpe', watts: 45, hoursPerDay: 24, days: null }]
const gebucht: OperatingPowerEstimateView = {
  estimate: { method: 'estimate', generalItemId: 'strom', billKwh: 3000, heatingDays: 220, measuredKwh: null, ownCents: null, basis: null, devices: geraete, deductionId: 'ab' },
  devices: geraete,
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

test('#891: gebuchte Schätzung: Angaben vorbelegt, kein offenes Formular, „ändern“ schickt den Abzug als `replace`', async () => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => json({ replaced: true }))
  vi.stubGlobal('fetch', fetchMock)
  const onBooked = vi.fn()
  try {
    render(<OpenFormScope><OperatingPowerCard plant={plant} view={{ ...view, operatingPower: gebucht }} rules={CALENDAR_RULES} items={[strom]} onBooked={onBooked} /></OpenFormScope>)
    expect(hasOpenForm()).toBe(false)
    expect((screen.getByLabelText(/Stromrechnung des Hauses/) as HTMLSelectElement).value).toBe('strom')
    expect(screen.getByLabelText(/^Heiztage/)).toHaveProperty('value', '220')
    expect(screen.getAllByLabelText('Gerät').map((e) => (e as HTMLInputElement).value)).toEqual(['Brenner', 'Umwälzpumpe'])
    expect(screen.getByText(/ist mit dieser Schätzung gebucht/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/^Heiztage/), { target: { value: '200' } })
    expect(hasOpenForm()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /^Betriebsstrom und Abzug auf .* ändern$/ }))
    await vi.waitFor(() => expect(onBooked).toHaveBeenCalled())
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ replace: 'ab', heatingDays: 200 })
  } finally {
    vi.unstubAllGlobals()
  }
})

test('#891: neue Heizperiode: Geräte der letzten Schätzung vorbelegt, Heiztage leer, mit Satz; angelegt wird wie bisher', () => {
  render(<OpenFormScope><OperatingPowerCard plant={plant} view={{ ...view, operatingPower: { estimate: null, devices: geraete } }} rules={CALENDAR_RULES} items={[strom]} onBooked={vi.fn()} /></OpenFormScope>)
  expect(hasOpenForm()).toBe(false)
  expect(screen.getAllByLabelText('Gerät').map((e) => (e as HTMLInputElement).value)).toEqual(['Brenner', 'Umwälzpumpe'])
  expect(screen.getAllByLabelText(/Leistung \(W\)/).map((e) => (e as HTMLInputElement).value)).toEqual(['120', '45'])
  expect(screen.getByLabelText(/^Heiztage/)).toHaveProperty('value', '')
  expect(screen.getByText(/Geräte aus Ihrer letzten Schätzung/)).toBeTruthy()
  expect(screen.getByRole('button', { name: /Betriebsstrom und Abzug anlegen$/ })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /ändern$/ })).toBeNull()
})

test('#891: die Rückfrage bietet das Ändern einer vorhandenen Buchung an, wenn der Server eine nennt', async () => {
  let calls = 0
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => (++calls === 1
    ? json({ error: 'Für diese Heizperiode oder diese Stromrechnung ist schon gebucht: „X“.', question: 'despiteExisting', replaceable: 'alt-ab' }, 409)
    : json({ replaced: true })))
  vi.stubGlobal('fetch', fetchMock)
  const onBooked = vi.fn()
  try {
    render(<OperatingPowerCard plant={plant} view={view} rules={CALENDAR_RULES} items={[strom]} onBooked={onBooked} />)
    fireEvent.change(screen.getByLabelText(/Stromrechnung des Hauses/), { target: { value: 'strom' } })
    fireEvent.click(screen.getByLabelText(/Betrag selbst geschätzt/))
    fireEvent.change(screen.getByLabelText(/geschätzter Betrag/), { target: { value: '83,16' } })
    fireEvent.change(screen.getByLabelText(/^Grundlage der Schätzung/), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: /als Betriebsstrom und Abzug anlegen/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Vorhandene Buchung ändern' }))
    await vi.waitFor(() => expect(onBooked).toHaveBeenCalled())
    const body = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))
    expect(body).toMatchObject({ replace: 'alt-ab', ownCents: 8316 })
    expect(body.despiteExisting).toBeUndefined()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('#891: in einer gebuchten Heizperiode lässt sich zusätzlich anlegen (etwa nach einem Kesseltausch), ohne `replace`', async () => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => json({}, 201))
  vi.stubGlobal('fetch', fetchMock)
  try {
    render(<OperatingPowerCard plant={plant} view={{ ...view, operatingPower: gebucht }} rules={CALENDAR_RULES} items={[strom]} onBooked={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Als weitere Buchung anlegen (etwa nach einem Kesseltausch)' }))
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).replace).toBeUndefined()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('#891: in einer abgeschlossenen Heizperiode stehen die gespeicherten Angaben gesperrt da', () => {
  render(<OperatingPowerCard plant={plant} view={{ ...view, closed: true, operatingPower: gebucht }} rules={CALENDAR_RULES} items={[strom]} onBooked={vi.fn()} />)
  expect(screen.getByLabelText(/^Heiztage/)).toHaveProperty('value', '220')
  expect(screen.getByLabelText(/^Heiztage/)).toHaveProperty('disabled', true)
  expect(screen.getByRole('button', { name: /ändern$/ })).toHaveProperty('disabled', true)
  expect(screen.queryByRole('button', { name: /Als weitere Buchung anlegen/ })).toBeNull()
})

// Durchsicht S2: Steht eine Position der gebuchten Schätzung in einer abgeschlossenen Abrechnung, ist „… ändern“ gesperrt
// und der Grund steht da, statt nach dem Klick eine Fehlermeldung zu zeigen.
test('Durchsicht S2: gesperrte Schätzung: „… ändern“ gesperrt, mit dem Satz des Servers', () => {
  const locked = '„Abzug Betriebsstrom Heizung (geschätzt)“ steht in einer abgeschlossenen Abrechnung und wird dort nicht geändert.'
  render(<OperatingPowerCard plant={plant} view={{ ...view, operatingPower: { ...gebucht, locked } }} rules={CALENDAR_RULES} items={[strom]} onBooked={vi.fn()} />)
  expect(screen.getByText(locked)).toBeTruthy()
  expect(screen.getByRole('button', { name: /ändern$/ })).toHaveProperty('disabled', true)
})

// Durchsicht S3: Die Warnung „Schon gebucht“ nur, wenn mehr gebucht ist als die gespeicherte Schätzung; der Hinweis nennt
// den Knopf wörtlich.
test('Durchsicht S3: keine Warnung für die eigene Buchung, wohl für eine weitere; Hinweis nennt den Knopf wörtlich', () => {
  const bs: CostItem = { id: 'bs', propertyId: 'o', period: periodKey('2025-01'), category: 'Heizung und Warmwasser', description: 'Betriebsstrom Heizung (geschätzt)', amountCents: 14784, key: 'area', heatingPlantId: 'hp', operatingPower: 'included' }
  const ab: CostItem = { ...strom, id: 'ab', description: 'Abzug Betriebsstrom Heizung (geschätzt)', amountCents: -14784, operatingPower: 'deduction', operatingPowerItemId: 'bs', operatingPowerGeneralId: 'strom' }
  const { unmount } = render(<OperatingPowerCard plant={plant} view={{ ...view, operatingPower: gebucht }} rules={CALENDAR_RULES} items={[strom, bs, ab]} onBooked={vi.fn()} />)
  expect(screen.queryByText(/Schon gebucht/)).toBeNull()
  const knopf = screen.getByRole('button', { name: /ändern$/ }).textContent ?? ''
  expect(screen.getByText(/ist mit dieser Schätzung gebucht/).textContent).toContain(`klicken Sie auf „${knopf}“`)
  unmount()
  const weitere: CostItem = { ...bs, id: 'bs2', description: 'Betriebsstrom alter Kessel' }
  render(<OperatingPowerCard plant={plant} view={{ ...view, operatingPower: gebucht }} rules={CALENDAR_RULES} items={[strom, bs, ab, weitere]} onBooked={vi.fn()} />)
  const warnung = screen.getByText(/Schon gebucht/).closest('.notice-item') ?? assert_fail()
  expect(warnung.textContent).toMatch(/alter Kessel/)
})
