// @vitest-environment jsdom
// Rechnung noch nicht ausgestellt (#316, Plan S1-7.1, S1-7.2): Satz je Mieter aus dem Hinweis des Servers und „Rechnung ausstellen“.
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { PendingInvoice } from '../types'
import InvoicePending, { InvoiceDownload } from './InvoicePending'
import { storeInvoicePdfs } from '../invoiceIssue'

afterEach(cleanup)

const pending: PendingInvoice[] = [{
  tenancyId: 't-laden', tenantName: 'Laden GmbH',
  notices: [{ code: 'vat.invoice-data-missing', level: 'warning', title: 'Rechnung noch nicht ausgestellt', text: 'Laden GmbH: Rechnung noch nicht ausgestellt: Es fehlt Ihre Steuernummer oder USt-IdNr.', subject: { kind: 'tenancy', id: 't-laden' } }],
}]
const withdrawn: PendingInvoice[] = [{
  tenancyId: 't-laden', tenantName: 'Laden GmbH',
  notices: [{ code: 'vat.option-withdrawn', level: 'warning', title: 'Option zurückgenommen: Berichtigung erst nach Zustimmung des Finanzamts', text: 'Laden GmbH: Sie haben die Option zur Umsatzsteuer zurückgenommen.', subject: { kind: 'tenancy', id: 't-laden' } }],
}]

test('nennt je Mieter den Grund (den Namen einmal) und stellt mit „Rechnung ausstellen“ aus', async () => {
  let issued = 0
  render(<InvoicePending pending={pending} onIssue={async () => { issued++ }} />)
  expect(screen.getAllByText(/Laden GmbH/)).toHaveLength(1)
  expect(screen.getByText(/Rechnung noch nicht ausgestellt: Es fehlt Ihre Steuernummer/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Rechnung ausstellen' }))
  await waitFor(() => expect(issued).toBe(1))
})

test('offen: Hinweis vor dem Abschluss, ohne Knopf', () => {
  render(<InvoicePending pending={pending} open onIssue={async () => {}} />)
  expect(screen.getByText('Rechnung würde beim Abschluss warten')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Rechnung ausstellen' })).toBeNull()
})

test('Rücknahme ohne Zustimmung: Warnung ohne „Rechnung ausstellen“', () => {
  render(<InvoicePending pending={withdrawn} onIssue={async () => {}} />)
  expect(screen.getByText(/Option zur Umsatzsteuer zurückgenommen/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Rechnung ausstellen' })).toBeNull()
})

test('ohne offene Rechnung nichts', () => {
  const { container } = render(<InvoicePending pending={[]} onIssue={async () => {}} />)
  expect(container.textContent).toBe('')
})

test('ZIP der ausgestellten Rechnung: Knopf mit der Nummer, lädt über den Server', async () => {
  const asked: string[] = []
  render(<InvoiceDownload number="HS4K-B-2025-M7K3-20260315093012" onError={() => {}} save={async (p) => { asked.push(p) }} store={async (n) => { asked.push(`pdf:${n}`); return 'present' }} />)
  fireEvent.click(screen.getByRole('button', { name: /Rechnung als ZIP herunterladen/ }))
  await waitFor(() => expect(asked).toEqual(['pdf:HS4K-B-2025-M7K3-20260315093012', '/api/invoices/HS4K-B-2025-M7K3-20260315093012/zip']))
})

test('D2: ZIP legt die lesbare Fassung vorher ab; scheitert das, lädt es trotzdem und zeigt den Satz des Servers', async () => {
  const asked: string[] = []
  const errors: string[] = []
  render(<InvoiceDownload number="N1" onError={(t) => errors.push(t)} save={async (p) => { asked.push(p); throw new Error('Die lesbare Fassung der Rechnung Nr. N1 ist noch nicht abgelegt.') }} store={async () => { asked.push('pdf'); throw new Error('offline') }} />)
  fireEvent.click(screen.getByRole('button', { name: /Rechnung als ZIP herunterladen/ }))
  await waitFor(() => expect(errors).toEqual(['Die lesbare Fassung der Rechnung Nr. N1 ist noch nicht abgelegt.']))
  expect(asked).toEqual(['pdf', '/api/invoices/N1/zip'])
})

test('lesbare Fassungen ablegen: jede Nummer einmal, ein Fehler hält die übrigen nicht auf', async () => {
  const seen: string[] = []
  const failed = await storeInvoicePdfs(['A', 'B', 'A'], async (n) => { seen.push(n); if (n === 'A') throw new Error('kaputt'); return 'stored' })
  expect(seen).toEqual(['A', 'B'])
  expect(failed).toEqual(['A'])
})

// Praxistest 0.22: Der Satz zur fehlenden Steuernummer stand ohne Weg zum Feld da; je fehlender Angabe ein Knopf, auch
// offen (vor dem Abschluss), denn dann lässt sich die Lücke am besten schließen.
test('fehlende Angabe mit Knopf zum Feld, je Hinweis', () => {
  const clicked: string[] = []
  const fixesOf = (n: { text: string }) => n.text.includes('Steuernummer') ? [{ label: 'Steuernummer eintragen → Einstellungen', onClick: () => clicked.push('vat') }] : []
  render(<InvoicePending pending={pending} open onIssue={async () => {}} fixesOf={fixesOf} />)
  fireEvent.click(screen.getByRole('button', { name: 'Steuernummer eintragen → Einstellungen' }))
  expect(clicked).toEqual(['vat'])
})

// #1014: Die Hinweise zur Umsatzsteuer kommen gegliedert; Befund und „zu tun“ stehen je für sich, ganz offen. Ohne Teile
// (ein älterer Server) der Text wie bisher.
test('gegliedert: Befund und „zu tun“ je für sich, nichts eingeklappt', () => {
  const finding = 'Laden GmbH: Rechnung noch nicht ausgestellt: Diese Angabe kann Mietfuchs noch nicht erfassen.'
  const todo = 'Bitte stellen Sie die Rechnung selbst aus oder fragen Sie Ihren Steuerberater.'
  const parked: PendingInvoice[] = [{
    tenancyId: 't-laden', tenantName: 'Laden GmbH',
    notices: [{ code: 'vat.invoice-parking', level: 'warning', title: 'Rechnung noch nicht ausgestellt', text: `${finding} ${todo}`, finding, todo, subject: { kind: 'tenancy', id: 't-laden' } }],
  }]
  render(<InvoicePending pending={parked} onIssue={async () => {}} />)
  expect(screen.getByText(finding)).toBeTruthy()
  expect(screen.getByText(todo).getAttribute('data-part')).toBe('todo')
  expect(screen.queryByRole('button', { name: 'Mehr dazu' })).toBeNull()
})
