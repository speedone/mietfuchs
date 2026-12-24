// @vitest-environment jsdom
// Druckfenster des Mietkontos (#696): Auszug oder Zahlungserinnerung für ein Mietverhältnis. Die Zahlen kommen vom
// Server; die Summe im Brief ist die des Mietkontos. Fehlende Bankverbindung wird gemeldet (wie #666), ohne offenen
// Betrag gibt es nichts zu erinnern, und der Brief mit Briefpapier steht im Rahmen mit den Rändern je Seite.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { periodKey } from '../../../shared/period.ts'
import type { EffectiveLandlord } from '../../../shared/landlord.ts'
import type { RentLedgerRow, RentStatementView, SettlementClaim, Tenancy } from '../types'
import { defaultPayBy } from '../settlementReminder'
import { localToday } from '../periodForm'
import { UIProvider } from './feedback'
import RentLetterDrawer from './RentLetterDrawer'
import { RentLetterSheet } from './RentLetter'
import { rentReminderLetter } from '../rentLetter'

const flat = (s: string | null | undefined) => (s ?? '').replace(/ | /g, ' ')
const YEAR = Number(localToday().slice(0, 4))
const ROW: RentLedgerRow = {
  tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', months: [],
  sollYearCents: 720000, baseRentYearCents: 600000, prepaymentYearCents: 120000, flatRateYearCents: 0, paidYearCents: 60000, settlementYearCents: 0,
  balanceCents: -660000, dueSollCents: 180000, arrearsCents: 123456, notDemandableCents: 0, notDemandable: [], openMonths: 2,
  openingBalanceCents: 0, closingBalanceCents: -660000,
}
const view = (totalCents = 123456): RentStatementView => ({
  statement: {
    year: YEAR, asOf: localToday(), tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', row: ROW,
    months: [{ month: `${YEAR}-01`, sollCents: 60000, paidCents: 60000, openCents: 0, status: 'paid', dueOn: `${YEAR}-01-05`, payments: [{ date: `${YEAR}-01-03`, cents: 60000, paymentId: 'p1' }], laterPayments: [] }],
    open: [], openTotalCents: totalCents, account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: -660000 },
    recording: { rentRecorded: true, from: null, rentReceivedCents: 60000, afterAsOf: false, prepaid: [] },
  },
  depositRentCents: 0,
  reminder: { asOf: localToday(), totalCents, open: totalCents > 0 ? [{ month: `${YEAR}-02`, dueOn: `${YEAR}-02-04`, openCents: 60000 }, { month: `${YEAR}-03`, dueOn: `${YEAR}-03-04`, openCents: 63456 }] : [] },
})
const TENANCY: Tenancy = { id: 't1', unitId: 'u1', tenantName: 'Erika Mustermann', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }
const PROPERTY = { id: 'objekt-1', name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }
const LANDLORD: EffectiveLandlord = { landlordName: 'Petra Vermieterin', iban: 'DE02120300000000202051', paymentDeadlineDays: 30, landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '' }
const CLAIM: SettlementClaim = {
  key: 'k', designation: 'objekt:h|2025-01', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', tenancyEnd: null,
  label: 'Abrechnung 2025', source: { kind: 'property', propertyId: 'h', period: periodKey('2025-01') }, periodTo: '2025-12-31',
  sentAt: '2026-02-20', closedOn: '2026-02-18', dueCents: 30000, openCents: 20000, payments: [{ paymentId: 'p', date: '2026-03-10', cents: 10000 }],
}
let statement: RentStatementView
let asked: string[]
// Antworten für den Stand (#1140); fehlt eine, antwortet der Server mit einem Fehler
let parts: Record<string, unknown>

beforeEach(() => {
  statement = view()
  asked = []
  parts = { '/api/settlement-claims': { claims: [CLAIM, { ...CLAIM, tenancyId: 't2', tenantName: 'Fremder Nachbar', label: 'Fremdabrechnung' }], unassigned: [], staleDesignations: [] }, '/api/tenant-claims': { claims: [], stale: [] }, '/api/installment-plans': [], '/api/deposit-entries': [] }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push(`${init?.method ?? 'GET'} ${url}`)
    const path = url.split('?')[0] ?? url
    const body = path.startsWith('/api/rentledger/') ? statement : path.startsWith('/api/demand-letter-texts/') ? { defaults: {}, installation: {}, property: {} } : path === '/api/letter-design' ? { global: { logo: null, paper: null }, own: null } : {}
    if (/claims$|plans$|entries$/.test(path)) return parts[path] === undefined ? new Response(JSON.stringify({ error: 'kaputt' }), { status: 500 }) : new Response(JSON.stringify(parts[path]), { status: 200, headers: { 'content-type': 'application/json' } })
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('print', () => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  document.body.classList.remove('print-rent-letter')
})

const open = (start: 'statement' | 'standing' | 'reminder' = 'reminder', tenancy: Tenancy = TENANCY, over: { landlord?: EffectiveLandlord; claims?: SettlementClaim[] } = {}) =>
  render(<UIProvider><RentLetterDrawer tenancy={tenancy} year={YEAR} property={PROPERTY} landlord={over.landlord ?? LANDLORD} qrDefault={false} claims={over.claims ?? []} start={start} onClose={() => {}} /></UIProvider>)
const sheet = () => document.querySelector('.rent-letter-print') ?? expect.fail('kein Blatt im Dokument')
const ready = async () => {
  const dialog = await screen.findByRole('dialog')
  await within(dialog).findByRole('heading', { name: /Vorschau/ })
  return dialog
}

test('Erinnerung: Das Fenster fragt das Mietkonto dieses Mietverhältnisses, die Summe im Brief ist die des Servers, die Vorschau zeigt den Brief', async () => {
  open()
  const dialog = await screen.findByRole('dialog')
  expect(flat((await within(dialog).findByText(/Offen aus fälligen Monaten:/)).textContent)).toContain('1.234,56 € in 2 Monaten, Stand heute über alle Jahre')
  expect(asked).toContain(`GET /api/rentledger/${YEAR}/statement/t1?property=objekt-1`)
  const preview = within(dialog).getByRole('region', { name: 'Vorschau' })
  expect(flat(preview.textContent)).toContain('Summe1.234,56 €')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Drucken' }))
  const text = flat(sheet().textContent)
  expect(text).toContain('Zahlungserinnerung: Miete')
  expect(text).toContain(`Februar ${YEAR}04.02.${YEAR}600,00 €`)
  expect(text).toContain('Summe1.234,56 €')
  const payBy = defaultPayBy(localToday()).split('-').reverse().join('.')
  expect(text).toContain(`Bitte überweisen Sie den offenen Betrag von 1.234,56 € bis zum ${payBy} auf das Konto mit der IBAN DE02 1203 0000 0000 2020 51 (Petra Vermieterin).`)
  // Gedruckt wird erst nach der Antwort zur Gestaltung (Durchsicht S1 zu #1075): vorher galt die leere als geladen
  await waitFor(() => expect(document.body.classList.contains('print-rent-letter')).toBe(true))
  // Nur gelesen: nichts wird gespeichert.
  expect(asked.every((a) => a.startsWith('GET '))).toBe(true)
})

test('Erinnerung: ein Tag „Bitte zahlen bis“ nicht nach heute wird gemeldet und nicht gedruckt', async () => {
  open()
  const dialog = await ready()
  fireEvent.change(within(dialog).getByLabelText(/Bitte zahlen bis/), { target: { value: localToday() } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Drucken' }))
  expect(document.querySelector('.rent-letter-print')).toBeNull()
  expect(within(dialog).getAllByText(/Der Tag muss nach heute liegen/).length).toBeGreaterThan(0)
})

test('Erinnerung: der freie Zusatz steht im Brief, der QR-Code nur mit Häkchen', async () => {
  open()
  const dialog = await ready()
  fireEvent.change(within(dialog).getByLabelText(/Zusätzlicher Absatz/), { target: { value: 'Bei Fragen melden Sie sich gern.' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Drucken' }))
  expect(sheet().textContent).toContain('Bei Fragen melden Sie sich gern.')
  expect(sheet().querySelector('.payment-qr')).toBeNull()
  cleanup()
  open()
  const again = await ready()
  fireEvent.click(within(again).getByLabelText(/QR-Code zum Bezahlen mitdrucken/))
  fireEvent.click(within(again).getByRole('button', { name: 'Drucken' }))
  expect(flat(sheet().querySelector('.payment-qr')?.textContent)).toContain('1.234,56 €')
})

test('Erinnerung ohne IBAN: Hinweis „Bankverbindung fehlt“, der QR-Schalter ist gesperrt und nennt den Grund, gedruckt wird ohne Konto', async () => {
  open('reminder', TENANCY, { landlord: { ...LANDLORD, iban: '' } })
  const dialog = await ready()
  expect(within(dialog).getByText('Bankverbindung fehlt')).toBeTruthy()
  const qr = within(dialog).getByLabelText(/QR-Code zum Bezahlen mitdrucken/)
  expect(qr).toHaveProperty('disabled', true)
  expect(document.getElementById(qr.getAttribute('aria-describedby') ?? '')?.textContent).toContain('IBAN aus dem EWR')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Drucken' }))
  expect(flat(sheet().textContent)).toMatch(/Bitte zahlen Sie den offenen Betrag von 1\.234,56 € bis zum [\d.]+\. Geben Sie dabei bitte „Miete, EG links“ an\./)
})

test('Erinnerung: eine offene Nachzahlung aus der Abrechnung steht nicht darin, das Fenster nennt den Weg', async () => {
  open('reminder', TENANCY, { claims: [CLAIM] })
  const dialog = await ready()
  expect(flat(within(dialog).getByText(/Nachzahlung aus der Abrechnung 2025/).textContent)).toContain('„Zahlungserinnerung drucken …“')
})

// Zweite Durchsicht, 7: Ein zu viel ausgezahltes Guthaben heißt im Hinweis nicht Nachzahlung.
test('Erinnerung: eine Rückforderung aus der Abrechnung heißt nicht Nachzahlung', async () => {
  open('reminder', TENANCY, { claims: [{ ...CLAIM, dueCents: -5000, openCents: 6900, payments: [{ paymentId: 'a', date: '2026-03-01', cents: -11900 }] }] })
  const dialog = await ready()
  expect(flat(within(dialog).getByText(/steht nicht in diesem Brief/).textContent))
    .toBe('Der zurückzufordernde Betrag aus der Abrechnung 2025 (zu viel ausgezahltes Guthaben) steht nicht in diesem Brief; dafür gibt es „Zahlungserinnerung drucken …“ in der Karte „Nachzahlungen und Guthaben aus Abrechnungen“.')
})

// Integrationsdurchsicht 0.21 S1: Gleicht sich ein Teil des Rückstands mit nachgezahlten Vorauszahlungen aus (#790),
// fordert der Brief nur den Rest; gleicht sich alles aus, gibt es nichts zu erinnern.
test('Erinnerung mit Ausgleich: Fenster, Vorschau und Druck fordern den Rest, ganz ausgeglichen ist „Drucken“ gesperrt', async () => {
  statement = { ...view(), reminder: { ...view().reminder, arrearsOffset: { cents: 23456, labels: ['Abrechnung 2025'], remainingCents: 100000, creditCents: 23456 } } }
  open()
  const dialog = await ready()
  expect(flat(within(dialog).getByText(/Offen aus fälligen Monaten:/).textContent)).toContain('davon gleichen sich 234,56 € mit nachgezahlten Vorauszahlungen aus der Abrechnung 2025 aus; gefordert werden 1.000,00 €')
  // Durchsicht S-c: Der Vermieter erfährt vor dem Druck, dass das Schreiben verrechnet.
  expect(within(dialog).getByText('Mit diesem Schreiben verrechnen Sie 234,56 € des Guthabens mit dem Rückstand. Zahlen Sie diesen Betrag danach nicht zusätzlich aus.')).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Drucken' }))
  const text = flat(sheet().textContent)
  expect(text).toContain('Summe1.234,56 €')
  expect(text).toContain('Verrechnet mit nachgezahlten Vorauszahlungen aus der Abrechnung 2025-234,56 €')
  expect(text).toContain('Zu zahlen1.000,00 €')
  expect(text).toContain('Ihr Guthaben aus der Abrechnung 2025 von 234,56 €')
  expect(text).toContain('Bitte überweisen Sie den offenen Betrag von 1.000,00 €')
  cleanup()
  statement = { ...view(), reminder: { ...view().reminder, arrearsOffset: { cents: 123456, labels: ['Abrechnung 2025'], remainingCents: 0, creditCents: 123456 } } }
  open()
  const all = await screen.findByRole('dialog')
  expect(await within(all).findByText('Der Rückstand gleicht sich ganz mit nachgezahlten Vorauszahlungen aus der Abrechnung 2025 aus; es gibt nichts zu erinnern.')).toBeTruthy()
  expect(within(all).getByRole('button', { name: 'Drucken' })).toHaveProperty('disabled', true)
})

test('nichts offen: „Drucken“ der Erinnerung ist gesperrt und sagt warum; der Auszug druckt mit den Posten aus Abrechnungen', async () => {
  statement = view(0)
  open('reminder', TENANCY, { claims: [CLAIM] })
  const dialog = await screen.findByRole('dialog')
  expect(await within(dialog).findByText('Aus fälligen Monaten ist nichts offen; es gibt nichts zu erinnern.')).toBeTruthy()
  expect(within(dialog).getByRole('button', { name: 'Drucken' })).toHaveProperty('disabled', true)
  fireEvent.change(within(dialog).getByLabelText('Was drucken?'), { target: { value: 'statement' } })
  expect(within(dialog).getByLabelText('Was drucken?')).toHaveProperty('value', 'statement')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Drucken' }))
  const text = flat(sheet().textContent)
  expect(text).toContain(`Mietkonto ${YEAR}: Auszug`)
  expect(text).toContain(`Januar600,00 €03.01.${YEAR}: 600,00 €0,00 €`)
  expect(text).toContain(`Soll ${YEAR}7.200,00 €`)
  expect(text).toContain('Abrechnung 2025Nachzahlung 300,00 €gezahlt 100,00 € (10.03.2026)200,00 € offen')
})

test('Auszug ohne Mietverhältnis im Jahr (Ausgezogene): gesperrt mit Grund', async () => {
  statement = { ...view(), statement: { ...view().statement, row: null, months: [] } }
  open('statement')
  const dialog = await screen.findByRole('dialog')
  expect(await within(dialog).findByText(new RegExp(`Im Jahr ${YEAR} bestand dieses Mietverhältnis nicht`))).toBeTruthy()
  expect(within(dialog).getByRole('button', { name: 'Drucken' })).toHaveProperty('disabled', true)
})

test('Ausgezogen ohne Anschrift für den Schriftverkehr: Das Fenster sagt, dass der Brief an die alte Wohnung ginge; mit Anschrift nicht', async () => {
  open('reminder', { ...TENANCY, end: '2025-06-30' })
  const dialog = await ready()
  expect(within(dialog).getByText('Anschrift nach dem Auszug fehlt')).toBeTruthy()
  cleanup()
  open('reminder', { ...TENANCY, end: '2025-06-30', correspondenceAddress: 'Neue Straße 5, 99999 Anderswo' })
  const moved = await ready()
  expect(within(moved).queryByText('Anschrift nach dem Auszug fehlt')).toBeNull()
})

const LETTER = () => rentReminderLetter({
  tenancy: TENANCY, property: PROPERTY, view: view(), today: '2026-03-20', payBy: '2026-04-03', extra: '', qr: false,
  landlord: { landlordName: 'Petra Vermieterin', landlordAddress: '', landlordContact: '', iban: '' },
})

test('Summen, Gruß und Unterschrift stehen in einem Block, der im Druck nicht getrennt wird', () => {
  const { container } = render(<RentLetterSheet view={{ kind: 'reminder', letter: LETTER() }} />)
  const close = container.querySelector('.letter-close') ?? expect.fail('kein Schlussblock')
  expect(close.querySelector('.letter-greeting')).not.toBeNull()
  expect(close.querySelector('.letter-signature')).not.toBeNull()
})

test('mit Briefpapier steht der Brief im Rahmen mit den Rändern je Seite, ohne bleibt er ohne Hülle', () => {
  const design = { logo: null, paper: 'data:image/png;base64,AAAA', follow: 'data:image/png;base64,BBBB', margins: { top: 45, right: 20, bottom: 30, left: 25 }, ready: true, failed: [] }
  const paged = render(<RentLetterSheet view={{ kind: 'reminder', letter: LETTER() }} design={design} />)
  expect(paged.container.querySelector('.print-pages-frame thead img.paper-follow')?.getAttribute('src')).toBe(design.follow)
  expect(paged.container.querySelector('.print-pages-frame tbody section.letter.letter-paged')).not.toBeNull()
  cleanup()
  const plain = render(<RentLetterSheet view={{ kind: 'reminder', letter: LETTER() }} design={{ logo: null, paper: null, follow: null, margins: null, ready: true, failed: [] }} />)
  expect(plain.container.querySelector('.print-pages-frame, .print-pages, .letter-paged')).toBeNull()
})

// #1140: Stand des Mietverhältnisses, immer für heute, auch wenn die Seite ein anderes Jahr zeigt
const openStanding = async (year = YEAR) => {
  render(<UIProvider><RentLetterDrawer tenancy={TENANCY} year={year} property={PROPERTY} landlord={LANDLORD} qrDefault={false} claims={[]} onClose={() => {}} /></UIProvider>)
  const dialog = await screen.findByRole('dialog')
  expect(asked.some((a) => a.includes('/api/deposit-entries'))).toBe(false)
  fireEvent.change(within(dialog).getByLabelText('Was drucken?'), { target: { value: 'standing' } })
  return dialog
}

test('Stand: druckt ohne Anrede und Gruß, mit Fußzeile auf jeder Seite, eigenem Dateinamen und ohne fremde Mieter', async () => {
  const dialog = await openStanding(YEAR - 1)
  await within(dialog).findByRole('heading', { name: /Vorschau/ })
  expect(asked).toContain(`GET /api/rentledger/${YEAR}/statement/t1?property=objekt-1`)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(document.body.classList.contains('print-rent-letter')).toBe(true))
  const today = localToday().split('-').reverse().join('.')
  const text = flat(sheet().textContent)
  expect(text).toContain(`Stand des Mietverhältnisses zum ${today}`)
  expect(text).toContain('Rückstand aus fälligen Monaten1.234,56 €')
  expect(text).toContain('200,00 € offen')
  expect(text).not.toMatch(/Fremd|Sehr geehrte|Mit freundlichen/)
  expect(sheet().querySelector('tfoot')?.textContent).toBe(`Stand des Mietverhältnisses zum ${today}, Erika Mustermann, EG links, Lindenweg 12, 12345 Musterstadt`)
  await waitFor(() => expect(document.title).toBe(`Stand Mietverhältnis Erika Mustermann ${today}`))
  expect(asked.every((a) => a.startsWith('GET '))).toBe(true)
})

test('Stand: Fehlt ein Teil, ist „Drucken“ gesperrt und sagt es; der Auszug druckt weiter', async () => {
  delete parts['/api/deposit-entries']
  const dialog = await openStanding()
  expect(await within(dialog).findByText('Der Stand ließ sich nicht vollständig laden.')).toBeTruthy()
  expect(within(dialog).getByRole('button', { name: 'Drucken' })).toHaveProperty('disabled', true)
  fireEvent.change(within(dialog).getByLabelText('Was drucken?'), { target: { value: 'statement' } })
  expect(within(dialog).getByRole('button', { name: 'Drucken' })).toHaveProperty('disabled', false)
})

test('Die Wahl der Art allein fragt beim Schließen nicht nach, ein eingegebener Absatz schon', async () => {
  let closed = 0
  const show = () => render(<UIProvider><RentLetterDrawer tenancy={TENANCY} year={YEAR} property={PROPERTY} landlord={LANDLORD} qrDefault={false} claims={[]} onClose={() => { closed++ }} /></UIProvider>)
  const choose = (dialog: HTMLElement, value: string) => {
    fireEvent.pointerDown(within(dialog).getByLabelText('Was drucken?'))
    fireEvent.focusIn(within(dialog).getByLabelText('Was drucken?'))
    fireEvent.change(within(dialog).getByLabelText('Was drucken?'), { target: { value } })
  }
  show()
  const dialog = await ready()
  choose(dialog, 'standing')
  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Schließen' })[1]!)
  await waitFor(() => expect(closed).toBe(1))
  cleanup()
  show()
  const again = await ready()
  choose(again, 'reminder')
  fireEvent.change(within(again).getByLabelText(/Zusätzlicher Absatz/), { target: { value: 'Bitte melden.' } })
  fireEvent.click(within(again).getAllByRole('button', { name: 'Schließen' })[1]!)
  expect(await screen.findByText('Änderungen verwerfen?')).toBeTruthy()
  expect(closed).toBe(1)
})

test('Stand: Das Fenster öffnet auf Wunsch gleich damit, nennt die nicht versandte Abrechnung und sagt, dass der Grund einer Forderung gedruckt wird', async () => {
  parts['/api/settlement-claims'] = { claims: [{ ...CLAIM, sentAt: null }], unassigned: [], staleDesignations: [] }
  open('standing')
  const dialog = await ready()
  expect(within(dialog).getByText('Stand des Mietverhältnisses: Erika Mustermann')).toBeTruthy()
  expect(within(dialog).getByRole('option', { name: `Stand heute (${localToday().split('-').reverse().join('.')})` })).toHaveProperty('selected', true)
  expect(within(dialog).getByText(/^Abrechnung 2025: Das Blatt nennt das Ergebnis mit „noch nicht versandt“/)).toBeTruthy()
  expect(within(dialog).getByRole('region', { name: 'Vorschau' }).textContent).toContain('noch nicht versandt')
  expect(within(dialog).getByText(/Bezeichnung und Grund einer Forderung schon/)).toBeTruthy()
  expect(within(dialog).queryByText('In diesem Objekt ist keine Miete erfasst')).toBeNull()
})

test('Stand ohne Mietzahlung im Objekt: Grund und Weg zum Häkchen am Objekt; der Auszug zeigt den Hinweis nicht', async () => {
  statement = { ...view(), statement: { ...view().statement, recording: { ...view().statement.recording, rentRecorded: false } } }
  let went = 0
  render(<UIProvider><RentLetterDrawer tenancy={TENANCY} year={YEAR} property={PROPERTY} landlord={LANDLORD} qrDefault={false} claims={[]} start="standing" onRentElsewhere={() => { went++ }} onClose={() => {}} /></UIProvider>)
  const dialog = await ready()
  expect(within(dialog).getByText('In diesem Objekt ist keine Miete erfasst')).toBeTruthy()
  expect(within(dialog).getByRole('region', { name: 'Vorschau' }).textContent).not.toContain('Rückstand aus fälligen')
  fireEvent.click(within(dialog).getByRole('button', { name: /Am Objekt einstellen/ }))
  expect(went).toBe(1)
  fireEvent.change(within(dialog).getByLabelText('Was drucken?'), { target: { value: 'statement' } })
  expect(within(dialog).queryByText('In diesem Objekt ist keine Miete erfasst')).toBeNull()
})

test('#1297: Fehlt Kaltmiete, sagt es das Fenster vor dem Druck; der Brief sagt nichts davon', async () => {
  for (const [possiblyMoreCents, text] of [[720000, 'Es können etwa 7.200,00 € mehr offen sein, weil für 2024 keine Kaltmiete eingetragen ist.'], [0, 'Für 2024 ist keine Kaltmiete eingetragen. Der Betrag im Brief ist deshalb unsicher.']] as const) {
    statement = { ...view(), reminder: { ...view().reminder, rentGap: { from: '2024-01', to: '2024-12', possiblyMoreCents } } }
    open()
    fireEvent.click(within(await ready()).getByRole('button', { name: 'Drucken' }))
    expect(flat(document.body.textContent).replace(/\u00a0/g, ' ')).toContain(text)
    expect(sheet().textContent).not.toMatch(/Kaltmiete eingetragen|mehr offen/)
    cleanup()
  }
})

test('#1297: Das Fenster „Stand heute“ warnt ebenso; das Blatt sagt nichts davon, ohne Lücke steht nichts da', async () => {
  statement = { ...view(), reminder: { ...view().reminder, rentGap: { from: '2024-01', to: '2024-12', possiblyMoreCents: 720000 } } }
  open('standing')
  const dialog = await ready()
  expect(flat(dialog.textContent).replace(/\u00a0/g, ' ')).toMatch(/Es können etwa 7\.200,00 € mehr offen sein.* Das Blatt nennt nur den Rückstand laut Mietkonto\./)
  expect(within(dialog).getByRole('region', { name: 'Vorschau' }).textContent).not.toContain('mehr offen')
  cleanup()
  statement = view()
  open('standing')
  expect(within(await ready()).queryByText('Der Rückstand ist unsicher')).toBeNull()
})
