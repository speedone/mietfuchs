// @vitest-environment jsdom
// Kosten-Seite mit Vorjahr (#141): der gemerkte Schlüssel im Formular und „Aus dem Vorjahr
// übernehmen“. Geprüft wird, was gespeichert wird, und dass die Auswahl den gespeicherten Wert zeigt.
import { calendarPeriod } from '../../../shared/period.ts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { CostItem, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Kosten from './Kosten'
// Die Auswahl der Seitenleiste (App.tsx): Die Seite selbst wählt das Jahr nicht mehr (#346 Schritt 8).
import { PeriodSelect } from '../components/PeriodSelect'

const UNITS: Unit[] = [
  { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true },
  { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true },
]
// Die Seite öffnet im Vorjahr des Kalenderjahres (year.tsx); dessen Vorjahr ist das Vorjahr hier.
const YEAR = new Date().getFullYear() - 1
const PREV = YEAR - 1
const ITEMS: CostItem[] = [
  { id: 'a', propertyId: 'objekt-1', period: calendarPeriod(PREV), category: 'Müllabfuhr', description: `Müllabfuhr ${PREV}`, vendor: 'Stadtwerke', amountCents: 36000, key: 'units', participantUnitIds: ['u1'], invoiceFile: 'muell.pdf', note: 'Gebührenbescheid kommt im Februar' },
  { id: 'b', propertyId: 'objekt-1', period: calendarPeriod(PREV), category: 'Hauswart', description: 'Hauswart laut Hausgeldabrechnung', amountCents: 48000, key: 'external', externalBasis: { measure: 'mea', total: 1000, totalCents: 4800000 } },
  // Durchsicht: schon im Jahr erfasst, vereinbarte Anteile, Direktzuordnung
  { id: 'c', propertyId: 'objekt-1', period: calendarPeriod(PREV), category: 'Grundsteuer', description: `Grundsteuer ${PREV}`, amountCents: 60000, key: 'area' },
  { id: 'c2', propertyId: 'objekt-1', period: calendarPeriod(YEAR), category: 'Grundsteuer', description: `Grundsteuer ${YEAR}`, amountCents: 61000, key: 'area' },
  { id: 'd', propertyId: 'objekt-1', period: calendarPeriod(PREV), category: 'Gartenpflege', description: 'Garten', amountCents: 30000, key: 'custom', customShares: { u1: 30, u2: 50 } },
  { id: 'e', propertyId: 'objekt-1', period: calendarPeriod(PREV), category: 'Schornsteinfeger', description: 'Kamin', amountCents: 9000, key: 'direct', directUnitId: 'u2' },
  // #163: nicht umlagefähig, für die Steuer der Wohnung OG zugeordnet
  { id: 'f', propertyId: 'objekt-1', period: calendarPeriod(PREV), category: 'Nicht umlagefähig', description: 'Therme OG', amountCents: 25000, key: 'direct', directUnitId: 'u2' },
]

let sent: { url: string; method: string; body: Record<string, unknown> }[]

beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method !== 'GET') {
      sent.push({ url, method, body: JSON.parse(String(init?.body ?? '{}')) })
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/costItems': ITEMS,
    }
    return new Response(JSON.stringify(responses[url.split('?')[0] ?? url] ?? []), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const renderPage = async (tenancies: Tenancy[] = []) => {
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <PeriodSelect />
          <Kosten units={UNITS} settings={null} tenancies={tenancies} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  // Großzügig gewartet: Unter Last (volle Testläufe parallel) kommen Objekt und Kosten später.
  await waitFor(() => expect(screen.getByRole('button', { name: new RegExp(`Aus ${PREV} übernehmen`) })).toBeTruthy(), { timeout: 5000 })
  // #991, ein Ort je Aktion: das Übernehmen legt Positionen an und steht oben rechts hinter „+ Kostenposition anlegen“
  expect([...document.querySelectorAll('.page-head-actions button')].map((b) => b.textContent)).toEqual(['+ Kostenposition anlegen', `Aus ${PREV} übernehmen …`, 'Kosten einlesen'])
}
const select = (label: RegExp) => screen.getByLabelText(label) as HTMLSelectElement

test('neue Position: der Schlüssel des Vorjahres ist gewählt, angezeigt und gespeichert', async () => {
  await renderPage()
  fireEvent.click(screen.getByRole('button', { name: /Kostenposition anlegen/i }))
  fireEvent.change(select(/Kostenart/i), { target: { value: 'Müllabfuhr' } })
  expect(select(/Umlageschlüssel/i).value).toBe('units')
  // Nur EG ist angehakt, wie im Vorjahr.
  expect((screen.getByLabelText(/^EG$/) as HTMLInputElement).checked).toBe(true)
  expect((screen.getByLabelText(/^OG$/) as HTMLInputElement).checked).toBe(false)
  fireEvent.change(screen.getByLabelText(/Beschreibung/i), { target: { value: `Müllabfuhr ${YEAR}` } })
  fireEvent.change(screen.getByLabelText(/^Betrag/i), { target: { value: '380,00' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ key: 'units', participantUnitIds: ['u1'], amountCents: 38000 })
})

test('anderer Schlüssel als im Vorjahr: Hinweis im Formular', async () => {
  await renderPage()
  fireEvent.click(screen.getByRole('button', { name: /Kostenposition anlegen/i }))
  fireEvent.change(select(/Kostenart/i), { target: { value: 'Müllabfuhr' } })
  expect(screen.queryByText(/nicht einseitig/)).toBeNull()
  fireEvent.change(select(/Umlageschlüssel/i), { target: { value: 'area' } })
  expect(screen.getByText(new RegExp(`${PREV} wurde „Müllabfuhr“ nach Wohneinheiten verteilt`))).toBeTruthy()
})

test('Aus dem Vorjahr übernehmen: nur mit Betrag, ohne Beleg, mit Schlüssel und neuer Jahreszahl', async () => {
  await renderPage()
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`Aus ${PREV} übernehmen`) }))
  const anlegen = () => screen.getByRole('button', { name: new RegExp(`für ${YEAR} anlegen`) }) as HTMLButtonElement
  // Nichts ist vorab angehakt.
  expect(anlegen().disabled).toBe(true)
  fireEvent.change(screen.getByLabelText(`Betrag ${YEAR} für Müllabfuhr ${YEAR}`), { target: { value: '380,00' } })
  // Die Hausgeld-Zeile anhaken ohne Betrag: wird genannt und nichts angelegt.
  fireEvent.click(screen.getByLabelText('Hauswart laut Hausgeldabrechnung übernehmen'))
  expect(screen.getByText('Betrag fehlt')).toBeTruthy()
  fireEvent.click(anlegen())
  await waitFor(() => expect(screen.getByText(/Nicht übernommen: „Hauswart laut Hausgeldabrechnung“: Betrag fehlt/)).toBeTruthy())
  expect(sent).toHaveLength(0)
  // Betrag und Kosten der Gemeinschaft nachtragen, dann beide anlegen.
  fireEvent.change(screen.getByLabelText(`Betrag ${YEAR} für Hauswart laut Hausgeldabrechnung`), { target: { value: '500,00' } })
  fireEvent.change(screen.getByLabelText(`Kosten der Gemeinschaft ${YEAR} für Hauswart laut Hausgeldabrechnung`), { target: { value: '50.000,00' } })
  fireEvent.click(anlegen())
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[0]?.body).toMatchObject({
    period: calendarPeriod(YEAR), category: 'Müllabfuhr', description: `Müllabfuhr ${YEAR}`, vendor: 'Stadtwerke', amountCents: 38000,
    key: 'units', participantUnitIds: ['u1'], invoiceFile: null,
  })
  expect(sent[1]?.body).toMatchObject({ key: 'external', amountCents: 50000, externalBasis: { measure: 'mea', total: 1000, totalCents: 5000000 } })
  expect(sent.every((s) => s.url === '/api/costItems?property=objekt-1')).toBe(true)
})

// ---------- Durchsicht ----------

const openCarry = async () => {
  await renderPage()
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`Aus ${PREV} übernehmen`) }))
}
const anlegenButton = () => screen.getByRole('button', { name: new RegExp(`für ${YEAR} anlegen`) }) as HTMLButtonElement

test('Durchsicht (1): ein Doppelklick legt nur einmal an', async () => {
  await openCarry()
  fireEvent.change(screen.getByLabelText(`Betrag ${YEAR} für Müllabfuhr ${YEAR}`), { target: { value: '380,00' } })
  fireEvent.click(anlegenButton())
  fireEvent.click(anlegenButton())
  await waitFor(() => expect(screen.queryByLabelText(`Betrag ${YEAR} für Müllabfuhr ${YEAR}`)).toBeNull())
  expect(sent).toHaveLength(1)
})

test('Durchsicht (1): über das Formular angelegt, dann der Knopf: nur einmal', async () => {
  await openCarry()
  fireEvent.change(screen.getByLabelText(`Betrag ${YEAR} für Müllabfuhr ${YEAR}`), { target: { value: '380,00' } })
  fireEvent.click(screen.getAllByRole('button', { name: 'Im Formular öffnen' })[0] as HTMLElement)
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  await waitFor(() => expect(sent).toHaveLength(1))
  // Die Zeile ist aus der Liste verschwunden; der Knopf legt nichts mehr an.
  await waitFor(() => expect(screen.queryByLabelText(`Betrag ${YEAR} für Müllabfuhr ${YEAR}`)).toBeNull())
  expect(anlegenButton().disabled).toBe(true)
  fireEvent.click(anlegenButton())
  await new Promise((r) => setTimeout(r, 50))
  expect(sent).toHaveLength(1)
})

test('Durchsicht (1): schon erfasst wird nicht angehakt, und angehakt wird vor dem Anlegen gefragt', async () => {
  await openCarry()
  fireEvent.change(screen.getByLabelText(`Betrag ${YEAR} für Grundsteuer ${YEAR}`), { target: { value: '620,00' } })
  const box = screen.getByLabelText(`Grundsteuer ${YEAR} übernehmen`) as HTMLInputElement
  expect(box.checked).toBe(false)
  fireEvent.click(box)
  fireEvent.click(anlegenButton())
  await waitFor(() => expect(within(screen.getByRole('alertdialog')).getAllByText(/schon erfasst/i).length).toBeGreaterThan(0))
  fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
  await new Promise((r) => setTimeout(r, 50))
  expect(sent).toHaveLength(0)
  fireEvent.click(anlegenButton())
  fireEvent.click(await waitFor(() => screen.getByRole('button', { name: 'Trotzdem anlegen' })))
  await waitFor(() => expect(sent).toHaveLength(1))
})

test('Durchsicht (5): vereinbarte Anteile mit Summe, Direktzuordnung mit Wohnung', async () => {
  await openCarry()
  expect(screen.getByText('EG: 30 % · OG: 50 % (zusammen 80 %)')).toBeTruthy()
  expect(screen.getByText('direkt OG')).toBeTruthy()
})

test('Durchsicht (3): ein Jahreswechsel mit Eingaben in der Liste fragt nach', async () => {
  await openCarry()
  fireEvent.change(screen.getByLabelText(`Betrag ${YEAR} für Müllabfuhr ${YEAR}`), { target: { value: '380,00' } })
  fireEvent.change(select(/Abrechnungsjahr/i), { target: { value: String(PREV) } })
  fireEvent.click(await waitFor(() => screen.getByRole('button', { name: 'Abbrechen' })))
  await new Promise((r) => setTimeout(r, 50))
  expect(select(/Abrechnungsjahr/i).value).toBe(String(YEAR))
  expect((screen.getByLabelText(`Betrag ${YEAR} für Müllabfuhr ${YEAR}`) as HTMLInputElement).value).toBe('380,00')
  fireEvent.change(select(/Abrechnungsjahr/i), { target: { value: String(PREV) } })
  fireEvent.click(await waitFor(() => screen.getByRole('button', { name: 'Jahr wechseln' })))
  await waitFor(() => expect(select(/Abrechnungsjahr/i).value).toBe(String(PREV)))
})

test('Handy: der Betrag steht gleich hinter der Kostenart, nicht erst nach dem Schlüssel', async () => {
  await openCarry()
  // Bei 360 px ist die Tabelle breiter als der Bildschirm (Table.tsx scrollt nur sie). Der Betrag
  // ist das Feld, das man ausfüllen muss; er gehört deshalb in den ersten sichtbaren Bereich.
  const table = screen.getByRole('heading', { name: new RegExp(`aus ${PREV} für ${YEAR} übernehmen`) }).closest('.card')?.querySelector('table')
  if (!table) return expect.fail('Tabelle der Übernahme nicht gefunden')
  const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent?.trim())
  expect(heads.slice(0, 4)).toEqual(['Übernehmen', 'Kostenart', `Betrag ${YEAR} €`, '§35a-Lohn €'])
  // Die Zellen folgen den Köpfen: das Betragsfeld steht in der dritten Spalte jeder Zeile.
  const row = within(table).getByLabelText(`Betrag ${YEAR} für Müllabfuhr ${YEAR}`).closest('tr')
  const cells = [...(row?.children ?? [])]
  expect(cells.findIndex((td) => td.querySelector(`[aria-label="Betrag ${YEAR} für Müllabfuhr ${YEAR}"]`))).toBe(2)
  expect(cells.findIndex((td) => td.querySelector(`[aria-label="§35a-Lohn ${YEAR} für Müllabfuhr ${YEAR}"]`))).toBe(3)
})

test('Nicht umlagefähig mit Einheit für die Steuer: die Übernahme nennt die Einheit beim Namen (#163)', async () => {
  await openCarry()
  const row = screen.getByLabelText(`Betrag ${YEAR} für Therme OG`).closest('tr')
  if (!row) return expect.fail('Zeile der Übernahme nicht gefunden')
  expect(within(row as HTMLElement).getByText('trägt der Vermieter · betrifft OG')).toBeTruthy()
})

test('Mieterwechsel (#258): die Zeile fragt nach dem neuen Mieter, die Antwort „Nein“ kommt in den Rumpf', async () => {
  ITEMS.push({ id: 'g', propertyId: 'objekt-1', period: calendarPeriod(PREV), category: 'Grundsteuer', description: 'Steuer Sonderfall', amountCents: 1000, key: 'area', notAgreedTenancyIds: ['t1'] })
  try {
    await renderPage([
      { id: 't1', unitId: 'u1', tenantName: 'Max Muster', start: `${PREV - 5}-01-01`, end: `${PREV}-12-31` },
      { id: 't1b', unitId: 'u1', tenantName: 'Lea Schneider', start: `${YEAR}-01-01`, end: null },
    ] as Tenancy[])
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`Aus ${PREV} übernehmen`) }))
    expect(screen.getByText('Neuer Mieter in EG (Lea Schneider): Trägt sie diese Kosten laut Vertrag?')).toBeTruthy()
    const group = screen.getByRole('group', { name: 'Neuer Mieter in EG (Lea Schneider)' })
    fireEvent.click(within(group).getByLabelText('Nein'))
    fireEvent.change(screen.getByLabelText(`Betrag ${YEAR} für Steuer Sonderfall`), { target: { value: '10,00' } })
    fireEvent.click(anlegenButton())
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]?.body).toMatchObject({ notAgreedTenancyIds: ['t1b'] })
  } finally {
    ITEMS.pop()
  }
})

test('Mieterwechsel (#258): Sonstige fragt nach „im Vertrag ausdrücklich genannt“, Ja kommt in namedTenancyIds', async () => {
  ITEMS.push({ id: 'h', propertyId: 'objekt-1', period: calendarPeriod(PREV), category: 'Sonstige Betriebskosten', description: 'Dachrinne', amountCents: 1000, key: 'area', namedTenancyIds: ['t1'] })
  try {
    await renderPage([
      { id: 't1', unitId: 'u1', tenantName: 'Max Muster', start: `${PREV - 5}-01-01`, end: `${YEAR}-06-30` },
      { id: 't1b', unitId: 'u1', tenantName: 'Lea Schneider', start: `${YEAR}-07-01`, end: null },
    ] as Tenancy[])
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`Aus ${PREV} übernehmen`) }))
    expect(screen.getByText('Neuer Mieter in EG (Lea Schneider): im Vertrag ausdrücklich genannt?')).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: 'Neuer Mieter in EG (Lea Schneider)' })).getByLabelText('Ja'))
    fireEvent.change(screen.getByLabelText(`Betrag ${YEAR} für Dachrinne`), { target: { value: '10,00' } })
    fireEvent.click(anlegenButton())
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]?.body).toMatchObject({ namedTenancyIds: expect.arrayContaining(['t1', 't1b']) })
  } finally {
    ITEMS.pop()
  }
})

test('Mieterwechsel (#258): die Zeile der Übernahme nennt nur, wer übernommen wird, nicht den ausgezogenen Mieter', async () => {
  ITEMS.push({ id: 'g2', propertyId: 'objekt-1', period: calendarPeriod(PREV), category: 'Grundsteuer', description: 'Steuer Auszug', amountCents: 1000, key: 'area', notAgreedTenancyIds: ['t1', 't2'] })
  try {
    await renderPage([
      { id: 't1', unitId: 'u1', tenantName: 'Max Muster', start: `${PREV - 5}-01-01`, end: `${PREV}-12-31` },
      { id: 't2', unitId: 'u2', tenantName: 'Otto Oben', start: `${PREV - 5}-01-01`, end: null },
    ] as Tenancy[])
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`Aus ${PREV} übernehmen`) }))
    const row = screen.getByLabelText(`Betrag ${YEAR} für Steuer Auszug`).closest('tr')
    if (!row) return expect.fail('Zeile der Übernahme nicht gefunden')
    expect(within(row as HTMLElement).getByText('trägt nicht: Otto Oben (Vertrag)')).toBeTruthy()
    expect(within(row as HTMLElement).queryByText(/Max Muster/)).toBeNull()
  } finally {
    ITEMS.pop()
  }
})

// Notiz an der Kostenposition (#703): In der Liste der Übernahme steht sie zum Lesen da, und sie kommt mit.
test('#703: Aus dem Vorjahr übernehmen zeigt die Notiz der Vorlage und nimmt sie mit', async () => {
  await openCarry()
  const cell = screen.getByLabelText(`Betrag ${YEAR} für Müllabfuhr ${YEAR}`).closest('tr') as HTMLElement
  expect(within(cell).getByText('Notiz', { selector: 'summary' })).toBeTruthy()
  expect(within(cell).getByText('Gebührenbescheid kommt im Februar')).toBeTruthy()
  fireEvent.change(screen.getByLabelText(`Betrag ${YEAR} für Müllabfuhr ${YEAR}`), { target: { value: '380,00' } })
  fireEvent.click(anlegenButton())
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ description: `Müllabfuhr ${YEAR}`, note: 'Gebührenbescheid kommt im Februar' })
})

// #1004: Eine Kostenart, die nur im Vorjahr steht, führt aus dem Vergleich und dem Cockpit in „Aus … übernehmen“ mit dem
// Fokus auf ihrem Betrag; vorher öffnete der Weg nur die Positionen.
test('Sprung „carryOver“: öffnet die Liste zum Übernehmen und setzt den Fokus auf den Betrag der Kostenart', async () => {
  const done = vi.fn()
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <PeriodSelect />
      <Kosten units={UNITS} settings={null} focus={{ kind: 'carryOver', category: 'Schornsteinfeger' }} onFocusDone={done} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  const amount = await screen.findByLabelText(`Betrag ${YEAR} für Kamin`, undefined, { timeout: 5000 })
  await waitFor(() => expect(document.activeElement).toBe(amount))
  expect(done).toHaveBeenCalled()
})

// Durchsicht #1004, Befund 1: Die Zeilen zum Übernehmen hängen an den Heizanlagen (eigene Heizperiode). Kam der Sprung
// vor ihnen, entstand die Liste ohne Anlage und blieb so.
test('Sprung „carryOver“ wartet auf die Heizanlagen, bevor er die Liste baut', async () => {
  const inner = globalThis.fetch
  let release: () => void = () => {}
  const held = new Promise<void>((r) => { release = r })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.split('?')[0] === '/api/heating-plants') await held
    return inner(url, init)
  })
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <PeriodSelect />
      <Kosten units={UNITS} settings={null} focus={{ kind: 'carryOver', category: 'Schornsteinfeger' }} onFocusDone={() => {}} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  await screen.findByRole('button', { name: `Aus ${PREV} übernehmen …` }, { timeout: 5000 })
  expect(screen.queryByLabelText(`Betrag ${YEAR} für Kamin`)).toBeNull()
  release()
  const amount = await screen.findByLabelText(`Betrag ${YEAR} für Kamin`, undefined, { timeout: 5000 })
  await waitFor(() => expect(document.activeElement).toBe(amount))
})

// Durchsicht #1004, Befund 3: Hat die Kostenart keine Zeile in der Liste, ging der Fokus verloren
test('Sprung „carryOver“ ohne Zeile der Kostenart: Fokus auf der Überschrift der Liste', async () => {
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <PeriodSelect />
      <Kosten units={UNITS} settings={null} focus={{ kind: 'carryOver', category: 'Aufzug' }} onFocusDone={() => {}} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  const head = await screen.findByText(`Positionen aus ${PREV} für ${YEAR} übernehmen`, undefined, { timeout: 5000 })
  await waitFor(() => expect(document.activeElement).toBe(head))
})

test('Zuordnung zur Finanzierung (#1148): die Vorlage geht mit, und wo sie nicht mitgehen konnte, fragt das Fenster', async () => {
  const label = (id: string) => ({ costItemId: id, decision: 'interest', loanId: 'l1' })
  const inner = fetch
  let created = 0
  const added: CostItem[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0]
    const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } })
    if (path === '/api/costItems' && init?.method === 'POST') {
      await inner(url, init)
      const item = { ...(JSON.parse(String(init.body)) as CostItem), id: `neu${++created}`, propertyId: 'objekt-1' }
      added.push(item)
      return json(item)
    }
    if (path === '/api/costItems') return json([...ITEMS, ...added])
    // Der Server hat nur die erste mitgenommen
    if (path === '/api/item-financing') return json([label('a'), label('f'), ...(created > 0 ? [label('neu1')] : [])])
    return inner(url, init)
  })
  await openCarry()
  fireEvent.change(screen.getByLabelText(`Betrag ${YEAR} für Müllabfuhr ${YEAR}`), { target: { value: '380,00' } })
  fireEvent.change(screen.getByLabelText(`Betrag ${YEAR} für Therme OG`), { target: { value: '250,00' } })
  fireEvent.click(anlegenButton())
  const drawer = await screen.findByRole('dialog', { name: 'Zur Finanzierung zuordnen' }, { timeout: 5000 })
  expect(sent.map((x) => x.body.financingFrom)).toEqual(['a', 'f'])
  await waitFor(() => expect(drawer.textContent).toContain('Im Vorjahr war diese Position einem Darlehen zugeordnet.'))
  expect(drawer.textContent).toContain('Therme OG')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Zur Finanzierung zuordnen' })).toBeNull())
})
