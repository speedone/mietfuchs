// @vitest-environment jsdom
// Reiter „Erledigt & Schäden“ (früher „Schäden“) der Seite „Ausstattung & Wartung“ (#801, PR 7): Liste mit Kosten aus den Arbeiten, das Fenster zeigt
// den gespeicherten Stand in jedem Auswahlfeld und schickt ihn mit, „Arbeit anlegen“ belegt Schaden und Ort vor, der
// Sprung zur Kaution bei Ursache „durch den Mieter“, und „Dokument anlegen“ hängt am Schaden.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import type { CostItem, Damage, Equipment, WorkEntry } from '../../../shared/types.ts'
import type { Tenancy, Unit } from '../types'
import { chooseAction } from '../testing/actionMenu'
import Wartung from './Wartung'

const units = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }] as Unit[]
const tenancies = [{ id: 't1', unitId: 'u1', tenantName: 'Erika Muster', start: '2024-01-01', end: null }] as Tenancy[]
const equipment: Equipment[] = [{ id: 'th', propertyId: 'p1', unitId: 'u1', kind: 'heating', label: 'Gastherme', quantity: 1 }]
const damage: Damage = {
  id: 's1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: 't1', noticedOn: '2026-11-02', reportedBy: 'Erika Muster',
  title: 'Balkontür beschädigt', description: null, cause: 'tenant', insurance: 'claimed', status: 'commissioned', doneOn: null, kind: null,
}
const work: WorkEntry = {
  id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-11-20',
  contractor: 'Glaserei', byCommunity: false, description: 'Glas getauscht', note: null, damageId: 's1', costItemIds: ['c1'], dutyEquipmentIds: [],
}
const costItems = [{ id: 'c1', propertyId: 'p1', period: '2026-01', category: 'Nicht umlagefähig', description: 'Glaserei', amountCents: 42000, key: 'area', vendor: 'Glaserei' }] as CostItem[]

const photo = { id: 'd1', kind: 'foto', date: '2026-11-03', title: 'Foto der Balkontür', damageId: 's1', file: '0123456789abcdef-tuer.jpg' }

let sent: { url: string; method: string; body: unknown }[]
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body instanceof FormData ? Object.fromEntries([...init.body.entries()].filter(([, v]) => typeof v === 'string')) : null
    sent.push({ url, method, body })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('/api/duties')) return json({ today: '2026-12-05', items: [] })
    if (url.startsWith('/api/custom-reminders') || url.startsWith('/api/meters')) return json([])
    if (url.startsWith('/api/costItems')) return json(costItems)
    if (url.startsWith('/api/damages') && method === 'GET') return json([damage])
    if (url.startsWith('/api/damages')) return json(damage, method === 'POST' ? 201 : 200)
    if (url.startsWith('/api/works') && method === 'GET') return json([work])
    if (url.startsWith('/api/works')) return json(work, 201)
    if (url.startsWith('/api/documents') && method === 'GET') return json(url.includes('damage=s1') ? [photo] : [])
    if (url.startsWith('/api/documents')) return json({ id: 'd1' }, 201)
    return json(equipment)
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const openTab = async () => {
  fireEvent.click(await screen.findByRole('tab', { name: 'Erledigt & Schäden' }))
  return screen.findByRole('table', { name: 'Erledigt & Schäden' })
}

test('Liste mit Kosten der Arbeiten; Bearbeiten zeigt den gespeicherten Stand und schickt ihn mit', async () => {
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  const table = await openTab()
  // Arbeit und Schaden in einer Liste, der Schaden trägt die Kosten seiner Arbeiten.
  const row = table.querySelector<HTMLElement>('tr[data-damage="s1"]')
  if (!row) throw new Error('Zeile des Schadens fehlt')
  expect(within(row).getByText('Balkontür beschädigt')).toBeTruthy()
  expect(within(row).getByText('420,00 €')).toBeTruthy()
  expect(within(row).getByText('beauftragt')).toBeTruthy()
  expect(table.querySelector('tr[data-work="w1"]')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Nur Schäden und Meldungen'))
  expect(table.querySelector('tr[data-work="w1"]')).toBeNull()
  fireEvent.click(within(table).getByRole('button', { name: /Bearbeiten: Balkontür beschädigt/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Schaden bearbeiten' })
  for (const s of within(drawer).getAllByRole('combobox') as HTMLSelectElement[]) expect(s.selectedOptions[0]?.value).toBe(s.value)
  expect((within(drawer).getByLabelText(/^Mietverhältnis/) as HTMLSelectElement).value).toBe('t1')
  expect((within(drawer).getByLabelText(/^Ursache/) as HTMLSelectElement).value).toBe('tenant')
  fireEvent.change(within(drawer).getByLabelText(/^Beschreibung/), { target: { value: 'Scheibe gesprungen' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'PUT' && s.url.startsWith('/api/damages/s1'))).toBe(true))
  expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ description: 'Scheibe gesprungen', tenancyId: 't1', ifUnchanged: { id: 's1' } })
})

test('Ursache „durch den Mieter“ mit Mietverhältnis: Satz und Sprung zur Kaution', async () => {
  const onNavigate = vi.fn()
  render(<UIProvider><Wartung units={units} tenancies={tenancies} onNavigate={onNavigate} /></UIProvider>)
  const table = await openTab()
  fireEvent.click(within(table).getByRole('button', { name: /Bearbeiten: Balkontür beschädigt/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Schaden bearbeiten' })
  expect(within(drawer).getByText(/für die Steuer eine Einnahme/)).toBeTruthy()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Zur Kaution' }))
  expect(onNavigate).toHaveBeenCalledWith('stammdaten', { kind: 'deposit', tenancyId: 't1' })
})

test('„Arbeit anlegen“ am Schaden: Schaden, Ort und Reparatur vorbelegt', async () => {
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  await openTab()
  await chooseAction(screen.getByRole('button', { name: /Mehr.*Balkontür beschädigt/ }), 'Arbeit anlegen')
  const drawer = await screen.findByRole('dialog', { name: 'Arbeit anlegen' })
  expect((within(drawer).getByLabelText(/^Zur Meldung oder zum Schaden/) as HTMLSelectElement).value).toBe('s1')
  expect((within(drawer).getByLabelText(/^Art/) as HTMLSelectElement).value).toBe('repair')
  expect((within(drawer).getByLabelText(/^Wo/) as HTMLSelectElement).value).toBe('unit:u1')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'POST' && s.url.startsWith('/api/works'))).toBe(true))
  expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({ damageId: 's1', unitId: 'u1', kind: 'repair' })
})

test('„Dokument anlegen“ am Schaden: Bezug ist der Schaden', async () => {
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  await openTab()
  await chooseAction(screen.getByRole('button', { name: /Mehr.*Balkontür beschädigt/ }), 'Dokument anlegen')
  const drawer = await screen.findByRole('dialog')
  const subject = within(drawer).getByLabelText(/^Bezug/) as HTMLSelectElement
  expect(subject.value).toBe('d:s1')
  expect(subject.selectedOptions[0]?.textContent).toBe('Schaden: Balkontür beschädigt')
})

// Praxisprüfung zu #802: Vorbelegt war „Mietvertrag“ mit Haken fürs Steuer-ZIP; ein Foto des Schadens stand im
// Steuer-ZIP unter „Verträge“. Angezeigt und gespeichert wird „Foto“, keine Vertragsart, ohne Haken.
test('„Dokument anlegen“ am Schaden: Art „Foto“, so angezeigt wie gespeichert, ohne Steuer-ZIP', async () => {
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  await openTab()
  await chooseAction(screen.getByRole('button', { name: /Mehr.*Balkontür beschädigt/ }), 'Dokument anlegen')
  const drawer = await screen.findByRole('dialog')
  const kind = within(drawer).getByLabelText(/^Art/) as HTMLSelectElement
  expect(kind.value).toBe('foto')
  expect(kind.selectedOptions[0]?.textContent).toBe('Foto')
  expect((within(drawer).getByRole('checkbox', { name: /Belege für die Steuer/ }) as HTMLInputElement).checked).toBe(false)
  fireEvent.change(within(drawer).getByLabelText('Datei'), { target: { files: [new File(['x'], 'Balkon.jpg', { type: 'image/jpeg' })] } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((x) => x.method === 'POST' && x.url.startsWith('/api/documents'))).toBe(true))
  const posted = sent.find((x) => x.method === 'POST' && x.url.startsWith('/api/documents'))?.body as Record<string, string>
  expect(posted).toMatchObject({ kind: 'foto', inTaxZip: 'false', damageId: 's1' })
  expect(['mietvertrag', 'nachtrag', 'kuendigung', 'stellplatzvertrag']).not.toContain(posted.kind)
})

test('Schaden am Haus mit Mietverhältnis als Verursacher: Wo bleibt „Haus“, gespeichert wird, was zu sehen ist (Durchsicht S3)', async () => {
  const house: Damage = { ...damage, unitId: null, title: 'Haustür beschädigt' }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('/api/duties')) return json({ today: '2026-12-05', items: [] })
    if (url.startsWith('/api/custom-reminders') || url.startsWith('/api/meters') || url.startsWith('/api/works') || url.startsWith('/api/documents')) return json([])
    if (url.startsWith('/api/costItems')) return json(costItems)
    if (url.startsWith('/api/damages') && method === 'GET') return json([house])
    if (url.startsWith('/api/damages')) return json(house)
    return json(equipment)
  })
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  const table = await openTab()
  fireEvent.click(within(table).getByRole('button', { name: /Bearbeiten: Haustür beschädigt/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Schaden bearbeiten' })
  for (const s of within(drawer).getAllByRole('combobox') as HTMLSelectElement[]) expect(s.selectedOptions[0]?.value).toBe(s.value)
  const where = within(drawer).getByLabelText(/^Wo/) as HTMLSelectElement
  expect(where.value).toBe('')
  expect((within(drawer).getByLabelText(/^Mietverhältnis/) as HTMLSelectElement).value).toBe('t1')
  // Über die Wohnung und zurück ans Haus: das Mietverhältnis der Wohnung bleibt stehen.
  fireEvent.change(where, { target: { value: 'unit:u1' } })
  fireEvent.change(where, { target: { value: '' } })
  expect((within(drawer).getByLabelText(/^Mietverhältnis/) as HTMLSelectElement).value).toBe('t1')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent.some((x) => x.method === 'PUT' && x.url.startsWith('/api/damages/s1'))).toBe(true))
  expect(sent.find((x) => x.method === 'PUT')?.body).toMatchObject({ unitId: null, equipmentId: null, tenancyId: 't1' })
})

test('Fenster des Schadens nennt seine Arbeiten und Dokumente (Durchsicht K5, Entwurf 10.4)', async () => {
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  const table = await openTab()
  fireEvent.click(within(table).getByRole('button', { name: /Bearbeiten: Balkontür beschädigt/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Schaden bearbeiten' })
  const list = await within(drawer).findByRole('list', { name: 'Zu diesem Schaden' })
  expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Arbeit: Reparatur am 20.11.2026, Glaserei'])
  // Praxisrunde B: die Dokumente als Links zum Öffnen
  const docs = await within(drawer).findByRole('list', { name: 'Abgelegte Dokumente' })
  expect(within(docs).getByRole('link', { name: 'Foto der Balkontür' }).getAttribute('href')).toBe('/api/documents/d1/file')
  expect(sent.some((x) => x.method === 'GET' && x.url.startsWith('/api/documents') && x.url.includes('damage=s1'))).toBe(true)
  // Eine Arbeit des Schadens öffnet sich aus dem Fenster (dort „Kostenposition anlegen“)
  fireEvent.click(within(list).getByRole('button', { name: 'Arbeit: Reparatur am 20.11.2026, Glaserei' }))
  expect(await screen.findByRole('dialog', { name: 'Arbeit bearbeiten' })).toBeTruthy()
})

test('„+ Arbeit anlegen“ im Fenster des Schadens: Schaden, Ort und Reparatur vorbelegt', async () => {
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  const table = await openTab()
  fireEvent.click(within(table).getByRole('button', { name: /Bearbeiten: Balkontür beschädigt/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Schaden bearbeiten' })
  fireEvent.click(await within(drawer).findByRole('button', { name: '+ Arbeit anlegen' }))
  const work = await screen.findByRole('dialog', { name: 'Arbeit anlegen' })
  expect((within(work).getByLabelText(/^Art/) as HTMLSelectElement).value).toBe('repair')
  expect((within(work).getByLabelText(/^Zur Meldung oder zum Schaden/) as HTMLSelectElement).value).toBe('s1')
})

test('Durchsicht S5: geänderter Schaden wird vor dem Sprung in die Arbeit gespeichert, nicht still verworfen', async () => {
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  const table = await openTab()
  fireEvent.click(within(table).getByRole('button', { name: /Bearbeiten: Balkontür beschädigt/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Schaden bearbeiten' })
  const list = await within(drawer).findByRole('list', { name: 'Zu diesem Schaden' })
  fireEvent.change(within(drawer).getByLabelText(/^Versicherung/), { target: { value: 'paid' } })
  expect(within(drawer).getByRole('button', { name: 'Speichern und Arbeit anlegen' })).toBeTruthy()
  fireEvent.click(within(list).getByRole('button', { name: /^Speichern und Arbeit öffnen: Arbeit: Reparatur/ }))
  expect(await screen.findByRole('dialog', { name: 'Arbeit bearbeiten' })).toBeTruthy()
  expect(sent.find((x) => x.method === 'PUT' && x.url.startsWith('/api/damages/s1'))?.body).toMatchObject({ insurance: 'paid', ifUnchanged: { id: 's1' } })
})

test('„Kostenposition anlegen“ im Fenster der Arbeit: unverändert sofort, geändert erst gespeichert; ohne Erstattung der Versicherung kein Knopf dafür (Praxisrunde B)', async () => {
  const onInvoice = vi.fn()
  render(<UIProvider><Wartung units={units} tenancies={tenancies} onInvoice={onInvoice} /></UIProvider>)
  const table = await openTab()
  fireEvent.click(within(table).getByRole('button', { name: /Bearbeiten: Balkontür beschädigt/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Schaden bearbeiten' })
  fireEvent.click(within(await within(drawer).findByRole('list', { name: 'Zu diesem Schaden' })).getByRole('button', { name: /Arbeit: Reparatur/ }))
  const box = await screen.findByRole('dialog', { name: 'Arbeit bearbeiten' })
  expect(within(box).queryByRole('button', { name: 'Gutschrift der Versicherung anlegen' })).toBeNull()
  fireEvent.click(within(box).getByRole('button', { name: 'Kostenposition anlegen' }))
  await waitFor(() => expect(onInvoice).toHaveBeenCalledTimes(1))
  expect(onInvoice.mock.calls[0]?.[0]).toMatchObject({ workId: 'w1', damageId: 's1', damageTitle: 'Balkontür beschädigt', refund: false, kind: 'repair' })
  expect(sent.some((x) => x.method === 'PUT' && x.url.startsWith('/api/works'))).toBe(false)
  // Browserprüfung: Die Fenster schließen vor dem Sprung, sonst fragt der Seitenwechsel „Ungespeicherte Änderungen verwerfen?“, und
  // ein noch offenes „Arbeit anlegen“ legte die eben gespeicherte Arbeit beim nächsten Klick doppelt an.
  expect(screen.queryByRole('dialog', { name: 'Arbeit bearbeiten' })).toBeNull()
  expect(screen.queryByRole('dialog', { name: 'Schaden bearbeiten' })).toBeNull()
  fireEvent.click(within(await openTab()).getByRole('button', { name: /Bearbeiten: Balkontür beschädigt/ }))
  fireEvent.click(within(await within(await screen.findByRole('dialog', { name: 'Schaden bearbeiten' })).findByRole('list', { name: 'Zu diesem Schaden' })).getByRole('button', { name: /Arbeit: Reparatur/ }))
  const box2 = await screen.findByRole('dialog', { name: 'Arbeit bearbeiten' })
  fireEvent.change(within(box2).getByLabelText(/^Ausgeführt von/), { target: { value: 'Glaserei Neu' } })
  fireEvent.click(within(box2).getByRole('button', { name: 'Speichern und Kostenposition anlegen' }))
  await waitFor(() => expect(onInvoice).toHaveBeenCalledTimes(2))
  expect(sent.find((x) => x.method === 'PUT' && x.url.startsWith('/api/works/w1'))?.body).toMatchObject({ contractor: 'Glaserei Neu', ifUnchanged: { id: 'w1' } })
})

test('„Gutschrift der Versicherung anlegen“ bei Versicherung „erstattet“; zurück aus der Seite Kosten öffnet Arbeit bzw. Schaden (Praxisrunde B)', async () => {
  const paid: Damage = { ...damage, insurance: 'paid' }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
    if ((init?.method ?? 'GET') !== 'GET') return json({ ok: true })
    if (url.startsWith('/api/duties')) return json({ today: '2026-12-05', items: [] })
    if (url.startsWith('/api/costItems')) return json(costItems)
    if (url.startsWith('/api/damages')) return json([paid])
    if (url.startsWith('/api/works')) return json([work])
    if (url.startsWith('/api/equipment')) return json(equipment)
    return json([])
  })
  const onInvoice = vi.fn()
  const done = vi.fn()
  render(<UIProvider><Wartung units={units} tenancies={tenancies} onInvoice={onInvoice} focus={{ kind: 'work', id: 'w1' }} onFocusDone={done} /></UIProvider>)
  const box = await screen.findByRole('dialog', { name: 'Arbeit bearbeiten' })
  expect(done).toHaveBeenCalled()
  fireEvent.click(within(box).getByRole('button', { name: 'Gutschrift der Versicherung anlegen' }))
  await waitFor(() => expect(onInvoice).toHaveBeenCalled())
  expect(onInvoice.mock.calls[0]?.[0]).toMatchObject({ refund: true })
  cleanup()
  render(<UIProvider><Wartung units={units} tenancies={tenancies} focus={{ kind: 'damage', id: 's1' }} onFocusDone={() => {}} /></UIProvider>)
  expect(await screen.findByRole('dialog', { name: 'Schaden bearbeiten' })).toBeTruthy()
})

// Einheitlich (Rückmeldung zu #991): „Löschen …“ steht in jedem Fenster „… bearbeiten“ links im Fuß, nicht im Körper
// und nicht mit eigenem Wort („Schaden löschen …“, „Arbeit löschen …“).
test('Schaden und Arbeit: „Löschen …“ steht links im Fuß ihres Fensters', async () => {
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  const table = await openTab()
  fireEvent.click(within(table).getByRole('button', { name: /Bearbeiten: Balkontür beschädigt/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Schaden bearbeiten' })
  const footOf = (d: HTMLElement) => within(d.querySelector('footer') as HTMLElement).getAllByRole('button').map((b) => b.textContent)
  expect(footOf(drawer)).toEqual(['Löschen …', 'Abbrechen', 'Speichern'])
  expect(within(drawer).queryByRole('button', { name: /^Schaden löschen/ })).toBeNull()
  const list = await within(drawer).findByRole('list', { name: 'Zu diesem Schaden' })
  fireEvent.click(within(list).getByRole('button', { name: 'Arbeit: Reparatur am 20.11.2026, Glaserei' }))
  const work = await screen.findByRole('dialog', { name: 'Arbeit bearbeiten' })
  expect(footOf(work)[0]).toBe('Löschen …')
  expect(within(work).queryByRole('button', { name: /^Arbeit löschen/ })).toBeNull()
})

// Globale Suche (#1060): ein Gerät öffnet Reiter „Geräte“ und sein Fenster, auch wenn es schon ausgebaut ist.
test('Sprung aus der Suche auf ein Gerät öffnet sein Fenster, ausgebaute eingeschlossen', async () => {
  const done = vi.fn()
  const { unmount } = render(<UIProvider><Wartung units={units} tenancies={tenancies} focus={{ kind: 'equipment', id: 'th' }} onFocusDone={done} /></UIProvider>)
  expect(await screen.findByRole('dialog', { name: /Gastherme/ })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Geräte', selected: true })).toBeTruthy()
  await waitFor(() => expect(done).toHaveBeenCalled())
  unmount()
  equipment[0] = { ...equipment[0], removedOn: '2020-01-01' } as Equipment
  try {
    render(<UIProvider><Wartung units={units} tenancies={tenancies} focus={{ kind: 'equipment', id: 'th' }} onFocusDone={done} /></UIProvider>)
    expect(await screen.findByRole('dialog', { name: /Gastherme/ })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: /ausgebaut/i, checked: true })).toBeTruthy()
  } finally {
    const { removedOn: _, ...rest } = equipment[0] as Equipment
    equipment[0] = rest as Equipment
  }
})
