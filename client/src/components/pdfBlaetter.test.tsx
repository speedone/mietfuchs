// @vitest-environment jsdom
// #1195: „Als PDF speichern …“ für Steuerübersicht, Jahresplan und Formulare. Einige dieser Blätter stehen in der Seite selbst
// statt am Ende von `body`: Geschrieben wird trotzdem nur das Blatt, und solange nimmt die Seite keine Bedienung an.
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { localToday } from '../periodForm'
import type { Co2Sheet, EInvoiceView, HeatingPeriodView, HeatingPlant, MonthlyInfoView, SelfHeatingStatement } from '../types'
import { periodKey } from '../../../shared/period.ts'
import Co2SheetView from './Co2SheetView'
import { EInvoicePage } from './EInvoicePage'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import MonthlyInfoCard from './MonthlyInfoCard'
import { SheetPrinter } from './ReadingSheet'
import SelfHeatingCards from './SelfHeatingCards'
import YearPlan from './YearPlan'

const TODAY = localToday()
const CO2 = {
  propertyName: 'Haus Birke', address: 'Lindenweg 12', landlordName: 'Erika Muster', plantName: 'Kessel', energy: 'oil', createdOn: '2026-10-07', checked: true,
  period: { key: '2025-01', from: '2025-01-01', to: '2025-12-31' }, areaM2: 300, areaSource: 'served', nonResidential: false, restriction: 'none', districtEtsNew: false, exemption: null,
  stock: null, opening: null, billing: { closing: null, consumed: null, inPeriod: null, basis: null }, deliveries: [], totals: { emissionsKg: 0, co2CostCents: 0 },
} as unknown as Co2Sheet
const MONTHS: MonthlyInfoView = {
  plantId: 'hp', period: periodKey('2025-01'), managed: true, elsewhere: false, periodReference: null, dhwTemp: { tempC: null, here: false },
  months: [{ month: '2025-11', due: true, complete: false, sent: false, mixed: false, row: null, users: [{ tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG', areaM2: 60, from: '2025-11-01', to: '2025-11-30', remote: true, heatKwh: 700, dhwM3: null, dhwKwh: null, previousMonth: null, previousYear: null, referenceKwh: null, gaps: [] }] }],
}
const INVOICE: EInvoiceView = {
  invoice: {
    syntax: 'cii', typeCode: '380', number: '4711', issueDate: '2025-04-23', currency: 'EUR', seller: 'Testverkäufer', sellerAddress: null, sellerVatId: null, buyer: 'Testkäufer', buyerAddress: null,
    periodStart: null, periodEnd: null, deliveryDate: null, dueDate: null, paymentTerms: null, iban: null, precedingInvoice: null, lines: [], charges: [], vatGroups: [],
    totals: { lineNet: 50000, allowances: null, charges: null, taxExclusive: 50000, tax: 9500, taxInclusive: 59500, prepaid: null, rounding: null, payable: 59500 }, sellerTaxNumber: null, notes: [], specificationId: null, unreadable: [],
  },
  notes: [], refusal: null,
}
const loadInvoice = async () => INVOICE
const SELF = {
  ok: true, heatPump: null, changeSplit: 'degreeDays', areaBasisHeat: 'area', hotWater: 'none', alpha: null, shares: { heating: 70, water: 70, forced: false, previous: null }, pots: [],
  units: [{ unitId: 'a', unitName: 'EG links', areaM2: 60, heatAreaM2: 60, users: [], readings: [], boundaries: [] }],
} as unknown as SelfHeatingStatement
const reading = (onDone = () => {}) => <SheetPrinter sheet={{ groups: [], count: 0 }} propertyName="Haus Birke" output="pdf" onDone={onDone} />

let release: () => void
let hold: Promise<void>
const print = vi.fn()
function stubPdf() {
  const marked: (Element | null)[] = []
  const pdf = {
    begin: vi.fn(async (request: { mode: string; names: string[] }) => ({ run: 'r', files: request.names.map((name) => ({ name, skip: false })) })),
    write: vi.fn(async () => { marked.push(document.querySelector('[data-pdf-sheet]')); await hold }),
    end: vi.fn(async () => ({})),
  }
  vi.stubGlobal('mietfuchsDesktop', { print: async () => {}, pdf })
  return { pdf, marked }
}
beforeEach(() => {
  hold = Promise.resolve()
  release = () => {}
  print.mockClear()
  vi.stubGlobal('print', print)
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url === '/api/properties' ? [{ id: 'p', name: 'Haus Birke', kind: 'mfh', address: '', landlordName: null }] : url.includes('monthly-info') ? MONTHS : CO2), { status: 200, headers: { 'content-type': 'application/json' } }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  document.body.className = ''
})

const yearPlan = <YearPlan groups={[]} works={[]} today="2026-05-01" propertyName="Haus Birke" />
const CASES: { what: string; node: ReactNode; sheet: string; file: string; prefix?: string; title: string; label?: true }[] = [
  { what: 'Jahresplan', node: yearPlan, sheet: '[data-year-plan]', file: 'Jahresplan 2026_Haus Birke', title: 'Jahresplan 2026' },
  { what: 'CO₂-Blatt', node: <Co2SheetView plantId="hp" period="2025-01" onClose={() => {}} />, sheet: '[data-co2-sheet]', file: 'CO₂-Angaben 2025-01-01 bis 2025-12-31_Haus Birke', title: 'CO₂-Angaben 2025-01-01 bis 2025-12-31', label: true },
  { what: 'E-Rechnung', node: <EInvoicePage file="a.xml" load={loadInvoice} />, sheet: 'main', file: 'Rechnung Nr. 4711_Testverkäufer', prefix: '2025-04-23', title: 'Rechnung Nr. 4711', label: true },
  { what: 'Ableseergebnis', node: <PropertyProvider><SelfHeatingCards plant={{ id: 'hp', method: 'self', energy: 'districtHeating', hotWater: 'none' } as HeatingPlant} view={{ period: '2025-01', label: '2025', distribution: null } as HeatingPeriodView} self={SELF} onChanged={() => {}} /></PropertyProvider>, sheet: '.reading-result', file: 'Ableseergebnis 2025_Haus Birke, EG links', title: 'Ableseergebnis 2025' },
]
const saveButton = async () => {
  const button = await screen.findByRole('button', { name: /^Als PDF speichern …/ }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled).toBe(false))
  return button
}

test.each(CASES)('$what als PDF: nur das Blatt der Seite, mit Namen, ohne Druckdialog, danach aufgeräumt', async ({ node, sheet, file, prefix = TODAY, label }) => {
  const { pdf, marked } = stubPdf()
  render(<UIProvider>{node}</UIProvider>)
  const save = await saveButton()
  // Daneben steht das Speichern, der Druckknopf verspricht es nicht noch einmal
  if (label) expect(screen.getByRole('button', { name: /^🖨/ }).textContent).toBe('🖨 Drucken')
  fireEvent.click(save)
  await screen.findByText('Blatt als PDF gespeichert.')
  expect(pdf.begin.mock.calls.map((c) => c[0])).toEqual([{ mode: 'file', names: [`${prefix}_${file}.pdf`] }])
  expect(marked).toEqual([document.querySelector(sheet)])
  expect(marked[0]).not.toBeNull()
  expect(print).not.toHaveBeenCalled()
  expect(document.querySelector('[data-pdf-sheet], [data-pdf-guard]')).toBeNull()
  expect(document.body.className).toBe('')
})

test.each(CASES)('$what im Browser: Druck mit Titel, kein Knopf zum Speichern', async ({ node, title, label }) => {
  render(<UIProvider>{node}</UIProvider>)
  const button = await screen.findByRole('button', { name: /[Dd]rucken/ }) as HTMLButtonElement
  if (label) expect(button.textContent).toBe('🖨 Drucken / PDF')
  await waitFor(() => expect(button.disabled).toBe(false))
  expect(screen.queryByRole('button', { name: /Als PDF/ })).toBeNull()
  print.mockImplementationOnce(() => { expect(document.title).toBe(title) })
  fireEvent.click(button)
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
})

test('Blatt in der Seite: Solange geschrieben wird, bleibt die Seite, wie sie ist; danach geht alles wieder', async () => {
  hold = new Promise((resolve) => { release = resolve })
  const { pdf } = stubPdf()
  render(<UIProvider>{yearPlan}</UIProvider>)
  fireEvent.click(await saveButton())
  await waitFor(() => expect(pdf.write).toHaveBeenCalledTimes(1))
  const next = screen.getByRole('button', { name: 'Folgejahr' })
  fireEvent.click(next)
  expect(fireEvent.keyDown(next, { key: 'Enter' })).toBe(false)
  expect(screen.queryByText('2027')).toBeNull()
  release()
  await screen.findByText('Blatt als PDF gespeichert.')
  fireEvent.click(next)
  expect(screen.getByText('2027')).toBeTruthy()
})

test('Blatt in der Seite: Verschwindet es beim Schreiben, zählt die Datei nicht als gespeichert, und die Seite ist wieder frei', async () => {
  hold = new Promise((resolve) => { release = resolve })
  const { pdf } = stubPdf()
  const other = vi.fn()
  const page = (plan: boolean) => <UIProvider>{plan && yearPlan}<button onClick={other}>Weiter</button></UIProvider>
  const { rerender } = render(page(true))
  fireEvent.click(await saveButton())
  await waitFor(() => expect(pdf.write).toHaveBeenCalledTimes(1))
  rerender(page(false))
  release()
  await screen.findByText(/ist unvollständig: Das Blatt wurde beim Speichern geschlossen/)
  fireEvent.click(screen.getByRole('button', { name: 'Weiter' }))
  expect(other).toHaveBeenCalledTimes(1)
})

// Was die Regeln des Schutzes (pdfExport.ts) im Druck ausblenden, an jedem Element geprüft: jsdom druckt nicht
const hiddenInPrint = (root: ParentNode): Element[] => {
  const css = document.querySelector('style[data-pdf-guard]')?.textContent ?? ''
  const rules = [...css.replace('@media print {', '').matchAll(/([^{}]+)\{ display: none !important; \}/g)].map((m) => (m[1] ?? '').trim())
  expect(rules.length).toBeGreaterThan(0)
  return [...root.querySelectorAll('*')].filter((e) => rules.some((r) => e.matches(r)))
}
test('Blatt in der Seite: In die Datei kommt nur das Blatt und was darum herum steht, sonst nichts von der Seite', async () => {
  hold = new Promise((resolve) => { release = resolve })
  const { pdf } = stubPdf()
  render(<UIProvider><nav>Seitenleiste</nav><section><p>Andere Mieter</p><div><i>Hinweis</i>{yearPlan}</div></section></UIProvider>)
  fireEvent.click(await saveButton())
  await waitFor(() => expect(pdf.write).toHaveBeenCalledTimes(1))
  const sheet = document.querySelector('[data-pdf-sheet]') ?? expect.unreachable('Blatt')
  const hidden = hiddenInPrint(document.body)
  for (const element of document.body.querySelectorAll('*')) {
    const stays = element.contains(sheet) || sheet.contains(element)
    expect(hidden.includes(element), `<${element.tagName.toLowerCase()}> ${element.textContent?.slice(0, 40)}`).toBe(!stays)
  }
  expect(hidden.map((e) => e.textContent)).toEqual(expect.arrayContaining(['Seitenleiste', 'Andere Mieter', 'Hinweis']))
  release()
  await screen.findByText('Blatt als PDF gespeichert.')
})

test('Ableseformular und Verbrauchsinformation: eine Datei mit Namen, danach ist das Blatt weg', async () => {
  const { pdf, marked } = stubPdf()
  const done = vi.fn()
  render(<UIProvider>{reading(done)}</UIProvider>)
  await screen.findByText('Blatt als PDF gespeichert.')
  expect(done).toHaveBeenCalledTimes(1)
  cleanup()
  render(<UIProvider><MonthlyInfoCard plantId="hp" period="2025-01" propertyName="Haus Birke" /></UIProvider>)
  fireEvent.click(await saveButton())
  await screen.findByText('Blatt als PDF gespeichert.')
  expect(pdf.begin.mock.calls.map((c) => c[0].names)).toEqual([[`${TODAY}_Ableseformular_Haus Birke.pdf`], [`${TODAY}_Verbrauchsinformation November 2025_Haus Birke.pdf`]])
  expect(marked.map((m) => m?.className)).toEqual(['reading-sheet-print', 'monthly-info-print'])
  expect(print).not.toHaveBeenCalled()
  await waitFor(() => expect(document.querySelector('.monthly-info-print')).toBeNull())
  expect(document.body.className).toBe('')
})
