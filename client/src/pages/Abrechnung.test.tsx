// @vitest-environment jsdom
// Kleinigkeiten der Abrechnungsseite aus der Abnahme (#142): was beim Mieter auf dem Papier steht
// und was beim Arbeiten verwirrt.
import { afterEach, assert, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { holdingFetch, type Held } from '../testing/heldFetch'
import { PeriodProvider } from '../period'
import type { CostItem, Notice, Settings, Settlement, SettlementObjections, Statement, Tenancy, UploadEntry } from '../types'
import type { JumpTarget } from '../focus'
import type { NavTarget } from '../nav'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Abrechnung, { PRINT_DRAFT_NOTE } from './Abrechnung'
// Die Auswahl der Seitenleiste (App.tsx): Die Seite selbst wählt das Jahr nicht mehr (#346 Schritt 8).
import { PeriodSelect } from '../components/PeriodSelect'
import type { HistoryEntry } from '../settlementHistory'
import { calendarPeriod, calendarYearPeriod, settlementPeriod } from '../../../shared/period.ts'
import samplesRaw from '../testing/noticeSamples.json?raw'
import { fixedToday } from '../testing/fixedToday'

// Echte Texte der Berechnung je Code (noticeText.test.ts pflegt sie).
const samples = JSON.parse(samplesRaw) as { code: string, text: string }[]
const sample = (code: string): string => samples.find((x) => x.code === code)?.text ?? assert.fail(`kein Beispiel für ${code}`)

// Die Seite rendert ganz; unter Last braucht das mehr als die voreingestellten Zeiten.
vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }

// Fester Tag: Versand und Fälligkeiten der Testdaten sollen nicht in der Zukunft liegen (#1257).
fixedToday('2026-12-05')
const YEAR = 2025
const TENANCIES: Tenancy[] = [{
  id: 't1', unitId: 'u1', tenantName: 'Meier', persons: 2,
  personHistory: [{ from: '2020-01-01', persons: 1 }, { from: `${YEAR}-10-01`, persons: 2 }],
  start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: { [calendarPeriod(YEAR)]: 50000 }, baseRents: [],
}]
const daysIn = (y: number) => ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365)
const bisSept = daysIn(YEAR) - 92
const STATEMENT: Statement = {
  tenancyId: 't1', unitId: 'u1', tenantName: 'Meier', unitName: 'EG', persons: 2, days: daysIn(YEAR), personDays: bisSept + 2 * 92,
  periodStart: `${YEAR}-01-01`, periodEnd: `${YEAR}-12-31`,
  rows: [{ costItemId: 'k1', category: 'Grundsteuer', description: 'Grundsteuer', totalCents: 60000, keyLabel: 'Wohnfläche', shareCents: 60000 }],
  totalShareCents: 60000, total35aCents: 0, prepaymentCents: 50000, prepaymentOverridden: true, suggestedMonthlyCents: 0, balanceCents: -10000,
}
let settlement: Settlement
let history: HistoryEntry[]

beforeEach(() => {
  settlement = {
    year: YEAR, daysInYear: daysIn(YEAR), period: settlementPeriod(calendarYearPeriod(YEAR)), deadline: `${YEAR + 1}-12-31`, statements: [STATEMENT], landlord: { rows: [], totalCents: 0 }, selfUsedShareCents: 0,
    totalCostsCents: 60000, warnings: [], notices: [], closed: null,
  }
  history = []
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === `/api/settlement/${YEAR}`) return json(settlement)
    if (path === `/api/settlement/${YEAR}/history`) return json(history)
    // Ein anderes Jahr (Test mit Jahreswechsel) bekommt eine leere offene Abrechnung, keine Liste.
    const other = /^\/api\/settlement\/(\d{4})$/.exec(path)
    if (other) return json({ ...settlement, year: Number(other[1]), statements: [], closed: null })
    if (/^\/api\/settlement\/\d{4}\/history$/.test(path)) return json([])
    return json([])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const show = () => render(
  <PeriodProvider>
    <PropertyProvider>
      <UIProvider><PeriodSelect /><Abrechnung settings={null} units={[]} tenancies={TENANCIES} reload={async () => {}} /></UIProvider>
    </PropertyProvider>
  </PeriodProvider>,
)

test('„(manuell angepasst)“ steht nur am Bildschirm, nicht auf dem Papier des Mieters', async () => {
  show()
  const mark = await screen.findByText(/manuell angepasst/, {}, SLOW)
  expect(mark.closest('.no-print')).not.toBeNull()
})

test('kein „Abflussprinzip“ mehr; der Abrechnungszeitraum steht im Kopf der Aufstellung', async () => {
  show()
  const term = (await screen.findAllByText('Abrechnungszeitraum', { selector: 'dl.statement-facts dt' }, SLOW))[0]
  expect(term?.nextElementSibling?.textContent).toContain(`01.01.${YEAR} – 31.12.${YEAR}`)
  expect(screen.queryByText(/Abflussprinzip/)).toBeNull()
  expect(screen.queryByText(/Abgerechnet werden die Kosten/)).toBeNull()
})

test('Kopfzeile: wechselnde Personenzahl als Bereich mit Personentagen', async () => {
  show()
  await screen.findByText(new RegExp(`1 bis 2 Personen \\(${bisSept + 184} Personentage\\)`), {}, SLOW)
})

test('„✎ anpassen“ schließt mit Verwerfen und mit Esc', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: /anpassen/ }, SLOW))
  // Feste Verben (#346 Schritt 7, N3): Entwurf am Feld mit „Speichern“ und „Verwerfen“, kein „OK“.
  expect(screen.queryByRole('button', { name: /^OK$/ })).toBeNull()
  expect(screen.getByRole('button', { name: /^Speichern$/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Verwerfen$/ }))
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Verwerfen$/ })).toBeNull(), SLOW)

  fireEvent.click(screen.getByRole('button', { name: /anpassen/ }))
  const feld = screen.getByLabelText(/Gezahlte Vorauszahlung/)
  fireEvent.keyDown(feld, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByLabelText(/Gezahlte Vorauszahlung/)).toBeNull(), SLOW)
})

// UI-Durchsicht H4: Eine ungültige Eingabe wurde stumm verworfen, es geschah einfach nichts.
// Fünfzehnte Durchsicht (#991): Ein Entwurf am Feld meldet nach „Speichern“ „gespeichert“, wie jede andere Angabe
test('„✎ anpassen“ mit gültigem Betrag meldet „Gezahlte Vorauszahlung gespeichert.“', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: /anpassen/ }, SLOW))
  fireEvent.change(screen.getByLabelText(/Gezahlte Vorauszahlung/), { target: { value: '100,00' } })
  fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }))
  expect(await screen.findByText('Gezahlte Vorauszahlung gespeichert.', {}, SLOW)).toBeTruthy()
})

test('„✎ anpassen“ mit ungültigem Betrag: Meldung am Feld, nichts gespeichert', async () => {
  const inner = globalThis.fetch
  const writes: string[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') !== 'GET') writes.push(`${init?.method} ${url}`)
    return inner(url, init)
  })
  show()
  fireEvent.click(await screen.findByRole('button', { name: /anpassen/ }, SLOW))
  const feld = screen.getByLabelText(/Gezahlte Vorauszahlung/)
  fireEvent.change(feld, { target: { value: 'abc' } })
  fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }))
  const alert = await screen.findByRole('alert', {}, SLOW)
  expect(alert.textContent).toMatch(/Betrag/)
  expect(feld.getAttribute('aria-invalid')).toBe('true')
  expect(feld.getAttribute('aria-describedby')).toBe(alert.id)
  fireEvent.keyDown(feld, { key: 'Enter' })
  fireEvent.change(feld, { target: { value: '-5' } })
  fireEvent.keyDown(feld, { key: 'Enter' })
  expect(screen.getByRole('alert')).toBeTruthy()
  expect(writes).toEqual([])
  // Wer weitertippt, sieht die Meldung erst beim nächsten Versuch wieder.
  fireEvent.change(feld, { target: { value: '450' } })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(feld.getAttribute('aria-invalid')).toBeNull()
})

test('nach dem Wiederöffnen bleibt der frühere Versand sichtbar, die Frist läuft nicht scheinbar neu', async () => {
  history = [{ id: 'h1', closedAt: `${YEAR + 1}-01-10T09:00:00.000Z`, sentAt: `${YEAR + 1}-01-12`, reopenedAt: `${YEAR + 1}-03-01T10:00:00.000Z`, settlement: {} }]
  show()
  await screen.findByText(new RegExp(`frühere Fassung der Abrechnung ${YEAR} wurde am 12\\.01\\.${YEAR + 1} rechtzeitig versendet`), {}, SLOW)
  expect(screen.queryByText(/^Abrechnungsfrist/)).toBeNull()
})

test('Vermieteranteil: die Spalte „Grund“ nennt die tatsächlichen Gründe der Zeile', async () => {
  settlement.landlord = {
    rows: [{ costItemId: 'k2', category: 'Müllabfuhr', description: 'Müll', totalCents: 40000, keyLabel: 'Wohnfläche', shareCents: 20000, landlordParts: [{ reason: 'flatRate', cents: 20000 }] }],
    totalCents: 20000,
  }
  show()
  const zeile = (await screen.findByText('Müll', {}, SLOW)).closest('tr')
  expect(zeile?.textContent).toMatch(/Betriebskostenpauschale/)
  expect(zeile?.textContent).not.toMatch(/Eigennutzung \/ Leerstand/)
})

test('Kopfzeile ohne Adresse endet nicht mit einem Trenner', async () => {
  show()
  await screen.findByText(/manuell angepasst/, {}, SLOW)
  // Seit #415 ist sie die Rücksendeangabe über der Anschrift des Anschreibens.
  const kopf = document.querySelector('.card.statement .letter-return')
  expect(kopf?.textContent?.trim()).toBe('A')
})

// Durchsicht von #222 (M1): Bei einem Kalenderobjekt nennt der Server die Jahreskorrektur nach
// Jahreszahl, damit ein Tab von vor dem Update sie zurücksetzen kann. Diese Seite schickt Zeiträume;
// „zurücksetzen“ muss die Korrektur des Jahres wirklich entfernen.
test('„zurücksetzen“ entfernt die Korrektur auch, wenn der Server sie nach Jahreszahl nennt (#208)', async () => {
  const puts: unknown[] = []
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT' && url.startsWith('/api/tenancies/')) {
      puts.push(JSON.parse(String(init.body)))
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return inner(url, init)
  })
  const mitJahr: Tenancy[] = TENANCIES.map((t) => ({ ...t, prepaymentOverrides: { [String(YEAR - 1)]: 40000, [String(YEAR)]: 50000 } }))
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider><Abrechnung settings={null} units={[]} tenancies={mitJahr} reload={async () => {}} /></UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: /^zurücksetzen/ }, SLOW))
  await waitFor(() => expect(puts).toHaveLength(1), SLOW)
  expect(puts[0]).toEqual({ prepaymentOverrides: { [calendarPeriod(YEAR - 1)]: 40000 } })
})

// Sichtprüfung E45: „Heizkostenabrechnung … – Zur Abrechnung →“ im Cockpit wechselt in den Zeitraum,
// in dem die Heizperiode endet, und die Seite wählt dort die Heizkostenabrechnung aus.
test('ein Ziel „Heizkostenabrechnung“ wählt ihren Reiter', async () => {
  const h = { plantId: 'hp1', plantName: '', deadline: `${YEAR + 1}-04-30`, closed: null,
    period: { key: `${YEAR - 1}-05`, from: `${YEAR - 1}-05-01`, to: `${YEAR}-04-30`, short: false, label: `${YEAR - 1}/${YEAR}` } }
  const calls: string[] = []
  const base = globalThis.fetch
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    calls.push(path)
    if (path === '/api/heating-settlements') return json([h])
    if (path === `/api/heating-settlement/hp1/${YEAR - 1}-05`) return json({ ...settlement, period: h.period, scope: { kind: 'heating', plantId: 'hp1', plantName: '' } })
    return base(url, init)
  })
  const done = vi.fn()
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider><Abrechnung settings={null} units={[]} tenancies={TENANCIES} reload={async () => {}} focus={{ kind: 'heatingSettlement', id: `hp1|${YEAR - 1}-05` }} onFocusDone={done} /></UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  await waitFor(() => expect(calls).toContain(`/api/heating-settlement/hp1/${YEAR - 1}-05`), SLOW)
  expect(done).toHaveBeenCalled()
  // Der Knopf nennt, was er abschließt; vorher stand dort „Abrechnung <Jahr> abschließen“.
  await screen.findByRole('button', { name: `🔒 Heizkostenabrechnung ${YEAR - 1}/${YEAR} abschließen` }, SLOW)
})

// #1016: „Einwendung öffnen“ bei einer getrennten Heizkostenabrechnung führt bis zur Karte, nicht nur zur Abrechnung.
test('ein Ziel „Einwendung gegen die Heizkostenabrechnung“ wählt ihren Reiter und springt zur Karte „Einwendungen“', async () => {
  const id = `${YEAR - 1}-05`
  const h = { plantId: 'hp1', plantName: '', deadline: `${YEAR + 1}-04-30`, closed: null, period: { key: id, from: `${id}-01`, to: `${YEAR}-04-30`, short: false, label: `${YEAR - 1}/${YEAR}` } }
  const base = globalThis.fetch
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  const objection = (tenantName: string) => ({ objections: [{ id: 'o1', tenancyId: 't1', tenantName, receivedOn: `${YEAR}-06-01`, status: 'open', note: null, sentAt: `${YEAR}-05-10`, deadline: null, lastDay: null, earlier: true }], tenants: [] })
  // Die Karte steht schon, der Inhalt ist aber `inert`, bis auch die Anschreiben da sind: Der Browser nähme den Fokus nicht an (jsdom schon).
  let release = () => {}
  const letters = new Promise<void>((resolve) => { release = resolve })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    if (path === '/api/heating-settlements') return json([h])
    if (path === `/api/heating-settlement/hp1/${id}`) return json({ ...settlement, period: h.period, scope: { kind: 'heating', plantId: 'hp1', plantName: '' } })
    if (path === `/api/heating-settlement/hp1/${id}/letters`) { await letters; return json({}) }
    if (path === `/api/heating-settlement/hp1/${id}/objections`) return json(objection('Heizmann'))
    // Auch die Abrechnung des Objekts hat eine; dort darf der Sprung nicht enden.
    if (path === `/api/settlement/${YEAR}/objections`) return json(objection('Adler'))
    return base(url, init)
  })
  const done = vi.fn()
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider><Abrechnung settings={null} units={[]} tenancies={TENANCIES} reload={async () => {}} focus={{ kind: 'heatingObjections', id: `hp1|${id}` }} onFocusDone={done} /></UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  const row = await screen.findByText('Heizmann', {}, SLOW)
  expect(row.closest('[data-load-inert]')).not.toBeNull()
  expect(done).not.toHaveBeenCalled()
  await act(async () => { release() })
  await waitFor(() => expect(done).toHaveBeenCalled(), SLOW)
  expect(row.closest('[data-load-inert]')).toBeNull()
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Einwendungen'), SLOW)
})

// #1233: „Versand eintragen“ aus „Demnächst fällig“ bei einer getrennten Heizkostenabrechnung.
test.each([['dispatch', 'Abrechnungen je Mieter'], ['sentAt', 'Als versendet markieren']] as const)('ein Ziel „Versand der Heizkostenabrechnung“ (%s) wählt ihren Reiter und springt zu „%s“', async (section, goal) => {
  const id = `${YEAR - 1}-05`
  const h = { plantId: 'hp1', plantName: 'Kessel Nord', deadline: `${YEAR + 1}-04-30`, closed: null, period: { key: id, from: `${id}-01`, to: `${YEAR}-04-30`, short: false, label: `${YEAR - 1}/${YEAR}` } }
  const base = globalThis.fetch
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    calls.push(path)
    // Zwei Anlagen mit derselben Heizperiode: Hervorgehoben ist nur die angesprungene.
    if (path === '/api/heating-settlements') return json([{ ...h, plantId: 'hp2', plantName: 'Kessel Süd' }, h])
    if (path === `/api/heating-settlement/hp1/${id}`) return json({ ...settlement, period: h.period, scope: { kind: 'heating', plantId: 'hp1', plantName: 'Kessel Nord' }, ...(section === 'sentAt' ? { closed: { closedAt: `${YEAR}-06-01`, sentAt: null } } : {}) })
    return base(url, init)
  })
  const done = vi.fn()
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider><Abrechnung settings={null} units={[]} tenancies={TENANCIES} reload={async () => {}} focus={{ kind: 'heatingDispatch', id: `hp1|${id}`, section }} onFocusDone={done} /></UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  await waitFor(() => expect(done).toHaveBeenCalled(), SLOW)
  expect(calls).toContain(`/api/heating-settlement/hp1/${id}`)
  await waitFor(() => expect(document.activeElement?.textContent).toBe(goal), SLOW)
  const tabs = within(screen.getByRole('group', { name: 'Welche Abrechnung?' })).getAllByRole('button', { pressed: true })
  expect(tabs.map((b) => b.textContent)).toEqual([expect.stringContaining('Kessel Nord')])
})

test('IBAN (#279): auf der Abrechnung in Vierergruppen, eine ungültige, wie sie gespeichert ist', async () => {
  const mit = (iban: string) => render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider><Abrechnung settings={{ landlordName: 'Erika', iban, paymentDeadlineDays: 30 } as Settings} units={[]} tenancies={TENANCIES} reload={async () => {}} /></UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  // Seit #415 im Anschreiben, im Satz zur Nachzahlung.
  mit('DE89370400440532013000')
  expect(await screen.findByText(/auf das Konto DE89 3704 0044 0532 0130 00 \(Erika\)\./, undefined, SLOW)).toBeTruthy()
  cleanup()
  mit('de00 1111')
  expect(await screen.findByText(/auf das Konto de00 1111 \(Erika\)\./, undefined, SLOW)).toBeTruthy()
})

// #319: Meldet der Server beim Abschließen Fehler, nennt der Dialog sie mit Titel und „Hier beheben →“,
// und erst „Trotzdem abschließen“ sendet die Bestätigung.
const FEHLER2: Notice = { code: 'tenancy.overlap', level: 'error', title: 'Zweite Überschneidung', text: 'OG: zugleich.', subject: { kind: 'tenancy', id: 't2' } }
const FEHLER: Notice = { code: 'tenancy.overlap', level: 'error', title: 'Mietverhältnisse überschneiden sich', text: 'EG: Meier und Müller wohnen zugleich.', subject: { kind: 'tenancy', id: 't1' } }
function stubClose(bodies: unknown[]) {
  const before = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    if (path === `/api/settlement/${YEAR}/close` && init?.method === 'POST') {
      const body: unknown = JSON.parse(String(init.body))
      bodies.push(body)
      const confirmed = typeof body === 'object' && body !== null && 'despiteErrors' in body && body.despiteErrors === 'marke-1'
      if (confirmed) return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { 'content-type': 'application/json' } })
      return new Response(JSON.stringify({ error: 'Die Abrechnung enthält einen Fehler.', errorNotices: [FEHLER, FEHLER2], errorToken: 'marke-1' }), { status: 409, headers: { 'content-type': 'application/json' } })
    }
    return before(url, init)
  })
}
const showWithNav = (onNavigate: (tab: NavTarget, focus?: JumpTarget) => void) => render(
  <PeriodProvider>
    <PropertyProvider>
      <UIProvider><Abrechnung settings={null} units={[]} tenancies={TENANCIES} reload={async () => {}} onNavigate={onNavigate} /></UIProvider>
    </PropertyProvider>
  </PeriodProvider>,
)

test('Abschließen mit Fehlern (#319): der Dialog nennt sie, „Trotzdem abschließen“ sendet die Bestätigung', async () => {
  const bodies: unknown[] = []
  stubClose(bodies)
  showWithNav(() => {})
  fireEvent.click(await screen.findByRole('button', { name: `🔒 Abrechnung ${YEAR} abschließen` }, SLOW))
  // #762: Die Seite zeigt Warnungen (ohne Einstellungen fehlt der Absender); die erste Rückfrage nennt sie.
  fireEvent.click(await screen.findByRole('button', { name: 'Trotzdem abschließen' }))
  const dialog = await screen.findByRole('alertdialog', { name: /Fehler/ }, SLOW)
  expect(dialog.textContent).toContain('Mietverhältnisse überschneiden sich')
  expect(dialog.textContent).toContain('EG: Meier und Müller wohnen zugleich.')
  // K1: Gleich benannte Knöpfe unterscheidet die Beschreibung mit dem Titel des Fehlers.
  const knoepfe = screen.getAllByRole('button', { name: 'Hier beheben → Stammdaten' })
  expect(knoepfe.map((k) => document.getElementById(k.getAttribute('aria-describedby') ?? '')?.textContent)).toEqual(['Mietverhältnisse überschneiden sich', 'Zweite Überschneidung'])
  fireEvent.click(screen.getByRole('button', { name: 'Trotzdem abschließen' }))
  await waitFor(() => expect(bodies).toEqual([{}, { despiteErrors: 'marke-1' }]), SLOW)
})

// #1014: Die Fehler der Rückfrage (closeQuestion.ts) kommen gegliedert wie in „Zu prüfen“; der Dialog zeigt Befund, „zu tun“
// und Begründung je für sich und ganz offen (ein Fehler klappt nichts ein, #236).
test('Abschließen mit Fehlern (#1014): der Dialog zeigt Befund, „zu tun“ und Begründung gegliedert', async () => {
  const finding = 'EG: Meier und Müller wohnen zugleich.'
  const todo = 'Korrigieren Sie Einzug oder Auszug.'
  const reason = 'So steht es in § 556 Abs. 3 BGB.'
  const gegliedert: Notice = { ...FEHLER, text: `${finding} ${todo} ${reason}`, finding, todo, reason }
  const before = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    if (path === `/api/settlement/${YEAR}/close` && init?.method === 'POST') {
      return new Response(JSON.stringify({ error: 'Die Abrechnung enthält einen Fehler.', errorNotices: [gegliedert], errorToken: 'marke-1' }), { status: 409, headers: { 'content-type': 'application/json' } })
    }
    return before(url, init)
  })
  showWithNav(() => {})
  fireEvent.click(await screen.findByRole('button', { name: `🔒 Abrechnung ${YEAR} abschließen` }, SLOW))
  fireEvent.click(await screen.findByRole('button', { name: 'Trotzdem abschließen' }))
  const dialog = await screen.findByRole('alertdialog', { name: /Fehler/ }, SLOW)
  const parts = [...dialog.querySelectorAll('.close-errors [data-part]')].map((e) => [e.getAttribute('data-part'), e.textContent])
  expect(parts).toEqual([['finding', finding], ['todo', todo], ['reason', reason]])
})

test('Abschließen mit Fehlern (#319): „Hier beheben →“ schließt nicht ab und führt zum Eintrag', async () => {
  const bodies: unknown[] = []
  stubClose(bodies)
  const nav = vi.fn()
  showWithNav(nav)
  fireEvent.click(await screen.findByRole('button', { name: `🔒 Abrechnung ${YEAR} abschließen` }, SLOW))
  fireEvent.click(await screen.findByRole('button', { name: 'Trotzdem abschließen' }))
  fireEvent.click((await screen.findAllByRole('button', { name: 'Hier beheben → Stammdaten' }, SLOW))[0] ?? assert.fail('kein Knopf'))
  await waitFor(() => expect(nav).toHaveBeenCalledWith('stammdaten', { kind: 'tenancy', id: 't1' }), SLOW)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(bodies).toEqual([{}])
})

// #409: Ob alle Rechnungen des Jahres vorliegen, weiß nur der Vermieter. Die Rückfrage zum Abschließen
// fragt es deshalb; „Abschließen“ ist dann die Bestätigung, ohne einen Klick mehr.
test('Abschließen fragt, ob alle Rechnungen des Jahres vorliegen (#409)', async () => {
  const bodies: unknown[] = []
  stubClose(bodies)
  showWithNav(() => {})
  fireEvent.click(await screen.findByRole('button', { name: `🔒 Abrechnung ${YEAR} abschließen` }, SLOW))
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  expect(dialog.textContent).toContain(`Liegen alle Rechnungen für ${YEAR} vor`)
  expect(dialog.textContent).toMatch(/Versorgerabrechnungen/)
  // #337: Abschluss und Versand sind zwei Schritte.
  expect(dialog.textContent).toContain('Den Versand an die Mieter halten Sie danach mit „Als versendet markieren“ fest.')
  // #762: Zahl und Titel der Warnungen, die die Seite unter „Zu prüfen“ zeigt; Vorgabe ist, nicht abzuschließen.
  expect(dialog.textContent).toMatch(/Offen (ist|sind) außerdem .*Warnung.*„Absender fehlt“/)
  fireEvent.click(screen.getByRole('button', { name: 'Nicht abschließen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
  expect(bodies).toEqual([])
})

// #1021: Der Vorbehalt steht zugeklappt in derselben Rückfrage; ohne Wahl geht nichts davon an den Server.
test('Abschließen mit Vorbehalt (#1021): gewählte Kostenarten gehen mit', async () => {
  const bodies: unknown[] = []
  stubClose(bodies)
  showWithNav(() => {})
  fireEvent.click(await screen.findByRole('button', { name: `🔒 Abrechnung ${YEAR} abschließen` }, SLOW))
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  const field = dialog.querySelector('details')
  expect(field?.open).toBe(false)
  fireEvent.click(within(dialog).getByText('Eine Rechnung steht noch aus?'))
  fireEvent.click(within(dialog).getByLabelText('Müllabfuhr'))
  fireEvent.click(within(dialog).getByLabelText('Grundsteuer'))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Trotzdem abschließen' }))
  await waitFor(() => expect(bodies[0]).toEqual({ reservations: ['Grundsteuer', 'Müllabfuhr'] }), SLOW)
})

// #309: Das Versanddatum setzt die Frist des § 556 Abs. 3 BGB. Ein verklicktes Datum im Kalender
// stand vorher sofort fest; jetzt ist es ein Entwurf, bis „Speichern“ es schickt.
function stubSentAt(puts: unknown[]) {
  settlement.closed = { closedAt: `${YEAR + 1}-01-08T09:00:00.000Z`, sentAt: `${YEAR + 1}-01-10` }
  const before = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    if (path === `/api/settlement/${YEAR}/close` && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as { sentAt: string | null }
      puts.push(body)
      settlement = { ...settlement, closed: { closedAt: settlement.closed?.closedAt ?? '', sentAt: body.sentAt } }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return before(url, init)
  })
}
const sentAtField = async () => (await screen.findByLabelText(/versendet am/, {}, SLOW)) as HTMLInputElement

test('Versanddatum: Ändern sendet nichts, „Speichern“ sendet nach der Rückfrage genau einmal (#309, #337)', async () => {
  const puts: unknown[] = []
  stubSentAt(puts)
  show()
  const feld = await sentAtField()
  expect(feld.value).toBe(`${YEAR + 1}-01-10`)
  expect(screen.queryByRole('button', { name: 'Speichern (Versanddatum)' })).toBeNull()
  fireEvent.change(feld, { target: { value: `${YEAR + 1}-01-01` } })
  expect(puts).toEqual([])
  const speichern = screen.getByRole('button', { name: 'Speichern (Versanddatum)' })
  fireEvent.click(speichern)
  fireEvent.click(speichern)
  // #337: Ein gespeichertes Datum ändert sich nur nach Bestätigung; „Abbrechen“ behält den Entwurf.
  let dialog = await screen.findByRole('alertdialog', {}, SLOW)
  expect(dialog.textContent).toContain('Versanddatum ändern?')
  expect(dialog.textContent).toContain(`Gespeichert ist als Versanddatum der 10.01.${YEAR + 1}, neu wäre es der 01.01.${YEAR + 1}.`)
  expect(document.activeElement?.textContent).toBe('Abbrechen')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
  expect(puts).toEqual([])
  expect((await sentAtField()).value).toBe(`${YEAR + 1}-01-01`)
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Versanddatum)' }))
  dialog = await screen.findByRole('alertdialog', {}, SLOW)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Versanddatum ändern' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Speichern (Versanddatum)' })).toBeNull(), SLOW)
  expect(puts).toEqual([{ sentAt: `${YEAR + 1}-01-01` }])
  expect((await sentAtField()).value).toBe(`${YEAR + 1}-01-01`)
  // Bedienwege (#991): Das Datum setzt die Frist; wie Abschließen und Wieder öffnen meldet es sich
  expect(await screen.findByText(`Versanddatum 01.01.${YEAR + 1} gespeichert.`, {}, SLOW)).toBeTruthy()
})

// #337: Der Versand ist ein eigener Schritt. Ohne Versanddatum steht „Als versendet markieren“, das Feld folgt mit
// heute als Vorgabe; angezeigt ist, was gespeichert wird. Ein Datum nach heute oder vor dem Ende des Zeitraums geht
// nicht hinaus, der Grund steht am Feld.
test('Als versendet markieren (#337): Vorgabe heute, unplausible Daten werden nicht gesendet', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(YEAR + 1, 2, 10, 12))
  const puts: unknown[] = []
  stubSentAt(puts)
  settlement = { ...settlement, closed: { closedAt: `${YEAR + 1}-01-08T09:00:00.000Z`, sentAt: null } }
  show()
  const status = await screen.findByText('abgeschlossen', {}, SLOW)
  expect(status.className).toBe('badge')
  expect(screen.queryByLabelText(/versendet am/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Als versendet markieren' }))
  let feld = await sentAtField()
  expect(feld.value).toBe(`${YEAR + 1}-03-10`)
  expect(document.activeElement).toBe(feld)

  // Ein geleertes Feld bleibt stehen, bis „Verwerfen“ den Schritt beendet (Durchsicht zu #337).
  fireEvent.change(feld, { target: { value: '' } })
  expect(await sentAtField()).toBe(feld)
  expect(document.activeElement).toBe(feld)
  fireEvent.click(screen.getByRole('button', { name: 'Verwerfen (Versanddatum)' }))
  const markieren = await screen.findByRole('button', { name: 'Als versendet markieren' }, SLOW)
  expect(screen.queryByLabelText(/versendet am/)).toBeNull()
  // Das Feld ist weg; der Fokus fällt nicht auf body, sondern auf den Knopf, der den Schritt wieder beginnt (S1).
  await waitFor(() => expect(document.activeElement).toBe(markieren), SLOW)
  fireEvent.click(screen.getByRole('button', { name: 'Als versendet markieren' }))
  feld = await sentAtField()

  fireEvent.change(feld, { target: { value: `${YEAR + 1}-03-11` } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Versanddatum)' }))
  expect(await screen.findByText('Nicht gespeichert: Das Versanddatum liegt nach heute. Tragen Sie den Tag ein, an dem die Abrechnung an die Mieter ging.', {}, SLOW)).toBeTruthy()
  fireEvent.change(feld, { target: { value: `${YEAR}-12-30` } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Versanddatum)' }))
  expect(await screen.findByText(`Nicht gespeichert: Das Versanddatum liegt vor dem Ende des Abrechnungszeitraums am 31.12.${YEAR}. Tragen Sie den Tag ein, an dem die Abrechnung an die Mieter ging.`, {}, SLOW)).toBeTruthy()
  expect(puts).toEqual([])

  fireEvent.change(feld, { target: { value: `${YEAR + 1}-03-10` } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Versanddatum)' }))
  await waitFor(() => expect(puts).toEqual([{ sentAt: `${YEAR + 1}-03-10` }]), SLOW)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect((await sentAtField()).value).toBe(`${YEAR + 1}-03-10`)
})

// Browserprüfung 0.16.0 (S1): Nach „Speichern“, nach „Abbrechen“ der Rückfrage und nach „Verwerfen“ lag der Fokus auf
// body, weil die Knöpfe verschwinden oder während des Speicherns gesperrt sind. Er gehört zurück ins Feld.
test('Versanddatum: der Fokus geht nach Abbrechen, Speichern und Verwerfen zurück ins Feld', async () => {
  const puts: unknown[] = []
  stubSentAt(puts)
  show()
  const feld = await sentAtField()
  fireEvent.change(feld, { target: { value: `${YEAR + 1}-01-01` } })
  const speichern = screen.getByRole('button', { name: 'Speichern (Versanddatum)' })
  speichern.focus()
  fireEvent.click(speichern)
  let dialog = await screen.findByRole('alertdialog', {}, SLOW)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
  await waitFor(() => expect(document.activeElement).toBe(feld), SLOW)
  // Der Entwurf bleibt stehen und zeigt, dass er nicht gespeichert ist.
  expect(feld.value).toBe(`${YEAR + 1}-01-01`)
  expect(screen.getByRole('button', { name: 'Speichern (Versanddatum)' })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Versanddatum)' }))
  dialog = await screen.findByRole('alertdialog', {}, SLOW)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Versanddatum ändern' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Speichern (Versanddatum)' })).toBeNull(), SLOW)
  expect(puts).toEqual([{ sentAt: `${YEAR + 1}-01-01` }])
  await waitFor(() => expect(document.activeElement).toBe(feld), SLOW)

  fireEvent.change(feld, { target: { value: `${YEAR + 1}-01-02` } })
  const verwerfen = screen.getByRole('button', { name: 'Verwerfen (Versanddatum)' })
  verwerfen.focus()
  fireEvent.click(verwerfen)
  await waitFor(() => expect(document.activeElement).toBe(feld), SLOW)
})

test('Versanddatum: „Verwerfen“ stellt das gespeicherte Datum her, ohne zu senden (#309)', async () => {
  const puts: unknown[] = []
  stubSentAt(puts)
  show()
  const feld = await sentAtField()
  fireEvent.change(feld, { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verwerfen (Versanddatum)' }))
  expect(feld.value).toBe(`${YEAR + 1}-01-10`)
  expect(screen.queryByRole('button', { name: 'Speichern (Versanddatum)' })).toBeNull()
  expect(puts).toEqual([])
})

test('Versanddatum: ein ungespeichertes Datum fragt beim Wechsel des Jahres nach (#309)', async () => {
  const puts: unknown[] = []
  stubSentAt(puts)
  show()
  const feld = await sentAtField()
  fireEvent.change(feld, { target: { value: `${YEAR + 1}-01-15` } })
  fireEvent.change(screen.getByLabelText('Abrechnungsjahr'), { target: { value: String(YEAR - 1) } })
  expect(await screen.findByText('Ungespeicherte Änderungen verwerfen?', {}, SLOW)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByText('Ungespeicherte Änderungen verwerfen?')).toBeNull(), SLOW)
  // Wer abbricht, bleibt im Jahr und behält seine Eingabe.
  expect((screen.getByLabelText('Abrechnungsjahr') as HTMLSelectElement).value).toBe(String(YEAR))
  expect((await sentAtField()).value).toBe(`${YEAR + 1}-01-15`)
  expect(puts).toEqual([])
})

// Durchsicht zu #309: Wer mit einem ungespeicherten Datum „Wieder öffnen“ wählt, verschwindet das
// Feld. Der Entwurf darf danach nicht unsichtbar als offenes Formular weiterzählen und beim nächsten
// Abschluss wieder auftauchen.
test('Versanddatum: nach „Wieder öffnen“ bleibt kein unsichtbarer Entwurf zurück (#309)', async () => {
  const puts: unknown[] = []
  stubSentAt(puts)
  const before = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    if (path === `/api/settlement/${YEAR}/close` && init?.method === 'DELETE') {
      settlement = { ...settlement, closed: null }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return before(url, init)
  })
  show()
  fireEvent.change(await sentAtField(), { target: { value: `${YEAR + 1}-01-15` } })
  fireEvent.click(screen.getByRole('button', { name: 'Wieder öffnen …' }))
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Wieder öffnen' }))
  await waitFor(() => expect(screen.queryByLabelText(/versendet am/)).toBeNull(), SLOW)
  fireEvent.change(screen.getByLabelText('Abrechnungsjahr'), { target: { value: String(YEAR - 1) } })
  await waitFor(() => expect((screen.getByLabelText('Abrechnungsjahr') as HTMLSelectElement).value).toBe(String(YEAR - 1)), SLOW)
  expect(screen.queryByText('Ungespeicherte Änderungen verwerfen?')).toBeNull()
  expect(puts).toEqual([])
})

// UI-Durchsicht H6: Drucken und das Versanddatum gingen ohne Hinweis, obwohl die Abrechnung Fehler
// enthielt (etwa „Heizkostenabrechnung unvollständig“: die Heizkosten fehlten in jeder Mieterabrechnung).
// Jetzt fragt die Seite nach, nach dem Muster der Rückfrage zum Abschließen (#319).
const HEAT_ERROR = { code: 'heating.self-incomplete', level: 'error' as const, title: 'Heizkostenabrechnung unvollständig', text: 'Die Heizkosten fehlen in jeder Mieterabrechnung.', subject: { kind: 'tenancy' as const, id: 't1' } }
const INFO_ERROR = { code: 'period.short', level: 'error' as const, title: 'Nur Auskunft', text: 'Färbt nicht.' }
const printing = () => document.body.classList.contains('print-one')
// Gedruckt wird über das Fenster „Drucken“: aus der Vorschau eines Mieters dieser Mieter, aus der Kopfzeile alle.
const printDrawer = async () => screen.findByRole('dialog', { name: 'Drucken' }, SLOW)
async function printOne() {
  fireEvent.click(await screen.findByRole('button', { name: /^Ansehen/ }, SLOW))
  fireEvent.click(await screen.findByRole('button', { name: /^🖨 Drucken \/ PDF \(/ }, SLOW))
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Drucken' }))
}

test('Drucken mit Fehlern: Rückfrage, Vorgabe „Nicht drucken“, „Trotzdem drucken“ druckt', async () => {
  settlement.notices = [HEAT_ERROR]
  showWithNav(() => {})
  await printOne()
  const dialog = await screen.findByRole('alertdialog', { name: /Fehler/ }, SLOW)
  expect(dialog.textContent).toContain('Heizkostenabrechnung unvollständig')
  expect(document.activeElement?.textContent).toBe('Nicht drucken')
  fireEvent.click(screen.getByRole('button', { name: 'Nicht drucken' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
  expect(printing()).toBe(false)
  // Das Fenster „Drucken“ bleibt offen; ein zweiter Versuch fragt wieder.
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Drucken' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Trotzdem drucken' }, SLOW))
  await waitFor(() => expect(printing()).toBe(true), SLOW)
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Drucken' })).toBeNull(), SLOW)
})

test('Drucken mit Fehlern: „Hier beheben →“ druckt nicht und führt zum Eintrag', async () => {
  settlement.notices = [HEAT_ERROR]
  const nav = vi.fn()
  showWithNav(nav)
  await printOne()
  const dialog = await screen.findByRole('alertdialog', { name: /Fehler/ }, SLOW)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Hier beheben → Stammdaten' }))
  await waitFor(() => expect(nav).toHaveBeenCalledWith('stammdaten', { kind: 'tenancy', id: 't1' }), SLOW)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(printing()).toBe(false)
})

test('Drucken: eine Auskunft aus INFORMATIONAL und Warnungen fragen nicht nach', async () => {
  settlement.notices = [INFO_ERROR, { code: 'w', level: 'warning', title: 'Warnung', text: 'W' }]
  show()
  await printOne()
  await waitFor(() => expect(printing()).toBe(true), SLOW)
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

// Durchsicht S6 (#341): Eine abgeschlossene Abrechnung fragt weder beim Versanddatum noch beim Drucken nach,
// denn beim Abschluss wurde trotz der Fehler bestätigt (#319). Auch der Vermerk „Entwurf, nicht versenden“ fehlt:
// Er gehört nur in den Entwurf, sonst ließe sich eine bewusst trotz Fehlern abgeschlossene Abrechnung nie ohne
// ihn drucken (Nachprüfung N1).
test('abgeschlossen mit Fehlern: Versanddatum und Druck fragen nicht nach, ohne Druckvermerk', async () => {
  const puts: unknown[] = []
  stubSentAt(puts)
  settlement.notices = [HEAT_ERROR]
  // Das erste Versanddatum: Eine Änderung fragte nach #337 ohnehin nach, um die Fehler geht es hier.
  settlement = { ...settlement, closed: { closedAt: `${YEAR + 1}-01-08T09:00:00.000Z`, sentAt: null } }
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Als versendet markieren' }, SLOW))
  const feld = await sentAtField()
  fireEvent.change(feld, { target: { value: `${YEAR + 1}-01-01` } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Versanddatum)' }))
  await waitFor(() => expect(puts).toEqual([{ sentAt: `${YEAR + 1}-01-01` }]), SLOW)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.queryByText(/Entwurf, nicht versenden/)).toBeNull()
  await printOne()
  await waitFor(() => expect(printing()).toBe(true), SLOW)
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

// Durchsicht S2 (#341): Der gedruckte Vermerk deckt auch Strg+P und das Browsermenü ab, die die Seite nicht abfängt.
test('Druckvermerk „Entwurf, nicht versenden“ nur bei Fehlern, und nur im Druck', async () => {
  settlement.notices = [HEAT_ERROR]
  const first = show()
  // Auf dem Anschreiben und über der Aufstellung (#415): Beide Seiten liegen beim Mieter.
  const marks = await screen.findAllByText(/Entwurf, nicht versenden/, {}, SLOW)
  expect(marks).toHaveLength(2)
  for (const mark of marks) {
    expect(mark.closest('.print-only')).not.toBeNull()
    expect(mark.closest('.statement')).not.toBeNull()
  }
  expect(marks[0]?.closest('.letter')).not.toBeNull()
  first.unmount()
  settlement.notices = [INFO_ERROR, { code: 'w', level: 'warning', title: 'Warnung', text: 'W' }]
  show()
  await screen.findByRole('button', { name: /Drucken \/ PDF/ }, SLOW)
  expect(screen.queryByText(/Entwurf, nicht versenden/)).toBeNull()
})

// Durchsicht S2 (#341): Die erste Rückfrage zum Abschluss nennt die Fehler; bestätigt der Vermieter dort, fragt
// die Antwort des Servers zu denselben Fehlern nicht noch einmal.
test('Abschließen mit Fehlern auf der Seite: eine Rückfrage nennt sie, „Trotzdem abschließen“ sendet die Bestätigung', async () => {
  const bodies: unknown[] = []
  stubClose(bodies)
  settlement.notices = [FEHLER, FEHLER2]
  showWithNav(() => {})
  fireEvent.click(await screen.findByRole('button', { name: `🔒 Abrechnung ${YEAR} abschließen` }, SLOW))
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  expect(dialog.textContent).toContain('Mietverhältnisse überschneiden sich')
  expect(document.activeElement?.textContent).toBe('Nicht abschließen')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Trotzdem abschließen' }))
  await waitFor(() => expect(bodies).toEqual([{}, { despiteErrors: 'marke-1' }]), SLOW)
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

test('Abschließen mit Fehlern auf der Seite: „Nicht abschließen“ sendet nichts', async () => {
  const bodies: unknown[] = []
  stubClose(bodies)
  settlement.notices = [FEHLER]
  showWithNav(() => {})
  fireEvent.click(await screen.findByRole('button', { name: `🔒 Abrechnung ${YEAR} abschließen` }, SLOW))
  fireEvent.click(await screen.findByRole('button', { name: 'Nicht abschließen' }, SLOW))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
  expect(bodies).toEqual([])
})

// #309: Die beiden Häkchen zum Druck sind Einstellungen und speicherten beim Anklicken. Jetzt sind sie
// ein Entwurf mit einem „Speichern“ für beide.
function stubSettings(puts: unknown[], fail = false) {
  const before = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/settings' && init?.method === 'PUT') {
      puts.push(JSON.parse(String(init.body)))
      if (fail) return new Response(JSON.stringify({ error: 'Platte voll' }), { status: 503, headers: { 'content-type': 'application/json' } })
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return before(url, init)
  })
}
const SETTINGS: Settings = { houseName: '', address: '', landlordName: '', iban: '', paymentDeadlineDays: 30, ollamaUrl: '', ollamaModel: '' }
const showWithSettings = (s: Settings, reload: () => Promise<void>) => render(
  <PeriodProvider>
    <PropertyProvider>
      <UIProvider><PeriodSelect /><Abrechnung settings={s} units={[]} tenancies={TENANCIES} reload={reload} /></UIProvider>
    </PropertyProvider>
  </PeriodProvider>,
)
// Seit #415 wählt das Anschreiben die Anpassung der Vorauszahlung je Mieter; hier stehen Falzmarken und Belegkopien.
const foldBox = async () => (await screen.findByLabelText(/Falz- und Lochmarken/, {}, SLOW)) as HTMLInputElement
const attachBox = () => screen.getByLabelText(/Belegkopien als Anlage/) as HTMLInputElement
// Seit der Neuordnung der Seite stehen die Häkchen im Fenster „Drucken“, das „🖨 Drucken / PDF“ öffnet.
const openPrintSettings = async () => fireEvent.click(await screen.findByRole('button', { name: /Drucken \/ PDF/ }, SLOW))

// Der Stand, auf dem der Entwurf der Druckeinstellungen steht, geht als `ifUnchanged` mit (settingsSeen.ts): wie der
// Server ihn geliefert hat; die Einstellungen dieser Tests tragen keine der vier Angaben.
const PRINT_SEEN = { printFoldMarks: null, printAttachments: null, printFooter: null, printPaymentQr: null, printTenantNumber: null }

test('Druckeinstellungen: Anklicken sendet nichts, „Speichern“ sendet beide genau einmal (#309)', async () => {
  const puts: unknown[] = []
  stubSettings(puts)
  const reload = vi.fn(async () => {})
  showWithSettings(SETTINGS, reload)
  await openPrintSettings()
  fireEvent.click(await foldBox())
  fireEvent.click(attachBox())
  expect((await foldBox()).checked).toBe(true)
  expect(attachBox().checked).toBe(true)
  expect(puts).toEqual([])
  // Durchsicht KANN 9: Der Entwurf wirkt schon im Druck, gemerkt wird er erst mit „Speichern“.
  expect(screen.getByText(PRINT_DRAFT_NOTE)).toBeTruthy()
  const speichern = screen.getByRole('button', { name: 'Speichern (Druckeinstellungen)' })
  fireEvent.click(speichern)
  fireEvent.click(speichern)
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Speichern (Druckeinstellungen)' })).toBeNull(), SLOW)
  // Die Fußzeile (#415, Teil 2) gehört zu denselben Druckeinstellungen und geht unverändert mit.
  expect(puts).toEqual([{ printFoldMarks: true, printAttachments: true, printFooter: false, printPaymentQr: false, printTenantNumber: false, ifUnchanged: PRINT_SEEN }])
  expect(reload).toHaveBeenCalledTimes(1)
})

test('Druckeinstellungen: „Verwerfen“ stellt beide her, ohne zu senden (#309)', async () => {
  const puts: unknown[] = []
  stubSettings(puts)
  showWithSettings({ ...SETTINGS, printAttachments: true }, async () => {})
  await openPrintSettings()
  fireEvent.click(await foldBox())
  fireEvent.click(attachBox())
  fireEvent.click(screen.getByRole('button', { name: 'Verwerfen (Druckeinstellungen)' }))
  expect((await foldBox()).checked).toBe(false)
  expect(attachBox().checked).toBe(true)
  expect(screen.queryByRole('button', { name: 'Speichern (Druckeinstellungen)' })).toBeNull()
  expect(puts).toEqual([])
})

test('Druckeinstellungen: scheitert das Speichern, steht der Grund am Knopf und der Entwurf bleibt (#309)', async () => {
  const puts: unknown[] = []
  stubSettings(puts, true)
  const reload = vi.fn(async () => {})
  showWithSettings(SETTINGS, reload)
  await openPrintSettings()
  fireEvent.click(await foldBox())
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Druckeinstellungen)' }))
  const alert = await screen.findByRole('alert', {}, SLOW)
  expect(alert.textContent).toMatch(/^Nicht gespeichert: .*Platte voll/)
  expect(alert.closest('.draft-actions')).not.toBeNull()
  expect((await foldBox()).checked).toBe(true)
  expect(screen.getByRole('button', { name: 'Speichern (Druckeinstellungen)' })).toBeTruthy()
  expect(reload).not.toHaveBeenCalled()
})

// Zwei Fenster (settingsSeen.ts): Der Entwurf steht auf einem Stand, den ein anderes Fenster inzwischen geändert hat.
// Durchsicht K3: Wie bei der KI-Karte führt die Seite zusammen (die eigenen Häkchen bleiben, die übrigen zeigen den Stand
// von jetzt), und der gilt als gesehen; erneutes Speichern geht ohne zweite Ablehnung.
test('Druckeinstellungen: anderswo geändert, die Ablehnung nennt den Wert von jetzt, die Häkchen führen zusammen, erneut speichern geht', async () => {
  const puts: unknown[] = []
  const now: Settings = { ...SETTINGS, printFooter: true }
  const before = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/settings' && init?.method === 'PUT') {
      puts.push(JSON.parse(String(init.body)))
      if (puts.length > 1) return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
      const stale = { error: 'Die Einstellungen wurden inzwischen geändert. Gespeichert wurde nichts, damit diese Änderung nicht verloren geht.', stale: true, current: now }
      return new Response(JSON.stringify(stale), { status: 409, headers: { 'content-type': 'application/json' } })
    }
    return before(url, init)
  })
  const reload = vi.fn(async () => {})
  const view = showWithSettings(SETTINGS, reload)
  await openPrintSettings()
  fireEvent.click(await foldBox())
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Druckeinstellungen)' }))
  const alert = await screen.findByRole('alert', {}, SLOW)
  expect(alert.textContent).toMatch(/^Nicht gespeichert: Die Einstellungen wurden inzwischen geändert\./)
  expect(alert.textContent).toContain('Inzwischen geändert: Fußzeile mit Kontakt und Bank (jetzt ein).')
  expect(alert.textContent).toContain('Die Häkchen zeigen jetzt diesen Stand; was Sie hier selbst geändert haben, steht weiter da.')
  expect(puts).toEqual([{ printFoldMarks: true, printAttachments: false, printFooter: false, printPaymentQr: false, printTenantNumber: false, ifUnchanged: PRINT_SEEN }])
  // Das eigene Häkchen bleibt, das von dort steht da, und die App lädt die Einstellungen neu.
  expect((await foldBox()).checked).toBe(true)
  await waitFor(() => expect((screen.getByLabelText(/Fußzeile mit Kontakt und Bank/) as HTMLInputElement).checked).toBe(true), SLOW)
  expect(reload).toHaveBeenCalledTimes(1)
  view.rerender(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider><PeriodSelect /><Abrechnung settings={now} units={[]} tenancies={TENANCIES} reload={reload} /></UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  // Erneut speichern: mit dem Stand von jetzt als gesehen, die Fußzeile von dort geht mit.
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Druckeinstellungen)' }))
  await waitFor(() => expect(puts).toHaveLength(2), SLOW)
  expect(puts[1]).toEqual({ printFoldMarks: true, printAttachments: false, printFooter: true, printPaymentQr: false, printTenantNumber: false, ifUnchanged: { ...PRINT_SEEN, printFooter: true } })
})

test('Drucken: Beim Öffnen fragt das Fenster den Stand von jetzt; weicht er ab, lädt die App neu', async () => {
  const before = globalThis.fetch
  let fresh: unknown = { ...SETTINGS, fixedByEnv: [] }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/settings' && (init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify(fresh), { status: 200, headers: { 'content-type': 'application/json' } })
    return before(url, init)
  })
  const reload = vi.fn(async () => {})
  showWithSettings(SETTINGS, reload)
  // Derselbe Stand: Nichts lädt neu.
  await openPrintSettings()
  const drawer = await printDrawer()
  await new Promise((r) => setTimeout(r, 50))
  expect(reload).not.toHaveBeenCalled()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Drucken' })).toBeNull(), SLOW)
  // Ein anderes Fenster hat die Fußzeile eingeschaltet.
  fresh = { ...SETTINGS, printFooter: true, fixedByEnv: [] }
  await openPrintSettings()
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1), SLOW)
})

test('Druckeinstellungen: ungespeichert fragt der Wechsel des Jahres nach (#309)', async () => {
  const puts: unknown[] = []
  stubSettings(puts)
  showWithSettings(SETTINGS, async () => {})
  window.print = vi.fn()
  await openPrintSettings()
  fireEvent.click(await foldBox())
  // Gedruckt (alle Mieter): Das Fenster ist zu, der Entwurf steht mit „Speichern“ in der Kopfzeile.
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Drucken' })).toBeNull(), SLOW)
  await waitFor(() => expect(window.print).toHaveBeenCalled(), SLOW)
  expect(document.body.classList.contains('print-one')).toBe(false)
  expect(screen.getByText(PRINT_DRAFT_NOTE)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Speichern (Druckeinstellungen)' })).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Abrechnungsjahr'), { target: { value: String(YEAR - 1) } })
  expect(await screen.findByText('Ungespeicherte Änderungen verwerfen?', {}, SLOW)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByText('Ungespeicherte Änderungen verwerfen?')).toBeNull(), SLOW)
  await openPrintSettings()
  expect((await foldBox()).checked).toBe(true)
  expect(puts).toEqual([])
})

// Durchsicht zu #333: Der Reiter zwischen Betriebs- und Heizkostenabrechnung wechselt den scope des
// Versanddatums. Vorher war ein ungespeichertes Datum dann ohne Rückfrage weg.
test('Versanddatum: der Wechsel zur Heizkostenabrechnung fragt bei einem ungespeicherten Datum nach (#309)', async () => {
  const puts: unknown[] = []
  stubSentAt(puts)
  const h = { plantId: 'hp1', plantName: '', deadline: `${YEAR + 1}-04-30`, closed: null,
    period: { key: `${YEAR - 1}-05`, from: `${YEAR - 1}-05-01`, to: `${YEAR}-04-30`, short: false, label: `${YEAR - 1}/${YEAR}` } }
  const base = globalThis.fetch
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    if (path === '/api/heating-settlements') return json([h])
    if (path === `/api/heating-settlement/hp1/${YEAR - 1}-05`) return json({ ...settlement, closed: null, period: h.period, scope: { kind: 'heating', plantId: 'hp1', plantName: '' } })
    if (path === `/api/heating-settlement/hp1/${YEAR - 1}-05/history`) return json([])
    return base(url, init)
  })
  show()
  fireEvent.change(await sentAtField(), { target: { value: `${YEAR + 1}-01-15` } })
  const heizung = await screen.findByRole('button', { name: /^Heizkosten / }, SLOW)
  fireEvent.click(heizung)
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  expect(dialog.textContent).toMatch(/Ungespeicherte Änderung verwerfen\?/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
  expect(heizung.getAttribute('aria-pressed')).toBe('false')
  expect((await sentAtField()).value).toBe(`${YEAR + 1}-01-15`)
  // Mit „Verwerfen“ wechselt der Reiter.
  fireEvent.click(heizung)
  fireEvent.click(within(await screen.findByRole('alertdialog', {}, SLOW)).getByRole('button', { name: 'Verwerfen' }))
  await waitFor(() => expect(heizung.getAttribute('aria-pressed')).toBe('true'), SLOW)
  expect(puts).toEqual([])
})

// #415 Teil 3: Export als Daten.
function exportFetch(answer: (path: string, query: string) => Response | null) {
  const before = globalThis.fetch
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const [path = '', query = ''] = url.split('?')
    if (/\/export$/.test(path)) { calls.push(url); return answer(path, query) ?? new Response('{}', { status: 200 }) }
    return before(url, init)
  })
  return calls
}
function captureDownload() {
  const names: string[] = []
  URL.createObjectURL = () => 'blob:x'
  URL.revokeObjectURL = () => {}
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download) })
  return names
}

test('Export: Knöpfe laden die Datei und speichern sie unter dem Namen aus filename*', async () => {
  const calls = exportFetch((_p, q) => new Response('{}', { status: 200, headers: { 'content-disposition': `attachment; filename=x.${q.includes('csv') ? 'csv' : 'json'}; filename*=UTF-8''abrechnung-S%C3%BCd-${YEAR}.${q.includes('csv') ? 'csv' : 'json'}` } }))
  const names = captureDownload()
  show()
  const more = await screen.findByRole('button', { name: 'Mehr' }, SLOW)
  expect(more.classList.contains('disclosure')).toBe(true)
  fireEvent.click(more)
  // Aufgeklappt heißt der Knopf „Weniger“; der Pfeil davor kommt aus dem CSS, nicht mehr aus dem Text.
  expect(screen.getByRole('button', { name: 'Weniger' })).toBe(more)
  expect(more.getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(await screen.findByRole('button', { name: 'Als CSV exportieren' }, SLOW))
  await waitFor(() => expect(names).toEqual([`abrechnung-Süd-${YEAR}.csv`]), SLOW)
  expect(calls[0]).toContain(`/api/settlement/${YEAR}/export?format=csv`)
  fireEvent.click(screen.getByRole('button', { name: 'Als JSON exportieren' }))
  await waitFor(() => expect(names).toHaveLength(2), SLOW)
  expect(calls[1]).toContain('format=json')
  expect(screen.getByRole('button', { name: 'Als JSON exportieren' }).closest('.no-print')).not.toBeNull()
})

test('Export: eine Absage des Servers erscheint als Mitteilung, nichts wird gespeichert', async () => {
  exportFetch(() => new Response(JSON.stringify({ error: 'Der eingefrorene Stand lässt sich nicht als Daten ausgeben.' }), { status: 409, headers: { 'content-type': 'application/json' } }))
  const names = captureDownload()
  show()
  fireEvent.click(await screen.findByRole('button', { name: /^Mehr/ }, SLOW))
  fireEvent.click(await screen.findByRole('button', { name: 'Als JSON exportieren' }, SLOW))
  expect((await screen.findAllByText(/nicht als Daten ausgeben/, undefined, SLOW)).length).toBeGreaterThan(0)
  expect(names).toEqual([])
})

test('Export mit Fehlern: Rückfrage wie vor dem Drucken, „Nicht exportieren“ lädt nichts', async () => {
  settlement.notices = [HEAT_ERROR]
  const calls = exportFetch(() => null)
  const names = captureDownload()
  showWithNav(() => {})
  fireEvent.click(await screen.findByRole('button', { name: /^Mehr/ }, SLOW))
  fireEvent.click(await screen.findByRole('button', { name: 'Als JSON exportieren' }, SLOW))
  await screen.findByRole('alertdialog', { name: /Fehler/ }, SLOW)
  fireEvent.click(screen.getByRole('button', { name: 'Nicht exportieren' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
  expect(calls).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Als JSON exportieren' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Trotzdem exportieren' }, SLOW))
  await waitFor(() => expect(names).toHaveLength(1), SLOW)
})

test('Export: bei der Heizkostenabrechnung nach Weg d gibt es die Knöpfe nicht', async () => {
  const h = { plantId: 'hp1', plantName: '', deadline: `${YEAR + 1}-04-30`, closed: null,
    period: { key: `${YEAR - 1}-05`, from: `${YEAR - 1}-05-01`, to: `${YEAR}-04-30`, short: false, label: `${YEAR - 1}/${YEAR}` } }
  const base = globalThis.fetch
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    if (path === '/api/heating-settlements') return json([h])
    if (path === `/api/heating-settlement/hp1/${YEAR - 1}-05`) return json({ ...settlement, period: h.period, scope: { kind: 'heating', plantId: 'hp1', plantName: '' } })
    return base(url, init)
  })
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider><Abrechnung settings={null} units={[]} tenancies={TENANCIES} reload={async () => {}} focus={{ kind: 'heatingSettlement', id: `hp1|${YEAR - 1}-05` }} onFocusDone={() => {}} /></UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  await screen.findByRole('button', { name: `🔒 Heizkostenabrechnung ${YEAR - 1}/${YEAR} abschließen` }, SLOW)
  const more = screen.queryByRole('button', { name: /^Mehr/ })
  if (more) fireEvent.click(more)
  expect(screen.queryByRole('button', { name: 'Als JSON exportieren' })).toBeNull()
})

// ---------- Die Seite in drei Zonen und die Vorschau je Mieter ----------

const SECOND: Statement = { ...STATEMENT, tenancyId: 't2', tenantName: 'Schulz', unitName: 'OG', balanceCents: 2500, prepaymentOverridden: false,
  rows: [{ ...STATEMENT.rows[0]!, steps: [{ label: 'Rechnungsbetrag', value: '600,00 €' }] }] }

test('Übersicht: eine Zeile je Mieter mit Ergebnis, ohne Abrechnung mit Grund, kein Rechenweg-Knopf je Zeile', async () => {
  settlement.statements = [STATEMENT, SECOND]
  settlement.notSettled = [{ tenancyId: 't3', tenantName: 'Paul', unitName: 'Garage', costModel: 'flatRate', heatingModel: 'settlement' }]
  show()
  const table = await screen.findByRole('table', { name: 'Abrechnungen je Mieter' }, SLOW)
  const rows = within(table).getAllByRole('row').slice(1)
  expect(rows.map((r) => r.textContent)).toEqual([
    expect.stringMatching(/^Meier.*EG.*Nachzahlung 100,00\s€.*Ansehen/),
    expect.stringMatching(/^Schulz.*OG.*Guthaben 25,00\s€.*Ansehen/),
    expect.stringMatching(/^Paul.*Garage.*Ohne Abrechnung: Betriebskosten als Pauschale$/),
  ])
  expect(screen.queryByRole('button', { name: /^Rechenweg/ })).toBeNull()
  expect(screen.queryByText('Ohne Abrechnung')).toBeNull()
})

test('Vorschau: Fokus auf die Überschrift, Blättern zum nächsten Mieter, zurück mit Fokus auf „Ansehen“', async () => {
  settlement.statements = [STATEMENT, SECOND]
  show()
  const ansehen = await screen.findByRole('button', { name: 'Ansehen (Schulz, OG)' }, SLOW)
  fireEvent.click(screen.getByRole('button', { name: 'Ansehen (Meier, EG)' }))
  const heading = await screen.findByRole('heading', { name: 'Vorschau: Meier · EG' }, SLOW)
  await waitFor(() => expect(document.activeElement).toBe(heading))
  // Durchsicht der Einheitlichkeit (#991): Drucken steht auch in der Vorschau oben rechts, wie in der Übersicht
  expect([...document.querySelectorAll('.page-head-actions button')].map((b) => b.textContent?.replace(/\s+/g, ' ').trim()))
    .toEqual(['🖨 Drucken / PDF (Meier)', 'Anschreiben bearbeiten'])
  // In der Vorschau keine Übersicht und kein „Zu prüfen“
  expect(screen.queryByRole('table', { name: 'Abrechnungen je Mieter' })).toBeNull()
  // Nur die Abrechnung der Vorschau steht am Bildschirm, die übrigen bleiben für den Druck im Dokument.
  const cards = [...document.querySelectorAll('.card.statement')]
  expect(cards.map((c) => c.classList.contains('statement-hidden'))).toEqual([false, true])
  expect((screen.getByRole('button', { name: /^‹ Vorheriger Mieter/ }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Nächster Mieter › (Schulz)' }))
  const second = await screen.findByRole('heading', { name: 'Vorschau: Schulz · OG' }, SLOW)
  await waitFor(() => expect(document.activeElement).toBe(second))
  expect([...document.querySelectorAll('.card.statement')].map((c) => c.classList.contains('statement-hidden'))).toEqual([true, false])
  fireEvent.click(screen.getByRole('button', { name: '‹ Zurück zur Übersicht' }))
  await screen.findByRole('table', { name: 'Abrechnungen je Mieter' }, SLOW)
  await waitFor(() => expect(document.activeElement?.textContent).toBe(ansehen.textContent))
  expect([...document.querySelectorAll('.card.statement')].every((c) => c.classList.contains('statement-hidden'))).toBe(true)
})

test('Vorschau: ein Schalter „Rechenweg zeigen“ für die ganze Aufstellung, nie im Druck', async () => {
  settlement.statements = [SECOND]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /^Ansehen/ }, SLOW))
  const toggle = await screen.findByRole('checkbox', { name: 'Rechenweg zeigen' }, SLOW)
  expect(document.querySelectorAll('tr.calc-steps')).toHaveLength(0)
  fireEvent.click(toggle)
  const steps = document.querySelectorAll('tr.calc-steps')
  expect(steps).toHaveLength(1)
  expect(steps[0]?.classList.contains('no-print')).toBe(true)
  expect(steps[0]?.textContent).toContain('Rechnungsbetrag: 600,00 €')
  expect(toggle.closest('.no-print')).not.toBeNull()
})

// Durchsicht M1 und K3: Was ein Hinweis an Beträgen, Kürzungen und Aufforderungen trägt, steht offen da, wie beim Baustein
// Notice; eingeklappt ist nur „Mehr dazu“. Kein einzelner Betrag als Kopf (bei co2.missing war das der Anteil des ersten
// Mieters). Zusammengefasst werden nur stille Hinweise, „Hier beheben →“ ist bei jedem offenen ohne Aufklappen erreichbar.
const shown = (el: Element) => !el.closest('details:not([open])') && !el.closest('[hidden]')
test('Zu prüfen: Fehler und Warnungen offen mit allen Beträgen, Hinweise mit Kürzung offen darunter, stille Hinweise in einer Zeile', async () => {
  settlement.notices = [
    { code: 'h1', level: 'hint', title: 'Leerstand', text: 'Ein Hinweis.' },
    { code: 'co2.missing', level: 'warning', title: 'CO₂-Angaben fehlen', text: sample('co2.missing'), subject: { kind: 'tenancy', id: 't1' } },
    HEAT_ERROR,
    { code: 'co2.fuel-unknown', level: 'hint', title: 'Brennstoff unbekannt', text: sample('co2.fuel-unknown'), subject: { kind: 'heatingPlant', id: '' } },
    { code: 'h2', level: 'hint', title: 'Schlüssel geändert', text: 'Noch ein Hinweis.' },
  ]
  const nav = vi.fn()
  showWithNav(nav)
  const card = (await screen.findByRole('heading', { name: 'Zu prüfen' }, SLOW)).closest('section') as HTMLElement
  expect(shown(within(card).getByText('Heizkostenabrechnung unvollständig'))).toBe(true)
  // Die Warnung: alle Beträge je Mieter sichtbar, kein Einzelbetrag als Kopf.
  for (const part of [/Mieter A \(A\) 58,86 €/, /Mieter B \(B\) 78,48 €/, /Mieter C2 \(C\) 22,52 €/]) expect(shown(within(card).getByText(part))).toBe(true)
  expect(card.textContent).not.toMatch(/CO₂-Angaben fehlen · /)
  // #765: Die Hinweise stehen unter der Übersicht in „Hinweise“; der mit Kürzung und Beträgen zeigt sie offen.
  const hints = screen.getByRole('heading', { name: 'Hinweise' }).closest('section') as HTMLElement
  expect(within(card).queryByText(/Zora \(Wohnung B\) 15,00 €/)).toBeNull()
  expect(shown(within(hints).getByText(/Zora \(Wohnung B\) 15,00 €/))).toBe(true)
  // Nur die stillen Hinweise zusammengefasst
  const group = within(hints).getByText('2 Hinweise (Leerstand, Schlüssel geändert)')
  expect(group.closest('summary')).not.toBeNull()
  expect(shown(within(hints).getByText('Ein Hinweis.'))).toBe(false)
  // „Hier beheben →“ ohne Aufklappen
  const fixes = within(card).getAllByRole('button', { name: 'Hier beheben → Stammdaten' })
  expect(fixes).toHaveLength(2)
  for (const f of fixes) expect(shown(f)).toBe(true)
  expect(shown(within(hints).getByRole('button', { name: 'Heizung einrichten →' }))).toBe(true)
  fireEvent.click(fixes[1] ?? assert.fail('kein Knopf'))
  expect(nav).toHaveBeenCalledWith('stammdaten', { kind: 'tenancy', id: 't1' })
})

// Durchsicht K4: Hat die Abrechnung Fehler, sagt es die Vorschau eines Mieters, mit dem Weg zurück zu „Zu prüfen“.
test('Vorschau mit Fehlern: ein Satz mit der Zahl und der Rücksprung zu „Zu prüfen“, nie im Druck', async () => {
  settlement.notices = [HEAT_ERROR, { ...HEAT_ERROR, title: 'Zweiter Fehler' }]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /^Ansehen/ }, SLOW))
  const note = await screen.findByText('Diese Abrechnung hat 2 Fehler; sie stehen unter „Zu prüfen“.', {}, SLOW)
  expect(note.closest('.no-print')).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Zurück zu „Zu prüfen“' }))
  const heading = await screen.findByRole('heading', { name: 'Zu prüfen' }, SLOW)
  await waitFor(() => expect(document.activeElement).toBe(heading.closest('section')))
})
test('Vorschau ohne Fehler: kein Satz zu Fehlern', async () => {
  settlement.notices = [{ code: 'w', level: 'warning', title: 'Warnung', text: 'W' }]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /^Ansehen/ }, SLOW))
  await screen.findByRole('heading', { name: /^Vorschau/ }, SLOW)
  expect(screen.queryByText(/Diese Abrechnung hat \d+ Fehler/)).toBeNull()
})

// Durchsicht K5: Die früheren Abschlüsse stehen auch im leeren Zeitraum da.
test('frühere Abschlüsse auch ohne Kosten und ohne Kopfzeile', async () => {
  settlement = { ...settlement, statements: [], totalCostsCents: 0, landlord: { rows: [], totalCents: 0 } }
  history = [{ id: 'h1', closedAt: `${YEAR + 1}-01-10T10:00:00Z`, reopenedAt: `${YEAR + 1}-01-20T10:00:00Z`, sentAt: null, settlement: settlement }]
  show()
  expect(await screen.findByText('Frühere Abschlüsse dieses Jahres (1)', {}, SLOW)).toBeTruthy()
})

test('Drucken: „Abbrechen“ im Fenster stellt Häkchen und „Anschreiben mitdrucken“ wieder her', async () => {
  const puts: unknown[] = []
  stubSettings(puts)
  showWithSettings(SETTINGS, async () => {})
  await openPrintSettings()
  const drawer = await printDrawer()
  const letter = within(drawer).getByRole('checkbox', { name: /Anschreiben mitdrucken/ }) as HTMLInputElement
  expect(letter.checked).toBe(true)
  fireEvent.click(letter)
  fireEvent.click(await foldBox())
  fireEvent.click(within(drawer).getByRole('button', { name: 'Abbrechen' }))
  fireEvent.click(within(await screen.findByRole('alertdialog', {}, SLOW)).getByRole('button', { name: 'Verwerfen' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Drucken' })).toBeNull(), SLOW)
  expect(screen.queryByRole('button', { name: 'Speichern (Druckeinstellungen)' })).toBeNull()
  await openPrintSettings()
  expect((await foldBox()).checked).toBe(false)
  expect((within(await printDrawer()).getByRole('checkbox', { name: /Anschreiben mitdrucken/ }) as HTMLInputElement).checked).toBe(true)
  expect(puts).toEqual([])
})

test('Drucken: „Was drucken?“ wählt alle Mieter oder einen; alle ohne Seitenzahl, einer mit', async () => {
  settlement.statements = [STATEMENT, SECOND]
  window.print = vi.fn()
  show()
  await openPrintSettings()
  const scope = within(await printDrawer()).getByRole('combobox', { name: 'Was drucken?' }) as HTMLSelectElement
  expect([...scope.options].map((o) => o.text)).toEqual(['Alle Mieter (2)', 'Meier (EG)', 'Schulz (OG)'])
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1), SLOW)
  expect(printing()).toBe(false)
  expect(document.querySelector('style[data-page-numbers]')).toBeNull()
  // Die nächste Bedienung räumt den Druck auf (printJob.ts), dann einer allein.
  fireEvent.pointerDown(document.body)
  await openPrintSettings()
  fireEvent.change(within(await printDrawer()).getByRole('combobox', { name: 'Was drucken?' }), { target: { value: 't2' } })
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(printing()).toBe(true), SLOW)
  expect(document.querySelector('.card.statement.print-target')?.textContent).toContain('Schulz')
  expect(document.querySelector('style[data-page-numbers]')).not.toBeNull()
})

// Durchsicht K2: Wer im Fenster „Drucken“ die Druckeinstellungen speichert und danach „Abbrechen“ wählt, wird nicht
// mehr nach Verwerfen gefragt, und ein Entwurf von vorher lebt nicht wieder auf.
test('Drucken: nach „Speichern“ schließt „Abbrechen“ ohne Rückfrage und stellt keinen alten Entwurf her', async () => {
  const puts: unknown[] = []
  stubSettings(puts)
  window.print = vi.fn()
  let current: Settings = SETTINGS
  const tree = () => (
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider><PeriodSelect /><Abrechnung settings={current} units={[]} tenancies={TENANCIES} reload={reload} /></UIProvider>
      </PropertyProvider>
    </PeriodProvider>
  )
  // Wie die App: Nach dem Speichern kommen die Einstellungen neu vom Server.
  async function reload() {
    const last = puts.at(-1)
    if (last && typeof last === 'object') current = { ...current, ...(last as Partial<Settings>) }
    view.rerender(tree())
  }
  const view = render(tree())
  // Ein Entwurf von vorher: Falzmarken an, gedruckt, nicht gespeichert.
  await openPrintSettings()
  fireEvent.click(await foldBox())
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Drucken' })).toBeNull(), SLOW)
  // Im Fenster dazu die Belegkopien, dann beides gespeichert.
  await openPrintSettings()
  fireEvent.click(attachBox())
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Speichern (Druckeinstellungen)' }))
  await waitFor(() => expect(puts).toEqual([{ printFoldMarks: true, printAttachments: true, printFooter: false, printPaymentQr: false, printTenantNumber: false, ifUnchanged: PRINT_SEEN }]), SLOW)
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Speichern (Druckeinstellungen)' })).toBeNull(), SLOW)
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Drucken' })).toBeNull(), SLOW)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Speichern (Druckeinstellungen)' })).toBeNull()
  await openPrintSettings()
  expect((await foldBox()).checked).toBe(true)
  expect(attachBox().checked).toBe(true)
})

// Leistungsprüfung mit großem Bestand: Derselbe Hinweis je Mieter füllte als eigener Kasten zwei Drittel der Seite.
// Mit vier Mietern steht „Rückstand im Mietkonto“ einmal da, mit jedem Namen, jedem Betrag und je einem „Hier beheben →“.
test('Zu prüfen: gleicher Hinweis bei vier Mietern steht in einem Kasten, jeder Betrag bleibt sichtbar', async () => {
  const four = [['t1', 'Meier', 'EG', '374,80 €'], ['t2', 'Schulz', 'OG', '408,00 €'], ['t3', 'Wagner', 'DG', '180,00 €'], ['t4', 'Becker', 'UG', '200,00 €']] as const
  const text = sample('prepayment.arrears')
  settlement.statements = four.map(([id, name, unit]) => ({ ...STATEMENT, tenancyId: id, tenantName: name, unitName: unit }))
  settlement.notices = four.map(([id, name, unit, open]): Notice => ({
    code: 'prepayment.arrears', level: 'warning', title: 'Rückstand im Mietkonto', text: text.replace('u3 (W3)', `${name} (${unit})`).replace('140,00 €', open), subject: { kind: 'rentLedger', id },
  }))
  const nav = vi.fn()
  showWithNav(nav)
  const card = (await screen.findByRole('heading', { name: 'Zu prüfen' }, SLOW)).closest('section') ?? assert.fail('keine Karte')
  expect(within(card).getAllByText('Rückstand im Mietkonto')).toHaveLength(1)
  expect(card.textContent).toContain('Betrifft 4 Mietverhältnisse:')
  for (const [, name, unit, open] of four) {
    expect(within(card).getByText(`${name} (${unit})`, { selector: 'strong' })).toBeTruthy()
    expect(card.textContent).toContain(open)
  }
  // Der gemeinsame Text einmal
  expect(card.textContent?.split('tragen Sie die Zahlung im Mietkonto nach')).toHaveLength(2)
  // Durchsicht K2: Der Knopf nennt den Mieter (für Vorleser), der Titel beschreibt ihn wie bei einem einzelnen Hinweis.
  const fixes = within(card).getAllByRole('button', { name: /^Hier beheben → Mietkonto / })
  expect(fixes.map((k) => k.textContent)).toEqual(['Hier beheben → Mietkonto Meier (EG)', 'Hier beheben → Mietkonto Schulz (OG)', 'Hier beheben → Mietkonto Wagner (DG)', 'Hier beheben → Mietkonto Becker (UG)'])
  expect(fixes.map((k) => document.getElementById(k.getAttribute('aria-describedby') ?? '')?.textContent)).toEqual(Array(4).fill('Rückstand im Mietkonto'))
  fireEvent.click(fixes[2] ?? assert.fail('kein dritter Knopf'))
  expect(nav).toHaveBeenCalledWith('mietkonto', { kind: 'rentLedger', id: 't3' })
})

// #470: Ein Beleg, der nur über eine gebuchte Zeile an der Position hängt, liegt den Belegkopien bei; die Seite lädt dafür
// GET /api/uploads. Scheitert das, druckt sie weiter, mit den Belegen aus `invoiceFile`.
const GRUNDSTEUER: CostItem = {
  id: 'k1', propertyId: 'objekt-1', period: calendarPeriod(YEAR), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area', vendor: 'Stadtkasse',
}
const BESCHEID: UploadEntry = {
  file: '2_bescheid.pdf', size: 10, mtime: '2026-01-02T10:00:00.000Z', originalName: 'bescheid.pdf', mimeType: 'application/pdf', uploadedAt: '2026-01-02T10:00:00.000Z',
  sha256: 'sha', propertyId: null, year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: null, bookedItemIds: ['k1'], bookedCents: { k1: 60000 }, assessment: null,
}
function stubReceipts(uploads: 'fail' | UploadEntry[] | Promise<UploadEntry[]>, item: CostItem = GRUNDSTEUER) {
  const before = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/costItems') return json([item])
    if (path === '/api/uploads') return uploads === 'fail' ? json({ error: 'Liste kaputt' }, 500) : json(await uploads)
    return before(url, init)
  })
}

test('Belegkopien: ein nur über eine gebuchte Zeile verknüpfter Beleg liegt bei (#470)', async () => {
  stubReceipts([BESCHEID])
  showWithSettings({ ...SETTINGS, printAttachments: true }, async () => {})
  expect(await screen.findByText('Anlage beim Druck: Stadtkasse - Grundsteuer', {}, SLOW)).toBeTruthy()
})

test('Belegkopien: scheitert die Liste der Belege, bleibt der Beleg der Position, ohne Fehler (#470)', async () => {
  stubReceipts('fail', { ...GRUNDSTEUER, invoiceFile: '1_eigen.pdf' })
  showWithSettings({ ...SETTINGS, printAttachments: true }, async () => {})
  expect(await screen.findByText('Anlage beim Druck: Stadtkasse - Grundsteuer', {}, SLOW)).toBeTruthy()
  expect(screen.getByRole('button', { name: /Drucken \/ PDF/ })).toBeTruthy()
  expect(screen.queryByText(/Liste kaputt/)).toBeNull()
})

// Durchsicht zu #470: Solange die Liste der Belege fehlt, fehlten den Belegkopien die gebuchten Belege, und der Druck
// lief trotzdem. Jetzt wartet „Drucken“, bis die Liste da ist (oder gescheitert).
test('Belegkopien: Drucken wartet auf die Liste der gebuchten Belege (#470)', async () => {
  let release: (list: UploadEntry[]) => void = () => assert.fail('Liste nicht angefragt')
  stubReceipts(new Promise<UploadEntry[]>((resolve) => { release = resolve }), { ...GRUNDSTEUER, invoiceFile: '1_eigen.pdf' })
  showWithSettings({ ...SETTINGS, printAttachments: true }, async () => {})
  await openPrintSettings()
  const knopf = within(await printDrawer()).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement
  expect(knopf.disabled).toBe(true)
  expect(within(await printDrawer()).getByText('Belegkopien werden noch vorbereitet …')).toBeTruthy()
  release([BESCHEID])
  expect(await screen.findByText('Anlage beim Druck: Stadtkasse - Grundsteuer', {}, SLOW)).toBeTruthy()
})

// #704: Sammelbetrag des Messdienstes. Die Zeile nennt, was im Betrag steckt, in der Aufstellung des Mieters und in der
// des Vermieters; anstelle des CO₂-Blocks steht der Verweis auf die beiliegende Heizkostenabrechnung des Messdienstes.
test('Sammelbetrag (#704): die Zeile heißt mit Zusatz, die Kostenart ohne Angabe bleibt, und der CO₂-Verweis steht auf dem Papier', async () => {
  const LABEL = 'Heizung und Warmwasser einschließlich Kaltwasser und Abwasser (laut Abrechnung des Messdienstes)'
  const heiz = { costItemId: 'hz', category: 'Heizung und Warmwasser', includesWater: true as const, description: 'Abrechnung des Messdienstes', totalCents: 410000, keyLabel: 'Einzelbeträge', shareCents: 182340 }
  const wartung = { costItemId: 'w', category: 'Heizung und Warmwasser', description: 'Wartung', totalCents: 20000, keyLabel: 'Wohnfläche', shareCents: 10000 }
  settlement = {
    ...settlement,
    statements: [{ ...STATEMENT, rows: [...STATEMENT.rows, heiz, wartung], totalShareCents: 252340, balanceCents: -202340 }],
    landlord: { rows: [{ ...heiz, shareCents: 76385 }], totalCents: 76385 },
    heating: [{
      plantId: 'hp', plantName: 'Gas', energy: 'gas', period: calendarPeriod(YEAR), from: `${YEAR}-01-01`, to: `${YEAR}-12-31`,
      co2: {
        method: 'serviceEnclosed', booked: false, deducted: false, totalCents: null, landlordCents: null, landlordPermille: null, kgPerM2: null, emissionsKg: null, areaM2: null,
        stage: null, table: [], shortened: false, selfLandlordCents: null, selfApproximated: false, tenants: [], enclosedFor: ['t1'], enclosedBy: 'service',
      },
    }],
  }
  show()
  // Beim Mieter und beim Vermieter je einmal.
  await waitFor(() => expect(screen.getAllByText(LABEL)).toHaveLength(2), SLOW)
  // Die Wartung derselben Kostenart ohne die Angabe heißt weiter „Heizung und Warmwasser“ und bildet keine gemeinsame Zwischensumme mit dem Sammelbetrag.
  expect(screen.getAllByText('Heizung und Warmwasser').length).toBeGreaterThan(0)
  expect(screen.queryByText(/^Summe Heizung und Warmwasser/)).toBeNull()
  const verweis = screen.getByText(/Ihren Anteil an den CO₂-Kosten, die Einstufung des Gebäudes und die Berechnungsgrundlagen weist die beiliegende Heizkostenabrechnung des Messdienstes aus/)
  expect(verweis.closest('.no-print')).toBeNull()
  expect(screen.getByRole('heading', { name: 'CO₂-Kostenaufteilung' })).toBeTruthy()
})

// #765 Punkt 2: oben die Statuszeile, dann Fehler und Warnungen, dann Kennzahlen und „Abrechnungen je Mieter“, danach die
// Hinweise in ihrer bisherigen Gestalt. Die Sammelzeile der stillen Hinweise bleibt.
test('#765: Fehler und Warnungen oben, die Hinweise unter „Abrechnungen je Mieter“', async () => {
  settlement.notices = [
    { code: 'h1', level: 'hint', title: 'Leerstand', text: 'Ein Hinweis.' },
    { code: 'co2.missing', level: 'warning', title: 'CO₂-Angaben fehlen', text: sample('co2.missing'), subject: { kind: 'tenancy', id: 't1' } },
    HEAT_ERROR,
    { code: 'co2.fuel-unknown', level: 'hint', title: 'Brennstoff unbekannt', text: sample('co2.fuel-unknown'), subject: { kind: 'heatingPlant', id: '' }, terms: ['co2Refund'] },
    { code: 'h2', level: 'hint', title: 'Schlüssel geändert', text: 'Noch ein Hinweis.' },
  ]
  showWithNav(vi.fn())
  const top = (await screen.findByRole('heading', { name: 'Zu prüfen' }, SLOW)).closest('section') as HTMLElement
  const table = screen.getByRole('heading', { name: 'Abrechnungen je Mieter' }).closest('section') as HTMLElement
  const hints = screen.getByRole('heading', { name: 'Hinweise' }).closest('section') as HTMLElement
  const before = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  expect(before(top, table) && before(table, hints)).toBe(true)
  // Oben nur Fehler und Warnungen, offen.
  expect(shown(within(top).getByText('Heizkostenabrechnung unvollständig'))).toBe(true)
  expect(shown(within(top).getByText(/Mieter A \(A\) 58,86 €/))).toBe(true)
  expect(within(top).queryByText('Brennstoff unbekannt')).toBeNull()
  // Unten der Hinweis mit seinem ganzen Text, Begriffen und Knopf, wie vorher in „Zu prüfen“.
  expect(shown(within(hints).getByText('Brennstoff unbekannt'))).toBe(true)
  expect(shown(within(hints).getByText(/Zora \(Wohnung B\) 15,00 €/))).toBe(true)
  expect(shown(within(hints).getByRole('button', { name: 'Heizung einrichten →' }))).toBe(true)
  expect(shown(within(hints).getByText(/Mietfuchs weiß nicht, womit das Haus geheizt wird/))).toBe(true)
  expect(shown(within(hints).getByText(/Begriffe:/))).toBe(true)
  // Die Sammelzeile der stillen Hinweise steht unten, wie bisher.
  expect(within(hints).getByText('2 Hinweise (Leerstand, Schlüssel geändert)').closest('summary')).not.toBeNull()
})

// #765 (letzte Runde): Ein Hinweis in der Karte „Hinweise“ zeigt seinen ganzen Text wie vorher; zugeklappt wird nichts
// nach erratenen Sätzen. Kürzer werden die Texte an der Quelle (Punkt 10 in #765).
test('#765: ein Hinweis in „Hinweise“ zeigt seinen vollständigen Text samt Pflicht und Befund', async () => {
  settlement.notices = [{ code: 'heating.operating-power-missing', level: 'hint', title: 'Betriebsstrom fehlt', text: sample('heating.operating-power-missing'), terms: ['co2Refund'] }]
  showWithNav(vi.fn())
  const hints = (await screen.findByRole('heading', { name: 'Hinweise' }, SLOW)).closest('section') as HTMLElement
  for (const part of [/Den Abzug erfassen Sie dann im Kostenformular/, /Brenner, Umwälzpumpen und Regelung/, /Gilt für einen Mieter beim Allgemeinstrom/, /Begriffe:/]) {
    expect(shown(within(hints).getByText(part))).toBe(true)
  }
})

// #758 M1: Wechselt der Reiter zwischen Betriebskosten und Heizkostenabrechnung, während die Heizkostenabrechnung noch lädt,
// zählt die letzte Antwort: Die späte der Heizkostenabrechnung darf `data` nicht überschreiben (sonst ginge „Abschließen“
// an das neue Ziel mit den Daten des alten).
test('Reiterwechsel Heizkosten → Betriebskosten: die späte Antwort der Heizkostenabrechnung setzt nichts mehr (#758)', async () => {
  const h = { plantId: 'hp1', plantName: '', deadline: `${YEAR + 1}-04-30`, closed: null,
    period: { key: `${YEAR - 1}-05`, from: `${YEAR - 1}-05-01`, to: `${YEAR}-04-30`, short: false, label: `${YEAR - 1}/${YEAR}` } }
  const base = globalThis.fetch
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  const held: Held[] = []
  const seen: string[] = []
  vi.stubGlobal('fetch', holdingFetch(async (url, init) => {
    const path = url.split('?')[0] ?? url
    seen.push(path)
    if (path === '/api/heating-settlements') return json([h])
    if (path === `/api/heating-settlement/hp1/${YEAR - 1}-05/history`) return json([])
    return base(url, init)
  }, (p) => p === `/api/heating-settlement/hp1/${YEAR - 1}-05`, held))
  show()
  const heizung = await screen.findByRole('button', { name: /^Heizkosten / }, SLOW)
  const betrieb = await screen.findByRole('button', { name: /^Betriebskosten/ }, SLOW)
  fireEvent.click(heizung)
  await waitFor(() => expect(held).toHaveLength(1), SLOW)
  fireEvent.click(betrieb)
  // Die späte Antwort der Heizkostenabrechnung ist abgeschlossen und gehört nicht mehr zur Auswahl
  await act(async () => { held[0]?.release({ ...settlement, deadline: `${YEAR + 1}-04-30`, closed: { closedAt: `${YEAR + 1}-02-01T10:00:00.000Z`, sentAt: null }, period: h.period, scope: { kind: 'heating', plantId: 'hp1', plantName: '' } }) })
  await act(async () => { await new Promise((r) => setTimeout(r, 100)) })
  await waitFor(() => expect(screen.getByRole('button', { name: /^Betriebskosten/ }).getAttribute('aria-pressed')).toBe('true'), SLOW)
  expect(screen.queryByText('abgeschlossen')).toBeNull()
  // Der überholte Abruf macht nicht weiter: Er holt weder Anschreiben noch Briefpapier der Heizkostenabrechnung
  expect(seen.filter((p) => p.startsWith('/api/heating-settlement/hp1/') && p.endsWith('/letters'))).toEqual([])
  // Die Frist ist die der Betriebskostenabrechnung (31.12.), nicht die der späten Antwort (30.04.)
  expect(document.body.textContent).toContain(`bis zum 31.12.${YEAR + 1} zugehen`)
  expect(document.body.textContent).not.toContain(`30.04.${YEAR + 1}`.replace(`${YEAR + 1}`, `${YEAR + 1}`) + ' zugehen')
})

// #790: Beim Abschließen fragt nicht mehr „Guthaben trotz offener Vorauszahlungen“ (#763), sondern der Server verlangt je
// Mieter die Wahl zwischen gezahlten und vereinbarten Vorauszahlungen; die Seite zeigt beide Beträge und schickt die Wahl
// mit der Marke. „Nicht abschließen“ sendet nichts weiter.
function stubArrearsClose(bodies: unknown[]) {
  const before = globalThis.fetch
  const arrear = { tenancyId: 't1', tenantName: 'Meier', unitName: 'EG', agreedCents: 120000, paidCents: 110000, openCents: 10000 }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    if (path === `/api/settlement/${YEAR}/close` && init?.method === 'POST') {
      const body: unknown = JSON.parse(String(init.body))
      bodies.push(body)
      if (typeof body === 'object' && body !== null && 'prepaymentChoice' in body) return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { 'content-type': 'application/json' } })
      return new Response(JSON.stringify({ error: 'Vorauszahlungen nicht ganz gezahlt.', prepaymentArrears: [arrear], prepaymentToken: 'vz-1' }), { status: 409, headers: { 'content-type': 'application/json' } })
    }
    return before(url, init)
  })
}
for (const [button, choice] of [['Bei vereinbarten bleiben', 'agreed'], ['Gezahlte ansetzen', 'paid'], ['Nicht abschließen', null]] as const) {
  test(`#790: Abschließen bei Rückstand der Vorauszahlungen, „${button}“`, async () => {
    settlement.statements = [{ ...STATEMENT, tenancyId: 't1', tenantName: 'Meier', unitName: 'EG', balanceCents: 12000 }]
    settlement.notices = [{ code: 'prepayment.arrears', level: 'warning', title: 'Rückstand im Mietkonto', text: sample('prepayment.arrears'), subject: { kind: 'rentLedger', id: 't1' } }]
    const bodies: unknown[] = []
    stubArrearsClose(bodies)
    showWithNav(() => {})
    fireEvent.click(await screen.findByRole('button', { name: `🔒 Abrechnung ${YEAR} abschließen` }, SLOW))
    const first = await screen.findByRole('alertdialog', undefined, SLOW)
    expect(first.textContent).toContain('„Rückstand im Mietkonto“')
    fireEvent.click(within(first).getByRole('button', { name: 'Trotzdem abschließen' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Vorauszahlungen von Meier nicht ganz gezahlt' }, SLOW)
    expect(dialog.textContent?.replace(/[  ]/g, ' ')).toContain('vereinbart 1.200,00 €, gezahlt 1.100,00 €, offen 100,00 €')
    expect(screen.queryByRole('alertdialog', { name: 'Guthaben trotz offener Vorauszahlungen' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(`^${button}`) }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
    if (choice === null) {
      expect(bodies).toEqual([{}])
      return
    }
    await waitFor(() => expect(bodies).toHaveLength(2), SLOW)
    expect(bodies[1]).toEqual({ prepaymentChoice: { token: 'vz-1', choices: { t1: choice } } })
  })
}

// #316, S1-6b: Die Aufstellung eines Mieters mit Umsatzsteuer ist eine Rechnung: je Position darin Steuer und netto, unten
// Summe netto, Steuer je Satz, brutto, Vorauszahlungen und Ergebnis; offen mit „Entwurf, keine Rechnung“. Wohnungen wie bisher.
test('USt: Laden druckt die Rechnung mit Summe netto, 19 % auf 2.300,00 und Guthaben 119,00; offen als Entwurf', async () => {
  const shop: Statement = {
    ...STATEMENT, tenancyId: 't-laden', tenantName: 'Laden GmbH', unitName: 'Laden',
    rows: [{ costItemId: 'k1', category: 'Grundsteuer', description: 'Grundsteuer', totalCents: 250400, keyLabel: 'Wohnfläche', shareCents: 250400, inputVatCents: 20400 }],
    totalShareCents: 250400, prepaymentCents: 285600, prepaymentOverridden: false, balanceCents: 11900,
    charge: {
      costsCents: 273700, netCents: 230000, exemptCents: 0, outputVatCents: 43700, assignedInputVatCents: 20400, byRate: [{ rate: 19, included: false, netCents: 230000, vatCents: 43700 }],
      prepayment: { grossCents: 285600, netCents: 240000, vatCents: 45600, invoiced: true, openGrossCents: 0, openVatCents: 0 },
      balance: { grossCents: 11900, netCents: 10000, vatCents: 1900 },
    },
  }
  settlement = { ...settlement, statements: [shop, STATEMENT] }
  show()
  const plainText = (s: string | null | undefined) => (s ?? '').replace(/[  ]/g, ' ')
  const vatLine = await screen.findByText(/Umsatzsteuer 19 % auf 2.300,00/, {}, SLOW)
  expect(plainText(vatLine.closest('tr')?.textContent)).toContain('437,00 €')
  const sheet = vatLine.closest('.card.statement') as HTMLElement
  expect(plainText(sheet.textContent)).toContain('Guthaben brutto119,00 €')
  expect(sheet.textContent).toContain('Entwurf, keine Rechnung')
  expect(sheet.querySelectorAll('th').length).toBeGreaterThan(0)
  // Durchsicht M1: „zuzüglich“: Die Spalten heißen nach der Vorsteuer, nie „darin Umsatzsteuer“.
  expect([...sheet.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(expect.arrayContaining(['Ihr Anteil', 'abzüglich Vorsteuer aus den Rechnungen', 'Ihr Anteil netto (Entgelt)']))
  expect([...sheet.querySelectorAll('thead th')].map((th) => th.textContent)).not.toContain('darin Umsatzsteuer')
  expect(plainText(sheet.textContent)).toContain('Entgelt (Summe netto)2.300,00 €')
  // Die Wohnung daneben: keine Spalte der Umsatzsteuer, kein Vermerk.
  const flat = [...document.querySelectorAll('.card.statement')].find((el) => el.textContent?.includes('Meier')) as HTMLElement
  expect([...flat.querySelectorAll('thead th')].map((th) => th.textContent)).not.toContain('abzüglich Vorsteuer aus den Rechnungen')
  expect(flat.textContent).not.toContain('Entwurf, keine Rechnung')
})

// Durchsicht von S1-6b, M1: „enthalten“ (C6): keine Spalten zur Vorsteuer, ein Netto: Summe Ihrer Kosten brutto, darin
// Umsatzsteuer, Entgelt netto.
test('Durchsicht M1: Laden mit enthaltener Umsatzsteuer druckt ohne Spalten der Vorsteuer und mit einem Netto', async () => {
  const shop: Statement = {
    ...STATEMENT, tenancyId: 't-laden', tenantName: 'Laden GmbH', unitName: 'Laden',
    rows: [{ costItemId: 'k1', category: 'Grundsteuer', description: 'Grundsteuer', totalCents: 250400, keyLabel: 'Wohnfläche', shareCents: 250400, inputVatCents: 20400 }],
    totalShareCents: 250400, prepaymentCents: 240000, prepaymentOverridden: false, balanceCents: -10400,
    charge: {
      costsCents: 250400, netCents: 210420, exemptCents: 0, outputVatCents: 39980, assignedInputVatCents: 20400, byRate: [{ rate: 19, included: true, netCents: 210420, vatCents: 39980 }],
      prepayment: { grossCents: 240000, netCents: 201684, vatCents: 38316, invoiced: true, openGrossCents: 0, openVatCents: 0 },
      balance: { grossCents: -10400, netCents: -8736, vatCents: -1664 },
    },
  }
  settlement = { ...settlement, statements: [shop, STATEMENT] }
  show()
  const plainText = (s: string | null | undefined) => (s ?? '').replace(/[  ]/g, ' ')
  const line = await screen.findByText('darin Umsatzsteuer 19 %', {}, SLOW)
  const sheet = line.closest('.card.statement') as HTMLElement
  const heads = [...sheet.querySelectorAll('thead th')].map((th) => th.textContent)
  expect(heads).not.toContain('abzüglich Vorsteuer aus den Rechnungen')
  expect(heads).not.toContain('darin Umsatzsteuer')
  const text = plainText(sheet.textContent)
  expect(text).toContain('darin Umsatzsteuer 19 %399,80 €')
  expect(text).toContain('Entgelt netto2.104,20 €')
  expect(text).not.toContain('2.300,00')
  expect(text).toContain('Umsatzsteuer in der Nachzahlung16,64 €')
  // Nachprüfung, Kann 5: „Summe Ihrer Kosten (brutto)“ wiederholte die Summe der Tabelle mit demselben Betrag.
  expect(text).not.toContain('Summe Ihrer Kosten (brutto)')
})

// Nachprüfung von S1-6b, M3: offene Vorauszahlung mit Rechenweg und Richtung (Vorzeichen vor dem Betrag).
test('Nachprüfung M3: Dezember offen druckt abzüglich gezahlte Vorauszahlungen mit Minus und das Ergebnis wie im Brief', async () => {
  const shop: Statement = {
    ...STATEMENT, tenancyId: 't-laden', tenantName: 'Laden GmbH', unitName: 'Laden',
    rows: [{ costItemId: 'k1', category: 'Grundsteuer', description: 'Grundsteuer', totalCents: 250400, keyLabel: 'Wohnfläche', shareCents: 250400, inputVatCents: 20400 }],
    totalShareCents: 250400, prepaymentCents: 285600, prepaymentOverridden: false, balanceCents: 11900,
    charge: {
      costsCents: 273700, netCents: 230000, exemptCents: 0, outputVatCents: 43700, assignedInputVatCents: 20400, byRate: [{ rate: 19, included: false, netCents: 230000, vatCents: 43700 }],
      prepayment: { grossCents: 261800, netCents: 220000, vatCents: 41800, invoiced: true, openGrossCents: 23800, openVatCents: 3800 },
      balance: { grossCents: 11900, netCents: 10000, vatCents: 1900 },
    },
  }
  settlement = { ...settlement, statements: [shop, STATEMENT] }
  show()
  const plainText = (s: string | null | undefined) => (s ?? '').replace(/[\u00a0\u202f]/g, ' ')
  const line = await screen.findByText('abzüglich gezahlte Vorauszahlungen', {}, SLOW)
  expect(plainText(line.closest('tr')?.textContent)).toContain('− 2.618,00 €')
  const sheet = line.closest('.card.statement') as HTMLElement
  const text = plainText(sheet.textContent)
  expect(text).toContain('noch zu zahlen laut Rechnung119,00 €')
  expect(text).toContain('− 238,00 €')
  expect(text).toContain('Ergebnis der Abrechnung: Guthaben119,00 €')
  expect(text).toContain('mit dem Guthaben verrechnet bleiben 119,00 € zu zahlen.')
})

// #946: Mit `combinedRows` (Schalter am Objekt) zeigt die Aufstellung die zusammengefasste Zeile; ihr Rechenweg nennt
// die Schritte der Zeile und darunter jede Position. Ohne bleibt jede Position eine Zeile.
test('Positionen zusammenfassen: eine Zeile mit Summe, der Rechenweg je Position darunter (#946)', async () => {
  const part = (id: string, description: string, cents: number) => ({ costItemId: id, category: 'Schornsteinfeger', description, totalCents: cents, keyLabel: 'Wohnfläche', shareCents: cents / 4, steps: [{ label: 'Gesamtkosten', value: `${id}-schritt` }] })
  const rows = [part('s1', 'Kehrung', 12000), part('s2', 'Messung', 8000)]
  settlement.statements = [{
    ...STATEMENT, rows, totalShareCents: 5000,
    combinedRows: [{ costItemId: 's1', category: 'Schornsteinfeger', description: '2 Positionen zusammengefasst', totalCents: 20000, keyLabel: 'Wohnfläche', shareCents: 5000, combines: ['s1', 's2'], steps: [{ label: 'Ihr Anteil, Summe der Anteile je Position', value: '30,00 € + 20,00 € = 50,00 €' }] }],
  }]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /^Ansehen/ }, SLOW))
  expect(await screen.findByText('2 Positionen zusammengefasst', {}, SLOW)).toBeTruthy()
  expect(screen.queryByText('Kehrung')).toBeNull()
  expect(screen.queryByText(/Summe Schornsteinfeger/)).toBeNull()
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Rechenweg zeigen' }, SLOW))
  const steps = document.querySelector('tr.calc-steps')?.textContent ?? assert.fail('kein Rechenweg')
  expect(steps).toContain('30,00 € + 20,00 € = 50,00 €')
  expect(steps).toContain('Kehrung')
  expect(steps).toContain('s1-schritt')
  expect(steps).toContain('s2-schritt')
})

// #967: Im Programmfenster speichert das Fenster „Drucken“ die Abrechnungen als PDF, je Mieter eine Datei. Die Seite nennt
// nur Dateinamen und setzt je Mieter die Auswahl des Drucks, bevor das Fenster schreibt.
type PdfCall = { names?: string[]; mode?: string; index?: number; target?: string | null; one?: boolean; numbers?: boolean; title?: string }
function stubPdfBridge(options: { hold?: Promise<void>; skip?: number[]; failAt?: number } = {}) {
  const calls: PdfCall[] = []
  const pdf = {
    begin: vi.fn(async (request: { mode: string; names: string[] }) => {
      calls.push({ mode: request.mode, names: request.names })
      return { run: 'lauf', files: request.names.map((name, i) => ({ name, skip: options.skip?.includes(i) ?? false })) }
    }),
    write: vi.fn(async (_run: string, index: number) => {
      calls.push({ index, one: printing(), target: document.querySelector('.card.statement.print-target')?.textContent ?? null, numbers: document.querySelector('style[data-page-numbers]') !== null, title: document.title })
      if (index === 0 && options.hold) await options.hold
      if (index === options.failAt) throw new Error("Error invoking remote method 'mietfuchs:save-pdf': Error: Die Datei „b.pdf“ ließ sich nicht speichern.")
      return { saved: true }
    }),
    end: vi.fn(async () => ({ ok: true })),
  }
  vi.stubGlobal('mietfuchsDesktop', { print: async () => {}, pdf })
  return { pdf, calls }
}

test('PDF: im Browser keine Knöpfe zum Speichern als PDF, es bleibt beim Druckdialog', async () => {
  settlement.statements = [STATEMENT, SECOND]
  show()
  await openPrintSettings()
  const drawer = await printDrawer()
  expect(within(drawer).queryByRole('button', { name: /als PDF speichern/i })).toBeNull()
  expect(within(drawer).getByRole('button', { name: 'Drucken' })).toBeTruthy()
})

test('PDF: „Alle als PDF speichern …“ schreibt je Mieter eine Datei mit Seitenzahl und räumt danach auf', async () => {
  settlement.statements = [STATEMENT, SECOND]
  const { pdf, calls } = stubPdfBridge()
  show()
  await openPrintSettings()
  const before = document.title
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Alle als PDF speichern …' }))
  await screen.findAllByText('2 Abrechnungen als PDF gespeichert.', undefined, SLOW)
  expect(calls[0]).toEqual({ mode: 'folder', names: [`${YEAR}_Betriebskosten_EG_Meier.pdf`, `${YEAR}_Betriebskosten_OG_Schulz.pdf`] })
  expect(calls.slice(1).map((c) => [c.index, c.one, c.numbers])).toEqual([[0, true, true], [1, true, true]])
  // #1017: Der Titel steht in den Angaben der PDF, je Datei ihr Name; danach wieder der der Seite
  expect(calls.slice(1).map((c) => c.title)).toEqual([`${YEAR}_Betriebskosten_EG_Meier`, `${YEAR}_Betriebskosten_OG_Schulz`])
  expect(document.title).toBe(before)
  expect(calls[1]?.target).toContain('Meier')
  expect(calls[2]?.target).toContain('Schulz')
  expect(pdf.end).toHaveBeenCalledWith('lauf')
  expect(printing()).toBe(false)
  expect(document.querySelector('.card.statement.print-target')).toBeNull()
  expect(document.querySelector('style[data-page-numbers]')).toBeNull()
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Drucken' })).toBeNull(), SLOW)
})

test('PDF: „Als PDF speichern …“ für den gewählten Mieter, mit vorbelegtem Namen', async () => {
  settlement.statements = [STATEMENT, SECOND]
  const { calls } = stubPdfBridge()
  show()
  await openPrintSettings()
  const drawer = await printDrawer()
  // Für alle Mieter gibt es nur „Alle …“
  expect(within(drawer).queryByRole('button', { name: 'Als PDF speichern …' })).toBeNull()
  fireEvent.change(within(drawer).getByRole('combobox', { name: 'Was drucken?' }), { target: { value: 't2' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als PDF speichern …' }))
  await screen.findAllByText('Abrechnung als PDF gespeichert.', undefined, SLOW)
  expect(calls[0]).toEqual({ mode: 'file', names: [`${YEAR}_Betriebskosten_OG_Schulz.pdf`] })
  expect(calls[1]?.target).toContain('Schulz')
})

test('PDF: Fortschritt „1 von 2“ und Abbrechen vor der nächsten Datei; das Fenster bleibt offen', async () => {
  settlement.statements = [STATEMENT, SECOND]
  let release = () => {}
  const hold = new Promise<void>((resolve) => { release = resolve })
  const { pdf } = stubPdfBridge({ hold })
  show()
  await openPrintSettings()
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Alle als PDF speichern …' }))
  await waitFor(() => expect(pdf.write).toHaveBeenCalledTimes(1), SLOW)
  expect(within(await printDrawer()).getByRole('status').textContent).toMatch(/1 von 2/)
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Speichern abbrechen' }))
  await act(async () => { release() })
  await screen.findAllByText('Abgebrochen: 1 von 2 Abrechnungen als PDF gespeichert.', undefined, SLOW)
  expect(pdf.write).toHaveBeenCalledTimes(1)
  expect(pdf.end).toHaveBeenCalledWith('lauf')
  expect(printing()).toBe(false)
  expect(screen.queryByRole('dialog', { name: 'Drucken' })).not.toBeNull()
})

// Durchsicht #967, Punkt 1: Während des Laufs gelten die Häkchen für alle Dateien; geändert würden die übrigen anders.
test('PDF: während des Laufs sind „Was drucken?“ und die Häkchen gesperrt, danach wieder bedienbar', async () => {
  settlement.statements = [STATEMENT, SECOND]
  let release = () => {}
  const hold = new Promise<void>((resolve) => { release = resolve })
  const { pdf } = stubPdfBridge({ hold })
  show()
  await openPrintSettings()
  const drawer = await printDrawer()
  const fields = () => [
    within(drawer).getByRole('combobox', { name: 'Was drucken?' }),
    ...within(drawer).getAllByRole('checkbox'),
  ] as (HTMLInputElement | HTMLSelectElement)[]
  expect(fields().length).toBeGreaterThanOrEqual(6)
  expect(fields().every((f) => !f.disabled)).toBe(true)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Alle als PDF speichern …' }))
  await waitFor(() => expect(pdf.write).toHaveBeenCalledTimes(1), SLOW)
  expect(fields().filter((f) => !f.disabled).map((f) => f.closest('label')?.textContent ?? f.tagName)).toEqual([])
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern abbrechen' }))
  await act(async () => { release() })
  await screen.findAllByText('Abgebrochen: 1 von 2 Abrechnungen als PDF gespeichert.', undefined, SLOW)
  expect(fields().every((f) => !f.disabled)).toBe(true)
})

// Durchsicht #967, Punkt 2: Scheitert eine Datei mitten im Lauf, sagt die Meldung auch, was schon gespeichert ist.
test('PDF: ein Fehler mitten im Lauf nennt den Grund und wie viele Dateien schon gespeichert sind', async () => {
  settlement.statements = [STATEMENT, SECOND]
  const { pdf } = stubPdfBridge({ failAt: 1 })
  show()
  await openPrintSettings()
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Alle als PDF speichern …' }))
  await screen.findAllByText('Die Datei „b.pdf“ ließ sich nicht speichern. Bis dahin gespeichert: 1 von 2 Abrechnungen.', undefined, SLOW)
  expect(pdf.end).toHaveBeenCalledWith('lauf')
  expect(printing()).toBe(false)
  expect(screen.queryByRole('dialog', { name: 'Drucken' })).not.toBeNull()
})

// Ordnung unter „Mehr“ (#991, Rückmeldung nach Schritt 7): Der Bereich steht direkt unter der Knopfzeile, vor den Hinweisen
// zur Frist, und jede Zeile ist gleich gebaut: Überschrift, eine Zeile Erklärung, Knöpfe rechts. Reihenfolge nach Gebrauch.
test('„Mehr“: direkt unter der Knopfzeile, Zeilen mit Überschrift in fester Reihenfolge', async () => {
  show()
  const more = await screen.findByRole('button', { name: 'Mehr' }, SLOW)
  fireEvent.click(more)
  const panel = document.getElementById(more.getAttribute('aria-controls') ?? '')
  if (!panel) return expect.fail('Bereich „Mehr“ fehlt')
  expect(panel.previousElementSibling?.contains(more)).toBe(true)
  const titles = within(panel).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
  // Welche Zeilen stehen, hängt am Bestand (ohne Vorlagen keine Zeile „Anschreiben“); die Reihenfolge ist fest.
  const order = ['Ergebnis aller Objekte', 'Anschreiben', 'Logo und Briefpapier', 'Rechnungen', 'Daten exportieren']
  expect(titles).toEqual(order.filter((t) => titles.includes(t)))
  expect(titles).toEqual(expect.arrayContaining(['Daten exportieren']))
  for (const row of panel.querySelectorAll(':scope > section')) {
    expect(row.querySelector(':scope > .more-row-text > h3')).not.toBeNull()
    expect(row.querySelector(':scope > .more-row-actions button')).not.toBeNull()
  }
})

// Bedienprüfung (#991): „Ergebnis je Mieter ansehen“ steht an der Karte „Abrechnungen je Mieter“, nicht noch einmal unter „Mehr“.
test('„Ergebnis je Mieter ansehen“ steht einmal, auch mit offenem „Mehr“, und führt in den Bericht (#1128)', async () => {
  const navigate = vi.fn()
  showWithNav(navigate)
  fireEvent.click(await screen.findByRole('button', { name: 'Mehr' }, SLOW))
  const buttons = screen.getAllByRole('button', { name: 'Ergebnis je Mieter ansehen' })
  expect(buttons).toHaveLength(1)
  fireEvent.click(buttons[0] ?? expect.fail('Knopf fehlt'))
  expect(navigate).toHaveBeenLastCalledWith('berichte:tenantResults')
  expect(screen.queryByRole('dialog', { name: /Ergebnis je Mieter/ })).toBeNull()
})

// #1013: Ist Grundmiete, gegen die das Anschreiben aufrechnet, seitdem bezahlt, antwortet der Server beim Versanddatum mit
// 409 `offsetChanged`. Die Seite fragt mit seinem Satz und schickt bestätigt `confirmOffset: true`; abgebrochen nichts.
test('#1013: Versanddatum mit veränderter Aufrechnung fragt nach und sendet bestätigt noch einmal', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(YEAR + 1, 2, 10, 12))
  settlement = { ...settlement, closed: { closedAt: `${YEAR + 1}-01-08T09:00:00.000Z`, sentAt: null } }
  const puts: Record<string, unknown>[] = []
  const before = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    if (path === `/api/settlement/${YEAR}/close` && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      puts.push(body)
      if (body.confirmOffset !== true) {
        return new Response(JSON.stringify({ error: 'Seit dem Anschreiben ist offene Grundmiete bezahlt worden (Meier: Dezember).', offsetChanged: [{ tenancyId: 't1' }] }), { status: 409, headers: { 'content-type': 'application/json' } })
      }
      settlement = { ...settlement, closed: { closedAt: settlement.closed?.closedAt ?? '', sentAt: String(body.sentAt) } }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return before(url, init)
  })
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Als versendet markieren' }, SLOW))
  await sentAtField()
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Versanddatum)' }))
  let dialog = await screen.findByRole('alertdialog', {}, SLOW)
  expect(dialog.textContent).toContain('Seit dem Anschreiben ist offene Grundmiete bezahlt worden')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
  expect(puts).toEqual([{ sentAt: `${YEAR + 1}-03-10` }])
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Versanddatum)' }))
  dialog = await screen.findByRole('alertdialog', {}, SLOW)
  expect(within(dialog).getByRole('heading').textContent).toBe('Offene Miete hat sich geändert')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Nur das Offene aufrechnen' }))
  await waitFor(() => expect(puts).toHaveLength(3), SLOW)
  expect(puts[2]).toEqual({ sentAt: `${YEAR + 1}-03-10`, confirmOffset: true })
})

// #1017: die getrennte Heizkostenabrechnung wie die Betriebskostenabrechnung, je Mieter eine Datei.
test('PDF: getrennte Heizkostenabrechnung, je Mieter eine Datei mit „Heizkosten“ im Namen', async () => {
  settlement.statements = [STATEMENT, SECOND]
  const h = { plantId: 'hp1', plantName: '', deadline: `${YEAR + 1}-04-30`, closed: null,
    period: { key: `${YEAR - 1}-05`, from: `${YEAR - 1}-05-01`, to: `${YEAR}-04-30`, short: false, label: `${YEAR - 1}/${YEAR}` } }
  const base = globalThis.fetch
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    if (path === '/api/heating-settlements') return json([h])
    if (path === `/api/heating-settlement/hp1/${YEAR - 1}-05`) return json({ ...settlement, closed: null, period: h.period, scope: { kind: 'heating', plantId: 'hp1', plantName: '' } })
    if (path === `/api/heating-settlement/hp1/${YEAR - 1}-05/history`) return json([])
    return base(url, init)
  })
  const { calls } = stubPdfBridge()
  show()
  fireEvent.click(await screen.findByRole('button', { name: /^Heizkosten / }, SLOW))
  await screen.findByRole('button', { name: `🔒 Heizkostenabrechnung ${YEAR - 1}/${YEAR} abschließen` }, SLOW)
  await openPrintSettings()
  const drawer = await printDrawer()
  expect(drawer.textContent).toContain('Heizkostenabrechnung drucken oder als PDF speichern')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Alle als PDF speichern …' }))
  await screen.findAllByText('2 Abrechnungen als PDF gespeichert.', undefined, SLOW)
  expect(calls[0]).toEqual({ mode: 'folder', names: [`${YEAR - 1}-${YEAR}_Heizkosten_EG_Meier.pdf`, `${YEAR - 1}-${YEAR}_Heizkosten_OG_Schulz.pdf`] })
  expect(calls[1]?.target).toContain('Meier')
  expect(calls[2]?.target).toContain('Schulz')
})

// Durchsicht #1017, M1: auch hier; verlässt jemand die Seite, während das Fenster schreibt, ist die Datei nicht gespeichert.
test('PDF: Seite verlassen, während geschrieben wird: Schutzregel bis zum Ende, dann ein Fehler statt „gespeichert“', async () => {
  settlement.statements = [STATEMENT, SECOND]
  let release = () => {}
  const { pdf } = stubPdfBridge({ hold: new Promise<void>((resolve) => { release = resolve }) })
  const view = (on: boolean) => <PeriodProvider><PropertyProvider><UIProvider>{on ? <Abrechnung settings={null} units={[]} tenancies={TENANCIES} reload={async () => {}} /> : <p>Andere Seite</p>}</UIProvider></PropertyProvider></PeriodProvider>
  const { rerender } = render(view(true))
  await openPrintSettings()
  fireEvent.click(within(await printDrawer()).getByRole('button', { name: 'Alle als PDF speichern …' }))
  await waitFor(() => expect(pdf.write).toHaveBeenCalledTimes(1), SLOW)
  expect(document.querySelector('.card.statement.print-target')?.hasAttribute('data-pdf-sheet')).toBe(true)
  rerender(view(false))
  expect(document.head.querySelector('style[data-pdf-guard]')).not.toBeNull()
  await act(async () => { release() })
  await screen.findAllByText(`Die Datei „${YEAR}_Betriebskosten_EG_Meier.pdf“ ist unvollständig: Das Blatt wurde beim Speichern geschlossen. Löschen Sie die Datei und speichern Sie noch einmal. Bis dahin keine Abrechnung gespeichert.`, undefined, SLOW)
  expect(pdf.write).toHaveBeenCalledTimes(1)
  expect(document.head.querySelector('style[data-pdf-guard]')).toBeNull()
})

// #699: Versand je Mieter. Ohne Abweichung steht nichts beim Mieter; im Fenster gewählt, geht nur dieser Mieter hinaus.
test('Versand je Mieter (#699): „Noch nicht versendet“ speichern, danach steht es beim Mieter und in der Frist', async () => {
  settlement = { ...settlement, statements: [STATEMENT, { ...STATEMENT, tenancyId: 't2', tenantName: 'Berger', unitName: 'OG' }], closed: { closedAt: `${YEAR + 1}-01-08T09:00:00.000Z`, sentAt: `${YEAR + 1}-01-10` } }
  const before = globalThis.fetch
  const puts: unknown[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    if (init?.method === 'PUT' && path === `/api/settlement/${YEAR}/dispatch/t2`) {
      const body = JSON.parse(String(init.body)) as { ownDate: boolean, sentAt: string | null, delivery: string | null }
      puts.push(body)
      settlement = { ...settlement, closed: { closedAt: `${YEAR + 1}-01-08T09:00:00.000Z`, sentAt: `${YEAR + 1}-01-10`, dispatches: [{ tenancyId: 't2', ...body }] } }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return before(url, init)
  })
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Versand … (Berger, OG)' }, SLOW))
  expect(screen.queryByText(/Noch nicht versendet an/)).toBeNull()
  const drawer = await screen.findByRole('dialog', {}, SLOW)
  expect((within(drawer).getByRole('radio', { name: `Wie die übrigen: am 10.01.${YEAR + 1}` }) as HTMLInputElement).checked).toBe(true)
  fireEvent.click(within(drawer).getByRole('radio', { name: 'Noch nicht versendet' }))
  expect(within(drawer).queryByLabelText(/Wie zugestellt/)).toBeNull()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  expect(await screen.findByText('Gespeichert: Abrechnung an Berger noch nicht versendet.', {}, SLOW)).toBeTruthy()
  expect(puts).toEqual([{ ownDate: true, sentAt: null, delivery: null, ifUnchanged: { ownDate: false, sentAt: null, delivery: null } }])
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('noch nicht versendet')).toBeTruthy()
  expect(screen.getByText(/Noch nicht versendet an Berger\./)).toBeTruthy()
})

// #1016: Ohne Eintrag nur unter „Mehr“, danach als Karte; eine verspätete wird benannt und trotzdem gespeichert.
test('Einwendung (#1016): unter „Mehr“ eintragen, verspätet mit Hinweis, danach steht die Karte', async () => {
  settlement = { ...settlement, statements: [STATEMENT], closed: { closedAt: `${YEAR - 1}-01-08T09:00:00.000Z`, sentAt: `${YEAR - 1}-01-10` } }
  const version = { sentAt: `${YEAR - 1}-01-10`, deadline: `${YEAR}-01-31`, lastDay: `${YEAR}-01-31`, earlier: false }
  const tenant = { tenancyId: STATEMENT.tenancyId, tenantName: STATEMENT.tenantName }
  let list: SettlementObjections = { objections: [], tenants: [{ ...tenant, versions: [version] }] }
  const before = globalThis.fetch
  const posts: unknown[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if ((url.split('?')[0] ?? url) !== `/api/settlement/${YEAR}/objections`) return before(url, init)
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { receivedOn: string, status: 'open' | 'done', note: string | null }
      posts.push(body)
      list = { ...list, objections: [{ ...tenant, ...version, id: 'o1', receivedOn: body.receivedOn, status: body.status, note: body.note }] }
    }
    return new Response(JSON.stringify(list), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Mehr' }, SLOW))
  expect(screen.queryByRole('heading', { name: 'Einwendungen' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Einwendung eintragen' }))
  const drawer = await screen.findByRole('dialog', {}, SLOW)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Eintragen' }))
  expect((await within(drawer).findAllByText(/Tragen Sie den Tag ein/)).length).toBeGreaterThan(0)
  expect(posts).toEqual([])
  fireEvent.change(within(drawer).getByLabelText(/Eingegangen am/), { target: { value: `${YEAR}-02-01` } })
  expect(within(drawer).getByText(/Vermutlich verspätet.*Satz 6/)).toBeTruthy()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Eintragen' }))
  expect(await screen.findByRole('heading', { name: 'Einwendungen' }, SLOW)).toBeTruthy()
  expect(posts).toEqual([{ tenancyId: STATEMENT.tenancyId, receivedOn: `${YEAR}-02-01`, status: 'open', note: null }])
  expect(screen.getByText('vermutlich verspätet')).toBeTruthy()
})
