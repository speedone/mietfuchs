// @vitest-environment jsdom
// Die Belegbuchung im Browser (#170): Eingang und Kosten benutzen dieselbe Komponente
// „Auswertung prüfen“, und die Zahlen kommen vom (nachgebauten) Server mit dem echten Planer.
// Die vier Abnahmefälle der Spezifikation stehen hier als „Abnahme A“ bis „Abnahme D“.
import { useLayoutEffect, useState } from 'react'
import { afterEach, assert, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { AssessmentView, CostItem, Extraction, LineFields, LineSuggestion, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider, useHasOpenForm } from '../property'
import { UIProvider } from '../components/feedback'
import Belege from './Belege'
// Die Auswahl der Seitenleiste (App.tsx): Die Seite selbst wählt das Jahr nicht mehr (#346 Schritt 8).
import { PeriodSelect } from '../components/PeriodSelect'
import AssessmentReview from '../components/AssessmentReview'
import { fakeBooking, type FakeBooking } from '../testing/fakeBooking'
import { calendarPeriod } from '../../../shared/period.ts'
import { uploadAnswer } from '../testing/storedUpload'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
// Die Seiten öffnen im Vorjahr des Kalenderjahres (year.tsx).
const YEAR = new Date().getFullYear() - 1

let fake: FakeBooking
let extraction: Extraction
let evaluated: number
// Hält eine Vorschau-Anfrage an, bis der Test sie freigibt (Sperre während `busy`).
let hold: Promise<void> | null
// Ersetzt die Liste der offenen Auswertungen, die der nachgebaute Server liefert.
let openViews: AssessmentView[] | null

const estimate = (id: string, category: string, amountCents: number, extra: Partial<CostItem> = {}): CostItem =>
  ({ id, propertyId: 'objekt-1', period: calendarPeriod(YEAR), category, description: `${category} ${YEAR}`, amountCents, key: 'area', ...extra })
const invoice = (positions: Extraction['positions'], vendor = 'Stadtwerke'): Extraction => ({ vendor, invoiceDate: `${YEAR}-12-31`, positions })

beforeEach(() => {
  evaluated = 0
  hold = null
  openViews = null
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/upload') return uploadAnswer(init)
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url === '/api/intake' || url === '/api/extract') {
      const file = `beleg-${++evaluated}.pdf`
      return json({ file, kind: 'rechnung', extraction, assessment: fake.evaluate(file, extraction, { year: YEAR }) })
    }
    if (hold && url.endsWith('/plan')) await hold
    if (openViews && url.startsWith('/api/assessments?')) return json(openViews)
    const handled = await fake.handle(url, init)
    if (handled) return handled
    if (url.split('?')[0] === '/api/properties') return json([{ id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    return json((init?.method ?? 'GET') === 'GET' ? [] : { ok: true })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const intake = () => render(<PeriodProvider><PropertyProvider><UIProvider><Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
// Seit #765 (Punkt 5) prüft nur der Eingang; mit dem Umschalter des Zeitraums daneben
const intakeWithPeriod = () => render(<PeriodProvider><PropertyProvider><UIProvider><PeriodSelect /><Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)

async function upload(container: HTMLElement, count = 1) {
  const input = await waitFor(() => {
    const found = container.querySelector('input[type="file"][multiple]')
    if (!(found instanceof HTMLInputElement)) throw new Error('das Dateifeld ist noch nicht da')
    return found
  })
  // Fotos statt PDFs: Ein PDF liest der Browser vor dem Hochladen mit pdf.js, das in jsdom nicht läuft.
  const files = Array.from({ length: count }, (_, i) => new File(['JPEG'], `beleg-${i + 1}.jpg`, { type: 'image/jpeg' }))
  fireEvent.change(input, { target: { files } })
}
const actionOf = async (description: string): Promise<HTMLSelectElement> => {
  const el = await screen.findByRole('combobox', { name: `Was geschieht mit „${description}“?` }, SLOW)
  if (!(el instanceof HTMLSelectElement)) throw new Error('kein Auswahlfeld')
  return el
}
// „Jahr der Buchung“ steht als Text mit „Jahr ändern“ (#490); das Feld erst nach dem Klick
function openYears() {
  for (const b of screen.queryAllByRole('button', { name: 'Jahr ändern' })) fireEvent.click(b)
}
async function previewAndBook(): Promise<{ shown: string[] }> {
  fireEvent.click(screen.getByRole('button', { name: 'Vorschau' }))
  const panel = await screen.findByLabelText('Vorschau', {}, SLOW)
  const shown = within(panel).getAllByRole('listitem').map((li) => li.textContent ?? '')
  fireEvent.click(screen.getByRole('button', { name: 'Buchen' }))
  return { shown }
}

test('Abnahme A im Browser: Wasser 700 € + 800 € an die Schätzung über 1.500 €; eine Position, Vorschau gleich Ergebnis', async () => {
  fake = fakeBooking({ items: [estimate('wa', 'Wasser/Abwasser', 150000)], units: UNITS })
  extraction = invoice([{ description: 'Frischwasser', category: 'Wasser/Abwasser', amountEur: 700 }, { description: 'Abwasser', category: 'Wasser/Abwasser', amountEur: 800 }])
  const { container } = intake()
  await upload(container)
  const frisch = await actionOf('Frischwasser')
  expect(frisch.value).toBe('') // Kandidat: nicht vorab angehakt
  fireEvent.change(frisch, { target: { value: 'link:wa' } })
  fireEvent.change(await actionOf('Abwasser'), { target: { value: 'link:wa' } })
  const { shown } = await previewAndBook()
  const done = await screen.findByLabelText('Gebucht', {}, SLOW)
  expect(done.textContent).toContain(shown.join(' · '))
  expect(fake.items.filter((i) => i.category === 'Wasser/Abwasser').map((i) => [i.id, i.amountCents])).toEqual([['wa', 150000]])
})

// Eine Gutschrift wird nur mit Gutschriften als mögliche Doppelung verglichen (candidatePool in
// server/src/assessment.ts); neben der Schätzung über 700 € gibt es keine, also auch keine Rückfrage.
test('Abnahme B im Browser: Restmüll 700 € mit Gutschrift −50 €; die Gutschrift bietet kein Verknüpfen und wird ohne Rückfrage angelegt', async () => {
  fake = fakeBooking({ items: [estimate('mu', 'Müllabfuhr', 70000)], units: UNITS })
  extraction = invoice([{ description: 'Restmüll', category: 'Müllabfuhr', amountEur: 700 }, { description: 'Gutschrift Tonne', category: 'Müllabfuhr', amountEur: -50 }])
  const { container } = intake()
  await upload(container)
  const gutschrift = await actionOf('Gutschrift Tonne')
  expect([...gutschrift.options].map((o) => o.value).some((v) => v.startsWith('link:'))).toBe(false)
  fireEvent.change(await actionOf('Restmüll'), { target: { value: 'link:mu' } })
  fireEvent.change(gutschrift, { target: { value: 'create' } })
  await previewAndBook()
  await screen.findByLabelText('Gebucht', {}, SLOW)
  expect(screen.queryByRole('button', { name: 'Trotzdem anlegen' })).toBeNull()
  expect(fake.items.map((i) => i.amountCents).sort((a, b) => a - b)).toEqual([-5000, 70000])
})

test('Abnahme C im Browser: Schätzung mit §35a 1.000 €, Rechnung ohne Lohnanteil: die Vorschau sagt, dass er entfernt wird', async () => {
  fake = fakeBooking({ items: [estimate('gp', 'Gartenpflege', 150000, { labor35aCents: 100000 })], units: UNITS })
  extraction = invoice([{ description: 'Gartenpflege Saison', category: 'Gartenpflege', amountEur: 1450 }], 'Gärtnerei')
  const { container } = intake()
  await upload(container)
  fireEvent.change(await actionOf('Gartenpflege Saison'), { target: { value: 'link:gp' } })
  fireEvent.click(screen.getByRole('button', { name: 'Vorschau' }))
  expect((await screen.findByLabelText('Vorschau', {}, SLOW)).textContent).toMatch(/Lohnanteil von 1\.000,00\s€ wird entfernt/)
  fireEvent.click(screen.getByRole('button', { name: 'Buchen' }))
  await screen.findByLabelText('Gebucht', {}, SLOW)
  const gp = fake.items.find((i) => i.id === 'gp')
  expect([gp?.amountCents, gp?.labor35aCents]).toEqual([145000, undefined])
})

test('Abnahme D im Browser: doppelt auf „Buchen“ ergibt eine Position', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const { container } = intake()
  await upload(container)
  expect((await actionOf('Grundsteuer B')).value).toBe('create')
  fireEvent.click(screen.getByRole('button', { name: 'Vorschau' }))
  await screen.findByLabelText('Vorschau', {}, SLOW)
  const buchen = screen.getByRole('button', { name: 'Buchen' })
  fireEvent.click(buchen)
  fireEvent.click(buchen)
  await screen.findByLabelText('Gebucht', {}, SLOW)
  await waitFor(() => expect(fake.items).toHaveLength(1))
})

test('Weiter prüfen nach dem Neuladen: eine offene Auswertung steht ohne neue KI-Anfrage wieder da', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  fake.evaluate('alt.pdf', invoice([{ description: 'Hausmeister', category: 'Hauswart', amountEur: 300 }], 'Hausmeisterdienst'), { year: YEAR })
  intake()
  expect((await actionOf('Hausmeister')).value).toBe('create')
  expect(evaluated).toBe(0)
})

test('Geänderter Stand zwischen Vorschau und Buchung: die Seite zeigt die neue Vorschau und bucht nichts', async () => {
  fake = fakeBooking({ items: [estimate('wa', 'Wasser/Abwasser', 140000)], units: UNITS })
  extraction = invoice([{ description: 'Frischwasser', category: 'Wasser/Abwasser', amountEur: 700 }])
  const { container } = intake()
  await upload(container)
  fireEvent.change(await actionOf('Frischwasser'), { target: { value: 'link:wa' } })
  fireEvent.click(screen.getByRole('button', { name: 'Vorschau' }))
  await screen.findByLabelText('Vorschau', {}, SLOW)
  fake.patchItem('wa', { amountCents: 145000 })
  fireEvent.click(screen.getByRole('button', { name: 'Buchen' }))
  expect(await screen.findByText(/Seit der Vorschau hat sich der Stand geändert/, {}, SLOW)).toBeTruthy()
  expect((await screen.findByLabelText('Vorschau', {}, SLOW)).textContent).toMatch(/1\.450,00\s€ → 700,00\s€/)
  expect(fake.items.find((i) => i.id === 'wa')?.amountCents).toBe(145000)
})

test('Position ohne Betrag: Feld leer, rot, nicht vorab angehakt; nicht umlagefähig ohne Schlüssel', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Unlesbar', category: 'Grundsteuer' }, { description: 'Heizungsreparatur', category: 'Nicht umlagefähig', amountEur: 200 }], 'Stadt')
  const { container } = intake()
  await upload(container)
  const unlesbar = await actionOf('Unlesbar')
  expect(unlesbar.value).toBe('')
  const row = unlesbar.closest('tr')
  expect(row?.querySelector('.ampel.rot')).toBeTruthy()
  const betrag = within(row ?? document.body).getByRole('textbox', { name: 'Betrag €' })
  if (!(betrag instanceof HTMLInputElement)) return assert.fail('das Feld „Betrag €“ ist kein Eingabefeld')
  expect(betrag.value).toBe('')
  expect(screen.getByText('trägt der Vermieter')).toBeTruthy()
})

test('„Alle grünen übernehmen“: dieselbe Kostenart aus zwei Belegen wird nicht still zweimal angelegt', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const { container } = intake()
  await upload(container, 2)
  await waitFor(() => expect(screen.getAllByRole('combobox', { name: 'Was geschieht mit „Grundsteuer B“?' })).toHaveLength(2), SLOW)
  fireEvent.click(await screen.findByRole('button', { name: /Alle grünen übernehmen/ }, SLOW))
  expect(await screen.findByText(/Noch zu prüfen: „Grundsteuer B“/, {}, SLOW)).toBeTruthy()
  expect(fake.items).toHaveLength(1)
})

test('Eingaben in einer Karte bleiben stehen, wenn eine andere gebucht wird', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const { container } = intake()
  await upload(container, 2)
  const [first, second] = await waitFor(() => {
    const found = screen.getAllByRole('combobox', { name: 'Was geschieht mit „Grundsteuer B“?' }).map((el) => el.closest('.assessment-review'))
    expect(found).toHaveLength(2)
    return found
  }, SLOW)
  if (!(first instanceof HTMLElement) || !(second instanceof HTMLElement)) return assert.fail('die beiden Karten fehlen')
  fireEvent.change(within(second).getByRole('textbox', { name: 'Betrag €' }), { target: { value: '600,00' } })
  fireEvent.click(within(first).getByRole('button', { name: 'Vorschau' }))
  await within(first).findByLabelText('Vorschau', {}, SLOW)
  fireEvent.click(within(first).getByRole('button', { name: 'Buchen' }))
  await within(first).findByLabelText('Gebucht', {}, SLOW)
  await waitFor(() => expect(fake.requests.filter((r) => r.path.endsWith('/book'))).toHaveLength(1))
  // Die Seite hat nach der Buchung alle Auswertungen neu geladen; die Karte B ist dieselbe.
  await waitFor(() => expect(screen.getByText(/✓ angelegt als/)).toBeTruthy())
  const betrag = within(second).getByRole('textbox', { name: 'Betrag €' })
  if (!(betrag instanceof HTMLInputElement)) return assert.fail('das Feld „Betrag €“ ist kein Eingabefeld')
  expect(betrag.value).toBe('600,00')
})

test('Rückfrage vor dem Anlegen: gibt es schon eine Position derselben Kostenart, legt erst „Trotzdem anlegen“ an', async () => {
  fake = fakeBooking({ items: [estimate('gs', 'Grundsteuer', 61000)], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const { container } = intake()
  await upload(container)
  const action = await actionOf('Grundsteuer B')
  expect(action.value).toBe('') // Kandidat: nicht vorab angehakt
  fireEvent.change(action, { target: { value: 'create' } })
  await previewAndBook()
  fireEvent.click(await screen.findByRole('button', { name: 'Trotzdem anlegen' }, SLOW))
  await screen.findByLabelText('Gebucht', {}, SLOW)
  expect(fake.items.map((i) => i.amountCents).sort((a, b) => a - b)).toEqual([61000, 61240])
})

test('eine ausgewertete Rechnung ist gespeichert, der Jahreswechsel fragt deshalb nicht nach', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const { container } = intakeWithPeriod()
  await upload(container)
  await actionOf('Grundsteuer B')
  const jahr = screen.getByRole('combobox', { name: 'Abrechnungsjahr' })
  fireEvent.change(jahr, { target: { value: String(YEAR - 1) } })
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Abrechnungsjahr' })).toHaveProperty('value', String(YEAR - 1)), SLOW)
  expect(screen.queryByText('Ungespeicherte Änderungen verwerfen?')).toBeNull()
})

test('eine verworfene Zeile zeigt „verworfen“ und nicht „offen lassen“', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }, { description: 'Mahngebühr', category: 'Grundsteuer', amountEur: 5 }], 'Stadt')
  const { container } = intake()
  await upload(container)
  fireEvent.change(await actionOf('Mahngebühr'), { target: { value: 'dismiss' } })
  await previewAndBook()
  await screen.findByLabelText('Gebucht', {}, SLOW)
  await screen.findByText(/✓ angelegt als „Grundsteuer B“/, {}, SLOW)
  const mahn = await actionOf('Mahngebühr')
  expect(mahn.value).toBe('dismiss')
  expect(mahn.selectedOptions[0]?.textContent).toMatch(/verworfen/)
  expect([...mahn.options].some((o) => o.value === '')).toBe(false)
  // Unverändert verworfen ist keine Entscheidung: nichts zu zeigen, nichts zu buchen.
  expect(screen.getByRole('button', { name: 'Vorschau' })).toHaveProperty('disabled', true)
})

test('ein anderes Jahr an der Karte verwirft die sichtbare Vorschau', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const { container } = intake()
  await upload(container)
  await actionOf('Grundsteuer B')
  fireEvent.click(screen.getByRole('button', { name: 'Vorschau' }))
  await screen.findByLabelText('Vorschau', {}, SLOW)
  openYears()
  fireEvent.change(screen.getByRole('combobox', { name: 'Jahr der Buchung' }), { target: { value: String(YEAR - 1) } })
  // #309: Schon der Entwurf nimmt die Vorschau weg; sie sah das bisherige Jahr.
  expect(screen.queryByLabelText('Vorschau')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Jahr der Buchung)' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Speichern (Jahr der Buchung)' })).toBeNull(), SLOW)
  expect(screen.getByRole('combobox', { name: 'Jahr der Buchung' })).toHaveProperty('value', String(YEAR - 1))
  expect(screen.queryByLabelText('Vorschau')).toBeNull()
})

// #309: Das Jahr der Buchung speicherte beim Anklicken. Jetzt ist es ein Entwurf am Feld; solange er
// offen ist, lässt sich weder eine Vorschau holen noch buchen.
function yearPuts(): string[] {
  const puts: string[] = []
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT' && /^\/api\/assessments\/[^/?]+$/.test(url)) puts.push(String(init.body))
    return inner(url, init)
  })
  return puts
}
const yearBox = () => {
  openYears()
  return screen.getByRole('combobox', { name: 'Jahr der Buchung' }) as HTMLSelectElement
}

test('#309: das Jahr der Buchung sendet erst mit „Speichern“, genau einmal', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const puts = yearPuts()
  const { container } = intake()
  await upload(container)
  await actionOf('Grundsteuer B')
  fireEvent.change(yearBox(), { target: { value: String(YEAR - 1) } })
  expect(puts).toEqual([])
  expect(screen.getByRole('button', { name: 'Vorschau' })).toHaveProperty('disabled', true)
  expect(screen.getByText(/Erst das Jahr speichern oder verwerfen/)).toBeTruthy()
  const knopf = screen.getByRole('button', { name: 'Speichern (Jahr der Buchung)' })
  fireEvent.click(knopf)
  fireEvent.click(knopf)
  await waitFor(() => expect(screen.queryByRole('button', { name: /Jahr der Buchung\)$/ })).toBeNull(), SLOW)
  expect(puts).toEqual([JSON.stringify({ year: YEAR - 1 })])
  expect(screen.getByRole('button', { name: 'Vorschau' })).toHaveProperty('disabled', false)
})

test('#309: „Verwerfen“ stellt das Jahr der Buchung her, ohne zu senden', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const puts = yearPuts()
  const { container } = intake()
  await upload(container)
  await actionOf('Grundsteuer B')
  fireEvent.change(yearBox(), { target: { value: String(YEAR + 1) } })
  fireEvent.click(screen.getByRole('button', { name: 'Verwerfen (Jahr der Buchung)' }))
  expect(yearBox().value).toBe(String(YEAR))
  expect(puts).toEqual([])
})

test('#309: lehnt der Server das Jahr ab, steht der Grund am Knopf und der Entwurf bleibt', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT' && /^\/api\/assessments\/[^/?]+$/.test(url)) {
      return new Response(JSON.stringify({ error: 'Aus diesem Beleg ist schon etwas gebucht.' }), { status: 409, headers: { 'content-type': 'application/json' } })
    }
    return inner(url, init)
  })
  const { container } = intake()
  await upload(container)
  await actionOf('Grundsteuer B')
  fireEvent.change(yearBox(), { target: { value: String(YEAR - 1) } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Jahr der Buchung)' }))
  const alert = await screen.findByText(/^Nicht gespeichert: .*schon etwas gebucht/, {}, SLOW)
  expect(alert.closest('.draft-actions')).not.toBeNull()
  expect(yearBox().value).toBe(String(YEAR - 1))
})

test('kommt eine neue Auswertung (eine andere Karte wird gebucht), verschwindet die Vorschau dieser Karte', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const { container } = intake()
  await upload(container, 2)
  const [first, second] = await waitFor(() => {
    const found = screen.getAllByRole('combobox', { name: 'Was geschieht mit „Grundsteuer B“?' }).map((el) => el.closest('.assessment-review'))
    expect(found).toHaveLength(2)
    return found
  }, SLOW)
  if (!(first instanceof HTMLElement) || !(second instanceof HTMLElement)) return assert.fail('die beiden Karten fehlen')
  fireEvent.click(within(second).getByRole('button', { name: 'Vorschau' }))
  await within(second).findByLabelText('Vorschau', {}, SLOW)
  fireEvent.click(within(first).getByRole('button', { name: 'Vorschau' }))
  await within(first).findByLabelText('Vorschau', {}, SLOW)
  fireEvent.click(within(first).getByRole('button', { name: 'Buchen' }))
  await within(first).findByLabelText('Gebucht', {}, SLOW)
  await waitFor(() => expect(within(second).queryByLabelText('Vorschau')).toBeNull(), SLOW)
})

test('während die Vorschau läuft, lässt sich das Jahr der Karte nicht ändern', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const { container } = intake()
  await upload(container)
  await actionOf('Grundsteuer B')
  let release = () => {}
  hold = new Promise<void>((resolve) => { release = resolve })
  fireEvent.click(screen.getByRole('button', { name: 'Vorschau' }))
  openYears()
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Jahr der Buchung' })).toHaveProperty('disabled', true))
  release()
  await screen.findByLabelText('Vorschau', {}, SLOW)
  expect(screen.getByRole('combobox', { name: 'Jahr der Buchung' })).toHaveProperty('disabled', false)
})

test('„grüne Vorschläge bereit“ zählt nur, was „Alle grünen übernehmen“ auch bucht', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  // Grün, aber nicht vorab angehakt: „Alle grünen“ bucht die Zeile nicht, also zählt sie dort nicht.
  openViews = [crafted({}, { level: 'gruen', preselected: false })]
  intake()
  expect((await actionOf('Hausmeister')).value).toBe('')
  expect(screen.queryByRole('button', { name: /Alle grünen übernehmen/ })).toBeNull()
})

// Eine Auswertung, wie der Server sie liefern könnte, für Fälle, die der echte Planer heute nicht
// erzeugt (eine Kostenart aus dem Altbestand, ein grüner Vorschlag ohne Vorauswahl).
const crafted = (fields: Partial<LineFields>, extra: Partial<LineSuggestion> = {}): AssessmentView => ({
  id: 'a1', file: 'alt.pdf', propertyId: 'objekt-1', year: YEAR, detectedYear: YEAR, requestedYear: YEAR, requestedPeriod: calendarPeriod(YEAR), serviceFrom: null, serviceTo: null, serviceStart: null, vendor: 'Hausmeisterdienst', invoiceDate: null,
  totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false, source: 'ki', invoiceNumber: null, eInvoiceNotes: [], nextIdx: 1, createdAt: '2026-10-02T00:00:00.000Z',
  originalName: 'alt.pdf', open: true, sumWarning: null,
  lines: [{
    idx: 0, description: 'Hausmeister', category: 'Hauswart', categoryGuessed: false, amountCents: 30000, labor35aCents: null,
    booking: null, costItemId: null, dismissed: false, reassessed: false, laborGuessed: false, state: 'open', itemDescription: null,
    suggestion: {
      fields: { description: 'Hausmeister', category: 'Hauswart', amountCents: 30000, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null, ...fields },
      candidates: [], level: 'gelb', reasons: [], preselected: false, ...extra,
    },
  }],
})

test('der eigene Leistungszeitraum einer Zeile steht in der Zeile, ohne Angabe steht nichts da (#1033)', () => {
  const v = crafted({})
  const { rerender } = render(<UIProvider><AssessmentReview assessment={v} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.queryByText(/Leistungszeitraum laut Rechnung/)).toBeNull()
  rerender(<UIProvider><AssessmentReview assessment={{ ...v, lines: v.lines.map((l) => ({ ...l, serviceFrom: '2024-05-01', serviceTo: '2024-12-31' })) }} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.getByText('Leistungszeitraum laut Rechnung: 01.05.–31.12.2024')).toBeTruthy()
  rerender(<UIProvider><AssessmentReview assessment={{ ...v, lines: v.lines.map((l) => ({ ...l, serviceFrom: '2024-05-01', serviceTo: null })) }} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.getByText('Leistungsbeginn laut Rechnung: 01.05.2024')).toBeTruthy()
})

test('eine reine Heizrechnung nennt die Heizperiode und wo sie abgerechnet wird, ohne eigene Heizperiode steht nichts da (#1315)', () => {
  const v = { ...crafted({}), targetPeriod: calendarPeriod(2025), targetLabel: '2025' }
  const { rerender } = render(<UIProvider><AssessmentReview assessment={v} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.queryByText(/Heizperiode/)).toBeNull()
  rerender(<UIProvider><AssessmentReview assessment={{ ...v, heatingPeriodLabel: '2024/2025' }} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.getByText('Die Heizkosten kommen in die Heizperiode 2024/2025; abgerechnet wird sie in 2025.')).toBeTruthy()
  // Gemischter Beleg: Das Jahr der Buchung gilt für die Heizkosten nicht
  rerender(<UIProvider><AssessmentReview assessment={{ ...v, heatingElsewhere: { heatingPeriodLabel: '2024/2025', targetLabel: '2025' } }} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.getByText('Die Heizkosten dieses Belegs kommen in die Heizperiode 2024/2025; abgerechnet wird sie in 2025. Das Jahr der Buchung oben zeigt, wohin die übrigen Zeilen kommen.')).toBeTruthy()
})

test('je Beleg die Wahl „nach Leistungszeitraum“ oder „nach Zahlung“, nur wenn der Server sie anbietet (#1033)', async () => {
  const v = crafted({})
  const { rerender } = render(<UIProvider><AssessmentReview assessment={v} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.queryByRole('radio', { name: /nach Zahlung/ })).toBeNull()
  const sent: unknown[] = []
  let answered: AssessmentView | null = null
  const offered: AssessmentView = { ...v, paymentChoice: { active: false, label: '2025', heating: true } }
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify({ ...offered, byPayment: true, paymentChoice: { active: true, label: '2025', heating: true } }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  rerender(<UIProvider><AssessmentReview assessment={offered} units={UNITS} onChange={(a) => { answered = a }} /></UIProvider>)
  const service = screen.getByRole('radio', { name: 'nach Leistungszeitraum' })
  if (!(service instanceof HTMLInputElement)) return assert.fail('kein Auswahlknopf')
  expect(service.checked).toBe(true)
  expect(screen.getByText(/Heizkosten bleiben beim Zeitraum der Leistung/)).toBeTruthy()
  fireEvent.click(screen.getByRole('radio', { name: 'nach Zahlung, alles in 2025' }))
  // Erst „Speichern“ schickt die Wahl (#309); bis dahin keine Vorschau
  expect(sent).toEqual([])
  const preview = screen.getByRole('button', { name: 'Vorschau' })
  if (!(preview instanceof HTMLButtonElement)) return assert.fail('kein Knopf')
  expect(preview.disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: /Speichern/ }))
  await waitFor(() => expect(answered).not.toBeNull())
  expect(sent).toEqual([{ byPayment: true }])
  // Ist schon gebucht, steht nur noch da, wonach der Beleg geht
  rerender(<UIProvider><AssessmentReview assessment={{ ...v, byPayment: true }} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.queryByRole('radio', { name: /nach Zahlung/ })).toBeNull()
  expect(screen.getByText(/Dieser Beleg wird nach Zahlung gebucht/)).toBeTruthy()
})

test('nach Zahlung bei abweichendem Abrechnungsjahr: gefragt wird das Zahlungsdatum, nicht das Jahr der Buchung (#1033)', async () => {
  const v = crafted({})
  const sent: unknown[] = []
  let answered: AssessmentView | null = null
  const offered: AssessmentView = { ...v, invoiceDate: '2025-12-15', paymentChoice: { active: false, label: '2025/2026', heating: false, paidOn: '2025-12-15' } }
  const paid: AssessmentView = { ...offered, byPayment: true, paidOn: '2026-05-10', year: 2026, paymentChoice: { active: true, label: '2026/2027', heating: false, paidOn: '2026-05-10' } }
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify(paid), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  const { rerender } = render(<UIProvider><AssessmentReview assessment={offered} units={UNITS} onChange={(a) => { answered = a }} periodLabelAt={(d) => (d >= '2026-05-01' ? '2026/2027' : '2025/2026')} /></UIProvider>)
  expect(screen.queryByLabelText('Bezahlt am')).toBeNull()
  expect(screen.queryByText(/ändern Sie danach das Jahr der Buchung/)).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: 'nach Zahlung, alles in 2025/2026' }))
  const day = screen.getByLabelText('Bezahlt am')
  if (!(day instanceof HTMLInputElement)) return assert.fail('kein Datumsfeld')
  expect(day.value).toBe('2025-12-15')
  // Eine Zahlung vor dem Rechnungsdatum ist möglich, aber meist vertippt
  const early = /liegt vor dem Rechnungsdatum/
  expect(screen.queryByText(early)).toBeNull()
  fireEvent.change(day, { target: { value: '2025-03-01' } })
  expect(screen.getByText(early)).toBeTruthy()
  // Ein vertipptes Jahr führt nirgends hin
  fireEvent.change(day, { target: { value: '0002-05-10' } })
  expect(screen.getByRole('radio', { name: 'nach Zahlung' })).toBeTruthy()
  fireEvent.change(day, { target: { value: '2026-05-10' } })
  expect(screen.queryByText(early)).toBeNull()
  // Der Zeitraum folgt dem neuen Tag sofort
  expect(screen.getByRole('radio', { name: 'nach Zahlung, alles in 2026/2027' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Speichern/ }))
  await waitFor(() => expect(answered).not.toBeNull())
  expect(sent).toEqual([{ byPayment: true, paidOn: '2026-05-10' }])
  rerender(<UIProvider><AssessmentReview assessment={paid} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.getByRole('radio', { name: 'nach Zahlung, alles in 2026/2027' })).toBeTruthy()
  // Das Jahr der Buchung führte hier in einen falschen Zeitraum und steht deshalb nicht mehr da
  expect(screen.queryByText(/Jahr der Buchung/)).toBeNull()
})

test('eine Kostenart, die es in der Liste nicht gibt, steht im Auswahlfeld als gewählt da', () => {
  render(<UIProvider><AssessmentReview assessment={crafted({ category: 'Hausmeister (alt)' })} units={UNITS} onChange={() => {}} /></UIProvider>)
  const kostenart = screen.getByRole('combobox', { name: 'Kostenart' })
  if (!(kostenart instanceof HTMLSelectElement)) return assert.fail('die Kostenart ist kein Auswahlfeld')
  expect(kostenart.value).toBe('Hausmeister (alt)')
})

test('eine Kreditrate steht ohne Kostenart da, die Auswahl fragt und der Grund steht dabei (#1207)', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = { vendor: 'Bank', invoiceDate: `${YEAR}-03-01`, positions: [{ description: 'Kreditrate Heizung', category: 'Heizung und Warmwasser', amountEur: 900 }] }
  const { container } = intake()
  await upload(container)
  expect((await actionOf('Kreditrate Heizung')).value).toBe('')
  const kostenart = screen.getByRole('combobox', { name: 'Kostenart' })
  if (!(kostenart instanceof HTMLSelectElement)) return assert.fail('die Kostenart ist kein Auswahlfeld')
  expect(kostenart.value).toBe('')
  expect(kostenart.selectedOptions[0]?.textContent).toBe('Bitte wählen')
  expect(container.textContent).toMatch(/Nur die Zinsen sind Werbungskosten, die Tilgung nicht/)
  expect(container.textContent).toMatch(/Nicht übernehmbar/)
  // Nach der Wahl bleibt die Meldung nicht stehen, nach der Bestätigung auch der Hinweis zur Tilgung nicht
  fireEvent.change(kostenart, { target: { value: 'Nicht umlagefähig' } })
  expect(container.textContent).not.toMatch(/Nicht übernehmbar/)
  fireEvent.click(screen.getByRole('button', { name: 'Der Betrag ist nur der Zinsanteil' }))
  expect(document.activeElement).toBe(screen.getByDisplayValue('Zinsanteil Kreditrate Heizung'))
  expect(container.textContent).not.toMatch(/die Tilgung nicht/)
})

test('ist die Kreditrate schon erfasst, bietet die Zeile ohne Kostenart das Verknüpfen an (#1207)', async () => {
  fake = fakeBooking({ items: [estimate('alt', 'Nicht umlagefähig', 90000, { description: 'Kreditrate Januar' })], units: UNITS })
  extraction = { vendor: 'Bank', invoiceDate: `${YEAR}-03-01`, positions: [{ description: 'Kreditrate Januar', category: 'Nicht umlagefähig', amountEur: 900 }] }
  const { container } = intake()
  await upload(container)
  const action = await actionOf('Kreditrate Januar')
  expect([...action.options].map((o) => o.value)).toContain('link:alt')
})

test('Zinsen und Tilgung als eine Position nur nach Rückfrage, und die Beschreibung nennt die Rate (#1207)', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = { vendor: 'Bank', invoiceDate: `${YEAR}-03-01`, positions: [{ description: 'Darlehenszinsen Januar', category: 'Nicht umlagefähig', amountEur: 300 }, { description: 'Tilgung Januar', category: 'Nicht umlagefähig', amountEur: 600 }] }
  const { container } = intake()
  await upload(container)
  await actionOf('Tilgung Januar')
  fireEvent.click(screen.getByRole('button', { name: 'Alle Zeilen als eine Position anlegen' }))
  const dialog = await screen.findByRole('dialog', { name: /Alle Zeilen als eine Position/ }, SLOW)
  expect(dialog.textContent).toMatch(/Diese Zeilen enthalten Tilgung/)
  expect(within(dialog).getByDisplayValue('Kreditrate Bank')).toBeTruthy()
  fireEvent.change(within(dialog).getByRole('combobox', { name: /Kostenart/ }), { target: { value: 'Nicht umlagefähig' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  expect(await screen.findByRole('button', { name: 'Trotzdem anlegen' }, SLOW)).toBeTruthy()
  expect(fake.items).toEqual([])
})

// Eine Eingabe, die nach dem Einfügen der Karte, aber vor Reacts nachgelagerten Effekten ankommt,
// darf nicht verloren gehen. So geschah es: Der Effekt, der die Eingaben bei neuer Gestalt der
// Zeilen zurücksetzt, lief auch beim ersten Einfügen und überschrieb, was schon eingegeben war.
// Abnahme A buchte so nur „Abwasser“ (80000 statt 150000 Cent). Der Layout-Effekt setzt die
// Eingabe genau in diese Lücke: nach dem Einfügen, vor den nachgelagerten Effekten.
test('eine Eingabe gleich nach dem Erscheinen der Karte bleibt stehen', () => {
  function EarlyInput() {
    useLayoutEffect(() => {
      fireEvent.change(screen.getByRole('combobox', { name: 'Was geschieht mit „Hausmeister“?' }), { target: { value: 'create' } })
    }, [])
    return null
  }
  render(<UIProvider><AssessmentReview assessment={crafted({})} units={UNITS} onChange={() => {}} /><EarlyInput /></UIProvider>)
  expect(screen.getByRole('combobox', { name: 'Was geschieht mit „Hausmeister“?' })).toHaveProperty('value', 'create')
})

// ---------- Schlussdurchsicht ----------

// Eine Jahresrechnung vom Februar ohne Leistungszeitraum: Das Jahr aus dem Beleg ist das Folgejahr.
const februar = (): Extraction => ({ vendor: 'Hausmeisterdienst', invoiceDate: `${YEAR + 1}-02-10`, positions: [{ description: 'Hausmeister', category: 'Hauswart', amountEur: 300 }] })

test('I1: ein Beleg aus einem anderen Jahr ist nicht vorab angehakt, und „Alle grünen übernehmen“ bucht ihn nicht', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = februar()
  const { container } = intake()
  await upload(container)
  expect((await actionOf('Hausmeister')).value).toBe('')
  expect(screen.getByText(`Jahr ${YEAR + 1}`)).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Alle grünen übernehmen/ })).toBeNull()
  expect(fake.items).toHaveLength(0)
})

test('I1: der Eingang nennt das Jahr des Belegs, und die Vorschau das Jahr der neuen Position', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = februar()
  const { container } = intake()
  await upload(container)
  const action = await actionOf('Hausmeister')
  expect(action.value).toBe('')
  // Ein anderes Jahr als das gewählte steht offen als Auswahl an der Karte
  expect((screen.getByRole('combobox', { name: 'Jahr der Buchung' }) as HTMLSelectElement).value).toBe(String(YEAR + 1))
  fireEvent.change(action, { target: { value: 'create' } })
  const { shown } = await previewAndBook()
  expect(shown[0]).toMatch(new RegExp(`^Neu für ${YEAR + 1}: „Hausmeister“`))
  await screen.findByLabelText('Gebucht', {}, SLOW)
  expect(fake.items.map((i) => i.period)).toEqual([calendarPeriod(YEAR + 1)])
})

test('I2: nur Verwerfen zeigt in Vorschau und Erfolgsmeldung, was geschieht', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Mahngebühr', category: 'Grundsteuer', amountEur: 5 }], 'Stadt')
  const { container } = intake()
  await upload(container)
  fireEvent.change(await actionOf('Mahngebühr'), { target: { value: 'dismiss' } })
  fireEvent.click(screen.getByRole('button', { name: 'Vorschau' }))
  const panel = await screen.findByLabelText('Vorschau', {}, SLOW)
  expect(panel.textContent).toContain('„Mahngebühr“ wird verworfen.')
  fireEvent.click(screen.getByRole('button', { name: 'Buchen' }))
  const done = await screen.findByLabelText('Gebucht', {}, SLOW)
  expect(done.textContent).toContain('„Mahngebühr“ wird verworfen.')
})

test('I2: ändert sich die Gestalt der Zeilen von außen, verschwinden Vorschau und Erfolgsmeldung', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  const view = fake.evaluate('g.pdf', invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt'), { year: YEAR })
  let current = view
  const { rerender } = render(<UIProvider><AssessmentReview assessment={current} units={UNITS} onChange={(next) => { current = next }} /></UIProvider>)
  expect((await actionOf('Grundsteuer B')).value).toBe('create')
  await previewAndBook()
  await waitFor(() => expect(current.lines[0]?.state).toBe('created'), SLOW)
  rerender(<UIProvider><AssessmentReview assessment={current} units={UNITS} onChange={(next) => { current = next }} /></UIProvider>)
  expect(screen.getByLabelText('Gebucht')).toBeTruthy()
  // Ein anderer Tab löscht die Position: Die Zeile ist wieder offen, die Meldung gilt nicht mehr.
  await fake.handle(`/api/costItems/${current.lines[0]?.costItemId ?? ''}`, { method: 'DELETE' })
  const reopened = await (await fake.handle(`/api/assessments/${view.id}`))?.json()
  rerender(<UIProvider><AssessmentReview assessment={reopened} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.queryByLabelText('Gebucht')).toBeNull()
  expect(screen.queryByLabelText('Vorschau')).toBeNull()
})

test('M2: der Hinweis zu einer Position mit Einzelbeträgen sagt, die Zeile nach dem Aktualisieren zu verwerfen', () => {
  const view = crafted({}, { candidates: [{ id: 'hz', description: 'Heizung laut Messdienst', amountCents: 90000, invoiceFile: null, key: 'amounts', formOnly: true }] })
  render(<UIProvider><AssessmentReview assessment={view} units={UNITS} onChange={() => {}} onOpenItem={() => {}} /></UIProvider>)
  expect(screen.getByText(/verwerfen Sie diese Zeile hier danach/)).toBeTruthy()
})

// Durchsicht von PR 2 (#455): Ein Teil einer aufgeteilten Rechnung gehört keiner Gemeinschaftsabrechnung; der Hinweis sagt, was er ist.
test('#455: der Hinweis zu einem Teil einer aufgeteilten Rechnung nennt den Teil, nicht die Gemeinschaftsabrechnung', () => {
  const view = crafted({}, { candidates: [{ id: 'gs', description: 'Grundsteuer (anteilig 01.01.–30.04.)', amountCents: 16000, invoiceFile: null, key: 'area', formOnly: true, part: true }] })
  render(<UIProvider><AssessmentReview assessment={view} units={UNITS} onChange={() => {}} onOpenItem={() => {}} /></UIProvider>)
  expect(screen.getByText(/ist ein Teil einer aufgeteilten Rechnung/)).toBeTruthy()
  expect(screen.queryByText(/laut Gemeinschaftsabrechnung/)).toBeNull()
  expect(screen.getByText(/verwerfen Sie diese Zeile hier danach/)).toBeTruthy()
})

// #1027: Eine Zeile, die nach Tagen geteilt wird, lässt sich nur neu anlegen; der Hinweis zur gleichnamigen Position sagt das.
test('#1027: der Hinweis an einer geteilten Zeile sagt, dass sie mit einer anderen Position nicht verknüpft wird', () => {
  const view = crafted({}, { candidates: [{ id: 'gs', description: 'Grundsteuer Schätzung', amountCents: 36000, invoiceFile: null, key: 'area', formOnly: true, splitLine: true }] })
  render(<UIProvider><AssessmentReview assessment={view} units={UNITS} onChange={() => {}} onOpenItem={() => {}} /></UIProvider>)
  expect(screen.getByText(/geteilt; mit „Grundsteuer Schätzung“ lässt sie sich deshalb nicht verknüpfen/)).toBeTruthy()
  expect(screen.queryByText(/laut Gemeinschaftsabrechnung/)).toBeNull()
})

// #1027, Durchsicht S4: Eine geteilt angelegte Zeile nennt ihre Teile mit Betrag und den Rückweg über alle Teile.
test('#1027: eine geteilt angelegte Zeile nennt alle Teile und „Rückgängig: alle Teile löschen“', () => {
  const base = crafted({})
  const line = base.lines[0] ?? assert.fail('keine Zeile')
  const view: AssessmentView = { ...base, lines: [{
    ...line, state: 'created', booking: 'created', costItemId: 'p2', suggestion: null, itemDescription: 'Hausmeister (anteilig 01.07.–31.12.2026)',
    itemParts: [
      { id: 'p1', description: 'Hausmeister (anteilig 01.01.–30.06.2026)', amountCents: 14877, periodLabel: '2025/2026' },
      { id: 'p2', description: 'Hausmeister (anteilig 01.07.–31.12.2026)', amountCents: 15123, periodLabel: '2026/2027' },
    ],
  }] }
  render(<UIProvider><AssessmentReview assessment={view} units={UNITS} onChange={() => {}} onOpenItem={() => {}} /></UIProvider>)
  expect(screen.getByText(/angelegt als 2 Teile: 2025\/2026 148,77 €, 2026\/2027 151,23 €/)).toBeTruthy()
  expect(screen.getByText(/Rückgängig: alle 2 Teile löschen/)).toBeTruthy()
})

// #1027, Durchsicht (KANN): Sind Teile gelöscht, nennt die Zeile den übrigen Teil und „übrige Teile gelöscht“ statt des
// Betrags der Zeile, der so nicht mehr in den Kosten steht.
test('#1027: nach dem Löschen bis auf einen Teil zeigt die Zeile „übrige Teile gelöscht“ statt des Zeilenbetrags', () => {
  const base = crafted({})
  const line = base.lines[0] ?? assert.fail('keine Zeile')
  const view: AssessmentView = { ...base, lines: [{
    ...line, amountCents: 30000, state: 'created', booking: 'created', costItemId: 'p2', suggestion: null, itemDescription: 'Hausmeister (anteilig 01.07.–31.12.2026)',
    itemParts: [{ id: 'p2', description: 'Hausmeister (anteilig 01.07.–31.12.2026)', amountCents: 15123, periodLabel: '2026/2027' }],
    partsDeleted: true,
  }] }
  render(<UIProvider><AssessmentReview assessment={view} units={UNITS} onChange={() => {}} onOpenItem={() => {}} /></UIProvider>)
  expect(screen.getByText(/angelegt; übrig ist 2026\/2027 151,23 €/)).toBeTruthy()
  expect(screen.getAllByText(/übrige Teile gelöscht/).length).toBeGreaterThan(0)
  expect(screen.queryByText(/300,00/)).toBeNull()
  expect(screen.getByText(/Rückgängig: den übrigen Teil löschen/)).toBeTruthy()
})

// ---------- Integrationsdurchsicht ----------

test('H1: eine erneut ausgewertete Zeile an eine schon aus diesem Beleg gebuchte Position verknüpfen fragt mit „Trotzdem verknüpfen“ nach', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  const ex = invoice([{ description: 'Frischwasser', category: 'Wasser/Abwasser', amountEur: 700 }, { description: 'Abwasser', category: 'Wasser/Abwasser', amountEur: 800 }])
  const first = fake.evaluate('w.pdf', ex, { year: YEAR })
  const fieldsAt = (i: number): LineFields => first.lines[i]?.suggestion?.fields ?? assert.fail('kein Vorschlag')
  const decisions = [
    { idx: 0, action: 'create', fields: { ...fieldsAt(0), amountCents: 75000 } },
    { idx: 1, action: 'create', fields: fieldsAt(1) },
  ]
  const post = (p: string, body: unknown) => fake.handle(p, { method: 'POST', body: JSON.stringify(body) })
  const plan = await (await post(`/api/assessments/${first.id}/plan`, { decisions }))?.json()
  expect((await post(`/api/assessments/${first.id}/book`, { decisions, token: plan.token }))?.status).toBe(200)
  const frisch = fake.items.find((i) => i.description === 'Frischwasser') ?? assert.fail('Frischwasser fehlt')
  const again = fake.evaluateAgain('w.pdf', ex)
  render(<UIProvider><AssessmentReview assessment={again} units={UNITS} onChange={() => {}} /></UIProvider>)
  const selects = await screen.findAllByRole('combobox', { name: 'Was geschieht mit „Frischwasser“?' }, SLOW)
  const open = selects.find((el) => el instanceof HTMLSelectElement && [...el.options].some((o) => o.value === `link:${frisch.id}`))
  if (!(open instanceof HTMLSelectElement)) return assert.fail('die gebuchte Position wird nicht zum Verknüpfen angeboten')
  fireEvent.change(open, { target: { value: `link:${frisch.id}` } })
  await previewAndBook()
  const button = await screen.findByRole('button', { name: 'Trotzdem verknüpfen' }, SLOW)
  // In der Vorschau und im Dialog (#1033)
  expect(within(screen.getByRole('alertdialog')).getByText(/ist schon aus diesem Beleg gebucht \(750,00\s€\)/)).toBeTruthy()
  expect(within(screen.getByRole('alertdialog')).getByRole('heading').textContent).toBe('Schon erfasst?')
  expect(fake.items.find((i) => i.id === frisch.id)?.amountCents).toBe(75000)
  fireEvent.click(button)
  await screen.findByLabelText('Gebucht', {}, SLOW)
  expect(fake.items.find((i) => i.id === frisch.id)?.amountCents).toBe(145000)
})

// Durchsicht zu #309, MUSS 1: „Alle grünen übernehmen“ buchte eine Auswertung im gespeicherten Jahr, während
// ihre Karte ein anderes, ungespeichertes Jahr zeigte. Eine solche Auswertung bleibt jetzt außen vor.
test('#309: „Alle grünen übernehmen“ bucht keine Auswertung mit ungespeichertem Jahr', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const { container } = intake()
  await upload(container)
  await actionOf('Grundsteuer B')
  expect(await screen.findByRole('button', { name: /Alle grünen übernehmen/ }, SLOW)).toBeTruthy()
  fireEvent.change(yearBox(), { target: { value: String(YEAR - 1) } })
  // Der Beleg zählt nicht mehr als bereit; die Leiste sagt, warum, auch beim einzigen Beleg (Nachprüfung A1).
  await waitFor(() => expect(screen.queryByRole('button', { name: /Alle grünen übernehmen/ })).toBeNull(), SLOW)
  expect(screen.getByText(/1 Beleg mit ungespeichertem Jahr oder geänderter Zeile bleibt außen vor/)).toBeTruthy()
  expect(fake.items).toEqual([])
  // Mit „Speichern“ ist das Jahr fest, und die Zeile wird wie auf main nicht mehr grün angeboten,
  // oder eben im gespeicherten Jahr; verworfen kommt das Angebot zurück.
  fireEvent.click(screen.getByRole('button', { name: 'Verwerfen (Jahr der Buchung)' }))
  expect(await screen.findByRole('button', { name: /Alle grünen übernehmen/ }, SLOW)).toBeTruthy()
})

test('#309: mit einem zweiten Beleg ohne Entwurf bucht „Alle grünen“ nur diesen und nennt den anderen', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const { container } = intake()
  await upload(container, 2)
  const karten = await waitFor(() => {
    openYears()
    const found = screen.getAllByRole('combobox', { name: 'Jahr der Buchung' })
    expect(found).toHaveLength(2)
    return found
  }, SLOW)
  fireEvent.change(karten[0] ?? assert.fail('Karte fehlt'), { target: { value: String(YEAR - 1) } })
  expect(await screen.findByText(/1 Beleg mit ungespeichertem Jahr oder geänderter Zeile bleibt außen vor/, {}, SLOW)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Alle grünen übernehmen/ }))
  await waitFor(() => expect(fake.items).toHaveLength(1), SLOW)
  // Die Übernahme läuft der Reihe nach; auch danach bleibt es bei einer Position.
  await new Promise((r) => setTimeout(r, 300))
  expect(fake.items).toHaveLength(1)
  expect(fake.items[0]?.period).toBe(calendarPeriod(YEAR))
})

// #346, Schritt 7a: Gewählte Aktionen je Zeile zählen als offenes Formular; der Vorschlag, wie die Karte
// beginnt, nicht.
test('7a: eine geänderte Aktion an einer Zeile meldet die Karte an, zurück zum Vorschlag nicht', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Grundsteuer B', category: 'Grundsteuer', amountEur: 612.4 }], 'Stadt')
  const probe = { open: () => false }
  function Offen() {
    probe.open = useHasOpenForm()
    return null
  }
  const { container } = render(<PeriodProvider><PropertyProvider><UIProvider><Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} /><Offen /></UIProvider></PropertyProvider></PeriodProvider>)
  await upload(container)
  const action = await actionOf('Grundsteuer B')
  const vorher = action.value
  expect(probe.open()).toBe(false)
  fireEvent.change(action, { target: { value: 'dismiss' } })
  expect(probe.open()).toBe(true)
  fireEvent.change(await actionOf('Grundsteuer B'), { target: { value: vorher } })
  expect(probe.open()).toBe(false)
})

// Durchsicht von M10: Die zwei Zeilen einer Position bilden eine Gruppe (eigenes <tbody>), damit „Was geschieht?“
// nicht zur Position darüber zu gehören scheint; die Auswahl hat eine großzügige Grenze statt keiner.
test('Auswertung: je Position ein eigenes tbody mit Wahl, Betrag und Feldern', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Gartenpflege', category: 'Gartenpflege', amountEur: 300 }, { description: 'Hausmeister', category: 'Hauswart', amountEur: 200 }], 'Grün')
  const { container } = intake()
  await upload(container)
  const garten = await actionOf('Gartenpflege')
  const group = garten.closest('tbody')
  if (!group) return assert.fail('Keine Gruppe je Position')
  expect(within(group).getAllByRole('textbox', { name: 'Beschreibung' }).map((i) => (i as HTMLInputElement).value)).toEqual(['Gartenpflege'])
  expect(within(group).getByRole('textbox', { name: '§35a-Lohn €' })).toBeTruthy()
  expect((await actionOf('Hausmeister')).closest('tbody')).not.toBe(group)
  expect(garten.classList.contains('select-wide')).toBe(true)
})

// Durchsicht der Hinweiskästen: „✓ Gebucht“ ist ein Erfolg, kein Hinweis mit „Warnung“; er steht in einer Statusmeldung.
test('nach dem Buchen steht „Gebucht“ als Erfolg, nicht als Warnung', async () => {
  fake = fakeBooking({ items: [estimate('wa', 'Wasser/Abwasser', 150000)], units: UNITS })
  extraction = invoice([{ description: 'Frischwasser', category: 'Wasser/Abwasser', amountEur: 700 }])
  const { container } = intake()
  await upload(container)
  fireEvent.change(await actionOf('Frischwasser'), { target: { value: 'link:wa' } })
  await previewAndBook()
  const done = await screen.findByLabelText('Gebucht', {}, SLOW)
  expect(done.closest('.notice-item')).toBeNull()
  expect(done.getAttribute('role')).toBe('status')
  expect(done.classList.contains('ok')).toBe(true)
})

// Fehlender Test aus der Bestandsaufnahme (#490): Nach dem Übernehmen führen „→ Kosten ansehen“ und „→ Zur Abrechnung“
// weiter; vorher gibt es beide nicht.
test('Eingang: nach dem Buchen führen „→ Kosten ansehen“ und „→ Zur Abrechnung“ weiter', async () => {
  fake = fakeBooking({ items: [estimate('wa', 'Wasser/Abwasser', 150000)], units: UNITS })
  extraction = invoice([{ description: 'Frischwasser', category: 'Wasser/Abwasser', amountEur: 700 }])
  const onNavigate = vi.fn()
  const { container } = render(<PeriodProvider><PropertyProvider><UIProvider><Belege view="eingang" units={UNITS} settings={null} onNavigate={onNavigate} /></UIProvider></PropertyProvider></PeriodProvider>)
  await upload(container)
  fireEvent.change(await actionOf('Frischwasser'), { target: { value: 'link:wa' } })
  expect(screen.queryByRole('button', { name: '→ Kosten ansehen' })).toBeNull()
  await previewAndBook()
  await screen.findByLabelText('Gebucht', {}, SLOW)
  fireEvent.click(await screen.findByRole('button', { name: '→ Kosten ansehen' }, SLOW))
  expect(onNavigate).toHaveBeenLastCalledWith('kosten')
  fireEvent.click(screen.getByRole('button', { name: '→ Zur Abrechnung' }))
  expect(onNavigate).toHaveBeenLastCalledWith('abrechnung')
})

// ---------- Systemprüfung: eine Rechnung mit vielen Zeilen als eine Position ----------

test('viele Zeilen: nach dem Anlegen der ersten Zeile lassen sich die übrigen mit ihrer Position verknüpfen, ohne Rückfrage', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([
    { description: 'Frischwasser', category: 'Wasser/Abwasser', amountEur: 200 },
    { description: 'Abwasser', category: 'Wasser/Abwasser', amountEur: 103.87 },
    { description: 'Niederschlagswasser', category: 'Wasser/Abwasser', amountEur: 50 },
  ])
  const { container } = intake()
  await upload(container)
  await actionOf('Frischwasser')
  fireEvent.change(await actionOf('Abwasser'), { target: { value: '' } })
  fireEvent.change(await actionOf('Niederschlagswasser'), { target: { value: '' } })
  await previewAndBook()
  await screen.findByLabelText('Gebucht', {}, SLOW)
  const first = fake.items[0] ?? assert.fail('die erste Zeile ist nicht angelegt')
  expect(fake.items).toHaveLength(1)
  for (const name of ['Abwasser', 'Niederschlagswasser']) {
    const action = await actionOf(name)
    await waitFor(() => expect([...action.options].map((o) => o.value)).toContain(`link:${first.id}`), SLOW)
    const option = [...action.options].find((o) => o.value === `link:${first.id}`) ?? assert.fail('kein Ziel')
    // Ohne Zusage über den Betrag: Nach einer Handänderung der Position ersetzt die Summenregel ihn, die Vorschau sagt es.
    expect(option.textContent).toBe('Mit „Frischwasser“ aus diesem Beleg verknüpfen')
    fireEvent.change(action, { target: { value: `link:${first.id}` } })
  }
  // Die übrigen Zeilen einer Rechnung sind keine Doppelung: keine rote Ampel, keine Begründung.
  expect([...container.querySelectorAll('.chip')].map((c) => c.textContent)).toEqual([])
  expect(container.querySelectorAll('.assessment-table .ampel.rot')).toHaveLength(0)
  const { shown } = await previewAndBook()
  expect(shown).toHaveLength(1)
  expect(shown[0]).toMatch(/^„Frischwasser“: 200,00\s€ → 353,87\s€/)
  await waitFor(() => expect(fake.items[0]?.amountCents).toBe(35387), SLOW)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(fake.items).toHaveLength(1)
})

test('viele Zeilen: „Alle Zeilen als eine Position anlegen“ zeigt Position und Summe und bucht alle Kosten-Zeilen an eine Position', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([
    { description: 'Frischwasser', category: 'Wasser/Abwasser', amountEur: 200 },
    { description: 'Abwasser', category: 'Wasser/Abwasser', amountEur: 103.87 },
    { description: 'Niederschlagswasser', category: 'Wasser/Abwasser', amountEur: 50 },
    { description: 'Gutschrift Vorjahr', category: 'Wasser/Abwasser', amountEur: -20 },
  ])
  const { container } = intake()
  await upload(container)
  await actionOf('Frischwasser')
  fireEvent.click(screen.getByRole('button', { name: 'Alle Zeilen als eine Position anlegen' }))
  const dialog = await screen.findByRole('dialog', { name: /Alle Zeilen als eine Position/ }, SLOW)
  const kostenart = within(dialog).getByRole('combobox', { name: /Kostenart/ })
  if (!(kostenart instanceof HTMLSelectElement)) return assert.fail('die Kostenart ist kein Auswahlfeld')
  expect(kostenart.value).toBe('Wasser/Abwasser')
  const name = within(dialog).getByRole('textbox', { name: /Beschreibung/ })
  if (!(name instanceof HTMLInputElement)) return assert.fail('die Beschreibung ist kein Textfeld')
  expect(name.value).toBe('Stadtwerke')
  fireEvent.change(name, { target: { value: 'Wasser Stadtwerke' } })
  expect(within(dialog).getByText(/Es entsteht eine Position „Wasser Stadtwerke“ \(Wasser\/Abwasser\) über 353,87\s€ aus 3 Zeilen\./)).toBeTruthy()
  expect(within(dialog).getByText(/Die Gutschrift über 20,00\s€ bleibt offen, denn Gutschriften werden nie verrechnet/)).toBeTruthy()
  expect(fake.items).toHaveLength(0)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(fake.items.map((i) => [i.description, i.amountCents])).toEqual([['Wasser Stadtwerke', 35387]]), SLOW)
  const done = await screen.findByLabelText('Gebucht', {}, SLOW)
  expect(done.textContent).toMatch(/Neu für .*„Wasser Stadtwerke“ \(Wasser\/Abwasser\) 353,87\s€/)
  await waitFor(() => expect(screen.queryByRole('dialog', { name: /Alle Zeilen als eine Position/ })).toBeNull(), SLOW)
  // Die Gutschrift bleibt offen und wird nie verrechnet; die Karte weist danach auf sie hin.
  expect((await actionOf('Gutschrift Vorjahr')).value).not.toMatch(/^link:/)
  expect(fake.assessments[0]?.lines.map((l) => l.state)).toEqual(['created', 'linked', 'linked', 'open'])
  expect(await screen.findByText(/Eine Gutschrift über 20,00\s€ ist noch offen/, {}, SLOW)).toBeTruthy()
  // Der Knopf ist mit dem Buchen verschwunden: Der Fokus steht auf der Erfolgsmeldung, nicht auf der Seite.
  expect(document.activeElement).toBe(done)
  // In diesem Zustand legt nichts eine zweite Position an.
  expect(screen.queryByRole('button', { name: 'Alle Zeilen als eine Position anlegen' })).toBeNull()
})

// Durchsicht 2, Punkt 4: Teilzustand (Zeile für Zeile begonnen, „Rückgängig“ im Verlauf).
test('viele Zeilen: ist schon eine Position aus dem Beleg gebucht, verknüpft eine Aktion alle offenen Zeilen mit ihr', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  const first = fake.evaluate('w.pdf', invoice([
    { description: 'Frischwasser', category: 'Wasser/Abwasser', amountEur: 200 },
    { description: 'Abwasser', category: 'Wasser/Abwasser', amountEur: 103.87 },
    { description: 'Niederschlagswasser', category: 'Wasser/Abwasser', amountEur: 50 },
  ]), { year: YEAR })
  const decisions = [{ idx: 0, action: 'create', fields: first.lines[0]?.suggestion?.fields ?? assert.fail('kein Vorschlag') }]
  const post = (p: string, body: unknown) => fake.handle(p, { method: 'POST', body: JSON.stringify(body) })
  const plan = await (await post(`/api/assessments/${first.id}/plan`, { decisions }))?.json()
  expect((await post(`/api/assessments/${first.id}/book`, { decisions, token: plan.token }))?.status).toBe(200)
  const partial = fake.assessments[0] ?? assert.fail('keine Auswertung')
  let current = partial
  const { rerender } = render(<UIProvider><AssessmentReview assessment={partial} units={UNITS} onChange={(next) => { current = next }} /></UIProvider>)
  expect(screen.queryByRole('button', { name: 'Alle Zeilen als eine Position anlegen' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Alle offenen Zeilen mit „Frischwasser“ verknüpfen' }))
  const panel = await screen.findByLabelText('Vorschau', {}, SLOW)
  expect(within(panel).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringMatching(/^„Frischwasser“: 200,00\s€ → 353,87\s€/)])
  expect((await actionOf('Abwasser')).value).toBe(`link:${fake.items[0]?.id}`)
  fireEvent.click(screen.getByRole('button', { name: 'Buchen' }))
  await waitFor(() => expect(fake.items.map((i) => i.amountCents)).toEqual([35387]), SLOW)
  rerender(<UIProvider><AssessmentReview assessment={current} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(current.lines.map((l) => l.state)).toEqual(['created', 'linked', 'linked'])
})

// Nachprüfung #1315
test('viele Zeilen: vor dem Wechsel zu Heizkosten kommt eine Rückfrage, und abgewählte Zeilen bleiben offen', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice(['Gas Arbeitspreis', 'Gas Grundpreis', 'Allgemeinstrom'].map((description, i) => ({ description, category: i === 2 ? 'Beleuchtung/Allgemeinstrom' : 'Wasser/Abwasser', amountEur: 100 * (i + 1) })))
  const { container } = intake()
  await upload(container)
  await actionOf('Gas Arbeitspreis')
  fireEvent.click(screen.getByRole('button', { name: 'Alle Zeilen als eine Position anlegen' }))
  const dialog = await screen.findByRole('dialog', { name: /Alle Zeilen als eine Position/ }, SLOW)
  fireEvent.change(within(dialog).getByRole('combobox', { name: /Kostenart/ }), { target: { value: 'Heizung und Warmwasser' } })
  // Allgemeinstrom ist bei Heizkosten nicht vorausgewählt; wer ihn anhakt, wird gefragt
  const power = within(dialog).getByRole('checkbox', { name: /Allgemeinstrom, 300,00/ }) as HTMLInputElement
  expect(power.checked).toBe(false)
  fireEvent.click(power)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  const asked = await screen.findByRole('alertdialog', {}, SLOW)
  expect(asked.textContent).toMatch(/„Allgemeinstrom“: Die Kostenart der Zeile .* wird zu Heizung und Warmwasser/)
  fireEvent.click(within(asked).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
  expect(fake.items).toHaveLength(0)
  for (const name of [/Allgemeinstrom, 300,00/, /Gas Grundpreis, 200,00/]) fireEvent.click(within(dialog).getByRole('checkbox', { name }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await within(dialog).findByText(/Bitte wählen Sie mindestens zwei Zeilen/, {}, SLOW)
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /Gas Grundpreis, 200,00/ }))
  expect(within(dialog).getByText(/Abgewählt und weiter offen: „Allgemeinstrom“ \(300,00\s€\)/)).toBeTruthy()
  fireEvent.change(within(dialog).getByRole('combobox', { name: /Kostenart/ }), { target: { value: 'Wasser/Abwasser' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(fake.items.map((i) => i.amountCents)).toEqual([30000]), SLOW)
  expect(fake.assessments[0]?.lines.map((l) => l.state)).toEqual(['created', 'linked', 'open'])
})

// Durchsicht 2, Punkt 2 und 5
test('viele Zeilen: ein gelesener §35a-Lohn steht angehakt im Fenster, abgewählt entsteht die Position ohne Lohnanteil', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([
    { description: 'Hauswart Arbeitslohn', category: 'Hauswart', amountEur: 1190, labor35aEur: 1190 },
    { description: 'Hauswart Material', category: 'Hauswart', amountEur: 238 },
  ], 'Hausmeisterdienst')
  const { container } = intake()
  await upload(container)
  await actionOf('Hauswart Arbeitslohn')
  fireEvent.click(screen.getByRole('button', { name: 'Alle Zeilen als eine Position anlegen' }))
  const dialog = await screen.findByRole('dialog', { name: /Alle Zeilen als eine Position/ }, SLOW)
  const labor = within(dialog).getByRole('checkbox', { name: /§35a-Lohnanteil von 1\.190,00\s€ übernehmen/ })
  if (!(labor instanceof HTMLInputElement)) return assert.fail('kein Häkchen')
  expect(labor.checked).toBe(true)
  expect(within(dialog).getByText(/über 1\.428,00\s€ aus 2 Zeilen, davon §35a-Lohn 1\.190,00\s€\./)).toBeTruthy()
  fireEvent.click(labor)
  expect(within(dialog).getByText(/über 1\.428,00\s€ aus 2 Zeilen, ohne §35a-Lohnanteil\./)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(fake.items.map((i) => [i.amountCents, i.labor35aCents ?? null])).toEqual([[142800, null]]), SLOW)
})

test('viele Zeilen: ein nur vorgeschlagener Lohnanteil ist im Fenster nicht angehakt, und der Abschlags-Hinweis steht auch dort', () => {
  const one = crafted({}, { level: 'gelb', preselected: false })
  const base = one.lines[0] ?? assert.fail('keine Zeile')
  const s = base.suggestion ?? assert.fail('kein Vorschlag')
  const prepaid = 'Abschläge über 500,00\u00a0€ sind bereits bezahlt; als Kosten zählt der Gesamtbetrag von 1.428,00\u00a0€.'
  const lines = [
    { ...base, idx: 0, description: 'Hauswart Arbeitslohn', amountCents: 119000, labor35aCents: 119000, laborGuessed: true, suggestion: { ...s, fields: { ...s.fields, amountCents: 119000, labor35aCents: 119000 } } },
    { ...base, idx: 1, description: 'Material', amountCents: 23800, suggestion: { ...s, fields: { ...s.fields, amountCents: 23800 } } },
  ]
  render(<UIProvider><AssessmentReview assessment={{ ...one, lines, nextIdx: 2, source: 'e-rechnung', eInvoiceNotes: [prepaid] }} units={UNITS} onChange={() => {}} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Alle Zeilen als eine Position anlegen' }))
  const dialog = screen.getByRole('dialog', { name: /Alle Zeilen als eine Position/ })
  const labor = within(dialog).getByRole('checkbox', { name: /§35a-Lohnanteil von 1\.190,00\s€ übernehmen/ })
  if (!(labor instanceof HTMLInputElement)) return assert.fail('kein Häkchen')
  expect(labor.checked).toBe(false)
  expect(within(dialog).getByText(/nur aus der Art der Position vorgeschlagen/)).toBeTruthy()
  expect(within(dialog).getByText(/ohne §35a-Lohnanteil\./)).toBeTruthy()
  expect(within(dialog).getByText(/Abschläge über 500,00\s€ sind bereits bezahlt/)).toBeTruthy()
  expect(within(dialog).getByText(/Haben Sie diese Abschläge oder Anzahlungen schon einzeln als Kosten gebucht/)).toBeTruthy()
})

test('viele Zeilen: bei einer einzigen offenen Zeile gibt es die Aktion nicht', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Frischwasser', category: 'Wasser/Abwasser', amountEur: 200 }])
  const { container } = intake()
  await upload(container)
  await actionOf('Frischwasser')
  expect(screen.queryByRole('button', { name: 'Alle Zeilen als eine Position anlegen' })).toBeNull()
})

test('gleichlautende Begründungen mehrerer Zeilen stehen unter der Tabelle einmal', () => {
  const one = crafted({}, { level: 'gelb', reasons: ['Kategorie unklar'] })
  const base = one.lines[0] ?? assert.fail('keine Zeile')
  const lines = [0, 1, 2].map((idx) => ({ ...base, idx, description: `Zeile ${idx}` }))
  render(<UIProvider><AssessmentReview assessment={{ ...one, lines, nextIdx: 3 }} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.getAllByText('Kategorie unklar')).toHaveLength(1)
})

test('Jahr der Buchung: das gewählte Jahr steht zur Wahl, auch wenn der Beleg ein weit früheres nennt', () => {
  render(<UIProvider><AssessmentReview assessment={{ ...crafted({}), year: YEAR - 2, detectedYear: YEAR - 2, requestedYear: YEAR }} units={UNITS} onChange={() => {}} /></UIProvider>)
  const box = screen.getByRole('combobox', { name: 'Jahr der Buchung' })
  if (!(box instanceof HTMLSelectElement)) return assert.fail('das Jahr ist kein Auswahlfeld')
  expect(box.value).toBe(String(YEAR - 2))
  expect([...box.options].map((o) => o.value)).toEqual([YEAR - 4, YEAR - 3, YEAR - 2, YEAR - 1, YEAR].map(String))
})

// ---------- E-Rechnung (#189): Herkunft und Notizen an der Auswertung ----------

test('E-Rechnung: bezahlte Abschläge stehen als Hinweis da, eine Notiz mit Zweifel als Warnung, jede einmal', () => {
  const prepaid = 'Abschläge über 1.030,00\u00a0€ sind bereits bezahlt; als Kosten zählt der Gesamtbetrag von 804,86\u00a0€.'
  const doubt = 'Diese Rechnung korrigiert eine frühere Rechnung. Diese darf nicht zusätzlich gebucht sein.'
  const { container } = render(<UIProvider><AssessmentReview assessment={{ ...crafted({}, { level: 'rot', reasons: [doubt] }), source: 'e-rechnung', eInvoiceNotes: [prepaid, doubt] }} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.getAllByText(doubt)).toHaveLength(1)
  expect(screen.getAllByText(/Abschläge über 1\.030,00\s€ sind bereits bezahlt/)).toHaveLength(1)
  expect(screen.getByText(/Haben Sie diese Abschläge oder Anzahlungen schon einzeln als Kosten gebucht/)).toBeTruthy()
  expect(container.querySelectorAll('.chip')).toHaveLength(0)
  expect(container.querySelector('.assessment-table [data-ampel-note]')?.textContent).toBe('Rot: siehe Hinweis zur Rechnung über der Tabelle')
})

test('E-Rechnung: die Prüfung sagt, woher die Angaben stammen, und nennt die Notizen', () => {
  render(<UIProvider><AssessmentReview assessment={{ ...crafted({}), source: 'e-rechnung', invoiceNumber: 'R-1', eInvoiceNotes: ['Abschläge über 50,00 € sind bereits bezahlt.'] }} units={UNITS} onChange={() => {}} /></UIProvider>)
  // Der Begriff ist verlinkt (Lexikon „E-Rechnung“), der Satz steht also in mehreren Elementen
  expect(document.body.textContent).toMatch(/Aus der E-Rechnung\s*übernommen/)
  expect(screen.getByText(/Abschläge über 50,00 € sind bereits bezahlt\./)).toBeTruthy()
  expect(screen.queryByText(/Mietfuchs hat sie auf den Rechnungsbetrag hochgerechnet/)).toBeNull()
})

test('E-Rechnung: abgelehnt und von der KI ausgewertet, die Prüfung nennt den Grund, nicht „aus der E-Rechnung“', () => {
  render(<UIProvider><AssessmentReview assessment={{ ...crafted({}), eInvoiceNotes: ['Abschlags- und Teilrechnungen übernimmt Mietfuchs nicht als Kosten.'] }} units={UNITS} onChange={() => {}} /></UIProvider>)
  expect(screen.getByText(/Abschlags- und Teilrechnungen übernimmt Mietfuchs nicht als Kosten\./)).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/Aus der E-Rechnung\s*übernommen/)
})

// #795: Eine Rechnung über Kaltwasser ließ sich in „Auswertung prüfen“ nicht „nach Verbrauch“ verteilen; die Auswahl
// bot nur Wohnfläche, Personen und Wohneinheiten. Mit Zählern an den Wohnungen steht der Schlüssel jetzt in der Zeile,
// samt Zählertyp, und die Entscheidung trägt beides.
test('#795: „nach Verbrauch (Zähler)“ in der Zeile, mit Zählertyp, geht so in die Vorschau', async () => {
  const sent: { planned: { decisions: { fields?: LineFields }[] } | null } = { planned: null }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/plan')) sent.planned = JSON.parse(String(init?.body))
    return new Response(JSON.stringify({ error: 'nicht nachgebaut' }), { status: 500, headers: { 'content-type': 'application/json' } })
  })
  render(<UIProvider><AssessmentReview assessment={crafted({ description: 'Wasser', category: 'Wasser/Abwasser', key: 'persons' })} units={UNITS} meterTypes={['kaltwasser']} onChange={() => {}} /></UIProvider>)
  fireEvent.change(screen.getByRole('combobox', { name: 'Was geschieht mit „Hausmeister“?' }), { target: { value: 'create' } })
  const key = screen.getByRole('combobox', { name: 'Umlageschlüssel' })
  fireEvent.change(key, { target: { value: 'meter' } })
  expect(key).toHaveProperty('value', 'meter')
  // Nur ein Zählertyp an den Wohnungen: vorgewählt, im Zustand, nicht nur in der Anzeige.
  expect(screen.getByRole('combobox', { name: 'Zählertyp' })).toHaveProperty('value', 'kaltwasser')
  fireEvent.click(screen.getByRole('button', { name: 'Vorschau' }))
  await waitFor(() => expect(sent.planned).not.toBeNull())
  expect(sent.planned?.decisions[0]?.fields).toMatchObject({ key: 'meter', allocation: { key: 'meter', meterType: 'kaltwasser' } })
})

test('#795: ohne Zähler an den Wohnungen bleibt „nach Verbrauch“ aus der Zeile weg', () => {
  render(<UIProvider><AssessmentReview assessment={crafted({ category: 'Wasser/Abwasser', key: 'persons' })} units={UNITS} onChange={() => {}} /></UIProvider>)
  const options = within(screen.getByRole('combobox', { name: 'Umlageschlüssel' })).getAllByRole('option').map((o) => o.getAttribute('value'))
  expect(options).not.toContain('meter')
})

// Durchsicht zu #795, S1: Wer nur den Zählertyp wechselt, behält die gemerkten Teilnehmer des Vorjahres; sonst verteilte
// die Zeile still über alle Wohnungen.
test('#795: ein anderer Zählertyp lässt die gemerkten Teilnehmer stehen', () => {
  const allocation = { key: 'meter' as const, meterType: 'kaltwasser' as const, directUnitId: null, customShares: null, participantUnitIds: ['u1'], externalBasis: null }
  const current = crafted({ description: 'Wasser', category: 'Wasser/Abwasser', key: 'meter', allocation })
  render(<UIProvider><AssessmentReview assessment={current} units={UNITS} meterTypes={['kaltwasser', 'warmwasser']} onChange={() => {}} /></UIProvider>)
  fireEvent.change(screen.getByRole('combobox', { name: 'Zählertyp' }), { target: { value: 'warmwasser' } })
  expect(screen.getByText(/nur EG/)).toBeTruthy()
})

// Durchsicht zu #795, S2: Die Karte meldet eine geänderte grüne Zeile wie ein ungespeichertes Jahr.
test('#795: eine geänderte grüne Zeile hält die Auswertung aus „Alle grünen übernehmen“ zurück', () => {
  const reports: boolean[] = []
  render(<UIProvider><AssessmentReview assessment={crafted({ description: 'Wasser', category: 'Wasser/Abwasser', key: 'persons' }, { level: 'gruen', preselected: true })} units={UNITS} meterTypes={['kaltwasser']}
    onChange={() => {}} onYearDraft={(_id, dirty) => reports.push(dirty)} /></UIProvider>)
  expect(reports.at(-1)).toBe(false)
  fireEvent.change(screen.getByRole('combobox', { name: 'Umlageschlüssel' }), { target: { value: 'meter' } })
  expect(reports.at(-1)).toBe(true)
})

// #932: Nicht umlagefähige Kosten schon beim Buchen einer Wohnung zuordnen („Betrifft (für die Steuer)“, #163), statt
// danach die Position auf der Seite Kosten zu öffnen.
const betrifft = (scope: HTMLElement = document.body): HTMLSelectElement => {
  const el = within(scope).getByRole('combobox', { name: 'Betrifft (für die Steuer)' })
  if (!(el instanceof HTMLSelectElement)) return assert.fail('„Betrifft“ ist kein Auswahlfeld')
  return el
}

test('#932: nicht umlagefähige Zeile: „Betrifft“ zeigt die gewählte Wohnung, gebucht wird sie als Direktzuordnung', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([{ description: 'Badsanierung', category: 'Nicht umlagefähig', amountEur: 4500 }], 'Sanitär Beispiel')
  const { container } = intake()
  await upload(container)
  fireEvent.change(await actionOf('Badsanierung'), { target: { value: 'create' } })
  const field = betrifft()
  // Vorgabe wie bisher: das ganze Gebäude, und angezeigt ist, was gesendet wird.
  expect(field.value).toBe('')
  expect([...field.options].map((o) => o.textContent)).toEqual(['das ganze Gebäude (nach Fläche)', 'EG'])
  // Durchsicht K7: sichtbar beschriftet wie im Kostenformular, mit der Erklärung des Begriffs.
  expect(screen.getByRole('button', { name: 'Betrifft (für die Steuer)' })).toBeTruthy()
  fireEvent.change(field, { target: { value: 'u1' } })
  expect(betrifft().value).toBe('u1')
  expect(betrifft().selectedOptions[0]?.textContent).toBe('EG')
  // Eine umlagefähige Kostenart hat kein Feld; zurück zu „Nicht umlagefähig“ beginnt es wieder beim ganzen Gebäude.
  fireEvent.change(screen.getByLabelText('Kostenart'), { target: { value: 'Müllabfuhr' } })
  expect(screen.queryByRole('combobox', { name: 'Betrifft (für die Steuer)' })).toBeNull()
  fireEvent.change(screen.getByLabelText('Kostenart'), { target: { value: 'Nicht umlagefähig' } })
  expect(betrifft().value).toBe('')
  fireEvent.change(betrifft(), { target: { value: 'u1' } })
  await previewAndBook()
  await waitFor(() => expect(fake.items.map((i) => [i.description, i.key, i.directUnitId ?? null])).toEqual([['Badsanierung', 'direct', 'u1']]), SLOW)
})

test('#932: ohne Wohnungen im Objekt gibt es kein Feld „Betrifft“; gebucht wird wie bisher für das ganze Gebäude', async () => {
  fake = fakeBooking({ items: [], units: [] })
  const v = fake.evaluate('bad.pdf', invoice([{ description: 'Badsanierung', category: 'Nicht umlagefähig', amountEur: 4500 }]), { year: YEAR })
  render(<UIProvider><AssessmentReview assessment={v} units={[]} onChange={() => {}} /></UIProvider>)
  fireEvent.change(await actionOf('Badsanierung'), { target: { value: 'create' } })
  expect(screen.queryByRole('combobox', { name: 'Betrifft (für die Steuer)' })).toBeNull()
})

test('#932: „Alle Zeilen als eine Position anlegen“ fragt bei nicht umlagefähigen Kosten nach der Wohnung', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([
    { description: 'Fliesen', category: 'Nicht umlagefähig', amountEur: 1200 },
    { description: 'Arbeitszeit', category: 'Nicht umlagefähig', amountEur: 800 },
  ], 'Sanitär Beispiel')
  const { container } = intake()
  await upload(container)
  await actionOf('Fliesen')
  fireEvent.click(screen.getByRole('button', { name: 'Alle Zeilen als eine Position anlegen' }))
  const dialog = await screen.findByRole('dialog', { name: /Alle Zeilen als eine Position/ }, SLOW)
  const field = betrifft(dialog)
  expect(field.value).toBe('')
  expect(within(dialog).getByRole('button', { name: 'Betrifft (für die Steuer)' })).toBeTruthy()
  fireEvent.change(field, { target: { value: 'u1' } })
  expect(betrifft(dialog).value).toBe('u1')
  // Bei einer umlagefähigen Kostenart entfällt das Feld.
  fireEvent.change(within(dialog).getByRole('combobox', { name: /Kostenart/ }), { target: { value: 'Müllabfuhr' } })
  expect(within(dialog).queryByRole('combobox', { name: 'Betrifft (für die Steuer)' })).toBeNull()
  fireEvent.change(within(dialog).getByRole('combobox', { name: /Kostenart/ }), { target: { value: 'Nicht umlagefähig' } })
  expect(betrifft(dialog).value).toBe('u1')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(fake.items.map((i) => [i.amountCents, i.key, i.directUnitId ?? null])).toEqual([[200000, 'direct', 'u1']]), SLOW)
})

// Durchsicht K5: Wer im Fenster eine Wohnung wählt und wieder „das ganze Gebäude“, hat nichts geändert.
test('#932: im Fenster zurück auf die Vorgabe gewählt, schließt „Abbrechen“ ohne Rückfrage', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  extraction = invoice([
    { description: 'Fliesen', category: 'Nicht umlagefähig', amountEur: 1200 },
    { description: 'Arbeitszeit', category: 'Nicht umlagefähig', amountEur: 800 },
  ], 'Sanitär Beispiel')
  const { container } = intake()
  await upload(container)
  await actionOf('Fliesen')
  fireEvent.click(screen.getByRole('button', { name: 'Alle Zeilen als eine Position anlegen' }))
  const dialog = await screen.findByRole('dialog', { name: /Alle Zeilen als eine Position/ }, SLOW)
  fireEvent.change(betrifft(dialog), { target: { value: 'u1' } })
  fireEvent.change(betrifft(dialog), { target: { value: '' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: /Alle Zeilen als eine Position/ })).toBeNull(), SLOW)
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

// Letzte Punkte 4: „Schon erfasst?“ passt nur zu einer möglichen Doppelung
test('#1033: die Rückfrage zum Steuerjahr steht schon in der Vorschau, und der Dialog heißt nach ihr', async () => {
  fake = fakeBooking({ items: [], units: UNITS })
  const first = fake.evaluate('erste.pdf', { ...invoice([{ description: 'Restmüll', category: 'Müllabfuhr', amountEur: 50 }]), invoiceDate: `${YEAR}-06-15` }, { year: YEAR })
  const line = first.lines[0] ?? assert.fail('keine Zeile')
  const decisions = [{ idx: line.idx, action: 'create', fields: line.suggestion?.fields }]
  const plan = (await (await fake.handle(`/api/assessments/${first.id}/plan`, { method: 'POST', body: JSON.stringify({ decisions }) }))?.json()) as { token: string }
  await fake.handle(`/api/assessments/${first.id}/book`, { method: 'POST', body: JSON.stringify({ decisions, token: plan.token }) })
  const item = fake.items[0] ?? assert.fail('nicht gebucht')
  const second = fake.evaluate('zweite.pdf', {
    ...invoice([{ description: 'Restmüll Nachzahlung', category: 'Müllabfuhr', amountEur: 30 }]), invoiceDate: `${YEAR + 1}-02-15`, periodStart: `${YEAR}-01-01`, periodEnd: `${YEAR}-12-31`,
  }, { year: YEAR })
  render(<PeriodProvider><PropertyProvider><UIProvider><AssessmentReview assessment={second} units={UNITS} onChange={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  fireEvent.change(await actionOf('Restmüll Nachzahlung'), { target: { value: `link:${item.id}` } })
  fireEvent.click(screen.getByRole('button', { name: 'Vorschau' }))
  const panel = await screen.findByLabelText('Vorschau', {}, SLOW)
  expect(within(panel).getByText(/Vor dem Buchen fragt Mietfuchs nach/)).toBeTruthy()
  expect(within(panel).getByText(new RegExp(`zählt für die Steuer ${YEAR + 1}`))).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Buchen' }))
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  expect(within(dialog).getByRole('heading').textContent).toBe('In einem anderen Steuerjahr?')
  expect(within(dialog).queryByText('Schon erfasst?')).toBeNull()
})

// ---------- Betrag einer abgerechneten Position (#1360) ----------

const taxItem = (amountCents: number): CostItem => ({ id: 'g', propertyId: 'objekt-1', period: calendarPeriod(YEAR), category: 'Grundsteuer', description: 'Grundsteuer', amountCents, key: 'area', taxYear: YEAR } as CostItem)
const settledYear = [{ propertyId: 'objekt-1', period: calendarPeriod(YEAR) }]
function Live({ first }: { first: AssessmentView }) {
  const [view, setView] = useState(first)
  return <AssessmentReview assessment={view} units={UNITS} onChange={setView} />
}
const review = (first: AssessmentView) => render(<PeriodProvider><PropertyProvider><UIProvider><Live first={first} /></UIProvider></PropertyProvider></PeriodProvider>)

test('#1360: Statt den abgerechneten Betrag zu ersetzen, legt „Zusätzlich anlegen“ die Zeile neu an, ohne zweite Rückfrage', async () => {
  fake = fakeBooking({ items: [taxItem(200000)], units: UNITS, closed: settledYear })
  review(fake.evaluate('nach.pdf', invoice([{ description: 'Grundsteuer Nachveranlagung', category: 'Grundsteuer', amountEur: 300 }]), { year: YEAR }))
  fireEvent.change(await actionOf('Grundsteuer Nachveranlagung'), { target: { value: 'link:g' } })
  await previewAndBook()
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  expect(within(dialog).getByRole('heading').textContent).toBe('Betrag ersetzen oder zusätzlich anlegen?')
  expect(within(dialog).getByText(/2\.000,00\s€.*300,00\s€.*2\.300,00\s€/)).toBeTruthy()
  expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Abbrechen', 'Zusätzlich anlegen', 'Betrag ersetzen'])
  expect(document.activeElement?.textContent).toBe('Abbrechen')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Zusätzlich anlegen' }))
  // Noch nichts gebucht: Die Zeile steht auf „Neu anlegen“, und die Vorschau zeigt die neue Position
  expect(await screen.findByText(/Neu für .*Grundsteuer Nachveranlagung.*300,00/, {}, SLOW)).toBeTruthy()
  expect((await actionOf('Grundsteuer Nachveranlagung')).value).toBe('create')
  expect(screen.queryByText(/Vor dem Buchen fragt Mietfuchs nach/)).toBeNull()
  expect(fake.items).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Buchen' }))
  await screen.findByLabelText('Gebucht', {}, SLOW)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(fake.items.map((i) => i.amountCents)).toEqual([200000, 30000])
})

test('#1360: Wählt der Vermieter danach selbst neu, gilt die Antwort nicht weiter; „Betrag ersetzen“ ersetzt', async () => {
  fake = fakeBooking({ items: [taxItem(200000)], units: UNITS, closed: settledYear })
  review(fake.evaluate('nach.pdf', invoice([{ description: 'Grundsteuer Nachveranlagung', category: 'Grundsteuer', amountEur: 300 }]), { year: YEAR }))
  const action = () => actionOf('Grundsteuer Nachveranlagung')
  fireEvent.change(await action(), { target: { value: 'link:g' } })
  await previewAndBook()
  fireEvent.click(await screen.findByRole('button', { name: 'Zusätzlich anlegen' }, SLOW))
  await screen.findByText(/Neu für /, {}, SLOW)
  fireEvent.change(await action(), { target: { value: '' } })
  fireEvent.change(await action(), { target: { value: 'create' } })
  await previewAndBook()
  expect(within(await screen.findByRole('alertdialog', {}, SLOW)).getByRole('heading').textContent).toBe('Schon erfasst?')
  fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
  fireEvent.change(await action(), { target: { value: 'link:g' } })
  await previewAndBook()
  fireEvent.click(await screen.findByRole('button', { name: 'Betrag ersetzen' }, SLOW))
  await screen.findByLabelText('Gebucht', {}, SLOW)
  expect(fake.items.map((i) => i.amountCents)).toEqual([30000])
})

test('#1360: Auch das Lösen fragt, wenn es den Betrag einer abgerechneten Position ändert, dort ohne „Zusätzlich anlegen“', async () => {
  fake = fakeBooking({ items: [], units: UNITS, closed: settledYear })
  const first = fake.evaluate('muell.pdf', invoice([{ description: 'Restmüll', category: 'Müllabfuhr', amountEur: 1500 }, { description: 'Biomüll', category: 'Müllabfuhr', amountEur: 200 }]), { year: YEAR })
  const send = async (decisions: object[]) => {
    const post = async (step: string, body: object) => await (await fake.handle(`/api/assessments/${first.id}/${step}`, { method: 'POST', body: JSON.stringify(body) }))?.json()
    return (await post('book', { decisions, token: (await post('plan', { decisions })).token })).assessment
  }
  await send([{ idx: 0, action: 'create', fields: first.lines[0]?.suggestion?.fields }])
  const item = fake.items[0] ?? assert.fail('nicht gebucht')
  const linked = await send([{ idx: 1, action: 'link', costItemId: item.id, despiteCandidates: true }])
  // Von Hand auf 2.000 € gesetzt
  Object.assign(fake.items[0] ?? assert.fail('nicht verknüpft'), { amountCents: 200000 })
  review(linked)
  fireEvent.click(await screen.findByLabelText('„Biomüll“ lösen', {}, SLOW))
  await previewAndBook()
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  expect(within(dialog).getByRole('heading').textContent).toBe('Betrag ersetzen?')
  expect(within(dialog).getByText(/2\.000,00\s€.*1\.500,00\s€/)).toBeTruthy()
  expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Abbrechen', 'Betrag ersetzen'])
  expect(fake.items[0]?.amountCents).toBe(200000)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Betrag ersetzen' }))
  await screen.findByLabelText('Gebucht', {}, SLOW)
  expect(fake.items.map((x) => x.amountCents)).toEqual([150000])
})

test('#1360: Auch „Alle offenen Zeilen“ fragt, wenn dabei ein von Hand geänderter abgerechneter Betrag ersetzt würde', async () => {
  fake = fakeBooking({ items: [], units: UNITS, closed: settledYear })
  const first = fake.evaluate('muell.pdf', invoice([{ description: 'Restmüll', category: 'Müllabfuhr', amountEur: 700 }, { description: 'Biomüll', category: 'Müllabfuhr', amountEur: 200 }, { description: 'Papier', category: 'Müllabfuhr', amountEur: 100 }]), { year: YEAR })
  const decisions = [{ idx: 0, action: 'create', fields: first.lines[0]?.suggestion?.fields }]
  const send = async (step: string, body: object) => await (await fake.handle(`/api/assessments/${first.id}/${step}`, { method: 'POST', body: JSON.stringify(body) }))?.json()
  const { token } = await send('plan', { decisions })
  const { assessment } = await send('book', { decisions, token })
  const item = fake.items[0] ?? assert.fail('nicht gebucht')
  item.amountCents = 90000
  review(assessment)
  fireEvent.click(await screen.findByRole('button', { name: /offenen Zeilen/ }, SLOW))
  await screen.findByLabelText('Vorschau', {}, SLOW)
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Buchen' }).disabled).toBe(false), SLOW)
  fireEvent.click(screen.getByRole('button', { name: 'Buchen' }))
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  // 900 € von Hand, dazu 300 €: ersetzt durch 700 + 200 + 100
  expect(within(dialog).getByText(/900,00\s€.*1\.000,00\s€.*300,00\s€.*1\.200,00\s€/)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Zusätzlich anlegen' }))
  await waitFor(() => expect(screen.getAllByText(/^Neu für /)).toHaveLength(2), SLOW)
})
