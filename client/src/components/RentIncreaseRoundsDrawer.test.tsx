// @vitest-environment jsdom
// Die Ansicht der Runde (#1154): Auswahl, Zusammenfassung, umbenennen, herausnehmen, zuordnen, neue Runde, auflösen, danach
// „Rückgängig …“ für genau diesen Schritt.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { RentIncreaseRoundLetter, RentIncreaseRounds } from '../../../shared/types.ts'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import RentIncreaseRoundsDrawer from './RentIncreaseRoundsDrawer'

const letter = (id: string, over: Partial<RentIncreaseRoundLetter> = {}): RentIncreaseRoundLetter => ({
  id, tenancyId: `t${id}`, kind: 'comparison', createdOn: '2026-12-20', receivedOn: null, effectiveFrom: '2027-03', fromCents: 50000, toCents: 56000, status: 'draft', agreedCents: null, decidedOn: null,
  roundId: 'r', tenantName: `Mieter ${id}`, unitName: `Whg ${id}`, propertyId: 'A', propertyName: 'Haus A', tenancyEnd: null, archivedOn: null, consent: null, ...over,
})
let data: RentIncreaseRounds
let sent: { url: string; method: string; body: unknown }[] = []
let undone: RentIncreaseRounds
let answer: { status: number; body: unknown }
const opened = vi.fn()
const changedRound = vi.fn()
beforeEach(() => {
  localStorage.clear()
  sent = []
  opened.mockClear()
  changedRound.mockClear()
  answer = { status: 200, body: { id: 'r', name: 'Dezember', count: 1, groupId: 7 } }
  data = {
    today: '2026-12-22', rounds: [{ id: 'r', name: 'Dezember', createdOn: '2026-12-20' }, { id: 'q', name: 'Alt', createdOn: '2023-01-01' }],
    letters: [letter('1', { status: 'agreed', receivedOn: '2026-12-21' }), letter('2'), letter('3', { roundId: 'q' }), letter('4', { roundId: null })],
  }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if ((init?.method ?? 'GET') === 'GET') return json(url.startsWith('/api/rent-increase-rounds') ? data : [])
    sent.push({ url: url.split('?')[0] ?? url, method: init?.method ?? '', body: init?.body ? JSON.parse(String(init.body)) as unknown : null })
    if (url.endsWith('/revert/preview')) return json({ kind: 'journal', mode: 'including', entry: { id: 7, firstId: 7, at: '2026-12-22T10:00:00Z', title: 'Runde aufgelöst' }, startId: 7, entries: [{ id: 7, at: '2026-12-22T10:00:00Z', title: 'Runde aufgelöst', rows: 2, reverted: false }], changes: 2, refusals: [], files: { restore: 0, trash: 0 }, notes: [], frozen: [], token: 'v' })
    if (url.endsWith('/revert')) { data = undone; return json({}) }
    return json(answer.body, answer.status)
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const closed = vi.fn()
const show = (roundId: string | null = null) => render(<PropertyProvider><UIProvider><RentIncreaseRoundsDrawer roundId={roundId} onRound={changedRound} onOpen={opened} onClose={closed} /></UIProvider></PropertyProvider>)
const open = async (roundId: string | null = null) => {
  show(roundId)
  await screen.findByRole('table', { name: 'Schreiben der Runde' })
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const ask = () => within(screen.getByRole('alertdialog'))

test('zeigt die jüngste Runde mit Zusammenfassung; eine andere wählt man aus; Öffnen führt zum Schreiben', async () => {
  await open()
  expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Runde' }).value).toBe('r')
  expect(screen.getByText(/^2 Schreiben: 1 zugestimmt, 1 offen/)).toBeTruthy()
  click('Schreiben an Mieter 1 öffnen')
  expect(opened).toHaveBeenCalledWith(expect.objectContaining({ id: '1', tenancyId: 't1', propertyId: 'A' }), 'r')
  fireEvent.change(screen.getByRole('combobox', { name: 'Runde' }), { target: { value: 'q' } })
  expect(changedRound).toHaveBeenLastCalledWith('q')
})

test('umbenennen: Feld mit dem Namen, danach Rückgängig; ein leerer Name geht nicht hinaus', async () => {
  await open('r')
  click('Runde umbenennen …')
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: /Neuer Name/ })
  expect(document.activeElement).toBe(field)
  fireEvent.change(field, { target: { value: ' ' } })
  click('Speichern')
  expect((await screen.findAllByText(/geben Sie der Runde einen Namen/)).length).toBeGreaterThan(0)
  expect(sent).toEqual([])
  answer = { status: 200, body: { id: 'r', name: 'Winter', count: 0, groupId: 9 } }
  fireEvent.change(field, { target: { value: 'Winter' } })
  click('Speichern')
  expect(await screen.findByText('Die Runde heißt jetzt „Winter“.')).toBeTruthy()
  expect(sent).toEqual([{ url: '/api/rent-increase-rounds/r', method: 'PUT', body: { name: 'Winter' } }])
  expect(screen.getByRole('button', { name: 'Rückgängig …' })).toBeTruthy()
})

test('herausnehmen ohne Rückfrage, aber mit Rückgängig; das letzte Schreiben fragt, weil die Runde mitgeht', async () => {
  await open('r')
  click('Herausnehmen: Schreiben an Mieter 2')
  expect(await screen.findByText(/Das Schreiben an Mieter 2 gehört nicht mehr zur Runde „Dezember“/)).toBeTruthy()
  expect(sent.at(-1)).toEqual({ url: '/api/rent-increase-rounds/r/letters', method: 'POST', body: { remove: ['2'] } })
  cleanup()
  await open('q')
  click('Herausnehmen: Schreiben an Mieter 3')
  await waitFor(() => expect(ask().getByText(/letzte Schreiben/)).toBeTruthy())
  expect(sent).toHaveLength(1)
})

test('zuordnen und eine neue Runde bilden: Schreiben anhaken', async () => {
  await open('r')
  click('Schreiben zuordnen …')
  expect(screen.queryByRole('checkbox', { name: /Mieter 1/ })).toBeNull()
  fireEvent.click(screen.getByRole('checkbox', { name: /Mieter 4/ }))
  click('1 Schreiben zuordnen')
  await waitFor(() => expect(sent.at(-1)).toEqual({ url: '/api/rent-increase-rounds/r/letters', method: 'POST', body: { add: ['4'] } }))
  await screen.findByText(/1 Schreiben der Runde „Dezember“ zugeordnet/)
  answer = { status: 409, body: { error: 'Eine Runde „Alt“ gibt es schon. Bitte wählen Sie einen anderen Namen.' } }
  click('Neue Runde …')
  fireEvent.change(screen.getByRole('textbox', { name: /Name der neuen Runde/ }), { target: { value: 'Alt' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /Mieter 1/ }))
  click('Runde aus 1 Schreiben bilden')
  expect((await screen.findAllByText(/gibt es schon/)).length).toBeGreaterThan(0)
  expect(sent.at(-1)).toEqual({ url: '/api/rent-increase-rounds', method: 'POST', body: { name: 'Alt', increaseIds: ['1'] } })
})

test('auflösen fragt und sagt, dass die Schreiben bleiben; ohne Runde steht das da', async () => {
  await open('r')
  click('Runde auflösen …')
  expect(ask().getByText(/Kein Schreiben wird gelöscht/)).toBeTruthy()
  answer = { status: 200, body: { id: null, name: 'Dezember', count: 2, groupId: 11 } }
  data = { ...data, rounds: [], letters: data.letters.map((l) => ({ ...l, roundId: null })) }
  fireEvent.click(ask().getByRole('button', { name: 'Auflösen' }))
  expect(await screen.findByText(/„Dezember“ ist aufgelöst/)).toBeTruthy()
  expect(sent.at(-1)).toMatchObject({ url: '/api/rent-increase-rounds/r', method: 'DELETE' })
  // Noch vier Schreiben: der Weg zu einer neuen; ohne Schreiben nur der Satz
  expect(await screen.findByRole('button', { name: 'Schreiben zu einer Runde zusammenfassen …' })).toBeTruthy()
  cleanup()
  data = { ...data, letters: [] }
  show()
  expect(await screen.findByText(/Es gibt keine Runde/)).toBeTruthy()
})

test('ohne Runde führt das Fenster gleich zum Bilden der ersten; Abbrechen führt zurück, nach dem Auflösen fragt ein Knopf', async () => {
  data = { ...data, rounds: [], letters: data.letters.map((l) => ({ ...l, roundId: null })) }
  show()
  const name = await screen.findByRole('textbox', { name: /Name der neuen Runde/ })
  // Wie im Browser: Der erste Klick im Fenster merkt sich den Stand, gegen den „Schließen“ vergleicht
  fireEvent.pointerDown(name)
  fireEvent.click(name)
  expect(document.activeElement).toBe(name)
  expect(screen.getAllByRole('checkbox')).toHaveLength(4)
  fireEvent.change(name, { target: { value: 'Winter 2026' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /Mieter 1/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Mieter 3/ }))
  answer = { status: 201, body: { id: 'n', name: 'Winter 2026', count: 2, groupId: 12 } }
  data = { ...data, rounds: [{ id: 'n', name: 'Winter 2026', createdOn: '2026-12-22' }], letters: data.letters.map((l) => ({ ...l, roundId: l.id === '1' || l.id === '3' ? 'n' : null })) }
  click('Runde aus 2 Schreiben bilden')
  expect(await screen.findByText(/^2 Schreiben: /)).toBeTruthy()
  expect(sent.at(-1)).toEqual({ url: '/api/rent-increase-rounds', method: 'POST', body: { name: 'Winter 2026', increaseIds: ['1', '3'] } })
  // Gebildet ist gespeichert: „Schließen“ fragt nicht nach verworfenen Änderungen
  closed.mockClear()
  fireEvent.click(screen.getAllByRole('button', { name: 'Schließen' }).at(-1) ?? expect.fail('Schließen'))
  await waitFor(() => expect(closed).toHaveBeenCalled())
  expect(screen.queryByRole('alertdialog')).toBeNull()
  // Aufgelöst: die Bestätigung bleibt stehen, gebildet wird erst auf Klick
  answer = { status: 200, body: { id: null, name: 'Winter 2026', count: 2, groupId: 13 } }
  data = { ...data, rounds: [], letters: data.letters.map((l) => ({ ...l, roundId: null })) }
  click('Runde auflösen …')
  fireEvent.click(ask().getByRole('button', { name: 'Auflösen' }))
  expect(await screen.findByText(/ist aufgelöst/)).toBeTruthy()
  fireEvent.click(await screen.findByRole('button', { name: 'Schreiben zu einer Runde zusammenfassen …' }))
  closed.mockClear()
  click('Abbrechen')
  expect(closed).toHaveBeenCalled()
})

test('Fokus (Durchsicht S4): Abbrechen und ein unveränderter Name zurück an den Knopf; ohne Änderung kein „Rückgängig“ (S5)', async () => {
  await open('r')
  for (const name of ['Runde umbenennen …', 'Schreiben zuordnen …', 'Neue Runde …']) {
    click(name)
    click('Abbrechen')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name })))
  }
  answer = { status: 200, body: { id: 'r', name: 'Dezember', count: 0, groupId: null } }
  click('Runde umbenennen …')
  click('Speichern')
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Runde umbenennen …' })))
  expect(sent).toHaveLength(1)
  expect(screen.queryByRole('button', { name: 'Rückgängig …' })).toBeNull()
})

test('Auflösen und Rückgängig: die wiederhergestellte Runde ist gewählt, der Fokus bleibt im Fenster (Durchsicht S4, K1)', async () => {
  await open('q')
  undone = data
  answer = { status: 200, body: { id: null, name: 'Alt', count: 1, groupId: 7 } }
  data = { ...data, rounds: data.rounds.slice(0, 1), letters: data.letters.map((l) => (l.roundId === 'q' ? { ...l, roundId: null } : l)) }
  click('Runde auflösen …')
  fireEvent.click(ask().getByRole('button', { name: 'Auflösen' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig …' }))
  const again = await screen.findByRole('alertdialog')
  fireEvent.click(within(again).getByRole('button', { name: 'Rückgängig machen' }))
  await waitFor(() => expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Runde' }).value).toBe('q'))
  expect(changedRound).toHaveBeenLastCalledWith('q')
  expect(screen.getByRole('dialog', { name: /Runden der Mieterhöhung/ }).contains(document.activeElement)).toBe(true)
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Runde der Mieterhöhung')
})

test('der Mieter steht in jeder Zeile zuerst: schmal ist er die Überschrift der Karte (Durchsicht K4)', async () => {
  await open('r')
  const cells = screen.getAllByRole('row').slice(1).map((r) => r.querySelector('td')?.textContent)
  expect(cells).toEqual(['Mieter 1', 'Mieter 2'])
})

// #1196: Der späte Abschluss stellte sonst die Runde unter dem offenen Formular um, und „Umbenennen“ träfe die falsche.
test('Formular geöffnet, während „Rückgängig“ läuft: Es behält Fokus und Runde und speichert an der richtigen', async () => {
  await open('q')
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const r = await inner(url, init)
    if (url.endsWith('/revert')) await held
    return r
  })
  undone = data
  answer = { status: 200, body: { id: null, name: 'Alt', count: 1, groupId: 7 } }
  data = { ...data, rounds: data.rounds.slice(0, 1), letters: data.letters.map((l) => (l.roundId === 'q' ? { ...l, roundId: null } : l)) }
  click('Runde auflösen …')
  fireEvent.click(ask().getByRole('button', { name: 'Auflösen' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Rückgängig machen' }))
  await waitFor(() => expect(sent.at(-1)?.url).toMatch(/\/revert$/))
  click('Runde umbenennen …')
  const field = await screen.findByRole('textbox', { name: /Name/ })
  await waitFor(() => expect(document.activeElement).toBe(field))
  release()
  await waitFor(() => expect(screen.getAllByRole('option', { name: /Alt/ }).length).toBeGreaterThan(0))
  expect(document.activeElement).toBe(field)
  fireEvent.change(field, { target: { value: 'Winter' } })
  answer = { status: 200, body: { id: 'r', name: 'Winter', count: 2, groupId: 8 } }
  fireEvent.keyDown(field, { key: 's', ctrlKey: true })
  await waitFor(() => expect(sent.at(-1)?.method).toBe('PUT'))
  expect(sent.at(-1)?.url).toMatch(/\/r$/)
})

// Hält die Antwort des Rückgängigmachens zurück, bis der Test sie freigibt
const hold = () => {
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { const r = await inner(url, init); if (url.endsWith('/revert')) await held; return r })
  return () => release()
}
test('#1196: jüngste Runde aufgelöst, Rückgängig läuft, Formular an der anderen: gespeichert wird an ihr', async () => {
  await open('r')
  const release = hold()
  undone = data
  answer = { status: 200, body: { id: null, name: 'Dezember', count: 2, groupId: 7 } }
  data = { ...data, rounds: data.rounds.slice(1), letters: data.letters.map((l) => (l.roundId === 'r' ? { ...l, roundId: null } : l)) }
  click('Runde auflösen …')
  fireEvent.click(ask().getByRole('button', { name: 'Auflösen' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Rückgängig machen' }))
  await waitFor(() => expect(sent.at(-1)?.url).toMatch(/\/revert$/))
  click('Runde umbenennen …')
  const field = await screen.findByRole('textbox', { name: 'Neuer Name für „Alt“' })
  fireEvent.change(field, { target: { value: 'Alt 2023' } })
  release()
  await waitFor(() => expect(screen.getAllByRole('option').length).toBe(2))
  expect(screen.getByRole('textbox', { name: 'Neuer Name für „Alt“' })).toBe(field)
  answer = { status: 200, body: { id: 'q', name: 'Alt 2023', count: 1, groupId: 8 } }
  fireEvent.keyDown(field, { key: 's', ctrlKey: true })
  await waitFor(() => expect(sent.at(-1)?.method).toBe('PUT'))
  expect(sent.at(-1)?.url).toMatch(/\/q$/)
})
test('#1196: Rückgängig nimmt die Runde weg, an der gerade ein Formular offen ist: es schließt mit Meldung, nichts wird gespeichert', async () => {
  await open('q')
  const release = hold()
  undone = data
  answer = { status: 200, body: { id: 'n', name: 'Neu', count: 1, groupId: 7 } }
  click('Neue Runde …')
  fireEvent.change(screen.getByRole('textbox', { name: 'Name der neuen Runde' }), { target: { value: 'Neu' } })
  fireEvent.click(screen.getAllByRole('checkbox')[0]!)
  data = { ...data, rounds: [{ id: 'n', name: 'Neu', createdOn: '2026-12-22' }, ...data.rounds], letters: data.letters.map((l) => (l.id === '4' ? { ...l, roundId: 'n' } : l)) }
  click(/^Runde aus 1 Schreiben/)
  fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Rückgängig machen' }))
  await waitFor(() => expect(sent.at(-1)?.url).toMatch(/\/revert$/))
  click('Runde umbenennen …')
  const field = await screen.findByRole('textbox', { name: 'Neuer Name für „Neu“' })
  fireEvent.change(field, { target: { value: 'Neu 2' } })
  release()
  await waitFor(() => expect(screen.getAllByRole('option').length).toBe(2))
  await waitFor(() => expect(screen.queryByRole('textbox', { name: /Neuer Name/ })).toBeNull())
  expect(screen.getAllByText(/Diese Runde gibt es nicht mehr/).length).toBeGreaterThan(0)
  expect(sent.some((r) => r.method === 'PUT')).toBe(false)
})
