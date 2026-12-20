// @vitest-environment jsdom
// Fehler mit Ausweg, durch die echten Seiten gespielt: Scheitert die KI an einem Beleg, der schon gespeichert
// ist, steht er als „Gespeichert, nicht ausgewertet“ da, mit einem Satz zum Grund, „Von Hand erfassen“, „Erneut
// versuchen“ (ohne neue Kopie) und, wo die Einstellungen helfen, „KI-Einstellungen öffnen“. Der Satz des Servers
// steht unter „Mehr dazu“. Ein Fehler ohne gespeicherten Beleg bleibt rot. Abgelegt wird seit #765 (Punkt 5) nur im
// Eingang.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import Belege from './Belege'

const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const SERVER_TEXT = 'Ollama ist unter http://127.0.0.1:11434 nicht erreichbar. Läuft Ollama? Die Adresse steht in den Einstellungen.'

let sent: FormData[]
let answer: () => Record<string, unknown>
// Die Belege der Ablage: Nach einem Scheitern liegt der Beleg dort (GET /api/uploads)
let stored: string[]
// Hält die Ablage leer, bis der Test sie freigibt (der Beleg steht dann noch nicht unter „Ohne Position“)
let hideStored: boolean
// Weitere Belege ohne Position (#1051: der gezeigte steht hinter „Ältere anzeigen“)
let extra: string[]

beforeEach(() => {
  sent = []
  stored = []
  hideStored = false
  extra = []
  answer = () => ({ error: SERVER_TEXT, file: 'srv-foto.jpg', reason: 'unreachable', kept: true, provider: 'ollama' })
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    // Der Beleg ist gespeichert, bevor er ausgewertet wird; unter diesem Namen nennt ihn auch die Fehlerantwort
    if (url === '/api/upload') return Promise.resolve(new Response(JSON.stringify({ file: 'srv-foto.jpg' }), { status: 200, headers: { 'content-type': 'application/json' } }))
    const method = init?.method ?? 'GET'
    if (url === '/api/extract' || url === '/api/intake') {
      if (init?.body instanceof FormData) sent.push(init.body)
      const a = answer()
      if (typeof a.file === 'string' && !stored.includes(a.file)) stored.push(a.file)
      return Promise.resolve(new Response(JSON.stringify(answer()), { status: 502, headers: { 'content-type': 'application/json' } }))
    }
    const upload = (file: string) => ({ file, size: 4, mtime: '2026-01-01T00:00:00.000Z', originalName: 'foto.jpg', mimeType: 'image/jpeg',
      uploadedAt: '2026-01-01T00:00:00.000Z', sha256: file, propertyId: null, year: null, invoiceDate: null, kind: 'receipt' })
    const data = method !== 'GET' ? { ok: true } : url === '/api/uploads' ? (hideStored ? [] : [...stored.map(upload), ...extra.map((f) => ({ ...upload(f), originalName: `${f}.pdf`, mimeType: 'application/pdf' }))]) : []
    return Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } }))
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
  fireEvent.change(input, { target: { files: [new File(['JPEG'], 'foto.jpg', { type: 'image/jpeg' })] } })
}

async function expectKept() {
  expect(await screen.findByText('Gespeichert, nicht ausgewertet')).toBeTruthy()
  // Im Eingang steht der Hinweis zuerst am Eintrag der Warteschlange und wandert an die Karte des Belegs, sobald
  // „Ohne Position“ nachgeladen ist (entryCards in BelegeEingang.tsx). Gewartet wird auf diesen Endzustand,
  // nicht auf den ersten Text, sonst scheitert der Test, wenn das Nachladen unter Last länger braucht (#534).
  await waitFor(() => expect(screen.getByText('Gespeichert, nicht ausgewertet').closest('li.receipt-card')?.getAttribute('data-file')).toBe('srv-foto.jpg'))
  expect(screen.getByText(/Die KI ist gerade nicht erreichbar\. Ist der Rechner mit der KI eingeschaltet, oder läuft Ollama\?/)).toBeTruthy()
  expect(screen.getByText(/Ihr Beleg ist gespeichert und steht im Eingang\. Sie können ihn jetzt von Hand erfassen oder es später erneut versuchen\./)).toBeTruthy()
  expect(screen.queryByText('Fehler')).toBeNull()
  // Im Eingang steht der Hinweis an der Karte des gespeicherten Belegs unter „Ohne Position“, einmal
  expect(screen.getAllByText('Gespeichert, nicht ausgewertet')).toHaveLength(1)
  expect(screen.getByText('Gespeichert, nicht ausgewertet').closest('li.receipt-card')?.getAttribute('data-file')).toBe('srv-foto.jpg')
  expect(screen.queryByRole('button', { name: 'Entfernen' })).toBeNull()
  // Bei „nicht erreichbar“ helfen die Einstellungen nicht weiter
  expect(screen.queryByRole('button', { name: 'KI-Einstellungen öffnen' })).toBeNull()
  // Der Satz des Servers steht eingeklappt unter „Mehr dazu“
  const text = screen.getByText(SERVER_TEXT)
  expect(text.closest('[hidden]')).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Mehr dazu' }))
  expect(screen.getByText(SERVER_TEXT).closest('[hidden]')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Von Hand erfassen' }))
  // Im Eingang ohne den Weg der App (Seite allein) zu Objekt, Jahr und Zuordnen an derselben Karte
  expect(document.activeElement?.closest('.receipt-inbox-controls')).not.toBeNull()

  // Erneut versuchen: nur der Name des Belegs geht hin, keine neue Datei
  answer = () => ({ error: 'Der Dienst lehnt den Schlüssel ab.', file: 'srv-foto.jpg', reason: 'key', kept: true })
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  await waitFor(() => expect(sent).toHaveLength(2))
  // Der Fokus fällt nicht auf body, sondern bleibt beim Eintrag (Durchsicht #487)
  await screen.findByText('Der Dienst nimmt den Schlüssel nicht an.', { exact: false })
  expect(document.activeElement).not.toBe(document.body)
  expect(document.activeElement?.closest('[data-queue-entry], li.receipt-card')).not.toBeNull()
  // Schon der erste Versuch nennt den Beleg nur: Er ging vor der Auswertung in die Ablage
  expect([sent[0]?.get('file'), sent[0]?.get('existingFile')]).toEqual([null, 'srv-foto.jpg'])
  expect([sent[1]?.get('file'), sent[1]?.get('existingFile')]).toEqual([null, 'srv-foto.jpg'])
  expect(await screen.findByText('Der Dienst nimmt den Schlüssel nicht an.', { exact: false })).toBeTruthy()
}

test('Eingang: ein gespeicherter Beleg ohne Auswertung bietet die Auswege an seiner Karte an', async () => {
  const onOpenAiSettings = vi.fn()
  const { container } = render(
    <PeriodProvider>
      <PropertyProvider>
        <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} onOpenAiSettings={onOpenAiSettings} renderThumb={() => Promise.resolve('')} />
      </PropertyProvider>
    </PeriodProvider>,
  )
  await upload(container)
  await expectKept()
  fireEvent.click(await screen.findByRole('button', { name: 'KI-Einstellungen öffnen' }))
  expect(onOpenAiSettings).toHaveBeenCalled()
})

test('ohne gespeicherten Beleg bleibt es ein roter Fehler', async () => {
  answer = () => ({ error: 'Ein Seitenbild ist größer als 5 MB.' })
  const { container } = render(
    <PeriodProvider>
      <PropertyProvider>
        <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
      </PropertyProvider>
    </PeriodProvider>,
  )
  await upload(container)
  expect(await screen.findByText('Ein Seitenbild ist größer als 5 MB.')).toBeTruthy()
  expect(screen.getAllByText('Fehler').length).toBeGreaterThan(0)
  expect(screen.queryByText('Gespeichert, nicht ausgewertet')).toBeNull()
})

// Durchsicht #487: Scheitert bei einem Zählerfoto das Ablesen, führt „Von Hand erfassen“ zur Seite Zähler.
test('Eingang: bei einem Zählerfoto führt „Von Hand erfassen“ zur Ablesung von Hand', async () => {
  answer = () => ({ error: 'Ollama antwortet mit 500', file: 'srv-zaehler.jpg', reason: 'other', kept: true, meterPhoto: true })
  const onOpenMeters = vi.fn()
  const { container } = render(
    <PeriodProvider>
      <PropertyProvider>
        <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} onOpenMeters={onOpenMeters} />
      </PropertyProvider>
    </PeriodProvider>,
  )
  await upload(container)
  fireEvent.click(await screen.findByRole('button', { name: 'Von Hand erfassen' }))
  expect(onOpenMeters).toHaveBeenCalled()
})

// Nacharbeit #765: Der Weg lief vorher nur über die Ablage der Seite Kosten. Steht der gespeicherte Beleg noch nicht unter
// „Ohne Position“, trägt sein Eintrag „Aus der Liste nehmen“; danach sagt eine Zeile, wo er liegt, und „Beleg zeigen“
// führt zu seiner Karte, sobald sie da ist.
test('Eingang: „Aus der Liste nehmen“ lässt den Beleg liegen, „Beleg zeigen“ führt zu seiner Karte', async () => {
  hideStored = true
  const { container } = render(
    <PeriodProvider>
      <PropertyProvider>
        <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
      </PropertyProvider>
    </PeriodProvider>,
  )
  await upload(container)
  // Erst gespeichert führt der Knopf zu `takeOff`; vorher nimmt der gleichnamige Knopf den wartenden Eintrag heraus
  await screen.findByText('gespeichert', { selector: '.badge' })
  const takeOff = await screen.findByRole('button', { name: 'Aus der Liste nehmen (foto.jpg)' })
  // Die Seite lädt ihren Bestand mit dem neuen Zustand des Eintrags neu; dann steht der Beleg unter „Ohne Position“
  hideStored = false
  fireEvent.click(takeOff)
  const status = (await screen.findByText(/liegt weiter im Eingang/)).closest('[role="status"]')
  expect(status?.textContent).toContain('„foto.jpg“ liegt weiter im Eingang.')
  fireEvent.click(await screen.findByRole('button', { name: 'Beleg zeigen' }))
  const cardEl = container.querySelector('li.receipt-card[data-file="srv-foto.jpg"]') ?? expect.fail('keine Karte')
  await waitFor(() => expect(cardEl.contains(document.activeElement)).toBe(true))
})

// #1051 Schritt 3 (Durchsicht S2): Unter einer gemerkten Sortierung kann die Karte hinter „Ältere anzeigen“ stehen;
// „Beleg zeigen“ blättert dann bis zu ihr wie ein Sprung aus der Suche.
test('Eingang: „Beleg zeigen“ findet die Karte auch hinter „Ältere anzeigen“', async () => {
  hideStored = true
  extra = Array.from({ length: 24 }, (_, i) => `zz${String(i + 1).padStart(2, '0')}`)
  localStorage.setItem('mietfuchs.tabelle.eingang', JSON.stringify({ v: 1, sort: { column: 'name', dir: 'desc' }, filters: [] }))
  const { container } = render(
    <PeriodProvider>
      <PropertyProvider>
        <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
      </PropertyProvider>
    </PeriodProvider>,
  )
  await upload(container)
  await screen.findByText('gespeichert', { selector: '.badge' })
  const takeOff = await screen.findByRole('button', { name: 'Aus der Liste nehmen (foto.jpg)' })
  hideStored = false
  fireEvent.click(takeOff)
  fireEvent.click(await screen.findByRole('button', { name: 'Beleg zeigen' }))
  await waitFor(() => {
    const cardEl = container.querySelector('li.receipt-card[data-file="srv-foto.jpg"]') ?? expect.fail('keine Karte')
    expect(cardEl.contains(document.activeElement)).toBe(true)
  })
})
