// @vitest-environment jsdom
// Das Seitenfenster eines Dokuments (#802, Entwurf 10.5, 12.2) und die Akte eines Mietverhältnisses (Durchsicht S4, S5):
// Die Auswahlfelder zeigen den gespeicherten Wert, Ändern schickt den gesehenen Stand mit, eine Ablehnung wegen eines
// inzwischen geänderten Stands sagt, was sich geändert hat, und die Rückfrage „Änderungen verwerfen?“ kommt auch im
// Fenster, das in der Akte geöffnet wurde.
import { assert, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from './feedback'
import DocumentDrawer from './DocumentDrawer'
import TenancyFileDrawer from './TenancyFileDrawer'
import type { StoredDocument } from '../../../shared/types.ts'
import type { Tenancy } from '../types'

const doc = (patch: Partial<StoredDocument>): StoredDocument => ({
  id: 'd1', propertyId: 'p1', unitId: 'u1', tenancyId: 'alt', equipmentId: null, workId: null, damageId: null, subjectLabel: 'Mietverhältnis Wohnung EG, ab 01.01.2015 bis 31.12.2020', kind: 'versicherung',
  date: '2025-01-10', title: 'Police', file: '0123456789abcdef-p.pdf', originalName: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 10, sha256: 'x',
  text: null, issuedInvoiceNumber: null, lockedUntil: null, lockRule: null, retainUntil: '2030-12-31', retainRule: 'user', inTaxZip: false, createdAt: '2025-01-10T00:00:00Z',
  folderId: null, serial: null, permanent: false, validUntil: null, generatedRef: null,
  ...patch,
})
const subjects = [{ value: 'p', label: 'Objekt Haus' }, { value: 'u:u1', label: 'Wohnung EG' }]
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let sent: { url: string; method: string; body: unknown }[]
let answer: (url: string, method: string) => Response
beforeEach(() => {
  sent = []
  answer = () => json([])
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body })
    return answer(url, method)
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const select = (label: string): HTMLSelectElement => {
  const el = screen.getByLabelText(label)
  if (!(el instanceof HTMLSelectElement)) throw new Error(`${label} ist kein Auswahlfeld`)
  return el
}
const shown = (el: HTMLSelectElement): string => el.selectedOptions[0]?.textContent ?? ''

test('Bearbeiten: Art und Bezug zeigen den gespeicherten Wert, auch einen Bezug außerhalb der Auswahl', () => {
  render(<UIProvider><DocumentDrawer propertyId="p1" subjects={subjects} subject="p" doc={doc({})} onSaved={() => {}} onClose={() => {}} /></UIProvider>)
  expect(screen.getByRole('heading', { name: 'Dokument bearbeiten' })).toBeTruthy()
  expect([select('Art').value, shown(select('Art'))]).toEqual(['versicherung', 'Versicherung'])
  expect([select('Bezug').value, shown(select('Bezug'))]).toEqual(['t:alt', 'Mietverhältnis Wohnung EG, ab 01.01.2015 bis 31.12.2020'])
  expect((screen.getByLabelText(/^Aufbewahren bis/) as HTMLInputElement).value).toBe('2030-12-31')
  expect(screen.queryByLabelText('Datei')).toBeNull()
})

test('Speichern schickt die Angaben mit dem gesehenen Stand; ein inzwischen geändertes Dokument wird nicht überschrieben', async () => {
  const seen = doc({})
  answer = (_url, method) => method === 'PUT'
    ? json({ error: 'Das Dokument wurde inzwischen geändert. Gespeichert wurde nichts.', stale: true, current: { ...seen, title: 'Police neu' } }, 409)
    : json([])
  render(<UIProvider><DocumentDrawer propertyId="p1" subjects={subjects} subject="p" doc={seen} onSaved={() => {}} onClose={() => {}} /></UIProvider>)
  fireEvent.change(select('Bezug'), { target: { value: 'u:u1' } })
  fireEvent.click(screen.getByLabelText(/In „Belege für die Steuer“ mitnehmen/))
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent.some((r) => r.method === 'PUT')).toBe(true))
  const put = sent.find((r) => r.method === 'PUT')
  expect(put?.url).toBe('/api/documents/d1?property=p1')
  expect(put?.body).toEqual({
    kind: 'versicherung', date: '2025-01-10', title: 'Police', inTaxZip: true, retainUntil: '2030-12-31', permanent: false, validUntil: null, unitId: 'u1', tenancyId: null, equipmentId: null, workId: null, damageId: null, ifUnchanged: seen,
  })
  expect(await screen.findByText(/Inzwischen geändert: Titel\. Ihre Eingabe bleibt stehen/)).toBeTruthy()
})

test('Gesperrt: nur Bezug und Haken lassen sich ändern, der Satz sagt warum', () => {
  render(<UIProvider><DocumentDrawer propertyId="p1" subjects={subjects} subject="p" doc={doc({ lockedUntil: '2099-12-31' })} today="2026-06-15" onSaved={() => {}} onClose={() => {}} /></UIProvider>)
  expect(select('Art').disabled).toBe(true)
  expect((screen.getByLabelText(/^Datum/) as HTMLInputElement).disabled).toBe(true)
  expect((screen.getByLabelText(/^Titel/) as HTMLInputElement).disabled).toBe(true)
  expect(select('Bezug').disabled).toBe(false)
  expect(screen.getByText(/Aufbewahren mindestens bis 31\.12\.2099 \(§ 14b UStG\)/)).toBeTruthy()
})

test('Ablegen: „Aufbewahren bis“ lässt sich gleich setzen und kommt mit', async () => {
  answer = (_url, method) => (method === 'POST' ? json(doc({ id: 'neu' }), 201) : json([]))
  const saved = vi.fn()
  render(<UIProvider><DocumentDrawer propertyId="p1" subjects={subjects} subject="p" onSaved={saved} onClose={() => {}} /></UIProvider>)
  fireEvent.change(select('Art'), { target: { value: 'notiz' } })
  fireEvent.change(screen.getByLabelText(/^Text/), { target: { value: 'Fenster zieht' } })
  fireEvent.change(screen.getByLabelText(/^Aufbewahren bis/), { target: { value: '2031-01-01' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(saved).toHaveBeenCalled())
  expect(sent.find((r) => r.method === 'POST')?.body).toMatchObject({ kind: 'notiz', text: 'Fenster zieht', retainUntil: '2031-01-01' })
})

const FILE_TENANCY: Tenancy = {
  id: 't1', unitId: 'u1', tenantName: 'Müller', start: '2021-03-01', end: null, persons: 1, personHistory: [], prepayments: [], prepaymentOverrides: {}, baseRents: [],
}
test('Akte: das Fenster „Dokument anlegen“ zeigt das Mietverhältnis als Bezug und fragt vor dem Verwerfen', async () => {
  answer = (url) => json(url.startsWith('/api/tenancies?') ? [FILE_TENANCY] : url.startsWith('/api/units') ? [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 80 }] : [])
  render(<UIProvider>
    <TenancyFileDrawer tenancyId="t1" name="Müller" propertyId="p1" onJump={() => {}} onClose={() => {}} />
  </UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: '+ Dokument anlegen' }))
  const inner = await screen.findByRole('dialog', { name: 'Dokument anlegen' })
  const subject = within(inner).getByLabelText('Bezug')
  if (!(subject instanceof HTMLSelectElement)) throw new Error('kein Auswahlfeld')
  expect([subject.value, shown(subject)]).toEqual(['t:t1', 'Müller (EG), seit 01.03.2021'])
  fireEvent.change(within(inner).getByLabelText(/^Titel/), { target: { value: 'Übergabe' } })
  fireEvent.click(within(inner).getByRole('button', { name: 'Abbrechen' }))
  expect(await screen.findByRole('alertdialog', { name: 'Änderungen verwerfen?' })).toBeTruthy()
})

test('Mehrere Dateien: je Datei ein Dokument mit Datum des Schadens; eine gescheiterte bleibt ausgewählt, die übrigen sind abgelegt', async () => {
  let n = 0
  answer = (_url, method) => {
    if (method !== 'POST') return json([])
    n += 1
    return n === 2 ? json({ error: 'Die Datei ist größer als 25 MB.' }, 413) : json(doc({ id: `neu${n}` }), 201)
  }
  const saved = vi.fn()
  const partly = vi.fn()
  render(<UIProvider><DocumentDrawer propertyId="p1" subjects={[...subjects, { value: 'd:s1', label: 'Schaden: Wasserfleck' }]} subject="d:s1" kind="foto" date="2026-06-10"
    today="2026-12-05" onSaved={saved} onPartlySaved={partly} onClose={() => {}} /></UIProvider>)
  expect((screen.getByLabelText(/^Datum/) as HTMLInputElement).value).toBe('2026-06-10')
  const photos = ['Bad.jpg', 'Decke.jpg', 'Flur.jpg'].map((name) => new File(['x'], name, { type: 'image/jpeg' }))
  fireEvent.change(screen.getByLabelText('Datei'), { target: { files: photos } })
  expect(within(screen.getByRole('list', { name: 'Ausgewählte Dateien' })).getAllByRole('listitem')).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(partly).toHaveBeenCalled())
  const posts = sent.filter((r) => r.method === 'POST').map((r) => r.body as FormData)
  expect(posts.map((f) => [f.get('kind'), f.get('date'), f.get('title'), f.get('damageId'), (f.get('file') as File).name])).toEqual([
    ['foto', '2026-06-10', 'Bad', 's1', 'Bad.jpg'],
    ['foto', '2026-06-10', 'Decke', 's1', 'Decke.jpg'],
    ['foto', '2026-06-10', 'Flur', 's1', 'Flur.jpg'],
  ])
  expect((await screen.findAllByText(/2 von 3 Dateien angelegt\. Nicht angelegt: „Decke\.jpg“ \(Die Datei ist größer als 25 MB\.\)/)).length).toBeGreaterThan(0)
  expect(within(screen.getByRole('list', { name: 'Ausgewählte Dateien' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Decke.jpg'])
  expect(saved).not.toHaveBeenCalled()
})

test('Durchsicht S6: der erneute Versuch schickt die gescheiterte Datei mit Art und Datum des ersten Versuchs', async () => {
  let n = 0
  answer = (_url, method) => {
    if (method !== 'POST') return json([])
    n += 1
    return n === 2 ? json({ error: 'Kurz nicht erreichbar.' }, 503) : json(doc({ id: `neu${n}` }), 201)
  }
  const partly = vi.fn()
  const saved = vi.fn()
  render(<UIProvider><DocumentDrawer propertyId="p1" subjects={subjects} subject="u:u1" kind="angebot"
    today="2026-12-05" onSaved={saved} onPartlySaved={partly} onClose={() => {}} /></UIProvider>)
  const chosen = [new File(['x'], 'Angebot Maler.pdf', { type: 'application/pdf' }), new File(['x'], '2026-03-14_Riss.jpg', { type: 'image/jpeg' })]
  fireEvent.change(screen.getByLabelText('Datei'), { target: { files: chosen } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(partly).toHaveBeenCalled())
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(saved).toHaveBeenCalled())
  const posts = sent.filter((r) => r.method === 'POST').map((r) => r.body as FormData)
  expect(posts.map((f) => [(f.get('file') as File).name, f.get('kind'), f.get('title')])).toEqual([
    ['Angebot Maler.pdf', 'angebot', 'Angebot Maler'],
    ['2026-03-14_Riss.jpg', 'foto', '2026-03-14 Riss'],
    ['2026-03-14_Riss.jpg', 'foto', '2026-03-14 Riss'],
  ])
  // Das Datum aus dem Dateinamen gilt beim ersten wie beim erneuten Versuch
  expect(posts.slice(1).map((f) => f.get('date'))).toEqual(['2026-03-14', '2026-03-14'])
})

test('Dieselbe Datei zweimal gewählt: die Liste hat eindeutige Schlüssel und zeigt beide', () => {
  const warn = vi.spyOn(console, 'error').mockImplementation(() => {})
  render(<UIProvider><DocumentDrawer propertyId="p1" subjects={subjects} subject="p" today="2026-12-05" onSaved={() => {}} onClose={() => {}} /></UIProvider>)
  const same = new File(['x'], 'Bad.jpg', { type: 'image/jpeg' })
  fireEvent.change(screen.getByLabelText('Datei'), { target: { files: [same, same] } })
  expect(within(screen.getByRole('list', { name: 'Ausgewählte Dateien' })).getAllByRole('listitem')).toHaveLength(2)
  expect(warn.mock.calls.some((c) => String(c[0]).includes('same key'))).toBe(false)
  warn.mockRestore()
})

test('Durchsicht S6 nachgeschärft: eine Korrektur nach dem Teilfehler gilt beim neuen Versuch, Art und Datum der Datei bleiben', async () => {
  let n = 0
  answer = (_url, method) => {
    if (method !== 'POST') return json([])
    n += 1
    return n === 2 ? json({ error: 'Kurz nicht erreichbar.' }, 503) : json(doc({ id: `neu${n}` }), 201)
  }
  const partly = vi.fn()
  const saved = vi.fn()
  render(<UIProvider><DocumentDrawer propertyId="p1" subjects={subjects} subject="u:u1" kind="angebot"
    today="2026-12-05" onSaved={saved} onPartlySaved={partly} onClose={() => {}} /></UIProvider>)
  const chosen = [new File(['x'], 'Angebot Maler.pdf', { type: 'application/pdf' }), new File(['x'], '2026-03-14_Riss.jpg', { type: 'image/jpeg' })]
  fireEvent.change(screen.getByLabelText('Datei'), { target: { files: chosen } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(partly).toHaveBeenCalled())
  fireEvent.change(screen.getByLabelText(/^Titel/), { target: { value: 'Riss in der Wand' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(saved).toHaveBeenCalled())
  const retried = sent.filter((r) => r.method === 'POST').map((r) => r.body as FormData)[2]
  if (!retried) return assert.fail('kein neuer Versuch gesendet')
  expect([retried.get('title'), retried.get('kind'), retried.get('date')]).toEqual(['Riss in der Wand', 'foto', '2026-03-14'])
})

test('Durchsicht S6 nachgeschärft: Art und Datum von Hand nach dem Teilfehler gewinnen', async () => {
  let n = 0
  answer = (_url, method) => {
    if (method !== 'POST') return json([])
    n += 1
    return n === 2 ? json({ error: 'Kurz nicht erreichbar.' }, 503) : json(doc({ id: `neu${n}` }), 201)
  }
  const partly = vi.fn()
  const saved = vi.fn()
  render(<UIProvider><DocumentDrawer propertyId="p1" subjects={subjects} subject="u:u1" kind="angebot"
    today="2026-12-05" onSaved={saved} onPartlySaved={partly} onClose={() => {}} /></UIProvider>)
  const chosen = [new File(['x'], 'Angebot Maler.pdf', { type: 'application/pdf' }), new File(['x'], '2026-03-14_Riss.jpg', { type: 'image/jpeg' })]
  fireEvent.change(screen.getByLabelText('Datei'), { target: { files: chosen } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(partly).toHaveBeenCalled())
  fireEvent.change(select('Art'), { target: { value: 'sonstiges' } })
  fireEvent.change(screen.getByLabelText(/^Datum/), { target: { value: '2026-04-01' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(saved).toHaveBeenCalled())
  const retried = sent.filter((r) => r.method === 'POST').map((r) => r.body as FormData)[2]
  if (!retried) return assert.fail('kein neuer Versuch gesendet')
  expect([retried.get('title'), retried.get('kind'), retried.get('date')]).toEqual(['2026-03-14 Riss', 'sonstiges', '2026-04-01'])
})

// #881: Der Untertitel der Akte nennt die Einheit nach ihrer Art, ohne Angabe „Wohnung“ wie bisher.
test('Akte: Untertitel nach der Art der Einheit', async () => {
  let kind: string | undefined = 'stellplatz'
  answer = (url) => json(url.startsWith('/api/tenancies?') ? [FILE_TENANCY] : url.startsWith('/api/units') ? [{ id: 'u1', propertyId: 'p1', name: 'P3', areaM2: 12, ...(kind ? { kind } : {}) }] : [])
  const { unmount } = render(<UIProvider><TenancyFileDrawer tenancyId="t1" name="Müller" propertyId="p1" onJump={() => {}} onClose={() => {}} /></UIProvider>)
  expect(await screen.findByText('Stellplatz P3')).toBeTruthy()
  unmount()
  kind = undefined
  render(<UIProvider><TenancyFileDrawer tenancyId="t1" name="Müller" propertyId="p1" onJump={() => {}} onClose={() => {}} /></UIProvider>)
  expect(await screen.findByText('Wohnung P3')).toBeTruthy()
})
