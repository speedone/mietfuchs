// @vitest-environment jsdom
// #1150: „Als PDF speichern …“ im Programmfenster auch für Mietkonto, Stand, Zahlungserinnerungen, Forderung,
// Ratenvereinbarung, Listen und Berichte. Je Druckweg: eine Datei mit Namen, das richtige Blatt, kein Druckdialog, danach
// aufgeräumt. Im Browser fehlt der Knopf.
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { periodKey } from '../../../shared/period.ts'
import { localToday } from '../periodForm'
import { REPORT_PDF } from '../pdfExport'
import type { PrintList } from '../printList'
import type { InstallmentPlanView, RentStatementView, SettlementClaim, Tenancy, TenantClaimView } from '../types'
import ClaimLetterDrawer from './ClaimLetterDrawer'
import { UIProvider } from './feedback'
import InstallmentDrawer from './InstallmentDrawer'
import ListPrint from './ListPrint'
import RentLetterDrawer from './RentLetterDrawer'
import SettlementReminderDrawer from './SettlementReminder'

const TODAY = localToday()
const YEAR = Number(TODAY.slice(0, 4))
const TENANCY: Tenancy = { id: 't1', unitId: 'u1', tenantName: 'Erika Mustermann', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }
const PROPERTY = { id: 'objekt-1', name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }
const LANDLORD = { landlordName: 'Petra Vermieterin', iban: 'DE02120300000000202051', paymentDeadlineDays: 30, landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '' }
const STATEMENT: RentStatementView = {
  statement: {
    year: YEAR, asOf: TODAY, tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links',
    row: {
      tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', months: [], sollYearCents: 720000, baseRentYearCents: 600000, prepaymentYearCents: 120000, flatRateYearCents: 0,
      paidYearCents: 60000, settlementYearCents: 0, balanceCents: -660000, dueSollCents: 180000, arrearsCents: 60000, notDemandableCents: 0, notDemandable: [], openMonths: 1, openingBalanceCents: 0, closingBalanceCents: -660000,
    },
    months: [], open: [], openTotalCents: 60000, account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: -660000 },
    recording: { rentRecorded: true, from: null, rentReceivedCents: 60000, afterAsOf: false, prepaid: [] },
  },
  depositRentCents: 0,
  reminder: { asOf: TODAY, totalCents: 60000, open: [{ month: `${YEAR}-01`, dueOn: `${YEAR}-01-05`, openCents: 60000 }] },
}
const SETTLEMENT: SettlementClaim = {
  key: 'k', designation: 'objekt:h|2025-01', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', tenancyEnd: null,
  label: 'Abrechnung 2025', source: { kind: 'property', propertyId: 'h', period: periodKey('2025-01') }, periodTo: '2025-12-31',
  sentAt: '2026-02-20', closedOn: '2026-02-18', dueCents: 30000, openCents: 20000, payments: [],
}
const CLAIM: TenantClaimView = {
  designation: 'claim:c1', claimId: 'c1', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', kind: 'other', label: 'Schlüssel ersetzt',
  date: '2026-11-02', amountCents: 9000, paidCents: 0, openCents: 9000, payments: [],
}
const PLAN: InstallmentPlanView = {
  id: 'p1', tenancyId: 't1', subject: 'settlement', designation: 'nk:2025', agreedOn: '2026-11-15', createdOn: '2026-11-15', totalCents: 30000, acceleration: false,
  rates: [{ dueOn: '2026-12-01', cents: 30000, paidCents: 0, state: 'open' }],
  tenantName: 'Erika Mustermann', unitName: 'EG links', label: 'Nachzahlung 2025', paidCents: 0, openCents: 30000, overdueCents: 0,
}
const LIST: PrintList = {
  title: 'Kosten je Wohnung', facts: [{ label: 'Objekt', value: 'Haus Birke' }], columns: [{ label: 'Wohnung' }], rows: [],
  sections: [{ title: null, groups: [{ head: null, rows: [['EG links']] }] }],
}

let release: () => void
let hold: Promise<void>
function stubPdf(sheet: string) {
  const written: string[] = []
  const pdf = {
    begin: vi.fn(async (request: { mode: string; names: string[] }) => ({ run: 'r', files: request.names.map((name) => ({ name, skip: false })) })),
    write: vi.fn(async () => { written.push((document.querySelector(`body > ${sheet}`) ?? expect.fail('kein Blatt')).textContent ?? ''); window.dispatchEvent(new Event('afterprint')); await hold }),
    end: vi.fn(async () => ({})),
  }
  vi.stubGlobal('mietfuchsDesktop', { print: async () => {}, pdf })
  return { pdf, written }
}
const print = vi.fn()
beforeEach(() => {
  hold = Promise.resolve()
  release = () => {}
  print.mockClear()
  vi.stubGlobal('print', print)
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0]
    const body = path.startsWith('/api/rentledger/') ? STATEMENT
      : path === '/api/installment-plans/options' ? { settlements: [], months: [], claims: [] }
        : path === '/api/installment-plans' ? [PLAN]
          : path === '/api/settlement-claims' ? { claims: [], unassigned: [], staleDesignations: [] }
            : path === '/api/tenant-claims' ? { claims: [], stale: [] }
              : path === '/api/deposit-entries' ? [] : path === '/api/letter-design' ? { global: { logo: null, paper: null }, own: null } : {}
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  document.body.className = ''
})

const rentLetter = (start: 'statement' | 'standing' | 'reminder', onClose = () => {}) => <RentLetterDrawer tenancy={TENANCY} year={YEAR} property={PROPERTY} landlord={LANDLORD} qrDefault={false} claims={[]} start={start} onClose={onClose} />
const CASES: { what: string; node: ReactNode; sheet: string; bodyClass: string; file: string; text: RegExp; done?: string }[] = [
  { what: 'Mietkonto-Auszug', node: rentLetter('statement'), sheet: '.rent-letter-print', bodyClass: 'print-rent-letter', file: `Mietkonto ${YEAR}_EG links_Erika Mustermann`, text: /Petra Vermieterin/ },
  { what: 'Stand des Mietverhältnisses', node: rentLetter('standing'), sheet: '.rent-letter-print', bodyClass: 'print-rent-letter', file: 'Stand des Mietverhältnisses_EG links_Erika Mustermann', text: /Erika Mustermann/ },
  { what: 'Zahlungserinnerung zur Miete', node: rentLetter('reminder'), sheet: '.rent-letter-print', bodyClass: 'print-rent-letter', file: 'Zahlungserinnerung_EG links_Erika Mustermann', text: /600,00/ },
  { what: 'Zahlungserinnerung zur Nachzahlung', node: <SettlementReminderDrawer claim={SETTLEMENT} tenancy={TENANCY} property={PROPERTY} landlord={LANDLORD} onClose={() => {}} />, sheet: '.reminder-print', bodyClass: 'print-reminder', file: 'Zahlungserinnerung_EG links_Erika Mustermann', text: /200,00/ },
  { what: 'Forderung', node: <ClaimLetterDrawer tenancy={TENANCY} first="claim:c1" claims={[CLAIM]} property={PROPERTY} landlord={LANDLORD} qrDefault={false} onClose={() => {}} />, sheet: '.rent-letter-print', bodyClass: 'print-rent-letter', file: 'Forderung_EG links_Erika Mustermann', text: /90,00/ },
  { what: 'Ratenvereinbarung', node: <InstallmentDrawer tenancy={TENANCY} onClose={() => {}} />, sheet: '.installment-print', bodyClass: 'print-installment', file: 'Ratenvereinbarung_EG links_Erika Mustermann', text: /300,00/ },
  { what: 'Liste', node: <ListPrint list={LIST} quiet />, sheet: '.list-print', bodyClass: 'print-list', file: 'Kosten je Wohnung_Haus Birke', text: /EG links/, done: 'Liste als PDF gespeichert.' },
  { what: 'Bericht', node: <ListPrint list={() => LIST} quiet noun={REPORT_PDF} />, sheet: '.list-print', bodyClass: 'print-list', file: 'Kosten je Wohnung_Haus Birke', text: /EG links/, done: 'Bericht als PDF gespeichert.' },
]
const saveButton = async () => {
  const button = await screen.findByRole('button', { name: /^Als PDF speichern …/ }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled).toBe(false))
  return button
}

test.each(CASES)('$what als PDF: eine Datei mit Namen, ohne Druckdialog, danach aufgeräumt', async ({ node, sheet, bodyClass, file, text, done }) => {
  const { pdf, written } = stubPdf(sheet)
  render(<UIProvider>{node}</UIProvider>)
  fireEvent.click(await saveButton())
  await screen.findAllByText(done ?? 'Schreiben als PDF gespeichert.')
  expect(pdf.begin.mock.calls.map((c) => c[0])).toEqual([{ mode: 'file', names: [`${TODAY}_${file}.pdf`] }])
  expect(written).toHaveLength(1)
  expect(written[0]?.replace(/\u00a0/g, ' ')).toMatch(text)
  expect(print).not.toHaveBeenCalled()
  await waitFor(() => expect(document.querySelector(`body > ${sheet}`)).toBeNull())
  expect(document.body.classList.contains(bodyClass)).toBe(false)
  expect((await saveButton()).disabled).toBe(false)
})

test.each(CASES)('$what im Browser: kein Knopf zum Speichern', async ({ node }) => {
  render(<UIProvider>{node}</UIProvider>)
  await screen.findByRole('button', { name: /drucken|^Drucken/i })
  expect(screen.queryByRole('button', { name: /Als PDF/ })).toBeNull()
})

test('Solange gespeichert wird, schließt das Fenster nicht, und kein zweiter Druck kommt dazu', async () => {
  hold = new Promise((resolve) => { release = resolve })
  const { pdf } = stubPdf('.rent-letter-print')
  const onClose = vi.fn()
  render(<UIProvider>{rentLetter('reminder', onClose)}</UIProvider>)
  fireEvent.click(await saveButton())
  await waitFor(() => expect(pdf.write).toHaveBeenCalledTimes(1))
  const drawer = screen.getByRole('dialog')
  expect((screen.getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.keyDown(drawer, { key: 'Escape' })
  fireEvent.keyDown(drawer, { key: 's', ctrlKey: true })
  expect(onClose).not.toHaveBeenCalled()
  release()
  await screen.findAllByText('Schreiben als PDF gespeichert.')
  expect(pdf.write).toHaveBeenCalledTimes(1)
  expect(print).not.toHaveBeenCalled()
})

test('Erst drucken, dann speichern: Das Blatt vom Druck steht noch, die Datei entsteht trotzdem', async () => {
  const { pdf } = stubPdf('.rent-letter-print')
  render(<UIProvider>{rentLetter('reminder')}</UIProvider>)
  const save = await saveButton()
  fireEvent.click(screen.getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  fireEvent.click(save)
  await screen.findAllByText('Schreiben als PDF gespeichert.')
  expect(pdf.write).toHaveBeenCalledTimes(1)
})
