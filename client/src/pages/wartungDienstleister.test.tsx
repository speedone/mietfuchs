// @vitest-environment jsdom
// Reiter „Dienstleister“ (#901): anlegen, Vorschlag übernehmen, bearbeiten; am Schaden freie Eingabe mit Kontakt, „Arbeit anlegen“
// übernimmt den Beauftragten.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import type { Contractor, Damage } from '../../../shared/types.ts'
import type { Settings, Unit } from '../types'
import Wartung from './Wartung'

const units = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }] as Unit[]
const C: Contractor = { id: 'c1', name: 'Sanitär Muster', trade: 'Sanitär', contactPerson: 'Frau Rohr', address: null, phone: '01234 5678', emergencyPhone: null, email: null, customerNumber: null, note: null }
const damage: Damage = { id: 's1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: null, noticedOn: '2026-11-02', reportedBy: null, title: 'Abfluss verstopft', description: null, cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: 'request', contractor: 'Sanitär Muster' }
let list: { contractors: Contractor[]; suggestions: string[]; vendors?: string[] }
let invoices: unknown[]
let aiAsked: string[]
let aiReply: () => Response
let batchReply: (() => Response) | null
let sent: { url: string; method: string; body: unknown }[]
beforeEach(() => {
  sent = []
  batchReply = null
  aiAsked = []
  aiReply = () => new Response('{}', { status: 500 })
  invoices = []
  list = { contractors: [C], suggestions: ['Stadtwerke'] }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
    if (url === '/api/contractors/read-address') { aiAsked.push(String((init?.body as FormData).get('existingFile'))); return aiReply() }
    if (url === '/uploads/haengt.pdf') return new Promise<Response>(() => {})
    if (url.startsWith('/uploads/')) return new Response(new Blob(['x'], { type: 'image/jpeg' }))
    if (method !== 'GET') { const body = JSON.parse(String(init?.body ?? 'null')); sent.push({ url, method, body }); if (url.endsWith('/batch')) return batchReply?.() ?? json({ created: body.create.length, filled: body.fill.length, sentence: '2 Dienstleister angelegt.' }); return json({ ...C, ...body, id: 'neu' }) }
    if (url === '/api/contractors/invoices') return json(invoices)
    if (url.startsWith('/api/contractors')) return json(list)
    if (url.startsWith('/api/duties')) return json({ today: '2026-12-05', items: [] })
    if (url.startsWith('/api/works?') || url === '/api/works') return json([{ id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-12-02', contractor: null, byCommunity: false, description: 'Siphon', note: null, damageId: null, costItemIds: ['k1'], dutyEquipmentIds: [] }])
    if (url.startsWith('/api/costItems')) return json([{ id: 'k1', propertyId: 'p1', period: '2026-01', category: 'Nicht umlagefähig', description: 'Siphon', amountCents: 9000, key: 'area', vendor: 'Rohr GmbH' }])
    if (url.startsWith('/api/documents?work=w1')) return json([{ id: 'd1', title: 'Brief an Rohr GmbH: Mangel', date: '2026-12-03', kind: 'schreiben', file: null, generatedRef: 'schreiben:w1:x#brief', propertyId: 'p1', tenancyId: null, workId: 'w1' }])
    if (url === '/api/documents/d1/letter') return json({ head: { sender: 'Petra', senderAddress: '', returnLine: '', recipient: ['Rohr GmbH'], info: [] }, subject: 'Mangel', salutation: 'Guten Tag,', body: 'undicht.', greeting: 'Gruß', signature: 'Petra' })
    if (url.startsWith('/api/letter-design')) return json({ global: { logo: null, paper: null }, own: null })
    if (url.startsWith('/api/damages')) return json([damage])
    return json([])
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear() })
const open = async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Dienstleister' }))
}

test('#901 Liste mit Telefon zum Antippen; „Übernehmen“ füllt den Namen vor, gespeichert wird nur mit Name', async () => {
  await open()
  const table = await screen.findByRole('table', { name: 'Dienstleister' })
  expect(within(table).getByRole('link', { name: '01234 5678' }).getAttribute('href')).toBe('tel:012345678')
  fireEvent.click(screen.getByRole('button', { name: /Übernehmen/ }))
  const d = await screen.findByRole('dialog', { name: 'Dienstleister anlegen' })
  expect((within(d).getByRole('textbox', { name: /^Name/ }) as HTMLInputElement).value).toBe('Stadtwerke')
  fireEvent.click(within(d).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toMatchObject({ url: '/api/contractors', method: 'POST', body: { name: 'Stadtwerke', phone: null } })
})

test('#901 leer: „+ Dienstleister anlegen“ im Seitenkopf', async () => {
  list = { contractors: [], suggestions: [] }
  await open()
  await screen.findByText(/Noch kein Dienstleister/)
  fireEvent.click(screen.getByRole('button', { name: '+ Dienstleister anlegen' }))
  await screen.findByRole('dialog', { name: 'Dienstleister anlegen' })
})

test('#901 ein neuer Name sagt, wo er mitzieht', async () => {
  await open()
  fireEvent.click(await screen.findByRole('button', { name: /Bearbeiten: Sanitär Muster/ }))
  const d = await screen.findByRole('dialog', { name: 'Sanitär Muster bearbeiten' })
  expect(d.textContent).not.toContain('Der neue Name gilt auch')
  fireEvent.change(within(d).getByRole('textbox', { name: /^Name/ }), { target: { value: 'Sanitär Muster GmbH' } })
  expect(d.textContent).toContain('Der neue Name gilt auch in allen Arbeiten')
})

test('#901 an der Meldung: freie Eingabe mit Kontakt; die Arbeit daraus übernimmt den Beauftragten', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click((await screen.findAllByRole('button', { name: /Bearbeiten: Abfluss verstopft/ }))[0] as HTMLElement)
  const d = await screen.findByRole('dialog', { name: 'Meldung bearbeiten' })
  const input = within(d).getByRole('combobox', { name: 'Beauftragt' }) as HTMLInputElement
  expect(input.value).toBe('Sanitär Muster')
  await within(d).findByRole('link', { name: '01234 5678' })
  expect(d.textContent).toContain('Frau Rohr')
  fireEvent.change(input, { target: { value: 'Nachbar' } })
  expect(within(d).queryByRole('link', { name: '01234 5678' })).toBeNull()
  fireEvent.change(input, { target: { value: 'Sanitär Muster' } })
  fireEvent.click(within(d).getByRole('button', { name: /Arbeit anlegen/ }))
  const w = await screen.findByRole('dialog', { name: 'Arbeit anlegen' })
  expect((within(w).getByRole('combobox', { name: 'Ausgeführt von' }) as HTMLInputElement).value).toBe('Sanitär Muster')
})

test('#901 der Reiter lädt beim Öffnen neu; Namen nur aus Rechnungen stehen eingeklappt', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  await screen.findByRole('tab', { name: 'Dienstleister' })
  await waitFor(() => expect(document.body.textContent).toContain('Stadtwerke'))
  list = { contractors: [C], suggestions: ['Neue Firma'], vendors: ['Versicherung'] }
  fireEvent.click(screen.getByRole('tab', { name: 'Dienstleister' }))
  await screen.findByRole('button', { name: /Übernehmen: Neue Firma/ })
  expect(screen.getByText('Nur aus Rechnungen (1)').closest('details')?.open).toBe(false)
})

test('#1228 an der Arbeit: Brief an den Rechnungssteller, wenn niemand eingetragen ist; der abgelegte Brief lässt sich dort öffnen', async () => {
  const settings = { landlordName: 'Petra', landlordAddress: '', landlordContact: '', iban: '', paymentDeadlineDays: 30 } as unknown as Settings
  render(<UIProvider><Wartung units={units} tenancies={[]} settings={settings} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Erledigt & Schäden' }))
  fireEvent.click((await screen.findAllByRole('button', { name: /Bearbeiten: Reparatur am 02.12.2026/ }))[0] as HTMLElement)
  const d = await screen.findByRole('dialog', { name: 'Arbeit bearbeiten' })
  fireEvent.click(await within(d).findByRole('button', { name: /Brief öffnen: Brief an Rohr GmbH: Mangel/ }))
  const filed = await screen.findByRole('dialog', { name: 'Brief an Rohr GmbH: Mangel' })
  await within(filed).findByText('undicht.')
  fireEvent.click(within(filed).getAllByRole('button', { name: 'Schließen' })[0] as HTMLElement)
  fireEvent.click(await within(d).findByRole('button', { name: 'Brief schreiben an Rohr GmbH …' }))
  await screen.findByRole('dialog', { name: 'Brief schreiben: Rohr GmbH' })
})

test('#1277 mehrere übernehmen: Doppeleinträge nicht mit „Alle“, ein Schritt für alle Angekreuzten', async () => {
  list = { contractors: [C], suggestions: ['Dach Meier', 'Fa. Sanitär Muster'], vendors: ['Stadtwerke'] }
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Mehrere übernehmen …' }))
  const d = await screen.findByRole('dialog', { name: 'Mehrere übernehmen' })
  fireEvent.click(within(d).getByRole('button', { name: 'Speichern' }))
  await within(d).findByText(/mindestens einen Namen/)
  expect(sent).toHaveLength(0)
  expect(within(d).getByText('möglicher Doppeleintrag')).toBeTruthy()
  fireEvent.click(within(d).getByRole('checkbox', { name: /^Alle/ }))
  expect((within(d).getByRole('checkbox', { name: 'Fa. Sanitär Muster' }) as HTMLInputElement).checked).toBe(false)
  fireEvent.click(within(d).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toMatchObject({ url: '/api/contractors/batch', body: { create: [{ name: 'Dach Meier' }, { name: 'Stadtwerke' }], fill: [] } })
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mehrere übernehmen' })).toBeNull())
})

test('#1277 hat inzwischen ein anderes Fenster gespeichert, bleibt die Auswahl offen und die Liste ist neu', async () => {
  list = { contractors: [C], suggestions: ['Dach Meier', 'Stadtwerke'], vendors: [] }
  batchReply = () => new Response(JSON.stringify({ error: 'Den Dienstleister „Stadtwerke“ gibt es schon.' }), { status: 409, headers: { 'content-type': 'application/json' } })
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Mehrere übernehmen …' }))
  const d = await screen.findByRole('dialog', { name: 'Mehrere übernehmen' })
  fireEvent.click(within(d).getByRole('checkbox', { name: /^Alle/ }))
  list = { contractors: [C, { ...C, id: 'c2', name: 'Stadtwerke' }], suggestions: ['Dach Meier'], vendors: [] }
  fireEvent.click(within(d).getByRole('button', { name: 'Speichern' }))
  await within(d).findByText(/„Stadtwerke“ gibt es schon/)
  await waitFor(() => expect(within(d).queryByRole('checkbox', { name: 'Stadtwerke' })).toBeNull())
  expect((within(d).getByRole('checkbox', { name: 'Dach Meier' }) as HTMLInputElement).checked).toBe(true)
})

const klar = { key: 'glas klar', name: 'Glas Klar', contractorId: null, pdfs: [], receipt: null, addresses: [
  { address: 'Neuweg 2, 01067 Dresden', date: '2025-01-02', file: 'n.xml' }, { address: 'Altweg 1, 01067 Dresden', date: '2023-01-02', file: 'a.xml' },
] }

test('#1277 Anschrift aus der E-Rechnung steht im Fenster mit Quelle und geht erst mit „Speichern“ mit', async () => {
  list = { contractors: [], suggestions: ['Glas Klar', 'Stadtwerke'], vendors: [] }
  invoices = [klar]
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Mehrere übernehmen …' }))
  const d = await screen.findByRole('dialog', { name: 'Mehrere übernehmen' })
  await within(d).findByText(/Rechnung vom 02.01.2025.*verschiedene Anschriften/)
  expect((within(d).getByRole('textbox', { name: 'Anschrift von Glas Klar' }) as HTMLInputElement).value).toBe('Neuweg 2, 01067 Dresden')
  fireEvent.click(within(d).getByRole('checkbox', { name: 'Glas Klar' }))
  await waitFor(() => expect((within(d).getByRole('button', { name: 'Speichern' }) as HTMLButtonElement).disabled).toBe(false))
  expect(sent).toHaveLength(0)
  fireEvent.click(within(d).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent[0]?.body).toEqual({ create: [{ name: 'Glas Klar', address: 'Neuweg 2, 01067 Dresden' }], fill: [] }))
})

test('#1277 „Anschriften ergänzen …“ nur bei Dienstleistern ohne Anschrift; am Dienstleister trägt „Eintragen“ sie ein', async () => {
  list = { contractors: [C], suggestions: [], vendors: [] }
  invoices = [{ ...klar, key: 'sanitär muster', name: 'Sanitär Muster', contractorId: 'c1' }]
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Anschriften ergänzen …' }))
  const d = await screen.findByRole('dialog', { name: 'Anschriften ergänzen' })
  fireEvent.click(await within(d).findByRole('checkbox', { name: 'Sanitär Muster' }))
  await waitFor(() => expect((within(d).getByRole('button', { name: 'Speichern' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(within(d).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent[0]?.body).toEqual({ create: [], fill: [{ id: 'c1', values: { address: 'Neuweg 2, 01067 Dresden' } }] }))

  fireEvent.click(await screen.findByRole('button', { name: /Bearbeiten.*Sanitär Muster/ }))
  const e = await screen.findByRole('dialog', { name: 'Sanitär Muster bearbeiten' })
  fireEvent.click(await within(e).findByRole('button', { name: /^Eintragen/ }))
  expect((within(e).getByRole('textbox', { name: 'Anschrift' }) as HTMLInputElement).value).toBe('Neuweg 2, 01067 Dresden')
  expect(within(e).queryByRole('button', { name: /^Eintragen/ })).toBeNull()
})

test('#1277 KI nur auf Knopfdruck und nur für Angekreuzte; der Vorschlag steht im Feld, ein Fehler nennt den Grund', async () => {
  list = { contractors: [], suggestions: ['Foto Eins', 'Foto Zwei'], vendors: [] }
  invoices = ['Foto Eins', 'Foto Zwei'].map((name, i) => ({ key: name.toLowerCase(), name, contractorId: null, addresses: [], pdfs: [], receipt: { file: `f${i}.jpg`, date: '2025-01-02', mimeType: 'image/jpeg' } }))
  const answer = (v: unknown, status = 200) => () => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
  aiReply = answer({ error: 'nicht bestätigt', reason: 'consent', kept: true, file: 'f0.jpg', service: 'Dienst X' }, 502)
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Mehrere übernehmen …' }))
  const d = await screen.findByRole('dialog', { name: 'Mehrere übernehmen' })
  const button = await within(d).findByRole('button', { name: /^Fehlende Anschriften mit KI lesen/ }) as HTMLButtonElement
  expect(button.disabled).toBe(true)
  fireEvent.click(within(d).getByRole('checkbox', { name: 'Foto Eins' }))
  expect(aiAsked).toEqual([])
  fireEvent.click(within(d).getByRole('button', { name: 'Fehlende Anschriften mit KI lesen (1)' }))
  await within(d).findByText(/Übermittlung an Dienst X ist noch nicht bestätigt/)
  aiReply = answer({ address: 'Neuweg 2, 01067 Dresden', issuer: 'Foto Eins', image: true, reason: null })
  fireEvent.click(within(d).getByRole('button', { name: 'Fehlende Anschriften mit KI lesen (1)' }))
  await within(d).findByText(/Von der KI gelesen, bitte mit der Rechnung vergleichen/)
  expect((within(d).getByRole('textbox', { name: 'Anschrift von Foto Eins' }) as HTMLInputElement).value).toBe('Neuweg 2, 01067 Dresden')
  expect(aiAsked).toEqual(['f0.jpg', 'f0.jpg'])
  expect(sent).toHaveLength(0)
})

const receiptOf = (name: string, i: number) => ({ key: name.toLowerCase(), name, contractorId: null, addresses: [], pdfs: [], receipt: { file: `f${i}.jpg`, date: '2025-01-02', mimeType: 'image/jpeg' } })
const jsonReply = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
// „Mehrere übernehmen“ mit Fotos, alle angekreuzt
const openForAi = async (names: string[], props: { onOpenAiSettings?: () => void } = {}) => {
  list = { contractors: [], suggestions: names, vendors: [] }
  invoices = names.map(receiptOf)
  render(<UIProvider><Wartung units={units} tenancies={[]} {...props} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Dienstleister' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Mehrere übernehmen …' }))
  const d = await screen.findByRole('dialog', { name: 'Mehrere übernehmen' })
  fireEvent.click(within(d).getByRole('checkbox', { name: /^Alle/ }))
  return { d, start: async () => fireEvent.click(await within(d).findByRole('button', { name: `Fehlende Anschriften mit KI lesen (${names.length})` })), field: (name: string) => within(d).getByRole('textbox', { name: `Anschrift von ${name}` }) as HTMLInputElement }
}

test('#1277 was während des Lesens von Hand eingetippt wird, überschreibt die KI nicht', async () => {
  const { d, start, field } = await openForAi(['Foto Eins', 'Foto Zwei'])
  aiReply = () => {
    if (aiAsked.length === 1) fireEvent.change(field('Foto Zwei'), { target: { value: 'Von Hand 99, 01067 Dresden' } })
    return jsonReply({ address: 'Gartenweg 12, 01067 Musterstadt', issuer: null, image: true, reason: null })
  }
  await start()
  await waitFor(() => expect(aiAsked).toHaveLength(2))
  await waitFor(() => expect(within(d).queryByRole('button', { name: 'Lesen abbrechen' })).toBeNull())
  expect(field('Foto Eins').value).toBe('Gartenweg 12, 01067 Musterstadt')
  expect(field('Foto Zwei').value).toBe('Von Hand 99, 01067 Dresden')
})

test('#1277 ein Beleg, den die KI nicht lesen kann, hält die übrigen nicht auf; ist die KI weg, endet es mit Namen', async () => {
  const settings = vi.fn()
  const { d, start, field } = await openForAi(['Foto Eins', 'Foto Zwei'], { onOpenAiSettings: settings })
  aiReply = () => (aiAsked.at(-1) === 'f0.jpg' ? jsonReply({ error: 'kann keine Bilder', reason: 'model', kept: true, file: 'f0.jpg' }, 502) : jsonReply({ address: 'Neuweg 2, 01067 Dresden', issuer: null, image: true, reason: null }))
  await start()
  await waitFor(() => expect(field('Foto Zwei').value).toBe('Neuweg 2, 01067 Dresden'))
  expect(within(d).getByText(/KI-Modell steht nicht bereit oder kann diesen Beleg nicht lesen/)).toBeTruthy()
  fireEvent.click(await within(d).findByRole('button', { name: 'KI-Einstellungen öffnen' }))
  expect(settings).toHaveBeenCalledTimes(1)
  cleanup()
  aiAsked = []
  aiReply = () => jsonReply({ error: 'weg', reason: 'unreachable', kept: true, file: 'f0.jpg' }, 502)
  const again = await openForAi(['Foto Eins', 'Foto Zwei'])
  await again.start()
  await within(again.d).findByText(/Bei „Foto Eins“ abgebrochen.*nicht erreichbar/)
  expect(aiAsked).toEqual(['f0.jpg'])
})

test('#1277 Speichern wartet nicht auf das Lesen der E-Rechnungen', async () => {
  list = { contractors: [], suggestions: ['Glas Klar', 'Stadtwerke'], vendors: [] }
  invoices = [{ ...klar, addresses: [], pdfs: [{ file: 'haengt.pdf', date: null }] }]
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Mehrere übernehmen …' }))
  const d = await screen.findByRole('dialog', { name: 'Mehrere übernehmen' })
  fireEvent.click(within(d).getByRole('checkbox', { name: 'Stadtwerke' }))
  await within(d).findByText(/noch 1/)
  fireEvent.click(within(d).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent[0]?.body).toEqual({ create: [{ name: 'Stadtwerke' }], fill: [] }))
})
