// @vitest-environment jsdom
// Zwei Fenster bearbeiten denselben eigenen Termin oder dieselbe Einstellung einer Prüfung (Durchsicht S1, Muster
// pages/gleichzeitigBearbeiten.test.tsx): Das Fenster holt den Stand beim Öffnen frisch, schickt ihn als `ifUnchanged` mit
// und zeigt die Ablehnung des Servers im Fuß. Eine Prüfung ohne gespeicherte Einstellung schickt den leeren Stand.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import type { CustomReminder } from '../../../shared/types.ts'
import { UIProvider } from './feedback'
import DutySettingsDrawer from './DutySettingsDrawer'
import ReminderDrawer from './ReminderDrawer'

const STALE = 'Der Termin wurde inzwischen geändert. Gespeichert wurde nichts.'
const REMINDER: CustomReminder = { id: 'r1', propertyId: 'p1', unitId: null, equipmentId: null, title: 'Dachrinne reinigen', dueOn: '2027-01-31', anchorDay: 31, repeatMonths: 12, note: null, doneOn: null, damageId: null }
const DUTY: DutyListItem = {
  id: 'lift:elevator.main', equipmentId: 'lift', dutyKey: 'elevator.main', title: 'Hauptprüfung des Aufzugs', rank: 'due', lawParam: 'x',
  applies: 'yes', intervalMonths: 24, calendarYears: false, lastDoneOn: null, nextDue: null, latestDue: null, responsible: 'landlord',
  costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Aufzug', kindLabel: 'Aufzug', unitId: null, unitName: null, meterId: null,
  norm: 'BetrSichV', setting: null,
}

let sent: { url: string; method: string; body: Record<string, unknown> | null }[]
let reminders: CustomReminder[]
let duties: DutyListItem[]
let putStatus: number
beforeEach(() => {
  sent = []
  reminders = [{ ...REMINDER }]
  duties = [{ ...DUTY }]
  putStatus = 200
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
    if (method === 'GET' && url.startsWith('/api/custom-reminders')) return json(reminders)
    if (method === 'GET' && url.startsWith('/api/duties')) return json({ today: '2026-12-05', items: duties })
    if (putStatus === 409) return json({ error: STALE, stale: true, current: reminders[0] }, 409)
    return json(url.includes('/duties/') ? { setting: null } : reminders[0])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const renderReminder = (reminder: CustomReminder) => render(
  <UIProvider><ReminderDrawer propertyId="p1" reminder={reminder} units={[]} equipment={[]} multipleProperties={false} onSaved={() => {}} onClose={() => {}} /></UIProvider>,
)

test('Eigener Termin: die Liste ist alt, das Fenster holt den Stand beim Öffnen und schickt ihn mit', async () => {
  reminders = [{ ...REMINDER, title: 'Dachrinne und Fallrohr', note: 'aus dem anderen Fenster' }]
  renderReminder(REMINDER)
  const drawer = await screen.findByRole('dialog')
  await waitFor(() => expect((within(drawer).getByLabelText(/^Titel/) as HTMLInputElement).value).toBe('Dachrinne und Fallrohr'))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent.some((x) => x.method === 'PUT')).toBe(true))
  expect(sent.find((x) => x.method === 'PUT')?.body).toMatchObject({ ifUnchanged: { title: 'Dachrinne und Fallrohr', note: 'aus dem anderen Fenster' } })
})

test('Eigener Termin: eine Ablehnung des Servers steht mit dem Satz im Fuß', async () => {
  putStatus = 409
  renderReminder(REMINDER)
  const drawer = await screen.findByRole('dialog')
  await waitFor(() => expect(sent.some((x) => x.method === 'GET')).toBe(true))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  expect(await within(drawer).findByText(/Der Termin wurde inzwischen geändert\. Gespeichert wurde nichts\..*Ihre Eingabe bleibt stehen/)).toBeTruthy()
  expect(sent.find((x) => x.method === 'PUT')?.body).toMatchObject({ ifUnchanged: { id: 'r1' } })
})

test('Prüfung einstellen: ohne gespeicherte Einstellung der leere Stand, frisch geholt der neue', async () => {
  const { unmount } = render(<UIProvider><DutySettingsDrawer propertyId="p1" item={DUTY} today="2026-12-05" onSaved={() => {}} onClose={() => {}} /></UIProvider>)
  let drawer = await screen.findByRole('dialog')
  await waitFor(() => expect(sent.some((x) => x.url.startsWith('/api/duties'))).toBe(true))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent.some((x) => x.method === 'PUT')).toBe(true))
  expect(sent.find((x) => x.method === 'PUT')?.body?.ifUnchanged).toEqual({})
  unmount()

  sent = []
  const setting = { equipmentId: 'lift', dutyKey: 'elevator.main' as const, lastDoneOn: '2026-05-01' }
  duties = [{ ...DUTY, lastDoneOn: '2026-05-01', setting }]
  render(<UIProvider><DutySettingsDrawer propertyId="p1" item={DUTY} today="2026-12-05" onSaved={() => {}} onClose={() => {}} /></UIProvider>)
  drawer = await screen.findByRole('dialog')
  await waitFor(() => expect((within(drawer).getByLabelText(/^Zuletzt erledigt am/) as HTMLInputElement).value).toBe('2026-05-01'))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent.some((x) => x.method === 'PUT')).toBe(true))
  expect(sent.find((x) => x.method === 'PUT')?.body?.ifUnchanged).toEqual(setting)
})

// Durchsicht K5: „Erledigt“ schickt den gesehenen Stand mit; der Server lehnt einen zweiten Tab ab.
test('Eigener Termin: Erledigt schickt den gesehenen Stand mit', async () => {
  renderReminder(REMINDER)
  const drawer = await screen.findByRole('dialog')
  await waitFor(() => expect(sent.some((x) => x.method === 'GET')).toBe(true))
  fireEvent.click(within(drawer).getByRole('button', { name: /^Erledigt/ }))
  await waitFor(() => expect(sent.some((x) => x.url.includes('/done'))).toBe(true))
  expect(sent.find((x) => x.url.includes('/done'))?.body).toMatchObject({ ifUnchanged: { id: 'r1', dueOn: '2027-01-31' } })
})
