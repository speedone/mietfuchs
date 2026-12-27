// @vitest-environment jsdom
// Die Zeilen der Checkliste im Cockpit führen an die Stelle (#554, Durchsicht): Gibt es genau einen betroffenen
// Eintrag, öffnet der Sprung ihn, bei mehreren führt er zur Karte; „Anlegen“ öffnet das Formular. Geprüft auf der
// Seite, damit eine vertauschte Zuordnung (etwa die Karte „Mietverhältnisse“ statt der Wohnung) auffällt.
import { afterEach, assert, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { CostItem, Meter, Notice, Settings, Settlement, Statement, Tenancy, Unit, UpcomingDeadline } from '../types'
import { PeriodProvider } from '../period'
import { calendarPeriod, calendarYearPeriod, settlementPeriod } from '../../../shared/period.ts'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Cockpit from './Cockpit'
import { fixedToday } from '../testing/fixedToday'

// Die Testdaten nennen feste Jahre (#1257).
fixedToday('2026-12-05')

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }

const YEAR = 2025
const unit = (id: string, patch: Partial<Unit> = {}): Unit => ({ id, propertyId: 'objekt-1', name: id.toUpperCase(), areaM2: 80, participates: true, ...patch })
const tenancy = (id: string, unitId: string, patch: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...patch,
})
const statement = (t: Tenancy, patch: Partial<Statement> = {}): Statement => ({
  tenancyId: t.id, unitId: t.unitId, tenantName: t.tenantName, unitName: t.unitId.toUpperCase(), persons: 1, days: 365, personDays: 365,
  periodStart: `${YEAR}-01-01`, periodEnd: `${YEAR}-12-31`, rows: [], totalShareCents: 0, total35aCents: 0, prepaymentCents: 0,
  prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: 0, ...patch,
})
const item = (id: string, patch: Partial<CostItem> = {}, year = YEAR): CostItem => ({
  id, propertyId: 'objekt-1', period: calendarPeriod(year), category: 'Grundsteuer', description: `Position ${id}`, amountCents: 10000, key: 'area', ...patch,
})
const meter = (id: string): Meter => ({ id, propertyId: 'objekt-1', name: `Wasser ${id}`, unitId: 'u1', type: 'kaltwasser', unit: 'm³' })
type Consumption = { meterId: string; consumption: number; readingCount: number; warnings: string[]; notices?: Notice[] }

type Stock = { kind?: string; withUploads?: boolean; steps?: { tenancyId: string; tenantName: string; state: string }[]; units: Unit[]; tenancies: Tenancy[]; settlement?: Partial<Settlement>; items?: CostItem[]; meters?: Meter[]; consumption?: Consumption[]; upcoming?: UpcomingDeadline[]; bankOpen?: number; claims?: unknown }

function page(stock: Stock): ReturnType<typeof vi.fn> {
  const settlement: Settlement = {
    year: YEAR, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(YEAR)), deadline: `${YEAR + 1}-12-31`, landlord: { rows: [], totalCents: 0 },
    selfUsedShareCents: 0, totalCostsCents: 10000, warnings: [], notices: [], closed: null,
    statements: stock.tenancies.map((t) => statement(t)), ...stock.settlement,
  }
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'Lindenweg 12', kind: stock.kind ?? 'mfh', address: 'Lindenweg 12, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null }])
    // Auch das Vorjahr, in das „Demnächst fällig“ wechselt (#190)
    if (path === `/api/settlement/${YEAR}` || path === `/api/settlement/${YEAR - 1}`) return json(settlement)
    if (path === '/api/costItems') return json(stock.items ?? [item('k1')])
    if (path === '/api/meters') return json(stock.meters ?? [])
    if (path === `/api/consumption/${YEAR}`) return json(stock.consumption ?? [])
    if (path === '/api/upcoming') return json({ today: `${YEAR + 1}-11-20`, until: `${YEAR + 2}-02-18`, items: stock.upcoming ?? [] })
    if (path === '/api/uploads' && stock.withUploads) return json((stock.items ?? []).filter((c) => c.invoiceFile).map((c) => ({ file: c.invoiceFile, costItemIds: [c.id] })))
    if (path === '/api/bank/open-count') return json({ count: stock.bankOpen ?? 0 })
    if (path === '/api/settlement-claims' && stock.claims) return json(stock.claims)
    if (path === `/api/settlement/${YEAR}/prepayment-steps/plan`) return json({ items: stock.steps ?? [], errors: [], sentAt: null, token: 'm' })
    return json([])
  })
  const navigate = vi.fn()
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Cockpit units={stock.units} tenancies={stock.tenancies} settings={{ landlordName: 'Erika', iban: '', paymentDeadlineDays: 30 } as Settings} updateStatus={null} reload={async () => {}} onNavigate={navigate} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  return navigate
}

// Die Zeile mit diesem Titel anklicken; ihr Detail muss `detail` enthalten (es gibt Titel, die mehrfach vorkommen).
async function clickRow(title: string, detail?: RegExp) {
  const rows = (await screen.findAllByText(title, { selector: '.check-title' }, SLOW)).map((t) => t.closest('.check-row'))
  const row = rows.find((r) => !detail || detail.test(r?.textContent ?? '')) ?? assert.fail(`Zeile „${title}“ fehlt`)
  fireEvent.click(row)
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('Mietverhältnisse & Flächen ohne Mietverhältnis im Zeitraum: zur Karte „Mietverhältnisse“', async () => {
  const navigate = page({ units: [unit('u1')], tenancies: [] })
  await clickRow('Mietverhältnisse & Flächen')
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'section', section: 'tenancies' })
})

test('Fläche fehlt bei einer Wohnung: die Wohnung öffnet sich', async () => {
  const navigate = page({ units: [unit('u1', { areaM2: 0 }), unit('u2')], tenancies: [tenancy('t1', 'u1')] })
  await clickRow('Mietverhältnisse & Flächen', /Wohnfläche fehlt/)
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'unit', id: 'u1' })
})

test('Fläche fehlt bei zwei Wohnungen: zur Karte „Wohnungen“', async () => {
  const navigate = page({ units: [unit('u1', { areaM2: 0 }), unit('u2', { areaM2: 0 })], tenancies: [tenancy('t1', 'u1'), tenancy('t2', 'u2')] })
  await clickRow('Mietverhältnisse & Flächen', /Wohnfläche fehlt/)
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'section', section: 'units' })
})

test('Verteilbasis mit einer ausgenommenen Wohnung: die Wohnung öffnet sich; mit zweien die Karte „Wohnungen“', async () => {
  let navigate = page({ units: [unit('u1'), unit('u2', { participates: false })], tenancies: [tenancy('t1', 'u1')] })
  await clickRow('Verteilbasis')
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'unit', id: 'u2' })
  cleanup()
  navigate = page({ units: [unit('u1'), unit('u2', { participates: false }), unit('u3', { participates: false })], tenancies: [tenancy('t1', 'u1')] })
  await clickRow('Verteilbasis')
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'section', section: 'units' })
})

test('Verteilbasis ohne Miteigentumsanteile bei einer Wohnung: die Wohnung öffnet sich', async () => {
  const navigate = page({
    units: [unit('u1', { mea: 500 }), unit('u2')], tenancies: [tenancy('t1', 'u1')],
    items: [item('k1', { key: 'external', externalBasis: { measure: 'mea', totalCents: 10000, total: 1000, share: 500 } as CostItem['externalBasis'] })],
  })
  await clickRow('Verteilbasis', /Miteigentumsanteile/)
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'unit', id: 'u2' })
})

// #755: Die Zeile liest den Hinweis `basis.self-no-persons` der Berechnung, sie baut dessen Bedingung nicht nach.
const selfNoPersons: Notice = { code: 'basis.self-no-persons', level: 'warning', title: 'Personenzahl der eigenen Wohnung fehlt', text: 'Für die selbstgenutzte Wohnung U2 ist keine Personenzahl hinterlegt.', subject: { kind: 'unit', id: 'u2' } }
const selfStock = (settlement: Partial<Settlement> = {}): Stock => ({
  units: [unit('u1'), unit('u2', { participates: false, selfUsed: true })], tenancies: [tenancy('t1', 'u1')],
  items: [item('k1', { key: 'persons', category: 'Müllabfuhr' })], settlement: { notices: [selfNoPersons], warnings: [selfNoPersons.text], ...settlement },
})

test('Verteilbasis mit dem Hinweis zur Eigennutzung ohne Personenzahl: gelb, nicht grün, Sprung zur Wohnung; Nächster Schritt dorthin statt zu den Belegen (#755)', async () => {
  const navigate = page({ ...selfStock(), items: [item('k1', { key: 'persons', category: 'Müllabfuhr', invoiceFile: undefined })] })
  await clickRow('Verteilbasis', /Personenzahl/)
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'unit', id: 'u2' })
  expect(screen.queryByText(/der Eigenanteil bleibt beim Vermieter/)).toBeNull()
  expect(document.body.textContent).toMatch(/Mieter tragen sonst bei Kosten nach Personenzahl \(auch wo ein Zähler nach Personen auf Zimmer geteilt wird\) den Anteil Ihrer eigenen Wohnung mit/)
  // „Belege vollständig“ steht davor und ist gelb, der nächste Schritt ist trotzdem der, der eine Zahl ändert
  expect(document.body.textContent).toContain('Belege nachreichen')
  navigate.mockClear()
  fireEvent.click(await screen.findByRole('button', { name: /Nächster Schritt: Personenzahl eintragen/ }, SLOW))
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'unit', id: 'u2' })
})

test('Abgeschlossene Abrechnung ohne Versanddatum mit dem Hinweis: Verteilbasis sagt es in der Vergangenheit und ist nicht der nächste Schritt (#755)', async () => {
  const closed = { sentAt: null, closedAt: `${YEAR + 1}-02-01T10:00:00.000Z` } as Settlement['closed']
  const navigate = page({ ...selfStock({ closed }), withUploads: true, items: [item('k1', { key: 'persons', category: 'Müllabfuhr', invoiceFile: 'k1.pdf' })] })
  const row = (await screen.findAllByText('Verteilbasis', { selector: '.check-title' }, SLOW))[0]?.closest('.check-row')
  expect(row?.textContent).toMatch(/In der abgeschlossenen Abrechnung fehlte für U2 die Personenzahl/)
  expect(row?.textContent).toMatch(/Wieder öffnen/)
  expect(row?.textContent).toMatch(/Wohnung ansehen/)
  // Eine Eintragung ändert den eingefrorenen Stand nicht: Der nächste Schritt ist das Versanddatum
  fireEvent.click(await screen.findByRole('button', { name: /Nächster Schritt: Als versendet markieren/ }, SLOW))
  expect(navigate).toHaveBeenCalledWith('abrechnung', { kind: 'section', section: 'sentAt' })
})

test('Verteilbasis: mehrere selbst genutzte Wohnungen ohne Personenzahl stehen alle in der Zeile, der Sprung führt zur Karte „Wohnungen“ (#755)', async () => {
  const navigate = page({
    ...selfStock(),
    units: [unit('u1'), unit('u2', { participates: false, selfUsed: true }), unit('u3', { participates: false, selfUsed: true }), unit('u4', { participates: false, selfUsed: true, selfPersons: 3 })],
  })
  await clickRow('Verteilbasis', /Personenzahl/)
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'section', section: 'units' })
  expect(document.body.textContent).toMatch(/Für U2 und U3 fehlt die Personenzahl des eigenen Haushalts/)
  expect(document.body.textContent).not.toMatch(/U4 fehlt/)
})

test('Nächster Schritt: „Hausgeldabrechnung“ (fehlende Kosten) geht vor „Belege nachreichen“ (#755)', async () => {
  const navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], items: [item('k1', { invoiceFile: undefined })], kind: 'etw' })
  expect(await screen.findByText('Hausgeldabrechnung', { selector: '.check-title' }, SLOW)).toBeTruthy()
  fireEvent.click(await screen.findByRole('button', { name: /Nächster Schritt: Belege erfassen/ }, SLOW))
  expect(navigate).toHaveBeenCalledWith('eingang', undefined)
})

test('Verteilbasis: Eigennutzung ohne den Hinweis bleibt grün (#755)', async () => {
  page({ ...selfStock(), settlement: { notices: [], warnings: [] } })
  expect(await screen.findByText(/der Eigenanteil bleibt beim Vermieter/, {}, SLOW)).toBeTruthy()
})

test('Nächster Schritt: gelbes „Zählerstände“ (Heizung nicht nach Verbrauch) geht vor „Belege nachreichen“ (#755)', async () => {
  const notice: Notice = { code: 'heating.not-by-consumption', level: 'warning', title: 'Heizung', text: 'nicht nach Verbrauch', subject: { kind: 'costItem', id: 'k1' } }
  const navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], items: [item('k1', { category: 'Heizung und Warmwasser', invoiceFile: undefined })], settlement: { notices: [notice], warnings: ['nicht nach Verbrauch'] } })
  fireEvent.click(await screen.findByRole('button', { name: /Nächster Schritt: Heizkosten prüfen/ }, SLOW))
  expect(navigate).toHaveBeenCalledWith('kosten', { kind: 'costItem', id: 'k1' })
})

test('Zählerstände fehlen bei einem Zähler: der Zähler öffnet sich; bei zweien bleibt es bei der Seite', async () => {
  const items = [item('k1', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser' })]
  let navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], items, meters: [meter('m1')] })
  await clickRow('Zählerstände')
  expect(navigate).toHaveBeenCalledWith('zaehler', { kind: 'meter', id: 'm1' })
  cleanup()
  navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], items, meters: [meter('m1'), meter('m2')] })
  await clickRow('Zählerstände')
  expect(navigate).toHaveBeenCalledWith('zaehler', undefined)
})

test('Heizung ohne Verbrauch bei einer Position: die Position öffnet sich in Kosten', async () => {
  const notice: Notice = { code: 'heating.not-by-consumption', level: 'warning', title: 'Heizung', text: 'nicht nach Verbrauch', subject: { kind: 'costItem', id: 'k1' } }
  const navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], items: [item('k1', { category: 'Heizung und Warmwasser' })], settlement: { notices: [notice], warnings: ['nicht nach Verbrauch'] } })
  await clickRow('Zählerstände')
  expect(navigate).toHaveBeenCalledWith('kosten', { kind: 'costItem', id: 'k1' })
})

test('Eichfrist bei einem Zähler: der Zähler öffnet sich', async () => {
  const overdue: Notice = { code: 'meter.calibration-overdue', level: 'warning', title: 'Eichfrist', text: 'abgelaufen' }
  const navigate = page({
    units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], items: [item('k1')], meters: [meter('m1')],
    consumption: [{ meterId: 'm1', consumption: 10, readingCount: 2, warnings: [], notices: [overdue] }],
  })
  await clickRow('Eichfrist')
  expect(navigate).toHaveBeenCalledWith('zaehler', { kind: 'meter', id: 'm1' })
})

// Browserprüfung 0.16.0 (M1): Eine geschätzte Ablesung (Hinweis des Servers) machte die Zeile rot mit „Stände
// erfassen“, obwohl Anfang und Ende erfasst sind.
test('Geschätzte Ablesung bei vollständigen Ständen: „Zählerstände“ grün, ohne „Stände erfassen“', async () => {
  const estimated: Notice = { code: 'meter.reading-estimated', level: 'hint', title: 'Ablesung geschätzt', text: 'geschätzt', subject: { kind: 'meter', id: 'm1' } }
  page({
    units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], items: [item('k1', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser' })], meters: [meter('m1')],
    consumption: [{ meterId: 'm1', consumption: 10, readingCount: 2, warnings: ['geschätzt'], notices: [estimated] }],
  })
  expect(await screen.findByText(/1 Zähler mit Anfangs- und Endstand erfasst/, {}, SLOW)).toBeTruthy()
  expect(screen.queryByText(/Anfang\/Ende fehlt/)).toBeNull()
  expect(screen.queryByRole('button', { name: /Stände erfassen/ })).toBeNull()
})

// #1004: vorher öffnete die Zeile nur ein leeres Formular; jetzt die Liste zum Übernehmen mit der fehlenden Kostenart
test('Plausibilität: eine Kostenart des Vorjahres fehlt, „Aus … übernehmen …“ führt zu ihr', async () => {
  const navigate = page({
    units: [unit('u1')], tenancies: [tenancy('t1', 'u1')],
    items: [item('g0', {}, YEAR - 1), item('w0', { category: 'Wasser/Abwasser' }, YEAR - 1), item('g')],
  })
  await clickRow('Plausibilität zum Vorjahr')
  expect(screen.getAllByText(new RegExp(`Aus ${YEAR - 1} übernehmen`)).length).toBeGreaterThan(0)
  expect(navigate).toHaveBeenCalledWith('kosten', { kind: 'carryOver', category: 'Wasser/Abwasser' })
})

// Durchsicht #1004, Befund 2: Der Vergleich zeigt abgeschlossen keinen Knopf zum Übernehmen; das Cockpit auch nicht
test('Plausibilität abgeschlossen: kein „Aus … übernehmen“, die Zeile führt in den Vergleich', async () => {
  const navigate = page({
    units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], settlement: { closed: { closedAt: `${YEAR + 1}-01-10T10:00:00Z`, sentAt: null } },
    items: [item('g0', {}, YEAR - 1), item('w0', { category: 'Wasser/Abwasser' }, YEAR - 1), item('g')],
  })
  await clickRow('Plausibilität zum Vorjahr')
  expect(screen.queryAllByText(new RegExp(`Aus ${YEAR - 1} übernehmen`))).toEqual([])
  expect(navigate).toHaveBeenCalledWith('kosten:vergleich', undefined)
})

test('Anschrift: zwei Ausgezogene ohne neue Anschrift führen zur Karte „Mietverhältnisse“', async () => {
  const gone = { end: `${YEAR}-06-30` }
  const navigate = page({ units: [unit('u1'), unit('u2')], tenancies: [tenancy('t1', 'u1', gone), tenancy('t2', 'u2', gone)] })
  await clickRow('Anschrift für den Versand')
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'section', section: 'tenancies' })
})

test('Abgeschlossen ohne Versanddatum: „Als versendet markieren“ führt zum Feld „versendet am“', async () => {
  const navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], settlement: { closed: { closedAt: `${YEAR + 1}-01-10T10:00:00Z`, sentAt: null } } })
  await clickRow('Abgeschlossen & versendet')
  expect(navigate).toHaveBeenCalledWith('abrechnung', { kind: 'section', section: 'sentAt' })
})

// Bedienwege (#991): Nach dem Abschluss ist bei einem offenen Posten die Zahlung der nächste Schritt; die Karte des Mieters
// führte trotzdem zur Abrechnung statt zur Karte der Posten im Mietkonto.
test('Abgeschlossen mit Posten: die Karte des Mieters führt zur Karte „Nachzahlungen und Guthaben“ im Mietkonto', async () => {
  const claims = { unassigned: [], staleDesignations: [], claims: [{
    key: 'k1', designation: `objekt:objekt-1|${YEAR}-01`, tenancyId: 't1', tenantName: 'Mieter t1', unitName: 'U1', tenancyEnd: null, label: `Abrechnung ${YEAR}`,
    source: { kind: 'property', propertyId: 'objekt-1', period: calendarPeriod(YEAR) }, periodTo: `${YEAR}-12-31`,
    sentAt: `${YEAR + 1}-01-12`, closedOn: `${YEAR + 1}-01-10`, dueCents: 15000, openCents: 15000, payments: [],
  }] }
  const navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], claims, settlement: { closed: { closedAt: `${YEAR + 1}-01-10T10:00:00Z`, sentAt: `${YEAR + 1}-01-12` } } })
  fireEvent.click(await screen.findByRole('button', { name: /U1 · Mieter t1/ }, SLOW))
  expect(navigate).toHaveBeenCalledWith('mietkonto', { kind: 'section', section: 'settlementClaims' })
})

// #337: Ein gespeichertes Versanddatum vor dem Ende des Zeitraums (aus der Zeit vor der Prüfung) ist kein Versand.
test('Versanddatum vor dem Ende des Zeitraums: gelb, ohne „rechtzeitig“, „Versanddatum prüfen“ führt zum Feld', async () => {
  const navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], settlement: { closed: { closedAt: `${YEAR + 1}-01-10T10:00:00Z`, sentAt: `${YEAR}-12-01` } } })
  expect(await screen.findByText(/Als Versanddatum ist der 01\.12\.\d{4} eingetragen\. Das Versanddatum liegt vor dem Ende des Abrechnungszeitraums/, {}, SLOW)).toBeTruthy()
  expect(screen.queryByText(/rechtzeitig/i)).toBeNull()
  // Das Abzeichen im Kopf meldet keinen Erfolg, solange das Datum zu prüfen ist.
  expect(screen.getByText('versendet').className).toBe('badge')
  // #762: Nach dem Abschluss sind die Belege nur eine Hilfe; der nächste Schritt ist dann ebenfalls das Versanddatum.
  fireEvent.click(screen.getByRole('button', { name: /Nächster Schritt: Versanddatum prüfen/ }))
  expect(navigate).toHaveBeenCalledWith('abrechnung', { kind: 'section', section: 'sentAt' })
})

// ---------- Demnächst fällig (#190), darin die Kaution nach Auszug (#228) ----------

test('Demnächst fällig: Kaution nach Auszug mit Stand, ohne Frist, der Sprung öffnet ihr Seitenfenster', async () => {
  const navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1', { end: '2020-06-30' })], upcoming: [
    { kind: 'deposit', id: 'deposit:t1', date: '2020-06-30', tenancyId: 't1', tenantName: 'Mieter t1', balanceCents: 160000 },
  ] })
  const line = await screen.findByText(/Bei Ihnen liegen noch 1\.600,00\s€ von Mieter t1\./, undefined, SLOW)
  const row = line.closest('li') ?? assert.fail('keine Zeile')
  expect(row.textContent).toContain('Kaution abrechnen')
  expect(row.textContent).toContain('ausgezogen am 30.06.2020')
  fireEvent.click(row.querySelector('button') ?? assert.fail('kein Knopf'))
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'deposit', tenancyId: 't1' })
})

test('Demnächst fällig: Leerzeichen zwischen Einleitung und „Gerechnet aus Ihren Angaben“', async () => {
  page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], upcoming: [
    { kind: 'settlement', id: `settlement:${YEAR}-01`, date: `${YEAR + 1}-12-31`, period: calendarPeriod(YEAR), label: String(YEAR), closed: false },
  ] })
  const heading = await screen.findByRole('heading', { name: 'Demnächst fällig' }, SLOW)
  const card = heading.closest('section') ?? assert.fail('keine Karte')
  expect(card.textContent).toContain('vorher. Gerechnet aus Ihren Angaben')
})

test('Demnächst fällig: Stufe als Wort, Sprung zur Abrechnung des Zeitraums, abgeschlossen zum Versanddatum', async () => {
  const navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], upcoming: [
    { kind: 'settlement', id: `settlement:${YEAR - 1}-01`, date: `${YEAR}-12-31`, period: calendarPeriod(YEAR - 1), label: String(YEAR - 1), closed: true },
    { kind: 'settlement', id: `settlement:${YEAR}-01`, date: `${YEAR + 1}-12-31`, period: calendarPeriod(YEAR), label: String(YEAR), closed: false },
  ] })
  await screen.findByRole('heading', { name: 'Demnächst fällig' }, SLOW)
  const older = (await screen.findByText(`Abrechnung ${YEAR - 1} versenden`)).closest('li') ?? assert.fail('keine Zeile')
  expect(older.querySelector('.badge')?.textContent).toBe('abgelaufen')
  const current = screen.getByText(`Abrechnung ${YEAR} versenden`).closest('li') ?? assert.fail('keine Zeile')
  expect(current.querySelector('.badge')?.textContent).toBe('offen')
  fireEvent.click(current.querySelector('button') ?? assert.fail('kein Knopf'))
  await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('abrechnung', undefined))
  fireEvent.click(older.querySelector('button') ?? assert.fail('kein Knopf'))
  await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('abrechnung', { kind: 'section', section: 'sentAt' }))
})

test('Demnächst fällig: Mieterhöhung möglich ohne Namen im Titel, der Sprung öffnet das Fenster „Mieterhöhung“ (#191)', async () => {
  const navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], upcoming: [
    { kind: 'rentIncrease', id: 'rentIncrease:t1', date: '2021-01-02', tenancyId: 't1', unitName: 'U1', tenantName: 'Mieter t1', increaseKind: 'comparison', effectiveFrom: `${YEAR + 2}-02`, exclusionOpen: false, staggered: false },
  ] })
  const title = await screen.findByText('Mieterhöhung möglich, U1', undefined, SLOW)
  const row = title.closest('li') ?? assert.fail('keine Zeile')
  expect(row.querySelector('.badge')?.textContent).toBe('zur Information')
  expect(title.textContent).not.toContain('Mieter t1')
  fireEvent.click(row.querySelector('button') ?? assert.fail('kein Knopf'))
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'rentIncrease', tenancyId: 't1' })
})

test('Demnächst fällig: ohne Einträge keine Karte', async () => {
  page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1', { end: '2020-06-30', depositCents: 160000 })] })
  await screen.findAllByText('Mietverhältnisse & Flächen', { selector: '.check-title' }, SLOW)
  expect(screen.queryByText('Demnächst fällig')).toBeNull()
  expect(screen.queryByText('Kaution nach Auszug')).toBeNull()
})

test('Kontoauszug (#188): nicht zugeordnete Umsätze stehen als Zeile mit Sprung auf die Seite, ohne keine', async () => {
  const navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], bankOpen: 3 })
  expect(await screen.findByText(/3 Umsätze aus dem Kontoauszug sind noch nicht zugeordnet\./, {}, SLOW)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Zum Kontoauszug' }))
  expect(navigate).toHaveBeenCalledWith('mietkonto:kontoauszug')
})

test('Kontoauszug (#188): ohne offene Umsätze keine Zeile', async () => {
  page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')] })
  await screen.findAllByText('Mietverhältnisse & Flächen', { selector: '.check-title' }, SLOW)
  expect(screen.queryByText(/aus dem Kontoauszug/)).toBeNull()
})

// #758: Eine Zeile, die per Klick bedient wird, ist ein Knopf: Rolle, Fokus, Enter und Leertaste (die Leertaste ohne
// Rollen der Seite). Vorher löste nur Enter aus.
test('Zeilen der Checkliste sind bedienbar: Rolle „button“, fokussierbar, Enter und Leertaste lösen aus', async () => {
  const navigate = page({ units: [unit('u1')], tenancies: [] })
  const title = (await screen.findAllByText('Mietverhältnisse & Flächen', { selector: '.check-title' }, SLOW))[0] ?? assert.fail('Zeile fehlt')
  const row = title.closest<HTMLElement>('.check-row') ?? assert.fail('Zeile fehlt')
  expect(row.getAttribute('role')).toBe('button')
  expect(row.tabIndex).toBe(0)
  row.focus()
  expect(document.activeElement).toBe(row)
  expect(fireEvent.keyDown(row, { key: 'Enter' })).toBe(false)
  expect(navigate).toHaveBeenCalledTimes(1)
  // Die Leertaste rollt sonst die Seite: der Standard ist verhindert
  expect(fireEvent.keyDown(row, { key: ' ' })).toBe(false)
  expect(navigate).toHaveBeenCalledTimes(2)
  fireEvent.keyDown(row, { key: 'a' })
  fireEvent.keyDown(row, { key: 'Tab' })
  expect(navigate).toHaveBeenCalledTimes(2)
})

test('Zeilen ohne Sprung (grün) sind keine Knöpfe und nicht fokussierbar', async () => {
  page({ units: [unit('u1')], tenancies: [] })
  await screen.findAllByText('Mietverhältnisse & Flächen', { selector: '.check-title' }, SLOW)
  const rows = [...document.querySelectorAll<HTMLElement>('.check-row')]
  expect(rows.length).toBeGreaterThan(0)
  for (const row of rows) {
    const clickable = row.classList.contains('clickable')
    expect(row.getAttribute('role') === 'button').toBe(clickable)
    expect(row.tabIndex === 0).toBe(clickable)
  }
})

// #762, Punkt 3: Nach dem Versand zählt das Cockpit nichts mehr als offen, was nur ein wieder geöffneter Stand ändern könnte
// (Plausibilität, Hinweise, Belege nur als Hilfe), und der nächste Schritt ist, was der Abschluss nach sich zieht.
test('#762: versendet: Übernahme der Vorauszahlung als nächster Schritt mit Sprung zur Karte; sonst „Weiter mit“ dem nächsten Jahr', async () => {
  const closed = { sentAt: `${YEAR + 1}-03-10`, closedAt: `${YEAR + 1}-03-09T10:00:00.000Z` } as Settlement['closed']
  const notice: Notice = { code: 'cost.possible-duplicate', level: 'hint', title: 'Dieselbe Rechnung zweimal erfasst?', text: 'Prüfen.' }
  const stock: Stock = { units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], settlement: { closed, notices: [notice], warnings: [notice.text], letters: {} },
    items: [item('k1', { invoiceFile: undefined })], steps: [{ tenancyId: 't1', tenantName: 'Erika', state: 'pending' }] }
  const navigate = page(stock)
  await screen.findByText('Nach dem Abschluss', undefined, SLOW)
  expect(document.body.textContent).not.toMatch(/noch offen:/)
  fireEvent.click(await screen.findByRole('button', { name: /Nächster Schritt: Vorauszahlung übernehmen/ }, SLOW))
  expect(navigate).toHaveBeenCalledWith('abrechnung', { kind: 'section', section: 'prepaymentSteps' })
  cleanup()
  page({ ...stock, steps: [{ tenancyId: 't1', tenantName: 'Erika', state: 'taken' }] })
  expect(await screen.findByRole('button', { name: `→ Weiter mit ${YEAR + 1}` }, SLOW)).toBeTruthy()
  expect(document.body.textContent).toMatch(/nichts mehr zu tun/)
})

test('Nächster Schritt: eine Warnung der Berechnung (Geld landet anders) geht vor „Belege nachreichen“, ein Hinweis nicht (#765 Punkt 8)', async () => {
  const warning: Notice = { code: 'amounts.missing', level: 'warning', title: 'Einzelbetrag fehlt', text: 'Für Mieter t1 fehlt der Einzelbetrag.', subject: { kind: 'costItem', id: 'k1' } }
  const navigate = page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], items: [item('k1', { invoiceFile: undefined })], settlement: { notices: [warning], warnings: [warning.text] } })
  expect(await screen.findByText('Belege vollständig', { selector: '.check-title' }, SLOW)).toBeTruthy()
  expect(document.body.textContent).toContain('Belege nachreichen')
  fireEvent.click(await screen.findByRole('button', { name: /Nächster Schritt: Abrechnung ansehen/ }, SLOW))
  expect(navigate).toHaveBeenCalledWith('abrechnung', { kind: 'section', section: 'checks' })
  cleanup()
  const hint: Notice = { ...warning, code: 'external.amount-mismatch', level: 'hint', title: 'Betrag passt nicht zum Anteil' }
  page({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1')], items: [item('k1', { invoiceFile: undefined })], settlement: { notices: [hint], warnings: [hint.text] } })
  expect(await screen.findByRole('button', { name: /Nächster Schritt: Belege nachreichen/ }, SLOW)).toBeTruthy()
})
