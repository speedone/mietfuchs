// @vitest-environment jsdom
// Rechnung noch nicht ausgestellt (#316, Plan S1-7.1): Satz je Mieter aus dem Hinweis des Servers und „Rechnung ausstellen“.
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { PendingInvoice } from '../types'
import InvoicePending from './InvoicePending'
import { storeInvoicePdfs } from '../invoiceIssue'

afterEach(cleanup)

const pending: PendingInvoice[] = [{
  tenancyId: 't-laden', tenantName: 'Laden GmbH',
  notices: [{ code: 'vat.invoice-data-missing', level: 'warning', title: 'Rechnung noch nicht ausgestellt', text: 'Rechnung noch nicht ausgestellt: Es fehlt Ihre Steuernummer oder USt-IdNr.', subject: { kind: 'tenancy', id: 't-laden' } }],
}]

test('nennt je Mieter den Grund und stellt mit „Rechnung ausstellen“ aus', async () => {
  let issued = 0
  render(<InvoicePending pending={pending} onIssue={async () => { issued++ }} />)
  expect(screen.getByText(/Laden GmbH/)).toBeTruthy()
  expect(screen.getByText(/Rechnung noch nicht ausgestellt: Es fehlt Ihre Steuernummer/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Rechnung ausstellen' }))
  await waitFor(() => expect(issued).toBe(1))
})

test('ohne offene Rechnung nichts', () => {
  const { container } = render(<InvoicePending pending={[]} onIssue={async () => {}} />)
  expect(container.textContent).toBe('')
})

test('lesbare Fassungen ablegen: jede Nummer einmal, ein Fehler hält die übrigen nicht auf', async () => {
  const seen: string[] = []
  const failed = await storeInvoicePdfs(['A', 'B', 'A'], async (n) => { seen.push(n); if (n === 'A') throw new Error('kaputt'); return 'stored' })
  expect(seen).toEqual(['A', 'B'])
  expect(failed).toEqual(['A'])
})
