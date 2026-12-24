// @vitest-environment jsdom
// Reiter „Anstehend“ (früher „Prüfungen“) der Seite „Ausstattung & Wartung“ (#801, PR 4): Reiter mit Pfeiltasten, Pflichten in Gruppen mit
// Grundlage, „Einstellen“ schickt die ganze Zeile, eigene Termine anlegen und erledigen, ein Sprung aus „Demnächst
// fällig“ öffnet Prüfung bzw. Termin. Die Auswahlfelder zeigen den gespeicherten Wert.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import type { CustomReminder, Equipment } from '../../../shared/types.ts'
import type { Unit } from '../types'
import { press } from '../testing/keys'
import { TenancyFileHost, type FileTarget } from '../tenancyFileContext'
import Wartung from './Wartung'

const units = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }] as Unit[]
const duty = (over: Partial<DutyListItem>): DutyListItem => ({
  id: 'lift:elevator.main', equipmentId: 'lift', dutyKey: 'elevator.main', title: 'Hauptprüfung des Aufzugs', rank: 'due', lawParam: 'x',
  applies: 'yes', intervalMonths: 24, calendarYears: false, lastDoneOn: '2025-01-15', nextDue: '2026-12-31', latestDue: null, responsible: 'landlord',
  costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Aufzug', kindLabel: 'Aufzug', unitId: null, unitName: null, meterId: null,
  norm: 'BetrSichV Anhang 2 Abschnitt 2 Nr. 4.1', setting: { equipmentId: 'lift', dutyKey: 'elevator.main', lastDoneOn: '2025-01-15', lastDueMonth: '2025-01' }, ...over,
})

let sent: { url: string; method: string; body: unknown }[]
let reminders: CustomReminder[]
let more: DutyListItem[] = []
beforeEach(() => {
  sent = []
  more = []
  reminders = [{ id: 'r1', propertyId: 'p1', unitId: null, equipmentId: null, title: 'Dachrinne reinigen', dueOn: '2027-01-31', anchorDay: 31, repeatMonths: 18, note: null, doneOn: null, damageId: null }]
  const items = [
    duty({}),
    duty({ id: 'sm:smokeAlarm.inspection', equipmentId: 'sm', dutyKey: 'smokeAlarm.inspection', title: 'Inspektion und Wartung der Rauchwarnmelder', rank: 'recommended', norm: 'DIN 14676-1', nextDue: '2027-06-01', latestDue: '2027-09-01', equipmentLabel: 'Rauchwarnmelder', unitName: 'EG', setting: null }),
    // Ohne Datum der letzten Prüfung, Termin aus dem Einbau vorbei (Gruppe „Datum der letzten Prüfung fehlt“).
    duty({ id: 'gas:heating.measurement', equipmentId: 'gas', dutyKey: 'heating.measurement', title: 'Abgasmessung', lastDoneOn: null, nextDue: '2020-06-01', lastDoneMissing: true, equipmentLabel: 'Gastherme', kindLabel: 'Gastherme', unitId: 'u1', unitName: 'EG', setting: null }),
  ]
  const equipment: Equipment[] = [{ id: 'lift', propertyId: 'p1', unitId: null, kind: 'elevator', label: 'Aufzug', quantity: 1 }]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('/api/duties')) return json({ today: '2026-12-05', items: [...items, ...more] })
    if (url.startsWith('/api/custom-reminders') && method === 'GET') return json(reminders)
    if (url.includes('/done')) return json({ ...reminders[0], dueOn: '2028-07-31' })
    if (url.startsWith('/api/custom-reminders')) return json(reminders[0], method === 'POST' ? 201 : 200)
    if (url.includes('/duties/')) return json({ setting: null })
    if (url.startsWith('/api/meters')) return json([])
    if (url.startsWith('/api/works') || url.startsWith('/api/costItems') || url.startsWith('/api/damages')) return json([])
    return json(equipment)
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('Reiter mit Pfeiltasten; Pflichten in Gruppen mit Grundlage, die Empfehlung ausdrücklich ohne Pflicht', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  // Vier Reiter in fester Reihenfolge (Entwurf 2026-12-05 9.1); die Seite beginnt mit „Anstehend“.
  expect((await screen.findAllByRole('tab')).map((t) => t.textContent)).toEqual(['Anstehend', 'Geräte', 'Erledigt & Schäden', 'Dienstleister'])
  const tab = screen.getByRole('tab', { name: 'Anstehend' })
  expect(tab.getAttribute('aria-selected')).toBe('true')
  tab.focus()
  press('ArrowRight')
  expect(screen.getByRole('tab', { name: 'Geräte' }).getAttribute('aria-selected')).toBe('true')
  press('ArrowLeft')
  expect(tab.getAttribute('aria-selected')).toBe('true')
  const soon = await screen.findByRole('table', { name: 'Prüfungen: Jetzt oder in den nächsten 90 Tagen' })
  expect(within(soon).getByText('Gesetzlich vorgeschrieben (BetrSichV Anhang 2 Abschnitt 2 Nr. 4.1).')).toBeTruthy()
  expect(within(soon).getByText('offen')).toBeTruthy()
  // „Später“ steht eingeklappt darunter, mit der Zahl der Zeilen.
  const fold = screen.getByText('Später (1)').closest('details')
  expect(fold?.open).toBe(false)
  const later = screen.getByRole('table', { name: 'Prüfungen: Später' })
  expect(fold?.contains(later)).toBe(true)
  expect(within(later).getByText('Empfohlen (DIN 14676-1), keine gesetzliche Pflicht.')).toBeTruthy()
  expect(within(later).queryByText('offen')).toBeNull()
})

test('ein alter Reiter aus der Sitzung („pruefungen“) öffnet „Anstehend“, die gewählte Wahl bleibt in der Sitzung', async () => {
  sessionStorage.setItem('mietfuchs.wartung.reiter', 'ausstattung')
  const first = render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  expect((await screen.findByRole('tab', { name: 'Geräte' })).getAttribute('aria-selected')).toBe('true')
  first.unmount()
  sessionStorage.setItem('mietfuchs.wartung.reiter', 'pruefungen')
  const second = render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  expect((await screen.findByRole('tab', { name: 'Anstehend' })).getAttribute('aria-selected')).toBe('true')
  fireEvent.click(screen.getByRole('tab', { name: 'Erledigt & Schäden' }))
  second.unmount()
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  expect((await screen.findByRole('tab', { name: 'Erledigt & Schäden' })).getAttribute('aria-selected')).toBe('true')
})

test('Einstellen zeigt die gespeicherten Werte und schickt die ganze Zeile', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Anstehend' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Einstellen: Hauptprüfung des Aufzugs, Aufzug' }))
  const drawer = await screen.findByRole('dialog', { name: 'Hauptprüfung des Aufzugs einstellen' })
  expect((within(drawer).getByLabelText(/^Zuletzt erledigt am/) as HTMLInputElement).value).toBe('2025-01-15')
  fireEvent.change(within(drawer).getByLabelText(/^Eigener Abstand/), { target: { value: '12' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'PUT')).toBe(true))
  const put = sent.find((s) => s.method === 'PUT')
  expect(put?.url).toMatch(/^\/api\/equipment\/lift\/duties\/elevator\.main/)
  expect(put?.body).toEqual({ lastDoneOn: '2025-01-15', intervalMonths: 12, dueOverride: null, disabledReason: null, lastDueMonth: '2025-01', optimizationNeeded: null, ifUnchanged: { equipmentId: 'lift', dutyKey: 'elevator.main', lastDoneOn: '2025-01-15', lastDueMonth: '2025-01' } })
})

test('eigener Termin: Wiederholung zeigt den gespeicherten Abstand, Erledigt rückt weiter, Anlegen schickt den Ort', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Anstehend' }))
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten: Dachrinne reinigen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dachrinne reinigen bearbeiten' })
  expect((within(drawer).getByLabelText(/^Wiederholung/) as HTMLSelectElement).value).toBe('18')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Erledigt' }))
  await waitFor(() => expect(sent.some((s) => s.url.startsWith('/api/custom-reminders/r1/done'))).toBe(true))
  expect(await screen.findByText(/nächster Termin am 31\.07\.2028/)).toBeTruthy()

  // Bedienwege (#991): wie „+ Gerät anlegen“ und „+ Arbeit anlegen“ der anderen Reiter oben rechts, nicht an der Karte
  const add = screen.getByRole('button', { name: '+ Termin anlegen' })
  expect(add.closest('.page-head-actions')).not.toBeNull()
  expect(add.className).toBe('btn')
  fireEvent.click(add)
  const create = await screen.findByRole('dialog', { name: 'Termin anlegen' })
  fireEvent.change(within(create).getByLabelText(/^Titel/), { target: { value: 'Aufzug Notruf testen' } })
  fireEvent.change(within(create).getByLabelText(/^Am/), { target: { value: '2027-02-01' } })
  fireEvent.change(within(create).getByLabelText(/^Gerät/), { target: { value: 'equipment:lift' } })
  fireEvent.click(within(create).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'POST' && !s.url.includes('/done'))).toBe(true))
  const post = sent.find((s) => s.method === 'POST' && !s.url.includes('/done'))
  expect(post?.body).toEqual({ title: 'Aufzug Notruf testen', dueOn: '2027-02-01', repeatMonths: null, note: null, unitId: null, equipmentId: 'lift', damageId: null, allProperties: false })
})

test('Sprung aus „Demnächst fällig“ wechselt in „Anstehend“ und öffnet Prüfung bzw. Termin', async () => {
  const done = vi.fn()
  const { rerender } = render(<UIProvider><Wartung units={units} tenancies={[]} focus={{ kind: 'duty', id: 'lift:elevator.main' }} onFocusDone={done} /></UIProvider>)
  expect(await screen.findByRole('dialog', { name: 'Hauptprüfung des Aufzugs einstellen' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Anstehend' }).getAttribute('aria-selected')).toBe('true')
  expect(done).toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
  rerender(<UIProvider><Wartung units={units} tenancies={[]} focus={{ kind: 'reminder', id: 'r1' }} onFocusDone={done} /></UIProvider>)
  expect(await screen.findByRole('dialog', { name: 'Dachrinne reinigen bearbeiten' })).toBeTruthy()
})

// Durchsicht K6: Gibt es das Ziel nicht mehr (erledigt, gelöscht, Gerät ausgebaut), sagt die Seite es wie bei den Belegen.
test('Sprung aus „Demnächst fällig“ zu einem Eintrag, den es nicht mehr gibt, steht als Meldung da', async () => {
  const done = vi.fn()
  const { rerender } = render(<UIProvider><Wartung units={units} tenancies={[]} focus={{ kind: 'reminder', id: 'weg' }} onFocusDone={done} /></UIProvider>)
  expect(await screen.findByText('Diesen Termin gibt es nicht mehr. Wurde er gelöscht, holt ihn der Verlauf zurück.')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(done).toHaveBeenCalled()
  rerender(<UIProvider><Wartung units={units} tenancies={[]} focus={{ kind: 'duty', id: 'lift:weg' }} onFocusDone={done} /></UIProvider>)
  expect(await screen.findByText('Diese Prüfung gibt es nicht mehr, etwa weil das Gerät ausgebaut ist oder die Prüfung nicht mehr zutrifft.')).toBeTruthy()
})

// Praxisrunde A: „Erledigt eintragen“ in jeder Zeile öffnet die Arbeit mit Art, Gerät, Pflicht und heute.
test('„Erledigt eintragen“ öffnet die Arbeit vorbelegt mit Art, Gerät und Pflicht', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Anstehend' }))
  fireEvent.click(await screen.findByRole('button', { name: /Erledigt eintragen: Hauptprüfung des Aufzugs, Aufzug/ }))
  // Neunte Durchsicht (#991): Das Fenster heißt wie sein Knopf
  const drawer = await screen.findByRole('dialog', { name: 'Erledigt eintragen' })
  expect((within(drawer).getByLabelText(/^Art/) as HTMLSelectElement).value).toBe('inspection')
  expect((within(drawer).getByLabelText(/^Erledigt die Prüfung/) as HTMLSelectElement).value).toBe('elevator.main')
})

test('„Erledigt eintragen“ aus dem Cockpit wechselt in „Anstehend“ und öffnet die Arbeit', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} focus={{ kind: 'dutyDone', ids: ['lift:elevator.main'] }} onFocusDone={() => {}} /></UIProvider>)
  const drawer = await screen.findByRole('dialog')
  expect((within(drawer).getByLabelText(/^Erledigt die Prüfung/) as HTMLSelectElement).value).toBe('elevator.main')
  expect(screen.getByRole('tab', { name: 'Anstehend' }).getAttribute('aria-selected')).toBe('true')
})

// Durchsicht S1: Die Sammelzeile des Cockpits springt zur Gruppe „Datum der letzten Prüfung fehlt“.
test('Sprung aus der Sammelzeile „ohne Datum“ zur Gruppe im Reiter „Anstehend“', async () => {
  const done = vi.fn()
  render(<UIProvider><Wartung units={units} tenancies={[]} focus={{ kind: 'duties', group: 'missingDate' }} onFocusDone={done} /></UIProvider>)
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Datum der letzten Prüfung fehlt'))
  expect(screen.getByRole('tab', { name: 'Anstehend' }).getAttribute('aria-selected')).toBe('true')
  expect(done).toHaveBeenCalled()
})

// Einheitlich (Rückmeldung zu #991): „Löschen …“ links im Fuß des Fensters, nicht als „Termin löschen …“ im Körper
test('Termin: „Löschen …“ steht links im Fuß des Fensters „… bearbeiten“', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Anstehend' }))
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten: Dachrinne reinigen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dachrinne reinigen bearbeiten' })
  const foot = within(drawer.querySelector('footer') as HTMLElement).getAllByRole('button').map((b) => b.textContent)
  expect(foot[0]).toBe('Löschen …')
  expect(within(drawer).queryByRole('button', { name: /^Termin löschen/ })).toBeNull()
})

// #1168 (K3): Die zusammengefasste Zeile einer Akte führt zu genau dieser Zeile, nicht nur in den Reiter
test('Sprung zu gebündelten Prüfungen landet bei ihrer Zeile', async () => {
  more = ['a', 'b'].map((id) => duty({ id: `${id}:smokeAlarm.inspection`, equipmentId: id, dutyKey: 'smokeAlarm.inspection', title: 'Rauchwarnmelder prüfen', nextDue: '2026-10-01', kindLabel: 'Rauchwarnmelder', unitId: `u${id}`, unitName: id.toUpperCase() }))
  render(<UIProvider><Wartung units={units} tenancies={[]} focus={{ kind: 'duties', id: 'a:smokeAlarm.inspection' }} onFocusDone={() => {}} /></UIProvider>)
  await waitFor(() => expect(document.activeElement?.getAttribute('data-duty-bundle')).toBe('bundle:a:smokeAlarm.inspection'))
  expect(document.activeElement?.textContent).toContain('2 Wohnungen')
  expect(screen.queryByRole('dialog')).toBeNull()
})

// #1168 (K4)
test('Eigene Termine: Die Wohnung öffnet ihre Akte', async () => {
  reminders = [{ id: 'r2', propertyId: 'p1', unitId: 'u1', equipmentId: null, title: 'Filter', dueOn: '2027-01-31', anchorDay: 31, repeatMonths: 12, note: null, doneOn: null, damageId: null }]
  const opened: (FileTarget | null)[] = []
  render(<UIProvider><TenancyFileHost target={null} onTarget={(t) => opened.push(t)} onJump={() => {}}><Wartung units={units} tenancies={[]} /></TenancyFileHost></UIProvider>)
  const table = within(await screen.findByRole('table', { name: 'Eigene Termine' }))
  fireEvent.click(table.getByRole('button', { name: 'EG, Akte öffnen' }))
  expect(opened).toEqual([{ unitId: 'u1', propertyId: 'p1', name: 'EG' }])
  expect(table.getByText(/jährlich/)).toBeTruthy()
})
