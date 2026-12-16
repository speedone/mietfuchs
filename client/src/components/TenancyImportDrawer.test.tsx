// @vitest-environment jsdom
// Seitenfenster „Mietverhältnisse einlesen“ (#695): Vorschau je Mietverhältnis, Wohnungswahl und Bestätigung planen
// neu, „Einlesen“ schickt Datei, Antworten und Marke; 409 zeigt die neue Vorschau. Der Server ist nachgebaut.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from './feedback'
import type { TenancyImportDecisions, TenancyImportEntry, TenancyImportPreview } from '../types'
import TenancyImportDrawer from './TenancyImportDrawer'
import { entryDetails, tenancyDecisionsOf, tenancyOpenText, tenancyPreviewText } from '../tenancyImportView'

const UNITS = [{ id: 'u1', label: 'EG links' }, { id: 'u2', label: 'OG rechts' }]
const CHOICE = { key: 'dachgeschoss', text: 'Dachgeschoss', reason: 'Eine Wohnung „Dachgeschoss“ gibt es in diesem Objekt nicht.', candidates: ['u1', 'u2'], lines: [2] }
const entry = (lines: number[], status: TenancyImportEntry['status'], over: Partial<TenancyImportEntry> = {}): TenancyImportEntry =>
  ({ lines, unitText: 'EG links', tenantName: 'A', startText: '01.03.2024', status, ...over })

// Der nachgebaute Plan: Zeile 2 braucht die Wohnung, Zeilen 3 und 4 eine Bestätigung, Zeile 5 abgelehnt.
function planFor(d: TenancyImportDecisions): TenancyImportPreview {
  const chosen = d.units[CHOICE.key]
  const first = chosen === undefined ? entry([2], 'choose', { unitText: 'Dachgeschoss', choiceKey: CHOICE.key })
    : chosen === '' ? entry([2], 'skipped', { unitText: 'Dachgeschoss' }) : entry([2], 'new', { unitText: 'Dachgeschoss', unitId: chosen, start: '2024-03-01', end: null })
  const confirmed = d.confirmed.includes(3)
  const entries = [
    first,
    entry([3, 4], 'question', {
      unitId: 'u1', tenantName: 'Familie Müller', start: '2024-03-01', end: null, confirmed,
      personHistory: [{ from: '2024-03-01', persons: 2 }], baseRents: [{ from: '2024-03', monthlyCents: 65000 }],
      prepayments: [{ from: '2024-03', monthlyCents: 18000 }, { from: '2025-01', monthlyCents: 20000 }],
      message: 'Dieses Mietverhältnis überschneidet sich in derselben Wohnung mit „Vormieter“ vom 01.03.2024 bis 31.03.2024.',
      note: 'Die Heizkosten dieser Wohnung rechnet die Heizanlage „Gaskessel“ mit eigener Heizvorauszahlung ab.',
    }),
    entry([5], 'rejected', { message: 'Zeile 5: Die Personenzahl zum Einzug fehlt.' }),
  ]
  const write = entries.filter((e) => e.status === 'new' || (e.status === 'question' && e.confirmed)).length
  const open = entries.filter((e) => e.status === 'choose').length
  return {
    entries, choices: [CHOICE], units: UNITS, rows: 4,
    summary: { total: 3, write, unconfirmed: confirmed ? 0 : 1, open, skipped: entries.filter((e) => e.status === 'skipped').length, duplicates: 0, rejected: 1 },
    ready: open === 0 && write > 0, token: `marke:${JSON.stringify(d)}`,
  }
}

type Sent = { url: string; fields: Record<string, string> }
let sent: Sent[]
let importReply: (fields: Record<string, string>) => Response
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  sent = []
  importReply = () => json({ ok: true, written: 2, sentence: '2 Mietverhältnisse aus einer Tabelle eingelesen.' })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const fields = init?.body instanceof FormData
      ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : `Datei ${(v as File).name}`]))
      : {}
    sent.push({ url, fields })
    if (url.startsWith('/api/import/tenancies/plan')) return json(planFor(JSON.parse(fields.decisions ?? '{"units":{},"confirmed":[]}') as TenancyImportDecisions))
    if (url.startsWith('/api/import/tenancies')) return importReply(fields)
    return json({ ok: true })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function open(onDone = vi.fn()) {
  render(<UIProvider><TenancyImportDrawer propertyId="objekt-1" onClose={vi.fn()} onDone={onDone} /></UIProvider>)
  return { onDone }
}
const chooseFile = () => {
  fireEvent.change(screen.getByLabelText('CSV-Datei mit Mietverhältnissen'), { target: { files: [new File(['Wohnung;Mieter;Einzug\n'], 'mieter.csv', { type: 'text/csv' })] } })
}
const lineOf = (line: number): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`tr[data-line="${line}"]`)
  if (!el) throw new Error(`Zeile ${line} fehlt`)
  return el
}
const einlesen = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Einlesen' })

test('Ohne Datei: Vorlage zum Herunterladen, „Einlesen“ gesperrt, nichts gefragt', () => {
  open()
  expect(screen.getByRole('link', { name: 'Vorlage herunterladen (CSV)' }).getAttribute('href')).toBe('/api/import/tenancies/template')
  expect(einlesen().disabled).toBe(true)
  expect(sent).toEqual([])
})

test('Vorschau, Wohnungswahl und Bestätigung planen neu; „Einlesen“ schickt Antworten und Marke', async () => {
  const { onDone } = open()
  chooseFile()
  await screen.findByText(/wird nichts angelegt/)
  expect(sent[0]?.url).toBe('/api/import/tenancies/plan?property=objekt-1')
  expect(within(lineOf(5)).getByText('abgelehnt')).toBeTruthy()
  expect(within(lineOf(3)).getByText('Vorauszahlung 180,00 €, 200,00 € ab 01.2025')).toBeTruthy()
  // Integrationsdurchsicht 0.21 K4: der Hinweis zur Heizvorauszahlung steht beim Mietverhältnis, er sperrt nichts.
  expect(within(lineOf(3)).getByText(/mit eigener Heizvorauszahlung ab/)).toBeTruthy()
  expect(einlesen().disabled).toBe(true)

  const select = screen.getByLabelText<HTMLSelectElement>(/Welche Wohnung ist „Dachgeschoss“/)
  fireEvent.change(select, { target: { value: 'u2' } })
  await waitFor(() => expect(within(lineOf(2)).getByText('wird angelegt')).toBeTruthy())
  expect(select.value).toBe('u2')
  expect(einlesen().disabled).toBe(false)

  fireEvent.click(within(lineOf(3)).getByRole('checkbox'))
  await waitFor(() => expect(sent.at(-1)?.fields.decisions).toBe(JSON.stringify({ units: { dachgeschoss: 'u2' }, confirmed: [3] })))
  await waitFor(() => expect(einlesen().disabled).toBe(false))
  fireEvent.click(einlesen())
  await waitFor(() => expect(onDone).toHaveBeenCalledWith('2 Mietverhältnisse eingelesen. Im Verlauf (Einstellungen, Reiter „Verlauf“) nehmen Sie das Einlesen mit „Rückgängig …“ in einem Schritt zurück.'))
  const last = sent.at(-1)
  expect(last?.url).toBe('/api/import/tenancies?property=objekt-1')
  expect(last?.fields.token).toBe(`marke:${JSON.stringify({ units: { dachgeschoss: 'u2' }, confirmed: [3] })}`)
})

test('409: die neue Vorschau steht da, mit dem Satz des Servers, und nichts wird gemeldet', async () => {
  importReply = () => json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: planFor({ units: {}, confirmed: [] }) }, 409)
  const { onDone } = open()
  chooseFile()
  const select = await screen.findByLabelText<HTMLSelectElement>(/Welche Wohnung ist „Dachgeschoss“/)
  fireEvent.change(select, { target: { value: '__skip' } })
  fireEvent.click(await within(lineOf(3)).findByRole('checkbox'))
  await waitFor(() => expect(einlesen().disabled).toBe(false))
  fireEvent.click(einlesen())
  await screen.findByText('Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.')
  expect(onDone).not.toHaveBeenCalled()
})

test('Sätze und Antworten ohne DOM', () => {
  expect(tenancyDecisionsOf([{ key: 'a' }, { key: 'b' }], [{ lines: [2, 3] }], { a: 'u1', b: '__skip', c: 'u2' }, [3, 2, 9]))
    .toEqual({ units: { a: 'u1', b: '' }, confirmed: [2] })
  expect(tenancyPreviewText({ total: 4, write: 1, unconfirmed: 0, open: 0, skipped: 1, duplicates: 1, rejected: 1 }))
    .toBe('1 Mietverhältnis wird angelegt (von 4); 1 Mietverhältnis ist schon erfasst, 1 Mietverhältnis wird abgelehnt, 1 Mietverhältnis lassen Sie aus. Gespeichert wird erst mit „Einlesen“.')
  expect(tenancyOpenText({ total: 1, write: 0, unconfirmed: 0, open: 0, skipped: 0, duplicates: 1, rejected: 0 })).toEqual(['In dieser Tabelle ist nichts einzulesen.'])
  expect(entryDetails({ start: '2024-03-15', end: '2025-06-30', personHistory: [{ from: '2024-03-15', persons: 2 }, { from: '2025-01-10', persons: 3 }] }))
    .toEqual(['15.03.2024 bis 30.06.2025', 'Personen 2, 3 ab 10.01.2025'])
})
