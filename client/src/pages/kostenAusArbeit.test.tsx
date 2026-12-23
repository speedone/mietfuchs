// @vitest-environment jsdom
// „Kostenposition anlegen“ aus einer Arbeit (Praxisrunde B zu #801): Die Seite Kosten öffnet „Kostenposition anlegen“ vorbelegt
// (Reparatur nicht umlagefähig, der Wohnung zugeordnet, Handwerker), sagt woher und einen Wechsel des Zeitraums, legt über
// die bestehende Route an und verknüpft danach über `PUT /api/works/:id` mit dem frisch gelesenen Stand der Arbeit.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { CostItem, Tenancy, Unit } from '../types'
import type { WorkEntry } from '../../../shared/types.ts'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import { workInvoiceStart } from '../workInvoice'
import Kosten from './Kosten'

const UNITS: Unit[] = [
  { id: 'u1', propertyId: 'objekt-1', name: '1. OG links', areaM2: 80, participates: true },
  { id: 'u2', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true },
]
const YEAR = new Date().getFullYear() - 1
const work: WorkEntry = {
  id: 'w1', propertyId: 'objekt-1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: `${YEAR}-06-18`,
  contractor: 'Sanitär Klein', byCommunity: false, description: 'Leitung im Bad', note: null, damageId: 's1', costItemIds: ['alt'], dutyEquipmentIds: [],
}
let sent: { url: string; method: string; body: Record<string, unknown> }[]
let worksFail: boolean
let existing: CostItem[]

beforeEach(() => {
  sent = []
  worksFail = false
  existing = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (method !== 'GET') {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      sent.push({ url, method, body })
      if (path === '/api/costItems/split/preview') {
        return json({ parts: [
          { period: `${YEAR}-01`, label: String(YEAR), days: 184, amountCents: 60000, labor35aCents: null, description: 'Leitung', needsTaxYear: false, closed: false, startYear: YEAR, endYear: YEAR },
          { period: `${YEAR + 1}-01`, label: String(YEAR + 1), days: 181, amountCents: 64000, labor35aCents: null, description: 'Leitung', needsTaxYear: false, closed: false, startYear: YEAR + 1, endYear: YEAR + 1 },
        ] })
      }
      if (method === 'POST' && path === '/api/costItems/split') return json([{ ...body, id: 'teil-1' }, { ...body, id: 'teil-2' }], 201)
      if (method === 'POST' && path === '/api/costItems') return json({ ...body, id: 'neu-1', propertyId: 'objekt-1' }, 201)
      if (method === 'PUT' && path.startsWith('/api/costItems/')) return json({ ...existing[0], ...body })
      if (method === 'PUT' && path.startsWith('/api/works/')) return worksFail ? json({ error: 'Inzwischen geändert.', stale: true }, 409) : json(work)
      return json({ ok: true })
    }
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === '/api/works') return json([work])
    if (path === '/api/costItems') return json(existing)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderPage(refund = false, periodNote: string | null = null, tenancies: Tenancy[] = []) {
  const onDone = vi.fn()
  const onBack = vi.fn()
  const start = { ...workInvoiceStart(work, { title: 'Wasserfleck an der Decke Bad' }, refund), periodNote }
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Kosten units={UNITS} settings={null} tenancies={tenancies} workStart={start} onWorkStartDone={onDone} onBackToWork={onBack} onOpenInbox={() => {}}
            renderThumb={() => Promise.resolve('')} readReceiptText={async () => ''} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  return { onDone, onBack, start }
}
const select = (box: HTMLElement, label: RegExp) => within(box).getByLabelText(label) as HTMLSelectElement

test('Rechnung einer Reparatur: vorbelegt und sichtbar, angelegt über /api/costItems, dann mit der Arbeit verknüpft; zurück zum Schaden', async () => {
  const { onDone, onBack, start } = renderPage(false, 'Das Abrechnungsjahr ist jetzt 2025, das Jahr der Arbeit; vorher war 2026 gewählt.')
  const box = await screen.findByRole('dialog', { name: 'Kostenposition anlegen' })
  expect(onDone).toHaveBeenCalledTimes(1)
  expect(within(box).getByText(/^Rechnung zur Arbeit „Reparatur vom 18\.06\./)).toBeTruthy()
  expect(within(box).getByText(/Das Abrechnungsjahr ist jetzt 2025/)).toBeTruthy()
  expect(select(box, /Kostenart/i).value).toBe('Nicht umlagefähig')
  expect(select(box, /Kostenart/i).selectedOptions[0]?.value).toBe('Nicht umlagefähig')
  for (const s of within(box).getAllByRole('combobox') as HTMLSelectElement[]) expect(s.selectedOptions[0]?.value).toBe(s.value)
  expect((within(box).getByLabelText(/Rechnungssteller/i) as HTMLInputElement).value).toBe('Sanitär Klein')
  fireEvent.change(within(box).getByLabelText(/^Betrag/i), { target: { value: '1.200,00' } })
  fireEvent.click(within(box).getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(sent.some((r) => r.method === 'PUT' && r.url.startsWith('/api/works/w1'))).toBe(true))
  expect(sent.find((r) => r.method === 'POST')?.body).toMatchObject({ category: 'Nicht umlagefähig', amountCents: 120000, vendor: 'Sanitär Klein', description: 'Reparatur: Leitung im Bad', key: 'direct', directUnitId: 'u1' })
  expect(sent.find((r) => r.method === 'PUT')?.body).toMatchObject({ costItemIds: ['alt', 'neu-1'], ifUnchanged: { id: 'w1' } })
  const back = await screen.findByRole('button', { name: 'Zurück zum Schaden' })
  expect(back.closest('[role="status"]')?.textContent).toContain('ist angelegt und mit der Arbeit verknüpft.')
  fireEvent.click(back)
  expect(onBack).toHaveBeenCalledWith(start)
})

test('Erstattung der Versicherung: Gutschrift nicht umlagefähig; scheitert das Verknüpfen, sagt es der Satz mit dem Weg', async () => {
  worksFail = true
  renderPage(true)
  const box = await screen.findByRole('dialog', { name: 'Kostenposition anlegen' })
  expect(within(box).getByText(/Tragen Sie den Betrag mit Minus ein/)).toBeTruthy()
  expect(within(box).queryByText(/Abrechnungsjahr ist jetzt/)).toBeNull()
  expect(select(box, /Kostenart/i).value).toBe('Nicht umlagefähig')
  fireEvent.change(within(box).getByLabelText(/^Betrag/i), { target: { value: '-300,00' } })
  fireEvent.click(within(box).getByRole('button', { name: /^Anlegen$/ }))
  const status = await screen.findByText(/ist angelegt, aber nicht mit der Arbeit verknüpft/)
  expect(status.textContent).toContain('im Fenster der Arbeit unter „Kosten“')
  expect(sent.find((r) => r.method === 'POST')?.body).toMatchObject({ amountCents: -30000, description: 'Erstattung der Versicherung: Wasserfleck an der Decke Bad' })
})

test('Durchsicht S1: über zwei Zeiträume aufgeteilt, hängen beide Teile an der Arbeit (ein PUT mit beiden Kennungen)', async () => {
  renderPage()
  const box = await screen.findByRole('dialog', { name: 'Kostenposition anlegen' })
  fireEvent.change(within(box).getByLabelText(/^Betrag/i), { target: { value: '1.240,00' } })
  fireEvent.change(within(box).getByLabelText(/Leistungszeitraum/), { target: { value: `${YEAR}-07-01` } })
  fireEvent.change(within(box).getByLabelText(/^bis$/), { target: { value: `${YEAR + 1}-06-30` } })
  fireEvent.click(within(box).getByRole('button', { name: /^Anlegen$/ }))
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Rechnung aufteilen?' })).getByRole('button', { name: 'Aufteilen und speichern' }))
  await waitFor(() => expect(sent.some((r) => r.method === 'PUT' && r.url.startsWith('/api/works/w1'))).toBe(true))
  const puts = sent.filter((r) => r.method === 'PUT' && r.url.startsWith('/api/works/'))
  expect(puts).toHaveLength(1)
  expect(puts[0]?.body).toMatchObject({ costItemIds: ['alt', 'teil-1', 'teil-2'], ifUnchanged: { id: 'w1' } })
})

test('Durchsicht S2: „Stattdessen … bearbeiten“ aus der Arbeit verknüpft die vorhandene Position beim Speichern', async () => {
  existing = [{ id: 'da', propertyId: 'objekt-1', period: `${YEAR}-01`, category: 'Nicht umlagefähig', description: 'Reparatur: Leitung im Bad', vendor: 'Sanitär Klein', amountCents: 120000, key: 'direct', directUnitId: 'u1' } as CostItem]
  renderPage()
  const box = await screen.findByRole('dialog', { name: 'Kostenposition anlegen' })
  fireEvent.change(within(box).getByLabelText(/^Betrag/i), { target: { value: '1.200,00' } })
  fireEvent.click(within(box).getByRole('button', { name: /^Anlegen$/ }))
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Dieselbe Rechnung?' })).getByRole('button', { name: /Stattdessen/ }))
  const edit = await screen.findByRole('dialog', { name: 'Kostenposition bearbeiten' })
  fireEvent.click(within(edit).getByRole('button', { name: /^Speichern$/ }))
  await waitFor(() => expect(sent.some((r) => r.method === 'PUT' && r.url.startsWith('/api/works/w1'))).toBe(true))
  expect(sent.find((r) => r.method === 'PUT' && r.url.startsWith('/api/works/'))?.body).toMatchObject({ costItemIds: ['alt', 'da'] })
  expect((await screen.findByRole('button', { name: 'Zurück zum Schaden' })).closest('[role="status"]')?.textContent).toContain('ist gespeichert und mit der Arbeit verknüpft.')
})

test('#1125: Mieter mit Klausel vorgewählt und gesagt; ein Mieter einer anderen Wohnung bekommt einen Hinweis, keine Sperre', async () => {
  const tenancy = (id: string, unitId: string, tenantName: string): Tenancy => ({
    id, unitId, tenantName, persons: 1, personHistory: [], start: `${YEAR - 2}-01-01`, end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [],
    smallRepair: { perRepairCents: 10000, yearCents: 15000 },
  })
  renderPage(false, null, [tenancy('t1', 'u1', 'Becker'), tenancy('t2', 'u2', 'Aksoy')])
  const box = await screen.findByRole('dialog', { name: 'Kostenposition anlegen' })
  expect(select(box, /^Mieter/).value).toBe('t1')
  expect((within(box).getByLabelText(/^Tag der Reparatur/) as HTMLInputElement).value).toBe(`${YEAR}-06-18`)
  expect(within(box).getByText(/ist Becker vorgewählt/)).toBeTruthy()
  expect(within(box).queryByText(/wohnt in „/)).toBeNull()
  fireEvent.change(select(box, /^Mieter/), { target: { value: 't2' } })
  expect(within(box).getByText(/Aksoy wohnt in „EG“, die Position gehört zu „1\. OG links“/)).toBeTruthy()
  fireEvent.change(within(box).getByLabelText(/^Betrag/), { target: { value: '80,00' } })
  fireEvent.click(within(box).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((s) => s.url.startsWith('/api/costItems') && s.method === 'POST')).toBe(true))
  expect(sent.find((s) => s.url.startsWith('/api/costItems'))?.body.smallRepair).toEqual({ tenancyId: 't2', repairedOn: `${YEAR}-06-18` })
})

test('„Der Betrag ist nur der Zinsanteil“ benennt um und setzt den Fokus ins Feld „Beschreibung“ (#1207)', async () => {
  renderPage()
  const field = await screen.findByRole('textbox', { name: /^Beschreibung/ })
  fireEvent.change(field, { target: { value: 'Kreditrate Januar' } })
  fireEvent.click(screen.getByRole('button', { name: 'Der Betrag ist nur der Zinsanteil' }))
  expect(field).toHaveProperty('value', 'Zinsanteil Kreditrate Januar')
  expect(document.activeElement).toBe(field)
  expect(screen.queryByRole('button', { name: 'Der Betrag ist nur der Zinsanteil' })).toBeNull()
})
