// @vitest-environment jsdom
// Mieterhöhung für mehrere Wohnungen (#1044): Auswahl in der Übersicht, „Gruppe bilden“, drei Vergleichswohnungen
// einmal, das Ergebnis je Wohnung vor dem Anlegen, Anlegen in einem Schritt und der Rückweg in die Übersicht.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Equipment, RentComparableOffer, RentIncreaseBasis, RentIncreaseGroupPlan, RentIncreaseOverview, RentIncreaseOverviewRow, RentIncreasePlanView, RentIncreaseRounds, RentIncreaseView, Tenancy, Unit } from '../types'
import { fmtEuro } from '../api'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import type { JumpTarget } from '../focus'
import Stammdaten from './Stammdaten'

vi.setConfig({ testTimeout: 30000 })
const SLOW = { timeout: 8000 }

const UNITS: Unit[] = ['u1', 'u2', 'u3'].map((id, i) => ({ id, propertyId: 'objekt-1', name: `W${i + 1}`, areaM2: 60, participates: true }))
const tenancy = (id: string, unitId: string, tenantName: string): Tenancy => ({
  id, unitId, tenantName, persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }], rentKind: 'free', rentIncreaseExcluded: false,
})
const TENANCIES = [tenancy('t1', 'u1', 'Anna Alt'), tenancy('t2', 'u2', 'Ben Kurz'), tenancy('t3', 'u3', 'Cem Ay')]
const row = (t: Tenancy, i: number, over: Partial<RentIncreaseOverviewRow> = {}): RentIncreaseOverviewRow => ({
  tenancyId: t.id, propertyId: 'objekt-1', propertyName: 'A', unitId: t.unitId, unitName: `W${i + 1}`, areaM2: 60, unitKind: null, room: false,
  tenantName: t.tenantName, rentKind: 'free', inclusive: false, rentTodayCents: 50000, currentCents: 50000, currentSince: '2020-01-01',
  receivedOn: '2026-11-20', earliestReceivedOn: '2021-01-02', effectiveFrom: '2027-02', cap: null, comparisonLimitCents: null, maxCents: null,
  increaseCents: 7500, rentCapUnknown: false, staggeredLastFrom: null, status: 'now', needs: [], reason: null, openIncrease: null, comparableIn: 0, ...over,
})
const planOf = (over: Partial<RentIncreasePlanView>): RentIncreasePlanView => ({
  kind: 'comparison', state: 'possible', reasons: [], warnings: [], needs: [], currentCents: 50000, currentSince: '2020-01-01',
  receivedOn: '2026-11-20', today: '2026-11-20', capBaseDay: null, earliestReceivedOn: '2026-11-20', effectiveFrom: '2027-02', earliestEffectiveFrom: '2027-02',
  consent: null, cap: null, comparison: null, index: null, maxCents: 55000, newCents: 55000, steps: [], staggered: null, legalValues: [], refusals: [], token: 'm',
  ...over,
} as RentIncreasePlanView)

const PROPERTY = { id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: 'Vera Vermieter', iban: null, paymentDeadlineDays: null, rentCapReduced: true }
// #1052: Ausstattung je Wohnung (W2 hat eine Einbauküche, W1 einen Rauchwarnmelder)
const EQUIPMENT: Equipment[] = [
  { id: 'e-kueche', propertyId: 'objekt-1', kind: 'kitchen', label: 'Einbauküche', quantity: 1, unitId: 'u2' } as Equipment,
  { id: 'e-melder', propertyId: 'objekt-1', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 1, unitId: 'u1' } as Equipment,
]
// #1075: ein vollständiges Schreiben je Mietverhältnis, wie es der Server nach dem Anlegen liefert (zum Drucken)
const basisOf = (name: string, over: Partial<RentIncreaseBasis['plan']> = {}): RentIncreaseBasis => ({
  version: 1, letterDate: '2026-11-20', request: { kind: 'comparison' },
  plan: { ...planOf({ consent: { consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitFrom: '2027-02-02', suitEnd: '2027-04-30' }, comparison: { centsPerM2: 1000, areaM2: 60, rentCents: 55000, operatingCostsCents: null, limitCents: 55000 } as unknown as RentIncreasePlanView['comparison'], ...over }) },
  letter: { justification: 'comparables', survey: null, expert: null, database: null, comparables: [1, 2, 3].map((i) => ({ address: `Weg ${i}`, location: 'EG', areaM2: 60, centsPerM2: 950 })), qualifiedSurvey: 'no', qualified: null, recipientName: name, severalLandlords: false, allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: '' },
  rentCap: { answer: 'yes', answeredOn: '2026-11-20' },
  sender: { name: 'Vera Vermieter', address: '', contact: '', returnLine: 'Vera Vermieter', footer: '' },
  recipient: [name], salutation: `Guten Tag ${name},`,
  premises: { propertyName: 'A', address: '', unitName: 'W', areaM2: 60 }, inclusive: false,
  prepayments: { operatingCents: 0, heatingCents: 0, flatRateCents: 0 }, sentPlan: null,
}) as RentIncreaseBasis
const viewOf = (tenancyId: string, name: string, over: Partial<RentIncreaseBasis['plan']> = {}): RentIncreaseView => ({
  id: `r-${tenancyId}`, tenancyId, kind: 'comparison', createdOn: '2026-11-20', receivedOn: null, effectiveFrom: '2027-02', fromCents: 50000, toCents: 55000,
  basis: basisOf(name, over), status: 'draft', agreedCents: null, decidedOn: null, token: `tok-${tenancyId}`,
})
// Je Mietverhältnis, was GET …/rent-increases liefert; ohne Eintrag das angelegte Schreiben
let stored: Record<string, RentIncreaseView[]> = {}
let rows: RentIncreaseOverviewRow[] = []
let posted: { path: string; body: unknown }[] = []
let urls: string[] = []
let rounds: RentIncreaseRounds | null = null
let canFormRound = false
// Durchsicht S1: die Antwort auf /api/letter-design erst, wenn der Test sie freigibt (`null`: sofort)
let designGate: Promise<void> | null = null
// Durchsicht C1, C4, C5: Logo und Briefpapier je Objekt (`null`: keines) und die Dateien, die fehlen (HEAD mit 404)
let designOf: Record<string, unknown> = {}
let missingFiles: string[] = []
// Objekte, deren Anfrage nach Logo und Briefpapier scheitert (500)
let designFails: string[] = []
let createStatus = 201
let planFails = 0
beforeEach(() => {
  posted = []
  urls = []
  rounds = null
  canFormRound = false
  designGate = null
  designOf = {}
  missingFiles = []
  designFails = []
  stored = {}
  createStatus = 201
  planFails = 0
  rows = [row(TENANCIES[0]!, 0), row(TENANCIES[1]!, 1), row(TENANCIES[2]!, 2), { ...row(tenancy('t4', 'u4', 'Dora Index'), 3), rentKind: 'index', status: 'index' }]
  localStorage.clear()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    urls.push(url)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (path === '/api/rent-increase-overview') return json({ today: '2026-11-20', comparisonCentsPerM2: null, rows, notResidential: 0, ...(canFormRound ? { canFormRound: true as const } : {}), ...(rounds ? { rounds: rounds.rounds.map((r) => ({ ...r, letters: rounds?.letters.map((l) => ({ tenancyId: l.tenancyId, status: l.status })) ?? [] })) } : {}) } satisfies RentIncreaseOverview)
    if (path === '/api/rent-increase-rounds') return json(rounds)
    if (path === '/api/rent-increase-group/comparables') {
      // #1044: Die Wohnungen der Gruppe sind angeboten und gekennzeichnet
      return json({ candidates: [{ unitId: 'u2', propertyName: 'A', sameProperty: true, unitName: 'W2', address: 'Weg 2', location: 'OG', areaM2: 60, centsPerM2: 1000, rentSince: '2020-01', equipment: '', increaseOpen: false, groupMember: true }], skipped: [] } satisfies RentComparableOffer)
    }
    if (path === '/api/rent-increase-group/plan') {
      const body = JSON.parse(String(init?.body)) as { members: { tenancyId: string }[]; letter?: { comparables?: { unitId?: string }[] } }
      posted.push({ path, body })
      const ownW2 = body.letter?.comparables?.some((c) => c.unitId === 'u2') === true
      if (planFails > 0) { planFails--; return json({ error: 'Der Server ist gerade beschäftigt.' }, 500) }
      return json({
        senders: { 'objekt-1': null },
        members: body.members.map((m) => ({ tenancyId: m.tenancyId, plan: (m as { requestedCents?: number | null }).requestedCents === 70000 ? planOf({ state: 'blocked', newCents: null, refusals: ['Die gewünschte Miete von 700,00 € liegt über dem Höchstbetrag. Verlangen können Sie höchstens 550,00 €.'] }) : m.tenancyId === 't2' ? planOf({ newCents: 60000, maxCents: 60000, comparison: { areaM2: 60, baseCentsPerM2: 950, features: [], operatingCostsCents: null } as unknown as RentIncreasePlanView['comparison'] }) : m.tenancyId === 't3' ? planOf({ state: 'blocked', refusals: ['Die Vergleichsmiete liegt nicht über der bisherigen Miete.'], maxCents: 50000, newCents: null }) : planOf({}), open: false, comparableProblem: ownW2 && m.tenancyId === 't2' ? 'Die eigene Wohnung ist eine der Vergleichswohnungen (Vergleichswohnung 1: A, W2). Legen Sie dieses Schreiben einzeln mit anderen Vergleichswohnungen an.' : null })),
      } satisfies RentIncreaseGroupPlan)
    }
    if (path === '/api/rent-increase-group') {
      const body = JSON.parse(String(init?.body)) as { members: { tenancyId: string; include: boolean }[] }
      posted.push({ path, body })
      if (createStatus !== 201) return json({ error: 'Die Rechnung hat sich geändert. Geändert hat sich die Rechnung für Ben Kurz.' }, createStatus)
      return json({
        created: body.members.filter((m) => m.include).map((m) => viewOf(m.tenancyId, TENANCIES.find((t) => t.id === m.tenancyId)?.tenantName ?? '')),
        round: { id: 'r', name: 'Mieterhöhung November 2026', createdOn: '2026-11-20' },
      }, 201)
    }
    const increases = /^\/api\/tenancies\/([^/]+)\/rent-increases$/.exec(path)
    if (increases && (init?.method ?? 'GET') === 'GET') {
      const id = increases[1] ?? ''
      posted.push({ path, body: null })
      return json(stored[id] ?? [viewOf(id, TENANCIES.find((t) => t.id === id)?.tenantName ?? '')])
    }
    if (path === '/api/letter-design') {
      if (designGate) await designGate
      const forProperty = new URLSearchParams(url.split('?')[1] ?? '').get('property') ?? ''
      if (designFails.includes(forProperty)) return json({ error: 'Der Server ist gerade beschäftigt.' }, 500)
      const own = designOf[forProperty]
      if (own) return json(own)
      return json({ installation: { logo: null, paper: null, paperNext: 'same', paperNextFile: null, margins: { top: 45, right: 20, bottom: 30, left: 25 } }, property: null })
    }
    const file = /^\/api\/letter-design\/files\/(.+)$/.exec(path)
    if (file) return new Response(null, { status: missingFiles.includes(decodeURIComponent(file[1] ?? '')) ? 404 : 200 })
    if (path === '/api/equipment') return json(EQUIPMENT)
    if (path === '/api/properties') return json(rounds?.letters.some((l) => l.propertyId === 'objekt-2') ? [PROPERTY, { ...PROPERTY, id: 'objekt-2', name: 'B' }] : [PROPERTY])
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.classList.remove('print-rent-increase')
})

const navigate = vi.fn()
const renderPage = (focus: JumpTarget | null = null) => render(
  <PeriodProvider><PropertyProvider><UIProvider>
    <Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} focus={focus} onFocusDone={() => {}} onNavigate={navigate} />
  </UIProvider></PropertyProvider></PeriodProvider>,
)

async function openGroup() {
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Mieterhöhungen im Überblick' }, SLOW))
  const overview = await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
  await within(overview).findByText('Anna Alt', undefined, SLOW)
  // Die Indexmiete ist gesperrt, mit Grund
  const index = within(overview).getByRole('checkbox', { name: /Dora Index, W4: nicht für eine Gruppe\. Indexmiete/ }) as HTMLInputElement
  expect(index.disabled).toBe(true)
  // Durchsicht S5: der Grund steht sichtbar in der Zeile, nicht nur als Titel
  expect(index.closest('tr')?.textContent).toContain('Nicht für eine Gruppe: Indexmiete: Sie passen sie einzeln im Fenster „Mieterhöhung“ an.')
  const build = within(overview).getByRole('button', { name: 'Gruppe bilden' }) as HTMLButtonElement
  expect(build.disabled).toBe(true)
  fireEvent.click(within(overview).getByRole('checkbox', { name: 'Anna Alt, W1 für eine Gruppe auswählen' }))
  expect(within(overview).getByText('Wählen Sie mindestens zwei Mietverhältnisse.')).toBeTruthy()
  fireEvent.click(within(overview).getByRole('checkbox', { name: /^Alle auswählen \(3\)/ }))
  fireEvent.click(within(overview).getByRole('button', { name: 'Gruppe bilden' }))
  return screen.findByRole('dialog', { name: /Mieterhöhung für mehrere Wohnungen/ }, SLOW)
}

function fill(drawer: HTMLElement) {
  for (const name of [/alle Änderungen der Kaltmiete in der Staffel/, /Alle sind Wohnraum/, /keine der Wohnungen gab es Fördermittel/, /In der Spalte „An“ stehen/, /Im Briefkopf sind alle Vermieter/]) {
    fireEvent.click(within(drawer).getByRole('checkbox', { name }))
  }
  const sets = within(drawer).getAllByRole('group', { name: /^Vergleichswohnung \d/ })
  sets.forEach((set, i) => {
    fireEvent.change(within(set).getByLabelText(/^Anschrift/), { target: { value: `Weg ${i + 1}` } })
    fireEvent.change(within(set).getByLabelText(/^Geschoss, Lage/), { target: { value: 'EG' } })
    fireEvent.change(within(set).getByLabelText(/^Fläche m²/), { target: { value: '60' } })
    fireEvent.change(within(set).getByLabelText(/^Miete je m² €/), { target: { value: '9,50' } })
  })
  fireEvent.change(within(drawer).getByLabelText(/^Gibt es für die Gemeinde einen qualifizierten Mietspiegel/), { target: { value: 'no' } })
}

test('#1044 Gruppe: Auswahl in der Übersicht, Ergebnis je Wohnung, alle in einem Schritt angelegt, „Öffnen“ und zurück', async () => {
  const drawer = await openGroup()
  // Die Wohnungen der Gruppe stehen zur Auswahl, gekennzeichnet
  const first = within(drawer).getAllByRole('group', { name: /^Vergleichswohnung \d/ })[0] ?? drawer
  expect((await within(first).findByRole('option', { name: /^W2 .* · gehört zu dieser Gruppe$/ }, SLOW))).toBeTruthy()
  const result = within(drawer).getByRole('table', { name: 'Ergebnis je Wohnung' })
  const line = (name: string) => within(result).getByText(`A, ${name}`).closest('tr') ?? result
  await vi.waitFor(() => expect(line('W1').textContent).toContain(`+ ${fmtEuro(5000)} auf ${fmtEuro(55000)}`), SLOW)
  // Durchsicht S4: Der gesperrte Knopf nennt seinen Grund. Geprüft an einer Sperre, die bleibt (keine Zeile angehakt);
  // „Wird neu gerechnet …“ allein ist ein Zwischenstand und verschwindet, sobald die Rechnung antwortet.
  const rowBox = (name: string) => within(line(name)).getByRole('checkbox') as HTMLInputElement
  fireEvent.click(rowBox('W1'))
  fireEvent.click(rowBox('W2'))
  const early = within(drawer).getByRole('button', { name: /Schreiben als Entwurf anlegen$/ })
  await vi.waitFor(() => expect(document.getElementById(early.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(/^Keine Zeile ist zum Anlegen angehakt/), SLOW)
  expect((early as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(rowBox('W1'))
  fireEvent.click(rowBox('W2'))
  await vi.waitFor(() => expect(rowBox('W1').checked && rowBox('W2').checked).toBe(true), SLOW)
  expect(line('W3').textContent).toContain('Nicht möglich')
  expect(line('W3').textContent).toContain('Die Vergleichsmiete liegt nicht über der bisherigen Miete.')
  expect((within(line('W3')).getByRole('checkbox') as HTMLInputElement).disabled).toBe(true)
  // Merkmale nur je Wohnung
  fireEvent.click(within(line('W2')).getByRole('button', { name: 'Merkmale' }))
  fireEvent.click(within(line('W2')).getByRole('button', { name: '+ weiteres Merkmal' }))
  fireEvent.change(within(line('W2')).getByLabelText(/^Merkmal 1$/), { target: { value: 'Balkon' } })
  fireEvent.change(within(line('W2')).getByLabelText(/^Wert/), { target: { value: '3' } })
  // #1052: die Ausstattung der Wohnung W2, nur ihre eigene steht zur Wahl
  const kitchen = await within(line('W2')).findByRole('checkbox', { name: /^Einbauküche/ }, SLOW)
  expect(within(line('W2')).queryByRole('checkbox', { name: /^Rauchwarnmelder/ })).toBeNull()
  fireEvent.click(kitchen)
  fill(drawer)
  // Durchsicht S1: die Warnung des Fensters an der Zeile (über der niedrigsten Vergleichswohnung)
  await vi.waitFor(() => expect(line('W2').textContent).toContain('Die verlangte Miete liegt über der niedrigsten Miete der Vergleichswohnungen'), SLOW)
  // Durchsicht S2: Nach einer Änderung ist bis zur neuen Rechnung nichts anzulegen
  const ready = await within(drawer).findByRole('button', { name: '2 Schreiben als Entwurf anlegen' }, SLOW)
  await vi.waitFor(() => expect((ready as HTMLButtonElement).disabled).toBe(false), SLOW)
  fireEvent.change(within(drawer).getByLabelText(/^Vergleichsmiete je m² €/), { target: { value: '9,40' } })
  expect((within(drawer).getByRole('button', { name: /Schreiben als Entwurf anlegen$/ }) as HTMLButtonElement).disabled).toBe(true)
  expect(within(drawer).getByText('Wird neu gerechnet …')).toBeTruthy()
  // Ein Empfänger je Schreiben
  fireEvent.change(within(line('W2')).getByLabelText('Empfänger für W2'), { target: { value: 'Ben und Bea Kurz' } })

  const create = await within(drawer).findByRole('button', { name: '2 Schreiben als Entwurf anlegen' }, SLOW)
  await vi.waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false), SLOW)
  fireEvent.click(create)
  await within(drawer).findByText('2 Schreiben als Entwurf angelegt', undefined, SLOW)
  // #1154: Die Runde ist ohne Frage entstanden, die Liste nennt sie, auch nach dem Rückweg aus einem Schreiben
  expect(within(drawer).getByText(/Zusammen sind sie die Runde „Mieterhöhung November 2026“/)).toBeTruthy()
  const done = drawer
  const sent = posted.filter((p) => p.path === '/api/rent-increase-group')
  expect(sent).toHaveLength(1)
  const body = sent[0]?.body as { members: { tenancyId: string; include: boolean; recipientName: string; features: unknown[]; token: string | null }[]; letter: { comparables: unknown[] } }
  expect(body.members.map((m) => [m.tenancyId, m.include])).toEqual([['t1', true], ['t2', true], ['t3', false]])
  expect(body.members[1]?.recipientName).toBe('Ben und Bea Kurz')
  expect(body.members[1]?.features).toHaveLength(1)
  expect(body.members.map((m) => (m as { equipmentIds?: string[] }).equipmentIds)).toEqual([[], ['e-kueche'], []])
  expect(body.members[0]?.token).toBe('m')
  expect(body.letter.comparables).toHaveLength(3)

  // „Öffnen“ führt in das Fenster des Mietverhältnisses; sein Schließen zurück zur Liste der angelegten Schreiben
  // (Durchsicht S10), damit eines nach dem anderen gedruckt werden kann. Erst deren Schließen führt in die Übersicht.
  // Ein älteres Schreiben steht darüber: Angesprungen wird das angelegte
  stored = { t2: [{ ...viewOf('t2', 'Ben Kurz'), id: 'älter', effectiveFrom: '2024-02' }, viewOf('t2', 'Ben Kurz')] }
  fireEvent.click(within(done).getByRole('button', { name: 'Schreiben für Ben Kurz öffnen' }))
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Verlangen ab Februar 2027'), SLOW)
  const single = await screen.findByRole('dialog', { name: /^Mieterhöhung$|^Mieterhöhung[^ ]/ }, SLOW)
  expect(single.textContent).toContain('Ben Kurz')
  fireEvent.click(within(single).getAllByRole('button', { name: 'Schließen' })[0] ?? single)
  const list = await screen.findByRole('dialog', { name: /Mieterhöhung für mehrere Wohnungen/ }, SLOW)
  await within(list).findByText('2 Schreiben als Entwurf angelegt', undefined, SLOW)
  expect(within(list).getByRole('button', { name: 'Schreiben für Anna Alt öffnen' })).toBeTruthy()
  expect(within(list).getByText(/die Runde „Mieterhöhung November 2026“/)).toBeTruthy()
  fireEvent.click(within(list).getAllByRole('button', { name: 'Schließen' })[0] ?? list)
  await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
})

test('#1044 Gruppe: Lehnt der Server ab, ist nichts angelegt, die Meldung steht da und das Fenster bleibt', async () => {
  createStatus = 409
  const drawer = await openGroup()
  fill(drawer)
  const create = await within(drawer).findByRole('button', { name: '2 Schreiben als Entwurf anlegen' }, SLOW)
  await vi.waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false), SLOW)
  const plans = posted.filter((p) => p.path === '/api/rent-increase-group/plan').length
  fireEvent.click(create)
  expect(await within(drawer).findByText(/Geändert hat sich die Rechnung für Ben Kurz/, undefined, SLOW)).toBeTruthy()
  expect(within(drawer).queryByText(/Schreiben als Entwurf angelegt$/)).toBeNull()
  // Neu gerechnet
  await vi.waitFor(() => expect(posted.filter((p) => p.path === '/api/rent-increase-group/plan').length).toBeGreaterThan(plans), SLOW)
})

test('#1044 Gruppe: Schließen ohne Anlegen führt zurück in die Übersicht', async () => {
  const drawer = await openGroup()
  fireEvent.click(within(drawer).getAllByRole('button', { name: /^(Abbrechen|Schließen)$/ })[0] ?? drawer)
  await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
})

test('#1044 Durchsicht S6: Eine fehlgeschlagene Rechnung verschwindet mit der nächsten gelungenen', async () => {
  planFails = 1
  const drawer = await openGroup()
  expect(await within(drawer).findByText(/Der Server ist gerade beschäftigt/, undefined, SLOW)).toBeTruthy()
  fireEvent.change(within(drawer).getByLabelText(/^Vergleichsmiete je m² €/), { target: { value: '9,40' } })
  await vi.waitFor(() => expect(within(drawer).queryByText(/Der Server ist gerade beschäftigt/)).toBeNull(), SLOW)
})

// ---------- #1075 ----------

async function created() {
  const drawer = await openGroup()
  fill(drawer)
  const create = await within(drawer).findByRole('button', { name: '2 Schreiben als Entwurf anlegen' }, SLOW)
  await vi.waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false), SLOW)
  fireEvent.click(create)
  await within(drawer).findByText('2 Schreiben als Entwurf angelegt', undefined, SLOW)
  return drawer
}

test('#1075 Verlangte Miete je Zeile: Hinweis mit dem Höchstbetrag, geht in Rechnung und Anlegen, leer der Höchstbetrag', async () => {
  const drawer = await openGroup()
  const result = within(drawer).getByRole('table', { name: 'Ergebnis je Wohnung' })
  const line = (name: string) => within(result).getByText(`A, ${name}`).closest('tr') ?? result
  const field = await within(line('W1')).findByLabelText(/^Verlangte Miete €/, undefined, SLOW)
  expect(line('W1').textContent).toContain(`Leer heißt der Höchstbetrag von ${fmtEuro(55000)}.`)
  // „Nicht möglich“ ohne Eingabe: kein Feld
  expect(within(line('W3')).queryByLabelText(/^Verlangte Miete €/)).toBeNull()
  fireEvent.change(field, { target: { value: '520' } })
  await vi.waitFor(() => {
    const last = posted.filter((p) => p.path === '/api/rent-increase-group/plan').at(-1)?.body as { members: { tenancyId: string; requestedCents: number | null }[] } | undefined
    expect(last?.members.map((m) => m.requestedCents)).toEqual([52000, null, null])
  }, SLOW)
  // Eine unlesbare Eingabe steht als Meldung an ihrem Feld; die Rechnung wartet
  fireEvent.change(field, { target: { value: 'weniger' } })
  expect(await within(drawer).findByText(/Die Rechnung wartet auf Ihre Eingaben: Anna Alt, Verlangte Miete: Geben Sie einen Betrag in Euro ein/, undefined, SLOW)).toBeTruthy()
  fireEvent.change(field, { target: { value: '520' } })
  fill(drawer)
  const create = await within(drawer).findByRole('button', { name: '2 Schreiben als Entwurf anlegen' }, SLOW)
  await vi.waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false), SLOW)
  fireEvent.click(create)
  await within(drawer).findByText('2 Schreiben als Entwurf angelegt', undefined, SLOW)
  const body = posted.filter((p) => p.path === '/api/rent-increase-group')[0]?.body as { members: { requestedCents: number | null }[] }
  expect(body.members.map((m) => m.requestedCents)).toEqual([52000, null, null])
})

test('#1075 Alle Schreiben auf einmal drucken: ein Druck, je Schreiben ab neuer Seite, mit dem Stand von jetzt', async () => {
  window.print = vi.fn()
  const drawer = await created()
  const print = within(drawer).getByRole('button', { name: 'Alle 2 Schreiben drucken' })
  expect(within(drawer).getByText(/Ein Dokument, jedes Schreiben ab einer neuen Seite/)).toBeTruthy()
  await vi.waitFor(() => expect((print as HTMLButtonElement).disabled).toBe(false), SLOW)
  fireEvent.click(print)
  await vi.waitFor(() => expect(window.print).toHaveBeenCalledTimes(1), SLOW)
  // Neu geladen je Mietverhältnis
  expect(posted.filter((p) => /\/api\/tenancies\/t[12]\/rent-increases$/.test(p.path)).map((p) => p.path).sort()).toEqual(['/api/tenancies/t1/rent-increases', '/api/tenancies/t2/rent-increases'])
  // Mit dem Objekt der Zeile, wie jeder Aufruf an einem Mietverhältnis (Wächter objektBeimAendern.test.tsx)
  expect(urls.filter((u) => u.includes('/rent-increases?')).sort()).toEqual(['/api/tenancies/t1/rent-increases?property=objekt-1', '/api/tenancies/t2/rent-increases?property=objekt-1'])
  const sheet = document.body.querySelector('.rent-increase-print')
  const items = sheet ? [...sheet.querySelectorAll(':scope > .rent-increase-print-item')] : []
  expect(items.map((i) => i.querySelector('section.letter')?.getAttribute('aria-label'))).toEqual(['Schreiben an Anna Alt', 'Schreiben an Ben Kurz'])
  expect(document.body.classList.contains('print-rent-increase')).toBe(true)
  expect(document.title).toBe('Mieterhöhungen A')
})

test('#1075 Drucken: ein inzwischen gelöschter Entwurf fehlt und wird genannt; vor einem zu frühen fragt das Fenster', async () => {
  window.print = vi.fn()
  stored = { t2: [], t1: [viewOf('t1', 'Anna Alt', { state: 'notYet', earliestReceivedOn: '2027-01-04' })] }
  const drawer = await created()
  const print = within(drawer).getByRole('button', { name: 'Alle 2 Schreiben drucken' })
  await vi.waitFor(() => expect((print as HTMLButtonElement).disabled).toBe(false), SLOW)
  fireEvent.click(print)
  const question = await screen.findByRole('alertdialog', { name: 'Schreiben drucken?' }, SLOW)
  expect(question.textContent).toContain('Anna Alt: Nicht vor dem 04.01.2027 zugehen lassen.')
  expect(await screen.findByText(/Das Schreiben an Ben Kurz gibt es nicht mehr/, undefined, SLOW)).toBeTruthy()
  fireEvent.click(within(question).getByRole('button', { name: 'Drucken' }))
  await vi.waitFor(() => expect(window.print).toHaveBeenCalledTimes(1), SLOW)
  const sheet = document.body.querySelector('.rent-increase-print')
  expect(sheet?.querySelectorAll('.rent-increase-print-item')).toHaveLength(1)
})

// Durchsicht S1: Bis Logo und Briefpapier jedes Objekts geladen sind, ist der Druck gesperrt und nennt den Grund; vorher
// galt die leere Gestaltung vor der Antwort als geladen, und gedruckt wurde ohne Briefpapier.
test('#1075 Durchsicht S1: Drucken erst, wenn die Gestaltung geladen ist', async () => {
  window.print = vi.fn()
  let release = () => {}
  designGate = new Promise<void>((r) => { release = r })
  const drawer = await created()
  const print = within(drawer).getByRole('button', { name: 'Alle 2 Schreiben drucken' }) as HTMLButtonElement
  await new Promise((r) => setTimeout(r, 300))
  expect(print.disabled).toBe(true)
  expect(document.getElementById(print.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Logo und Briefpapier werden geladen …')
  release()
  await vi.waitFor(() => expect(print.disabled).toBe(false), SLOW)
})

// Durchsicht S2: Eine zu hohe verlangte Miete nimmt die Zeile nicht still heraus; das Anlegen nennt den Grund.
test('#1075 Durchsicht S2: eine verlangte Miete über dem Höchstbetrag hält das Anlegen auf', async () => {
  const drawer = await openGroup()
  const result = within(drawer).getByRole('table', { name: 'Ergebnis je Wohnung' })
  const line = (name: string) => within(result).getByText(`A, ${name}`).closest('tr') ?? result
  const field = await within(line('W1')).findByLabelText(/^Verlangte Miete €/, undefined, SLOW)
  fill(drawer)
  fireEvent.change(field, { target: { value: '700' } })
  const create = await within(drawer).findByRole('button', { name: /Schreiben als Entwurf anlegen$/ }, SLOW)
  await vi.waitFor(() => expect(document.getElementById(create.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(/^Anna Alt, Verlangte Miete: Die gewünschte Miete von 700,00 € liegt über dem Höchstbetrag/), SLOW)
  expect((create as HTMLButtonElement).disabled).toBe(true)
})

// Durchsicht C1, C4, C5 zu #1075: zwei Objekte, eines mit Briefpapier (Rand oben 45 mm: kein Platz für das Logo), eines
// ohne. Die Liste sagt vor dem Druck, dass ohne Briefpapier gedruckt wird; gedruckt wird ohne Briefpapier, und das Logo,
// das auf dem Papier keinen Platz hatte, kommt zurück. Fehlt eine Datei, sagt es die Liste, statt still ohne zu drucken.
const design = (over: Record<string, unknown>) => ({
  installation: { logo: null, paper: null, paperNext: 'same', paperNextFile: null, margins: { top: 45, right: 20, bottom: 30, left: 25 }, ...over }, property: null,
})
async function createdInTwoProperties() {
  // Briefpapier druckt nur ein Browser, der Ränder je Druckseite wiederholt (Chromium, `canPagePaper`)
  vi.stubGlobal('CSS', { supports: (property: string) => property === 'box-decoration-break' })
  vi.spyOn(navigator, 'vendor', 'get').mockReturnValue('Google Inc.')
  rows = [row(TENANCIES[0]!, 0), row(TENANCIES[1]!, 1, { propertyId: 'objekt-2', propertyName: 'B' }), ...rows.slice(2)]
  const drawer = await openGroup()
  for (const name of [/alle Änderungen der Kaltmiete in der Staffel/, /Alle sind Wohnraum/, /keine der Wohnungen gab es Fördermittel/, /In der Spalte „An“ stehen/]) {
    fireEvent.click(within(drawer).getByRole('checkbox', { name }))
  }
  for (const box of within(drawer).getAllByRole('checkbox', { name: /Im Briefkopf sind alle Vermieter/ })) fireEvent.click(box)
  within(drawer).getAllByRole('group', { name: /^Vergleichswohnung \d/ }).forEach((set, i) => {
    fireEvent.change(within(set).getByLabelText(/^Anschrift/), { target: { value: `Weg ${i + 1}` } })
    fireEvent.change(within(set).getByLabelText(/^Geschoss, Lage/), { target: { value: 'EG' } })
    fireEvent.change(within(set).getByLabelText(/^Fläche m²/), { target: { value: '60' } })
    fireEvent.change(within(set).getByLabelText(/^Miete je m² €/), { target: { value: '9,50' } })
  })
  for (const select of within(drawer).getAllByLabelText(/^Gibt es für die Gemeinde einen qualifizierten Mietspiegel/)) fireEvent.change(select, { target: { value: 'no' } })
  const create = await within(drawer).findByRole('button', { name: '2 Schreiben als Entwurf anlegen' }, SLOW)
  await vi.waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false), SLOW)
  fireEvent.click(create)
  await within(drawer).findByText('2 Schreiben als Entwurf angelegt', undefined, SLOW)
  return drawer
}

test('#1075 Durchsicht C5 und C1: verschiedenes Briefpapier, die Liste sagt es, gedruckt wird ohne, und jedes Logo druckt', async () => {
  window.print = vi.fn()
  designOf = {
    'objekt-1': design({ logo: { file: 'logo-a.png', type: 'png' }, paper: { file: 'papier-a.png', type: 'png' } }),
    'objekt-2': design({ logo: { file: 'logo-b.png', type: 'png' } }),
  }
  const drawer = await createdInTwoProperties()
  const print = within(drawer).getByRole('button', { name: 'Alle 2 Schreiben drucken' }) as HTMLButtonElement
  await vi.waitFor(() => expect(print.disabled).toBe(false), SLOW)
  expect(within(drawer).getByText('Ohne Briefpapier gedruckt')).toBeTruthy()
  expect(within(drawer).queryByText(/Logo oder Briefpapier fehlt/)).toBeNull()
  fireEvent.click(print)
  await vi.waitFor(() => expect(window.print).toHaveBeenCalledTimes(1), SLOW)
  const sheet = document.body.querySelector('.rent-increase-print') ?? expect.fail('kein Druck')
  expect(sheet.classList.contains('paper-print')).toBe(false)
  expect(sheet.querySelector('img.letter-paper')).toBeNull()
  const logos = [...sheet.querySelectorAll(':scope > .rent-increase-print-item')].map((i) => i.querySelector('.letter-logo img, img.letter-logo')?.getAttribute('src') ?? null)
  expect(logos).toEqual(['/api/letter-design/files/logo-a.png', '/api/letter-design/files/logo-b.png'])
})

test('#1075 Durchsicht C4: Fehlt das Logo eines Objekts, sagt es die Liste vor dem Druck', async () => {
  window.print = vi.fn()
  designOf = { 'objekt-2': design({ logo: { file: 'logo-b.png', type: 'png' } }) }
  missingFiles = ['logo-b.png']
  const drawer = await createdInTwoProperties()
  const print = within(drawer).getByRole('button', { name: 'Alle 2 Schreiben drucken' }) as HTMLButtonElement
  await vi.waitFor(() => expect(print.disabled).toBe(false), SLOW)
  const notice = within(drawer).getByText('Logo oder Briefpapier fehlt').closest('.notice-item') ?? expect.fail('kein Hinweis')
  expect(notice.textContent).toMatch(/B: Logo/)
  expect(notice.textContent).not.toMatch(/A: /)
  // Durchsicht Sollte 1: Ist die Datei wieder da, lädt „Erneut laden“ nach, ohne die Liste zu verlieren
  missingFiles = []
  fireEvent.click(within(notice as HTMLElement).getByRole('button', { name: 'Erneut laden' }))
  await vi.waitFor(() => expect(within(drawer).queryByText('Logo oder Briefpapier fehlt')).toBeNull(), SLOW)
  expect(within(drawer).getByRole('table', { name: 'Angelegte Schreiben' })).toBeTruthy()
  await vi.waitFor(() => expect(print.disabled).toBe(false), SLOW)
})

// Durchsicht Sollte 2: auch eine Datei, die der Server als fehlend meldet, und eine Anfrage, die scheitert
test('#1075 Durchsicht C4: fehlendes Briefpapier laut Server und eine gescheiterte Anfrage stehen in der Liste', async () => {
  window.print = vi.fn()
  designOf = { 'objekt-1': { ...design({}), missing: ['Briefpapier'] } }
  designFails = ['objekt-2']
  const drawer = await createdInTwoProperties()
  const print = within(drawer).getByRole('button', { name: 'Alle 2 Schreiben drucken' }) as HTMLButtonElement
  await vi.waitFor(() => expect(print.disabled).toBe(false), SLOW)
  const notice = within(drawer).getByText('Logo oder Briefpapier fehlt').closest('.notice-item') ?? expect.fail('kein Hinweis')
  expect(notice.textContent).toContain('A: Briefpapier; B: Logo und Briefpapier')
})

// Rückmeldung zu #1041: Eine Wohnung der Gruppe dient den anderen als Vergleich. Die Auswahl fragt mit allen Mitgliedern,
// der Hinweis sagt, dass ihre laufende Miete zählt, und nur die Zeile der Wohnung selbst ist gesperrt.
test('#1044 Vergleichswohnung aus der Gruppe: Hinweis, nur die eigene Zeile gesperrt, die anderen gehen', async () => {
  const drawer = await openGroup()
  await vi.waitFor(() => expect(urls.some((u) => u.startsWith('/api/rent-increase-group/comparables?tenancies=') && decodeURIComponent(u).endsWith('t1,t2,t3'))).toBe(true), SLOW)
  fill(drawer)
  const first = within(drawer).getAllByRole('group', { name: /^Vergleichswohnung \d/ })[0] ?? drawer
  const select = await within(first).findByLabelText('Aus Ihrem Bestand', undefined, SLOW)
  fireEvent.change(select, { target: { value: 'u2' } })
  expect(within(drawer).getByText(/Eine Vergleichswohnung gehört zu dieser Gruppe\. Genannt wird ihre laufende Miete/)).toBeTruthy()
  const result = within(drawer).getByRole('table', { name: 'Ergebnis je Wohnung' })
  const line = (name: string) => within(result).getByText(`A, ${name}`).closest('tr') ?? result
  await vi.waitFor(() => expect(line('W2').textContent).toContain('Nur einzeln'), SLOW)
  expect(line('W2').textContent).toContain('Legen Sie dieses Schreiben einzeln mit anderen Vergleichswohnungen an.')
  expect((within(line('W2')).getByRole('checkbox') as HTMLInputElement).disabled).toBe(true)
  // Die Auswahl fragt weiter mit allen Mitgliedern, auch wenn eine Zeile nicht angehakt ist
  expect(urls.filter((u) => u.startsWith('/api/rent-increase-group/comparables?')).every((u) => decodeURIComponent(u).endsWith('t1,t2,t3'))).toBe(true)
  // W1 bekommt sein Schreiben
  const create = await within(drawer).findByRole('button', { name: 'Ein Schreiben als Entwurf anlegen' }, SLOW)
  await vi.waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false), SLOW)
  fireEvent.click(create)
  await within(drawer).findByText(/^(1|Ein) Schreiben als Entwurf angelegt/, undefined, SLOW)
  const sent = posted.filter((p) => p.path === '/api/rent-increase-group').at(-1)?.body as { members: { tenancyId: string; include: boolean }[] }
  expect(sent.members.filter((m) => m.include).map((m) => m.tenancyId)).toEqual(['t1'])
})

// #1017: Im Programmfenster bekommt jeder Mieter eine Datei, mit dem Briefpapier seines Objekts; Rückfrage und Sperre gelten wie vor dem Druck.
function stubPdf(hold?: Promise<void>) {
  const written: { to: string[]; paper: boolean; numbers: boolean; consent: number }[] = []
  const pdf = {
    begin: vi.fn(async (request: { mode: string; names: string[] }) => ({ run: 'r', files: request.names.map((name) => ({ name, skip: false })) })),
    write: vi.fn(async () => {
      const sheet = document.body.querySelector('.rent-increase-print') ?? expect.fail('kein Blatt')
      written.push({
        to: [...sheet.querySelectorAll('section.letter:not(.rent-increase-consent)')].map((s) => s.getAttribute('aria-label') ?? ''),
        paper: sheet.classList.contains('paper-print'), numbers: document.querySelector('style[data-page-numbers]') !== null,
        consent: sheet.querySelectorAll('.rent-increase-consent').length,
      })
      await hold
    }),
    end: vi.fn(async () => ({})),
  }
  vi.stubGlobal('mietfuchsDesktop', { print: async () => {}, pdf })
  return { pdf, written }
}

test('#1017 Gruppe als PDF: je Mieter eine Datei mit Seitenzahl, nach der Rückfrage zu einem zu frühen Entwurf', async () => {
  window.print = vi.fn()
  stored = { t1: [viewOf('t1', 'Anna Alt', { state: 'notYet', earliestReceivedOn: '2027-01-04' })], t2: [viewOf('t2', 'Ben Kurz')] }
  const { pdf, written } = stubPdf()
  const drawer = await created()
  const save = within(drawer).getByRole('button', { name: 'Alle 2 als PDF speichern …' }) as HTMLButtonElement
  await vi.waitFor(() => expect(save.disabled).toBe(false), SLOW)
  fireEvent.click(save)
  const question = await screen.findByRole('alertdialog', { name: 'Schreiben als PDF speichern?' }, SLOW)
  expect(pdf.begin).not.toHaveBeenCalled()
  fireEvent.click(within(question).getByRole('button', { name: 'Speichern' }))
  await screen.findAllByText('2 Schreiben als PDF gespeichert.', undefined, SLOW)
  expect(pdf.begin.mock.calls[0]?.[0].mode).toBe('folder')
  expect(pdf.begin.mock.calls[0]?.[0].names).toEqual([expect.stringMatching(/^\d{4}-\d{2}_Mieterhöhung_W1_.+\.pdf$/), expect.stringMatching(/^\d{4}-\d{2}_Mieterhöhung_W2_.+\.pdf$/)])
  expect(written.map((w) => w.to)).toEqual([['Schreiben an Anna Alt'], ['Schreiben an Ben Kurz']])
  expect(written.every((w) => w.numbers && !w.paper && w.consent === 1)).toBe(true)
  expect(window.print).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(document.body.querySelector('.rent-increase-print')).toBeNull(), SLOW)
  expect(document.querySelector('style[data-page-numbers]')).toBeNull()
})

test('#1017 Gruppe als PDF bei verschiedenem Briefpapier: jede Datei mit dem Papier ihres Objekts', async () => {
  designOf = { 'objekt-1': design({ paper: { file: 'papier-a.png', type: 'png' } }), 'objekt-2': design({}) }
  const { written } = stubPdf()
  // jsdom lädt keine Bilder und kennt `decode` nicht
  Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: async () => {} })
  const drawer = await createdInTwoProperties()
  const save = within(drawer).getByRole('button', { name: 'Alle 2 als PDF speichern …' }) as HTMLButtonElement
  await vi.waitFor(() => expect(save.disabled).toBe(false), SLOW)
  expect(within(drawer).getByText(/Als PDF gespeichert behält jedes Schreiben das Briefpapier seines Objekts/)).toBeTruthy()
  fireEvent.click(save)
  await screen.findAllByText('2 Schreiben als PDF gespeichert.', undefined, SLOW)
  expect(written.map((w) => [w.paper, w.numbers])).toEqual([[true, false], [false, true]])
})

// Durchsicht #1017, M1: Wer hier schließt, bekam in der Datei des einen Mieters die Seite dahinter mit allen anderen.
test('#1017 Gruppe: während des Speicherns sind Schließen und „Öffnen“ gesperrt, „Speichern abbrechen“ nicht', async () => {
  let release = () => {}
  const { pdf, written } = stubPdf(new Promise<void>((resolve) => { release = resolve }))
  const drawer = await created()
  const save = within(drawer).getByRole('button', { name: 'Alle 2 als PDF speichern …' }) as HTMLButtonElement
  await vi.waitFor(() => expect(save.disabled).toBe(false), SLOW)
  fireEvent.click(save)
  await vi.waitFor(() => expect(pdf.write).toHaveBeenCalledTimes(1), SLOW)
  const buttons = [...within(drawer).getAllByRole('button', { name: 'Schließen' }), ...within(drawer).getAllByRole('button', { name: /^Schreiben für .* öffnen$/ })] as HTMLButtonElement[]
  expect(buttons).toHaveLength(4)
  expect(buttons.map((b) => b.disabled)).toEqual([true, true, true, true])
  fireEvent.keyDown(drawer, { key: 'Escape' })
  expect(drawer.isConnected).toBe(true)
  expect(document.body.querySelector('.rent-increase-print')).not.toBeNull()
  const stop = within(drawer).getByRole('button', { name: 'Speichern abbrechen' }) as HTMLButtonElement
  expect(stop.disabled).toBe(false)
  fireEvent.click(stop)
  release()
  await screen.findAllByText('Abgebrochen: 1 von 2 Schreiben als PDF gespeichert.', undefined, SLOW)
  expect(written).toHaveLength(1)
  await vi.waitFor(() => expect(buttons.map((b) => b.disabled)).toEqual([false, false, false, false]), SLOW)
})

const letter = (id: string, tenancyId: string, tenantName: string, roundId: string) => ({ id, tenancyId, tenantName, roundId, kind: 'comparison' as const, createdOn: '2026-11-20', receivedOn: null, effectiveFrom: '2027-02', fromCents: 50000, toCents: 55000, status: 'draft' as const, agreedCents: null, decidedOn: null, unitName: 'W', propertyId: 'objekt-1', propertyName: 'A', tenancyEnd: null, archivedOn: null, consent: null })
const twoRounds = (): RentIncreaseRounds => ({ today: '2026-11-20', rounds: [{ id: 'neu', name: 'Runde neu', createdOn: '2026-11-20' }, { id: 'alt', name: 'Runde alt', createdOn: '2023-01-01' }], letters: [letter('x1', 't1', 'Anna Alt', 'neu'), letter('x2', 't2', 'Ben Kurz', 'alt')] })

test('#1154 Runden: Einstieg im Überblick erst, wenn es eine gibt; „Öffnen“ und zurück in dieselbe Runde, „Schließen“ in den Überblick', async () => {
  const view = renderPage()
  const open = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Mieterhöhungen im Überblick' }, SLOW))
    const overview = await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
    await within(overview).findByText('Anna Alt', undefined, SLOW)
    return overview
  }
  expect(within(await open()).queryByRole('button', { name: /Runde/ })).toBeNull()
  view.unmount()
  // Mindestens zwei Schreiben, noch keine Runde: derselbe Platz, ein anderer Name; Filter und Gruppe fehlen weiter
  canFormRound = true
  const forming = renderPage()
  const overview = await open()
  expect(within(overview).getByRole('button', { name: 'Schreiben zu einer Runde zusammenfassen …' })).toBeTruthy()
  expect(within(overview).queryByRole('button', { name: 'Runden ansehen …' })).toBeNull()
  forming.unmount()
  canFormRound = false
  rounds = twoRounds()
  renderPage()
  fireEvent.click(within(await open()).getByRole('button', { name: 'Runden ansehen …' }))
  const drawer = await screen.findByRole('dialog', { name: /Runden der Mieterhöhung/ }, SLOW)
  fireEvent.change(await within(drawer).findByRole('combobox', { name: 'Runde' }, SLOW), { target: { value: 'alt' } })
  // Zwei Schreiben desselben Mieters: Angesprungen wird das der Zeile (Durchsicht S1)
  stored = { t2: [{ ...viewOf('t2', 'Ben Kurz'), id: 'jünger', effectiveFrom: '2028-02' }, { ...viewOf('t2', 'Ben Kurz'), id: 'x2' }] }
  fireEvent.click(within(drawer).getByRole('button', { name: 'Schreiben an Ben Kurz öffnen' }))
  const single = await screen.findByRole('dialog', { name: /^Mieterhöhung$|^Mieterhöhung[^ ]/ }, SLOW)
  expect(single.textContent).toContain('Ben Kurz')
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Verlangen ab Februar 2027'), SLOW)
  fireEvent.click(within(single).getAllByRole('button', { name: 'Schließen' })[0] ?? single)
  const again = await screen.findByRole('dialog', { name: /Runden der Mieterhöhung/ }, SLOW)
  expect((await within(again).findByRole<HTMLSelectElement>('combobox', { name: 'Runde' }, SLOW)).value).toBe('alt')
  fireEvent.click(within(again).getAllByRole('button', { name: 'Schließen' })[0] ?? again)
  await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
})

test('#1154 Durchsicht S2: aus einem anderen Objekt reist die Runde mit; das Schließen führt in sie zurück, dann in den Überblick', async () => {
  rounds = twoRounds()
  rounds.letters[1] = { ...rounds.letters[1]!, propertyId: 'objekt-2', propertyName: 'B' }
  const view = renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Mieterhöhungen im Überblick' }, SLOW))
  fireEvent.click(await screen.findByRole('button', { name: 'Runden ansehen …' }, SLOW))
  fireEvent.change(await screen.findByRole('combobox', { name: 'Runde' }, SLOW), { target: { value: 'alt' } })
  fireEvent.click(screen.getByRole('button', { name: 'Schreiben an Ben Kurz öffnen' }))
  const target = { kind: 'rentIncrease' as const, tenancyId: 't2', increaseId: 'x2', back: { comparison: '', roundId: 'alt' } }
  await vi.waitFor(() => expect(navigate).toHaveBeenLastCalledWith('stammdaten', target), SLOW)
  view.unmount()
  localStorage.clear()
  stored = { t2: [{ ...viewOf('t2', 'Ben Kurz'), id: 'x2' }] }
  renderPage(target)
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Verlangen ab Februar 2027'), SLOW)
  fireEvent.click(within(screen.getByRole('dialog', { name: /^Mieterhöhung/ })).getAllByRole('button', { name: 'Schließen' })[0] ?? document.body)
  expect((await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Runde' }, SLOW)).value).toBe('alt')
  fireEvent.click(within(screen.getByRole('dialog', { name: /Runden der Mieterhöhung/ })).getAllByRole('button', { name: 'Schließen' })[0] ?? document.body)
  await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
})
