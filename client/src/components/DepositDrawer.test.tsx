// @vitest-environment jsdom
// Das Seitenfenster „Kaution“ (#228): Buchungen und Stand, das Feld Zweck nur bei einer Verrechnung, Anlegen und
// Löschen über die Routen, die Ablehnung des Servers am Formular.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import DepositDrawer from './DepositDrawer'
import { UIProvider } from './feedback'
import type { DepositEntry, DepositStatementInfo, Property, Tenancy } from '../types'

const TENANCY: Tenancy = {
  id: 't', unitId: 'u', tenantName: 'Erika Mustermann', persons: 1, personHistory: [], start: '2025-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 80000 }], depositCents: 240000, depositForm: 'pledged',
}
const ENTRIES: DepositEntry[] = [
  { id: 'a', tenancyId: 't', date: '2025-01-05', kind: 'received', amountCents: 160000, note: 'erste Rate' },
  { id: 'b', tenancyId: 't', date: '2025-06-01', kind: 'applied', purpose: 'damage', amountCents: 10000 },
]

let sent: { url: string; method: string; body: Record<string, unknown> }[]
let reply: { status: number; body: unknown }
// Was GET /api/letter-design antwortet (das Fenster fragt beim Öffnen, ob ein Briefpapier den Absender trägt).
let designReply: unknown
beforeEach(() => {
  sent = []
  reply = { status: 200, body: { ok: true } }
  designReply = {}
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    // Nur lesend und kein Teil dessen, was die Tests als gesendet prüfen (Briefpapier; Forderungen für „Für Forderung“, #900).
    if (String(url).startsWith('/api/tenant-claims')) return new Response(JSON.stringify({ claims: [], stale: [] }), { status: 200, headers: { 'content-type': 'application/json' } })
    if (String(url).startsWith('/api/letter-design')) return new Response(JSON.stringify(designReply), { status: 200, headers: { 'content-type': 'application/json' } })
    sent.push({ url, method: init?.method ?? 'GET', body: JSON.parse(String(init?.body ?? '{}')) })
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function open(entries: DepositEntry[] = ENTRIES) {
  const onChanged = vi.fn()
  const onClose = vi.fn()
  render(<UIProvider><DepositDrawer tenancy={TENANCY} entries={entries} onChanged={onChanged} onClose={onClose} /></UIProvider>)
  return { onChanged, onClose, drawer: screen.getByRole('dialog', { name: 'Kaution führen: Erika Mustermann' }) }
}
const select = (label: string): HTMLSelectElement => {
  const el = screen.getByLabelText(label)
  if (!(el instanceof HTMLSelectElement)) throw new Error(`${label} ist keine Auswahl`)
  return el
}

test('zeigt Buchungen und Stand', () => {
  const { drawer } = open()
  expect(within(drawer).getByText(/^Vereinbart 2\.400,00\s€, eingegangen 1\.600,00\s€, verrechnet 100,00\s€, bei Ihnen liegen 1\.500,00\s€\.$/)).toBeTruthy()
  const rows = within(drawer).getAllByRole('row').slice(1).map((r) => (r.textContent ?? '').replace(/\u00a0/g, ' '))
  expect(rows[0]).toContain('05.01.2025')
  expect(rows[0]).toContain('Eingang')
  expect(rows[0]).toContain('1.600,00 €')
  expect(rows[0]).toContain('erste Rate')
  expect(rows[1]).toContain('Verrechnung (Schaden)')
  expect(rows[1]).toContain('-100,00 €')
  // Die Form der Sicherheit steuert nur einen Satz.
  expect(within(drawer).getByText(/Bei dieser Form fließt kein Geld an Sie/)).toBeTruthy()
})

test('ohne Buchung gilt der Stand aus den Stammdaten, eine Tabelle gibt es nicht', () => {
  const { drawer } = open([])
  expect(within(drawer).getByText(/Noch keine Kautionsbuchung/)).toBeTruthy()
  expect(within(drawer).queryByRole('table')).toBeNull()
})

test('das Feld Zweck erscheint nur bei Verrechnung, sein angezeigter Wert ist der gesendete', async () => {
  open()
  expect(screen.queryByLabelText('Verrechnet mit')).toBeNull()
  expect(select('Art').value).toBe('received')
  fireEvent.change(select('Art'), { target: { value: 'applied' } })
  const purpose = select('Verrechnet mit')
  // Vorbelegt mit der ersten Option, und genau die wird gesendet.
  expect(purpose.value).toBe('rent')
  expect([...purpose.options].map((o) => o.value)).toEqual(['rent', 'settlement', 'damage', 'other'])
  fireEvent.change(purpose, { target: { value: 'damage' } })
  expect(select('Verrechnet mit').value).toBe('damage')
  fireEvent.change(screen.getByLabelText(/^Betrag/), { target: { value: '50,00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  // Das Mietverhältnis läuft noch: Rückfrage nach BGH VIII ZR 234/13 (Rechtsprüfung vor dem Release).
  const question = await screen.findByRole('alertdialog')
  expect(question.textContent).toMatch(/nur für unbestrittene oder rechtskräftig festgestellte Forderungen/)
  fireEvent.click(within(question).getByRole('button', { name: 'Trotzdem verrechnen' }))
  await waitFor(() => expect(sent.at(-1)?.method).toBe('POST'))
  expect(sent.at(-1)?.body).toMatchObject({ tenancyId: 't', kind: 'applied', purpose: 'damage', amountCents: 5000 })
})

test('Anlegen ruft POST, meldet die Änderung und leert das Formular', async () => {
  const { onChanged } = open()
  fireEvent.change(screen.getByLabelText('Datum'), { target: { value: '2025-02-01' } })
  fireEvent.change(screen.getByLabelText(/^Betrag/), { target: { value: '800' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(sent.at(-1)).toMatchObject({ url: '/api/deposit-entries', method: 'POST', body: { tenancyId: 't', date: '2025-02-01', kind: 'received', amountCents: 80000 } })
  // Geleert wird erst nach der Meldung, einen Schritt später
  await waitFor(() => expect((screen.getByLabelText(/^Betrag/) as HTMLInputElement).value).toBe(''))
})

test('ohne Betrag wird nichts gesendet, die Meldung steht am Feld', async () => {
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  expect(await screen.findAllByText(/Kein Betrag|Geben Sie den Betrag/)).not.toHaveLength(0)
  expect(sent).toEqual([])
})

test('die Ablehnung des Servers steht am Formular', async () => {
  const { onChanged } = open()
  reply = { status: 400, body: { error: 'Mehr als die Kaution hergibt: Am 01.02.2025 lägen -1.000,00 € bei Ihnen.' } }
  fireEvent.change(select('Art'), { target: { value: 'refunded' } })
  fireEvent.change(screen.getByLabelText(/^Betrag/), { target: { value: '9000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  expect(await screen.findByText('Mehr als die Kaution hergibt: Am 01.02.2025 lägen -1.000,00 € bei Ihnen.')).toBeTruthy()
  expect(onChanged).not.toHaveBeenCalled()
})

test('Löschen fragt nach und ruft dann DELETE', async () => {
  const { onChanged, drawer } = open()
  fireEvent.click(within(drawer).getAllByRole('button', { name: /^Löschen …/ })[0] ?? drawer)
  expect(sent).toEqual([])
  const question = await screen.findByRole('alertdialog')
  fireEvent.click(within(question).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(sent.at(-1)).toMatchObject({ url: '/api/deposit-entries/a', method: 'DELETE' })
})

test('die Buchungen stehen nach Datum, eine nachgetragene alte Rate oben', () => {
  const late: DepositEntry = { id: 'c', tenancyId: 't', date: '2024-12-20', kind: 'received', amountCents: 80000 }
  const { drawer } = open([...ENTRIES, late])
  const dates = within(drawer).getAllByRole('row').slice(1).map((r) => r.querySelector('td')?.textContent)
  expect(dates).toEqual(['20.12.2024', '05.01.2025', '01.06.2025'])
})

test('nach dem Anlegen mit altem Datum schließt das Fenster ohne Rückfrage', async () => {
  const { onChanged, onClose } = open()
  fireEvent.change(screen.getByLabelText('Datum'), { target: { value: '2024-02-01' } })
  fireEvent.change(screen.getByLabelText(/^Betrag/), { target: { value: '800' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  // Das Datum bleibt für die nächste Rate stehen; offen ist trotzdem nichts.
  const date = screen.getByLabelText('Datum')
  expect(date instanceof HTMLInputElement && date.value).toBe('2024-02-01')
  const footerClose = screen.getAllByRole('button', { name: 'Schließen' }).find((b) => b.textContent === 'Schließen')
  if (!footerClose) throw new Error('kein Knopf „Schließen“ im Fuß')
  fireEvent.click(footerClose)
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

test('während eine Buchung gelöscht wird, sind Anlegen und Löschen gesperrt', async () => {
  let release: () => void = () => {}
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    sent.push({ url, method: init?.method ?? 'GET', body: {} })
    return new Promise<Response>((resolve) => { release = () => resolve(new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } })) })
  })
  const { drawer } = open()
  fireEvent.click(within(drawer).getAllByRole('button', { name: /^Löschen …/ })[0] ?? drawer)
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(sent.filter((s) => s.method === 'DELETE')).toHaveLength(1))
  const anlegen = within(drawer).getByRole('button', { name: 'Anlegen' })
  expect(anlegen instanceof HTMLButtonElement && anlegen.disabled).toBe(true)
  expect(within(drawer).getAllByRole('button', { name: /^Löschen …/ }).every((b) => b instanceof HTMLButtonElement && b.disabled)).toBe(true)
  release()
})

// ---------- Teil 2: Aufstellung zum Auszug ----------

const MOVED: Tenancy = { ...TENANCY, end: '2025-12-31', correspondenceAddress: 'Neue Straße 5, 99999 Anderswo', depositHoldCents: 30000, depositHoldNote: 'Nebenkosten 2025' }
const MOVED_ENTRIES: DepositEntry[] = [
  { id: 'a', tenancyId: 't', date: '2022-01-05', kind: 'received', amountCents: 240000 },
  { id: 'b', tenancyId: 't', date: '2025-12-31', kind: 'interest', amountCents: 1234 },
]
const INFO: DepositStatementInfo = { tenancyId: 't', last: { label: '2024', balanceCents: -18000, openCents: -18000 }, lastHeating: null, pending: ['2025'], openRentCents: 0 }

const LETTER = {
  unit: { name: 'EG links' },
  property: { id: 'p', name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null, landlordAddress: null, landlordContact: null },
  settings: { landlordName: 'Petra Vermieterin', iban: '', paymentDeadlineDays: 30, landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '' },
}
function openMoved(tenancy: Tenancy = MOVED, letter: Partial<typeof LETTER> = LETTER) {
  const onChanged = vi.fn()
  render(<UIProvider><DepositDrawer tenancy={tenancy} entries={MOVED_ENTRIES} info={INFO} {...letter} onChanged={onChanged} onClose={vi.fn()} /></UIProvider>)
  return { onChanged, drawer: screen.getByRole('dialog', { name: 'Kaution führen: Erika Mustermann' }) }
}
const flat = (el: Element) => (el.textContent ?? '').replace(/\u00a0/g, ' ')

test('nach dem Auszug: ein Guthaben aus zu viel gezahlter Miete steht mit Betrag da (#1288)', () => {
  render(<UIProvider><DepositDrawer tenancy={MOVED} entries={MOVED_ENTRIES} info={{ ...INFO, rentCreditCents: 59000 }} {...LETTER} onChanged={vi.fn()} onClose={vi.fn()} /></UIProvider>)
  expect(flat(screen.getByRole('region', { name: 'Aufstellung zum Auszug' }))).toContain('Der Mieter hat außerdem 590,00 € mehr Miete gezahlt als bis zum Mietende vereinbart.')
})

test('nach dem Auszug: Aufstellung mit Einbehalt, was auszuzahlen bleibt, letzter Abrechnung und Ausstehendem', () => {
  const { drawer } = openMoved()
  const section = within(drawer).getByRole('region', { name: 'Aufstellung zum Auszug' })
  expect(flat(section)).toContain('Bei Ihnen liegen 2.412,34 €')
  expect(flat(section)).toContain('Einbehalten: 300,00 € (Nebenkosten 2025)')
  expect(flat(section)).toContain('Bleibt auszuzahlen: 2.112,34 €')
  expect(flat(section)).toContain('Betriebskostenabrechnung 2024: Nachzahlung 180,00 €')
  expect(flat(section)).toContain('Abrechnung für 2025 ist noch nicht abgeschlossen')
  // Kein Vorschlag, kein Prozentsatz.
  expect(flat(section)).not.toMatch(/Vorschlag|%/)
})

test('vor dem Auszug gibt es keine Aufstellung', () => {
  const { drawer } = openMoved({ ...MOVED, end: null })
  expect(within(drawer).queryByRole('region', { name: 'Aufstellung zum Auszug' })).toBeNull()
})

test('Einbehalt speichern schickt Betrag und Grund ans Mietverhältnis', async () => {
  const { onChanged } = openMoved({ ...MOVED, depositHoldCents: undefined, depositHoldNote: undefined })
  // #1081: Der Grund steht im Brief zur Kaution; das Beispiel sagt „Betriebskosten“.
  expect(screen.getByLabelText<HTMLInputElement>(/^Grund/).placeholder).toBe('z. B. Betriebskosten 2025')
  fireEvent.change(screen.getByLabelText(/^Einbehalt €/), { target: { value: '300' } })
  fireEvent.change(screen.getByLabelText(/^Grund/), { target: { value: 'Nebenkosten 2025' } })
  fireEvent.click(screen.getByRole('button', { name: 'Einbehalt speichern' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
  expect(sent.at(-1)).toMatchObject({ url: '/api/tenancies/t?property=p', method: 'PUT', body: { depositHoldCents: 30000, depositHoldNote: 'Nebenkosten 2025' } })
})

test('ein Einbehalt ohne Grund wird nicht gesendet', async () => {
  openMoved({ ...MOVED, depositHoldCents: undefined, depositHoldNote: undefined })
  fireEvent.change(screen.getByLabelText(/^Einbehalt €/), { target: { value: '300' } })
  fireEvent.click(screen.getByRole('button', { name: 'Einbehalt speichern' }))
  expect(await screen.findAllByText(/Grund fehlt|Nennen Sie den Grund/)).not.toHaveLength(0)
  expect(sent).toEqual([])
})

test('Drucken druckt nur die Aufstellung', async () => {
  const print = vi.fn()
  vi.stubGlobal('print', print)
  openMoved()
  fireEvent.click(screen.getByRole('button', { name: 'Aufstellung drucken' }))
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  expect(document.body.classList.contains('print-deposit')).toBe(true)
  const sheet = document.body.querySelector(':scope > .deposit-print') ?? expect.fail('kein Druckblatt am Ende von body')
  expect(flat(sheet)).toContain('Aufstellung zum Auszug')
  expect(flat(sheet)).toContain('Erika Mustermann')
  // Das Blatt geht an den Mieter: „Ihnen“ hieße dort ihn (Durchsicht G2).
  expect(flat(sheet)).toContain('Beim Vermieter liegen 2.412,34 €')
  expect(flat(sheet)).not.toMatch(/Bei Ihnen/)
  // Abschlussdurchsicht G4: Orientierung und freie Notizen sind für den Vermieter, nicht für das Blatt; das Datum gehört drauf.
  expect(flat(sheet)).not.toMatch(/Nebenkostenabrechnung 2024|noch nicht abgeschlossen/)
  expect(flat(sheet)).toMatch(/Stand vom \d{2}\.\d{2}\.\d{4}/)
  // Ein Brief wie die Abrechnung: Absender, Anschrift für den Schriftverkehr, Betreff mit Wohnung und Objekt, Gruß und Unterschrift.
  const letter = within(sheet as HTMLElement).getByRole('region', { name: 'Schreiben an Erika Mustermann' })
  expect(letter.classList.contains('letter')).toBe(true)
  expect(flat(letter.querySelector('.letter-head') ?? expect.fail('kein Absender'))).toContain('Petra Vermieterin')
  expect([...letter.querySelectorAll('.letter-address > div')].map((d) => d.textContent)).toEqual(['Erika Mustermann', 'Neue Straße 5', '99999 Anderswo'])
  expect(flat(letter.querySelector('.letter-subject') ?? expect.fail('kein Betreff'))).toContain('EG links, Lindenweg 12, 12345 Musterstadt')
  expect(flat(letter)).toContain('Zur Auszahlung an Sie bleiben damit 2.112,34 €')
  expect(flat(letter)).toContain('Mit freundlichen Grüßen')
  expect(flat(letter.querySelector('.letter-signature') ?? expect.fail('keine Unterschrift'))).toBe('Petra Vermieterin')
  expect(letter.querySelector('.letter-close > .letter-greeting + .letter-signature')).not.toBeNull()
  // Wie beim Schreiben der Mieterhöhung (printJob.ts): Dateiname aus dem Titel, aufgeräumt erst bei der nächsten Bedienung,
  // nicht bei `afterprint` (Safari meldet es, während der Dialog noch offen ist).
  expect(document.title).toBe('Kaution Erika Mustermann')
  window.dispatchEvent(new Event('afterprint'))
  expect(document.body.classList.contains('print-deposit')).toBe(true)
  window.dispatchEvent(new Event('pointerdown'))
  await waitFor(() => expect(document.body.classList.contains('print-deposit')).toBe(false))
  expect(document.title).not.toBe('Kaution Erika Mustermann')
})

test('am Druckknopf steht, dass der Brief den heutigen Stand zeigt und nicht gespeichert wird', () => {
  const { drawer } = openMoved()
  expect(within(drawer).getByText('Der Brief zeigt den Stand von heute und wird in Mietfuchs nicht gespeichert; ein späterer Druck kann anders ausfallen.')).toBeTruthy()
})

test('ohne Namen des Vermieters warnt die Aufstellung und druckt trotzdem', async () => {
  const print = vi.fn()
  vi.stubGlobal('print', print)
  const { drawer } = openMoved(MOVED, { ...LETTER, settings: { ...LETTER.settings, landlordName: '' } })
  expect(await within(drawer).findByText(/Im Brief steht kein Name des Vermieters/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Aufstellung drucken' }))
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  window.dispatchEvent(new Event('afterprint'))
  window.dispatchEvent(new Event('pointerdown'))
  await waitFor(() => expect(document.body.classList.contains('print-deposit')).toBe(false))
})

// Durchsicht: Mit Briefpapier trägt das Papier den Absender; kann der Browser es nicht je Seite drucken, sagt es das Fenster.
const PAPER = { name: 'papier.png', file: 'papier.png', size: 1, mime: 'image/png' }
const withPaper = { installation: { logo: null, paper: PAPER, paperNext: 'same', paperNextFile: null, margins: { top: 45, right: 20, bottom: 30, left: 25 } }, property: null }

test('mit Briefpapier warnt die Aufstellung nicht vor dem fehlenden Namen', async () => {
  designReply = withPaper
  vi.stubGlobal('CSS', { supports: () => true })
  const { drawer } = openMoved(MOVED, { ...LETTER, settings: { ...LETTER.settings, landlordName: '' } })
  await waitFor(() => expect(within(drawer).queryByText(/kein Name des Vermieters/)).toBeNull())
  expect(within(drawer).queryByText(/Briefpapier druckt dieser Browser nicht/)).toBeNull()
  expect(within(drawer).queryByText(/selbst dazu/)).toBeNull()
})

test('kann der Browser kein Briefpapier je Seite drucken, sagt es das Fenster, und der fehlende Name zählt wieder', async () => {
  designReply = withPaper
  vi.stubGlobal('CSS', { supports: () => false })
  const { drawer } = openMoved(MOVED, { ...LETTER, settings: { ...LETTER.settings, landlordName: '' } })
  expect(await within(drawer).findByText('Briefpapier druckt dieser Browser nicht')).toBeTruthy()
  // #735: dort auch der Weg, die Kopf- und Fußzeilen von Safari abzuschalten
  expect(within(drawer).getByText(/setzt Safari selbst dazu/)).toBeTruthy()
  expect(within(drawer).getByText(/Im Brief steht kein Name des Vermieters/)).toBeTruthy()
})

// #691, Durchsicht: Logo und Briefpapier, und der Rand oben lässt dem Logo keinen Platz: Das Fenster sagt es beim Drucken.
test('Logo auf Briefpapier ohne Platz: das Fenster sagt, dass es nicht gedruckt wird', async () => {
  designReply = { installation: { ...withPaper.installation, logo: { name: 'logo.png', file: 'logo.png', size: 1, mime: 'image/png' } }, property: null }
  vi.stubGlobal('CSS', { supports: () => true })
  const { drawer } = openMoved(MOVED, LETTER)
  expect(await within(drawer).findByText('Logo wird nicht gedruckt')).toBeTruthy()
  expect(within(drawer).getByText(/Den Rand oben ändern Sie im Fenster „Logo und Briefpapier“/)).toBeTruthy()
})

test('mit Namen des Vermieters warnt die Aufstellung nicht', () => {
  const { drawer } = openMoved()
  expect(within(drawer).queryByText(/kein Name des Vermieters/)).toBeNull()
})

test('nach „Einbehalt speichern“ schließt das Fenster ohne Rückfrage, Strg+S im Einbehalt speichert ihn', async () => {
  const onClose = vi.fn()
  const onChanged = vi.fn()
  render(<UIProvider><DepositDrawer tenancy={{ ...MOVED, depositHoldCents: undefined, depositHoldNote: undefined }} entries={MOVED_ENTRIES} info={INFO} onChanged={onChanged} onClose={onClose} /></UIProvider>)
  fireEvent.change(screen.getByLabelText(/^Einbehalt €/), { target: { value: '300' } })
  const note = screen.getByLabelText(/^Grund/)
  fireEvent.change(note, { target: { value: 'Nebenkosten 2025' } })
  note.focus()
  fireEvent.keyDown(note, { key: 's', ctrlKey: true })
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(sent.at(-1)).toMatchObject({ url: '/api/tenancies/t', method: 'PUT' })
  const footerClose = screen.getAllByRole('button', { name: 'Schließen' }).find((b) => b.textContent === 'Schließen') ?? expect.fail('kein Schließen')
  fireEvent.click(footerClose)
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

test('Löschen einer Verrechnung mit Miete sagt, dass die Zahlung im Mietkonto mit wegfällt', async () => {
  const bound: DepositEntry = { id: 'v', tenancyId: 't', date: '2026-01-05', kind: 'applied', purpose: 'rent', amountCents: 95000, paymentId: 'p' }
  const { drawer } = open([...ENTRIES.slice(0, 1), bound])
  const row = within(drawer).getAllByRole('row').find((r) => r.textContent?.includes('Mietrückstand')) ?? expect.fail('keine Zeile')
  fireEvent.click(within(row).getByRole('button', { name: /^Löschen …/ }))
  const question = await screen.findByRole('alertdialog')
  expect(question.textContent).toContain('Die Zahlung im Mietkonto fällt mit weg.')
})

test('ein angefangener Einbehalt bleibt nach dem Anlegen einer Buchung eine offene Änderung', async () => {
  const onClose = vi.fn()
  render(<UIProvider><DepositDrawer tenancy={{ ...MOVED, depositHoldCents: undefined, depositHoldNote: undefined }} entries={MOVED_ENTRIES} info={INFO} onChanged={vi.fn()} onClose={onClose} /></UIProvider>)
  fireEvent.change(screen.getByLabelText(/^Einbehalt €/), { target: { value: '300' } })
  fireEvent.change(screen.getByLabelText(/^Betrag/), { target: { value: '10' } })
  fireEvent.change(select('Art'), { target: { value: 'refunded' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.filter((s) => s.method === 'POST')).toHaveLength(1))
  // Bis die Antwort da ist, sperrt das Fenster „Schließen“; ein Klick davor ginge ins Leere.
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Schließen' }).every((b) => !(b as HTMLButtonElement).disabled)).toBe(true))
  const footerClose = screen.getAllByRole('button', { name: 'Schließen' }).find((b) => b.textContent === 'Schließen') ?? expect.fail('kein Schließen')
  fireEvent.click(footerClose)
  expect(await screen.findByRole('alertdialog')).toBeTruthy()
  expect(onClose).not.toHaveBeenCalled()
})

test('am Einbehalt steht, dass mehr als der Stand nicht zählt', () => {
  openMoved()
  expect(screen.getByText(/Mehr als der Stand der Kaution zählt nicht\./)).toBeTruthy()
})

// ---------- Nachzügler ----------

test('Ändern lädt die Buchung ins Formular und speichert mit PUT', async () => {
  const { onChanged, drawer } = open()
  const row = within(drawer).getAllByRole('row').find((r) => r.textContent?.includes('erste Rate')) ?? expect.fail('keine Zeile')
  fireEvent.click(within(row).getByRole('button', { name: /^✎ Bearbeiten/ }))
  expect(screen.getByRole('heading', { name: 'Kautionsbuchung bearbeiten' })).toBeTruthy()
  const amount = screen.getByLabelText(/^Betrag/)
  expect(amount instanceof HTMLInputElement && amount.value).toBe('1.600,00')
  const note = screen.getByLabelText('Notiz')
  expect(note instanceof HTMLInputElement && note.value).toBe('erste Rate')
  expect(select('Art').value).toBe('received')
  expect(screen.queryByRole('button', { name: 'Anlegen' })).toBeNull()
  fireEvent.change(amount, { target: { value: '2.400' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(sent.at(-1)).toMatchObject({ url: '/api/deposit-entries/a', method: 'PUT', body: { tenancyId: 't', date: '2025-01-05', kind: 'received', amountCents: 240000, note: 'erste Rate' } })
  // Danach steht wieder das leere Formular für eine neue Buchung da (das Fenster baut sich neu auf).
  expect(screen.getByRole('heading', { name: 'Kautionsbuchung anlegen' })).toBeTruthy()
})

test('Ändern lässt sich abbrechen, ohne zu senden', async () => {
  const { drawer } = open()
  fireEvent.click(within(drawer).getAllByRole('button', { name: /^✎ Bearbeiten/ })[1] ?? drawer)
  expect(select('Art').value).toBe('applied')
  expect(select('Verrechnet mit').value).toBe('damage')
  fireEvent.click(screen.getByRole('button', { name: 'Nicht ändern' }))
  expect(screen.getByRole('heading', { name: 'Kautionsbuchung anlegen' })).toBeTruthy()
  const amount = screen.getByLabelText(/^Betrag/)
  expect(amount instanceof HTMLInputElement && amount.value).toBe('')
  expect(sent).toEqual([])
})

test('ein Datum nach heute fragt nach, Nein sendet nichts', async () => {
  open()
  fireEvent.change(screen.getByLabelText('Datum'), { target: { value: '2999-01-01' } })
  fireEvent.change(screen.getByLabelText(/^Betrag/), { target: { value: '800' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  const question = await screen.findByRole('alertdialog')
  expect(question.textContent).toContain('01.01.2999')
  fireEvent.click(within(question).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(sent).toEqual([])
})

test('Verrechnung mit Miete über den offenen Rückstand fragt nach und nennt beide Beträge', async () => {
  const onChanged = vi.fn()
  render(<UIProvider><DepositDrawer tenancy={MOVED} entries={MOVED_ENTRIES} info={{ ...INFO, openRentCents: 50000 }} onChanged={onChanged} onClose={vi.fn()} /></UIProvider>)
  fireEvent.change(select('Art'), { target: { value: 'applied' } })
  fireEvent.change(select('Verrechnet mit'), { target: { value: 'rent' } })
  fireEvent.change(screen.getByLabelText('Datum'), { target: { value: '2026-01-05' } })
  fireEvent.change(screen.getByLabelText(/^Betrag/), { target: { value: '800' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  const question = await screen.findByRole('alertdialog')
  expect(flat(question)).toContain('500,00 €')
  expect(flat(question)).toContain('300,00 €')
  fireEvent.click(within(question).getByRole('button', { name: 'Trotzdem verrechnen' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(sent.at(-1)).toMatchObject({ method: 'POST', body: { kind: 'applied', purpose: 'rent', amountCents: 80000 } })
})

test('Verrechnung mit Miete bis zum offenen Rückstand fragt nicht', async () => {
  const onChanged = vi.fn()
  render(<UIProvider><DepositDrawer tenancy={MOVED} entries={MOVED_ENTRIES} info={{ ...INFO, openRentCents: 80000 }} onChanged={onChanged} onClose={vi.fn()} /></UIProvider>)
  fireEvent.change(select('Art'), { target: { value: 'applied' } })
  fireEvent.change(select('Verrechnet mit'), { target: { value: 'rent' } })
  fireEvent.change(screen.getByLabelText('Datum'), { target: { value: '2026-01-05' } })
  fireEvent.change(screen.getByLabelText(/^Betrag/), { target: { value: '800' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

test('beim Ändern einer Verrechnung mit Miete zählt ihr bisheriger Betrag zum Offenen', async () => {
  const bound: DepositEntry = { id: 'v', tenancyId: 't', date: '2026-01-05', kind: 'applied', purpose: 'rent', amountCents: 60000, paymentId: 'p' }
  const onChanged = vi.fn()
  render(<UIProvider><DepositDrawer tenancy={MOVED} entries={[...MOVED_ENTRIES, bound]} info={{ ...INFO, openRentCents: 20000 }} onChanged={onChanged} onClose={vi.fn()} /></UIProvider>)
  const table = screen.getByRole('table', { name: 'Kautionsbuchungen' })
  const row = within(table).getAllByRole('row').find((r) => r.textContent?.includes('Mietrückstand')) ?? expect.fail('keine Zeile')
  fireEvent.click(within(row).getByRole('button', { name: /^✎ Bearbeiten/ }))
  // 600 € schon verrechnet, 200 € offen: bis 800 € fragt nichts.
  fireEvent.change(screen.getByLabelText(/^Betrag/), { target: { value: '800' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(sent.at(-1)).toMatchObject({ url: '/api/deposit-entries/v', method: 'PUT' })
})

test('Heizkostenabrechnung einer Anlage steht in der Aufstellung', () => {
  render(<UIProvider><DepositDrawer tenancy={MOVED} entries={MOVED_ENTRIES} info={{ ...INFO, lastHeating: { label: '2024/2025', balanceCents: -5000, openCents: -5000 } }} onChanged={vi.fn()} onClose={vi.fn()} /></UIProvider>)
  const section = screen.getByRole('region', { name: 'Aufstellung zum Auszug' })
  expect(flat(section)).toContain('Heizkostenabrechnung 2024/2025: Nachzahlung 50,00 €')
})

test('bei Stand 0 ohne Einbehalt gibt es kein Feld für einen Einbehalt, die Aufstellung bleibt druckbar', () => {
  const refunded: DepositEntry = { id: 'r', tenancyId: 't', date: '2026-01-10', kind: 'refunded', amountCents: 241234 }
  render(<UIProvider><DepositDrawer tenancy={{ ...MOVED, depositHoldCents: undefined, depositHoldNote: undefined }} entries={[...MOVED_ENTRIES, refunded]} info={INFO} onChanged={vi.fn()} onClose={vi.fn()} /></UIProvider>)
  const section = screen.getByRole('region', { name: 'Aufstellung zum Auszug' })
  expect(within(section).queryByLabelText(/^Einbehalt €/)).toBeNull()
  expect(within(section).queryByRole('button', { name: 'Einbehalt speichern' })).toBeNull()
  expect(within(section).getByRole('button', { name: 'Aufstellung drucken' })).toBeTruthy()
})

// Durchsicht W2: „Ändern“ lädt nur; erst eine Eingabe ist eine Änderung.
test('nach „Ändern“ ohne Eingabe schließt das Fenster ohne Rückfrage', async () => {
  const { onClose, drawer } = open()
  fireEvent.click(within(drawer).getAllByRole('button', { name: /^✎ Bearbeiten/ })[0] ?? drawer)
  const footerClose = screen.getAllByRole('button', { name: 'Schließen' }).find((b) => b.textContent === 'Schließen') ?? expect.fail('kein Schließen')
  fireEvent.click(footerClose)
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

// Durchsicht W3: Eine angefangene Eingabe geht beim Wechsel zu „Ändern“ nicht still verloren.
test('„Ändern“ mit angefangener Eingabe fragt nach; Abbrechen behält die Eingabe', async () => {
  const { drawer } = open()
  fireEvent.change(screen.getByLabelText(/^Betrag/), { target: { value: '123' } })
  fireEvent.click(within(drawer).getAllByRole('button', { name: /^✎ Bearbeiten/ })[0] ?? drawer)
  const question = await screen.findByRole('alertdialog')
  fireEvent.click(within(question).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  const amount = screen.getByLabelText(/^Betrag/)
  expect(amount instanceof HTMLInputElement && amount.value).toBe('123')
  expect(screen.getByRole('heading', { name: 'Kautionsbuchung anlegen' })).toBeTruthy()
})

// ---------- #899: Schreiben zur Freigabe bei verpfändetem Sparbuch und Bürgschaft ----------

function openRelease(tenancy: Tenancy, entries: DepositEntry[] = []) {
  const onChanged = vi.fn()
  render(<UIProvider><DepositDrawer tenancy={tenancy} entries={entries} info={INFO} {...LETTER} onChanged={onChanged} onClose={vi.fn()} /></UIProvider>)
  return { onChanged, drawer: screen.getByRole('dialog', { name: 'Kaution führen: Erika Mustermann' }) }
}
const PLEDGED_MOVED: Tenancy = { ...MOVED, depositHoldCents: undefined, depositHoldNote: undefined }

test('#899: Sparbuch nach dem Auszug ohne Buchung: Freigabe mit Einbehalt, gedruckt als Schreiben an den Mieter', async () => {
  const print = vi.fn()
  vi.stubGlobal('print', print)
  const { drawer } = openRelease(PLEDGED_MOVED)
  expect(within(drawer).queryByRole('region', { name: 'Aufstellung zum Auszug' })).toBeNull()
  const section = within(drawer).getByRole('region', { name: 'Freigabe des Sparbuchs' })
  expect(within(section).getByLabelText(/^Einbehalt €/)).toBeTruthy()
  fireEvent.click(within(section).getByRole('button', { name: 'Schreiben zur Freigabe drucken' }))
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  const sheet = document.body.querySelector(':scope > .deposit-print') ?? expect.fail('kein Druckblatt am Ende von body')
  expect(flat(sheet)).toContain('Kaution: Freigabe des verpfändeten Sparbuchs')
  expect(flat(sheet)).toContain('wird hiermit aufgegeben; das Sparbuch ist freigegeben')
  expect(flat(sheet)).not.toMatch(/Auszahlung/)
  expect(document.title).toBe('Freigabe der Kaution Erika Mustermann')
  window.dispatchEvent(new Event('pointerdown'))
})

test('#899: ein ungespeicherter Einbehalt sperrt Druck und Vermerk, gespeichert nennt das Schreiben ihn', async () => {
  const { drawer } = openRelease(PLEDGED_MOVED)
  const section = within(drawer).getByRole('region', { name: 'Freigabe des Sparbuchs' })
  fireEvent.change(within(section).getByLabelText(/^Einbehalt €/), { target: { value: '300' } })
  const printBtn = within(section).getByRole('button', { name: 'Schreiben zur Freigabe drucken' })
  expect(printBtn instanceof HTMLButtonElement && printBtn.disabled).toBe(true)
  expect(flat(section)).toContain('Speichern Sie zuerst den Einbehalt')
  fireEvent.change(within(section).getByLabelText(/^Grund/), { target: { value: 'Nebenkosten 2025' } })
  fireEvent.click(within(section).getByRole('button', { name: 'Einbehalt speichern' }))
  await waitFor(() => expect(sent.at(-1)).toMatchObject({ url: '/api/tenancies/t?property=p', method: 'PUT', body: { depositHoldCents: 30000, depositHoldNote: 'Nebenkosten 2025' } }))
})

test('#899: Bürgschaft: „Als versendet markieren“ fragt nach und legt das Schreiben ab', async () => {
  const { drawer, onChanged } = openRelease({ ...PLEDGED_MOVED, depositForm: 'guarantee' })
  const section = within(drawer).getByRole('region', { name: 'Rückgabe der Bürgschaft' })
  expect(flat(section)).toContain('an den Bürgen')
  fireEvent.click(within(section).getByRole('button', { name: 'Als versendet markieren …' }))
  const ask = await screen.findByRole('alertdialog')
  expect(flat(ask)).toContain('„Rückgabe der Bürgschaft“')
  fireEvent.click(within(ask).getByRole('button', { name: 'Als versendet markieren' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
  expect(sent.at(-1)).toMatchObject({ url: '/api/tenancies/t/deposit-release?property=p', method: 'POST' })
})

test('#899: kein Schreiben zur Freigabe bei Barkaution, ohne Angabe der Form und vor dem Auszug', () => {
  for (const tenancy of [{ ...PLEDGED_MOVED, depositForm: 'account' as const }, { ...PLEDGED_MOVED, depositForm: undefined }, { ...PLEDGED_MOVED, end: null }]) {
    const { drawer } = openRelease(tenancy)
    expect(within(drawer).queryByRole('button', { name: 'Schreiben zur Freigabe drucken' })).toBeNull()
    cleanup()
  }
})

test('#899: Sparbuch mit Buchungen: Aufstellung und Freigabe, das Feld Einbehalt nur einmal', () => {
  const { drawer } = openRelease(MOVED, MOVED_ENTRIES)
  expect(within(drawer).getByRole('region', { name: 'Aufstellung zum Auszug' })).toBeTruthy()
  expect(within(drawer).getByRole('region', { name: 'Freigabe des Sparbuchs' })).toBeTruthy()
  expect(within(drawer).getAllByLabelText(/^Einbehalt €/)).toHaveLength(1)
})

// Durchsicht M1: „300“ ist gespeichert „300,00“, ein Grund mit Leerzeichen am Ende gespeichert ohne. Danach ist nichts
// mehr ungespeichert, auch wenn die Seite das Fenster mit dem gespeicherten Mietverhältnis neu zeichnet (ohne `key`).
test('#899: nach „Einbehalt speichern“ mit „300“ sind Druck und Vermerk frei', async () => {
  const saved: Tenancy = { ...PLEDGED_MOVED, depositHoldCents: 30000, depositHoldNote: 'Nebenkosten 2025' }
  reply = { status: 200, body: saved }
  const onChanged = vi.fn()
  const el = (t: Tenancy) => <UIProvider><DepositDrawer tenancy={t} entries={[]} info={INFO} {...LETTER} onChanged={onChanged} onClose={vi.fn()} /></UIProvider>
  const { rerender } = render(el(PLEDGED_MOVED))
  const section = () => screen.getByRole('region', { name: 'Freigabe des Sparbuchs' })
  fireEvent.change(within(section()).getByLabelText(/^Einbehalt €/), { target: { value: '300' } })
  fireEvent.change(within(section()).getByLabelText(/^Grund/), { target: { value: 'Nebenkosten 2025 ' } })
  fireEvent.click(within(section()).getByRole('button', { name: 'Einbehalt speichern' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
  rerender(el(saved))
  const printBtn = within(section()).getByRole('button', { name: 'Schreiben zur Freigabe drucken' })
  expect(printBtn instanceof HTMLButtonElement && printBtn.disabled).toBe(false)
  expect(flat(section())).not.toContain('Speichern Sie zuerst den Einbehalt')
})

test('#899: Sparbuch: das Fenster sagt, es mit dem Schreiben zurückzugeben, und „kein Geld“ steht nur einmal', () => {
  const { drawer } = openRelease(PLEDGED_MOVED)
  expect(flat(within(drawer).getByRole('region', { name: 'Freigabe des Sparbuchs' }))).toContain('Liegt das Sparbuch bei Ihnen, geben Sie es mit dem Schreiben zurück.')
  expect(flat(drawer).match(/kein Geld/g)).toHaveLength(1)
})

test('#899: Status „zurückgezahlt“: das Schreiben braucht es nur, wenn es noch nicht verschickt ist', () => {
  const { drawer } = openRelease({ ...PLEDGED_MOVED, depositStatus: 'zurückgezahlt' })
  expect(flat(within(drawer).getByRole('region', { name: 'Freigabe des Sparbuchs' }))).toContain('Das Schreiben brauchen Sie nur, wenn Sie es noch nicht verschickt haben.')
  cleanup()
  const { drawer: open } = openRelease(PLEDGED_MOVED)
  expect(flat(open)).not.toContain('noch nicht verschickt')
})

// #1036: die drei Raten nach § 551 Abs. 2 BGB
test('Raten der Kaution: Stand je Rate, „Eingang erfassen“ an der nächsten offenen belegt die Buchung vor', async () => {
  render(
    <UIProvider>
      <DepositDrawer tenancy={{ ...TENANCY, depositForm: 'account' }} entries={[{ id: 'a', tenancyId: 't', date: '2025-01-05', kind: 'received', amountCents: 100000 }]} onChanged={() => {}} onClose={() => {}} />
    </UIProvider>,
  )
  const table = screen.getByRole('table', { name: 'Raten der Kaution' })
  const rows = within(table).getAllByRole('row').slice(1).map((r) => (r.textContent ?? '').replace(/\u00a0/g, ' '))
  expect(rows).toHaveLength(3)
  expect(rows[0]).toContain('bezahlt')
  expect(rows[1]).toContain('200,00 €')
  expect(rows[1]).toContain('überfällig')
  const buttons = within(table).getAllByRole('button', { name: /Eingang erfassen/ })
  expect(buttons).toHaveLength(1)
  fireEvent.click(buttons[0] ?? expect.unreachable())
  const amount = await screen.findByDisplayValue('600,00')
  expect(amount).toBeTruthy()
  expect(screen.getByDisplayValue('2. Rate')).toBeTruthy()
  expect(sent).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.at(-1)?.body).toMatchObject({ kind: 'received', amountCents: 60000, note: '2. Rate' }))
})

// Gegenprüfung #1142: „Bearbeiten“ baut das Fenster neu auf; der Fokus gehört dann ins Formular, nicht an die nächste Rate.
test('Beim Öffnen steht der Fokus an der nächsten Rate, beim Bearbeiten einer Buchung nicht', async () => {
  render(
    <UIProvider>
      <DepositDrawer tenancy={{ ...TENANCY, depositForm: 'account' }} entries={[{ id: 'a', tenancyId: 't', date: '2025-01-05', kind: 'received', amountCents: 80000 }]} onChanged={() => {}} onClose={() => {}} />
    </UIProvider>,
  )
  await waitFor(() => expect(document.activeElement?.textContent).toMatch(/Eingang erfassen/))
  fireEvent.click(screen.getByRole('button', { name: /Bearbeiten/ }))
  await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'))
})

// #1017: Im Programmfenster speichert derselbe Druckweg eine Datei; im Browser fehlt der Knopf.
function stubPdf(hold?: Promise<void>) {
  const written: string[] = []
  const pdf = {
    begin: vi.fn(async (request: { mode: string; names: string[] }) => ({ run: 'r', files: request.names.map((name) => ({ name, skip: false })) })),
    write: vi.fn(async () => { written.push(flat(document.body.querySelector(':scope > .deposit-print') ?? expect.fail('kein Blatt'))); await hold }),
    end: vi.fn(async () => ({})),
  }
  vi.stubGlobal('mietfuchsDesktop', { print: async () => {}, pdf })
  return { pdf, written }
}

test('#1017: im Browser kein „Als PDF speichern …“', () => {
  openMoved()
  expect(screen.queryByRole('button', { name: /Als PDF speichern/ })).toBeNull()
})

test('#1017: Aufstellung der Kaution als PDF, eine Datei, danach ist das Blatt weg', async () => {
  const print = vi.fn()
  vi.stubGlobal('print', print)
  const { pdf, written } = stubPdf()
  openMoved()
  fireEvent.click(screen.getByRole('button', { name: /^Als PDF speichern …: Aufstellung/ }))
  await screen.findAllByText('Schreiben als PDF gespeichert.')
  expect(pdf.begin.mock.calls[0]?.[0].mode).toBe('file')
  expect(pdf.begin.mock.calls[0]?.[0].names[0]).toMatch(/^\d{4}-\d{2}-\d{2}_Kaution_EG links_Erika Mustermann\.pdf$/)
  expect(written).toHaveLength(1)
  expect(written[0]).toContain('Aufstellung zum Auszug')
  expect(print).not.toHaveBeenCalled()
  await waitFor(() => expect(document.body.querySelector(':scope > .deposit-print')).toBeNull())
  expect(document.body.classList.contains('print-deposit')).toBe(false)
})

test('#1017: Freigabe der Kaution: ein ungespeicherter Einbehalt sperrt auch das Speichern', async () => {
  const { pdf } = stubPdf()
  const { drawer } = openRelease(PLEDGED_MOVED)
  const section = within(drawer).getByRole('region', { name: 'Freigabe des Sparbuchs' })
  const save = within(section).getByRole('button', { name: /^Als PDF speichern …: Schreiben zur Freigabe/ }) as HTMLButtonElement
  fireEvent.change(within(section).getByLabelText(/^Einbehalt €/), { target: { value: '300' } })
  expect(save.disabled).toBe(true)
  expect(save.getAttribute('aria-describedby')).toBe('deposit-release-unsaved')
  fireEvent.change(within(section).getByLabelText(/^Einbehalt €/), { target: { value: '' } })
  fireEvent.click(save)
  await screen.findAllByText('Schreiben als PDF gespeichert.')
  expect(pdf.begin.mock.calls[0]?.[0].names[0]).toMatch(/_Freigabe der Kaution_.*\.pdf$/)
})

// Durchsicht #1017, M1 und S1: Solange die Datei geschrieben wird, bleibt das Fenster offen, und kein zweiter Brief kommt dazu.
test('#1017: während des Speicherns schließt das Fenster nicht, Aufstellung und Freigabe sperren sich; danach steht der Fokus wieder am Knopf', async () => {
  let release = () => {}
  const { pdf } = stubPdf(new Promise<void>((resolve) => { release = resolve }))
  const onClose = vi.fn()
  render(<UIProvider><DepositDrawer tenancy={{ ...MOVED, depositForm: 'pledged' }} entries={MOVED_ENTRIES} info={INFO} {...LETTER} onChanged={vi.fn()} onClose={onClose} /></UIProvider>)
  const drawer = screen.getByRole('dialog', { name: 'Kaution führen: Erika Mustermann' })
  const button = (name: RegExp | string) => within(drawer).getAllByRole('button', { name })[0] as HTMLButtonElement
  const save = button(/^Als PDF speichern …: Aufstellung/)
  await new Promise((resolve) => setTimeout(resolve, 80)) // das Fenster setzt den Startfokus nach 60 ms noch einmal
  save.focus()
  fireEvent.click(save)
  await waitFor(() => expect(pdf.write).toHaveBeenCalledTimes(1))
  for (const name of [/^Als PDF speichern …: Aufstellung/, /^Als PDF speichern …: Schreiben zur Freigabe/, 'Aufstellung drucken', 'Schreiben zur Freigabe drucken', 'Als versendet markieren …', 'Anlegen', 'Einbehalt speichern']) expect([name, button(name).disabled]).toEqual([name, true])
  fireEvent.keyDown(drawer, { key: 'Escape' })
  for (const b of within(drawer).getAllByRole('button', { name: 'Schließen' })) { expect((b as HTMLButtonElement).disabled).toBe(true); fireEvent.click(b) }
  expect(onClose).not.toHaveBeenCalled()
  expect(document.body.querySelectorAll(':scope > .deposit-print')).toHaveLength(1)
  save.blur() // der Browser nimmt einem gesperrten Knopf den Fokus
  release()
  await screen.findAllByText('Schreiben als PDF gespeichert.')
  await waitFor(() => expect(document.activeElement).toBe(save))
  expect(save.disabled).toBe(false)
})

test('#1017: das Fenster verschwindet, während geschrieben wird (etwa Browser-Zurück): Fehler statt „gespeichert“', async () => {
  let release = () => {}
  const { pdf } = stubPdf(new Promise<void>((resolve) => { release = resolve }))
  const view = (shown: boolean) => <UIProvider>{shown ? <DepositDrawer tenancy={MOVED} entries={MOVED_ENTRIES} info={INFO} {...LETTER} onChanged={vi.fn()} onClose={vi.fn()} /> : <p>Andere Seite</p>}</UIProvider>
  const { rerender } = render(view(true))
  fireEvent.click(screen.getByRole('button', { name: /^Als PDF speichern …: Aufstellung/ }))
  await waitFor(() => expect(pdf.write).toHaveBeenCalledTimes(1))
  rerender(view(false))
  expect(document.head.querySelector('style[data-pdf-guard]')).not.toBeNull()
  release()
  await screen.findAllByText(/ist unvollständig: Das Blatt wurde beim Speichern geschlossen\./)
  expect(screen.queryByText('Schreiben als PDF gespeichert.')).toBeNull()
  expect(document.head.querySelector('style[data-pdf-guard]')).toBeNull()
})

// ---------- Übergabe an den Erwerber (#1169) ----------
const soldProperty = (patch: Partial<Property> = {}) => ({ id: 'p', name: 'Haus', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, landlordAddress: null, landlordContact: null, archivedOn: '2025-06-30', archiveReason: 'verkauft' as const, ...patch })
function openSold(property: ReturnType<typeof soldProperty>, entries: DepositEntry[] = ENTRIES, tenancy: Tenancy = TENANCY) {
  render(<UIProvider><DepositDrawer tenancy={{ ...tenancy, depositForm: 'account' }} entries={entries} property={property} onChanged={vi.fn()} onClose={vi.fn()} /></UIProvider>)
}
const kinds = () => [...select('Art').options].map((o) => o.textContent)

test('Übergabe an den Erwerber: nur bei verkauftem oder übertragenem Objekt', () => {
  for (const p of [soldProperty({ archivedOn: undefined, archiveReason: undefined }), soldProperty({ archiveReason: 'selbstgenutzt' })]) {
    openSold(p)
    expect(kinds()).not.toContain('Übergabe an den Erwerber')
    expect(screen.queryByRole('button', { name: /Übergabe erfassen/ })).toBeNull()
    expect(screen.queryByText(/Erwerber/)).toBeNull()
    cleanup()
  }
  openSold(soldProperty({ archiveReason: 'uebertragen' }))
  expect(kinds()).toContain('Übergabe an den Erwerber')
})

test('„Übergabe erfassen“ belegt Art und Stand vor, gebucht wird erst mit „Anlegen“; die Haftung steht am Feld', async () => {
  openSold(soldProperty())
  expect(screen.getByText(/Übergeben Sie die Kaution dem Erwerber und belegen Sie die Übergabe/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Übergabe erfassen/ }))
  await waitFor(() => expect(select('Art').value).toBe('handedOver'))
  expect((screen.getByLabelText(/^Betrag €/) as HTMLInputElement).value).toBe('1.500,00')
  expect(screen.getByText(/Sie haften weiter.*§ 566a BGB/)).toBeTruthy()
  expect(sent).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.at(-1)).toMatchObject({ method: 'POST', body: { kind: 'handedOver', amountCents: 150000, purpose: null } }))
})

test('nach der Übergabe kein Knopf mehr; die Buchung bleibt bearbeitbar, auch bei wiederhergestelltem Objekt', () => {
  const done: DepositEntry[] = [...ENTRIES, { id: 'h', tenancyId: 't', date: '2025-07-01', kind: 'handedOver', amountCents: 150000 }]
  openSold(soldProperty({ archivedOn: undefined, archiveReason: undefined }), done)
  expect(screen.queryByRole('button', { name: /Übergabe erfassen/ })).toBeNull()
  expect(screen.getByText(/^Die Kaution ist an den Erwerber übergeben/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Bearbeiten: Übergabe an den Erwerber/ }))
  expect(select('Art').value).toBe('handedOver')
})

test('verkauft, laut Stammdaten erhalten, ohne Buchung: zuerst den Eingang buchen', () => {
  openSold(soldProperty(), [], { ...TENANCY, depositStatus: 'erhalten' })
  expect(screen.getByText(/Buchen Sie zuerst den Eingang/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Übergabe erfassen/ })).toBeNull()
})

// Durchsicht #1169, S3
test('Übergabe gebucht, Objekt wiederhergestellt: eigener Satz statt der Haftung', () => {
  const done: DepositEntry[] = [...ENTRIES, { id: 'h', tenancyId: 't', date: '2025-07-01', kind: 'handedOver', amountCents: 150000 }]
  openSold(soldProperty({ archivedOn: undefined, archiveReason: undefined }), done)
  expect(screen.getByText(/nicht als verkauft oder übertragen archiviert.*löschen Sie die Buchung/)).toBeTruthy()
  expect(screen.queryByText(/Sie haften weiter/)).toBeNull()
  cleanup()
  openSold(soldProperty(), done)
  expect(screen.getByText(/Sie haften weiter/)).toBeTruthy()
})

// Durchsicht #1169, S4: Rückfrage statt Sperre
test('Übergabe nach einem Mietende vor dem Übergang: erst nach einer Rückfrage', async () => {
  openSold(soldProperty(), ENTRIES, { ...TENANCY, end: '2025-05-31' })
  fireEvent.change(select('Art'), { target: { value: 'handedOver' } })
  fireEvent.change(screen.getByLabelText(/^Betrag €/), { target: { value: '1500' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/31\.05\.2025.*vor dem Übergang am 30\.06\.2025.*Grundbuch/)
  expect(sent).toEqual([])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Übergabe buchen' }))
  await waitFor(() => expect(sent.at(-1)).toMatchObject({ method: 'POST', body: { kind: 'handedOver', amountCents: 150000 } }))
})

// Nach voller Übergabe ist nichts mehr abzurechnen, der Satz zur Frist entfällt; bei einem Rest bleibt er
test('Aufstellung zum Auszug: nach voller Übergabe an den Erwerber kein Satz zur Frist', () => {
  const at = (amountCents: number) => openSold(soldProperty(), [...ENTRIES, { id: 'h', tenancyId: 't', date: '2025-07-01', kind: 'handedOver', amountCents }], { ...TENANCY, end: '2025-06-30' })
  at(150000)
  expect(screen.getByRole('region', { name: 'Aufstellung zum Auszug' })).toBeTruthy()
  expect(screen.queryByText(/in angemessener Frist/)).toBeNull()
  cleanup()
  at(100000)
  expect(screen.getByText(/in angemessener Frist/)).toBeTruthy()
})
