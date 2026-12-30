// @vitest-environment jsdom
// Das Seitenfenster „Ratenvereinbarung“ (#988): Liste mit Stand je Rate, Anlegen mit Vorschlag gleicher Raten, Meldungen
// am Feld, Verfallklausel nie vorgewählt, Bearbeiten und Löschen im Fenster mit Rückfrage.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import InstallmentDrawer from './InstallmentDrawer'
import { UIProvider } from './feedback'
import type { InstallmentOptions, InstallmentPlanView } from '../types'
import { fixedToday } from '../testing/fixedToday'

// Die Testdaten nennen feste Jahre (#1257).
fixedToday('2026-12-05')

const TENANCY = { id: 't', tenantName: 'Erika Mustermann' }
const OPTIONS: InstallmentOptions = {
  settlements: [{ designation: 'nk:2025', label: 'Betriebskostenabrechnung 2025', openCents: 30000 }],
  months: [{ month: '2026-10', cents: 80000 }, { month: '2026-11', cents: 80000 }],
  claims: [],
}
const PLAN: InstallmentPlanView = {
  id: 'p1', tenancyId: 't', subject: 'settlement', designation: 'nk:2025', agreedOn: '2026-11-15', createdOn: '2026-11-15', totalCents: 30000, acceleration: false,
  rates: [
    { dueOn: '2026-12-01', cents: 15000, paidCents: 15000, state: 'paid' },
    { dueOn: '2027-01-01', cents: 15000, paidCents: 0, state: 'open' },
  ],
  tenantName: 'Erika Mustermann', unitName: 'EG links', label: 'Nachzahlung aus der Betriebskostenabrechnung 2025',
  paidCents: 15000, openCents: 15000, overdueCents: 0,
}

let sent: { url: string; method: string; body: Record<string, unknown> }[]
let plans: InstallmentPlanView[]
let options: InstallmentOptions
let reply: { status: number; body: unknown }
// #1094: Vorschläge je Rate auf Anfrage; `proposalGate` hält die Antwort zurück, bis der Test sie freigibt
let proposals: Record<string, unknown>
let proposalUrls: string[]
let proposalGate: Promise<void>
beforeEach(() => {
  sent = []
  proposals = {}
  proposalUrls = []
  proposalGate = Promise.resolve()
  plans = []
  options = OPTIONS
  reply = { status: 201, body: { ok: true } }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const u = String(url)
    const method = init?.method ?? 'GET'
    if (u.startsWith('/api/letter-design')) return json({})
    if (method === 'GET' && u.startsWith('/api/installment-plans/options')) return json(options)
    const proposal = /^\/api\/installment-plans\/([^/]+)\/rates\/(\d+)\/proposal/.exec(u)
    if (method === 'GET' && proposal) {
      proposalUrls.push(u)
      await proposalGate
      return json(proposals[`${proposal[1]}:${proposal[2]}`] ?? { error: 'unbekannt' }, proposals[`${proposal[1]}:${proposal[2]}`] ? 200 : 404)
    }
    if (method === 'GET' && u.startsWith('/api/installment-plans')) return json(plans)
    sent.push({ url: u, method, body: JSON.parse(String(init?.body ?? '{}')) })
    return json(reply.body, reply.status)
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const nb = (s: string | null | undefined) => (s ?? '').replace(/\u00a0/g, ' ')

async function open() {
  const onChanged = vi.fn()
  render(<UIProvider><InstallmentDrawer tenancy={TENANCY} onChanged={onChanged} onClose={vi.fn()} /></UIProvider>)
  const drawer = screen.getByRole('dialog', { name: 'Ratenvereinbarung: Erika Mustermann' })
  await within(drawer).findByRole('button', { name: '+ Ratenvereinbarung anlegen' })
  return { drawer, onChanged }
}

test('legt eine Vereinbarung über die Nachzahlung mit drei gleichen Raten an, ohne Verfallklausel', async () => {
  const { onChanged } = await open()
  fireEvent.click(screen.getByRole('button', { name: '+ Ratenvereinbarung anlegen' }))
  const form = screen.getByRole('dialog', { name: 'Neue Ratenvereinbarung: Erika Mustermann' })
  expect((within(form).getByLabelText(/^Betrag €/) as HTMLInputElement).value).toBe('300,00')
  const clause = within(form).getByRole('checkbox', { name: 'Verfallklausel in den Ausdruck aufnehmen' }) as HTMLInputElement
  expect(clause.checked).toBe(false)
  fireEvent.change(within(form).getByLabelText('Anzahl der Raten'), { target: { value: '3' } })
  fireEvent.change(within(form).getByLabelText('Erste Rate fällig am'), { target: { value: '2027-01-01' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Raten vorschlagen' }))
  expect((within(form).getByLabelText('3. Rate €') as HTMLInputElement).value).toBe('100,00')
  expect(nb(within(form).getByText(/Die Raten ergeben/).textContent)).toBe('Die Raten ergeben 300,00 €, wie vereinbart.')
  plans = [PLAN]
  fireEvent.click(within(form).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.method).toBe('POST')
  expect(sent[0]?.url).toBe('/api/installment-plans')
  expect(sent[0]?.body).toMatchObject({ tenancyId: 't', subject: 'settlement', designation: 'nk:2025', acceleration: false })
  expect((sent[0]?.body.rates as unknown[]).length).toBe(3)
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
  await screen.findByRole('dialog', { name: 'Ratenvereinbarung: Erika Mustermann' })
})

test('Raten, die nicht aufgehen, melden sich am Feld und gehen nicht hinaus', async () => {
  await open()
  fireEvent.click(screen.getByRole('button', { name: '+ Ratenvereinbarung anlegen' }))
  const form = screen.getByRole('dialog', { name: 'Neue Ratenvereinbarung: Erika Mustermann' })
  fireEvent.change(within(form).getByLabelText('Anzahl der Raten'), { target: { value: '2' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Raten vorschlagen' }))
  fireEvent.change(within(form).getByLabelText('2. Rate €'), { target: { value: '100,00' } })
  expect(nb(within(form).getByText(/Die Raten ergeben/).textContent)).toContain('Es fehlen 50,00 €')
  fireEvent.click(within(form).getByRole('button', { name: 'Anlegen' }))
  await within(form).findAllByText(/fehlen|ergeben/)
  expect(sent).toHaveLength(0)
})

test('Mietrückstand: alle Monate vorgewählt, abgewählte gehen nicht mit', async () => {
  options = { settlements: [], months: OPTIONS.months, claims: [] }
  await open()
  fireEvent.click(screen.getByRole('button', { name: '+ Ratenvereinbarung anlegen' }))
  const form = screen.getByRole('dialog', { name: 'Neue Ratenvereinbarung: Erika Mustermann' })
  const boxes = within(form).getAllByRole('checkbox').filter((b) => /offen/.test(b.parentElement?.textContent ?? '')) as HTMLInputElement[]
  expect(boxes.map((b) => b.checked)).toEqual([true, true])
  fireEvent.click(boxes[0] as HTMLInputElement)
  fireEvent.change(within(form).getByLabelText('Anzahl der Raten'), { target: { value: '2' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Raten vorschlagen' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ subject: 'arrears', months: [{ month: '2026-11', cents: 80000 }] })
})

test('zeigt den Stand je Rate; Bearbeiten speichert über PUT, Löschen fragt vorher', async () => {
  plans = [PLAN]
  await open()
  const list = screen.getByRole('dialog', { name: 'Ratenvereinbarung: Erika Mustermann' })
  const rows = within(list).getAllByRole('row').slice(1).map((r) => nb(r.textContent))
  expect(rows[0]).toContain('bezahlt')
  expect(rows[1]).toContain('offen')
  fireEvent.click(within(list).getByRole('button', { name: /✎ Bearbeiten/ }))
  const form = await screen.findByRole('dialog', { name: 'Ratenvereinbarung bearbeiten: Erika Mustermann' })
  fireEvent.click(within(form).getByRole('checkbox', { name: 'Verfallklausel in den Ausdruck aufnehmen' }))
  reply = { status: 200, body: { ok: true } }
  fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toMatchObject({ method: 'PUT', url: '/api/installment-plans/p1', body: { acceleration: true, agreedOn: '2026-11-15' } })

  const again = await screen.findByRole('dialog', { name: 'Ratenvereinbarung: Erika Mustermann' })
  fireEvent.click(within(again).getByRole('button', { name: /✎ Bearbeiten/ }))
  const edit = await screen.findByRole('dialog', { name: 'Ratenvereinbarung bearbeiten: Erika Mustermann' })
  fireEvent.click(within(edit).getByRole('button', { name: 'Löschen …' }))
  const ask = await screen.findByRole('alertdialog', { name: 'Ratenvereinbarung löschen?' })
  fireEvent.click(within(ask).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[1]).toMatchObject({ method: 'DELETE', url: '/api/installment-plans/p1' })
})

test('ohne offene Nachzahlung und ohne Rückstand kein Knopf zum Anlegen, sondern ein Satz', async () => {
  options = { settlements: [], months: [], claims: [] }
  render(<UIProvider><InstallmentDrawer tenancy={TENANCY} onClose={vi.fn()} /></UIProvider>)
  await screen.findByText(/noch keine Ratenvereinbarung angelegt/)
  expect(screen.queryByRole('button', { name: '+ Ratenvereinbarung anlegen' })).toBeNull()
})

test('Pflicht sind die Felder, deren Fehlen die Prüfung meldet: Tag und Betrag jeder Rate', async () => {
  await open()
  fireEvent.click(screen.getByRole('button', { name: '+ Ratenvereinbarung anlegen' }))
  const form = screen.getByRole('dialog', { name: 'Neue Ratenvereinbarung: Erika Mustermann' })
  fireEvent.change(within(form).getByLabelText('Anzahl der Raten'), { target: { value: '2' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Raten vorschlagen' }))
  for (const label of [/^1\. Rate fällig am/, /^1\. Rate €/, /^2\. Rate fällig am/, /^2\. Rate €/, /^Vereinbart am/]) {
    expect((within(form).getByLabelText(label) as HTMLInputElement).required).toBe(true)
  }
  expect((within(form).getByLabelText('Anzahl der Raten') as HTMLInputElement).required).toBe(false)
  // Der Betrag ist der ganze offene Rest: nur zu lesen, also auch keine Pflichtangabe (#1036)
  const amount = within(form).getByLabelText(/^Betrag €/) as HTMLInputElement
  expect([amount.readOnly, amount.required]).toEqual([true, false])
})

test('vereinbart mehr als noch offen: das Fenster sagt es und meldet nicht „Alles bezahlt“ (Durchsicht S1)', async () => {
  plans = [{ ...PLAN, paidCents: 0, openCents: 0, overdueCents: 0, capped: true, rates: PLAN.rates.map((r) => ({ ...r, paidCents: r.cents, state: 'paid' as const })) }]
  const { drawer } = await open()
  const notice = await within(drawer).findByText('Der vereinbarte Betrag ist höher als der noch offene; prüfen Sie die Vereinbarung.')
  expect(notice).toBeTruthy()
  expect(within(drawer).queryByText(/Alles bezahlt/)).toBeNull()
})

test('nicht Gezahltes, das sich anders erledigt hat, steht getrennt unter dem Gezahlten, mit Grund (#1289)', async () => {
  const [first, ...rest] = PLAN.rates
  if (!first) throw new Error('ohne Rate')
  plans = [{ ...PLAN, subject: 'arrears', designation: undefined, months: [{ month: '2025-11', cents: PLAN.totalCents }], paidCents: 1500, explainedCents: 0, viaStatementCents: 1500, openCents: PLAN.totalCents - 1500, overdueCents: 0, capped: true,
    rates: [{ ...first, paidCents: 1500, state: 'partial' as const }, ...rest.map((r) => ({ ...r, paidCents: 0, state: 'open' as const }))] }]
  const { drawer } = await open()
  expect((await within(drawer).findByText(/anders erledigt:15,00/)).closest('td')?.textContent).toMatch(/^0,00\s€anders erledigt:15,00\s€$/)
  expect(within(drawer).getByText('teilweise erledigt')).toBeTruthy()
  expect(within(drawer).getByText(/nur noch über die Abrechnung verlangen/)).toBeTruthy()
})

test('daneben Offenes: das Fenster nennt den zurückgegebenen Betrag, die Raten bleiben bezahlt (#1552)', async () => {
  plans = [{ ...PLAN, subject: 'arrears', designation: undefined, months: [{ month: '2025-11', cents: PLAN.totalCents }], paidCents: PLAN.totalCents, explainedCents: PLAN.totalCents, openCents: 0, overdueCents: 0, outsideCents: 50000,
    rates: PLAN.rates.map((r) => ({ ...r, paidCents: r.cents, state: 'paid' as const })) }]
  const { drawer } = await open()
  expect(await within(drawer).findByText(/außerdem 500,00\s€ offen, etwa nach einer Rücklastschrift/)).toBeTruthy()
  expect(within(drawer).getByText('Nicht in den Raten enthalten')).toBeTruthy()
  expect(within(drawer).getByText(/Alles bezahlt/)).toBeTruthy()
})

test('nicht mehr geführte Monate: das Fenster sagt, was damit ist, ohne „bezahlt“ und ohne „Zahlung erfassen“ (#1185)', async () => {
  plans = [{
    ...PLAN, subject: 'arrears', designation: undefined, months: [{ month: '2019-10', cents: PLAN.totalCents }], paidCents: 0, openCents: 0, overdueCents: 0, untracked: [{ reason: 'elsewhere', from: '2019-10', cents: PLAN.totalCents }],
    rates: PLAN.rates.map((r) => ({ ...r, dueOn: '2020-01-02', paidCents: 0, untrackedCents: r.cents, state: 'untracked' as const })),
  }]
  const { drawer } = await open()
  expect(await within(drawer).findByText(/in einem anderen Programm geführt werden.*Löschen Sie die Vereinbarung\.$/)).toBeTruthy()
  expect(within(drawer).queryByText(/bezahlt/)).toBeNull()
  expect(within(drawer).queryByRole('button', { name: /Zahlung erfassen/ })).toBeNull()
  expect(within(drawer).getAllByText('nicht mehr im Mietkonto')).toHaveLength(PLAN.rates.length)
})

// #1094: An jeder fälligen, nicht gedeckten Rate „Zahlung erfassen“; der Knopf reicht die vorbelegte Zahlung hinaus
// (Stammdaten öffnen damit das Formular des Mietkontos), gebucht wird hier nichts. Durchsicht M1: Monat ist der älteste
// Vorschlag des Servers; die erste Zahlung im Formular, jede weitere als Satz.
test('#1094: „Zahlung erfassen“ nur an fälligen, offenen Raten; reicht die vorbelegte Zahlung hinaus, ohne zu buchen', async () => {
  plans = [{
    ...PLAN, id: 'p2', subject: 'arrears', designation: undefined, months: [{ month: '2019-10', cents: 20000 }, { month: '2019-11', cents: 10000 }],
    label: 'Mietrückstand Oktober und November 2019', paidCents: 5000, openCents: 25000, overdueCents: 20000,
    openMonths: [{ month: '2019-10', cents: 15000 }, { month: '2019-11', cents: 10000 }],
    rates: [
      { dueOn: '2020-01-01', cents: 25000, paidCents: 5000, state: 'overdue' },
      { dueOn: '2999-02-01', cents: 5000, paidCents: 0, state: 'open' },
    ],
  }, { ...PLAN, rates: [PLAN.rates[0] ?? expect.fail('Rate fehlt'), { dueOn: '2999-01-01', cents: 15000, paidCents: 0, state: 'open' }] }]
  proposals = { 'p2:0': { rate: 0, payments: [{ designatedMonth: '2019-10', cents: 15000 }, { designatedMonth: '2019-11', cents: 5000 }] } }
  let release = (): void => undefined
  proposalGate = new Promise((r) => { release = r })
  const onPayRate = vi.fn()
  render(<UIProvider><InstallmentDrawer tenancy={TENANCY} onPayRate={onPayRate} onClose={vi.fn()} /></UIProvider>)
  const arrears = await screen.findByRole('region', { name: 'Mietrückstand Oktober und November 2019' })
  const buttons = within(arrears).getAllByRole('button', { name: /^Zahlung erfassen/ })
  expect(buttons.map((b) => nb(b.textContent))).toEqual(['Zahlung erfassen: Rate vom 01.01.2020'])
  expect(buttons[0]?.closest('td')?.className).toBe('actions')
  // Die künftige und die bezahlte Rate haben keinen Knopf
  const settlement = screen.getByRole('region', { name: PLAN.label })
  expect(within(settlement).queryByRole('button', { name: /^Zahlung erfassen/ })).toBeNull()
  // Die Liste kommt ohne Vorschläge; gefragt wird erst beim Klick, mit dem Tag dieses Rechners (Durchsicht Leistung, Datum)
  expect(proposalUrls).toEqual([])
  const button = buttons[0] ?? expect.fail('kein Knopf')
  fireEvent.click(button)
  // Bis die Antwort da ist: gesperrt, ohne title (S38), mit Ansage
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true))
  expect(nb(button.textContent)).toMatch(/^Wird vorbereitet …/)
  expect(button.getAttribute('title')).toBeNull()
  expect(proposalUrls).toHaveLength(1)
  expect(proposalUrls[0]).toMatch(/^\/api\/installment-plans\/p2\/rates\/0\/proposal\?today=\d{4}-\d{2}-\d{2}$/)
  expect(onPayRate).not.toHaveBeenCalled()
  release()
  await waitFor(() => expect(onPayRate).toHaveBeenCalledTimes(1))
  expect(onPayRate).toHaveBeenCalledWith({
    form: expect.objectContaining({ tenancyId: 't', kind: 'rent', amount: '150,00', designatedMonth: '2019-10' }),
    notice: expect.stringMatching(/erfassen Sie danach noch: 50,00\s€ für November 2019\./),
    rate: { planId: 'p2', index: 0 },
  })
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))
  expect(sent).toEqual([])
})

test('#1094, Integrationsdurchsicht S1: lehnt der Server den Vorschlag ab, zeigt das Fenster seinen Satz und öffnet kein Formular', async () => {
  plans = [{
    ...PLAN, id: 'p3', subject: 'arrears', designation: undefined, months: [{ month: '2019-10', cents: 20000 }],
    label: 'Mietrückstand Oktober 2019', paidCents: 0, openCents: 20000, overdueCents: 20000,
    rates: [{ dueOn: '2020-01-01', cents: 20000, paidCents: 0, state: 'overdue' }],
  }]
  const onPayRate = vi.fn()
  render(<UIProvider><InstallmentDrawer tenancy={TENANCY} onPayRate={onPayRate} onClose={vi.fn()} /></UIProvider>)
  const region = await screen.findByRole('region', { name: 'Mietrückstand Oktober 2019' })
  fireEvent.click(within(region).getByRole('button', { name: /^Zahlung erfassen/ }))
  // Der Nachbau antwortet ohne Vorschlag mit 404 und dem Satz „unbekannt“
  expect(await screen.findByText('unbekannt')).toBeTruthy()
  expect(onPayRate).not.toHaveBeenCalled()
})

test('#1036: Forderung in Raten; der Wechsel von der Nachzahlung zur Forderung nimmt deren offenen Rest', async () => {
  options = { ...OPTIONS, claims: [{ designation: 'forderung:c1', label: 'Schaden: Brandfleck vom 10.05.2026', openCents: 24000 }] }
  await open()
  fireEvent.click(screen.getByRole('button', { name: '+ Ratenvereinbarung anlegen' }))
  const form = screen.getByRole('dialog', { name: 'Neue Ratenvereinbarung: Erika Mustermann' })
  fireEvent.click(within(form).getByRole('radio', { name: 'Sonstige Forderung (Schaden, Schlüssel …)' }))
  const select = within(form).getByLabelText(/^Forderung/) as HTMLSelectElement
  expect(select.value).toBe('forderung:c1')
  expect(select.selectedOptions[0]?.textContent).toMatch(/Brandfleck/)
  expect((within(form).getByLabelText(/^Betrag €/) as HTMLInputElement).value).toBe('240,00')
  fireEvent.change(within(form).getByLabelText('Anzahl der Raten'), { target: { value: '2' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Raten vorschlagen' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ subject: 'claim', designation: 'forderung:c1' })
})

test('#1036: nur eine offene Forderung genügt zum Anlegen', async () => {
  options = { settlements: [], months: [], claims: [{ designation: 'forderung:c1', label: 'Schaden: Brandfleck vom 10.05.2026', openCents: 24000 }] }
  await open()
})
