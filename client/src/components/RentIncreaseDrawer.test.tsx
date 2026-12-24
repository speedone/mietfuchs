// @vitest-environment jsdom
// Das Seitenfenster „Mieterhöhung“ (#191): Auswahlfelder zeigen den vorbelegten Wert, die Rechnung geht mit genau diesem
// Wert an den Server, der Zustand steht als Wort da (PR 2). PR 3: Eingaben des Schreibens mit Auswahlfeldern, Entwurf mit
// der Marke des Plans, Liste der Verlangen mit Rückfrage vor jeder Antwort.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import RentIncreaseDrawer from './RentIncreaseDrawer'
import { UIProvider } from './feedback'
import { fixedToday } from '../testing/fixedToday'
import type { Equipment } from '../../../shared/types.ts'
import type { Property, RentComparableCandidate, RentComparableOffer, RentComparableUse, RentIncreaseBasis, RentIncreasePlan, RentIncreaseView, Settings, Tenancy, Unit } from '../types'

// Die Testdaten nennen feste Jahre (#1257).
fixedToday('2026-12-05')

const TENANCY: Tenancy = {
  id: 't1', unitId: 'u1', tenantName: 'Erika Mustermann', persons: 1, personHistory: [], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }], rentKind: 'free', rentIncreaseExcluded: false,
}
const UNIT: Unit = { id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }
const PROPERTY = { id: 'p1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, rentCapReduced: true } satisfies Property
const PLAN: RentIncreasePlan = {
  kind: 'comparison', state: 'notYet', reasons: ['Am 20.11.2026 ist es noch zu früh.'], warnings: [], needs: [], currentCents: 50000, currentSince: '2020-01-01',
  receivedOn: '2026-11-20', today: '2026-11-20', capBaseDay: null, earliestReceivedOn: '2026-12-02', effectiveFrom: '2027-03', earliestEffectiveFrom: '2027-03', consent: null, cap: null,
  comparison: null, index: null, maxCents: null, newCents: null, steps: [], staggered: null, legalValues: [], refusals: [],
}

let sent: { url: string; method: string; body: Record<string, unknown> }[]
let reply: (body: Record<string, unknown>) => RentIncreasePlan
let increases: RentIncreaseView[]
// Ob die Gestaltung ein Briefpapier nennt (GET /api/letter-design).
let paper: boolean
// Die Wohnungen des eigenen Bestands (GET …/rent-increase/comparables, #793).
let comparables: RentComparableOffer
let comparablesFail: boolean
// Wo die Wohnung in offenen Verlangen als Vergleichswohnung dient (GET …/rent-increase/comparable-uses, #1041).
let uses: RentComparableUse[]
// Die Ausstattung des Objekts (GET /api/equipment, #801).
let equipment: Equipment[]
// Die Vorlagen der freien Texte je Art (GET /api/rent-letter-texts/:kind, #793); `rentTextsFail` lässt das Laden scheitern,
// `rentTextsHeld` hält die Antwort bis zum Aufruf von `releaseRentTexts`.
type RentTextsMock = { installation: Record<string, string>; property: Record<string, string> }
let rentTexts: Record<'comparison' | 'index', RentTextsMock>
let rentTextsFail: boolean
let rentTextsHeld: Promise<void> | null
let releaseRentTexts: () => void
const candidate = (unitId: string, over: Partial<RentComparableCandidate> = {}): RentComparableCandidate => ({
  unitId, propertyName: 'Haus', sameProperty: true, unitName: `Wohnung ${unitId}`, address: 'Gartenweg 1, 12345 Musterstadt',
  location: '1. OG', areaM2: 61.5, centsPerM2: 1200, rentSince: '2022-03', equipment: '', increaseOpen: false, ...over,
})
beforeEach(() => {
  sent = []
  comparables = { candidates: [], skipped: [] }
  comparablesFail = false
  uses = []
  equipment = []
  rentTexts = { comparison: { installation: {}, property: {} }, index: { installation: {}, property: {} } }
  rentTextsFail = false
  rentTextsHeld = null
  releaseRentTexts = () => {}
  increases = []
  paper = false
  // Ein Browser, der Ränder je Druckseite kann (Chromium, Firefox); jsdom kennt die Eigenschaft nicht.
  vi.stubGlobal('CSS', { supports: () => true })
  reply = () => PLAN
  vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
    // Die Aufrufe nennen das gewählte Objekt (#692, Wächter in objektBeimAendern.test.tsx); verglichen wird der Pfad.
    const url = address.split('?')[0] ?? address
    const method = init?.method ?? 'GET'
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    sent.push({ url, method, body })
    const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } })
    if (url.endsWith('/rent-increases') && method === 'GET') return json(increases)
    if (url.endsWith('/rent-increase/plan')) return json({ ...reply(body), token: 'marke-1' })
    if (url.endsWith('/rent-increase/comparable-uses')) return json(uses)
    if (url.endsWith('/rent-increase/comparables')) {
      return comparablesFail ? new Response(JSON.stringify({ error: 'Die Datenbank ist gerade gesperrt.' }), { status: 500, headers: { 'content-type': 'application/json' } }) : json(comparables)
    }
    if (url === '/api/equipment') return json(equipment)
    const textsKind = /^\/api\/rent-letter-texts\/(comparison|index)$/.exec(url)?.[1]
    if ((textsKind === 'comparison' || textsKind === 'index') && method === 'GET') {
      if (rentTextsHeld) await rentTextsHeld
      if (rentTextsFail) return new Response(JSON.stringify({ error: 'Die Datenbank ist gerade gesperrt.' }), { status: 500, headers: { 'content-type': 'application/json' } })
      return json({ defaults: { subject: '{Art}', salutation: '{Anrede}', intro: '', closing: '', greeting: 'Mit freundlichen Grüßen' }, ...rentTexts[textsKind] })
    }
    if (url.startsWith('/api/letter-design')) return json({ installation: { logo: null, paper: paper ? { file: 'paper-0123456789abcdef.pdf', type: 'pdf' } : null, paperNext: 'same', paperNextFile: null, margins: { top: 45, right: 20, bottom: 30, left: 25 } }, property: null })
    return json({ ok: true })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const missing = (): never => { throw new Error('Knopf fehlt') }
const plans = () => sent.filter((x) => x.url.endsWith('/rent-increase/plan'))

const open = (tenancy: Tenancy = TENANCY, property: Property | null = PROPERTY, settings: Pick<Settings, 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'landlordAddress' | 'landlordContact'> | null = null) =>
  render(<UIProvider><RentIncreaseDrawer tenancy={tenancy} unit={UNIT} property={property} settings={settings} onClose={() => {}} /></UIProvider>)

test('Mieterhöhung: Auswahlfelder zeigen den vorbelegten Wert, und genau der geht an den Server', async () => {
  open()
  const kind = screen.getByLabelText('Art der Erhöhung') as HTMLSelectElement
  expect(kind.value).toBe('comparison')
  expect(kind.selectedOptions[0]?.textContent).toMatch(/Vergleichsmiete/)
  const cap = screen.getByLabelText(/Verordnung zur/) as HTMLSelectElement
  expect(cap.value).toBe('yes')
  expect(cap.selectedOptions[0]?.textContent).toMatch(/^Ja/)
  await waitFor(() => expect(plans().length).toBe(1))
  expect(plans()[0]?.method).toBe('POST')
  expect(plans()[0]?.body).toMatchObject({ kind: 'comparison', rentCap: 'yes', areaM2: 60 })
  expect(await screen.findByText('Noch nicht möglich')).toBeTruthy()
  expect(screen.getByText('Am 20.11.2026 ist es noch zu früh.')).toBeTruthy()
  // „Noch nicht möglich“ ohne neue Miete: kein Schreiben.
  expect(screen.queryByRole('button', { name: /Schreiben als Entwurf anlegen/ })).toBeNull()
})

test('Mieterhöhung: bei Indexmiete ist die Art vorbelegt, ohne Angabe am Objekt „weiß nicht“; ein Wechsel rechnet neu', async () => {
  open({ ...TENANCY, rentKind: 'index' }, null)
  expect((screen.getByLabelText('Art der Erhöhung') as HTMLSelectElement).value).toBe('index')
  await waitFor(() => expect(plans().length).toBe(1))
  expect(plans()[0]?.body).toMatchObject({ kind: 'index' })
  fireEvent.change(screen.getByLabelText('Art der Erhöhung'), { target: { value: 'comparison' } })
  const cap = await screen.findByLabelText(/Verordnung zur/) as HTMLSelectElement
  expect(cap.value).toBe('unknown')
  await waitFor(() => expect(plans().length).toBe(2))
  expect(plans()[1]?.body).toMatchObject({ kind: 'comparison', rentCap: 'unknown' })
})

const POSSIBLE: RentIncreasePlan = {
  ...PLAN, state: 'possible', reasons: [], earliestReceivedOn: '2026-11-20', effectiveFrom: '2027-02', newCents: 60000, maxCents: 60000,
  consent: { consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitFrom: '2027-02-02', suitEnd: '2027-04-30' },
  comparison: { centsPerM2: 1000, areaM2: 60, rentCents: 60000, operatingCostsCents: null, limitCents: 60000 },
}
const BASIS: RentIncreaseBasis = {
  version: 1, letterDate: '2026-11-20', request: { kind: 'comparison' }, plan: POSSIBLE,
  letter: { justification: 'expert', survey: null, expert: { name: 'Dipl.-Ing. Muster', date: '2026-10-01' }, database: null, comparables: [], qualifiedSurvey: 'no', qualified: null, recipientName: 'Erika Mustermann', severalLandlords: false, allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: '' },
  rentCap: { answer: 'yes', answeredOn: '2026-11-20' },
  sender: { name: 'Max Vermieter', address: 'Ahornstraße 3, 12345 Musterstadt', contact: '', returnLine: 'Max Vermieter · Ahornstraße 3, 12345 Musterstadt', footer: '' },
  recipient: ['Erika Mustermann', 'Lindenweg 12', '12345 Musterstadt'], salutation: 'Guten Tag Erika Mustermann,',
  premises: { propertyName: 'Haus', address: 'Lindenweg 12, 12345 Musterstadt', unitName: 'EG', areaM2: 60 }, inclusive: false,
  prepayments: { operatingCents: 15000, heatingCents: 0, flatRateCents: 0 }, sentPlan: null,
}
const SENT: RentIncreaseView = {
  id: 'r1', tenancyId: 't1', kind: 'comparison', createdOn: '2026-11-20', receivedOn: '2026-11-20', effectiveFrom: '2027-02', fromCents: 50000, toCents: 60000,
  basis: BASIS, status: 'sent', agreedCents: null, decidedOn: null, token: 'marke-r1',
}

test('Mieterhöhung, Schreiben: Auswahlfelder zeigen den Wert, „Bitte wählen“ beim qualifizierten Mietspiegel; Entwurf mit der Marke des Plans', async () => {
  reply = () => POSSIBLE
  open()
  const justification = await screen.findByLabelText('Begründungsmittel') as HTMLSelectElement
  expect(justification.value).toBe('survey')
  expect(justification.selectedOptions[0]?.textContent).toBe('Mietspiegel')
  const qualified = screen.getByLabelText(/qualifizierten Mietspiegel/) as HTMLSelectElement
  expect(qualified.value).toBe('')
  expect(qualified.selectedOptions[0]?.textContent).toBe('Bitte wählen')
  expect((screen.getByLabelText('Empfänger') as HTMLInputElement).value).toBe('Erika Mustermann')
  // Unvollständig: Meldungen, nichts gesendet.
  fireEvent.click(screen.getByRole('button', { name: 'Schreiben als Entwurf anlegen' }))
  await waitFor(() => expect(screen.getAllByText(/qualifizierten Mietspiegel gibt/).length).toBeGreaterThan(0))
  expect(sent.some((x) => x.url.endsWith('/rent-increases') && x.method === 'POST')).toBe(false)
  fireEvent.change(justification, { target: { value: 'expert' } })
  fireEvent.change(qualified, { target: { value: 'no' } })
  expect(qualified.value).toBe('no')
  fireEvent.change(screen.getByLabelText(/Sachverständiger/), { target: { value: 'Dipl.-Ing. Muster' } })
  fireEvent.change(screen.getByLabelText('Datum des Gutachtens'), { target: { value: '2026-10-01' } })
  fireEvent.click(screen.getByLabelText(/Mehrere Vermieter/))
  fireEvent.click(screen.getByLabelText(/alle Vermieter laut Mietvertrag/))
  fireEvent.click(screen.getByLabelText(/alle Mieter laut Mietvertrag/))
  await waitFor(() => expect(plans().length).toBeGreaterThan(0))
  fireEvent.click(screen.getByRole('button', { name: 'Schreiben als Entwurf anlegen' }))
  await waitFor(() => expect(sent.some((x) => x.url === '/api/tenancies/t1/rent-increases' && x.method === 'POST')).toBe(true))
  const post = sent.find((x) => x.url === '/api/tenancies/t1/rent-increases' && x.method === 'POST')
  expect(post?.body).toMatchObject({ token: 'marke-1', request: { kind: 'comparison', rentCap: 'yes' }, letter: { justification: 'expert', qualifiedSurvey: 'no', expert: { name: 'Dipl.-Ing. Muster', date: '2026-10-01' }, recipientName: 'Erika Mustermann', severalLandlords: true } })
})

test('Mieterhöhung, Liste: Schreiben aus der Grundlage, Zustimmung erst nach Rückfrage mit dem Satz zum Schweigen', async () => {
  increases = [SENT]
  open()
  expect(await screen.findByText('Versandt')).toBeTruthy()
  expect(screen.getByText(/Zustimmungsfrist bis 01\.02\.2027/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Schreiben ansehen' }))
  expect(screen.getByText(/Gutachten des öffentlich bestellten und vereidigten Sachverständigen Dipl\.-Ing\. Muster/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Zugestimmt …' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/Schweigen ist keine Zustimmung/)
  fireEvent.click(screen.getByRole('button', { name: 'Eintragen' }))
  await waitFor(() => expect(sent.some((x) => x.url === '/api/rent-increases/r1/status')).toBe(true))
  expect(sent.find((x) => x.url === '/api/rent-increases/r1/status')?.body).toMatchObject({ status: 'agreed', token: 'marke-r1', agreedCents: null })
})

test('Mieterhöhung: „bisher“ ist die heute geltende Stufe, nicht eine künftige (Durchsicht S4)', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T12:00:00Z'))
  try {
    open({ ...TENANCY, rentKind: 'staggered', baseRents: [{ from: '2020-01', monthlyCents: 50000 }, { from: '2027-01', monthlyCents: 55000, reason: 'staggered' }] })
    await screen.findByText('Noch nicht möglich')
    expect(screen.getByText(/bisher/).textContent).toMatch(/bisher 500,00\s€ ab Januar 2020/)
  } finally {
    vi.useRealTimers()
  }
})

test('Mieterhöhung: das Feld „Miete am …“ nennt den Stichtag und schickt ihn mit (Durchsicht K1)', async () => {
  reply = (body) => ({ ...PLAN, state: 'incomplete', needs: ['rentAtCapDate'], capBaseDay: body.effectiveFrom === '2027-05' ? '2024-05-01' : '2024-02-01' })
  open()
  const field = await screen.findByLabelText('Miete am 01.02.2024 €')
  fireEvent.change(field, { target: { value: '480' } })
  await waitFor(() => expect(plans().at(-1)?.body).toMatchObject({ rentAtCapDateCents: 48000, rentAtCapDateOn: '2024-02-01' }))
  // Ein anderer Monat verschiebt den Stichtag; die Eingabe trägt weiter ihren Tag, das Feld nennt den neuen.
  const month = screen.getByRole('textbox', { name: 'Wirksam ab' })
  fireEvent.change(month, { target: { value: '5.2027' } })
  fireEvent.blur(month)
  await waitFor(() => expect(plans().at(-1)?.body).toMatchObject({ effectiveFrom: '2027-05', rentAtCapDateOn: '2024-02-01' }))
  expect(await screen.findByLabelText('Miete am 01.05.2024 €')).toBeTruthy()
})


test('Mieterhöhung: fällt das Ende der Zustimmungsfrist auf ein Wochenende oder einen Feiertag, steht das verlängerte Datum dabei (Durchsicht K4)', async () => {
  reply = () => ({ ...PLAN, consent: { consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitFrom: '2027-02-02', suitEnd: '2027-04-30' } })
  open()
  const term = await screen.findByText(/bis 31\.01\.2027/)
  expect(term.textContent).toMatch(/nach § 193 BGB bis 01\.02\.2027/)
  expect(term.textContent).toMatch(/Wochenende oder Feiertag/)
  cleanup()
  reply = () => ({ ...PLAN, consent: { consentEnd: '2026-12-31', consentEndOnWorkday: '2026-12-31', suitFrom: '2027-01-01', suitEnd: '2027-03-31' } })
  open()
  expect((await screen.findByText(/bis 31\.12\.2026/)).textContent).not.toMatch(/§ 193/)
})

test('Mieterhöhung (#1178): nach Ablehnung oder Teilzustimmung steht die Klagefrist am Verlangen; die Rechnung oben gilt für ein neues', async () => {
  const at = (day: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${day}T10:00:00Z`) })
  try {
    at('2026-12-01')
    reply = () => ({ ...POSSIBLE, receivedOn: '2026-12-02' })
    increases = [{ ...SENT, status: 'refused' }]
    open()
    const card = within(await screen.findByRole('article', { name: /^Verlangen ab/ }))
    expect(card.getByText('Zustimmungsfrist bis 01.02.2027, Klage ab 02.02.2027 bis 30.04.2027')).toBeTruthy()
    expect(card.queryByText(/Stimmt der Mieter später ganz zu/)).toBeNull()
    expect((await screen.findByText(/Klage ab 02\.02\.2027 bis 30\.04\.2027$/, { selector: 'dd' })).textContent).toMatch(/^neues Verlangen, Zugang am 02\.12\.2026: bis 31\.01\.2027/)
    cleanup()
    at('2027-03-01')
    increases = [{ ...SENT, status: 'partial', agreedCents: 55000 }]
    open()
    expect(await screen.findByText('Klage ab 02.02.2027 bis 30.04.2027')).toBeTruthy()
    expect(screen.getByText(/Stimmt der Mieter später ganz zu/).textContent).toMatch(/„Eingetragene Antwort löschen …“.*„Zugestimmt …“/)
    cleanup()
    at('2027-05-01')
    open()
    expect(await screen.findByText('Klagefrist am 30.04.2027 abgelaufen')).toBeTruthy()
  } finally {
    vi.useRealTimers()
  }
})

const DRAFT: RentIncreaseView = { ...SENT, id: 'r2', status: 'draft', receivedOn: null, token: 'marke-r2' }

test('Mieterhöhung, Entwurf zu früh: Karte und Rückfrage vor dem Druck sagen „Nicht vor dem … zugehen lassen“ (Durchsicht S1)', async () => {
  increases = [{ ...DRAFT, basis: { ...BASIS, plan: { ...POSSIBLE, state: 'notYet', receivedOn: '2026-12-02', earliestReceivedOn: '2026-12-02' } } }]
  open()
  expect(await screen.findByText(/Nicht vor dem 02\.12\.2026 zugehen lassen/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Drucken' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/Nicht vor dem 02\.12\.2026 zugehen lassen/)
})

test('Mieterhöhung, Liste: tatsächlicher Zugang getrennt vom Zugang, mit dem das Schreiben rechnet (Durchsicht M1)', async () => {
  increases = [{ ...SENT, receivedOn: '2026-11-25', basis: { ...BASIS, sentPlan: { ...POSSIBLE, receivedOn: '2026-11-25' } } }]
  open()
  expect(await screen.findByText(/Zugang am 25\.11\.2026/)).toBeTruthy()
  expect(screen.getByText(/Das Schreiben rechnet mit dem Zugang am 20\.11\.2026/)).toBeTruthy()
})

test('Mieterhöhung, Liste: eine Grundlage aus einer anderen Fassung zeigt einen Satz statt des Schreibens (Durchsicht K1)', async () => {
  increases = [{ ...SENT, basis: { version: 2 } as unknown as RentIncreaseBasis }]
  open()
  expect(await screen.findByText(/Dieses Schreiben stammt aus einer anderen Fassung von Mietfuchs/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Drucken' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Schreiben ansehen' })).toBeNull()
})

test('Mieterhöhung, Liste: weicht der heutige Absender vom eingefrorenen ab, steht ein Hinweis dabei (Durchsicht K2)', async () => {
  increases = [SENT]
  open(TENANCY, PROPERTY, { landlordName: 'Erika Vermieterin', iban: '', paymentDeadlineDays: 14, landlordAddress: 'Ahornstraße 3, 12345 Musterstadt', landlordContact: '' })
  expect(await screen.findByText(/„Max Vermieter“.*„Erika Vermieterin“/)).toBeTruthy()
})

test('Mieterhöhung: ein offener Entwurf steht als Hinweis oben, denn solange erinnert das Cockpit nicht (Durchsicht K7)', async () => {
  increases = [{ ...SENT, id: 'r2', status: 'draft', receivedOn: null, createdOn: '2026-11-18' }]
  open()
  expect(await screen.findByText(/Ein Entwurf vom 18\.11\.2026 ist noch offen; solange erinnert das Cockpit nicht an eine mögliche Mieterhöhung\./)).toBeTruthy()
  cleanup()
  increases = [SENT]
  open()
  await screen.findByText('Versandt')
  expect(screen.queryByText(/ist noch offen; solange erinnert/)).toBeNull()
})

// Füllt die Eingaben des Schreibens so aus, dass der Entwurf angelegt werden kann (Gutachten, kein qualifizierter Mietspiegel).
async function fillLetter() {
  fireEvent.change(await screen.findByLabelText('Begründungsmittel'), { target: { value: 'expert' } })
  fireEvent.change(screen.getByLabelText(/qualifizierten Mietspiegel/), { target: { value: 'no' } })
  fireEvent.change(screen.getByLabelText(/Sachverständiger/), { target: { value: 'Dipl.-Ing. Muster' } })
  fireEvent.change(screen.getByLabelText('Datum des Gutachtens'), { target: { value: '2026-10-01' } })
  const head = screen.getByLabelText(/alle Vermieter laut Mietvertrag/) as HTMLInputElement
  if (!head.disabled) fireEvent.click(head)
  fireEvent.click(screen.getByLabelText(/alle Mieter laut Mietvertrag/))
}
const drafts = () => sent.filter((x) => x.url === '/api/tenancies/t1/rent-increases' && x.method === 'POST')

test('Mieterhöhung: nach dem Anlegen des Entwurfs fragt „Schließen“ nicht „Änderungen verwerfen?“, nach einer weiteren Eingabe wieder', async () => {
  reply = () => POSSIBLE
  const onClose = vi.fn()
  render(<UIProvider><RentIncreaseDrawer tenancy={TENANCY} unit={UNIT} property={PROPERTY} onClose={onClose} /></UIProvider>)
  await fillLetter()
  // Ungespeichert: Schließen fragt.
  fireEvent.click(screen.getAllByRole('button', { name: 'Schließen' })[0] ?? missing())
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Abbrechen' }))
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Schreiben als Entwurf anlegen' }))
  await waitFor(() => expect(drafts().length).toBe(1))
  await screen.findByText('Schreiben als Entwurf angelegt.')
  // Gespeichert: Die Eingaben stehen noch im Fenster, sind aber im Entwurf; Schließen fragt nicht.
  fireEvent.click(screen.getAllByRole('button', { name: 'Schließen' })[0] ?? missing())
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  // Eine Eingabe danach ist wieder ungespeichert.
  // (nach dem Anlegen rechnet das Fenster neu, die Eingaben des Schreibens stehen kurz darauf wieder da)
  fireEvent.change(await screen.findByLabelText(/Sachverständiger/), { target: { value: 'Dr. Anders' } })
  fireEvent.click(screen.getAllByRole('button', { name: 'Schließen' })[0] ?? missing())
  expect((await screen.findByRole('alertdialog')).textContent).toMatch(/Änderungen verwerfen/)
  expect(onClose).toHaveBeenCalledTimes(1)
})

const NAMELESS = { landlordName: '', iban: '', paymentDeadlineDays: 14, landlordAddress: '', landlordContact: '' }

test('Mieterhöhung, Schreiben: ohne Namen des Vermieters eine Warnung mit beiden Auswegen, der Briefkopf bleibt unbestätigt, der Entwurf entsteht', async () => {
  reply = () => POSSIBLE
  open(TENANCY, PROPERTY, NAMELESS)
  await fillLetter()
  const warning = await screen.findByText(/Es ist kein Name des Vermieters eingetragen: Im Briefkopf/)
  expect(warning.textContent).toMatch(/§ 126b BGB/)
  expect(warning.textContent).toMatch(/„Name des Vermieters“/)
  expect(warning.textContent).toMatch(/von Hand/)
  expect(warning.closest('.notice-item')?.textContent).toMatch(/Warnung/)
  const head = screen.getByLabelText(/alle Vermieter laut Mietvertrag/) as HTMLInputElement
  expect(head.disabled).toBe(true)
  expect(head.checked).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Schreiben als Entwurf anlegen' }))
  await waitFor(() => expect(drafts().length).toBe(1))
  expect(drafts()[0]?.body).toMatchObject({ letter: { allLandlordsNamed: false, allTenantsNamed: true } })
})

test('Mieterhöhung, Versand: bei einem Schreiben ohne Namen des Vermieters nennt die Rückfrage den Mangel, sonst nicht', async () => {
  increases = [{ ...DRAFT, basis: { ...BASIS, sender: { ...BASIS.sender, name: '' } } }]
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Als versendet markieren …' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/nennt keinen Namen des Vermieters/)
  expect(dialog.textContent).toMatch(/von Hand/)
  expect(dialog.textContent).toMatch(/§ 126b BGB/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Als versendet markieren' }))
  await waitFor(() => expect(sent.some((x) => x.url === '/api/rent-increases/r2/send')).toBe(true))
  cleanup()
  increases = [DRAFT]
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Als versendet markieren …' }))
  expect((await screen.findByRole('alertdialog')).textContent).not.toMatch(/Namen des Vermieters/)
})

test('Mieterhöhung: nach „Entwurf löschen“ gelten die Eingaben wieder als ungespeichert, „Schließen“ fragt', async () => {
  reply = () => POSSIBLE
  const onClose = vi.fn()
  render(<UIProvider><RentIncreaseDrawer tenancy={TENANCY} unit={UNIT} property={PROPERTY} onClose={onClose} /></UIProvider>)
  await fillLetter()
  // Nach dem Anlegen kennt der Server den Entwurf; gelöscht wird er über seine Karte.
  increases = [DRAFT]
  fireEvent.click(screen.getByRole('button', { name: 'Schreiben als Entwurf anlegen' }))
  await waitFor(() => expect(drafts().length).toBe(1))
  await screen.findByText('Schreiben als Entwurf angelegt.')
  fireEvent.click(await screen.findByRole('button', { name: 'Entwurf löschen …' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
  await screen.findByText('Entwurf gelöscht.')
  fireEvent.click(screen.getAllByRole('button', { name: 'Schließen' })[0] ?? missing())
  expect((await screen.findByRole('alertdialog')).textContent).toMatch(/Änderungen verwerfen/)
  expect(onClose).not.toHaveBeenCalled()
})

test('Mieterhöhung: die Meldung nach einer Antwort kommt erst, wenn die Seite neu geladen hat', async () => {
  increases = [SENT]
  let loaded: () => void = () => {}
  const onChanged = vi.fn(() => new Promise<void>((resolve) => { loaded = resolve }))
  render(<UIProvider><RentIncreaseDrawer tenancy={TENANCY} unit={UNIT} property={PROPERTY} onClose={() => {}} onChanged={onChanged} /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Zugestimmt …' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Eintragen' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(screen.queryByText('Zugestimmt: gespeichert.')).toBeNull()
  // Solange gilt das Fenster als beschäftigt: Schließen geht nicht.
  expect((screen.getAllByRole('button', { name: 'Schließen' })[0] as HTMLButtonElement).disabled).toBe(true)
  loaded()
  expect(await screen.findByText('Zugestimmt: gespeichert.')).toBeTruthy()
})

test('Mieterhöhung, Schreiben: mit Briefpapier ohne Namen nur eine Warnung, der Entwurf entsteht; am Objekt eingetragen gilt der Name', async () => {
  reply = () => POSSIBLE
  paper = true
  open(TENANCY, PROPERTY, NAMELESS)
  expect(await screen.findByText(/nur, wenn Ihr Briefpapier ihn trägt/)).toBeTruthy()
  expect(screen.queryByText(/Es ist kein Name des Vermieters eingetragen: Im Briefkopf/)).toBeNull()
  await fillLetter()
  fireEvent.click(screen.getByRole('button', { name: 'Schreiben als Entwurf anlegen' }))
  await waitFor(() => expect(drafts().length).toBe(1))
  cleanup()
  sent = []
  paper = false
  open(TENANCY, { ...PROPERTY, landlordName: 'Erika Eigentümerin' }, NAMELESS)
  await fillLetter()
  expect(screen.queryByText(/Es ist kein Name des Vermieters eingetragen: Im Briefkopf/)).toBeNull()
})

test('Mieterhöhung: kann der Browser kein Briefpapier je Druckseite, sagt das Fenster es, und ohne Namen warnt es wie ohne Briefpapier', async () => {
  // jsdom kennt `box-decoration-break: clone` nicht (wie Safari): Das Schreiben druckt dann ohne Briefpapier.
  vi.stubGlobal('CSS', { supports: () => false })
  reply = () => POSSIBLE
  paper = true
  increases = [DRAFT]
  open(TENANCY, PROPERTY, NAMELESS)
  expect(await screen.findByText('Briefpapier druckt dieser Browser nicht')).toBeTruthy()
  // #735: und der Weg, die Kopf- und Fußzeilen von Safari abzuschalten
  expect(screen.getByText(/setzt Safari selbst dazu/)).toBeTruthy()
  expect(await screen.findByText(/Es ist kein Name des Vermieters eingetragen: Im Briefkopf/)).toBeTruthy()
  cleanup()
  paper = false
  open(TENANCY, PROPERTY, NAMELESS)
  await screen.findByText('Entwurf')
  expect(screen.queryByText('Briefpapier druckt dieser Browser nicht')).toBeNull()
})

test('Mieterhöhung, Liste: ein Entwurf ohne Namen des Vermieters trägt den Hinweis, versandt nicht mehr', async () => {
  increases = [{ ...DRAFT, basis: { ...BASIS, sender: { ...BASIS.sender, name: '' } } }]
  open()
  expect(await screen.findByText(/Dieses Schreiben nennt keinen Namen des Vermieters/)).toBeTruthy()
  cleanup()
  increases = [DRAFT]
  open()
  await screen.findByText('Entwurf')
  expect(screen.queryByText(/Dieses Schreiben nennt keinen Namen des Vermieters/)).toBeNull()
})

test('Mieterhöhung: nach Versand und Antwort meldet das Fenster der Seite, dass sich die Staffel geändert haben kann; beim Löschen nicht', async () => {
  increases = [DRAFT]
  const onChanged = vi.fn()
  render(<UIProvider><RentIncreaseDrawer tenancy={TENANCY} unit={UNIT} property={PROPERTY} onClose={() => {}} onChanged={onChanged} /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Entwurf löschen …' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(sent.some((x) => x.method === 'DELETE')).toBe(true))
  await screen.findByText('Entwurf gelöscht.')
  expect(onChanged).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Als versendet markieren …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Als versendet markieren' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
})

test('Mieterhöhung: fehlt die Art der Miete, führt „Hier beheben“ ins Mietverhältnis und nimmt die Eingaben mit, ohne zu fragen (#793)', async () => {
  const onEditTenancy = vi.fn()
  const { rentKind: _none, ...noKind } = TENANCY
  render(<UIProvider><RentIncreaseDrawer tenancy={noKind} unit={UNIT} property={PROPERTY} onClose={() => {}} onEditTenancy={onEditTenancy} /></UIProvider>)
  expect(screen.getByText('Art der Miete fehlt')).toBeTruthy()
  fireEvent.change(screen.getByLabelText(/Vergleichsmiete/), { target: { value: '9,50' } })
  fireEvent.click(screen.getByRole('button', { name: 'Hier beheben → Mietverhältnis' }))
  await waitFor(() => expect(onEditTenancy).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  const [kept, field] = onEditTenancy.mock.calls[0] ?? []
  expect(field).toBe('rentKind')
  expect(kept).toMatchObject({ value: { comparison: '9,50' }, letter: { recipientName: 'Erika Mustermann' } })
  cleanup()
  open()
  expect(screen.queryByText('Art der Miete fehlt')).toBeNull()
})

test('Mieterhöhung: fehlt nur die Antwort zum Ausschluss, führt „Hier beheben“ an diese Frage (#793)', async () => {
  const onEditTenancy = vi.fn()
  const { rentIncreaseExcluded: _none, ...noAnswer } = TENANCY
  render(<UIProvider><RentIncreaseDrawer tenancy={noAnswer} unit={UNIT} property={PROPERTY} onClose={() => {}} onEditTenancy={onEditTenancy} /></UIProvider>)
  expect(screen.getByText('Angabe zum Ausschluss fehlt')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Hier beheben → Mietverhältnis' }))
  await waitFor(() => expect(onEditTenancy).toHaveBeenCalledTimes(1))
  expect(onEditTenancy.mock.calls[0]?.[1]).toBe('exclusion')
})

test('Mieterhöhung: zurück aus dem Mietverhältnis stehen die mitgenommenen Eingaben wieder da und gelten als ungespeichert (#793)', async () => {
  reply = () => ({ ...PLAN, state: 'incomplete', needs: ['rentKind', 'comparisonRent'] })
  // Die Seite reicht beim erneuten Öffnen hinein, was das Fenster beim Sprung übergab.
  let kept: unknown = null
  const { rentKind: _none, ...noKind } = TENANCY
  const second = render(<UIProvider><RentIncreaseDrawer tenancy={noKind} unit={UNIT} property={PROPERTY} onClose={() => {}} onEditTenancy={(k) => { kept = k }} /></UIProvider>)
  fireEvent.change(screen.getByLabelText(/Vergleichsmiete/), { target: { value: '9,50' } })
  fireEvent.change(await screen.findByLabelText('Begründungsmittel'), { target: { value: 'expert' } })
  fireEvent.change(screen.getByLabelText(/Sachverständiger/), { target: { value: 'Dipl.-Ing. Muster' } })
  fireEvent.click(screen.getByRole('button', { name: 'Hier beheben → Mietverhältnis' }))
  await waitFor(() => expect(kept).not.toBeNull())
  second.unmount()
  const onClose = vi.fn()
  render(<UIProvider><RentIncreaseDrawer tenancy={TENANCY} unit={UNIT} property={PROPERTY} onClose={onClose} initial={kept as never} /></UIProvider>)
  expect((screen.getByLabelText(/Vergleichsmiete/) as HTMLInputElement).value).toBe('9,50')
  const justification = await screen.findByLabelText('Begründungsmittel') as HTMLSelectElement
  expect(justification.value).toBe('expert')
  expect(justification.selectedOptions[0]?.textContent).toBe('Gutachten eines Sachverständigen')
  expect((screen.getByLabelText(/Sachverständiger/) as HTMLInputElement).value).toBe('Dipl.-Ing. Muster')
  // Ungespeichert: Schließen fragt.
  fireEvent.click(screen.getAllByRole('button', { name: 'Schließen' })[0] ?? missing())
  expect((await screen.findByRole('alertdialog')).textContent).toMatch(/Änderungen verwerfen/)
  expect(onClose).not.toHaveBeenCalled()
})

test('Mieterhöhung: fehlen nur Angaben, steht „Angaben fehlen“ statt „Nicht möglich“, und das Schreiben lässt sich schon vorbereiten (#793)', async () => {
  reply = () => ({ ...PLAN, state: 'incomplete', needs: ['comparisonRent'], reasons: ['Bitte geben Sie die ortsübliche Vergleichsmiete je m² ein.'], effectiveFrom: '2027-02' })
  open()
  const badge = await screen.findByText('Angaben fehlen')
  expect(badge.getAttribute('data-rent-increase-state')).toBe('incomplete')
  expect(badge.className).not.toMatch(/\bred\b/)
  expect(screen.queryByText('Nicht möglich')).toBeNull()
  // Das Begründungsmittel ist schon wählbar, der Knopf aber gesperrt und nennt den Grund.
  const justification = await screen.findByLabelText('Begründungsmittel') as HTMLSelectElement
  expect(justification.value).toBe('survey')
  const create = screen.getByRole('button', { name: 'Schreiben als Entwurf anlegen' }) as HTMLButtonElement
  expect(create.disabled).toBe(true)
  const reason = document.getElementById(create.getAttribute('aria-describedby') ?? '')
  expect(reason?.textContent).toMatch(/Angaben fehlen/)
  // Eine Sperre zeigt kein Schreiben.
  cleanup()
  reply = () => ({ ...PLAN, state: 'blocked', reasons: ['Der Vertrag schließt Mieterhöhungen aus (§ 557 Abs. 3 BGB).'] })
  open()
  const blocked = await screen.findByText('Nicht möglich')
  expect(blocked.className).toMatch(/\bred\b/)
  expect(screen.queryByLabelText('Begründungsmittel')).toBeNull()
  // Bei der Indexmiete gibt es kein Begründungsmittel; fehlen Angaben, bleibt das Schreiben weg.
  cleanup()
  reply = () => ({ ...PLAN, kind: 'index', state: 'incomplete', needs: ['toIndex'] })
  open({ ...TENANCY, rentKind: 'index' })
  await screen.findByText('Angaben fehlen')
  expect(screen.queryByRole('button', { name: 'Schreiben als Entwurf anlegen' })).toBeNull()
})

test('Mieterhöhung: drei Vergleichswohnungen liefern die Vergleichsmiete, die niedrigste; eine eigene Eingabe bleibt (#793)', async () => {
  reply = () => ({ ...PLAN, state: 'incomplete', needs: ['comparisonRent'] })
  open()
  const justification = await screen.findByLabelText('Begründungsmittel') as HTMLSelectElement
  fireEvent.change(justification, { target: { value: 'comparables' } })
  expect(justification.value).toBe('comparables')
  const perM2 = screen.getAllByLabelText('Miete je m² €')
  expect(perM2).toHaveLength(3)
  fireEvent.change(perM2[0] ?? missing(), { target: { value: '10,20' } })
  fireEvent.change(perM2[1] ?? missing(), { target: { value: '9,80' } })
  const comparison = screen.getByLabelText(/Vergleichsmiete/) as HTMLInputElement
  expect(comparison.value).toBe('')
  fireEvent.change(perM2[2] ?? missing(), { target: { value: '11' } })
  await waitFor(() => expect(comparison.value).toBe('9,80'))
  expect(screen.getByText(/Übernommen aus den drei Vergleichswohnungen/)).toBeTruthy()
  await waitFor(() => expect(plans().at(-1)?.body).toMatchObject({ comparisonCentsPerM2: 980 }))
  // Ändert sich eine Wohnung, folgt der gesetzte Wert.
  fireEvent.change(perM2[1] ?? missing(), { target: { value: '10,05' } })
  await waitFor(() => expect(comparison.value).toBe('10,05'))
  // Beim Neurechnen bleiben die Felder des Schreibens dieselben (kein Fokusverlust beim Tippen).
  await waitFor(() => expect(plans().at(-1)?.body).toMatchObject({ comparisonCentsPerM2: 1005 }))
  expect(screen.getAllByLabelText('Miete je m² €')[1]).toBe(perM2[1])
  // Von Hand geändert: bleibt, auch wenn sich die Wohnungen ändern; der Hinweis geht.
  fireEvent.change(comparison, { target: { value: '10,50' } })
  fireEvent.change(perM2[1] ?? missing(), { target: { value: '9,90' } })
  await waitFor(() => expect(plans().at(-1)?.body).toMatchObject({ comparisonCentsPerM2: 1050 }))
  expect(comparison.value).toBe('10,50')
  expect(screen.queryByText(/Übernommen aus den drei Vergleichswohnungen/)).toBeNull()
})

test('Mieterhöhung: „Versand ungeschehen machen …“ fragt und sendet an die Route mit der Marke (#764)', async () => {
  increases = [SENT]
  open()
  expect(await screen.findByText('Falsch eingetragen?')).toBeTruthy()
  // Der Rechtsakt heißt anders und ist ein Gefahrknopf, die Korrektur der Eingabe nicht (#764).
  expect(screen.getByRole('button', { name: 'Verlangen zurückziehen …' }).className).toContain('danger-ghost')
  expect(screen.getByRole('button', { name: 'Versand ungeschehen machen …' }).className).not.toContain('danger')
  fireEvent.click(await screen.findByRole('button', { name: 'Versand ungeschehen machen …' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/wieder ein Entwurf/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Ungeschehen machen' }))
  await waitFor(() => expect(sent.some((x) => x.url === '/api/rent-increases/r1/undo' && x.method === 'POST')).toBe(true))
  expect(sent.find((x) => x.url.endsWith('/undo'))?.body).toEqual({ token: 'marke-r1' })
  await screen.findByText('Versand ungeschehen gemacht.')
})

test('Mieterhöhung: „Eingetragene Antwort löschen …“ steht nur nach einer Antwort, nicht am Entwurf', async () => {
  increases = [DRAFT]
  open()
  await screen.findByRole('button', { name: 'Als versendet markieren …' })
  expect(screen.queryByRole('button', { name: /Eingetragene Antwort löschen/ })).toBeNull()
  expect(screen.queryByRole('button', { name: /Versand ungeschehen/ })).toBeNull()
  cleanup()
  increases = [{ ...SENT, status: 'refused', decidedOn: '2026-11-25' }]
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Eingetragene Antwort löschen …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Antwort löschen' }))
  await waitFor(() => expect(sent.some((x) => x.url === '/api/rent-increases/r1/undo')).toBe(true))
  await screen.findByText('Eingetragene Antwort gelöscht.')
})

test('Mieterhöhung: lässt sich eine Eingabe nicht lesen oder scheitert die Rechnung, nennt der gesperrte Knopf das, statt ewig „rechnet neu“ (Durchsicht S1)', async () => {
  reply = () => ({ ...PLAN, state: 'incomplete', needs: ['comparisonRent'] })
  open()
  await screen.findByLabelText('Begründungsmittel')
  const create = screen.getByRole('button', { name: 'Schreiben als Entwurf anlegen' })
  const reason = () => document.getElementById(create.getAttribute('aria-describedby') ?? '')?.textContent ?? ''
  fireEvent.change(screen.getByLabelText(/Vergleichsmiete/), { target: { value: 'abc' } })
  await waitFor(() => expect(reason()).toMatch(/„Rechnung“/))
  expect(reason()).not.toMatch(/rechnet die geänderten Angaben neu/)
  // Die Rechnung scheitert: ebenso, und unter „Rechnung“ steht nicht „Mietfuchs rechnet …“.
  reply = () => { throw new Error('Netz weg') }
  fireEvent.change(screen.getByLabelText(/Vergleichsmiete/), { target: { value: '9,50' } })
  await waitFor(() => expect(plans().at(-1)?.body).toMatchObject({ comparisonCentsPerM2: 950 }))
  await waitFor(() => expect(reason()).toMatch(/„Rechnung“/))
  expect(within(screen.getByRole('region', { name: 'Rechnung' })).queryByText('Mietfuchs rechnet …')).toBeNull()
})

test('Mieterhöhung, Vergleichswohnungen: Pflichtfelder, eine Zeile zum übernommenen Wert, geleert bleibt leer, anderes Begründungsmittel nimmt ihn zurück (B1, B4, K1, S3)', async () => {
  reply = () => ({ ...PLAN, state: 'incomplete', needs: ['comparisonRent'] })
  open()
  fireEvent.change(await screen.findByLabelText('Begründungsmittel'), { target: { value: 'comparables' } })
  for (const label of [/^Anschrift/, /^Geschoss, Lage/, /^Fläche m²/, /^Miete je m² €/]) {
    const inputs = screen.getAllByLabelText(label) as HTMLInputElement[]
    expect(inputs).toHaveLength(3)
    for (const input of inputs) expect(input.required).toBe(true)
  }
  expect(screen.getByText(/Sobald alle drei Wohnungen/)).toBeTruthy()
  const perM2 = screen.getAllByLabelText(/^Miete je m² €/)
  fireEvent.change(perM2[0] ?? missing(), { target: { value: '10,20' } })
  fireEvent.change(perM2[1] ?? missing(), { target: { value: '9,80' } })
  fireEvent.change(perM2[2] ?? missing(), { target: { value: '11' } })
  const comparison = screen.getByLabelText(/Vergleichsmiete/) as HTMLInputElement
  await waitFor(() => expect(comparison.value).toBe('9,80'))
  expect(screen.getByText(/Als Vergleichsmiete je m² übernommen: 9,80\s€ \(die niedrigste der drei\)/)).toBeTruthy()
  // Bewusst geleert: Eine andere Eingabe des Schreibens füllt das Feld nicht wieder.
  fireEvent.change(comparison, { target: { value: '' } })
  fireEvent.change(screen.getByLabelText(/^Empfänger/), { target: { value: 'Erika und Max Mustermann' } })
  await waitFor(() => expect(plans().at(-1)?.body).not.toHaveProperty('comparisonCentsPerM2'))
  expect(comparison.value).toBe('')
  // Wieder gefüllt, dann ein anderes Begründungsmittel: Der übernommene Wert geht.
  fireEvent.change(perM2[1] ?? missing(), { target: { value: '9,90' } })
  await waitFor(() => expect(comparison.value).toBe('9,90'))
  fireEvent.change(screen.getByLabelText('Begründungsmittel'), { target: { value: 'survey' } })
  await waitFor(() => expect(comparison.value).toBe(''))
})

test('Mieterhöhung, Vergleichswohnungen aus dem Bestand: die Auswahl zeigt den gewählten Wert, übernimmt die Angaben, eine gewählte fehlt in den anderen (#793)', async () => {
  reply = () => ({ ...PLAN, state: 'incomplete', needs: ['comparisonRent'] })
  comparables = {
    candidates: [candidate('a'), candidate('b', { sameProperty: false, propertyName: 'Haus B', centsPerM2: 1050, areaM2: 70 })],
    skipped: [{ unitId: 'c', label: 'Haus, Wohnung c', reason: 'Inklusivmiete: Die Miete enthält Betriebskosten, die Nettokaltmiete je m² geht daraus nicht hervor.' }],
  }
  open()
  fireEvent.change(await screen.findByLabelText('Begründungsmittel'), { target: { value: 'comparables' } })
  await waitFor(() => expect(screen.getAllByLabelText('Aus Ihrem Bestand')).toHaveLength(3))
  const pick = () => screen.getAllByLabelText('Aus Ihrem Bestand') as HTMLSelectElement[]
  expect(pick()[0]?.value).toBe('')
  expect(pick()[0]?.selectedOptions[0]?.textContent).toBe('Von Hand eingeben')
  expect(screen.getByText(/nach § 558a Abs\. 2 Nr\. 4 BGB Bezug genommen werden: „entsprechende Entgelte .*hierbei genügt die Benennung von drei Wohnungen“/)).toBeTruthy()
  expect(screen.getByText(/Haus, Wohnung c: Inklusivmiete/)).toBeTruthy()
  fireEvent.change(pick()[0] ?? missing(), { target: { value: 'a' } })
  expect(pick()[0]?.value).toBe('a')
  expect(pick()[0]?.selectedOptions[0]?.textContent).toMatch(/^Wohnung a \(dieses Objekt, Gartenweg 1, 12345 Musterstadt\): 61,5 m², 12,00\s€ je m² seit 03\.2022$/)
  expect((screen.getAllByLabelText(/^Anschrift/)[0] as HTMLInputElement).value).toBe('Gartenweg 1, 12345 Musterstadt')
  expect((screen.getAllByLabelText(/^Geschoss, Lage/)[0] as HTMLInputElement).value).toBe('1. OG')
  expect((screen.getAllByLabelText(/^Fläche m²/)[0] as HTMLInputElement).value).toBe('61,5')
  expect((screen.getAllByLabelText(/^Miete je m² €/)[0] as HTMLInputElement).value).toBe('12,00')
  // In den übrigen Vergleichswohnungen steht die gewählte nicht mehr zur Wahl.
  expect([...(pick()[1]?.options ?? [])].map((o) => o.value)).toEqual(['', 'b'])
  // Fläche von Hand geändert: die Wahl bleibt, wie sie angezeigt wird.
  fireEvent.change(screen.getAllByLabelText(/^Fläche m²/)[0] ?? missing(), { target: { value: '61' } })
  expect(pick()[0]?.value).toBe('a')
  // Lage von Hand geändert (Durchsicht #1041 K4): es ist nicht mehr die Wohnung des Bestands, die Angaben bleiben stehen,
  // die Wohnung wird wieder angeboten.
  fireEvent.change(screen.getAllByLabelText(/^Geschoss, Lage/)[0] ?? missing(), { target: { value: '1. OG links' } })
  expect(pick()[0]?.value).toBe('')
  expect((screen.getAllByLabelText(/^Geschoss, Lage/)[0] as HTMLInputElement).value).toBe('1. OG links')
  expect([...(pick()[1]?.options ?? [])].map((o) => o.value)).toEqual(['', 'a', 'b'])
})

test('Mieterhöhung, Vergleichswohnungen: scheitert das Laden, sagt ein Satz es, die Felder bleiben von Hand (#793)', async () => {
  reply = () => ({ ...PLAN, state: 'incomplete', needs: ['comparisonRent'] })
  comparablesFail = true
  open()
  fireEvent.change(await screen.findByLabelText('Begründungsmittel'), { target: { value: 'comparables' } })
  expect(await screen.findByText(/Ihre Wohnungen ließen sich nicht laden\. Tragen Sie die Vergleichswohnungen von Hand ein\. \(Die Datenbank ist gerade gesperrt\.\)/)).toBeTruthy()
  expect(screen.queryByLabelText('Aus Ihrem Bestand')).toBeNull()
  expect(screen.getAllByLabelText(/^Anschrift/)).toHaveLength(3)
})

test('Mieterhöhung, Vergleichswohnungen: eine gewählte, nicht mehr angebotene Wohnung bleibt sichtbar gewählt, die Angaben bleiben (#793)', async () => {
  reply = () => ({ ...PLAN, state: 'incomplete', needs: ['comparisonRent'] })
  comparables = { candidates: [candidate('a'), candidate('b')], skipped: [] }
  let kept: unknown = null
  const { rentKind: _none, ...noKind } = TENANCY
  const first = render(<UIProvider><RentIncreaseDrawer tenancy={noKind} unit={UNIT} property={PROPERTY} onClose={() => {}} onEditTenancy={(k) => { kept = k }} /></UIProvider>)
  fireEvent.change(await screen.findByLabelText('Begründungsmittel'), { target: { value: 'comparables' } })
  await waitFor(() => expect(screen.getAllByLabelText('Aus Ihrem Bestand')).toHaveLength(3))
  fireEvent.change(screen.getAllByLabelText('Aus Ihrem Bestand')[0] ?? missing(), { target: { value: 'a' } })
  fireEvent.click(screen.getByRole('button', { name: 'Hier beheben → Mietverhältnis' }))
  await waitFor(() => expect(kept).not.toBeNull())
  first.unmount()
  // Inzwischen ist Wohnung a nicht mehr im Angebot (etwa ausgezogen).
  comparables = { candidates: [candidate('b')], skipped: [] }
  render(<UIProvider><RentIncreaseDrawer tenancy={TENANCY} unit={UNIT} property={PROPERTY} onClose={() => {}} initial={kept as never} /></UIProvider>)
  await waitFor(() => expect(screen.getAllByLabelText('Aus Ihrem Bestand')).toHaveLength(3))
  const pick = screen.getAllByLabelText('Aus Ihrem Bestand')[0] as HTMLSelectElement
  await waitFor(() => expect([...pick.options].map((o) => o.value)).toEqual(['', 'a', 'b']))
  expect(pick.value).toBe('a')
  expect(pick.selectedOptions[0]?.textContent).toBe('Wohnung aus Ihrem Bestand (nicht mehr in der Auswahl)')
  expect((screen.getAllByLabelText(/^Anschrift/)[0] as HTMLInputElement).value).toBe('Gartenweg 1, 12345 Musterstadt')
})

test('Mieterhöhung, Vergleichswohnungen: ohne weitere vermietete Wohnung keine Auswahl, sondern ein Satz (#793)', async () => {
  reply = () => ({ ...PLAN, state: 'incomplete', needs: ['comparisonRent'] })
  open()
  fireEvent.change(await screen.findByLabelText('Begründungsmittel'), { target: { value: 'comparables' } })
  expect(await screen.findByText(/keine weitere vermietete Wohnung/)).toBeTruthy()
  expect(screen.queryByLabelText('Aus Ihrem Bestand')).toBeNull()
})

test('Mieterhöhung: schließt der Vertrag Erhöhungen aus, führt „Hier beheben“ an diese Antwort (Bedienprüfung B5)', async () => {
  reply = () => ({ ...PLAN, state: 'blocked', reasons: ['Der Vertrag schließt Mieterhöhungen aus (§ 557 Abs. 3 BGB).'] })
  const onEditTenancy = vi.fn()
  render(<UIProvider><RentIncreaseDrawer tenancy={{ ...TENANCY, rentIncreaseExcluded: true }} unit={UNIT} property={PROPERTY} onClose={() => {}} onEditTenancy={onEditTenancy} /></UIProvider>)
  await screen.findByText('Nicht möglich')
  expect(screen.getByText('Der Vertrag schließt Mieterhöhungen aus')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Hier beheben → Mietverhältnis' }))
  await waitFor(() => expect(onEditTenancy).toHaveBeenCalledTimes(1))
  expect(onEditTenancy.mock.calls[0]?.[1]).toBe('exclusion')
})

test('Mieterhöhung, Merkmale (#831): Auswahlfelder zeigen den gewählten Wert, und genau der geht mit Vorzeichen an den Server; ohne Merkmale nichts', async () => {
  open()
  await waitFor(() => expect(plans().length).toBe(1))
  expect('features' in (plans()[0]?.body ?? {})).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: '+ weiteres Merkmal' }))
  const row = (i: number) => within(document.querySelector(`[data-feature="${i}"]`) as HTMLElement)
  fireEvent.change(row(0).getByLabelText('Merkmal 1'), { target: { value: 'Einfachverglasung' } })
  const direction = row(0).getByLabelText('Zu- oder Abschlag') as HTMLSelectElement
  expect(direction.value).toBe('surcharge')
  expect(direction.selectedOptions[0]?.textContent).toBe('Zuschlag')
  fireEvent.change(direction, { target: { value: 'deduction' } })
  expect(direction.value).toBe('deduction')
  expect(direction.selectedOptions[0]?.textContent).toBe('Abschlag')
  const unit = row(0).getByLabelText('Einheit') as HTMLSelectElement
  expect(unit.value).toBe('percent')
  fireEvent.change(unit, { target: { value: 'perM2' } })
  expect(unit.value).toBe('perM2')
  expect(unit.selectedOptions[0]?.textContent).toBe('€ je m²')
  fireEvent.change(row(0).getByLabelText('Wert'), { target: { value: '0,30' } })
  fireEvent.click(screen.getByRole('button', { name: '+ weiteres Merkmal' }))
  fireEvent.change(row(1).getByLabelText('Merkmal 2'), { target: { value: 'Bad vom Mieter' } })
  fireEvent.change(row(1).getByLabelText('Wert'), { target: { value: '10' } })
  // Durchsicht K3: Bezeichnung und Wert sind Pflicht, der Wert nicht, wenn der Mieter das Merkmal geschaffen hat.
  expect((row(1).getByLabelText('Merkmal 2') as HTMLInputElement).required).toBe(true)
  expect((row(1).getByLabelText('Wert') as HTMLInputElement).required).toBe(true)
  fireEvent.click(row(1).getByLabelText(/Vom Mieter auf eigene Kosten geschaffen/))
  expect((row(1).getByLabelText('Wert') as HTMLInputElement).required).toBe(false)
  await waitFor(() => expect(plans().at(-1)?.body.features).toEqual([
    { label: 'Einfachverglasung', kind: 'perM2', amount: -30, byTenant: false },
    { label: 'Bad vom Mieter', kind: 'percent', amount: 1000, byTenant: true },
  ]))
  fireEvent.click(row(1).getByRole('button', { name: /^Merkmal \d+ entfernen$/ }))
  fireEvent.click(row(0).getByRole('button', { name: /^Merkmal \d+ entfernen$/ }))
  await waitFor(() => expect('features' in (plans().at(-1)?.body ?? {})).toBe(false))
})

// #801 (Entwurf 10.6, mit BGH VIII ZR 52/18): Die Ausstattung der Wohnung steht eingeklappt im Fenster; vom Mieter
// Eingebautes ohne Erstattung lässt sich als Merkmal „vom Mieter geschaffen“ eintragen, Erstattetes nicht.
test('Mieterhöhung: vom Mieter Eingebautes wird als Merkmal eingetragen, das nicht zählt', async () => {
  equipment = [
    { id: 'k', propertyId: 'p1', unitId: 'u1', kind: 'kitchen', label: 'Einbauküche', quantity: 1, ownership: 'tenant', tenantTenancyId: 't1' },
    { id: 'b', propertyId: 'p1', unitId: 'u1', kind: 'bathroom', label: 'Bad', quantity: 1, ownership: 'tenant', tenantReimbursed: true },
    { id: 'o', propertyId: 'p1', unitId: 'u2', kind: 'flooring', label: 'Parkett', quantity: 1, ownership: 'tenant' },
  ]
  open()
  const summary = await screen.findByText('Ausstattung der Wohnung (2)')
  const section = summary.closest('details') ?? missing()
  expect(within(section).getByLabelText(/^Einbauküche/).closest('label')?.textContent).toMatch(/vom Mieter eingebaut, bleibt außer Betracht/)
  expect(within(section).getByLabelText(/^Bad/).closest('label')?.textContent).not.toMatch(/außer Betracht/)
  expect(within(section).getByText(/VIII ZR 52\/18/)).toBeTruthy()
  // Kein Zu- oder Abschlag für den Einbau des Mieters, auch angehakt.
  fireEvent.click(within(section).getByLabelText(/^Einbauküche/))
  expect(within(section).queryByRole('button', { name: /Zu- oder Abschlag für „Einbauküche“/ })).toBeNull()
  fireEvent.click(within(section).getByRole('button', { name: 'Vom Mieter Eingebautes als Merkmal eintragen (1)' }))
  expect((screen.getByLabelText('Merkmal 1') as HTMLInputElement).value).toBe('Einbauküche')
  expect(within(section).queryByRole('button', { name: /als Merkmal eintragen/ })).toBeNull()
  await waitFor(() => expect(plans().some((p) => JSON.stringify(p.body.features) === JSON.stringify([{ label: 'Einbauküche', kind: 'percent', amount: 0, byTenant: true }]))).toBe(true))
})

// #1052: Ausstattung der Wohnung und des Hauses anhaken, getrennt nach Ausstattung und Geräten; „Zu- oder Abschlag“
// legt ein Merkmal mit der Bezeichnung an; angelegt wird mit den Kennungen, der Server friert den Text ein.
test('#1052 Ausstattung im Schreiben: anhaken, Zu- oder Abschlag, Kennungen beim Anlegen; ohne Wahl keine', async () => {
  reply = () => POSSIBLE
  equipment = [
    { id: 'k', propertyId: 'p1', unitId: 'u1', kind: 'kitchen', label: 'Einbauküche', quantity: 1 },
    { id: 'r', propertyId: 'p1', unitId: 'u1', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 3 },
    { id: 'a', propertyId: 'p1', unitId: null, kind: 'energyCertificate', label: 'Energieausweis', quantity: 1, answers: { energyBasis: 'consumption', energyKwh: 120, energyClass: 'D' } },
  ]
  open()
  const section = (await screen.findByText('Ausstattung der Wohnung (3)')).closest('details') ?? missing()
  const fittings = within(within(section).getByRole('group', { name: 'Ausstattung' }))
  const devices = within(within(section).getByRole('group', { name: 'Geräte und Anlagen' }))
  expect(devices.getByLabelText(/^Rauchwarnmelder \(3\)/)).toBeTruthy()
  expect(fittings.getByLabelText(/^Energieausweis \(Verbrauchsausweis\): Endenergieverbrauch 120 kWh\/\(m²·a\), Energieeffizienzklasse D/).closest('label')?.textContent).toMatch(/am Haus/)
  // ohne Haken kein Knopf für einen Betrag; für Geräte nie
  expect(within(section).queryByRole('button', { name: /Zu- oder Abschlag/ })).toBeNull()
  fireEvent.click(fittings.getByLabelText(/^Einbauküche/))
  fireEvent.click(devices.getByLabelText(/^Rauchwarnmelder/))
  expect(devices.queryByRole('button', { name: /Zu- oder Abschlag/ })).toBeNull()
  fireEvent.click(fittings.getByRole('button', { name: 'Zu- oder Abschlag für „Einbauküche“' }))
  expect((screen.getByLabelText('Merkmal 1') as HTMLInputElement).value).toBe('Einbauküche')
  expect((fittings.getByRole('button', { name: 'Zu- oder Abschlag für „Einbauküche“' }) as HTMLButtonElement).disabled).toBe(true)

  fireEvent.change(screen.getByLabelText('Wert'), { target: { value: '3' } })
  await screen.findByLabelText('Begründungsmittel')
  fillExpertLetter()
  const create = await screen.findByRole('button', { name: 'Schreiben als Entwurf anlegen' }) as HTMLButtonElement
  await waitFor(() => expect(create.disabled).toBe(false))
  fireEvent.click(create)
  await waitFor(() => expect(createPost()).toBeTruthy())
  expect(createPost()?.body.equipmentIds).toEqual(['k', 'r'])
})

test('#1052 Ausstattung: ohne Wahl schickt das Fenster keine Kennungen; ein Zuschlag für Eingebautes des Mieters steht als Meldung da', async () => {
  reply = () => POSSIBLE
  equipment = [{ id: 'm', propertyId: 'p1', unitId: 'u1', kind: 'other', label: 'Markise', quantity: 1, ownership: 'tenant' }]
  open()
  await screen.findByText('Ausstattung der Wohnung (1)')
  fireEvent.click(screen.getByRole('button', { name: '+ weiteres Merkmal' }))
  fireEvent.change(screen.getByLabelText('Merkmal 1'), { target: { value: 'Markise' } })
  fireEvent.change(screen.getByLabelText('Wert'), { target: { value: '5' } })
  expect(await screen.findByText(/„Markise“ hat der Mieter auf eigene Kosten eingebaut/)).toBeTruthy()
  fireEvent.click(screen.getByLabelText(/Vom Mieter auf eigene Kosten geschaffen/))
  await waitFor(() => expect(screen.queryByText(/„Markise“ hat der Mieter auf eigene Kosten eingebaut/)).toBeNull())
  // Durchsicht S5: Verschwindet die Meldung, klappt der Abschnitt nicht unter der Hand zu.
  expect((screen.getByText('Ausstattung der Wohnung (1)').closest('details') as HTMLDetailsElement).open).toBe(true)
  await screen.findByLabelText('Begründungsmittel')
  fillExpertLetter()
  const create = await screen.findByRole('button', { name: 'Schreiben als Entwurf anlegen' }) as HTMLButtonElement
  await waitFor(() => expect(create.disabled).toBe(false))
  fireEvent.click(create)
  await waitFor(() => expect(createPost()).toBeTruthy())
  expect('equipmentIds' in (createPost()?.body ?? {})).toBe(false)
})

// Die Eingaben, mit denen ein Gutachten-Schreiben zur Vergleichsmiete angelegt werden kann.
const fillExpertLetter = () => {
  fireEvent.change(screen.getByLabelText('Begründungsmittel'), { target: { value: 'expert' } })
  fireEvent.change(screen.getByLabelText(/qualifizierten Mietspiegel/), { target: { value: 'no' } })
  fireEvent.change(screen.getByLabelText(/Sachverständiger/), { target: { value: 'Dipl.-Ing. Muster' } })
  fireEvent.change(screen.getByLabelText('Datum des Gutachtens'), { target: { value: '2026-10-01' } })
  fireEvent.click(screen.getByLabelText(/alle Vermieter laut Mietvertrag/))
  fireEvent.click(screen.getByLabelText(/alle Mieter laut Mietvertrag/))
}
const chipsOf = (label: string) => within(screen.getByRole('group', { name: `Platzhalter für ${label}` }))
const createPost = () => sent.find((x) => x.url === '/api/tenancies/t1/rent-increases' && x.method === 'POST')

test('#793 Eigene Texte: das Feld zeigt den geltenden Text mit seiner Ebene; geschickt wird nur, was eigen ist', async () => {
  reply = () => POSSIBLE
  rentTexts.comparison = { installation: { intro: 'Wie angekündigt:' }, property: { greeting: 'Herzliche Grüße' } }
  open()
  const greeting = await screen.findByLabelText('Gruß') as HTMLInputElement
  await waitFor(() => expect(greeting.value).toBe('Herzliche Grüße'))
  expect(screen.getByText(/Erscheint über der Unterschrift\. Es gilt: Vorlage für dieses Objekt\./)).toBeTruthy()
  expect((screen.getByLabelText('Einleitung') as HTMLTextAreaElement).value).toBe('Wie angekündigt:')
  expect((screen.getByLabelText('Betreff') as HTMLInputElement).value).toBe('{Art}')
  // Die Vorschau setzt den Betreff je Art ein.
  expect(screen.getByText('Mieterhöhungsverlangen nach § 558 BGB, Bitte um Zustimmung')).toBeTruthy()
  // Warum der Rest fest steht, mit den Vorschriften der Art.
  expect(screen.getByText(/§ 558a Abs\. 1 BGB/)).toBeTruthy()
  // Ein unbekannter Platzhalter ist eine Meldung am Feld, gesendet wird nichts.
  fireEvent.change(screen.getByLabelText('Betreff'), { target: { value: 'Mieterhöhung {Wohnungg}' } })
  fillExpertLetter()
  fireEvent.click(screen.getByRole('button', { name: 'Schreiben als Entwurf anlegen' }))
  await waitFor(() => expect(screen.getAllByText(/Den Platzhalter \{Wohnungg\} gibt es nicht/).length).toBeGreaterThan(0))
  expect(sent.some((x) => x.url.endsWith('/rent-increases') && x.method === 'POST')).toBe(false)
  fireEvent.change(screen.getByLabelText('Betreff'), { target: { value: 'Mieterhöhung {Wohnung}' } })
  expect(screen.getByText('Mieterhöhung EG')).toBeTruthy()
  expect(screen.getByText(/Es gilt: Nur für dieses Schreiben/)).toBeTruthy()
  // K2: im Fenster „Vorlage wiederherstellen“, erst mit eigenem Text.
  expect(chipsOf('Gruß').queryByRole('button', { name: /Vorlage wiederherstellen/ })).toBeNull()
  fireEvent.change(greeting, { target: { value: 'Beste Grüße' } })
  fireEvent.click(chipsOf('Gruß').getByRole('button', { name: /Vorlage wiederherstellen/ }))
  expect(greeting.value).toBe('Herzliche Grüße')
  // S2: eine Jahreszahl ohne Platzhalter ist eine Warnung am Feld, keine Sperre.
  fireEvent.change(screen.getByLabelText('Schluss'), { target: { value: 'Ab März 2027 gilt die neue Miete.' } })
  expect(screen.getByText(/Beträge und Monate bitte nur über \{NeueMiete\}, \{BisherigeMiete\}, \{AbMonat\}/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Schreiben als Entwurf anlegen' }))
  await waitFor(() => expect(createPost()).toBeTruthy())
  expect((createPost()?.body.letter as { texts?: unknown }).texts).toEqual({ subject: 'Mieterhöhung {Wohnung}', closing: 'Ab März 2027 gilt die neue Miete.' })
})

test('#793 Eigene Texte: „Als Vorlage für dieses Objekt speichern“ schreibt die eigenen Texte an das Objekt, für die Art des Schreibens', async () => {
  reply = () => POSSIBLE
  open()
  const closing = await screen.findByLabelText('Schluss') as HTMLTextAreaElement
  fireEvent.change(closing, { target: { value: 'Bei Fragen rufen Sie mich gern an.' } })
  rentTexts.comparison = { installation: {}, property: { closing: 'Bei Fragen rufen Sie mich gern an.' } }
  fireEvent.click(screen.getByRole('button', { name: 'Als Vorlage für dieses Objekt speichern' }))
  await waitFor(() => expect(sent.some((x) => x.url === '/api/properties/p1/rent-letter-texts/comparison' && x.method === 'PUT')).toBe(true))
  expect(sent.find((x) => x.url === '/api/properties/p1/rent-letter-texts/comparison')?.body).toEqual({ texts: { closing: 'Bei Fragen rufen Sie mich gern an.' } })
  await waitFor(() => expect(screen.getAllByText(/Es gilt: Vorlage für dieses Objekt/).length).toBeGreaterThan(0))
  expect(closing.value).toBe('Bei Fragen rufen Sie mich gern an.')
})

test('#793 Eigene Texte (S1): das Fenster nimmt die Vorlage seiner Art; bei der Indexmiete nicht die der Vergleichsmiete', async () => {
  reply = (body) => (body.kind === 'index' ? { ...POSSIBLE, kind: 'index', comparison: null, consent: null } : POSSIBLE)
  rentTexts.comparison = { installation: { greeting: 'Grüße zur Vergleichsmiete' }, property: {} }
  rentTexts.index = { installation: { greeting: 'Grüße zur Indexmiete' }, property: {} }
  open({ ...TENANCY, rentKind: 'index' }, null)
  const greeting = await screen.findByLabelText('Gruß') as HTMLInputElement
  await waitFor(() => expect(greeting.value).toBe('Grüße zur Indexmiete'))
  expect(screen.getAllByText(/§ 557b Abs\. 3 BGB/).length).toBeGreaterThan(0)
  expect(screen.queryByText(/§ 558a Abs\. 1 BGB/)).toBeNull()
  expect(sent.some((x) => x.url === '/api/rent-letter-texts/comparison')).toBe(false)
})

test('#793 Eigene Texte (K1): angelegt wird erst mit geladenen Vorlagen; scheitert das Laden, ein Satz und „Erneut versuchen“', async () => {
  reply = () => POSSIBLE
  rentTextsFail = true
  rentTexts.comparison = { installation: { greeting: 'Viele Grüße' }, property: {} }
  open()
  expect(await screen.findByText(/Die Vorlagen der Texte ließen sich nicht laden/)).toBeTruthy()
  // Keine Behauptung, was ohne sie gälte.
  expect(screen.queryByText(/es gelten die Vorgaben von Mietfuchs/)).toBeNull()
  const create = await screen.findByRole('button', { name: 'Schreiben als Entwurf anlegen' }) as HTMLButtonElement
  expect(create.disabled).toBe(true)
  rentTextsFail = false
  let release = () => {}
  rentTextsHeld = new Promise<void>((resolve) => { release = resolve })
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  await waitFor(() => expect(screen.getByText(/Die Vorlagen der Texte werden geladen/)).toBeTruthy())
  expect(create.disabled).toBe(true)
  release()
  await waitFor(() => expect((screen.getByLabelText('Gruß') as HTMLInputElement).value).toBe('Viele Grüße'))
  fillExpertLetter()
  await waitFor(() => expect(create.disabled).toBe(false))
})

test('#793 Eigene Texte (S4): „Vorlage des Objekts entfernen“ nimmt sie weg; ein geleerter Absatz entfällt nur in diesem Schreiben', async () => {
  reply = () => POSSIBLE
  rentTexts.comparison = { installation: { intro: 'Vorlage aller Objekte.' }, property: { intro: 'Vorlage des Hauses.', closing: 'Danke, {Mieter}.' } }
  open()
  const intro = await screen.findByLabelText('Einleitung') as HTMLTextAreaElement
  await waitFor(() => expect(intro.value).toBe('Vorlage des Hauses.'))
  expect(chipsOf('Gruß').queryByRole('button', { name: /Vorlage des Objekts entfernen/ })).toBeNull()
  rentTexts.comparison = { installation: { intro: 'Vorlage aller Objekte.' }, property: { closing: 'Danke, {Mieter}.' } }
  fireEvent.click(chipsOf('Einleitung').getByRole('button', { name: /Vorlage des Objekts entfernen/ }))
  await waitFor(() => expect(sent.some((x) => x.url === '/api/properties/p1/rent-letter-texts/comparison' && x.method === 'PUT')).toBe(true))
  expect(sent.find((x) => x.url === '/api/properties/p1/rent-letter-texts/comparison')?.body).toEqual({ texts: { intro: null } })
  await waitFor(() => expect(intro.value).toBe('Vorlage aller Objekte.'))
  expect(screen.getByText(/Erscheint als erster Absatz[^.]*\. Es gilt: Vorlage für alle Objekte\./)).toBeTruthy()
  // Die Falle mit '': Den Schluss zu leeren, nimmt nicht die Vorlage weg, sondern lässt den Absatz in diesem Schreiben weg.
  const closing = screen.getByLabelText('Schluss') as HTMLTextAreaElement
  fireEvent.change(closing, { target: { value: '' } })
  expect(screen.getByText(/Der Absatz entfällt in diesem Schreiben/)).toBeTruthy()
  // Als Vorlage des Objekts gespeichert, entfiele er in allen Schreiben dieses Objekts; das sagt der Satz am Knopf.
  expect(screen.getByText(/Geleert entfällt Schluss dann in allen Schreiben dieses Objekts/)).toBeTruthy()
  fillExpertLetter()
  fireEvent.click(screen.getByRole('button', { name: 'Schreiben als Entwurf anlegen' }))
  await waitFor(() => expect(createPost()).toBeTruthy())
  expect((createPost()?.body.letter as { texts?: unknown }).texts).toEqual({ closing: '' })
})

// #1041: Ausstattung je Vergleichswohnung (vorbelegt aus dem Bestand, freiwillig) und die Aufschlüsselung als Schalter gehen
// mit dem Entwurf an den Server, samt der Wohnung des Bestands; ohne beides bleibt der Rumpf wie vorher.
test('#1041 Vergleichswohnungen: Ausstattung vorbelegt und änderbar, Aufschlüsselung als Schalter, beides im Entwurf', async () => {
  reply = () => ({ ...PLAN, kind: 'comparison', state: 'possible', reasons: [], newCents: 55000, maxCents: 55000 })
  comparables = { candidates: [candidate('a', { equipment: 'Einbauküche, Balkon' }), candidate('b'), candidate('c')], skipped: [] }
  open()
  fireEvent.change(await screen.findByLabelText('Begründungsmittel'), { target: { value: 'comparables' } })
  await waitFor(() => expect(screen.getAllByLabelText('Aus Ihrem Bestand')).toHaveLength(3))
  const picks = screen.getAllByLabelText('Aus Ihrem Bestand') as HTMLSelectElement[]
  fireEvent.change(picks[0] ?? missing(), { target: { value: 'a' } })
  fireEvent.change(screen.getAllByLabelText('Aus Ihrem Bestand')[1] ?? missing(), { target: { value: 'b' } })
  fireEvent.change(screen.getAllByLabelText('Aus Ihrem Bestand')[2] ?? missing(), { target: { value: 'c' } })
  const equipmentFields = () => screen.getAllByLabelText(/^Ausstattung/) as HTMLTextAreaElement[]
  expect(equipmentFields()[0]?.value).toBe('Einbauküche, Balkon')
  expect(screen.getAllByText(/VIII ZR 72\/02/).length).toBeGreaterThan(0)
  fireEvent.change(equipmentFields()[0] ?? missing(), { target: { value: 'Einbauküche' } })
  fireEvent.change(screen.getByLabelText(/qualifizierten Mietspiegel/), { target: { value: 'no' } })
  const head = screen.getByLabelText(/alle Vermieter laut Mietvertrag/) as HTMLInputElement
  if (!head.disabled) fireEvent.click(head)
  fireEvent.click(screen.getByLabelText(/alle Mieter laut Mietvertrag/))
  const breakdown = screen.getByLabelText(/Aufschlüsselung/) as HTMLInputElement
  expect(breakdown.checked).toBe(false)
  fireEvent.click(breakdown)
  const create = await screen.findByRole('button', { name: 'Schreiben als Entwurf anlegen' })
  await waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(create)
  await waitFor(() => expect(drafts()).toHaveLength(1))
  const letter = drafts()[0]?.body.letter as { breakdown?: boolean; comparables: { equipment?: string; unitId?: string }[] }
  expect(letter.breakdown).toBe(true)
  expect(letter.comparables.map((c) => [c.unitId, c.equipment])).toEqual([['a', 'Einbauküche'], ['b', undefined], ['c', undefined]])
})

// #1041: Dient die Wohnung in einem offenen Verlangen als Vergleichswohnung, sagt es ein Hinweis; ein offener Entwurf trägt
// den Satz, dass spätere Änderungen nicht übernommen werden.
test('#1041 Hinweise: Wohnung als Vergleich in einem offenen Verlangen; Entwurf übernimmt keine späteren Änderungen', async () => {
  uses = [{ increaseId: 'r9', tenancyId: 't9', tenantName: 'Tom Nachbar', label: 'Haus, OG', status: 'sent', effectiveFrom: '2027-03' }]
  increases = [{ ...SENT, id: 'r2', status: 'draft', receivedOn: null, createdOn: '2026-11-18' }]
  open()
  expect(await screen.findByText(/Diese Wohnung dient als Vergleichswohnung im versandten Verlangen an Tom Nachbar \(Haus, OG\)\./)).toBeTruthy()
  expect(await screen.findByText(/löschen Sie den Entwurf und legen ihn neu an/)).toBeTruthy()
  cleanup()
  uses = []
  increases = [SENT]
  open()
  await screen.findByText('Versandt')
  expect(screen.queryByText(/dient als Vergleichswohnung/)).toBeNull()
  expect(screen.queryByText(/löschen Sie den Entwurf und legen ihn neu an/)).toBeNull()
})

// #1017: „Als PDF speichern …“ nur im Programmfenster, mit derselben Rückfrage wie vor dem Druck.
test('#1017 Mieterhöhung als PDF: Rückfrage zum zu frühen Entwurf, dann eine Datei mit Mieter im Namen', async () => {
  const begin = vi.fn(async (request: { mode: string; names: string[] }) => ({ run: 'r', files: request.names.map((name) => ({ name, skip: false })) }))
  const seen: boolean[] = []
  vi.stubGlobal('mietfuchsDesktop', { print: async () => {}, pdf: { begin, write: async () => { seen.push(document.body.querySelector('.rent-increase-print section.letter') !== null) }, end: async () => ({}) } })
  increases = [{ ...DRAFT, basis: { ...BASIS, plan: { ...POSSIBLE, state: 'notYet', receivedOn: '2026-12-02', earliestReceivedOn: '2026-12-02' } } }]
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Als PDF speichern …' }))
  const dialog = await screen.findByRole('alertdialog', { name: 'Schreiben als PDF speichern?' })
  expect(dialog.textContent).toMatch(/Nicht vor dem 02\.12\.2026 zugehen lassen/)
  expect(begin).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await screen.findAllByText('Schreiben als PDF gespeichert.')
  expect(begin.mock.calls[0]?.[0].mode).toBe('file')
  expect(begin.mock.calls[0]?.[0].names[0]).toMatch(new RegExp(`^${DRAFT.effectiveFrom}_Mieterhöhung_.*\\.pdf$`))
  expect(seen).toEqual([true])
  await waitFor(() => expect(document.body.querySelector('.rent-increase-print')).toBeNull())
})

test('#1017 Mieterhöhung: im Browser kein „Als PDF speichern …“', async () => {
  increases = [DRAFT]
  open()
  await screen.findByRole('button', { name: 'Drucken' })
  expect(screen.queryByRole('button', { name: /Als PDF speichern/ })).toBeNull()
})

// Durchsicht #1017, M1
test('#1017 Mieterhöhung: während des Speicherns schließt das Fenster nicht', async () => {
  let release = () => {}
  const hold = new Promise<void>((resolve) => { release = resolve })
  const write = vi.fn(async () => { await hold })
  vi.stubGlobal('mietfuchsDesktop', { print: async () => {}, pdf: { begin: async (r: { names: string[] }) => ({ run: 'r', files: r.names.map((name) => ({ name, skip: false })) }), write, end: async () => ({}) } })
  increases = [DRAFT]
  const onClose = vi.fn()
  render(<UIProvider><RentIncreaseDrawer tenancy={TENANCY} unit={UNIT} property={PROPERTY} settings={null} onClose={onClose} /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Als PDF speichern …' }))
  const question = screen.queryByRole('alertdialog')
  if (question) fireEvent.click(within(question).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1))
  const drawer = screen.getByRole('dialog', { name: /^Mieterhöhung: / })
  fireEvent.keyDown(drawer, { key: 'Escape' })
  for (const b of within(drawer).getAllByRole('button', { name: 'Schließen' })) { expect((b as HTMLButtonElement).disabled).toBe(true); fireEvent.click(b) }
  expect(onClose).not.toHaveBeenCalled()
  expect(document.body.querySelector('.rent-increase-print')).not.toBeNull()
  release()
  await screen.findAllByText('Schreiben als PDF gespeichert.')
  await waitFor(() => expect((within(drawer).getAllByRole('button', { name: 'Schließen' })[0] as HTMLButtonElement).disabled).toBe(false))
})
