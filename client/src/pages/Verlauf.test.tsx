// @vitest-environment jsdom
// Die Seite „Verlauf“ (#318, Schritt 3) und ihre Logik (journalView.ts).
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import Verlauf from './Verlauf'
import { PropertyProvider } from '../property'
import { actorText, changeTitle, fieldLines, formatValue, type JournalChange, type JournalDetail, type JournalGroup } from '../journalView'

const GROUP: JournalGroup = {
  id: 7, at: '2026-10-24T08:15:00.000Z', method: 'DELETE', route: '/api/units/:id', description: 'Wohnung gelöscht',
  title: 'Wohnung gelöscht: EG links', propertyIds: ['objekt-1'], installationWide: false, rows: 2,
  firstId: 7, revertedBy: null, barrier: null, readOnly: false, newest: true,
}
const DETAIL: JournalDetail = {
  ...GROUP,
  changes: [
    { id: 1, table: 'tenancies', key: { id: 't1' }, op: 'delete', before: { id: 't1', unit_id: 'u1', tenant_name: 'Müller', persons: 2, start: '2024-01-01', end: null }, after: null, changed: ['id', 'tenant_name', 'persons', 'start', 'end', 'unit_id'], refs: { 'unit_id=u1': 'EG links' } },
    { id: 2, table: 'units', key: { id: 'u1' }, op: 'delete', before: { id: 'u1', name: 'EG links', area_m2: 60 }, after: null, changed: ['id', 'name', 'area_m2'], refs: {} },
  ],
}
let sent: string[]
let listed: JournalGroup[]
beforeEach(() => {
  sent = []
  listed = [GROUP]
  vi.stubGlobal('fetch', async (url: string) => {
    sent.push(url)
    const body = url.startsWith('/api/journal/') ? DETAIL : listed
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('Der Verlauf nennt jede Gruppe und lädt die Einzelheiten erst beim Aufklappen', async () => {
  render(<Verlauf />)
  const summary = await screen.findByText('Wohnung gelöscht: EG links')
  expect(screen.getByText('(2 Änderungen)')).toBeTruthy()
  expect(sent).toEqual(['/api/journal?limit=50&snapshots=1'])
  const details = summary.closest('details')
  if (!details) throw new Error('kein details')
  details.open = true
  fireEvent(details, new Event('toggle'))
  expect(await screen.findByText('Mietverhältnis gelöscht: Müller')).toBeTruthy()
  expect(sent).toEqual(['/api/journal?limit=50&snapshots=1', '/api/journal/7'])
  expect(screen.getByText('Mieter:')).toBeTruthy()
  expect(screen.getByText('01.01.2024')).toBeTruthy()
  // Der Verweis auf die Wohnung steht mit ihrem Namen da, nicht mit der Kennung (K4).
  expect(screen.getByText('Wohnung:')).toBeTruthy()
  expect(screen.getAllByText('EG links').length).toBeGreaterThan(0)
  expect(screen.queryByText('u1')).toBeNull()
})

test('Datenschutz: Die Seite sagt, dass auch Gelöschtes darin steht und wann es verfällt (K8)', async () => {
  render(<Verlauf />)
  expect(await screen.findByText(/auch Angaben, die Sie gelöscht haben/)).toBeTruthy()
  expect(screen.getByText(/verfallen nach zwölf\s+Monaten/)).toBeTruthy()
})

test('Ältere Änderungen: ein Doppelklick lädt die Seite nur einmal (K4)', async () => {
  listed = Array.from({ length: 50 }, (_, i) => ({ ...GROUP, id: 100 - i }))
  render(<Verlauf />)
  const button = await screen.findByRole('button', { name: /Ältere Änderungen laden/ })
  fireEvent.click(button)
  fireEvent.click(button)
  await screen.findAllByText('Wohnung gelöscht: EG links')
  expect(sent.filter((u) => u.includes('before=')).length).toBe(1)
})

test('Werte: Aufzählungen, Zeitstempel und Verweise in der Sprache der Oberfläche (K4)', () => {
  expect(formatValue('key', 'area')).not.toBe('area')
  expect(formatValue('cost_model', 'flatRate')).toBe('Pauschale (keine Abrechnung)')
  expect(formatValue('kind', 'settlement', 'payments')).toBe('Abrechnung')
  expect(formatValue('closed_at', '2025-01-10T08:15:00.000Z')).toMatch(/^10\.01\.2025, \d{2}:\d{2} Uhr$/)
  expect(formatValue('unit_id', 'u1', 'tenancies', { 'unit_id=u1': 'EG links' })).toBe('EG links')
  expect(formatValue('data', { $blob: 'FF' })).toBe('Binärdaten')
})

test('Ohne Änderungen sagt die Seite, was hier stehen wird', async () => {
  listed = []
  render(<Verlauf />)
  expect(await screen.findByText(/Noch keine Änderungen/)).toBeTruthy()
})

test('Eine Änderung zeigt nur die geänderten Felder mit alt und neu, in der Sprache der Oberfläche', () => {
  const change: JournalChange = {
    id: 1, table: 'cost_items', key: { id: 'c1' }, op: 'update',
    before: { id: 'c1', description: 'Grundsteuer', amount_cents: 12000, paid_on: null },
    after: { id: 'c1', description: 'Grundsteuer', amount_cents: 12500, paid_on: '2025-02-15' },
    changed: ['amount_cents', 'paid_on'],
    refs: {},
  }
  expect(changeTitle(change)).toBe('Kostenposition geändert: Grundsteuer')
  expect(fieldLines(change)).toEqual([
    { column: 'amount_cents', label: 'Betrag', before: formatValue('amount_cents', 12000), after: formatValue('amount_cents', 12500) },
    { column: 'paid_on', label: 'Bezahlt am', before: 'leer', after: '15.02.2025' },
  ])
})

test('Werte: Kennzeichen, eingefrorener Stand und unbekannte Spalten', () => {
  expect(formatValue('participates', 1)).toBe('ja')
  expect(formatValue('settlement', { $omitted: 1, length: 900 })).toBe('eingefrorener Stand (nicht im Verlauf)')
  expect(formatValue('irgendwas', 'x')).toBe('x')
  expect(changeTitle({ id: 1, table: 'neue_tabelle', key: {}, op: 'insert', before: null, after: {}, changed: [], refs: {} })).toBe('neue_tabelle angelegt')
})

// Durchsicht von PR #449, K3: Nach „Ältere Änderungen laden“ steht der Fokus auf dem ersten neuen Eintrag. Der Knopf
// verschwindet hier danach (die letzte Seite ist nicht voll); ohne das fiele der Fokus an den Anfang der Seite.
test('Ältere Änderungen: der Fokus geht auf den ersten neuen Eintrag, auch wenn der Knopf danach fehlt', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    sent.push(url)
    const older = url.includes('before=')
    const body = older
      ? [{ ...GROUP, id: 10, title: 'Älterer Eintrag' }, { ...GROUP, id: 9, title: 'Noch älter' }]
      : Array.from({ length: 50 }, (_, i) => ({ ...GROUP, id: 100 - i }))
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  render(<Verlauf />)
  const button = await screen.findByRole('button', { name: /Ältere Änderungen laden/ })
  button.focus()
  fireEvent.click(button)
  const first = await screen.findByText('Älterer Eintrag')
  expect(screen.queryByRole('button', { name: /Ältere Änderungen laden/ })).toBeNull()
  expect(document.activeElement).toBe(first.closest('summary'))
})

// #999: Der Verlauf steht unter den Einstellungen, zeigt aber das gewählte Objekt. Den Namen trägt die Kontextzeile des
// Reiters und der Filter; die Einleitung folgt dem Filter und behauptet bei „Alle Objekte“ kein einzelnes Objekt.
test('Filter nennt das Objekt beim Namen, die Einleitung folgt der Wahl', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const body = url.startsWith('/api/properties') ? [{ id: 'objekt-1', name: 'Lindenweg 3', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }]
      : url.startsWith('/api/journal/') ? DETAIL : listed
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  render(<PropertyProvider><Verlauf embedded /></PropertyProvider>)
  const option = await screen.findByRole('option', { name: 'Nur „Lindenweg 3“' })
  expect(screen.getByText(/Angezeigt werden die Änderungen dieses Objekts/)).toBeTruthy()
  fireEvent.change(option.closest('select')!, { target: { value: 'all' } })
  expect(await screen.findByText(/Angezeigt werden die Änderungen aller Objekte\./)).toBeTruthy()
  expect(screen.queryByText(/Angezeigt werden die Änderungen dieses Objekts/)).toBeNull()
})

test('Auslöser (#1243): Ein anderes Programm und die KI stehen mit Namen da, beim Menschen nichts Neues', async () => {
  listed = [
    { ...GROUP, id: 9, title: 'Zahlung angelegt', actor: { kind: 'key', name: 'Ablage im Büro' } },
    { ...GROUP, id: 8, title: 'Beleg ausgewertet', actor: { kind: 'ai', name: 'Assistent' } },
    GROUP,
  ]
  render(<Verlauf />)
  const line = async (title: string) => (await screen.findByText(title)).closest('summary')?.textContent
  expect(await line('Zahlung angelegt')).toMatch(/\(2 Änderungen\) · Anderes Programm: Ablage im Büro$/)
  expect(await line('Beleg ausgewertet')).toMatch(/ · KI: Assistent$/)
  expect(await line('Wohnung gelöscht: EG links')).toMatch(/\(2 Änderungen\)$/)
  expect(actorText({ kind: 'ai', name: ' ' })).toBe('KI')
})
