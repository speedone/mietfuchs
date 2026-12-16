// @vitest-environment jsdom
// Die KI-Auswertung schickt Objekt und Jahr mit (Belegbuchung, #170). Ein nicht gebuchter Beleg
// steht dann im Posteingang des richtigen Objekts statt „ohne Objekt“, und die Auswertung bekommt
// ein Jahr, wenn der Beleg keines nennt. Seit #765 (Punkt 5) legt nur der Eingang ab; die Seite Kosten
// verweist dorthin und gibt gezogene Dateien weiter.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import Kosten from './Kosten'
import Belege from './Belege'
import { uploadAnswer } from '../testing/storedUpload'

const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const YEAR = new Date().getFullYear() - 1
let sent: FormData[]
let urls: string[]
let answer: unknown
let posted: Record<string, unknown>[]

beforeEach(() => {
  sent = []
  urls = []
  posted = []
  answer = { file: 'beleg.jpg', kind: 'rechnung', extraction: { positions: [] }, assessment: null }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/upload') return uploadAnswer(init)
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url === '/api/extract' || url === '/api/intake') {
      urls.push(url)
      if (init?.body instanceof FormData) sent.push(init.body)
      return json(answer)
    }
    if ((init?.method ?? 'GET') === 'POST' && url === '/api/readings') {
      posted.push(JSON.parse(String(init?.body)))
      return json({ ok: true })
    }
    if (url.split('?')[0] === '/api/meters') return json([{ id: 'm1', propertyId: 'objekt-1', name: 'Wasser EG', unitId: 'u1', type: 'kaltwasser', unit: 'm³', meterNumber: '4711' }])
    if (url.split('?')[0] === '/api/properties') return json([{ id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    return json([])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function upload(container: HTMLElement) {
  const input = await waitFor(() => {
    const found = container.querySelector('input[type="file"][multiple]')
    if (!(found instanceof HTMLInputElement)) throw new Error('das Dateifeld ist noch nicht da')
    return found
  })
  fireEvent.change(input, { target: { files: [new File(['JPEG'], 'beleg.jpg', { type: 'image/jpeg' })] } })
  await waitFor(() => expect(sent).toHaveLength(1))
}

test('Eingang: ebenso, auch für einen Beleg aus dem Posteingang', async () => {
  const { container } = render(<PeriodProvider><PropertyProvider><Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} /></PropertyProvider></PeriodProvider>)
  await upload(container)
  expect(sent[0]?.get('propertyId')).toBe('objekt-1')
  expect(sent[0]?.get('year')).toBe(String(YEAR))
})

test('Eingang: ohne Angabe der Belegart, damit Zählerfotos erkannt werden', async () => {
  const { container } = render(<PeriodProvider><PropertyProvider><Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} /></PropertyProvider></PeriodProvider>)
  await upload(container)
  expect(sent[0]?.get('docType')).toBeNull()
})

// #490: Andere Dateien als PDF und Bild fielen still weg; jetzt sagt es die Ablage.
// Seit #802 nimmt der Eingang jede Datei: Ein Brief als Word-Datei ist ein Dokument, wird nur gespeichert und geht nie an
// die KI (Entwurf 14.3); ein Kontoauszug bleibt abgewiesen.
test('Eingang: eine Datei, die weder PDF noch Bild ist, wird als Dokument gespeichert, nicht ausgewertet', async () => {
  const { container } = render(<PeriodProvider><PropertyProvider><Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} /></PropertyProvider></PeriodProvider>)
  const input = await waitFor(() => container.querySelector('input[type="file"][multiple]') as HTMLInputElement ?? expect.fail('kein Dateifeld'))
  const stored: string[] = []
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/upload' && init?.body instanceof FormData) stored.push((init.body.get('file') as File).name)
    return inner(url, init)
  })
  fireEvent.change(input, { target: { files: [new File(['x'], 'brief.docx', { type: 'application/msword' })] } })
  await waitFor(() => expect(stored).toEqual(['brief.docx']))
  // Gespeichert, aber nie an die Auswertung
  expect(urls).toEqual([])
  expect(sent).toHaveLength(0)
  expect(screen.queryByText(/lassen sich als Beleg hochladen/)).toBeNull()
})

// #765, Punkt 5: ein Eingang. Die Seite Kosten hat keine Ablage mehr, sondern einen Satz und „Zum Eingang“.
test('Kosten: keine eigene Ablage, ein Satz und „Zum Eingang“', async () => {
  const onOpenInbox = vi.fn()
  const { container } = render(<PeriodProvider><PropertyProvider><Kosten units={UNITS} settings={null} onOpenInbox={onOpenInbox} onDropToInbox={() => {}} /></PropertyProvider></PeriodProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Zum Eingang' }))
  expect(onOpenInbox).toHaveBeenCalled()
  expect(screen.getByText(/legen Sie im Eingang ab/)).toBeTruthy()
  expect(container.querySelector('.dropzone')).toBeNull()
  expect(screen.queryByText(/hierher ziehen/)).toBeNull()
})

const fileDrag = (name = 'beleg.jpg') => ({ dataTransfer: { files: [new File(['JPEG'], name, { type: 'image/jpeg' })], types: ['Files'], dropEffect: 'none' } })

test('Kosten: eine auf die Seite gezogene Datei geht an den Eingang, die Seite lädt selbst nichts hoch', async () => {
  const onDropToInbox = vi.fn()
  const { container } = render(<PeriodProvider><PropertyProvider><Kosten units={UNITS} settings={null} onOpenInbox={() => {}} onDropToInbox={onDropToInbox} /></PropertyProvider></PeriodProvider>)
  await screen.findByRole('button', { name: 'Zum Eingang' })
  fireEvent.dragEnter(window, fileDrag())
  // Während des Ziehens ist die Karte mit dem Verweis hervorgehoben
  await waitFor(() => expect(container.querySelector('[data-inbox-referral]')?.classList.contains('over')).toBe(true))
  const drop = fileDrag()
  fireEvent.drop(window, drop)
  expect(onDropToInbox).toHaveBeenCalledTimes(1)
  expect(onDropToInbox.mock.calls[0]?.[0]).toEqual(drop.dataTransfer.files)
  await waitFor(() => expect(container.querySelector('[data-inbox-referral]')?.classList.contains('over')).toBe(false))
  expect(sent).toHaveLength(0)
})

// Nacharbeit #765: Auswählen statt Ziehen geht ebenso in den Eingang, ohne Klick mehr als mit der früheren Ablage.
test('Kosten: „Dateien ablegen …“ steht oben rechts, öffnet den Dateidialog und gibt die Dateien an den Eingang', async () => {
  const onDropToInbox = vi.fn()
  const { container } = render(<PeriodProvider><PropertyProvider><Kosten units={UNITS} settings={null} onOpenInbox={() => {}} onDropToInbox={onDropToInbox} /></PropertyProvider></PeriodProvider>)
  const choose = await screen.findByRole('button', { name: 'Dateien ablegen …' })
  // #991, ein Ort je Aktion: was die Seite einliest, steht oben rechts hinter dem Primärknopf
  expect(choose.closest('.page-head-actions')).not.toBeNull()
  const input = container.querySelector<HTMLInputElement>('input[type="file"][aria-label="Belege für den Eingang auswählen"]') ?? expect.fail('kein Dateifeld')
  const clicked = vi.spyOn(input, 'click')
  fireEvent.click(choose)
  expect(clicked).toHaveBeenCalled()
  const file = new File(['JPEG'], 'beleg.jpg', { type: 'image/jpeg' })
  fireEvent.change(input, { target: { files: [file] } })
  expect(onDropToInbox).toHaveBeenCalledWith([file])
  expect(sent).toHaveLength(0)
})

test('Kosten: ohne Zeigegerät nennt der Satz das Ziehen nicht', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  render(<PeriodProvider><PropertyProvider><Kosten units={UNITS} settings={null} onOpenInbox={() => {}} onDropToInbox={() => {}} /></PropertyProvider></PeriodProvider>)
  const text = await screen.findByText(/legen Sie im Eingang ab/)
  expect(text.textContent).not.toMatch(/Ziehen/)
})

test('Kosten: gezogener Text zählt nicht, und mit offenem Seitenfenster bleibt das Ziehen beim Browser', async () => {
  const onDropToInbox = vi.fn()
  render(<PeriodProvider><PropertyProvider><Kosten units={UNITS} settings={null} onOpenInbox={() => {}} onDropToInbox={onDropToInbox} /></PropertyProvider></PeriodProvider>)
  await screen.findByRole('button', { name: 'Zum Eingang' })
  fireEvent.drop(window, { dataTransfer: { files: [], types: ['text/plain'] } })
  expect(onDropToInbox).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '+ Kostenposition anlegen' }))
  await screen.findByRole('dialog', { name: 'Kostenposition anlegen' })
  fireEvent.drop(window, fileDrag())
  expect(onDropToInbox).not.toHaveBeenCalled()
})

test('Kosten: der Verweis nennt die offenen Auswertungen dieses Objekts', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.split('?')[0] === '/api/assessments') return json([{ id: 'a1', propertyId: 'objekt-1', year: YEAR, open: true, lines: [], originalName: 'a.pdf', sumWarning: null }, { id: 'a2', propertyId: 'objekt-1', year: YEAR, open: true, lines: [], originalName: 'b.pdf', sumWarning: null }])
    if (url.split('?')[0] === '/api/properties') return json([{ id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    return json([])
  })
  render(<PeriodProvider><PropertyProvider><Kosten units={UNITS} settings={null} onOpenInbox={() => {}} /></PropertyProvider></PeriodProvider>)
  expect(await screen.findByText('Im Eingang sind 2 Einträge offen.')).toBeTruthy()
})

// Was App.tsx in den Eingang bringt, legt er ab wie über seine Ablage: mit Objekt und Jahr, ohne Belegart, einmal.
test('Eingang: Dateien von der Seite Kosten werden abgelegt wie über die Ablage, je Übergabe einmal', async () => {
  const onIncomingDone = vi.fn()
  const files = [new File(['JPEG'], 'beleg.jpg', { type: 'image/jpeg' })]
  const { rerender } = render(<PeriodProvider><PropertyProvider><Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} incoming={{ files, seq: 1 }} onIncomingDone={onIncomingDone} /></PropertyProvider></PeriodProvider>)
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(onIncomingDone).toHaveBeenCalled()
  expect(sent[0]?.get('propertyId')).toBe('objekt-1')
  expect(sent[0]?.get('year')).toBe(String(YEAR))
  expect(sent[0]?.get('docType')).toBeNull()
  rerender(<PeriodProvider><PropertyProvider><Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} incoming={{ files, seq: 1 }} onIncomingDone={onIncomingDone} /></PropertyProvider></PeriodProvider>)
  await new Promise((r) => setTimeout(r, 50))
  expect(sent).toHaveLength(1)
})
