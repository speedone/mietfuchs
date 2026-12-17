// @vitest-environment jsdom
// Umsatzsteuer am Mietverhältnis in den Stammdaten (#316, Plan S1-4.2): An einer Wohnung erscheint nichts; an Gewerbe
// zeigt jedes Auswahlfeld den gespeicherten Wert; ein Mietverhältnis ohne Umsatzsteuer schickt keinen Schlüssel dazu;
// beim Kleinunternehmer fragt die Seite nach und schickt danach `waiveSmallBusiness`.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Settings, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import { PARKING_STATUS_REGULAR, PARKING_STATUS_SMALL_BUSINESS, VAT_AGREED_LABEL, VAT_ON_TOP_LABEL, VAT_PARKING_LABEL, vatUsageLabel } from '../vatForm'
import Stammdaten from './Stammdaten'

vi.setConfig({ testTimeout: 30000 })
const SLOW = { timeout: 8000 }

const FLAT: Unit = { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true, kind: 'wohnung' }
const SHOP: Unit = { id: 'u2', propertyId: 'objekt-1', name: 'Laden', areaM2: 80, participates: true, kind: 'gewerbe' }
const PARKING: Unit = { id: 'u3', propertyId: 'objekt-1', name: 'Stellplatz 4', areaM2: 0, participates: false, kind: 'stellplatz' }
const base = (id: string, unitId: string): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2026-01-01', persons: 1 }], start: '2026-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 50000 }],
})
const YEAR = new Date().getFullYear()
const OPTED: Tenancy = {
  ...base('t2', 'u2'),
  vat: [{ from: '2026-01', treatment: 'opted', onTop: 'unknown', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }],
  vatConfirmations: [{ year: YEAR, answer: 'no', areaM2: null, confirmedOn: `${YEAR}-01-10` }],
}

let sent: { url: string; method: string; body: Record<string, unknown> }[] = []
let refuseOnce = false
let refuseParking = false

beforeEach(() => {
  sent = []
  refuseOnce = false
  refuseParking = false
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    const method = init?.method ?? 'GET'
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (method !== 'GET') {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      sent.push({ url: path, method, body })
      if (refuseParking && body.vatStatusAnswer === undefined) return json({ error: 'Am 01.01.2026 ist in den Einstellungen kein Status zur Umsatzsteuer eingetragen. Sind Sie Kleinunternehmer oder regelbesteuert?', parkingStatus: true }, 409)
      if (refuseOnce && body.waiveSmallBusiness !== true) return json({ error: 'Am 01.01.2026 sind Sie in den Einstellungen Kleinunternehmer. Mit einer Option sind Sie kein Kleinunternehmer (§ 19 Abs. 1 Satz 2 UStG).', smallBusiness: true }, 409)
      return json({ ok: true })
    }
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    return json([])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Regelbesteuert seit 2020: Die Option gilt in jedem Monat (der Umstieg stellt nur solche Monate um).
const REGULAR: Settings = { houseName: '', address: '', landlordName: '', iban: '', paymentDeadlineDays: 30, ollamaUrl: '', ollamaModel: '', vatStatus: [{ from: '2020-01-01', status: 'regular' }] }

function page(tenancies: Tenancy[], settings: Settings | null = null) {
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Stammdaten units={[FLAT, SHOP, PARKING]} tenancies={tenancies} settings={settings} reload={async () => {}} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
}

async function openForm(name: string) {
  const buttons = await screen.findAllByRole('button', { name: /^Mietverhältnis bearbeiten/ }, SLOW)
  const row = buttons.find((b) => b.closest('tr')?.textContent?.includes(name)) ?? buttons[0]
  fireEvent.click(row ?? document.body)
  return screen.findByRole('dialog', undefined, SLOW)
}

test('an einer Wohnung keine Frage zur Umsatzsteuer, und kein Schlüssel im Rumpf', async () => {
  page([base('t1', 'u1')])
  const form = await openForm('Mieter t1')
  expect(within(form).queryByText(VAT_AGREED_LABEL)).toBeNull()
  fireEvent.click(within(form).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent.length).toBe(1), SLOW)
  const body = sent[0]?.body ?? {}
  expect('vat' in body || 'vatConfirmations' in body || 'prepaymentInvoiced' in body).toBe(false)
})

test('an Gewerbe zeigt jedes Auswahlfeld den gespeicherten Wert', async () => {
  page([OPTED])
  const form = await openForm('Mieter t2')
  const select = (label: string) => within(form).getByLabelText(label) as HTMLSelectElement
  expect(select(VAT_AGREED_LABEL).value).toBe('yes')
  expect(select(VAT_ON_TOP_LABEL).value).toBe('unknown')
  expect(select(vatUsageLabel(YEAR)).value).toBe('no')
  for (const s of within(form).getAllByRole('combobox') as HTMLSelectElement[]) {
    expect([...s.options].some((o) => o.value === s.value), `Auswahl ${s.id}`).toBe(true)
  }
})

test('Kleinunternehmer: die Seite fragt nach und schickt den Verzicht mit', async () => {
  refuseOnce = true
  page([OPTED])
  const form = await openForm('Mieter t2')
  fireEvent.click(within(form).getByRole('button', { name: /^Speichern$/ }))
  const question = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(question.textContent).toMatch(/§ 19 Abs\. 1 Satz 2 UStG/)
  fireEvent.click(within(question).getByRole('button', { name: 'Ja, verzichtet' }))
  await vi.waitFor(() => expect(sent.some((x) => x.body.waiveSmallBusiness === true)).toBe(true), SLOW)
  expect(sent[0]?.body.vat).toEqual(OPTED.vat)
})

test('S1-4.4: „kommt hinzu“ mit brutto erfassten Beträgen bietet den Umstieg an, „Auf netto umstellen“ schickt den Monat', async () => {
  const gross: Tenancy = {
    ...base('t3', 'u2'), baseRents: [{ from: '2026-01', monthlyCents: 238000 }],
    vat: [{ from: '2026-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }],
  }
  page([gross, OPTED], REGULAR)
  // Nur am Mietverhältnis mit brutto erfassten Beträgen.
  const open = await screen.findAllByRole('button', { name: /Beträge auf netto umstellen/ }, SLOW)
  expect(open).toHaveLength(1)
  fireEvent.click(open[0] ?? document.body)
  const drawer = await screen.findByRole('dialog', undefined, SLOW)
  const row = within(drawer).getByRole('row', { name: /Kaltmiete/ })
  expect(row.textContent).toContain('2.380,00')
  expect(row.textContent).toContain('2.000,00')
  expect(row.textContent).toContain('380,00')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Auf netto umstellen' }))
  await vi.waitFor(() => expect(sent.length).toBe(1), SLOW)
  expect(sent[0]?.url).toBe('/api/tenancies/t3/vat-convert')
  expect(sent[0]?.method).toBe('PUT')
  expect(sent[0]?.body).toEqual({ from: '2026-01' })
})

test('Durchsicht S1-4: ohne Status zur Umsatzsteuer ist nichts umzustellen, das Fenster nennt den Grund', async () => {
  const gross: Tenancy = {
    ...base('t3', 'u2'), baseRents: [{ from: '2026-01', monthlyCents: 238000 }],
    vat: [{ from: '2026-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }],
  }
  page([gross])
  const [open] = await screen.findAllByRole('button', { name: /Beträge auf netto umstellen/ }, SLOW)
  fireEvent.click(open ?? document.body)
  const drawer = await screen.findByRole('dialog', undefined, SLOW)
  expect(drawer.textContent).toContain('Umstellen lässt sich hier nichts')
  expect(drawer.textContent).toContain('Ab Januar 2026: Für diese Monate ist bei Ihnen kein Status zur Umsatzsteuer eingetragen.')
  expect(within(drawer).queryByRole('button', { name: /^Speichern$/ })).toBeNull()
})

// #890: Stellplatz mit Umsatzsteuer ohne Status. Der Server fragt „Kleinunternehmer oder regelbesteuert?“; die Seite stellt
// die Frage mit beiden Antworten und schickt die gewählte als `vatStatusAnswer`. Abbrechen speichert nichts.
const PARKED: Tenancy = {
  ...base('t4', 'u3'), baseRents: [{ from: '2026-01', monthlyCents: 5000 }],
  vat: [{ from: '2026-01', treatment: 'parking', onTop: 'no', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }],
}
for (const [button, answer] of [[PARKING_STATUS_SMALL_BUSINESS, 'smallBusiness'], [PARKING_STATUS_REGULAR, 'regular'], ['Abbrechen', null]] as const) {
  test(`Stellplatz ohne Status: Rückfrage, Antwort „${button}“`, async () => {
    refuseParking = true
    page([{ ...PARKED, vat: [] }])
    const form = await openForm('Mieter t4')
    const select = within(form).getByLabelText(VAT_PARKING_LABEL) as HTMLSelectElement
    expect(select.value).toBe('no')
    fireEvent.change(select, { target: { value: 'yes' } })
    fireEvent.change(within(form).getByLabelText(VAT_ON_TOP_LABEL), { target: { value: 'no' } })
    fireEvent.click(within(form).getByRole('button', { name: /^Speichern$/ }))
    const question = await screen.findByRole('alertdialog', undefined, SLOW)
    expect(question.textContent).toMatch(/Kleinunternehmer oder regelbesteuert/)
    fireEvent.click(within(question).getByRole('button', { name: button }))
    if (answer === null) {
      await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
      expect(sent).toHaveLength(1)
      return
    }
    await vi.waitFor(() => expect(sent).toHaveLength(2), SLOW)
    expect(sent[1]?.body.vatStatusAnswer).toBe(answer)
    expect(sent[1]?.body.vat).toEqual(PARKED.vat)
  })
}
