// @vitest-environment jsdom
// „Forderung anlegen“ aus Meldung, Schaden und Arbeit (#1125): Die Fenster der Seite „Ausstattung & Wartung“ springen mit
// Vorbelegung ins Mietkonto, dort wird angelegt, und die Bestätigung führt zurück. Regeln in claimStart.test.ts.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { CostItem, Damage, TenantClaimView, WorkEntry } from '../../../shared/types.ts'
import type { ClaimStart } from '../claimStart'
import { UIProvider } from '../components/feedback'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import type { Tenancy, Unit } from '../types'
import Mietkonto from './Mietkonto'
import Wartung from './Wartung'

const units = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }] as Unit[]
const tenancies = [{ id: 't1', unitId: 'u1', tenantName: 'Becker', start: '2024-01-01', end: null, baseRents: [], prepayments: [] }] as unknown as Tenancy[]
const request: Damage = {
  id: 'm1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: 't1', noticedOn: '2026-03-01', reportedBy: null, title: 'Schlüssel verloren',
  description: null, cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: 'request',
}
const damage: Damage = { ...request, id: 's1', title: 'Balkontür beschädigt', cause: 'tenant', kind: null }
const worn: Damage = { ...damage, id: 's2', title: 'Fuge gerissen', cause: 'wear' }
const work: WorkEntry = {
  id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-03-10', contractor: null, byCommunity: false,
  description: 'Zylinder getauscht', note: null, damageId: 'm1', costItemIds: ['c1'], dutyEquipmentIds: [],
}
const item = { id: 'c1', propertyId: 'p1', year: 2026, period: '2026-01', category: 'Nicht umlagefähig', description: 'Zylinder', amountCents: 18000 } as unknown as CostItem
const claim: TenantClaimView = {
  designation: 'forderung:f1', tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', kind: 'damage', label: 'Schaden: Balkontür beschädigt', date: '2026-03-12',
  amountCents: 20000, paidCents: 0, openCents: 20000, payments: [], claimId: 'f1', reason: 'Balkontür beschädigt', damageId: 's1',
}
let claims: TenantClaimView[]
let sent: { url: string; method: string; body: Record<string, unknown> }[]
let rejectSave: boolean
beforeEach(() => {
  claims = []
  sent = []
  rejectSave = false
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (method !== 'GET') {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      sent.push({ url, method, body })
      if (rejectSave) return json({ error: 'Abgelehnt.' }, 400)
      return json({ ...(path.endsWith('/s1') ? damage : request), ...body, id: path.split('/').at(-1) })
    }
    if (path.startsWith('/api/rentledger/')) return json({ year: Number(path.split('/').at(-1)), rows: [], carriedOnly: [], settlementOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 } })
    const answers: Record<string, unknown> = {
      '/api/duties': { today: '2026-04-20', items: [] }, '/api/damages': [request, damage, worn], '/api/works': [work], '/api/costItems': [item],
      '/api/tenant-claims': { claims, stale: [] }, '/api/tenancies': tenancies, '/api/units': units, '/api/settlement-claims': { claims: [], unassigned: [] },
      '/api/properties': [{ id: 'p1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
    }
    return json(answers[path] ?? [])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

function page() {
  const onNavigate = vi.fn()
  const onOpenClaim = vi.fn()
  render(<PeriodProvider><PropertyProvider><UIProvider><Wartung units={units} tenancies={tenancies} onNavigate={onNavigate} onOpenClaim={onOpenClaim} /></UIProvider></PropertyProvider></PeriodProvider>)
  return { onNavigate, onOpenClaim }
}
async function openRow(name: RegExp) {
  fireEvent.click(await screen.findByRole('tab', { name: 'Erledigt & Schäden' }))
  const table = await screen.findByRole('table', { name: 'Erledigt & Schäden' })
  fireEvent.click(within(table).getByRole('button', { name }))
  return screen.findByRole('dialog')
}
const startOf = (fn: ReturnType<typeof vi.fn>): ClaimStart => fn.mock.calls[0]?.[1].start

test('Meldung: springt vorbelegt ins Mietkonto, das Fenster ist zu, gespeichert wurde nichts', async () => {
  const { onNavigate } = page()
  const box = await openRow(/Bearbeiten: Schlüssel verloren/)
  fireEvent.click(within(box).getByRole('button', { name: 'Forderung anlegen' }))
  await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1))
  expect(onNavigate.mock.calls[0]?.[0]).toBe('mietkonto:zahlungen')
  expect(startOf(onNavigate).form).toMatchObject({ tenancyId: 't1', kind: '', damageId: '', amount: '180,00', reason: 'Schlüssel verloren' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(sent).toEqual([])
})

test('Schaden: nur bei „durch den Mieter“; geändert wird zuerst gespeichert, eine Ablehnung bleibt im Fenster', async () => {
  const { onNavigate } = page()
  const box = await openRow(/Bearbeiten: Fuge gerissen/)
  expect(within(box).queryByText('Forderung an den Mieter')).toBeNull()
  fireEvent.change(within(box).getByLabelText(/^Ursache/), { target: { value: 'tenant' } })
  const button = within(box).getByRole('button', { name: 'Speichern und Forderung anlegen' })
  rejectSave = true
  fireEvent.click(button)
  expect((await within(box).findAllByText(/Abgelehnt/)).length).toBeGreaterThan(0)
  expect(onNavigate).not.toHaveBeenCalled()
  rejectSave = false
  fireEvent.click(button)
  await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1))
  expect(sent.at(-1)).toMatchObject({ method: 'PUT', body: { cause: 'tenant' } })
})

test('Arbeit zu einer Meldung: dieselbe Vorbelegung, zurück zur Meldung', async () => {
  const { onNavigate } = page()
  const box = await openRow(/Bearbeiten: Reparatur am 10.03.2026/)
  fireEvent.click(within(box).getByRole('button', { name: 'Forderung anlegen' }))
  await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1))
  expect(startOf(onNavigate)).toMatchObject({ form: { amount: '180,00', reason: 'Schlüssel verloren' }, origin: { kind: 'damage', id: 'm1', label: 'Zurück zur Meldung' } })
})

test('vorhandene Forderung: genannt, statt einer zweiten der Weg zu ihr im Jahr ihres Datums', async () => {
  claims = [claim]
  const { onNavigate, onOpenClaim } = page()
  const box = await openRow(/Bearbeiten: Balkontür beschädigt/)
  expect(await within(box).findByText(/Dazu steht schon eine Forderung im Mietkonto/)).toBeTruthy()
  expect(within(box).queryByRole('button', { name: 'Forderung anlegen' })).toBeNull()
  fireEvent.click(within(box).getByRole('button', { name: 'Im Mietkonto öffnen' }))
  await waitFor(() => expect(onOpenClaim).toHaveBeenCalledWith('p1', 2026))
  expect(onNavigate).not.toHaveBeenCalled()
})

test('Mietkonto: Formular vorbelegt mit Herkunft, angelegt erst mit „Anlegen“, danach der Weg zurück', async () => {
  const onNavigate = vi.fn()
  const start: ClaimStart = {
    form: { tenancyId: 't1', kind: '', date: '2026-04-20', amount: '180,00', reason: 'Schlüssel verloren', damageId: '', taxable: true, note: '' },
    notice: 'Vorschlag aus der Rechnung.', origin: { kind: 'damage', id: 'm1', label: 'Zurück zur Meldung' },
  }
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={{ kind: 'newClaim', start }} onFocusDone={() => {}} onNavigate={onNavigate} /></UIProvider></PropertyProvider></PeriodProvider>)
  const box = await screen.findByRole('dialog', { name: 'Forderung anlegen' })
  expect(within(box).getByText('Vorschlag aus der Rechnung.')).toBeTruthy()
  expect((within(box).getByLabelText(/^Betrag/) as HTMLInputElement).value).toBe('180,00')
  expect(sent).toEqual([])
  fireEvent.change(within(box).getByLabelText(/^Art/), { target: { value: 'key' } })
  fireEvent.click(within(box).getByRole('button', { name: 'Anlegen' }))
  const back = await screen.findByRole('button', { name: 'Zurück zur Meldung' })
  expect(sent).toHaveLength(1)
  expect(sent[0]?.body).toMatchObject({ kind: 'key', amountCents: 18000, tenancyId: 't1', damageId: null })
  expect(document.activeElement).toBe(back)
  fireEvent.click(back)
  expect(onNavigate).toHaveBeenCalledWith('wartung', { kind: 'damage', id: 'm1' })
})

test('Liste drucken: das Blatt mit den gesetzten Filtern, ohne Knöpfe; offene Meldungen eigens', async () => {
  page()
  fireEvent.click(await screen.findByRole('tab', { name: 'Erledigt & Schäden' }))
  await screen.findByRole('table', { name: 'Erledigt & Schäden' })
  fireEvent.click(screen.getByLabelText(/Nur Schäden und Meldungen/))
  fireEvent.click(screen.getByRole('button', { name: /Liste drucken/ }))
  const sheet = await waitFor(() => document.querySelector<HTMLElement>('.list-print') ?? expect.fail('Blatt fehlt'))
  expect(document.body.classList.contains('print-list')).toBe(true)
  expect(sheet.textContent).toContain('Haus')
  expect(sheet.textContent).toContain('nur Schäden und Meldungen')
  expect(sheet.querySelectorAll('tbody tr')).toHaveLength(3)
  expect(sheet.textContent).not.toContain('Zylinder getauscht')
  expect(sheet.querySelector('button')).toBeNull()
})
