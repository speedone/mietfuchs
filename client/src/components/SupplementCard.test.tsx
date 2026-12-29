// @vitest-environment jsdom
// Die Karte „Nachberechnung“ (#1021): anlegen mit der Marke der Vorschau, die Wahl nach Ablauf der Frist
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { SupplementPreview, SupplementsAnswer } from '../types'
import { UIProvider } from './feedback'
import SupplementCard from './SupplementCard'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const answer: SupplementsAnswer = { reservations: ['Grundsteuer'], open: ['Grundsteuer'], deadline: '2025-12-31', deadlinePassed: true, supplements: [] }
const preview = (claimLate: boolean): SupplementPreview => ({
  token: claimLate ? 'gefordert' : 'verzichtet', notes: ['Ein Hinweis.'], lateCents: 5000,
  stand: {
    title: 'Betriebskostenabrechnung 2024', categories: ['Grundsteuer'], receivedOn: null, limit: '2025-12-31', letters: {},
    statements: [{ tenancyId: 't', unitId: 'u', tenantName: 'Adler', unitName: 'EG', rows: claimLate ? [{ costItemId: 'c1', category: 'Grundsteuer', description: 'Bescheid', keyLabel: 'Wohnfläche', totalCents: 30000, beforeCents: 10000, nowCents: 15000, differenceCents: 5000 }] : [], balanceCents: claimLate ? -5000 : 0, ...(claimLate ? {} : { withheld: { categories: ['Grundsteuer'], cents: 5000 } }) }],
  },
})

test('Vorgabe ist nur Guthaben; „trotzdem fordern“ rechnet neu und legt mit dessen Marke an', async () => {
  const posts: unknown[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { claimLate: boolean }
    if (url.includes('/supplements/preview')) return new Response(JSON.stringify(preview(body.claimLate)), { headers: { 'content-type': 'application/json' } })
    posts.push(body)
    return new Response(JSON.stringify(answer), { status: 201, headers: { 'content-type': 'application/json' } })
  })
  const onSaved = vi.fn()
  render(<UIProvider><SupplementCard path="/api/settlement/2024" propertyId={null} answer={answer} periodTo="2024-12-31" jump={{ 'data-jump': 'supplement' }} onSaved={onSaved} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Nachberechnung anlegen …' }))
  const dialog = await screen.findByRole('dialog')
  await within(dialog).findByText(/nicht gefordert/)
  expect(within(dialog).getByText('Ein Hinweis.')).toBeTruthy()
  fireEvent.click(within(dialog).getByLabelText(/Nachzahlungen trotzdem fordern/))
  await within(dialog).findByText(/Nachzahlung 50,00/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Nachberechnung anlegen' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(posts).toEqual([{ categories: ['Grundsteuer'], receivedOn: null, claimLate: true, replaces: {}, token: 'gefordert' }])
})

test('Neue gegen entfallene Position: vorgeschlagen, aber erst bestätigt im Rumpf', async () => {
  const bodies: { replaces: object }[] = []
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as { replaces: object })
    const replacements = [{ costItemId: 'neu', category: 'Grundsteuer', description: 'Bescheid', totalCents: 26000, options: [{ costItemId: 'alt', description: 'Schätzung', totalCents: 20000, lessCents: 20000 }], suggested: 'alt' }]
    return new Response(JSON.stringify({ ...preview(false), replacements }), { headers: { 'content-type': 'application/json' } })
  })
  render(<UIProvider><SupplementCard path="/api/settlement/2024" propertyId={null} answer={answer} periodTo="2024-12-31" jump={{ 'data-jump': 'supplement' }} onSaved={() => {}} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Nachberechnung anlegen …' }))
  const select = await screen.findByLabelText<HTMLSelectElement>(/^Ersetzt/)
  expect(select.value).toBe('alt')
  expect(screen.getByText(/^Vorschlag, weil/)).toBeTruthy()
  expect(bodies.at(-1)?.replaces).toEqual({})
  expect(screen.getByText(/sinkt dadurch um zusammen 200,00/)).toBeTruthy()
  fireEvent.click(screen.getByLabelText(/dieselbe Leistung/))
  await waitFor(() => expect(bodies.at(-1)?.replaces).toEqual({ neu: 'alt' }))
  // Eine andere Wahl braucht eine neue Bestätigung
  fireEvent.change(await screen.findByLabelText(/^Ersetzt/), { target: { value: 'keine' } })
  await waitFor(() => expect(bodies.at(-1)?.replaces).toEqual({}))
  expect(screen.queryByLabelText(/dieselbe Leistung/)).toBeNull()
})

test('Mit zugeordneter Zahlung sagt „Löschen“ gleich ab, ohne Rückfrage', async () => {
  const fetched = vi.fn()
  vi.stubGlobal('fetch', fetched)
  const s = { id: 's1', createdAt: '2026-06-01T10:00:00.000Z', sentAt: null, stand: preview(true).stand, keep: 'Dieser Nachberechnung ist 1 Zahlung zugeordnet.' }
  render(<UIProvider><SupplementCard path="/api/settlement/2024" propertyId={null} answer={{ ...answer, supplements: [s] }} periodTo="2024-12-31" jump={{ 'data-jump': 'supplement' }} onSaved={() => {}} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: /^Löschen/ }))
  await screen.findByText(/1 Zahlung zugeordnet/)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(fetched).not.toHaveBeenCalled()
})

test('Ein Versanddatum nach der Frist warnt sofort, schon vor dem Speichern', () => {
  const s = { id: 's1', createdAt: '2025-12-01T10:00:00.000Z', sentAt: '2025-12-10', stand: preview(true).stand }
  render(<UIProvider><SupplementCard path="/api/settlement/2024" propertyId={null} answer={{ ...answer, supplements: [s] }} periodTo="2024-12-31" jump={{ 'data-jump': 'supplement' }} onSaved={() => {}} /></UIProvider>)
  expect(screen.queryByText(/Maßgeblich ist der Zugang/)).toBeNull()
  fireEvent.change(screen.getByLabelText(/^Versendet am/), { target: { value: '2026-01-05' } })
  expect(screen.getByText(/Maßgeblich ist der Zugang beim Mieter/)).toBeTruthy()
})

test('#1373: Kommt der Unterschied nur aus der Rechnung von Mietfuchs, steht es da, und der Knopf drängt nicht', async () => {
  let cause: SupplementPreview['cause'] = { kind: 'calculation', calculationCents: -5000 }
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ...preview(false), cause }), { headers: { 'content-type': 'application/json' } }))
  const card = () => render(<UIProvider><SupplementCard path="/api/settlement/2024" propertyId={null} answer={answer} periodTo="2024-12-31" jump={{ 'data-jump': 'supplement' }} onSaved={() => {}} /></UIProvider>)
  card()
  fireEvent.click(screen.getByRole('button', { name: 'Nachberechnung anlegen …' }))
  await screen.findByText('Keine neue Rechnung, Mietfuchs rechnet nur anders')
  const button = within(screen.getByRole('dialog')).getByRole<HTMLButtonElement>('button', { name: 'Nachberechnung anlegen' })
  expect([button.disabled, button.className]).toEqual([false, 'btn secondary'])
  cleanup()
  cause = { kind: 'unknown' }
  card()
  fireEvent.click(screen.getByRole('button', { name: 'Nachberechnung anlegen …' }))
  await screen.findByText(/lässt sich nicht feststellen/)
})

test('#1525: Ohne jede Änderung fragt „anlegen“ nach und nennt, dass der Vorbehalt damit erledigt ist', async () => {
  const posts: unknown[] = []
  const same = preview(false)
  const empty = { ...same, lateCents: 0, stand: { ...same.stand, statements: same.stand.statements.map(({ withheld: _w, ...st }) => st) } }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.includes('/supplements/preview')) return new Response(JSON.stringify(empty), { headers: { 'content-type': 'application/json' } })
    posts.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify(answer), { status: 201, headers: { 'content-type': 'application/json' } })
  })
  render(<UIProvider><SupplementCard path="/api/settlement/2024" propertyId={null} answer={answer} periodTo="2024-12-31" jump={{ 'data-jump': 'supplement' }} onSaved={() => {}} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Nachberechnung anlegen …' }))
  const dialog = await screen.findByRole('dialog')
  await within(dialog).findByText('keine Änderung')
  const create = within(dialog).getByRole('button', { name: 'Nachberechnung anlegen' })
  fireEvent.click(create)
  const question = await screen.findByRole('alertdialog')
  expect(question.textContent).toMatch(/Seite Kosten/)
  expect(question.textContent).toMatch(/Bei „Grundsteuer“ .*Vorbehalt dazu als erledigt/)
  expect(document.activeElement?.textContent).toBe('Abbrechen')
  expect(within(dialog).getByLabelText('Grundsteuer (seit dem Abschluss nichts geändert)')).toBeTruthy()
  fireEvent.click(within(question).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(posts).toEqual([])
  // Strg+S fragt genauso
  fireEvent.keyDown(dialog, { key: 's', ctrlKey: true })
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Trotzdem anlegen' }))
  await waitFor(() => expect(posts).toHaveLength(1))
})

// Eine Kostenart ohne Änderung, die Vorschau ohne jeden Unterschied
const unchangedPreview = (): SupplementPreview => {
  const same = preview(false)
  return { ...same, lateCents: 0, stand: { ...same.stand, statements: same.stand.statements.map(({ withheld: _w, ...st }) => st) } }
}
const openDrawer = async (given: SupplementsAnswer, data: SupplementPreview) => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } }))
  render(<UIProvider><SupplementCard path="/api/settlement/2024" propertyId={null} answer={given} periodTo="2024-12-31" jump={{ 'data-jump': 'supplement' }} onSaved={() => {}} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Nachberechnung anlegen …' }))
  const dialog = await screen.findByRole('dialog')
  await waitFor(() => expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Nachberechnung anlegen' }).disabled).toBe(false))
  return { dialog, create: within(dialog).getByRole('button', { name: 'Nachberechnung anlegen' }) }
}

test('#1525: Die Rückfrage richtet sich danach, welcher Vorbehalt noch offen ist', async () => {
  // Schon nachberechnet: vom Vorbehalt ist nicht mehr die Rede
  const { create } = await openDrawer({ ...answer, open: [] }, unchangedPreview())
  fireEvent.click(create)
  const question = await screen.findByRole('alertdialog')
  expect(question.textContent).toMatch(/Zu „Grundsteuer“ gibt es schon eine Nachberechnung/)
  expect(question.textContent).not.toMatch(/Vorbehalt|steht die Rechnung noch aus/i)
})

test('#1525: Ohne Änderung drängt der Knopf nicht, mit einer Änderung schon', async () => {
  expect((await openDrawer(answer, unchangedPreview())).create.className).toBe('btn secondary')
  cleanup()
  expect((await openDrawer(answer, preview(true))).create.className).toBe('btn')
})
