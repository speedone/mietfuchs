// @vitest-environment jsdom
// Die Listen der Seite „Ausstattung & Wartung“ mit vielen Zeilen (#1139, #1140): Filter, Gruppen und Druck in der gemeinsamen
// Werkzeugzeile. Mit wenigen Zeilen bleiben nur Drucken und CSV; das prüfen die Tests der einzelnen Reiter.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import type { Damage, Equipment, WorkEntry } from '../../../shared/types.ts'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import type { Unit } from '../types'
import Wartung from './Wartung'

const nr = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
const units = nr(6).map((i) => ({ id: `u${i}`, propertyId: 'p1', name: `Wohnung ${i}`, areaM2: 60, participates: true })) as Unit[]
const equipment: Equipment[] = [
  ...nr(6).map((i): Equipment => ({ id: `r${i}`, propertyId: 'p1', unitId: `u${i}`, kind: 'smokeAlarm', label: `Melder ${i}`, quantity: 1 })),
  ...nr(5).map((i): Equipment => ({ id: `g${i}`, propertyId: 'p1', unitId: `u${i}`, kind: 'gasHeater', label: `Therme ${i}`, quantity: 1 })),
]
const damages = nr(6).map((i): Damage => ({
  id: `s${i}`, propertyId: 'p1', unitId: `u${i}`, equipmentId: null, tenancyId: null, noticedOn: `2026-03-0${i}`, reportedBy: null, title: `Vorfall ${i}`, description: null,
  cause: 'unknown', insurance: null, status: i === 1 ? 'done' : 'open', doneOn: i === 1 ? '2026-03-20' : null, kind: i > 4 ? 'request' : null, contractor: null,
}))
const works = nr(6).map((i): WorkEntry => ({
  id: `w${i}`, propertyId: 'p1', unitId: `u${i}`, equipmentId: null, dutyKey: null, kind: 'repair', doneOn: `2026-02-0${i}`, contractor: null, byCommunity: false,
  description: `Einsatz ${i}`, note: null, damageId: null, costItemIds: [], dutyEquipmentIds: [],
}))
const duty = (i: number, patch: Partial<DutyListItem> = {}): DutyListItem => ({
  id: `d${i}`, equipmentId: `g${i}`, dutyKey: 'gas.check', title: `Pflicht ${i}`, rank: 'due', applies: 'yes', responsible: 'landlord', intervalMonths: 12, calendarYears: false,
  nextDue: '2030-01-01', latestDue: null, lastDoneOn: '2025-01-01', note: null, equipmentLabel: `Therme ${i}`, kindLabel: 'Gastherme', unitId: `u${i}`, unitName: `Wohnung ${i}`, meterId: null, norm: null, setting: null, ...patch,
}) as unknown as DutyListItem
const duties = [duty(1, { nextDue: '2026-04-25' }), ...nr(10).slice(1).map((i) => duty(i, { nextDue: `2030-01-${String(i).padStart(2, '0')}` }))]

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('/api/duties')) return json({ today: '2026-04-20', items: duties })
    if (url.startsWith('/api/damages')) return json(damages)
    if (url.startsWith('/api/works')) return json(works)
    if (url.startsWith('/api/equipment')) return json(equipment)
    return json([])
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const openTab = async (name: string) => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  const tab = await screen.findByRole('tab', { name })
  fireEvent.click(tab)
  return within(await screen.findByRole('tabpanel', { name }))
}
const shownRows = (table: HTMLElement) => [...table.querySelectorAll<HTMLElement>('tbody tr')].filter((r) => !r.hidden && !r.classList.contains('group-head'))
const chip = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))

test('Erledigt & Schäden: offene Schäden und Meldungen filtern, das Blatt nennt den Filter', async () => {
  const panel = await openTab('Erledigt & Schäden')
  const table = await panel.findByRole('table', { name: 'Erledigt & Schäden' })
  expect(shownRows(table)).toHaveLength(12)
  fireEvent.click(panel.getByRole('button', { name: /^Filter/ }))
  chip(/^Schaden/)
  chip(/^Meldung/)
  chip(/^offen/)
  await waitFor(() => expect(shownRows(table)).toHaveLength(5))
  fireEvent.click(panel.getByRole('button', { name: 'Liste drucken' }))
  const sheet = await waitFor(() => document.querySelector<HTMLElement>('.list-print') ?? expect.fail('Blatt fehlt'))
  expect(sheet.textContent).toContain('Filter: Schaden, Meldung, offen')
  expect(sheet.textContent).not.toContain('Einsatz')
})

test('Geräte: die Suche lässt nur Karten mit Treffern stehen, nach Art gruppiert steht alles in einer Liste mit „Wo“', async () => {
  const panel = await openTab('Geräte')
  await panel.findByRole('table', { name: /^Ausstattung: Wohnung 1/ })
  expect(panel.getByRole('heading', { name: /Ganzes Haus/ })).toBeTruthy()
  fireEvent.change(panel.getByRole('searchbox'), { target: { value: 'Therme 2' } })
  await waitFor(() => expect(panel.getAllByRole('table')).toHaveLength(1))
  expect(panel.queryByRole('heading', { name: /Ganzes Haus/ })).toBeNull()
  fireEvent.change(panel.getByRole('searchbox'), { target: { value: '' } })
  fireEvent.change(panel.getByLabelText('Gruppieren nach'), { target: { value: 'kind' } })
  const table = await panel.findByRole('table', { name: 'Ausstattung in Haus und Wohnungen' })
  expect([...table.querySelectorAll('.group-head')].map((r) => r.textContent)).toEqual(['Gastherme (5)', 'Rauchwarnmelder (6)'])
  expect(within(table).getAllByText(/^Wohnung 2/).length).toBe(2)
})

test('Prüfungen: ein Treffer unter „Später“ steht offen da, ohne Suche bleibt der Reiter gegliedert', async () => {
  const panel = await openTab('Anstehend')
  await panel.findByRole('table', { name: /^Prüfungen: Jetzt/ })
  expect(document.querySelector('[data-duty-fold="later"]')).toBeTruthy()
  fireEvent.change(panel.getByRole('searchbox', { name: /Suchen/ }), { target: { value: 'Pflicht 7' } })
  await waitFor(() => expect(document.querySelector('[data-duty-fold]')).toBeNull())
  expect(panel.getAllByRole('table').map((t) => t.getAttribute('aria-label'))).toEqual(['Offene Meldungen', 'Prüfungen: Später'])
  expect(shownRows(panel.getByRole('table', { name: 'Prüfungen: Später' }))).toHaveLength(1)
})

test('Geräte: ein gemerkter Filter oder eine Gruppe leert den Reiter nicht, wenn das Objekt noch keine Geräte hat', async () => {
  const inner = globalThis.fetch
  for (const stored of [{ filters: ['kind-smokeAlarm'] }, { filters: [], group: 'kind' }]) {
    localStorage.setItem('mietfuchs.tabelle.geraete', JSON.stringify({ v: 1, sort: null, ...stored }))
    vi.stubGlobal('fetch', async (url: string) => (url.startsWith('/api/equipment') ? new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })
      : url.startsWith('/api/meters') ? new Response(JSON.stringify([{ id: 'm', unitId: 'u1', name: 'Kaltwasser', type: 'kaltwasser', meterNumber: '4711' }]), { status: 200, headers: { 'content-type': 'application/json' } }) : inner(url)))
    const panel = await openTab('Geräte')
    expect(await panel.findByRole('heading', { name: /^Wohnung 1/ })).toBeTruthy()
    expect(panel.getAllByText(/Noch nichts eingetragen/).length).toBe(7)
    expect(panel.queryByRole('table')).toBeNull()
    cleanup()
  }
})

test('Sprung zu einem Schaden, den ein gemerkter Filter ausblendet: Der Filter ist zurück, die Zeile zu sehen', async () => {
  localStorage.setItem('mietfuchs.tabelle.erledigt', JSON.stringify({ v: 1, sort: null, filters: ['work'] }))
  render(<UIProvider><Wartung units={units} tenancies={[]} focus={{ kind: 'damage', id: 's2' }} onFocusDone={() => {}} /></UIProvider>)
  await screen.findByRole('dialog')
  await waitFor(() => expect(document.querySelector<HTMLElement>('[data-damage="s2"]')?.hidden).toBe(false))
})

test('neu angelegt bleibt zu sehen, auch wenn der Filter nicht passt: Meldung, Arbeit und eigener Termin', async () => {
  localStorage.setItem('mietfuchs.tabelle.termine', JSON.stringify({ v: 1, sort: null, filters: ['done'] }))
  localStorage.setItem('mietfuchs.tabelle.erledigt', JSON.stringify({ v: 1, sort: null, filters: ['work'] }))
  const inner = globalThis.fetch
  const reminders: unknown[] = [{ id: 'alt', propertyId: 'p1', unitId: null, equipmentId: null, title: 'Alt', dueOn: '2026-01-01', repeatMonths: null, doneOn: '2026-01-02', note: null }]
  const reply = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
  const more: Damage[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/custom-reminders')) {
      if (init?.method === 'POST') { const r = { ...reminders[0] as object, ...JSON.parse(String(init.body)) as object, id: 'neu', doneOn: null }; reminders.push(r); return reply(r) }
      return reply(reminders)
    }
    if (url.startsWith('/api/damages') && init?.method === 'POST') { const d = { ...damages[1] as Damage, ...JSON.parse(String(init.body)) as Partial<Damage>, id: 'sneu' }; more.push(d); return reply(d) }
    if (url.startsWith('/api/damages')) return reply([...damages, ...more])
    return inner(url)
  })
  const panel = await openTab('Anstehend')
  await panel.findByRole('table', { name: 'Eigene Termine' })
  fireEvent.click(screen.getByRole('button', { name: '+ Termin anlegen' }))
  let dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/^Titel/), { target: { value: 'Dachrinne reinigen' } })
  fireEvent.change(within(dialog).getByLabelText(/^Am/), { target: { value: '2026-06-01' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(document.querySelector<HTMLElement>('[data-reminder="neu"]')?.hidden).toBe(false))
  fireEvent.click(screen.getByRole('tab', { name: 'Erledigt & Schäden' }))
  fireEvent.click(await screen.findByRole('button', { name: '+ Schaden anlegen' }))
  dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/^Titel/), { target: { value: 'Neuer Fleck' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(document.querySelector<HTMLElement>('[data-damage="sneu"]')?.hidden).toBe(false))
})

test('Prüfungen drucken: nur, was offen dasteht; zugeklapptes nennt das Blatt mit Zahl, aufgeklapptes druckt es mit', async () => {
  const panel = await openTab('Anstehend')
  await panel.findByRole('table', { name: /^Prüfungen: Jetzt/ })
  const printed = vi.fn()
  vi.stubGlobal('print', printed)
  const print = async () => {
    fireEvent.click(within(panel.getByRole('search', { name: 'Prüfungen durchsuchen und filtern' })).getByRole('button', { name: 'Liste drucken' }))
    const sheet = await waitFor(() => document.querySelector<HTMLElement>('.list-print') ?? expect.fail('Blatt fehlt'))
    const text = sheet.textContent ?? ''
    await waitFor(() => expect(printed).toHaveBeenCalled())
    printed.mockClear()
    window.dispatchEvent(new Event('afterprint'))
    fireEvent.pointerDown(document.body)
    await waitFor(() => expect(document.querySelector('.list-print')).toBeNull())
    return text
  }
  const first = await print()
  expect(first).toContain('Pflicht 1')
  expect(first).not.toContain('Pflicht 7')
  expect(first).toContain('Nicht auf dieser ListeSpäter: 9 Prüfungen')
  const fold = document.querySelector<HTMLDetailsElement>('[data-duty-fold="later"]') ?? expect.fail('Gruppe fehlt')
  fold.open = true
  fireEvent(fold, new Event('toggle'))
  const second = await print()
  expect(second).toContain('Pflicht 7')
  expect(second).not.toContain('Nicht auf dieser Liste')
})

// #1221: Offene Termine stehen in der Liste, erledigte eingeklappt darunter; Blatt und Datei folgen dem.
const termin = (id: string, doneOn: string | null) => ({ id, propertyId: 'p1', unitId: null, equipmentId: null, title: `Termin ${id}`, dueOn: '2026-06-01', repeatMonths: null, doneOn, note: null })
const withReminders = (list: unknown[]) => {
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (url.startsWith('/api/custom-reminders') ? new Response(JSON.stringify(list), { status: 200, headers: { 'content-type': 'application/json' } }) : inner(url, init)))
}
const SIX = [...nr(3).map((i) => termin(`offen${i}`, null)), ...nr(3).map((i) => termin(`fertig${i}`, `2026-02-0${i}`))]
const remindersCard = async () => within((await screen.findByRole('heading', { name: 'Eigene Termine' })).closest<HTMLElement>('.card') ?? expect.fail('Karte fehlt'))
const doneFold = () => document.querySelector<HTMLDetailsElement>('[data-reminder-fold]')
const printReminders = async () => {
  vi.stubGlobal('print', vi.fn())
  fireEvent.click((await remindersCard()).getByRole('button', { name: 'Liste drucken' }))
  const text = (await waitFor(() => document.querySelector<HTMLElement>('.list-print') ?? expect.fail('Blatt fehlt'))).textContent ?? ''
  await waitFor(() => expect(window.print).toHaveBeenCalled())
  window.dispatchEvent(new Event('afterprint'))
  fireEvent.pointerDown(document.body)
  await waitFor(() => expect(document.querySelector('.list-print')).toBeNull())
  return text
}

test('#1221: drei offene und drei erledigte Termine: erledigte eingeklappt, das Blatt zeigt nur die offenen und nennt den Rest', async () => {
  withReminders(SIX)
  const panel = await openTab('Anstehend')
  expect(shownRows(await panel.findByRole('table', { name: 'Eigene Termine' }))).toHaveLength(3)
  expect(doneFold()?.open).toBe(false)
  expect(doneFold()?.querySelector('summary')?.textContent).toBe('Erledigt (3)')
  const first = await printReminders()
  expect(first).toContain('Termin offen1')
  expect(first).not.toContain('Termin fertig1')
  expect(first).toContain('Nicht auf dieser ListeErledigt: 3 Termine')
  const fold = doneFold() ?? expect.fail('Gruppe fehlt')
  fold.open = true
  fireEvent(fold, new Event('toggle'))
  expect(shownRows(within(fold).getByRole('table', { name: 'Erledigte Termine' }))).toHaveLength(3)
  const second = await printReminders()
  expect(second).toContain('Termin fertig1')
  expect(second).not.toContain('Nicht auf dieser Liste')
})

test('#1221: die Suche zeigt Treffer unter den erledigten offen da', async () => {
  withReminders([...SIX, ...nr(5).map((i) => termin(`weitere${i}`, null))])
  await openTab('Anstehend')
  const card = await remindersCard()
  fireEvent.change(card.getByRole('searchbox'), { target: { value: 'fertig2' } })
  await waitFor(() => expect(doneFold()).toBeNull())
  expect(shownRows(card.getByRole('table', { name: 'Eigene Termine' })).map((r) => r.dataset.reminder)).toEqual(['fertig2'])
})

test('#1221: nur erledigte Termine: Die Karte sagt, dass nichts offen ist, und druckt sie; ohne erledigte sieht sie aus wie bisher', async () => {
  withReminders(SIX.slice(3))
  const panel = await openTab('Anstehend')
  expect(await panel.findByText('Kein eigener Termin ist offen.')).toBeTruthy()
  expect(panel.queryByRole('table', { name: 'Eigene Termine' })).toBeNull()
  expect(doneFold()?.open).toBe(false)
  expect(await printReminders()).toContain('Termin fertig1')
  cleanup()
  withReminders(SIX.slice(0, 3))
  const other = await openTab('Anstehend')
  expect(shownRows(await other.findByRole('table', { name: 'Eigene Termine' }))).toHaveLength(3)
  expect(doneFold()).toBeNull()
})

test('#1221: Sprung zu einem erledigten Termin klappt auf', async () => {
  withReminders(SIX)
  render(<UIProvider><Wartung units={units} tenancies={[]} focus={{ kind: 'reminder', id: 'fertig2' }} onFocusDone={() => {}} /></UIProvider>)
  await screen.findByRole('dialog', { name: 'Termin fertig2 bearbeiten' })
  await waitFor(() => expect(doneFold()?.open).toBe(true))
})

test('#1221: eben erledigt rückt der Termin unter „Erledigt“, und der Fokus steht dort', async () => {
  const list = [termin('offen1', null), termin('offen2', null)]
  withReminders(list)
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.includes('/offen1/done')) return inner(url, init)
    list[0] = termin('offen1', '2026-04-20')
    return new Response(JSON.stringify(list[0]), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  const panel = await openTab('Anstehend')
  const edit = await panel.findByRole('button', { name: '✎ Bearbeiten: Termin offen1' })
  edit.focus()
  fireEvent.click(edit)
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Erledigt' }))
  await waitFor(() => expect(doneFold()?.querySelector('summary')?.textContent).toBe('Erledigt (1)'))
  await waitFor(() => expect(document.activeElement).toBe(doneFold()?.querySelector('summary')))
})
