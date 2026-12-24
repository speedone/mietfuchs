// @vitest-environment jsdom
// Übersicht der Kautionen (#886): der Knopf unter den Mietverhältnissen, das Seitenfenster mit Zu- und Abflüssen, Stand
// und Summe je Objekt, „alle Objekte“ nur ab zwei Objekten; dieselben Zahlen wie das Seitenfenster „Kaution“.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PropertyProvider } from '../property'
import { PeriodProvider } from '../period'
import { UIProvider } from './feedback'
import { useState } from 'react'
import DepositOverview, { type DepositOverviewScope } from './DepositOverview'
import DepositDrawer from './DepositDrawer'
import type { DepositEntry, Property, Tenancy, Unit } from '../types'

const property = (id: string, name: string, extra: Partial<Property> = {}): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...extra })
const unit = (id: string, propertyId: string): Unit => ({ id, propertyId, name: `Whg ${id}`, areaM2: 50, participates: true })
const tenancy = (id: string, unitId: string, start: string, end: string | null, extra: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...extra,
})
const entry = (id: string, tenancyId: string, date: string, kind: DepositEntry['kind'], amountCents: number, extra: Partial<DepositEntry> = {}): DepositEntry =>
  ({ id, tenancyId, date, kind, amountCents, ...extra })

let properties: Property[]
let sent: { url: string; method: string; body: unknown }[] = []
let added: DepositEntry[] = []
const UNITS: Record<string, Unit[]> = { p1: [unit('A', 'p1'), unit('B', 'p1')], p2: [unit('C', 'p2')], p3: [unit('D', 'p3')] }
const TENANCIES: Record<string, Tenancy[]> = {
  alt: [tenancy('altweg', 'E', '2010-01-01', '2026-09-30', { depositCents: 70000 })],
  altleer: [tenancy('altfertig', 'F', '2010-01-01', '2020-09-30', { depositCents: 70000, depositStatus: 'zurückgezahlt' })],
  ohnebuchung: [
    tenancy('ob1', 'G', '2020-01-01', null, { depositCents: 80000, depositStatus: 'erhalten' }),
    tenancy('ob2', 'H', '2015-01-01', '2026-02-28', { depositCents: 40000, depositStatus: 'teilweise' }),
    tenancy('ob3', 'I', '2016-01-01', '2026-05-31', { depositCents: 10000 }),
    tenancy('null', 'J', '2016-01-01', null, { depositCents: 50000, depositForm: 'account' }),
  ],
  p1: [
    tenancy('jetzt', 'A', '2025-01-01', null, { depositCents: 240000, depositForm: 'account' }),
    tenancy('weg', 'B', '2018-01-01', '2026-10-31', { depositCents: 150000 }),
  ],
  p2: [tenancy('c', 'C', '2020-01-01', null, { depositCents: 90000 })],
  // #1252: eine liegt noch hier, eine ist ausgezahlt
  gemischt: [
    tenancy('bleibt', 'K', '2020-01-01', null, { depositCents: 90000, depositForm: 'account' }),
    tenancy('zurueck', 'L', '2015-01-01', '2020-06-30', { depositCents: 40000, depositForm: 'guarantee', depositStatus: 'zurückgezahlt' }),
  ],
  // Beide liegen hier, nur die Kautionsart ist verschieden
  formen: [
    tenancy('konto', 'M', '2020-01-01', null, { depositCents: 90000, depositForm: 'account' }),
    tenancy('buerge', 'N', '2021-01-01', null, { depositCents: 40000, depositForm: 'guarantee', depositStatus: 'erhalten' }),
  ],
  p3: [tenancy('ohne', 'D', '2020-01-01', null)],
}
const ENTRIES: Record<string, DepositEntry[]> = {
  alt: [entry('a1', 'altweg', '2010-01-02', 'received', 70000)],
  ohnebuchung: [
    entry('o1', 'ob3', '2016-01-02', 'received', 10000),
    entry('o2', 'null', '2016-01-02', 'received', 50000), entry('o3', 'null', '2026-01-02', 'refunded', 0 + 1), entry('o4', 'null', '2026-01-03', 'received', 1),
  ],
  p1: [
    entry('1', 'jetzt', '2025-01-05', 'received', 160000, { note: 'erste Rate' }),
    entry('2', 'jetzt', '2025-12-31', 'interest', 120),
    entry('3', 'jetzt', '2026-03-01', 'applied', 5000, { purpose: 'rent' }),
    entry('4', 'weg', '2018-01-02', 'received', 150000),
  ],
  gemischt: [entry('g1', 'bleibt', '2020-01-02', 'received', 90000)],
  formen: [entry('f1', 'konto', '2020-01-02', 'received', 90000)],
  p2: [entry('5', 'c', '2020-01-02', 'received', 90000)],
  p3: [],
}

beforeEach(() => {
  properties = [property('p1', 'Haus Eins')]
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 12, 12))
  sent = []
  added = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const [path, query = ''] = String(url).split('?')
    const id = new URLSearchParams(query).get('property') ?? ''
    const method = init?.method ?? 'GET'
    sent.push({ url: String(url), method, body: init?.body ? JSON.parse(String(init.body)) : null })
    // Eine Buchung aus dem Fenster steht beim nächsten Laden in den Buchungen ihres Objekts
    if (path === '/api/deposit-entries' && method === 'POST') {
      const b = JSON.parse(String(init?.body)) as DepositEntry
      added.push({ ...b, id: `neu${added.length}`, propertyId: id } as DepositEntry & { propertyId: string })
      return json({})
    }
    if (path === '/api/deposit-entries/statements') return json([])
    if (path === '/api/properties') return json(properties)
    if (id === 'kaputt') return new Response(JSON.stringify({ error: 'Objekt nicht lesbar.' }), { status: 500, headers: { 'content-type': 'application/json' } })
    if (path === '/api/units') return json(UNITS[id] ?? [])
    if (path === '/api/tenancies') return json(TENANCIES[id] ?? [])
    if (path === '/api/deposit-entries') return json([...(ENTRIES[id] ?? []), ...added.filter((e) => (e as DepositEntry & { propertyId: string }).propertyId === id)])
    return json({})
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// Seit #991 Schritt 4 ein Reiter des Mietkontos; die Wahl des Umfangs hält die Seite.
const navigated = vi.fn()
function Host() {
  const [scope, setScope] = useState<DepositOverviewScope>('property')
  return <DepositOverview scope={scope} onScopeChange={setScope} onNavigate={navigated} />
}
const renderOverview = () => render(<UIProvider><PeriodProvider><PropertyProvider><Host /></PropertyProvider></PeriodProvider></UIProvider>)
const chooseAll = async () => fireEvent.change(await screen.findByLabelText('Objekte'), { target: { value: 'all' } })
const text = (el: Element) => (el.textContent ?? '').replace(/ /g, ' ')
const cell = (row: Element, label: string) => text(row.querySelector(`td[data-label="${label}"]`) ?? row)

test('ein Objekt: je Mietverhältnis Zu- und Abflüsse und Stand, ausgezogen mit Geld vorn und benannt, Summe, Buchungen aufklappbar', async () => {
  renderOverview()
  const drawer = document.body
  expect(screen.queryByLabelText('Objekte')).toBeNull()
  const table = await within(drawer).findByRole('table', { name: 'Kautionen, Haus Eins' })
  const rows = within(table).getAllByRole('row')
  const body = rows.filter((r) => r.closest('tbody'))
  expect(text(body[0]!)).toContain('Mieter weg')
  expect(text(body[0]!)).toContain('ausgezogen am 31.10.2026, Kaution noch nicht abgerechnet')
  expect(within(body[0]! as HTMLElement).getByText('abrechnen').className).toBe('badge amber')
  expect(within(body[1]! as HTMLElement).queryByText('abrechnen')).toBeNull()
  expect(cell(body[0]!, 'Stand')).toBe('1.500,00 €')
  const now = body[1]!
  expect(text(now)).toContain('Mieter jetzt')
  expect(text(now)).toContain('Whg A')
  expect(cell(now, 'Vereinbart')).toContain('2.400,00 €')
  expect(cell(now, 'Vereinbart')).toContain('Kautionskonto oder Sparbuch auf Ihren Namen')
  expect(cell(now, 'Eingegangen')).toBe('1.600,00 €')
  expect(cell(now, 'Erträge')).toBe('1,20 €')
  expect(cell(now, 'Verrechnet oder ausgezahlt')).toBe('50,00 €')
  expect(cell(now, 'Stand')).toBe('1.551,20 €')
  expect(text(now)).toContain('noch nicht eingegangen: 800,00 €')
  // Summe je Objekt im Tabellenfuß
  const foot = rows.find((r) => r.closest('tfoot'))!
  expect(cell(foot, 'Eingegangen')).toBe('3.100,00 €')
  expect(cell(foot, 'Stand laut Buchungen')).toBe('3.051,20 €')
  expect(text(drawer)).toContain('Laut den Kautionsbuchungen liegen bei Ihnen 3.051,20 €. Davon bei 1 ausgezogenen Mieter noch nicht abgerechnet: 1.500,00 €.')
  expect(text(drawer)).not.toContain('ohne Buchung')
  // Buchungen
  const toggle = within(now).getByRole('button', { name: 'Buchungen (3)' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(toggle)
  const list = within(drawer).getByRole('table', { name: 'Kautionsbuchungen von Mieter jetzt' })
  expect(list.closest('tr')?.className).toBe('row-notices')
  expect(within(list).getAllByRole('row').slice(1).map(text)).toEqual([
    expect.stringContaining('Eingang'), expect.stringContaining('Ertrag (Zinsen)'), expect.stringContaining('Verrechnung (Mietrückstand)'),
  ])
  expect(text(list)).toContain('erste Rate')
})

test('alle Objekte ab zwei, ohne archivierte; ein Objekt ohne Kaution mit Leerzustand, eines mit Fehler', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei'), property('p3', 'Haus Drei'), property('kaputt', 'Haus Kaputt'), property('altleer', 'Haus Alt', { archivedOn: '2025-01-01' })]
  renderOverview()
  await chooseAll()
  const drawer = document.body
  await within(drawer).findByRole('table', { name: 'Kautionen, Haus Zwei' })
  expect(within(drawer).getByRole('heading', { name: 'Haus Eins' })).toBeTruthy()
  expect(within(drawer).queryByRole('heading', { name: /Haus Alt/ })).toBeNull()
  expect(text(within(drawer).getByRole('region', { name: 'Haus Drei' }))).toContain('Keine Kaution erfasst.')
  // Zweite Durchsicht der Einheitlichkeit (#991): Der Leerzustand führt zu den Mietverhältnissen seines Objekts
  fireEvent.click(within(within(drawer).getByRole('region', { name: 'Haus Drei' })).getByRole('button', { name: 'Zu den Mietverhältnissen' }))
  await waitFor(() => expect(navigated).toHaveBeenCalledWith('stammdaten', { kind: 'section', section: 'tenancies' }))
  expect(text(within(drawer).getByRole('region', { name: 'Haus Kaputt' }))).toContain('Objekt nicht lesbar.')
})

test('dieselben Zahlen wie das Seitenfenster „Kaution“ des Mietverhältnisses', async () => {
  const t = TENANCIES.p1![0]!
  const own = ENTRIES.p1!.filter((e) => e.tenancyId === t.id)
  render(<UIProvider><DepositDrawer tenancy={t} entries={own} onChanged={() => {}} onClose={() => {}} /></UIProvider>)
  const single = await screen.findByRole('dialog', { name: `Kaution führen: ${t.tenantName}` })
  const sentence = text(single)
  const overviewRow = async () => {
    cleanup()
    renderOverview()
    const drawer = document.body
    const table = await within(drawer).findByRole('table', { name: 'Kautionen, Haus Eins' })
    return within(table).getAllByRole('row').find((r) => text(r).includes(t.tenantName))!
  }
  const row = await overviewRow()
  expect(sentence).toContain(`eingegangen ${cell(row, 'Eingegangen')}`)
  expect(sentence).toContain(`Erträge ${cell(row, 'Erträge')}`)
  expect(sentence).toContain(`verrechnet ${cell(row, 'Verrechnet oder ausgezahlt')}`)
  expect(sentence).toContain(`bei Ihnen liegen ${cell(row, 'Stand')}`)
})

test('ohne Buchung: Stand laut Stammdaten als eigener Satz, ausgezogen „prüfen“ mit Ausweg und hinter „abrechnen“; Abflüsse ohne Vorzeichen', async () => {
  properties = [property('ohnebuchung', 'Haus Alt')]
  renderOverview()
  const drawer = document.body
  const table = await within(drawer).findByRole('table', { name: 'Kautionen, Haus Alt' })
  const body = within(table).getAllByRole('row').filter((r) => r.closest('tbody'))
  expect(text(body[0]!)).toContain('Mieter ob3')
  expect(within(body[0]! as HTMLElement).getByText('abrechnen')).toBeTruthy()
  expect(text(body[1]!)).toContain('Mieter ob2')
  expect(within(body[1]! as HTMLElement).getByText('prüfen').className).toBe('badge amber')
  expect(within(body[1]! as HTMLElement).queryByText('abrechnen')).toBeNull()
  expect(text(body[1]!)).toContain('„Kautionsstatus“ auf „zurückgezahlt“')
  const zero = body.find((r) => text(r).includes('Mieter null'))!
  expect(cell(zero, 'Verrechnet oder ausgezahlt')).toBe('0,01 €')
  expect(text(drawer)).toContain('Laut den Kautionsbuchungen liegen bei Ihnen 600,00 €.')
  expect(text(drawer)).toContain('Davon bei 1 ausgezogenen Mieter noch nicht abgerechnet: 100,00 €; bei 1 weiteren ohne Buchung ungewiss.')
  expect(text(drawer)).toContain('Dazu 2 Kautionen ohne Buchung, laut Stammdaten erhalten oder teilweise erhalten (vereinbart 1.200,00 €).')
})

test('Verrechnet oder ausgezahlt 0 steht als 0,00 €, nie mit Vorzeichen', async () => {
  properties = [property('p2', 'Haus Zwei')]
  renderOverview()
  const drawer = document.body
  const table = await within(drawer).findByRole('table', { name: 'Kautionen, Haus Zwei' })
  const row = within(table).getAllByRole('row').find((r) => r.closest('tbody'))!
  const foot = within(table).getAllByRole('row').find((r) => r.closest('tfoot'))!
  expect(cell(row, 'Verrechnet oder ausgezahlt')).toBe('0,00 €')
  expect(cell(foot, 'Verrechnet oder ausgezahlt')).toBe('0,00 €')
})

test('alle Objekte: ein archiviertes mit Kautionsgeld steht mit „(archiviert)“ und „abrechnen oder dem Erwerber übergeben“, eines ohne fehlt', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei'),
    property('alt', 'Haus Verkauft', { archivedOn: '2026-09-30', archiveReason: 'verkauft' }),
    property('altleer', 'Haus Leer', { archivedOn: '2021-01-01', archiveReason: 'verkauft' })]
  renderOverview()
  await chooseAll()
  const drawer = document.body
  const table = await within(drawer).findByRole('table', { name: 'Kautionen, Haus Verkauft (archiviert)' })
  expect(within(drawer).getByRole('heading', { name: 'Haus Verkauft (archiviert)' })).toBeTruthy()
  expect(within(drawer).queryByRole('heading', { name: /Haus Leer/ })).toBeNull()
  const row = within(table).getAllByRole('row').find((r) => r.closest('tbody'))!
  expect(within(row as HTMLElement).getByText('abrechnen oder dem Erwerber übergeben').className).toBe('badge amber')
  // Der lange Satz steht einmal unter der Tabelle, nicht in jeder Zeile
  expect(text(row)).not.toContain('§ 566a BGB')
  expect(text(within(drawer).getByRole('region', { name: 'Haus Verkauft (archiviert)' }))).toContain('„abrechnen oder dem Erwerber übergeben“: Ist der Mieter')
})

test('die Wahl „Alle Objekte“ steht erst ab zwei nicht archivierten Objekten', async () => {
  properties = [property('p3', 'Haus Drei'), property('altleer', 'Haus Alt', { archivedOn: '2025-01-01' })]
  renderOverview()
  await screen.findByRole('region', { name: 'Haus Drei' })
  expect(screen.queryByLabelText('Objekte')).toBeNull()
  cleanup()
  properties = [property('p3', 'Haus Drei'), property('p2', 'Haus Zwei')]
  renderOverview()
  const select = await screen.findByLabelText('Objekte') as HTMLSelectElement
  expect([...select.options].map((o) => o.textContent)).toEqual(['Haus Drei', 'Alle Objekte'])
  expect(select.value).toBe('property')
})

// Bedienbarkeit (#991, Wunsch nach dem Durchklicken): „Kaution führen“ öffnet das Fenster „Kaution“ im Reiter, wie
// „✎ Bearbeiten“ bei den Zahlungen; vorher sprang es in die Stammdaten (bei „Alle Objekte“ sogar in ein anderes Objekt).
test('„Kaution führen“ öffnet das Fenster „Kaution“ im Reiter, ohne die Seite zu wechseln', async () => {
  navigated.mockClear()
  renderOverview()
  const table = await screen.findByRole('table', { name: 'Kautionen, Haus Eins' })
  const now = within(table).getAllByRole('row').find((r) => (r.textContent ?? '').includes('Mieter jetzt')) ?? expect.fail('Zeile fehlt')
  fireEvent.click(within(now as HTMLElement).getByRole('button', { name: 'Kaution führen Mieter jetzt' }))
  const drawer = await screen.findByRole('dialog', { name: 'Kaution führen: Mieter jetzt' })
  expect(text(drawer)).toContain('bei Ihnen liegen 1.551,20 €')
  expect(navigated).not.toHaveBeenCalled()
})

// Bedienwege (#991): Ein Mieter ohne eingetragene Kaution fehlte im Reiter ganz; jetzt steht er darunter mit demselben Knopf.
test('ohne eingetragene Kaution: der Mieter steht unter der Übersicht mit „Kaution führen“', async () => {
  properties = [property('p3', 'Haus Drei')]
  renderOverview()
  const list = await screen.findByRole('list', { name: 'Ohne eingetragene Kaution:' })
  expect(text(list)).toContain('Mieter ohne · Whg D')
  fireEvent.click(within(list).getByRole('button', { name: 'Kaution führen Mieter ohne' }))
  expect(await screen.findByRole('dialog', { name: 'Kaution führen: Mieter ohne' })).toBeTruthy()
})

test('„Alle Objekte“: die Buchung geht an das Objekt der Zeile, die Zeile zeigt danach den neuen Stand', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  navigated.mockClear()
  renderOverview()
  await chooseAll()
  const table = await screen.findByRole('table', { name: 'Kautionen, Haus Zwei' })
  const row = () => within(screen.getByRole('table', { name: 'Kautionen, Haus Zwei' })).getAllByRole('row').find((r) => (r.textContent ?? '').includes('Mieter c')) ?? expect.fail('Zeile fehlt')
  expect(cell(row(), 'Stand')).toBe('900,00 €')
  fireEvent.click(within(row() as HTMLElement).getByRole('button', { name: 'Kaution führen Mieter c' }))
  const drawer = await screen.findByRole('dialog', { name: 'Kaution führen: Mieter c' })
  fireEvent.change(within(drawer).getByLabelText('Datum'), { target: { value: '2026-12-01' } })
  fireEvent.change(within(drawer).getByLabelText(/^Betrag/), { target: { value: '10' } })
  fireEvent.change(within(drawer).getByLabelText('Art'), { target: { value: 'interest' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'POST')).toBe(true))
  expect(sent.find((s) => s.method === 'POST')).toMatchObject({ url: '/api/deposit-entries?property=p2', body: { tenancyId: 'c', kind: 'interest', amountCents: 1000 } })
  await waitFor(() => expect(cell(row(), 'Stand')).toBe('910,00 €'))
  expect(table.isConnected).toBe(true)
  expect(navigated).not.toHaveBeenCalled()
})

// #999: Die Einleitung sagt nicht in der Karte noch einmal, was der Untertitel und der Knopf der Zeile sagen; die Herkunft
// des Stands steht hinter ⓘ.
test('Einleitung: eine kurze Zeile, die Herkunft des Stands hinter ⓘ, kein Satz über den Knopf', async () => {
  renderOverview()
  await screen.findByRole('table', { name: 'Kautionen, Haus Eins' })
  expect(document.body.textContent).not.toContain('Buchen und ändern Sie über den Knopf')
  const tip = screen.getByRole('button', { name: 'Woher kommt der Stand?' })
  expect(tip.closest('p')?.textContent?.replace('ⓘ', '').trim()).toBe('Der Stand folgt den Kautionsbuchungen.')
})

test('Liste drucken über alle Objekte: je Objekt ein Teil, und das Blatt sagt, was fehlt (#1140)', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei'), property('kaputt', 'Haus Kaputt')]
  renderOverview()
  await chooseAll()
  await waitFor(() => expect(screen.getAllByRole('table').length).toBeGreaterThan(1))
  const print = screen.getByRole('button', { name: 'Liste drucken' }) as HTMLButtonElement
  await waitFor(() => expect(print.disabled).toBe(false))
  fireEvent.click(print)
  const sheet = await waitFor(() => document.querySelector<HTMLElement>('.list-print') ?? expect.fail('Blatt fehlt'))
  expect(text(sheet)).toContain('Alle Objekte')
  expect(text(sheet)).toContain('Stand laut Buchungen')
  expect(text(sheet)).toMatch(/Nicht auf dieser Liste.*(ohne eingetragene Kaution|nicht geladen)/)
})

test('ein gemerkter Filter lässt „Ohne eingetragene Kaution“ stehen, auch bei einem Objekt ohne Kautionen', async () => {
  const filter = JSON.stringify({ v: 1, sort: null, filters: ['todo'] })
  localStorage.setItem('mietfuchs.tabelle.kautionen', filter)
  properties = [property('p3', 'Haus Drei')]
  renderOverview()
  expect(text(await screen.findByRole('list', { name: 'Ohne eingetragene Kaution:' }))).toContain('Mieter ohne')
  expect(document.body.textContent).toContain('Keine Kaution erfasst')
  expect(document.body.textContent).not.toContain('0 von 0')
  cleanup()
  properties = [property('p1', 'Haus Eins'), property('p3', 'Haus Drei')]
  renderOverview()
  await chooseAll()
  await screen.findByRole('table', { name: 'Kautionen, Haus Eins' })
  expect(text(screen.getByRole('list', { name: 'Ohne eingetragene Kaution:' }))).toContain('Mieter ohne')
  localStorage.clear()
})

// #1169: Mit der Übergabe liegt am verkauften Objekt nichts mehr. Die Zeile bleibt trotzdem stehen, sonst schlösse sich das Fenster
// beim Buchen und der Reiter wäre leer.
test('Übergabe an den Erwerber buchen: Zeile und Fenster bleiben stehen, die Marke geht, die Spalte kommt', async () => {
  for (const all of [false, true]) {
    added = []
    properties = [property('alt', 'Haus Verkauft', { archivedOn: '2026-09-30', archiveReason: 'verkauft' }), ...(all ? [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')] : [])]
    renderOverview()
    if (all) await chooseAll()
    const table = () => screen.findByRole('table', { name: 'Kautionen, Haus Verkauft (archiviert)' })
    expect(text(await table())).not.toContain('Dem Erwerber übergeben')
    fireEvent.click(within(await table()).getByRole('button', { name: 'Kaution führen Mieter altweg' }))
    const drawer = await screen.findByRole('dialog', { name: 'Kaution führen: Mieter altweg' })
    fireEvent.click(within(drawer).getByRole('button', { name: 'Übergabe erfassen' }))
    fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
    await waitFor(async () => expect(text(await table())).toContain('an den Erwerber übergeben'))
    const row = within(await table()).getAllByRole('row').find((r) => r.closest('tbody')) ?? expect.fail('Zeile fehlt')
    expect([cell(row, 'Verrechnet oder ausgezahlt'), cell(row, 'Dem Erwerber übergeben'), cell(row, 'Stand')]).toEqual(['0,00 €', '700,00 €', '0,00 €'])
    expect(row.querySelector('.badge.amber')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Kaution führen: Mieter altweg' })).toBeTruthy()
    cleanup()
  }
})

// #1252: auch bei wenigen Kautionen, sobald eine zurückgezahlt ist
test('Filter „noch bestehend“: ein Klick blendet die zurückgezahlte aus, auch auf dem Blatt; ohne solche bleibt der Reiter, wie er war', async () => {
  properties = [property('gemischt', 'Haus Gemischt')]
  renderOverview()
  const table = await screen.findByRole('table', { name: 'Kautionen, Haus Gemischt' })
  const names = () => [...table.querySelectorAll('tbody tr:not([hidden]) td[data-label="Mieter"]')].map(text).join('|')
  expect(names()).toContain('Mieter zurueck')
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
  expect(within(screen.getByRole('group', { name: 'Kautionsart' })).getAllByRole('button').map((b) => text(b))).toEqual(['Kautionskonto oder Sparbuch auf Ihren Namen (1)', 'Bürgschaft oder Kautionsversicherung (1)'])
  expect(within(screen.getByRole('group', { name: 'Status' })).getAllByRole('button').map((b) => text(b))).toEqual(['erhalten (1)', 'zurückgezahlt (1)'])
  fireEvent.click(within(screen.getByRole('group', { name: 'Bestand' })).getByRole('button', { name: /^noch bestehend/ }))
  await waitFor(() => expect(names()).not.toContain('Mieter zurueck'))
  expect(names()).toContain('Mieter bleibt')
  expect(text(table)).toContain('Summe der gezeigten')
  fireEvent.click(screen.getByRole('button', { name: 'Liste drucken' }))
  const sheet = await waitFor(() => document.querySelector<HTMLElement>('.list-print') ?? expect.fail('Blatt fehlt'))
  expect(text(sheet)).toContain('noch bestehend')
  expect(text(sheet)).not.toContain('Mieter zurueck')
  cleanup()
  localStorage.clear()
  properties = [property('p1', 'Haus Eins')]
  renderOverview()
  await screen.findByRole('table', { name: 'Kautionen, Haus Eins' })
  expect(screen.queryByRole('button', { name: 'Filter' })).toBeNull()
})

test('gefiltert gilt auch der Satz unter der Tabelle nur für die gezeigten (#1252)', async () => {
  properties = [property('gemischt', 'Haus Gemischt')]
  renderOverview()
  const table = await screen.findByRole('table', { name: 'Kautionen, Haus Gemischt' })
  const card = table.closest('section') ?? expect.fail('Karte fehlt')
  expect(text(card)).toContain('liegen bei Ihnen 900,00 €')
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
  const status = within(screen.getByRole('group', { name: 'Status' }))
  fireEvent.click(status.getByRole('button', { name: /^erhalten/ }))
  await waitFor(() => expect(text(card)).toContain('Nur die gezeigten: Laut den Kautionsbuchungen liegen bei Ihnen 900,00 €'))
  fireEvent.click(status.getByRole('button', { name: /^erhalten/ }))
  fireEvent.click(status.getByRole('button', { name: /^zurückgezahlt/ }))
  await waitFor(() => expect(text(card)).toContain('Nur die gezeigten: Eine Kautionsbuchung ist hier nicht erfasst.'))
  expect(text(card)).not.toContain('900,00 €.')
})

test('zwei Kautionsarten: „Filter“ steht auch bei wenigen Kautionen da, wenn alle noch bestehen (#1252)', async () => {
  properties = [property('formen', 'Haus Formen')]
  renderOverview()
  await screen.findByRole('table', { name: 'Kautionen, Haus Formen' })
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
  expect(within(screen.getByRole('group', { name: 'Kautionsart' })).getAllByRole('button')).toHaveLength(2)
})
